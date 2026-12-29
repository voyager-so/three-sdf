import test from 'node:test'
import assert from 'node:assert/strict'
import {extrude, revolve, tube, sphereCloud, capsuleCloud, editable, sphere, groupedUnion, union, morph, input, Solid} from '../dist/index.js'

test('extrusions close implicitly while revolution drops the axial seam',()=>{
  const contour=[[0,0],[.5,0],[.5,1],[0,1]]
  const slab=extrude(contour,.75)
  assert.deepEqual(extrude([...contour,[0,0]],.75).compile(),slab.compile())
  const lathe=revolve(contour)
  assert.equal(lathe.compile().shapeData.length,3*4)
  assert.equal(slab.union(lathe).compile().shapeData.length,7*4)
  assert.match(slab.union(lathe).compile().shader,/shapeData\[4u\+i\]/)
  assert.doesNotMatch(slab.shader(),/shapeData/)
})

test('Catmull–Rom passes through every knot with optional end closure',()=>{
  const knots=[[0,0,0],[1,2,0],[2,0,-1]]
  const data=tube(knots,.125,{segments:2}).compile().shapeData
  assert.deepEqual([...data.slice(0,4)],[0,0,0,.125])
  assert.deepEqual([...data.slice(4,7)],[.4375,1.125,.0625])
  assert.deepEqual([...data.slice(12,15)],knots[1])
  assert.deepEqual([...data.slice(-4,-1)],knots[2])
  const closed=pts=>tube(pts,.125,{closed:true,segments:1}).compile()
  assert.deepEqual(closed(knots),closed([...knots,knots[0]]))
  assert.deepEqual([...closed(knots).shapeData.slice(-4,-1)],knots[0])
})

test('capsule clouds snapshot disconnected segments with independent radii',()=>{
  const samples=[[1,2,3,4,5,6,.125],[-2,0,0,-2,0,0,.25]]
  const cloud=capsuleCloud(samples)
  samples[0].fill(0)
  const {shapeData}=cloud.compile()
  assert.deepEqual([...shapeData],[1,2,3,.125,4,5,6,.125,-2,0,0,.25,-2,0,0,.25])
  assert.deepEqual(cloud.union(cloud.translate(0,1,0)).compile().shapeData,shapeData)
  assert.doesNotMatch(cloud.shader(),/shapeData/)
})

test('capsule clouds reuse the tube hierarchy and support exhaustive scans',()=>{
  const knots=Array.from({length:20},(_,i)=>[i,Math.sin(i),0])
  const segments=knots.slice(1).map((end,i)=>[...knots[i],...end,.125])
  const cloud=capsuleCloud(segments)
  assert.deepEqual(cloud.compile(),tube(knots,.125,{segments:1}).compile())
  const scan=capsuleCloud(segments,{accelerate:false})
  assert.equal(scan.compile().shapeData.length,8*segments.length)
  assert.match(groupedUnion(sphere(1),cloud).compile().shader,/Group:vec2f/)
  assert.doesNotMatch(groupedUnion(sphere(1),scan).compile().shader,/Group:vec2f/)
})

test('stackless BVH escape indices preserve the exact minimum for overlapping spheres',()=>{
  const samples=Array.from({length:101},(_,i)=>[Math.sin(i),Math.cos(i),Math.sin(3*i),.01+(i%9)*.12])
  const {shapeData:tree}=sphereCloud(samples).compile()
  const {shapeData:flat}=sphereCloud(samples,{accelerate:false}).compile()
  function evaluate(p,table){
    let distance=Infinity
    for(let i=0;i<table.length;){
      const [x,y,z,w]=table.subarray(i,i+4)
      const delta=[x-p[0],y-p[1],z-p[2]]
      if(w>0) {
        distance=Math.min(distance,Math.hypot(...delta)-w)
        i+=4
      }else{
        const q=delta.map((d,j)=>Math.abs(d)-table[i+4+j])
        const lower=Math.hypot(...q.map(d=>Math.max(d,0)))+Math.min(Math.max(...q),0)
        assert.ok(-w*4>i+8 && -w*4<=table.length)
        i=lower>distance?-w*4:i+8
      }
    }
    return distance
  }
  for(let i=0;i<90;i++) {
    const p=[Math.sin(i),Math.cos(i)*2,Math.cos(i*.57)]
    assert.equal(evaluate(p,tree),evaluate(p,flat))
  }
})

test('large clouds keep shader length bounded and connect successive storage chunks',()=>{
  const group=n=>sphereCloud(Array.from({length:n},(_,i)=>[i,0,0,.2]))
  const big=group(10000), {shapeData,shader}=big.compile()
  assert.ok(shader.length<group(100).compile().shader.length+32)
  assert.equal(-shapeData[3],shapeData.length/4)
  assert.equal(shapeData.at(-4),9999)
  assert.throws(()=>big.shader(),/defineScene/)
})

