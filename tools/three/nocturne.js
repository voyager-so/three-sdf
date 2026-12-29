// Breach after midnight. A slow river crossing under a lunar eclipse.
import * as T from 'three/webgpu'
import {cameraPosition,cameraProjectionMatrix,cameraViewMatrix,positionWorld,sampler,screenUV,uniform,viewportMipTexture,wgslFn} from 'three/tsl'
import {breach} from './breach.js'
import {towers} from './sever.js'

const noise=`
fn rand(k:vec2f)->f32 {
  var p=fract(vec3f(k.xyx)*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
fn mist(p:vec2f)->f32 {
  var q=p;
  var f=0.;
  var w=.53;
  for(var i=0;i<5;i++){
    let k=floor(q);
    let u=smoothstep(vec2f(0.),vec2f(1.),fract(q));
    f+=w*mix(mix(rand(k),rand(k+vec2f(1.,0.)),u.x),
             mix(rand(k+vec2f(0.,1.)),rand(k+1.),u.x),u.y);
    w*=.5;
    q=q*2.1+vec2f(5.8,19.1);
  }
  return f;
}`

const sky=wgslFn(`
fn eclipse(uv:vec2f,t:f32)->vec3f {
  let p=(uv-.5)*vec2f(1.6,1.);
  let q=p-vec2f(.444-.109*t,.232-.055*t);
  let r=length(q)/.086;
  let edge=abs(r-1.);
  let veil=mist(vec2f(p.x*3.2+.09*t,11.*p.y));
  let cloud=mist(p*vec2f(4.,19.)+vec2f(.05*t,veil*1.1));
  let skyLight=exp(-3.2*abs(p.y-.025));
  var color=mix(vec3f(.0007,.002,.009),vec3f(.025,.125,.242),skyLight);
  color+=vec3f(.01,.24,.35)*exp(-2.1*edge);
  color+=step(.998,rand(floor(p*514.)))*.29;
  if(r<1.){
    let normal=vec3f(q/.086,sqrt(max(0.,1.-r*r)));
    let moon=max(0.,dot(normal,normalize(vec3f(-.91,.28,-.42))));
    let rock=mist(normal.xy*7.);
    color=vec3f(.001,.006,.018)+vec3f(.65,.86,1.)*moon*(.3+.8*rock);
  }
  color+=vec3f(.24,.74,1.)*(1.38*exp(-72.*edge)+.21*exp(-9.*edge));
  color*=1.-.79*smoothstep(.31,.66,cloud);
  color+=vec3f(.029,.082,.137)*pow(veil,3.);
  color+=vec3f(.23,.027,.117)*exp(-5.*length(p-vec2f(-.46,.018)))*cloud;
  return color;
}
${noise}`)

