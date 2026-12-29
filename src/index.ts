import { createTableSync } from './uploads.js'
import {createLens,type Lens} from './lens.js'
import type {Environment} from './sky.js'
export type {Lens,Environment}
import type { Solid, TableBinding } from './graph.js'
import {hasGridBounds,shaderSource,type RenderOptions} from './shader.js'
export {shaderSource}
export type Vec3 = readonly [number,number,number]
export type {Volume} from './volume.js'
export type {Physical} from './physical.js'
interface SceneSettings extends RenderOptions {
  title:string
  duration:number
  radius:number
  background?:Vec3
  environment?:Environment
  lens?:Lens
  /** Linear exposure multiplier, world-space key direction and soft shadow strength. */
  lighting?:{exposure?:number, key?:Vec3, shadows?:number}
  controls?:readonly Control[]
  camera(t:number):{eye:Vec3,target:Vec3,fov:number}
  /** Applied once before the renderer checks for changed data. */
  update?(seconds:number,values:number[]):void
}
export interface SceneOptions extends SceneSettings {
  solid:Solid
  shader?:never
  shapeData?:never
  tables?:never
}
/** Compiled field or a custom WGSL scene accepted by renderer.compile. */
export interface Scene extends SceneSettings {
  shader:string
  shapeData?:Float32Array
  tables?:readonly TableBinding[]
}
export interface DefinedScene extends Scene {
  solid:Solid
  tables:readonly TableBinding[]
}
export interface Control {label:string,min:number,max:number,value:number}
/** Compile a solid into a reusable scene. The player and offscreen renderer share it. */
export function defineScene({solid,...options}:SceneOptions):DefinedScene {
  if('shader' in options||'shapeData' in options||'tables' in options)
    throw TypeError('Pass authored options to defineScene without compiled fields')
  return {...options,solid,...solid.compile()}
}

const finite=(x:number)=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))

const vector=(v:Vec3)=>v?.length===3&&finite(v[0])&&finite(v[1])&&finite(v[2])

function halton(index:number,base:number){
  let n=0, weight=1/base
  while(index>0){
    n+=(index%base)*weight
    index=Math.floor(index/base)
    weight/=base
  }
  return n
}
export interface View {
  /** Average successive identical views in linear HDR. Requires a lens. */
  accumulate?:boolean
  /** Override up to four numeric inputs without regenerating the shader. */
  values?:readonly number[]
  yaw?:number
  pitch?:number
  zoom?:number
  quality?:0|1
  timestampWrites?:GPURenderPassTimestampWrites
}

// A component can remount before an earlier device request or cleanup
// finishes. Keep only counters here, never the device or compiled scene.
const mounts=new WeakMap<GPUCanvasContext,{requested:number,active:number}>()
export async function createRenderer(canvas:HTMLCanvasElement, sharedDevice?:GPUDevice) {
  const context=canvas.getContext('webgpu')
  if(!context) throw Error('This canvas cannot create a WebGPU context. Use HTTPS or localhost.')
  const state=mounts.get(context)??{requested:0,active:0}
  mounts.set(context,state)
  const id=++state.requested
  const device=sharedDevice ?? await (await navigator.gpu?.requestAdapter({powerPreference:'high-performance'}))?.requestDevice()
  if(!device) throw Error('WebGPU unavailable. Open this page over HTTPS or localhost in a WebGPU browser.')
  let core:ReturnType<typeof createSurface>|undefined
  try {
    if(id!==state.requested) throw Error('Renderer superseded')
    const format=navigator.gpu.getPreferredCanvasFormat()
    core=surface(device,format,canvas,()=>context.getCurrentTexture().createView(),()=>{
      if(state.active!==id) throw Error('Renderer superseded')
    })
    context.configure({device,format,alphaMode:'opaque'})
    state.active=id
  } catch(error) {
    core?.dispose()
    if(!sharedDevice) device.destroy()
    throw error
  }
  return {...core,dispose(){
    if(!core)return
    core.dispose()
    core=undefined
    if(state.active===id){state.active=0;context.unconfigure()}
    if(!sharedDevice) device.destroy()
  }}
}

