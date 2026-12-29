export {extractMesh,type ExtractOptions} from './contour.js'
export {writeBinarySTL} from './stl-writer.js'
import {primitives} from './fields.js'
import type {Solid,Vec3} from './index.js'
import type {DistanceGrid} from './stl.js'

export interface SampleOptions {
  /** Positive local half extent. A tuple crops shorter axes to the same lattice. */
  radius:number|Vec3
  center?:Vec3
  /** Cells on the longest axis, from 8 to 160. Defaults to 64. */
  resolution?:number
  time?:number
  values?:readonly number[]
  /** Checks before dispatch and readback. Already submitted work will finish. */
  signal?:AbortSignal
}

const finite=(n:number)=>Number.isFinite(n)&&Number.isFinite(Math.fround(n))

function kernel(field:string) {
  return primitives+`
struct Lattice { originTime:vec4f, sizeStep:vec4f, controls:vec4f }
@group(0) @binding(0) var<uniform> frame:Lattice;
@group(0) @binding(2) var<storage,read_write> distances:array<f32>;
${field}
@compute @workgroup_size(64)
fn sampleField(@builtin(global_invocation_id) id:vec3u) {
  let n=vec3u(frame.sizeStep.xyz);
  let i=id.x;
  if(i>=n.x*n.y*n.z){return;}
  let cell=vec3u(i%n.x,(i/n.x)%n.y,i/(n.x*n.y));
  let trim=(vec3u(max(n.x,max(n.y,n.z)))-n)/2u;
  let p=frame.originTime.xyz+vec3f(cell+trim)*frame.sizeStep.w;
  distances[i]=map(p,frame.originTime.w).x;
}`
}

/** Take a one-shot snapshot of a live field. This samples geometry only.
 * When using a Scene, pass its final control values after scene.update.
 * Short axes trim whole layers symmetrically. X varies fastest. */
export async function sampleGrid(device:GPUDevice, solid:Solid, {
  radius,center=[0,0,0],resolution=64,time=0,values=[],signal
}:SampleOptions):Promise<DistanceGrid> {
  signal?.throwIfAborted()
  if(!Number.isInteger(resolution)||resolution<8||resolution>160)
    throw RangeError('Expected 8–160 cells')
  const extent=typeof radius==='number'?[radius,radius,radius]:radius
  if(extent?.length!==3||![...extent].every(x=>finite(x)&&x>0&&finite(2*x))||center.length!==3||
      values.length>4||![...center,time,...values].every(finite))
    throw RangeError('Expected finite sample bounds, time and up to four controls')
  const longest=Math.max(...extent)
  const spacing=Math.fround(2*longest/resolution)
  // Keep the full cube's phase even for odd resolutions. A cropped field
  // evaluates the same shader at the same coordinates, just fewer times.
  const axis=(fn:(k:number)=>number):Vec3=>[fn(0),fn(1),fn(2)]
  const base=axis(k=>Math.fround(center[k]-longest))
  const trim=axis(k=>Math.min(Math.floor((resolution-2)/2),
    Math.floor((1-extent[k]/longest)*resolution/2)))
  const size=axis(k=>resolution+1-2*trim[k])
  const origin=axis(k=>base[k]+trim[k]*spacing)
  // Validate every interval. Rounding can collapse an interior pair
  // while leaving both end pairs distinct at a large world offset.
  for(const offset of base){
    let last=offset
    for(let i=1;i<=resolution;i++) {
      const value=Math.fround(offset+Math.fround(spacing*i))
      if(!finite(value)||!(value>last)) throw RangeError('Grid spacing exceeds the available float precision')
      last=value
    }
  }
  if(!device?.limits) throw TypeError('sampleGrid requires an initialized WebGPU GPUDevice')
  const count=size[0]*size[1]*size[2], bytes=count*4
  // Snapshot inputs and mutable edit tables before compilation can yield.
  const uniforms=new Float32Array([...base,time,...size,spacing,0,0,0,0])
  uniforms.set(values,8)
  const {shader,shapeData}=solid.compile()
  if(Math.max(bytes,shapeData?.byteLength??0)>Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize))
    throw RangeError('Sampling exceeds device storage limits')
  const module=device.createShaderModule({label:'three-sdf field samples',code:kernel(shader)})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'sampleField'}})
  signal?.throwIfAborted()
  const buffers:GPUBuffer[]=[]
  function allocate(size:number,usage:number) {
    const buffer=device.createBuffer({size,usage})
    buffers.push(buffer)
    return buffer
  }
  try {
    const params=allocate(uniforms.byteLength,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST)
    const output=allocate(bytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC)
    const read=allocate(bytes,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST)
    device.queue.writeBuffer(params,0,uniforms)
    const entries:GPUBindGroupEntry[]=[{binding:0,resource:{buffer:params}},{binding:2,resource:{buffer:output}}]
    if(shapeData) {
      const buffer=allocate(shapeData.byteLength,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST)
      device.queue.writeBuffer(buffer,0,shapeData)
      entries.push({binding:1,resource:{buffer}})
    }
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries}))
    // 161³ samples still fit in the guaranteed 65,535 workgroups.
    pass.dispatchWorkgroups(Math.ceil(count/64))
    pass.end()
    encoder.copyBufferToBuffer(output,0,read,0,bytes)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    signal?.throwIfAborted()
    const distances=new Float32Array(read.getMappedRange()).slice()
    read.unmap()
    if(!distances.every(Number.isFinite)) throw RangeError('Non-finite distance in sampled field')
    return {size,origin,spacing,distances}
  } finally {
    for(const buffer of buffers) buffer.destroy()
  }
}
