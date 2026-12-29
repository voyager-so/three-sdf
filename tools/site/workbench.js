import * as T from 'three/webgpu'
import {box,cylinder,editable,input,sphere} from 'three-sdf'
import {createSDFMesh} from 'three-sdf/mesh'
import {readBinarySTL,fromGrid} from 'three-sdf/stl'
import {bakeMeshAsync,writeGridSTLAsync} from 'three-sdf/stl/async'
import {sampleGrid} from 'three-sdf/extract'

const $=s=>document.querySelector(s)
const canvas=$('canvas'),size=$('#size'),soft=$('#soft'),message=$('#message')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const hint=(matchMedia('(pointer: coarse)').matches?'Tap':'Click')+' to edit · Drag to orbit'
const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,40)
const axis=new T.Vector3(0,0,1),ray=new T.Raycaster()
const radius=2.1
let renderer,device,part,pick,solid,cutters,bosses,name,units=1,origin
let yaw,pitch,tool='Drill',busy=true,revision=0,down,frame,timer,fast=false
let strokes=[],cursor=0

const steel='#bdd4db',paint='#057888'
const disc=(r,h,b=.04)=>cylinder(r,h,b).rotateX(Math.PI/2)
function link() {
  let body=box(1.24,1.16,.68,.11).material(paint,.34,.32)
  for(const x of [-.93,.93]){
    const r=.72
    const hub=disc(r,.9,.075).material(paint,.34,.32)
      .union(disc(r-.12,.98).material(steel,.26,.55))

    body=body.union(hub.translate(x,0,0),.08)
      .subtract(disc(.44,2).translate(x,0,0).material('#345563',.52,.3),.035)
  }
  return body
}
function flange(){
  return disc(1.17,.45,.08).union(disc(.74,.82),.09)
    .subtract(disc(.4,2),.04).material(paint,.33,.3)
}

const floor=new T.Mesh(new T.PlaneGeometry(200,200),new T.MeshStandardMaterial({color:0x252b33}))
floor.rotation.x=-Math.PI/2
floor.receiveShadow=true
const sun=new T.DirectionalLight(0xfff5e4,3.3)
sun.position.set(-3,6,4)
sun.castShadow=true
sun.shadow.mapSize.set(1024,1024)
Object.assign(sun.shadow.camera,{left:-3,right:3,bottom:-3,top:3,far:15})
sun.shadow.bias=-.0015
sun.shadow.radius=4
const pool=new T.PointLight(0xc3e3ff,22,8)
pool.position.set(-1,2,-1.7)
scene.add(pool)
const rim=new T.DirectionalLight(0xbadfff,1.5)
rim.position.set(2,2,-4)
const pin=new T.Mesh(new T.CylinderGeometry(.13,.13,2.5,64),
  new T.MeshStandardMaterial({color:0xff792c,emissive:0xff5010,roughness:.28}))
pin.rotation.x=Math.PI/2
pin.position.x=-.93
pin.castShadow=true
const cap=new T.Mesh(new T.CylinderGeometry(.155,.155,.1,64),
  new T.MeshStandardMaterial({color:0x485361,metalness:.45,roughness:.28}))
cap.position.y=1.19
pin.add(cap)
const glow=new T.PointLight(0xff752b,2.1,1.8)
glow.position.set(-.93,0,.65)
const ring=new T.Mesh(new T.RingGeometry(.95,1.05,80),
  new T.MeshBasicMaterial({color:0xffda84,depthTest:false,side:T.DoubleSide,transparent:true}))
ring.visible=false
scene.add(floor,sun,rim,pin,glow,ring,new T.HemisphereLight(0xe3f3ff,0xb6a597,1.65))

function draw(moving=false){
  if(moving){
    fast=true
    clearTimeout(timer)
    timer=setTimeout(()=>{fast=false;draw()},140)
  }
  if(frame||!part) return
  frame=requestAnimationFrame(()=>{
    frame=0
    const w=canvas.clientWidth,h=canvas.clientHeight
    // Supersample the still frame. Nothing redraws until the next interaction.
    const scale=fast?Math.min(1,820/w):Math.min(Math.max(2,devicePixelRatio),2880/w)
    const width=Math.round(w*scale),height=Math.round(h*scale)
    if(canvas.width!==width||canvas.height!==height) renderer.setSize(width,height,false)
    const span=Math.max(name==='link'?2.74:name==='load'?3.9:3.45,3.94*h/w)
    camera.top=span/2
    camera.right=camera.top*w/h
    camera.left=-camera.right
    camera.bottom=-camera.top
    camera.updateProjectionMatrix()
    camera.position.setFromSphericalCoords(9,Math.PI/2-pitch,yaw)
    camera.lookAt(0,0,0)
    part.controls.x=+soft.value
    renderer.render(scene,camera)
  })
}

