// Translate the camera, a mirrored carrier and a depth reference together.
// At these coordinates a single float32 world-space step spans the proxy.
import * as T from 'three/webgpu'
import {bool,context,highpModelViewMatrix} from 'three/tsl'
import {sphere} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'

export async function checkPrecision(renderer,ctx){
  const scene=new T.Scene(),stage=new T.Group(),rig=new T.Group(),carrier=new T.Group()
  const perspective=new T.PerspectiveCamera(47,1,.05,50)
  const parallel=new T.OrthographicCamera(-1,1,1,-1,.05,50)
  parallel.position.z=perspective.position.z=4
  rig.rotation.set(.21,-.34,.13)
  rig.add(perspective,parallel)
  scene.add(stage)
  stage.add(rig,carrier)
  carrier.rotation.set(.38,.22,-.41)
  const mesh=createSDFMesh(sphere(.58).translate(.16,.09,.06),{radius:1})
  mesh.rotation.set(.27,-.36,.53)
  mesh.material.maskNode=bool(true) // A caller's mask must not replace hit clipping.
  mesh.material.emissiveNode=mesh.hitPositionNode.mul(.3).add(mesh.material.normalNode.mul(.18)).add(.45)
  carrier.add(mesh)
  const plane=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicNodeMaterial({color:0x0000ff}))
  plane.material.contextNode=context({modelViewMatrix:highpModelViewMatrix})
  const picker=await mesh.createPicker(renderer.backend.device)
  const pointer=new T.Raycaster()
  renderer.setSize(65,65)
  function pixels(camera){
    renderer.render(scene,camera)
    ctx.clearRect(0,0,65,65)
    ctx.drawImage(renderer.domElement,0,0)
    return ctx.getImageData(0,0,65,65).data
  }
  try{
    // The center ray enters the rotated proxy by depth 3. The entire
    // sphere is beyond 3.2. Only the actual hit should be clipped.
    const center=(65*32+32)*4
    for(const camera of [perspective,parallel]){
      camera.far=3.1
      camera.updateProjectionMatrix()
      if(pixels(camera)[center]) throw Error(camera.type+' drew a hit beyond the far plane')
      camera.far=50
      camera.updateProjectionMatrix()
      if(!pixels(camera)[center]) throw Error(camera.type+' lost a visible hit')
    }
    // Switch back on the same mesh. Only off-center samples distinguish
    // parallel rays from rays diverging from a perspective camera.
    for(const camera of [perspective,parallel,perspective])for(const sign of [-1,1]){
      camera.add(plane)
      plane.renderOrder=sign
      carrier.scale.set(sign*1.23,.83,.87)
      const dx=sign*7,pixel=(65*32+32+dx)*4
      let reference
      for(const far of [false,true]){
        stage.position.set(2**25,-(2**24),2**26).multiplyScalar(far?1:0)
        plane.visible=false
        const image=pixels(camera)
        pointer.setFromCamera({x:2*dx/65,y:0},camera)
        const hit=await picker(pointer.ray)
        if(!hit) throw Error('Missing off-axis pick')
        const n=hit.normal.transformDirection(camera.matrixWorldInverse).toArray()
        const color=new T.Color(...hit.local.point.map((x,i)=>.45+.3*x+.18*n[i])).convertLinearToSRGB()
        if(color.toArray().some((v,i)=>Math.abs(image[pixel+i]-255*v)>2))
          throw Error(camera.type+' local point or normal disagrees with picker')
        if(reference){
          let changed=0
          for(let i=0;i<image.length;i++) if(Math.abs(image[i]-reference[i])>2) changed++
          if(changed>12) throw Error('Large translation changed '+changed+' channels')
        }
        reference=image
        plane.visible=true
        for(const offset of [-.05,.05]){
          plane.position.z=camera.worldToLocal(hit.point.clone()).z+offset
          if((pixels(camera)[pixel+2]>245)!==(offset>0)) throw Error(camera.type+' wrong depth under translation')
        }
      }
    }
  }finally{
    picker.dispose()
    mesh.dispose()
    plane.geometry.dispose()
    plane.material.dispose()
  }
}
