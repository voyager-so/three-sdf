// Run after building a matching pair. The check uses actual WebGPU output.
import {launchBrowser} from '../browser.js'
import assert from 'node:assert/strict'
const browser=await launchBrowser()
try{
 const page=await browser.newPage({viewport:{width:1290,height:940}})
 page.setDefaultTimeout(150000)
 const errors=[]
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
 await page.addInitScript(()=>{
   const request=GPUAdapter.prototype.requestDevice
   GPUAdapter.prototype.requestDevice=async function(...args){
     const device=await request.apply(this,args)
     window.loseDevice=()=>device.destroy()
     return device
   }
 })
 await page.goto(new URL('../../dist/three-sdf-comparison.html',import.meta.url).href)
 await page.waitForFunction(()=>!document.getElementById('run').disabled||!document.getElementById('status').textContent.startsWith('Preparing'))
 assert.equal(await page.locator('#status').textContent(),'Ready')
 assert.deepEqual(errors,[])
 assert.equal(await page.locator('#order').textContent(),'A then B')
 await page.click('#reverse')
 await page.waitForURL(url=>url.searchParams.get('first')==='B')
 await page.waitForFunction(()=>!document.getElementById('run').disabled)
 assert.equal(await page.locator('#order').textContent(),'B then A')
 assert.equal(await page.locator('#save').isDisabled(),true)
 await page.selectOption('#width','192')
 await page.selectOption('#pairs','6')
 await page.click('#run')
 await page.waitForFunction(()=>!document.getElementById('save').disabled||document.getElementById('run').textContent==='Compare builds')
 console.log(await page.locator('#status').textContent(),await page.locator('#match').textContent())
 assert.deepEqual(errors,[])
 assert.match(await page.locator('#match').textContent(),/Identical/)
 const [d]=await Promise.all([page.waitForEvent('download'),page.click('#save')])
 const parts=[]
 for await(const chunk of await d.createReadStream())parts.push(chunk)
 const data=JSON.parse(Buffer.concat(parts))
 assert.deepEqual(data.drift,{frames:0,max:0,changedBytes:0,firstTime:null})
 assert.equal(data.pairedQueueRatio.method,'log-median')
 assert.equal(data.pairedQueueRatio.count,data.samples[0].filter((s,i)=>s.wall>0&&data.samples[1][i].wall>0).length)
 assert.equal(data.size.width,192)
 assert.equal(data.startup.order,'BA')
 assert.equal(data.startup.width,192)
 assert.equal(data.startup.height,120)
 assert.equal(data.startup.quality,1)
 assert.equal(data.startup.visible,true)
 assert.equal(data.startup.totalMs.length,2)
 data.startup.totalMs.forEach((t,i)=>assert(t>=data.compileMs[i]))
 assert.equal(data.samples.length,2)
 for(const samples of data.samples){
   assert.equal(samples.length,6)
   assert(samples.every(s=>s.wall>=0))
 }
 await page.setViewportSize({width:390,height:835})
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
 // A fast GPU can finish between Playwright's two separate click actions.
 const cancelling=await page.locator('#run').evaluate(button=>{
   button.click()
   const running=button.textContent==='Cancel'
   button.click()
   return running
 })
 assert.equal(cancelling,true)
 await page.waitForFunction(()=>document.getElementById('status').textContent.startsWith('Run cancelled'))
 assert.equal(await page.locator('#save').isDisabled(),true)
 assert.deepEqual(errors,[])
 await page.click('#run')
 await page.evaluate(()=>window.loseDevice())
 await page.waitForFunction(()=>document.getElementById('run').disabled&&document.getElementById('run').textContent==='Compare builds')
 for(const id of ['width','pairs','save','time','reverse'])assert(await page.locator('#'+id).isDisabled())
 assert.notEqual(await page.locator('#status').textContent(),'Ready')
}finally{await browser.close()}
