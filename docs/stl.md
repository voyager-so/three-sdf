# From triangles to editable fields

The optional `three-sdf/stl` module turns a closed triangle shell into a sampled solid, in the same coordinates and units as the input. Use a position buffer from your asset loader or read a binary STL. No textures, skinning or external resources are loaded.

```js
import {fromMesh, readBinarySTL} from 'three-sdf/stl'
import {editable} from 'three-sdf'

const shell = fromMesh(readBinarySTL(await file.arrayBuffer()), {resolution:64})
const model = editable(shell.material('#0c9484', .72, .29), {cutColor:'#ffae39'})
model.carve([0,0,-2], .17, [0,0,2])
// Pass model.solid to defineScene or createSDFMesh, with a suitable radius.
```

For a Three BufferGeometry with ordinary packed XYZ positions, call `fromMesh({positions: geometry.attributes.position.array, indices: geometry.index?.array})`. Bake transforms first if you need world coordinates. Supply the full triangle list, in local coordinates and without interleaved attributes. Omit indices for triangle soup. Split position seams within 1e-7 of the longest bounding-box dimension are welded. Faces may be wound either way.

## What the conversion does

1. Validate finite coordinates and require exactly two triangles per undirected edge after welding. This detects holes and many nonmanifold inputs. Self-intersections can pass validation and produce ambiguous interiors. Use closed, non-self-intersecting surfaces.
2. Build a CPU bounding-volume hierarchy and compute the nearest point on the triangles at every grid vertex. Determine the sign by counting intersections along X with a half-open rule for shared edges. Nested shells form cavities. Overlapping shells use even-odd fill. Bake separate solids and union them if you want overlaps filled.
3. Store scalar distances, packed four per GPU row. At render time, use trilinear interpolation with a conservative gradient bound. The zero surface is approximate. The returned field uses a conservative step size, so offsets and shell thickness can differ from a true Euclidean distance.

`resolution` selects 8 through 160 cells along the longest axis, default 48. The field includes exterior padding. A 64-cell cube uses about 1.2 MiB for samples. Memory and bake time grow quickly with resolution. Features smaller than several cells can disappear. A completely empty sampled interior fails explicitly. Try a higher resolution or bake smaller parts separately. Set an optional scene `normalRadius` near a quarter of a cell to soften visible steps in reflections. A large radius also softens nearby edges.

## Align successive imports

Automatic fitting accounts for float32 endpoint rounding when a dimension nearly spans a whole number of cells. This prevents an extra sample layer from shifting every point by half a cell after a small translation. The tolerance is capped at 0.001 cell and only affects the layer count.

When two models share a coordinate frame, you can sample the second on the first model's grid. This keeps a slightly smaller revision from changing the center, spacing or layer count. It also avoids a half-cell shift when a dimension crosses an integer.

```js
import {bakeMesh, fromGrid} from 'three-sdf/stl'
const grid = bakeMesh(original, {resolution:64})
const updated = bakeMesh(revision, {layout:grid})
const solid = fromGrid(updated)
```

Pass either `resolution` or `layout` to `bakeMesh`, `fromMesh` or `bakeMeshAsync`. The layout needs only `origin`, `spacing` and `size`. Each size counts samples, including the border, and must be 3–164. Spacing is positive and uniform. The bounding box must fit strictly inside the sample grid. The browser worker copies only these coordinates from the layout. If the model grows outside the border, fit a new grid. A fixed layout [reduced drift in a hollow rim](extract.md) but can still lose thin features. Preserve the original field and edit history whenever possible.

## Reuse or move work off the UI thread

Call `bakeMesh(mesh, options)` once per asset. It returns a plain object with origin, size, spacing and a Float32Array of signed distances, X varying fastest. Transfer `grid.distances.buffer` from a worker, then call `fromGrid(grid)` in the host. The latter snapshots the grid and requires a strictly positive border. Adjacent samples must remain distinct at float32 precision on each axis. Recenter large coordinates before conversion. Translating the solid afterward cannot recover lost precision. Neither path runs during ordinary animation.

Each compilation creates a separate packed array. Repeated instances of the same solid share one set of samples in that array. Combining the grid with live edits copies its private snapshot directly into the packed array. The standalone and Three renderers share the same geometry storage format. A direct `.shader()` without storage cannot bind this data.

[Relic](../examples/relic.js) starts with a triangulated knot. The gallery accepts a local binary STL up to 50,000 triangles, centers and scales it to the same camera, and lets you scrub the cuts. In a browser, both the knot and local imports use a worker. **Reset model** cancels the current file conversion and restores the cached knot. Loading another file or switching scenes also cancels a pending file conversion. The file stays on the device.

