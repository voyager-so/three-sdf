![three-sdf · WebGPU / Three.js](https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/header.jpg)

**Solids you can cut, blend and morph live inside your three.js scene.**

[![A coupé turns into a motorcycle on a wet causeway](https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/slipstream.webp)](https://voyager-so.github.io/three-sdf/gallery/#slipstream)

[Live demo](https://voyager-so.github.io/three-sdf/) · [Playground](https://voyager-so.github.io/three-sdf/workbench.html) · [Docs](docs/README.md) · [Get started](#get-started)

A signed distance field describes a surface by the distance to it. Cut a hole with `block.subtract(drill)`, blend two parts with `a.union(b, .08)` or morph between shapes with `morph(a, b, input(0))`. Move the drill or change the input every frame without rebuilding a mesh. See [where this beats triangles and where it does not](docs/triangles.md).

## Gallery

Open a scene to play it live. Workbench, Meridian, Nocturne, Faultline and Leviathan use Three.js. The others use the standalone WebGPU renderer. Relic converts a triangle mesh into a field before cutting it.

<table>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/workbench.html"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/workbench.jpg" width="480" alt="Drill a part"><br>Workbench</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#meridian"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/meridian.webp" width="480" alt="Scan the core of a car"><br>Meridian</a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#nocturne"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/nocturne.webp" width="480" alt="Bore through a tower"><br>Nocturne</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#faultline"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/faultline.webp" width="480" alt="Drop a spire into the harbor"><br>Faultline</a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#mercury"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/mercury.webp" width="480" alt="Merge drops of metal"><br>Mercury</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#relic"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/relic.webp" width="480" alt="Slice an imported knot"><br>Relic</a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#foundry"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/foundry.webp" width="480" alt="Mill a gear"><br>Foundry</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#orrery"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/orrery.webp" width="480" alt="Turn a jeweled dial"><br>Orrery</a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#pelagic"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/pelagic.webp" width="480" alt="Follow a jellyfish"><br>Pelagic</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#leviathan"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/leviathan.webp" width="480" alt="Fly above the clouds"><br>Leviathan</a></td>
  </tr>
  <tr>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#crystal"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/crystal.webp" width="480" alt="Explore crystal spires"><br>Crystal</a></td>
    <td width="50%" align="center"><a href="https://voyager-so.github.io/three-sdf/gallery/#cathedral"><img src="https://raw.githubusercontent.com/voyager-so/three-sdf/main/media/cathedral.webp" width="480" alt="Glide through repeating arches"><br>Cathedral</a></td>
  </tr>
</table>

## Get started

In a bundled app, install Three.js r188 and three-sdf.

```sh
npm i three@0.188 three-sdf
```

Add a moving hole to a lit scene with an initialized `WebGPURenderer` from `three/webgpu`.

```js
import {box, cylinder, wave} from 'three-sdf'
import { createSDFMesh } from 'three-sdf/mesh'

const drill = cylinder(.3, 3)
  .rotateX(Math.PI / 2)
  .translate(wave(-.5, .5, 4), 0, 0)
const block = box(2, 2, 1, .12)
  .material('#168594')
const cut = block.subtract(drill)
const part = createSDFMesh(cut, {radius: 1.1})
scene.add(part)

renderer.setAnimationLoop(ms => {
  part.setTime(ms / 1000)
  renderer.render(scene, camera)
})
```

Keep the solid inside the [bounding cube](docs/three.md#add-a-solid-to-an-existing-project) for the whole animation. Call `part.dispose()` when done.

<details>
<summary>Complete Vite page with a floor and shadows</summary>

The HTML examples use bare imports and need a bundler. Scaffold a Vite app with this command.

```sh
npm create vite@latest my-three-sdf-app -- --template vanilla
```

In the app directory, install three-sdf and Three.js.

```sh
npm install three-sdf three@0.188
```

Replace the app’s root `index.html` with this page and run `npm run dev`. A cylinder cuts through a rounded block, and a directional light casts the cut solid’s shadow onto a floor.

```html
<!doctype html>
<title>three-sdf with Three.js</title>
<link rel="icon" href="data:,">
<script type="module">
  import {
    WebGPURenderer, Scene, PerspectiveCamera, Mesh, PlaneGeometry,
    MeshStandardMaterial, HemisphereLight, DirectionalLight
  } from 'three/webgpu'
  import { box, cylinder } from 'three-sdf'
  import { createSDFMesh } from 'three-sdf/mesh'

  const renderer = new WebGPURenderer({ antialias: true })
  renderer.setSize(640, 400)
  renderer.shadowMap.enabled = true
  document.body.append(renderer.domElement)
  await renderer.init()

  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 640 / 400, 0.1, 30)
  camera.position.set(3, 2.5, 5)
  camera.lookAt(0, 0, 0)

  const drill = cylinder(0.53, 3).rotateX(Math.PI / 2)
  const solid = box(1.8, 1.8, 1.8, 0.16).material('#287d91', 0.42).subtract(drill)
  const part = createSDFMesh(solid, { radius: 1 })
  part.castShadow = part.receiveShadow = true

  const floor = new Mesh(new PlaneGeometry(16, 16), new MeshStandardMaterial({ color: '#c6bdb2' }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.92
  floor.receiveShadow = true

  const sun = new DirectionalLight(0xfff3df, 3)
  sun.position.set(-3, 5, 5)
  sun.castShadow = true
  sun.shadow.mapSize.set(512, 512)
  sun.shadow.bias = -0.0025
  scene.add(part, floor, sun, new HemisphereLight(0xddeeff, 0xa89685, 1.5))
  renderer.render(scene, camera)
</script>
```

Set `castShadow` and `receiveShadow` independently on SDF meshes, as you would on other Three.js meshes. See the [Three.js guide](docs/three.md) for light types, shadow settings and depth.

A cut surface takes the cutter’s material. Use `.material(...)` on `drill` to set its finish.

For TypeScript, use 6.0 or later with the DOM library, which includes the WebGPU types. On 5.9, run `npm install -D @webgpu/types@0.1.67` and add `"@webgpu/types"` to `compilerOptions.types`.

</details>

## For coding agents

> Install three@0.188 and three-sdf. Read https://raw.githubusercontent.com/voyager-so/three-sdf/main/skills/three-sdf/SKILL.md and follow docs/recipes.md to make a teal plate with three adjustable holes. Run it locally in a WebGPU browser. Change the radius and verify that all three holes update. Check the console and fix any errors.

[Integration skill](https://github.com/voyager-so/three-sdf/blob/main/skills/three-sdf/SKILL.md) · [Runnable recipes](docs/recipes.md)

## Standalone WebGPU

<details>
<summary>Animate a cut on a canvas without Three.js</summary>

Install just three-sdf for a standalone renderer.

```sh
npm install three-sdf
```

Use this HTML entry point with a bundler. The sphere travels through a rounded blue block.

```html
<!doctype html>
<title>three-sdf standalone</title>
<link rel="icon" href="data:,">
<canvas width="800" height="500"></canvas>
<script type="module">
  import { box, sphere, wave, defineScene, createRenderer } from 'three-sdf'

  const block = box(2, 2, 2, 0.16).material('#2846cf', 0.35)
  const cutter = sphere(1.1).translate(wave(-2, 2, 6), 0, 0.6)
  const scene = defineScene({
    title: 'First cut', duration: 6, radius: 2,
    solid: block.subtract(cutter, 0.04),
    camera: () => ({ eye: [3, 2, 5], target: [0, 0, 0], fov: 38 })
  })

  const renderer = await createRenderer(document.querySelector('canvas'))
  const draw = await renderer.compile(scene)
  function frame(ms) {
    draw(ms / 1000)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
</script>
```

[Live inputs](docs/gallery.md#build-a-scene) · [Lighting and lenses](docs/light.md) · [Patterns](docs/patterns.md)

</details>

## Limits

- WebGPU only. The adapter requires Three.js r188 and opaque solids. Keep the camera and near plane outside the bounding cube.
- Three.js clipping planes and `ClippingGroup` are unsupported. Use a [half-space intersection](docs/three.md#clipping) for a section.
- Tested in Chrome on one Apple M5 Max. Complex scenes can be slow at high resolutions. The clips use fixed timestamps and edited playback speeds. [Measure your scene](docs/bench.md) on the target GPU.

[Run the gallery locally](docs/gallery.md) · [Capture clips](tools/README.md) · [Discord](https://discord.com/invite/voyagerai)

## License

[MIT OR Apache-2.0](LICENSE).
