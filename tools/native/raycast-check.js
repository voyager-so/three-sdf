// Native WebGPU regression for local-space picks and independent readbacks.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {box,editable,movablePlane,input,sphere,sphereCloud,union,wave,ellipsoid} from '../../dist/index.js'
import {createRaycaster} from '../../dist/raycast.js'
Object.assign(globalThis,globals)

globalThis.navigator??={}
globalThis.navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter) throw Error('No adapter')
const device=await adapter.requestDevice()
device.pushErrorScope('validation')
const near=(x,y)=>assert.ok(Math.abs(x-y)<.002,`expected ${x} near ${y}`)
const eye=[0,0,6],forward=[0,0,-4],options={radius:3}
try {
  for(const bad of [{radius:0},{radius:Infinity},{radius:1,steps:1.5}]){
    await assert.rejects(createRaycaster(device,sphere(1),bad),RangeError)
  }
  // Using the sphere proxy here would add a phantom hit at z=1.2.
  const bounded=sphere(.5).bounded(1,.1)
  for(const [model,value,z] of [
    [bounded.round(input(0)),.2,.7],
    [sphere(1.3).union(bounded,input(0)),.5,1.3]
  ]){
    const cast=await createRaycaster(device,model,options)
    try {near((await cast(eye,forward,{values:[value]})).point[2],z)}
    finally {cast.dispose()}
  }
  // A thin disk must be hittable across its broad face in the default
  // 96 steps. A bound scaled by the shortest radius took 180 on case 1.
  for(const [r,origin] of [
    [[1,1,.02],[2,2,0]],
    [[2,1,.01],[3,3,0]],
    [[.005,1,.25],[0,2,2]],
    [[.5,.001,1],[2,0,2]]
  ]){
    const cast=await createRaycaster(device,ellipsoid(...r),{radius:Math.max(...r)+.5})
    try {
      const hit=await cast(origin,origin.map(x=>-x))
      assert.ok(hit,'Missed thin ellipsoid '+r)
      const k=Math.hypot(...origin.map((x,i)=>x/r[i]))
      origin.forEach((x,i)=>near(hit.point[i],x/k))
      near(hit.distance,Math.hypot(...origin)*(1-1/k))
      // At this symmetry plane the normal has no out-of-plane component.
      const thin=r.indexOf(Math.min(...r))
      near(hit.normal[thin],0)
      if(r[0]===r[1]){
        near(hit.normal[0],Math.SQRT1_2)
        near(hit.normal[1],Math.SQRT1_2)
      }
    } finally {cast.dispose()}
  }
  const pick=await createRaycaster(device,sphere(1).translate(input(0),wave(0,1,4),0),options)
  await assert.rejects(pick(eye,[0,0,0]),RangeError)
  await assert.rejects(pick(eye,forward,{time:Infinity}),RangeError)
  await assert.rejects(pick(eye,forward,{values:[1,2,3,4,5]}),RangeError)
  const [center,parallel,away,miss,shifted,animated,diagonal]=await Promise.all([
    pick(eye,forward),pick([4,0,6],forward),pick(eye,[0,0,1]),
    pick([1.5,0,6],forward),pick(eye,forward,{values:[1.5]}),
    pick([0,1,6],forward,{time:2}),pick([3,4,0],[-3,-4,0])
  ])
  for(const result of [parallel,away,miss,shifted]) assert.equal(result,null)
  near(center.point[2],1)
  near(center.normal[2],1)
  near(center.distance,5)
  assert.equal(center.material,0)
  near(animated.distance,5)
  near(animated.point[1],1)
  near(diagonal.normal[0],.6)
  near(diagonal.normal[1],.8)
  near(diagonal.distance,4)
  const ray={origin:eye,direction:forward}
  const outside={...ray,origin:[4,0,6]}
  const offCenter={...ray,origin:[1.5,0,6]}
  const diagonalRay={origin:[3,4,0],direction:[-3,-4,0]}
  // Cross a workgroup boundary after compacting the slab misses.
  const pattern=[outside,ray,offCenter,diagonalRay]
  const rays=Array.from({length:91},(_,i)=>pattern[i%4])
  const state={time:2,values:[1.5]}
  const pose={...ray,origin:[1.5,1,6]}
  const pendingScalar=pick(eye,forward)
  const moved=pick.batch([ray,pose,outside],state)
  const movedSingle=pick(pose.origin,forward,state)
  state.values[0]=-1
  pose.origin[0]=-1
  const many=pick.batch(rays)
  rays.length=0
  const max=pick.batch(Array(1024).fill(ray))
  const last=pick.batch([offCenter,ray])
  pick.dispose()
  pick.dispose()
  await assert.rejects(pick.batch([]),/disposed/i)
  assert.deepEqual(await pendingScalar,center)
  assert.deepEqual(await moved,[null,await movedSingle,null])
  near((await movedSingle).distance,5)
  assert.deepEqual(await many,Array.from({length:91},(_,i)=>[null,center,null,diagonal][i%4]))
  assert.deepEqual(await max,Array(1024).fill(center))
  assert.deepEqual(await last,[null,center])
  await assert.rejects(pick(eye,forward),/disposed/i)

  // Equal spheres move the union and intersection by k/4. The cutter
  // touches at z=.8, where the two distances differ by .2.
  const red=sphere(1).material('#ff0000')
  const blue=sphere(1).material('#0000ff')
  const cutter=sphere(.8).translate(0,0,1.6).material('#0000ff')
  for(const [op,b,hard,soft] of [
    ['union',blue,1,1.1], ['intersect',blue,1,.9], ['subtract',cutter,.8,.775]
  ]){
    const cast=await createRaycaster(device,red[op](b,input(0)),options)
    for(const radius of [0,.4,-.2,0]){
      const hit=await cast(eye,forward,{values:[radius]})
      near(hit.point[2],radius>0?soft:hard)
      assert.equal(hit.material,1)
    }
    cast.dispose()
  }

  // Two independent planes leave the fourth input free for translation.
  const front=movablePlane([0,0,2],.5), side=movablePlane([1,0,0],-.4)
  const part=box(2,2,2).intersect(front.solid.material('#ff0000'))
    .subtract(side.solid.material('#0000ff')).translate(input(3),0,0)
  const section=await createRaycaster(device,part,options)
  try {
    const initial=section(eye,forward)
    front.set([0,3,4],.2)
    side.set([2,0,0],.2)
    const [empty,face,edge]=await section.batch([
      ray,{origin:[.8,0,6],direction:forward},{origin:[-6,0,0],direction:[1,0,0]}
    ],{values:[0,0,0,.4]})
    near((await initial).point[2],.5)
    assert.equal(empty,null)
    near(face.point[2],.25)
    near(face.normal[1],.6)
    near(face.normal[2],.8)
    near(edge.point[0],.6)
    near(edge.normal[0],-1)
    assert.equal(face.material,1)
    assert.equal(edge.material,2)
  } finally {section.dispose()}

  // Pose two different bases after editing. Both receive the same cuts
  // and additions, with one GPU table and one undo cursor.
  const shared=editable(box(1,1,1),{capacity:4})
  const pair=shared.solid.translate(-1,0,0).union(shared.applyTo(sphere(.8)).translate(input(0),0,0))
  const both=await createRaycaster(device,pair,options)
  try {
    const probes=shift=>both.batch([-1,shift].map(x=>({origin:[x,0,6],direction:forward})),{values:[shift]})
    const original=await probes(1)
    near(original[0].point[2],.5)
    near(original[1].point[2],.8)
    shared.carve([0,0,1],.2,[0,0,-1])
    const bored=probes(1.5)
    shared.add([0,0,0],.1)
    const filled=await probes(1.5)
    assert.deepEqual(await bored,[null,null])
    for(const hit of filled) near(hit.point[2],.1)
    shared.undo()
    assert.deepEqual(await probes(1),[null,null])
    shared.undo()
    assert.deepEqual(await probes(1),original)
    shared.redo()
    assert.deepEqual(await probes(1.5),[null,null])
  } finally {both.dispose()}

  const job=editable(box(2,2,2))
  // A static storage table preceding the mutable one exercises table offsets.
  const scene=union(sphereCloud([[2.4,0,0,.3]]).material('#ffeeee'),job.solid)
  const drill=await createRaycaster(device,scene,options)
  const wallRay={origin:[0,0,1.5],direction:[.3,0,-1]}
  const cluster={origin:[2.4,0,6],direction:forward}
  const patternRays=[ray,cluster,outside,wallRay]
  const before=drill.batch(patternRays)
  const first=drill(eye,forward)
  job.carve([0,0,2],.35,[0,0,-2])
  const during=drill.batch(patternRays)
  const bore=drill(eye,forward)
  const wall=drill([0,0,1.5],[.3,0,-1])
  job.undo()
  const after=drill.batch(patternRays)
  const restored=drill(eye,forward)
  const cloud=drill([2.4,0,6],forward)
  drill.dispose()
  assert.deepEqual(await before,await after)
  assert.deepEqual((await before).slice(0,3),[await first,await cloud,null])
  assert.deepEqual(await during,[null,await cloud,null,await wall])
  near((await first).distance,5)
  assert.equal(await bore,null)
  assert.deepEqual(await restored,await first)
  near((await cloud).distance,5.7)
  assert.equal((await cloud).material,0)
  assert.notEqual((await first).material,0)
  near((await wall).point[0],.35)
  near((await wall).normal[0],-1)
  assert.notEqual((await wall).material,(await first).material)
  const error=await device.popErrorScope()
  assert.ok(!error,error?.message)
  console.log('WebGPU ray queries passed on',adapter.info.description||adapter.info.architecture)
} finally {
  device.destroy()
  delete globalThis.navigator.gpu
}
