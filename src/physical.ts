import {f} from './graph.js'

/** Direct GGX shading. The additional rays and thin lens require accumulation. */
export interface Physical {
  /** Diffuse bounce multiplier, 0 disables the second field march. */
  indirect?:number
  /** Directional light half-angle in radians. */
  angularRadius?:number
  /** Aperture radius in scene units. Focus tracks the camera target. */
  aperture?:number
}

export function physicalCode({indirect=0,angularRadius=0,aperture=0}:Physical){
  if(!(indirect>=0&&indirect<=1&&angularRadius>=0&&angularRadius<Math.PI/2&&aperture>=0))
    throw RangeError('Invalid physical lighting')
  f(aperture)
  return `
fn disk(q:vec2f)->vec2f {
  let angle=TAU*q.y;
  return sqrt(q.x)*vec2f(cos(angle),sin(angle));
}
fn around(w:vec3f,d:vec2f)->vec3f {
  let axis=select(vec3f(0,1,0),vec3f(1,0,0),abs(w.y)>.99);
  let x=normalize(cross(w,axis));
  return x*d.x+cross(w,x)*d.y;
}
fn sampleLight(l:vec3f)->vec3f {
  ${angularRadius?`if(frame.sampling.z>0.){
    let d=disk(fract(frame.sampling.yw+vec2f(.61,.17)));
    return normalize(l+around(l,d)*${f(Math.tan(angularRadius))});
  }`:''}
  return l;
}
// Trowbridge-Reitz distribution and height-correlated Smith masking.
fn ggx(n:vec3f,l:vec3f,v:vec3f,nv:f32,nl:f32,rough:f32,f0:vec3f)->vec3f {
  let h=(l+v)*inverseSqrt(max(1e-8,dot(l+v,l+v)));
  let nh=saturate(dot(n,h));
  let a2=max(.00001,rough*rough*rough*rough);
  let b=nh*nh*(a2-1.)+1.;
  let d=a2/(3.14159265*b*b);
  let lv=nl*sqrt(nv*nv*(1.-a2)+a2);
  let ll=nv*sqrt(nl*nl*(1.-a2)+a2);
  let fr=mix(f0,vec3f(1.),pow(1.-saturate(dot(v,h)),5.));
  return fr*(.5*d/max(.0001,lv+ll));
}
${indirect?`
fn bounceLight(p:vec3f,n:vec3f,t:f32,px:f32)->vec3f {
  if(frame.sampling.z==0.){return vec3f(0.);}
  let base=vec2f(isoHash(p*113.),isoHash(p.zxy*79.));
  let d=disk(fract(frame.sampling.xy+base));
  let r=around(n,d)+n*sqrt(max(0.,1.-dot(d,d)));
  let start=p+n*px*1.5;
  var travel=px;
  for(var j=0;j<24;j++){
    let q=start+r*travel;
    let h=map(q,t);
    if(h.x<px*.3){
      let paint=pigment(q,h.y,t);
      let diffuse=saturate(dot(fieldNormal(q,t,px*.5),normalize(frame.key.xyz)));
      return ${f(indirect)}*paint.rgb*(finish(q,h.y,t).y+diffuse*(1.-paint.a));
    }
    travel+=h.x;
    if(travel>frame.focus.w){break;}
  }
  return vec3f(0.);
}`:''}
`
}
