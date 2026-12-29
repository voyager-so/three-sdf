// Measure host-to-hit latency. Include uploads and GPU readback in each
// timing, with one warmed pipeline and identical inputs in all three modes.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {editable,input,sphere} from '../../dist/index.js'
import {createRaycaster} from '../../dist/raycast.js'

const [count=64,trials=7]=process.argv.slice(2).map(Number)
if(!Number.isInteger(count)||count<4||count>1024||!Number.isInteger(trials)||trials<1)
  throw RangeError('Expected 4–1024 rays and a positive trial count')
const job=editable(sphere(1))
job.carve([0,0,1.5],.25,[0,0,-1.5])
const rays=Array.from({length:count},(_,i)=>{
  const angle=i*2.39996323,r=1.2*i/(count-1)
  return {origin:[r*Math.sin(angle),r*Math.cos(angle),4],direction:[0,0,-2]}
})
const state={values:[.125]}
Object.assign(globalThis,globals)
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
let device,cast
try {
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter) throw Error('No WebGPU adapter')
  device=await adapter.requestDevice()
  cast=await createRaycaster(device,job.solid.translate(0,0,input(0)),{radius:2})
  const pick=({origin,direction})=>cast(origin,direction,state)
  const methods=[
    async ()=>{
      const hits=[]
      for(const ray of rays) hits.push(await pick(ray))
      return hits
    },
    ()=>Promise.all(rays.map(pick)),
    ()=>cast.batch(rays,state)
  ]
  const expected=await methods[2]()
  assert.equal(expected[0],null)
  assert.equal(expected.at(-1),null)
  assert.ok(expected.some(Boolean))
  for(const hit of expected) if(hit){
    // Analytic signed field of a sphere with a cylindrical bore.
    const [x,y,z]=hit.point
    const signed=Math.max(Math.hypot(x,y,z-state.values[0])-1,.25-Math.hypot(x,y))
    assert.ok(Math.abs(signed)<.00031,'Reported hit off the surface')
  }
  const times=[[],[],[]]
  for(let i=-1;i<trials;i++) for(let j=0;j<3;j++){
    const mode=(j+i+3)%3
    const start=performance.now()
    const hits=await methods[mode]()
    if(i>=0) times[mode].push(performance.now()-start)
    assert.deepEqual(hits,expected)
  }
  const [serialMs,concurrentMs,batchMs]=times.map(t=>+t.sort((a,b)=>a-b)[Math.floor(trials/2)].toFixed(3))
  console.log(adapter.info.description||adapter.info.architecture,
    {count,trials,hits:expected.filter(Boolean).length,serialMs,concurrentMs,batchMs})
} finally {
  cast?.dispose()
  device?.destroy()
  delete globalThis.navigator.gpu
}
