// A flower assembled from three whorls and a Fibonacci spiral of pollen.
import {defineScene, input, wave, add, ellipsoid, sphereCloud, union, sphere, tube} from '../dist/index.js'

const opening = input(0)
function whorl(n,r,w,height,color,film,twist,angle) {
  const petal=ellipsoid(r,.061,w)
    .material(color,{roughness:.24,metallic:.34,iridescence:.45,film,scatter:.82})
    .translate(r,0,0)
    .ripple('y',.095,[3.3,0,0],.52)
    .ripple('y',.007,[2,0,51])
    .rotateZ(add(opening,angle))
  return petal.translate(.345,height,0).radial(n).rotateY(twist)
}
const spiral=Array.from({length:233},(_,i)=>{
  const a=i*2.399963, v=(i+.5)/233, r=.447*Math.sqrt(v)
  return [r*Math.sin(a),.104+.29*Math.sqrt(1-v),r*Math.cos(a),.026+.007*v]
})
const heart=union(
  sphereCloud(spiral).material('#e3640d',.42,.29,.13),
  ellipsoid(.46,.32,.46).translate(0,.055,0).material('#d12707',.5,.31)
).bounded(.54)
const whisker=union(
  tube([[.34,0,0],[.41,.33,0],[.66,.48,0],[.77,.66,0]],.011,{segments:3})
    .material('#faa353',.68,.29),
  sphere(.038).translate(.77,.66,0).material('#ffcb42',.15,.22,1.35)
).radial(31).bounded(1.065)
const flower=union(heart,whisker,
  whorl(18,1.09,.21,-.175,'#38198f',590,0,wave(.26,-.16,6)),
  whorl(15,.902,.207,-.044,'#bf0050',440,.16,wave(.62,.015,6)),
  whorl(12,.698,.203,.026,'#ff623b',340,.32,wave(.96,.16,6))
).rotateY(wave(-.52,.32,6))

export default defineScene({
  title:'Solar bloom',duration:6,radius:2.8,solid:flower,
  controls:[{label:'Petal lift',min:-.29,max:.25,value:.015}],
  environment:{sky:'#052126',horizon:'#084943',ground:'#020519',studio:.36,nebula:'#026965',stars:.45},
  lens:{bloom:.38,fringe:.0011,vignette:.82,grain:.012},
  lighting:{key:[-.9,.45,.18],shadows:.8,exposure:1.20},
  camera(t) {
    const a=t*Math.PI/3,e=1.078-.434*Math.cos(a),d=6.12-1.48*Math.cos(a)
    return {eye:[d*Math.cos(e)*Math.sin(1.03*Math.sin(a)),d*Math.sin(e),d*Math.cos(e)*Math.cos(1.03*Math.sin(a))],
      target:[0,.27,0],fov:38}
  }
})
