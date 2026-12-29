// The stripes are evaluated in world space, so they continue through each cut.
import {box, capsule, cone, cylinder, defineScene, input, keyframes, sphere, torus, union} from '../dist/index.js'

const sandstone = ['#f89c4f','#ce592c','#ba4927','#a53922','#fead65',
  '#ce4823','#e15b2c','#df512a','#e56133','#f67737','#8d3225','#9d3825']
function mesa(x,z,w,d,top) {
  const height = top+1.14
  const rock=box(w,height,d,.21).translate(x,top-height/2,z)
  const turf=box(w-.05,.15,d-.04,.07).translate(x,top-.02,z).material('#96b82a',.01,.69)
  return {rock,turf}
}
const land=[mesa(-.44,0,2.26,1.76,1.10),mesa(1.17,-.1,1.50,1.4,.67),mesa(-1.69,.12,1.29,1.23,.43)]
const cut=(x,y,r,start,end)=>capsule([0,0,0],[0,0,12],r)
  .scale(input(0)).translate(x,y,keyframes([[start,2.7],[end,-2.1],[6,-2.1],[7.95,2.7]]))
const tunnels=union(cut(0,.01,.704,.2,2.7),cut(-1.53,-.22,.397,1.9,3.4),cut(1.31,-.26,.38,2.75,4.05))
const warp=solid=>solid.ripple('y',-.063,[3,0,1.2]).ripple('y',-.02,[0,0,6])
const rock=warp(union(...land.map(m=>m.rock))).subtract(tunnels,.042).bands(sandstone,.58,'y',.063)
const tree=union(
  cylinder(.028,.22).material('#723719'),
  cone(.19,.48).translate(0,.26,0).material('#146749'),
  cone(.145,.44).translate(0,.44,0).material('#228356'),
  cone(.093,.29).translate(0,.595,0).material('#48a864')
)
const grove=warp(union(...land.map(m=>m.turf),
  tree.scale(.78).repeat(2,.39).translate(-1.66,.55,.12),
  tree.repeat(3,.48).translate(-.44,1.21,.09),
  tree.scale(.56).repeat(4,.39).translate(-.47,1.21,-.38),
  tree.scale(.71).repeat(2,.38).translate(1.27,.77,-.11)))
const water=box(5.62,.61,2.96,.15).translate(-.11,-1.17,0).material('#059dad',.29,.15)
const wakes=union(torus(.26,.009).translate(.27,-.865,.89),torus(.34,.008).translate(-1.43,-.865,1.0))
  .material('#a4f6eb',.19,.18)
const sun=sphere(.68).translate(.04,.20,-3.12).material('#ffad12',0,1,.86)

export default defineScene({
  title:'Daylight', duration:8, radius:4.2, solid:union(rock,grove,water,sun,wakes),
  controls:[{label:'Tunnel diameter',min:.4,max:1.17,value:1}],
  background:[.29,.56,.72],
  lighting:{key:[-.54,.72,.24],exposure:1.11},
  camera(t) {
    const a=t*Math.PI/4
    const enter=Math.exp(-(((t-5.32)*1.5)**2))
    const d=8.05-5.14*enter
    const b=.41*Math.cos(a-.78)*(1-enter)
    return {eye:[d*Math.sin(b),1.05+.72*Math.cos(a-.53)-1.02*enter,d*Math.cos(b)],
      target:[0,.035-.06*enter,0],fov:34}
  }
})
