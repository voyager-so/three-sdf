// Run after npm run build. No server or network access required.
import { strict as assert } from 'node:assert'
import {readFile} from 'node:fs/promises'
import {readBinarySTL,bakeMesh} from '../dist/stl.js'
import {launchBrowser} from './browser.js'

// Exercise both gallery navigation lengths with their actual scene controls.
async function checkLayout(page) {
  for (const [width,height] of [[320,568],[568,320],[844,390],[768,1024],[1024,768],[1280,720],[1440,900],[390,720]]) {
    await page.setViewportSize({width,height})
    const result=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect()
      const scene=bounds('canvas'), scrub=bounds('#scrub')
      const controls=document.querySelectorAll('#play,#reset,#photo,#edits:not([hidden]) button,#sample-cut:not([hidden]),#controls input')
      return {
        width:document.documentElement.scrollWidth,
        aspect:scene.width/scene.height,
        visible:scene.top>=0 && scene.bottom<=scrub.top && scrub.bottom<=innerHeight && scrub.width>=64,
        touch:[...controls].every(el=>{
          const r=el.getBoundingClientRect()
          return r.width>=44 && r.height>=44 && r.bottom<=innerHeight && r.right<=innerWidth
        })
      }
    })
    const size=width+'×'+height
    assert.equal(result.width,width,'Page must not scroll sideways at '+size)
    assert.ok(Math.abs(result.aspect-1.6)<.001,'Preserve the camera aspect at '+size)
    assert.ok(result.visible,'Canvas and timeline should both fit at '+size)
    assert.ok(result.touch,'Scene controls must stay visible and touchable at '+size)
  }
}

// Exercise the actual offline download, including reusing a presented
// canvas after a lens accumulation or a Three.js hybrid frame.
async function checkPhoto(page, name) {
  await page.locator('#quality').selectOption('320')
  const snap=async seek=>{
    const download=page.waitForEvent('download')
    await page.evaluate(seek=>{
      const scrub=document.getElementById('scrub')
      if(seek){
        scrub.value='1.38'
        scrub.dispatchEvent(new Event('input'))
      }
      document.getElementById('photo').click()
    },seek)
    const file=await download
    assert.equal(file.suggestedFilename(),name+'-1.380s.png')
    return readFile(await file.path())
  }
  const first=await snap(true)
  assert.equal(first.readUInt32BE(16),320)
  assert.equal(first.readUInt32BE(20),200)
  assert.ok(first.length>3500,'Expected a scene, not a cleared WebGPU canvas')
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  assert.ok(first.equals(await snap(false)),'Saving a settled frame should preserve every pixel')
}