const offices=wgslFn(`
fn offices(p:vec3f,base:vec3f,eye:vec3f,origin:vec4f,axis:vec4f,t:f32,apex:vec4f,left:vec4f,right:vec4f,ages:vec3f,rates:vec3f)->vec3f{
  let q=vec2f(p.x+p.z,p.y)*vec2f(11.,12.);
  let k=floor(q);
  let f=fract(q);
  let floorId=rand(vec2f(floor(k.x/5.),k.y));
  let room=rand(k);
  let flag=rand(floor(k/vec2f(5.,6.)));
  let warm=vec3f(1.45,.56,.16);
  let light=mix(vec3f(.34,.66,.85),warm,step(.76,flag));
  let glass=step(.27,f.x)*step(.34,f.y)*step(f.y,.94);
  let lightOn=smoothstep(.58,.96,floorId)*smoothstep(.27,.77,room);
  let pane=glass*(.002+.007*room+lightOn*(.17+.77*f.y));
  var color=light*pane;
  var spine=step(.989,fract(q.y/7.))*step(.47,flag);
  let panel=vec3f(.004,.021,.051)*pow(abs(cos(q.x*.83)),9.);
  let reflection=smoothstep(.3,2.5,p.y)*glass*vec3f(.009,.032,.051)*(.3+.7*room);
  let delta=p-origin.xyz;
  let rim=abs(length(delta-axis.xyz*dot(delta,axis.xyz))-origin.w);
  let pulse=axis.w*axis.w;
  var spill=vec3f(3.1,.58,.081)*pulse*exp(-9.*rim)*(.52+.5*room);
  let air=vec3f(.009,.044,.074)*smoothstep(7.,16.,distance(eye,p));
  var strip=vec3f(.005,.37,.96);
  let tip=p.y>4.||(abs(p.x)>2.&&p.y>2.87);
  if(base.g>.47&&tip){strip=vec3f(9.,.057,.009)*(.71+.28*cos(7.*t+2.*p.x));}
  if(any(ages>=vec3f(0.))){
    let deck=base.g>.47&&p.z>1.;
    let bridge=abs(p.z+.29)<.16&&abs(p.y+.16)<.04;
    let relay=abs(p.x)>1.6&&!deck;
    let age=select(ages.x,select(ages.y,ages.z,p.x>0.),relay);
    if(age>=0.&&((abs(p.z)<1.&&abs(p.x)<3.61)||deck)){
      // A circuit trips floor by floor. Only the standing floors restart.
      let plane=select(apex,select(left,right,p.x>0.),relay);
      let level=dot(plane.xyz,p)-plane.w;
      let mains=1.-smoothstep(.03,.11,age-.09*flag-.06*min(2.,abs(level)));
      let backup=select(0.,smoothstep(.72,.94,age-.07*(p.x+3.6)-.38*flag),level<0.||deck||bridge);
      let amber=vec3f(2.9,.35,.035)*backup;
      let exitLight=glass*smoothstep(.71,.94,room)*step(.47,floorId)*(.09+.66*f.y);
      let unlit=glass*vec3f(.006,.026,.054)*(.4+room)*(.4+floorId);
      color=mix(unlit,color,mains)+amber*exitLight;
      spine*=mains;
      let guide=select(p.y,p.x,deck||bridge);
      strip=strip*mains+amber*step(.22,fract(guide*3.));
      // Keep the arc at the bore rim even when scallops meet sooner.
      let rate=select(rates.x,select(rates.y,rates.z,p.x>0.),relay);
      let fall=3.6*age*age*rate;
      let gap=abs(fall-2.);
      if(gap<1.1&&!deck){
        let arc=(1.-smoothstep(0.,1.1,gap))*exp(-7.*abs(abs(level)-1.));
        let bus=rand(vec2f(k.x,0.));
        spill+=vec3f(.97,2.4,4.)*arc*(.06+1.6*bus*bus*bus)*(.4+room);
      }
      // A moving hot edge stays on the standing section. Actual hits drive
      // the glow, so another bore removes it along with the broken floor.
      let localX=abs(p.x-select(0.,sign(p.x)*2.87,relay));
      if(level<0. && !deck && !bridge && fall>2. && localX < select(1.04,.75,relay)){
        let crush=age-sqrt(2./(3.6*rate));
        let scar=abs(level+1.);
        let front=.16*localX+.07*room;
        let ignition=smoothstep(.0,.26,crush-front);
        let residual=.22+.78*exp(-2.9*max(0.,crush-front-.28));
        let veins=rand(floor(p.xz*vec2f(31.,19.)));
        let plate=exp(-13.*scar)*(.42+.58*veins);
        let pin=pow(room,6.)*exp(-4.*scar);
        let leak=vec3f(5.3,.63,.038)*(plate+1.27*pin)*residual;
        spill+=leak*ignition;
      }
    }
  }
  if(base.g>.47){return strip+spill;}
  if(base.r>.055){return panel+.24*color+spill+.08*spine+air;}
  return color+panel+reflection+vec3f(.125,.58,.95)*spine+air+spill;
}
${noise}`)

const distant=wgslFn(`
fn districtNight(p:vec3f,eye:vec3f)->vec3f {
  let q=vec2f(p.x+p.z,p.y)*vec2f(13.,16.);
  let k=floor(q);
  let f=fract(q);
  let lit=step(.79,rand(k))*step(.41,f.y)*step(.3,f.x);
  let tint=mix(vec3f(.18,.56,1.),vec3f(1.,.34,.092),step(.8,rand(floor(k/8.))));
  let color=vec3f(.001,.005,.018)+tint*lit*.17;
  let depth=smoothstep(7.,42.,length(p-eye));
  return mix(color,vec3f(.013,.068,.144),depth);
}
${noise}`)

