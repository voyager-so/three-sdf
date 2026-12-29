// Crystal Forest. A channel of moving glass needles, reflected under two banks.
import {defineScene,prism,lattice,wave,union,input,mul} from '../dist/index.js'

function shard(w,h,tilt,turn,tint,phase) {
  return prism(6,w,h,w*.974).round(.009)
    .rotateZ(turn).rotateX(-Math.PI/2).translate(0,h*.42,0)
    .rotateZ(tilt).rotateX(.14*Math.sin(turn*13))
    .material(tint,{metallic:.26,transmission:.83,ior:1.51,dispersion:.041,
      roughness:.073,iridescence:.24,film:470})
    .scale(mul(input(0),wave(.72,1.09,6,phase)))
}
const cluster=union(
  shard(.414,3.71,-.24,.3,'#36bbfd',0),
  shard(.302,2.55,.355,.7,'#cf86ff',2).translate(.03,0,.23),
  shard(.176,1.62,-.56,.05,'#fdb979',3.5).translate(-.2,0,.38),
  shard(.29,2.76,-.1,.08,'#716aff',1.9).translate(.56,0,-.76)
)
const bank=lattice(cluster,[3.75,0,3.15],[4,1,6]).translate(7.35,-.12,0)
const shore=union(bank,bank.rotateY(Math.PI).translate(0,0,1.19))
export default defineScene({
  title:'Crystal Forest · the narrows',solid:shore,duration:6,radius:19,
  controls:[{label:'Growth',min:.5,max:1.34,value:1}],
  lighting:{exposure:1.21,key:[.24,.51,-1],shadows:.54},
  physical:{indirect:.32,angularRadius:.05,aperture:.025},
  volume:{density:.058,color:'#9376ff',light:[.73,.39,.86],height:.15,falloff:2.2,anisotropy:.36},
  environment:{sky:'#060d3d',horizon:'#fc4760',ground:'#03051b',studio:.33,
    fog:.037,falloff:12,mountains:.12,stars:2.3,nebula:'#2d68a4',
    mirror:{height:0,reflectance:.79,ripple:.021},
    sun:{direction:[-.043,.182,-1],radius:.098,color:[8.4,3.36,1.04]}},
  lens:{bloom:.383,vignette:.53,fringe:.0013},
  camera(t){
    const a=t*Math.PI/3
    return {eye:[.52*Math.sin(a),.74+.43*Math.cos(a),5.6-t*1.33],
      target:[-.39*Math.sin(a),1.11,1.8-t*1.33],fov:53}
  }
})
