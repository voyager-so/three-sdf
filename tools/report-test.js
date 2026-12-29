// Download from the packaged player. Keep the test draw small on software GPUs.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './browser.js'

// Mantle exercises the adapter with a small field. Use --aftershock for
// the full collapse, which can take many minutes on a software rasterizer.
const hybrid=process.argv.includes('--aftershock')?'aftershock':'mantle'
const browser=await launchBrowser()
try {
  for(const [bundle,scene,backend] of [['three-sdf','starter','webgpu'],['three-sdf-showcase',hybrid,'three-webgpu']]){
    const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:390,height:800}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await page.goto(new URL('../dist/'+bundle+'.html#'+scene,import.meta.url).href)
    await page.waitForFunction(()=>document.getElementById('notice').hidden&&!document.getElementById('measure').disabled,null,{timeout:150000})
    await page.locator('#quality').evaluate(select=>{
      select.add(new Option('Test','96'))
      select.value='96'
      select.dispatchEvent(new Event('change'))
    })
    const measure=page.locator('#measure'),link=page.locator('#report')
    page.on('console',m=>{if(m.text().startsWith('Sweep '))console.log(scene,m.text())})
    await page.locator('#hint').evaluate(hint=>{
      new MutationObserver(()=>{
        if(/ · [246]0 \/ 60$/.test(hint.textContent))console.log('Sweep '+hint.textContent)
      }).observe(hint,{childList:true})
    })
    await measure.click()
    await page.waitForFunction(()=>document.getElementById('measure').textContent==='Benchmark',null,{timeout:scene==='aftershock'?1200000:480000})
    assert.deepEqual(errors,[])
    assert.ok(await link.isVisible(),await page.locator('#hint').textContent())
    const [download]=await Promise.all([page.waitForEvent('download'),link.click()])
    assert.equal(download.suggestedFilename(),'three-sdf-'+scene+'-96.json')
    const data=JSON.parse(await readFile(await download.path(),'utf8'))
    assert.equal(data.format,'three-sdf/queue/1')
    assert.equal(data.width,96)
    assert.equal(data.height,60)
    assert.equal(data.scene,scene)
    assert.equal(data.backend,backend)
    assert.equal(data.warmup,6)
    assert.ok(data.opening.elapsedMs>=0)
    assert.ok(data.opening.width>0)
    assert.equal(data.opening.quality,backend==="webgpu"?"full":"scene")
    assert.equal(data.imported,false)
    assert.equal(data.frames.length,60)
    data.frames.forEach(({seconds},i)=>assert.equal(seconds,i/60*data.duration))
    const ms=data.frames.map(f=>f.elapsedMs).sort((a,b)=>a-b)
    assert.equal(ms[29],data.p50)
    assert.equal(ms[56],data.p95)
    assert.equal(data.within60Hz,ms.filter(t=>t<=1000/60).length)
    assert.equal(await page.locator('#time').textContent(),'0.00')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await measure.evaluate(button=>{button.click(); button.click()})
    await page.waitForFunction(()=>document.getElementById('measure').textContent==='Benchmark')
    assert.ok(await link.isHidden())
    assert.deepEqual(errors,[])
    console.log(scene,data.adapter,'p50',data.p50,'p95',data.p95)
    await page.close()
  }
}finally{await browser.close()}
