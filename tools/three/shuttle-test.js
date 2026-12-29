// The foreground bead at 57.4%,54% covers a drillable part of the block.
import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'
const browser=await launchBrowser()
const {url,server}=await serve()
try{
  const page=await browser.newPage({viewport:{width:920,height:800},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.setDefaultTimeout(120000)
  await page.goto(url+'/tools/three/mixed.html?w=320')
  const status=s=>page.waitForFunction(s=>document.getElementById('status').textContent===s,s)
  await status('Ready')
  const canvas=page.locator('canvas')
  const {width,height}=await canvas.boundingBox()
  const tap=(x,y)=>canvas.click({position:{x:width*x,y:height*y}})
  assert.equal(await page.locator('#play').textContent(),'Play')
  const original=await canvas.screenshot()
  await tap(.574,.54)
  await status('Aim at an exposed face')
  assert.ok(original.equals(await canvas.screenshot()))
  await tap(.385,.38)
  await status('Cuts · 1')
  assert(!original.equals(await canvas.screenshot()))
  // No animation frame can run between Undo and Pause in the same task.
  await page.evaluate(()=>{
    const play=document.getElementById('play')
    play.click()
    document.getElementById('undo').click()
    play.click()
  })
  await status('Cuts · 0')
  assert.equal(await page.locator('#play').textContent(),'Play')
  assert.ok(original.equals(await canvas.screenshot()),'Pausing immediately after Undo left a stale cut')
  await tap(.385,.38)
  await status('Cuts · 1')
  await page.locator('#clear').click()
  await status('Cuts · 0')
  assert.ok(original.equals(await canvas.screenshot()))
  assert.deepEqual(errors,[])
  console.log('Shuttle occlusion, carving, undo and clear passed')
}finally{
  server.close()
  await browser.close()
}
