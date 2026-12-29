// Optional integration smoke test. Launch from the repository root.
import { strict as assert } from 'node:assert'
import {launchBrowser} from '../browser.js'
import { serve } from '../serve.js'
import { Spherical, Vector3 } from 'three/webgpu'
import { placeOrbit } from './hybrid.js'

// Breach at 3.986s, turned toward a bottom corner of the proxy.
const focus=new Vector3(.481847,.921818,0)
const orbit=new Spherical().setFromVector3(new Vector3(-4.529,-4.522,4.537).sub(focus))
const initialRadius=orbit.radius
const eye=placeOrbit(new Vector3(),focus,orbit,4.71)
assert(Math.abs(Math.max(...eye.toArray().map(Math.abs))-4.71)<1e-6)
assert(eye.clone().sub(focus).angleTo(new Vector3().setFromSpherical(orbit))<1e-6)
// Swing back to the front. A clipped pose must not change the orbit radius.
assert.equal(orbit.radius,initialRadius)
orbit.theta=0
const safe=new Vector3().setFromSpherical(orbit).add(focus)
assert.deepEqual(placeOrbit(eye,focus,orbit,4.71),safe)

const browser=await launchBrowser()
const {server,url}=await serve()
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  await page.goto(url+'/tools/three/mixed.html?capture&w=320')
  await page.waitForFunction(()=>!!window.snap)
  const results=await page.evaluate(async()=>{
    const T=await import('three/webgpu')
    const {Solid,sphere,input,halfSpace,wave,morph,union,defineScene,editable}=await import('/dist/index.js')
    const {createSDFMesh}=await import('../../dist/mesh.js')
    const renderer=new T.WebGPURenderer()
    await renderer.init()
    const {checkPicker}=await import('./picker-check.js')
    await checkPicker(renderer.backend.device)
    renderer.setSize(64,64)
    const scene=new T.Scene()
    const camera=new T.PerspectiveCamera(50,1,.1,20)
    camera.position.z=4
    const shape=sphere(.6).material('#ff0000',0,.5,1).translate(input(0),0,0)
    const model=editable(shape,{capacity:16})
    const mesh=createSDFMesh(defineScene({
      solid:model.solid,title:'Depth probe',duration:1,radius:1.6,
      controls:[{label:'Offset',value:.2,min:-1,max:1}],
      update(t,values){values[0]+=t},
      camera:()=>({eye:[0,0,4],target:[0,0,0],fov:50})
    }))
    if(mesh.controls.x!==.2) throw Error('Lost scene defaults')
    mesh.setTime(.35)
    mesh.setTime(.35)
    if(mesh.controls.x!==.2) throw Error('Scene update overwrote user inputs')
    const plane=new T.Mesh(new T.PlaneGeometry(3,3),new T.MeshBasicMaterial({color:0x0000ff}))
    scene.add(mesh,plane)
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    function sample(z,x,t=0){
      plane.position.z=z
      mesh.controls.x=x
      mesh.setTime(t)
      renderer.render(scene,camera)
      ctx.drawImage(renderer.domElement,0,0)
      const [r,,b]=ctx.getImageData(32,32,1,1).data
      return r>225?'red':b>225?'blue':'neither'
    }
    // Plane always inside proxy. Move it across the surface, then move
    // the sphere out of the ray entirely. Reverse order to test depth writes.
    if(sample(.2,0,.85)!=='blue') throw Error('Scene update output did not reach the shader')
    const colors=[]
    for(plane.renderOrder of [-1,1]) colors.push(sample(.9,0),sample(.3,0),sample(.3,.95))
    model.carve([0,0,-1],.28,[0,0,1])
    colors.push(sample(.2,0))
    model.undo()
    colors.push(sample(.2,0))
    model.redo()
    colors.push(sample(.2,0))
    const allocations=[renderer.info.memory.storageAttributes]
    // Independent meshes must never see each other's rows, even if the
    // generated shaders are identical. Move the second one in front.
    const other=editable(shape,{capacity:16})
    const front=createSDFMesh(other.solid,{radius:1.6})
    front.position.z=.5
    scene.add(front)
    colors.push(sample(.2,0))
    other.carve([0,0,-1],.28,[0,0,1])
    colors.push(sample(.2,0))
    model.undo()
    colors.push(sample(.2,0))
    allocations.push(renderer.info.memory.storageAttributes)
    front.dispose()
    allocations.push(renderer.info.memory.storageAttributes)
    mesh.dispose()
    allocations.push(renderer.info.memory.storageAttributes)
    const ortho=new T.OrthographicCamera(-1,1,1,-1,.1,10)
    ortho.position.z=4
    function pixel(world,x=32){
      renderer.render(world,ortho)
      ctx.clearRect(0,0,64,64)
      ctx.drawImage(renderer.domElement,0,0)
      return Array.from(ctx.getImageData(x,32,1,1).data.slice(0,3))
    }
    const red=sphere(.5).material('#ff0000',0,.5,1)
    const world=new T.Scene()
    world.fog=new T.Fog(0x0000ff,3.1,3.4)
    const fog=[]
    for(const radius of [1,.6]){
      const part=createSDFMesh(red,{radius})
      world.add(part)
      fog.push(pixel(world))
      part.position.z=.6
      fog.push(pixel(world))
      part.dispose()
    }
    world.fog=null
    // Field clipping keeps the cap and works with the shadow override too.
    const cut=createSDFMesh(red.intersect(halfSpace([1,0,0])).material('#ff0000',0,.5,1),{radius:1})
    world.add(cut)
    const clipped=[pixel(world,24),pixel(world,40)]
    cut.dispose()

    function rejects(fn,pattern){
      try{fn()}catch(error){if(pattern.test(error.message))return;throw error}
      throw Error('Missing error for '+pattern)
    }
    const live=editable(red.translate(input(0),wave(0,.75,2),0),{capacity:8})
    let updates=0
    const source=defineScene({
      solid:live.solid,title:'Clone',duration:2,radius:2,
      update(t,values){updates++;values[0]-=t},
      camera:()=>({eye:[0,0,4],target:[0,0,0],fov:50})
    })
    const poses=[]
    for(let mount=0;mount<2;mount++){
      const part=createSDFMesh(source)
      part.name='live'
      part.layers.enable(2)
      part.castShadow=part.receiveShadow=true
      part.userData={nested:{value:1}}
      part.position.y=-.75
      part.controls.x=1
      part.setTime(1)
      part.controls.x=-1
      part.add(new T.Group())
      world.add(part)
      live.carve([0,.75,-1],.2,[0,.75,1])
      const duplicate=world.clone()
      const copy=duplicate.getObjectByName('live')
      if(copy.material===part.material || copy.geometry===part.geometry || copy.controls===part.controls ||
        copy.controls.x!==-1 || copy.layers.mask!==part.layers.mask || !copy.castShadow || !copy.receiveShadow ||
        copy.userData.nested===part.userData.nested || copy.userData.nested.value!==1 ||
        copy.children.length!==1 || updates!==mount*2+1) throw Error('Incorrect scene clone')
      rejects(()=>copy.copy(part),/clone/)
      poses.push(pixel(world),pixel(duplicate))
      live.undo()
      poses.push(pixel(world),pixel(duplicate))
      part.setTime(0)
      poses.push(pixel(world),pixel(duplicate))
      let events=0
      part.addEventListener('dispose',()=>events++)
      part.dispose()
      part.dispose()
      if(events!==1 || part.parent)throw Error('Incorrect disposal')
      live.redo()
      poses.push(pixel(duplicate))
      live.undo()
      poses.push(pixel(duplicate))
      copy.dispose()
      if(renderer.info.memory.storageAttributes!==0)throw Error('Remount leaked storage')
    }
    const invalid=createSDFMesh(red,{radius:1})
    world.add(invalid)
    for(const value of [NaN,Infinity,1e40]){
      invalid.controls.w=value
      rejects(()=>invalid.setTime(0),/finite/)
      rejects(()=>invalid.onBeforeRender(renderer),/finite/)
    }
    invalid.controls.w=0
    const {WebGLRenderer}=await import('./node_modules/three/build/three.module.js')
    const automatic=new T.WebGPURenderer()
    // Simulate a browser exposing WebGPU without an available adapter.
    navigator.gpu.requestAdapter=async()=>null
    try{await automatic.init()}finally{delete navigator.gpu.requestAdapter}
    for(const fallback of [new WebGLRenderer(),new T.WebGPURenderer({forceWebGL:true}),automatic]){
      await fallback.init?.()
      if(fallback.isWebGLRenderer) rejects(()=>fallback.compile(world,ortho),/three-sdf.*WebGLRenderer.*WebGPURenderer/)
      rejects(()=>fallback.render(world,ortho),/three-sdf.*WebGL.*WebGPURenderer/)
      fallback.dispose()
    }
    invalid.dispose()
    // With the key behind the camera the center of a diffuse sphere stays
    // lit, even after rotating the camera and light to the opposite side.
    scene.remove(plane)
    const probe=createSDFMesh(sphere(.7).material('#ffffff',0,.85),{radius:1})
    const key=new T.DirectionalLight(0xffffff,2)
    scene.add(probe,key)
    const luminance=[]
    for(const z of [4,-4]){
      camera.position.z=z
      camera.lookAt(0,0,0)
      key.position.copy(camera.position)
      renderer.render(scene,camera)
      ctx.drawImage(renderer.domElement,0,0)
      luminance.push(ctx.getImageData(32,32,1,1).data[0])
    }
    // A light inside the proxy but outside the sphere should be bright.
    // Moving it out of the proxy and away from the surface must dim it.
    scene.remove(key)
    const falloff=[]
    for(const lamp of [new T.PointLight(0xffffff,.08),new T.SpotLight(0xffffff,.08,0,Math.PI/3,.1)]){
      scene.add(lamp)
      for(const z of [-.935,-1.65]){
        lamp.position.set(0,0,z)
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,0,0)
        falloff.push(ctx.getImageData(32,32,1,1).data[0])
      }
      scene.remove(lamp)
      lamp.dispose()
    }
    // The center ray hits a tilted ellipsoid. Its normal must follow
    // the inverse transpose, not the proxy face or the camera direction.
    renderer.setSize(65,65)
    scene.add(key)
    camera.position.z=4
    camera.lookAt(0,0,0)
    probe.scale.set(.45,.7,1.5)
    function brightness(x,z){
      key.position.set(x,0,z)
      renderer.render(scene,camera)
      ctx.drawImage(renderer.domElement,0,0)
      return ctx.getImageData(32,32,1,1).data[0]
    }
    const tilted=[]
    for(const angle of [Math.PI/4,-Math.PI/4]){
      probe.rotation.y=angle
      tilted.push(brightness(-1,0))
    }
    probe.dispose()
    // A constant field has no gradient. The fallback should face the
    // incoming ray and stay lit when the camera moves to the other side.
    const flat=new Solid(({bind,paint},p,material)=>bind('vec2f(0.,'+paint(material)+'.)'))
    const singular=createSDFMesh(flat.material('#ffffff',0,.85),{radius:1})
    scene.add(singular)
    for(const z of [4,-4]){
      camera.position.z=z
      camera.lookAt(0,0,0)
      if(brightness(0,z)<170 || brightness(0,-z)>25) throw Error('Invalid zero-gradient fallback')
    }
    singular.dispose()
    scene.remove(key)
    // At the midpoint the hit lies well outside the first bound. Its
    // proxy must never select the unrelated yellow palette entry.
    const yellow=sphere(.05).translate(.8,0,0).material('#ffff00',0,.5,1)
    const fade=createSDFMesh(union(yellow,morph(
      sphere(.2).material('#ff0000',0,.5,1).bounded(.2),sphere(.7).material('#0000ff',0,.5,1),
      input(0),{color:'#00ff00',emission:1}
    )),{radius:1})
    scene.add(fade)
    const palette=[0,.25,.499,.501,.75,1].map(t=>{
      fade.controls.x=t
      renderer.render(scene,camera)
      ctx.drawImage(renderer.domElement,0,0)
      return Array.from(ctx.getImageData(32,32,1,1).data.slice(0,3))
    })
    fade.dispose()
    const {checkPrecision}=await import('./precision-check.js')
    await checkPrecision(renderer,ctx)
    plane.geometry.dispose()
    plane.material.dispose()
    renderer.dispose()
    return {fog,clipped,poses,colors,allocations,luminance,falloff,tilted,palette, demoSize:window.snap(1).length}
  })
  assert.deepEqual(errors,[])
  const red=[255,0,0],blue=[0,0,255],black=[0,0,0]
  assert.deepEqual(results.fog,[blue,red,blue,red])
  assert.deepEqual(results.clipped,[red,black])
  const cycle=[black,black,red,red,black,red,black,red]
  assert.deepEqual(results.poses,[...cycle,...cycle])
  assert(results.tilted[0]>140 && results.tilted[1]<25,'Normal ignored nonuniform scale')
  for(const i of [0,2]) assert(results.falloff[i]>140 && results.falloff[i+1]<75, 'Light attenuation used proxy')
  assert.deepEqual(results.allocations,[1,2,1,0])
  const [a,b]=results.luminance
  assert(a>170 && Math.abs(a-b)<4, 'Lighting drifts with the camera')
  assert.deepEqual(results.colors,['blue','red','blue','blue','red','blue','blue','red','blue','red','blue','red'])
  const expected=[[255,0,0],[188,188,0],[0,255,0],[0,255,0],[0,188,188],[0,0,255]]
  results.palette.forEach((rgb,i)=>rgb.forEach((x,c)=>assert(Math.abs(x-expected[i][c])<=3,JSON.stringify(results.palette))))
  assert(results.demoSize>2000)
  console.log('Three.js fog, field clipping, backend errors, scene clones, remounts, world picking, camera switches, large translations, depth, edits, morph colors, isolation, disposal, lighting, normal transforms, singular fields, attenuation and mixed demo passed')
} finally {
  await browser.close()
  server.close()
}
