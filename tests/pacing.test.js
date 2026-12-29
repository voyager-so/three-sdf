import {test} from 'node:test'
import assert from 'node:assert/strict'
import {playbackPacing} from '../examples/player/pacing.js'

test('the player restores full size when idle and respects fixed sizes and forced input',()=>{
  const play=playbackPacing('auto30')
  for(let i=0;i<240;i++) assert.equal(play.next(i*1000/120,1024,true,true),640)
  assert.equal(play.next(2000,1024,true,false),undefined)
  assert.equal(play.next(2033.34,1024,true,false),640)
  assert.equal(play.next(2040,1024,false,true),1024)
  const fixed=playbackPacing('640')
  assert.equal(fixed.next(0,320,true,false),640)
  assert.equal(fixed.next(1,320,false,false),640)
})

test('late intervals preserve phase until a full frame was missed',()=>{
  const play=playbackPacing('auto60')
  assert.ok(play.next(0,640,true,false))
  assert.ok(play.next(21,640,true,false))
  assert.ok(play.next(34,640,true,false))
  assert.ok(play.next(600,640,true,false))
  assert.equal(play.next(605,640,true,false),undefined)
})

test('playback windows isolate stale completion times and measure submitted cadence',()=>{
  const old=playbackPacing('auto60'), play=playbackPacing('auto60',old.width)
  let ms
  for(let i=0;i<=40;i++){
    const t=i*1000/30
    old.completed(120)
    if(play.next(t,1280,true,false)){
      play.completed(3)
      ms=play.sample(t)??ms
    }
  }
  assert.ok(Math.abs(ms-1000/30)<1e-6)
  assert.ok(play.width>640)
})

test('an expensive full-size paused refinement leaves the live width intact',()=>{
  const pause=playbackPacing('auto60',640,false)
  for(let i=0;i<16*14;i++){
    const width=pause.next(i*16,1280,false,false,i%14!==0)
    assert.equal(width,i%14===0?1280:undefined)
  }
  const resume=playbackPacing('auto60',pause.width)
  assert.equal(resume.next(5000,1280,true,false),640)
})
