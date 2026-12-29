// Breach. A programmable demolition sequence in the high city of a gas giant.
import * as T from 'three/webgpu'
import {cameraPosition,normalWorld,positionWorld,uniform,uv,wgslFn} from 'three/tsl'
import {box,editable,lattice,mirror,union} from '../../dist/index.js'
import {splitDistrict,cutTowers} from './crown.js'
import {boreLength} from './sever.js'
import {sweep,visibleClock} from './sweep.js'
import {hybrid} from './hybrid.js'

const {PI,sin,cos,exp}=Math
const clamp=x=>Math.min(1,Math.max(0,x))
const ease=(a,b,t)=>.5-.5*cos(PI*clamp((t-a)/(b-a)))
const v=(...args)=>new T.Vector3(...args)
const axis=v(0,1,0)

const deckY=-.59, deckZ=1.41, deckDepth=1.34, deckWidth=3.27
const glass='#273950', iron='#48586b', strip='#05d2ff'
function tower(x,z,w,d,top,color=glass){
  return box(w,top+4,d,.012).translate(x,top/2-2,z).material(color,.31,.43)
}
function apexTower(){
  // A hollow curtain wall exposes the severed floor plates and piers inside.
  const plates=lattice(box(1.8,.041,1.57,.006),[0,.158,0],[1,40,1]).translate(0,-.85,0)
  const piers=lattice(tower(0,0,.062,.069,2.25,iron),[.383,0,.33],[5,1,5])
  const ribs=lattice(tower(0,.8,.027,.093,2.32,iron),[.186,0,0],[11,1,1])
  return union(
    plates.material('#202b35',.64,.36),piers,ribs,
    tower(0,0,1.82,1.58,2.3).shell(.044),tower(0,0,1.38,1.34,2.87),
    tower(0,0,.95,.91,3.23,iron),tower(0,0,.235,.255,3.59),
    tower(0,0,.056,.056,4.15,strip),
    mirror(union(
      tower(.89,0,.26,1.28,2.55,iron),tower(.902,.65,.048,.027,2.47,strip),
      tower(.56,.69,.19,.40,2.62,iron),tower(.49,.905,.024,.032,2.47,strip)
    ))
  )
}

function relays(){
  return mirror(union(
    tower(2.79,.08,1.28,1.42,1.86),tower(2.84,0,.94,.91,2.22,iron),
    tower(2.4,.67,.14,.48,2.14,iron),tower(2.44,.9,.035,.051,2.13,strip),
    tower(2.84,0,.029,.034,2.96,strip),tower(3.39,.15,.39,.97,.83)
  ))
}

export function district(apex=apexTower(),wings=relays()){
  const blocks=lattice(union(
    tower(-.53,-.35,.65,.94,-.66), tower(-.52,-.48,.38,.5,-.38,iron),
    tower(.36,.46,1.15,.71,-1.31), tower(.4,-.31,.71,.55,-1.77)
  ),[2.28,0,2.3],[4,1,3])
  const terrace=union(
    box(deckWidth,.105,deckDepth,.017).translate(0,deckY-.0525,deckZ).material(iron),
    box(deckWidth,.023,.035).translate(0,deckY-.045,deckZ+deckDepth/2).material(strip),
    lattice(box(.15,.26,1.21,.022),[.49,0,0],[7,1,1]).translate(0,deckY-.19,deckZ-.092).material(iron),
    mirror(tower(1.23,1.35,.42,1.03,deckY-.11,iron)),
    tower(0,1.09,1.78,1.44,deckY-.11))
  return union(apex,terrace,wings,blocks,
    tower(-1.7,-2.33,.91,1.18,.84,iron),tower(1.76,-2.49,.82,1.08,1.26),
    tower(-3.94,2.06,.71,1.19,.27),tower(4.12,1.5,.64,.93,.84),
    box(6,.23,.29,.018).translate(0,.026,-.29).material(iron),
    box(6,.062,.29,.01).translate(0,-.16,-.29).material(strip))
}

