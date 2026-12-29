# Measuring the frame budget

## Time the current scene

In either gallery press **Benchmark**. The player pauses the live loop, warms up six draws, then measures 60 evenly spaced samples across the animation. The display shows median and 95th-percentile milliseconds from draw submission through queue completion. Auto modes use a fixed 640 × 400 for this test, with fast standalone shading. A fixed selection uses the chosen size and full standalone shading. Three demos use their own materials in both modes. Changing the scene or pressing Cancel stops a run. The previous camera and play state resume afterward.

Select **Save benchmark JSON** after the sweep to compare devices or locate slow poses. The file uses the `three-sdf/queue/1` format. It includes the scene ID, standalone or Three backend, adapter fields when available, resolution, quality, input values, orbit, warmup count, p50 and p95 in milliseconds, and all 60 timings in shot order. `within60Hz` and `within30Hz` count samples at or below 1000/60 ms and 1000/30 ms. `opening` times the initial draw through queue completion at its original resolution and quality, excluding setup. An unknown fallback flag is null. A software adapter’s timings do not predict hardware performance.

The report is local and includes no geometry or local filename. It flags imported models without saving a replay of the model or edits. For repeatable city measurements use Aftershock, since interactive cuts in Breach and Nocturne can continue to settle during a sweep. Cancel a run before changing controls. Hiding the page also cancels. Loading another scene or starting another measurement removes the previous download link.

Use the exported helper to measure another loop on the same device. Stop other submissions and compile first. Its optional `progress(count,total,elapsedMs)` runs after each measured draw, excluding warmup.

```js
import { measureFrames } from 'three-sdf'

const result = await measureFrames(renderer.device.queue,
  phase => draw(phase * scene.duration, {quality:0}),
  {samples:120, warmup:12})
console.log(result.p50, result.p95)
```

This isolates queue latency. Check foreground playback separately. A display refresh, event handling and browser compositing add costs outside the measured interval. The [cloud benchmark](shapes.md) separately compares acceleration with full scans using identical pixels.

## Standalone comparison on Apple Metal

Headless Chrome 159 on Metal. Each build drew three warmups, then three rounds of 12 equally spaced poses. The same page and device alternated which build went first at each pose. Each pair below gives **p50 / p95 in milliseconds** from submission through queue completion over 36 draws. Setup and readback are excluded. Other jobs shared the GPU. Previous is the build before cloud indexing, fused lighting and vehicle acceleration. The ratio is the median of paired candidate/previous times at 1920 × 1200 Q1.

| Scene | Previous Q1 | Candidate Q1 | Q1 ratio | Previous Q0 | Candidate Q0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Slipstream | 87.4 / 141.7 | 51.7 / 81.9 | 0.57 | 55.4 / 97.5 | 33.0 / 54.4 |
| Roadster | 43.9 / 112.3 | 27.4 / 63.7 | 0.64 | 43.0 / 84.1 | 27.6 / 53.2 |
| Pelagic | 171.5 / 204.1 | 26.8 / 32.2 | 0.16 | 137.2 / 162.1 | 23.1 / 28.6 |
| Orrery | 29.4 / 44.0 | 27.7 / 46.7 | 0.99 | 21.2 / 30.1 | 21.3 / 32.4 |
| Cathedral | 26.3 / 36.4 | 23.2 / 32.6 | 0.92 | 18.7 / 28.6 | 17.4 / 23.9 |

| Scene at 960 × 600 | Previous Q0 | Candidate Q0 |
| --- | ---: | ---: |
| Slipstream | 16.2 / 29.0 | 9.6 / 18.8 |
| Roadster | 11.4 / 24.0 | 8.1 / 16.2 |
| Pelagic | 44.1 / 57.7 | 7.3 / 9.3 |
| Orrery | 6.7 / 9.8 | 6.7 / 9.1 |
| Cathedral | 6.8 / 8.1 | 6.1 / 7.6 |

