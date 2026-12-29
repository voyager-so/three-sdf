import {physicalCode,type Physical} from './physical.js'
import {volumeCode,type Volume} from './volume.js'
import {f,gridState} from './graph.js'
import {skyCode,glassCode,type Environment} from './sky.js'
import {primitives} from './fields.js'

// One full-screen triangle. Clamp primary rays to the analytic scene bound.
// Parameter changes write one small uniform block and never rebuild the pipeline.
export interface RenderOptions {volume?:Volume,physical?:Physical,
  /** Output a primary-ray diagnostic buffer in place of shaded color.
   * R = sample count / 255, G = hit, B = budget exhausted. See docs/bench.md. */
  traceSteps?:boolean
  /** Minimum world-space distance for estimating shading normals. */
  normalRadius?:number
  /** Cell width (1e-6 to 1e12) for a 128 × 64 × 64 grid (2 MiB or 8 MiB with gridUnion) at the origin.
   * Outside it, edge samples still bound skips. Overestimated distances
   * can skip surfaces. Disabled for traceSteps. */
  marchGrid?:number
}
export function hasGridBounds(field:string){return field.startsWith(gridState)}
export function shaderSource(field:string,env?:Environment,hdr=false,options:RenderOptions={}) {
  const inspect=options.traceSteps
  const physical=options.physical
  const radius=options.normalRadius??.000015
  if(!(Math.fround(radius)>0)) throw RangeError('Invalid normal radius')
  const optics=field.includes('fn optics(')
  // Older custom fields have time-independent optical lookups.
  const opticalArgs=field.includes('fn optics(p:vec3f,id:f32,t:f32)')?'p,id,t':'id'
  const trace=field.includes('fn glass(')
  const scatter=optics && (trace || /\bfn\s+scatterParams\s*\(/.test(field))
  const mirror=env?.mirror
  const spacing=options.marchGrid
  if(spacing!==undefined && !(Number.isFinite(spacing)&&spacing>=1e-6&&spacing<=1e12))
    throw RangeError('Invalid march grid spacing')
  const grid=inspect?undefined:spacing
  const cached=grid && hasGridBounds(field)
  if (!/\bfn\s+finish\s*\(/.test(field)) {
    field+='\nfn finish(p:vec3f,id:f32,t:f32)->vec2f{return vec2f(.32,0.);}\n'
  }
  // Large inlined fields can cost more than carrying probe state through
  // the march. Small shaders benefit from regrouping lanes before lighting.
  const fused=grid!==undefined || (!inspect && field.length>=8192 && (!!mirror || field.includes('var<storage')))
  const light=physical?'sampleLight(normalize(frame.key.xyz))':'normalize(frame.key.xyz)'
  return primitives + /* wgsl */ `
struct Frame { viewport: vec4f, eye: vec4f, focus: vec4f, backdrop: vec4f, key: vec4f, controls: vec4f, sampling: vec4f }
@group(0) @binding(0) var<uniform> frame: Frame;
@vertex fn vertex(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i<<1u)&2u),f32(i&2u));
  return vec4f(2.*p-1.,0.,1.);
}
` + field + /* wgsl */ `
${grid?`
@group(0) @binding(2) var<storage,read> isoCells:array<${cached?'vec4f':'f32'}>;
@group(0) @binding(3) var<storage,read_write> isoOutputGrid:array<${cached?'vec4f':'f32'}>;
const isoCell=${f(grid)};
fn isoAddress(c:vec3u)->u32{return (c.z*64u+c.y)*128u+c.x;}
@compute @workgroup_size(4,4,4)
fn isoFill(@builtin(global_invocation_id) c:vec3u){
  let p=(vec3f(c)-vec3f(63.5,31.5,31.5))*isoCell;
  ${cached?`// An enclosing bound may skip a whole union at the center.
  isoBounds=vec3f(-3.4e38);
  let d=map(p,frame.viewport.z).x;
  isoOutputGrid[isoAddress(c)]=vec4f(d,isoBounds);`:'isoOutputGrid[isoAddress(c)]=map(p,frame.viewport.z).x;'}
}
fn isoAdvanceGrid(p:vec3f)->f32{
  let c=vec3u(clamp(floor(p/isoCell)+vec3f(64,32,32),vec3f(0),vec3f(127,63,63)));
  let q=(vec3f(c)-vec3f(63.5,31.5,31.5))*isoCell;
  // A sample excludes a ball. Only advance by the remaining clearance.
  return isoCells[isoAddress(c)]${cached?'.x':''}-length(p-q)-isoCell*.002;
}
`:''}
// An HDR studio with a soft roof, dark flags and long rectangular strip lights.
// The roughness parameter widens each lobe while reducing its peak intensity.
fn card(r:vec3f, center:vec3f, axis:vec3f, bounds:vec2f, blur:f32)->f32 {
  let f=normalize(center);
  let side=normalize(cross(axis,f));
  let uv=abs(vec2f(dot(r,side),dot(r,cross(f,side))))-bounds;
  return (1.-smoothstep(-blur,blur,max(uv.x,uv.y)))*smoothstep(.1,.5,dot(r,f));
}
fn studio(r:vec3f,rough:f32)->vec3f {
  let blur=.011+.37*rough*rough;
  let y=vec3f(0,1,0);
  let x=vec3f(1,0,0);
  let a=card(r,vec3f(-.67,.71,.18),y,vec2f(.36,.60),blur);
  let b=card(r,vec3f(.72,.38,-.63),y,vec2f(.13,.65),blur);
  let c=card(r,vec3f(.47,.22,.88),y,vec2f(.037,.70),blur);
  let d=card(r,vec3f(-.09,-.41,-.94),x,vec2f(.035,.76),blur);
  var col=vec3f(.013,.020,.034)+vec3f(.73,.84,1.)*smoothstep(.22,.99,r.y);
  col+=vec3f(.70,.47,.32)*smoothstep(.36,1.,-r.y);
  col+=vec3f(.20,.30,.55)*exp(-8.*abs(r.y+.20));
  let lights=vec3f(4.7,4.6,4.3)*a+vec3f(3.4,4.5,6.7)*b
             +vec3f(5.,3.9,2.8)*c+vec3f(2.4,2.6,3.)*d;
  return mix(col,vec3f(.46,.49,.57),rough*rough)+lights/(1.+rough*rough*10.);
}
${skyCode(env)}
struct IsoLightingProbe { n:vec3f, ao:f32, vis:f32 }
struct IsoProbeState { g:vec3f, travel:f32, weight:f32, count:i32 }
fn isoOffset(i:i32,e:f32)->vec3f {
  let h=vec2f(e,-e);
  return select(select(h.xyy,h.yyx,i==1),select(h.yxy,h.xxx,i==3),i>=2);
}
fn isoReach(i:i32,px:f32)->f32 {
  return max(frame.focus.w*.013,px*2.)*select(1.,4.,i==5);
}
fn isoProbePoint(i:i32,p:vec3f,e:f32,px:f32,n:vec3f,l:vec3f,s:f32)->vec3f {
  if(i<4){return p+isoOffset(i,e);}
  return select(p+n*isoReach(i,px),p+n*px*1.35+s*l,i>=6);
}
// Four normal probes, then occlusion and optional soft shadows.
fn isoAdvance(i:i32,dist:f32,e:f32,px:f32,l:vec3f,
    state:ptr<function,IsoProbeState>,light:ptr<function,IsoLightingProbe>)->bool {
  if(i<4){
    (*state).g+=isoOffset(i,e)*dist;
    if(i==3){
      let g=(*state).g;
      let n=g*inverseSqrt(max(dot(g,g),1e-22));
      (*light).n=n;
      (*state).count=select(5,select(6,16,dot(n,l)>.02 && frame.key.w>0.),frame.viewport.w>.5);
    }
  }else if(i<6){
    let a=saturate(dist/isoReach(i,px));
    (*light).ao*=select(.35+.65*a,.45+.55*a,i==5);
  }else{
    let s=(*state).travel;
    let weight=min((*state).weight,6.*dist/s);
    (*state).weight=weight;
    if(weight<.02 || s>frame.focus.w*.68 || i==15){
      (*light).vis=mix(1.,smoothstep(0.,1.,weight),frame.key.w);
      return true;
    }
    (*state).travel+=max(dist,px*2.1*.58);
  }
  return i+1==(*state).count;
}
fn isoLightingProbe(p:vec3f,t:f32,e:f32,l:vec3f,px:f32)->IsoLightingProbe {
  var state=IsoProbeState(vec3f(0.),px*2.1,1.,4);
  var light=IsoLightingProbe(vec3f(0.),1.,1.);
  for(var i=0;i<16;i++){
    let q=isoProbePoint(i,p,e,px,light.n,l,state.travel);
    if(isoAdvance(i,map(q,t).x,e,px,l,&state,&light)){break;}
    if(px==0. && i==3){break;}
  }
  return light;
}
fn fieldNormal(p:vec3f,t:f32,e:f32)->vec3f {
  return isoLightingProbe(p,t,e,vec3f(0.),0.).n;
}
${volumeCode(options.volume)}
${trace?glassCode:''}
${physical?physicalCode(physical):''}
fn shadeSurface(p:vec3f,v:vec3f,id:f32,t:f32,px:f32${fused?',light:IsoLightingProbe':''})->vec3f {
  let l=${light};
  ${fused?'':`let light=isoLightingProbe(p,t,max(px*.39,${f(radius)}),l,px);`}
  let n=light.n;
  let m=pigment(p,id,t);
  let props=finish(p,id,t);
  let nv=saturate(dot(n,v));
  let nl=saturate(dot(l,n));
  let refl=reflect(-v,n);
  let rough=clamp(props.x,.055,1.);
  let ao=light.ao;
  let vis=light.vis;
  let sky=mix(vec3f(.125,.087,.079),vec3f(.36,.46,.69),.5+.5*n.y);
  var f0=mix(vec3f(.04),m.rgb,m.w);
  ${optics?`
  let film=optics(${opticalArgs});
  ${scatter?`let extra=${trace?'glass':'scatterParams'}(${opticalArgs});`:''}
  let wavelength=vec3f(650.,510.,450.);
  let cosAngle=sqrt(.48+.52*nv*nv);
  let iridescent=.5+.5*cos((TAU*2.72*film.y*cosAngle)/wavelength+vec3f(.1,.4,.6));
  f0=mix(f0,vec3f(.018)+.92*iridescent*iridescent,film.x);
  `:''}
  let fres=mix(f0,vec3f(1.-.60*rough),pow(1.-nv,5.));
  ${physical?`
  let direct=nl*vis*vec3f(4.8,4.45,4.08);
  let spec=ggx(n,l,v,nv,nl,rough,f0)*direct+fres*reflected(refl,rough)*ao;
  let fill=sky*ao${physical.indirect?'+bounceLight(p,n,t,px)':''};
  let diffuse=m.rgb*(1.-m.w)*(1.-fres)*(fill+direct/3.14159265);
  var result=diffuse+spec+m.rgb*props.y;
  `:`
  let edge=pow(saturate(dot(n,normalize(vec3f(.72,.44,-.69)))),4.);
  let direct=vis*nl*vec3f(1.55,1.44,1.28);
  let diffuse=m.rgb*(sky+direct+.46*edge*vec3f(.5,.76,1.))*(1.-m.w);
  let highlight=pow(saturate(dot(refl,l)),2./max(.002,rough*rough*rough));
  let spec=fres*(reflected(refl,rough)+vis*highlight*2.6);
  var result=diffuse*ao+spec*ao*mix(.48,1.,vis)+m.rgb*props.y;
  `}
  ${scatter?`
  if(extra.y>0.){
    let width=frame.focus.w*.12;
    let thin=exp(min(0.,map(p-l*width,t).x)*3./width);
    let back=pow(saturate(dot(v,-l)),3.);
    result+=m.rgb*extra.y*(.23+.8*back)*thin*(1.-nl)*2.5;
  }
  ${trace?`
  if(film.z>0.){
    let through=transmit(p,v,n,t,px,m.rgb,film.w,extra.x,rough);
    result=mix(result,(1.-fres)*through+spec+m.rgb*props.y,film.z);
  }`:''}`:''}
  return result*frame.backdrop.w;
}
fn tone(x:vec3f)->vec3f {
  return pow(saturate((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14)),vec3f(1./2.2));
}
@fragment fn fragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
  let res=frame.viewport.xy;
  let t=frame.viewport.z;
  let uv=(pos.xy+frame.sampling.xy-.5*res)/res.y*vec2f(1.,-1.);
  var ro=frame.eye.xyz;
  let f=normalize(frame.focus.xyz-ro);
  let right=normalize(cross(f,vec3f(0.,1.,0.)));
  var rd=normalize(f+frame.eye.w*(uv.x*right+uv.y*cross(right,f)));
  ${physical?.aperture?`
  if(frame.sampling.z>0.){
    let focal=ro+rd*(distance(frame.focus.xyz,ro)/dot(f,rd));
    ro+=around(f,disk(fract(frame.sampling.wx+vec2f(.35,.13))))*${f(physical.aperture)};
    rd=normalize(focal-ro);
  }`:''}
  ${options.volume?`let mistSample=fract(frame.sampling.w+52.982*fract(dot(pos.xy,vec2f(.06711,.00584))));`:''}
  ${mirror?`
  let eyeRay=rd;
  let eyeOrigin=ro;
  var plane=-1.;
  var bounce=false;
  if(rd.y<-.00001 && ro.y>${f(mirror.height)}) {
    plane=(${f(mirror.height)}-ro.y)/rd.y;
  }
  `:''}
  let radius=frame.focus.w;
  var hit=vec4f(0.);
  var footprint=0.;
  var found=false;
  ${fused?`var probe=IsoLightingProbe(vec3f(0.),1.,1.);
  var state=IsoProbeState(vec3f(0.),0.,1.,4);
  let l=${light};`:''}
  var s=0.;
  let steps=${inspect?'255':'select(76,144,frame.viewport.w>.5)'};
  ${mirror&&!inspect?'for(var ray=0;ray<2;ray++){':''}
  let b=dot(ro,rd);
  let delta=b*b-dot(ro,ro)+radius*radius;
  let root=sqrt(max(0.,delta));
  s=max(0.,-b-root);
  var end=-b+root;
  ${mirror?'if(plane>0.&&!bounce){end=min(end,plane);}':''}
  var i=0;
  for(;i<steps && s<=end && delta>=0.;i++){
    ${fused?`var p=ro+rd*s;
    let e=max(footprint*.39,${f(radius)});
    if(found){p=isoProbePoint(i,hit.xyz,e,footprint,probe.n,l,state.travel);}
    ${grid?`if(!found){
      for(var j=0;j<12;j++){
        let step=isoAdvanceGrid(p);
        if(step<isoCell*.24){break;}
        s+=step;
        p=ro+rd*s;
      }
      if(s>end){break;}
    }`:''}
    ${cached?`let cell=clamp(floor(p/isoCell)+vec3f(64,32,32),vec3f(0),vec3f(127,63,63));
    let center=(cell-vec3f(63.5,31.5,31.5))*isoCell;
    isoReachCell=length(p-center)+isoCell*.002;
    isoBounds=isoCells[isoAddress(vec3u(cell))].yzw;`:''}
    let sample=map(p,t);
    ${cached?'isoReachCell=0.;':''}
    if(found){
      if(isoAdvance(i,sample.x,e,footprint,l,&state,&probe)){break;}
      continue;
    }`:`let p=ro+rd*s;
    let sample=map(p,t);`}
    let px=max(.000012,frame.eye.w*s/res.y);
    if(sample.x<px*.19){
      ${inspect?'return vec4f(f32(i+1)/255.,1.,0.,1.);':`hit=vec4f(p,sample.y);
      footprint=px;
      found=true;
      ${fused?`state.travel=px*2.1;
      // Restart the counter so a last-step hit still gets every probe.
      i= -1;
      continue;`:'break;'}`}
    }
    s+=sample.x;
  }
  ${inspect?'return vec4f(f32(i)/255.,0.,select(0.,1.,i==steps && s<=end),1.);':`
  ${mirror?`
  if(found||plane<0.||bounce){break;}
  ro+=rd*plane;
  rd.y=-rd.y;
  ${mirror.ripple?`
  let waves=vec3f(ro.xz*vec2f(3.,15.)+vec2f(0.,.68*cos(t*TAU/6.)),.72*sin(t*TAU/6.));
  let ripple=vec2f(isoNoise(waves),isoNoise(waves.yzx));
  rd=normalize(rd+vec3f(ripple.x,ripple.y,0.)*${f(mirror.ripple)});
  `:''}
  bounce=true;
  }
  `:''}
  var c:vec3f;
  if(found){
    c=shadeSurface(hit.xyz,-rd,hit.w,t,footprint${fused?',probe':''});
    ${env?.fog?`c=mix(atmosphere(rd,.2),c,exp(-${f(env.fog)}*s));`:''}
  }else{
    ${env?'c=atmosphere(rd,0.)*frame.backdrop.w;':'c=frame.backdrop.rgb*(.28+1.43*exp(-2.8*dot(uv-vec2f(-.09,.14),uv-vec2f(-.09,.14))));'}
  }
  ${options.volume?'c=integrateMist(c,ro,rd,select(radius,s,found),t,mistSample);':''}
  ${mirror?`
  if(bounce){c=mix(atmosphere(vec3f(0.,-1.,0.),.3),c,${f(mirror.reflectance)});
    ${options.volume?'c=integrateMist(c,eyeOrigin,eyeRay,plane,t,mistSample);':''}
  }`:''}
  ${hdr?`return vec4f(clamp(c,vec3f(0.),vec3f(256.)),1.);`:`
  let dither=(fract(52.982*fract(dot(pos.xy,vec2f(.06711,.00584))))-.5)/255.;
  return vec4f(tone(max(vec3f(0),c))+dither,1.);`}
  `}
}
`
}