// Keep geometry history in the editor. A small fixed number of recent bores
// supply the temperature of the cut wall, independent of the number of cuts.
const cooldown=1350
const slots=Array.from({length:8},(_,i)=>i)
const args=slots.map(i=>'origin'+i+':vec4f,axis'+i+':vec4f').join(',')
const sources=slots.map(i=>'origin'+i+',axis'+i).join(',')
function heatBuffer(){
  const nodes=slots.flatMap(()=>[uniform(new T.Vector4()),uniform(new T.Vector4())])
  function update(history,count,t,now,reduced){
    let cooling=false
    // Spread the fixed heat budget across a long slash.
    const span=Math.max(slots.length,history[count-1]?.index??0)
    for(const i of slots){
      const cut=history[count-1-Math.round(i*(span-1)/(slots.length-1))]
      const line=nodes[2*i].value,dir=nodes[2*i+1].value
      if(!cut){dir.w=0;continue}
      let fade
      if(cut.born===undefined) fade=exp(-Math.max(0,t-cut.time))
      else {
        const elapsed=reduced ? (cut.time===undefined ? 190 : 0) : now-cut.born
        fade=cut.initial*Math.max(0,1-elapsed/cooldown)**2
        if(!reduced&&elapsed<cooldown)cooling=true
      }
      line.set(cut.hit.x,cut.hit.y,cut.hit.z,cut.radius)
      dir.set(cut.ray.x,cut.ray.y,cut.ray.z,fade)
    }
    return cooling
  }
  return {nodes,update}
}
const facade=wgslFn(`
fn facade(p:vec3f,base:vec3f,eye:vec3f,${args})->vec3f {
  let d=distance(p,eye);
  let q=vec2f(p.x+p.z,p.y)*vec2f(12.,15.);
  let k=floor(q);
  let seed=fract(sin(dot(k,vec2f(12.9898,78.233)))*1213.53);
  let floorID=fract(sin(k.y*32.7+floor(q.x*.2))*24.2);
  let f=fract(q);
  if(base.r>.9){
    let crust=.46+.54*cos(77.*p.y+sin(q.x*3.)+2.*p.z);
    let bores=array<vec4f,${slots.length*2}>(${sources});
    var hottest=0.;
    for(var i=0;i<${slots.length*2};i+=2){
      let axis=bores[i+1];
      if(axis.w<=hottest){continue;}
      let bore=bores[i];
      let q0=p-bore.xyz;
      let wall=length(q0-axis.xyz*dot(q0,axis.xyz))-bore.w;
      hottest=max(hottest,axis.w*(1.-smoothstep(.01,.073,abs(wall))));
    }
    let cooling=.035+.965*hottest;
    let heat=pow(seed,.6)*(.4+.6*crust);
    let ember=vec3f(1.95,.19,.004)*heat+vec3f(.88,.23,.01)*step(.81,f.y);
    let edge=smoothstep(.66,.8,abs(p.z))*(.5+.5*seed);
    let flame=vec3f(4.8,1.03,.054)*edge*(.22+heat)*hottest*hottest;
    return flame+(ember+vec3f(1.,.16,.007)*pow(seed,7.))*cooling;
  }
  if(base.g>.47){return vec3f(.036,1.05,1.63);}
  let color=mix(vec3f(.31,.68,.95),vec3f(1.2,.54,.15),step(.72,floorID));
  let pane=step(.32,f.y)*step(.16,f.x)*step(f.x,.94);
  let slit=pane*(.4+.6*f.y);
  let windows=smoothstep(.31,.93,seed)*step(.32,floorID)*slit;
  let band=step(.958,fract(q.y*.1));
  let effect=select(windows+.28*band,.19*windows+.42*band,base.r>.055);
  let reflection=pow(abs(sin(17.1*(p.x+p.z))),12.);
  let reflectedSky=vec3f(.095,.23,.35)*pane*smoothstep(.09,2.28,p.y)*(.06+.28*seed);
  let air=vec3f(.054,.15,.31)*exp(-1.27*(p.y+2.88));
  let depth=smoothstep(8.,17.,d);
  let delta=p-origin0.xyz;
  let rim=abs(length(delta-axis0.xyz*dot(delta,axis0.xyz))-origin0.w);
  let flash=exp(-11.*rim)*axis0.w*axis0.w*(.4+.6*seed);
  return vec3f(2.8,.47,.034)*flash+color*effect*.55+reflectedSky+air+vec3f(.018,.041,.08)*depth+vec3f(.12,.16,.22)*reflection*.21;
}`)

