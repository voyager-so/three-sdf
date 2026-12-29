// Compare Meridian's original box to its moving front face. Match the
// adapter's ray, entry point, hit epsilon and outer cube exit. Count field evaluations.
import {create,globals} from 'webgpu'
import {primitives} from '../../dist/fields.js'
import {updateVehicle} from '../../examples/vehicle.js'
import {specimen,scanPose} from '../three/meridian-model.js'

const w=320,h=200
const {solid,setDepth}=specimen()
const {shader,shapeData,tables}=solid.compile()
const code=primitives+`
struct Frame{controls:vec4f, eye:vec3f,t:f32,limit:f32}
@group(0) @binding(0) var<uniform> frame:Frame;
@group(0) @binding(2) var<storage,read_write> counts:array<vec2u>;
`+shader+`
@compute @workgroup_size(8,8) fn check(@builtin(global_invocation_id) id:vec3u) {
 if(id.x>=${w}u || id.y>=${h}u){return;}
 let i=id.x+id.y*${w}u;
 let f=normalize(vec3f(0.,.09,0.)-frame.eye);
 let right=normalize(cross(f,vec3f(0.,1.,0.)));
 let up=cross(right,f);
 let xy=(vec2f(id.xy)+.5-vec2f(${w/2},${h/2}))*${Math.tan(15.8*Math.PI/180)*2/h};
 let ray=normalize(f+right*xy.x-up*xy.y);
 let size=vec3f(2.62,1.42,1.4);
 let delta=vec3f(0.,.48,0.)-frame.eye;
 let a=(delta-size)/ray;
 let b=(delta+vec3f(size.xy,frame.limit))/ray;
 let lo=min(a,b);let hi=max(a,b);
 let start=max(lo.x,max(lo.y,lo.z));
 let end=min(hi.x,min(hi.y,hi.z));
 counts[i]=vec2u(0,0);
 if(end<start){return;}
 var pos=frame.eye+start*ray;
 for(var j=1u;j<=512u;j++){
   let hit=map(pos,frame.t);
   if(hit.x<.00015*2.82){counts[i]=vec2u(j,j);return;}
   pos+=ray*hit.x;
   if(any(abs(pos)>vec3f(2.82*1.0001))){counts[i]=vec2u(j,0);return;}
 }
 counts[i]=vec2u(512,0);
}`

Object.assign(globalThis,globals)
globalThis.navigator??={}
navigator.gpu=create([])
const adapter=await navigator.gpu.requestAdapter()
if(!adapter)throw Error('No WebGPU adapter')
const device=await adapter.requestDevice()
const poses=[
  // Time and scan bias. Synthetic stress views override angle and height.
  [0],[1.38],[1.38,.65],[2.3,.65],[2.92],[2.92,.65],[4.68],[4.68,.65],
  [1.38,.65,1.45,.39],[4.68,.65,1.45,.39],[4.68,.65,-1.45,.39],
  [4.68,.65,2.8,.6],[2.92,.65,1.56,.4]
]
try{
  const module=device.createShaderModule({code})
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'check'}})
  const U=GPUBufferUsage,n=w*h*8
  const buf=(size,usage)=>device.createBuffer({size,usage})
  const frame=buf(48,U.COPY_DST|U.UNIFORM),geo=buf(shapeData.byteLength,U.STORAGE|U.COPY_DST)
  const results=buf(n,U.STORAGE|U.COPY_SRC),read=buf(n,U.COPY_DST|U.MAP_READ)
  const entries=[frame,geo,results].map((buffer,binding)=>({binding,resource:{buffer}}))
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries})
  device.queue.writeBuffer(geo,0,shapeData)
  const stats=[{box:'Original',steps:132},{box:'Moving',steps:240}].map(config=>({
    ...config,samples:0,referenceHits:0,late:0,exhausted:0
  }))
  const baseline=new Uint8Array(w*h)
  let missing=0,added=0,worst=0
  for(const [t,bias=1,theta,elevation] of poses){
    const v=[0,0,0,0]
    updateVehicle(t,v)
    const {z,angle,distance:d,height}=scanPose(t,v[0],bias)
    const a=theta??angle
    const eye=[-d*Math.sin(a),elevation??height,d*Math.cos(a)]
    setDepth(z)
    for(const {offset,source} of tables)device.queue.writeBuffer(geo,offset*4,source.data)
    for(const row of stats){
      const limit=row.box==='Original'?1.4:z+.001
      device.queue.writeBuffer(frame,0,new Float32Array([...v,...eye,t,limit]))
      const cmd=device.createCommandEncoder(),pass=cmd.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,group)
      pass.dispatchWorkgroups(w/8,h/8)
      pass.end()
      cmd.copyBufferToBuffer(results,0,read,0,n)
      device.queue.submit([cmd.finish()])
      await read.mapAsync(GPUMapMode.READ)
      const words=new Uint32Array(read.getMappedRange())
      let lost=0,gained=0
      for(let i=0;i<words.length;i+=2){
        const steps=words[i],hit=words[i+1]
        row.samples+=Math.min(steps,row.steps)
        if(row===stats[0])baseline[i/2]=hit?1:0
        else if(baseline[i/2]&&!hit)lost++
        else if(!baseline[i/2]&&hit)gained++
        if(hit)row.referenceHits++
        if(hit>row.steps)row.late++
        if(!hit&&steps===512)row.exhausted++
      }
      read.unmap()
      missing+=lost
      added+=gained
      worst=Math.max(worst,lost+gained)
    }
  }
  console.table(stats)
  console.log({missing,added,worst})
  // Mask parity is a separate gate. An over-tight proxy could trivially
  // win on sample counts by clipping the object. Allow a few edge pixels
  // for floating-point changes to each ray's starting point.
  if(worst>8)throw Error('Reference coverage changed by more than 8 pixels in a pose')
  if(!stats.every(row=>row.referenceHits>0&&!row.exhausted)||stats[1].late>=stats[0].late||
    stats[1].samples>=stats[0].samples)throw Error('Check the moving proxy against the original')
}finally{
  device.destroy()
  delete navigator.gpu
}
