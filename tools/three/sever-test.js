import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Line3,PerspectiveCamera,Ray,Raycaster,Vector3} from 'three/webgpu'
import {boreLength,crownBounds,sever as section,towers} from './sever.js'

const cuts=(rays,radius)=>rays.map(r=>({
  start:r.origin,end:r.at(boreLength,new Vector3()),ray:r.direction,radius
}))
const sever=(rays,radius,tower,earlier)=>section(cuts(rays,radius),tower,earlier)

// Authored opening poses. Coordinates are fractions from the upper left.
// Omit the sample indices that missed the district in a CPU ray march.
function pose(distance,angle,height,lookAt){
  const camera=new PerspectiveCamera(39,1.6,.05,180)
  camera.position.set(distance*Math.sin(angle),height,distance*Math.cos(angle))
  camera.lookAt(0,lookAt,0)
  camera.updateMatrixWorld()
  return camera
}
const breach=(yaw=0)=>pose(11.9,yaw-.57,-1.27,.24)
const nocturne=pose(10.84,-.49,.021,.67)
function stroke([x,y],[u,v],segments,misses=[],camera=breach()){
  const caster=new Raycaster(),rays=[]
  for(let i=0;i<=segments;i++)if(!misses.includes(i)){
    caster.setFromCamera({x:2*(x+(u-x)*i/segments)-1,y:1-2*(y+(v-y)*i/segments)},camera)
    rays.push(caster.ray.clone())
  }
  return rays
}
const opening=()=>stroke([.3,.35],[.7,.35],23,[5,6,17])

// Independently check distances to the quantized capsules at the four
// corners, along the edges and in the interior of every accepted fixture.
function check(rays,radius,tower=crownBounds){
  const split=sever(rays,radius,tower)
  const {normal,offset}=split
  assert.equal(split.radius,radius)
  assert(normal.y>0)
  const stored=p=>new Vector3(...p.toArray().map(Math.fround))
  const axes=rays.map(ray=>new Line3(stored(ray.origin),stored(ray.at(boreLength,new Vector3()))))
  const {cx,cz,x:w,z:d}=tower
  for(let i=-8;i<=8;i++)for(let j=-8;j<=8;j++){
    const x=cx+w*i/8,z=cz+d*j/8
    const point=new Vector3(x,(offset-normal.x*x-normal.z*z)/normal.y,z)
    assert(axes.some(a=>a.closestPointToPoint(point,true,new Vector3()).distanceTo(point)<radius-.009))
  }
  return split
}

test('horizontal, diagonal and orbited slashes remove the entire apex section',()=>{
  const rays=opening()
  const plane=check(rays,.57)
  assert.equal(plane.impactRadius,plane.radius)
  assert.deepEqual(check([...rays].reverse(),.57),plane)
  assert(Math.abs(plane.offset/plane.normal.y-1.542)<.001)
  check(stroke([.35,.4],[.65,.3],18,[2,3,15,16,17,18]),.57)
  check(stroke([.3,.35],[.7,.35],36,[7,8,9,10,26,27,28,29,30,31],breach(.8)),.65*.57)
})

test('do not infer separation from endpoints, partial coverage or a bridge-level slash',()=>{
  const rays=opening()
  rays.splice(8,4)
  assert.equal(sever(rays,.57),undefined)
  assert.equal(sever(stroke([.45,.35],[.55,.35],6),.57),undefined)
  assert.equal(sever(stroke([.3,.5],[.7,.5],23,[5,6]),.57),undefined)
  assert.equal(sever(stroke([.5,.1],[.5,.9],29),.57),undefined)
  assert.equal(sever([rays[0]],.57),undefined)
})

test('finite brush tips and a common perspective origin are required',()=>{
  const rays=opening()
  for(const ray of rays)ray.direction.multiplyScalar(.2)
  assert.equal(sever(rays,.57),undefined)
  const moved=opening()
  moved[3].origin.x+=.1
  assert.equal(sever(moved,.57),undefined)
})

test('a grazing overlap smaller than the field tolerance margin cannot trigger a split',()=>{
  const pair=gap=>[-gap,gap].map(x=>new Ray(
    new Vector3(0,1.5,10),new Vector3(x,0,-10-crownBounds.z).normalize()
  ))
  check(pair(.645),.66)
  assert.equal(sever(pair(.655),.66),undefined)
})