// Near the street level, the city disappears in slowly rolling fog.
const cloudDeck=wgslFn(`
fn cloudDeck(uv:vec2f,time:f32)->vec4f {
  let p=uv*vec2f(7.,2.)+vec2f(.39*time,0.);
  var n=0.;
  var q=p;
  var w=.52;
  for(var i=0;i<5;i++){
    let k=floor(q);
    let f=smoothstep(vec2f(0.),vec2f(1.),fract(q));
    n+=w*mix(mix(cloudHash(k),cloudHash(k+vec2f(1.,0.)),f.x),
             mix(cloudHash(k+vec2f(0.,1.)),cloudHash(k+vec2f(1.)),f.x),f.y);
    w*=.48;
    q=q*2.18+vec2f(7.913,3.145);
  }
  let twilight=mix(vec3f(.011,.024,.067),vec3f(.16,.31,.47),n*n);
  let glow=vec3f(.57,.16,.042)*exp(-9.*abs(uv.x-.18))*n*.34;
  let alpha=1.-smoothstep(.04,.63,uv.y-(n-.54)*.48);
  return vec4f(twilight+glow,alpha);
}
fn cloudHash(k:vec2f)->f32 {return fract(sin(dot(k,vec2f(74.13,57.91)))*21943.73);}
`)

// This sky is rendered in a single local fragment pass, without texture assets.
const skyColor=wgslFn(`
fn skyColor(uv:vec2f,clock:f32)->vec3f {
  let p=(uv-.5)*vec2f(1.6,1.);
  let sun=length(p-vec2f(-.42,.035));
  let horizon=exp(-4.3*abs(p.y+.03));
  let nebula=skyCloud(p*vec2f(4.,15.)+vec2f(clock*.021,0.));
  let haze=skyCloud(p*vec2f(5.,33.)+nebula);
  var c=mix(vec3f(.001,.004,.026),vec3f(.19,.48,.68),horizon*horizon);
  c+=vec3f(.99,.28,.064)*exp(-3.7*sun)*(.68+.63*haze);
  let star=skyHash(floor(p*386.));
  c+=step(.997,star)*smoothstep(.04,.4,p.y)*(.2+haze);
  let q=p-vec2f(.435-.046*clock,.28-.031*clock);
  let a=dot(q,vec2f(.94,.341));
  let b=dot(q,vec2f(-.341,.94));
  let r=length(q)/.202;
  let ring=length(vec2f(a,b*5.6))/.202;
  let edge=exp(-8.*abs(r-1.));
  if(r<1.){
    let normal=vec3f(q/.202,sqrt(max(0.,1.-r*r)));
    let light=pow(max(0.,dot(normal,normalize(vec3f(-1.,-.53,.12)))),1.8);
    let stripe=skyCloud(vec2f(a*9.,b*59. + .25*nebula));
    c=mix(vec3f(.027,.044,.12),vec3f(1.,.53,.29)*(.46+.73*stripe),light);
    c+=vec3f(.08,.16,.23)*edge;
  }
  c+=vec3f(.08,.18,.25)*exp(-70.*abs(r-1.));
  if(r>=1.||b<0.){
    let mask=smoothstep(1.22,1.27,ring)*(1.-smoothstep(1.95,2.06,ring));
    let dust=.57+.21*sin(56.*ring)+.13*sin(122.*ring)+.08*sin(361.*ring);
    c+=vec3f(.81,.52,.32)*mask*dust*(.8-.65*step(1.67,ring)*step(ring,1.73));
  }
  c+=vec3f(1.,.49,.094)*exp(-16.*sun);
  c+=vec3f(.49,.14,.058)*horizon*smoothstep(.32,.74,haze);
  return c*(1.-smoothstep(.49,1.27,length(p)));
}
fn skyHash(k:vec2f)->f32 {return fract(sin(dot(k,vec2f(41.28,97.163)))*17965.23);}
fn skyCloud(q:vec2f)->f32 {
  var x=q;
  var n=0.;
  var w=.53;
  for(var i=0;i<5;i++){
    let k=floor(x);
    let f=smoothstep(vec2f(0.),vec2f(1.),fract(x));
    n+=w*mix(mix(skyHash(k),skyHash(k+vec2f(1.,0.)),f.x),
             mix(skyHash(k+vec2f(0.,1.)),skyHash(k+vec2f(1.)),f.x),f.y);
    w*=.5;
    x=x*2.17+vec2f(14.61,8.4);
  }
  return n;
}`)

