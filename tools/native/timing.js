// Cross-check a frame budget independently of browser presentation and encoding.
import { create, globals } from 'webgpu'
import { createSurface } from '../../dist/index.js'
Object.assign(globalThis, globals)
const [w='384', samples='60'] = process.argv.slice(2)
const width=Number(w), frames=Number(samples)
if (!(width>0) || width%16 || !Number.isInteger(frames) || frames<1) throw Error('Expected positive width divisible by 16 and frame count')
const size={width,height:width*5/8}
const gpu=create([])
const adapter=await gpu.requestAdapter()
if(!adapter) throw Error('No adapter')
const device=await adapter.requestDevice()
const format='rgba8unorm'
const texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
const r=createSurface(device,format,size,()=>texture.createView())
console.log(adapter.info.description || adapter.info.architecture,size)
for (const name of ['factory','section','mercury','zoom','terrain','starter']){
  const {default:scene}=await import('../../examples/'+name+'.js')
  const draw=await r.compile(scene)
  const times=[]
  for(let i=-12;i<frames;i++){
    const start=performance.now()
    draw(scene.duration*(i<0?(i+12)/12:i/frames),{quality:0})
    await device.queue.onSubmittedWorkDone()
    if(i>=0) times.push(performance.now()-start)
  }
  times.sort((a,b)=>a-b)
  const percentile=p=>times[Math.ceil(p*frames)-1].toFixed(2)
  console.log(name,frames,'p50',percentile(.5),'p95',percentile(.95),'ms')
}
r.dispose()
device.destroy()