/** Use the same pipeline on an application-owned surface (for example a GPUTexture). */
export function createSurface(device:GPUDevice,format:GPUTextureFormat,canvas:{width:number,height:number},view:()=>GPUTextureView) {
  return surface(device,format,canvas,view)
}

// One loss listener per borrowed device, independent of surface lifetimes.
const devices=new WeakMap<GPUDevice,{lost:boolean}>()
function watch(device:GPUDevice){
  const existing=devices.get(device)
  if(existing)return existing
  const state={lost:false}
  devices.set(device,state)
  device.lost.then(()=>{state.lost=true})
  return state
}

function surface(device:GPUDevice,format:GPUTextureFormat,canvas:{width:number,height:number},view:()=>GPUTextureView,check?:()=>void) {
  const state=watch(device)
  function active(){
    if(state.lost) throw Error('WebGPU device lost. Create a new renderer with a new device.')
    check?.()
  }
  const buffer=device.createBuffer({size:112,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const data=new Float32Array(28)
  // Compiled draws share the frame array and uniform buffer on this surface.
  let closed=false,drawing=false
  function beginDraw() {
    if(drawing) throw Error('Draw already in progress on this surface')
    drawing=true
  }
  const releases=new Set<()=>void>()
  /** Stop before the next pipeline or allocation if this scene is abandoned. */
  async function compile(scene:Scene,{signal}:{signal?:AbortSignal}={}) {
    function pending(){
      signal?.throwIfAborted()
      if(closed) throw Error('Renderer disposed')
      active()
    }
    pending()
    const {radius,background=[.019,.029,.052],shapeData,tables=[]}=scene
    if(!(finite(radius)&&Math.fround(radius)>0)) throw Error('Provide a positive bounding radius')
    if(!(scene.duration>0 && Number.isFinite(scene.duration))) throw RangeError('Expected a positive duration')
    if(!vector(background)) throw RangeError('Invalid background')
    const {exposure=1,key=[-.63,.84,.52],shadows=.84}=scene.lighting??{}
    if(!vector(key)||!Math.hypot(...key.map(Math.fround))||!finite(exposure)||!finite(shadows) ||
        exposure<0 || shadows<0 || shadows>1) throw RangeError('Invalid lighting')
    const lighting=new Float32Array([...background,exposure,...key,shadows])
    const controls=scene.controls??[]
    if(controls.length>4 || controls.some(({min,max,value})=>
      ![min,max,value].every(finite)||min>=max||value<min||value>max)) throw RangeError('Invalid scene controls')
    const optics=scene.traceSteps?undefined:scene.lens
    const gridBytes=scene.marchGrid!==undefined&&!scene.traceSteps?128*64*64*(hasGridBounds(scene.shader)?16:4):0
    const size=shapeData?.byteLength??0
    if(size||gridBytes){
      const limit=Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize)
      if(size%16||size>limit) throw RangeError('Invalid geometry buffer size or storage limit exceeded')
      if(gridBytes>limit) throw RangeError('March grid exceeds device storage limit')
    }
    const module=device.createShaderModule({label:scene.title,code:shaderSource(scene.shader,scene.environment,!!optics,scene)})
    const errors=(await module.getCompilationInfo()).messages.filter(m=>m.type==='error')
    pending()
    if(errors.length) throw Error(errors.map(e=>e.lineNum+':'+e.linePos+' '+e.message).join('\n'))
    const pipeline=await device.createRenderPipelineAsync({
      layout:'auto',vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'fragment',targets:[optics?
        {format:'rgba16float',blend:{color:{srcFactor:'constant',dstFactor:'one-minus-constant'},alpha:{}}}
        :{format}]}
    })
    pending()
    let fill:GPUComputePipeline|undefined
    if(gridBytes){
      fill=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'isoFill'}})
      pending()
    }
    const lens=optics?await createLens(device,format,optics):undefined
    if(lens)pending()
    const entries:GPUBindGroupEntry[]=[{binding:0,resource:{buffer}}]
    const sync=createTableSync(tables,shapeData?.length??0)
    let storage:GPUBuffer|undefined
    if(shapeData?.length){
      storage=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,mappedAtCreation:true})
      new Float32Array(storage.getMappedRange()).set(shapeData)
      storage.unmap()
      entries.push({binding:1,resource:{buffer:storage}})
    }
    const grid=fill&&device.createBuffer({size:gridBytes,usage:GPUBufferUsage.STORAGE})
    const gridGroup=fill&&grid&&device.createBindGroup({
      layout:fill.getBindGroupLayout(0),entries:[...entries,{binding:3,resource:{buffer:grid}}]
    })
    if(grid)entries.push({binding:2,resource:{buffer:grid}})
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
    const previous=new Float32Array(24)
    let samples=0
    function assertActive() {
      if(!releases.has(draw.dispose)) throw Error('Draw disposed')
      active()
    }
    function render(seconds:number,{accumulate=false,yaw=0,pitch=0,zoom=1,quality=1,timestampWrites,values=[]}:View={},index=0,count=0):number {
      assertActive()
      if(accumulate&&!lens) throw Error('Accumulation requires scene.lens')
      const {width,height}=canvas
      if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<0||height<0)
        throw RangeError('Invalid surface size')
      if(!width||!height){
        samples=0
        return 0
      }
      if(quality!==0&&quality!==1) throw RangeError('Invalid quality')
      if(!values||values.length>4) throw RangeError('Expected up to four controls')
      if(!finite(seconds)||!finite(zoom)||zoom<=0) throw RangeError('Invalid time or zoom')
      const {eye,target,fov}=scene.camera(seconds)
      if(!vector(eye)||!vector(target)) throw RangeError('Invalid camera coordinates')
      const x=eye[0]-target[0],y=eye[1]-target[1],z=eye[2]-target[2]
      const distance=Math.hypot(x,y,z)
      if(![distance,fov,yaw,pitch].every(finite)||!distance||fov<=0||fov>=180)
        throw RangeError('Invalid camera or orbit angles')
      const theta=Math.atan2(x,z)+yaw
      const phi=Math.max(-1.5707,Math.min(1.5707,Math.atan2(y,Math.hypot(x,z))+pitch))
      const r=distance*Math.cos(phi)
      data.set([width,height,seconds,quality,
        target[0]+r*Math.sin(theta),target[1]+distance*Math.sin(phi),target[2]+r*Math.cos(theta),
        2*Math.tan(fov*Math.PI/360)/zoom,...target,radius])
      data.set(lighting,12)
      if(!Number.isFinite(data[4])||!Number.isFinite(data[5])||!Number.isFinite(data[6])||
         !Number.isFinite(data[7])||data[7]<=0||(data[4]===data[8]&&data[5]===data[9]&&data[6]===data[10]))
        throw RangeError('Camera exceeds float32 precision')
      for(let i=0;i<4;i++){
        const ctrl=controls[i]
        const v=i<values.length?values[i]:ctrl?.value??0
        if(!finite(v)) throw RangeError('Expected a finite control')
        data[20+i]=ctrl?Math.min(ctrl.max,Math.max(ctrl.min,v)):v
        if(!Number.isFinite(data[20+i])) throw RangeError('Invalid control bounds')
      }
      if(scene.update) {
        const slots=Array.from(data.subarray(20,24))
        scene.update(seconds,slots)
        if(slots.length!==4||![0,1,2,3].every(i=>finite(slots[i]))) throw RangeError('Expected four finite slots')
        data.set(slots,20)
      }
      // Camera, update and table callbacks may dispose or replace this draw.
      if(tables.length) assertActive()
      if(sync((offset,rows)=>{
        assertActive()
        if(!storage) throw RangeError('Missing geometry buffer')
        device.queue.writeBuffer(storage,offset*4,rows.buffer,rows.byteOffset,rows.byteLength)
      })) samples=0
      assertActive()
      if(!accumulate || !previous.every((x,i)=>x===data[i])) samples=0
      const n=index||samples+1
      if(accumulate||index){
        if(accumulate) previous.set(data.subarray(0,24))
        data.set([halton(n,2)-.5,halton(n,3)-.5,n,halton(n,5)],24)
      } else data.fill(0,24)
      // Only the last shutter sample presents. A host view callback may
      // release this draw before we upload the frame or encode its passes.
      let output:GPUTextureView|undefined
      if(index===count){
        output=view()
        assertActive()
      }
      device.queue.writeBuffer(buffer,0,data)
      const enc=device.createCommandEncoder()
      const start=timestampWrites?.beginningOfPassWriteIndex
      const end=timestampWrites?.endOfPassWriteIndex
      const first=timestampWrites&&index<=1&&start!==undefined?
        {querySet:timestampWrites.querySet,beginningOfPassWriteIndex:start}:undefined
      if(fill&&gridGroup){
        const compute=enc.beginComputePass({timestampWrites:first})
        compute.setPipeline(fill)
        compute.setBindGroup(0,gridGroup)
        compute.dispatchWorkgroups(32,16,16)
        compute.end()
      }
      const pass=enc.beginRenderPass({
        timestampWrites:fill?
          (!lens&&timestampWrites&&end!==undefined?{querySet:timestampWrites.querySet,endOfPassWriteIndex:end}:undefined)
          :lens?first:timestampWrites,
        colorAttachments:[{view:lens?.begin(width,height)??output!,
        loadOp:n>1?'load':'clear',clearValue:[0,0,0,1],storeOp:'store'}]})
      if(lens) pass.setBlendConstant([1/n,1/n,1/n,1])
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,group)
      pass.draw(3)
      pass.end()
      if(output)lens?.resolve(enc,output,timestampWrites)
      device.queue.submit([enc.finish()])
      samples=accumulate?n:0
      return n
    }
    const draw=(seconds:number,options?:View)=>{
      beginDraw()
      try { return render(seconds,options) }
      finally { drawing=false }
    }
    /** Average stratified time samples in linear light. Times are in seconds. */
    draw.shutter=(open:number,close:number,count:number,options:Omit<View,'accumulate'>={})=>{
      assertActive()
      if(!lens) throw Error('Shutter requires scene.lens')
      if(!finite(open)||!finite(close)||close<open||
          !Number.isInteger(count)||count<2||count>64) throw RangeError('Expected ordered shutter times and 2–64 samples')
      beginDraw()
      try {
        const settings={...options,accumulate:false}
        for(let i=1;i<=count;i++) if(!render(open+(close-open)*((i-.5)/count),settings,i,count))return 0
        return count
      } finally { drawing=false }
    }
    draw.dispose=()=>{lens?.dispose();storage?.destroy();grid?.destroy();releases.delete(draw.dispose)}
    releases.add(draw.dispose)
    return draw
  }
  return {device,compile,dispose(){closed=true;for(const release of releases)release();buffer.destroy()}}
}
export {Solid, morph, box, capsule, cone, cylinder, ellipsoid, halfSpace, movablePlane, sphere, torus, union, groupedUnion, wave, spin, keyframes, input, add, mul} from './graph.js'
export type {Parameter, Color, Axis, Finish} from './graph.js'
export {prism,logRepeat,sweepRing,type LogRepeatOptions} from './radial.js'
export {extrude,revolve,sphereCloud,capsuleCloud,tube,type SphereSample,type CapsuleSample} from './shapes.js'
export {measureFrames} from './budget.js'
export {editable,type EditOptions} from './carve.js'
export {mirror,lattice,vault,gyroid,fractalDisplace,type FractalDisplaceOptions} from './patterns.js'
