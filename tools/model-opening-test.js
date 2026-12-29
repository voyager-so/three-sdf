// Run after npm run build. Use the real player and control both completions
// independently, without relying on GPU speed or a large model import.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

const browser=await launchBrowser()
const {url,server}=await serve()
try {
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:{}}))
  const stub=(path,body)=>page.route(url+path,route=>route.fulfill({contentType:'text/javascript',body}))
  await stub('/examples/relic.js',`
    export default {title:'Original',duration:1}
    export async function openModel(){
      await new Promise(resolve=>window.finishImport=resolve)
      return {title:'Replacement',duration:1}
    }
  `)
  await stub('/dist/index.js',`
    export * from './index.js?real'
    export function createRenderer(){
      let title
      const queue={onSubmittedWorkDone(){
        if(!window.finishImport)return Promise.resolve()
        return new Promise(resolve=>window['release'+title]=resolve)
      }}
      return {
        device:{queue,lost:new Promise(()=>{})},
        compile(scene){
          const actions={
            fire(){return new Promise(done=>window.finishPick=done)},
            cancelPick(){window.finishPick(false)}
          }
          return Object.assign(()=>{title=scene.title},{actions,dispose(){}})
        }
      }
    }
  `)
  await page.goto(url+'/#relic')
  const ready=()=>page.waitForFunction(()=>document.querySelector('#notice').hidden)
  await ready()
  const canvas=page.locator('canvas').first()
  const original=await canvas.evaluate(el=>el.width)
  assert.ok(original>640)
  // Hold a pending PNG request inside one event loop turn. A seek must
  // cancel that request before the next animation frame can consume it.
  assert.deepEqual(await page.evaluate(()=>{
    const photo=document.getElementById('photo')
    const scrub=document.getElementById('scrub')
    scrub.dispatchEvent(new Event('input'))
    photo.click()
    const pending=photo.getAttribute('aria-busy')
    scrub.value='.25'
    scrub.dispatchEvent(new Event('input'))
    return [pending,photo.hasAttribute('aria-busy')]
  }),['true',false])
  // A press that straddles a seek must not fire into the new pose.
  await canvas.hover()
  await page.mouse.down()
  await page.locator('#scrub').fill('0.5')
  await page.mouse.up()
  assert.equal(await page.evaluate(()=>!!window.finishPick),false)
  await canvas.click()
  await page.waitForFunction(()=>window.finishPick && document.querySelector('canvas').width===640)
  assert.ok(await page.locator('#photo').isDisabled())
  await page.keyboard.press('Escape')
  await page.waitForFunction(width=>document.querySelector('canvas').width===width,original)
  assert.ok(await page.locator('#photo').isEnabled())
  await page.locator('#model').setInputFiles({name:'sample.stl',mimeType:'model/stl',buffer:Buffer.from('test')})
  await page.waitForFunction(()=>!!window.releaseOriginal)
  await page.evaluate(()=>window.finishImport())
  await page.waitForFunction(()=>document.querySelector('#title').textContent==='Replacement')
  await page.evaluate(()=>window.releaseOriginal())
  await page.waitForFunction(()=>!!window.releaseReplacement)
  const locked=()=>page.locator('#measure,#open,#save,#photo').evaluateAll(buttons=>buttons.map(b=>b.disabled))
  assert.ok(await page.locator('#notice').isVisible(),'Original frame dismissed the replacement notice')
  assert.deepEqual(await locked(),[true,true,true,true])
  await page.evaluate(()=>window.releaseReplacement())
  await ready()
  assert.deepEqual(await locked(),[false,false,false,false])
  assert.deepEqual(errors,[])
  console.log('Only the replacement model can complete its first frame')
} finally {
  server.close()
  await browser.close()
}
