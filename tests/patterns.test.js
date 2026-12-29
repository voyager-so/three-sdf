import test from 'node:test'
import assert from 'node:assert/strict'
import {Solid, box, sphere, mirror, vault, lattice, gyroid, fractalDisplace, input, wave} from '../dist/index.js'

test('reflected arrays scale cell count without expanding the motif',()=>{
  const motif=mirror(box(.2,1,.4).translate(.2,0,0))
  const origin=motif.shader()
  const shader=lattice(motif,[1,0,2],[65536,1,513]).shader()
  assert.equal(shader.match(/sdBox\(/g).length,1)
  assert.equal(shader.match(/clamp\(/g).length,2)
  assert.equal(shader.match(/fract\(/g).length,2)
  assert.doesNotMatch(lattice(motif,[.25,0,0]).shader(),/clamp\(/)
  assert.equal(origin,motif.shader())
})

test('vaults, gyroid surfaces and multiple animated noise layers compose',()=>{
  const stone=vault(box(.16,4,.27),1,1.5).material('#112233')
  const filter=gyroid(6,input(0)).shell(.02).intersect(box(2,3,.1))
  const ripple={amplitude:.08,frequency:3,octaves:3,phase:wave(0,1,4)}
  const solid=fractalDisplace(stone,ripple).union(fractalDisplace(filter,ripple))
  const shader=solid.shader()
  assert.match(shader,/frame.controls\[0\]/)
  assert.match(shader,/TAU\*t\/4.0/)
  assert.equal(shader.match(/isoNoise\(/g).length,2)
  assert.doesNotMatch(shader,/Infinity|undefined|NaN/)
  assert.equal(solid.compile().shader,shader)
})

test('infill evaluates the skin once, preserves both finishes and accepts an outer paint',()=>{
  const skin=new Solid((ctx,p,key)=>`vec2f(sdSphere(${p},1.),${ctx.paint(key)}.)`)
  const rib=box(.2,4,4).material('#eb2409')
  const solid=skin.infill(rib,.2)
  const code=solid.shader()
  assert.equal(code.match(/sdSphere\(/g).length,1)
  assert.equal(code.match(/sdBox\(/g).length,1)
  assert.match(code,/array<vec4f,2>/)
  assert.match(solid.material([0,1,0]).shader(),/array<vec4f,1>\(vec4f\(0.0,1.0,0.0,0.0\)\)/)
  for(const wall of [0,-1,1e-80,Infinity,NaN]) assert.throws(()=>skin.infill(rib,wall),RangeError)
})

test('infill uses real cutter distances and allows bounds on the pattern and result',()=>{
  const part=sphere(3), cutter=sphere(.5), pattern=sphere(.125).bounded(.2)
  const solid=part.subtract(cutter.bounded(1)).infill(pattern,.3).bounded(3)
  assert.equal(solid.shader(),part.subtract(cutter).infill(pattern,.3).bounded(3).shader())
  assert.equal(solid.shader().match(/var g\d+Bound/g).length,2)
})

test('reject singular transforms and unbounded fractal settings',()=>{
  const s=sphere(1)
  for(const reject of [
    ()=>mirror(s,'w'), ()=>vault(s,1,.5), ()=>vault(s,0), ()=>vault(s,1,Infinity),
    ()=>lattice(s,[1,0]), ()=>lattice(s,[0,0,0]), ()=>lattice(s,[-1,2,2]),
    ()=>lattice(s,[1,0,2],[1,2,2]), ()=>lattice(s,[1,1,1],[0,1,1]),
    ()=>lattice(s,[1,1,1],[1.25,3,1]), ()=>lattice(s,[1,1,Infinity]),
    ()=>gyroid(0), ()=>gyroid(-1), ()=>gyroid(2,Infinity),
    ...[{octaves:13},{octaves:0},{gain:1.5},{lacunarity:.25},{frequency:0},
      {amplitude:Infinity},{frequency:1e32,lacunarity:1e27}].map(
        settings=>()=>fractalDisplace(s,{amplitude:.06,frequency:3,...settings}))
  ]) assert.throws(reject,RangeError)
})

test('lattice folds retain the validated layout when caller arrays change',()=>{
  const spacing=[2,0,1], counts=[2,1,4]
  const model=lattice(sphere(.4),spacing,counts)
  const original=model.shader()
  spacing[1]=2
  counts[0]=0
  counts[2]=NaN
  assert.equal(model.shader(),original)
})