function hide(){
  revision++
  ring.visible=false
}
function controls(){
  for(const el of document.querySelectorAll('button,input')) el.disabled=busy
  $('#undo').disabled=busy||!cursor
  $('#redo').disabled=busy||cursor===strokes.length
  for(const el of [size,soft]) el.previousElementSibling.value=+(el.value*units).toPrecision(3)
}
async function run(task){
  if(busy) return
  busy=true
  hide()
  controls()
  message.textContent=hint
  try { await task() }
  catch(error){ message.textContent=error.message }
  finally { busy=false;controls();draw() }
}
function reset(){
  hide()
  strokes=[]
  cursor=0
  cutters.clear()
  bosses.clear()
  yaw=.46
  pitch=.37
  size.value=size.defaultValue
  soft.value=soft.defaultValue
  message.textContent=hint
  controls()
  draw()
}

async function mount(base,id,bottom,scale=1,center=[0,0,0]){
  // Empty inside the work volume. Separate tools give the whole part a live blend width.
  const seed=sphere(.1).translate(10,0,0)
  const cuts=editable(seed,{addColor:steel}),adds=editable(seed,{addColor:paint,cutColor:steel})
  const model=base.subtract(cuts.solid,input(0)).union(adds.solid,input(0))
  const mesh=createSDFMesh(model,{radius,steps:144})
  mesh.castShadow=mesh.receiveShadow=true
  const probe=await mesh.createPicker(device).catch(error=>{mesh.dispose();throw error})
  pick?.dispose()
  part?.dispose()
  pick=probe
  part=mesh
  cutters=cuts
  bosses=adds
  solid=model
  units=scale
  origin=center
  name=id
  floor.position.y=bottom
  pin.visible=glow.visible=id==='link'
  for(const button of document.querySelectorAll('header section button')) button.ariaPressed=String(button.id===id)
  scene.add(part)
  reset()
}

// Reapply the prefix so one step can update both editable layers.
function stamp({a,b,r,mode},fraction=1){
  if(mode==='Add') bosses.add(a,r*fraction,b)
  else {
    cutters.add(a,r*fraction,b)
    bosses.carve(a,r*fraction,b)
  }
}
function seek(index){
  hide()
  cutters.clear()
  bosses.clear()
  cursor=index
  for(const stroke of strokes.slice(0,index)) stamp(stroke)
  message.textContent=hint
  controls()
  draw()
}
export {camera,pick,ring}
async function hitAt(x,y){
  const rect=canvas.getBoundingClientRect()
  ray.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},camera)
  const blocker=pin.visible?ray.intersectObject(pin)[0]:null
  const hit=await pick(ray.ray)
  return blocker&&blocker.distance<hit?.distance?null:hit
}
async function hover(x,y){
  if(busy) return
  const token=++revision,hit=await hitAt(x,y)
  if(token!==revision) return
  if(!hit&&!ring.visible) return
  ring.visible=!!hit
  if(hit){
    ring.position.copy(hit.point)
    ring.quaternion.setFromUnitVectors(axis,hit.normal)
    ring.scale.setScalar(+size.value)
  }
  draw(true)
}
function edit(x,y){
  run(async()=>{
    const hit=await hitAt(x,y)
    if(!hit) return
    if(cursor===bosses.capacity) throw Error('History full. Undo or reset to continue.')
    const r=+size.value
    const at=d=>hit.point.clone().addScaledVector(hit.normal,d).toArray()
    const a=at(tool==='Drill'?5:tool==='Pocket'?r-.14:0)
    const b=at(tool==='Drill'?-5:tool==='Pocket'?r:r*.32)
    if(tool==='Add'&&[...a,...b].some(v=>Math.abs(v)+r>radius-.09))
      throw Error('Addition would exceed the work volume.')
    const stroke={a,b,r,mode:tool}
    strokes.splice(cursor++,Infinity,stroke)
    const start=performance.now()
    for(;;){
      const t=reduced.matches?1:Math.min(1,(performance.now()-start)/200)
      stamp(stroke,Math.max(.01,t*(2-t)))
      draw(t<1)
      if(t===1) break
      await new Promise(requestAnimationFrame)
      bosses.undo()
      if(tool!=='Add') cutters.undo()
    }
  })
}

