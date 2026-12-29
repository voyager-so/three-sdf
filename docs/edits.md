# Carve or add material during playback

Use `editable` when a scene needs to retain changes between frames. The editor stores ordered sphere and capsule strokes in the local coordinates of a solid. Keep its handle in your application and pass its `solid` to the usual scene builder.

```js
import { box, editable, defineScene, createRenderer } from 'three-sdf'

const plate = editable(box(3, .5, 2, .05).material('#30426e', .7), {
  capacity: 512, cutColor: '#ff8034', addColor: '#f8de96'
})
const scene = defineScene({
  title: 'Workshop', duration: 6, radius: 2.5, solid: plate.solid,
  camera: () => ({ eye: [2, 3, 3], target: [0, 0, 0], fov: 42 })
})
const renderer = await createRenderer(document.querySelector('canvas'))
const draw = await renderer.compile(scene)

plate.carve([-.9, .21, .3], .18, [.9, .21, .3])
plate.carve([0, 0, -.4], .32)
plate.add([.8, .34, 0], .23)
draw(0)

const snapshot = plate.serialize()
plate.undo()
draw(1)
plate.restore(snapshot)
draw(2)
```

## Brushes and history

- `carve(a,r)` subtracts a ball. Pass `carve(a,r,b)` to sweep the ball along a straight segment. `add` takes the same parameters. Each call creates one undoable stamp. Stamps combine by hard subtraction and union. Adding material into an earlier cut can fill it back in.
- Positions are three-element arrays, radii are positive and the renderer uses 32-bit floats. Leave room in the scene radius or mesh bounds for additions. For a transformed object, map world points into its local coordinates first. A transform wrapped around `editor.solid` moves the old cuts with the rest of the object. Reusing the same editor across copies shares the changes.
- The base material survives on untouched surfaces. Set `cutColor` and `addColor` separately and use `metallic` and `roughness` to control the finish on both. As with other solids, applying `.material(...)` to the combined result overrides all child colors.
- `count` tracks active stamps. `undo()` and `redo()` return false at their limits. Editing after undo discards the redo branch. `clear()` erases both branches and cannot be undone.
- `serialize()` returns versioned JSON containing the cursor and both branches of the history. Save that string yourself between sessions. `restore(json)` validates the complete history before replacing the current one. Recreate the same base asset and brush settings first. The snapshot contains no base geometry, transforms or materials. `version` increments on changes to help applications invalidate caches.

## Share edits across different solids

`editor.applyTo(other)` returns a solid with the same live brush history applied to a different base. Here one bore passes through both pieces at their own local origins.

```js
import {box, editable, sphere} from 'three-sdf'

const job = editable(box(1, 1, 1))
const left = job.solid.translate(-1, 0, 0)
const right = job.applyTo(sphere(.8)).translate(1, 0, 0)
const assembly = left.union(right)
job.carve([0, 0, -1], .2, [0, 0, 1])
```

Apply transforms after editing to move each piece with its cuts. A transform inside `applyTo` moves the base relative to the brushes. Every piece receives every addition, even outside its original surface. Intersect the edited result with a bounding solid to limit added material to one region.

Undo, redo, clear and restore affect all pieces. One compiled graph stores the brush table once and evaluates the edits separately on each base. Separately compiled meshes and pickers share the CPU history and synchronize their own GPU buffers.

## Cost and limits

The editor reserves space for `capacity` stamps, 256 by default and at most 65,536. The accelerated table reserves 16 + 64 × capacity bytes on the GPU. A full scan uses 16 + 32 × capacity bytes. A full editor throws `RangeError` without losing edits. Pick a capacity for the expected session or recreate the editor with a larger one and restore its saved history.

The CPU stores a series of small trees, each covering up to 512 consecutive stamps. Packing happens lazily when a draw needs the data. Appending one stamp rebuilds only the current page. Each time eight pages fill, the editor widens the first page’s root bound and escape link to span all 4,096 strokes. No strokes move. Undoing across that boundary restores the first page’s original root. Bulk changes start at the earliest affected page. Unchanged completed pages retain their GPU offsets. Full restore validates the entire history and repacks the active stamps on demand.

The standalone renderer and the Three.js adapter track updates independently. The first draw synchronizes the full table. Later draws normally write the header and changed suffix only. A group boundary can require one additional 32-byte root patch. A shrinking history also clears obsolete rows. A consumer that skipped an intermediate pack receives a full refresh. Unchanged versions require no transfer. Use `defineScene` or the Three.js adapter because `.shader()` cannot represent a live storage table.

The traversal subdivides chronological ranges into bounded groups. Homogeneous subtrees sort along the axis where brush midpoints vary most. This separates neighboring long drill paths even when their length dominates the box. When cuts fan out from one viewpoint, a thin slab can replace a branch box. Both endpoint spheres of every capsule must fit inside the slab, including strokes that veer away from the plane. Child boxes still reject samples along the cut. Either bound uses the same 32 bytes.

