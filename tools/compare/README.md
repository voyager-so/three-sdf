# Compare two browser builds

Generate a single offline page on a machine with two trusted, built checkouts. This runs the same standalone example from each directory. Keep the scene the same to isolate renderer changes. Run the commands from the checkout containing the builder.

```sh
(cd ../iso-base && npm ci && npm run build)
npm ci && npm run build
node tools/compare/build.js ../iso-base . roadster
```

Open `dist/three-sdf-comparison.html` in a WebGPU browser. It includes both implementations and the scene. Review the embedded source and revision labels before sharing a comparison. It makes no network requests. The builder uses local revision names for identification. Set `LABEL_A` and `LABEL_B` to override them, for example when comparing uncommitted prototypes. Rebuild after edits. The labels alone cannot prove which generated modules were on disk.

At startup the page measures each renderer from construction through queue completion of its first full-quality frame at time zero and 192 × 120, before constructing the other renderer. This excludes module loading, adapter and device creation, texture setup, presentation and readback. A driver can reuse cached work. Save the report, click **Reload in reverse order**, and repeat the sweep. Reloading does not flush driver caches. Compare both orders and discard first-frame timings if the tab was hidden during startup.

`startup.order` is `AB` or `BA`. Both `startup.totalMs` and the narrower `compileMs` always list A then B. The first figure includes the second. `startup.visible` records whether the tab stayed visible during these two measurements. Changes to the sweep settings leave the initial measurements intact.

Use the slider to check a specific pose, then choose a resolution, quality and sample count. Keep the page visible. A run alternates the draw order, using the camera, time and duration from A for both builds. The camera is evaluated once per pose outside the timed draws. The comparison warms each renderer three times and measures queue latency for corresponding views, including shading and lens passes. It copies frames to the screen and reads the pixels back after timing. The graph shows milliseconds for each pair. The paired median excludes any pair with a zero or invalid timing on either side. For an even number of valid pairs, the reported ratio uses the geometric mean of the central two values. This makes the ratio reciprocal when you swap the labels. For example, alternating ratios of 0.5 and 2 give 1. Earlier builds used the lower middle value and would report 0.5. A ratio below 1 means lower paired queue latency for B. The individual timing percentiles still use nearest rank. A run with six pairs is a smoke test. Repeat longer runs before making a speed claim.

Save the report to inspect the raw A and B arrays in milliseconds, shader setup including pipeline creation, positive timestamp differences when available, valid ratio count, number of changed bytes and time of the first differing frame. Setup is sequential and can benefit from caches. Pixels are compared after post-processing at eight bits per channel. Timing the queue excludes presentation. A fallback adapter measures software rendering. Use [cadence](../../docs/bench.md) to test foreground submission intervals and the [native comparison](../../docs/compare.md) to repeat a test without a browser.

After building a pair with matching output, run `node tools/compare/test.js` to verify pixel parity, JSON download, mobile width cancellation and device loss. Set `CHROME` to a local executable and `SOFTWARE=1` to opt into SwiftShader.
