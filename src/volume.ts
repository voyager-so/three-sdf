import {f,linear,type Color} from './graph.js'
import type {Vec3} from './index.js'

export interface Volume {
  /** Extinction per world unit, integrated over the visible ray segment. */
  density:number
  color:Color
  anisotropy?:number
  /** Incident radiance along the scene's key direction. */
  light?:Vec3
  noise?:number
  scale?:number
  wind?:Vec3
  shadows?:number
  height?:number
  falloff?:number
}

/** Single scattering, with a closed form for homogeneous unshadowed fog. */
export function volumeCode(volume?:Volume) {
  if(!volume) return ''
  const {color,density,noise=0,scale=1,wind=[0,0,0],anisotropy:g=0,shadows=0,
    height=0,falloff=0,light=[1,1,1]}=volume
  if(!(density>=0 && Math.abs(g)<1 && noise>=0 && noise<=1 && scale>0 &&
    falloff>=0 && shadows>=0 && shadows<=1 && wind.length===3 && light.length===3 && [...wind,...light].every(Number.isFinite)))
    throw RangeError('Invalid volume parameters')
  for(const n of [...wind,...light,height,scale]) f(n)
  const uniform=!noise&&!shadows&&!falloff
  return `
fn integrateMist(c:vec3f,ro:vec3f,rd:vec3f,dist:f32,t:f32,rnd:f32)->vec3f {
  let l=normalize(frame.key.xyz);
  let g=${f(g)};
  let phase=(1.-g*g)/pow(max(.001,1.+g*g-2.*g*dot(l,rd)),1.5);
  let sun=vec3f(${Array.from(light,f)})*phase;
  let tint=vec3f(${linear(color)})*frame.backdrop.w;
  let extinction=${f(density)};
  ${uniform?`
  return mix(tint*(.24+sun),c,exp(-extinction*dist));`:`
  var tau=1.;
  var scatter=vec3f(0.);
  let steps=select(6,16,frame.viewport.w>.5);
  let stride=dist/f32(steps);
  for(var i=0;i<steps;i++){
    let p=ro+rd*(f32(i)+rnd)*stride;
    var sigma=extinction;
    ${falloff?`sigma*=exp(clamp((${f(height)}-p.y)*${f(falloff)},-16.,5.));`:''}
    ${noise?`
    let u=(p-vec3f(${Array.from(wind,f)})*t)*${f(scale)};
    let w=isoNoise(u)+.49*isoNoise(u.yzx*2.15+vec3f(3.,7.,5.));
    sigma*=mix(1.,2.25*smoothstep(-.23,.34,w),${f(noise)});
    `:''}
    var lit=1.;
    ${shadows?`
    if(frame.viewport.w>.5 && sigma>.00001){
      let unit=frame.focus.w*.002;
      var s=unit;
      for(var j=0;j<6;j++){
        let d=map(p+l*s,t).x;
        lit=min(lit,smoothstep(0.,.08,d/s));
        if(lit<.01 || s>frame.focus.w){break;}
        s+=max(unit,d);
      }
      lit=mix(1.,lit,${f(shadows)});
    }`:''}
    let trans=exp(-sigma*stride);
    scatter+=tau*(1.-trans)*(.24+sun*lit);
    tau*=trans;
    if(tau<.002){break;}
  }
  return scatter*tint+tau*c;`}
}
`
}
