import test from 'node:test'
import assert from 'node:assert/strict'
import {box, editable, sphere, sphereCloud} from '../dist/index.js'
import {createTableSync} from '../dist/uploads.js'
import foundry from '../examples/foundry.js'

test('an editable solid shares a stable GPU table and independent edit history',()=>{
  const model=editable(box(1,1,1),{capacity:8})
  const pair=model.solid.union(model.solid.translate(2,0,0))
  const shape=sphereCloud([[0,0,1,.02]]).union(pair)
  const {shader,tables}=shape.compile()
  assert.equal(tables.length,1)
  const [{source,offset}]=tables
  assert.equal(offset,4)
  const rows=source.data
  assert.equal(rows[0],1)
  const a=[1,0,0]
  model.carve(a,.5,[0,0,0])
  a[0]=3
  model.add([1,0,1],.125)
  assert.equal(source.data,rows)
  assert.equal(source.version,2)
  assert.deepEqual([...rows.slice(4,20)], [1,0,0,.5,0,0,0,-1, 1,0,1,.125,1,0,1,1])
  assert.equal(shape.compile().shader,shader)
  assert.ok(model.undo())
  const state=model.serialize()
  assert.equal(source.data[0],3)
  assert.ok(source.data.slice(12).every(value=>value===0))
  model.clear()
  assert.equal(source.data[0],1)
  assert.ok(shape.compile().shapeData.slice(offset+4).every(value=>value===0))
  assert.ok(!model.redo())
  model.restore(state)
  assert.ok(model.redo())
  assert.equal(model.count,2)
  assert.ok(model.undo())
  model.add([0,1,1],.25)
  assert.equal(model.redo(),false)
  assert.notEqual(model.serialize(),state)
  assert.throws(()=>model.solid.shader(), /storage/)
})

test('different bases with one edit history share a single table in a compiled graph',()=>{
  const job=editable(box(1,1,1),{capacity:8})
  job.carve([0,0,0],.2)
  const other=job.applyTo(sphere(.8)).translate(2,0,0)
  const single=job.solid.compile()
  const pair=job.solid.union(other).compile()
  assert.equal(pair.tables.length,1)
  assert.equal(pair.tables[0].source,single.tables[0].source)
  assert.equal(other.compile().tables[0].source,single.tables[0].source)
  assert.deepEqual(pair.shapeData,single.shapeData)
  const {source}=pair.tables[0]
  assert.ok(job.undo())
  assert.equal(source.data[0],1)
  assert.ok(job.redo())
  assert.deepEqual(source.data,pair.shapeData)
})

test('invalid edits and snapshots are atomic, including at capacity',()=>{
  const s=editable(sphere(.8),{capacity:1})
  s.carve([0,0,0],.1)
  const snapshot=s.serialize()
  const bad=JSON.parse(snapshot)
  bad.history[0].r=-1
  for(const fail of [
    ()=>s.carve([0,0,0],1),
    ()=>s.add([Infinity,0,0],1),
    ()=>s.carve([0,0],1),
    ()=>s.carve([0,0,0],0),
    ()=>s.restore(JSON.stringify(bad)),
    ()=>s.restore('{"schema":1,"count":2,"history":[]}'),
    ()=>s.restore('{"schema":2,"count":0,"history":[]}'),
    ()=>s.restore('broken')
  ]) {
    assert.throws(fail)
    assert.equal(s.serialize(),snapshot)
    assert.equal(s.version,1)
  }
  assert.ok(s.undo())
  s.add([0,0,1],.1)
  assert.equal(s.redo(),false)
  assert.throws(()=>editable(s.solid,{metallic:1.5}),RangeError)
  assert.throws(()=>editable(s.solid,{capacity:0}),RangeError)
})

test('long parallel cuts split into separate branches across their width',()=>{
  const job=editable(sphere(2))
  for(let i=0;i<16;i++){
    const x=i%2?1:-1, y=i/32
    job.carve([x,y,12],.1,[x,y,-28])
  }
  const rows=job.solid.compile().tables[0].source.data
  // The header and root precede the first child. Its escape points
  // to the other child. Neither branch should straddle the center.
  const left=12,right=-4*rows[left+3]
  assert.ok(rows[left]+rows[left+4]<0)
  assert.ok(rows[right]-rows[right+4]>0)
})

