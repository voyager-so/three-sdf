// Four forged wheels close into two as the monocoque flows into a racer.
// The body is a field morph. The running gear follows its own hard points so
// wheel rims stay circular and the tyres stay on the ground throughout the shot.
import {
  box, cylinder, capsule, torus, ellipsoid, extrude, halfSpace,
  union, groupedUnion, mirror, input, mul, add, morph, sphereCloud, capsuleCloud
} from '../dist/index.js'

const chrome=s=>s.material('#b7d0df',.87,.216)
const platinum=s=>s.material('#a9bed3',.975,.137)
const alloy=s=>s.material('#8093a6',.81,.375)
const copper=s=>s.material('#e18837',.66,.228,.23)
const red=s=>s.material('#e13519',.27,.24)
const enamel={color:'#088f9f',metallic:.88,roughness:.142,iridescence:.08,film:596}
const paint=s=>s.material(enamel.color,enamel)
const glass=s=>s.material('#0c1623',.82,.13)
const carbon=s=>s.material('#192335',.57,.34)
const amber=s=>s.material('#ff660e',.31,.21,2.2)
const neon=s=>s.material('#82faff',.15,.18,5.6)
const disk=(r,d)=>cylinder(r,d).rotateX(Math.PI/2)
const hoop=(r,w)=>torus(r,w).rotateX(Math.PI/2)
const both=s=>mirror(s,'z')
const u=input(0)
const lerp=(a,b)=>add(a,mul(b-a,u))

// A drilled rotor and fixed caliper sit behind the swept spokes.
const spokes=alloy(union(
  capsule([.066,-.009,.109],[.262,.072,.096],.022),
  capsule([.122,.014,.107],[.27,-.053,.106],.013)
).radial(6,'z').rotateZ(input(1)))
const tyreRadius=.39
const wheel=groupedUnion(
  cylinder(tyreRadius,.233,.052).subtract(torus(tyreRadius,.007).repeat(3,.044,'y'))
    .rotateX(Math.PI/2).subtract(disk(.261,.27)).material('#171920',.025,.51),
  chrome(hoop(.267,.014).translate(0,0,.103)),
  hoop(.293,.006).translate(0,0,.116).material('#fc710e',.56,.241,.78),
  cluster(disk(.302,.266),
    alloy(disk(.211,.029).subtract(disk(.108,.065))
      .subtract(disk(.016,.069).translate(.172,0,0).radial(14,'z')).translate(0,0,.036)),
    red(box(.073,.162,.076,.025).translate(.175,0,.053)),
    spokes,carbon(disk(.081,.247)),chrome(disk(.056,.26)))
).bounded(.45,.29)
// Pull the track inward after the arches dissolve. Derive wheel height
// directly from the tyre radius to keep both axles in contact with the ground.
const bikeScale=1.39,wheelScale=lerp(1,bikeScale),track=input(2),burst=input(3)
const axle=chrome(disk(.036,.24)).translate(0,0,mul(.145,u))
const wheelX=lerp(1.47,1.28),wheelY=mul(tyreRadius,wheelScale)
const rolling=union(wheel.scale(wheelScale),axle).translate(wheelX,0,0)
// The fork unfolds from the front axle while the swing arm meets the
// frame from the rear. Thin rods would disappear in a distance blend.
const fork=union(
  alloy(disk(.077,.073)),
  chrome(capsule([0,0,0],[.622,1.124,0],.037)),
  copper(cylinder(.054,.485,.012).rotateZ(-.506).translate(.178,.32,0)),
  carbon(cylinder(.058,.132,.01).rotateZ(-.506).translate(.088,.159,0)),
  carbon(capsule([.108,.142,.022],[.499,1.061,.053],.012))
).bounded(1.39,.82).rotateZ(lerp(-.92,0)).scale(u).translate(mul(-1,wheelX),0,mul(.235,u))
const swing=union(
  carbon(capsule([0,0,0],[-1.118,.134,.011],.061)),
  alloy(capsule([-.042,.011,0],[-.732,.372,-.05],.033)),
  chrome(disk(.067,.057))
).bounded(1.21,.81).scale(u).translate(wheelX,0,mul(.227,u))
// The mudguard grows down from a short arc concentric with the front tyre.
const fender=paint(disk(.434,.251).subtract(disk(.42,.31))
  .intersect(box(.743,.28,.4).translate(-.051,lerp(.816,.409),0))
  .round(.01)).bounded(.485,.29).scale(wheelScale).translate(mul(-1,wheelX),0,0)
