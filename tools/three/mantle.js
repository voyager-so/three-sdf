// Mantle. Slide a sectional plane through a block of the underground railway.
// The train and skyline are raster geometry. Only the substrate is implicit.
import * as T from 'three/webgpu'
import {wgslFn,texture,screenUV,uniform,vec2} from 'three/tsl'
import {box,cylinder,halfSpace,input} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {hybrid} from './hybrid.js'

const {sin,cos,PI}=Math
const railZ=1.52
function mezzanine(contact,tide){
  const stone=box(7.2,2.08,4.7,.065).translate(0,-1.04,0)
  const tube=cylinder(.566,8).rotateZ(PI/2).translate(0,-.82,railZ)
  const pipe=cylinder(.164,8).rotateZ(PI/2).translate(0,-1.735,railZ)
  const slab=stone.subtract(tube,.026).subtract(pipe,.018)
    .intersect(halfSpace([.062,.147,1],input(0)),.01)
  const mesh=createSDFMesh(slab,{radius:3.64,steps:112,roughness:.72})
  // Subtractions and the section can only shrink the original slab.
  // Start the rays on a padded box instead of a full-height cube.
  mesh.geometry.scale(1,1.08/3.64,2.39/3.64).translate(0,-1.04,0)
  const strata=wgslFn(`
fn stratum(p:vec3f,shade:f32,a:f32)->vec3f{
  let u=p.x+.37*p.z;
  let s=-p.y+.052*sin(u*3.)+.013*sin(u*7.-p.y*5.)+.02*cos(u*5.+p.y*6.);
  let salt=.5+.5*sin(p.x*68.+p.y*127.)*cos(p.z*89.-p.y*19.);
  let seam=smoothstep(.91,.96,cos(110.*s));
  let bands=.5+.25*cos(s*21.)+.17*sin(s*38.)+.1*sin(s*12.);
  let granite=mix(vec3f(.017,.042,.058),vec3f(.174,.259,.29),bands);
  var c=mix(granite,vec3f(.47,.22,.122),smoothstep(.68,.93,cos(8.6*s)));
  c+=.049*seam;
  let liner=length(p.yz-vec2f(-1.735,1.52));
  if(liner<.215){c=select(vec3f(.17,.24,.23),vec3f(.95,.18,.015),liner<.175);}
  let d=length(p.yz-vec2f(-.82,1.52));
  if(d<.656) {c=select(vec3f(.43,.44,.41),vec3f(.023,.036,.047),d<.58);}
  if(p.y>-.22) {c=vec3f(.55,.54,.47);}
  if(p.y>-.116) {c=vec3f(.038,.077,.092);}
  if(p.y>-.078) {c=vec3f(.55,.62,.6);}
  if(p.y< -1.94) {c=vec3f(.036,.066,.079);}
  if(abs(p.y+1.94)<.014){c=vec3f(.97,.34,.046);}
  if(p.y>-.172&&p.z>.794) {
    let q=p.xz;
    let curl=cos(8.*q.x+.91*cos(q.y*22.+a)+a);
    let v=q.y+.014*curl+.009*cos(q.x*3.-a);
    let wave=cos(v*56.-a*3.+curl+cos(11.*q.y+a*2.));
    let foam=smoothstep(.81,1.,wave)*smoothstep(.12,.92,curl);
    let shore=1.-smoothstep(.81,1.54,v);
    let water=mix(vec3f(.021,.216,.247),vec3f(.046,.557,.526),.83*shore+.15*wave);
    c=water*(.44+.56*smoothstep(-.018,-.01,p.y))+.036*salt;
    if(p.y>-.015){c+=.61*foam+.09*shore;}
    if(v<.855){c*=.52;}
  }
  return c*(.915+.162*salt)*mix(1.,shade,smoothstep(-.07,-.02,p.y));
}`)
  const p=mesh.hitPositionNode
  mesh.material.colorNode=strata(p,texture(contact,p.xz.div(vec2(7.2,4.7)).add(.5)).r,tide)
  mesh.material.metalness=.04
  return mesh
}

