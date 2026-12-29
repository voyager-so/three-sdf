# Light, optics and sculpted surfaces

Start with [Vesper](../examples/vesper.js), [Chroma](../examples/chroma.js) or [Solar bloom](../examples/bloom.js). Each object is ordinary JavaScript with a generated field. The following minimal scene runs in the standalone renderer.

```js
import { defineScene, ellipsoid, spin, wave } from 'three-sdf'

const solid = ellipsoid(.8,1.12,.78)
  .displace(.055, 3, wave(0,1,6))
  .rotateY(spin(6))
  .material('#7cd9ff', {
    transmission:.95, ior:1.46, dispersion:.041, roughness:.13
  })

export default defineScene({
  title:'Opal', solid, duration:6, radius:1.4,
  environment:{
    sky:'#112033', horizon:'#ff6372', ground:'#100c22',
    sun:{direction:[.19,.11,-1],radius:.085,color:[8,3,.8]},
    stars:.6, studio:.6, falloff:15, mountains:.09,
    mirror:{height:-1.17,reflectance:.55,ripple:.02}
  },
  lens:{bloom:.35,threshold:.8,fringe:.001,vignette:.32},
  camera:()=>({eye:[0,.25,5],target:[0,0,0],fov:35})
})
```

## Surface finish

`.material(color, options)` also accepts the original positional form `.material(color, metallic, roughness, emission)`. Color can be a six-digit sRGB hex string or a linear RGB triple. Metallic and roughness range from 0 to 1. Emission is nonnegative. Bright linear colors can exceed 1.

- `iridescence` mixes a three-wavelength interference approximation into the reflected color. Set `film` in nanometers, default 540. A starting value of 680 with metallic .8 and roughness .2 gives a pronounced shift as the camera orbits.
- `scatter` estimates backlighting by sampling the field along the key-light direction. It works well on thin petals. It is a local approximation of subsurface scattering.
- `transmission` blends in a trace through the solid. `ior` sets the index of refraction, default 1.48. `dispersion` sets an artistic RGB direction offset around the exiting ray. The three strengths and dispersion each range from 0 to 1.

Use closed, separated shapes for glass. The trace finds the next exit of the combined field, permits a second internal segment for total internal reflection and approximates absorption from distance traveled. It samples the distant environment on exit. Intervening objects, nested media, focused caustics and independently traced spectral paths are outside this model. When the trace cannot resolve an interior and an outward-facing exit within its budget, it samples the environment along the last known direction without dispersion. Thin shells and overlaps can still give discontinuities. Scene geometry is reflected by the horizontal mirror. Material reflections sample the environment.

