// One vaulted bay extends past the camera in both directions. The lighting
// and the longitudinal ornament repeat after two reflected bays.
import {
  box, cylinder, sphere, torus, prism, defineScene, input, union, mirror,
  lattice, vault, gyroid, spin, mul
} from '../dist/index.js'

const bayLength=6.4
const stone=s=>s.material('#25304d',.24,.53)
const brass=s=>s.material('#ea9e48',.79,.27)
const fire=s=>s.material('#ffa32b',.25,.18,5.8)
const ice=s=>s.material('#3cd8ff',.36,.2,2.36)
const pier=union(
  stone(box(1.24,14,1.32,.08)),
  stone(cylinder(.405,14).translate(-.595,0,0)),
  brass(cylinder(.185,14).translate(-.887,0,0)),
  fire(cylinder(.047,14).translate(-1.044,0,0)),
  mirror(brass(cylinder(.152,14).translate(-.48,0,.59)),'z'),
  mirror(stone(cylinder(.235,14).translate(.045,0,.686)),'z'),
  mirror(brass(cylinder(.056,14).translate(-.903,0,.25)),'z'),
  mirror(brass(box(.107,14,.146,.033).translate(.1,0,.86)),'z')
)
const scallop=mirror(union(
  brass(box(.36,14,.274,.089).translate(-.349,0,1.02)),
  stone(cylinder(.118,14).translate(-.501,0,1.017)),
  brass(cylinder(.031,14).translate(-.603,0,1.017))
),'z')
const rib=vault(pier.union(scallop),5.1,7.25).translate(0,4.22,0)

const side=vault(union(
  stone(box(.924,14,1.74,.14)),
  brass(box(1.22,14,1.35,.07)),
  stone(box(1.36,14,1.08,.04)),
  ice(box(1.39,14,.23,.055))
),bayLength*.5,4.37).rotateY(Math.PI/2).translate(5.1,4.22,bayLength*.5)

const base=union(
  stone(box(2.1,1.3,2.12,.11).translate(0,.32,0)),
  brass(cylinder(1.176,.24,.04).translate(0,1.04,0)),
  stone(cylinder(.978,.24,.05).translate(0,1.29,0)),
  brass(cylinder(1.235,.23,.06).translate(0,4.1,0)),
  brass(cylinder(1.04,.58,.08).translate(0,3.9,0)),
  fire(cylinder(1.075,.081).translate(0,3.85,0)),
  brass(box(2.172,.084,2.21,.04).translate(0,.599,0)),
  stone(cylinder(.15,2.54).translate(.957,0,0).radial(16)).translate(0,2.64,0)
).translate(5.1,0,0)
const tracery=brass(gyroid(2.86).shell(.046))
  .intersect(box(.23,8.4,5.72).translate(5.77,4.2,bayLength*.5).material('#d88e48',.87,.22))
const glass=prism(6,.158,.92,.138).rotateX(Math.PI/2)
const lantern=union(
  stone(cylinder(.32,2,.05)),
  brass(cylinder(.42,.21,.04).translate(0,1,0)),
  fire(glass.translate(0,1.67,0)),
  brass(cylinder(.025,1.32).translate(.263,0,0).radial(6)).translate(0,1.64,0),
  brass(cylinder(.34,.19,.034).translate(0,2.29,0)),
  brass(prism(5,.125,.65,.124).rotateX(Math.PI/2)).translate(0,2.58,0),
  brass(torus(.315,.043).translate(0,1.72,0))
).translate(input(0),0,0)

const disk=(radius,tube)=>torus(radius,tube).rotateX(Math.PI/2)
const pendant=union(
  brass(cylinder(.05,3.14).translate(0,2.3,0)),
  brass(disk(.95,.072)),
  fire(disk(.815,.029)),
  brass(disk(.356,.046).translate(.54,0,0).radial(8,'z')),
  ice(prism(6,.247,.42,.16)),
  fire(sphere(.061).translate(.945,0,0).radial(16,'z'))
).translate(0,8.58,0)

const aisle=lattice(union(
  rib, pendant, mirror(union(mirror(union(side,tracery),'z'),base,lantern))
),[0,0,bayLength])
const path=lattice(union(
  stone(box(3.82,.41,1.573,.045).translate(0,-.04,0)),
  brass(box(.85,.082,.85,.025).rotateY(Math.PI/4).translate(0,.134,0)),
  stone(box(.757,.138,.757,.015).rotateY(Math.PI/4).translate(0,.11,0)),
  ice(box(.212,.1,.212,.023).rotateY(Math.PI/4).translate(0,.141,0)),
  mirror(brass(box(.112,.1,1.55,.02).translate(1.76,.12,0)))
),[0,0,bayLength/4])

export default defineScene({
  title:'Infinite Cathedral',duration:6,radius:50,
  solid:union(aisle,path).translate(0,0,mul(spin(6),2*bayLength/Math.PI)),
  controls:[{label:'Lantern spacing',min:2.15,max:3.55,value:2.65}],
  environment:{
    sky:'#120c2d',horizon:'#bb5a41',ground:'#0e0d1d',studio:.33,stars:2.8,
    sun:{direction:[0,.079,-1],color:[14,6.2,1.9],radius:.036},
    fog:.009,falloff:9,mirror:{height:0,reflectance:.67,ripple:.021}
  },
  volume:{density:.03,color:'#2c4471',light:[1.38,.72,.51],anisotropy:.44,noise:.32,scale:.32,falloff:.08,height:3},
  lens:{bloom:.57,threshold:.73,fringe:.001,vignette:.5,grain:.01},
  lighting:{key:[-.88,.46,-.21],exposure:1.05,shadows:.94},
  camera(t){
    const phase=t*Math.PI/3, z=bayLength*.64
    return {eye:[1.36*Math.sin(phase),2.82-1.42*Math.cos(phase),z],
      target:[.22*Math.sin(phase),4.94-1.88*Math.cos(phase),z-7.2],fov:77+9*Math.sin(phase)}
  }
})
