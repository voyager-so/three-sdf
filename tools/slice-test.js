// Render a complete line cut in one gesture. Run after npm run showcase.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
const browser=await launchBrowser()
try {
  const page=await browser.newPage({viewport:{width:1100,height:720},hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.setDefaultTimeout(120000)
  const canvas=page.locator('canvas').first(),output=page.locator('canvas').last()
  const edit=name=>page.locator('[data-action="'+name+'"]').click()
  const mode=name=>page.locator('#gesture').getByText(name,{exact:true}).click()
  const count=async n=>{
    await page.waitForFunction(n=>document.getElementById('hint').textContent==='Cuts · '+n,n)
  }
  for(const scene of ['breach','nocturne']) {
    await page.goto(new URL('../dist/three-sdf-showcase.html#'+scene,import.meta.url).href)
    await page.locator('#quality').selectOption('320')
    await page.waitForFunction(()=>document.querySelector('#notice').hidden)
    const sample=page.locator('#sample-cut')
    assert.equal(await sample.isVisible(),scene==='nocturne')
    if(scene==='nocturne'){
      await page.setViewportSize({width:390,height:844})
      const original=await output.screenshot()
      await page.locator('#scrub').fill('4.7')
      await canvas.evaluate(el=>el.dispatchEvent(new WheelEvent('wheel',{deltaY:-230})))
      await sample.tap()
      await count(1)
      assert.equal(await page.locator('#time').textContent(),'0.00')
      assert.equal(await page.locator('#controls output').textContent(),'0.77')
      assert.ok(await sample.isDisabled())
      const result=await output.screenshot()
      assert.ok(!result.equals(original))
      await edit('undo')
      await count(0)
      assert.ok(await sample.isDisabled(),'Cascade must preserve a redo branch')
      assert.ok(original.equals(await output.screenshot()))
      await edit('redo')
      await count(1)
      assert.ok(result.equals(await output.screenshot()))
      await edit('clear')
      assert.ok(await sample.isEnabled())
      await page.setViewportSize({width:1100,height:720})
      // Seeking in the same turn invalidates the pending GPU readback.
      await sample.evaluate(async button=>{
        const pending=button.onclick()
        document.querySelector('#scrub').dispatchEvent(new Event('input'))
        await pending
      })
      await edit('redo')
      await count(0)
      assert.ok(await sample.isEnabled())
    }
    await mode('Slice')
    assert.match(await canvas.getAttribute('aria-label'),/Drag to slice/)
    await edit('clear')
    const {x,y,width,height}=await canvas.boundingBox()
    const aim=(a,b)=>page.mouse.move(x+width*a,y+height*b)
    const start=async()=>{
      await aim(.25,.4)
      await page.mouse.down()
      await aim(.72,.52)
      assert.ok(await page.locator('#guide').isVisible())
    }
    const before=await output.screenshot()
    await start()
    await page.keyboard.press('Escape')
    await aim(.724,.52)
    await page.mouse.up()
    await count(0)
    assert.ok(before.equals(await output.screenshot()),'Cancelling a drag should leave the city unchanged')
    // Dispatch a second pointer in the same turn as the request so the
    // readback is guaranteed to be pending even on a fast adapter.
    await start()
    await canvas.evaluate(el=>{
      const up=el.onpointerup
      el.onpointerup=e=>{
        el.onpointerup=up
        const result=up(e)
        const next=type=>new PointerEvent(type,{
          pointerId:e.pointerId,clientX:type==='pointerdown'?10:330,clientY:220
        })
        el.onpointerdown(next('pointerdown'))
        el.onpointermove(next('pointermove'))
        up(next('pointerup'))
        return result
      }
    })
    await page.mouse.up()
    await count(1)
    const cut=await output.screenshot()
    assert.ok(!cut.equals(before))
    await edit('undo')
    await count(0)
    assert.ok(before.equals(await output.screenshot()),'Undo should remove the entire line')
    await edit('redo')
    await count(1)
    assert.ok(cut.equals(await output.screenshot()),'Redo should restore the whole line')
    await mode('Orbit')
    await page.keyboard.down('Shift')
    await aim(.5,.23)
    await page.mouse.down()
    await aim(.5,.71)
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await count(2)
    assert.ok(!cut.equals(await output.screenshot()))
    await edit('undo')
    await count(1)
    assert.ok(cut.equals(await output.screenshot()),'An earlier stroke must remain after Undo')
    await edit('clear')
    await count(0)
    assert.ok(before.equals(await output.screenshot()))
    assert.deepEqual(errors,[])
    console.log(scene,'slice, escape, grouped history, shortcut and clear passed')
  }
} finally {
  await browser.close()
}
