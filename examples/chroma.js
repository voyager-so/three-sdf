// A sculptural helix of individually rounded dichroic metal plates.
import {box, sphere, defineScene, input, spin, wave, mul, sweepRing, union} from '../dist/index.js'

const pearl = {metallic:.88,roughness:.225,iridescence:.91,film:689}
const gold = solid=>solid.material('#ffab45',.93,.22)
const bead = gold(sphere(.072)).translate(.45,0,0)
const vane = box(.818,.252,.134,.063).material('#5d9fea',pearl)
const collar = box(.755,.18,.151,.06).material('#2d174f',.96,.12)
const rail = box(.035,.146,.15,.016).translate(-.32,0,0).material('#ff451d',.3,.21,4.8)
const fin = union(vane,collar,bead,rail).translate(0,.228,0)
const coil = sweepRing(fin.radial(3,'z'),1.41,{
  sectionRadius:.596,copies:54, turns:4/3, phase:spin(6)
})
const core=sphere(.52).displace(.105,4,wave(-1,1,6)).material("#fd3c18",{metallic:.73,roughness:.16,iridescence:.85,film:926,emission:.12})
const object=coil.union(core.rotateY(mul(spin(6),1.5)).bounded(.63)).rotateY(mul(spin(6),-.5)).rotateX(input(0)).rotateZ(wave(-.77,.53,6))
  .translate(0,wave(.02,.22,6),0)
export default defineScene({
  title:'Chroma · interference',duration:6,radius:2.6,solid:object,
  controls:[{label:'Tilt',min:-.18,max:1.6,value:.62}],
  environment:{sky:'#060813',horizon:'#151a30',ground:'#020409',studio:1.3,
    nebula:"#432452",stars:.62},
  lens:{bloom:.52,vignette:.38,fringe:.0013},
  lighting:{key:[-.68,.8,.73],exposure:1.2},
  camera(t){
    const a=t*Math.PI/3
    return {eye:[1.48*Math.sin(a),.85+.73*Math.cos(a),5.23+1.19*Math.cos(a)],
      target:[0,.1,0],fov:36}
  }
})
