import test from 'node:test'
import assert from 'node:assert/strict'
import { Solid, union, box, halfSpace, movablePlane, capsule, cylinder, sphere, torus, spin, wave, input } from '../dist/index.js'
import {createTableSync} from '../dist/uploads.js'
import starter from '../examples/starter.js'

test('starter animates via time and emits the two scene entry points', () => {
  assert.match(starter.shader,/fn map\(p:vec3f,t:f32\)->vec2f/)
  assert.match(starter.shader,/fn pigment\(p:vec3f,id:f32,t:f32\)->vec4f/)
  assert.match(starter.shader,/TAU\*t\/8\.0/)
  assert.match(starter.shader,/array<vec4f,3>/)
  assert.match(starter.shader,/sdRoundBox\(\w+,vec3f\(1\.0,1\.0,1\.0\),0\.22\)/)
  assert.match(starter.shader,/sdCylinder\(\w+,0\.54,1\.75\)/)
})

test('transforms and paints preserve their input and scale the distance', () => {
  const base = capsule([0,0,0],[1,0,0],0.2)
  const before = base.shader()
  const shape = base.scale(2).union(torus(1,0.24).rotateX(spin(4)),0.03)
    .material([0,1,1]).translate(0,wave(-1,1,4),0)
  assert.equal(base.shader(),before)
  assert.equal(shape.shader(),shape.shader())
  assert.match(shape.shader(),/\.x\*2\.0/)
  assert.match(shape.shader(),/smin\(/)
  assert.match(shape.shader(),/array<vec4f,1>\(vec4f\(0\.0,1\.0,1\.0,0\.0\)\)/)
})

test('intersection and difference negate the right distances', () => {
  const a = sphere(1), b = box(1,1,1)
  for (const k of [0,0.1]) {
    assert.match(a.intersect(b,k).shader(),/-s?min\(-g0\.x,-g1\.x/)
    assert.match(a.subtract(b,k).shader(),/-s?min\(-g0\.x,g1\.x/)
  }
})

test('boolean operations accept live radii and preserve hard constant paths', () => {
  const a=sphere(1), b=box(1,1,1)
  for(const op of ['union','subtract','intersect']){
    assert.equal(a[op](b,0).shader(),a[op](b).shader())
    assert.throws(()=>a[op](b,-.1),RangeError)
    assert.throws(()=>a[op](b,NaN),RangeError)
    assert.match(a[op](b,input(1)).shader(),/smin\(.*frame.controls\[1\]/)
    assert.match(a[op](b,wave(0,.2,3)).shader(),/smin\(.*TAU\*t\/3\.0/)
  }
})

test('reject invalid parameters before submitting to WebGPU', () => {
  for (const invalid of [
    () => cylinder(1,0), () => sphere(Infinity), () => torus(1,NaN),
    () => sphere(1).material('#fff'), () => sphere(1).material('#ffffff',2),
    () => sphere(1).union(sphere(1),-1), () => box(1,1,1,0.6),
    () => sphere(1).material([1,0]), () => capsule([0,0],[1,1],1),
    () => sphere(1).repeat(2,1,'w'), () => sphere(1).radial(2,'wrong'),
    () => sphere(1).ripple('x',.1,[1,2]), () => sphere(1).ripple('w',.1,[1,2,3]),
    () => sphere(1).bands(['#112233'],1,'w'),
    () => spin(0), () => wave(-1,1,Infinity), () => sphere(1).scale(0)
  ]) assert.throws(invalid)
})

test('variadic union avoids a recursive call per solid and preserves tie order',()=>{
  const s=sphere(1), a=s.translate(3,0,0), b=s.material('#af8142')
  assert.equal(union(s,a,b).shader(),s.union(a).union(b).shader())
  assert.equal(union(...Array(10000).fill(s)).shader().match(/nearer\(/g).length,9999)
})

test('geometry packing snapshots mutable data and keeps mixed table offsets in floats',()=>{
  const source={version:0,data:new Float32Array([5,6,7,8])}
  const base=sphere(1)
  const single=new Solid((ctx,p,key)=>{
    assert.equal(ctx.dynamic(source),0)
    return base.emit(ctx,p,key)
  })
  const first=single.compile()
  assert.notEqual(first.shapeData.buffer,source.data.buffer)
  const mixed=new Solid((ctx,p,key)=>{
    assert.equal(ctx.store(1,2,3,4),0)
    assert.equal(ctx.dynamic(source),1)
    source.data[0]=99
    assert.equal(ctx.store([9,10,11,12]),2)
    assert.equal(ctx.dynamic(source),1)
    return base.emit(ctx,p,key)
  }).compile()
  assert.deepEqual([...first.shapeData],[5,6,7,8])
  assert.deepEqual([...mixed.shapeData],[1,2,3,4,5,6,7,8,9,10,11,12])
  assert.deepEqual(mixed.tables,[{source,offset:4,length:4}])
})

test('a distance-only custom field has a valid default palette',()=>{
  const field=new Solid(()=> 'vec2f(length(p)-1.,0.)')
  assert.match(field.shader(),/array<vec4f,1>/)
  assert.match(field.compile().shader,/array<vec2f,1>/)
})

test('half spaces use signed perpendicular offsets and snapshot the unit normal',()=>{
  for(const n of [[0,0,0],[0,NaN,1],[Infinity,1,0],[0,1],[0,0,1,1]]){
    assert.throws(()=>halfSpace(n),RangeError)
    assert.throws(()=>movablePlane(n),RangeError)
  }
  assert.throws(()=>halfSpace([0,1,0],Infinity),RangeError)
  const n=[3,4,0]
  const cut=halfSpace(n,input(0))
  n.fill(0)
  assert.equal(cut.compile().shader,halfSpace([6,8,0],input(0)).compile().shader)
  assert.notEqual(cut.compile().shader,halfSpace([6,8,0],2).compile().shader)
})

test('movable planes share one row per handle and update consumers independently',()=>{
  const normal=[3,4,0]
  const a=movablePlane(normal,.1), b=movablePlane([0,0,1],.5)
  normal.fill(0)
  const solid=box(2,2,2).intersect(a.solid).subtract(b.solid).intersect(a.solid.translate(.2,0,0))
  assert.throws(()=>solid.shader(),/storage/)
  const {shapeData,tables,shader}=solid.compile()
  assert.deepEqual(shapeData,new Float32Array([.6,.8,0,.1,0,0,1,.5]))
  assert.deepEqual(tables.map(t=>[t.offset,t.length]),[[0,4],[4,4]])
  assert.match(solid.compile({storageReference:'isoTable.value'}).shader,/isoTable\.value\[1u\]/)
  const consumer=()=>{
    const sync=createTableSync(tables,shapeData.length)
    sync(()=>{})
    return ()=>{
      const writes=[]
      sync((offset,row)=>writes.push([offset,...row]))
      return writes
    }
  }
  const draw=consumer(), pick=consumer()
  a.set([6,8,0],.1+1e-11) // same stored float32 values
  assert.deepEqual(draw(),[])
  a.set([0,0,1])
  assert.deepEqual(draw(),[[0,0,0,1,0]])
  b.set([0,0,-1],-.25)
  assert.deepEqual(draw(),[[4,0,0,-1,-.25]])
  assert.deepEqual(pick(),[[0,0,0,1,0],[4,0,0,-1,-.25]])
  assert.equal(solid.compile().shader,shader)
  assert.deepEqual(shapeData,new Float32Array([.6,.8,0,.1,0,0,1,.5]))
})

test('invalid plane updates leave the normal, offset and version intact',()=>{
  const plane=movablePlane([1,0,0],.25)
  const [{source}]=plane.solid.compile().tables
  const version=source.version
  for(const bad of [NaN,Infinity,1e100,'1',input(0)]){
    assert.throws(()=>movablePlane([0,1,0],bad),RangeError)
    assert.throws(()=>plane.set([0,1,0],bad),RangeError)
  }
  assert.throws(()=>plane.set([0,0,0],.75),RangeError)
  assert.deepEqual([...source.data],[1,0,0,.25])
  assert.equal(source.version,version)
})

test('root exports are explicit and exclude compiler and upload helpers',async()=>{
  assert.deepEqual(Object.keys(await import('../dist/index.js')),[
    'Solid','add','box','capsule','capsuleCloud','cone','createRenderer','createSurface',
    'cylinder','defineScene','editable','ellipsoid','extrude','fractalDisplace','groupedUnion',
    'gyroid','halfSpace','input','keyframes','lattice','logRepeat','measureFrames','mirror',
    'morph','movablePlane','mul','prism','revolve','shaderSource','sphere','sphereCloud',
    'spin','sweepRing','torus','tube','union','vault','wave'
  ])
})

test('invalid optional bevels and missing guard fields fail before emission',()=>{
  for(const bevel of [NaN,Infinity,1e40,null])assert.throws(()=>cylinder(1,2,bevel),RangeError)
  for(const lower of [undefined,null,{},1])assert.throws(()=>sphere(1).guardedBy(lower),/Solid lower bound/)
})
