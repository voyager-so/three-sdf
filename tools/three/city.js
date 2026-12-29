// Destroy Everything. Each stroke edits the same solid rendered by Three.
import * as T from 'three/webgpu'
import {wgslFn,uv} from 'three/tsl'
import {editable,box,lattice,union} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {hybrid} from './hybrid.js'

const slab=(w,h,d,x,y,z,color='#253361')=>box(w,h,d,.015).translate(x,y+h/2,z).material(color,.37,.31)
const block=union(
  slab(.87,3.27,.87,-.53,-2,-.53),
  slab(.65,3.49,.62,-.53,-2,-.53),
  slab(.055,3.88,.055,-.58,-2,-.53,'#18faff'),
  slab(.78,1.47,.92,.54,-2,-.56,'#411764'),
  slab(.91,2.3,.69,.57,-2,.57,'#1d2152'),
  slab(.48,2.67,.57,.41,-2,.57),
  slab(.75,.94,.81,-.57,-2,.55,'#35184c')
)
const towers=union(
  lattice(block,[2.6,0,2.6],[3,1,3]),
  slab(1.29,4.31,1.29,0,-2,0),slab(.74,4.83,.94,0,-2,0),
  slab(.11,5.28,.11,0,-2,0,'#18faff'),
  slab(8,.28,8,0,-2.26,0,'#101328')
)
const windows=wgslFn(`
fn windows(p:vec3f,c:vec3f)->vec3f {
  if(c.r>.83){return vec3f(2.2,.11,.009)*(.69+.31*cos(p.y*200.));}
  if(c.g>.61){return vec3f(.07,1.,1.);}
  let q=vec2f(p.x+p.z,p.y)*vec2f(7.,11.);
  let f=fract(q);
  let seed=fract(sin(dot(floor(q),vec2f(72.1,7.277)))*581.61);
  let tint=mix(vec3f(.02,.73,1.),vec3f(1.,.17,.47),step(.6,fract(dot(floor(p.xz*1.6),vec2f(.16,.7)))));
  let bands=step(.91,fract(p.y*2.1+.128));
  let lit=step(.57,seed)*step(.32,f.x)*step(.52,f.y);
  let lines=abs(fract(p.xz/2.6+.5)-.5);
  if(p.y < -1.973){ return vec3f(.97,.12,.35)*step(.491,max(lines.x,lines.y)); }
  return tint*((lit*seed*1.32+.17*bands)*smoothstep(-2.65,1.32,p.y));
}`)
const sunset=wgslFn(`
fn sunset(q:vec2f)->vec3f {
  let p=(q-.5)*vec2f(1.6,1.);
  let d=length(p-vec2f(.475,.254));
  let sky=mix(vec3f(.003,.002,.029),vec3f(.37,.018,.152),exp(-6.*abs(p.y-.05)));
  let sun=mix(vec3f(1.,.029,.18),vec3f(1.,.76,.18),smoothstep(.05,.34,p.y));
  let stripe=step(.3-p.y,fract(p.y*58.));
  let stars=step(.997,fract(sin(dot(floor(p*320.),vec2f(12.9898,78.233)))*215.57));
  return sky+sun*(.27*exp(-9.*d)+stripe*(1.-smoothstep(.153,.155,d)))+stars*.18;
}`)