const distant=wgslFn(`
fn distant(p:vec3f,eye:vec3f)->vec3f {
  let q=vec2f((p.x+p.z)*10.,p.y*13.);
  let k=fract(sin(dot(floor(q),vec2f(23.13,46.37)))*3109.);
  let d=length(p-eye);
  let band=step(.826,k)*step(.43,fract(q.y));
  let shade=vec3f(.014,.044,.083)+band*vec3f(.26,.21,.1);
  let haze=mix(vec3f(.12,.22,.31),vec3f(.94,.28,.094),exp(-abs(p.x+8.)*.22));
  return mix(shade,haze,smoothstep(8.,37.,d));
}`)
export function skyline(scene,shader=distant){
  let seed=6820
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const material=new T.MeshBasicNodeMaterial()
  material.colorNode=shader(positionWorld,cameraPosition)
  const blocks=new T.InstancedMesh(new T.BoxGeometry(),material,1700)
  const dummy=new T.Object3D()
  let i=0
  for(let z=0;z<19;z++)for(let x=-21;x<=21;x++){
    const px=x*1.4+rand(),pz=-5-z*1.47+rand()*.31
    const top=-2.4+rand()**2*3.7-z*.18
    for(const roof of [false,true]){
      const height=roof ? .18+.5*rand() : top+12
      dummy.scale.set(roof ? .42 : .64+rand()*.53,height,roof ? .51 : 1.)
      dummy.position.set(px,top+(roof?1:-1)*height*.5,pz)
      dummy.updateMatrix()
      blocks.setMatrixAt(i++,dummy.matrix)
    }
  }
  blocks.count=i
  scene.add(blocks)
}

const attacks=[
  [.69,[-2.75,1,.79],[.32,-.09,-1],.61],
  [1.84,[2.72,.39,.79],[-.24,-.19,-1],.53],
  [2.98,[0,1.71,.91],[-.29,.14,-1],.54],
  [4.15,[.065,.32,.81],[-.36,-.1,-1],.766]
].map(([time,center,dir,r])=>{
  const hit=v(...center),ray=v(...dir).normalize()
  return {time,hit,ray,r,start:hit.clone().addScaledVector(ray,-9),end:hit.clone().addScaledVector(ray,12)}
})

// A feathered beam and anamorphic lens flare. Both depth-test against the
// implicit cut, including when a second shot crosses an existing bore.
const fresnel=wgslFn(`
fn beamFalloff(p:vec3f,n:vec3f,eye:vec3f)->f32 {
  let k=abs(dot(normalize(eye-p),normalize(n)));
  return pow(k,2.)*5.;
}`)
export function glare(scene){
  const img=document.createElement('canvas')
  img.width=img.height=128
  const ctx=img.getContext('2d')
  const halo=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [stop,opacity] of [[0,1],[.1,.78],[.3,.28],[.58,.061],[1,0]]){
    halo.addColorStop(stop,'rgba(255,255,255,'+opacity+')')
  }
  ctx.fillStyle=halo
  ctx.fillRect(0,0,128,128)
  const map=new T.CanvasTexture(img)
  const group=new T.Group()
  for(const [w,h,color] of [[3.8,3.8,0xff3608],[1.52,1.52,0xff9709],[9,.089,0xff6e25],[.66,.66,0xfff4b2]]){
    const sprite=new T.Sprite(new T.SpriteMaterial({map,color,blending:T.AdditiveBlending,depthWrite:false}))
    sprite.scale.set(w,h,1)
    group.add(sprite)
  }
  scene.add(group)
  return group
}

