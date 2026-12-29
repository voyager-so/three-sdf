import {primitives} from './fields.js'
import {createTableSync} from './uploads.js'
import type {Solid,Vec3} from './index.js'

export interface Ray {origin:Vec3,direction:Vec3}
export interface RayHit {
  point:Vec3
  distance:number
  normal:Vec3
  /** Index into the field's compiled material palette. */
  material:number
}
export interface RaycasterOptions {
  /** Half extent of a local, origin-centered cube enclosing the solid. */
  radius:number
  steps?:number
}
export interface RayState {time?:number,values?:readonly number[]}

const limit=1024, groupSize=32
// Header and each in-place ray/result record occupy two vec4s apiece.
const stride=8, bytes=stride*4
const finite=(x:number)=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))

const vector=(v:Vec3)=>v?.length===3&&finite(v[0])&&finite(v[1])&&finite(v[2])

// Intersect slabs before dispatch. Test parallel rays directly to avoid 0/0.
function entry(origin:Vec3,ray:Vec3,radius:number) {
  let near=0,far=Infinity
  for(let i=0;i<3;i++){
    if(ray[i]===0){
      if(Math.abs(origin[i])>radius) return null
      continue
    }
    const a=(-radius-origin[i])/ray[i],b=(radius-origin[i])/ray[i]
    near=Math.max(near,Math.min(a,b))
    far=Math.min(far,Math.max(a,b))
    if(near>far) return null
  }
  return near
}

function pack(rays:readonly Ray[],radius:number,{time=0,values=[]}:RayState={}){
  if(!Array.isArray(rays)||rays.length>limit) throw RangeError('Expected up to 1024 rays')
  if(!finite(time)||!values||values.length>4||![...values].every(finite))
    throw RangeError('Expected finite time and up to four controls')
  const data=new Float32Array(stride*(rays.length+1))
  data.set(values)
  data[4]=time
  data[5]=radius
  // Keep the entry distance in double precision and compact surviving
  // rays in order. Negative entries restore CPU misses on readback.
  const near=new Float64Array(rays.length)
  const ray:[number,number,number]=[0,0,0]
  let count=0
  for(let i=0;i<rays.length;i++){
    const item=rays[i]
    if(!vector(item?.origin)||!vector(item?.direction)) throw RangeError('Expected finite ray coordinates')
    const {origin,direction}=item
    const length=Math.hypot(direction[0],direction[1],direction[2])
    if(!length) throw RangeError('Expected a nonzero direction')
    for(let k=0;k<3;k++) ray[k]=direction[k]/length
    near[i]=entry(origin,ray,radius)??-1
    if(near[i]<0) continue
    // A huge origin can cancel the slab entry down to an interior
    // point. Preserve at least the surface tolerance at the entry scale.
    if(near[i]*Number.EPSILON>radius*.00015)
      throw RangeError('Ray origin too far for local hit precision')
    const start=(++count)*stride
    for(let k=0;k<3;k++) data[start+k]=origin[k]+near[i]*ray[k]
    data.set(ray,start+4)
  }
  data[6]=count
  return {data,near,count}
}

// Match the proxy renderer's hit tolerance. Use paired differences for picks
// so a change in slope across a thin surface doesn't tilt the normal.
function kernel(field:string,steps:number) {
  return primitives+`
struct Frame {
  controls:vec4f, time:f32, radius:f32, count:f32,
  rays:array<array<vec4f,2>>
}
@group(0) @binding(0) var<storage,read_write> frame:Frame;
${field}
@compute @workgroup_size(${groupSize}) fn pick(@builtin(global_invocation_id) id:vec3u){
  let index=id.x;
  if(index>=u32(frame.count)){return;}
  let radius=frame.radius;
  let time=frame.time;
  var p=frame.rays[index][0].xyz;
  let direction=frame.rays[index][1].xyz;
  var travel=0.;
  frame.rays[index][1].w=-1.;
  for(var i=0;i<${steps};i++){
    let sample=map(p,time);
    if(sample.x<radius*.00015){
      let h=radius*.00045;
      let e=vec2f(1.,0.);
      let axes=array<vec3f,6>(e.xyy,-e.xyy,e.yxy,-e.yxy,e.yyx,-e.yyx);
      var g=vec3f(0.);
      for(var j=0;j<6;j++){
        let axis=axes[j];
        g+=axis*map(p+h*axis,time).x;
      }
      var normal=vec3f(0.);
      if(dot(g,g)>0.){ normal=normalize(g); }
      frame.rays[index][0]=vec4f(p,sample.y);
      frame.rays[index][1]=vec4f(normal,travel);
      return;
    }
    p+=direction*sample.x;
    travel+=sample.x;
    if(any(abs(p)>vec3f(radius*1.0001))){break;}
  }
}`
}

