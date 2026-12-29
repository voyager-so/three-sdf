import test from 'node:test'
import assert from 'node:assert/strict'
import {pairedRatios} from '../tools/compare/paired.js'

test('alternating an identical first-draw penalty does not favor either build',()=>{
  const a=[2,1,2,1,2,1],b=[1,2,1,2,1,2]
  for(const {p50,p95,wins} of [pairedRatios(a,b),pairedRatios(b,a)]){
    assert.ok(Math.abs(p50-1)<1e-12)
    assert.equal(p95,2)
    assert.equal(wins,3)
  }
})

test('paired median is reciprocal and excludes invalid timings without re-pairing',()=>{
  const a=[4,2,5,0,2,1],b=[3,6,5,1,0,2]
  const forward=pairedRatios(a,b)
  assert.equal(forward.count,4)
  assert.equal(forward.p50,Math.sqrt(2))
  assert.ok(Math.abs(forward.p50*pairedRatios(b,a).p50-1)<1e-12)
  assert.deepEqual(pairedRatios([1,2,3,Infinity],[2,3,4,1]),{count:3,wins:0,p50:1.5,p95:2})
  assert.deepEqual(pairedRatios([0,1,NaN],[1,Infinity,1]),{count:0,wins:0})
})
