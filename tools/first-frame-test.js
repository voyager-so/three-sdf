// Hold the first WebGPU completion deliberately so cold and warm drivers
// exercise the same playback contract.
import {launchBrowser} from './browser.js'
import assert from 'node:assert/strict'
const browser=await launchBrowser()
try {
  const page=await browser.newPage({viewport:{width:390,height:720},reducedMotion:'no-preference'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    const done=GPUQueue.prototype.onSubmittedWorkDone
    const gate=new Promise(resolve=>window.startPlayback=resolve)
    window.samples=[]
    GPUQueue.prototype.onSubmittedWorkDone=function(){
      const completion=done.call(this)
      window.samples.push(document.getElementById('time').textContent)
      return window.samples.length===1 ? Promise.all([gate,completion]) : completion
    }
  })
  await page.goto(new URL('../dist/three-sdf.html#starter',import.meta.url).href)
  await page.waitForFunction(()=>window.samples.length)
  await page.evaluate(async()=>{
    for(let i=0;i<8;i++) await new Promise(requestAnimationFrame)
  })
  assert.deepEqual(await page.evaluate(()=>window.samples),['0.00'])
  assert.ok(await page.locator('#measure').isDisabled())
  assert.ok(await page.locator('#photo').isDisabled())
  await page.evaluate(()=>window.startPlayback())
  await page.waitForFunction(()=>window.samples.length>=3)
  const frames=await page.evaluate(()=>window.samples.slice(0,3).map(Number))
  assert.equal(frames[1],0)
  assert.ok(frames[2]>0)
  assert.ok(await page.locator('#measure').isEnabled())
  assert.ok(await page.locator('#photo').isEnabled())
  await page.locator('#photo').click()
  assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play')
  assert.deepEqual(errors,[])
  console.log('First frame remained at the opening time through deferred completion',frames)
} finally {
  await browser.close()
}