At 1920 × 1200 Q1 the slowest vehicle poses were in the 1.5–4 s interval where both bodies contribute. Both shots use [guarded groups and indexed clouds](shapes.md) and a march grid. Meridian shares the vehicle geometry. Its Three.js draw at 1920 × 1200 measured 38.5 / 100.2 ms before and 28.1 / 43.8 ms after, with the same pairing and warmup procedure.

### Skip empty space

Set `marchGrid:.05` on a standalone scene to sample the field at 128 × 64 × 64 cell centers around the origin. The value is the cell width in world units, from 1e-6 to 1e12 inclusive. This example covers 6.4 × 3.2 × 3.2 units. By default each compiled draw with a grid owns a 2 MiB storage buffer and rebuilds its contents before rendering. Geometry uses a separate binding. Each must fit both `maxBufferSize` and `maxStorageBufferBindingSize` (default binding limit 128 MiB). Dispose unused draws to release both buffers. Measure the extra pass, especially at small resolutions.

Each positive distance must bound a surface-free ball. Primary and mirror rays subtract their distance to the cell center from its sample and advance only on positive clearance with a margin. A larger scene radius is valid. Outside the grid, rays use the nearest edge cell and subtract the full distance to its center. If clearance is too small, marching resumes with the original field. An overestimate at a grid sample can skip a surface. Hits and lighting still use the original field. Sample positions can change around silhouettes and highlights. The grid is off by default and disabled for `traceSteps`. Three meshes do not use it.

We compared 24 consecutive frames starting at 2.5 s at 30 fps. For each 8-bit RGB channel, let `e` be candidate minus previous. At 1920 × 1200 Q1 the mean of `abs(e[i] - 2*e[i-1] + e[i-2])` was 0.62 for Slipstream and 0.42 for Roadster.

### Skip union branches

Use `a.gridUnion(b)` with `marchGrid` to store the distance to `b` alongside the full field. After sampling `a`, the renderer skips `b` when its lower bound exceeds that hit. With a blend, `a.gridUnion(b, radius)` stores both distances so either side can be skipped. The comparison includes the full positive blend radius and keeps material ties. Surviving branches use the original field for marching and lighting.

Each cached distance must change by at most the distance moved in world space, including inside the surface. This is stronger than the clearance requirement above. Avoid discontinuous folds, distant proxies and parent transforms that stretch sample coordinates. For example, the vehicle uses `wheels(pair).gridUnion(skin)` so the spoke sectors stay on the uncached side.

The grid grows from 2 to 8 MiB per draw. Three extra floats per cell hold up to three hard unions or one hard and one blended union. A live radius reserves two slots even when zero. Outer unions reserve slots first. Unions that do not fit use ordinary evaluation. Without a grid there is no branch culling from these samples.

### Vehicle timings

Headless Chrome 159 on Apple Metal, 1920 × 1200, quality 1. A diagnostic sweep sampled 120 poses five times in varying order. Median GPU time per pose rose across 1.50–4.30 s while the coupé and bike both contributed. Roadster reached 63.5 ms around 2.75–2.85 s as the liquid sheet curled above the wheels. Across five transition poses, median grid fill time stayed below 0.5 ms per scene with either build.

Each run compares the previous renderer and vehicle with the version using grid unions. Each version drew six warmups and three rounds of 80 evenly spaced poses on one device, alternating order. Values are GPU timestamp p50 / p95 in ms across all 240 draws per version. The last column is the median of paired time ratios during the morph. Other work shared the GPU.

| Scene and run | Before | After | After / before during morph |
| --- | ---: | ---: | ---: |
| Slipstream 1 | 44.0 / 77.9 | 40.0 / 65.4 | 0.87 |
| Slipstream 2 | 36.2 / 53.3 | 32.6 / 45.2 | 0.85 |
| Roadster 1 | 20.3 / 38.3 | 19.7 / 30.2 | 0.80 |
| Roadster 2 | 19.0 / 37.7 | 17.4 / 30.8 | 0.80 |

In later runs with `tools/bench.js` (three alternating rounds of 40 frames per build), wall p95 fell from 71–85 to 60–62 ms for Slipstream and from 66–73 to 43–58 ms for Roadster. Neither scene reliably holds 30 fps at this size and quality on this machine. The gallery’s Auto modes lower the resolution instead. In a separate comparison at the same resolution and quality, all 80 RGBA8 frames per scene matched byte for byte.

