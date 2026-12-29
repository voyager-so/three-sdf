# Turn a live solid into triangles

Use `three-sdf/extract` to snapshot a frame, capture a sculpture with its current edits, or hand geometry to a triangle renderer. Normal playback never invokes this module. It needs no Three.js dependency.

```js
import {sphere, editable} from 'three-sdf'
import {sampleGrid, extractMesh, writeBinarySTL} from 'three-sdf/extract'

const piece = editable(sphere(1))
piece.carve([0, 0, -2], .21, [0, 0, 2])
const grid = await sampleGrid(device, piece.solid, {radius: 1.2, resolution: 64})
const mesh = extractMesh(grid)
const file = new Blob([writeBinarySTL(mesh)], {type: 'model/stl'})
```

The device belongs to the caller. With the standalone renderer, pass `renderer.device`. With Three.js, call `await renderer.init()` and pass `renderer.backend.device`. See the [complete STL page](recipes.md#cut-and-export-a-binary-stl). The STL encodes binary triangles in local coordinates. There is no camera, color, scale metadata or material information. Pass `mesh.positions` and `mesh.indices` directly to a triangle library when STL is unnecessary. These arrays contain packed Float32 XYZ triples and Uint32 triangle indices. The mesh uses shared edge vertices and outward winding.

## Choosing the volume

`sampleGrid` evaluates the same generated field that draws the shape. It takes a one-time snapshot of any mutable tables and controls before waiting for GPU compilation. It returns a [DistanceGrid](stl.md) with X varying fastest. This one-shot compute pass is intended for occasional snapshots. The CPU stages `extractMesh` and `writeBinarySTL` also work without WebGPU, for instance on a grid from `bakeMesh`.

| Option | Meaning |
| --- | --- |
| `radius` | Positive local half-width or a tuple of three half-extents |
| `center` | Box center, default [0, 0, 0] |
| `resolution` | 8–160 cells on the longest axis, default 64. Each axis has one more sample than cell. |
| `time` | Animation time in seconds, default zero |
| `values` | Up to four final numeric controls, default zero |
| `signal` | Optional AbortSignal. Cancellation during compilation skips dispatch. Already submitted GPU work will finish, with the result discarded. |

Leave an empty border on all six faces. The sampler adds no padding. A clipped field is allowed for inspection, but the extractor rejects nonpositive border samples and grids with no negative sample. Center the box close to the geometry. Large world coordinates and small steps can put adjacent positions on the same float32 value.

For a long, narrow object, fit the sampling box to the geometry. For example, a blade six units long including padding can use `{radius: [3, .375, .5625], resolution: 160}`. The spacing is the same in all directions. Short axes shed pairs of outer layers, keeping the same sample locations as the enclosing cube and at least two cells per axis. Use the returned `grid.origin` and `grid.size` for the actual bounds. No extra padding is added for filtering, so leave at least two empty layers when using `smooth`.

In the native WebGPU blade test with a drilled mounting hole, that box reduced sample data from 16,693,124 to 419,244 bytes. The binary STL matched the full cube byte for byte at 63, 64, 128 and 160 cells on llvmpipe. Cropping saves memory and work. Increasing detail still requires closer spacing.

The sampler sees a solid, without a gallery camera, slider defaults, scene callback or other presentation state. For a whole scene at its default controls, prepare the slots first.

```js
const time = 2.4
const values = Array.from({length: 4}, (_, i) => scene.controls?.[i]?.value ?? 0)
scene.update?.(time, values)
const grid = await sampleGrid(device, scene.solid, {
  radius: scene.radius * 1.05, time, values, resolution: 96
})
```

Call the update only once per snapshot if it has side effects. For a prop on a large set, export the prop's local solid alone and choose tighter bounds. Ground reflections and Three.js mesh decorations are separate from the field.

## Resolution and limits

- The default method, `tetrahedra`, uses six tetrahedra per cell and piecewise linear interpolation. The result can differ from a trilinearly interpolated grid or an analytic surface. Keep details several samples wide and inspect the resulting triangles. Very thin walls or enclosed cavities may vanish.
- Extraction accepts 3–164 samples per dimension. Negative samples are inside. Exact zero counts as outside. Crossings stay just off grid corners to avoid coincident vertices. This can slightly shift a surface aligned with the grid.
- A mesh exceeding 128 MiB of vertex and index buffers is rejected before output allocation. A binary STL uses 84 bytes plus 50 bytes per face, with a 512 MiB writer limit. Large grids cost both CPU time and temporary memory.
- The STL writer requires finite positions, valid indices, at least four triangles and no faces collapsed after float32 rounding. It computes normals from the written triangles. It does not repair arbitrary topology. Verify a mesh in your target application before manufacturing.
- After building and installing the optional native WebGPU dependency, run `node tools/native/sample-check.js` to check animation, an edit snapshot across undo, GPU resampling and a binary STL round trip.

## Thin walls and triangle count

Use `extractMesh(grid, {method: 'cubes'})` or `writeGridSTLAsync(grid, {method: 'cubes'})` to try a smaller mesh from the same samples. This changes only the triangle extraction. The field, brush locations and live rendering stay the same.

The cube method interpolates crossings along the twelve axis edges of a cell. It traces loops across the faces, then triangulates each loop separately. Longer loops share a vertex at their mean position. Avoiding diagonals through the cell can keep a thin wall intact. On faces with alternating signs this method connects the material across the diagonal. That choice can close a narrow opening or join disconnected solids. Compare both methods and increase the resolution if a small hole matters. Either method can use `smooth`.

## Oblique cuts

If the drill grazes a surface, neighboring grid samples can alternate between solid and empty around a cell face. A fixed diagonal may then join two separate pieces of the rim or leave a tiny island. Try `extractMesh(grid, {smooth: true})` or `writeGridSTLAsync(grid, {smooth: true, signal})`. Both filter once before classifying corners. They keep the input intact and allocate one extra Float32 grid. Each interior sample has weight 2/8 with 1/8 for each of its six axial neighbors. Border samples stay fixed.

Filtering trades sharp edges for fewer sampling artifacts. It may erase thin fins or close small gaps, and cannot guarantee the topology of the original shape. It is off by default. On one seven-bore test piece at 96 cells per side, the raw export had four connected components and nine handles. Filtering yielded one component and seven handles, with 0.47% less signed volume than the raw export. At 40 cells the volume difference was 2.83%. Increase resolution first when preserving fine detail matters.

## Repeated imports

Keep the source grid and edit history when saving several versions. Each import of an exported STL resamples the surface. Even with the same resolution, fitting a grid to the new bounds can shift the sample locations. Small changes in volume can hide a closed hole.

After `npm run build`, reproduce a three-pass CPU experiment with these commands.

```sh
node tools/mesh-drift.js 16 3
node tools/mesh-drift.js 16 3 --smooth
node tools/mesh-drift.js 32 3
node tools/mesh-drift.js 32 3 --smooth
```

Pass zero reads a 24-sided washer from binary STL. Each subsequent pass runs `bakeMesh`, `extractMesh`, then writes and reads binary STL in the same units. There are no edits, gallery transforms or GPU steps. All fixtures are 2 units across and .75 high. The washer has a .7 diameter hole and the pilot bore has a .2 diameter hole. The hollow rim has a .5 diameter hole and an enclosed annular cavity with .125 wall thickness at the profile.

Each cell below gives the signed volume change from pass zero after three passes, then the number of surface shells and total handles. The hollow rim starts with two shells, each with one handle. The other washers start with one shell and one handle.

| Fixture | 16 cells | 16 with smoothing | 32 cells | 32 with smoothing |
| --- | --- | --- | --- | --- |
| Washer | −4.938% · 1/1 | −13.993% · 1/1 | −1.250% · 1/1 | −3.559% · 1/1 |
| Pilot bore | −3.596% · 1/1 | −9.826% · 1/0 | −0.930% · 1/1 | −2.436% · 1/1 |
| Hollow rim | −31.885% · 1/9 | −99.995% · 4/0 | −0.192% · 2/2 | −10.779% · 2/2 |

At 16 cells, filtering closed the pilot bore on the first pass. Without filtering the hollow rim split open on the second pass as the fitted grid changed from 20 × 20 × 10 to 20 × 20 × 11 samples. The tool emits one JSON record per fixture and pass. It joins identical float32 positions, checks for two oppositely oriented faces per edge and estimates handles from the Euler characteristic. Matching these counts cannot rule out geometric distortions or self-intersections.

### Keep the first sample positions

Use `node tools/mesh-drift.js 16 3 --fixed` or `node tools/mesh-drift.js 32 3 --fixed` to pass the first [grid layout](stl.md) to all subsequent bakes. This changes neither the initial bake nor the triangle extractor. The same three-pass fixtures without smoothing gave the following results.

| Fixture | 16 cells, fixed | 32 cells, fixed |
| --- | --- | --- |
| Washer | −4.057% · 1/1 | −1.011% · 1/1 |
| Pilot bore | −2.938% · 1/1 | −0.757% · 1/1 |
| Hollow rim | −10.359% · 2/2 | −0.170% · 2/2 |

The hollow rim retained both shells at 16 cells using 20 × 20 × 10 samples throughout. The first bake alone lost 7.728% of its volume. Keeping the sample positions stable cannot recover that loss.

### Compare the same samples at different angles

Run `node tools/mesh-drift.js 24 1 --tilt=30` with and without `--cubes`. The optional tilt rotates each fixture about X in degrees, then translates it by [0.11, −0.22, 0.38] before the first bake. These hollow rim results show signed volume change after one pass, then surface shells and total handles. The original has two shells and two handles.

| Cells and pose | Tetrahedra | Cubes | Triangles, tetrahedra → cubes |
| --- | --- | --- | --- |
| 16, original | −7.728% · 2/2 | −1.543% · 2/2 | 9,888 → 3,040 |
| 16, 12° tilt | −21.169% · 1/25 | −17.016% · 1/5 | 8,672 → 3,264 |
| 24, 30° tilt | −1.972% · 1/31 | +0.638% · 2/2 | 20,800 → 8,400 |

At 12° neither method resolved the one-cell wall. On the original pose, `node tools/mesh-drift.js 16 3 --fixed --cubes` retained both shells and both handles with 2.474% volume loss after three passes. The native sample check also drills the tilted rim through both walls and verifies the opening after reimport.

### Does a straight slot still pass through?

The fourth fixture is a 2 × 1.5 × .75 plate with a 1.25 × .09 through slot centered at Y = .015. For the `thin slot` rows the CLI also reports `clearance`. It slices the STL triangles halfway along the slot and measures the width of a straight opening centered on the original axis, through the full thickness of the plate. Zero means the original centerline is blocked. The probe checks only this one section.

Run `node tools/mesh-drift.js 28 1 --tilt=45` with and without `--cubes`. Repeat at 16 and 32 cells. The source has one shell, one handle and .09 clearance.

| Cells | Shells / handles for both | Tetrahedra volume change | Tetrahedra clearance | Cubes volume change | Cubes clearance |
| --- | --- | --- | --- | --- | --- |
| 16 | 4 / 0 | +0.221% | 0 | +0.012% | 0 |
| 28 | 1 / 1 | −0.015% | 0 | −0.844% | .090 |
| 32 | 1 / 1 | −0.195% | .03475 | −0.629% | .090 |

At 28 cells tetrahedra lose less than .02% of the volume and retain a handle, yet the opening bends across the original centerline. Cubes lose more volume while retaining the full width at this section. Check clearance in the direction a part needs to slide, even when the topology matches.

### When a wall passes through a sample

Run `node --test --test-name-pattern="slanted slot" tests/contour.test.js` after building. This second plate measures 2.5 × 1.25 × .75 with an offset 1.25 × .15625 slot. A rotation with cosine .6 and sine .8 puts 18 samples exactly on the slot wall at 22 cells. Rounding each component of the unit face normal before projection used to classify six of these as solid, splitting one opening into two in the cube export.

`bakeMesh` now normalizes after projection. All sample values match the analytic field at float32 precision on this fixture. Both methods preserve one shell and one handle. Tetrahedra lose 2.417% of the original volume and cubes lose 2.968%.

### Intersecting bores and a separate chamber

Run `node tools/mesh-clearance.js 24 3` after building. The first argument sets cells across the long dimension, in multiples of four. The second counts exports. Pass one extracts a sampled analytic field and reads back its binary STL. Each subsequent pass rebakes the last STL on the original grid and exports again. The [CPU study](../tools/mesh-clearance.js) prints JSON for both contour methods with and without smoothing.

Two perpendicular holes of diameter .2 pass through a 2 × 1 × 1.5 block. Their axes intersect at (.18, .012, −.25). A separate spherical chamber of diameter .4 has its center at (−.573, .25, .387), leaving a .05 roof. The reference solid has two closed surfaces, three handles and a volume of 2.861867. The overlapping cylinder volume counts only once.

- `pinX` and `pinZ` are the largest straight pin diameters centered on the designed axes. Projecting every triangle perpendicular to each axis includes constrictions at either mouth.
- `roof` measures the wall just above the chamber center. It is null if the vertical line no longer crosses four distinct surfaces around that center. A roof at this one point can coexist with an opening elsewhere.
- `components` gives each connected surface's signed volume and X extent. Check that an inward-facing surface surrounds the expected X coordinate. An unexpected void can restore the shell count.

| Cells | Export | Method | Shells / handles | X pin | Z pin | Roof | Volume change |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | 1 | Tetrahedra | 1 / 3 | .1474 | .1193 | .0001 | +.008% |
| 24 | 3 | Cubes | 2 / 3 | .1457 | .1466 | .0363 | −.424% |
| 24 | 3 | Cubes, smoothed | 2 / 0 | 0 | 0 | — | −1.152% |
| 32 | 3 | Cubes | 2 / 3 | .1739 | .1719 | .0499 | −.353% |
| 32 | 3 | Cubes, smoothed | 1 / 3 | .1166 | .1172 | — | −.676% |
| 64 | 1 | Cubes | 2 / 3 | .1955 | .1960 | .0506 | −.009% |

At 16 cells the volume error is tiny even though the chamber has lost its separate boundary. With smoothing at 24 cells, both methods plug the bores by export three. The new inner boundary is near the junction at X = .18. The original chamber remains open.

For this fixture, `node tools/mesh-clearance.js 64 1` produced 33,852 triangles with unfiltered cubes and 127,084 with unfiltered tetrahedra. Only the former fits the gallery's 50,000-triangle import limit. Check the actual features and file size of your part before choosing a resolution.
