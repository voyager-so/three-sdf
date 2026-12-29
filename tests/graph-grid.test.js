import {test} from 'node:test'
import assert from 'node:assert/strict'
import {input,morph,sphere,union,Solid,editable} from '../dist/index.js'
import {fromGrid} from '../dist/stl.js'

function grid() {
  const distances=new Float32Array(27).fill(1)
  distances[13]=-1
  return fromGrid({origin:[-1,-1,-1],spacing:1,size:[3,3,3],distances})
}

const reads=solid=>solid.compile().shader.match(/shapeData\[/g).length

test('repainted and carved grid layers reuse samples at identical coordinates',()=>{
  const g=grid()
  assert.equal(reads(union(g.material('#998877'),g.round(-.1).material('#ffffff'))),8)
  assert.equal(reads(union(g,g.translate(1,0,0))),16)
  assert.equal(reads(union(g,grid())),16)
})

test('grid bindings stay local to nested morph and bounded branches',()=>{
  const g=grid()
  const nested=morph(morph(g,g,input(1)),g,input(0))
  assert.equal(reads(nested),24)
  assert.equal(reads(union(g.bounded(2),g)),16)
})

test('a grid snapshots only the input view, pads its tail and isolates subsequent compilations',()=>{
  const buffer=new Float32Array(34).fill(NaN)
  const samples=buffer.subarray(3,30).fill(1)
  samples[13]=-2
  const shape=fromGrid({size:[3,3,3],origin:[0,0,0],spacing:1,distances:samples})
  buffer.fill(42)
  const one=union(shape,shape.translate(1,0,0)).compile()
  assert.equal(one.shapeData.length,28)
  assert.equal(one.shapeData[13],-2)
  assert.equal(one.shapeData[27],0)
  one.shapeData.fill(0)
  assert.equal(shape.compile().shapeData[13],-2)
})

test('grid slopes ignore row and slice wraparound and every border must be positive',()=>{
  for(const size of [[2,3,4],[5,4,3]]){
    const [nx,ny,nz]=size
    // Every axis has a different known slope. A wrapped edge would
    // change the gradient bound and therefore the emitted step scale.
    const distances=new Float32Array(nx*ny*nz)
    for(let z=0,i=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++)
      distances[i++]=1+2*x+3*y+6*z
    const shape=d=>fromGrid({size,origin:[0,0,0],spacing:1,distances:d})
    assert.ok(shape(distances).compile().shader.includes(')*'+1/Math.hypot(2,3,6)+';'))
    for(let z=0,i=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++,i++){
      for(const value of [NaN,Infinity,-Infinity])
        assert.throws(()=>shape(distances.with(i,value)),/Invalid grid distance/)
      if(!x||!y||!z||x===nx-1||y===ny-1||z===nz-1)
        assert.throws(()=>shape(distances.with(i,0)),/positive exterior border/)
      else assert.doesNotThrow(()=>shape(distances.with(i,-1)))
    }
  }
})

test('editable grids preserve custom snapshots and survive source and output transfers',()=>{
  const distances=new Float32Array(27).fill(1).with(13,-2)
  const g=fromGrid({size:[3,3,3],origin:[0,0,0],spacing:1,distances})
  structuredClone(distances,{transfer:[distances.buffer]})
  const wrapped=new Solid((ctx,p,key)=>{
    const rows=new Float32Array([1,2,3,4])
    ctx.store(rows)
    rows.fill(99)
    return g.emit(ctx,p,key)
  })
  const model=editable(union(wrapped,g.translate(1,0,0))).solid
  const one=model.compile()
  assert.equal(one.tables[0].offset,32)
  assert.deepEqual([...one.shapeData.slice(0,4)],[1,2,3,4])
  assert.equal(one.shapeData[17],-2)
  assert.equal(one.shapeData[31],0)
  const packed=structuredClone(one.shapeData,{transfer:[one.shapeData.buffer]})
  assert.deepEqual(model.compile().shapeData,packed)
})

test('grid samples must stay distinct in float32 along the entire axis',()=>{
  for(const x of [1e8,-1e8,2**24+2,1e40]){
    for(let axis=0;axis<3;axis++){
      const origin=[-1,-1,-1].with(axis,x)
      const distances=new Float32Array(5**3).fill(1)
      distances[62]=-1
      assert.throws(()=>fromGrid({origin,spacing:1,size:[5,5,5],distances}),/Recenter/)
    }
  }
})

test('gridUnion falls back to a plain union outside the standalone grid',()=>{
  const a=sphere(1),b=sphere(.5).translate(1,0,0)
  const field=a.gridUnion(b,.1)
  // Three and distance-only shaders have no grid to read.
  assert.equal(field.shader(),a.union(b,.1).shader())
  assert.equal(field.compile({storageReference:'rows.value'}).shader,a.union(b,.1).compile({storageReference:'rows.value'}).shader)
  // Three slots are available. Further branches stay ordinary unions.
  const {shader}=[0,1,2,3].reduce(s=>s.gridUnion(b),a).compile()
  assert.ok(shader.includes('isoBounds[2]')&&!shader.includes('isoBounds[3]'))
})
