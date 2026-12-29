// A pocket planetarium. Work in the XY plane, with +Z facing the crystal.
// Every band has its own gearing. One cycle must advance a whole number
// of teeth so the last frame meets the first without a jump.
import {
  box, cylinder, defineScene, input, halfSpace, mirror, mul, prism, sphere, spin, torus, union, wave
} from '../dist/index.js'

const duration=8, quarter=Math.PI/2
const drive=turns=>mul(spin(duration),turns)
const ring=(r,w)=>torus(r,w).rotateX(quarter)
const disk=(r,h,b=0)=>cylinder(r,h,b).rotateX(quarter)
const rim=(r,w,h)=>disk(r+w/2,h).subtract(disk(r-w/2,h+.1)).round(.008)
const gold=s=>s.material('#efac60',.98,.19)
const bronze=s=>s.material('#814b29',.92,.28)
const enamel=s=>s.material('#091531',.52,.16)
const pin=s=>s.material('#ffbc53',.6,.2,1.35)

// Knurled barrel, inset enamel chapter ring and twelve ruby hour indices.
const jewel=union(
  gold(disk(.097,.069,.012)),
  enamel(disk(.079,.047,.008).translate(0,0,.024)),
  prism(8,.063,.076,.033).material('#cf0737',.68,.11,.27).translate(0,0,.047)
)
const bezel=union(
  bronze(rim(2.18,.47,.22)),
  gold(box(.133,.053,.216,.016).translate(2.41,0,0).radial(144,'z')),
  gold(ring(2.365,.05).translate(0,0,.121)),
  enamel(rim(2.166,.363,.068).translate(0,0,.124)),
  gold(ring(1.96,.036).translate(0,0,.128)),
  gold(box(.088,.013,.026,.005).translate(2.258,0,.16).radial(120,'z')),
  gold(box(.178,.029,.045,.009).translate(2.11,0,.167).radial(60,'z')),
  pin(sphere(.019).translate(2.236,0,.18).radial(12,'z')),
  jewel.translate(2.103,0,.182).radial(12,'z')
).rotateZ(drive(1/12))

// A pierced ratchet underneath the armillary casts shadows into the movement.
const ratchet=union(
  bronze(rim(1.744,.281,.127).subtract(disk(.094,.24).translate(1.744,0,0).radial(36,'z')).round(.008)),
  gold(ring(.099,.012).translate(1.744,0,.066).radial(36,'z')),
  gold(box(.102,.074,.14,.015).translate(1.911,0,0).radial(72,'z')),
  gold(ring(1.61,.021).translate(0,0,.063))
).rotateZ(drive(-1/6))

// Both orbits pivot about the centre of the gem. Keep the satellites
// within separate spherical shells so they can pass one another.
const moon=union(
  gold(ring(1.41,.024)),
  bronze(ring(1.41,.013).translate(0,0,.069)),
  gold(sphere(.041).translate(1.41,0,.035).radial(36,'z')),
  sphere(.149).material('#a8e4ff',{metallic:.8,roughness:.18,film:494,iridescence:.43})
    .translate(1.41,0,0),
  gold(ring(.164,.011).rotateY(.7).translate(1.41,0,0))
).rotateZ(spin(duration,.44)).rotateX(wave(-.69,-.19,duration)).rotateZ(.79)
const planets=union(
  gold(ring(1.045,.021)),
  gold(ring(1.136,.014)),
  gold(box(.11,.017,.027,.007).translate(1.09,0,0).radial(72,'z')),
  pin(sphere(.066).translate(1.09,0,0).radial(3,'z'))
).rotateZ(drive(-2/3)).rotateY(wave(-.48,1.05,duration)).rotateZ(-.82)

// Three staggered circles of cuts meet at the girdle and crown.
const facets=(slope,height,angle=0)=>
  halfSpace([Math.sin(slope),0,Math.cos(slope)],height).radial(10,'z').rotateZ(angle)
const aquamarine=mirror(
  prism(10,.513,.766)
    .intersect(facets(1.08,.482,Math.PI/10))
    .intersect(facets(.78,.474))
    .intersect(facets(.4,.443,Math.PI/10)), 'z'
).round(.005).material('#00ccbd',{transmission:.96,emission:.019,roughness:.08,ior:1.96,dispersion:.043})
const sun=union(
  aquamarine,
  gold(ring(.634,.021)),
  pin(ring(.571,.01)),
  gold(prism(4,[.136,.044],.06,.029).translate(.756,0,0).radial(18,'z')),
  gold(sphere(.045).translate(.754,0,0).radial(18,'z').rotateZ(Math.PI/18))
).rotateZ(drive(1/2)).rotateY(wave(-.55,.72,duration))

// Three pinions behind the ratchet, each turning on its own arbor.
const pinion=union(
  bronze(rim(.401,.05,.050)),
  gold(box(.056,.036,.054,.006).translate(.449,0,0).radial(36,'z')),
  bronze(box(.344,.055,.043,.008).translate(.228,0,0).radial(6,'z')),
  jewel
).rotateZ(drive(1)).translate(1.044,0,-.093).radial(3,'z')
const movement=union(
  pinion,bezel,ratchet,
  enamel(disk(2.35,.14,.02).translate(0,0,-.24)),
  gold(ring(1.556,.014).translate(0,0,-.16)),
  gold(ring(.549,.012).translate(0,0,-.16)),
  gold(box(.167,.013,.022,.005).translate(1.425,0,-.16).radial(120,'z')),
  pin(sphere(.018).translate(1.21,0,-.16).radial(48,'z')),
  gold(disk(.34,.221,.033)),
  enamel(disk(.29,.252,.04)),
  jewel.translate(0,0,.135),
  pin(sphere(.031).translate(.454,0,-.13).radial(18,'z'))
).translate(0,0,-1.19)

export default defineScene({
  title:'Orrery · pocket planetarium',duration,radius:3.1,
  solid:union(movement,moon,planets,sun).rotateX(input(0)).rotateZ(-.44),
  controls:[{label:'Inclination',min:-.85,max:.85,value:-.65}],
  environment:{sky:'#030913',ground:'#040614',horizon:'#101e2a',studio:1},
  lighting:{key:[-.55,.68,.62],exposure:.73,shadows:.92},
  physical:{angularRadius:.06,aperture:.064},
  lens:{bloom:.13,threshold:1.12,vignette:.78,grain:.008},
  camera(t){
    const a=t*2*Math.PI/duration
    return {eye:[2.6*Math.sin(a),-.24+.38*Math.cos(a),5.24+1.36*Math.cos(a)],
      target:[-.11,.045,.24],fov:34}
  }
})
