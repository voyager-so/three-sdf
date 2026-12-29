// Switch scenes during shader validation. Both modules use the real WebGPU
// compiler, but only the current scene should request a render pipeline.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'

const browser=await launchBrowser()
try{
  const page=await browser.newPage({viewport:{width:390,height:720},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(()=>{
    const info=GPUShaderModule.prototype.getCompilationInfo
    const pipeline=GPUDevice.prototype.createRenderPipelineAsync
    const gate=new Promise(resolve=>window.release=resolve)
    let first
    window.stale=0
    GPUShaderModule.prototype.getCompilationInfo=async function(){
      const result=await info.call(this)
      if(!first){
        first=this
        window.validated=true
        await gate
      }
      return result
    }
    GPUDevice.prototype.createRenderPipelineAsync=function(config){
      if(config.fragment?.module===first)window.stale++
      return pipeline.call(this,config)
    }
  })
  await page.goto(new URL('../dist/three-sdf.html#bloom',import.meta.url).href)
  await page.waitForFunction(()=>window.validated)
  await page.locator('nav a[href="#starter"]').click()
  await page.waitForFunction(()=>document.getElementById('notice').hidden &&
    document.querySelector('a[aria-current]').hash==='#starter')
  await page.evaluate(async()=>{
    window.release()
    await new Promise(requestAnimationFrame)
  })
  assert.equal(await page.evaluate(()=>window.stale),0)
  assert.ok(await page.locator('#measure').isEnabled())
  assert.deepEqual(errors,[])
  console.log('Rapid switch skipped the stale WebGPU pipeline and presented Starter')
}finally{await browser.close()}
