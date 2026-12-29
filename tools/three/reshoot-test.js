// Replace a real Three/SDF take. Compare only renders from the same device.
import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

const browser=await launchBrowser()
const {url,server}=await serve()
try{
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/reshoot-test.html',route=>route.fulfill({
    contentType:'text/html',body:`<!doctype html><script type="importmap">
    {"imports":{"three/webgpu":"./node_modules/three/build/three.webgpu.js","three/tsl":"./node_modules/three/build/three.tsl.js"}}
    </script>`
  }))
  await page.goto(url+'/tools/three/reshoot-test.html')
  await page.evaluate(async()=>{
    const {default:model}=await import('./aftershock.js')
    const draw=await model.mount()
    window.actions=draw.actions
    window.closeScene=draw.dispose
    window.prepare=(t,radius)=>draw.prepare(t,{values:[1,radius]})
    window.frame=t=>{
      draw(t,{width:160})
      return draw.canvas.toDataURL()
    }
  })
  const frame=t=>page.evaluate(t=>frame(t),t)
  const pick=()=>page.evaluate(()=>actions.slice([-.59,.2],[.56,.17]))
  const intact=await frame(0)
  const original=await frame(3.05)
  assert.deepEqual(await pick(),{time:0},'Late pick rewinds')
  assert.equal(await frame(0),intact)
  assert.equal(await page.evaluate(()=>actions.fire(0,.98)),false)
  assert.equal(await frame(3.05),original,'Miss replaced prior shot')
  await page.evaluate(()=>prepare(.42,.79))
  assert.deepEqual(await pick(),{time:1.96,replay:true})
  assert.equal(await frame(0),intact)
  const changed=await frame(3.05),mid=await frame(1.35)
  assert.ok(changed!==original)
  assert.deepEqual(await page.evaluate(()=>actions.replay()),{time:0,replay:true})
  assert.equal(await frame(0),intact)
  assert.equal(await frame(1.35),mid)
  assert.equal(await frame(3.05),changed)
  await page.evaluate(()=>prepare(0,.97))
  assert.equal(await page.evaluate(()=>{
    const pick=actions.fire(0,.11)
    actions.cancelPick()
    return pick
  }),false)
  assert.equal(await frame(3.05),changed,'Cancelled pick replaced recorded shot')
  await page.evaluate(()=>actions.clear())
  assert.deepEqual(await page.evaluate(()=>actions.replay()),{time:0})
  const clear=await frame(3.05)
  assert.ok(changed!==clear)
  await frame(0)
  assert.equal(await frame(3.05),clear,'Scrub restored cleared take')
  // Successive taps without an intervening frame must each replace,
  // rather than append to, the recorded contact list.
  await page.evaluate(()=>prepare(0,.77))
  const taps=await page.evaluate(async()=>[
    await actions.fire(0,.1),await actions.fire(0,.13)
  ])
  assert.ok(taps.every(result=>result.replay))
  assert.equal(await frame(0),intact,'A superseded bore leaked into the approach')
  const advanced=await page.evaluate(async()=>{
    const pending=actions.fire(0,.1)
    frame(3.05)
    return pending
  })
  assert.ok(advanced.replay)
  assert.equal(await frame(0),intact,'Advancing during readback left an earlier bore')
  await page.evaluate(()=>closeScene())
  assert.deepEqual(errors,[])
  console.log('A replacement cut rewound and replayed exactly. Miss, cancellation and Clear passed.')
}finally{server.close();await browser.close()}