const wheels=pair=>both(union(pair,fork,swing,fender).translate(0,wheelY,track))

// Side profile, then the near wheel arches. Mirror across Z for the far side.
const openings=mirror(disk(.42,.8).translate(1.47,.39,.85))
const shoulder=ellipsoid(.73,.29,.34).translate(1.48,.596,.62)
const lower=extrude([[-2.173,.196],[1.97,.196],[2.08,.65],[1.84,.74],[.42,.688],[-1.32,.635],[-2.09,.441]],1.551).round(.1)
  .union(mirror(shoulder),.145)
  .subtract(ellipsoid(.72,.36,.32).rotateZ(.48).translate(.775,.415,1.086),.044)
  .subtract(openings,.018)
const cabin=ellipsoid(1.54,.622,.706).translate(.244,.58,0)
const sideInlet=ellipsoid(.346,.123,.087).rotateZ(.83).translate(.727,.425,.804)
// Bounds enclose the field of each trim group in folded coordinates.
// Keep the chassis first so it can reject whole groups even mid-morph.
function cluster(bound,...parts){return union(...parts).guardedBy(bound)}
const coupe=both(groupedUnion(
  paint(lower).subtract(carbon(sideInlet),.014),
  cluster(box(2.1,1.1,.5).translate(0,.48,.825),
    glass(sideInlet.translate(0,0,-.047)),
    chrome(box(.226,.018,.039,.009).repeat(4,.061,'y').rotateZ(.196).translate(.682,.375,.833)),
    carbon(box(.193,.025,.026,.011).translate(.276,.669,.875)),
    chrome(capsule([-.991,.714,.845],[.936,.781,.844],.009))),
  cluster(box(3.2,1.4,1.46).translate(.244,.58,0),
    glass(cabin),
    paint(ellipsoid(1.55,.63,.718).translate(.244,.58,0)
      .intersect(box(.055,1.21,1.48).rotateZ(-.78).translate(-.118,1.04,0))),
    paint(ellipsoid(.688,.225,.582).translate(.355,.995,0)),
    paint(capsule([.428,1.102,.488],[1.479,.76,.559],.058))),
  cluster(halfSpace([1,0,0],-2.07),
    glass(box(.215,.175,1.59,.064).translate(-2.183,.288,0)),
    chrome(box(.029,.076,.036,.011).repeat(19,.077,'z').translate(-2.292,.276,0)),
    neon(box(.034,.014,1.46,.006).translate(-2.297,.212,0))),
  carbon(box(4.52,.052,1.853,.025).translate(-.059,.12,0).subtract(openings)),
  cluster(halfSpace([1,0,0],-1.19),
    glass(capsule([-2.223,.455,.263],[-2.12,.534,.737],.06)),
    neon(capsule([-2.286,.461,.263],[-2.18,.558,.74],.018)),
    neon(capsule([-2.18,.558,.74],[-1.871,.716,.887],.018)),
    carbon(box(.035,.036,.193,.016).repeat(4,.077,'x').rotateZ(.132).translate(-1.354,.729,.286))),
  cluster(halfSpace([-1,0,0],-1.97),
    carbon(box(.207,.269,1.624,.077).translate(2.082,.381,0)),
    alloy(box(.042,.135,.029,.012).repeat(17,.084,'z').translate(2.189,.353,0)),
    amber(box(.039,.041,1.59,.012).translate(2.173,.677,0))),
  cluster(box(.4,.21,.47).translate(-.69,.81,.84),
    chrome(capsule([-.58,.76,.641],[-.71,.812,.965],.021)),
    paint(ellipsoid(.133,.054,.09).translate(-.73,.823,.97)))
))

