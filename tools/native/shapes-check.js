// GPU integration check. The same geometry must render identically from
// the static storage table and the small-scene inline constant fallback.
import { create, globals } from 'webgpu'
import { createSurface, defineScene, tube, extrude, revolve, sphereCloud, capsuleCloud } from '../../dist/index.js'
import {sampleGrid} from '../../dist/extract.js'
import assert from 'node:assert/strict'
Object.assign(globalThis,globals)
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
const size={width:128,height:80}
const format='rgba8unorm'
const tex=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
const read=device.createBuffer({size:size.width*size.height*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
const renderer=createSurface(device,format,size,()=>tex.createView())
const streaks=Array.from({length:9},(_,i)=>{
  const x=i/4-1
  return [x,.625,0,x,i ? .875 : .625,0,i%2 ? .0625 : .09375]
})
const sparks=capsuleCloud(streaks)
const shape=tube([[-.3,0,0],[0,.45,0],[.3,0,0]],.06,{closed:true}).translate(-1,0,0)
  .union(extrude([[-.2,0],[0,.35],[.2,0]],.25))
  .union(revolve([[0,0],[.25,0],[.1,.4],[0,.4]]).translate(1,0,0))
  .union(sphereCloud(Array.from({length:9},(_,i)=>[i/4-1,-.3,0,.08])))
  .union(sparks)
const config={solid:shape,title:'Smoke',radius:2,duration:8,camera:()=>({eye:[0,1,3],target:[0,0,0],fov:40})}
async function pixels(scene) {
  const draw=await renderer.compile(scene)
  draw(1)
  const enc=device.createCommandEncoder()
  enc.copyTextureToBuffer({texture:tex},{buffer:read,bytesPerRow:size.width*4},size)
  device.queue.submit([enc.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const bytes=Buffer.from(new Uint8Array(read.getMappedRange()))
  read.unmap()
  return bytes
}
try {
  const options={radius:1.5,resolution:24}
  const tree=await sampleGrid(device,sparks,options)
  const scan=await sampleGrid(device,capsuleCloud(streaks,{accelerate:false}),options)
  assert.deepEqual(tree.distances,scan.distances)
  const at=(x,y)=>tree.distances[x+25*(y+25*12)]
  assert.equal(at(4,17),-.09375) // coincident endpoints at (-1, .625, 0)
  assert.equal(at(6,18),-.0625) // inside a segment
  assert.ok(at(5,17)>0,'Unexpected bridge between capsules')
  const actual=await pixels(defineScene(config))
  const inline=await pixels({...config,shader:shape.shader()})
  assert(actual.equals(inline),'Storage and inline pixels differ')
  const blank=await pixels({...config,shader:sphereCloud([[7,7,7,.1]]).shader()})
  assert(!actual.equals(blank),'No geometry rendered')
  console.log('WebGPU profile, spline and cloud image matches inline path')
} finally {
  renderer.dispose()
  device.destroy()
  delete globalThis.navigator.gpu
}
