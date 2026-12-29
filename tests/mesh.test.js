import test from 'node:test'
import assert from 'node:assert/strict'
import {bakeMesh,fromGrid,fromMesh,readBinarySTL} from '../dist/stl.js'
import {editable,morph,input} from '../dist/index.js'

const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
  [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]
const triangles=[[0,1,2],[2,3,0],[4,5,6],[6,7,4],
  [0,1,5],[5,4,0],[3,2,6],[6,7,3],[0,3,7],[7,4,0],[1,2,6],[6,5,1]]
const indices=triangles.flat()
const cube={positions:corners.flat(),indices}
const soup=indices.flatMap(i=>corners[i])
const resolution=12

function check(grid,expected){
  const [nx,ny,nz]=grid.size
  let index=0
  for(let k=0;k<nz;k++) for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){
    const p=[i,j,k].map((n,t)=>grid.origin[t]+grid.spacing*n)
    const value=grid.distances[index++],target=expected(p)
    if(Math.abs(value-target)>1e-6) assert.fail(p+' expected '+target+', got '+value)
    assert.ok(Number.isFinite(value))
  }
}

function boxDistance(p,h){
  const q=p.map(x=>Math.abs(x)-h)
  return Math.hypot(...q.map(x=>Math.max(0,x)))+Math.min(0,Math.max(...q))
}

test('rays on shared diagonals count once, regardless of winding, indexing and triangle order',()=>{
  const indexed=bakeMesh(cube,{resolution})
  check(indexed,p=>boxDistance(p,1))
  const flipped=triangles.flatMap(([a,b,c],i)=>i%2?[b,a,c]:[a,b,c]).reverse()
  const mixed=bakeMesh({positions:new Float32Array(cube.positions),indices:new Uint16Array(flipped)},{resolution})
  assert.deepEqual(mixed,indexed)
  assert.deepEqual(bakeMesh({positions:soup},{resolution}),indexed)
})

test('hollow mesh has an empty center and a solid wall',()=>{
  const hollow={positions:[...soup,...soup.map(x=>x*.5)]}
  check(bakeMesh(hollow,{resolution}),p=>Math.max(boxDistance(p,1),-boxDistance(p,.5)))
})

test('tiny UV seam gaps weld at all scales, larger gaps remain open',()=>{
  for(const s of [1e-5,1,1e5]){
    const positions=soup.map((x,i)=>(x+(i%3===0?1:0))*s)
    const expected=bakeMesh({positions},{resolution})
    positions[0]=-1e-8*s
    assert.doesNotThrow(()=>bakeMesh({positions},{resolution}))
    positions[0]=1e-5*s
    assert.throws(()=>bakeMesh({positions},{resolution}),/closed/)
    positions[0]=0
    // Unreferenced outliers must not set the welding tolerance or volume.
    const mesh={positions:positions.concat(1e12,0,0),indices:Array.from(indices.keys())}
    assert.deepEqual(bakeMesh(mesh,{resolution}),expected)
  }
})

test('mesh welding checks neighboring cells across zero and rejects distant aliases',()=>{
  const positions=soup.map(v=>v+1)
  const expected=bakeMesh({positions},{resolution})
  // The second occurrence of (0,0,0) moves into the negative octant.
  positions.fill(-5e-8,15,18)
  assert.deepEqual(bakeMesh({positions},{resolution}),expected)
  positions.fill(0,15,18)
  positions[15]=65536*2e-7
  assert.throws(()=>bakeMesh({positions},{resolution}),/closed/)
})

test('invalid mesh dimensions, indices, vertices and topology fail before baking',()=>{
  const invalid=[
    {positions:[1,2]}, {positions:soup.slice(3)}, {positions:[...soup,0,0,0]},
    {...cube,indices:indices.slice(0,-3)}, {...cube,indices:[...indices,0,1,2]},
    {...cube,indices:indices.with(0,0.5)}, {...cube,indices:indices.with(2,8)},
    {...cube,indices:indices.with(2,1)}, {positions:soup.with(0,NaN)},
    {positions:soup.with(0,'1')}, {positions:soup.with(0,1e40)}
  ]
  for(const mesh of invalid) assert.throws(()=>bakeMesh(mesh,{resolution}))
  for(const n of [1,161,8.5,NaN]) assert.throws(()=>bakeMesh(cube,{resolution:n}))
  assert.throws(()=>bakeMesh({positions:soup.map(x=>x*3.3e38)},{resolution}),/bounds/)
  // Two tiny disconnected cubes straddle the grid's center line and all
  // samples miss both interiors. Returning an invisible solid hides the issue.
  const offset=s=>soup.map((x,i)=>x+(i%3===0?s:0))
  assert.throws(()=>bakeMesh({positions:offset(50).concat(offset(-50))},{resolution}),/interior samples/)
})

test('a baked field is an immutable reusable solid, including inside a live morph',()=>{
  const grid=bakeMesh(cube,{resolution})
  const shape=fromGrid(grid)
  const data=fromMesh(cube,{resolution}).compile().shapeData
  grid.distances.fill(123)
  assert.deepEqual(shape.compile().shapeData,data)
  const edits=editable(shape)
  const model=morph(shape,edits.solid,input(0)).compile()
  assert.equal(model.tables.length,1)
  assert.equal(model.tables[0].offset,data.length)
  assert.deepEqual(model.shapeData.slice(0,data.length),data)
  assert.throws(()=>shape.shader(),/compile/)
})

