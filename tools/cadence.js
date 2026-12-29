// Observe the bundled player in real time, without serializing its queue.
import {launchBrowser} from './browser.js'
import {hybrids} from './scenes.js'

const [scene='starter',setting='auto60',duration='8',warmup='2',...extra]=process.argv.slice(2)
const seconds=Number(duration), warmupSeconds=Number(warmup)
if(extra.length || !/^\w+$/.test(scene) || !/^(auto30|auto60|\d+)$/.test(setting) ||
    !(seconds>=1 && seconds<=120 && warmupSeconds>=0 && warmupSeconds<=60)){
  throw Error('Expected [scene] [auto30|auto60|width] [1–120 seconds] [0–60 warmup seconds]')
}
const hybrid=hybrids.includes(scene)
const file=hybrid?'three-sdf-showcase.html':'three-sdf.html'
const viewport={width:1280,height:800}
const headless=!process.env.HEADFUL
const browser=await launchBrowser({headless})
try {
  const page=await browser.newPage({viewport,reducedMotion:'no-preference'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto(new URL('../dist/'+file+'#'+scene,import.meta.url).href)
  if(!await page.locator('nav a[href="#'+scene+'"]').count()) throw Error('Scene absent from '+file+': '+scene)
  if(!await page.locator('#quality option[value="'+setting+'"]').count()) throw Error('Unknown quality: '+setting)
  await page.locator('#quality').selectOption(setting)
  await page.waitForFunction(()=>document.querySelector('#notice').hidden,undefined,{timeout:120000})
    .catch(async()=>{throw Error(errors.join('\n')||await page.locator('#notice').textContent())})
  const result=await page.evaluate(async({seconds,warmupSeconds})=>{
    // A Three scene overlays the standalone canvas and may submit several
    // command buffers. Observe the queue used by the visible canvas.
    const canvas=document.querySelector('.surface canvas:last-of-type')
    const {device}=canvas.getContext('webgpu').getConfiguration()
    const {vendor,architecture,description,isFallbackAdapter}=device.adapterInfo
    const {queue}=device, submit=queue.submit
    const frames=[]
    let submits=0, last, start, previousRaf, timeout
    queue.submit=function(commands){
      submit.call(this,commands)
      submits++
      last=performance.now()
    }
    const begin=performance.now()
    try {
      return await new Promise((resolve,reject)=>{
        timeout=setTimeout(()=>reject(Error('Player stalled')),(seconds+warmupSeconds+30)*1000)
        requestAnimationFrame(function observe(raf){
          const now=performance.now()
          if(document.hidden || !document.querySelector('#notice').hidden) return reject(Error('Player hidden or interrupted'))
          if(start===undefined){
            if(now-begin>=warmupSeconds*1000) start=now
          } else {
            const {width,height}=canvas
            frames.push({rafIntervalMs:raf-previousRaf,lastSubmitAtMs:submits?last-start:null,submits,width,height})
            if(now-start>=seconds*1000) return resolve({
              adapter:{vendor,architecture,description,isFallbackAdapter},
              warmupMs:start-begin,elapsedMs:now-start,frames
            })
          }
          previousRaf=raf
          submits=0
          requestAnimationFrame(observe)
        })
      })
    } finally {
      clearTimeout(timeout)
      delete queue.submit
    }
  },{seconds,warmupSeconds})
  if(errors.length)throw Error(errors.join('\n'))
  const submitted=result.frames.filter(f=>f.submits)
  if(!submitted.length)throw Error('No submitted frames in measurement window')
  const sizes={}, intervals=[]
  for(const [i,f] of submitted.entries()){
    const size=f.width+'x'+f.height
    sizes[size]=(sizes[size]??0)+1
    if(i) intervals.push(f.lastSubmitAtMs-submitted[i-1].lastSubmitAtMs)
  }
  function stats(ms){
    ms.sort((a,b)=>a-b)
    const p=q=>ms.length?ms[Math.ceil(ms.length*q)-1]:null
    return {count:ms.length,p50:p(.5),p95:p(.95)}
  }
  console.log(JSON.stringify({
    chromium:browser.version(),headless,viewport,scene,backend:hybrid?'three':'standalone',
    setting,seconds,warmupSeconds,submittedFrames:submitted.length,sizes,
    submittedPerSecond:1000*submitted.length/result.elapsedMs,
    rafIntervalsMs:stats(result.frames.map(f=>f.rafIntervalMs)),
    submissionIntervalsMs:stats(intervals),...result
  },(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v,2))
} finally { await browser.close() }
