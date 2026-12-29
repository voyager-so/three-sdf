// Slipstream. Track the vehicle in its own frame as the causeway rushes past.
import {
  groupedUnion,halfSpace,sphere,defineScene,union,box,capsule,capsuleCloud,lattice,mirror,spin,wave,add,mul,input
} from '../dist/index.js'
import {driving,platformY,updateVehicle} from './vehicle.js'

// Ease into slow motion while the two axles draw inward.
const speed=12.75,ramp=10.3,frequency=Math.PI/3
const velocity=t=>speed+ramp*frequency*Math.cos(t*frequency)
const travel=add(spin(2*Math.PI/speed),wave(-ramp,ramp,6,Math.PI/2))
const run=(pitch,shape)=>lattice(shape,[pitch,0,0])
const steel=s=>s.material('#21293f',.77,.31)
const ice=s=>s.material('#a6ecff',.32,.28,1.35)
const hot=s=>s.material('#ff933c',.14,.29,2.8)
// The tracing radius clips the long rails. Allow for a full shot of travel.
const rail=252
const lane=mirror(union(
  run(5.7,box(3.41,.011,.075).translate(0,.002,1.82).material('#dee6ee',.51,.44,.46)),
  steel(box(rail,.006,.17).translate(0,0,2.78)),
  run(3.6,hot(box(2.59,.012,.042).translate(0,.007,2.71)))
),'z')
const barrier=union(
  steel(box(rail,.58,.39,.033).translate(0,.1,-4.2)),
  hot(box(rail,.018,.041).translate(0,.28,-3.99)),
  steel(box(rail,.026,.087).translate(0,.45,-4.14)),
  run(3.74,union(
    steel(box(.13,.83,.31).translate(0,.38,-4.2)),
    ice(box(2.22,.044,.046).translate(0,.422,-4.01)),
    hot(box(.28,.046,.13).translate(0,.737,-4.04))
  ))
)
const mast=union(
  steel(box(.47,9.67,.83,.04)),
  hot(box(.049,9.41,.072).translate(.147,0,.41)),
  steel(box(.087,9.38,.27).translate(-.49,0,.18))
).rotateZ(-.19).translate(0,3.21,-7.84)
const support=run(14.55,union(
  mast,
  steel(capsule([.87,7.23,-7.62],[-6.7,.01,-4.7],.045)),
  steel(capsule([.87,7.23,-7.62],[6.7,.01,-4.7],.045)),
  steel(box(.088,3.19,.131).translate(4.29,1.62,-4.17)),
  steel(box(.088,1.21,.131).rotateX(.7).translate(4.29,3.61,-3.79)),
  hot(box(.44,.099,.53).translate(4.29,4.07,-3.23))
)).translate(-.78,0,0)

// Recesses and glowing offices on the far bank.
const spire=union(
  box(1.72,8.11,1.82).material('#111630',.45,.31),
  box(.098,3.75,.068).repeat(12,.128)
    .bands(['#fd8246','#091024','#224b86','#fcffe7','#0c1830','#3e80a6','#070815'],.57,'y',.046)
    .translate(0,1.95,.91),
  hot(box(.066,.051,.064).translate(.64,4.089,.67))
).bounded(4.3,.19)
const bank=run(13.73,union(
  spire.translate(-5.56,-3.21,.43),
  spire.scale(.76).translate(-3.82,-1.7,-.12),
  spire.scale(1.51).translate(-1.43,-2.8,-1.19),
  spire.scale(.84).translate(1.03,-1.1,-1),
  spire.scale(1.07).translate(2.94,-2.29,.03),
  spire.scale(1.55).translate(5.12,-4.67,-.5)
)).translate(0,0,-13.67)
const traffic=run(18.9,union(
  hot(box(7.3,.031,.05).translate(-3.57,.85,-5.62)),
  hot(box(4.1,.066,.05).translate(-2.66,.73,-5.47)),
  ice(box(5.9,.028,.06).translate(6.34,.71,-5.62))
)).translate(add(travel,spin(2*Math.PI/15)),platformY,0)

// A small repeat cell of round-ended exposures catches light in the wake.
let seed=48
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const drops=Array.from({length:15},()=>{
  const x=.622*rand()-.433,y=rand()**3*.135,z=rand()*.266-.133
  const length=.108+.135*rand()**2
  return [x,y,z,x+length,y+length*rand()*.19,z+length*.073,.002+.006*rand()**2]
})
const cloud=run(.96,capsuleCloud(drops,{indexRadius:1})).translate(travel,0,0)
  .intersect(box(3.23,.56,.43)).material('#a0d7ff',.48,.29,.44)
  .rotateZ(.048).rotateY(-.13).bounded(1.69,.14)
// Follow the rear wheels as the track narrows to a single tyre.
const wakeX=add(3.34,mul(-.19,input(0)))
const spray=mirror(cloud.translate(wakeX,platformY+.072,add(input(2),.17)),'z')
// Keep the original tie order. Include the spires' sphere proxies
// when bounding the bank and the spray's proxy around each contact.
const moving=s=>s.translate(travel,platformY,0)
const behind=z=>halfSpace([0,0,1],-z)
const laneBound=mirror(halfSpace([0,0,-1],-1.78),'z')
  .intersect(mirror(halfSpace([0,1,0],.015),'y').translate(0,platformY,0))
const road=groupedUnion(
  driving,
  moving(lane).guardedBy(laneBound),
  moving(union(barrier,support)).guardedBy(behind(2.94)),
  moving(bank).guardedBy(behind(6.69)),
  traffic.guardedBy(behind(5.4)),
  spray.guardedBy(mirror(sphere(1.691).translate(wakeX,platformY+.072,add(input(2),.17)),'z'))
)

export default defineScene({
  title:'Slipstream',duration:6,marchGrid:.05,radius:30,
  solid:road,
  controls:[{label:'Car ↔ Bike',min:-1,max:1,value:0}],
  update(t,v){updateVehicle(t,v,velocity)},
  environment:{
    sky:'#011128',horizon:'#fa6d24',studio:1.2,falloff:7.1,
    ground:'#111d2c',nebula:'#475573',mountains:.15,
    mirror:{height:platformY,reflectance:.327,ripple:.059},
    sun:{direction:[1.1,.177,-.378],color:[13,5.5,1.01],radius:.05}
  },
  volume:{density:.035,color:'#2e4774',height:-.12,falloff:.43,noise:.23,scale:.41,wind:[9.1,.3,.4]},
  physical:{angularRadius:.056,aperture:.086},
  lighting:{key:[-.5,.65,.18],shadows:.97,exposure:.76},
  lens:{bloom:.47,threshold:.72,vignette:.7,grain:.012,fringe:.001},
  camera(t){
    const a=.548+.451*Math.cos(t*frequency+.07)
    const d=5.66+.18*Math.sin(.84*t)
    const lift=.43*Math.sin(t*1.07-.7)
    const peak=Math.sin(Math.PI*t/6)
    return {eye:[-d*Math.sin(a),.37+lift,d*Math.cos(a)],
      target:[-.35+.3*peak,-.067+.144*t/6+.161*peak**8,0],fov:38.3}
  }
})