/** Compile once, cast in solid-local coordinates from outside the surface.
 * Call dispose() to release this query's buffers. Device ownership stays with the caller. */
export async function createRaycaster(device:GPUDevice,solid:Solid,{radius,steps=96}:RaycasterOptions) {
  if(!finite(radius)||!(Math.fround(radius*.00015)>0)||!finite(radius*2))
    throw RangeError('Expected a positive local half extent')
  if(!Number.isInteger(steps)||steps<1||steps>1024) throw RangeError('Expected 1–1024 steps')
  const {shader,shapeData,tables}=solid.compile()
  if(shapeData&&shapeData.byteLength>Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize))
    throw RangeError('Geometry exceeds storage binding limit')
  const module=device.createShaderModule({label:'three-sdf ray query',code:kernel(shader,steps)})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'pick'}})
  const sync=createTableSync(tables,shapeData?.length??0)
  let storage:GPUBuffer|undefined
  if(shapeData){
    storage=device.createBuffer({size:shapeData.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST})
    device.queue.writeBuffer(storage,0,shapeData)
  }
  function allocate(capacity:number){
    const buffer=device.createBuffer({size:(capacity+1)*bytes,
      usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC})
    const entries:GPUBindGroupEntry[]=[{binding:0,resource:{buffer}}]
    if(storage) entries.push({binding:1,resource:{buffer:storage}})
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
    return {buffer,group}
  }
  let slots:ReturnType<typeof allocate>|undefined
  let disposed=false
  /** Query up to 1,024 rays at the same pose. Preserve input order and misses. */
  const batch=async (rays:readonly Ray[],state?:RayState):Promise<(RayHit|null)[]>=>{
    if(disposed) throw Error('Raycaster disposed')
    const {data,near,count}=pack(rays,radius,state)
    const hits=Array<RayHit|null>(rays.length).fill(null)
    if(!count) return hits
    // A scalar picker needs only 64 bytes. Grow once on the first batch.
    if(!slots||slots.buffer.size<(count+1)*bytes){
      const previous=slots
      slots=allocate(count===1?1:limit)
      previous?.buffer.destroy()
    }
    const {buffer,group}=slots
    sync((offset,rows)=>device.queue.writeBuffer(storage!,offset*4,rows.buffer,rows.byteOffset,rows.byteLength))
    device.queue.writeBuffer(buffer,0,data,0,(count+1)*stride)
    // The queue serializes writes and submissions. Only the staging buffer
    // is unique to each pending readback, so callers may overlap picks.
    const size=count*bytes
    const read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
    try {
      const encoder=device.createCommandEncoder()
      const pass=encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,group)
      pass.dispatchWorkgroups(Math.ceil(count/groupSize))
      pass.end()
      encoder.copyBufferToBuffer(buffer,bytes,read,0,size)
      device.queue.submit([encoder.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const out=new Float32Array(read.getMappedRange())
      for(let i=0,j=0;i<hits.length;i++){
        if(near[i]<0) continue
        const travel=out[j+7]
        if(travel>=0) hits[i]={
          point:[out[j],out[j+1],out[j+2]],material:out[j+3],
          normal:[out[j+4],out[j+5],out[j+6]],distance:near[i]+travel
        }
        j+=stride
      }
      return hits
    } finally {read.destroy()}
  }
  const cast=async (origin:Vec3,direction:Vec3,state?:RayState)=>(await batch([{origin,direction}],state))[0]
  cast.batch=batch
  cast.dispose=()=>{
    if(disposed) return
    disposed=true
    storage?.destroy()
    slots?.buffer.destroy()
  }
  return cast
}
