// Faultline • a six-second structural failure in the Breach district.
import * as T from 'three/webgpu'
import {cameraPosition,cameraProjectionMatrix,cameraViewMatrix,positionLocal,positionWorld,sampler,screenUV,smoothstep,uniform,uv,viewportMipTexture,wgslFn} from 'three/tsl'
import {box,halfSpace,input,lattice,mirror,union} from '../../dist/index.js'
import {createRaycaster} from '../../dist/raycast.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {district,glare,skyline} from './breach.js'
import {effects} from './faultline-fx.js'
import {hybrid} from './hybrid.js'

const {sin,cos,atan,exp,PI,min,max}=Math
const v=(...a)=>new T.Vector3(...a)
const sat=t=>min(1,max(0,t))
const ease=(a,b,t)=>.5-.5*cos(PI*sat((t-a)/(b-a)))
const h=1.05,sx=.385,sz=.16,height=(x,z)=>h-sx*x-sz*z
const az=atan(1.2),dx=cos(az),dz=sin(az)
const begin=.42,end=2.02,range=1.42,water=-1.26,centerY=2.24
const planeLength=Math.hypot(sx,1,sz),kerfWidth=.115,lip=kerfWidth*.5*planeLength
// Keep the sliding corner clear of the quay and the opposite rim below the roof.
const low=.9, high=1.7
const progress=t=>range*(2*sat((t-begin)/(end-begin))-1)
const beamDirection=v(dz,sz*dx-sx*dz,-dx).normalize()

// Find the beam's first contact with the two faces visible from the quay.
function contact(front){
  const x=max(-1,(front-.86*dz)/dx),z=(front-x*dx)/dz
  return v(x,height(x,z),z)
}

function spire(){
  const glass='#1f3346',rail='#596470',cyan='#00dcff'
  const mast=(x,z,w,d,lo,hi,color=rail)=>box(w,hi-lo,d,.005)
    .translate(x,(hi+lo)*.5,z).material(color,.55,.38)
  return union(
    mast(0,0,1.91,1.62,-3.82,2.38,glass).shell(.036),
    lattice(box(1.91,.033,1.62),[0,.148,0],[1,42,1]).translate(0,-.73,0).material('#2e3a4f',.5),
    lattice(mast(0,0,.063,.062,-3.9,2.35),[.408,0,.342],[5,1,5]),
    mast(0,0,.34,.34,-3.9,2.7),
    mirror(union(
      mast(.936,0,.16,1.39,-3.9,2.6),mast(1.02,.65,.022,.043,-3.9,2.55,cyan),
      mast(.61,.817,.18,.152,-3.9,2.55),mast(.57,.9,.024,.03,-3.9,2.49,cyan))),
    lattice(mast(0,.834,.034,.038,-3.9,2.36),[.206,0,0],[9,1,1]),
    mast(0,0,1.51,1.36,2.34,2.82,glass),mast(0,0,.87,.83,2.72,3.14),
    mast(0,0,.37,.32,3.1,3.41,glass),mast(0,0,.057,.056,3.35,4.05,cyan)
  )
}

// Both pieces share the same construction, cut plane and advancing kerf.
// An uncut joint is closed. The crown later moves in its own local space.
function split(){
  const body=spire()
  const below=halfSpace([sx,1,sz],input(1))
  const sweep=halfSpace([dx,0,dz],input(0))
  const kerf=below.shell(kerfWidth).intersect(sweep).material('#ff460b')
  const base=body.intersect(below).subtract(kerf)
  const shore=halfSpace([0,0,1],2.12).material('#243954')
  const city=district(base).intersect(shore)
  const crown=body.subtract(below).subtract(kerf).translate(0,-centerY,0)
  const bounds={radius:4.61,steps:110,roughness:.59}
  return {
    base:createSDFMesh(city,bounds),
    crown:createSDFMesh(crown,{radius:2.04,steps:92,roughness:bounds.roughness}),
    // Until separation, both meshes occupy the same tower coordinate system.
    picker:device=>createRaycaster(device,district(body.subtract(kerf)).intersect(shore),bounds)
  }
}