test('perspective cuts enclose both endpoints and radii in a single slab with local boxes',()=>{
  const job=editable(sphere(2)),eye=[2,.7,12]
  for(let i=0;i<35;i++) {
    const x=i-17
    job.carve(eye,.22+i*.002,[x,.3*x-2+(i===13?.09:0),-28])
  }
  const [{source}]=job.solid.compile().tables
  const rows=source.data
  const [x,y,z,escape,offset,half,tag,sign]=rows.subarray(4,12)
  assert.equal(-escape,rows[0])
  assert.equal(tag,-1)
  assert.equal(sign,-1)
  assert.ok(Math.hypot(x,y,z)<=1 && half<.5)
  assert.ok(rows[18]>=0,'keep a box inside the slab')
  const {history}=JSON.parse(job.serialize())
  for(const {a,b,r} of history) {
    for(const p of [a,b])
      assert.ok(Math.abs(p[0]*x+p[1]*y+p[2]*z-offset)+r<=half)
  }
  const saved=rows.slice()
  job.add(eye,.1,[0,-2,-28])
  assert.ok(source.data[10]>=0 && rows[11]===0,'mixed root keeps a box')
  job.undo()
  assert.deepEqual(source.data,saved)
  job.carve(eye,.1,eye)
  assert.ok(source.data[10]>=0,'degenerate outer ray keeps a box')
  job.undo()
  job.carve(eye,.1,[1,20,3])
  assert.ok(source.data[10]>=0,'thick noncoplanar fan keeps a box')
})

test('mixed chronological CSG trees preserve signed distances and surface ownership',()=>{
  const job=editable(sphere(.7),{capacity:4100})
  // Alternate homogeneous runs and mixed groups, with overlapping strokes.
  for(let i=0;i<4097;i++){
    if(i>=512 && i<544) {
      const x=(i-528)/32
      job.carve([.55,.35,.7],.12,[.5+x,-.42+.1*x,-.52])
      continue
    }
    const a=[.5+.35*Math.sin(i),.5*Math.cos(i),.4*Math.sin(i*.19)]
    const b=[a[0]+.3,a[1],a[2]-.4]
    const op=i>=512 && i%21<14?'add':'carve'
    job[op](a,.18+(i%4)*.02,i%3===0?b:a)
  }
  const data=job.solid.compile().tables[0].source.data
  const {history}=JSON.parse(job.serialize())
  function apply([x,y,z],d,sign,a,b,r) {
    const v=b.map((p,k)=>p-a[k]), q=[x-a[0],y-a[1],z-a[2]]
    const t=Math.min(1,Math.max(0,(v[0]*q[0]+v[1]*q[1]+v[2]*q[2])/(v[0]**2+v[1]**2+v[2]**2||1)))
    const bdist=Math.hypot(...q.map((s,i)=>s-v[i]*t))-r
    return bdist<sign*d[0]?[bdist*sign,sign]:d
  }
  assert.equal(-data[7],data[0]-2,'first root jumps over all eight pages')
  assert.equal(data[11],0,'a homogeneous first page now covers mixed operations')
  let skipped=0, skippedSlabs=0
  for(let j=0;j<65;j++){
    const p=[Math.cos(j)*1.12,Math.sin(j*.313)*.63,Math.cos(j*.81)]
    let d=[Math.hypot(...p)-.7,0]
    const scan=history.reduce((h,s)=>apply(p,h,s.op==='add'?1:-1,s.a,s.b,s.r),d)
    for(let i=1;i<data[0];) {
      const pos=i*4
      const [x,y,z,w,h,k,l,op]=data.subarray(pos,pos+8)
      if(w>0) d=apply(p,d,op,[x,y,z],[h,k,l],w)
      else {
        const q=[Math.abs(p[0]-x)-h,Math.abs(p[1]-y)-k,Math.abs(p[2]-z)-l]
        const lower=l<0 ? Math.abs(p[0]*x+p[1]*y+p[2]*z-h)-k
          : Math.hypot(...q.map(t=>Math.max(0,t)))+Math.min(0,Math.max(...q))
        if(lower>(op===0?Math.abs(d[0]):d[0]*op)) {
          if(i===1) skipped++
          if(l<0) skippedSlabs++
          i=-w
          continue
        }
      }
      i+=2
    }
    assert.deepEqual(d,scan)
  }
  assert.ok(skipped>0 && skippedSlabs>0)
})

test('machining timeline gives identical geometry after forward or backward seek',()=>{
  function seek(t,width=1){
    const slots=[width,0,0,0]
    foundry.update(t,slots)
    const rows=foundry.tables[0].source.data
    return [slots,...rows.slice(0,rows[0]*4)]
  }
  const midway=seek(2.88)
  const complete=seek(5)
  assert.notDeepEqual(midway,complete)
  assert.deepEqual(seek(2.88),midway)
  assert.notDeepEqual(seek(2.88,.55),midway)
  assert.deepEqual(seek(0)[1],1)
  assert.deepEqual(seek(5),complete)
})

