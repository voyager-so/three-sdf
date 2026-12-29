// Run after npm run site. The preview is served under /dist/site/ on localhost.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

const {url,server}=await serve()
const base=url+'/dist/site/'
let browser
await mkdir('out/launch',{recursive:true})

async function monitor(page) {
  const requests=[],errors=[]
  page.setDefaultTimeout(12000)
  await page.route(/^https?:/,route=>route.request().url().startsWith(base)
    ? route.continue() : route.abort())
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  page.on('requestfailed',req=>errors.push(req.url()+' '+req.failure()?.errorText))
  page.on('response',res=>{if(res.status()>=400)errors.push(res.status()+' '+res.url())})
  page.on('request',req=>requests.push(req.url()))
  return {requests,clean(){
    assert.deepEqual(errors,[])
    assert.ok(requests.every(url=>url.startsWith(base)),'Request left the site subpath')
  }}
}

async function nonblank(page,locator) {
  const png=await locator.screenshot({animations:'disabled'})
  const colors=await page.evaluate(async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=64
    const ctx=canvas.getContext('2d')
    ctx.drawImage(img,0,0,64,64)
    const {data:pixels}=ctx.getImageData(0,0,64,64)
    const colors=new Set()
    for(let i=0;i<pixels.length;i+=4) colors.add((pixels[i]>>4)*256+(pixels[i+1]>>4)*16+(pixels[i+2]>>4))
    return colors.size
  },png.toString('base64'))
  assert.ok(colors>24,'Canvas shows too few distinct colors: '+colors)
}
async function noOverflow(page) {
  const layout=await page.evaluate(()=>({
    width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    elements:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth)
      .map(el=>el.tagName+(el.id?'#'+el.id:'')).slice(0,12)
  }))
  assert.ok(layout.scrollWidth<=layout.width,'Horizontal page overflow '+JSON.stringify(layout))
}