export default hybrid('Mantle','Section depth',()=>{
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-7.168,7.168,4.48,-4.48,.1,60)
  const focus=new T.Vector3(0,.335,0)
  // A top-down contact map for the permanent buildings. Use the implicit
  // hit coordinates so the shadow stops at the moving section.
  const pad=document.createElement('canvas')
  pad.width=768
  pad.height=512
  const atlas=pad.getContext('2d')
  atlas.scale(pad.width/7.2,pad.height/4.7)
  atlas.translate(3.6,2.35)
  atlas.fillStyle='#fff'
  atlas.fillRect(-4,-3,8,6)
  function shade(x,z,w,d,height){
    atlas.shadowBlur=6
    atlas.shadowColor='#0007'
    atlas.fillStyle='#34465e0a'
    for(let i=0;i<18;i++){
      const t=i/18*height
      atlas.fillRect(x-w/2+.5*t,z-d/2-.5*t,w,d)
    }
    atlas.fillStyle='#1d293d7a'
    atlas.shadowBlur=11
    atlas.fillRect(x-w/2,z-d/2,w,d)
  }
  const contact=new T.CanvasTexture(pad)
  contact.flipY=false
  const tide=uniform(0)
  const base=mezzanine(contact,tide)
  scene.backgroundNode=wgslFn(`
fn horizon(p:vec2f)->vec3f {
  let q=(p-.5)*vec2f(1.6,-1.);
  let sky=mix(vec3f(.91,.90,.818),vec3f(.28,.456,.551),smoothstep(-.4,.58,q.y-.2*q.x));
  return sky*(1.-.53*exp(-53.*(q.y+.364)*(q.y+.364)-5.*q.x*q.x));
}`)(screenUV)
  scene.add(base,new T.HemisphereLight(0xfff5dc,0x8cadd4,1.34))
  const sun=new T.DirectionalLight(0xffeed7,3.45)
  sun.position.set(-3,5,3)
  scene.add(sun)
  let seed=26129
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  // Pack the repeated details in one draw per moving assembly.
  function assembly(build){
    const rows=[]
    const part=(tint,w,h,d,x,y,z)=>rows.push([tint,w,h,d,x,y,z])
    build(part)
    const batch=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial(),rows.length)
    const color=new T.Color(),matrix=new T.Matrix4()
    rows.forEach(([tint,w,h,d,x,y,z],i)=>{
      batch.setMatrixAt(i,matrix.makeScale(w,h,d).setPosition(x,y,z))
      batch.setColorAt(i,color.set(tint))
    })
    scene.add(batch)
    return batch
  }
  const white=0xe9e7d8,ink=0x112535,slate=0x3e606c,ice=0x8cb6b9,red=0xff4e21
  assembly(part=>{
    function tower(x,z,w,h,d,tint){
      shade(x,z,w,d,h)
      part(tint,w,h,d,x,h/2,z)
      part(slate,w+.066,.125,d+.066,x,.07,z)
      part(white,w+.12,.061,d+.12,x,.032,z)
      part(ink,w*.91,.024,d*.91,x,h+.012,z)
      part(white,w*.67,.058,d*.72,x,h+.04,z)
      part(slate,w*.38,.12,d*.36,x+.05,h+.08,z)
      if(h>1.6){
        part(tint,w*.6,.29,d*.68,x,h+.16,z)
        part(ink,w*.585,.07,d*.675,x,h+.296,z)
        part(white,w*.38,.09,d*.56,x,h+.36,z)
      }
      for(let j=-1;j<=1;j++){
        part(tint,.018,h,d+.03,x+w*.25*j,h/2,z)
        part(tint,w+.03,h,.018,x,h/2,z+d*.25*j)
      }
      for(let y=.12;y<h-.05;y+=.134){
        part(ink,w+.01,.085,d+.01,x,y,z)
        if(random()<.62)part(random()<.48?0xfc9b4a:0xffdb89,.11,.051,.012,x+(random()-.5)*.49,y,z+d/2+.01)
        part(ice,w+.017,.025,d+.017,x,y+.032,z)
      }
      for(const side of [-1,1]){
        part(tint,.054,h,d+.025,x+side*(w/2-.04),h/2,z)
        part(tint,w+.025,h,.054,x,h/2,z+side*(d/2-.04))
      }
    }
    for(let i=-3;i<=3;i++){
      const h=.5+random()*1.25+1.58*(1-Math.abs(i)/3)
      const x=i*.95
      tower(x,-1.75,.625,h,.735,random()<.5||i===-1?slate:white)
      if(h>2)part(ink,.019,.64,.019,x,h+.27,-1.75)
      if(i===-1){
        part(slate,.274,.316,.383,x,h+.55,-1.75)
        part(white,.235,.13,.298,x,h+.767,-1.75)
        part(ink,.023,.191,.023,x,h+.923,-1.75)
        part(red,.047,.054,.047,x,h+1.038,-1.75)
      }
      tower(x,-.635,.672,.27+random()*1.28,.666,i===-1?red:white)
    }
    part(ink,7.1,.025,.585,0,.015,.318)
    for(let i=-16;i<=16;i++)part(white,.128,.012,.011,i*.212,.031,.318)
    for(const x of [-2.414,.497,2.42]){
      for(let i=-3;i<=3;i++)part(white,.15,.007,.038,x,.033,.318+i*.076)
      part(ink,.016,.39,.016,x,.195,-.015)
      part(red,.055,.099,.041,x,.368,-.015)
    }
    for(let i=-7;i<=7;i++){
      const x=i*.43,z=-.097
      part(ink,.038,.27,.038,x,.15,z)
      const f=.122+.086*random()
      part(i%3===0?0xacc242:0x2b8265,f,.24,f,x,.252,z)
      part(0x70983e,f*.75,.086,f*.7,x,.395,z)
      shade(x,z,f,f,.27)
    }
    part(slate,7.16,.18,.49,0,-1.34,railZ)
    for(const z of [railZ-.114,railZ+.114]){
      part(ink,7.2,.062,.033,0,-1.182,z)
      part(white,7.2,.016,.042,0,-1.145,z)
    }
    for(let i=-18;i<=18;i++)part(slate,.073,.05,.477,i*.19,-1.235,railZ)
    for(let i=-7;i<=7;i++){
      part(0xffa535,.212,.033,.049,i*.49,-.424,railZ-.326)
      part(slate,.043,.737,.064,i*.49,-.831,railZ-.442)
      part(0xeb5424,.051,.103,.071,i*.49,-.591,railZ-.44)
    }
    part(slate,7.16,.072,.092,0,.03,.741)
    part(white,7.16,.02,.099,0,.075,.741)
    for(let i=-9;i<=9;i++){
      const x=i*.38
      part(ink,.023,.127,.023,x,.137,.741)
      if(i%3===0){
        part(ink,.018,.372,.018,x,.246,.693)
        part(white,.059,.068,.059,x,.442,.693)
      }
    }
    part(ink,6.86,.015,.016,0,.198,.741)
  })
  // The same traffic loops through both edges, contracting at the diorama edge.
  const traffic=Array.from({length:6},(_,i)=>assembly(part=>{
    const z=i%2?.183:.447
    part(ink,.335,.06,.126,0,.067,z)
    part(i%3===1?red:white,.299,.059,.127,0,.104,z)
    part(ink,.179,.048,.118,0,.151,z)
    part(i===3?red:white,.145,.012,.118,0,.18,z)
  }))
  const pipe=new T.Mesh(new T.CylinderGeometry(.124,.124,7.2,24),new T.MeshStandardMaterial({color:red}))
  pipe.rotation.z=PI/2
  pipe.position.set(0,-1.735,railZ)
  scene.add(pipe)
  const rings=new T.InstancedMesh(new T.TorusGeometry(.126,.018,8,32),new T.MeshStandardMaterial({color:ink}),9)
  for(let i=0;i<9;i++)rings.setMatrixAt(i,new T.Matrix4().makeRotationY(PI/2).setPosition((i-4)*.835,-1.735,railZ))
  scene.add(rings)
  const train=assembly(part=>{
    for(let i=-1;i<=1;i++){
      const x=i*1.29
      part(red,1.248,.379,.392,x,-.829,railZ)
      part(white,1.191,.048,.36,x,-.626,railZ)
      part(ink,1.156,.11,.31,x,-1.063,railZ)
      part(white,1.249,.074,.395,x,-.954,railZ)
      part(ink,1.257,.152,.396,x,-.77,railZ)
      for(let j=-3;j<=3;j++)part(0xffdf86,.117,.108,.404,x+.153*j,-.777,railZ)
      for(const side of [-1,1])part(ink,.082,.288,.41,x+side*.552,-.832,railZ)
    }
  })
  function animate(t,depth){
    const a=t*PI/3+.63
    // Keep the authored motion at 1. Both slider ends reach fixed sections
    // so a paused shot can always cover or expose the train.
    const shot=2.736-(.737+.526*sin(a))
    base.controls.x=depth<1
      ? shot+(2.57-shot)*(1-depth)/.35
      : shot+(1.24-shot)*(depth-1)/.18
    tide.value=a
    base.setTime(t)
    traffic.forEach((car,i)=>{
      const f=i/6+.085*sin(i*7)+(i%2===0?-1:1)*t/6
      car.position.x=7.1*(f-Math.floor(f)-.5)
      car.scale.x=Math.max(.001,Math.min(1,(3.55-Math.abs(car.position.x))/.169))
    })
    train.position.x=1.62*sin(a-1.1)
    const yaw=.481+.337*sin(a-.46)
    camera.position.set(13*sin(yaw),6.4+1.37*cos(a),13*cos(yaw))
    camera.lookAt(focus)
    return focus
  }
  return {scene,camera,animate,dispose(){contact.dispose()}}
})
