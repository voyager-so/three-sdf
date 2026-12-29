// Run after npm run showcase. Exercise the bundled player without waiting for
// another animation frame between a seek and an edit or vice versa.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'

const browser=await launchBrowser()
try {
  const page=await browser.newPage({viewport:{width:320,height:568},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(new URL('../dist/three-sdf-showcase.html#breach',import.meta.url).href)
  await page.waitForFunction(()=>document.querySelector('#notice').hidden,null,{timeout:120000})
  const {x,y,width,height}=await page.locator('canvas').first().boundingBox()
  const tap=[x+width/2,y+height/2]
  const hint=()=>page.locator('#hint').textContent()
  // Hold the next frame so a seek followed by a tap tests the pending pose
  // regardless of how fast the browser can present it.
  await page.evaluate(()=>new Promise(resolve=>{
    const raf=window.requestAnimationFrame
    const held=[]
    window.requestAnimationFrame=callback=>{held.push(callback);resolve()}
    window.resumeFrames=()=>{
      window.requestAnimationFrame=raf
      held.forEach(callback=>raf(callback))
    }
  }))
  const counts=await page.evaluate(()=>{
    window.seek=t=>{
      const slider=document.querySelector('#scrub')
      slider.value=t
      slider.dispatchEvent(new Event('input'))
    }
    const edit=action=>{
      document.querySelector('[data-action="'+action+'"]').click()
      return document.querySelector('#hint').textContent
    }
    seek(4.7)
    const undo=edit('undo'),redo=edit('redo')
    edit('replay')
    seek(0)
    const reset=edit('undo')
    const canvas=document.querySelector('canvas'),up=canvas.onpointerup
    canvas.onpointerup=e=>{window.shot=up(e)}
    return [undo,redo,reset]
  })
  assert.deepEqual(counts,['Cuts · 3','Cuts · 4','Cuts · 0'])
  // The drawn pose has no cuts. Seek before starting a new tap so the pick
  // has to sync the selected pose, which already has one scripted cut.
  await page.evaluate(()=>seek(1.25))
  await page.mouse.click(...tap)
  await page.evaluate(()=>window.shot)
  assert.equal(await hint(),'Cuts · 2')

  await page.evaluate(()=>document.querySelector('[data-action=clear]').click())
  await page.mouse.move(...tap)
  await page.mouse.down()
  await page.evaluate(()=>seek(0))
  await page.mouse.up()
  await page.evaluate(()=>window.shot)
  assert.equal(await hint(),'Cuts · 0','Seek must cancel an uncommitted tap')

  // A later seek must still invalidate a pending query before it can carve.
  await page.evaluate(()=>{
    const canvas=document.querySelector('canvas'),up=canvas.onpointerup
    canvas.onpointerup=e=>{
      window.shot=up(e)
      seek(0)
    }
  })
  await page.mouse.click(...tap)
  await page.evaluate(()=>window.shot)
  await page.evaluate(()=>document.querySelector('[data-action=redo]').click())
  assert.equal(await hint(),'Cuts · 0','Seek must cancel a pick in flight')
  await page.evaluate(()=>window.resumeFrames())
  assert.deepEqual(errors,[])
  console.log('Seek, undo, redo, pick and cancellation passed')
} finally {
  await browser.close()
}
