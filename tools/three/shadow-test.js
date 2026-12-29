// Isolate the shadow on a white receiver by putting casters on layer 1.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

const browser=await launchBrowser()
const {server,url}=await serve()
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/shadow.html',route=>route.fulfill({contentType:'text/html',body:`
    <link rel="icon" href="data:,">
    <script type="importmap">{"imports":{
      "three/webgpu":"./node_modules/three/build/three.webgpu.js",
      "three/tsl":"./node_modules/three/build/three.tsl.js"
    }}</script>`}))
  await page.goto(url+'/tools/three/shadow.html')
  const {images,results}=await page.evaluate(async()=>{
    const T=await import('three/webgpu')
    const {sphere,box,wave,editable,halfSpace}=await import('/dist/index.js')
    const {createSDFMesh}=await import('/dist/mesh.js')
    const renderer=new T.WebGPURenderer()
    await renderer.init()
    renderer.shadowMap.enabled=true
    const size=256
    renderer.setSize(size,size)
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    ctx.canvas.width=ctx.canvas.height=size
    const camera=new T.OrthographicCamera(-2,2,2,-2,.1,20)
    camera.position.z=10
    const images={},results={}
    for(const type of ['DirectionalLight','SpotLight','PointLight']){
      const scene=new T.Scene()
      const light=new T[type](0xffffff,type==='DirectionalLight'?3:80)
      light.position.set(0,0,5)
      light.castShadow=true
      light.shadow.mapSize.set(512,512)
      light.shadow.camera.layers.set(1)
      light.shadow.camera.far=12
      light.shadow.camera.updateProjectionMatrix()
      const plane=new T.Mesh(new T.PlaneGeometry(5,5),new T.MeshStandardMaterial())
      plane.receiveShadow=true
      const raster=new T.Mesh(new T.SphereGeometry(.54,64,48),new T.MeshStandardMaterial())
      const model=editable(sphere(.54).translate(wave(0,.85,2),0,0),{capacity:8})
      // Even the light itself is inside this deliberately loose box.
      const part=createSDFMesh(model.solid,{radius:3.2})
      for(const mesh of [raster,part]){
        mesh.position.z=2
        mesh.layers.set(1)
        mesh.scale.set(-1.15,.85,1)
      }
      scene.add(light,plane,raster,part)
      async function draw(name){
        // r188 reuses the camera shadow map within an animation frame.
        await new Promise(requestAnimationFrame)
        renderer.render(scene,camera)
        ctx.drawImage(renderer.domElement,0,0)
        images[type+'-'+name]=ctx.canvas.toDataURL()
        return ctx.getImageData(0,0,size,size).data
      }
      raster.castShadow=true
      const reference=await draw('reference')
      raster.castShadow=false
      const off=await draw('off')
      part.castShadow=true
      const on=await draw('sphere')
      model.carve([0,0,-1],.22,[0,0,1])
      const hole=await draw('hole')
      model.undo()
      part.setTime(1)
      const moved=await draw('moved')
      const second=createSDFMesh(box(.46,.7,.5),{radius:.6})
      second.position.set(.8,0,2)
      second.rotation.z=.3
      second.layers.set(1)
      second.castShadow=true
      scene.add(second)
      const pair=await draw('pair')
      second.dispose()
      part.castShadow=false
      const cut=createSDFMesh(sphere(.54).intersect(halfSpace([1,0,0])),{radius:1})
      cut.position.z=2
      cut.layers.set(1)
      cut.castShadow=true
      scene.add(cut)
      const clipped=await draw('clipped')
      cut.dispose()
      plane.visible=false
      raster.castShadow=true
      // A proxy face in front of the caster would receive no shadow.
      const slab=createSDFMesh(box(4,4,.2).material('#ffffff'),{radius:2.5})
      slab.receiveShadow=true
      scene.add(slab)
      const received=await draw('received')
      slab.dispose()
      raster.castShadow=false
      light.position.x=3
      light.shadow.bias=type==='DirectionalLight'?-.0025:-.0015
      const shape=box(4,4,.2).union(sphere(.35).translate(0,0,1.6)).material('#ffffff')
      const self=createSDFMesh(shape,{radius:2.1})
      self.layers.enable(1)
      self.castShadow=self.receiveShadow=true
      scene.add(self)
      const shaded=await draw('self')
      const pixel=(data,x=128)=>data[4*(128*size+x)]
      let mismatch=0,area=0
      for(let i=0;i<on.length;i+=4){
        if(reference[i]<100)area++
        if((reference[i]<100)!==(on[i]<100))mismatch++
      }
      const shift=type==='DirectionalLight'?62:100
      results[type]={kept:pixel(clipped,112),cut:pixel(clipped,144),area,mismatch,off:pixel(off),on:pixel(on),hole:pixel(hole),rim:pixel(hole,128+shift/2),
        moved:pixel(moved,128-shift),cleared:pixel(moved),left:pixel(pair,128-shift),right:pixel(pair,128+Math.round(shift*.8)),
        received:pixel(received),edge:pixel(received,225),self:pixel(shaded,70),lit:pixel(shaded,190)}
      await renderer.backend.device.queue.onSubmittedWorkDone()
      self.dispose()
      part.dispose()
      results[type].storage=renderer.info.memory.storageAttributes
      for(const mesh of [plane,raster]){mesh.geometry.dispose();mesh.material.dispose()}
      light.dispose()
    }
    renderer.dispose()
    return {images,results}
  })
  mkdirSync('out',{recursive:true})
  for(const [name,data] of Object.entries(images))
    writeFileSync('out/shadow-'+name+'.png',Buffer.from(data.split(',')[1],'base64'))
  assert.deepEqual(errors,[])
  console.table(results)
  for(const [type,r] of Object.entries(results)){
    assert.equal(r.storage,0,type+' leaked storage')
    assert(r.area>3000 && r.mismatch<.05*r.area,type+' silhouette differs from triangles')
    assert(r.off>190 && r.on<30,type+' castShadow toggle')
    assert(r.kept<30 && r.cut>190,type+' half-space shadow')
    assert(r.hole>190 && r.rim<30,type+' live through-hole')
    assert(r.moved<30 && r.cleared>190,type+' mirrored animation')
    assert(r.left<30 && r.right<30,type+' simultaneous casters')
    assert(r.received<30 && r.edge>150,type+' receive at hit')
    assert(r.self<30 && r.lit>150,type+' self shadow')
  }
}finally{
  server.close()
  await browser.close()
}
