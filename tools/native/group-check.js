// Compare signed distances and material IDs directly, including inside solids
// where the ordinary renderer would stop marching immediately.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {groupedUnion,keyframes,Solid,sphereCloud,tube,union} from '../../dist/index.js'
import {primitives} from '../../dist/fields.js'

Object.assign(globalThis,globals)
// Retain the Dawn instance during compilation and asynchronous readback.
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
const size=128*128*8
const output=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
const read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
const cloud=sphereCloud(Array.from({length:9},(_,i)=>[(i-4)*.25,0,0,.25]))
const cable=tube([[0,-1,0],[0,1,0]],.375,{segments:8})
const parts=[
  cloud.material('#880000'),
  cable.translate(.5,0,0).material('#008800'),
  cloud.material('#000088'),
  cloud.rotateZ(1.1).translate(-1,1,0).material('#008888')
]
async function sample(join){
  const code=primitives+join(...parts).shader()+`
@group(0) @binding(0) var<storage,read_write> result:array<vec2f>;
@compute @workgroup_size(8,8)
fn probe(@builtin(global_invocation_id) id:vec3u){
  let p=(vec2f(id.xy)-vec2f(64.))/32.;
  result[id.y*128u+id.x]=map(vec3f(p,0.),f32(id.x%4u));
}`
  const module=device.createShaderModule({code})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'probe'}})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:output}}]})
  const encoder=device.createCommandEncoder()
  const pass=encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0,group)
  pass.dispatchWorkgroups(16,16)
  pass.end()
  encoder.copyBufferToBuffer(output,0,read,0,size)
  device.queue.submit([encoder.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const data=new Float32Array(read.getMappedRange().slice())
  read.unmap()
  return data
}
function compare(actual,expected){
  const diff=actual.findIndex((value,i)=>!Object.is(value,expected[i]))
  assert.equal(diff,-1,'First mismatch at float '+diff+' ('+actual[diff]+' vs '+expected[diff]+')')
}
try {
  const expected=await sample(union)
  const actual=await sample(groupedUnion)
  compare(actual,expected)
  const hit=(x,y)=>{
    const i=((64+y*32)*128+64+x*32)*2
    return [actual[i],actual[i+1]]
  }
  assert.deepEqual(hit(0,0),[-.25,2]) // Coincident clouds, later paint wins.
  assert.deepEqual(hit(0,.25),[0,2])
  assert.deepEqual(hit(1.5,0),[.25,2]) // Positive tie beyond the root box.
  assert.deepEqual(hit(.5,0),[-.375,1]) // Deeper tube wins inside both.
  assert.deepEqual(hit(-1,1),[-.25,3])
  // Each column cycles through negative, zero and positive live radii.
  // Wrapping the same emitter prevents root culling in the reference.
  const k=keyframes([[0,-.375],[1,0],[2,.25],[3,.75]])
  const blend=(a,b,c,d)=>a.union(b,.25).union(c,k).union(d,k)
  const reference=await sample((...items)=>blend(...items.map(s=>new Solid(s.emit))))
  const smooth=await sample(blend)
  compare(smooth,reference)
  console.log('Hard and smooth unions matched',actual.length,'WebGPU signed distances and material IDs')
} finally {
  device.destroy()
  delete globalThis.navigator.gpu
}
