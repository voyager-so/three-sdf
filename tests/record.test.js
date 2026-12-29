import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {captureOptions,record} from '../tools/three/record.js'

test('recorder can be imported in a Node inline script with no entry path',()=>{
  const url=new URL('../tools/three/record.js',import.meta.url)
  const output=execFileSync(process.execPath,['--input-type=module','-e',
    `import {captureOptions} from ${JSON.stringify(url.href)}; console.log(captureOptions([]).count)`
  ],{encoding:'utf8',timeout:10000})
  assert.equal(output.trim(),'96')
})

const args=['faultline','320','24','6']
test('recording defaults, timestamp stills and bounded frame windows',()=>{
  assert.equal(captureOptions([]).count,96)
  assert.equal(captureOptions(['nocturne']).path,'breach.html?night&')
  assert.deepEqual(captureOptions([...args,'0','1.5','-.25']).stills,[0,1.5,-.25])
  assert.equal(captureOptions([...args,'--start-frame=140']).count,4)
  assert.equal(captureOptions([...args,'--count','12']).first,0)
  for(const invalid of [['../escape'],['mixed','161'],['mixed','320','Infinity'],
    ['mixed','320','24','0'],[...args,'--bogus'],[...args,'bad'],
    ...['--count 0','--count 145','--count 1.5','--start-frame=-1','--start-frame 144',
      '--start-frame 143 --count 2','1 --count 1'].map(s=>args.concat(s.split(' ')))]){
    assert.throws(()=>captureOptions(invalid))
  }
})

function fixture(t,width=320){
  const output=mkdtempSync(join(tmpdir(),'iso-record-'))
  t.after(()=>rmSync(output,{recursive:true,force:true}))
  const times=[]
  const mock={output,closed:0,async launch(){return {
    async newPage(){return {
      on(event,fn){if(event==='pageerror')mock.reportError=fn},goto(){},waitForFunction(){},
      evaluate(_,time){
        if(typeof time==='object'){mock.setup=time;return {duration:8}}
        if(times.length===mock.failAt)throw Error('capture failed')
        times.push(time)
        const frame=Buffer.alloc(500)
        frame.write('89504e470d0a1a0a0000000d49484452',0,'hex')
        frame.writeUInt32BE(width,16)
        frame.writeUInt32BE(width*5/8,20)
        if(!mock.truncated)frame.write('0000000049454e44ae426082',488,'hex')
        return frame.toString('base64')
      }
    }},
    close(){mock.closed++}
  }}}
  return {mock,output,times}
}

test('resumed PNGs retain absolute indices and times across an interrupted chunk',async t=>{
  const {mock,output,times}=fixture(t)
  const frames=join(output,'faultline-320w-24fps')
  mock.failAt=1
  await assert.rejects(record([...args,'--start-frame','12','--count','2'],mock),/capture failed/)
  assert.deepEqual(readdirSync(frames),['000012.png'])
  delete mock.failAt
  await record([...args,'--start-frame','13','--count','1'],mock)
  assert.deepEqual(readdirSync(frames).sort(),['000012.png','000013.png'])
  assert.deepEqual(times,[12/24,13/24])
  await record([...args,'0','1.5'],mock)
  assert.equal(readFileSync(join(output,'faultline-1.5.png')).length,500)
  assert.equal(mock.closed,3)
  const previous=readFileSync(join(frames,'000012.png'))
  mock.truncated=true
  await assert.rejects(record([...args,'--start-frame','12','--count','1'],mock),/PNG/)
  assert.deepEqual(readFileSync(join(frames,'000012.png')),previous)
})

test('only a successful encoder can replace a video',async t=>{
  const {mock,output,times}=fixture(t)
  const job=['mixed','320','1','2']
  const file=join(output,'mixed.mp4')
  writeFileSync(file,'previous')
  const intact=()=>{
    assert.deepEqual(readdirSync(output),['mixed.mp4'])
    assert.equal(readFileSync(file,'utf8'),'previous')
  }
  await assert.rejects(record(job,{output,launch(){throw Error('launch failed')}}),/launch failed/)
  intact()
  mock.run=()=>spawn(join(output,'missing-ffmpeg'))
  await assert.rejects(record(job,mock),/ENOENT/)
  intact()
  let child,code=7
  mock.run=(_,argv,options)=>child=spawn(process.execPath,['-e',`
    require('node:fs').writeFileSync(process.argv[1],'encoded')
    process.stdin.resume()
    process.stdin.on('end',()=>process.exit(${code}))
  `,argv.at(-1)],options)
  await assert.rejects(record(job,mock),/ffmpeg failed/)
  intact()
  mock.failAt=times.length+1
  await assert.rejects(record(job,mock),/capture failed/)
  delete mock.failAt
  assert.ok(child.signalCode||child.exitCode!==null)
  intact()
  code=0
  const encode=mock.run
  mock.run=(...args)=>{
    const proc=encode(...args)
    proc.stdin.once('finish',()=>mock.reportError(Error('late page error')))
    return proc
  }
  await assert.rejects(record(job,mock),/late page error/)
  intact()
  mock.run=encode
  await record(job,mock)
  assert.equal(readFileSync(file,'utf8'),'encoded')
  assert.deepEqual(readdirSync(output),['mixed.mp4'])
})

test('standalone capture uses the authored duration and resumes at the requested index',async t=>{
  const {record}=await import('../tools/capture.js')
  const {mock,output,times}=fixture(t,128)
  const job=['starter','128','24']
  await record([...job,'--start-frame','190'],mock)
  assert.deepEqual(times,[190/24,191/24])
  assert.deepEqual(readdirSync(join(output,'starter-128w-24fps')).sort(),['000190.png','000191.png'])
  await assert.rejects(record([...job,'--start-frame','192'],mock),/within 192 frames/)
  await record([...job,'-.25'],mock)
  assert.equal(times.at(-1),-.25)
  assert.equal(mock.closed,3)
  await assert.rejects(record(['starter','256','24','0'],mock),/256 × 160 PNG/)
  assert.ok(!readdirSync(output).includes('starter-0.png'))
  for(const args of [['../escape'],['starter','128','Infinity'],['starter','33']]){
    await assert.rejects(record(args,mock))
  }
})

test('standalone lens captures validate exposure and separate output sequences',async t=>{
  const {record}=await import('../tools/capture.js')
  const {mock,output,times}=fixture(t,128)
  const job=['bloom','128','24']
  for(const args of [
    ['--samples','0'],['--samples','65'],['--samples','1.5'],['--shutter','1'],
    ['--samples','2','--shutter','361'],['--samples','2','--shutter',''],
    ['--samples','3','--shutter','-1']
  ])await assert.rejects(record(job.concat(args),mock))
  assert.equal(mock.closed,0)
  const optics=['--samples','4','--shutter','90']
  await assert.rejects(record([...job,'9',...optics],mock),/inside the scene/)
  await record([...job,...optics,'--start-frame','6','--count','2'],mock)
  assert.deepEqual(times,[6/24,7/24])
  assert.equal(mock.setup.samples,4)
  assert.equal(mock.setup.half,1/192)
  assert.deepEqual(readdirSync(join(output,'bloom-4spp-90deg-128w-24fps')).sort(),['000006.png','000007.png'])
  await record([...job,'0','--samples','3'],mock)
  assert.ok(readFileSync(join(output,'bloom-3spp-0deg-0.png')).length)
  assert.equal(mock.setup.half,0)
  await record([...job,'--samples','2','--','-.25'],mock)
  assert.equal(times.at(-1),-.25)
  assert.throws(()=>captureOptions([...args,...optics]),/Unknown option/)
})