// A pair of recessed projectors under a narrow running light.
const lamp=union(
  glass(cylinder(.092,.064,.011)),
  chrome(torus(.071,.009).translate(0,.033,0)),
  neon(cylinder(.051,.026,.007).translate(0,.039,0))
).rotateZ(1.263).rotateY(.27).translate(-1.186,1.435,.164)
const nose=union(
  paint(extrude([[-.352,1.432],[-1.082,1.292],[-1.189,1.466],[-.697,1.635]],.53).round(.042)),
  glass(ellipsoid(.382,.157,.245).rotateZ(.593).translate(-.782,1.639,0)),
  lamp,neon(capsule([-1.219,1.517,.064],[-.963,1.568,.321],.013)),
  carbon(capsule([-1.181,1.317,.179],[-.769,1.364,.344],.024))
)
const engine=groupedUnion(
  carbon(ellipsoid(.597,.391,.329).translate(.049,.853,0)),
  cluster(halfSpace([1,0,0],-.013),
    alloy(box(.355,.027,.206,.01).repeat(5,.051,'y').rotateZ(-.36).translate(-.265,.939,.222)),
    carbon(box(.174,.425,.378,.05).rotateZ(.412).translate(-.548,.831,0)),
    alloy(box(.029,.021,.306,.007).repeat(7,.047,'y').rotateZ(.412).translate(-.636,.799,0))),
  cluster(box(.47,.47,.2).translate(.136,.829,.31),
    alloy(disk(.233,.122).translate(.136,.829,.281)),
    carbon(disk(.196,.14).translate(.136,.829,.303)),
    copper(hoop(.145,.011).translate(.136,.829,.381)),
    chrome(disk(.045,.042).translate(.136,.829,.375)))
)
const cowl=paint(extrude([
  [-.566,.902],[-.328,.35],[.254,.299],[.441,.482],
  [-.148,.562],[-.449,1.168],[-.711,1.283]
],.49).round(.061))
const tank=paint(ellipsoid(.514,.307,.354).rotateZ(-.196).translate(-.144,1.35,0)
  .union(ellipsoid(.282,.174,.291).translate(-.496,1.364,0),.103)
  .subtract(ellipsoid(.316,.194,.164).rotateZ(-.17).translate(.19,1.183,.374),.038))
const silencer=union(
  alloy(cylinder(.091,.641,.018)).subtract(glass(cylinder(.068,.167).translate(0,.289,0))),
  carbon(cylinder(.102,.414,.016)),
  copper(torus(.097,.009).repeat(2,.341,'y'))
).rotateZ(-1.134).translate(1.002,.768,.371)
const bike=both(groupedUnion(
  engine,
  cowl.guardedBy(box(1.3,1.13,.62).translate(-.135,.79,0)),
  tank.guardedBy(box(1.25,.935,.81).translate(-.2,1.354,0)),
  nose.guardedBy(box(1.02,.81,.76).translate(-.8,1.64,0)),
  cluster(halfSpace([0,-1,0],-1.6),
    chrome(cylinder(.099,.044,.009).rotateZ(-.141).translate(-.142,1.649,0))),
  cluster(halfSpace([-1,0,0],-.03),
    carbon(capsule([.472,1.346,.26],[.101,.867,.242],.058)),
    chrome(capsule([.62,.608,.192],[.411,1.213,.206],.041)),
    carbon(ellipsoid(.434,.069,.249).translate(.546,1.282,0)),
    paint(ellipsoid(.528,.108,.219).rotateZ(.288).translate(.928,1.31,0)),
    carbon(capsule([.446,1.117,.171],[1.366,1.397,.117],.049)),
    amber(box(.067,.047,.348,.019).translate(1.397,1.443,0))),
  chrome(hoop(.084,.021).repeat(7,.053,'y').rotateZ(.34).translate(.49,.913,.214)),
  cluster(halfSpace([0,-1,0],-1.52),
    carbon(capsule([-.841,1.551,.284],[-.771,1.81,.564],.018)),
    glass(ellipsoid(.126,.055,.071).rotateY(-.59).translate(-.782,1.805,.574))),
  cluster(box(1.8,.8,.44).translate(.52,.72,.35),
    alloy(capsule([.041,.474,.345],[.877,.718,.374],.045)
      .union(capsule([-.281,.677,.258],[.041,.474,.345],.042),.093)),
    silencer),
  cluster(halfSpace([0,-1,0],-1.54),
    chrome(capsule([-.589,1.574,.148],[-.391,1.695,.55],.031)),
    carbon(capsule([-.391,1.695,.55],[-.333,1.712,.742],.045)))
))

