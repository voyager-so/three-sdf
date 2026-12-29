import {test} from 'node:test'
import assert from 'node:assert/strict'
import {morph, input, editable, box, sphere, union, keyframes} from '../dist/index.js'

test('constant endpoint folds and live endpoints keep independent edit tables',()=>{
  const a=editable(sphere(1)),b=editable(box(2,1,1))
  assert.equal(morph(a.solid,b.solid,-1),a.solid)
  assert.equal(morph(a.solid,b.solid,2),b.solid)
  assert.throws(()=>morph(a.solid,b.solid,NaN))
  const model=morph(a.solid,b.solid,input(0)).compile()
  assert.equal(model.tables.length,2)
  assert.match(model.shader,/clamp\(frame.controls\[0\]/)
  assert.match(model.shader,/mix\(/)
  assert.equal(morph(a.solid,a.solid,input(0)).compile().tables.length,1)
})

test('a shared midpoint finish only changes the surface palette',()=>{
  const a=sphere(1).material('#ff0000'), b=box(2,1,1).bands(['#abcdef','#101217'],.1)
  const via={color:'#00ff00',metallic:.6,emission:2}
  const plain=morph(a,b,input(0)), fade=morph(a,b,input(0),via)
  const field=s=>s.shader().split('fn pigment')[0]
  assert.equal(field(fade),field(plain))
  assert.doesNotMatch(plain.shader(),/smoothstep/)
  assert.equal(fade.material('#ffffff').shader(),plain.material('#ffffff').shader())
  assert.equal(morph(a,b,0,via),a)
  assert.equal(morph(a,b,1,via),b)
  assert.match(fade.shader(),/mix\(.*vec4f\(0.0,1.0,0.0,0.6\)/)
  assert.match(fade.shader(),/mix\(.*vec2f\(0.32,2.0\)/)
  assert.throws(()=>morph(a,b,.5,{...via,roughness:1.5}),RangeError)
})

test('keyed finish weights grow with distinct transitions, not material count',()=>{
  const many=union(...Array.from({length:64},(_,i)=>sphere(.1).translate(i,0,0).material([i/64,.5,0])))
  const amount=keyframes(Array.from({length:12},(_,i)=>[i,i/11]))
  const model=morph(many,sphere(.5),amount,{color:'#103058',transmission:.7,roughness:.1})
  const code=model.shader()
  assert.ok((code.match(/smoothstep\(/g)??[]).length<=11+4*12)
  assert.match(code,/fn optics\(p:vec3f,id:f32,t:f32\)/)
})