function blast(scene,trail=1){
  const beam=new T.Group(),flare=glare(scene)
  for(const [width,opacity,color] of [[1.26,.12,0xff1800],[.51,.53,0xff4300],[.19,1,0xff7709],[.075,1,0xfff6d5]]){
    const material=new T.MeshBasicNodeMaterial({color,transparent:true,depthWrite:false,blending:T.AdditiveBlending})
    material.opacityNode=fresnel(positionWorld,normalWorld,cameraPosition).mul(opacity)
    beam.add(new T.Mesh(new T.CylinderGeometry(width,width,1,32,1,true),material))
  }
  scene.add(beam)
  const light=new T.PointLight(0xff6711,0,5)
  scene.add(light)
  const debris=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),570)
  const shard=new T.Object3D()
  const velocity=v(),c=new T.Color(),contact=v(),spin=new T.Quaternion()
  for(let i=0;i<debris.count;i++){
    const hot=i%5!==0
    debris.setColorAt(i,c.setHex(hot?(i%2?0xffeda8:0xff6734):0x24323d))
  }
  debris.frustumCulled=false
  scene.add(debris)
  const frame=new T.Quaternion(),outward=v(),front=v(0,0,1)
  return (t,scale,manual,impact,now)=>{
    const shot=manual?impact?.head:attacks.findLast(a=>a.time<=t)
    beam.visible=debris.visible=flare.visible=false
    light.intensity=0
    if(!shot)return
    const {hit,ray,start,end}=shot
    const radius=manual?shot.radius:shot.r*scale
    const dt=manual?(now-shot.born)/1000:t-shot.time
    beam.visible=!manual&&dt<.51
    if(beam.visible){
      const w=radius*(.024+.974*sin(dt/.51*PI))
      beam.position.lerpVectors(start,end,.5)
      beam.quaternion.setFromUnitVectors(axis,ray)
      beam.scale.set(w,start.distanceTo(end),w)
    }
    // A picked shot ejects fragments into the hemisphere above the
    // measured surface. The scripted attacks strike front facades.
    outward.copy(shot.normal??front)
    frame.setFromUnitVectors(front,outward)
    // Extinguish the cutting light before the crown leaves its original pose.
    const sever=manual&&shot.stroke.fallStart!==undefined
    const power=sever?1-ease(.015,.235,(now-impact.end)/1000):1
    light.position.copy(hit).addScaledVector(outward,.46)
    light.intensity=27*exp(-dt*4)*power
    flare.position.copy(light.position)
    flare.visible=dt<1.1&&power>0
    flare.scale.setScalar((.68+.63*exp(-dt*2))*(manual?radius/.57:scale))
    for(const sprite of flare.children)sprite.material.opacity=1.3*exp(-dt*2.65)*power
    debris.visible=dt<1.3
    if(!debris.visible)return
    const ejection=Math.sqrt(radius/.57)
    for(let i=0;i<debris.count;i++){
      const angle=i*2.4,speed=(1+.9*cos(i*15.2))*(2.3+1.2*sin(i*.81))
      const hot=i%5!==0
      const delay=.21*(.5+.5*cos(i*13.31))
      const source=manual?impact.fragment(i):shot
      const elapsed=manual?(now-source.born)/1000:dt
      const age=elapsed-delay
      if(manual)frame.setFromUnitVectors(front,source.normal)
      const span=radius*.79*clamp(delay*5)
      const life=sever&&hot?1-clamp((age-.28-.24*sin(i))/.6):1-clamp((elapsed-.65)/.65)
      const w=age<0?0:(hot ? .013 : sever ? .046 : .058)*life*(.56+.48*cos(i*37.4))
      velocity.set(cos(angle)*speed,sin(angle)*speed,1.4+1.16*sin(i*.77))
        .applyQuaternion(frame).multiplyScalar(ejection)
      const origin=contact.set(cos(angle)*span,sin(angle)*span,.05).applyQuaternion(frame).add(source.hit)
      // Solve the time of first contact, keeping seeks stateless.
      const gravity=7.2,vy=velocity.y
      const fall=vy*vy+2*gravity*(origin.y-deckY)
      const bounce=fall>0?(vy+Math.sqrt(fall))/gravity:Infinity
      let flight=age
      if(age>bounce&&origin.y>deckY){
        const x=origin.x+velocity.x*bounce,z=origin.z+velocity.z*bounce
        if(Math.abs(x)<deckWidth/2&&Math.abs(z-deckZ)<deckDepth/2){
          origin.set(x,deckY,z)
          velocity.multiplyScalar(.71)
          velocity.y=.47*Math.sqrt(fall)
          flight-=bounce
        }
      }
      shard.position.copy(origin).addScaledVector(velocity,flight)
      shard.position.y-=.5*gravity*flight*flight
      velocity.y-=gravity*flight
      const streak=Math.min(.16,velocity.length()*.027)*trail
      shard.quaternion.setFromUnitVectors(axis,velocity.normalize())
      if(!hot)shard.quaternion.multiply(spin.setFromAxisAngle(front,i+11*age))
      if(sever&&!hot)shard.scale.set(w,w*(1.86+.77*cos(i)),w*.34)
      else shard.scale.set(w,hot?streak*clamp(w*150):w*1.76,w*.62)
      shard.updateMatrix()
      debris.setMatrixAt(i,shard.matrix)
    }
    debris.instanceMatrix.needsUpdate=true
  }
}