const noise=`
fn hash(k:vec2f)->f32{
  var p=fract(vec3f(k.xyx)*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
fn mist(p:vec2f)->f32 {
  var q=p;
  var f=0.;
  var w=.52;
  for(var i=0;i<5;i++){
    let k=floor(q);
    let u=smoothstep(vec2f(0.),vec2f(1.),fract(q));
    f+=w*mix(mix(hash(k),hash(k+vec2f(1.,0.)),u.x),
             mix(hash(k+vec2f(0.,1.)),hash(k+1.),u.x),u.y);
    w*=.5;
    q=q*2.17+vec2f(5.8,19.1);
  }
  return f;
}`
const sky=wgslFn(`
fn ash(uv:vec2f,t:f32)->vec3f{
  let q=(uv-.5)*vec2f(1.6,1.);
  let haze=mist(q*vec2f(4.,23.)+vec2f(.052*t,0.));
  let cloud=mist(q*vec2f(3.,8.)-vec2f(.043*t,haze*.9));
  let p=q-vec2f(.454+.019*t,.178+.015*t);
  let sun=length(p);
  let r=sun/.122;
  let halo=exp(-sun*4.9);
  var c=mix(vec3f(.006,.018,.052),vec3f(.06,.174,.235),exp(-5.*abs(q.y-.02)));
  c+=vec3f(1.35,.265,.081)*halo*(1.1-cloud);
  c+=vec3f(.4,.089,.023)*exp(-6.*abs(q.y-.1))*(haze+.4);
  if(r<1.){
    c=vec3f(.041,.008,.016)+vec3f(.82,.181,.038)*pow(r,6.)*(.8-.62*p.y/.122);
  }
  c+=vec3f(4.,1.21,.24)*exp(-68.*abs(r-1.));
  c+=vec3f(1.7,.48,.087)*exp(-12.*abs(r-1.))*(.93+.67*haze);
  c=mix(c,vec3f(.029,.023,.078)+vec3f(.31,.052,.017)*halo,smoothstep(.39,.84,.5*cloud+.5*haze));
  return c;
}
${noise}`)

const windows=wgslFn(`
fn windows(pos:vec3f,base:vec3f,t:f32,shift:f32,cut:f32,guide:f32)->vec3f{
  let p=pos+vec3f(0.,shift,0.);
  let q=vec2f((p.x+p.z)*12.,p.y*13.51);
  let k=floor(q);
  let seed=hash(k);
  let flag=hash(floor(q*vec2f(.19,.156)));
  let row=hash(vec2f(floor(k.x/6.),k.y));
  let f=fract(q);
  let pane=step(.25,f.x)*step(.39,f.y)*step(f.y,.917);
  let lamp=vec3f(1.34,.52,.16);
  let blue=vec3f(.23,.74,1.12);
  let lit=mix(blue,lamp,step(.72,flag))*step(.57,row)*smoothstep(.28,.84,seed)*pane;
  let glass=vec3f(.009,.027,.064)*(.23+.7*seed)*pane;
  let metal=step(.065,base.r);
  let spine=step(.932,fract(q.y/6.))*step(.42,flag);
  var shade=glass+(.72-.63*metal)*lit+vec3f(.12,.42,.85)*spine;
  if(base.g>.48){
    shade=select(vec3f(.009,.59,.91),vec3f(7.,.065,.012)*(.77+.23*cos(t*7.)),p.y>3.95);
  }
  let central=step(max(abs(p.x),abs(p.z)),1.08);
  let age=t-${begin}-(dot(p.xz,vec2f(${dx},${dz}))/${range}+1.)*${(end-begin)/2};
  let floor=p.y+${sx}*p.x+${sz}*p.z;
  let plane=abs(floor-cut);
  if(guide>0. && central>0. && floor>=${low} && floor<=${high}){
    let line=1.-smoothstep(.015,.038,min(floor-${low},${high}-floor));
    shade+=vec3f(.011,.64,.78)*guide*(.29+1.6*line+.22*pane);
  }
  let heated=central*smoothstep(-.03,.01,age);
  let rim=exp(-10.*plane);
  let temp=exp(-.67*max(0.,age));
  let core=max(0.,1.-abs(plane-${lip})*9.);
  let lines=sin(98.*p.y+2.*p.x+6.*seed);
  let fire=vec3f(5.9,.72,.028)*(.7+.49*lines)+vec3f(1.6,.5,.036)*seed;
  let heat=heated*temp*(core*core*fire*1.3+rim*vec3f(2.,.31,.012)*seed);
  let failure=step(2.18+row*.94,t)*central*step(.22,flag);
  let emergency=vec3f(1.4,.28,.016)*pane*step(.75,row)*step(.51,f.x)*failure*seed;
  shade+=vec3f(.024,.032,.048)*pane*seed;
  return shade*(1.-.86*failure)+heat+emergency+vec3f(.018,.046,.085)*exp(-.85*(p.y+1.4));
}
${noise}`)

