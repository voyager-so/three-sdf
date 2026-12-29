// Run after npm run build. Exercise the installed Three adapter with a
// deterministic clock. The editable field and all queries run on WebGPU.
import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

const browser=await launchBrowser()
const {url,server}=await serve()
try{
  const page=await browser.newPage({reducedMotion:'no-preference'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/collapse-test.html',route=>route.fulfill({
    contentType:'text/html',body:`<!doctype html><script type="importmap">
    {"imports":{"three/webgpu":"./node_modules/three/build/three.webgpu.js","three/tsl":"./node_modules/three/build/three.tsl.js"}}
    </script>`
  }))
  await page.goto(url+'/tools/three/collapse-test.html')
  await page.evaluate(async()=>{
    const {default:model}=await import('./nocturne.js')
    const draw=await model.mount()
    let now=0,offset=0
    performance.now=()=>now+offset
    window.background=ms=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      offset+=ms
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    }
    window.actions=draw.actions
    const {from,to,radius}=actions.sampleCut
    window.closeScene=draw.dispose
    window.frame=ms=>{
      now=ms
      draw(0,{width:192,values:[radius]})
      return draw.canvas.toDataURL()
    }
    window.all=()=>actions.slice(from,to)
    window.high=()=>actions.fire(0,.55)
  })
  const frame=t=>page.evaluate(t=>frame(t),t)
  const count=()=>page.evaluate(()=>[actions.count,actions.severed,actions.active])
  const undo=()=>page.evaluate(()=>actions.undo())
  const redo=()=>page.evaluate(()=>actions.redo())
  const original=await frame(0)
  assert(await page.evaluate(()=>high()),'The apex must be pickable initially')
  await undo()
  assert(original===await frame(10))
  await page.evaluate(()=>actions.clear())
  assert(await page.evaluate(()=>all()))
  await frame(100)
  assert.deepEqual(await count(),[1,0,true])
  await redo()
  await frame(120)
  assert.deepEqual(await count(),[1,0,true],'Redo must not detach crowns before the swipe reaches them')
  const falling=await frame(620)
  assert.deepEqual(await count(),[1,3,true])
  assert.equal(await page.evaluate(()=>high()),false)
  await page.evaluate(()=>background(5000))
  assert(falling===await frame(620),'A hidden tab must not consume the fall')
  assert(falling!==await frame(980),'The falling floors should move')
  const settled=await frame(3100)
  assert.deepEqual(await count(),[1,3,false])
  assert.equal(await page.evaluate(()=>high()),false,'The fallen crown must no longer intercept a shot')
  await undo()
  assert(original===await frame(3200))
  await redo()
  assert(settled===await frame(3300))
  await undo()
  await frame(3400)
  assert(await page.evaluate(()=>actions.slice([-.07,.3],[.07,.3])))
  const slicing=await frame(3410)
  await redo()
  assert(slicing===await frame(3410),'Redo must not advance a replacement stroke or restore its discarded branch')
  await frame(6400)
  assert.deepEqual(await count(),[1,0,false],'A short replacement stroke must discard the collapse')
  await page.evaluate(()=>actions.clear())
  assert(original===await frame(6500))
  await page.emulateMedia({reducedMotion:'reduce'})
  const stills=[]
  for(const [i,range] of [[.2,.36],[.4,.58],[.6,.85]].entries()){
    assert(await page.evaluate(([x,y])=>actions.slice([2*x-1,.2],[2*y-1,.2]),range))
    stills.push(await frame(6600+i))
    assert.deepEqual(await count(),[i+1,i+1,false])
  }
  await undo()
  assert(stills[1]===await frame(6700),'Undo should restore lighting on the unaffected towers')
  assert.deepEqual(await count(),[2,2,false])
  await redo()
  assert(stills[2]===await frame(6750),'Redo should restore the same emergency lights')
  await page.evaluate(()=>actions.replay())
  assert(original===await frame(6800))
  const sweep=([x,y])=>page.evaluate(([x,y])=>actions.slice([x,.2],[y,.2]),[x,y])
  await page.evaluate(()=>actions.clear())
  assert(await sweep([-.22,0]))
  const half=await frame(6900)
  assert.deepEqual(await count(),[1,0,false])
  assert(await sweep([-.03,.21]))
  const joined=await frame(7000)
  assert.deepEqual(await count(),[2,1,false])
  await undo()
  assert(half===await frame(7100))
  await redo()
  assert(joined===await frame(7200))
  await undo()
  await undo()
  assert(original===await frame(7300))
  assert(await sweep([-.03,.21]))
  await frame(7400)
  assert.deepEqual(await count(),[1,0,false],'Discarded cuts must not help certify a collapse')
  await page.evaluate(()=>closeScene())
  assert.deepEqual(errors,[])
  console.log('Joined cuts, three independent collapses, blocked picks, grouped history, branch replacement and reduced motion passed')
}finally{server.close();await browser.close()}
