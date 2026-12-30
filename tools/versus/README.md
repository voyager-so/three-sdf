# three-sdf and triangle mesh comparison

From the repository root:

```sh
npm ci
npm run build
npm ci --prefix tools/versus
export CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node tools/versus/run.js 1-256
node tools/versus/run.js 2
node tools/versus/run.js 2 --chunks=64
node tools/versus/run.js 2 --chunks=64 --columns
node tools/versus/run.js 3-1000
node tools/versus/run.js 4
node tools/versus/run.js 5-256
node tools/versus/run.js 6
node tools/versus/run.js summary
```

Use `1` or `5` to run all four hole counts (0, 16, 64, 256), and `3` for
all four history lengths (1, 10, 100, 1000). The two tessellation tiers have
separate JSON and PNG files in `out/versus/`. Each JSON stores raw frames,
load averages, versions, timings, validation and screen comparisons. Case 6
reads the saved geometry metrics and reports the served download sizes.
`summary` reads the primary JSON files, picks the fastest valid triangle
median per tier, and uses the SDF measured in that same run. The displayed
ratio is triangle divided by SDF. Add `--markdown` for Markdown output.

Case 2 and `1-256` accept `--chunks=8`, `--chunks=27` or `--chunks=64`.
By default these are 2³, 3³ and 4³ grids. `--columns` uses 4×2, 9×3 and
8×8 drill-aligned tiles spanning the depth. Run one command at a time.
`--fine-only` and `--coarse-only` select one tier. `2 --raw` records the
prior uniform extraction as an extra row. `4 --dense` reruns the previous
full-grid field sampling as a diagnostic.
`--reverse` starts with the opposite order. The fine K=0 moving drill also
automatically reruns the first round with the same poses in reversed order.
`--cdt` substitutes BVH CSG's experimental CDT clipper for its default
clipper. `--smoke` does three frames per method in one round. `--audit`
counts unmatched and overused edges after position quantization on the capture
pose. `--index-check` compares the default SDF capsule BVH to its documented
static index, alternating at matching poses. Cases 1 and 5 use the index
by default for nonzero hole counts. `--unindexed` measures the BVH-only field. `3-1000 --replay-prefix --fine-only` builds the
Manifold checkpoint by actually evaluating all 1,000 prior cuts in order.
With no argument the runner selects `1-0`.

## Method

- One headless hardware Chrome, Three WebGPU device and renderer per tier.
  Orthographic camera at 252 px per world unit, one 1920×1080 sRGB target,
  identical hemisphere and directional lights, standard node material with
  the same color, roughness and metalness, no shadows or MSAA.
- Time from changing the pose through `queue.onSubmittedWorkDone()`. CPU
  stops when `renderer.render()` returns. Three's `GPUTimer` measures the
  render pass, and its readback starts after the wall interval. The GPU
  column excludes copies outside that pass. Separate startup fields track
  renderer initialization, shape construction, Manifold JS/WASM load,
  `compileAsync`, the first update and render, and warm-up. Chunked runs
  preupload static meshes and warm twelve extra cut poses.
  Compilation can continue into the first draw, and Chrome can reuse caches.
- Three rounds with alternating method order at each pose and round. Fast
  methods get 20 poses per round. When the three timed warm-ups project more
  than eight seconds of measurements for one method, evenly thin its poses
  with a minimum of three per round. Repeat atypical rounds once
  (median differs by a factor greater than 1.4 and by more than 0.4 ms), keeping
  the originals in JSON. Run cases serially on an idle machine.
- The rounded block is 3.2×2.3×1.04 with fillet radius 0.16. Mesh caps are
  triangulated with explicit holes, with no regular subdivision of flat
  faces. Use the smallest integer segment count giving sagitta below 0.5
  projected px, and repeat at 2 px (four times the allowed error). Circular
  bores use `r*(1-cos(pi/n))`. Spherical patch cells bound the cap angle by
  half their latitude/longitude diagonal.