const harbor=wgslFn(`
fn harbor(p:vec3f,eye:vec3f,local:vec3f)->vec3f {
  let q=vec2f((local.x+local.z)*11.,local.y*14.);
  let k=floor(q);
  let f=fract(q);
  let lit=step(.82,hash(k))*step(.34,f.y)*step(.28,f.x);
  let tint=mix(vec3f(.17,.57,.92),vec3f(1.,.28,.061),step(.75,hash(floor(k/8.))));
  let depth=smoothstep(12.,48.,length(p-eye));
  let dusk=exp(-abs(dot(normalize(p-eye).xz,vec2f(.15,.989))+.174)*3.);
  return mix(vec3f(.008,.021,.043)+tint*lit*.2,vec3f(.106,.081,.127)+vec3f(.18,.047,.03)*dusk,depth);
}
${noise}`)

// Reflect the already-rendered shore around the waterline. The depth-tested
// plane clips the actual falling crown as it enters the harbor.
const river=wgslFn(`
fn water(img:texture_2d<f32>,s:sampler,p:vec3f,eye:vec3f,view:mat4x4f,proj:mat4x4f,t:f32,cut:f32)->vec3f{
  let d=normalize(p-eye);
  let up=reflect(d,vec3f(0.,1.,0.));
  let city=p+up*max(.3,dot(-p.xz,d.xz));
  let clip=proj*view*vec4f(city,1.);
  let rip=mist(p.xz*vec2f(1.7,24.)+vec2f(.22*t,1.71*t))-.5;
  let rough=mist(p.xz*vec2f(11.,8.1)-vec2f(.4*t,.42*t))-.5;
  let coord=.5+.5*clip.xy/max(.01,clip.w)*vec2f(1.,-1.)+vec2f(.012*rough,.173*rip+.045*rough);
  let edge=min(coord,1.-coord);
  let image=textureSampleLevel(img,s,saturate(coord),1.1).rgb;
  let delay=.29*(cut-${h});
  let wave=length((p.xz-vec2f(2.3,4.))*vec2f(1.,.68))-4.*(t-delay-4.23);
  let crest=exp(-abs(wave+.29*rough)*2.6);
  let foam=exp(-abs(wave+1.31-rough)*1.9)*.29;
  let white=(crest+foam)*smoothstep(4.13,4.33,t-delay)*max(0.,.37+rough+1.4*rip);
  let reflection=image*smoothstep(.0,.057,min(edge.x,edge.y));
  return reflection*vec3f(.55,.61,.68)+vec3f(.012,.036,.066)*(.73+rip)+white*vec3f(.41,.7,.88);
}
${noise}`)

const grade=wgslFn(`
fn dust(img:texture_2d<f32>,s:sampler,uv:vec2f,t:f32)->vec3f{
  let c=textureSampleLevel(img,s,uv,0.).rgb;
  let glow=textureSampleLevel(img,s,uv,2.1).rgb;
  let air=textureSampleLevel(img,s,uv,4.8).rgb;
  let q=(uv-.5)*vec2f(1.6,1.);
  let fog=mist(q*vec2f(5.,17.)+vec2f(.31*t,.0));
  let low=smoothstep(.21,.77,q.y+.14*fog);
  let rgb=mix(c,vec3f(.038,.092,.161),low);
  let color=rgb+.47*max(glow-.125,vec3f(0.))+.39*max(air-.081,vec3f(0.));
  let shoulder=max(color-.36,vec3f(0.));
  return (min(color,vec3f(.36))+.72*(1.-exp(-shoulder*1.46)))*(1.-.77*smoothstep(.42,1.1,length(q)));
}
${noise}`)

