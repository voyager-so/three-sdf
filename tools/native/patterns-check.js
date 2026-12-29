// Execute generated distance fields on the GPU. Probe the two sides of
// continuous folds and check distances using independently chosen locations.
import {create,globals} from 'webgpu'
import assert from 'node:assert/strict'
import {morph,keyframes,mirror,vault,logRepeat,lattice,box,capsule,sphere,gyroid,fractalDisplace} from '../../dist/index.js'
import {primitives} from '../../dist/fields.js'
Object.assign(globalThis,globals)

const gpu=create([])
const adapter=await gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
async function probe(solid,checks) {
  const code=primitives+solid.shader()+'\n@group(0) @binding(0) var<storage, read_write> hits:array<vec2f>;\n'+
    '@compute @workgroup_size(1) fn main(){\n'+checks.map(([point],i)=>
      'hits['+i+']=map(vec3f('+point.join(',')+'),0.);').join('\n')+'\n}'
  const module=device.createShaderModule({code})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}})
  const size=checks.length*8
  const out=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
  const read=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
  try {
    const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:out}}]})
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,bind)
    pass.dispatchWorkgroups(1)
    pass.end()
    encoder.copyBufferToBuffer(out,0,read,0,size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const actual=new Float32Array(read.getMappedRange())
    for(const [i,[point,target,id=0]] of checks.entries()){
      assert.ok(Math.abs(actual[2*i]-target)<.00001,point+' expected '+target+' received '+actual[2*i])
      assert.equal(actual[2*i+1],id,'material at '+point)
    }
  } finally {out.destroy();read.destroy()}
}

try {
  // Rescale tiny geometry to ordinary world units. Both endpoints must be
  // centers of complete caps, even when the segment is shorter than 1e-6.
  await probe(capsule([0,0,0],[1e-7,0,0],1e-8).scale(1e7),[
    [[0,0,0],-.1],[[.5,0,0],-.1],[[1,0,0],-.1],[[1.2,0,0],.1]])
  await probe(capsule([0,0,0],[0,0,0],.1),[[[0,0,0],-.1],[[.2,0,0],.1]])
  for(const u of [0,.25,.5,.75,1]) {
    const amount=keyframes([[0,u],[1,u]])
    await probe(morph(sphere(1),sphere(2),amount),[[[0,0,0],-1-u],[[2,0,0],1-u]])
  }
  const motif=sphere(.125).translate(.25,0,0)
  await probe(mirror(motif),[[[-.25,0,0],-.125],[[.25,0,0],-.125],[[0,0,0],.125]])
  await probe(lattice(motif,[2,0,0],[2,1,1]),[
    [[-.75,0,0],-.125],[[.75,0,0],-.125],[[0,0,0],.625],[[2.5,0,0],1.625]])
  await probe(lattice(motif,[2,0,0]),[
    [[-2.25,0,0],-.125],[[1.75,0,0],-.125],[[4.25,0,0],-.125],
    [[.999,0,0],.624],[[1.001,0,0],.624]])
  await probe(vault(sphere(.25),2,3),[
    [[0,3,0],-.25],[[2,0,0],-.25],[[-2,0,0],-.25],[[0,0,0],1.75]])
  await probe(gyroid(1),[[[0,0,0],0],[[Math.PI/2,0,0],1/(2*Math.sqrt(3))]])
  const rib=box(.2,4,4).material('#eb2409')
  const filled=sphere(1).infill(rib,.2)
  await probe(filled,[
    [[0,1.1,0],.1],[[0,1,0],0],[[0,.95,0],-.05],[[.8,0,0],0],
    [[.75,0,0],.05],[[.2,0,0],.1,1],[[.1,0,0],0,1],[[0,0,0],-.1,1]])
  await probe(filled.material('#ffffff'),[[[0,0,0],-.1]])
  await probe(sphere(3).subtract(sphere(.5).bounded(1)).infill(sphere(.125),.3),[[[1.15,0,0],.35]])
  // The cone shortcut starts just beyond z=.15407. The skin must
  // remain hollow on both sides of the shortcut and at the midpoint.
  const cut=logRepeat(sphere(.06).translate(.75,0,0),{radius:1,padding:.1,depth:.1})
  const body=sphere(.3).translate(.75,0,0).subtract(cut)
  await probe(body.infill(sphere(.01),.06),[
    [[.75,0,.154],.034],[[.75,0,.1541],.0341],[[.75,0,.18],.06],[[.75,0,.24],0]])
  // On both sides of the annular seam the smaller copy is nearest.
  await probe(cut.round(.075),[[[.4999,0,0],.0199],[[.5001,0,0],.0201]])
  // On the opposite side the cap controls both samples, even as the
  // nearest three bands change. It must not jump across the boundary.
  await probe(cut.round(.075),[[[-.4999,0,0],.4999*.55-.075],[[-.5001,0,0],.5001*.55-.075]])
  await probe(cut.round(keyframes([[0,.03],[1,0]])),[[[.75,0,.18],.09]])
  await probe(cut.round(keyframes([[0,0],[1,.03]])),[[[.75,0,.18],.03/Math.hypot(1,.2)]])
  await probe(fractalDisplace(motif,{amplitude:0,frequency:3}),[[[.25,0,0],-.125]])
  console.log('WebGPU pattern probes passed')
} finally {device.destroy()}
