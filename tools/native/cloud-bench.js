// Compare identical frames with a single changed variable, BVH traversal.
// Startup and readback are outside the timed regions. Warm both pipelines.
import { create, globals } from 'webgpu'
import { createSurface, defineScene, sphereCloud, union, groupedUnion } from '../../dist/index.js'
import assert from 'node:assert/strict'

const [count=256,width=128,frames=8]=process.argv.slice(2,5).map(Number)
const grouped=process.argv[5]==='grouped'
if (![count,width,frames].every(v=>Number.isInteger(v)&&v>0) || width%64)
  throw Error('Expected sphere count, width divisible by 64 and frame count')
if (grouped && count<=6) throw Error('Grouped mode needs at least seven spheres per shell')
Object.assign(globalThis,globals)
// Retain the Dawn instance during compilation and asynchronous readback.
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
const size={width,height:width*5/8}
const format='rgba8unorm'
const texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
const read=device.createBuffer({size:width*size.height*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
const renderer=createSurface(device,format,size,()=>texture.createView())
async function pixels() {
  const enc=device.createCommandEncoder()
  enc.copyTextureToBuffer({texture},{buffer:read,bytesPerRow:width*4},size)
  device.queue.submit([enc.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const bytes=Buffer.from(new Uint8Array(read.getMappedRange()))
  read.unmap()
  return bytes
}

// Equal-area Fibonacci shell with a moving camera and no overlapping cells assumed.
const samples=Array.from({length:count},(_,i)=>{
  const h=2*(i+.5)/count-1, a=i*2.3999632297, r=Math.sqrt(1-h*h)
  return [r*Math.sin(a),h,r*Math.cos(a),1.1/Math.sqrt(count)]
})
function clusters(){
  const cloud=sphereCloud(samples)
  return Array.from({length:3},(_,i)=>{
    const a=2*Math.PI*i/3
    return cloud.translate(1.45*Math.cos(a),1.45*Math.sin(a),0).material(i%2?'#3322ff':'#44aa00')
  })
}
const groups=grouped && clusters()
async function compile(accelerate){
  const distance=groups?8:4
  const scene=defineScene({
    title:'Cloud',duration:1,radius:(groups?2.5:1.4)+1/Math.sqrt(count),
    solid:groups?(accelerate?groupedUnion:union)(...groups):sphereCloud(samples,{accelerate}).material('#1588cf',.4),
    camera(t){return {eye:[distance*Math.sin(t),.4,distance*Math.cos(t)],target:[0,0,0],fov:38}}
  })
  return renderer.compile(scene)
}
try {
  console.log(adapter.info.description || adapter.info.architecture,{...size,count,frames})
  const draws=[await compile(false),await compile(true)]
  const times=[[],[]]
  for(let i=-3;i<frames;i++){
    let previous
    for(const j of i%2?[1,0]:[0,1]){
      const start=performance.now()
      draws[j](i/frames,{quality:0})
      await device.queue.onSubmittedWorkDone()
      if(i<0) continue
      times[j].push(performance.now()-start)
      const rgba=await pixels()
      if(previous) assert(previous.equals(rgba),'Pixel mismatch at sample '+i)
      previous=rgba
    }
  }
  const medians=times.map(t=>t.sort((a,b)=>a-b)[Math.floor((frames-1)/2)])
  const results=groups?{unionMs:medians[0],groupedMs:medians[1]}:{scanMs:medians[0],treeMs:medians[1]}
  console.log({identicalFrames:frames,...results,speedup:medians[0]/medians[1]})
}finally{
  renderer.dispose()
  device.destroy()
  delete globalThis.navigator.gpu
}
