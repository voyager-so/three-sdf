// Run the complete HTML recipes against built package entries and local Three.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {BoxGeometry} from './three/node_modules/three/build/three.module.js'
import {writeBinarySTL} from '../dist/extract.js'
import {readBinarySTL} from '../dist/stl.js'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

const docs=await readFile('docs/recipes.md','utf8')
const pkg=JSON.parse(await readFile('package.json','utf8'))
const three='/tools/three/node_modules/three/'
const imports={
  ...Object.fromEntries(Object.entries(pkg.exports).map(([key,entry])=>
    [pkg.name+key.slice(1),entry.import.slice(1)])),
  'three':three+'build/three.module.js',
  'three/webgpu':three+'build/three.webgpu.js',
  'three/tsl':three+'build/three.tsl.js',
  'three/addons/':three+'examples/jsm/'
}
const map='<script type="importmap">'+JSON.stringify({imports})+'</script>'
const recipes=[
  ['spin','{renderer, camera, part}'],
  ['drill','{renderer, camera, part, editor, pick, get busy() { return busy }}'],
  ['stl','{renderer, get model() { return model }}'],
  ['still','{renderer, part}'],
  ['row','{renderer, row}']
]
const pages=[...docs.matchAll(/```html\r?\n([^]*?)\r?\n```/g)].map(([,html])=>html)
assert.equal(pages.length,recipes.length,'Exercise each HTML recipe')

