// Copied outside the repo by test:package to exercise the actual tarball.
import {createRenderer,defineScene,sphere,box,morph,input,editable,type SceneOptions,type DefinedScene} from 'three-sdf'
import {bakeMeshAsync,writeGridSTLAsync} from 'three-sdf/stl/async'
import {readBinarySTL,fromGrid,bakeMesh,type GridLayout} from 'three-sdf/stl'
import {sampleGrid,extractMesh,writeBinarySTL} from 'three-sdf/extract'
import {createFramePacer} from 'three-sdf/realtime'
import {createRaycaster} from 'three-sdf/raycast'

const pace=createFramePacer({fps:30})
if(!pace.next(0,960))throw Error('Expected the first frame')
pace.completed(14)

const edit=editable(morph(sphere(.8),box(1,1,1),input(0)))
const options:SceneOptions={
  title:'Sample',radius:2,duration:2,solid:edit.solid,
  camera:()=>({eye:[0,0,4],target:[0,0,0],fov:45})
}
export const scene:DefinedScene=defineScene(options)
function rejectCompiledFields(){
  // @ts-expect-error A compiled scene is not an options bag.
  defineScene(scene)
  // @ts-expect-error Only the compiler supplies storage.
  defineScene({...options,shapeData:new Float32Array(4)})
  // @ts-expect-error Only the compiler supplies table bindings.
  defineScene({...options,tables:[]})
}
if(!scene.shader.includes('fn map('))throw Error('Expected a compiled field')

// Type-check the GPU and browser-only worker calls without creating a device.
export async function sample(device:GPUDevice){
  const pick=await createRaycaster(device,scene.solid,{radius:2})
  try {
    const [hit]=await pick.batch([{origin:[2,0,0],direction:[-1,0,0]}])
    if(hit)edit.carve(hit.point,.2)
  } finally {pick.dispose()}
  const grid=await sampleGrid(device,scene.solid,{radius:2})
  const file=writeBinarySTL(extractMesh(grid,{method:'cubes'}))
  const triangles=readBinarySTL(file)
  const layout:GridLayout=bakeMesh(triangles)
  const model=await bakeMeshAsync(triangles,{layout})
  return {solid:fromGrid(model),stl:await writeGridSTLAsync(model,{method:'cubes'})}
}

export async function expose(canvas:HTMLCanvasElement,signal?:AbortSignal){
  const renderer=await createRenderer(canvas)
  try {
    const draw=await renderer.compile({...scene,lens:{bloom:.15}},{signal})
    draw.shutter(.1,.12,8,{quality:1})
    await renderer.device.queue.onSubmittedWorkDone()
  } finally {renderer.dispose()}
}
