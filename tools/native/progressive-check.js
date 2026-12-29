// Compare pixels, not just counters. A new history must reproduce sample one
// exactly on the same GPU. Avoid storing driver-specific golden images.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {createSurface,defineScene,editable,input,morph,keyframes,sphere,box,union} from '../../dist/index.js'
Object.assign(globalThis,globals)

const gpu=create([])
const adapter=await gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const timers=adapter.features.has('timestamp-query')
const device=await adapter.requestDevice({requiredFeatures:timers?['timestamp-query']:[]})
device.pushErrorScope('validation')
const format='rgba8unorm', size={width:64,height:48}
let texture
function resize(width) {
  texture?.destroy()
  size.width=width
  texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
}
resize(64)
let views=0
const renderer=createSurface(device,format,size,()=>{views++;return texture.createView()})
const read=device.createBuffer({size:128*size.height*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
async function pixels(){
  const enc=device.createCommandEncoder()
  enc.copyTextureToBuffer({texture},{buffer:read,bytesPerRow:size.width*4},size)
  device.queue.submit([enc.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const image=Buffer.from(new Uint8Array(read.getMappedRange(0,size.width*size.height*4)))
  read.unmap()
  return image
}
function difference(a,b) {
  assert.equal(a.length,b.length)
  let total=0
  for(let i=0;i<a.length;i++) total+=Math.abs(a[i]-b[i])
  return total/a.length
}

try {
  const editor=editable(sphere(.84).material('#4597b2'),{capacity:4,cutColor:'#f78f31'})
  const scene=defineScene({
    title:'Refinement test',duration:1,radius:2.5,
    solid:union(editor.solid.translate(input(0),0,0),box(3,.1,3).translate(0,-.9,0).material('#fde4ac')),
    camera(){return {eye:[0,.45,3.6],target:[0,0,0],fov:38}},
    physical:{indirect:.5,angularRadius:.05,aperture:.01},
    lens:{grain:0},volume:{density:.015,color:'#aeb4ff',noise:.2}
  })
  const draw=await renderer.compile(scene)
  const regular=await renderer.compile({...scene,lens:undefined,physical:undefined})
  const refine={accumulate:true}
  assert.throws(()=>regular(0,refine))
  assert.equal(draw(0,refine),1)
  const first=await pixels()
  assert.equal(regular(.5,{yaw:.5}),1)
  assert.equal(draw(0,refine),2,'Different programs must have independent history')
  const early=difference(first,await pixels())
  for(let i=3;i<=15;i++) assert.equal(draw(0,refine),i)
  const before=await pixels()
  assert.equal(draw(0,refine),16)
  const late=difference(before,await pixels())
  assert.ok(early>.1 && late>0 && late<early*.5,'Expected samples to converge, received '+[early,late])

  assert.equal(draw(0),1)
  assert.equal(draw(0,refine),1)
  assert.ok(first.equals(await pixels()),'Regular frame leaked into refined output')
  for(const state of [{yaw:.4},{pitch:.15},{zoom:1.3},{values:[.42]},{quality:0}]){
    assert.equal(draw(0,refine),2)
    assert.equal(draw(0,{...refine,...state}),1)
    assert.equal(draw(0,refine),1)
    assert.ok(first.equals(await pixels()),'History survived a view change')
  }
  assert.equal(draw(.1,refine),1)
  assert.equal(draw(.1,refine),2)
  resize(128)
  assert.equal(draw(.1,refine),1)
  resize(64)
  assert.equal(draw(.1,refine),1)

  assert.equal(draw(0,refine),1)
  assert.equal(draw(0,refine),2)
  editor.carve([0,0,-1],.43,[0,0,1])
  assert.equal(draw(0,refine),1)
  assert.ok(difference(first,await pixels())>1,'Cut was not visible')
  assert.equal(draw(0,refine),2)
  editor.undo()
  assert.equal(draw(0,refine),1)
  assert.ok(first.equals(await pixels()),'Undo left stale samples')
  // The exact same spatial sequence should produce the same HDR average
  // when the interval has zero width. Resolve and acquire a view once.
  const querySet=timers?device.createQuerySet({type:'timestamp',count:2}):undefined
  const timestampWrites=querySet?{querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}:undefined
  const baselineViews=views
  assert.equal(draw.shutter(0,0,16,{timestampWrites}),16)
  assert.equal(views,baselineViews+1)
  const frozen=await pixels()
  querySet?.destroy()
  for(let i=1;i<=16;i++)assert.equal(draw(0,refine),i,'The shutter leaked into refinement')
  assert.ok(frozen.equals(await pixels()),'Zero-width shutter changed a static image')
  assert.throws(()=>regular.shutter(0,1,4),/lens/)
  for(const t of ['1',null,true,1e40,Infinity,NaN]){
    assert.throws(()=>draw(t),RangeError)
    assert.throws(()=>draw.shutter(0,t,2),RangeError)
    assert.throws(()=>draw.shutter(t,1,2),RangeError)
  }
  for(const args of [[1,0,4],[0,Infinity,4],[0,1,0],[0,1,1],[0,1,1.5],[0,1,65]]){
    assert.throws(()=>draw.shutter(...args),RangeError)
  }
  const seen=[]
  const moving=await renderer.compile({...scene,update(t,v){
    seen.push(t)
    v[0]=1.6*(t-.5)
    // Mutable storage must not clear the current exposure.
    editor.clear()
    if(t>.5) editor.carve([0,0,-1],.54,[0,0,1])
  }})
  moving.shutter(0,1,4)
  const exposed=await pixels()
  assert.deepEqual(seen,[.125,.375,.625,.875])
  moving.shutter(.875,.875,4)
  assert.ok(difference(exposed,await pixels())>1,'Earlier poses were lost')
  moving.shutter(0,1,4)
  assert.ok(exposed.equals(await pixels()),'Exposure depends on the preceding frame')
  moving.dispose()
  editor.clear()
  // Only full quality follows the occlusion probes with a shadow ray.
  const unshadowed=await renderer.compile({...scene,lighting:{shadows:0}})
  for(const quality of [0,1]){
    draw(0,{quality})
    const shaded=await pixels()
    unshadowed(0,{quality})
    assert.equal(shaded.equals(await pixels()),quality===0,'Unexpected shadow path at quality '+quality)
  }
  unshadowed.dispose()

  // A constant white sky reflected in a perfect mirror should darken as
  // the camera moves farther from the mirror through an absorbing medium.
  // The test geometry stays outside the shot at both camera heights.
  const mirror=await renderer.compile(defineScene({
    title:'Reflected mist',duration:5,radius:7,solid:sphere(.2),
    camera(y){return {eye:[10,y,0],target:[10,y-1,-1],fov:30}},
    environment:{sky:'#ffffff',horizon:'#ffffff',ground:'#ffffff',mirror:{height:0,reflectance:1}},
    volume:{density:.15,color:'#000000'}
  }))
  const center=4*(size.height/2*size.width+size.width/2)
  mirror(1)
  const near=(await pixels())[center]
  mirror(4)
  assert.ok(near-(await pixels())[center]>30,'Missing mist between eye and mirror')
  mirror.dispose()

  // An animated palette must match the individual optical finishes at
  // both endpoints and the common finish at the handoff.
  const red=sphere(.7).material('#ff0000',{transmission:.45,dispersion:.08,scatter:.3})
  const blue=sphere(.7).material('#0000ff',{iridescence:.8})
  const via={color:'#00ff00',metallic:.25,emission:.4}
  const bridge=morph(red,blue,keyframes([[0,0],[1,1]]),via)
  const paint=solid=>renderer.compile(defineScene({
    title:'Optical morph',duration:2,radius:1.5,solid,
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:37})
  }))
  const fade=await paint(bridge)
  for(const [shape,time] of [[red,0],[sphere(.7).material(via.color,via),.5],[blue,1]]) {
    const reference=await paint(shape)
    reference(time)
    const expected=await pixels()
    fade(time)
    assert.ok(difference(await pixels(),expected)<.1,'Optical finish mismatch at '+time)
    reference.dispose()
  }
  fade.dispose()

  // Disposal invalidates submitted programs and any asynchronous compilation
  // still underway. The application retains ownership of the GPU device.
  draw.dispose()
  draw.dispose()
  assert.throws(()=>draw(0),/disposed/i)
  assert.throws(()=>draw.shutter(0,.1,4),/disposed/i)
  assert.equal(regular(0),1)
  const pending=renderer.compile(scene)
  renderer.dispose()
  await assert.rejects(pending,/disposed/i)
  await assert.rejects(renderer.compile(scene),/disposed/i)
  assert.throws(()=>regular(0),/disposed/i)
  await device.queue.onSubmittedWorkDone()
  const error=await device.popErrorScope()
  assert.ok(!error,error?.message)
  console.log(adapter.info.description || adapter.info.architecture,'progressive reset and convergence passed',{early,late})
} finally {
  renderer.dispose()
  read.destroy()
  texture.destroy()
  device.destroy()
}
