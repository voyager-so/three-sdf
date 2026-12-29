# Three.js interoperability and frame budgets

The optional [adapter](../src/mesh.ts) turns a Solid into a mesh you can add to a Three.js scene. Three owns the camera, lights, render loop and depth buffer. three-sdf evaluates the surface on the GPU. The standalone player has no Three dependency. The adapter requires WebGPU and Three.js 0.188.x (peer range `^0.188.0`). Use `WebGPURenderer` from `three/webgpu`. `WebGLRenderer`, `forceWebGL` and automatic WebGL fallback are unsupported. Check the active backend before starting the render loop.

```js
await renderer.init()
if (!renderer.backend.isWebGPUBackend) throw Error('three-sdf requires the WebGPU backend')
```

## Try the integration with Three r188

From the project root, install Three locally under the tool. This leaves the core package and its lockfile unchanged.

```sh
npm ci
npm run build
npm install --prefix tools/three --no-package-lock --no-save --ignore-scripts three@0.188.0
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [Shuttle](http://127.0.0.1:8000/tools/three/mixed.html). The block has three crossing bores and a moving spherical cutter. The track, instanced beads and plinth are regular triangle meshes. Watch the beads emerge through the tunnel as the block and camera turn. Tap the block to cut a dimple that moves with the body. A nearer bead or track segment blocks the edit. Pause to inspect your work, then Undo or Clear. Reduced motion opens on the first frame. See [mixed.js](../tools/three/mixed.js) for the full scene and [mixed.html](../tools/three/mixed.html) for a local import map.

Open [Abyss](http://127.0.0.1:8000/tools/three/abyss.html) to see an implicit bell with [procedural node shading](../tools/three/abyss.js) driven by `mesh.hitPositionNode`. This is the local-space hit point, available in fragment nodes. The ribbons and particles are ordinary Three geometry. The bell uses a transparent front layer with artistic blending. The adapter traces a single visible surface and offers no guarantee of correct ordering for overlapping transparent objects.

Open [Breach](http://127.0.0.1:8000/tools/three/breach.html) and [Nocturne](http://127.0.0.1:8000/tools/three/breach.html?night) to compare two treatments of the same editable skyline. Tap a foreground tower to interrupt the attack and drill your own tunnel. Undo, redo or replay the sequence. [Nocturne](../tools/three/nocturne.js) samples a mipmapped copy of the frame for light scatter and a rippling river reflection. The copy and fullscreen shading add work proportional to pixel count. Only visible objects can appear in the reflection. Both versions share the same [field, ray queries and debris simulation](../tools/three/breach.js).

In the bundled showcase, **Slice** switches the drag gesture from orbit to cut. Shift-drag also works. Aim the line, then release to commit or press Escape to cancel. Pinching cancels the line and zooms the paused view. The player sends up to 64 rays for a line in [one batch](raycast.md). All rays see the same pose before any cuts. A hit drills through the scene along its own view ray. Sky and river misses leave gaps, as can long lines with a small radius. The cut travels in the direction of the drag over at most 480 ms. The front light follows the measured hits. The same 570 instanced fragments now launch along the stroke, using the local surface normal and time of each hit. The heat shader uses at most eight samples across the latest stroke or recent cuts. Reduced motion applies all hits immediately without ejecting fragments. A single line can bring down one, two or all three foreground towers.

In the showcase, open **Nocturne** and press **Cascade** to cut all three towers. The button restores the opening view, sets the radius to 0.77 and sends a real swipe through the same ray picker as a drag. It stays disabled while you have manual edits, including any you could redo. **Clear** or **Replay** makes it available again.

To try the same cut by hand, reset the view at 0 seconds, clear the scene and set the radius to 0.77. Drag from 18% across and 34% down to 78.5% across and 56% down. All three crowns drop. Watch the power trip by floor. Blue light runs along the impact, then emergency strips and scattered amber windows turn on in the remaining buildings. Their reflection uses the same screen copy as the existing river. Undo once to recover the whole skyline. Try a short stroke through just the center instead.

For a two-step collapse, stay at the opening camera and radius 0.77. Clear the cuts and choose **Slice**. At 40% down the canvas, drag from 39% to 50% across. Then drag from 48.5% to 60.5% across at the same height. The center tower falls on the second stroke. Undo once to restore the first tunnel. Drilling a row of aligned taps can also finish a cut.

[The coverage test](../tools/three/sever.js) checks each tower above the bridge. It uses the actual finite, rounded brush axes. The latest stroke proposes a plane. A tap can use the preceding bore from the same camera. The test divides the tower section into tiles until all four corners of each tile lie within a single brush, with clearance. A capsule is convex, so the entire tile must then be empty. Different tiles can use different radii, poses or earlier cuts. At least one tile must use the current stroke. A confirmed gap activates [two moving planes](scene.md) and a [shared edit history](edits.md) so that earlier holes move with the falling floors. New shots pause until the moving geometry settles. Reduced motion jumps to the result.

This is a conservative test on three authored buildings. It can miss separations at thin tips, along steep or irregular cuts, or when a narrow overlap exhausts the eight subdivisions or 65,536 brush checks per tower. Other disconnected pieces can remain suspended. The shot uses gravity and an advancing clip to crush the floors, with instanced dust and chips. It estimates the drop from the narrowest certified radius and slope of the cut. After confirming separation, it checks pairs of uncut points along the front and back walls. Overlapping bores can leave a narrow gap that closes sooner. A local refinement checks between columns. These tests can advance first contact without changing which towers fall. The wall probes have a separate budget of 65,536 brush visits. Actual gaps can still differ. It does not solve structural loads or general collisions. A first collapse may compile additional pipelines. Run `node --test tools/three/sever-test.js` for geometry checks and `node tools/three/collapse-test.js` after building for WebGPU history and hit testing.

Run `node tools/three/contact-study.js` for a [repeatable CPU comparison](../tools/three/contact-study.js) on 150 accepted center-tower cuts, including oblique strokes and mixed bore sizes. The reference intersects finite capsules along a 65 × 65 grid of vertical lines and estimates the occupied footprint using the main roof heights. It approximates the building, especially around thin features. Mean absolute timing error fell from 71 to 27 ms and p95 from 144 to 66 ms. Errors larger than 75 ms dropped from 56 cases to two. This adds CPU work once per confirmed split. On one development host the median for all three Cascade towers went from 63 to 215 microseconds, with identical contact times.

The counter and undo history count gestures. An accepted shot or history operation finishes any moving cut first. Undo during the sweep removes the whole cut and Redo restores all its holes. The field reserves 1,024 individual bores. A gesture that would exceed that capacity leaves the geometry unchanged. Wait for a pending readback before starting a second cut. Run `node tools/slice-test.js` after `npm run showcase` to check both scenes, cancellation, overlapping input and pixel-identical undo and redo.

### Inside a moving solid

[Meridian](http://127.0.0.1:8000/tools/three/meridian.html) puts the [Slipstream vehicle](../examples/vehicle.js) on a Three.js instrument stand. In the gallery, pause at 1.38 or 4.68 seconds. Drag **Scan depth** to compare the car and motorcycle. The minimum exposes the center section. At 1 the scanner follows its animated path. The maximum shows the whole vehicle.

The [specimen](../tools/three/meridian-model.js) calls `driving.infill(core, .038)` to preserve an outer wall around a [gyroid](patterns.md#infill). One moving plane cuts through both. The shader uses local hit position to hatch the newly exposed face. A raster line on the stand follows the plane through the shared depth buffer. The stand uses analytic contact shadows and the car reflects procedural light strips. The interior is an illustrative structure. Wall thickness is in field units and varies on approximate distances.

The [scanner](../tools/three/meridian.js) also moves the front of the ray box to .001 units above the cut. This skips empty space while leaving the field and stand unchanged. The savings let the remaining rays take up to 240 steps at grazing angles.

Run `node tools/native/meridian-check.js` with the optional native WebGPU dependency. The check models first hits over 13 views at 320 × 200, including five synthetic stress views. It excludes normals, lighting and Three.js overhead. Each box has its own 512-step reference because the starting point affects rounding and hit tolerance. A late hit is one found only after the configured limit. On llvmpipe both references finished within 512 steps. Comparing the reference hit masks across all poses, the moving box lost one hit and gained four. The check allows up to eight changed pixels per view to accommodate rounding at edges.

| Proxy | Step limit | Primary field evaluations | Reference hits | Late hits |
| --- | ---: | ---: | ---: | ---: |
| Fixed | 132 | 5,557,307 | 117,626 | 187 |
| Moving | 240 | 4,047,917 | 117,629 | 6 |

This reduced sampled field work by 27%. GPU frame time also depends on the longest ray in a group of adjacent pixels. Compare timings on your device before changing the cap.

### An orthographic cutaway

[Mantle](http://127.0.0.1:8000/tools/three/mantle.html) uses an orthographic camera. Pause anywhere in the showcase and drag **Section depth**. The minimum keeps the block intact, 1 follows the animated cut and the maximum exposes the train. A half-space intersects a solid block with two cylindrical tunnels. Its exposed face uses local hit coordinates for the rock layers, lining and water. The skyline, traffic, train and utilities are ordinary Three objects. The train becomes visible wherever the cut removes rock between the carriages and camera. The contact map models fixed shadows on the sidewalk. It is independent of the moving train.

### A seekable shot

[Aftershock](http://127.0.0.1:8000/tools/three/aftershock.html) films the same gesture on a moving camera. In the showcase, scrub from 1.45 seconds (the cut) to 2.5 seconds (the falling crowns), then move back and orbit. The dolly slider adjusts framing. To record your own take, pause before 1 second. Select **Slice** and draw across a floor. At the default view, try the line from (20%, 40%) to (78%, 42%) with **Next cut width** around 0.8. Press **Replay** or scrub. A tap drills one bore. Changing the next width leaves the recorded gesture intact.

After the first hit, tapping or slicing first rewinds to an intact district. Aim again to replace the cut. An empty or cancelled gesture leaves it unchanged. **Clear** erases the take. Switch away and back to restore the original. Aftershock holds a single gesture in memory. Use Nocturne for multiple strokes and grouped undo.

The [scene module](../tools/three/aftershock.js) picks the opening cut once at mount. A separate clock drives the gesture, flash, debris and falling floors. Rewinding retracts only contacts after that time. Advancing reinstates contacts at their original timestamps. Every frame still uses the live Three and SDF scene. The gallery starts paused when reduced motion is requested, and manual seeking still shows intermediate poses. Scrubbing across the shot boundary resets to the approach.

```sh
node tools/three/aftershock-test.js
node tools/three/reshoot-test.js
node tools/three/record.js aftershock 1152 24 6
node tools/three/record.js aftershock 1152 24 6 --start-frame 60 --count 12
```

The first command checks a cold jump into the fall against forward and reverse seeks. Compare the numbered PNGs with a full take on the same adapter. The shot uses the normal Three adapter, including its first-use pipeline cost when a new piece enters the frame.

Open [Faultline](http://127.0.0.1:8000/tools/three/faultline.html) for a laser cut and a collapsing tower in the same district. The [scene guide](faultline.md) shows how to split one solid into two moving pieces, keep the window pattern aligned and capture the impact.

Open [Observatory](http://127.0.0.1:8000/tools/three/observatory.html) for a [rotating cutaway gyroscope](../tools/three/observatory.js) inside two moving mesh gimbals. The planet, orbital rails, light sprites and sky are built in Three. All texture generation is local.

```sh
npm run showcase
node tools/three/record.js meridian 640 24 6
node tools/three/record.js leviathan 800 24 6
node tools/three/record.js city 800 24 6
node tools/three/record.js abyss 800 24 6
node tools/three/record.js observatory 896 24 6
node tools/three/record.js nocturne 896 24 6
```

These commands require Chromium and FFmpeg for recording. Pass optional times in seconds after the duration to save individual PNGs. The demo player shares a GPU device across two canvases. Only the selected renderer draws. See [hybrid.js](../tools/three/hybrid.js).

### Resume a long capture

Use `--start-frame` and `--count` to save a numbered PNG sequence in chunks. Indices start at zero and frame `i` always samples `i / fps` seconds. The start defaults to zero and the count defaults to all remaining frames. Resume at the first missing index after a crash. Keep the scene, width and frame rate fixed throughout. A new capture with the same settings reuses the directory, so move older frames aside before starting a different take.

```bash
# Capture all 144 frames in batches of 12. Change the initial i to resume.
for ((i=0; i<144; i+=12)); do
  node tools/three/record.js faultline 896 24 6 --start-frame "$i" --count 12 || break
