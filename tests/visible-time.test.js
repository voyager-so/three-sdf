import test from 'node:test'
import assert from 'node:assert/strict'
import {visibleClock} from '../tools/three/sweep.js'

test('a live gesture counts only visible time and releases its listener',()=>{
  const page=new EventTarget()
  let ms=0,reads=0
  const visible=state=>{
    page.hidden=!state
    page.dispatchEvent(new Event('visibilitychange'))
  }
  visible(false)
  const clock=visibleClock(page,()=>{reads++;return ms})
  ms=80
  visible(false)
  assert.equal(clock.now(),0)
  ms=100
  visible(true)
  ms=143
  assert.equal(clock.now(),43)
  visible(false)
  ms=10000
  assert.equal(clock.now(),43)
  visible(true)
  visible(true)
  ms+=7
  assert.equal(clock.now(),50)
  clock.dispose()
  const count=reads
  visible(false)
  assert.equal(reads,count)
})
