import test from 'node:test'
import assert from 'node:assert/strict'
import {Solid,sphere,fractalDisplace,ellipsoid,morph,input,shaderSource,sweepRing,measureFrames} from '../dist/index.js'

test('glass, scattering and the lens are opt-in shader paths',()=>{
  const s=ellipsoid(.5,.1,.3)
  const clear=s.material('#defabc',{transmission:.9,ior:1.4,dispersion:.035}).shader()
  const film=s.material('#deaacc',{iridescence:.6,scatter:.4}).shader()
  assert.match(shaderSource(clear),/fn transmit\(/)
  assert.match(shaderSource(film),/let iridescent=/)
  assert.doesNotMatch(shaderSource(film),/fn transmit\(/)
  assert.doesNotMatch(shaderSource(s.shader()),/fn optics\(/)
  const code=shaderSource(clear,{sky:'#000000',horizon:'#ffffff',mirror:{height:-1,reflectance:.85}},true)
  assert.match(code,/fn atmosphere\(/)
  assert.match(code,/rd.y=-rd.y/)
  assert.match(code,/clamp\(c,vec3f\(0.\),vec3f\(256.\)\)/)
})

test('mirror rays resolve lighting once after the last march',()=>{
  const field=sphere(1).shader()
  const env={sky:'#152637',horizon:'#ffffff',fog:.02,mirror:{height:-1,reflectance:.7}}
  const volume={color:'#aabbcc',density:.05}
  const fragment=traceSteps=>shaderSource(field,env,false,{volume,traceSteps}).split('@fragment')[1]
  const code=fragment(false)
  const [march,resolve]=code.split('bounce=true')
  assert.doesNotMatch(march,/shadeSurface\(|atmosphere\(|integrateMist\(/)
  assert.equal(resolve.match(/shadeSurface\(/g).length,1)
  // Fog on the reflected segment, then on the path from the mirror to the eye.
  assert.deepEqual(resolve.match(/integrateMist\(c,\w+/g),['integrateMist(c,ro','integrateMist(c,eyeOrigin'])
  assert.doesNotMatch(fragment(true),/shadeSurface\(|atmosphere\(|integrateMist\(|bounce=true/)
})

test('thin-film finishes keep the occlusion path compact without losing mixed optics',()=>{
  const s=sphere(1)
  const via={color:'#abcdee',iridescence:.6}
  const paint=s.material(via.color,via)
  for(const model of [paint,morph(s,paint,input(0),via)]){
    const code=shaderSource(model.shader())
    assert.match(code,/let iridescent=/)
    assert.doesNotMatch(code,/scatterParams|extra\.y/)
    // Definition, shared probes and primary trace.
    assert.equal(code.match(/\bmap\(/g).length,3)
  }
  const wax=s.material('#ff9000',{scatter:.5})
  for(const model of [morph(wax,paint,input(0),via),morph(s,paint,input(0),{...via,scatter:.4})]){
    assert.match(shaderSource(model.shader()),/fn scatterParams\(/)
    assert.match(shaderSource(model.shader()),/extra\.y/)
  }
  const glass=s.material('#ffffff',{transmission:.6})
  assert.match(shaderSource(morph(paint,glass,input(0),via).shader()),/let extra=glass\(p,id,t\)/)
})

test('a custom field can keep its own probe and query the surface normal',()=>{
  const code=shaderSource(`
fn probe(p:vec3f)->f32 {return length(p)-1.;}
fn map(p:vec3f,t:f32)->vec2f {return vec2f(probe(p),0.);}
fn pigment(p:vec3f,id:f32,t:f32)->vec4f {
  return vec4f(abs(fieldNormal(p,t,.0005)),0.);
}`)
  assert.equal(code.match(/fn probe\(/g).length,1)
  assert.equal(code.match(/fn fieldNormal\(/g).length,1)
})

test('sweeping and bounding a distorted solid preserve its material ID',()=>{
  const bead=sphere(.04).displace(.002,30).material('#ff7722',.9)
  const code=sweepRing(bead,1,{copies:48,sectionRadius:.08,turns:3}).bounded(1.2).shader()
  assert.equal(code.match(/sdSphere\(/g).length,1)
  assert.match(code,/isoNoise/)
  assert.match(code,/if \(g\d+</)
  assert.doesNotMatch(code,/undefined|Infinity|NaN/)
})

test('offsets and blends cannot turn a distant bound into a surface',()=>{
  const s=sphere(.5).material('#aa22ff'),b=s.bounded(1,.1)
  for(const wrap of [
    x=>x.round(.2), x=>x.shell(.4), x=>x.scale(.5).round(.2),
    x=>sphere(2).subtract(x).round(-.2),
    x=>x.displace(.5,.001),
    x=>fractalDisplace(x,{amplitude:.5,frequency:.001,octaves:1}),
    x=>sphere(1.3).union(x,.5), x=>sphere(1.2).subtract(x,.5),
    x=>x.intersect(sphere(2),.5),
    x=>morph(x,sphere(1),input(0),{color:'#ffddee'}).round(.2)
  ]){
    const inherited=new Solid((ctx,p,key)=>wrap(b).emit(Object.create(ctx),p,key))
    assert.equal(inherited.shader(),wrap(s).shader())
  }
  // Live offsets require the true field in either direction. Smooth
  // radii and offsets of zero still allow both bounds to prune.
  const live=b.round(input(0)).union(b,input(1)).shader()
  assert.match(live,/Bound.*>0\.\).*!=0\.\)/)
  // An offset on a sibling leaves a hard union's guard intact.
  assert.match(b.round(.2).union(b.translate(3,0,0)).shader(),/Bound/)
})

test('invalid optical properties and geometry are rejected',()=>{
  const s=sphere(1)
  for(const fn of [
    ()=>s.bounded(-1),()=>s.displace(.2,0),()=>ellipsoid(1,-1,2),
    ()=>sweepRing(s,1,{copies:32,sectionRadius:2}),
    ()=>sweepRing(s,3,{copies:.5,sectionRadius:1}),
    ...[{ior:.9},{transmission:2},{film:-1},{scatter:Infinity},{dispersion:NaN}].map(
      opts=>()=>s.material('#ffffff',opts))
  ]) assert.throws(fn, RangeError)
})

test('frame samples exclude warmup and support cancellation',async()=>{
  let waits=0
  const queue={async onSubmittedWorkDone(){waits++}}
  const times=[]
  const result=await measureFrames(queue,t=>times.push(t),{samples:4,warmup:2})
  assert.deepEqual(times,[0,.5,0,.25,.5,.75])
  assert.equal(waits,7)
  assert.equal(result.samples,4)
  assert.ok(result.p95>=result.p50)
  await assert.rejects(measureFrames(queue,()=>{},{samples:0}),RangeError)
  const controller=new AbortController()
  await assert.rejects(measureFrames(queue,()=>controller.abort(),{signal:controller.signal}),{name:'AbortError'})
})

test('large fields share a march and lighting call without spending the hit budget on probes',()=>{
  const field=sphere(1).shader()+'\n//'+'.'.repeat(8192)+'\n'
  const fragment=traceSteps=>shaderSource(field,{sky:'#000000',horizon:'#ffffff',mirror:{height:-1,reflectance:.5}},false,{traceSteps}).split('@fragment')[1]
  const code=fragment(false)
  assert.equal(code.match(/\bmap\(/g).length,1)
  assert.match(code,/found=true;[\s\S]*i= -1;\s*continue;/)
  assert.match(code,/isoAdvance\(i,sample.x/)
  assert.doesNotMatch(fragment(true),/isoAdvance|isoProbePoint/)
})
