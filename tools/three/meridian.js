// Meridian. Scan a moving solid in an instrumented Three.js test stand.
import * as T from 'three/webgpu'
import {cameraPosition,cameraViewMatrix,positionLocal,screenUV,uniform,vec3,wgslFn} from 'three/tsl'
import {platformY,updateVehicle} from '../../examples/vehicle.js'
import {specimen,scanPose} from './meridian-model.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {hybrid} from './hybrid.js'
import {addStand} from './meridian-stage.js'

// Studio strips reflected in the shell. Across the cut, switch to a copper
// section with a fine hatch in local units, independent of the camera orbit.
const coat=wgslFn(`
fn metrology(p:vec3f,nv:vec3f,eye:vec3f,view:mat4x4f,base:vec3f,z:f32)->vec3f{
  let n=normalize((vec4f(nv,0.)*view).xyz);
  let v=normalize(eye-p);
  let r=reflect(-v,n);
  let edge=pow(1.-clamp(dot(v,n),0.,1.),3.);
  let curve=.68*r.y+.24*r.x+.06*p.x;
  let strip=1.-smoothstep(.048,.093,abs(curve-.264));
  let soft=1.-smoothstep(.12,.2,abs(r.x+.53-.09*r.z));
  let chrome=vec3f(.84,.94,1.)*(.72*strip+.41*soft+.09*max(0.,n.y));
  let metal=.052+.92*base;
  let band=vec3f(.98,.37,.074)*exp(-47.*abs(r.y+.12));
  let shell=(chrome+band)*(metal+edge*.62);
  let d=abs(z-p.z);
  let beam=vec3f(2.76,.31,.016);
  if(d<.003 && n.z>.75){
    let hatch=smoothstep(-.14,.35,sin(101.*(p.x+p.y)));
    let grid=smoothstep(.92,.994,max(cos(25.133*p.x),cos(25.133*p.y)));
    return vec3f(.063,.006,.002)+beam*(.125+.083*hatch+.11*grid);
  }
  return shell+beam*(.66*exp(-180.*d)+.028*exp(-13.*d));
}`)

export default hybrid('Meridian','Scan depth',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(31.6,1.6,.05,60)
  const focus=new T.Vector3(0,.09,0)
  scene.backgroundNode=wgslFn(`
fn studioWall(uv:vec2f)->vec3f {
  let q=(uv-.5)*vec2f(1.6,1.);
  return vec3f(.004,.008,.014)+vec3f(.055,.094,.143)*exp(-4.5*dot(q,q));
}`)(screenUV)
  const key=new T.DirectionalLight(0xfff0db,2.8)
  key.position.set(-3,6,3)
  const fill=new T.DirectionalLight(0xa3d7ff,2.6)
  fill.position.set(2,4,-5)
  scene.add(key,fill,new T.HemisphereLight(0xffffff,0x8c90ac,.9))
  const stand=addStand(scene)
  const {solid,setDepth}=specimen()
  let phase
  const car=createSDFMesh({
    solid,
    update(t,v){updateVehicle(t,v);phase=v[0]}
  },{radius:2.82,steps:240})
  // Begin on a padded box enclosing the spray and both complete axles.
  car.geometry.scale(2.62/2.82,1.42/2.82,1.4/2.82).translate(0,.48,0)
  const depth=uniform(0),m=car.material
  // No material survives in front of the cut. Bring that proxy face to
  // the scanner, leaving a small margin above the hit tolerance.
  m.positionNode=vec3(positionLocal.xy,positionLocal.z.min(depth.add(.001)))
  m.emissiveNode=m.emissiveNode.add(coat(car.hitPositionNode,m.normalNode,cameraPosition,
    cameraViewMatrix,m.colorNode,depth))
  scene.add(car)
  // The section mark crosses behind each surviving tyre. Its occlusion
  // comes from the same depth buffer as the vehicle.
  const line=new T.Mesh(new T.BoxGeometry(2,.008,.014),new T.MeshBasicMaterial({color:0xffbc86}))
  line.position.y=platformY+.006
  scene.add(line)
  function animate(seconds,bias){
    const t=seconds===6?6:seconds%6
    car.setTime(t)
    const {z,angle,distance,height}=scanPose(t,phase,bias)
    depth.value=line.position.z=z
    line.scale.x=Math.sqrt(2.69**2-z*z)
    setDepth(z)
    stand(t,phase,z)
    camera.position.set(-distance*Math.sin(angle),height,distance*Math.cos(angle))
    camera.lookAt(focus)
    return focus
  }
  // Keep the eye above the opaque turntable when dragging down.
  function adjustOrbit(orbit){
    orbit.phi=Math.min(orbit.phi,Math.PI/2-.04)
  }
  return {scene,camera,animate,adjustOrbit,orbitHalfExtent:2.91}
})