try {
  browser=await launchBrowser()
  for(const [width,height] of [[390,844],[1440,900]]){
    for(const colorScheme of ['light','dark']){
      const page=await browser.newPage({viewport:{width,height},colorScheme,reducedMotion:'reduce'})
      const log=await monitor(page)
      await page.goto(base)
      assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),
        'https://voyager-so.github.io/three-sdf/')
      assert.equal(await page.getByRole('link',{name:'GitHub',exact:true}).getAttribute('href'),
        'https://github.com/voyager-so/three-sdf')
      assert.equal(await page.locator('#install').textContent(),'npm i three@0.188 three-sdf')
      assert.match(await page.locator('#snippet').textContent(),/import \{ createSDFMesh \} from 'three-sdf\/mesh'/)
      assert.equal(await page.locator('h1').textContent(),'three-sdf')
      for(const tag of ['property="og:image"','name="twitter:image"']){
        assert.equal(await page.locator('meta['+tag+']').getAttribute('content'),
          'https://voyager-so.github.io/three-sdf/social.jpg')
      }
      assert.equal(await page.locator('meta[name="twitter:card"]').getAttribute('content'),'summary_large_image')
      const cards=page.locator('.grid a')
      assert.equal(await cards.count(),12)
      for(const card of await cards.all()){
        const id=(await card.getAttribute('href')).split('/#')[1]
        assert.equal(await card.locator('img').getAttribute('data-clip'),'./images/'+id+'.webp')
      }
      const bench=page.getByRole('link',{name:/Open Workbench/})
      assert.equal(await bench.getAttribute('href'),'./workbench.html')
      const video=page.locator('video')
      assert.equal(await page.locator('#play').textContent(),'Play video')
      await noOverflow(page)
      await nonblank(page,video)
      await cards.evaluateAll(links=>Promise.all(links.map(link=>{
        const img=link.querySelector('img')
        img.loading='eager'
        return img.decode()
      })))
      assert.ok(!log.requests.some(url=>url.endsWith('.webp')),'Reduced motion downloaded clips')
      await page.screenshot({path:`out/launch/site-${width}-${colorScheme}.png`,fullPage:true})
      assert.ok(!log.requests.some(url=>url.endsWith('.mp4')),'Reduced motion downloaded the hero video')
      assert.ok(log.requests.every(url=>!/\/chunks\//.test(url)),'Home loaded scene code')
      if(width===1440&&colorScheme==='dark'){
        const size=await page.evaluate(async()=>{
          const social=new Image()
          social.src='./social.jpg'
          await social.decode()
          return [social.naturalWidth,social.naturalHeight]
        })
        assert.deepEqual(size,[1200,630])
        const edit=await browser.newPage()
        const check=await monitor(edit)
        await edit.goto(new URL(await bench.getAttribute('href'),base).href)
        await edit.waitForFunction(()=>!document.querySelector('#save').disabled)
        await nonblank(edit,edit.locator('canvas'))
        const download=edit.waitForEvent('download')
        await edit.locator('#save').click()
        assert.equal(await (await download).failure(),null)
        check.clean()
        await edit.close()
        await page.context().grantPermissions(['clipboard-read','clipboard-write'])
        for(const key of ['install','prompt']){
          await page.locator('[data-copy='+key+']').click()
          await page.waitForFunction(k=>document.querySelector('[data-copy='+k+']').textContent==='Copied',key)
          assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await page.locator('#'+key).textContent())
        }
        const copy=page.getByRole('button',{name:'Copy Three.js snippet'})
        await copy.focus()
        await page.keyboard.press('Enter')
        await page.waitForFunction(()=>document.querySelector('[data-copy=snippet]').textContent==='Copied')
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await page.locator('#snippet').textContent())
        await page.getByRole('link',{name:'Docs',exact:true}).click()
        assert.equal(await page.locator('h1').textContent(),'Documentation')
        assert.equal(await page.getByRole('link',{name:'Import',exact:true}).getAttribute('href'),
          'https://github.com/voyager-so/three-sdf/blob/HEAD/docs/stl.md')
      }
      log.clean()
      await page.close()
    }
  }
  console.log('Landing renders at 390 and 1440 px in light and dark, with reduced motion, copy and docs')

  const gallery=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'})
  const hosted=await monitor(gallery)
  await gallery.goto(base)
  const ids=await gallery.locator('.grid a').evaluateAll(cards=>cards.map(a=>a.hash))
  await gallery.getByRole('link',{name:/Explore the gallery/}).click()
  const start=hosted.requests.indexOf(base+'gallery/')
  assert.ok(start>0)
  const tabs=await gallery.locator('nav a').evaluateAll(links=>links.map(a=>a.hash))
  assert.equal(new Set(ids).size,12)
  for(const id of ids) assert.ok(tabs.includes(id),'No gallery tab for '+id)
  const surface=gallery.locator('.surface canvas').last()
  await gallery.locator('#notice').waitFor({state:'hidden'})
  await noOverflow(gallery)
  await nonblank(gallery,surface)
  const meridian=gallery.getByRole('link',{name:'Meridian',exact:true})
  assert.ok(!hosted.requests.slice(start).some(url=>/\/chunks\/meridian-/.test(url)))
  await meridian.focus()
  await gallery.keyboard.press('Enter')
  await gallery.waitForFunction(()=>document.querySelector('#title').textContent.startsWith('Meridian'))
  await gallery.locator('#notice').waitFor({state:'hidden'})
  await nonblank(gallery,surface)
  assert.ok(hosted.requests.slice(start).some(url=>/\/chunks\/meridian-/.test(url)))
  const source=await gallery.locator('#source').getAttribute('href')
  assert.match(await gallery.evaluate(path=>fetch(path).then(r=>r.text()),source),/^\/\/ --- tools\/three\/meridian\.js ---/)
  await gallery.screenshot({path:'out/site-gallery-390.png',fullPage:true})
  await gallery.setViewportSize({width:1440,height:900})
  await noOverflow(gallery)
  await gallery.screenshot({path:'out/site-gallery-1440.png',fullPage:true})
  await gallery.goto(base)
  await gallery.locator('.grid a[href="./gallery/#relic"]').click()
  await gallery.locator('#notice').waitFor({state:'hidden'})
  assert.equal(await gallery.locator('nav [aria-current]').getAttribute('href'),'#relic')
  await nonblank(gallery,gallery.locator('.surface canvas').first())
  hosted.clean()
  await gallery.close()
  console.log('Gallery switches from Mantle to Meridian by keyboard and loads the scene and source on demand')

  const fallback=await browser.newPage({viewport:{width:390,height:844}})
  const unavailable=await monitor(fallback)
  await fallback.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}))
  await fallback.goto(base)
  await fallback.waitForFunction(()=>document.querySelector('video').currentTime>.1)
  await fallback.screenshot({path:'out/site-fallback-390.png',fullPage:true})
  await fallback.getByRole('link',{name:/Explore the gallery/}).click()
  await fallback.getByRole('link',{name:'Orrery',exact:true}).click()
  const poster=fallback.locator('.poster img')
  await fallback.waitForFunction(()=>{
    const img=document.querySelector('.poster img')
    return img.src.endsWith('/orrery.jpg')&&img.complete&&img.naturalWidth>0
  })
  assert.ok(await poster.isVisible())
  assert.match(await fallback.locator('#notice').textContent(),/WebGPU is unavailable.*still image/)
  assert.ok(unavailable.requests.every(url=>!/(mantle|orrery)-.*\.js$/.test(url)))
  await noOverflow(fallback)
  unavailable.clean()
  console.log('Landing plays its video and the gallery shows stills without WebGPU')

  const playback=await browser.newPage({viewport:{width:390,height:680}})
  const playbackLog=await monitor(playback)
  await playback.goto(base)
  const playing=()=>playback.waitForFunction(()=>{const v=document.querySelector('video');return !v.paused&&v.currentTime>.1})
  const paused=()=>playback.waitForFunction(()=>document.querySelector('video').paused)
  await playing()
  const clips=()=>playbackLog.requests.filter(url=>url.endsWith('.webp'))
  assert.equal(clips().length,0)
  await playback.setViewportSize({width:1440,height:900})
  await playback.waitForTimeout(250)
  assert.equal(clips().length,0)
  await playback.setViewportSize({width:390,height:680})
  await playback.locator('.grid a').first().scrollIntoViewIfNeeded()
  await playback.waitForFunction(()=>document.querySelector('.grid img').src.endsWith('.webp'))
  await playback.locator('.grid img').first().evaluate(img=>img.decode())
  assert.ok(clips().length>0&&clips().length<12)
  await playback.evaluate(()=>{
    const space=document.createElement('div')
    space.style.height='100vh'
    document.body.append(space)
    window.scrollTo(0,document.documentElement.scrollHeight)
  })
  await paused()
  await playback.evaluate(()=>window.scrollTo(0,0))
  await playing()
  await playback.locator('#play').click()
  await paused()
  assert.equal(await playback.locator('#play').textContent(),'Play video')
  await playback.locator('#play').click()
  await playing()
  await playback.emulateMedia({reducedMotion:'reduce'})
  await paused()
  assert.ok(await playback.locator('.grid img').evaluateAll(images=>images.every(img=>img.src.endsWith('.jpg'))))
  playbackLog.clean()
  console.log('Hero video pauses offscreen and on request, resumes on return and honors reduced motion')
} finally {
  await browser?.close()
  server.close()
}
