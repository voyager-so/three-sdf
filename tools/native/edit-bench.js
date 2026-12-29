// Compile two pipelines just once. Compare every pixel across changing,
// mixed brush histories. Submit-to-completion includes any pending uploads.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {create, globals} from 'webgpu'
import * as current from '../../dist/index.js'

const [count=512,width=128,frames=7]=process.argv.slice(2,5).map(Number)
const [pattern='spiral',prior]=process.argv.slice(5)
if(!['spiral','path','carve','rays','city'].includes(pattern)) throw RangeError('Expected spiral, path, carve, rays or city')
if (![count,width,frames].every(n=>Number.isSafeInteger(n) && n>0) ||
    count+frames>65536 || width%64) throw RangeError('Expected stamps, width divisible by 64 and frames')
const city=pattern==='city' ? (await import('../three/breach.js')).district() : undefined
const bores=pattern==='city'||pattern==='rays'
// A fan of long drill paths through a plate or Breach's district.
// Stagger each line of 32 samples to exercise several tree levels.
function bore(job,i) {
  const x=2.7*((i%32)/31-.5),y=.6*Math.sin(2.4*Math.floor(i/32))+.06*x
  const start=city ? [0,.45,12] : [0,.7,3.6]
  const target=city ? [2.4*x,2.7*y+.25,0] : [x,y,0]
  const d=target.map((v,k)=>v-start[k])
  const scale=(city?40:12)/Math.hypot(...d)
  job.carve(start,city ? .38 : .075,start.map((v,k)=>v+scale*d[k]))
}
const reference=prior ? await import(pathToFileURL(prior)) : current
Object.assign(globalThis,globals)
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
let device,texture,read,renderer
try {
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter) throw Error('No WebGPU adapter')
  device=await adapter.requestDevice()
  const size={width,height:width*5/8}
  const format='rgba8unorm'
  texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  read=device.createBuffer({size:width*size.height*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  renderer=current.createSurface(device,format,size,()=>texture.createView())
  async function pixels() {
    const enc=device.createCommandEncoder()
    enc.copyTextureToBuffer({texture},{buffer:read,bytesPerRow:width*4},size)
    device.queue.submit([enc.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const bytes=Buffer.from(new Uint8Array(read.getMappedRange()))
    read.unmap()
    return bytes
  }
  async function setup({editable,box},accelerate) {
    const job=editable(city??box(3.1,1.8,.36,.08).material('#32498e'),{
      capacity:count+frames,accelerate,cutColor:'#fa7e23',addColor:'#2cdb73'
    })
    const draw=await renderer.compile(current.defineScene({
      solid:job.solid,title:'Brush test',duration:1,radius:city?4.61:2.1,
      camera(t){
        const eye=city ? [5*Math.sin(t),.45,12] : [Math.sin(t),.7,3.6]
        return {eye,target:[0,0,0],fov:35}
      }
    }))
    return {job,draw}
  }
  const variants=[await setup(reference,!!prior),await setup(current,true)]
  console.log(adapter.info.description || adapter.info.architecture,{...size,count,frames,pattern,reference:prior??'scan'})
  async function check(k,stage) {
    let first
    for(const {draw} of variants){
      draw(k,{quality:0})
      const frame=await pixels()
      if(first) assert(first.equals(frame),'Mismatched '+stage)
      first=frame
    }
    return first
  }
  const empty=await check(0,'initial state')
  for(const {job} of variants) {
    // Keep consecutive cuts close on a milling path, or scatter them over the plate.
    for(let i=0;i<count;i++) {
      if(bores){bore(job,i);continue}
      const t=i*2.399963, r=Math.sqrt((i+.5)/count)
      const x=pattern!=='spiral' ? 2.7*(i/count-.5)+.045*Math.cos(t) : 1.38*r*Math.sin(t)
      const y=pattern!=='spiral' ? .68*Math.sin(7*i/count)+.075*Math.sin(t) : .76*r*Math.cos(t)
      if(pattern!=='carve' && i%97===0) job.add([x,y,.17],.034,[x,y,.26])
      else job.carve([x,y,.18],.65/Math.sqrt(count))
    }
  }
  const milling=await check(0,'edits')
  assert(!empty.equals(milling),'No geometry changed')
  const snapshots=variants.map(({job})=>job.serialize())
  const times=[[],[]]
  for(let i=-3;i<frames;i++) {
    let previous
    for(const j of i%2?[1,0]:[0,1]) {
      const {job,draw}=variants[j]
      if(i>=0){
        if(bores) bore(job,count+i)
        else job.carve([-1.25,i/frames-.55,.15],.045,[1.25,i/frames-.55,.15])
      }
      const start=performance.now()
      draw(i/frames,{quality:0})
      await device.queue.onSubmittedWorkDone()
      if(i<0) continue
      times[j].push(performance.now()-start)
      const rgba=await pixels()
      if(previous) assert(previous.equals(rgba),'Mismatched frame '+i)
      previous=rgba
    }
  }
  for(const {job} of variants) for(let i=0;i<frames;i++) assert(job.undo())
  assert(milling.equals(await check(0,'undo')))
  for(const {job} of variants) assert(job.redo())
  await check(0,'redo')
  for(const {job} of variants) job.clear()
  assert(empty.equals(await check(0,'clear')))
  variants.forEach(({job},i)=>job.restore(snapshots[i]))
  assert(milling.equals(await check(0,'restore')))
  const medians=times.map(t=>t.sort((a,b)=>a-b)[Math.floor((frames-1)/2)])
  console.log({identicalFrames:frames+6,[prior?'priorMs':'scanMs']:medians[0],treeMs:medians[1],ratio:medians[0]/medians[1]})
} finally {
  renderer?.dispose()
  read?.destroy()
  texture?.destroy()
  device?.destroy()
  delete globalThis.navigator.gpu
}
