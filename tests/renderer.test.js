import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRenderer,createSurface,defineScene,movablePlane,sphere} from '../dist/index.js'

globalThis.GPUBufferUsage={UNIFORM:64,COPY_DST:8}
globalThis.GPUTextureUsage={RENDER_ATTACHMENT:16,TEXTURE_BINDING:4}
const device=()=>({
  lost:new Promise(()=>{}),destroyed:0,buffers:0,limits:{maxBufferSize:256<<20,maxStorageBufferBindingSize:128<<20},
  destroy(){this.destroyed++},
  createBuffer(){this.buffers++;return {destroy:()=>this.buffers--}},
})
function target(){
  const context={
    configure({device}){this.device=device},
    unconfigure(){this.device=null}
  }
  return {width:80,height:50,context,getContext(){return context}}
}
function gpu(t,requestDevice){
  Object.defineProperty(navigator,'gpu',{configurable:true,value:{
    getPreferredCanvasFormat:()=> 'rgba8unorm',
    requestAdapter:async()=>({requestDevice})
  }})
  t.after(()=>{delete navigator.gpu})
}

test('late or repeated cleanup cannot unconfigure a replacement on the same canvas',async t=>{
  gpu(t)
  const canvas=target(),shared=device()
  const old=await createRenderer(canvas,shared)
  const latest=await createRenderer(canvas,shared)
  old.dispose()
  assert.equal(canvas.context.device,shared)
  assert.equal(shared.buffers,1)
  old.dispose()
  assert.equal(shared.buffers,1)
  latest.dispose()
  assert.equal(canvas.context.device,null)
  assert.equal(shared.buffers,0)
  assert.equal(shared.destroyed,0)
})

test('late device acquisition releases its device and leaves a newer renderer in place',async t=>{
  const slow=device(),shared=device(),canvas=target()
  const request=Promise.withResolvers()
  gpu(t,()=>request.promise)
  const previous=createRenderer(canvas)
  const active=await createRenderer(canvas,shared)
  request.resolve(slow)
  await assert.rejects(previous,/superseded/i)
  assert.equal(slow.destroyed,1)
  assert.equal(slow.buffers,0)
  assert.equal(canvas.context.device,shared)
  active.dispose()
})

test('configuration errors release owned resources and preserve a borrowed device',async t=>{
  const own=device(),shared=device(),canvas=target()
  gpu(t,()=>own)
  canvas.context.configure=()=>{throw Error('Invalid target')}
  await assert.rejects(createRenderer(canvas),/Invalid target/)
  await assert.rejects(createRenderer(canvas,shared),/Invalid target/)
  assert.equal(own.destroyed,1)
  assert.equal(own.buffers,0)
  assert.equal(shared.destroyed,0)
  assert.equal(shared.buffers,0)
})

test('updates and table getters cannot write through a disposed or superseded draw',async t=>{
  gpu(t)
  const shared={
    ...device(),createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async()=>({getBindGroupLayout(){}}),
    createBindGroup(){},limits:{maxStorageBufferBindingSize:64,maxBufferSize:128},
    createBuffer:({size})=>({getMappedRange:()=>new ArrayBuffer(size),unmap(){},destroy(){}}),
    queue:{writeBuffer(){assert.fail('stale write')}}
  }
  const canvas=target(),owner=await createRenderer(canvas,shared)
  const scene=defineScene({title:'Plane',radius:2,duration:1,solid:movablePlane([0,1,0]).solid,
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:35})})
  const first=await owner.compile({...scene,update(){first.dispose()}})
  assert.throws(()=>first(0),/Draw disposed/)
  let replacement
  const [table]=scene.tables
  const source={version:1,get data(){
    replacement=createRenderer(canvas,shared)
    return table.source.data
  }}
  const second=await owner.compile({...scene,tables:[{...table,source}]})
  assert.throws(()=>second(0),/Renderer superseded/)
  owner.dispose()
  const latest=await replacement
  latest.dispose()
})

