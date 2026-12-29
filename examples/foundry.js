// A CNC spindle mills a cam profile into a cobalt blank. Each mark is a real
// swept cut in the workpiece's local space, kept after the tool has passed.
import {
  editable, defineScene, input, spin, wave, keyframes, mul,
  torus, cylinder, box, sphere, capsule, union
} from '../dist/index.js'

const copper=s=>s.material('#ec884f',.87,.21)
const steel=s=>s.material('#c2d0e3',.86,.24)
const dark=s=>s.material('#182437',.62,.31)
const ice=s=>s.material('#58deff',.24,.23,2.8)
const at=(s,y)=>s.translate(0,y,0)
const band=(r,h,y,bevel=.008)=>at(cylinder(r,h,bevel),y)
const hoop=(r,w,y)=>at(torus(r,w),y)
const ring=(s,r,n)=>s.translate(r,0,0).radial(n)

const blank=cylinder(1.65,.354,.032).translate(0,-.177,0)
  .subtract(cylinder(.275,1),.024)
  .subtract(ring(cylinder(.099,1),.473,8),.009)
  .subtract(hoop(1.516,.018,-.002))
  .subtract(ring(band(.055,.065,0),1.515,30),.004)
  .subtract(ring(box(.24,.13,.045,.016).translate(0,-.191,0),1.58,96))
  .material('#36455a',.89,.255)
const job=editable(blank,{capacity:128,cutColor:[2.15,.409,.037],metallic:.58,roughness:.19})
const backing=union(
  dark(band(1.86,.29,-.509,.06)),copper(band(1.805,.033,-.376)),
  steel(band(1.878,.077,-.586)),ice(hoop(1.86,.017,-.509)),
  dark(band(2.47,.265,-.78,.055)),copper(hoop(2.264,.024,-.64)),
  ice(hoop(1.98,.013,-.639)),
  steel(ring(band(.059,.06,-.633),2.102,32)),
  ring(box(.125,.054,.04,.009).material('#86613d',.62,.28).translate(0,-.652,0),2.35,80),
  dark(box(8.23,.12,.335,.025).repeat(24,.35,'z').translate(0,-.918,0)),
  copper(hoop(2.476,.024,-.74)),
  dark(ring(box(.41,.28,.216,.036).translate(0,-.631,0),2.435,8)),
  steel(ring(band(.068,.08,-.48),2.45,8))
)
const hub=union(copper(hoop(.579,.018,-.002)),steel(hoop(.625,.009,-.003)),copper(hoop(1.444,.008,-.002)),steel(band(.265,.345,-.154,.018)),copper(hoop(.203,.016,.015)),
  dark(band(.145,.079,.019)),ice(band(.059,.021,.057)))

const width=input(0)
const spindle=union(
  copper(band(.102,.146,.218,.023)),
  steel(band(.159,.088,.312)),
  dark(band(.136,.37,.493)),
  copper(hoop(.138,.017,.384).repeat(6,.049,'y').translate(0,.126,0)),
  steel(band(.232,.102,.682,.021)),
  dark(band(.27,.74,1.101,.035)),
  ice(band(.274,.051,.81)),
  copper(band(.274,.038,1.323)),
  steel(ring(box(.041,.263,.055,.015).translate(0,1.068,0),.27,14))
)
const rail=steel(band(.169,3.52,3.19))
const flash=keyframes([[.28,.002],[.47,1],[4.82,1],[4.99,.002]])
function embers(n,period,offset,tilt) {
  const distance=wave(.115,.71,period,offset)
  return capsule([-.079,0,0],[.078,0,0],.006)
    .translate(distance,0,0).rotateZ(tilt).radial(n)
    .rotateY(spin(7*period)).material('#ff741c',.25,.16,12)
}
const sparks=union(
  ice(band(.03,.172,.045)),
  sphere(.065).scale(width).material('#fff4bf',.1,.22,25),
  embers(5,.239,0,.52),embers(9,.192,1.4,.19),embers(7,.123,1.8,.59),embers(4,.175,.6,.28)
).scale(flash).translate(0,.055,0)

const tool=union(spindle,rail,sparks).translate(input(1),input(2),input(3))
const reveal=keyframes([[4.97,0],[6,1.17]])
const workpiece=job.solid.rotateY(reveal)
const path=[]
for(let i=0;i<=100;i++){
  const a=i*Math.PI/50-.6
  const r=1.086+.229*Math.cos(10*a)
  path.push([r*Math.sin(a),-.035,r*Math.cos(a)])
}
function motion(t) {
  const f=Math.max(0,Math.min(100,(t-.45)/4.42*100))
  const i=Math.min(99,Math.floor(f))
  const [x,y,z]=path[i].map((a,k)=>a+(path[i+1][k]-a)*(f-i))
  const h=Math.max(0,.39-t/.98,(t-4.87)/.58)
  return {i,point:[x,y,z],lift:Math.min(3,h*h*2.6)}
}

let previousRadius,previousTime
export default defineScene({
  title:'Foundry · orbital mill',duration:6,radius:5.3,
  solid:union(backing,hub,workpiece,tool),
  environment:{sky:'#000419',horizon:'#243957',studio:.87},
  lens:{threshold:1.1,bloom:.57,vignette:.68,fringe:.0009},
  lighting:{key:[-.73,.89,.2],exposure:.97,shadows:.93},
  controls:[{label:'Bit width',min:.46,max:1.45,value:1}],
  update(t,values){
    const {i,point,lift}=motion(t)
    const r=values[0]*.099
    values[1]=point[0]
    values[2]=lift
    values[3]=point[2]
    if(t===previousTime && r===previousRadius) return
    previousTime=t
    // Keep every completed segment. Replace the partial tip when scrubbing.
    // A radius change replays the path from the original blank.
    if (r !== previousRadius || t < .45) job.clear()
    previousRadius = r
    if (t >= .45) {
      if (job.count) job.undo()
      while (job.count > i) job.undo()
      for (let k = job.count; k < i; k++) job.carve(path[k],r,path[k+1])
      job.carve(path[i],r,point)
    }
  },
  camera(t) {
    const a=.37+t*.34
    const u=Math.min(1,t/5)
    const e=.25+u*1.16
    const d=2.21+u*4.9
    const pan=.996*(1-u*u*(3-2*u))
    const theta=2*Math.PI*Math.max(0,Math.min(1,(t-.45)/4.42))-.6
    const target=[Math.sin(theta)*pan*1.086,.247-.38*u,Math.cos(theta)*pan*1.086]
    return {eye:[target[0]+d*Math.sin(a)*Math.cos(e),d*Math.sin(e),
      target[2]+d*Math.cos(a)*Math.cos(e)],target,fov:37}
  }
})
