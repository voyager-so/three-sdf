import {f,linear,type Color} from './graph.js'

export interface Environment {
  sky:Color
  horizon:Color
  ground?:Color
  /** World direction, angular radius (radians) and linear intensity. */
  sun?: {direction: readonly [number,number,number],radius:number, color:Color}
  stars?:number
  nebula?:Color
  studio?:number
  fog?:number
  falloff?:number
  mountains?:number
  /** A horizontal mirror, including reflected geometry. */
  mirror?:{height:number,reflectance:number,ripple?:number}
}

export function skyCode(options?:Environment) {
  if(!options) return 'fn reflected(r:vec3f,rough:f32)->vec3f {return studio(r,rough);}'
  const {sky,horizon,ground=sky,sun,stars=0,studio=1,nebula,fog=0,falloff=5,mountains=0,mirror}=options
  for(const n of [stars,mountains,fog,mirror?.ripple??0]) f(n)
  if(falloff<0||mountains<0||stars<0||studio<0||fog<0||sun&&(sun.direction.length!==3||!(Math.hypot(...sun.direction.map(Math.fround))>0)||!(sun.radius>0&&sun.radius<1))||
    mirror&&(!(mirror.reflectance>=0&&mirror.reflectance<=1)||(mirror.ripple??0)<0)) throw RangeError('Invalid environment')
  return `
fn atmosphere(d:vec3f,blur:f32)->vec3f {
  let horizon=exp(-abs(d.y)*${f(falloff)});
  var col=mix(select(vec3f(${linear(ground)}),vec3f(${linear(sky)}),d.y>0.),vec3f(${linear(horizon)}),horizon);
  ${nebula?`
  var p=d*2.7;
  var cloud=.0;
  var amplitude=.6;
  for(var i=0;i<6;i++){
    cloud+=isoNoise(p)*amplitude;
    p=p.yzx*2.13+vec3f(16.7,3.4,7.9);
    amplitude*=.53;
  }
  let band=exp(-4.*abs(d.y-.39*d.x+.68*cloud+.07));
  let gas=band*smoothstep(-.17,.34,cloud);
  col+=vec3f(${linear(nebula)})*gas*(1.+gas*3.);
  `:''}
  ${stars?`
  if(blur<.12){
    for(var i=0;i<2;i++) {
      let pos=d*select(112.,216.,i==1);
      let hash=isoHash(floor(pos));
      let q=fract(pos)-.5;
      let glint=exp(-dot(q,q)*select(120.,65.,i==1))*smoothstep(.78,1.,hash);
      col+=mix(vec3f(.35,.58,1.),vec3f(1.,.79,.56),fract(hash*63.))*glint*${f(stars)};
    }
  }`:''}
  ${sun?`
  let sunDir=normalize(vec3f(${Array.from(sun.direction,f)}));
  let size=${f(sun.radius)};
  let sep=length(d-sunDir);
  let soft=.0013+size*blur*2.;
  let disc=1.-smoothstep(size-soft,size+soft,sep);
  col+=vec3f(${linear(sun.color)})*(disc+.18*exp(-2.7*sep/size)+.032*exp(-.67*sep/size));
  `:''}
  ${mountains?`
  if(d.y<${f(mountains*1.6)}) {
    for(var i=0;i<3;i++){
      let level=f32(i);
      var pos=vec3f(d.xz*6.,level*112.+21.5);
      var height=.29;
      var scale=.66;
      for(var j=0;j<8;j++){
        height+=isoNoise(pos)*scale;
        scale*=.52;
        pos=pos*2.09+vec3f(2.4,17.6,3.8);
      }
      let ridge=height*${f(mountains)}*(1.-level*.19);
      let coverage=smoothstep(-.00086,.00086,ridge-d.y);
      let shade=mix(.045,.28,exp(-level*1.87));
      let haze=col*shade*exp(-.8*abs(ridge-d.y));
      col=mix(col,haze+vec3f(.003,.004,.008),coverage);
    }
  }`:''}
  return col;
}
fn reflected(r:vec3f,rough:f32)->vec3f {
  return atmosphere(r,rough)+studio(r,rough)*${f(studio)};
}
`
}

// Trace the refracted ray to the far side of a closed object. Permit a second
// internal segment for total internal reflection. Dispersion samples the sky
// around one central path rather than marching three independent wavelengths.
// A conservative field can stay inside the tolerance band on entry. Only
// refract out after seeing a definite interior and an outward-facing exit.
// Otherwise sample along the last known direction without dispersion.
export const glassCode=`
fn dispersed(ray:vec3f,delta:vec3f)->vec3f {
  let v=ray+delta;
  return normalize(select(ray,v,dot(v,v)>1e-12));
}
fn transmit(p:vec3f,v:vec3f,n:vec3f,t:f32,px:f32,m:vec3f,ior:f32,spread:f32,rough:f32)->vec3f {
  var d=refract(-v,n,1./ior);
  let eps=max(px*.31,.00002);
  var q=p;
  var travel=.0;
  var split=vec3f(0.);
  var weight=1.;
  let maxSteps=select(14,42,frame.viewport.w>.5);
  for(var bounce=0;bounce<2;bounce++){
    q+=d*eps*4.;
    var inside=false;
    var exited=false;
    for(var i=0;i<maxSteps;i++){
      let s=-map(q,t).x;
      if(s<eps && inside){exited=true;break;}
      if(s<=0.){break;}
      inside=s>=eps;
      let step=max(s,eps);
      q+=step*d;
      travel+=step;
    }
    if(!exited){break;}
    let normal=fieldNormal(q,t,eps);
    if(dot(d,normal)<=0.){break;}
    let outDir=refract(d,-normal,ior);
    if(dot(outDir,outDir)>.1){
      d=outDir;
      split=(n-normal)*spread;
      break;
    }
    d=reflect(d,normal);
    weight*=.92;
  }
  let ray=normalize(d);
  var light=reflected(ray,rough);
  if(dot(split,split)>0.){
    light.x=reflected(dispersed(ray,split),rough).x;
    light.z=reflected(dispersed(ray,-split),rough).z;
  }
  let tint=exp(-travel*max(1.-m,vec3f(0.))*1.35);
  return light*tint*weight;
}
`