test('reject malformed profiles, tubes and clouds',()=>{
  for(const bad of [
    ()=>extrude([[0,0],[1,1],[2,2]],1),()=>extrude([[0,0],[1,1],[1,0]],0),
    ()=>revolve([[-1,1],[0,1],[0,0]]),()=>revolve([[0,0],[0,0],[1,1],[0,1]]),
    ()=>tube([[1,1,1]],1),()=>tube([[0,0,0],[1,1,1]],1,{segments:0}),
    ()=>sphereCloud([[null,0,0,1]]),()=>sphereCloud([['2',0,0,1]]),()=>sphereCloud([[,0,0,1]]),
    ()=>capsuleCloud([]),()=>capsuleCloud([[0,0,0,1,1,1]]),
    ()=>capsuleCloud([[0,0,0,1,1,1,0]]),()=>capsuleCloud([[0,0,0,1,1,1,1e-60]]),
    ()=>capsuleCloud([[0,0,0,1,1,1e55,1]]),()=>capsuleCloud([[0,NaN,0,1,1,1,1]]),
    ()=>sphereCloud([]),()=>sphereCloud([[1,2,3,-1]]),()=>sphereCloud([[1,NaN,0,1]])
  ]) assert.throws(bad)
})

test('reused immutable clouds share storage across edits, materials and transforms',()=>{
  const cloud=sphereCloud(Array.from({length:10000},(_,i)=>[i,0,0,.2]))
  const tubePart=tube([[0,0,0],[1,0,0]],.4,{segments:1})
  const cut=editable(sphere(1),{capacity:8})
  const motif=cloud.union(cut.solid).union(tubePart)
  const once=motif.compile()
  const twice=motif.union(motif.translate(10000,0,0).material('#ffffff')).compile()
  assert.deepEqual(twice.shapeData,once.shapeData)
  assert.deepEqual(twice.tables,once.tables)
  assert.equal(twice.tables[0].offset,cloud.compile().shapeData.length)
  assert.equal(once.shapeData.length,once.tables[0].offset+once.tables[0].length+8)
  assert.deepEqual(tubePart.union(cloud).compile().shapeData.slice(8),cloud.compile().shapeData)
  assert.equal(twice.shader.match(/let row=shapeData\[0u\+i\]/g).length,4)
})

test('grouped union reuses cloud and tube bounds without changing storage or order',()=>{
  const cloud=sphereCloud(Array.from({length:8},(_,i)=>[i,0,0,.25]))
  const cable=tube([[0,0,0],[0,2,0]],.2,{segments:8})
  const items=[cloud,cloud.translate(10,0,0).material('#123456'),cable.rotateZ(input(0)).bands(['#654321'],1)]
  const result=groupedUnion(...items).compile()
  const baseline=union(...items).compile()
  assert.deepEqual(result.shapeData,baseline.shapeData)
  assert.equal(result.shader.match(/var g\d+Group:vec2f=/g)?.length,2)
  assert.doesNotMatch(baseline.shader,/Group:vec2f=/)
  assert.equal(groupedUnion(cloud),cloud)
  assert.throws(()=>groupedUnion(),/No solids/)
})

test('grouped union leaves unaccelerated and distance-changing children alone',()=>{
  const leader=sphere(1)
  const samples=Array.from({length:8},(_,i)=>[i,0,0,.25])
  const c=sphereCloud(samples)
  for(const child of [
    sphereCloud(samples.slice(0,6)),sphereCloud(samples,{accelerate:false}),
    c.round(.1), c.shell(.1), c.scale(2), c.bounded(10), c.displace(.1,3),
    c.ripple('x',.1,[1,0,0]), c.twistY(.1,9), morph(leader,c,input(0)),
    c.union(leader,.2), c.subtract(leader), editable(c,{capacity:2}).solid,
    new Solid((...args)=>c.emit(...args)).translate(0,2,0).material('#123456')
  ]) assert.deepEqual(groupedUnion(leader,child).compile(),union(leader,child).compile())
})

