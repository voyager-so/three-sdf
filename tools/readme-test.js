// Exercise both HTML examples from the README against the built package entries.
import {mkdir,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

await mkdir('out/launch',{recursive:true})
const readme=await readFile('README.md','utf8')
const pkg=JSON.parse(await readFile('package.json','utf8'))
const imports={
  [pkg.name]:'/dist/index.js',
  [pkg.name+'/mesh']:'/dist/mesh.js',
  'three/webgpu':'/tools/three/node_modules/three/build/three.webgpu.js',
  'three/tsl':'/tools/three/node_modules/three/build/three.tsl.js'
}
const map='<script type="importmap">'+JSON.stringify({imports})+'</script>'
const browser=await launchBrowser()
const {server,url}=await serve()
try{
  const page=await browser.newPage()
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  page.on('response',res=>{if(res.status()>=400)errors.push(res.status()+' '+res.url())})
  for(const [name,heading] of [['standalone','## Standalone WebGPU'],['three','## Get started']]){
    let html=readme.split(heading)[1].match(/```html\r?\n([^]*?)\r?\n```/)[1]
    if(name==='three') html=html.replace('</script>', '  await renderer.backend.device.queue.onSubmittedWorkDone()\n  window.exampleDone = true\n</script>')
    const path=url+'/'+name+'.html'
    await page.route(path,route=>route.fulfill({contentType:'text/html',body:html.replace('<script type="module">',map+'\n<script type="module">')}))
  }
  await page.addInitScript(()=>{
    const schedule=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=callback=>{
      if(callback.name!=='frame') return schedule(callback)
      window.advance=callback
      return 1
    }
  })
  await page.goto(url+'/standalone.html')
  await page.waitForFunction(()=>!!window.advance)
  const frames=[]
  for(const ms of [0,1500]){
    await page.evaluate(time=>window.advance(time),ms)
    frames.push(await page.locator('canvas').screenshot())
  }
  assert.deepEqual(errors,[])
  assert.ok(frames.every(frame=>frame.length>5000))
  assert.ok(!frames[0].equals(frames[1]))
  console.log('README standalone example passed')

  await page.goto(url+'/three.html')
  await page.waitForFunction(()=>window.exampleDone)
  const image=await page.locator('canvas').screenshot()
  assert.deepEqual(errors,[])
  assert.ok(image.length>5000,'The Three.js canvas is blank')
  console.log('README Three.js example passed')

  // Run the integration skill in a new lit scene, using the recipes' camera setup.
  const skill=await readFile('skills/three-sdf/SKILL.md','utf8')
  const snippet=skill.split('```js\n')[1].split('```')[0].trim()
  assert.ok(readme.includes(snippet))
  assert.ok((await readFile('tools/site/home.html','utf8')).includes(snippet))
  const scene=`<!doctype html><link rel="icon" href="data:,">${map}
    <script type="module">
    import {WebGPURenderer,Scene,HemisphereLight,DirectionalLight,PerspectiveCamera} from 'three/webgpu'
    const renderer=new WebGPURenderer({antialias:true})
    renderer.setSize(640,400)
    document.body.append(renderer.domElement)
    await renderer.init()
    if(!renderer.backend.isWebGPUBackend) throw Error('WebGPU required')
    const scene=new Scene(),camera=new PerspectiveCamera(42,1.6,.1,30)
    camera.position.set(1,1,4)
    camera.lookAt(0,0,0)
    const sun=new DirectionalLight(0xfff3df,3)
    sun.position.set(-3,5,4)
    scene.add(sun,new HemisphereLight(0xddeeff,0xa89685,1.5))
    ${snippet}
    window.ready=true
    </script>`
  await page.route(url+'/skill.html',route=>route.fulfill({contentType:'text/html',body:scene}))
  await page.goto(url+'/skill.html')
  await page.waitForFunction(()=>window.ready)
  await page.waitForTimeout(300)
  const before=await page.locator('canvas').screenshot()
  await page.waitForTimeout(800)
  const after=await page.locator('canvas').screenshot({path:'out/launch/skill.png'})
  assert.ok(before.length>5000&&after.length>5000&&!before.equals(after))
  assert.deepEqual(errors,[])
  console.log('Moving cut from integration skill, README and home passed')
} finally {
  await browser.close()
  server.close()
}
