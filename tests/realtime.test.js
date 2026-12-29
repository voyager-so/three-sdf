import test from 'node:test'
import assert from 'node:assert/strict'
import {createFramePacer} from '../dist/realtime.js'

function run(fps,hz,ms,maxWidth=1280,initialWidth=640,seconds=4) {
  const pacer=createFramePacer({fps,initialWidth})
  const widths=[]
  for(let i=0;i<=hz*seconds;i++){
    const width=pacer.next(1000*i/hz,maxWidth)
    if(!width) continue
    widths.push(width)
    pacer.completed(ms)
  }
  return widths
}

test('a slower display does not force the resolution down when draws are cheap',()=>{
  for(const [fps,hz,ms] of [[60,30,3],[30,24,5],[60,60,6]]){
    const widths=run(fps,hz,ms)
    assert.equal(Math.min(...widths),640)
    assert.ok(widths.at(-1)>640)
    assert.ok(widths[hz]<=640,'Requires two windows of headroom')
  }
})

test('reduce on sustained expensive intervals, clamping the working size before a resize',()=>{
  assert.equal(run(60,30,40).at(-1),240)
  assert.equal(run(60,30,40,320,1920,1).at(-1),256)
  assert.equal(run(30,15,80,203).at(-1),203)
  assert.equal(run(60,60,18).at(-1),640)
  assert.ok(run(30,120,3,800).every(w=>w<=800))
})

test('preserve phase across uneven display ticks without accumulating forced-draw debt',()=>{
  for(const hz of [75,90,120,125,144,165,240]){
    const frames=run(60,hz,7).length
    assert.ok(Math.abs(frames-241)<=1,'Unexpected frame count '+frames+' at '+hz+'Hz')
  }
  const pacer=createFramePacer({fps:30})
  for(let i=0;i<240;i++)assert.ok(pacer.next(i*1000/120,640,{force:true}))
  assert.equal(pacer.next(2000,640),undefined)
  assert.ok(pacer.next(2033.34,640))
  assert.ok(pacer.next(5000,640))
  assert.equal(pacer.next(5001,640),undefined)
})

test('invalid timing and width inputs cannot poison subsequent frames',()=>{
  for(const args of [{fps:0},{fps:Infinity},{minWidth:-1},{initialWidth:NaN}]){
    assert.throws(()=>createFramePacer(args),RangeError)
  }
  const pacer=createFramePacer()
  assert.throws(()=>pacer.next(NaN,320),RangeError)
  assert.throws(()=>pacer.next(0,0),RangeError)
  assert.throws(()=>pacer.completed(-2),RangeError)
  assert.equal(pacer.next(0,640),640)
})

test('start the budget on the first submitted frame, even with a relative clock',()=>{
  const pacer=createFramePacer()
  assert.equal(pacer.next(12,1280),640)
  assert.equal(pacer.next(20,1280),undefined)
  assert.equal(pacer.next(29,1280),640)
  assert.deepEqual(run(60,30,0),run(60,30,.01))
})

test('ignore old queue pressure until the first submission and then count missed deadlines',()=>{
  const pacer=createFramePacer()
  for(let i=0;i<10;i++)assert.equal(pacer.next(i*10,1280,{busy:true,force:true}),undefined)
  for(let i=0;i<=20;i++){
    assert.equal(pacer.next(100+i*1000/30,1280),640)
    pacer.completed(3)
  }
  for(let i=1;i<=40;i++){
    const busy=i%2===1
    const width=pacer.next(100+(40+i)*1000/60,1280,{busy})
    if(busy)assert.equal(width,undefined)
    else pacer.completed(14)
  }
  assert.equal(pacer.width,512)
})

// Two queued draws, serialized on a virtual GPU. Service time at 640px
// scales with pixel count. Queue latency includes earlier submissions.
function simulate(cost,{hz=60,maxWidth=1280,resume=0}={}){
  const pacer=createFramePacer(), queue=[], frames=[]
  for(let i=0;i<8*hz;i++){
    const now=i*1000/hz
    if(i && now<resume)continue
    while(queue[0]?.done<=now+1e-6){
      const {done,start}=queue.shift()
      pacer.completed(done-start)
    }
    const width=pacer.next(now,maxWidth,{busy:queue.length>=2})
    if(!width)continue
    const done=Math.max(now,queue.at(-1)?.done??0)+cost(now)*(width/640)**2
    const frame={start:now,width,done}
    frames.push(frame)
    queue.push(frame)
  }
  return frames
}

test('clear a sustained queue in less than one ordinary window, even mid-playback',()=>{
  for(const [onset,ms] of [[0,80],[1800,96]]){
    const frames=simulate(t=>t<onset ? 7 : ms)
    const ready=frames.find((f,i)=>f.start>=onset && i+6<=frames.length &&
      frames.slice(i,i+6).every(x=>x.done-x.start<=2*1000/60))
    assert.ok(ready && ready.done-onset<650)
    assert.ok(ready.width>240,'Preserve detail above the minimum')
  }
})

test('one cold draw or skipped ticks cannot masquerade as sustained pressure',()=>{
  for(const hz of [30,60,120])for(const resume of [0,1205]){
    const frames=simulate(t=>t ? 5 : 1205,{hz,resume})
    assert.equal(Math.min(...frames.map(f=>f.width)),640)
    assert.ok(frames.at(-1).width>640)
  }
})

test('recover detail after throttling and avoid hunting under jitter',()=>{
  const frames=simulate(t=>t<2000 ? 90 : 6,{maxWidth:640})
  assert.ok(frames.find(f=>f.start>=1000).width<320)
  assert.equal(frames.find(f=>f.start>=7000).width,640)
  for(const hz of [30,60,120]){
    const noisy=simulate(t=>80*(1+.18*Math.sin(.72*t*hz/1000)),{hz})
    const widths=new Set(noisy.filter(f=>f.start>=3000).map(f=>f.width))
    assert.equal(widths.size,1)
  }
})

test('recover when the compositor throttles RAF before a second draw can queue',()=>{
  const pacer=createFramePacer({fps:30})
  for(let i=0;i<10;i++){
    const width=pacer.next(i*400,1280)
    if(i===9) assert.ok(width<=330,'Slow completions should shrink even with no busy ticks')
    pacer.completed(360)
  }
})
