// Argent. A basalt amphitheater stands across the reflecting pool.
import {box,cylinder,torus,defineScene,union,mirror} from '../dist/index.js'
import {vehicle,platformY,updateVehicle} from './vehicle.js'

const amber=s=>s.material('#ff660e',.31,.21,2.2)
const bronze=s=>s.material('#986341',.72,.31)
const basalt=s=>s.material('#141b28',.57,.39)
const beacon=s=>s.material('#ff9343',.41,.28,.813)
// Bound all five columns before rotation so distant rays can skip their trim.
const wing=union(
  basalt(box(.59,7.17,1.8,.047)),
  bronze(box(.58,7.04,.065,.014).translate(0,0,.905)),
  basalt(box(.103,6.93,.134,.016).repeat(4,.133).translate(-.035,0,.933)),
  beacon(box(.038,6.96,.041,.009).translate(.246,0,.954))
).repeat(5,.81).bounded(4.24,1.3).rotateZ(-.34).translate(8.56,1.23,0)
// Keep the nearest trim at least 7.55 units out, beyond the orbit and lens aperture.
const wall=union(
  mirror(wing),
  basalt(box(24,.87,1.68,.061).translate(0,-.835,0)),
  bronze(box(24,.064,.069,.012).translate(0,-.46,.835)),
  beacon(box(.22,.033,.063).repeat(65,.358).translate(0,-.548,.854))
).translate(0,0,-8.55).rotateY(-.475)
// Bring the pool up to the tyre contact plane. A bronze rim surrounds the
// reflection, with a recessed base that is visible from below.
const turntable=union(
  basalt(cylinder(2.766,1.18,.031).subtract(cylinder(2.478,2.1,.018).translate(0,.69,0)))
    .translate(0,-.522,0),
  bronze(torus(2.50,.019).translate(0,.065,0)),
  amber(torus(2.548,.009).translate(0,.068,0)),
  bronze(torus(2.718,.013).translate(0,.069,0))
).translate(0,platformY,0)
export default defineScene({
  title:'Argent · roadster',duration:6,marchGrid:.05,radius:16,
  solid:union(vehicle,turntable,wall),
  controls:[{label:'Car ↔ Bike',min:-1,max:1,value:0}],
  update:updateVehicle,
  environment:{
    sky:'#001322',horizon:'#f98746',studio:1.39,falloff:9.1,
    mountains:.141,ground:'#122134',nebula:'#3d4e69',
    mirror:{height:platformY,reflectance:.214,ripple:.016},
    sun:{direction:[1.254,.08,-1],color:[8.4,4.5,1.75],radius:.044}
  },
  volume:{density:.021,color:'#53637a',height:-.74,falloff:1.32},
  physical:{angularRadius:.05,aperture:.06},
  lighting:{key:[-.61,.74,.28],shadows:1,exposure:.75},
  lens:{bloom:.29,threshold:.86,vignette:.65,grain:.014,fringe:.00064},
  camera(t){
    const a=.822-.69*Math.sin(t*.522)
    const distance=7.31-.86*t/6
    return {eye:[-distance*Math.sin(a),.598+.242*Math.cos(t*1.12),distance*Math.cos(a)],
      target:[0,-.201+.324*t/6,0],fov:29.5}
  }
})