## Headless browser

Run from the repository root on the hardware you want to target. The benchmark launches Playwright Chromium against localhost and uses the same WebGPU canvas renderer and scene modules as the interactive player.

```sh
npm ci
npm run build
npx playwright install chromium
node tools/bench.js all 960 120 12 0 > fast.json
node tools/bench.js factory 1280 120 12 1 > factory-full.json
```

The arguments are scene name (or `all`), width, measured frames, warm-up frames and quality. Defaults are `all 960 120 12 0`. Width must be a multiple of 16. The output aspect ratio is 16:10. Quality 0 selects the fast shader path and 1 selects full quality. Use 1–1024 measured frames and 1–1024 warm-up frames. Width must fit the device texture limit. The tool discovers scene modules in `examples/`, excluding `player.js`.

Set `CHROME` to an installed Chromium executable if necessary. Check the JSON adapter fields before interpreting any result. Even on a machine with a physical GPU, headless Chromium may select software rendering. For an explicit software smoke test on Linux, run the following with an available Chromium build that includes SwiftShader.

```sh
SOFTWARE=1 node tools/bench.js starter 128 5 2 0
```

## Run the mixed gallery

Install Three under `tools/three` as in the [integration guide](three.md). Use `node tools/bench.js flagship 960 120 12 0` for the current showcase or supply an individual name such as `leviathan` or `city`. Both pipelines use one shared device and the same resolution. Three controls its own shading quality and render passes, so the harness reports wall time and leaves GPU timestamps null for those rows. Check `backend` in every result. The `all` option remains standalone only.

For regression checks after installing the optional native dependency, run these commands.

```sh
node tools/bench-test.js
node tools/native/progressive-check.js
node tools/native/patterns-check.js
node tools/native/edit-bench.js 512 128 7
```

The progressive test checks a sixteen-sample sequence, history invalidation, reflected fog and cleanup. The other probes measure distances and compare exhaustive and accelerated edits. Tiny software runs exercise functionality. Use measurements on target hardware for frame budgets.

## Observe live playback

Use the cadence probe to see how often the bundled player submits work and how the adaptive controller changes resolution. After installing Playwright Chromium, run the following from the repository root. The showcase and integration test also require the [Three dependencies](three.md).

```sh
npm run build
node tools/cadence.js starter auto30 12 3 > starter.json
npm run showcase
node tools/cadence.js breach 320 12 3 > breach.json
node tools/cadence-test.js
```

Arguments are scene, gallery quality setting, measurement seconds (1–120) and warm-up seconds (0–60). Defaults are `starter auto60 8 2`. Choose `auto30`, `auto60` or a width from the gallery menu. Hybrid scenes must appear in the current showcase bundle. Use `HEADFUL=1` for a visible Chromium window and keep it in the foreground. The probe also accepts `CHROME` and `SOFTWARE` as above.

The probe waits for the opening frame, then observes live playback in a 1280 × 800 viewport. It temporarily wraps the visible canvas device's queue in the test page. There are no per-frame Playwright round trips or additional GPU waits. Warm-up and measurement end at animation callbacks, so check the actual `warmupMs` and `elapsedMs`.

- `frames` contains one row per animation callback. Each records the interval between browser animation timestamps, the canvas backing width and height, queue submission count and the last submission's return time relative to the measurement start. An idle callback has zero submissions and a null `lastSubmitAtMs`.
- `submittedFrames` counts callbacks with work. Multiple submissions in one interval count once. `sizes` groups these frames by internal resolution. Compare `submittedPerSecond` alongside those sizes.
- `rafIntervalsMs` and `submissionIntervalsMs` report sample counts and nearest-rank p50 and p95. Submission intervals use the last submit in each active callback interval. Fewer than two active intervals yield null submission percentiles.

These measurements describe browser scheduling and CPU submission cadence. They cannot verify GPU completion, compositor delivery, display refresh or dropped presentations. Headless scheduling, instrumentation and shared machine load can affect results. Check the adapter before drawing performance conclusions.

