// Alternate two builds on one WebGPU queue and compare every measured frame.
import {pairedRatios} from '../compare/paired.js'
import {availableParallelism,cpus} from 'node:os'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {create,globals} from 'webgpu'
import {createTarget,frameSize} from './target.js'

const [a,b,name,...args]=process.argv.slice(2)
if(!a||!b||!name||name==='player'||!/^[\w-]+$/.test(name)||args.length>4)
  throw Error('Expected baseline candidate scene [width] [frames] [warmup] [quality]')
const [width=192,frames=20,warmup=3,quality=1]=args.map(x=>x.trim()?Number(x):NaN)
const size=frameSize(width)
if(![frames,warmup].every(n=>Number.isInteger(n)&&n>=1&&n<=1024)||![0,1].includes(quality))
  throw Error('Expected 1–1024 frames and warmup draws, quality 0 or 1')

const round=x=>Number(x.toFixed(4))
function stats(samples){
  const values=samples.slice().sort((a,b)=>a-b)
  const rank=p=>round(values[Math.ceil(values.length*p)-1])
  return values.length?{p50:rank(.5),p95:rank(.95)}:null
}
function paired(base,next){
  const result=pairedRatios(base,next)
  if(result.count){
    result.p50=round(result.p50)
    result.p95=round(result.p95)
  }
  return result
}

const drift={changedFrames:0,changedBytes:0,maxDelta:0,firstFrame:null}
function compare(left,right,i){
  if(left.equals(right)) return
  drift.firstFrame??=i
  drift.changedFrames++
  for(let j=0;j<left.length;j++){
    const delta=Math.abs(left[j]-right[j])
    if(delta) drift.changedBytes++
    drift.maxDelta=Math.max(drift.maxDelta,delta)
  }
}

Object.assign(globalThis,globals)
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
let device,target,baseline,camera
const renderers=[]
async function setup(path){
  const initial=process.cpuUsage(),root=resolve(path),start=performance.now()
  const {createSurface}=await import(pathToFileURL(resolve(root,'dist/index.js')))
  const {default:scene}=await import(pathToFileURL(resolve(root,'examples',name+'.js')))
  if(!scene?.shader||scene.mount) throw Error('Expected a standalone scene in '+root)
  baseline??=scene
  camera??=baseline.camera(0)
  const ready=performance.now()
  const renderer=createSurface(device,target.format,size,target.view)
  renderers.push(renderer)
  const draw=await renderer.compile({...scene,camera:()=>camera})
  const compiled=performance.now()
  draw(0,{quality})
  await device.queue.onSubmittedWorkDone()
  const firstFrame=round(performance.now()-compiled)
  const usage=process.cpuUsage(initial)
  const coldMs={load:round(ready-start),setup:round(compiled-ready),firstFrame,
    totalCpu:round((usage.user+usage.system)/1000)}
  return {root,coldMs,draw,cpu:[],wall:[]}
}

try{
  const gpu=await navigator.gpu.requestAdapter()
  if(!gpu) throw Error('No WebGPU adapter')
  device=await gpu.requestDevice()
  device.pushErrorScope('validation')
  target=createTarget(device,size)
  const base=await setup(a),next=await setup(b)
  for(let i=-warmup;i<frames;i++){
    const t=baseline.duration*(i<0?(i+warmup)/warmup:i/frames)
    // Both builds see the same baseline pose, even when the camera code changed.
    camera=baseline.camera(t)
    let previous
    for(const run of i%2?[next,base]:[base,next]){
      const cpu=process.cpuUsage(),start=performance.now()
      run.draw(t,{quality})
      await device.queue.onSubmittedWorkDone()
      const wall=performance.now()-start,usage=process.cpuUsage(cpu)
      if(i<0) continue
      run.wall.push(wall)
      run.cpu.push((usage.user+usage.system)/1000)
      const bytes=await target.read()
      if(previous) compare(previous,bytes,i)
      previous=bytes
    }
  }
  const error=await device.popErrorScope()
  if(error) throw Error(error.message)
  const {vendor,architecture,device:id,description}=gpu.info
  const machine={node:process.version,platform:process.platform,arch:process.arch,
    cpu:cpus()[0]?.model,parallelism:availableParallelism(),lpThreads:process.env.LP_NUM_THREADS}
  const adapter={vendor,architecture,device:id,description}
  const ratio={cpu:paired(base.cpu,next.cpu),wall:paired(base.wall,next.wall)}
  const summary=({root,coldMs,cpu,wall})=>({root,coldMs,cpuMs:stats(cpu),wallMs:stats(wall)})
  console.log(JSON.stringify({machine,adapter,scene:name,...size,frames,warmup,quality,duration:baseline.duration,
    baseline:summary(base),candidate:summary(next),ratio,pixels:{identical:!drift.changedFrames,...drift}}))
}finally{
  for(const r of renderers) r.dispose()
  target?.dispose()
  device?.destroy()
  delete globalThis.navigator.gpu
}