function laser(scene){
  const beam=new T.Group(),flare=glare(scene)
  const light=new T.PointLight(0xff4e0a,0,5)
  for(const [width,opacity,color] of [[.24,.08,0xff1800],[.094,.4,0xff3d0b],[.046,1,0xff7800],[.022,1,0xfff4bf]]){
    const material=new T.MeshBasicMaterial({color,transparent:true,opacity,blending:T.AdditiveBlending,depthWrite:false})
    beam.add(new T.Mesh(new T.CylinderGeometry(width,width,22,12,1,true),material))
  }
  beam.quaternion.setFromUnitVectors(v(0,1,0),beamDirection)
  scene.add(beam,light)
  return (t,power,delta)=>{
    const hit=contact(progress(t))
    hit.y+=delta
    const strength=ease(begin,begin+.14,t)*(1-ease(end-.13,end,t))
    beam.visible=flare.visible=strength>0
    beam.scale.set(strength*power,1,strength*power)
    beam.position.copy(hit)
    flare.position.copy(hit).addScaledVector(beamDirection,-.21)
    flare.scale.setScalar(.76*strength*power)
    light.position.copy(hit).addScaledVector(beamDirection,-.57)
    light.intensity=17*strength*power
  }
}

// Slide downhill before rotating about the leading edge. Gravity takes over
// as the crown clears the quay, then drag slows it below the waterline.
const downhill=v(.455,0,.89).normalize()
const hinge=v(downhill.z,0,-downhill.x)
const pivot=v(1,height(1,.86),.86)
function fall(crown,t,delta=0){
  const dt=max(0,t-end)
  const u=min(dt,2.08)+.58*(1-exp(-1.65*max(0,dt-2.08)))
  const slide=.47*min(1.3,u)**2+1.222*max(0,u-1.3)
  const angle=.47*max(0,u-.43)**2
  crown.quaternion.setFromAxisAngle(hinge,angle)
  crown.position.set(0,centerY-delta,0).sub(pivot).applyQuaternion(crown.quaternion)
    .add(pivot).addScaledVector(downhill,slide)
  crown.position.y+=delta
  crown.position.y-=slide*(sx*downhill.x+sz*downhill.z)+1.7*max(0,u-1.25)**2
}

