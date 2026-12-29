// Run after npm run showcase. Use the gallery's real player and WebGPU picker.
import {strict as assert} from 'node:assert'
import {launchBrowser} from '../browser.js'

const browser=await launchBrowser()
try{
  const page=await browser.newPage({viewport:{width:390,height:720},reducedMotion:'reduce'})
  page.setDefaultTimeout(120000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(new URL('../../dist/three-sdf-showcase.html#faultline',import.meta.url).href)
  await page.waitForFunction(()=>document.getElementById('notice').hidden)
  await page.locator('#quality').selectOption('320')
  const input=page.locator('canvas').first(), output=page.locator('canvas').last()
  const {width,height}=await input.boundingBox()
  const tap=(x,y)=>input.click({position:{x:x*width,y:y*height}})
  const orbit=async pixels=>{
    const {x,y}=await input.boundingBox()
    const start=x+.85*width
    await page.mouse.move(start,y+height/2)
    await page.mouse.down()
    await page.mouse.move(start-pixels,y+height/2)
    await page.mouse.up()
  }
  const scrub=t=>page.locator('#scrub').fill(String(t))
  const status=s=>page.waitForFunction(s=>document.getElementById('hint').textContent.startsWith(s),s)
  const edit=action=>page.locator('[data-action="'+action+'"]').click()
  const play=page.locator('#play')
  const paused=async()=>assert.equal(await play.getAttribute('aria-label'),'Play')

  await paused()
  assert.deepEqual(await page.locator('#edits button:visible').allTextContents(),['Clear','Replay'])
  const original=await output.screenshot()
  await scrub(2.02)
  const cut=await output.screenshot()
  await scrub(3.75)
  await tap(.5,.5)
  await status('Choose a floor')
  await paused()
  assert(!original.equals(await output.screenshot()),'A collapsed tower must rewind with the aiming band visible')

  // A failed first compilation should leave the next tap free to retry.
  await page.evaluate(()=>{
    const compile=GPUDevice.prototype.createComputePipelineAsync
    GPUDevice.prototype.createComputePipelineAsync=function(descriptor){
      if(descriptor.compute.entryPoint!=='pick')return compile.call(this,descriptor)
      GPUDevice.prototype.createComputePipelineAsync=compile
      return Promise.reject(new Error('Temporary picker failure'))
    }
  })
  await tap(.5,.45)
  await status('Temporary picker failure')
  await tap(.5,.45)
  await status('Cut selected')
  await paused()
  const selected=await output.screenshot()
  assert.equal(await page.locator('#time').textContent(),'2.02')
  assert(!selected.equals(cut),'Picking a new floor must move the cut')
  await scrub(3.75)
  const falling=await output.screenshot()
  await scrub(5.31)
  assert(!falling.equals(await output.screenshot()))
  await scrub(3.75)
  assert(falling.equals(await output.screenshot()),'Debris must rewind with the chosen floor')
  await edit('replay')
  assert.equal(await play.getAttribute('aria-label'),'Pause')
  await scrub(2.02)
  assert(selected.equals(await output.screenshot()),'Replay must keep the chosen plane')

  // The same screen point lands behind the relay at 2.15 radians of
  // yaw, and on a different visible floor at 0.70 radians.
  await scrub(0)
  await orbit(239)
  await tap(.5,.45)
  await status('Choose a floor')
  await paused()
  await scrub(2.02)
  assert(selected.equals(await output.screenshot()),'An occluded pick must preserve the chosen cut')
  await scrub(0)
  await orbit(78)
  await tap(.5,.45)
  await status('Cut selected')
  await paused()
  const angled=await output.screenshot()
  await page.locator('#reset').click()
  const straight=await output.screenshot()
  assert(!angled.equals(straight),'A paused selection must preserve the user orbit')
  assert(!selected.equals(straight),'The pick must use the displayed camera')

  await edit('clear')
  await paused()
  assert(original.equals(await output.screenshot()),'Clear must restore the original opening pose')

  // Cancel the next GPU pick before the promise settles.
  await page.evaluate(()=>{
    const canvas=document.querySelector('canvas'), up=canvas.onpointerup
    canvas.onpointerup=event=>{
      canvas.onpointerup=up
      window.pending=up(event)
      document.querySelector('[data-action=clear]').click()
    }
  })
  await tap(.5,.45)
  await page.evaluate(()=>window.pending)
  await scrub(2.02)
  assert(cut.equals(await output.screenshot()),'A late readback must not override Clear')
  await scrub(0)
  await tap(.01,.01)
  await status('Choose a floor')
  await tap(.47,.405)
  await status('Cut selected')
  await paused()
  assert(!selected.equals(await output.screenshot()),'Two different floors should produce distinct previews')
  // Start playback on press. The real player must resume the selected
  // shot after the asynchronous GPU query, without a second Replay click.
  await edit('clear')
  await input.evaluate(canvas=>{
    const down=canvas.onpointerdown
    canvas.onpointerdown=e=>{
      canvas.onpointerdown=down
      document.getElementById('play').click()
      down(e)
    }
  })
  await tap(.5,.45)
  await status('Cut selected')
  assert.equal(await play.getAttribute('aria-label'),'Pause')
  await scrub(2.02)
  assert(selected.equals(await output.screenshot()),'Playing and paused picks must select the same floor')
  assert.deepEqual(errors,[])
  console.log('Faultline floor selection passed')
}finally{await browser.close()}
