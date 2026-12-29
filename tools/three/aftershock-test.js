// Exercise a cold jump to the fall, the shot reset and both seek directions.
import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

const browser=await launchBrowser()
const {url,server}=await serve()
try{
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(url+'/tools/three/aftershock.html?capture&w=192')
  await page.waitForFunction(()=>typeof window.snap==='function',null,{timeout:120000})
  const frames=new Map()
  for(const frame of [74,144,0,36,60,68,74,83,144,83,68,60,36,0]){
    const pixels=await page.evaluate(i=>window.snap(i/24),frame)
    assert.deepEqual(errors,[])
    assert(pixels.length>2048)
    if(frames.has(frame))assert(pixels===frames.get(frame),'History dependence on frame '+frame)
    frames.set(frame,pixels)
  }
  assert.equal(new Set(frames.values()).size,7)
  console.log('Aftershock cold jump, partial sweep, fall, impact, plume and reset reproduced identical frames')
}finally{server.close();await browser.close()}
