// A deep-water medusa. One repeating lobe forms the bell. The long arms
// are ruled surfaces traced with capsules whose endpoints follow two curls.
import {
  add, capsuleCloud, defineScene, ellipsoid, groupedUnion, halfSpace, input,
  sphere, sphereCloud, spin, torus, union, wave
} from '../dist/index.js'

const {PI, sin, cos} = Math
const lobes = 14
const tissue = (part, color) => part.material(color, {
  metallic:.25, roughness:.22, iridescence:.30, film:536, scatter:.13
})
const light = (part, color, intensity) => part.material(color, .1, .26, intensity)

// Lines of photophores follow the curvature of each scallop.
const lights = []
for (let i=0; i<25; i++) {
  const angle=.08+i*.058
  const x=.18+1.04*cos(angle)
  lights.push([x,.92*sin(angle),0,.012+.014*sin(angle*2)])
  if (i%2 === 0 && i>=6) {
    const z=.116*x
    const y=.92*Math.sqrt(1-cos(angle)**2-(z/.44)**2)
    for (const side of [-1,1]) lights.push([x,y,side*z,.015])
  }
}
const lobe=ellipsoid(1.04,.92,.44).translate(.18,0,0)
  .intersect(halfSpace([0,-1,0],.055),.12)
const fringe=union(
  tissue(ellipsoid(.13,.163,.143),'#922456'),
  light(sphere(.029).translate(.074,-.123,0),'#ffd576',3.35)
).translate(1.094,-.085,0).radial(2*lobes)
const bell=union(
  tissue(lobe,'#3440ab').radial(lobes),
  light(sphereCloud(lights,{indexRadius:8}),'#53ebff',1.84).radial(lobes),
  fringe,
  light(torus(1.220,.009).translate(0,.064,0),'#ff5b32',3.2),
  tissue(ellipsoid(1.05,.32,1.05),'#ed2915'),
  tissue(ellipsoid(.37,.093,.086).rotateZ(.28).translate(.72,-.237,0),'#ff5731')
    .radial(2*lobes),
  light(sphere(.036).translate(.798,-.297,0),'#ffad47',1.15).radial(3*lobes)
).bounded(1.34)

const ribbons=[], pearls=[]
for(let i=0; i<7; i++) {
  const phase=i*2*PI/7, length=3.5+.89*cos(2.39*i)
  for (let j=0; j<=142; j++) {
    const u=j/142, s=length*u
    const a=phase+.67*s+.26*sin(3*s+i)
    const r=.33+.128*cos(4*s+i)
    const x=r*cos(a), z=r*sin(a)
    const b=phase+5*s+.51*sin(21*s+phase)
    const width=(1-u)*(.229+.079*sin(23*s+i))
    const ex=x+width*cos(b), ez=z+width*sin(b)
    ribbons.push([x,-s,z,ex,-s,ez,.045-.022*u])
    if(j%2===0) pearls.push([ex,-s,ez,.050-.029*u])
  }
}
const curl=wave(-.28,.35,6)
const arms=tissue(capsuleCloud(ribbons,{indexRadius:8}),'#eb2711').rotateY(curl)
const edges=light(sphereCloud(pearls,{indexRadius:8}),'#ff8224',.51).rotateY(curl)

// Build trajectories once, then let a travelling wave carry the skirt.
const hair=[]
for(let i=0; i<7; i++) {
  const phase=(i-3)*PI/20, length=2.5+2.3*sin(i*1.42)**2
  let previous
  for(let j=0; j<=56; j++) {
    const u=j/56, s=u*length
    const a=phase+.104*sin(s*2+i*.77)*u
    const r=1.085-.44*sin(s*1.5)*sin(s*.73)+.18*sin(s*5+i)*u+.044*sin(s*10+i*1.45)
    const point=[r*cos(a),-s,r*sin(a)]
    if(previous) hair.push([...previous,...point,.0095+.005*cos(i*1.76)-.002*u])
    previous=point
  }
}
const veil=tissue(capsuleCloud(hair,{indexRadius:8}),'#ff994f').radial(5)
const medusa=groupedUnion(bell,veil,arms,edges)
  .ripple('x',.14,[0,2.1,0],spin(3))
  .scale(wave(.955,1.015,3))
  .rotateY(wave(-.46,.68,6))
  .rotateZ(add(input(0),wave(-.065,.062,6)))
  .translate(.88,wave(.10,.24,3),0)

export default defineScene({
  title:'Pelagic', duration:6, radius:6.6, solid:medusa,
  controls:[{label:'Bearing',min:-1.48,max:-.44,value:-1.08}],
  environment:{
    sky:'#053c54',horizon:'#01091f',ground:'#060319',studio:.66,falloff:4,
    stars:.17,nebula:'#006880'
  },
  lens:{bloom:.63,threshold:.76,vignette:.78,grain:.011,fringe:.001},
  lighting:{key:[.22,.67,-.52],exposure:1.12,shadows:.77},
  camera(t){
    const a=t*PI/3
    return {eye:[1.91*sin(a),-1.47+1.29*sin(a),6.30+.49*cos(a)],target:[0,0,0],fov:30}
  }
})
