// Optional Dawn/Node driver. Stdout contains only tightly packed RGBA8 frames.
import {lensOptions,sampling} from '../lens-options.js'
import {create,globals} from 'webgpu'
import {once} from 'node:events'
import {existsSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {createTarget,frameSize} from './target.js'
import {createSurface} from '../../dist/index.js'

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  'start-frame':{type:'string',default:'0'},
  trace:{type:'boolean'},
  ...lensOptions
}})
const [name='factory',w='768',rate='24',limit]=positionals
if(positionals.length>4) throw Error('Expected scene width fps [count] [--start-frame N] [--samples N] [--shutter degrees] [--trace]')
const size=frameSize(Number(w)),fps=Number(rate)
const {width,height}=size
const first=Number(values['start-frame'])
if(!Number.isFinite(fps)||fps<=0) throw Error('Expected positive finite fps')
if(!Number.isSafeInteger(first)||first<0) throw Error('Expected a nonnegative integer start frame')
const {samples,shutter}=sampling(values)
const file=new URL('../../examples/'+name+'.js',import.meta.url)
if(!/^\w+$/.test(name)||!existsSync(file)) throw Error('Expected a standalone scene from examples/')
const {default:scene}=await import(file)
if(!scene?.shader||scene.mount) throw Error('Native recording requires a standalone scene')
if(values.trace&&samples!==1) throw Error('Tracing requires one sample per pixel')
if(samples>1&&!scene.lens) throw Error(name+' has no lens for accumulation. Use --samples 1.')
const total=Math.round(scene.duration*fps)
const count=limit===undefined?total-first:Number(limit)
if(!Number.isSafeInteger(total)||!Number.isSafeInteger(count)||count<=0||first+count>total)
  throw Error('Expected a positive whole frame count within the '+total+'-frame scene')

Object.assign(globalThis,globals)
// Keep the Dawn instance alive through GPU work and asynchronous pipe drains.
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
let device,renderer,target
try {
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter) throw Error('No WebGPU adapter')
  device=await adapter.requestDevice()
  target=createTarget(device,size)
  console.error(adapter.info.description||adapter.info.architecture)
  console.error(`${name} · RGBA8 ${width}×${height} · ${fps} fps · frames ${first}–${first+count-1} · ${samples} spp · ${shutter}°`)
  renderer=createSurface(device,target.format,size,target.view)
  const draw=await renderer.compile(values.trace?{...scene,traceSteps:true}:scene)
  const start=performance.now()
  let lastReport=start
  for(let i=0;i<count;i++){
    const time=(first+i)/fps
    if(shutter){
      const half=shutter/(720*fps)
      draw.shutter(Math.max(0,time-half),Math.min(scene.duration,time+half),samples)
    }else for(let sample=1;sample<=samples;sample++){
      const n=draw(time,{accumulate:samples>1})
      if(n!==sample) throw Error('Unexpected accumulation history at frame '+(first+i)+', sample '+sample)
      // Keep a bounded batch in flight. The final readback waits for the rest.
      if(sample%4===0&&sample<samples) await device.queue.onSubmittedWorkDone()
    }
    const data=await target.read()
    if(!process.stdout.write(data)) await once(process.stdout,'drain')
    const now=performance.now()
    if(!i||i===count-1||now-lastReport>=3000){
      console.error(`${name} ${i+1}/${count} · ${Math.round(now-start)} ms`)
      lastReport=now
    }
  }
} finally {
  renderer?.dispose()
  target?.dispose()
  device?.destroy()
  delete globalThis.navigator.gpu
}
