// One orbit costs one nearest copy. The controls move solid centers and radii
// in the compiled graph, even when the timeline is paused.
import {defineScene, input, keyframes, mul, spin, sphere, add, wave, torus, union} from '../dist/index.js'

const swirl = spin(8)
const collapse = (a,b) => keyframes([[.65,a],[3.5,b],[4.5,b],[7.35,a]])
const lift = (h,d) => wave(h-d,h+d,4,Math.PI/2)
const size = input(0)
function drops(count,radius,height,bead,rate) {
  return sphere(1).scale(bead)
    .translate(radius,height,0).radial(count).rotateY(mul(swirl,rate))
}
const r = collapse(1.56,.48)
const crown = drops(8,r,lift(0,.18),collapse(.315,.21),.75)
const skirt = drops(8,add(r,wave(-.15,.15,4)),lift(0,-.23),.23,-.5).rotateY(.39)
const rim = torus(1,.025).scale(r).round(collapse(-.16,.48))
const bubble = sphere(1).scale(collapse(.11,1.23))
const upper = drops(6,collapse(1.13,.91),lift(.64,.65),collapse(.21,.30),1.5)
const lower = drops(10,collapse(1.28,1.06),lift(-.62,-.63),collapse(.15,.315),-.6)
const silver = crown.union(skirt,.25).union(rim,.26).union(bubble,.37)
  .union(upper.union(lower,.18),.32).material('#92b6dc',.99,.09)

const gold = union(
  drops(12,collapse(2.11,.92),wave(.57,-.57,8/3),mul(.097,size),-1),
  drops(20,collapse(2.36,1.05),wave(-.41,.41,8/3,Math.PI/2),mul(.049,size),.75),
  drops(14,collapse(1.93,.46),wave(-.73,.73,4),mul(.062,size),-1.5)
).material('#ff9c32',.98,.14)
const metal = silver.union(gold,.115)
  .rotateZ(wave(-.32,.32,4)).rotateX(wave(-.81,.27,8,-Math.PI/2))

export default defineScene({
  title:'Liquid metal', duration:8, radius:3.15, solid:metal,
  background:[.025,.008,.022],
  lighting:{exposure:1.16,shadows:.68},
  controls:[{label:'Gold drop size',min:.2,max:2.4,value:1}],
  camera(t) {
    const a=t*Math.PI/4
    return {eye:[1.1*Math.sin(a),2.15+.78*Math.cos(a),6.45],
      target:[0,0,0],fov:37-6*Math.pow(.5-.5*Math.cos(a),3)}
  }
})