Relic reserves up to 64³ distance samples per local import, including the baker's padding. A cube uses 60 cells along each axis. A narrow part can use up to 160 cells along its longest axis with the same spacing in all directions. For example, a 6 × 0.6 × 0.4 hollow box with 0.04-thick walls loses both end walls along the centerline at 60 cells. The fitted bake captures both at 160 cells. See `tests/fit.test.js` for the mesh and comparison. A narrow feature on a bulky part can still fall between samples.

In Relic, drag to orbit and tap the model to drill a through-hole. **Drill radius** affects the next hole. **Cut position** adjusts the moving slots. Undo and Redo operate on the drilled holes, which rotate with the part and survive scrubbing. Clear discards the drill history. Replacing or resetting the model starts a fresh history. The surrounding rings are decorative and do not receive edits.

The interactive [drill attachment](../examples/player/drill.js) uses the public ray query in model coordinates. Run `node tools/native/relic-check.js` with the optional native WebGPU dependency to verify cancellation, picking through a bore, and undo and redo by pixel comparison.

### Browser worker

```js
import {bakeMeshAsync} from 'three-sdf/stl/async'
import {fromGrid} from 'three-sdf/stl'

const task = new AbortController()
cancelButton.onclick = () => task.abort()
try {
  const grid = await bakeMeshAsync({positions, indices}, {
    resolution: 80,
    signal: task.signal,
    onProgress: fraction => { progressBar.value = fraction }
  })
  show(fromGrid(grid))
} catch (error) {
  if (!task.signal.aborted) throw error
}
```

This optional module requires browser workers and permission to create a worker from a blob URL. If CSP blocks `blob:` in `worker-src`, use `bakeMesh` or `writeBinarySTL(extractMesh(grid))` synchronously. Each bake starts a worker, clones the input arrays, reports progress once per completed Z slice, and transfers ownership of the resulting distances to the caller. Aborting terminates the worker and rejects with the signal’s reason. A progress callback that throws also stops the job. The worker is released on success or failure.

Use ordinary arrays or typed arrays. Avoid mutating shared memory while a bake runs. The worker handles sampling and mesh validation. Reading files, fitting the model, copying inputs, validating the returned grid and GPU upload still cost time on the host. The synchronous `bakeMesh` accepts the same progress callback and works in Node or inside your own worker. A site that forbids blob workers can host its own worker and call that synchronous API there.

After building, run `node tools/native/grid-pack.js` to measure grid validation and packing on the host. It reports medians over 15 trials for padded cubic grids at 60, 96 and 160 cells. The packing time includes the default edit table. Mesh baking, GPU upload and shader compilation are excluded.

### Download the current cutaway

In Relic, scrub to the desired time, adjust **Cut position**, and tap the model to drill. The **Drill radius** slider affects the next cut. Use **Undo**, **Redo** or **Clear** to edit the history. Choose **Standard** or **Compact** at 40 or 96 cells, then **Export STL**. The viewer pauses at the selected pose and saves the local cutaway and current bores. The outer light rings, presentation rotation and camera are excluded. Geometry uses the viewer’s normalized coordinates, so imported model scale is not preserved.

For local imports, the export box follows the padded grid in model space. Its longest axis uses the selected cell count. The shorter axes use fewer samples at the same spacing. A 160-cell import can preserve details finer than either export setting.

The panel displays the exported face count. A detailed export can exceed the gallery's 50,000-face import limit. **Compact** uses cube contours to reduce the triangle count at the same sampling density. These often keep thin walls intact, but may close a narrow bore where a grid face is ambiguous. **Standard** keeps the original tetrahedra. Try 96 cells if a slot disappears at 40. See [extraction limits](extract.md).

### Export a sampled field in the browser

```js
import {sampleGrid} from 'three-sdf/extract'
import {writeGridSTLAsync} from 'three-sdf/stl/async'

const grid = await sampleGrid(device, solid, {radius: 2.1, resolution: 64})
const task = new AbortController()
cancelButton.onclick = () => task.abort()
const bytes = await writeGridSTLAsync(grid, {signal: task.signal})
const file = new Blob([bytes], {type: 'model/stl'})
```

Use an existing distance grid directly if you already have one. The host copies only the supplied distance view, leaving the caller’s grid usable. The worker extracts triangles, writes binary STL and transfers the finished `ArrayBuffer` back. The output matches `writeBinarySTL(extractMesh(grid))`. The signal cancels the worker job and rejects its promise with the abort reason. GPU sampling is a separate step.

Leave a strictly positive border around the shape and include at least one negative sample. The file contains geometry in grid coordinates. A detailed export can exceed the gallery’s 50,000-triangle import limit.

After building, run `node tools/mesh-worker-test.js` in a Playwright environment to compare worker grids and STL files against synchronous results, exercise failure paths and verify cancellation. Run `node tools/gallery-test.js --showcase --only=relic` to exercise a local import and a reset during conversion.
