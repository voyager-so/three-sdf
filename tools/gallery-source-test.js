// After npm run showcase, browse the source of both galleries without WebGPU.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {launchBrowser} from './browser.js'
import {hybrids} from './scenes.js'

async function checkSource(page,url,name) {
  const text=await page.evaluate(url=>fetch(url).then(response=>response.text()),url)
  const files=Array.from(text.matchAll(/^\/\/ --- (.+) ---$/gm),m=>m[1])
  const folder=hybrids.includes(name)?'tools/three/':'examples/'
  assert.equal(files[0],folder+name+'.js')
  assert.equal(files.length,new Set(files).size,'Repeated source module')
  if(name==='roadster'||name==='slipstream'||name==='meridian')assert(files.includes('examples/vehicle.js'))
  if(name==='nocturne'||name==='breach')assert(files.includes('tools/three/crown.js'))
  if(name==='relic')assert(files.includes('examples/player/drill.js'))
  for(const file of files) {
    assert((file.startsWith(folder)||file.startsWith('examples/'))&&!file.includes('/node_modules/'))
    assert(text.includes(await readFile(new URL('../'+file,import.meta.url),'utf8')),file)
  }
}

const browser=await launchBrowser()
try {
  const page=await browser.newPage()
  await page.addInitScript(()=>Object.defineProperty(navigator,'gpu',{value:undefined}))
  for(const name of ['three-sdf','three-sdf-showcase']) {
    const url=new URL('../dist/'+name+'.html',import.meta.url)
    const headings=(await readFile(url,'utf8')).match(/\/\/ --- [\w/.-]+ ---/g)
    assert.equal(headings.length,new Set(headings).size,'Duplicate modules in '+name)
    await page.goto(url.href)
    assert.match(await page.locator('#notice').textContent(),/WebGPU is unavailable/)
    for(const link of await page.locator('nav a').all()) {
      const hash=await link.getAttribute('href')
      await link.click()
      await page.waitForFunction(h=>document.querySelector('a[aria-current]')?.hash===h,hash)
      const source=await page.locator('#source').getAttribute('href')
      assert.match(source,/^blob:/)
      await checkSource(page,source,hash.slice(1))
    }
    console.log(name+' source links passed')
  }
} finally {await browser.close()}