// Fold a curling sheet over the bonnet, then tip it into the fuel tank.
// The rear edge and the silver wake shear away on different axes.
const crest=ellipsoid(1.066,.682,.446).rotateZ(-.173).translate(-.159,.536,.147)
  .subtract(ellipsoid(.839,.397,.797).rotateZ(-.236).translate(-.57,.712,.188),.093)
  .union(ellipsoid(.271,.112,.152).rotateZ(.667).translate(-.856,1.047,.298),.124)
  .rotateZ(lerp(.636,-.594))
const wake=ellipsoid(.946,.164,.279).rotateZ(.713).translate(.822,.357,-.196)
  .rotateX(lerp(-.86,.88))
const foam=chrome(ellipsoid(.814,.127,.164).rotateY(-.331).rotateZ(.567).translate(.499,.196,.672))
  .rotateX(lerp(-.64,.681))
const liquid=paint(ellipsoid(1.38,.449,.684)
  .union(ellipsoid(.78,.201,.502).translate(-.11,-.311,.129),.153)
  .union(crest,.233).union(wake,.188))
  .union(foam,.121).ripple('y',.069,[5.35,0,2.2],mul(u,-9.6))

// Two arcs of droplets rotate away from the crest and back into the tank.
const spray=Array.from({length:32},(_,i)=>{
  const t=i/32,a=i*2.39996323
  const r=.015+.078*(.5+.5*Math.sin(23*i))**3
  const x=i%2 ? -.41-1.423*t : .431+1.386*t
  const y=i%2 ? 1.248-1.205*t*t : .22+2.376*t-1.653*t*t
  const z=.135+.679*Math.sin(7.9*i)
  // Lower the near edge of the spray so even the largest drops clear the frame.
  return [x+.107*Math.sin(a),Math.min(y+.215*Math.cos(a),1.52-r-.2*z),z,r]
})

// Both shots pull the droplets back into the same shell. Bound the whole
// splash before scaling so the dry endpoints can skip the particle cloud.
const shell=morph(coupe,bike,u,enamel).round(mul(.02625,burst))
function melt(sheet,particles,blend){
  const drops=particles.rotateZ(lerp(-.318,.314)).rotateY(lerp(.7,-.59))
  const splash=sheet.union(drops,blend).bounded(2.337,.68).scale(burst)
  return shell.gridUnion(splash.translate(0,.892,0),mul(.117,burst))
}

export const platformY=-.818
// Test the wheels first. A grid sample of the skin can rule out the
// whole morph without assuming continuity across spoke sectors.
const body=(pair,skin)=>wheels(pair).gridUnion(skin).translate(0,platformY,0).bounded(2.66,.32)
export const vehicle=body(mirror(rolling),melt(liquid,chrome(sphereCloud(spray,{indexRadius:2.5})),.118))

// In Slipstream the wind pulls the roof into a tapered foil. The hollow
// underside keeps a gap above the enamel ribbon as the trailing edge lifts.
const foil=ellipsoid(1.163,.458,.395).rotateZ(.544).translate(-.071,.531,.137)
  .subtract(ellipsoid(1.108,.413,.669).rotateZ(.428).translate(.586,.51,.148),.123)
  .union(ellipsoid(.819,.074,.131).rotateZ(.213).translate(.742,1.104,.223),.109)
  .rotateZ(lerp(.543,-.48))
