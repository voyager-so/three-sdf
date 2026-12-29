// Read transmission before the surface mix, tone mapping and lens effects.
import assert from 'node:assert/strict'
import {create,globals} from 'webgpu'
import {Solid,shaderSource} from '../../dist/index.js'

const glass=new Solid((ctx,p,paint)=>{
  ctx.line(`var d=sdBox(p,vec3f(4.,1.,4.));
  if(t==1.){d=sdEllipsoid(p,vec3f(.22,1.,.22));}
  if(t==2.){d=sdEllipsoid(p,vec3f(.1,1.,.1));}
  if(t==3.){d=abs(sdSphere(p,1.))-.0004;}
  if(t==4.){d=.28*sdBox(p-vec3f(0,8,0),vec3f(10,9,10));}
  if(t==5.){d=max(sdBox(p,vec3f(1.)),dot(p,vec3f(.8660254,.5,0)));}
  if(t==7.){d=max(d,-sdSphere(p-vec3f(.0027,-.9847,0.),.0001));}`)
  return 'vec2f(d,'+ctx.paint(paint)+'.)'
}).material('#ffffff',{transmission:1})
// The white sky encodes outgoing Y as 1-exp(-y). Downward rays see black.
// Red is unattenuated. Green and blue measure distance through the glass.
const env={sky:'#ffffff',horizon:'#000000',ground:'#000000',studio:0,falloff:1}
const code=shaderSource(glass.shader(),env)+`
@group(0) @binding(1) var<storage,read_write> result:array<vec4f>;
@compute @workgroup_size(1) fn probe(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  let n=vec3f(0,-1,0);
  let v=select(n,vec3f(.6,-.8,0.),i==0u||i==3u||i==4u);
  let px=select(.01,.0001,i==4u);
  let spread=select(0.,.5,i==6u);
  result[i]=vec4f(transmit(n,v,n,f32(i),px,vec3f(1.,.5,0.),1.5,spread,.1),1.);
}`
Object.assign(globalThis,globals)
globalThis.navigator??={}
globalThis.navigator.gpu=create([])
let device
try{
  const adapter=await navigator.gpu.requestAdapter()
  device=await adapter.requestDevice()
  device.pushErrorScope('validation')
  const module=device.createShaderModule({code})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'probe'}})
  const cases=8,size=cases*16
  const frame=device.createBuffer({size:112,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
  const out=device.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC})
  const read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[frame,out].map((buffer,binding)=>({binding,resource:{buffer}}))})
  for(const quality of [0,1]){
    device.queue.writeBuffer(frame,12,new Float32Array([quality]))
    const encoder=device.createCommandEncoder()
    const pass=encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0,group)
    pass.dispatchWorkgroups(cases)
    pass.end()
    encoder.copyBufferToBuffer(out,0,read,0,size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    const rgb=new Float32Array(read.getMappedRange()).slice()
    read.unmap()
    const close=(a,b,tolerance=.001)=>assert.ok(Math.abs(a-b)<tolerance,`${a} expected ${b}`)
    const sky=y=>1-Math.exp(-y)
    const inside=Math.sqrt(1-(.6/1.5)**2)
    close(rgb[0],sky(.8)) // parallel faces undo entry refraction
    close(rgb[4],sky(1)) // shallow entry slope, never reverse towards the eye
    close(rgb[8],sky(1))
    if(quality){
      close(rgb[5],sky(1)*Math.exp(-2*.675),.005)
      close(rgb[6],sky(1)*Math.exp(-2*1.35),.002)
    }
    close(rgb[12],sky(inside)) // shell thinner than the entry offset
    close(rgb[16],sky(inside)) // budget expired inside
    if(quality) close(rgb[20],.92*sky(.75)) // internal reflection, then a valid exit
    close(rgb[24],sky(1)) // opposing offset cancels the dispersed direction
    close(rgb[28],sky(1)) // grazing a tiny cavity, the normal faces away from travel
    assert.ok(rgb.every(Number.isFinite))
  }
  assert.equal(await device.popErrorScope(),null)
  console.log('WebGPU glass direction, absorption, reflection and fallback probes passed')
}finally{device?.destroy();delete navigator.gpu}