// A second lighting setup can supply its own sky, distant windows and
// camera stage. Keep the field, cuts and their timing common to both.
export const breach=(title,art={})=>hybrid(title,'Bore radius',async renderer=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(39,1.6,.05,180)
  scene.add(camera)
  const apex=apexTower(),wings=relays()
  const edit=editable(district(apex,wings),{capacity:1024,cutColor:'#ff6c1b',metallic:.78})
  const heat=heatBuffer(),history=[]
  const bounds={radius:4.61,steps:108}
  const clock=uniform(0)
  const windows=art.windows?.(heat.nodes,clock)
  const tower=splitDistrict(scene,edit,[apex,wings,wings],bounds,(mesh,p,eye)=>{
    const base=mesh.material.colorNode
    const daylight=facade(p,base,eye,...heat.nodes)
    mesh.material.emissiveNode=windows?.shade(p,base,eye,daylight)??daylight
  })
  const pick=await tower.city.createPicker(renderer.backend.device)
  const sun=new T.DirectionalLight(0xff9656,4.8)
  sun.position.set(-6,1,-2)
  const ambient=new T.HemisphereLight(0x93d4ff,0x375886,1.12)
  scene.add(sun,ambient)
  const sky=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicNodeMaterial())
  sky.material.colorNode=(art.sky??skyColor)(uv(),clock)
  sky.position.z=-85
  camera.add(sky)
  // A layer of blue haze hides the bottom of the foreground city.
  const mist=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false,depthTest:false})
  const deck=cloudDeck(uv(),clock).toVar()
  mist.colorNode=deck.rgb
  mist.opacityNode=deck.a
  const haze=new T.Mesh(new T.PlaneGeometry(),mist)
  haze.renderOrder=5
  haze.position.z=-.13
  camera.add(haze)
  skyline(scene,art.distant)
  const stage=art.stage?.({camera,clock,sun,ambient,haze})
  const traffic=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),167)
  const car=new T.Object3D()
  for(let i=0;i<traffic.count;i++){
    traffic.setColorAt(i,new T.Color(i%2?0xffce84:0x93f5ff))
  }
  traffic.frustumCulled=false
  scene.add(traffic)
  const fx=blast(scene,art.trail)
  let manual=false,previous='',size=1,cooling=false
  let impact,pending,take
  const splits=()=>history[edit.count-1]?.splits
  const falling=()=>tower.moving||impact&&impact.head.stroke.fallStart!==undefined&&impact.head.born<impact.end
  const reduced=art.playhead?{matches:false}:matchMedia('(prefers-reduced-motion: reduce)')
  const timer=art.playhead?undefined:visibleClock()
  const time=()=>art.playhead?.ms??timer.now()
  function enterManual(){
    if(manual)return
    manual=true
    // Continue cooling from the last rendered frame, even while paused.
    const now=time()
    for(const cut of history){
      cut.initial=exp(-Math.max(0,clock.value-cut.time))
      cut.born=now
    }
  }
  function seek(now){
    take.seek(now,()=>{edit.undo();history.pop()})
    impact=take.head?take:undefined
  }
  function cancelPick(){pending=undefined}
  function cancel(){cancelPick();impact=undefined}
  const count=()=>history[edit.count-1]?.stroke?.number??edit.count
  function move(step){
    cancelPick()
    // The first stamp already discarded any redo branch. Only undo
    // needs to finish the group before walking its complete history.
    if(step==='undo')impact?.finish(time())
    const next=()=>history[edit.count-(step==='undo'?1:0)]?.stroke
    const stroke=next()
    if(!edit[step]())return
    if(stroke){
      if(stroke.fallStart!==undefined)stroke.fallStart=-Infinity
      while(next()===stroke)edit[step]()
    }
    cancel()
    enterManual()
  }

  // Sample the visible line once. Every ray sees the same unmodified frame.
  // Bound the work even at the widest zoom. Only actual hits become bores.
  async function fire(x,y,to){
    if(pending)return false
    if(!art.playhead){
      if(falling())return false
      // Finish the preceding command before picking into its result.
      impact?.finish(time())
      if(edit.count===edit.capacity)return false
    }
    const caster=new T.Raycaster(),r=size*.57,rays=[]
    const [u,w]=to??[x,y]
    const extent=Math.hypot(1.6*(u-x),w-y)*Math.tan(camera.fov*PI/360)/camera.zoom
    const far=camera.position.length()+bounds.radius*Math.sqrt(3)
    const segments=Math.min(63,Math.ceil(extent*far/(r*.69)))
    for(let i=0;i<=segments;i++){
      const f=segments?i/segments:0
      caster.setFromCamera({x:x+(u-x)*f,y:y+(w-y)*f},camera)
      if(!stage?.occludes?.(caster.ray))rays.push({ray:caster.ray.clone(),f})
    }
    if(!rays.length)return false
    pending=rays
    try {
      const hits=await pick.batch(rays.map(({ray})=>ray))
      const length=hits.filter(Boolean).length
      if(!length||pending!==rays)return false
      if((art.playhead?0:edit.count)+length>edit.capacity)throw RangeError('Try a shorter slice, undo or clear')
      // Playback may have moved during readback. Only a successful pick
      // replaces the old take, and always starts with an intact district.
      if(art.playhead)edit.clear()
      enterManual()
      const stroke={number:count()+1},contacts=[]
      history.length=edit.count
      for(const [i,hit] of hits.entries()){
        if(!hit)continue
        const {ray,f}=rays[i]
        const normal=hit.normal
        if(!normal.lengthSq())normal.copy(ray.direction).negate()
        if(normal.dot(ray.direction)>0)normal.negate()
        contacts.push({hit:hit.point,normal,ray:ray.direction,radius:r,
          start:ray.origin,end:ray.at(boreLength,v()),initial:1,stroke,index:contacts.length+1,f})
      }
      cutTowers(contacts,history)
      const duration=reduced.matches?0:Math.min(480,extent*840)
      // A recorded take always starts at shot time zero, even if the
      // director placed the gesture on an earlier frame of the approach.
      const path=sweep(contacts,art.playhead?0:time(),duration,contact=>{
        edit.carve(contact.start.toArray(),r,contact.end.toArray())
        history.push(contact)
      })
      if(stroke.fallStart!==undefined&&!reduced.matches)stroke.fallStart=path.end
      if(art.playhead){
        take=path
        const pieces=contacts.at(-1).splits
        art.playhead.impact=path.end/1000+Math.min(...pieces.map(p=>p?.contact??Infinity))
        seek(art.playhead.ms)
      }else impact=reduced.matches?undefined:path
      return true
    } finally {if(pending===rays)cancelPick()}
  }
  const actions={
    cancelPick,fire,
    slice:(from,to)=>fire(...from,to),
    // An empty count can still have redo history. Leave that branch intact.
    get sampleCut(){return !manual||!history.length?art.sampleCut:undefined},
    get active(){return !!impact||cooling},
    get severed(){return splits()?.filter(Boolean).length??0},
    get miss(){return falling()?'Wait for the crown to settle':undefined},
    get count(){return count()},
    get full(){return edit.count===edit.capacity},
    undo(){move('undo')},
    redo(){move('redo')},
    clear(){
      cancel()
      take=undefined
      manual=true
      edit.clear()
      history.length=0
      // A pick may run before the next animation frame resets the clip planes.
      tower.update()
    },
    replay(){cancel();manual=false;previous=''}
  }
  // Even at the widest lens and 0.45× zoom the near-plane corners lie
  // within .09 of the eye. Keep that clearance when orbiting the cube.
  return {scene,camera,actions,orbitHalfExtent:bounds.radius+.1,dispose(){cancel();timer?.dispose();pick.dispose();stage?.dispose?.()},animate(seconds,radius){
    const t=seconds===6 ? 6 : seconds%6
    size=radius
    clock.value=t
    // Dolly in with a longer lens.
    const close=ease(2.06,4.24,t)*(1-ease(4.87,6.21,t))
    camera.fov=39-22.74*close
    camera.updateProjectionMatrix()
    const plane=Math.tan(camera.fov*PI/360)/camera.zoom
    haze.scale.set(.416*plane,.117*plane,1)
    haze.position.y=-.0715*plane
    sky.scale.set(96.4/camera.zoom,60.25/camera.zoom,1)
    const count=attacks.filter(a=>a.time<=t).length
    const dt=count?t-attacks[count-1].time:0
    const growth=1-Math.pow(1-clamp(dt*2.6),3)
    const key=[count,growth,size].join('/')
    if(!manual&&key!==previous){
      previous=key
      edit.clear()
      history.length=0
      attacks.slice(0,count).forEach((shot,i)=>{
        const radius=shot.r*size*(i===count-1?Math.max(.001,growth):1)
        edit.carve(shot.start.toArray(),radius,shot.end.toArray())
        history.push({...shot,radius})
      })
    }
    // Flying traffic runs across three flight lanes. Towers occlude the cars.
    for(let i=0;i<traffic.count;i++){
      const lane=i%3
      const side=i%2?1:-1
      const x=((i*15.117+t*(2.4+.6*sin(i*37.3)))%21)-10.5
      car.position.set(side*x,-1.29+.19*lane+.14*side+.042*sin(i*6.3),lane*2.3-.39+side*.071)
      car.scale.set(.073+.05*sin(i*7.3),.018,.018)
      car.updateMatrix()
      traffic.setMatrixAt(i,car.matrix)
    }
    traffic.instanceMatrix.needsUpdate=true
    const now=time()
    if(take)seek(now)
    else if(reduced.matches)impact?.finish(now)
    else impact?.advance(now)
    cooling=heat.update(history,edit.count,t,now,reduced.matches)
    if(impact&&(reduced.matches||now-impact.end>=cooldown))impact=undefined
    // A subsequent tap can replace the flare while dust still hangs in the air.
    const severed=splits()
    for(const split of severed??[]){
      if(!split)continue
      if(reduced.matches)split.stroke.fallStart=-Infinity
      if(now-split.stroke.fallStart<2400)cooling=true
    }
    tower.update(severed,now)
    windows?.update(severed,now)
    fx(t,size,manual,impact,now)
    const shake=count&&!manual ? .026*exp(-dt*8) : 0
    if(stage)return stage.frame(t,close,shake)
    const angle=-.57+.193*t,d=11.9-3.25*close
    camera.position.set(d*sin(angle),-1.27+3.45*sin(t*.59),d*cos(angle))
    const track=1.12*ease(2.15,3.2,t)*(1-ease(3.45,4.62,t))
    const focus=v(.18*sin(t*.88)+.565*close+shake*sin(44*t),.24+track+.05*close+shake*sin(51*t),0)
    camera.lookAt(focus)
    return focus
  }}
})

export default breach('Breach')
