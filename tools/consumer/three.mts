import {createSDFMesh} from 'three-sdf/mesh'
import {Scene} from 'three/webgpu'
import {scene} from './core.mjs'

const mesh=createSDFMesh(scene)
const world=new Scene()
world.add(mesh)
mesh.controls.x=.3
mesh.setTime(.1)
if(mesh.parent!==world)throw Error('Three did not attach the proxy')
world.remove(mesh)
mesh.dispose()

// Type-check the asynchronous use site without requesting a GPU in Node.
export async function pick(mesh: import('three-sdf/mesh').SDFMesh, device: GPUDevice, ray: import('three/webgpu').Ray) {
  const cast=await mesh.createPicker(device)
  try {
    const hit=await cast(ray)
    if(hit && hit.point.distanceTo(ray.origin)>hit.distance+.01)throw Error('Invalid pick')
    const [a]=await cast.batch([ray])
    return a?.local.material
  } finally {cast.dispose()}
}
