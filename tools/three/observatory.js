// Observatory • All textures are generated once from a seed.
import * as T from 'three/webgpu'
import {cameraPosition,normalWorld,positionWorld,texture,wgslFn} from 'three/tsl'
import {sphere,box,cylinder,torus,spin,wave} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'

import { hybrid } from './hybrid.js'

export default hybrid('Observatory','Core size', ()=>{
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(37,1.6,.08,180)
  const {PI,sin,cos,sqrt,exp}=Math, tau=2*PI
  let seed=397712
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const v=(...xyz)=>new T.Vector3(...xyz)
  function mesh(parent,geometry,material){
    const object=new T.Mesh(geometry,material)
    parent.add(object)
    return object
  }
  function image(w,h){
    const c=document.createElement('canvas')
    c.width=w; c.height=h
    return c.getContext('2d')
  }

  // Tileable multi-octave noise shared between the nebula and planet.
  const noise=new Float32Array(256*256).map(rand)
  function hash(x,y){return noise[(x&255)|((y&255)<<8)]}
  function sample(x,y){
    const i=Math.floor(x),j=Math.floor(y)
    let u=x-i,w=y-j
    u=u*u*(3-2*u);w=w*w*(3-2*w)
    return ((1-u)*hash(i,j)+u*hash(i+1,j))*(1-w)+((1-u)*hash(i,j+1)+u*hash(i+1,j+1))*w
  }
  function fbm(x,y){
    let sum=0,amp=.5
    for(let i=0;i<8;i++){
      sum+=amp*sample(x,y); amp*=.555
      x=x*2+12.32; y=y*2+49.21
    }
    return sum
  }
  function space(){
    const w=2048,h=1024
    const ctx=image(w,h)
    const pixels=ctx.createImageData(w,h)
    const clouds=image(w,h)
    const map=clouds.createImageData(w,h)
    for(let i=0;i<w*h;i++){
      const x=(i%w)/h,y=Math.floor(i/w)/h
      const n=fbm(x*9,y*9)
      const f=fbm(x*32+n,y*32+n)
      map.data[i*4]=Math.max(0,(f-.27)*463)
      map.data[i*4+1]=n*265
      map.data[i*4+3]=255
      const a=y-.91+.34*x+.32*(n-.5)
      const dust=Math.pow(n,3)*Math.exp(-a*a*12)
      pixels.data[i*4]=4+dust*(54+70*f)
      pixels.data[i*4+1]=7+dust*(102+90*f)
      pixels.data[i*4+2]=14+dust*(155+100*f)
      pixels.data[i*4+3]=255
    }
    clouds.putImageData(map,0,0)
    ctx.putImageData(pixels,0,0)
    for(let i=0;i<10500;i++){
      const x=rand()*w,y=rand()*h,r=rand()**7
      ctx.fillStyle=rand()>.25?'#b0dcff':'#ffe4cc'
      ctx.globalAlpha=.2+.8*r
      ctx.fillRect(x,y,.65+1.7*r,.65+1.7*r)
      if(r>.95){
        ctx.globalAlpha=.17
        ctx.fillRect(x-4,y+1,11,.7)
        ctx.fillRect(x+1,y-4,.7,11)
      }
    }
    const sky=new T.CanvasTexture(ctx.canvas)
    sky.colorSpace=T.SRGBColorSpace
    mesh(scene,new T.PlaneGeometry(174,87),new T.MeshBasicMaterial({map:sky,toneMapped:false})).position.z=-80
    return new T.CanvasTexture(clouds.canvas)
  }
  const weather=space()
  const atmosphere=wgslFn(`
  fn atmosphere(n:vec3f,p:vec3f,eye:vec3f,cloud:vec4f)->vec3f{
    let v=normalize(eye-p);
    let sun=normalize(vec3f(.02,.49,-1.));
    let day=max(0.,dot(n,sun)+.095);
    let r=max(dot(n,v),0.);
    let rim=exp(-r*13.);
    let f=cloud.r;
    let sea=vec3f(.003,.008,.021)*(.17+f*f*.72);
    let cloudCover=smoothstep(.36,.99,f)*(.15+cloud.g*.85);
    let strata=mix(vec3f(.005,.044,.088),vec3f(.42,.64,.81),cloudCover);
    return sea+strata*day*1.7+vec3f(.04,.3,.72)*exp(-r*5.)*(.27+day)
         +vec3f(.17,.9,1.7)*rim*(.1+day*2.);
  }`)
  const planetMaterial=new T.MeshBasicNodeMaterial()
  planetMaterial.colorNode=atmosphere(normalWorld,positionWorld,cameraPosition,texture(weather))
  const planet=mesh(scene,new T.SphereGeometry(19,192,128),planetMaterial)
  planet.position.set(-20,-10,-35)
  const haze=wgslFn(`
  fn halo(n:vec3f,p:vec3f,eye:vec3f)->vec3f{
    let rim=abs(dot(n,normalize(eye-p)));
    return vec3f(.06,.43,.98)*pow(rim*4.2,5.)*.32;
  }`)
  const hazeMaterial=new T.MeshBasicNodeMaterial({side:T.BackSide,blending:T.AdditiveBlending,transparent:true,depthWrite:false})
  hazeMaterial.colorNode=haze(normalWorld,positionWorld,cameraPosition)
  mesh(planet,new T.SphereGeometry(19.61,192,128),hazeMaterial)

  // Diffraction and plasma halos are transparent world-space sprites.
  function glowMap(k){
    const ctx=image(256,256)
    const grad=ctx.createRadialGradient(128,128,0,128,128,128)
    for(let i=0;i<=50;i++){
      const d=i/50
      grad.addColorStop(d,'rgba(255,255,255,'+(exp(-k*d)*(1-d))+')')
    }
    ctx.fillStyle=grad;ctx.fillRect(0,0,256,256)
    return new T.CanvasTexture(ctx.canvas)
  }
  const glow=glowMap(4), flare=glowMap(12)
  function radiance(parent,position,color,w,h=w,opacity=1,map=glow){
    const sprite=new T.Sprite(new T.SpriteMaterial({map,color,opacity,blending:T.AdditiveBlending,depthWrite:false,transparent:true,toneMapped:false}))
    sprite.scale.set(w,h,1)
    sprite.position.copy(position)
    parent.add(sprite)
    return sprite
  }
  const sun=new T.Group()
  scene.add(sun)
  const axis=planet.position.clone().sub(v(0,0,10))
  const d=axis.length()
  axis.normalize()
  const east=axis.clone().cross(v(0,1,0)).normalize()
  const north=east.clone().cross(axis)
  const tilt=.315
  const horizon=east.multiplyScalar(sin(tilt)).addScaledVector(north,cos(tilt))
  sun.position.copy(planet.position).addScaledVector(axis,-19*19/d).addScaledVector(horizon,19*sqrt(1-(19/d)**2)).addScaledVector(axis,-.9)
  radiance(sun,v(),0xff8136,32,32,1.1)
  radiance(sun,v(),0xffbf66,16,16,2.4)
  radiance(sun,v(),0xfff8c2,10,10,5,flare)
  radiance(sun,v(),0xffae62,42,.32,1.85)
  radiance(sun,v(),0xffdfa7,27,.11,2.4)

  // Three axes of independently articulated clockwork.
  const rig=new T.Group()
  scene.add(rig)
  rig.position.x=1
  const key=new T.DirectionalLight(0xffc994,5.4)
  key.position.set(-4,4,-1)
  const rim=new T.DirectionalLight(0x62e7ff,4.2)
  rim.position.set(4,1,-3)
  const fill=new T.DirectionalLight(0xb5c8fb,1.06)
  fill.position.set(-1,2,5)
  scene.add(key,rim,fill,new T.HemisphereLight(0xaacfef,0x353144,.77))

  // A slotted, hollow SDF shell. The whole moving cavity is evaluated in a
  // single draw, including the glowing toroidal coils visible through its cuts.
  const shell=sphere(1.08).shell(.102).material('#8696a3',.75,.21)
  const gate=box(.91,.28,1.82,.11).translate(.95,0,0).radial(11,'z').material('#ac6736',.83,.23)
  const seam=box(3,3,.06,.022).material('#251820',.62,.32)
  const port=cylinder(.35,2.6).rotateX(PI/2).material('#e5a854',.74,.24)
  const trim=torus(.456,.055).rotateX(PI/2).translate(0,0,1.021).material('#f3ad52',.71,.28)
  const ribs=box(.096,.039,.135,.012).translate(.64,0,.909).radial(32,'z').material('#31291f',.64,.28)
  const mantle=shell.subtract(gate,.025).subtract(seam,.019).subtract(port,.011)
    .union(trim).union(ribs).rotateZ(spin(6)).rotateX(wave(-.71,.98,6))
  const coil=torus(.82,.047).material('#ff8533',.2,.24,2.6)
  const flux=coil.union(coil.rotateX(1.24)).rotateZ(spin(3))
  const heart=sphere(.47).material('#8effff',0,.25,3.5)
  const rotor=createSDFMesh(mantle.union(flux).union(heart),{radius:1.17,steps:64})
  rig.add(rotor)
  radiance(rig,v(0,0,.62),0x16ddff,4.4,4.4,.66)
  radiance(rig,v(0,0,1.23),0x007cff,4.8,4.8,.34)
  radiance(rig,v(0,0,1.23),0x32cbff,5.2,.048,.72)

  const metal=(color,metalness=.6,roughness=.29)=>new T.MeshStandardMaterial({color,roughness,metalness})
  const nickel=metal(0x758394),gold=metal(0xec9941,.72),ceramic=metal(0x817b6b,.52),graphite=metal(0x1c2534,.54)
  const amber=new T.MeshBasicMaterial({color:0xffb246,toneMapped:false})
  const ice=new T.MeshBasicMaterial({color:0x8effff,toneMapped:false})
  function hoop(parent,r,tube,mat,z=0){
    mesh(parent,new T.TorusGeometry(r,tube,8,160),mat).position.z=z
  }
  const plate=new T.BoxGeometry()
  function segments(parent,r,z,n,w,h,d,mat,{gap=0,offset=0,rough=0}={}){
    const m=new T.InstancedMesh(plate,mat,n)
    const tmp=new T.Object3D()
    for(let i=0;i<n;i++){
      const angle=tau*(i+offset)/n
      const radius=r+rough*(rand()-.5)
      tmp.position.set(cos(angle)*radius,sin(angle)*radius,z)
      tmp.rotation.z=angle
      tmp.scale.set(w,h,d)
      if(gap&&i%gap===0) tmp.scale.setScalar(0)
      tmp.updateMatrix()
      m.setMatrixAt(i,tmp.matrix)
    }
    parent.add(m)
  }
  function gimbal(r,n,accent){
    const group=new T.Group()
    rig.add(group)
    const len=tau*r/n
    hoop(group,r,.068,graphite)
    hoop(group,r-.081,.021,gold,.032)
    hoop(group,r-.12,.011,accent,-.045)
    hoop(group,r+.096,.028,nickel,-.044)
    segments(group,r,.02,n,.163,len*.86,.18,nickel,{gap:6})
    segments(group,r,.12,n,.12,len*.77,.038,ceramic,{gap:3})
    segments(group,r+.014,.147,n*3,.054,len*.125,.021,graphite,{gap:3})
    segments(group,r+.026,.107,n,.09,len*.55,.042,accent)
    segments(group,r+.045,0,n/6,.34,.22,.34,gold)
    segments(group,r+.04,.186,n/6,.25,.13,.061,graphite)
    segments(group,r+.04,.225,n/6,.15,.054,.022,accent)
    segments(group,r+.099,0,n*2,.12,len*.19,.13,graphite,{rough:.054})
    for(let i=0;i<n/6;i++){
      const a=tau*i*6/n
      const p=v((r+.04)*cos(a),(r+.04)*sin(a),.246)
      radiance(group,p,accent===ice?0x3aceff:0xff962c,.69,.69,.57)
    }
    return group
  }
  const outer=gimbal(2.37,60,amber)
  const inner=gimbal(1.64,36,ice)
  const dial=new T.Group()
  rig.add(dial)
  hoop(dial,1.34,.035,gold)
  hoop(dial,1.415,.014,ice)
  segments(dial,1.35,0,96,.133,.031,.104,nickel,{gap:4})
  segments(dial,1.35,0,24,.16,.047,.123,amber)

  // Distant orbital elevator track. Its curve passes behind the gyroscope.
  const arc=new T.Group()
  arc.position.set(9,7.95,-6)
  arc.rotation.set(.36,-.29,-.44)
  scene.add(arc)
  for(const j of [-1,1]){
    hoop(arc,14+j*.38,.072,nickel)
    hoop(arc,14+j*.26,.025,gold)
    hoop(arc,14+j*.47,.014,amber)
  }
  segments(arc,14,0,230,.78,.31,.23,graphite)
  segments(arc,14,.18,230,.57,.25,.15,nickel,{gap:5})
  segments(arc,14,.28,230,.27,.074,.064,ice,{gap:5})
  segments(arc,14,.3,46,1.22,.43,.56,graphite)
  segments(arc,14,.64,46,.69,.29,.19,ceramic)
  segments(arc,14,.79,46,.58,.09,.206,amber)
  const dust=new T.Group()
  rig.add(dust)
  const flecks=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial(),2100)
  const matrix=new T.Matrix4()
  for(let i=0;i<flecks.count;i++){
    const r=2.6+rand()**2*7,a=rand()*tau
    const size=.003+.014*rand()**5
    matrix.makeScale(size,size,size*1.7).setPosition(r*cos(a),r*sin(a),(rand()-.5)*3.2)
    flecks.setMatrixAt(i,matrix)
    flecks.setColorAt(i,new T.Color(rand()>.55?0xffb85e:0xacddff).multiplyScalar(.25+rand()**3))
  }
  dust.add(flecks)

  const focus=new T.Vector3(.13,0,0)
  function animate(t,size){
    const a=t*tau/6
    camera.position.set(.76*sin(a),.58*cos(a),9.45+.92*cos(a))
    camera.lookAt(focus)
    rotor.setTime(t)
    rotor.rotation.y=.42*sin(a)
    outer.rotation.set(.51+.38*sin(a),.44+.31*cos(a),a,'YXZ')
    inner.rotation.set(-.56,-.79+.72*sin(a),-a,'YXZ')
    dial.rotation.set(.35,a,.31)
    dust.rotation.set(.62,.23,a)
    arc.rotation.z=-.44+a/46
    rotor.scale.setScalar(size)
    return focus
  }
  return {scene,camera,animate,toneMapping:T.ACESFilmicToneMapping,toneMappingExposure:1.1,dispose(){weather.dispose()}}
})