done
```

Once all chunks finish, assemble the sequence. Check the frame count before replacing an existing file because FFmpeg can stop at the first gap. Direct video recording also stages its output until the last frame and a successful FFmpeg exit.

```sh
ffmpeg -y -xerror -framerate 24 -start_number 0 -i out/faultline-896w-24fps/%06d.png \
  -frames:v 144 -c:v libx264 -crf 15 -pix_fmt yuv420p -movflags +faststart out/faultline.new.mp4 &&
test "$(ffprobe -v error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 out/faultline.new.mp4)" = 144 &&
mv out/faultline.new.mp4 out/faultline.mp4
```

### GPU storage

The adapter uses a read-only GPU storage attribute for clouds, curves and [editable solids](edits.md). Changed stroke tables upload before a draw. The hardware storage binding limit applies. Use `mesh.dispose()` when retiring a mesh to release the storage attribute, material and geometry. The adapter leaves refraction, thin-film shading, scattering, skies, mirrors and postprocessing to Three. A custom fragment node can use surface coordinates for extra detail.

### Add a solid to an existing project

Use the same Three installation for `three/webgpu` and `three/tsl`. For an app using [three-sdf](../README.md#get-started), install `three@^0.188.0` and for TypeScript add `@types/three@0.188.0`. With an initialized WebGPURenderer, a perspective or orthographic camera and a lit scene, this adds a moving cutout.

```js
import {box, cylinder, input, wave} from 'three-sdf'
import {createSDFMesh} from 'three-sdf/mesh'

