// Each punch is also its own cutting volume. The same travel curve drives the
// moving die and the permanent cut, which stops at the bottom of the stroke.
import { defineScene, input, box, cylinder, keyframes, torus } from '../dist/index.js'

const all = (...parts) => parts.reduce((a,b) => a.union(b))
const metal = s => s.material('#dce2e8', .63, .26)
const brass = s => s.material('#ffb64b', .89, .19)
const lacquer = s => s.material('#183752', .51, .24)
const at = (s,y) => s.translate(0,y,0)
const array = (s,r,n) => s.translate(r,0,0).radial(n)

const bed = all(
  lacquer(at(cylinder(1.69,.56,.095),-.70)),
  lacquer(at(cylinder(1.47,.30,.055),-.35)),
  brass(at(torus(1.52,.056),-.414)),
  brass(at(torus(1.68,.029),-.665)),
  brass(at(torus(1.682,.014),-.75)),
  metal(at(array(cylinder(.038,.036,.007),1.613,16),-.43))
)

const bore = all(
  cylinder(.345,1.14,.008),
  array(box(.53,1.14,.386,.12),.865,8),
  array(cylinder(.061,1.14,.006),1.312,16)
)
const teeth = all(
  array(box(.36,1.14,.215,.05),1.635,16),
  // The ring cutters sit higher than the teeth to leave two shallow seats.
  at(torus(.468,.075),.515-.57),
  at(torus(1.188,.041),.485-.57)
)
function stroke(start, retract) {
  const keys = [[start,5.08],[start+.86,.24]]
  if (retract) keys.push([start+.97,.24],[start+1.6,5.08])
  return keyframes(keys)
}
const blank = metal(cylinder(1.65,.392,.041))
const rotor = blank
  .subtract(metal(at(bore,stroke(.25,false))),.04)
  .subtract(metal(at(teeth,stroke(2.1,false))),.03)

const ram = all(
  lacquer(cylinder(1.81,.296,.046)),
  brass(torus(1.80,.028)),
  brass(at(cylinder(.88,.23,.034),.20)),
  lacquer(at(cylinder(.61,3.2,.04),1.78))
)
// Paint the two moving arrays separately to keep the cut faces bright silver.
const tooling = at(ram,keyframes([[.25,5.78],[1.11,.94],[1.22,.94],[1.85,5.78],
                                  [2.10,5.78],[2.96,.94],[3.07,.94],[3.70,5.78]]))
  .union(all(at(bore,stroke(.25,true)),at(teeth,stroke(2.1,true)))
    .material('#ff7c2c', .62, .28))

// Show the press fit, explode the layers, reassemble, feed the next blank.
const lift = (rest,travel,start,end) => keyframes([
  [start,5.04],[end,rest],[4.75,rest],[5.85,rest+travel],[6.35,rest+travel],[7,rest]
])
const stud = brass(cylinder(.055,.412,.016))
  .union(at(cylinder(.058,.041,.011).material('#056bb4',.45,.16),.20))
const rings = all(
  brass(at(torus(.468,.072),lift(.187,.53,3.60,4.55))),
  brass(at(torus(1.188,.038),lift(.193,.31,3.60,4.55))),
  at(array(stud,1.312,16),lift(.015,.84,3.88,4.72))
)
const product = rotor.union(rings)
  .rotateY(keyframes([[4.56,0],[7.52,2.55]]))
  .translate(keyframes([[7,0],[7.88,6.45]]),keyframes([[4.75,0],[5.85,.66],[6.35,.66],[7,0]]),0)
const next = blank.translate(keyframes([[7.12,-6.45],[8,0]]),0,0)
const scene = all(bed,tooling,at(product,input(0)),next)

export default defineScene({
  title:'Impossible factory',
  duration:8,
  radius:4.35,
  background:[.024,.036,.06],
  camera(t) {
    const phase = Math.PI * t / 4
    const orbit = .5 - .78 * Math.sin(phase)
    const reveal = Math.exp(-((t-5.92)**2)*1.9)
    const elevation = .80 - .31*Math.sin(phase) - .73*reveal
    const focus = .22 - .14*Math.cos(phase) + .21*reveal
    const reach = 6.68 + .33*Math.sin(phase)
    return {
      eye:[reach*Math.cos(elevation)*Math.sin(orbit),
           reach*Math.sin(elevation)+focus,
           reach*Math.cos(elevation)*Math.cos(orbit)],
      target:[0,focus,0],fov:39
    }
  },
  controls:[{label:'Assembly lift',min:0,max:1.2,value:0}],
  solid:scene
})
