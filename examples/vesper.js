// Heliostat. A transmissive floating jewel splits the light of a distant sun.
import {defineScene, prism, torus, sphere, spin, input, mul, wave, union, box} from '../dist/index.js'

const crystal = prism(6,.81,1.79,.79)
  .intersect(prism(6,.79,1.832,.71).rotateX(.29).rotateZ(Math.PI/6))
  .intersect(prism(4,.822,1.93,.81).rotateY(.23).rotateZ(.19)).round(.034)
  .rotateX(Math.PI/2)
  .material('#7ed8ff',{roughness:.075,transmission:.995,ior:1.57,dispersion:.054})
  .rotateY(spin(6)).rotateZ(wave(-.38,.28,6))
  .translate(0,wave(.19,.53,6),0)

const light=s=>s.material('#ffae5c',.32,.24,4.6)
const mineral=s=>s.material('#19142c',.8,.236)
const ring = (r,w)=>torus(r,w).rotateX(Math.PI/2)
const gate=union(
  light(ring(1.558,.012)),
  mineral(ring(1.641,.061)),
  light(ring(1.738,.004)),
  mineral(box(.098,.286,.17,.016).translate(0,1.64,0).radial(48,'z')),
  light(sphere(.027).translate(1.64,0,.126).radial(48,'z'))
).rotateZ(mul(spin(6),.125)).rotateY(input(0)).translate(0,.29,-.77)

const moon=sphere(.045).material('#fca367',.87,.18)
  .rotateX(.6).rotateZ(spin(6)).translate(1.36,0,0)
  .radial(27).rotateY(mul(spin(6),-1/3)).rotateZ(.4).translate(0,.35,0)

export default defineScene({
  title:'Vesper · glass tide',duration:6,radius:3.1,solid:union(crystal,gate,moon,moon.rotateY(.4).rotateX(-.69)),
  controls:[{label:'Portal angle',min:-1.5,max:1.5,value:.17}],
  lighting:{key:[.47,.57,-.64],exposure:1.08,shadows:.46},
  environment:{
    sky:'#071632',horizon:'#fc5252',ground:'#0a0f22',studio:.44,falloff:18,mountains:.145,
    sun:{direction:[.228,.103,-1],color:[8.2,3.4,1.02],radius:.09},
    mirror:{height:-.88,reflectance:.62,ripple:.036},
    stars:.53,nebula:'#204577'
  },
  lens:{bloom:.43,vignette:.68,fringe:.0017},
  camera(t){
    const a=t*Math.PI/3
    return {eye:[1.08*Math.sin(a),-.18+.28*Math.cos(a),6.21+.45*Math.cos(a)],
      target:[0,.1,0],fov:38}
  }
})
