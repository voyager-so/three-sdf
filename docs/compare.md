# Compare two local builds

The [offline comparison page](../tools/compare/README.md) bundles both builds and their scene code into a single HTML file. It can export the timing pairs and compare pixels directly on the target device.

## Native WebGPU

Use the native WebGPU driver to test one standalone scene against a second checkout on the same adapter. Both checkouts must have a built `dist/index.js` and the same relative `examples/<scene>.js`. The tool executes those local modules. Only use trusted checkouts.

From the candidate checkout, with the baseline in `../iso-base`, run the following.

```sh
(cd ../iso-base && npm ci && npm run build)
npm ci && npm run build
npm install --prefix tools/native
node tools/native/compare-check.js
node tools/native/compare.js ../iso-base . roadster 192 24 3 0 > fast.json
node tools/native/compare.js ../iso-base . roadster 192 24 3 1 > full.json
```

The arguments are baseline directory, candidate directory, scene name, then optional width, measured frames, warm-up frames and quality. Defaults are `192 20 3 1`. Width must be a positive multiple of 64 for tightly packed 16:10 RGBA8 readback. Both frame counts accept 1–1024. Use 0 for fast shading or 1 for full shading.

## Read the JSON

Each build uses its own scene and renderer. To isolate rendering changes, the baseline supplies the duration and one camera pose per pair. Frame `i` uses `duration * i / frames`. Choose deterministic scenes with matching geometry and controls for a shader comparison. The tool uses one sample per frame.

- `coldMs` separates module loading, renderer setup and the first draw through queue completion. `coldMs.totalCpu` reports process CPU time over all three stages together, including work on other process threads. It can exceed the elapsed time. Device creation is excluded. The baseline loads first, so caches can favor the candidate.
- `cpuMs` and `wallMs` report warm nearest-rank p50 and p95 from draw submission through queue completion. CPU time includes all process threads. Elapsed time includes synchronization. Camera evaluation, readback and byte comparison happen outside these intervals.
- `ratio` reports candidate time divided by baseline time **within each pair**, then p50 and p95 across pairs. A median of 0.8 means a 20% reduction in paired time. `wins` counts ratios below 1. `count` excludes pairs with a zero time in either build. Draw order alternates each frame. For an even number of valid pairs both comparison tools use the geometric midpoint of the central ratios for p50. This preserves reciprocity under swapping builds. Other percentiles use nearest rank. Measurements below predate this change and use the lower median for even counts.
- `pixels.identical` requires every measured output byte to match. A difference still produces a successful report with changed frame and byte totals, largest absolute channel difference (0–255), and the first changed frame index starting at zero. Set your regression gate on this field. This checks post-processed RGBA8 output only.

Record both revisions and inspect `machine` and `adapter`. Repeat on an idle host. On Linux with Mesa llvmpipe, you can prefix each command with `LP_NUM_THREADS=1 taskset -c 8` if CPU 8 is available. To test cold shader cost, add `MESA_SHADER_CACHE_DISABLE=true`, run both argument orders in fresh processes, and compare total CPU time separately from queue latency. This disables Mesa’s persistent cache. Compilation costs can still vary. Software rendering can expose regressions but cannot predict hardware frame rates. Use the [browser benchmark](bench.md) on your target GPU to assess interactive performance.

## Shared occlusion probe experiment

On Mesa llvmpipe 25.0.7, an EPYC 9V74 with one pinned worker and the Mesa shader cache disabled, sharing one scene call between ambient occlusion and the shadow march reduced CPU time through the first full-quality draw. These are individual process CPU measurements, in seconds. Each row used the same dimensions for both builds.

| Scene | First build loaded | Size | Separate calls | Shared call |
| --- | --- | --- | ---: | ---: |
| Argent | Separate | 128×80 | 28.00 | 19.13 |
| Argent | Shared | 192×120 | 25.52 | 22.77 |
| Slipstream | Separate | 128×80 | 33.86 | 20.54 |
| Slipstream | Shared | 192×120 | 28.57 | 19.98 |

Each run then warmed up for three frames per quality and compared 24 frame pairs at each quality. All 192 pairs matched byte for byte. Warm timings were mixed. The order and resolution varied together and other render jobs shared the host, so repeat with a fixed resolution in both orders to estimate the effect on your machine.

## Reuse the normal probes' field call

The next experiment combined the four normal samples with ambient occlusion and shadow tracing. One call site in the surface pass limits repeated inlining of the scene. The march still has a separate call site. Secondary normals stop after four samples. The shader still evaluates the same number of distances at a given hit.

Both orders used 192 × 120 pixels, Mesa llvmpipe 25.0.7, one pinned worker, the Mesa shader cache disabled and other render jobs on the host. The figures cover process CPU seconds from loading a build to completing the first full-quality draw. Device creation is excluded.

| Scene | Loaded first | Separate normal loop | Shared loop |
| --- | --- | ---: | ---: |
| Argent | Separate | 17.02 | 10.51 |
| Argent | Shared | 18.05 | 11.30 |
| Slipstream | Separate | 28.09 | 17.68 |
| Slipstream | Shared | 27.85 | 16.81 |

Each run then warmed up for three draws per quality and alternated the builds over 18 poses per quality in the first order and 36 in the reverse order. All 216 vehicle frame pairs matched byte for byte. Vesper and Crystal matched on 24 additional pairs at 128 × 80. The driver compiled faster on these scenes but warm results were inconsistent. For example, full-quality Argent median paired CPU time improved by 10% in the first order and regressed by about 10% in the reverse order. The upper tail worsened in some runs. Use the browser comparison on the target device before predicting frame budgets.
