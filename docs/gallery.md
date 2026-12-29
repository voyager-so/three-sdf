# Gallery and integration guide

[Overview](../README.md) · [Author a scene](scene.md) · [Record a movie](../tools/README.md)

## Run

Use Node 22 or newer, npm and a WebGPU browser.

```sh
npm ci
npm run dev
```

Open [the player](http://127.0.0.1:8080). Drag to orbit, scroll or pinch to zoom, use Space to pause and R to reset the view. Scrub the time bar to stop on a cut. Move the second slider to change the geometry live. Switch between adaptive 30/60 fps targets and fixed resolutions. The readout reports actual submitted frame cadence and internal resolution. The player limits outstanding submissions to two. Pausing an adaptive render restores full quality. With a lens, the player averages up to 16 samples per pixel while still.

`npm test` checks the build, enforces the 50 KiB gzip ceiling and runs the graph tests. `npm run build` also creates a self-contained `dist/three-sdf.html` with seventeen standalone scenes and readable source links. Open it directly in a WebGPU browser or serve over localhost if local files restrict GPU access. There is no WebGL fallback.

## Run the interactive showcase

Install the optional Three dependency under its own directory and build the single-file gallery.

```sh
npm install --prefix tools/three --no-package-lock --no-save --ignore-scripts three@0.188.0
npm run showcase
```

Open `dist/three-sdf-showcase.html` in a WebGPU browser to try thirteen scenes. Three is embedded only in the optional showcase. **Benchmark** times 60 draws on your device. Choose a fixed resolution to compare identical workloads. See [timing details](bench.md), [lighting and optics](light.md), [profiles and splines](shapes.md), and [Three integration](three.md). To exercise the full gallery under Playwright, run `node tools/gallery-test.js --showcase` after installing Chromium.

The camera button pauses the shot and saves the rendered canvas as a PNG without the controls. Set a fixed resolution first for a precise image size. Lens scenes refine to at least 16 samples. Moving the camera, scrubbing or changing the scene cancels a pending shot. Live demolition effects can advance until capture.

Start with **Argent** and scrub through the transition at three seconds. The wheels converge independently while the body changes shape. Switch to **Slipstream** to see the same [vehicle](../examples/vehicle.js) on a wet causeway. The highway slows as the wheels converge, then accelerates as the bike emerges.

In **Meridian**, pause near 1.38 seconds and drag **Scan depth** to inspect the structure inside that vehicle. The same model now has a gyroid core, a section plane and a calibrated Three.js turntable.

In **Mantle**, pause near 3.9 seconds. Drag **Section depth** to uncover the passing train, utility lines and tunnel walls beneath the street. This scene uses an orthographic Three.js camera.

In **Faultline**, tap a middle floor on the central tower to aim the laser. If the tower has fallen, tap once to rewind and tap again in the highlighted band. A paused tap previews the cut. **Replay** repeats your choice and **Clear** restores the original shot. Orbit at 3.75 seconds to inspect the exposed decks. The upper floors follow a scripted fall into the harbor.

**Nocturne** frames an eclipse through the last breach in a rainstorm. Press **Cascade** to drop all three towers with a single editable cut. It shares the foreground geometry and editing controls with **Breach**, which combines a drillable central district with a raster skyline, instanced debris and flying traffic. Tap a foreground tower to pause and drill. Drag to orbit the tunnel. In the gallery, choose **Slice** or hold Shift and drag across the skyline. Release to cut, press Escape to cancel or use **Undo** to restore the whole line. Two partial strokes can [finish the same cut](three.md) and bring down a tower together. **Clear** removes the cuts. **Replay** restarts the scripted attack and discards manual changes. The background towers are scenery.

**Aftershock** gives the same cut a moving camera. Scrub through the fall, orbit behind the debris, then rewind the gesture. See [shot and capture instructions](three.md#a-seekable-shot).

**Relic** can open your own closed binary STL to slice, drill and export locally. The final two scenes are Leviathan and Infinite Cathedral.

Use [editable solids](edits.md) to store or restore changes in your application and [procedural patterns](patterns.md) for repeating domains. Earlier galleries remain available via `npm run showcase -- --frontiers` or `npm run showcase -- --classic`. Each command replaces the generated showcase file.

## Studies

| Scene source | What to look for |
| --- | --- |
| [Orrery](../examples/orrery.js) | Pause at 3.5 s. Tilt the enamel dial with **Inclination** to look through the cut stone at the pinions below. |
| [Pelagic](../examples/pelagic.js) | Stop at 1 s. Change **Bearing** to separate the seven curling arms from the thirty-five trailing filaments. |
| [Meridian × Three](../tools/three/meridian.js) | A moving section cuts the car and bike open, revealing a gyroid infill. |
| [Mantle × Three](../tools/three/mantle.js) | An orthographic waterfront. Move the section through the rock to reveal a moving train. |
| [Aftershock](../tools/three/aftershock.js) | A timed three-tower implosion. Pause before one second, draw a new Slice and replay your own take. |
| [Slipstream](../examples/slipstream.js) | Follow a moving morph past the far bank. Integrated wheel rotation stays in sync with the road during seeks. |
| [Argent](../examples/roadster.js) | A coupé folds into a café racer. A liquid crest curls over the tank as the fork unfolds from the front axle. |
| [Faultline × Three](faultline.md) | A beam shears through a hollow high-rise. The upper floors tip into the harbor. |
| [Nocturne × Three](../tools/three/nocturne.js) | Drill into the towers over a rain-swept river. The reflections sample the visible skyline. |
| [Breach × Three](../tools/three/breach.js) | Aim at the actual surface. A cut can pass through several buildings and connecting bridges. |
| [Relic](../examples/relic.js) | A moving cutter exposes an incandescent core inside a mesh baked from 3,072 triangles. |
| [Infinite Cathedral](../examples/cathedral.js) | Fly between continuous pointed vaults, pierced brass screens and reflected lanterns in lit mist. |
| [Leviathan × Three](../tools/three/leviathan.js) | An implicit jaw opens on a flying whale with deforming mesh fins and two flocks of swifts. |
| [Crystal Forest](../examples/crystal.js) | Grow banks of refractive crystals. Pause to sample the aperture, area light and diffuse bounce. |
| [Foundry](../examples/foundry.js) | Scrub a milling tool through 100 persistent cuts and change its width during playback. |
| [Destroy Everything × Three](../tools/three/city.js) | Tap to drill through a city, undo individual strokes and replay the sequence. |
| [Vesper](../examples/vesper.js) | A faceted glass jewel refracts a sunset above a rippling mirror. |
| [Chroma](../examples/chroma.js) | Thin-film reflections travel across a twisted ring of 162 fins surrounding a displaced pearl. |
| [Solar bloom](../examples/bloom.js) | Three rows of petals surround spline stamens and 233 pollen grains arranged in a Fibonacci spiral. |
| [Abyss × Three](../tools/three/abyss.js) | A pulsing implicit bell carries procedural canals above flowing triangular ribbons. |
| [Observatory × Three](../tools/three/observatory.js) | A slotted SDF gyroscope rotates inside instanced scaffolding at planetary sunrise. |
| [Impossible factory](../examples/factory.js) | Dies cut a rotor, trim drops in and an exploded view separates the finished layers. |
| [Cross section](../examples/section.js) | Sleeves telescope apart to reveal a braided shield and 133 strands in seven bundles. |
| [Liquid metal](../examples/mercury.js) | Seven rings of droplets merge and break apart. The motion is choreographed without a fluid solve. |
| [Infinite astrolabe](../examples/zoom.js) | A logarithmic coordinate fold zooms through six octaves, a factor of 64 per loop. |
| [Daylight](../examples/terrain.js) | Three swept capsule cuts reveal the sun behind sedimentary rock. The cuts are scripted and reversible. |
| [First cut](../examples/starter.js) | An animated cutter, three perpendicular bores and a rounded box built entirely through the public JS API. |

## Build a scene

In this checkout use `./dist/index.js`. To install in another project, run `npm pack` after `npm ci`, then run `npm install /path/to/three-sdf-0.6.0.tgz` in the other project. It includes TypeScript declarations. The pinned TypeScript version already includes WebGPU in its DOM declarations. Only add `@webgpu/types` to a project that lacks those declarations.

Run `npm run test:package` to build a local tarball and check it in a disposable directory. This installs only the tarball first, type-checks the core and optional worker, mesh, extraction and picking imports, then runs a basic scene. It adds Three and its types in a separate step to check that a proxy can join a Three scene. The test needs the npm cache or registry access for those two packages and their dependencies. Browser tests cover GPU execution.

This example assumes a canvas with explicit width and height in pixels.

```js
import { createRenderer, defineScene, box, sphere, wave, input } from 'three-sdf'

const base = box(2, 2, 2, .16).material('#2846cf', .35)
const tool = sphere(1).material('#ffd085', .8)
  .translate(wave(-2.2, 2.2, 6), input(0), .5)
const scene = defineScene({
  title: 'Bore', duration: 6, radius: 2,
  camera: () => ({ eye: [3, 2, 5], target: [0, 0, 0], fov: 38 }),
  controls: [{label:'Height',min:-1,max:1,value:.3}],
  solid: base.subtract(tool, .04)
})
const renderer = await createRenderer(document.querySelector('canvas'))
const draw = await renderer.compile(scene)
function tick(ms) {
  draw((ms / 1000) % scene.duration, {values: [Math.sin(ms / 800)]})
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
```

All standalone studies use the same [public API](scene.md). three-sdf generates WGSL once. Time, camera and up to four live inputs update one small uniform buffer per frame. Custom WGSL is optional. Run `node tools/gallery-test.js` after building and installing Playwright Chromium to test the standalone gallery.

## Embed a solid in Three.js

Use the optional entry point with Three r188 and its WebGPU renderer. The same scene above can be added to an existing Three scene. Three supplies the camera, lights and render loop. Update time before each render.

```js
import { createSDFMesh } from 'three-sdf/mesh'

const part = createSDFMesh(scene)
threeScene.add(part)
threeRenderer.setAnimationLoop(ms => {
  part.setTime(ms / 1000)
  threeRenderer.render(threeScene, threeCamera)
})
```

The mesh writes actual surface depth so other objects can pass through the cuts. Use an external perspective or orthographic camera with opaque objects. See [Shuttle and integration limits](three.md) for setup and a working example.

## Performance and Three.js

- [Benchmark guide](bench.md) covers GPU timestamps, p50/p95 wall time and fixed quality tests. The development machine only exposed software GPU adapters. Physical GPU timing remains open.
- [Three.js A/B test](three.md) compares a triangle torus with an implicit torus sharing depth with rasterized beads. This microbenchmark isolates geometry cost. Use Shuttle to test the general adapter.
- Next measurements should cover sustained presentation at 960 × 600 and 1280 × 800 on Apple silicon and a discrete GPU. Check p95 against 16.67 ms and 33.33 ms, then profile the most expensive distance functions.

## Capture

The browser and optional Node runner call the same renderer at explicit timestamps. Offline recording can take longer than playback.

```sh
npm run build
npx playwright install chromium
npm run capture -- factory 640 24
npm run capture -- section 960 24 0 2.5 4
```

The first command after installation writes a video, the second writes three stills. For Node WebGPU on a supported Vulkan, Metal or D3D12 installation, install the optional dependency separately and render the five loops. Both video paths require FFmpeg with libx264.

```sh
npm install --prefix tools/native
bash tools/native/video.sh factory section mercury zoom terrain
```

The script renders 1536 × 960 and downsamples to 1152 × 720 at 30 fps in `out/`. For a shorter window or higher sample count, see [native clip capture](light.md#native-clip-capture). Presentation, camera controls, the recording tools and Three.js are outside the core bundle.

## Scope

This is an analytic prototype. The optional standalone optical model approximates transmission and scattering. Complex scenes can incur noticeable first-draw shader compilation time. Persistent edits use ordered analytic strokes. The library has no sparse voxel editor, rigid-body solver or full path tracer. Material reflections come from procedural studio lights. Thin details can shimmer at small resolutions, and custom distance estimates can miss surfaces if they overstep. Use the fixed-resolution mode to inspect details.