const drill = cylinder(.37, 3).rotateX(Math.PI / 2)
  .translate(wave(-.4, .4, 4), input(0), 0).material('#f7b358')
const block = box(2, 2, 2, .2).material('#11858a', .3, .24)
const part = createSDFMesh(block.subtract(drill, .06), {radius: 1.1})
scene.add(part)
renderer.setAnimationLoop(ms => {
  part.setTime(ms / 1000)
  part.controls.x = .2 * Math.sin(ms / 800)
  part.rotation.y = ms / 1800
  renderer.render(scene, camera)
})
```

- You can also pass the result of `defineScene` directly to `createSDFMesh(scene)`. This uses the scene's solid, radius and initial control values. The adapter leaves camera and lighting to Three. Set subsequent control values within the scene's declared ranges yourself.
- Set `radius` to the half-width of a local, origin-centered cube enclosing the entire animation. Leave a small margin. Smaller cubes reduce fragment work. The optional `steps` sets the maximum number of distance evaluations per ray (default 96).
- `setTime(seconds)` drives graph animation. `controls` is a Three Vector4 whose x, y, z and w components supply `input(0)` through `input(3)`. Use finite float32 values for time and all four controls. With a scene update callback, set controls before calling `setTime`. The callback receives a fresh copy of your controls for each frame. Create the graph and mesh once.
- Three's standard node material uses the solid's color, metallic value, roughness and emission. Pass `roughness` in the options to override it for the entire mesh. Directional, hemisphere, point and spot lights are supported. Point and spot attenuation use the implicit hit. Fog uses its view depth. See [shadows](#shadows) for casting and receiving. Projected textures are untested.
- Use ordinary object and parent transforms. Switch between `PerspectiveCamera` and `OrthographicCamera` on the same mesh. For the viewing camera, keep the entire proxy beyond the near plane so every ray has a front face to start from. The adapter targets opaque rendering with standard WebGPU depth. Log depth is unsupported. Use `part.createPicker(device)` for [world rays](#pick-a-transformed-mesh). Standard Three raycasting is disabled on the proxy. Use the [GPU ray query](raycast.md) on the underlying field, as in [Breach](../tools/three/breach.js). Call `part.dispose()` to remove the mesh and release its material and geometry.
- The proxy vertices and hit depth share a camera-relative model-view matrix computed by Three in JavaScript. Rays start in local coordinates, so moving the camera and a small part together far from the world origin preserves their alignment. This setting is local to the adapter material. For ordinary raster meshes at large coordinates, see Three’s `renderer.highPrecision` option. Use `hitPositionNode` for surface detail because custom world-space shader arithmetic still uses float32.
- Run `node tools/three/test.js` with Playwright Chromium or set `CHROME` to a local executable. Add `SOFTWARE=1` for SwiftShader. The test moves a blue raster plane across a red implicit sphere inside its proxy, checks center pixels in both draw orders, then moves the sphere away with a uniform. It also exercises a live cut through the sphere, undo and redo, repeated seeks, lighting under a camera rotation, point and spot attenuation, storage release, and off-axis depth, local positions and normals while switching cameras under large translations and mirrored nonuniform scale.

For complete pages with a live radius, click to drill, resizing or PNG capture, see [recipes](recipes.md).

## Draw many copies

Pass `count` to create a Three `InstancedMesh`. It sets capacity and the initial number of visible copies. Matrices start at identity. Use `setMatrixAt(i, matrix)` and `getMatrixAt(i, matrix)` in mesh-local coordinates. Set `mesh.instanceMatrix.needsUpdate = true` after writing a batch. Set `mesh.count` from zero to capacity to draw the first entries. The culling sphere refreshes on matrix uploads and count changes. See the [row recipe](recipes.md#draw-a-row-of-cut-parts).

Mirrored and nonuniform scales work. Scale an instance to zero to hide it from rendering and picking. Instance matrices are float32, so put large translations on the mesh or parent and keep instance offsets small. World-space shadow maps still have float32 precision. Keep the camera and near plane outside every proxy.

All copies share the solid, edits, time, controls and material. Per-instance tint and morph targets are unsupported. The picker tests active boxes and returns the nearest hit with zero-based `instanceId`. Cloning copies the matrix buffer and active count.

Instancing reduces draw calls. Overlapping boxes still run separate ray marches. Three culls the whole batch together, so split widely separated groups if most copies are often offscreen. Run `node tools/three/instances-test.js` to compare pixels and depth. Pass `forward` and then `reverse` to time instances, separate meshes and clones in both orders. Pass `overlap` to repeat a grid at the same depth.

## Cloning and disposal

`part.clone()` and `scene.clone()` create independent geometry, material, uniforms and storage for each SDF mesh. They preserve the transform, layers, shadow flags, name, JSON-compatible user data, controls and last applied pose. The solid and edit history stay shared. A cut or undo reaches each copy on its next draw. Reapply custom material nodes using the clone’s own `hitPositionNode`.

Use `clone()` or call `createSDFMesh` again for additional objects. Direct `part.copy(other)` throws. Keep each material on its original mesh. Use the `count` option for instancing. The adapter depends on the owning mesh’s transforms and render hooks.

`part.dispose()` detaches the mesh, fires the object disposal event once and releases its resources. Repeated calls have no effect. Create a fresh mesh on remount. Dispose each clone and picker separately.

## Clipping

Three r188 clips the proxy vertices or fragments before the implicit hit is available. Renderer clipping planes and `ClippingGroup` are unsupported for SDF meshes, including shadow passes. To keep the local half with x ≤ 0, use `solid.intersect(halfSpace([1, 0, 0]))` with `halfSpace` from `three-sdf`. The cut creates a surface visible to the camera, shadow rays and picker.

## Shadows

Enable shadow maps before the first render. Use a `DirectionalLight`, `SpotLight` or `PointLight` and set the usual Three flags independently.

```js
renderer.shadowMap.enabled = true
light.castShadow = true
part.castShadow = true
part.receiveShadow = true
floor.receiveShadow = true
```

The shadow pass marches from the light camera and writes the projected hit depth. Misses leave holes open. Receiving uses the world position of the implicit hit. Call `setTime` and apply edits before rendering. Three r188 reuses a camera's shadow map within an animation frame.

- The light camera can be inside the proxy. Leave `material.shadowSide` at the adapter's `BackSide` setting. Rays start at the box entry or shadow near plane, whichever comes later. Keep the shadow far plane beyond the box exit so Three rasterizes that face.
- Casting uses the same `steps` limit as the view. Point lights render six shadow views. Leave `castShadow` off to skip casting with the default PCF shadow maps.
- For self-shadowing, tune `light.shadow.bias` to the shadow camera's range and resolution. At 512 × 512 with a far plane of 12, the test uses `-.0025` for directional light and `-.0015` for spot and point lights. Too much bias separates shadows from their casters.

Run `node tools/three/shadow-test.js` after building. It compares a mirrored implicit sphere with a triangle sphere, cuts a hole, animates the caster and checks multiple solids, receiving and self-shadowing. Inspect `out/shadow-*.png` for each light.

## Pick a transformed mesh

Use the active camera and the same device as the WebGPU renderer. With an orthographic camera, `Raycaster.setFromCamera` places each origin on the camera plane and sends parallel rays through the scene. Create one picker per mesh and reuse it. This example assumes a full canvas viewport with no CSS borders. Update the camera matrix first if the camera has moved since the last render.

```js
import {Raycaster} from 'three/webgpu'