canvas.onpointerdown=e=>{
  if(!part||!e.isPrimary||e.button!==0) return
  canvas.setPointerCapture(e.pointerId)
  down={x:e.clientX,y:e.clientY,yaw,pitch}
}
canvas.onpointermove=e=>{
  if(!e.isPrimary) return
  if(!down) return hover(e.clientX,e.clientY)
  const dx=e.clientX-down.x,dy=e.clientY-down.y
  if(!down.drag&&Math.hypot(dx,dy)<5) return
  down.drag=true
  hide()
  yaw=down.yaw-dx*.008
  pitch=T.MathUtils.clamp(down.pitch+dy*.008,.13,1.5)
  draw(true)
}
canvas.onpointerup=e=>{
  if(!e.isPrimary) return
  if(down&&!down.drag&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5) edit(e.clientX,e.clientY)
  down=null
}
canvas.onlostpointercapture=()=>{down=null}
canvas.onpointerleave=()=>{hide();draw()}
let aim
canvas.onfocus=()=>{
  const {left,top,width,height}=canvas.getBoundingClientRect()
  aim=[left+width/2,top+height/2]
  if(canvas.matches(':focus-visible')) hover(...aim)
}
canvas.onblur=()=>{hide();draw()}
canvas.onkeydown=e=>{
  if(e.key==='Enter') return edit(...aim)
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
  if(!delta) return
  e.preventDefault()
  aim=aim.map((v,i)=>v+delta[i]*8)
  hover(...aim)
}
for(const button of document.querySelectorAll('footer button[aria-pressed]')){
  button.onclick=()=>{
    $('footer [aria-pressed=true]').ariaPressed='false'
    button.ariaPressed='true'
    tool=button.textContent
  }
}
size.oninput=soft.oninput=()=>{ controls();hide();message.textContent=hint;draw(true) }
$('#undo').onclick=()=>seek(cursor-1)
$('#redo').onclick=()=>seek(cursor+1)
$('#reset').onclick=reset
$('#link').onclick=()=>run(()=>mount(link(),'link',-.72))
$('#flange').onclick=()=>run(()=>mount(flange(),'flange',-1.17))

function load(file){
  run(async()=>{
    if(file.size>25000084) throw Error('Use a binary STL with up to 500,000 triangles.')
    const mesh=readBinarySTL(await file.arrayBuffer())
    const bounds=new T.Box3().setFromArray(mesh.positions)
    const center=bounds.getCenter(new T.Vector3()).toArray()
    const scale=Math.max(...bounds.getSize(new T.Vector3()).toArray())/2.6
    for(let i=0;i<mesh.positions.length;i++) mesh.positions[i]=(mesh.positions[i]-center[i%3])/scale
    const grid=await bakeMeshAsync(mesh,{resolution:96,onProgress:f=>message.textContent='Loading '+Math.round(f*100)+'%'})
    await mount(fromGrid(grid).material(paint,.52,.25),'load',(bounds.min.y-center[1])/scale,scale,center)
    message.textContent=file.name+' · '+hint
  })
}
const file=$('[type=file]')
$('#load').onclick=()=>file.click()
file.onchange=()=>{if(file.files.length) load(file.files[0]);file.value=''}
window.ondragover=e=>e.preventDefault()
window.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length) load(e.dataTransfer.files[0])}
$('#save').onclick=()=>run(async()=>{
  message.textContent='Sampling solid…'
  const grid=await sampleGrid(device,solid,{radius,resolution:144,values:[+soft.value]})
  message.textContent='Building triangles…'
  grid.spacing*=units
  grid.origin=grid.origin.map((v,i)=>v*units+origin[i])
  const bytes=await writeGridSTLAsync(grid,{method:'cubes'})
  // Report actual mesh dimensions in the source coordinate system.
  const {positions}=readBinarySTL(bytes)
  const dims=new T.Box3().setFromArray(positions).getSize(new T.Vector3())
  message.textContent=dims.toArray().map(x=>+x.toPrecision(3)).join(' × ')+' units · '+(positions.length/9).toLocaleString()+' triangles'
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([bytes],{type:'model/stl'}))
  a.download='three-sdf-'+(name==='load'?'part':name)+'.stl'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
})

function unavailable(){
  busy=true
  controls()
  canvas.hidden=true
  $('#poster').hidden=false
  message.textContent='Workbench needs WebGPU. Use a supported browser over HTTPS or localhost.'
}
async function start(){
  controls()
  if(!navigator.gpu) return unavailable()
  renderer=new T.WebGPURenderer({canvas})
  await renderer.init()
  if(!renderer.backend.isWebGPUBackend) return unavailable()
  device=renderer.backend.device
  device.lost.then(unavailable)
  renderer.shadowMap.enabled=true
  await mount(link(),'link',-.72)
  new ResizeObserver(()=>draw()).observe(canvas)
  busy=false
  controls()
  $('#poster').hidden=true
}
start().catch(error=>{unavailable();message.textContent+=' '+error.message})
