// Run after npm run build. Pass --poster to refresh the local fallback.
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {Box3,TorusKnotGeometry,Ray,Vector3} from './three/node_modules/three/build/three.module.js'
import {readBinarySTL} from '../dist/stl.js'
import {writeBinarySTL} from '../dist/extract.js'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

const {server,url}=await serve()
const path=url+'/tools/site/workbench.html'
const errors=[]
let browser
await mkdir('out/workbench',{recursive:true})

function checkMesh(buffer){
  const {positions:p}=readBinarySTL(buffer)
  const edges=new Map(),v=[new Vector3(),new Vector3(),new Vector3()]
  const rays=[0,.01].map(x=>new Ray(new Vector3(x,0,4),new Vector3(0,0,-1)))
  const wall=new Ray(new Vector3(0,.32,4),new Vector3(0,0,-1))
  let hits=0
  for(let i=0;i<p.length;i+=9){
    const keys=v.map((point,j)=>point.fromArray(p,i+j*3).toArray().join(','))
    for(let j=0;j<3;j++){
      const a=keys[j],b=keys[(j+1)%3]
      const key=a<b?a+' '+b:b+' '+a
      const pair=edges.get(key)??[0,0]
      pair[a<b?0:1]++
      edges.set(key,pair)
    }
    for(const ray of rays) assert.equal(ray.intersectTriangle(...v,false,new Vector3()),null)
    if(wall.intersectTriangle(...v,false,new Vector3())) hits++
  }
  assert.ok(hits>=2)
  for(const pair of edges.values()) assert.deepEqual(pair,[1,1])
  console.log(p.length/9,'triangles, paired edges and clear bore')
}

async function open(width,height,fallback=false){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width===390,
    reducedMotion:width===390?'reduce':'no-preference'})
  page.setDefaultTimeout(10000)
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400) errors.push(r.url())})
  await page.route(/^https?:/,route=>{
    const request=route.request().url()
    if(request.startsWith(url+'/')) return route.continue()
    errors.push(request)
    return route.abort()
  })
  if(!fallback) await page.addInitScript(()=>{
    window.framesDrawn=0
    const texture=GPUCanvasContext.prototype.getCurrentTexture
    GPUCanvasContext.prototype.getCurrentTexture=function(){
      window.framesDrawn++
      return texture.call(this)
    }
  })
  if(fallback) await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}))
  await page.goto(path)
  if(!fallback){
    await page.waitForFunction(()=>!document.querySelector('#save').disabled)
    await page.evaluate(async()=>{
      window.bench=await import('./workbench.js')
      const {Vector3,Ray}=await import('three/webgpu')
      window.depth=async(x=0,y=0)=>(await bench.pick(new Ray(new Vector3(x,y,4),new Vector3(0,0,-1))))?.point.z
      window.project=([x,y,z])=>{
        const p=new Vector3(x,y,z).project(bench.camera)
        const rect=document.querySelector('canvas').getBoundingClientRect()
        return [rect.x+(1+p.x)*rect.width/2,rect.y+(1-p.y)*rect.height/2]
      }
    })
  }
  return page
}

async function orbit(page,count){
  await page.mouse.move(720,420)
  await page.mouse.down()
  const {times,drawn,width}=await page.evaluate(async()=>{
    const canvas=document.querySelector('canvas'),times=[]
    const before=framesDrawn
    for(let i=0;i<91;i++){
      const t=await new Promise(requestAnimationFrame)
      if(i>=30) times.push(t)
      canvas.dispatchEvent(new PointerEvent('pointermove',{isPrimary:true,clientX:720+90*Math.sin(i*.065),clientY:420}))
    }
    return {times:times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b),drawn:framesDrawn-before,width:canvas.width}
  })
  await page.mouse.up()
  assert.ok(drawn>=89&&width===820)
  console.log(count,'cuts, orbit p50/p95 ms',times[29].toFixed(2),times[56].toFixed(2))
}

