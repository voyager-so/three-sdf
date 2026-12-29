// Loaded in the browser by test.js. Not a standalone test.
import {Group, Matrix3, Ray, Vector3} from 'three/webgpu'
import {defineScene, editable, input, sphere} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'

export async function checkPicker(device){
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const near=(v,w)=>v.distanceTo(w)<.003
  const stock=editable(sphere(.6).translate(input(0),0,0),{capacity:4})
  let updates=0
  const mesh=createSDFMesh(defineScene({
    title:'Pick',duration:1,radius:2,solid:stock.solid,
    controls:[{label:'Offset',value:.25,min:-1,max:1}],
    update(t,values){updates++;values[0]+=t},
    camera:()=>({eye:[0,0,6],target:[0,0,0],fov:35})
  }))
  const parent=new Group()
  parent.add(mesh)
  parent.rotation.set(.3,-.7,.8)
  parent.position.set(9,-3,4)
  parent.scale.set(1.7,.4,-.5)
  mesh.rotation.y=.25
  mesh.setTime(.25)
  const cast=await mesh.createPicker(device)
  try{
    const expected=new Vector3(.8,.4,Math.sqrt(.11))
    const normal=expected.clone().sub(new Vector3(.5,0,0)).normalize()
    const ray=new Ray(expected.clone().addScaledVector(normal,4),normal.clone().negate())
    parent.updateMatrixWorld()
    const transform=mesh.matrixWorld.clone()
    ray.applyMatrix4(transform)
    const worldPoint=expected.clone().applyMatrix4(transform)
    const worldNormal=normal.applyNormalMatrix(new Matrix3().getNormalMatrix(transform))
    const distance=ray.origin.distanceTo(worldPoint)
    const miss=new Ray(ray.origin.clone(),ray.direction.clone().negate())
    const query=cast.batch([miss,ray])
    // Mutate the scene, controls and reused pointer before readback.
    ray.origin.set(0,0,0)
    parent.position.x=100
    mesh.controls.x=-.75
    mesh.setTime(0)
    const [empty,hit]=await query
    check(!empty&&hit?.object===mesh,'Missing target or wrong hit order')
    check(near(hit.point,worldPoint)&&near(hit.normal,worldNormal),'Wrong world coordinates')
    check(Math.abs(hit.distance-distance)<.003,'Wrong distance under nonuniform scale')
    check(near(new Vector3(...hit.local.point),expected),'Incorrect local edit point')
    check(updates===2,'Picking re-ran scene.update')

    const eye=new Vector3(-.75,0,4)
    const probe=new Ray(eye,new Vector3(0,0,-1))
    // Intentionally leave the parent matrix stale before submitting.
    probe.applyMatrix4(transform.setPosition(parent.position))
    const before=cast(probe)
    stock.carve([-.75,0,1],.3,[-.75,0,-1])
    const after=cast(probe)
    check(await before && !await after,'Stale transform or edit')
    parent.scale.y=0
    const error=await cast(probe).catch(e=>e)
    check(error instanceof RangeError,'Accepted a singular transform')
    parent.scale.y=.4
    stock.undo()
    const inFlight=cast(probe)
    cast.dispose()
    cast.dispose()
    check(await inFlight,'Disposal invalidated a submitted readback')
    const closed=await cast(probe).catch(e=>e)
    check(closed instanceof Error&&/disposed/.test(closed.message),'Accepted a query after disposal')
  } finally {cast.dispose();mesh.dispose()}
}