test('malformed distance grids fail before upload',()=>{
  const grid=bakeMesh(cube,{resolution})
  for(const bad of [
    {size:[1,2,3]}, {origin:[NaN,2,3]}, {spacing:0}, {distances:new Float32Array(1)},
    {distances:grid.distances.with(0,-1)}, {distances:grid.distances.with(50,Infinity)}
  ]) assert.throws(()=>fromGrid({...grid,...bad}))
})

test('binary STL accepts little-endian triangle soup and rejects bad file lengths',()=>{
  const data=new ArrayBuffer(84+50*triangles.length)
  const view=new DataView(data)
  view.setUint32(80,triangles.length,true)
  soup.forEach((x,i)=>view.setFloat32(96+50*Math.floor(i/9)+4*(i%9),x,true))
  assert.deepEqual(bakeMesh(readBinarySTL(data),{resolution}),bakeMesh(cube,{resolution}))
  assert.throws(()=>readBinarySTL(data.slice(0,83)))
  assert.throws(()=>readBinarySTL(data.slice(0,-1)))
  view.setUint32(80,0xffffffff,true)
  assert.throws(()=>readBinarySTL(data))
})

test('f32 translation noise cannot add a half-cell shift at integral spans',()=>{
  const bake=(offset,thickness=.75)=>bakeMesh({
    positions:soup.map((v,i)=>offset[i%3]+(i%3===2?v*thickness/2:v))
  },{resolution:16})
  const base=bake([0,0,0])
  assert.deepEqual(base.size,[20,20,10])
  for(const offset of [[0,0,.6],[.28,.41,.128],[8.37,-8,.375]]){
    const moved=bake(offset)
    assert.deepEqual(moved.size,base.size)
    for(let i=0;i<moved.distances.length;i++)
      assert.ok(Math.abs(moved.distances[i]-base.distances[i])<2e-6)
  }
  // Rounding can even change which axis sets the spacing.
  const swapped=soup.map((v,i)=>i%3===0?64.004+v:i%3===1?.999999*v:.375*v)
  assert.deepEqual(bakeMesh({positions:swapped},{resolution:16}).size,base.size)
  assert.equal(bake([0,0,.6],.7501).size[2],11,'real growth still adds a layer')
})

test('fixed samples preserve coordinates when subsequent geometry shrinks',()=>{
  const first=bakeMesh(cube,{resolution})
  const layout={...first,get distances(){throw Error('Must not touch old samples')}}
  const smaller={positions:soup.map(v=>v*.75)}
  const next=bakeMesh(smaller,{layout})
  for(const key of ['size','origin']){
    assert.deepEqual(next[key],first[key])
    assert.notEqual(next[key],first[key])
  }
  assert.equal(next.spacing,first.spacing)
  check(next,p=>boxDistance(p,.75))
  assert.deepEqual(fromMesh(smaller,{layout}).compile().shapeData,fromGrid(next).compile().shapeData)
})

test('custom layouts reject clipping, invalid dimensions and ambiguous resolution',()=>{
  const layout={size:[9,9,9],origin:[-2,-2,-2],spacing:.5}
  assert.throws(()=>bakeMesh(cube,{resolution,layout}),/resolution or layout/)
  for(const change of [
    {size:[0,9,9]},{size:[165,9,9]},{size:[9,8.5,9]},{size:[9,9,9,1]},
    {origin:[-2,-2]},{origin:[-2,NaN,-2]},{spacing:0},{spacing:Infinity},{spacing:'0.5'}
  ]) assert.throws(()=>bakeMesh(cube,{layout:{...layout,...change}}),RangeError)
  const tiny=Math.fround(1e-30)
  const small={size:[5,5,5],origin:Array(3).fill(-tiny*(1+Number.EPSILON)),spacing:.75*tiny}
  assert.throws(()=>bakeMesh({positions:soup.map(x=>x*tiny)},{layout:small}),/border/)
  // A far corner can overflow even though each coordinate fits in float32.
  const far={size:[3,3,3],origin:Array(3).fill(-2.5e38),spacing:2.5e38}
  assert.throws(()=>bakeMesh(cube,{layout:far}),/distance exceeds/)
  for(const change of [{origin:[-1,-2,-2]},{size:[9,7,9]},{size:[5,9,9]}])
    assert.throws(()=>bakeMesh(cube,{layout:{...layout,...change}}),/border/)
})

test('a blocked worker constructor points to CSP and the synchronous alternative',async t=>{
  const {bakeMeshAsync,writeGridSTLAsync}=await import('../dist/stl-async.js')
  const cause=new DOMException('Denied','SecurityError')
  const previous=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'Worker',previous)
    else delete globalThis.Worker
  })
  globalThis.Worker=class {constructor(){throw cause}}
  await assert.rejects(bakeMeshAsync(cube),{message:/CSP.*blob:.*bakeMesh/,cause})
  await assert.rejects(writeGridSTLAsync({}),{message:/CSP.*blob:.*writeBinarySTL/,cause})
})