const pick = await part.createPicker(renderer.backend.device)
const pointer = new Raycaster()

async function probe(event) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.setFromCamera({
    x: 2 * (event.clientX - rect.left) / rect.width - 1,
    y: 1 - 2 * (event.clientY - rect.top) / rect.height
  }, camera)
  const hit = await pick(pointer.ray)
  if (hit) {
    console.log(hit.point, hit.normal, hit.distance)
    console.log(hit.local.point, hit.local.material)
  }
}

renderer.domElement.addEventListener('pointerdown', probe)
function close() {
  renderer.domElement.removeEventListener('pointerdown', probe)
  pick.dispose()
  part.dispose()
}
```

The picker uses the attached solid, its trace settings and its shader inputs from the last `setTime`. Controls on a mesh without an update callback apply immediately. Each call updates the mesh's world matrix and snapshots the pose, pointer and edits before waiting on the GPU. Positions and normals are Three vectors in world space. Distance is measured from the ray origin. Use `hit.local.point` with an [editor](edits.md) so the cut stays attached as the mesh moves. The local [ray result](raycast.md) also includes the palette index. A singular world transform rejects the query.

Use `await pick.batch(rays)` with up to 1,024 Three rays for a stroke. Results preserve order and include `null` for misses. Picking tests this object alone, ignoring visibility flags, other meshes and clipping planes. Compare the world distance with ordinary Three intersections if the nearest visible surface matters. Dispose the picker and mesh separately. Previously submitted queries can still finish, so discard results after the scene changes.

## Run the A/B test

Open [the ring test](http://127.0.0.1:8000/tools/three/?mode=field&w=960) in a WebGPU browser. Switch between the two links. Add `&pose=1.23` to freeze both camera and beads at the same point while continuing to draw. The `w` parameter fixes internal width in pixels at 16:10 and ignores device pixel ratio.

| Path | Geometry of the teal ring |
| --- | --- |
| `mode=mesh` | Three TorusGeometry with 64 × 192 segments, 24,576 triangles |
| `mode=field` | three-sdf sdTorus evaluated by a fragment shader over a 12-triangle bounding box |

Both use the same normal-based color function, camera and instanced copper beads. Look for beads disappearing behind the ring, crossing its surface and appearing inside its hole. This is a deliberately easy case for rasterization. It measures the cost of embedding a simple field in Three, excluding three-sdf's standalone studio lighting and complex example scenes.

## Render loop and depth

- Await [WebGPURenderer initialization](https://threejs.org/docs/pages/WebGPURenderer.html). Check the actual [backend coordinate system](https://threejs.org/docs/pages/Renderer.html) because automatic WebGL fallback cannot compile native WGSL.
- Use [wgslFn](https://github.com/mrdoob/three.js/blob/r188/src/nodes/code/FunctionNode.js) and a [NodeMaterial](https://threejs.org/docs/pages/NodeMaterial.html). Compile once, then animate transforms and uniforms. Each ray starts on the front face of the proxy. Perspective rays diverge from the local eye. Orthographic rays follow the camera’s view axis transformed into the object’s local space.
- Reuse a single hit for color and depth. The proxy can enter the view even when the surface lies beyond `camera.far`. Discard misses and hits beyond the far plane before writing the projected hit's `clip.z / clip.w` to `depthNode` under WebGPU's default projection. This lets fixed-function depth testing handle interleaving between the implicit ring and rasterized beads. Writing custom depth may reduce early depth rejection.
- The [comparison](../tools/three/run.js) uses a specialized origin-centered torus to isolate geometry cost. Shuttle uses the general Solid adapter and Three lighting. Measure the application scene separately.

### Switching hybrid gallery scenes

The gallery borrows a GPU device from the player and reuses one Three renderer on that device. Each mount gets its own canvas target. Call `draw.dispose()` when leaving a scene, even if a newer mount finished loading first. This releases the scene resources and leaves a supplied canvas in its host. Standalone pages that omit the device own their renderer.

Three r188 keeps a device-loss listener until the device ends. The gallery stops the renderer’s internal frame loop when releasing the active target. A thrown render pass invalidates the shared renderer, so discard any mounts using it and mount again. When listening for GPU errors during initialization, use `device.addEventListener('uncapturederror', listener)`. Three writes the handler property during initialization and the gallery restores the pre-init value.

Each hybrid draw advances Three r188's internal `renderer._nodes.nodeFrame.frameId` before rendering. Three's animation loop normally advances this counter once per browser frame. An explicit draw can submit another pose in the same browser frame, so frame-scoped nodes such as lights need a fresh counter. Three's clock continues to follow its animation loop. The recorder and gallery photo export both capture the canvas produced by this draw path.

Run `node tools/three/lifetime-test.js` for the CPU checks of reuse, interrupted loads, canvas sizes, render failures and device loss.

## Evaluate the budget

Discard 30 warm-up frames. Measure rolling p50 and p95 over up to 180 samples. Track frame intervals, CPU update and submission time, and [GPUTimer](https://threejs.org/docs/pages/GPUTimer.html) results separately. GPU resolves are asynchronous with at most four pending measurements. A dash means no measurements yet or missing timestamp support. CPU and GPU work can overlap, so adding the two medians is misleading.

For a 60 Hz target, a proposed starting budget is 12 ms p95 for all GPU passes, leaving roughly 4.7 ms of margin. For 30 Hz, start with 25 ms. Measure foreground frame cadence as well. Repeat at 640, 960, 1440 and 1920 pixels wide on the same hardware with the same pose. If GPU time grows with pixel count, shrink the drawing buffer before reducing geometric detail. Restore resolution slowly after a sustained margin. Keep timing and screenshot capture separate.

The integration was smoke-tested in headless Chromium 158 with SwiftShader at 400 × 250. Both paths rendered with matching occlusion at a frozen pose. Software-renderer timings do not establish physical GPU performance.
