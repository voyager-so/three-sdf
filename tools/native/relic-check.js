// Validate the displayed pixels and the local exportable field together.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {createSurface} from '../../dist/index.js'
import {extractMesh,sampleGrid,writeBinarySTL} from '../../dist/extract.js'
import {bakeMesh,readBinarySTL} from '../../dist/stl.js'
import {localRay} from '../../examples/player/drill.js'
import {openModel,relic} from '../../examples/relic.js'
Object.assign(globalThis,globals)

globalThis.navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter) throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
device.pushErrorScope('validation')
const size={width:128,height:80},format='rgba8unorm'
const texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
const renderer=createSurface(device,format,size,()=>texture.createView())
const buffer=device.createBuffer({size:128*80*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
async function pixels(){
  const encoder=device.createCommandEncoder()
  encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:size.width*4},size)
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const image=Buffer.from(new Uint8Array(buffer.getMappedRange()))
  buffer.unmap()
  return image
}

try {
  const scene=relic({
    positions:[1,1,1, 1,-1,-1, -1,1,-1, -1,-1,1],
    indices:[0,1,2, 1,3,2, 3,0,2, 0,1,3]
  })
  const draw=await scene.compileModel(renderer)
  const view={yaw:.55,pitch:-.25,zoom:1.3,values:[-4.8,.16]}
  const frame=async()=>{draw(1.5,view);return pixels()}
  const before=await frame()
  const snapshot=draw.snapshot(3.1,[8])
  assert.equal(snapshot.time,3.1)
  assert.deepEqual(snapshot.values,[4.8,.17])
  assert.equal(draw.model.time,1.5)
  assert.deepEqual(draw.model.values,view.values)
  assert.equal(await draw.actions.fire(.98,.97),false)
  const pending=draw.actions.fire(.06,.03)
  draw.actions.cancelPick()
  assert.equal(await pending,false)
  assert.equal(draw.actions.count,0)
  assert.equal(await draw.actions.fire(.06,.03),true)
  const after=await frame()
  assert.ok(!before.equals(after),'Expected a visible bore')
  assert.equal(await draw.actions.fire(.06,.03),false,'New hole should remain open')
  draw.actions.undo()
  assert.ok(before.equals(await frame()),'Undo should restore the model')
  draw.actions.redo()
  draw(4.5,{zoom:.8})
  assert.ok(after.equals(await frame()),'Seek and redo should preserve the same cut')
  draw.dispose()
  // Load a narrow, off-center plate. Pick it after both the presentation
  // and orbit rotate, then verify the drill at its local STL coordinates.
  const file=writeBinarySTL({
    positions:[4,7,9, 12,7,9, 12,9,9, 4,9,9, 4,7,10, 12,7,10, 12,9,10, 4,9,10],
    indices:[0,1,2,2,3,0,4,5,6,6,7,4,0,1,5,5,4,0,3,2,6,6,7,3,0,3,7,7,4,0,1,2,6,6,5,1]
  })
  const plate=await openModel(new File([file],'plate.stl'))
  const imported=await plate.compileModel(renderer)
  const x=.12,y=.11,t=1.5
  const {origin,direction}=localRay(plate.camera(t),view,[0,Math.PI/6],x,y)
  const point=origin.map((v,k)=>v-direction[k]*origin[2]/direction[2])
  function sign(grid,point){
    const [a,b,c]=point.map((p,i)=>Math.round((p-grid.origin[i])/grid.spacing))
    return Math.sign(grid.distances[a+grid.size[0]*(b+grid.size[1]*c)])
  }
  const sample=resolution=>{
    const model=imported.snapshot(t,view.values)
    return sampleGrid(device,model.solid,{...model,resolution})
  }
  imported(t,view)
  const uncut=await pixels()
  assert.equal(sign(await sample(40),point),-1)
  assert.ok(await imported.actions.fire(x,y))
  imported(t,view)
  assert.ok(!uncut.equals(await pixels()))
  imported(4.1,{yaw:-.2})
  for(const n of [40,96]){
    const grid=await sample(n)
    assert.ok(grid.distances.length<(n+1)**3/10)
    assert.equal(sign(grid,point),1)
    assert.equal(sign(grid,[0,0,0]),-1)
    const bytes=writeBinarySTL(extractMesh(grid))
    if(n===40){
      const baked=bakeMesh(readBinarySTL(bytes),{resolution:40})
      assert.equal(sign(baked,point),1)
      assert.equal(sign(baked,[0,0,0]),-1)
    }
  }
  imported.dispose()
  const error=await device.popErrorScope()
  assert.ok(!error,error?.message)
  console.log('Relic display, picks, seek and fitted STL round trip passed')
}finally{
  renderer.dispose()
  texture.destroy()
  buffer.destroy()
  device.destroy()
  delete globalThis.navigator.gpu
}
