// Negative inside. All extents are half extents. Cylinders and tori are Y-up.
export const primitives = /* wgsl */ `
const PI = 3.14159265359;
const TAU = 6.28318530718;
fn rot(p:vec2f, a:f32)->vec2f {
  let c=cos(a); let s=sin(a);
  return vec2f(c*p.x-s*p.y, s*p.x+c*p.y);
}
fn polar(p:vec2f,count:f32)->vec2f {
  let sector=TAU/count;
  return rot(p,-sector*round(atan2(p.y,p.x+1e-12)/sector));
}
fn sdSphere(p:vec3f,r:f32)->f32 {return length(p)-r;}
// Inside the box, scale each axis onto the sphere of smallest radius.
// Outside each face, continue that coordinate at unit slope. Both pieces
// meet at b and are 1-Lipschitz, including through offsets and blends.
fn sdEllipsoid(p:vec3f,r:vec3f)->f32 {
  let b=min(r.x,min(r.y,r.z));
  let q=abs(p);
  let d=length(max(q*(b/r),q-(r-b)))-b;
  // Raise the shortest radius to the middle one to enclose the shape.
  // Its bound keeps rays moving across the broad face of a thin disk.
  let m=max(min(r.x,r.y),min(max(r.x,r.y),r.z));
  let wide=max(r,vec3f(m));
  return max(d,length(max(q*(m/wide),q-(wide-m)))-m);
}
fn sdBox(p:vec3f,b:vec3f)->f32 {
  let q=abs(p)-b;
  return length(max(q,vec3f(0)))+min(0.,max(q.x,max(q.y,q.z)));
}
fn sdRoundBox(p:vec3f,b:vec3f,r:f32)->f32 {return sdBox(p,b-r)-r;}
fn sdCylinder(p:vec3f,r:f32,h:f32)->f32 {
  let d=abs(vec2f(length(p.xz),p.y))-vec2f(r,h);
  return min(max(d.x,d.y),0.)+length(max(d,vec2f(0)));
}
fn sdCone(p:vec3f,r:f32,h:f32)->f32 {
  // Maximum of the normalized side and base half-space distances.
  // Conservative at the rim and tip, exact on both faces.
  let side=dot(vec2f(length(p.xz),p.y-h),normalize(vec2f(2.*h,r)));
  return max(side,-p.y-h);
}
fn sdTorus(p:vec3f,major:f32,minor:f32)->f32 {
  return length(vec2f(length(p.xz)-major,p.y))-minor;
}
fn sdCapsule(p:vec3f,a:vec3f,b:vec3f,r:f32)->f32 {
  let v=b-a;
  let d=dot(v,v);
  // A zero-length stroke is a sphere. A fixed epsilon here would shorten
  // small nonzero segments and could cause rays to skip the end cap.
  return length(p-a-v*saturate(dot(p-a,v)/select(1.,d,d>0.)))-r;
}
fn smin(a:f32,b:f32,k:f32)->f32 {
  let h=max(0.,k-abs(a-b)); return min(a,b)-h*h*.25/max(k,1e-10);
}
fn nearer(a:vec2f,b:vec2f)->vec2f {return select(b,a,a.x<b.x);}
fn isoHash(p:vec3f)->f32 {
  var q=fract(p*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
fn isoNoise(p:vec3f)->f32 {
  let a=floor(p);
  let f=fract(p);
  let b=f*f*(3.-2.*f);
  let d=vec2f(1.,0.);
  let l=mix(mix(isoHash(a),isoHash(a+d.xyy),b.x),mix(isoHash(a+d.yxy),isoHash(a+d.xxy),b.x),b.y);
  let h=mix(mix(isoHash(a+d.yyx),isoHash(a+d.xyx),b.x),mix(isoHash(a+d.yxx),isoHash(a+d.xxx),b.x),b.y);
  return mix(l,h,b.z)-.5;
}
`
