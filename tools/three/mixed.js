import * as T from 'three/webgpu'
import {box, sphere, cylinder, wave, input, editable} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'

const params=new URLSearchParams(location.search)
const canvas=document.querySelector('canvas')
const renderer=new T.WebGPURenderer({canvas,antialias:true})
await renderer.init()
if(renderer.coordinateSystem !== T.WebGPUCoordinateSystem) throw Error('Requires WebGPU')
const width=Math.min(1920,Math.max(160,Number(params.get('w'))||960))
renderer.setSize(width,width*5/8,false)
const scene=new T.Scene()
scene.background=new T.Color(0x121625)
const camera=new T.PerspectiveCamera(34,1.6,.1,40)
const key=new T.DirectionalLight(0xffedcb,4.4)
key.position.set(-4,7,3)
const edge=new T.DirectionalLight(0x9cefff,4)
edge.position.set(4,2,-3)
scene.add(key,edge,new T.HemisphereLight(0xe1f4ff,0x9a7683,1.65))

const stock=box(1.82,1.82,1.82,.23).material('#049691',.21)
const drill=cylinder(.465,3.4).material('#ffda85',.28)
const holes=drill.rotateX(Math.PI/2).union(drill.rotateZ(Math.PI/2)).union(drill,.085)
const cut=sphere(.81).material('#ea5724',.22).translate(wave(-1.8,1.8,4),input(0),.64)
const block=stock.subtract(holes,.065).subtract(cut,.11)
const tool=editable(block,{capacity:128,cutColor:'#fc8531'})
const body=createSDFMesh(tool.solid,{radius:1})
const cradle=new T.Group()
cradle.position.y=.19
cradle.add(body)
scene.add(cradle)
const metal=(color,metalness=.27)=>new T.MeshStandardMaterial({color,roughness:.22,metalness})
const disc=(r,h,y,color)=>{
  const mesh=new T.Mesh(new T.CylinderGeometry(r,r,h,96),metal(color))
  mesh.position.y=y
  scene.add(mesh)
}
disc(2.18,.24,-1.25,0x26364a)
disc(2.19,.038,-1.18,0xe9a553)
disc(2.02,.07,-1.103,0x354458)
const ring=new T.Mesh(new T.TorusGeometry(1.81,.023,12,128),metal(0xffc16b))
ring.rotation.x=Math.PI/2
ring.position.y=-1.063
scene.add(ring)

// A rounded rectangular path. One straight crosses the bore and the
// return straight goes around the outside of the object.
const path=new T.CurvePath()
const v=(x,z)=>new T.Vector3(x,0,z)
path.add(new T.LineCurve3(v(0,-1.04),v(0,1.04)))
path.add(new T.CubicBezierCurve3(v(0,1.04),v(0,2.23),v(1.48,2.23),v(1.48,1.04)))
path.add(new T.LineCurve3(v(1.48,1.04),v(1.48,-1.04)))
path.add(new T.CubicBezierCurve3(v(1.48,-1.04),v(1.48,-2.23),v(0,-2.23),v(0,-1.04)))
const track=new T.Mesh(new T.TubeGeometry(path,156,.023,8,true),metal(0x23c2bc))
const beads=new T.InstancedMesh(new T.SphereGeometry(.148,32,20),metal(0xffffff,.24),20)
for(let i=0;i<beads.count;i++) beads.setColorAt(i,new T.Color(i%5===0?0xffe2a0:0xe94812))
// The entire track and bead radius fit this sphere at every pose.
beads.boundingSphere=new T.Sphere(new T.Vector3(),3)
cradle.add(track,beads)
const m=new T.Matrix4()
function draw(t){
  const a=t*Math.PI/2
  body.setTime(t)
  body.controls.x=.6+.18*Math.cos(2*a)
  body.rotation.z=.51*Math.sin(a)
  cradle.rotation.y=.35-.65*Math.sin(a)
  camera.position.set(2.8*Math.cos(a),2.28-.76*Math.cos(a),6.44)
  camera.lookAt(.2,-.12,0)
  for(let i=0;i<beads.count;i++) {
    const p=path.getPoint((i/beads.count+t/4)%1)
    beads.setMatrixAt(i,m.makeTranslation(p.x,p.y,p.z))
  }
  beads.instanceMatrix.needsUpdate=true
  renderer.render(scene,camera)
}
if(params.has('capture')){
  document.getElementById('drilling').hidden=true
  window.snap=t=>{draw(t);return canvas.toDataURL('image/png').split(',')[1]}
} else {
  const play=document.getElementById('play')
  let running=!matchMedia('(prefers-reduced-motion: reduce)').matches
  let time=0,last
  function label(){play.textContent=running?'Pause':'Play'}
  play.onclick=()=>{running=!running;last=undefined;label()}
  label()
  draw(time)
  renderer.setAnimationLoop(ms=>{
    if(!running)return
    if(last!==undefined)time=(time+.001*(ms-last))%4
    last=ms
    draw(time)
  })
  // An edit can be followed by Pause before the next animation frame.
  enableDrilling(()=>draw(time)).catch(error=>document.getElementById('status').textContent=error.message)
}

// A click can land while the cradle is rotating. Compare SDF and raster
// distances at dispatch, then carve in the block's local coordinate system.
async function enableDrilling(redraw){
  const pick=await body.createPicker(renderer.backend.device)
  const pointer=new T.Raycaster()
  const status=document.getElementById('status')
  const undo=document.getElementById('undo')
  const reset=document.getElementById('clear')
  let pending=false
  function refresh(message){
    pending=false
    if(!message)redraw()
    undo.disabled=reset.disabled=!tool.count
    status.textContent=message??('Cuts · '+tool.count)
  }
  status.textContent='Ready'
  undo.onclick=()=>{tool.undo();refresh()}
  reset.onclick=()=>{tool.clear();refresh()}
  canvas.onclick=async e=>{
    if(pending)return
    if(tool.count===tool.capacity)return refresh('Cut limit reached · Undo or Clear')
    pending=undo.disabled=reset.disabled=true
    status.textContent='Picking…'
    const rect=canvas.getBoundingClientRect()
    pointer.setFromCamera({
      x:2*(e.clientX-rect.left)/rect.width-1,
      y:1-2*(e.clientY-rect.top)/rect.height
    },camera)
    try {
      const closest=pointer.intersectObjects([track,beads])[0]
      const hit=await pick(pointer.ray)
      if(!hit||closest&&closest.distance<hit.distance)return refresh('Aim at an exposed face')
      tool.carve(hit.local.point,.18)
      refresh()
    }catch(error){refresh(error.message)}
  }
  window.addEventListener('pagehide',e=>{if(!e.persisted)pick.dispose()})
}