const browser = await launchBrowser()
try {
  const page = await browser.newPage({viewport:{width:390,height:720},reducedMotion:'reduce'})
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
  const only = process.argv.find(x=>x.startsWith('--only='))?.slice(7)
  const file = process.argv.includes('--showcase') ? '../dist/three-sdf-showcase.html' : '../dist/three-sdf.html'
  await page.goto(new URL(file+(only ? '#'+only : ''), import.meta.url).href)
  if(only) assert.equal(await page.locator('nav a[href="#'+only+'"]').count(),1)
  for (const link of await page.locator('nav a').all()) {
    const hash = await link.getAttribute('href')
    if(only && hash!=='#'+only) continue
    await link.click()
    await page.waitForFunction(h => document.querySelector('#notice').hidden &&
      document.querySelector('a[aria-current]').hash===h, hash)
    const result = await page.evaluate(() => {
      const update = (el,value) => {
        el.value = value
        el.dispatchEvent(new Event('input'))
      }
      update(document.querySelector('#scrub'), '4.7')
      const slider = document.querySelector('#controls input')
      update(slider, slider.max)
      return {
        time:document.querySelector('#time').textContent,
        value:slider.nextSibling.value, expected:Number(slider.max).toFixed(2),
        width:document.body.scrollWidth, source:document.querySelector('#source').href
      }
    })
    assert.equal(result.time,'4.70')
    assert.equal(result.value,result.expected)
    assert.equal(result.width,390)
    assert.match(result.source,/^blob:/)
    // Force a completed frame before changing scenes.
    const output = page.locator('canvas').last()
    await output.screenshot()
    if(hash==='#aftershock'){
      const scrub=page.locator('#scrub')
      const edit=name=>page.locator('[data-action="'+name+'"]').click()
      await page.locator('#quality').selectOption('320')
      await page.getByRole('slider',{name:'Dolly'}).fill('1')
      await scrub.fill('0')
      const intact=await output.screenshot()
      await page.locator('#gesture').getByText('Slice',{exact:true}).click()
      const {x,y,width,height}=await page.locator('canvas').first().boundingBox()
      await page.mouse.move(x+.2*width,y+.4*height)
      await page.mouse.down()
      await page.mouse.move(x+.78*width,y+.42*height)
      await page.mouse.up()
      await page.waitForFunction(()=>document.getElementById('hint').textContent.includes('Cut recorded') &&
        document.getElementById('time').textContent==='1.96')
      assert.equal(await page.locator('#play').getAttribute('aria-label'),'Play')
      const cut=await output.screenshot()
      await scrub.fill('0')
      assert.ok(intact.equals(await output.screenshot()),'Rewinding the take must restore the skyline')
      await scrub.fill('1.96')
      assert.ok(cut.equals(await output.screenshot()),'Scrubbing must reproduce the user cut')
      await edit('replay')
      assert.equal(await page.locator('#play').getAttribute('aria-label'),'Pause')
      await edit('clear')
      await scrub.fill('1.96')
      assert.ok(!cut.equals(await output.screenshot()),'Clearing must erase the recorded gesture')
    }
    if(hash==='#meridian'){
      const depth=page.getByRole('slider',{name:'Scan depth'})
      await page.locator('#quality').selectOption('320')
      await page.waitForFunction(()=>document.querySelector('#size').textContent.startsWith('320 '))
      const bike=await output.screenshot()
      // Look inside the bike, clear of the moving scanner and stand.
      const {x,y,width,height}=await output.boundingBox()
      const clip={x:x+.4*width,y:y+.36*height,width:.2*width,height:.18*height}
      const shell=await page.screenshot({clip})
      await depth.fill('0.65')
      const section=await output.screenshot()
      assert.ok(!shell.equals(await page.screenshot({clip})),'The scanner must open the motorcycle')
      await page.locator('#scrub').fill('1.38')
      assert.ok(!section.equals(await output.screenshot()),'The scanner must follow the moving field')
      await page.locator('#scrub').fill('4.7')
      assert.ok(section.equals(await output.screenshot()),'Return to the same section through the gyroid')
      await depth.fill('1.18')
      assert.ok(bike.equals(await output.screenshot()),'Close the section without changing the vehicle')
    }
    if(hash==='#mantle'){
      const depth=page.getByRole('slider',{name:'Section depth'})
      await page.locator('#quality').selectOption('320')
      await page.locator('#scrub').fill('0')
      const exposed=await output.screenshot()
      await depth.fill('0.65')
      assert.ok(!exposed.equals(await output.screenshot()),'Section must occlude raster rails')
      await depth.fill('1.18')
      assert.ok(exposed.equals(await output.screenshot()),'Reopening must preserve the train pose')
      // At 3.90 the old control only shaved the far right corner of the slab.
      // Check the middle of the tunnel, away from that corner.
      await page.locator('#scrub').fill('3.90')
      await output.screenshot()
      const {x,y,width,height}=await output.boundingBox()
      const clip={x:x+.4*width,y:y+.6*height,width:.2*width,height:.2*height}
      const tunnel=await page.screenshot({clip})
      await depth.fill('0.65')
      await output.screenshot()
      assert.ok(!tunnel.equals(await page.screenshot({clip})),'Section must reach the tunnel even at 3.90')
    }
    if(hash==='#faultline') {
      const scrub=page.locator('#scrub')
      await page.locator('#quality').selectOption('320')
      await scrub.fill('3.75')
      const falling=await output.screenshot()
      await scrub.fill('1.40')
      assert.ok(!falling.equals(await output.screenshot()),'Separation must change the frame')
      await scrub.fill('5.31')
      assert.ok(!falling.equals(await output.screenshot()),'Impact must change the frame')
      await scrub.fill('3.75')
      assert.ok(falling.equals(await output.screenshot()),'The falling crown and debris must rewind together')
    }
    if(hash==='#relic') {
      const picker=page.locator('#model')
      const submit=buffer=>picker.setInputFiles({name:'gem.stl',mimeType:'model/stl',buffer})
      await submit(Buffer.alloc(76))
      await page.waitForFunction(()=>document.getElementById('hint').textContent.includes('binary STL'))
      const mesh=Buffer.alloc(84+4*50)
      mesh.writeUInt32LE(4,80)
      const corners=[[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]]
      for(let i=0;i<4;i++){
        corners.filter((_,k)=>k!==i).flat().forEach((x,j)=>mesh.writeFloatLE(x,96+50*i+4*j))
      }
      // Cancel on the first progress event, while a real conversion
      // owns the worker. Reset must keep its own title and benchmark.
      await page.evaluate(()=>{
        const notice=document.getElementById('notice')
        const observe=new MutationObserver(()=>{
          if (!notice.textContent.includes('%')) return
          observe.disconnect()
          window.conversionLocked=document.getElementById('measure').disabled
          document.getElementById('restore').click()
        })
        observe.observe(notice,{childList:true})
      })
      await submit(mesh)
      await page.waitForFunction(()=>window.conversionLocked!==undefined&&
        document.getElementById('notice').hidden)
      assert.ok(await page.evaluate(()=>window.conversionLocked))
      assert.ok(await page.locator('#measure').isEnabled())
      assert.match(await page.locator('#title').textContent(),/cutaway/)
      await submit(mesh)
      await page.waitForFunction(()=>document.getElementById('notice').hidden &&
        document.getElementById('title').textContent.includes('gem.stl'))
      await output.screenshot()
      // The tetrahedron covers the origin. After a through-hole the same
      // ray must miss, including after a redo or a seek away and back.
      const hint=expected=>page.waitForFunction(s=>document.getElementById('hint').textContent.startsWith(s),expected)
      const tap=async expected=>{await output.click();await hint(expected)}
      const edit=action=>page.locator('[data-action="'+action+'"]').click()
      await tap('Cuts · 1')
      await tap('Aim at solid')
      await edit('undo')
      await hint('Cuts · 0')
      await edit('redo')
      await hint('Cuts · 1')
      await page.locator('#scrub').fill('1.4')
      await page.locator('#scrub').fill('0')
      await tap('Aim at solid')
      await edit('clear')
      await hint('Cuts · 0')
      await tap('Cuts · 1')
      // Exercise the actual local download, including cancellation.
      const save=page.locator('#save')
      const downloads=[]
      const record=download=>downloads.push(download.suggestedFilename())
      page.on('download',record)
      await page.locator('#detail').selectOption('96')
      await page.evaluate(()=>{
        const button=document.getElementById('save')
        button.click()
        button.click()
      })
      assert.equal(await save.textContent(),'Export STL')
      const choices=[['40','relic-40.stl'],['40-cubes','relic-40-compact.stl']]
      let previousSize=Infinity
      for(const [choice,name] of choices){
        await page.locator('#detail').selectOption(choice)
        const [download]=await Promise.all([page.waitForEvent('download'),save.click()])
        assert.equal(download.suggestedFilename(),name)
        const bytes=await readFile(await download.path())
        assert.ok(bytes.length<previousSize,'Compact export should reduce this fixture')
        previousSize=bytes.length
        const exported=readBinarySTL(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
        // The center ray just passed through this tetrahedron. Re-bake the
        // actual binary STL to verify the cut survived mesh extraction.
        const grid=bakeMesh(exported,{resolution:30})
        function sample(point){
          const [x,y,z]=point.map((v,k)=>Math.round((v-grid.origin[k])/grid.spacing))
          return grid.distances[x+grid.size[0]*(y+grid.size[1]*z)]
        }
        assert.ok(sample([0,0,0])>0,'Missing drill in exported geometry')
        assert.ok(grid.distances.some(d=>d<0))
        await download.delete()
      }
      page.off('download',record)
      assert.deepEqual(downloads,choices.map(([,name])=>name))
      await page.locator('#restore').click()
      await page.waitForFunction(()=>document.getElementById('notice').hidden &&
        document.getElementById('title').textContent.includes('cutaway'))
      await edit('redo')
      await hint('Cuts · 0')
    }
    const district=hash==='#breach'||hash==='#nocturne'
    if(hash==='#city'||district) {
      const button = action => page.locator('[data-action="'+action+'"]').click()
      const scripted=await output.screenshot()
      await page.locator('#scrub').fill('0')
      await output.screenshot()
      await button('undo')
      await button('redo')
      await page.locator('#scrub').fill('4.7')
      assert.ok(scripted.equals(await output.screenshot()),'Empty history should preserve scripted playback')
      await button('clear')
      if(hash==='#nocturne'){
        // The wide opening puts the river in front of a solid tower.
        // The telephoto close-up at 4.7s crops out the river.
        await page.locator('#scrub').fill('0')
        const river=await output.screenshot()
        const canvas=page.locator('canvas').first()
        const {width,height}=await canvas.boundingBox()
        await canvas.click({position:{x:width*.5,y:height-4}})
        await page.waitForFunction(()=>document.getElementById('hint').textContent.includes('Aim'))
        assert.ok(river.equals(await output.screenshot()),'Water must not drill the reflected skyline')
        await page.locator('#scrub').fill('4.7')
      }
      const before = await output.screenshot()
      if(district){
        await page.locator('canvas').first().click({position:{x:5,y:5}})
        await page.waitForFunction(()=>document.getElementById('hint').textContent.includes('Aim'))
        assert.ok(before.equals(await output.screenshot()),'Sky clicks should leave the scene unchanged')
        // Interrupt the real GPU query in the same event, before its promise
        // can settle. Redo reads the editor count even if the hint was stale.
        for(const action of ['play','space','scrub']){
          await page.evaluate(action=>{
            const canvas=document.querySelector('canvas'),up=canvas.onpointerup
            canvas.onpointerup=event=>{
              canvas.onpointerup=up
              window.shot=up(event)
              if(action==='play') document.getElementById('play').click()
              if(action==='space') document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}))
              if(action==='scrub'){
                const range=document.getElementById('scrub')
                range.value='4.6'
                range.dispatchEvent(new Event('input'))
              }
            }
          },action)
          await page.locator('canvas').first().click()
          await page.evaluate(()=>window.shot)
          await button('redo')
          assert.equal(await page.locator('#hint').textContent(),'Cuts · 0',action+' should discard the pending shot')
        }
        await page.locator('#scrub').fill('4.7')
        assert.ok(before.equals(await output.screenshot()),'Scrubbing back should restore the exact frame')
      }
      await page.locator('canvas').first().click()
      if(district) await page.waitForFunction(()=>document.getElementById('hint').textContent==='Cuts · 1')
      const after = await output.screenshot()
      assert.ok(!before.equals(after),'Center tap should drill a visible hole')
      await button('undo')
      assert.ok(before.equals(await output.screenshot()),'Undo should restore the city')
      await button('redo')
      assert.ok(after.equals(await output.screenshot()),'Redo should restore the bore')
      await button('replay')
      await page.waitForFunction(()=>document.getElementById('play').getAttribute('aria-label')==='Pause')
    }
    if(['#starter','#bloom','#meridian'].includes(hash)) await checkPhoto(page,hash.slice(1))
    if(hash==='#starter'||district) {
      await page.locator('#quality').selectOption('320')
      await checkLayout(page)
      await page.locator('#quality').selectOption('auto60')
    }
    assert.deepEqual(errors,[])
    console.log(hash, 'passed')
  }
} finally {
  await browser.close()
}
