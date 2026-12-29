// A gallery attachment for solids with a moving presentation transform.
// Rendering, picking and mesh export share the same model-local brush table.
import {defineScene,editable} from '../../dist/index.js'
import {createRaycaster} from '../../dist/raycast.js'

const {cos,sin,PI}=Math

// Invert the standalone renderer's Y-up orbit, followed by the model's
// rotation around Y and then Z. Screen coordinates run from -1 to 1.
export function localRay(camera,{yaw=0,pitch=0,zoom=1},[tilt,roll],x,y){
  const {eye,target,fov}=camera
  const [dx,dy,dz]=eye.map((value,i)=>value-target[i])
  const distance=Math.hypot(dx,dy,dz)
  const theta=Math.atan2(dx,dz)+yaw
  const phi=Math.max(-1.5707,Math.min(1.5707,Math.atan2(dy,Math.hypot(dx,dz))+pitch))
  const front=[-sin(theta)*cos(phi),-sin(phi),-cos(theta)*cos(phi)]
  const side=[cos(theta),0,-sin(theta)]
  const up=[-sin(theta)*sin(phi),cos(phi),-cos(theta)*sin(phi)]
  const half=Math.tan(fov*PI/360)/zoom
  const direction=front.map((v,i)=>v+half*(x*1.6*side[i]+y*up[i]))
  const origin=target.map((v,i)=>v-distance*front[i])
  function local([a,b,c]){
    const u=a*cos(roll)+b*sin(roll)
    return [u*cos(tilt)-c*sin(tilt),b*cos(roll)-a*sin(roll),u*sin(tilt)+c*cos(tilt)]
  }
  return {origin:local(origin),direction:local(direction)}
}

export async function drillModel(renderer,scene,body,present,angles,exportRadius,options){
  const edit=editable(body,{capacity:128,cutColor:'#ffae49',metallic:.76,roughness:.24})
  const controls=[...scene.controls,{label:'Drill radius',min:.06,max:.42,value:.17}]
  const {shader,shapeData,tables,...settings}=scene
  const display=defineScene({...settings,controls,solid:present(edit.solid)})
  const render=await renderer.compile(display,options)
  const radius=2.1
  let pick
  try {
    options?.signal?.throwIfAborted()
    pick=await createRaycaster(renderer.device,edit.solid,{radius,steps:192})
  } catch(error) {
    render.dispose()
    throw error
  }
  let view,pending
  function snapshot(time,inputs){
    // Match the renderer's defaults and limits for partial input arrays.
    const values=controls.map(({min,max,value},i)=>
      Math.max(min,Math.min(max,inputs?.[i]??value)))
    return {solid:edit.solid,radius:exportRadius??radius,time,values}
  }
  function prepare(time,options={}){
    draw.model=snapshot(time,options.values)
    view={camera:scene.camera(time),rotation:angles(time),options}
  }
  function draw(time,options={}){
    prepare(time,options)
    return render(time,{...options,values:[...draw.model.values,...view.rotation]})
  }
  function cancelPick(){pending=undefined}
  draw.prepare=prepare
  draw.snapshot=snapshot
  draw.controls=controls
  draw.actions={
    hint:'Tap the model to drill · Drag to orbit',
    miss:'Aim at solid material inside the ring',
    cancelPick,
    get count(){return edit.count},
    get full(){return edit.count===edit.capacity},
    async fire(x,y){
      if(!view||pending||this.full)return false
      const model=draw.model
      const {origin,direction}=localRay(view.camera,view.options,view.rotation,x,y)
      pending=origin
      try {
        const hit=await pick(origin,direction,model)
        if(!hit||pending!==origin)return false
        const reach=2*radius/Math.hypot(...direction)
        const end=hit.point.map((value,i)=>value+reach*direction[i])
        edit.carve(origin,model.values[1],end)
        return true
      } finally {
        if(pending===origin)cancelPick()
      }
    },
    undo(){cancelPick();edit.undo()},
    redo(){cancelPick();edit.redo()},
    clear(){cancelPick();edit.clear()}
  }
  draw.dispose=()=>{cancelPick();pick.dispose();render.dispose()}
  return draw
}
