// Exercise both gallery paths. No absolute speed thresholds on CI or software GPUs.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'

for(const [scene,setting,backend] of [['starter','auto30','standalone'],['breach','320','three']]){
  const run=JSON.parse(execFileSync(process.execPath,['tools/cadence.js',scene,setting,'5','1'],{encoding:'utf8'}))
  const {frames,submittedFrames,submissionIntervalsMs,rafIntervalsMs,sizes}=run
  assert.equal(run.backend,backend)
  assert.equal(run.setting,setting)
  assert(run.warmupMs>=1000 && run.elapsedMs>=5000)
  assert.equal(rafIntervalsMs.count,frames.length)
  assert.equal(submittedFrames,frames.filter(f=>f.submits>0).length)
  assert.equal(submissionIntervalsMs.count,submittedFrames-1)
  assert.equal(Object.values(sizes).reduce((a,b)=>a+b,0),submittedFrames)
  let last=0
  for(const f of frames){
    assert(f.rafIntervalMs>=0 && f.width>0 && f.width*5===f.height*8)
    if(setting==='320')assert.equal(f.width,320)
    if(!f.submits)assert.equal(f.lastSubmitAtMs,null)
    else {
      assert(f.lastSubmitAtMs>=last && f.lastSubmitAtMs<=run.elapsedMs)
      last=f.lastSubmitAtMs
    }
  }
  console.log({...run,frames:frames.length})
}