const tail=ellipsoid(1.061,.141,.297).rotateZ(.301).translate(.857,.257,-.186)
  .rotateX(lerp(-.86,.88))
const ribbon=paint(ellipsoid(1.216,.109,.184).rotateY(-.126).rotateZ(.16).translate(.067,.146,.62))
  .rotateX(lerp(-.64,.681))
const sheet=platinum(ellipsoid(1.435,.375,.659)
  .union(ellipsoid(1.173,.216,.562).rotateZ(.107).translate(.161,-.245,.267),.181)
  .union(foil,.233).union(tail,.188))
  .union(ribbon,.121).ripple('y',.058,[5.27,.812,3.44],mul(u,-9.6))

// Two arcs of windblown droplets. Stretch the smallest beads furthest.
const streaks=Array.from({length:14},(_,i)=>{
  const t=i/14,a=i*2.39996323
  const r=.017+.057*(.5+.5*Math.sin(23*i))**3
  const x=(i%2 ? .244+1.292*t : -1.248+2.895*t)+.092*Math.sin(a)
  const y=(i%2 ? 1.34+.061*t-.315*t*t : .516+1.723*t-1.32*t*t)+.124*Math.cos(a)
  const z=.105+.632*Math.sin(7.9*i)
  const length=(.092-r)*(1.06+.93*Math.cos(a))
  // Keep the near edge inside the frame.
  const roof=1.504-r-.218*z
  const rise=length*(i%2 ? .51-t*.67 : .959-t)
  return [x,Math.min(y,roof),z,x+length,Math.min(y+rise,roof),z-.057*Math.sin(a),r]
})

// A thin filament separates from the lower sheet in the slipstream.
function filament(t){
  return [-.634+2.453*t,.274+.533*t+.235*Math.sin(Math.PI*t*1.31),.452+.255*Math.sin(5.74*t)]
}
for(let i=0;i<8;i++) streaks.push([...filament(i/8),...filament((i+1)/8),.032-.002*i])

// A pair of swept lips rises above the tread as the track pulls inward.
// Lift the clipping plane well clear at dry endpoints so an empty arch
// cannot shorten the march near the tyres or perturb their reflections.
const dry=add(1,mul(-1,burst))
const trim=halfSpace([.23,-1,0],add(-.198,mul(-4,mul(dry,dry))))
const lip=hoop(.426,.036).intersect(trim,.057)
const arches=both(mirror(paint(lip).scale(wheelScale)
  .translate(wheelX,wheelY,add(track,.048))))
const racingShell=melt(sheet,platinum(capsuleCloud(streaks,{indexRadius:2.5})),.069).union(arches,mul(.135,burst))

// On the road both axles turn in the same direction. Rotate the front
// assembly a half-turn about Z instead of reflecting the rear assembly.
export const driving=body(rolling.radial(2,'z'),racingShell)

function phase(t,bias){
  const f=Math.max(0,Math.min(1,(t-1.46)/2.86))
  return Math.max(0,Math.min(1,f*f*(3-2*f)+bias))
}

// Keep four live values in one uniform block. Only the morph bias
// comes from the player. Scrubbing never depends on a previous frame.
export function updateVehicle(t,v,velocity){
  const bias=v[0],a=phase(t,bias)
  v[0]=a
  v[1]=t*.52
  v[2]=.802*(1-a)*(1-a)*(1+2*a)
  v[3]=4*a*(1-a)
  if(velocity){
    // Integrate angular speed over the changing tyre radius, even on seeks.
    const dt=t/64
    let angle=0
    for(let i=0;i<64;i++){
      const time=(i+.5)*dt
      angle+=velocity(time)*dt/(tyreRadius*(1+(bikeScale-1)*phase(time,bias)))
    }
    v[1]=angle
  }
}
