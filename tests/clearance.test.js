import test from 'node:test'
import assert from 'node:assert/strict'
import {pinDiameter,study} from '../tools/mesh-clearance.js'

test('a straight pin is limited by projected faces, edges and collapsed projections',()=>{
  const pin=p=>pinDiameter(p,0,1,[0,0,0])
  const wall=[1,-2,4, 1,2,4, 3,2,4]
  assert.equal(pin(wall),2)
  assert.equal(pin([1,-2,1, 1,2,3, 1,2,1]),2)
  assert.equal(pin([...wall,-2,-2,-8, 2,-2,-8, 0,2,-8]),0)
  assert.equal(pin([0,0,0, 1,1,1, 1,1,2]),0)
})

test('both contours preserve perpendicular channels and an isolated cavity on a fixed grid',()=>{
  for(const method of ['cubes','tetrahedra']){
    for(const row of study(24,2,{method,smooth:false})){
      assert.equal(row.shells,2)
      assert.equal(row.handles,3)
      const chamber=row.components.find(c=>c.volume<0)
      assert.ok(chamber?.minX<-.573 && chamber.maxX>-.573)
      assert.ok(Math.abs(row.volume-row.components.reduce((v,c)=>v+c.volume,0))<1e-9)
      assert.ok(row.roof>.03 && row.roof<.06)
      assert.ok(Math.abs(row.changePct)<1)
      assert.ok(row.pinX>.145 && row.pinX<=.2)
      assert.ok(row.pinZ>.145 && row.pinZ<=.2)
    }
  }
})
