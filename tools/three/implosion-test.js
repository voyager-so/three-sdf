import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Matrix4,PerspectiveCamera,Scene,Vector3} from 'three/webgpu'
import {dustMap,implosion} from './implosion.js'
import {towers} from './sever.js'

test('the pressure wave rewinds and delayed chips shrink before the cutoff',()=>{
  const camera=new PerspectiveCamera()
  camera.position.set(-2,1.5,8)
  camera.lookAt(0,0,0)
  const map=dustMap()
  for(const tower of towers){
    const scene=new Scene()
    const render=implosion(scene,tower,map)
    const [dust,chips]=scene.children
    const radius=.6726,normal=new Vector3(0,1,0)
    const contact=Math.sqrt(2*radius/3.6)
    const split={normal,offset:1.15,radius}
    function sample(age){
      render(split,age,age-contact)
      if(dust.visible)dust.onBeforeRender(null,scene,camera)
      return scene.children.map(mesh=>mesh.visible?[
        mesh.instanceMatrix.array.slice(0,16*mesh.count),
        mesh.instanceColor.array.slice(0,3*mesh.count),
        mesh.material.opacity
      ]:null)
    }
    assert.deepEqual(sample(contact),[null,null])
    const burst=sample(contact+.32)
    assert.ok(burst.every(Boolean))
    sample(2.39999)
    const pos=new Matrix4(),size=new Vector3()
    for(let i=0;i<chips.count;i++){
      chips.getMatrixAt(i,pos)
      assert.ok(size.setFromMatrixScale(pos).length()<.00001)
    }
    assert.deepEqual(sample(2.4),[null,null])
    assert.deepEqual(sample(Infinity),[null,null])
    assert.deepEqual(sample(contact+.32),burst)
    render()
    assert.ok(!dust.visible&&!chips.visible)
  }
})
