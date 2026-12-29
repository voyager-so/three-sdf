// A complete scene with an animated Boolean cut and no handwritten shaders.
import { defineScene, input, box, cylinder, sphere, spin, wave } from '../dist/index.js'

const stock = box(2, 2, 2, 0.22).material('#2355db', 0.25)
const bore = cylinder(0.54, 3.5).material('#f8bc57', 0.86)
const hole = bore.union(bore.rotateX(Math.PI/2)).union(bore.rotateZ(Math.PI/2))
const cut = sphere(1.1).translate(wave(-2.5, 2.5, 8), 0.35, 0.65)
  .material('#ff6029', 0.35)

export default defineScene({
  title: 'First cut',
  duration: 8,
  radius: 1.8,
  camera() { return { eye: [2.5, 2.6, 4.5], target: [0, 0, 0], fov: 37 } },
  controls: [{ label: 'Bore scale', min: 0.65, max: 1.35, value: 1 }],
  solid: stock.subtract(hole.scale(input(0)), 0.08).subtract(cut, 0.06).rotateY(spin(8))
})