test('partly overlapping bores meet at the scallop before a full diameter falls',()=>{
  const r=.66,x=.585
  const tap=(u,y=1.25)=>new Ray(new Vector3(0,y,10),new Vector3(u,0,-10).normalize())
  const pair=[tap(-x),tap(x)]
  const split=sever(pair,r)
  // At the back wall (z=-.79), the x=0 column is equidistant from
  // both horizontal rays. Their circular sections give the exact gap.
  const distance=x*10.79/Math.hypot(x,10)
  const half=Math.sqrt(r*r-distance*distance)
  assert.equal(split.radius,r)
  assert.ok(Math.abs(split.impactRadius-half)<r/16)
  // Shift the same gap halfway between the coarse probe columns.
  const shifted=sever([tap(-x+.04),tap(x+.04)],r)
  assert.ok(Math.abs(shifted.impactRadius-half)<r/16)
  // A separate bore below the cut must not delay first contact.
  assert.equal(sever(pair,r,crownBounds,cuts([tap(0,.4)],.3705)).impactRadius,split.impactRadius)
  // A wider opening through the same column removes both contact points.
  const recut=sever(pair,r,crownBounds,cuts([tap(0)],r))
  assert.ok(recut.impactRadius>.55)
  // Culling distant history must keep a real overlapping cut even at capacity.
  const history=cuts(Array.from({length:1021},()=>tap(9)),r)
  assert.equal(sever(pair,r,crownBounds,history).impactRadius,split.impactRadius)
  assert.equal(sever(pair,r,crownBounds,[...history,...cuts([tap(0)],r)]).impactRadius,recut.impactRadius)
  // No wall above this section. Empty air cannot trigger an early hit.
  assert.equal(sever([tap(-x,2.5),tap(x,2.5)],r).impactRadius,r)
})

test('one diagonal Nocturne stroke severs all three towers until the outermost bore is lost',()=>{
  const rays=stroke([.18,.34],[.785,.56],44,[0,1,13,14,15,16,31,42,43,44],nocturne)
  const radius=.77*.57
  const shared=sever(rays,radius)
  assert.equal(shared.impactRadius,radius)
  for(const tower of towers)assert.deepEqual(check(rays,radius,tower),shared)
  rays.pop()
  assert.deepEqual(towers.map(t=>!!sever(rays,radius,t)),[true,true,false])
})

test('short Nocturne strokes can independently sever the apex or either relay',()=>{
  const radius=.77*.57
  const shots=[
    stroke([.4,.4],[.58,.4],13,[0],nocturne),
    stroke([.2,.4],[.36,.4],12,[0,12],nocturne),
    stroke([.6,.4],[.85,.4],18,[12,13,14,15,16,17,18],nocturne)
  ]
  assert(towers[1].cx<0&&towers[2].cx>0)
  for(const [i,rays] of shots.entries()){
    check(rays,radius,towers[i])
    for(const other of towers)if(other!==towers[i])assert.equal(sever(rays,radius,other),undefined)
  }
})

test('only overlapping finite cuts can finish a section from another viewpoint',()=>{
  // A horizontal section assembled from two groups with different radii.
  // Aim the current stroke from the near face, earlier bores from behind.
  const ray=x=>new Ray(new Vector3(0,1.4,10),new Vector3(x,0,-10).normalize())
  const right=[ray(.12),ray(.6),ray(1.03)]
  const prior=(x,radius=.34)=>({
    start:new Vector3(x,1.4,-9),end:new Vector3(x,1.4,7),radius
  })
  const left=[prior(-1.03),prior(-.54),prior(-.16,.25)]
  assert.equal(sever(right,.32),undefined)
  const joined=sever(right,.32,crownBounds,left)
  assert.equal(joined.offset,1.4)
  assert(joined.normal.equals(new Vector3(0,1,0)))
  // Both outer edges and the center are clear, yet an interior web remains.
  assert.equal(sever(right,.32,crownBounds,[left[0],left[2]]),undefined)
  assert.equal(sever(right,.32,crownBounds,[left[0],prior(-.54,.08),left[2]]),undefined)
  left[1].end.z=.55
  assert.equal(sever(right,.32,crownBounds,left),undefined)
})

test('an aligned tap may complete a section, a distant gesture may not',()=>{
  const taps=cuts(stroke([.41,.4],[.59,.4],4,[],nocturne),.77*.57)
  const distant=cuts(stroke([.685,.4],[.74,.4],4,[],nocturne),.77*.57)
  assert.equal(section(distant,crownBounds,taps),undefined)
  assert(section(taps.slice(-1),crownBounds,taps.slice(0,-1)))
})

test('a narrow earlier stroke advances impact only where it still supports the split',()=>{
  const row=(xs,r)=>cuts(xs.map(x=>new Ray(
    new Vector3(0,1.4,10),new Vector3(x,0,-10).normalize()
  )),r)
  const thin=.65*.57,wide=1.18*.57
  const left=row([-.8,-.25],thin),right=row([.25,.9],wide)
  const radius=earlier=>section(right,crownBounds,earlier)?.radius
  assert.equal(radius([]),undefined)
  assert.equal(radius(left),thin)
  assert.ok(section(right,crownBounds,left).impactRadius<thin)
  // A larger prior cut through the same columns covered both small bores.
  const recut=row([-.8,-.25],wide)
  assert.equal(radius([...left,...recut]),wide)
  assert.equal(radius([...recut,...left]),wide)
  assert.equal(section(right,crownBounds,[...left,...recut]).impactRadius,
    section(right,crownBounds,recut).impactRadius)
})