const browser=await launchBrowser()
const {server,url}=await serve()
try{
  const page=await browser.newPage({viewport:{width:520,height:400}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text())})
  page.on('response',res=>{if(res.status()>=400) errors.push(res.status()+' '+res.url())})
  await page.route('**/*',route=>route.request().url().startsWith(url+'/')?route.continue():route.abort())
  for(const [i,[name,refs]] of recipes.entries()){
    const body=pages[i].replace('<script type="module">',map+'\n<script type="module">')
    const end=body.lastIndexOf('</script>')
    assert.ok(end>=0)
    await page.route(url+'/'+name+'.html',route=>route.fulfill({contentType:'text/html',
      body:body.slice(0,end)+`window.recipe = ${refs}\n`+body.slice(end)
    }))
  }
  async function open(name){
    await page.goto(url+'/'+name+'.html')
    await page.waitForFunction(()=>!!window.recipe)
    await frames()
  }
  async function frames(){
    await page.evaluate(async()=>{
      for(let i=0;i<2;i++) await new Promise(requestAnimationFrame)
      await recipe.renderer.backend.device.queue.onSubmittedWorkDone()
    })
    assert.deepEqual(errors,[])
  }
  async function download(name){
    const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name,exact:true}).click()])
    return {name:file.suggestedFilename(),bytes:await readFile(await file.path())}
  }
  const canvas=page.locator('canvas')

  await open('spin')
  const angle=await page.evaluate(()=>recipe.part.rotation.y)
  await page.waitForFunction(start=>Math.abs(recipe.part.rotation.y-start)>.03,angle)
  async function bores(){
    return page.evaluate(async()=>{
      const {Vector3,Ray}=await import('three/webgpu')
      const {part,renderer}=recipe
      const pick=await part.createPicker(renderer.backend.device)
      try{
        part.updateMatrixWorld()
        const rays=[]
        for(const [x,z] of [[-.86,-.36],[.86,-.36],[0,.52]]){
          // The center must stay open. The shoulder opens as the radius grows.
          for(const offset of [0,.285,.41]){
            const origin=new Vector3(x+offset,1,z).applyMatrix4(part.matrixWorld)
            const direction=new Vector3(0,-1,0).transformDirection(part.matrixWorld)
            rays.push(new Ray(origin,direction))
          }
        }
        return (await pick.batch(rays)).map(Boolean)
      }finally{ pick.dispose() }
    })
  }
  assert.deepEqual(await bores(),[false,true,true,false,true,true,false,true,true])
  await page.getByRole('slider',{name:'Bore radius'}).press('End')
  assert.deepEqual(await bores(),[false,false,true,false,false,true,false,false,true])
  const cdp=await page.context().newCDPSession(page)
  async function viewport(width,height,deviceScaleFactor,dpr){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor,mobile:false})
    await page.waitForFunction(({width,height,dpr})=>{
      const {camera,renderer}=recipe
      const canvas=renderer.domElement
      return canvas.clientWidth===width&&canvas.clientHeight===height&&
        canvas.width===width*dpr&&canvas.height===height*dpr&&camera.aspect===width/height
    },{width,height,dpr})
  }
  await viewport(480,320,3,2)
  await viewport(480,320,1.25,1.25)
  const cameraBefore=await page.evaluate(()=>recipe.camera.position.toArray())
  await page.mouse.move(240,160)
  await page.mouse.down()
  await page.mouse.move(285,175,{steps:5})
  await page.mouse.up()
  assert.notDeepEqual(await page.evaluate(()=>recipe.camera.position.toArray()),cameraBefore)
  await frames()
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  console.log('Recipes: spinning part, three bores, OrbitControls, resize and DPR passed')

  await open('drill')
  async function drillAxis(){
    return page.evaluate(async()=>{
      const {Ray, Vector3}=await import('three/webgpu')
      const {pick,part}=recipe
      part.updateMatrixWorld()
      return !!await pick(new Ray(
        new Vector3(0,0,1).applyMatrix4(part.matrixWorld),
        new Vector3(0,0,-1).transformDirection(part.matrixWorld)
      ))
    })
  }
  const before=await canvas.screenshot()
  assert.ok(await drillAxis(),'The solid should block the bore axis before drilling')
  await canvas.click({position:{x:240,y:160}})
  await page.waitForFunction(()=>recipe.editor.count===1)
  await frames()
  assert.ok(!await drillAxis(),'The bore should pass through the rotated part')
  assert.notDeepEqual(await canvas.screenshot(),before,'Drilling should change the rendered part')
  await page.getByRole('button',{name:'Undo'}).click()
  await frames()
  assert.equal(await page.evaluate(()=>recipe.editor.count),0)
  assert.ok(await drillAxis(),'Undo should close the bore')
  assert.deepEqual(await canvas.screenshot(),before,'Undo should restore the rendered part')
  await canvas.click({position:{x:15,y:15}})
  await page.waitForFunction(()=>!recipe.busy)
  assert.equal(await page.evaluate(()=>recipe.editor.count),0,'A miss must leave edits unchanged')
  const rect=await canvas.boundingBox()
  await page.mouse.move(rect.x+240,rect.y+160)
  await page.mouse.down()
  await page.mouse.move(rect.x+280,rect.y+175,{steps:5})
  await page.mouse.move(rect.x+240,rect.y+160,{steps:5})
  await page.mouse.up()
  await page.waitForFunction(()=>!recipe.busy)
  await frames()
  assert.equal(await page.evaluate(()=>recipe.editor.count),0,'An orbit drag must leave edits unchanged')
  console.log('Recipes: click, miss, drag and undo passed')

  await open('stl')
  const geometry=new BoxGeometry(2,2,2).translate(.5,-.25,.75)
  const fixture=Buffer.from(writeBinarySTL({
    positions:geometry.attributes.position.array,indices:geometry.index.array
  }))
  geometry.dispose()
  await page.getByLabel('Binary STL').setInputFiles({name:'block.stl',mimeType:'model/stl',buffer:fixture})
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Model ready')
  await frames()
  const stl=await download('Export STL')
  assert.equal(stl.name,'cut.stl')
  const {positions}=readBinarySTL(stl.bytes.buffer.slice(stl.bytes.byteOffset,stl.bytes.byteOffset+stl.bytes.byteLength))
  assert.ok(positions.length>12*9,'Expected a sampled mesh')
  let front=-Infinity, recess=-Infinity, back=Infinity
  for(let i=0;i<positions.length;i+=3){
    const [x,y,z]=positions.subarray(i,i+3)
    front=Math.max(front,z)
    back=Math.min(back,z)
    if(Math.hypot(x-.5,y+.25)<.08) recess=Math.max(recess,z)
  }
  assert.ok(Math.abs(front-1.75)<.025&&Math.abs(back+.25)<.025,'STL should retain the fixture coordinates')
  assert.ok(front-recess>.55&&front-recess<.65,'Expected a spherical recess about .6 units deep')
  assert.ok(await page.evaluate(async()=>{
    const {createRenderer}=await import('three-sdf')
    const {sampleGrid}=await import('three-sdf/extract')
    const {solid,radius,center}=recipe.model
    const standalone=await createRenderer(document.createElement('canvas'))
    try{
      const options={radius,center,resolution:16}
      const three=await sampleGrid(recipe.renderer.backend.device,solid,options)
      const own=await sampleGrid(standalone.device,solid,options)
      return own.distances.every((v,i)=>Math.abs(v-three.distances[i])<1e-6)
    }finally{ standalone.dispose() }
  }),'Standalone and Three devices should sample the same solid')
  await frames()
  console.log('Recipes: binary STL upload, download, cavity and both renderer devices passed')

  await open('still')
  await page.waitForFunction(()=>Math.abs(recipe.part.rotation.y-.65)>.3)
  const first=await download('Save PNG at fixed pose')
  const settled=await download('Save PNG at fixed pose')
  assert.equal(first.name,'still.png')
  assert.ok(first.bytes.length>5000,'Expected a rendered PNG')
  assert.deepEqual(first.bytes,settled.bytes,'The first fixed pose must use the settled pose’s shadow')
  await page.evaluate(()=>{recipe.part.castShadow=false})
  await frames()
  const unshadowed=await download('Save PNG at fixed pose')
  assert.notDeepEqual(first.bytes,unshadowed.bytes,'The fixed pose must include a floor shadow')
  await frames()
  console.log('Recipes: fixed-pose PNG and floor shadow passed')

  await open('row')
  const ids=await page.evaluate(async()=>{
    const {Ray,Vector3}=await import('three/webgpu')
    const {row,renderer}=recipe
    const pick=await row.createPicker(renderer.backend.device)
    try{
      const rays=[-2.3,-1.7,-.3,.3,1.7,2.3].map(x=>new Ray(new Vector3(x,0,4),new Vector3(0,0,-1)))
      return (await pick.batch(rays)).map(hit=>hit?.instanceId??null)
    }finally{pick.dispose()}
  })
  assert.deepEqual(ids,[0,null,1,null,null,2])
  console.log('Recipes: instanced row and mirrored bore passed')
} finally {
  await browser.close()
  server.close()
}
