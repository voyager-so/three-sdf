// Check the diagnostic output against a ray that advances a fixed distance
// inside the scene bound. No post-processing or readback of shaded colors.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {create,globals} from 'webgpu'
import {createSurface,defineScene,Solid} from '../../dist/index.js'
Object.assign(globalThis,globals)
globalThis.navigator.gpu=create([])
let device,renderer
try {
  const adapter=await navigator.gpu.requestAdapter()
  device=await adapter.requestDevice()
  device.pushErrorScope('validation')
  const size={width:64,height:40},format='rgba8unorm'
  const target=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  const read=device.createBuffer({size:64*40*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  renderer=createSurface(device,format,size,()=>target.createView())
  const scene=defineScene({
    title:'Trace',duration:1,radius:1,traceSteps:true,lens:{bloom:.4},
    camera:()=>({eye:[0,0,0],target:[0,0,-1],fov:3}),
    solid:new Solid(ctx=>'vec2f(select(frame.controls.x,0.,length(p)>=frame.controls.y),'+ctx.paint()+'.)')
  })
  const draw=await renderer.compile(scene)
  async function probe(step,end,rgba) {
    draw(0,{values:[step,end]})
    const encoder=device.createCommandEncoder()
    encoder.copyTextureToBuffer({texture:target},{buffer:read,bytesPerRow:256},size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const pixels=Buffer.from(new Uint8Array(read.getMappedRange()))
    read.unmap()
    assert.deepEqual([...pixels.subarray(0,4)],rgba)
    assert.ok(pixels.every((v,i)=>v===rgba[i%4]))
    return pixels
  }
  assert.throws(()=>draw(0,{accumulate:true}),/accumulate|Accumulation/)
  for(const count of [76,77,144,145,255]) await probe(.002,(count-1.5)*.002,[count,255,0,255])
  const a=await probe(.01,0,[1,255,0,255])
  const b=await probe(.01,.785,[80,255,0,255])
  const c=await probe(.005,.7959,[161,255,0,255])
  const d=await probe(.002,2,[255,0,255,255])
  const e=await probe(.23,2,[5,0,0,255])
  const input=Buffer.concat([a,b,c,d,e])
  const report=spawnSync(process.execPath,['tools/native/trace.js','64','--heat'],{input})
  assert.equal(report.status,0,report.stderr.toString())
  assert.equal(report.stdout.length,input.length)
  const rows=report.stderr.toString().trim().split('\n').map(line=>JSON.parse(line))
  const n=size.width*size.height
  assert.deepEqual(rows.map(r=>r.p95),[1,80,161,255,5])
  assert.deepEqual(rows.map(r=>r.hits),[n,n,n,0,0])
  assert.deepEqual(rows.map(r=>r.late76),[0,n,n,0,0])
  assert.deepEqual(rows.map(r=>r.late144),[0,0,n,0,0])
  assert.deepEqual(rows.map(r=>r.exhausted),[0,0,0,n,0])
  const bad=spawnSync(process.execPath,['tools/native/trace.js','64'],{input:input.subarray(1)})
  assert.notEqual(bad.status,0)
  async function center(overrides,rgba) {
    const frame=await renderer.compile({...scene,...overrides})
    frame(0,{values:[.02,.52]})
    const encoder=device.createCommandEncoder()
    encoder.copyTextureToBuffer({texture:target,origin:[32,20]},{buffer:read},[1,1])
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    assert.deepEqual([...new Uint8Array(read.getMappedRange(),0,4)],rgba)
    read.unmap()
    frame.dispose()
  }
  await center({camera:()=>({eye:[0,0,3],target:[0,0,4],fov:30})},[0,0,0,255])
  await center({camera:()=>({eye:[0,0,0],target:[0,-1,-1],fov:1}),
    environment:{sky:'#102030',horizon:'#608090',mirror:{height:-.15,reflectance:.9}}},[11,0,0,255])
  // Custom storage used only by the pigment lookup must remain bindable
  // when inspection strips surface shading from the reachable code.
  const pigment=new Solid((ctx,p)=>{
    const at=ctx.store(1,0,0,0)
    const id=ctx.paint(ctx.table+'['+at+']|vec2f(.5,0.)')
    return 'vec2f(-.1,'+id+'.)'
  })
  await center(pigment.compile(),[1,255,0,255])
  await center(new Solid(()=>"vec2f(-.1,0.)").compile(),[1,255,0,255])
  assert.equal(await device.popErrorScope(),null)
  target.destroy()
  read.destroy()
  console.log('WebGPU trace counts, late hits, misses and heatmap framing passed')
} finally {
  renderer?.dispose()
  device?.destroy()
  delete globalThis.navigator.gpu
}