async function test(width,height){
  const page=await open(width,height)
  const depth=()=>page.evaluate(()=>depth())
  const point=(x=0,y=0,z=.34)=>page.evaluate(p=>project(p),[x,y,z])
  const ready=()=>page.waitForFunction(()=>!document.querySelector('#save').disabled)
  const shot=async name=>{
    await page.waitForTimeout(250)
    await page.screenshot({path:'out/workbench/'+width+'-'+name+'.png'})
  }
  const click=async(...p)=>{
    const xy=await point(...p)
    if(width===390) await page.touchscreen.tap(...xy)
    else await page.mouse.click(...xy)
    await ready()
  }
  const button=text=>page.getByRole('button',{name:text,exact:true}).click()
  await shot('opening')
  const idle=await page.evaluate(()=>framesDrawn)
  await page.waitForTimeout(150)
  assert.equal(await page.evaluate(()=>framesDrawn),idle)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  if(width===1440&&process.argv.includes('--poster')){
    await page.locator('canvas').screenshot({path:'tools/site/workbench.jpg',quality:94,style:'aside {visibility:hidden}'})
  }
  const start=await depth()
  assert.ok(Math.abs(start-.34)<.01)
  await page.mouse.move(...await point())
  await page.waitForFunction(()=>bench.ring.visible)
  assert.ok(await page.evaluate(()=>bench.ring.scale.x===.18&&bench.ring.quaternion.w>.999))
  await shot('hover')
  const contrast=await page.evaluate(async()=>{
    // The generic button hover once hid this label.
    const rule=[...document.styleSheets].flatMap(s=>[...s.cssRules]).filter(r=>r.selectorText?.includes('button')&&r.selectorText.includes(':hover')&&r.style.color)
    const save=document.querySelector('#save')
    return rule.every(r=>!save.matches(r.selectorText.replaceAll(':hover','')))
  })
  assert.ok(contrast,'Hover must keep the Export label readable')
  await click()
  assert.equal(await depth(),undefined)
  await button('Undo')
  assert.equal(await depth(),start)
  await button('Redo')
  assert.equal(await depth(),undefined)
  if(width===1440){
    const download=page.waitForEvent('download')
    await button('Export STL')
    const file=await download
    assert.equal(file.suggestedFilename(),'three-sdf-link.stl')
    const bytes=await readFile(await file.path())
    checkMesh(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
    assert.match(await page.locator('#message').textContent(),/units .* triangles/)
  }
  await button('Reset')
  assert.equal(await depth(),start)
  await page.locator('canvas').focus()
  await page.keyboard.press('ArrowLeft')
  await page.waitForFunction(()=>bench.ring.visible)
  await page.keyboard.press('Enter')
  await ready()
  assert.ok(await page.locator('#undo').isEnabled())
  await button('Reset')
  await button('Pocket')
  await click()
  assert.ok(Math.abs(await depth()-.2)<.015)
  await button('Undo')
  await button('Add')
  await click()
  assert.ok(await depth()>start+.15)
  await button('Reset')
  await button('Drill')
  await page.locator('#size').fill('0.12')
  for(const y of [-.32,0,.32]) await click(0,y)
  await shot('cuts')
  await button('Reset')
  const geometry=new TorusKnotGeometry(1,.31,128,24).translate(3,4,5)
  const buffer=Buffer.from(writeBinarySTL({positions:geometry.attributes.position.array,indices:geometry.index.array}))
  const stl={name:'knot.stl',mimeType:'model/stl',buffer}
  if(width===390){
    const chooser=page.waitForEvent('filechooser')
    await button('Load STL')
    await (await chooser).setFiles(stl)
  }else await page.evaluate(data=>{
    const dt=new DataTransfer()
    dt.items.add(new File([Uint8Array.from(data)],'knot.stl'))
    window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt}))
  },[...buffer])
  await ready()
  assert.match(await page.locator('#message').textContent(),/knot.stl/)
  await shot('loaded')
  if(width===1440){
    const download=page.waitForEvent('download')
    await button('Export STL')
    const bytes=await readFile(await (await download).path())
    const {positions}=readBinarySTL(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
    const box=new Box3().setFromArray(positions)
    geometry.computeBoundingBox()
    for(const key of ['min','max']) assert.ok(box[key].distanceTo(geometry.boundingBox[key])<.06)
    await button('Flange')
    await ready()
    await page.emulateMedia({reducedMotion:'reduce'})
    await orbit(page,0)
    assert.ok(await page.locator('#undo').isDisabled())
    await button('Reset')
    await page.locator('#size').fill('0.07')
    for(let i=0;i<30;i++){
      const angle=i*Math.PI/15
      const x=.95*Math.cos(angle),y=.95*Math.sin(angle)
      await click(x,y,.225)
      assert.ok(await page.evaluate(([x,y])=>depth(x,y),[x,y])===undefined,'cut '+i)
    }
    await orbit(page,30)
  }
  await page.close()
  assert.deepEqual(errors,[])
}
try{
  browser=await launchBrowser()
  await test(1440,900)
  await test(390,844)
  const fallback=await open(390,844,true)
  assert.match(await fallback.locator('#message').textContent(),/needs WebGPU/)
  assert.ok(await fallback.locator('#poster').evaluate(img=>img.naturalWidth>0&&!img.hidden))
  assert.deepEqual(errors,[])
  console.log('Workbench passed')
}finally{
  await browser?.close()
  server.close()
}
