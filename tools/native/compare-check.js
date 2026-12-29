// Exercise the CLI with a second example module in a temporary checkout.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import starter from '../../examples/starter.js'

const tool=fileURLToPath(new URL('./compare.js',import.meta.url))
const root=new URL('../../',import.meta.url)
const modulePath=name=>JSON.stringify(new URL(name,root).href)
for(const args of [['../starter'],['starter',63],['starter',64,0],['starter',64,2,1,2]]){
  const result=spawnSync(process.execPath,[tool,'.','.',...args])
  assert.notEqual(result.status,0)
  assert.match(result.stderr.toString(),/Expected|Width must/)
  assert.equal(result.stdout.length,0)
}
const candidate=mkdtempSync(join(tmpdir(),'iso compare '))
try{
  mkdirSync(join(candidate,'examples'))
  mkdirSync(join(candidate,'dist'))
  writeFileSync(join(candidate,'package.json'),'{"type":"module"}')
  writeFileSync(join(candidate,'dist/index.js'),`export * from ${modulePath('dist/index.js')}`)
  for(const [quality,changed] of [[0,false],[1,true]]){
    writeFileSync(join(candidate,'examples/starter.js'),`
      import scene from ${modulePath('examples/starter.js')}
      export default {...scene,duration:1,camera(){throw Error('Use the baseline camera')},
        lighting:${changed?'{exposure:0}':'scene.lighting'}}
    `)
    const result=spawnSync(process.execPath,[tool,fileURLToPath(root),candidate,'starter',64,3,1,quality])
    assert.equal(result.status,0,result.stderr.toString())
    const {duration,pixels,baseline,candidate:next,ratio}=JSON.parse(result.stdout)
    assert.equal(duration,starter.duration)
    assert.equal(pixels.identical,!changed)
    assert.equal(pixels.changedFrames,changed?3:0)
    assert.equal(pixels.firstFrame,changed?0:null)
    assert.equal(pixels.changedBytes>0,changed)
    assert.equal(pixels.maxDelta>0,changed)
    assert.equal(ratio.wall.count,3)
    for(const {coldMs,cpuMs,wallMs} of [baseline,next]){
      assert.ok(coldMs.firstFrame>0&&coldMs.totalCpu>0)
      for(const {p50,p95} of [cpuMs,wallMs]) assert.ok(p95>=p50&&p50>=0)
    }
  }
  console.log('Paired WebGPU parity, drift, baseline poses and timing passed')
}finally{rmSync(candidate,{recursive:true,force:true})}