export default hybrid('Faultline','Laser power',async renderer=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(37,1.6,.05,180)
  const {base,crown,picker}=split(),clock=uniform(0),cut=uniform(h),guide=uniform(0)
  for(const mesh of [base,crown]){
    mesh.material.emissiveNode=windows(mesh.hitPositionNode,mesh.material.colorNode,clock,mesh===base?0:centerY,cut,guide)
    scene.add(mesh)
  }
  const sun=new T.DirectionalLight(0xff7343,3.1)
  sun.position.set(4,2,-3)
  scene.add(camera,sun,new T.HemisphereLight(0x72c7ff,0x8e5236,.71))
  const shore=new T.Group()
  skyline(shore,(p,eye)=>harbor(p,eye,positionLocal))
  scene.add(shore)
  const backdrop=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicNodeMaterial())
  backdrop.material.colorNode=sky(uv(),clock)
  backdrop.position.z=-85
  camera.add(backdrop)
  const sea=new T.Mesh(new T.PlaneGeometry(110,110),new T.MeshBasicNodeMaterial({transparent:true}))
  sea.rotation.x=-PI*.5
  sea.position.y=water
  sea.renderOrder=4
  sea.material.opacityNode=smoothstep(24,52,positionWorld.xz.length()).oneMinus()
  const reflection=viewportMipTexture()
  sea.material.colorNode=river(reflection,sampler(reflection),positionWorld,cameraPosition,cameraViewMatrix,cameraProjectionMatrix,clock,cut)
  scene.add(sea)
  const buffer=viewportMipTexture()
  const post=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,depthTest:false}))
  post.material.colorNode=grade(buffer,sampler(buffer),screenUV,clock)
  post.renderOrder=9
  post.position.z=-.13
  camera.add(post)
  const emitter=new T.Object3D()
  const emit=effects(scene,{begin,end,water,hit:t=>contact(progress(t)),edge(u,t){
    const p=contact((u-.5)*2.53)
    p.y+=t===undefined?-lip:lip-centerY
    if(t===undefined)return p
    fall(emitter,t)
    return p.applyQuaternion(emitter.quaternion).add(emitter.position)
  }})
  const fire=laser(scene)
  const target=v()
  let aiming=false,pending,query
  function aim(){
    aiming=true
    return {time:0}
  }
  const actions={
    get hint(){
      if(aiming)return 'Choose a floor in the middle of the central tower'
      return cut.value===h ? 'Tap a middle floor of the central tower · Drag to orbit'
        : 'Cut selected · Replay to watch or tap another floor'
    },
    cancelPick(){pending=undefined},
    async fire(x,y){
      if(pending)return false
      // After separation, rewind to the intact tower before taking aim.
      if(clock.value>end)return aim()
      const caster=new T.Raycaster()
      caster.setFromCamera({x,y},camera)
      const ray=pending=caster.ray
      const values=base.controls.toArray()
      try{
        query??=picker(renderer.backend.device).catch(error=>{
          query=undefined
          throw error
        })
        const cast=await query
        if(ray!==pending)return false
        const hit=await cast(ray.origin.toArray(),ray.direction.toArray(),{values})
        if(ray!==pending)return false
        if(!hit)return aim()
        const [px,py,pz]=hit.point
        const level=py+sx*px+sz*pz
        if(Math.max(Math.abs(px),Math.abs(pz))>1.08 || level<low || level>high)return aim()
        cut.value=level
        aiming=false
        return {time:end,replay:true}
      }finally{if(ray===pending)pending=undefined}
    },
    clear(){pending=undefined;cut.value=h;aiming=false;return {time:0}},
    replay(){pending=undefined;aiming=false;return {time:0,replay:true}}
  }
  function adjustOrbit(orbit,yaw){
    // Keep the eye clear of the water and the distant city behind the action.
    orbit.phi=min(orbit.phi,PI*.5+.07)
    shore.rotation.y+=yaw
  }
  function animate(seconds,power=1){
    shore.rotation.y=-.54
    const t=seconds===6?6:seconds%6
    // Ease into slow motion as the severed mass starts to tip.
    const f=t-.42*(sat(t-3)**2*.5+max(0,t-4))
    clock.value=f
    base.controls.x=crown.controls.x=progress(f)
    base.controls.y=crown.controls.y=cut.value/planeLength
    const delta=cut.value-h
    guide.value=aiming?1-ease(0,.25,f):0
    fall(crown,f,delta)
    fire(f,power,delta)
    emit(f,power,delta)
    const push=ease(0,1.56,t)*(1-ease(2.1,3.5,t))
    const arc=ease(1.29,5.3,t),impact=ease(3.78,5.05,t)
    const a=-.58+.25*push-.26*arc,d=11.6-2.1*push+1.1*arc
    camera.position.set(sin(a)*d,.16+1.69*arc+1.18*push,cos(a)*d)
    const land=f-.35*delta
    const shake=.048*ease(4.1,4.21,land)*(1-ease(4.32,5,land))
    target.set(.05+.85*arc+.9*impact+shake*sin(57*t),
      .88+.16*push+.61*arc-1.53*impact+shake*sin(37*t),.51+1.11*arc)
    camera.lookAt(target)
    camera.fov=37-12*push-6.5*arc
    camera.updateProjectionMatrix()
    const scale=2.01*Math.tan(camera.fov*PI/360)/camera.zoom
    backdrop.scale.set(85*1.6*scale,85*scale,1)
    post.scale.set(.13*1.6*scale,.13*scale,1)
    return target
  }
  function dispose(){
    actions.cancelPick()
    query?.then(cast=>cast.dispose(),()=>{})
    buffer.dispose()
    reflection.dispose()
  }
  // The crown center stays within ±5.1. Its proxy half-diagonal is 3.54.
  return {scene,camera,animate,adjustOrbit,actions,dispose,orbitHalfExtent:8.75}
})
