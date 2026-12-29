import {test} from 'node:test'
import assert from 'node:assert/strict'
import {measurement} from '../examples/player/measurement.js'
import {measureFrames} from '../dist/index.js'

test('queue reports preserve sweep order, cadence thresholds and adapter uncertainty',()=>{
  const view={width:640,yaw:.2,pitch:.1,zoom:1,values:[.5],quality:0}
  const inputs={scene:'aftershock',hybrid:true,view,duration:6,frames:[34,16,17,33],
    summary:{samples:4,p50:17,p95:34},warmup:2}
  const data=measurement(inputs)
  assert.equal(data.quality,'scene')
  assert.equal(data.height,400)
  assert.equal(data.adapter.isFallbackAdapter,null)
  assert.equal(data.within30Hz,3)
  assert.equal(data.within60Hz,1)
  assert.deepEqual(data.frames.map(f=>f.seconds),[0,1.5,3,4.5])
  assert.deepEqual(data.frames.map(f=>f.elapsedMs),inputs.frames)
  const standalone=measurement({...inputs,hybrid:false,adapter:{isFallbackAdapter:false}})
  assert.equal(standalone.quality,'fast')
  assert.equal(standalone.adapter.isFallbackAdapter,false)
})

test('progress reports every measured latency and excludes warmup',async()=>{
  const times=[]
  const result=await measureFrames({async onSubmittedWorkDone(){}},()=>{},{
    samples:5, warmup:3,
    progress(i,n,ms){
      assert.equal(n,5)
      assert.equal(i,times.length+1)
      assert.ok(ms>=0)
      times.push(ms)
    }
  })
  assert.equal(times.length,5)
  times.sort((a,b)=>a-b)
  assert.equal(result.p50,times[2])
  assert.equal(result.p95,times[4])
})

test('aborts before the initial fence and during final progress reject the sweep',async()=>{
  const controller=new AbortController()
  await assert.rejects(measureFrames({onSubmittedWorkDone(){assert.fail('waited for a cancelled run')}},
    ()=>{},{signal:AbortSignal.abort()}),{name:'AbortError'})
  await assert.rejects(measureFrames({async onSubmittedWorkDone(){}},()=>{},{
    signal:controller.signal,samples:1,warmup:0,progress:()=>controller.abort()
  }),{name:'AbortError'})
})
