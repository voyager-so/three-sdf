import {test} from 'node:test'
import assert from 'node:assert/strict'
import {writeBinarySTL} from '../dist/extract.js'
import {readBinarySTL, bakeMesh} from '../dist/stl.js'

const positions=[0,0,0, 1,0,0, 0,1,0, 0,0,1]
const indices=[0,2,1, 0,1,3, 0,3,2, 1,2,3]
test('binary STL round-trips indexed geometry, outward normals and triangle soup',()=>{
  const file=writeBinarySTL({positions,indices})
  const view=new DataView(file)
  assert.equal(file.byteLength,84+50*4)
  assert.equal(view.getUint32(80,true),4)
  assert.equal(view.getFloat32(92,true),-1)
  const soup=readBinarySTL(file)
  assert.deepEqual(writeBinarySTL(soup),file)
  const options={resolution:12}
  assert.deepEqual(bakeMesh(soup,options),bakeMesh({positions,indices},options))
})

test('binary STL rejects truncated or invalid geometry and float32 collapse',()=>{
  for(const mesh of [{positions},{positions,indices:indices.slice(1)},
      {positions,indices:[-1,...indices.slice(1)]},
      {positions:[Infinity,...positions.slice(1)],indices},
      {positions:positions.map(x=>x*1e-50),indices},
      {positions,indices:{length:3*2**24}}])
    assert.throws(()=>writeBinarySTL(mesh),RangeError)
})