## Reading the fixed-workload output

Standard output contains one JSON document. Progress goes to standard error. Each scene reports effective quality (null for Three), startup durations, and p50 and p95 steady-state durations in milliseconds with separate sample counts. Both warm-up and measurement sample evenly spaced times across one animation cycle. Steady-state measurements exclude setup, screenshot readback and video encoding.

- **startupMs** records module import and evaluation (`module`), compilation or Three mount (`setup`), and the first warm-up draw through queue completion (`firstFrame`). These use a shared, initialized device. Modules may already be cached and drivers can defer compilation into the first frame. Compare startup with the same scene order.
- **submitMs** measures elapsed time inside the synchronous draw call, including parameter updates and command submission. It can include backpressure. It is part of wall time.
- **wallMs** measures the browser time from calling draw until the GPU queue signals completion. Each sample waits for the previous frame, which isolates single-frame latency and includes synchronization overhead. The interactive player can overlap two submissions. Its frame cadence can therefore differ.
- **gpuMs** uses beginning and end timestamps on the first and last passes when the adapter exposes [timestamp-query](https://developer.mozilla.org/en-US/docs/Web/API/GPUQuerySet). The script resolves all queries once per scene after timing. Timer precision varies. Nonpositive intervals are counted under `droppedGpuSamples`, which stays null when timestamps are unavailable or unused. A null result means the feature was unavailable or no positive intervals were recorded.
- **adapter** describes the selected WebGPU implementation. A SwiftShader result checks compatibility only. It provides no evidence of discrete or integrated GPU throughput.

For 60 Hz, aim for a 16.67 ms frame interval with room for UI and presentation. For 30 Hz, the interval is 33.33 ms. Compare p95 across multiple runs at identical resolution and quality. Then check the actual foreground player at that fixed resolution, or use its adaptive mode and record the changing internal size. A single render-pass timing cannot demonstrate sustained presentation rate.

## Node cross-check

Use `npm install --prefix tools/native` then `node tools/native/timing.js 384 60` after building. This measures submit through queue completion on a texture, with no pixel readback, encoding, browser compositing or display sync. Each scene gets 12 warm-up frames. The fast path uses a 76-step cap and one ambient occlusion sample. Full quality uses a 144-step cap and two samples plus up to ten soft shadow steps.

One historical run of the v0.2 solid gallery (128 full-quality steps) on the development host with the Mesa 25.0.7 llvmpipe CPU backend, 384 × 240 pixels, 60 measured frames per scene, yielded the following milliseconds. This is only a software reference. The 30 and 60 fps modes in the browser are targets.

| Scene | p50 | p95 |
| --- | ---: | ---: |
| Factory | 22.27 | 68.99 |
| Section | 62.72 | 107.60 |
| Mercury | 46.39 | 90.45 |
| Zoom | 39.87 | 110.35 |
| Terrain | 21.87 | 54.15 |
| Starter | 6.94 | 18.21 |

## Find expensive silhouettes and missed surfaces

To inspect a standalone shot, compile `{...scene, traceSteps:true}` on an RGBA8 unorm surface. This diagnostic uses the scene's camera, live controls, geometry, mirror cutoff and normal primary hit tolerance. It counts up to 255 primary field samples at each pixel center. The lens, aperture jitter, secondary rays, shading, fog and accumulation are disabled. Normal draws do no counting. There is no corresponding mode for a Three mesh.

The red byte is the sample count, including the final hit. Green is 255 on a hit. Blue is 255 when tracing ran out of steps with room left in the scene interval. A ray missing the scene bound takes zero samples. Use a linear format and read back the texture directly. Display capture, gamma or lossy compression can corrupt the counts.

Run from the checkout after building and installing the optional Node WebGPU driver. These commands produce a per-frame JSON Lines report or a heat map of the full sequence.

```sh
set -o pipefail
node tools/native/trace-check.js
node tools/native/render.js roadster 320 2 --trace | node tools/native/trace.js 320
node tools/native/render.js roadster 320 2 --trace | node tools/native/trace.js 320 --heat |
  ffmpeg -f rawvideo -pixel_format rgba -video_size 320x200 -i - -vf tile=4x3 -frames:v 1 steps.png
```

The report numbers frames from zero within the clip. It includes all pixels in the sample count percentiles. `total` counts calls to the field, not the cost inside it. A complex field can be slower than a simple one at the same count. The heat map brightens toward cyan with increasing work.

- Amber marks hits first seen after the fast budget of 76 samples. Red marks those that also exceed 144 samples. These correspond to `late76` and `late144`, with the latter included in the former.
- Pink marks `exhausted` rays. They may be near misses or unresolved surfaces. A high reference budget cannot detect an unsafe distance estimate that oversteps a surface.
- Check both quality settings visually. Compiler optimizations and float rounding can shift borderline hits. Use the ordinary benchmark for elapsed time.

## Pace an existing animation loop

The optional `three-sdf/realtime` module works with the standalone renderer and a Three scene on WebGPU. It suggests internal pixel widths, while your loop owns the queue, time, canvas sizing and presentation. This example assumes a 16:10 canvas styled with a CSS width and a compiled standalone draw function.

```js
import {createFramePacer} from 'three-sdf/realtime'

function start(canvas, device, draw) {
  let pacer = createFramePacer({fps: 60, initialWidth: 640, minWidth: 240})
  let pending = 0, raf, changed = true
  function frame(now) {
    raf = requestAnimationFrame(frame)
    const maxWidth = Math.floor(canvas.clientWidth * devicePixelRatio / 16) * 16
    if (maxWidth < 16) return
    const clock = pacer
    const width = clock.next(now, maxWidth, {busy: pending >= 2, force: changed})
    if (width === undefined) return
    const w = Math.max(16, Math.round(width / 16) * 16)
    const start = performance.now()
    if (canvas.width !== w || canvas.height !== w * 5/8) {
      canvas.width = w
      canvas.height = w * 5/8
    }
    draw(now / 1000, {quality: 0})
    changed = false
    pending++
    device.queue.onSubmittedWorkDone().then(
      () => clock.completed(performance.now() - start),
      error => { cancelAnimationFrame(raf); console.error(error) }
    ).finally(() => pending--)
  }
  raf = requestAnimationFrame(frame)
  return {
    invalidate() { changed = true },
    reset() { pacer = createFramePacer({initialWidth: pacer.width}); changed = true },
    stop() { cancelAnimationFrame(raf) }
  }
}
```

Pass the RAF timestamp in milliseconds every tick. `busy` reports a full queue, even during an input burst. `force` lets input draw early when the queue is free. `completed` takes elapsed wall time from before submission until the queue finishes. That includes waiting behind earlier frames. No timestamp-query feature is required. With Three, size the renderer in physical pixels and use the queue on the same device as the renderer.

The controller normally checks submission intervals every 650 ms, after at least three intervals. Missing a target on a slower display only costs detail when the queue also shows pressure. Three successive completions over 1.5 frame budgets can also flag pressure when the browser throttles RAF before another submission. If two consecutive submissions each wait more than 1.5 frame budgets on a full queue, it reduces width early. The estimate assumes draw cost scales with pixel count. Fixed costs can still keep playback below target at the minimum width. The first increase needs two windows of spare capacity. With completion time under half the budget, further increases can follow every window.

Reset on a long pause, scene change or visibility transition. Capture the controller per submission as above so older completions cannot change the new one. Draw still frames at the desired final resolution outside the pacing loop.

### Checking the response to congestion

Run `node --test tests/realtime.test.js` after building. The tests simulate a 60 Hz loop targeting 60 fps with two draws in flight, serialized execution and a cost proportional to pixel count. Starting at 640 px with an 80 ms draw, the first of six consecutive frames completing within two frame budgets of submission finished at **272 ms**, down from 2,694 ms with the previous window-only controller. When draw cost at 640 px jumped from 7 to 96 ms after 1.8 seconds, the same measure fell from 2,939 to **410 ms** after the jump. These are simulated queue response times. Measure the actual scene and device before choosing a target.
