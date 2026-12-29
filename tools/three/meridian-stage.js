// One machined turntable and two instanced batches for the calibration bay.
import * as T from 'three/webgpu'
import {cameraPosition,normalWorld,positionWorld,uniform,wgslFn} from 'three/tsl'
import {platformY} from '../../examples/vehicle.js'

const top=platformY-.001
const finish=wgslFn(`
fn turntable(p:vec3f,n:vec3f,eye:vec3f,pose:vec4f)->vec3f {
  let r=length(p.xz);
  let h=p.y+${-top};
  let a=atan2(p.x,p.z+.00001);
  let dr=max(.001,fwidth(r));
  let da=clamp(fwidth(a),.0004,.04);
  let ray=reflect(normalize(p-eye),n);
  let strip=abs(sin(3.*(atan2(ray.x,ray.z+.00001)-.14)));
  let sky=vec3f(.71,.86,1.);
  let amber=vec3f(1.,.158,.016);
  let glint=.25*exp(-6.*strip)+.58*exp(-35.*strip);
  if(h< -.024 || r>2.733){
    let polished=smoothstep(.06,.42,abs(n.y));
    let steel=sky*(.016+.08*polished+glint*(.15+.54*polished));
    let seam=1.-smoothstep(.005,.012,abs(h+.155));
    return steel*select(.35,1.,h> -.136)+seam*amber*(.06+.82*smoothstep(.93,.99,cos(12.*a)));
  }

  // Calibrated scale in a recessed channel. Filter both edges of the ticks.
  if(r>2.427){
    let ring=1.-smoothstep(.001,.005+dr,abs(r-2.686));
    let minor=abs(fract(a*19.09859+.5)-.5)*.05236;
    let major=abs(fract(a*3.81972+.5)-.5)*.2618;
    let primaryTick=1.-smoothstep(.003,.006+da,major);
    let width=max(.0025,da);
    let ink=1.-smoothstep(.0,width+.0025,minor);
    let tick=max(primaryTick,ink*.62*min(1.,.005/width))*smoothstep(2.55-dr-.09*primaryTick,2.55+dr-.09*primaryTick,r)
        *(1.-smoothstep(2.651-dr,2.651+dr,r));
    let datum=smoothstep(.995,.999,cos(6.*a));
    return sky*(.012+.12*glint+.23*ring)+tick*mix(vec3f(.81,.845,.84),amber,datum);
  }

  // Ground the chassis and both axles without overlapping shadow planes.
  let car=p.xz/vec2f(1.95,mix(.91,.42,pose.z));
  let wheel=(abs(p.xz)-pose.xy)/vec2f(.21,.146+.038*pose.z);
  let d=dot(wheel,wheel);
  let contact=(1.-.94*exp(-d))*(1.-.62*exp(-.23*d));
  let occlusion=(1.-.78*exp(-dot(car*car,car*car)))*contact;
  let shadow=mix(1.,occlusion,smoothstep(-.13,.24,pose.w-p.z));
  let lathe=.002*cos(280.*r)*(1.-smoothstep(.005,.018,dr));
  let rim=smoothstep(2.377,2.418,r);
  let distanceToBeam=abs(p.z-pose.w);
  let scan=amber*(.39*exp(-75.*distanceToBeam)+.046*exp(-9.*distanceToBeam));
  return (sky*(.034+.061*glint+lathe+rim*(.09+.43*glint))+scan)*shadow;
}`)

function gantries(scene){
  const frame=[],lights=[]
  const dummy=new T.Object3D()
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12+.14,x=Math.sin(a),z=Math.cos(a)
    function part(batch,r,y,u,w,h,d,color){
      dummy.position.set(x*r+z*u,y,z*r-x*u)
      dummy.rotation.y=a
      dummy.scale.set(w,h,d)
      dummy.updateMatrix()
      batch.push([dummy.matrix.clone(),new T.Color(color)])
    }
    part(frame,12,0,0,.32,16,.44,0x344455)
    part(frame,11.55,-2.42,0,3.06,.56,.3,0x202e3b)
    part(frame,11.4,-2.04,0,3.01,.062,.15,0x61748b)
    if(i%4===0){
      part(frame,11.63,.75,0,1.08,9,.45,0x16202d)
      part(frame,11.37,.74,-.43,.08,9,.21,0x97a9bc)
      part(lights,11.35,1.22,.04,.18,5.32,.12,0xdceafa)
      part(lights,11.35,1.22,.27,.038,5.32,.12,0x7999b7)
    }
    for(let j=0;j<3;j++) part(lights,11.36,-2.28,.87+.112*j,.063,.039,.12,0xff7226)
  }
  for(const [parts,material] of [[frame,new T.MeshStandardMaterial({roughness:.42,metalness:.52})],
      [lights,new T.MeshBasicMaterial()]]){
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),material,parts.length)
    parts.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
    scene.add(mesh)
  }
}

export function addStand(scene){
  const profile=[
    [0,-.46],[2.52,-.46],[2.56,-.42],[2.56,-.232],
    [2.713,-.211],[2.743,-.187],[2.743,-.13],[2.78,-.115],
    [2.78,-.038],[2.744,0],[2.721,0],[2.701,-.014],
    [2.447,-.014],[2.424,0],[2.39,0],[0,0]
  ].map(([r,y])=>new T.Vector2(r,y))
  const pose=uniform(new T.Vector4(1.47,.802,0,2))
  const material=new T.MeshBasicNodeMaterial()
  material.colorNode=finish(positionWorld,normalWorld,cameraPosition,pose)
  const platter=new T.Mesh(new T.LatheGeometry(profile,192),material)
  platter.position.y=top
  scene.add(platter)
  gantries(scene)
  return (seconds,phase,cut=2)=>{
    pose.value.set(1.47-.19*phase,.802*(1-phase)**2*(1+2*phase),phase,cut)
  }
}
