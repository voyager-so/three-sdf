import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Solid, add, box, cylinder, input, keyframes, mul, sphere, union } from '../dist/index.js'

test('every gallery entry is a reusable public solid with live inputs', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  const names = [...html.matchAll(/href="#(\w+)"/g)].map(m=>m[1])
  assert.ok(names.length >= 6)
  for (const name of names) {
    const file = new URL('../examples/' + name + '.js', import.meta.url)
    const {default:scene} = await import(file)
    assert.doesNotMatch(await readFile(file,'utf8'), /fn\s+(map|pigment|finish)\s*\(/)
    assert.ok(scene.solid instanceof Solid, name)
    assert.equal(scene.solid.compile().shader, scene.shader)
    assert.ok(scene.controls.length > 0 && scene.controls.length <= 4)
    scene.controls.forEach(({min,max,value},i) => {
      assert.ok(min < max && min <= value && value <= max)
      assert.ok(scene.shader.includes('frame.controls['+i+']'))
    })
    for (let i=0; i<=16; i++) {
      const {eye,target,fov}=scene.camera(i*scene.duration/16)
      assert.ok([...eye,...target,fov].every(Number.isFinite))
      assert.ok(fov>0 && fov<180)
    }
  }
})

test('nested arrays use a constant number of primitive evaluations', () => {
  const field = n => cylinder(.1,1).translate(20,0,0).radial(n).repeat(n,2,'y').shader()
  assert.equal(field(512).match(/sdCylinder\(/g).length,1)
  assert.ok(field(512).length < field(4).length+30)
})

test('tracks, deformations, hollowing and material channels compose', () => {
  const s = box(1,1,1,.1).shell(.05).twistY(input(1),1)
    .rotateX(-.5).rotateZ(-1).ripple('x',.02,[1,2,3])
    .scale(add(1,mul(input(0),keyframes([[0,.2],[1,.5]]))))
    .material('#aabbcc',.5,.65,2)
  const code = s.shader()
  for (const token of ['smoothstep','frame.controls[0]','frame.controls[1]','vec2f(0.65,2.0)'])
    assert.ok(code.includes(token))
  assert.doesNotMatch(code,/--|NaN|Infinity/)
})

test('reject invalid inputs and singular geometry early', () => {
  const s = sphere(1)
  for (const reject of [
    ()=>input(-1), ()=>input(4), ()=>input(1.5), ()=>s.radial(0),
    ()=>s.repeat(5,-1), ()=>s.twistY(1,0), ()=>s.shell(-1),
    ()=>s.bands([],1), ()=>s.material('#ffffff',0,2), ()=>s.material('#ffffff',0,1,-1),
    ()=>union(), ()=>keyframes([[2,0]]), ()=>keyframes([[0,2],[0,0]]),
    ()=>keyframes([[0,1],[2,Infinity]]), ()=>cylinder(1,1,.5)
  ]) assert.throws(reject)
})

test('Slipstream keeps the road and tyre speed matched through seeks and live morph offsets',async()=>{
  const {default:shot}=await import('../examples/slipstream.js')
  function pose(t,bias){
    const v=[bias,0,0,0]
    shot.update(t,v)
    return v
  }
  for(const bias of [-1,-.5,0,.25,.7,1]){
    for(let i=1;i<288;i++){
      const t=i/48,h=1/96
      const [a,,track,spray]=pose(t,bias)
      const omega=(pose(t+h,bias)[1]-pose(t-h,bias)[1])/(2*h)
      const speed=12.75+10.3*Math.PI/3*Math.cos(t*Math.PI/3)
      const radius=.39*(1+.39*a)
      assert(Math.abs(omega*radius/speed-1)<.005)
      assert(track>=0&&track<=.802&&spray>=0&&spray<=1)
    }
    const middle=pose(3,bias)
    pose(0,bias)
    assert.deepEqual(pose(3,bias),middle)
  }
})

test('both galleries include the looping instrument and medusa with matching camera endpoints',async()=>{
  const {galleries}=await import('../tools/scenes.js')
  const page=await readFile(new URL('../index.html',import.meta.url),'utf8')
  for(const name of ['orrery','pelagic']){
    assert.ok(galleries.flagship.includes(name))
    assert.ok(page.includes('href="#'+name+'"'))
    const {default:scene}=await import('../examples/'+name+'.js')
    const a=scene.camera(0), b=scene.camera(scene.duration)
    for(const field of ['eye','target']){
      assert.ok(a[field].every((v,i)=>Math.abs(v-b[field][i])<1e-9))
    }
    assert.equal(a.fov,b.fov)
  }
})
