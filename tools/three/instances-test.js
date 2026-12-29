import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

// Pass forward or reverse for paired timing runs.
const browser=await launchBrowser()
const {server,url}=await serve()
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/instances.html',route=>route.fulfill({contentType:'text/html',body:`
    <link rel="icon" href="data:,">
    <script type="importmap">{"imports":{
      "three/webgpu":"./node_modules/three/build/three.webgpu.js",
      "three/tsl":"./node_modules/three/build/three.tsl.js"
    }}</script>`}))
  await page.goto(url+'/tools/three/instances.html')
  page.on('console',m=>{if(m.type()==='log')console.log(m.text())})
  await page.evaluate(async bench=>{
    const T=await import('three/webgpu')
    const {box,cylinder,editable,input,wave}=await import('/dist/index.js')
    const {createSDFMesh}=await import('/dist/mesh.js')
    const solid=box(1.6,1.6,1.2,.14).subtract(cylinder(.4,3).rotateX(Math.PI/2))
    const camera=new T.PerspectiveCamera(45,1,.1,100)
    camera.position.z=6
    if(bench){
      // Repeat the same 10x10 grid at identical depth to isolate overdraw.
      const overlap=bench==='overlap'
      const counts=overlap?[100,400,1600,1600,400,100]:[1,100,1000]
      const modes=overlap?['instances']:['instances','separate','clones']
      if(bench==='reverse')modes.reverse()
      const median=a=>a.sort((x,y)=>x-y)[a.length>>1]
      for(const count of counts)for(const mode of modes){
        const renderer=new T.WebGPURenderer()
        await renderer.init()
        const output=new T.RenderTarget(512,512)
        renderer.setRenderTarget(output)
        const {device}=renderer.backend
        const timer=new T.GPUTimer(renderer)
        const scene=new T.Scene(),side=overlap?10:Math.ceil(Math.sqrt(count))
        scene.add(new T.HemisphereLight(0xffffff,0x888888,2))
        const start=performance.now()
        const parts=[]
        for(let i=0;i<count;i++){
          const matrix=new T.Matrix4().makeScale(2/side,2/side,2/side)
            .setPosition(4*((i%side+.5)/side-.5),4*((Math.floor(i/side)%side+.5)/side-.5),0)
          if(mode==='instances'&&i){parts[0].setMatrixAt(i,matrix);continue}
          const mesh=mode==='clones'&&i?parts[0].clone():createSDFMesh(solid,{radius:1,count:mode==='instances'?count:undefined})
          if(mesh.isInstancedMesh)mesh.setMatrixAt(i,matrix)
          else matrix.decompose(mesh.position,mesh.quaternion,mesh.scale)
          scene.add(mesh)
          parts.push(mesh)
        }
        if(parts[0].instanceMatrix)parts[0].instanceMatrix.needsUpdate=true
        renderer.render(scene,camera)
        await device.queue.onSubmittedWorkDone()
        const first=performance.now()-start,cpu=[],gpu=[]
        let calls
        for(let i=-10;i<31;i++){
          renderer.info.reset()
          timer.begin()
          const t=performance.now()
          renderer.render(scene,camera)
          const submit=performance.now()-t
          calls=renderer.info.render.drawCalls
          const timing=await timer.end()
          if(i>=0){cpu.push(submit);gpu.push(timing?.delta)}
        }
        const rgba=await renderer.readRenderTargetPixelsAsync(output,0,0,512,512)
        const lit=rgba.filter((v,i)=>i%4===0&&v>0).length
        if(lit<50000||calls!==parts.length)throw Error('Unexpected coverage or draw count '+lit+' '+calls)
        console.log(JSON.stringify({mode,count,first,cpu:median(cpu),gpu:median(gpu),calls,lit,
          adapter:device.adapterInfo.vendor,arch:device.adapterInfo.architecture}))
        output.dispose()
        for(const mesh of parts)mesh.dispose()
        renderer.dispose()
      }
      return
    }
    const check=(ok,msg)=>{if(!ok)throw Error(msg)}
    const renderer=new T.WebGPURenderer()
    await renderer.init()
    const {device}=renderer.backend
    renderer.shadowMap.enabled=true
    const size=192
    const target=new T.RenderTarget(size,size,{depthTexture:new T.DepthTexture(size,size,T.FloatType)})
    renderer.setRenderTarget(target)
    const scene=new T.Scene(),parent=new T.Group(),stage=new T.Group()
    scene.add(stage,new T.HemisphereLight(0xffffff,0xccccff,.5))
    stage.add(parent,camera)
    parent.rotation.set(.16,-.19,.13)
    parent.scale.set(-.91,1.12,.94)
    scene.fog=new T.Fog(0x456789,4,10)
    const ortho=new T.OrthographicCamera(-2.5,2.5,2.5,-2.5,.1,100)
    ortho.position.z=6
    stage.add(ortho)
    const model=editable(solid.translate(input(0),wave(-.05,.05,2),0),{capacity:4})
    const batch=createSDFMesh(model.solid,{radius:1,count:2})
    const parts=[0,1].map(()=>createSDFMesh(model.solid,{radius:1}))
    parent.add(batch,...parts)
    for(const [i,part] of parts.entries()){
      part.scale.set(i?-.86:1,.8,1.13)
      part.rotation.set(.1,.32,.2*i)
      part.position.set(i?1:-1,0,.2*i)
      part.updateMatrix()
      batch.setMatrixAt(i,part.matrix)
    }
    for(const m of [batch,...parts]){
      m.controls.x=.08
      m.setTime(.7)
    }
    batch.instanceMatrix.needsUpdate=true
    const floor=new T.Mesh(new T.PlaneGeometry(6,6),new T.MeshStandardMaterial())
    floor.position.z=-1.6
    floor.receiveShadow=true
    const blocker=new T.Mesh(new T.BoxGeometry(3,.23,.3),new T.MeshStandardMaterial())
    blocker.position.z=1.6
    blocker.castShadow=true
    stage.add(floor,blocker)
    async function draw(cam,mesh){
      await new Promise(requestAnimationFrame)
      batch.visible=mesh===batch
      parts.forEach(p=>p.visible=!mesh)
      renderer.render(scene,cam)
      const color=await renderer.readRenderTargetPixelsAsync(target,0,0,size,size)
      const buffer=device.createBuffer({size:size*size*4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
      const encoder=device.createCommandEncoder()
      encoder.copyTextureToBuffer({texture:renderer.backend.get(target.depthTexture).texture},
        {buffer,bytesPerRow:size*4},[size,size])
      device.queue.submit([encoder.finish()])
      await buffer.mapAsync(GPUMapMode.READ)
      const depth=new Float32Array(buffer.getMappedRange()).slice()
      buffer.destroy()
      return {color,depth}
    }
    function diff(a,b){
      let pixels=0,depth=0
      for(let i=0;i<a.depth.length;i++){
        if([0,1,2].some(k=>Math.abs(a.color[4*i+k]-b.color[4*i+k])>4))pixels++
        if(Math.abs(a.depth[i]-b.depth[i])>1e-5)depth++
      }
      return {pixels,depth}
    }
    async function compare(cam,label){
      const ref=await draw(cam,null),image=await draw(cam,batch)
      const {pixels,depth}=diff(ref,image)
      console.log(label,cam.type,pixels,depth,image.depth.filter(x=>x<1).length)
      check(ref.depth.filter(x=>x<1).length>3000,'Missing reference')
      check(pixels<24&&depth<12,'Instance mismatch')
      return image
    }
    for(const type of ['DirectionalLight','SpotLight','PointLight']){
      const light=new T[type](0xffffff,type==='DirectionalLight'?3:85)
      light.position.set(1,1,5)
      light.castShadow=true
      light.shadow.mapSize.set(512,512)
      light.shadow.camera.far=14
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.bias=-.0025
      stage.add(light)
      for(const m of [batch,...parts])m.castShadow=m.receiveShadow=true
      const on=await compare(camera,type)
      await compare(ortho,type)
      batch.receiveShadow=false
      const cast=await draw(camera,batch)
      batch.castShadow=false
      const off=await draw(camera,batch)
      check(diff(on,cast).pixels>100&&diff(cast,off).pixels>100,'Missing shadows '+type)
      light.removeFromParent()
      light.dispose()
    }
    floor.visible=blocker.visible=false
    for(const cam of [camera,ortho]){
      const near=await compare(cam,'near')
      stage.position.set(2**25,-(2**24),2**26)
      const far=await compare(cam,'far')
      console.log('translation',JSON.stringify(diff(near,far)))
      check(diff(near,far).pixels<12&&diff(near,far).depth<12,'Lost precision')
      stage.position.setScalar(0)
    }
    const original=await draw(camera,batch)
    const clone=batch.clone()
    parent.add(clone)
    const copy=await draw(camera,clone)
    check(!diff(original,copy).pixels&&!diff(original,copy).depth,'Clone pose')
    clone.removeFromParent()
    batch.controls.x=0
    batch.setTime(0)
    check(clone.controls.x===.08,'Shared controls')
    let rejected=0
    for(const action of [()=>batch.count=3,()=>batch.count=-1,()=>batch.copy(clone),
      ()=>batch.setColorAt(0,new T.Color()),()=>batch.setMorphAt(0,parts[0])]){
      try{action()}catch{rejected++}
    }
    check(rejected===5,'Unsupported operation accepted')
    batch.count=0
    check(!(await draw(camera,batch)).depth.some(x=>x<1),'Zero count rendered')

    check(clone.instanceMatrix.array!==batch.instanceMatrix.array,'Shared matrices')
    const matrix=new T.Matrix4()
    batch.count=1
    batch.setMatrixAt(0,matrix.makeTranslation(30,0,0))
    batch.instanceMatrix.needsUpdate=true
    check(!(await draw(camera,batch)).depth.some(x=>x<1),'Offscreen instance visible')
    batch.count=2
    check((await draw(camera,batch)).depth.some(x=>x<1),'Count left stale bounds')
    batch.count=1
    await draw(camera,batch)
    batch.setMatrixAt(0,matrix.identity())
    batch.instanceMatrix.needsUpdate=true
    check((await draw(camera,batch)).depth.some(x=>x<1),'Move left stale bounds')
    batch.count=2
    batch.setMatrixAt(1,matrix.makeScale(-1,1,.5).setPosition(0,0,2))
    batch.instanceMatrix.needsUpdate=true
    const pick=await batch.createPicker(device)
    const ray=new T.Ray(new T.Vector3(.55,0,5),new T.Vector3(0,0,-1)).applyMatrix4(batch.matrixWorld)
    const query=pick.batch(Array(600).fill(ray))
    const expected=new T.Vector3(.55,0,2.3).applyMatrix4(batch.matrixWorld)
    const normal=new T.Vector3(0,0,1).applyNormalMatrix(new T.Matrix3().getNormalMatrix(batch.matrixWorld))
    batch.count=1
    const hits=await query
    check(hits.every(h=>h?.instanceId===1&&Math.abs(h.local.point[2]-.6)<.002),'Nearest batch hit')
    check(hits[0].point.distanceTo(expected)<.002&&hits[0].normal.dot(normal)>.999,'World hit')
    check((await pick(ray))?.instanceId===0,'Inactive instance picked')
    // A zero-scale instance is hidden and must not break its neighbors.
    const shown=await draw(camera,batch)
    batch.count=2
    batch.setMatrixAt(1,new T.Matrix4().makeScale(0,0,0))
    batch.instanceMatrix.needsUpdate=true
    const hidden=await draw(camera,batch)
    check(hidden.depth.every((x,i)=>x===shown.depth[i]),'Hidden instance drew')
    check((await pick(ray))?.instanceId===0,'Hidden instance broke picking')
    model.carve([.55,0,-1],.12,[.55,0,1])
    check(!await pick(ray),'Stale edit')
    pick.dispose()
    let disposed=0
    batch.instanceMatrix.addEventListener('dispose',()=>disposed++)
    for(const m of [batch,clone,...parts]){m.dispose();m.dispose()}
    check(disposed===1,'Instance buffer disposal')
    target.dispose()
    renderer.dispose()
  },process.argv[2])
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  server.close()
}