test('reject nested draws on one surface and release the guard on failure',async()=>{
  const writes=[],pass={setPipeline(){},setBlendConstant(){},setBindGroup(){},draw(){},end(){}}
  let submissions=0
  const shared={
    ...device(),
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async()=>({getBindGroupLayout(){}}),
    createSampler(){},createBindGroup(){},
    createTexture:({size})=>({width:size[0],height:size[1],createView:()=>({}),destroy(){}}),
    createCommandEncoder:()=>({beginRenderPass:()=>pass,finish(){}}),
    queue:{writeBuffer(buffer,offset,data){writes.push(data[2])},submit(){submissions++}}
  }
  let update,view
  const size={width:160,height:100}
  const surface=createSurface(shared,'rgba8unorm',size,()=>{view?.();return {}})
  const scene=defineScene({title:'Test',radius:2,duration:1,solid:sphere(1),
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:35})})
  const first=await surface.compile({...scene,lens:{},update(){update?.()}})
  const second=await surface.compile(scene)
  update=()=>second(.75)
  assert.throws(()=>first(.5),/already in progress/)
  assert.throws(()=>first.shutter(0,1,2),/already in progress/)
  update=undefined
  view=()=>{view=undefined;first.shutter(0,1,2)}
  assert.throws(()=>second(.25),/already in progress/)
  view=()=>second.dispose()
  assert.throws(()=>second(0),/Draw disposed/)
  assert.deepEqual(writes,[])
  assert.equal(submissions,0)

  // Catching the inner error must leave the caller's frame intact.
  view=undefined
  update=()=>assert.throws(()=>first(.75),/already in progress/)
  assert.equal(first(.125),1)

  // Another surface has independent frame state, even on the same device.
  const other=createSurface(shared,'rgba8unorm',size,()=>({}))
  const third=await other.compile(scene)
  update=()=>third(.5)
  assert.equal(first.shutter(0,1,2),2)
  assert.deepEqual(writes,[.125,.5,.25,.5,.75])
  assert.equal(submissions,5)
  surface.dispose()
  other.dispose()
})

test('cancel an obsolete compile before starting the next GPU stage',async()=>{
  const scene=defineScene({title:'Obsolete',radius:2,duration:1,lens:{},solid:sphere(1),
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:35})})
  for(const step of ['before','info','dispose','field','lens','done']){
    const controller=new AbortController()
    let modules=0,pipelines=0,bindings=0
    const shared={
      ...device(),createSampler(){},
      createShaderModule(){
        modules++
        return {async getCompilationInfo(){
          if(step==='info')controller.abort()
          if(step==='dispose')surface.dispose()
          return {messages:[]}
        }}
      },
      async createRenderPipelineAsync(){
        pipelines++
        if(step==='field'||(step==='lens'&&pipelines===4))controller.abort()
        return {getBindGroupLayout(){}}
      },
      createBindGroup(){bindings++}
    }
    const surface=createSurface(shared,'rgba8unorm',{width:160,height:100},()=>({}))
    if(step==='before')controller.abort()
    const result=surface.compile(scene,{signal:controller.signal})
    if(step==='done'){
      const draw=await result
      controller.abort()
      assert.equal(bindings,1)
      draw.dispose()
    }else{
      if(step==='dispose')await assert.rejects(result,/disposed/)
      else await assert.rejects(result,{name:'AbortError'})
      assert.equal(bindings,0)
    }
    assert.equal(modules,step==='before'?0:step==='lens'||step==='done'?4:1,step)
    assert.equal(pipelines,step==='field'?1:step==='lens'||step==='done'?4:0,step)
    if(step!=='dispose')surface.dispose()
    assert.equal(shared.buffers,0)
  }
})

test('march grid is refreshed before each draw and included in the timed interval',async()=>{
  const passes=[],sizes=[]
  const pipeline={getBindGroupLayout(){}}
  const pass=({timestampWrites})=>({
    setPipeline(){},setBindGroup(){},end(){passes.push(timestampWrites)},
    dispatchWorkgroups(...size){assert.deepEqual(size,[32,16,16])},draw(){}
  })
  const shared={
    ...device(),createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createBuffer({size}){
      sizes.push(size)
      this.buffers++
      return {destroy:()=>this.buffers--}
    },
    createRenderPipelineAsync:async()=>pipeline,createComputePipelineAsync:async()=>pipeline,
    createBindGroup:()=>({}),queue:{writeBuffer(){},submit(){}},
    createCommandEncoder:()=>({beginComputePass:pass,beginRenderPass:pass,finish(){}})
  }
  const surface=createSurface(shared,'rgba8unorm',{width:160,height:100},()=>({}))
  const scene=defineScene({title:'Grid',radius:2,duration:1,marchGrid:.05,solid:sphere(1),
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:35})})
  for(const marchGrid of [0,-1,Infinity,NaN,1e-7,1e13,".05"])
    await assert.rejects(surface.compile({...scene,marchGrid}),/grid spacing/)
  const draw=await surface.compile(scene)
  const querySet={}
  draw(0,{timestampWrites:{querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}})
  draw(.5)
  assert.deepEqual(passes,[{querySet,beginningOfPassWriteIndex:0},{querySet,endOfPassWriteIndex:1},undefined,undefined])
  assert.deepEqual(sizes,[112,2<<20])
  assert.equal(shared.buffers,2)
  draw.dispose()
  assert.equal(shared.buffers,1)
  surface.dispose()
})

