// Complementary cuts into a shared edit table preserve earlier bores, both
// on the standing district and on the falling pieces. No remeshing.
import {Vector3} from 'three/webgpu'
import {cameraPosition,uniform} from 'three/tsl'
import {box,movablePlane,union} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {towers,sever} from './sever.js'
import {dustMap,implosion} from './implosion.js'

const up=[0,1,0],intact=16
export function splitDistrict(scene,edit,models,bounds,light){
  const map=dustMap()
  const pieces=towers.map((tower,i)=>{
    const {cx,cz,x,z,bottom,top}=tower
    const center=new Vector3(cx,(top+bottom)*.5,cz)
    const region=box(2*x,top-bottom,2*z).translate(...center.toArray())
    const base=movablePlane(up,intact),floor=movablePlane(up)
    const piece=edit.applyTo(models[i]).intersect(region).subtract(floor.solid).translate(...center.clone().negate().toArray())
    const half=(top-bottom)*.5+.05
    const crown=createSDFMesh(piece,{radius:half,steps:bounds.steps})
    // The region already clips every cut to this footprint. Tighten just
    // the proxy faces so rays don't traverse a tower-height cube of air.
    crown.geometry.scale((x+.05)/half,1,(z+.05)/half)
    const travel=uniform(new Vector3())
    const plume=implosion(scene,tower,map)
    light(crown,crown.hitPositionNode.add(center),cameraPosition.add(travel))
    crown.visible=false
    scene.add(crown)
    function update(split,now){
      const age=split?(now-split.stroke.fallStart)/1000:Infinity
      crown.visible=false
      if(!split){
        plume()
        return base.set(up,intact)
      }
      const {normal:n,offset,radius}=split
      base.set(n.toArray(),offset)
      // Lose momentum on impact, then crush floors under reduced acceleration.
      const {contact}=split
      const crush=Math.max(0,age-contact)
      const drop=3.6*Math.min(age,contact)**2+crush*(4*contact+2.4*crush)
      plume(split,age,age-contact)
      const limit=offset+(drop-.08)*n.y-radius
      if(limit>=top*n.y+cx*n.x+cz*n.z+x*Math.abs(n.x)+z*Math.abs(n.z))return
      crown.visible=true
      floor.set(n.toArray(),Math.max(offset,limit))
      travel.value.y=drop
      crown.position.copy(center).sub(travel.value)
    }
    return {mask:region.subtract(base.solid),crown,update}
  })
  const city=createSDFMesh(edit.solid.subtract(union(...pieces.map(p=>p.mask))),bounds)
  light(city,city.hitPositionNode,cameraPosition)
  scene.add(city)
  return {
    city,
    get moving(){return pieces.some(p=>p.crown.visible)},
    update(splits,now){
      pieces.forEach((p,i)=>p.update(splits?.[i],now))
    }
  }
}

// A stroke inherits earlier splits. Only its final stamp detaches new
// pieces, so undo, redo and editing after undo all use the ordinary history.
export function cutTowers(contacts,history){
  const previous=history.at(-1)?.splits
  const stroke=contacts[0].stroke
  for(const c of contacts)c.splits=previous
  contacts.at(-1).splits=towers.map((tower,i)=>{
    if(previous?.[i])return previous[i]
    const gap=sever(contacts,tower,history)
    if(!gap)return
    stroke.fallStart=-Infinity
    const contact=Math.sqrt(2*gap.impactRadius/(3.6*gap.normal.y))
    return {...gap,stroke,contact}
  })
}
