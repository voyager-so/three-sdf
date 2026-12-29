// Exercise the real CLI, including binary stdout, seeking and GPU lifetime.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const tool=fileURLToPath(new URL('./render.js',import.meta.url))
function run(args,error){
  const result=spawnSync(process.execPath,[tool,...args])
  const log=result.stderr.toString()
  if(error){
    assert.notEqual(result.status,0)
    assert.equal(result.stdout.length,0)
    assert.match(log,error)
  }else{
    assert.equal(result.status,0,log)
    return result.stdout
  }
}
const frame=64*40*4
const setup=['chroma','64','24']
const plain=run([...setup,'3'])
const sampled=run([...setup,'3','--samples','5'])
assert.equal(plain.length,3*frame)
assert.equal(sampled.length,3*frame)
assert.ok(!plain.equals(sampled),'Accumulation should change the image')
assert.ok(!sampled.subarray(0,frame).equals(sampled.subarray(frame,2*frame)))
const clip=run([...setup,'2','--samples=5','--start-frame','1'])
assert.ok(clip.equals(sampled.subarray(frame)),'Clip diverged from the full sequence')
const motion=run([...setup,'3','--samples=5','--shutter=180'])
assert.ok(!motion.equals(sampled),'Shutter angle must change a moving image')
assert.ok(run([...setup,'1','--start-frame=2','--samples=5','--shutter=180']).equals(motion.subarray(2*frame)))
for(const args of [['--shutter=180'],['--samples=4','--shutter=361'],['--samples=4','--shutter=NaN']])
  run([...setup,'1',...args],/shutter angle/)
const tail=run([...setup,'--start-frame=143'])
assert.equal(tail.length,frame)
for(const count of ['0','-1','1.5','NaN','Infinity','145']) run([...setup,count],/frame count|Unknown option/)
run([...setup,'2','--start-frame','143'],/frame count/)
run([...setup,'--samples','0'],/samples per frame/)
run(['starter','64','24','1','--samples','2'],/no lens/)
run(['breach','64','24','1'],/standalone scene/)
console.log('Native raw frames, sampling, clip equality and argument validation passed')