test('authored options exclude generated fields',()=>{
  for(const key of ['shader','tables','shapeData'])
    assert.throws(()=>defineScene({solid:sphere(1),[key]:undefined}),/compiled fields/)
})

test('renderer rejects malformed and out-of-range uniforms before upload',async()=>{
  const shared={...device(),createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async()=>({getBindGroupLayout(){}}),createBindGroup(){}}
  const surface=createSurface(shared,'rgba8unorm',{width:80,height:50},()=>assert.fail('view'))
  const pose={eye:[0,0,3],target:[0,0,0],fov:35}
  const scene=defineScene({solid:sphere(1),radius:2,duration:1,camera:()=>pose})
  for(const bad of [{radius:1e40},{radius:1e-60},{lighting:{exposure:1e40}},
    {controls:[{min:0,max:1e40,value:1}]},{environment:{sky:'#000000',horizon:'#000000',stars:NaN}},
    {environment:{sky:'#000000',horizon:'#000000',sun:{direction:[1],radius:.1,color:'#ffffff'}}},
    {volume:{color:'#ffffff',density:1,wind:[1]}},{marchGrid:NaN,traceSteps:true}])
    await assert.rejects(surface.compile({...scene,...bad}),/radius|lighting|controls|float|environment|volume|grid spacing/)
  for(const v of [[1],[1,2,3,4],[NaN,0,0],[1e40,0,0],[1,,2]]){
    await assert.rejects(surface.compile({...scene,background:v}),/background/)
    await assert.rejects(surface.compile({...scene,lighting:{key:v}}),/lighting/)
    for(const key of ['eye','target']){
      const draw=await surface.compile({...scene,camera:()=>({...pose,[key]:v})})
      assert.throws(()=>draw(0),/camera/)
    }
  }
  const draw=await surface.compile(scene)
  for(const options of [{yaw:1e40},{pitch:1e40},{zoom:1e40},{zoom:1e-45},{quality:NaN},
    {values:[1,2,3,4,5]},{values:[1,2,3,4,NaN]},{values:[1e40]},{values:[null]}])
    assert.throws(()=>draw(0,options),RangeError)
  surface.dispose()
})

test('geometry and march grid use separate bindings subject to both device limits',async()=>{
  const shared=device()
  const surface=createSurface(shared,'rgba8unorm',{width:80,height:50},()=>assert.fail('view'))
  const scene=defineScene({solid:sphere(1),radius:2,duration:1})
  for(const key of ['maxBufferSize','maxStorageBufferBindingSize']){
    shared.limits={...device().limits,[key]:128}
    await assert.rejects(surface.compile({...scene,shapeData:new Float32Array(36)}),/geometry buffer/)
    await assert.rejects(surface.compile({...scene,marchGrid:.1}),/grid exceeds/)
    assert.equal(shared.buffers,1)
  }
  surface.dispose()
})

test('empty surfaces reset history without acquiring a view or submitting work',async()=>{
  const pass={setPipeline(){},setBindGroup(){},setBlendConstant(){},draw(){},end(){}}
  let views=0,updates=0,writes=0,submits=0
  const loss=Promise.withResolvers()
  const shared={
    ...device(),lost:loss.promise,
    createShaderModule:()=>({getCompilationInfo:async()=>({messages:[]})}),
    createRenderPipelineAsync:async()=>({getBindGroupLayout(){}}),
    createSampler(){},createBindGroup(){},
    createTexture:({size})=>({width:size[0],height:size[1],createView:()=>({}),destroy(){}}),
    createCommandEncoder:()=>({beginRenderPass:()=>pass,finish(){}}),
    queue:{writeBuffer(){writes++},submit(){submits++}}
  }
  const size={width:80,height:50}
  const surface=createSurface(shared,'rgba8unorm',size,()=>{views++;return {}})
  const scene=defineScene({solid:sphere(1),lens:{},duration:1,radius:2,update(){updates++},
    camera:()=>({eye:[0,0,3],target:[0,0,0],fov:45})})
  const draw=await surface.compile(scene)
  const frame=()=>draw(0,{accumulate:true})
  assert.deepEqual([frame(),frame()],[1,2])
  size.width=0
  assert.equal(frame(),0)
  assert.equal(draw.shutter(0,1,4),0)
  assert.deepEqual([views,updates,writes,submits],[2,2,2,2])
  size.width=80
  assert.equal(frame(),1)
  loss.resolve()
  await shared.lost
  for(const fn of [frame,()=>draw.shutter(0,1,4)])assert.throws(fn,/device lost.*new renderer/i)
  await assert.rejects(surface.compile(scene),/device lost.*new renderer/i)
  assert.deepEqual([views,updates,writes,submits],[3,3,3,3])
  surface.dispose()
})