- Both gyroid tiers start with a 160-cell extraction of the sheet in a
  padded box, the public sampler's longest-axis limit. Manifold clips that
  sheet against the rounded block so the cap boundary is sharp, then tests
  simplification at 0.5/252 and 2/252 world units. It also tests tighter
  tolerances and the existing locked Meshopt simplifier with the cap seam
  locked. Both CSG methods receive the same lowest-triangle qualifying
  fixture. Point-to-surface error is estimated in 3D by projection onto the
  analytic sheet, cap or their intersection at every vertex and triangle
  center. Multiplication by 252 gives a conservative screen-scale distance.
  These samples do not bound all points on every face. The report includes
  candidate errors, the tolerance used and the cost of cap-normal splits.
- Chunk operands are closed offline with Manifold. The drill's XY
  bounding-circle test selects chunks each frame. Only those chunks run
  booleans or upload changed geometry. Unchanged surfaces remain resident.
  Coplanar interior split faces are filtered before rendering, and total
  assembled volume is checked after the fence. This specialization assumes
  that the cutter remains parallel to the chunk depth.
- Blend uses 160- and 80-cell grids. Sparse field extraction evaluates
  samples only in conservative neighborhoods of the blobs, with one
  diagonal of extra room to preserve crossing-cell samples. MarchingCubes
  uses the addon’s documented reset, addBall and update loop. Its
  reciprocal field matches the isolated ball radius and the equal-weight
  join of two balls. With three or more contributors its surface can differ
  from polynomial smooth-min. Both routes re-extract a surface each frame.
- BVH CSG prebuilds both brush caches, reuses an evaluator and target and
  interpolates the existing normals. Its pinned GeometryBuilder looks for
  a typed-array constructor tag before reusing an attribute. The benchmark
  target supplies that tag, reserves headroom and marks only written ranges.
  Groups and debug are off. Manifold
  keeps both operands as WASM objects, translates the cutter and evaluates
  a single subtraction through `getMesh()` each frame. It preserves the
  supplied smooth and hard normals and streams an interleaved result into
  reusable GPU buffers. The static control draws the tessellated part
  directly with no CSG library in the frame path. The SDF uses public APIs,
  the default 96 steps and 256 for the gyroid.
- For accumulated cuts, isolated trials branch from the same N-stroke
  checkpoint so every sample adds exactly one new stroke at that depth.
  The SDF checkpoint contains all N actual editable strokes. Triangle
  checkpoints are directly tessellated from the existing disjoint bore
  profiles. The timed subtraction uses that previous geometry as a single
  operand. This gives triangles clean topology and avoids accumulated
  fragmentation from how the checkpoint was authored.
- After the fence, check cut volume against analytic bore area and overlap
  (exact prism volume for disjoint accumulated cuts), or bounds on lattice
  removal and blend volume. Save matched-pose PNGs and compare mask IoU
  and RGB error on their foreground union. Volume and screenshots can miss
  topology defects. Triangle memory and transfer counts are live render
  arrays, GPU buffer sizes and observed writes, plus inspectable input
  arrays and BVH caches. Native Manifold heap, JS object overhead and
  renderer/driver scratch allocations are outside those counts. Download
  sizes are the gzip payloads actually served, excluding the benchmark
  harness. Three is shared. The BVH route needs both BVH packages. The
  Meshopt download is part of offline preparation for case 2.

These are queue-latency measurements at one camera scale on one machine.
There is no display refresh, picking, compositing, export or worker
pipeline in the measured interval. Shader clipping, local mesh patch
replacement, parallel extraction and native Manifold are different
implementations worth measuring separately.

Library guidance: [BVH CSG](https://github.com/gkjohnson/three-bvh-csg),
[Manifold WASM API](https://manifoldcad.org/docs/jsapi/) and
[Manifold performance notes](https://github.com/elalish/manifold/wiki/Performance-Considerations),
and [Three MarchingCubes](https://threejs.org/docs/pages/MarchingCubes.html).