test('smooth unions guard only eligible right-hand trees with the full radius',()=>{
  const s=sphere(1)
  const c=sphereCloud(Array.from({length:8},(_,i)=>[i,0,0,.25])).translate(1,0,0)
  const result=s.union(c,.125).compile()
  assert.deepEqual(result.shapeData,c.compile().shapeData)
  assert.match(result.shader,/Group\.x\+max\(0\.,0\.125\)/)
  assert.match(result.shader,/smin\(g\d+Group\.x,/)
  for(const shape of [s.union(c),s.union(c.scale(2),.1),s.intersect(c,.1),s.subtract(c,.1)])
    assert.doesNotMatch(shape.compile().shader,/Group:vec2f=/)
})

test('custom contexts keep inherited methods, private keys and single hit evaluation',()=>{
  const cloud=sphereCloud(Array.from({length:8},(_,i)=>[i,0,0,.25]))
  const wrapper=new Solid((ctx,p,key)=>cloud.emit({...ctx,previous:'userHit',groupHit:'userHit'},p,key))
  assert.deepEqual(wrapper.compile(),cloud.compile())
  const lead=new Solid(()=>'vec2(1,0)') // Abstract WGSL integers need a vec2f context.
  const pair=groupedUnion(lead,cloud)
  const inherited=new Solid((ctx,p,key)=>pair.emit(Object.create(ctx),p,key))
  const {shader}=inherited.compile()
  assert.equal(shader.match(/vec2\(1,0\)/g)?.length,1)
  assert.match(shader,/Group:vec2f=vec2\(1,0\)/)
  assert.match(shader,/Group=nearer\(g\d+Group,/)
})

test('indexed cloud cells retain the nearest leaf through overlaps and cell boundaries',()=>{
  for(const segments of [false,true]){
    const build=segments?capsuleCloud:sphereCloud
    const samples=Array.from({length:180},(_,i)=>{
      const a=[Math.sin(i),Math.cos(i*7),Math.sin(i*.371)]
      const b=i%5?[a[0]+.17,a[1]-.3,a[2]]:a
      return [...a,...segments?b:[],.01+i%8*.035]
    })
    const plain=build(samples).compile()
    const indexed=build(samples,{indexRadius:2})
    const {shapeData,shader}=indexed.compile()
    assert.deepEqual(shapeData.slice(0,plain.shapeData.length),plain.shapeData)
    assert.match(shader,/if\(all\(abs\(p\)<=vec3f\(2.0\)\)/)
    const data=shapeData.slice(plain.shapeData.length)
    const stride=segments?2:1
    const root=samples.length*stride
    for(let j=0;j<500;j++){
      const p=j<125?[j%5-2,Math.floor(j/5)%5-2,Math.floor(j/25)-2]:
        [Math.sin(j*1.7),Math.cos(j*.46),Math.sin(j)]
      let node=root,h=2,q=p
      while(node>0){
        assert.ok(h>1/128)
        const side=q.reduce((n,v,k)=>v>0?n+(1<<k):n,0)
        node=data[4*node+side]
        h/=2
        q=q.map(v=>v>0?v-h:v+h)
      }
      assert.ok(node<0)
      function distance(i){
        const a=p.map((v,k)=>v-data[4*i+k])
        const b=a.map((_,k)=>segments?data[4*i+4+k]-data[4*i+k]:0)
        const dot=v=>v.reduce((s,x,k)=>s+x*b[k],0)
        const t=Math.max(0,Math.min(1,dot(a)/(dot(b)||1)))
        return Math.hypot(...a.map((v,k)=>v-b[k]*t))-data[4*i+3]
      }
      const n=Math.floor(data[-4*node]/8192)
      const ids=data.slice(-4*node,-4*node+4*n)
      assert.equal(ids.length,4*n)
      assert.equal(Math.min(...Array.from(ids,i=>distance(i%8192))),
        Math.min(...samples.map((_,i)=>distance(i*stride))))
    }
    assert.deepEqual(build(samples,{indexRadius:.25}).compile(),plain)
    assert.throws(()=>build(samples,{indexRadius:0}))
    assert.deepEqual(build(samples,{indexRadius:2,accelerate:false}).compile(),build(samples,{accelerate:false}).compile())
  }
})

test('tube indexing shares the capsule representation and preserves exact-field contexts',()=>{
  const knots=Array.from({length:24},(_,i)=>[i/12-1,Math.sin(i),0])
  const samples=knots.slice(1).map((p,i)=>[...knots[i],...p,.1])
  const indexed=capsuleCloud(samples,{indexRadius:2})
  const cable=tube(knots,.1,{indexRadius:2,segments:1})
  assert.deepEqual(cable.compile(),indexed.compile())
  const part=morph(indexed.shell(.2),sphere(.5),input(0)).round(.1)
  const {shader,shapeData}=part.union(indexed,.2).compile()
  assert.deepEqual(shapeData,indexed.compile().shapeData)
  assert.equal(shader.match(/var node=/g).length,2)
  assert.match(shader,/Group\.x\+max\(0\.,0\.2\)/)
})

test('explicit union bounds stay local inside morphs and retain ties and smooth support',()=>{
  const cap=sphere(.3).material('#123456')
  const guarded=cap.guardedBy(sphere(.4).material('#abcdef'))
  assert.equal(guarded.shader(),cap.shader())
  const part=groupedUnion(sphere(1),guarded.translate(2,0,0))
  const code=morph(part,sphere(2),input(0)).shader()
  assert.match(code,/\.x<=g\d+Guard\.x\)/)
  assert.match(code,/nearer\(g\d+Guard,/)
  assert.equal(code.split('fn pigment')[1],morph(union(sphere(1),cap),sphere(2),input(0)).shader().split('fn pigment')[1])
  const smooth=sphere(1).union(guarded,.1).shader()
  assert.match(smooth,/Guard\.x\+max\(0\.,0\.1\)/)
  assert.match(smooth,/smin\(/)
})