// Sample the frame once it contains the beam and flying debris. Fold its
// skyline over the waterline, then scatter the brightest lights in the rain.
const riverY=-1.37,bankZ=2.62
const rain=wgslFn(`
fn monsoon(img:texture_2d<f32>,s:sampler,uv:vec2f,eye:vec3f,point:vec3f,
    view:mat4x4f,proj:mat4x4f,t:f32)->vec3f {
  let ray=normalize(point-eye);
  let water=eye+ray*((${riverY}-eye.y)/min(-.0001,ray.y));
  let shore=smoothstep(2.25,3.15,water.z);
  var coord=uv;
  let river=eye.y> ${riverY}&&ray.y<0.&&water.z>2.25&&ray.z<0.;
  var ripple=0.;
  var coverage=0.;
  if(river){
    let up=reflect(ray,vec3f(0.,1.,0.));
    let city=water+up*((.8-water.z)/min(-.01,up.z));
    let clip=proj*view*vec4f(city,1.);
    let rough=mist(water.xz*vec2f(1.9,37.)+vec2f(.32*t,2.2*t))-.5;
    ripple=mist(water.xz*vec2f(1.6,25.)-vec2f(.16*t,2.1*t))-.5;
    // Oblique or elevated orbits can send the reflected point behind
    // the eye. Let off-screen rays fall back to the dark river.
    if(clip.w>.0001){
      coord=.5+.5*clip.xy/clip.w*vec2f(1.,-1.)+vec2f(.018*rough,.23*ripple);
      let edge=min(coord,1.-coord);
      coverage=smoothstep(0.,.034,min(edge.x,edge.y));
      coord=saturate(coord);
    }
  }
  var color=textureSampleLevel(img,s,coord,0.).rgb;
  let glow=textureSampleLevel(img,s,coord,2.5).rgb;
  let fog=textureSampleLevel(img,s,coord,4.7).rgb*select(1.,coverage,river);
  color+=.34*max(glow-.1,vec3f(0.))+.4*max(fog-.06,vec3f(0.));
  if(river){
    let reflected=coverage*color*vec3f(.51,.49,.54)+vec3f(.004,.021,.034)*(.45+ripple);
    color=mix(textureSampleLevel(img,s,uv,0.).rgb,reflected,shore);
  }
  let p0=(uv-.5)*vec2f(1.6,1.);
  let mistBank=mist(p0*vec2f(5.,29.)+vec2f(.29*t,0.));
  let waterline=abs(water.z-${bankZ});
  let air=exp(-.7*waterline)*smoothstep(.17,.8,mistBank);
  color=mix(color,vec3f(.041,.14,.22),.79*air);
  let streak=vec2f(p0.x+p0.y*.24,p0.y);
  var drops=0.;
  for(var i=0.;i<2.;i+=1.){
    let q=(streak-vec2f(.0,t*(.72+.74*i)))*vec2f(104.,8.)/(1.+.42*i);
    let seed=rand(floor(q));
    let f=fract(q);
    let thin=1.-smoothstep(.004,.104,abs(f.x-.27-.44*fract(16.*seed)));
    drops+=step(.78,seed)*thin*max(0.,.32-abs(f.y-.5));
  }
  color+=vec3f(.072,.121,.159)*drops*(.85+.86*length(fog));
  let shoulder=max(color-.35,vec3f(0.));
  color=min(color,vec3f(.35))+.77*(1.-exp(-shoulder*1.21));
  return color*(1.-.69*smoothstep(.38,1.03,length(p0)));
}
${noise}`)

function stage({camera,clock,sun,ambient,haze}){
  const buffer=viewportMipTexture()
  haze.material.colorNode=rain(buffer,sampler(buffer),screenUV,cameraPosition,positionWorld,cameraViewMatrix,cameraProjectionMatrix,clock)
  haze.material.opacityNode=null
  ambient.intensity=.29
  ambient.color.setHex(0x578ccb)
  sun.color.setHex(0x5a9bcc)
  sun.intensity=1.45
  // A reflection in front of the bank must never accept a drill hit.
  function occludes({origin,direction}){
    if(origin.y<=riverY||direction.y>=0||direction.z>=0)return false
    return origin.z+direction.z*(riverY-origin.y)/direction.y>bankZ
  }
  function frame(t,close,shake){
    haze.scale.y=haze.scale.x/1.6
    haze.position.y=0
    const d=10.84-3.27*close,a=-.49+.174*t
    camera.position.set(d*Math.sin(a),.021+.61*Math.sin(.82*t),d*Math.cos(a))
    const target=new T.Vector3(.18*Math.sin(t*.83)+.4*close+shake*Math.sin(42*t),
      .67+close*.81*Math.exp(-5*(t-3.18)**2)-.27*close,0)
    camera.lookAt(target)
    return target
  }
  return {frame,occludes,dispose(){buffer.dispose()}}
}

// Both the standing and falling floors use their original window coordinates.
function windows(heat,clock){
  const planes=towers.map(()=>uniform(new T.Vector4()))
  const ages=uniform(new T.Vector3(-1,-1,-1))
  const rates=uniform(new T.Vector3())
  function update(splits,now){
    planes.forEach(({value},i)=>{
      const split=splits?.[i]
      ages.value.setComponent(i,split?Math.min(2.4,(now-split.stroke.fallStart)/1000):-1)
      if(!split)return
      // Distance from the cut in bore radii, including on a sloping stroke.
      const {normal:n,offset,radius,impactRadius}=split
      value.set(n.x,n.y,n.z,offset).divideScalar(radius)
      rates.value.setComponent(i,n.y/impactRadius)
    })
  }
  function shade(p,base,eye,daylight){
    const night=offices(p,base,eye,heat[0],heat[1],clock,...planes,ages,rates)
    return base.r.greaterThan(.9).select(daylight,night)
  }
  return {shade,update}
}

// One ordinary gallery swipe from the authored opening camera.
const sampleCut={label:'Cascade',description:'Reset view · Cut 3 towers',
  radius:.77,from:[-.64,.32],to:[.57,-.12]}

export const createNocturne=playhead=>breach('Nocturne',{stage,sky,distant,windows,sampleCut,playhead,trail:1.84})
export default createNocturne()
