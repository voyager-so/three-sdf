// Test the sampler with real GPU dispatch and mapped readback.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {sphere,box,capsule,halfSpace,editable,input,add,wave,ellipsoid,morph} from '../../dist/index.js'
import {fromGrid,bakeMesh,readBinarySTL} from '../../dist/stl.js'
import {sampleGrid,extractMesh,writeBinarySTL} from '../../dist/extract.js'
import {washer,tilted,inspect} from '../washer.js'
Object.assign(globalThis,globals)
// Dawn's Node binding requires the instance to stay rooted across async
// work. Large CPU mesh conversions can trigger GC between GPU operations.
globalThis.navigator.gpu=create([])
let device
try {
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter) throw Error('No WebGPU adapter')
  device=await adapter.requestDevice()
  device.pushErrorScope('validation')
  const options={radius:1.5,resolution:24}
  const shape=sphere(.7).translate(add(wave(-.25,.25,4),input(0)),0,0)
  const values=[.125]
  const job=sampleGrid(device,shape,{...options,time:2,values,center:[.125,0,0]})
  values[0]=100
  const grid=await job
  assert.deepEqual(grid.size,[25,25,25])
  const at=(g,x,y,z)=>g.distances[x+g.size[0]*(y+g.size[1]*z)]
  for(let z=0;z<25;z++) for(let y=0;y<25;y++) for(let x=0;x<25;x++){
    const expected=Math.hypot(x-14,y-12,z-12)*.125-.7
    assert.ok(Math.abs(at(grid,x,y,z)-expected)<1e-5)
  }
  // A blade with a drilled mounting hole. Fit short axes without changing
  // which points land on the surface, even on odd lattices.
  const blade=editable(capsule([-2.5,0,0],[2.5,0,0],.198)
    .union(box(1.16,.124,.82,.05).translate(-2,0,0)))
  blade.carve([-2.13,-.5,0],.13,[-2.13,.5,0])
  for(const resolution of [63,64,128,160]){
    const cube=await sampleGrid(device,blade.solid,{radius:3,resolution})
    const crop=await sampleGrid(device,blade.solid,{radius:[3,.375,.5625],resolution})
    const [nx,ny,nz]=crop.size
    assert.equal(nx,resolution+1)
    assert.ok(crop.distances.length<cube.distances.length/25)
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      assert.equal(at(crop,x,y,z),at(cube,x,y+(nx-ny)/2,z+(nx-nz)/2))
    }
    const original=writeBinarySTL(extractMesh(cube))
    const fitted=writeBinarySTL(extractMesh(crop))
    assert.ok(Buffer.from(original).equals(Buffer.from(fitted)),'Cropping changed the STL')
    console.log(resolution+' cells, identical STL',cube.distances.byteLength,'→',crop.distances.byteLength,'bytes sampled')
  }
  // Check the oblique cut, its complement and a moving band on real WGSL.
  const section=halfSpace([3,4,0],input(0))
  for(const height of [-.25,.125]){
    const opts={radius:1,resolution:8,values:[height]}
    const ball=sphere(.875)
    const lower=await sampleGrid(device,ball.intersect(section),opts)
    const upper=await sampleGrid(device,ball.subtract(section),opts)
    const band=await sampleGrid(device,section.shell(.1),opts)
    for(let z=0;z<=8;z++)for(let y=0;y<=8;y++)for(let x=0;x<=8;x++){
      const d=(3*(x-4)+4*(y-4))/20-height
      const r=Math.hypot(x-4,y-4,z-4)*.25-.875
      assert.ok(Math.abs(at(lower,x,y,z)-Math.max(r,d))<1e-6)
      assert.ok(Math.abs(at(upper,x,y,z)-Math.max(r,-d))<1e-6)
      assert.ok(Math.abs(at(band,x,y,z)-Math.abs(d)+.05)<1e-6)
    }
  }
  // A moving support plane used to create an extra lobe beyond the tip.
  // The offset measured +.244 here at z=0 but -.012 just .01 farther on.
  const fin=ellipsoid(1.43,.041,.019)
  const blended=morph(fin,sphere(.52).translate(1.7,0,0),.05)
  for(const field of [fin.round(.026),blended]){
    const probe=await sampleGrid(device,field,{center:[1.7,0,0],radius:.04,resolution:8})
    assert.ok(probe.distances.every(d=>d>0),'Unexpected surface beyond the tip')
    for(let i=1;i<=8;i++)
      assert.ok(Math.abs(at(probe,4,4,i)-at(probe,4,4,i-1))<=probe.spacing+1e-6)
  }
  const tip=await sampleGrid(device,fin,{center:[1.43,0,0],radius:.04,resolution:16})
  assert.ok(at(tip,7,8,8)<0 && Math.abs(at(tip,8,8,8))<1e-6 && at(tip,9,8,8)>0)
  // Off-axis samples must still follow the true ellipsoid, even near a tip.
  for(let j=0;j<17;j++)for(let i=0;i<17;i++){
    const level=Math.hypot((1.39+i*tip.spacing)/1.43,(j-8)*tip.spacing/.041)
    if(Math.abs(level-1)>1e-5)assert.equal(at(tip,i,j,8)<0,level<1)
  }
  const edit=editable(box(1.8,1.8,1.8))
  edit.carve([0,0,-2],.23,[0,0,2])
  const cut=sampleGrid(device,edit.solid,options)
  edit.undo()
  const hollow=await cut
  const solid=await sampleGrid(device,edit.solid,options)
  assert.ok(at(hollow,12,12,12)>.2&&at(solid,12,12,12)<-.8)
  const second=await sampleGrid(device,fromGrid(hollow),options)
  assert.ok(at(second,12,12,12)>0&&at(second,16,12,12)<0)
  const result=extractMesh(hollow)
  const file=writeBinarySTL(result)
  const baked=bakeMesh(readBinarySTL(file),{resolution:20})
  // Inspect the center of the rebaked through-hole and a solid point
  // alongside it. Bounds change because bakeMesh fits its own padding.
  const probe=x=>at(baked,...[x,0,0].map((v,k)=>Math.round((v-baked.origin[k])/baked.spacing)))
  assert.ok(probe(0)>0 && probe(.5)<0,'Round-trip lost the bore')
  // A tilted washer contains a sealed cavity. Drilling through both walls
  // joins the two shells. Keep the same frame for import, edit and export.
  const point=tilted(30)
  const stl=mesh=>readBinarySTL(writeBinarySTL(mesh))
  const rim=bakeMesh(stl(washer(.25,true,point)),{resolution:32})
  const part=editable(fromGrid(rim))
  part.carve(point(.59,0,-.95),.15,point(.59,0,.95))
  const crop={center:point(0,0,0),radius:1.25,resolution:24}
  const capture=sampleGrid(device,part.solid,crop)
  part.undo()
  const drilled=stl(extractMesh(await capture,{method:'cubes'}))
  const intact=stl(extractMesh(await sampleGrid(device,part.solid,crop),{method:'cubes'}))
  for(const [mesh,shells,handles] of [[intact,2,2],[drilled,1,3]]){
    const result=inspect(mesh)
    assert.equal(result.shells,shells)
    assert.equal(result.handles,handles)
  }
  const imported=bakeMesh(drilled,{resolution:28})
  const wall=x=>at(imported,...point(x,0,.31).map((v,k)=>Math.round((v-imported.origin[k])/imported.spacing)))
  assert.ok(wall(.59)>0 && wall(-.59)<0,'Through-hole moved on reimport')
  const error=await device.popErrorScope()
  assert.ok(!error,error?.message)
  console.log('GPU field samples matched the sphere, live controls, edit snapshots and grid signs on',adapter.info.description)
} finally {
  device?.destroy()
  delete globalThis.navigator.gpu
}
