// The zoom crosses six octaves, or 64×, in eight seconds. Each motif sits
// within radii 0.51–0.99. Only the current annulus is evaluated per sample.
import { defineScene, input, box, cylinder, logRepeat, mul, prism, sphere, spin, torus } from '../dist/index.js'

const gold = shape => shape.material('#ffbd61', .89, .21)
const raised = (solid, z) => solid.rotateX(Math.PI / 2).translate(0, 0, z)

const enamel = raised(cylinder(.963, .080).subtract(cylinder(.537, .12)), -.012)
  .material('#142137', .55, .35)
const rails = gold(
  raised(torus(.55, .018), .035)
    .union(raised(torus(.939, .022), .037))
    .union(raised(torus(.586, .004), .028))
    .union(raised(torus(.903, .005), .028))
)
const ticks = gold(box(.055, .024, .037, .005)
  .translate(.954, 0, .028).radial(48, 'z'))

function dial(color, sides, radii, count) {
  const setting = gold(prism(sides, radii, .065, .007).round(.012))
    .translate(0, 0, .059)
  const gem = prism(sides, radii, .092, .034)
    .material(color, .39, .14).translate(0, 0, .107)
  const stones = setting.union(gem).scale(input(0)).translate(.744, 0, 0).radial(count, 'z')
  const pearl = sphere(.042).material('#ffe4bc', .29, .25)
  const seat = gold(raised(torus(.043, .009), -.019))
  const beads = pearl.union(seat).translate(.744, 0, .063)
    .radial(count, 'z').rotateZ(Math.PI / count)
  return enamel.union(rails).union(ticks).union(stones).union(beads)
}

const turn = spin(64 / 3)
const sapphire = dial('#0263ed', 8, [.114, .146], 8).rotateZ(turn)
const jade = dial('#03d1af', 6, [.114, .073], 16)
  .rotateZ(mul(turn,-1))
const ruby = dial('#d00840', 8, [.124, .060], 16).rotateZ(turn)

const astrolabe = logRepeat([sapphire, jade, ruby], {
  speed: .75, offset: .19, twist: -Math.PI / 8, slope: .16,
  depth: .16, padding: .01, radius: 3
})

export default defineScene({
  title: 'Infinite astrolabe',
  duration: 8,
  radius: 3.35,
  background: [.007, .014, .03],
  camera(t) {
    const a = t * Math.PI / 4
    return {
      eye: [.89 * Math.sin(a), -.91 * Math.cos(a), 3.8],
      target: [.06 * Math.sin(a), -.075 * Math.cos(a), 0],
      fov: 32
    }
  },
  controls: [{label:'Gem size', min:.62, max:1.06, value:1}],
  solid: astrolabe
})
