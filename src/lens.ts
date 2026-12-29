import {f} from './graph.js'

export interface Lens {
  bloom?:number
  threshold?:number
  vignette?:number
  fringe?:number
  grain?:number
}

// All filtering happens in linear HDR. Only the last pass encodes display RGB.
const quad=`
@group(0) @binding(0) var samp:sampler;
@group(0) @binding(1) var tex:texture_2d<f32>;
struct Vertex { @builtin(position) pos:vec4f, @location(0) uv:vec2f }
@vertex fn vertex(@builtin(vertex_index) i:u32)->Vertex {
  let p=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Vertex(vec4f(p*2.-1.,0.,1.),vec2f(p.x,1.-p.y));
}
fn tap(t:texture_2d<f32>,p:vec2f)->vec3f {return textureSampleLevel(t,samp,p,0.).rgb;}
fn tent(t:texture_2d<f32>,uv:vec2f,r:f32)->vec3f {
  let step=vec2f(r)/vec2f(textureDimensions(t));
  let neg=step*vec2f(1.,-1.);
  return .25*(tap(t,uv+step)+tap(t,uv-step)+tap(t,uv+neg)+tap(t,uv-neg));
}
`

export async function createLens(device:GPUDevice,format:GPUTextureFormat,opts:Lens) {
  const {bloom=.25,threshold=.8,fringe=.001,vignette=.22,grain=.004}=opts
  for(const x of [bloom,threshold,fringe,vignette,grain]) if(!Number.isFinite(x)||x<0) throw RangeError('Invalid lens')
  const hdr='rgba16float'
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'})
  const make=(code:string,target:GPUTextureFormat=hdr)=>{
    const module=device.createShaderModule({code:quad+code})
    return device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vertex'},
      fragment:{module,entryPoint:'fragment',targets:[{format:target}]}})
  }
  const [bright,blur,final]=await Promise.all([
    make(`@fragment fn fragment(v:Vertex)->@location(0) vec4f {
      let c=tent(tex,v.uv,.5);
      let light=max(max(c.x,c.y),c.z);
      return vec4f(c*(max(light-${f(threshold)},0.)/(light+.1)),1.);
    }`),
    make(`@fragment fn fragment(v:Vertex)->@location(0) vec4f {
      return vec4f(.4*tap(tex,v.uv)+.6*tent(tex,v.uv,1.45),1.);
    }`),
    make(`
    @group(0) @binding(2) var small:texture_2d<f32>;
    @group(0) @binding(3) var medium:texture_2d<f32>;
    @group(0) @binding(4) var wide:texture_2d<f32>;
    @group(0) @binding(5) var halo:texture_2d<f32>;
    @fragment fn fragment(v:Vertex)->@location(0) vec4f {
      let uv=v.uv;
      let d=2.*uv-1.;
      let r=dot(d,d);
      let off=${f(fringe)}*d*r;
      var c=vec3f(tap(tex,uv+off).r,tap(tex,uv).g,tap(tex,uv-off).b);
      c+=${f(bloom)}*(.22*tent(small,uv,.8)+.26*tent(medium,uv,.86)+
        .26*tent(wide,uv,.88)+.26*tent(halo,uv,1.));
      c=max(c,vec3f(0.))*exp(-${f(vignette)}*r);
      let film=pow(saturate((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14)),vec3f(1./2.2));
      let grain=fract(52.982*fract(dot(v.pos.xy,vec2f(.06711,.00584))))-.5;
      return vec4f(film+grain*${f(grain)},1.);
    }`,format)
  ])
  let textures:GPUTexture[]=[],views:GPUTextureView[]=[],groups:GPUBindGroup[]=[]
  const passes=[bright,blur,blur,blur,final]
  function dispose(){for(const tex of textures) tex.destroy(); textures=[];views=[];groups=[]}
  function begin(width:number,height:number) {
    if(textures[0]?.width!==width||textures[0]?.height!==height) {
      dispose()
      textures=passes.map((_,i)=>device.createTexture({
        size:[Math.max(1,width>>i),Math.max(1,height>>i)],format:hdr,
        usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING
      }))
      views=textures.map(t=>t.createView())
      groups=passes.map((pass,i)=>device.createBindGroup({
        layout:pass.getBindGroupLayout(0),
        entries:[sampler,...(i===4?views:[views[i]])].map((resource,binding)=>({resource,binding}))
      }))
    }
    return views[0]
  }
  function resolve(enc:GPUCommandEncoder,output:GPUTextureView,timestamp?:GPURenderPassTimestampWrites){
    passes.forEach((pipeline,i)=>{
      const pass=enc.beginRenderPass({
        colorAttachments:[{view:views[i+1]??output,loadOp:'clear',storeOp:'store'}],
        timestampWrites:i===4 && timestamp?.endOfPassWriteIndex!==undefined
          ?{querySet:timestamp.querySet,endOfPassWriteIndex:timestamp.endOfPassWriteIndex}:undefined
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0,groups[i])
      pass.draw(3)
      pass.end()
    })
  }
  return {begin,resolve,dispose}
}