test('independent edit buffers handle page boundaries, stale views and replacement strokes',()=>{
  const capacity=8200
  const model=editable(box(2,2,2),{capacity})
  const fixed=sphereCloud([[0,0,1,.1]])
  const {tables,shapeData}=fixed.union(model.solid).compile()
  const [{source,offset,length}]=tables
  assert.ok(offset>0)
  function destination(){
    const sync=createTableSync(tables,shapeData.length)
    const target=shapeData.slice()
    return () => {
      let floats=0
      const changed=sync((at,rows)=>{
        assert.ok(rows.length && at>=offset && at+rows.length<=offset+length)
        target.set(rows,at)
        floats+=rows.length
      })
      assert.equal(changed,floats>0,'Empty patches must not trigger full Three uploads')
      assert.deepEqual(target.subarray(0,offset),shapeData.subarray(0,offset))
      assert.deepEqual(target.subarray(offset),source.data)
      return floats
    }
  }
  const a=destination(), b=destination()
  assert.equal(a(),length)
  assert.equal(b(),length)
  assert.equal(b(),0)
  const snapshotAt=512
  for(let i=0;i<snapshotAt;i++) model.carve([Math.sin(i),Math.cos(i),.93],.07)
  a()
  b()
  const prefix=source.data.slice(4,source.data[0]*4)
  const checkpoint=model.serialize()
  model.add([0,0,1],.13,[.1,.2,1])
  assert.equal(a(),12,'one new page needs one header and one stamp')
  assert.deepEqual(source.data.subarray(4,4+prefix.length),prefix)
  model.carve([0,.5,1],.05)
  assert.equal(a(),20)
  assert.equal(b(),length,'a stale view cannot use the latest patch')
  for(let i=0;i<2;i++) assert.ok(model.undo())
  a()
  b()
  assert.notEqual(model.serialize(),checkpoint) // redo history retained
  assert.ok(source.data.subarray(4+prefix.length).every(v=>v===0))
  model.redo()
  model.undo()
  assert.equal(a(),0,'a transient edit at a page boundary cancels out')
  model.undo()
  model.add([1,0,0],.2)
  a()
  assert.notDeepEqual(source.data.subarray(4,4+prefix.length),prefix)
  for(let i=model.count;i<capacity;i++) model.carve([1,0,0],.1,[0,i/100,0])
  a()
  b()
  // Undo past the second group, change its operation, then seal it again.
  const second=4+prefix.length*8
  const sealed=source.data.slice(second,second+8)
  assert.equal(sealed[7],-1)
  for(let i=0;i<9;i++) model.undo()
  assert.ok(a()<6000,'only the reopened root, header and tail page changed')
  assert.equal(-source.data[second+3]*4,second+prefix.length)
  model.redo()
  a()
  assert.deepEqual(source.data.slice(second,second+8),sealed)
  model.undo()
  model.add([0,0,0],.2)
  a()
  assert.equal(source.data[second+7],0)
  b()
  const fromScratch=editable(box(2,2,2),{capacity})
  fromScratch.restore(model.serialize())
  assert.deepEqual(fromScratch.solid.compile().shapeData,source.data)
  model.restore(checkpoint)
  a()
  assert.deepEqual(source.data.subarray(4,4+prefix.length),prefix)
  model.clear()
  a()
  b()
  assert.ok(source.data.subarray(1).every(v=>v===0))
})

test('invalid table metadata and ranges fail before writing outside the destination',()=>{
  const source={version:1,data:new Float32Array(8)}
  const binding={offset:4,length:8,source}
  const rejectWrite=()=>assert.fail('unexpected upload')
  for(const invalid of [NaN,Infinity,-4,.5])
    assert.throws(()=>createTableSync([binding],invalid),RangeError)
  for(const invalid of [{offset:-4},{offset:5},{offset:.5},{length:7}]) {
    const sync=createTableSync([{...binding,...invalid}],12)
    assert.throws(()=>sync(rejectWrite),RangeError)
  }
  const sync=createTableSync([binding],12)
  assert.ok(sync(()=>{}))
  source.version++
  for(const range of [
    {offset:-1,length:1},{offset:2,length:7},{offset:2,length:-1},
    {offset:.5,length:4},{offset:1,length:NaN}
  ]) {
    source.changesSince=()=>[range]
    assert.throws(()=>sync(rejectWrite),RangeError)
  }
  // A rejected write must leave the destination eligible for a retry.
  source.changesSince=()=>[{offset:4,length:4}]
  const writes=[]
  assert.ok(sync((at,rows)=>writes.push([at,rows.length])))
  assert.deepEqual(writes,[[8,4]])
  assert.equal(sync(rejectWrite),false)
})