Mixed subtrees keep their order because addition and carving do not commute. A subtree containing both may only be skipped when its lower distance bound exceeds the absolute current distance. An out-of-range sample can skip eight page trees in one step. Samples that reach the group descend into the first page’s children, then test the remaining pages in order. Widely scattered cuts can cause overlapping page bounds, and long alternating or overlapping histories can approach the cost of a full scan. For large worlds, keep separate local editors where possible. Use `accelerate:false` to compare exhaustive evaluation without the tree.

## Deterministic machining

[Foundry](../examples/foundry.js) mills a cam channel with 100 capsule segments. The cutter and the live partial stroke share one position. The scene's `update(t,values)` callback retires the previous partial tip, restores the correct prefix for the requested time and appends the new tip. Changing the width replays the cut with the new radius. This makes scrubbing reversible, even during an offline render. For interactive work, keep user edits independent of a time callback unless you intend to replay them.

## Benchmark CPU packing

```sh
npm run build
node tools/native/edit-pack.js 513 512 5000 10000 60000
```

The first argument is the number of timed appends. Subsequent arguments are initial history lengths. Each case appends 16 warm-up cuts followed by the measured cuts without undoing them. A run of 513 measurements exercises every possible position in the tail page. Timings include preparing the brush records and identifying the upload ranges. The reported byte counts describe the requested transfers for a single up-to-date consumer. This benchmark runs entirely on the CPU. Compare the same history lengths and sample counts on the same machine.

## Check accelerated and exhaustive results

```sh
npm run build
npm install --prefix tools/native
node tools/native/edit-bench.js 512 128 7
```

Arguments select the number of initial strokes, width (a multiple of 64) and measured frames. The native WebGPU tool compiles each variant once, changes the plate during drawing, then checks undo, redo, clear and restore. It requires equal RGBA8 results for both variants after each step. It measures median submit-through-queue-completion time with pending packing and uploads included. Readback, startup and compilation are excluded. The comparison depends on the brush distribution and hardware.

To compare against a previous accelerated build, pass a stroke pattern and the path to that build’s ESM bundle. Both editors run with the current renderer. The default `spiral` scatters consecutive strokes. The `path` pattern follows a narrow winding channel with occasional additions. Use `carve` for the same path with cuts only.

```sh
node tools/native/edit-bench.js 16384 64 21 carve ../previous/dist/index.js
node tools/native/edit-bench.js 4095 64 7 path ../previous/dist/index.js
node tools/native/edit-bench.js 16384 128 15 path ../previous/dist/index.js
```

The second run crosses a group boundary, undoes the new strokes, and redoes the stroke that closes the group. A missing bundle argument selects the exhaustive scan, which can be costly for long histories. Compare the patterns on your target adapter. Overlapping group boxes can add traversal work.

To test long drill paths, use `rays` for a fan through the plate. With [Three installed for the showcase](three.md), `city` uses the district geometry from Breach. Both cases generate lines of 32 synthetic rays, including those that would miss in the player. The city uses 40-unit segments and the standalone renderer. The timings exclude picking, Three.js shading and particle effects.

```sh
node tools/native/edit-bench.js 20 128 11 city ../previous/dist/index.js
node tools/native/edit-bench.js 256 64 9 rays ../previous/dist/index.js
node tools/native/edit-bench.js 256 64 9 city ../previous/dist/index.js
```

### Perspective slice measurements

A single-worker llvmpipe comparison at 128×80 used the district field with the actual Nocturne and Breach cuts, without Three lighting or particles. Across 17 pairs per scene the median ratio of CPU time with slabs to CPU time with boxes was 0.371 for Nocturne (35 bores) and 0.358 for Breach (21). Some unrelated control paths were up to 7% slower. Preparing a changed Nocturne tree took about 38 µs instead of 18 µs. Unchanged frames reuse the tree.

The full Nocturne comparison used Chromium 158 on SwiftShader, one shared GPU device, the opening 0.77 swipe, a fixed animation clock and yaw from −0.22 to +0.22. Each pose had two warm-ups followed by paired draws in alternating order. All 44 measured PNG pairs matched exactly.

| Browser run | Fall at 702 ms | Settled at 3,200 ms |
| --- | ---: | ---: |
| 160×100, 10 pairs per pose, median GPU process CPU ratio | 0.784 | 0.648 |
| Same run, median elapsed ratio | 0.723 | 0.612 |
| 192×120, 12 pairs per pose, median elapsed ratio | 1.023 | 1.048 |

The 160×100 test pinned the browser to one CPU and sampled its GPU process CPU time using Chromium’s SystemInfo.getProcessInfo before each draw and after queue completion. The 192×120 run used two CPUs and measured elapsed time only. Other jobs shared the host. Timings varied substantially and include browser overhead. This is evidence for lower software field cost. Browser delivery speed on hardware remains unmeasured.
