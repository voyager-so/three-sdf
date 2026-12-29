// A real solid cable made of telescoping sleeves and tightly laid conductors.
// Radial repeats nest. The copper inside all seven bundles costs six cylinder
// samples per field evaluation rather than 133 individual solids.
import { defineScene, input, box, cylinder, keyframes, spin, torus } from '../dist/index.js'

const all = (...parts) => parts.reduce((a,b) => a.union(b))
const ring = (s,r,count) => s.translate(r,0,0).radial(count)
const at = (s,y) => s.translate(0,y,0)
const lead = (radius,lip=.004) => at(cylinder(radius,6,lip),-3)
// Keep the fine layers a few thousandths apart in the closed cross section.
// This makes the material boundary unambiguous even at a grazing view.
const strip = (s,from,to) => at(s,keyframes([[.45,from],[3.52,to],[4.48,to],[7.55,from]]))

const marker = y => torus(1.032,.011).translate(0,y,0).material('#4c2725',.14,.36)
const jacket = strip(all(
  lead(1.035,.026).material('#f85619',.04,.42),
  marker(-.14),marker(-.185),marker(-.89),marker(-.935)
),-.035,-1.93)

// The two strands of the braid wind in opposite directions over a dark liner.
const weave = rate => ring(lead(.022),.863,44).twistY(rate,.89)
const shield = strip(all(
  lead(.866).material('#485360',.68,.4),
  weave(1.12).material('#b4c1ca',.81,.27),
  weave(-1.12).material('#e5eef7',.89,.22)
),-.021,-.96)
const layers = all(
  at(jacket,input(0)),
  strip(lead(.938,.013),-.028,-1.65).material('#303847',.08,.48),
  shield,
  strip(lead(.837,.012),-.014,-.62).material('#698eb8',.83,.23),
  strip(lead(.805,.012),-.007,-.32).material('#182534',.04,.46)
)

// One straight wire and two counterwound concentric rings form a conductor.
const core = all(
  lead(.035),
  ring(lead(.035),.075,6).twistY(-.68,.115),
  ring(lead(.035),.149,12).twistY(.87,.19)
).material('#ff934b',.83,.21)
const liner = lead(.206,.009).material('#352825',.08,.46)
const sleeve = lead(.251,.016)
const wireTips = end => all(
  strip(liner,.01,end+.075),
  strip(core,.021,end+.71)
)
const colors=['#1d61f0','#ffbd17','#02bd96','#f12e10','#293b5e','#cbdceb']
const fan = keyframes([[.45,0],[3.52,-.12],[4.48,-.12],[7.55,0]])
const jackets = colors.map((color,i) =>
  strip(sleeve,0,1.04).material(color,.065,.3)
    .rotateZ(fan).translate(.532,0,0).rotateY(i*Math.PI/3)
)
const outer = all(...jackets,ring(wireTips(1.04).rotateZ(fan),.532,6)).twistY(-.36,1.04)
const inner = all(strip(sleeve,0,1.45).material('#f7ebd9',.07,.31),wireTips(1.45))
const cable = all(layers,outer,inner)
  .intersect(box(3,6,3).material('#303847',.15,.4))
  .rotateY(spin(8,-.59)).rotateZ(-Math.PI/2)

export default defineScene({
  title:'Cross section',
  duration:8,
  radius:3.27,
  background:[.018,.028,.049],
  camera(t) {
    const phase=t*Math.PI/4
    const open=(1-Math.cos(phase))/2
    const yaw=.40+.68*open+.14*Math.sin(phase)
    const tilt=.24+.33*open
    const dist=8.1
    const x=-.74+.37*open-.08*Math.sin(phase), y=-.07-.21*open
    return {
      eye:[x+dist*Math.cos(yaw),y+dist*Math.sin(yaw)*Math.sin(tilt),dist*Math.sin(yaw)*Math.cos(tilt)],
      target:[x,y,0],
      fov:19.5+12.4*open
    }
  },
  controls:[{label:'Jacket offset',min:-.8,max:.85,value:0}],
  solid:cable
})