export default hybrid('Destroy Everything','Blast radius',()=>{
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1.6,.05,150)
  const editor=editable(towers,{capacity:128,cutColor:'#ff5223',roughness:.36})
  const city=createSDFMesh(editor.solid,{radius:4.08,steps:128})
  city.material.emissiveNode=windows(city.hitPositionNode,city.material.colorNode)
  scene.fog=new T.Fog(0x602457,10,23)
  const sun=new T.DirectionalLight(0xff367a,2.6)
  sun.position.set(-3,6,-4)
  const sky=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicNodeMaterial())
  sky.material.colorNode=sunset(uv())
  sky.position.z=-70
  sky.material.fog=false
  camera.add(sky)
  scene.add(city,sun,new T.HemisphereLight(0x91cfff,0xfc38be,.7),camera)
  const beams=[
    [[-6,2.9,2],[6,-1.8,-2],.6],
    [[3,5,5],[-3,-2.6,-5],.82],
    [[-5,-.67,-5],[5,-.46,5],.72],
    [[0,5,0],[0,-4,0],1.28],
    [[-6,1,-2.82],[6,-1,-2.82],.96]
  ]
  const glow=new T.Group()
  for(const [radius,opacity] of [[1,.1],[.5,.27],[.125,1]]){
    glow.add(new T.Mesh(new T.CylinderGeometry(radius,radius,1,32),
      new T.MeshBasicMaterial({color:opacity===1?0xfff8d8:0xff431b,transparent:true,opacity,
        depthWrite:false,blending:T.AdditiveBlending})))
  }
  scene.add(glow)
  const sparks=new T.InstancedMesh(new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({color:0xffd37f}),190)
  sparks.frustumCulled=false
  scene.add(sparks)
  const spark=new T.Object3D()
  const axis=new T.Vector3(0,1,0)
  let manual=false,last='',size=1
  const actions={
    fire(x,y){
      const caster=new T.Raycaster()
      caster.setFromCamera({x,y},camera)
      const {ray}=caster
      if(editor.count>=128) return
      manual=true
      editor.carve(ray.origin.toArray(),size*.53,ray.at(40,new T.Vector3()).toArray())
    },
    undo(){if(editor.undo())manual=true},
    redo(){if(editor.redo())manual=true},
    clear(){manual=true;editor.clear()},
    replay(){manual=false;last=''}
  }
  return {scene,camera,actions,animate(t,radius){
    size=radius
    const phase=(t%6)*.96-.46, count=Math.min(beams.length,Math.max(0,Math.ceil(phase)))
    const progress=1-Math.pow(1-T.MathUtils.clamp((phase-count+1)*2.15,0,1),3)
    const hash=[count,progress,size].join('/')
    if(!manual && last!==hash){
      editor.clear()
      beams.slice(0,count).forEach(([a,b,r],i)=>editor.carve(a,r*size*(i===count-1?Math.max(.001,progress):1),b))
      last=hash
    }
    glow.visible=!manual&&count>0&&progress<1
    if(glow.visible){
      const [a,b,r]=beams[count-1], from=new T.Vector3(...a),to=new T.Vector3(...b)
      glow.position.lerpVectors(from,to,.5)
      glow.quaternion.setFromUnitVectors(axis,to.clone().sub(from).normalize())
      const w=r*size*Math.sin(progress*Math.PI)
      glow.scale.set(w,from.distanceTo(to),w)
    }
    sparks.visible=!manual&&count>0&&phase<count
    if(sparks.visible){
      const [a,b]=beams[count-1],start=new T.Vector3(...a),end=new T.Vector3(...b)
      const dt=phase-count+1
      for(let i=0;i<sparks.count;i++){
        const v=i*2.39996
        spark.position.lerpVectors(start,end,.18+.64*(i*13%127)/127)
        spark.position.x+=dt*3.4*Math.sin(v)
        spark.position.y+=dt*(2.6+3*Math.cos(i*13)-6*dt)
        spark.position.z+=dt*3.4*Math.cos(v)
        spark.scale.setScalar(.031*(1-dt))
        spark.scale.y*=2.6
        spark.rotation.z=v
        spark.updateMatrix()
        sparks.setMatrixAt(i,spark.matrix)
      }
      sparks.instanceMatrix.needsUpdate=true
    }
    const angle=.29+t*.235
    camera.position.set(12.35*Math.sin(angle),3.27-1.92*Math.sin(t*.84),12.35*Math.cos(angle))
    sky.scale.set(73/camera.zoom,45.63/camera.zoom,1)
    const focus=new T.Vector3(0,-.32,0)
    camera.lookAt(focus)
    return focus
  }}
})