Run `node tools/native/glass-check.js` after [building with the native driver](bench.md#node-cross-check) to check refraction, absorption and fallback directions at both quality levels.

## Sky and optics

- `environment` sets the sky, horizon, optional ground, sun and procedural lights. Increase `falloff` to narrow the horizon. The sun uses a normalized direction and a radius in radians. Set `studio:0` to remove synthetic reflection cards. The independent `lighting.key` direction controls diffuse shading. Align it with the sun for a consistent key.
- `stars` controls point intensity. `nebula` adds layered noise with a color tint. `mountains` controls distant ridge height. These are infinitely distant sky features. `fog` controls exponential distance haze.
- `mirror` reflects rays at a Y height, including the first geometry hit above the plane. Keep the camera above it. `reflectance` is in [0,1]. Optional `ripple` perturbs the reflection direction on a six-second cycle. The plane is analytic and separate from the scene bound.
- `lens` opts into linear RGBA16F intermediates, four reduced-resolution bloom levels and one display transform. `threshold` selects bright pixels. `bloom` controls the glow, `fringe` offsets red and blue samples near the edge, `vignette` darkens corners and `grain` sets dither amplitude. Omit the lens for a single pass. Lens buffers are reused until the size changes. Call `draw.dispose()` when retiring a compiled scene, or `renderer.dispose()` for all its resources.
- The standalone renderer owns these optical effects. The [Three adapter](three.md) uses the host environment, lights and materials. It carries base color, metalness, roughness and emission into Three. Use `mesh.hitPositionNode` to drive your own node shading on the implicit surface.

## Geometry and cost

- `ellipsoid(rx,ry,rz)` takes positive radii. Its zero surface is exact. The distance estimate changes by at most one unit per unit of travel, so thin tips stay safe to march through offsets and morphs. A second bound around the two broad axes speeds up rays that travel nearly parallel to a thin disk. On elongated shapes an offset can vary in thickness because distances are conservative.
- `.displace(amplitude,frequency,phase)` adds smooth 3D noise with a conservative step correction. Large amplitude times frequency requires more steps.
- `sweepRing(motif,radius,{copies,sectionRadius,turns,phase})` wraps a motif around Y. Local Z follows the circumference. Translate the motif in XY before sweeping to create strands. Fit it inside `sectionRadius` and keep the Z extent within half a sector. Fractional turns require matching cross-section symmetry. For example, Chroma uses three fins and 4/3 turns.
- `.bounded(radius, margin)` skips a subtree when far from its local origin. The radius must enclose the subtree through its full animation and parameter range. Allow a margin for hit tolerance and normal sampling. For best performance, bound the result of rounding, shelling, displacement or blending, as in `shape.round(.2).bounded(1)`. These operations can turn an approximate distance into a false surface, so they bypass inner bounds when they need the full field. Hard unions retain the shortcut.
- [Profiles, tubes and sphere clouds](shapes.md) cover extrusion, revolution, spline approximation, GPU tables and automatic bounding volume hierarchies. Try [frame measurements](bench.md) before adding detail.

## Progressive rendering and physical shading

[Crystal Forest](../examples/crystal.js) combines optional GGX direct lighting, a finite aperture and one diffuse bounce. For a scene with an existing solid and camera, the following adds a manual refinement loop.

```js
const program = await renderer.compile({
  ...scene,
  lens: {bloom:.24, grain:0},
  physical: {angularRadius:.04, aperture:.018, indirect:.35}
})
for (let i=0; i<16; i++) {
  const samples = program(2, {accumulate:true})
  await renderer.device.queue.onSubmittedWorkDone()
  console.log(samples)
}
program.dispose()
```

A regular draw returns 1. Consecutive accumulating draws return the history length. Keep a lens enabled to average in linear HDR before applying bloom and tone mapping. Each compiled scene owns its history. The first regular draw, a different camera, time, resolution, control, quality or geometry version invalidates that history. Stop after a modest sample count such as 16–64 because the history uses half floats. For interactive use, submit one sample per animation frame with a bounded number of frames in flight.

Setting `physical:{}` selects a GGX microfacet distribution with correlated Smith masking and the procedural environment. During accumulation the renderer jitters pixel positions, samples a disk around the key direction (`angularRadius` in radians), and samples the aperture (radius in world units). Focus follows the camera target. An optional `indirect` value in [0,1] adds one cosine-weighted secondary ray, with a 24-step limit and approximate unshadowed lighting and emission at its first hit. It estimates local color transfer. It omits multiple bounces and caustics. Regular draws skip these additional rays.

## Motion blur

Use the compiled program's `shutter` method to expose a moving scene to one image. This works in the browser and with application-owned targets. A 90° shutter spans one quarter of a frame.

```js
const draw = await renderer.compile(scene) // scene.lens must be enabled
const time = 0.75
const half = 90 / (720 * 24)
draw.shutter(time - half, time + half, 8, {quality:1})
await renderer.device.queue.onSubmittedWorkDone()
```

`draw.shutter(open, close, count, view?)` takes an ordered interval in seconds and 2–64 samples. The API uses the times supplied. Keep the interval inside the shot to avoid sampling across a camera cut. The renderer evaluates the camera and update callback at each equal subinterval's midpoint in chronological order. The last callback's side effects remain visible. For repeatable results, derive animation from time and let the renderer own the canvas size during the call.

Each sample runs the scene shader with a different subpixel offset. The samples share a linear HDR buffer even when a callback changes geometry. The last one resolves the lens and presents the image. The call queues all samples, returns their count, and leaves no history for the next draw. Omit `accumulate`. A zero-width interval is useful for static snapshots. Optional timestamp writes bracket the first shading pass and final lens pass. Samples cost roughly one scene draw apiece. Start with single draws for interaction and reserve a multi-sample exposure for an intentional capture.

## Native clip capture

Build with `npm run build` and install the optional Node WebGPU binding with `npm install --prefix tools/native`. The recorder takes a standalone scene name from `examples/`, width, frames per second and an optional frame count. This command writes frames 48 through 71 of Chroma at 24 fps, starting at exactly two seconds.

```sh
set -o pipefail
node tools/native/render.js chroma 768 24 24 --start-frame 48 --samples 8 |
  ffmpeg -f rawvideo -pixel_format rgba -video_size 768x480 -framerate 24 -i - \
    -c:v libx264 -pix_fmt yuv420p -crf 15 -movflags +faststart chroma-clip.mp4
```

- The width must be a positive multiple of 64 for aligned readback. The height is five eighths of the width. Standard output is raw RGBA8. Settings and progress go to standard error.
- `--start-frame` is zero-based and defaults to 0. Omit the count to record the remaining frames. The loop contains `round(duration × fps)` frames. A clip uses the original frame indices divided by fps, so recording it separately keeps the same animation times.
- `--samples 1` preserves the ordinary single draw. Values from 2 through 64 require a scene with a lens. By default, each frame holds time fixed while the renderer averages subpixel samples in linear HDR.
- Add `--shutter 90` for a quarter-frame exposure. Angles range from 0 to 360 degrees. A positive angle requires at least two samples. The CLI centers the interval on the frame time, clips it to the duration and resolves one image. A resumed capture uses the same intervals.
- Fixed-time accumulation waits after every four samples. A shutter exposure queues its samples together. Both modes read back the resolved image before starting the next frame. Check `node tools/native/render-check.js` for a short byte-for-byte comparison on one adapter. Different devices or drivers can produce different pixels.

## Participating media

`volume: {density:.05, color:'#6c87bf', anisotropy:.45, noise:.38, scale:.7, wind:[.04,0,0], shadows:.6, height:0, falloff:.4}` enables single scattering. Density is extinction per world unit. The optional RGB `light` multiplier follows the key direction. Positive anisotropy favors forward scattering. Its magnitude must be below 1. Density decays exponentially above the reference height when falloff is positive. Noise and shadows are strengths in [0,1].

Uniform unshadowed fog has a closed form. Heterogeneous fog uses six steps in fast mode and sixteen in full quality. Volumetric shadows march up to six extra steps per sample in full quality. Mist is integrated to the surface, or over one scene radius for open sky. A mirror adds the camera-to-plane segment. `environment.fog` separately blends surface color into the sky with distance. Combining both effects increases haze.
