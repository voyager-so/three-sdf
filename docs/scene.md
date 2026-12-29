# Authoring a scene

Start with [First cut](../examples/starter.js). Every scene exports the result of `defineScene({solid, title, duration, radius, camera, ...})`. Build once and call the returned draw function every frame. You can import the same scene into [Three.js](three.md) with `createSDFMesh(scene)` or use `scene.solid` in another composition. For the gallery, add a link to [index.html](../index.html) with the example filename stem as its hash, then rebuild.

Use TypeScript 6.0+ with the DOM library. For 5.9, run `npm install -D @webgpu/types@0.1.67` and include `"@webgpu/types"` in `compilerOptions.types`. Use `SceneOptions` for the input to `defineScene` and `DefinedScene` for its result, which retains `solid`. Keep `shader`, `shapeData` and `tables` out of the input. The renderer also accepts a custom `Scene` with a WGSL shader.

When a route changes, abort an in-progress standalone compile with `const job = new AbortController()`, `renderer.compile(scene, {signal: job.signal})` and `job.abort()`. three-sdf checks the signal before compiling and between shader validation, pipeline creation and resource setup. WebGPU finishes any work already submitted. Once compilation succeeds, the draw belongs to you until you call `draw.dispose()` or dispose its renderer.

## Geometry

All operations return new solids. To put an orbit of 48 bore holes around a shaft, define one off-center cylinder and call `.radial(48)` on it. To turn the whole piece around the origin, rotate after moving. Reverse the order to spin a part around its own center.

```js
import { cylinder, input, spin } from 'three-sdf'

const brass = cylinder(1.4, .38, .05).material('#f6b641', .85, .22)
const bore = cylinder(.046, .8).material('#392336', .4)
const rotor = brass
  .subtract(bore.scale(input(0)).translate(1.12, 0, 0).radial(48), .012)
  .subtract(cylinder(.38, .8), .015)
  .rotateY(spin(8))
```

Use 1 as the initial control value for this example. Set bounds around .65 and 1.35. The hole centers stay put as the diameters change.

| API | Meaning |
| --- | --- |
| `sphere(r)`, `box(x,y,z,corner=0)` | Full box dimensions |
| `cylinder(r,height,bevel=0)`, `cone(r,height)` | Y-axis solids with full height. The cone uses a conservative bound near its tip and base rim. |
| `torus(major,minor)`, `capsule(a,b,r)` | Y-axis ring with centerline and tube radii, or tube between two cap centers |
| `prism(sides,r,height,bevel=0)` | Z extrusion. Use an apothem or two apothems to stretch the polygon. |
| `union(...parts)`, `a.union(b,k)`, `a.subtract(b,k)`, `a.intersect(b,k)` | The optional smoothing radius `k` accepts a nonnegative number or an animated parameter. It defaults to zero. Live values at or below zero give a hard edge. Material boundaries remain distinct. Cuts expose the cutter's paint. |
| `.translate(x,y,z)`, `.rotateX(a)`, `.rotateY(a)`, `.rotateZ(a)`, `.scale(s)` | Radians, positive uniform scale. These accept animated values. |
| `.round(amount)`, `.shell(thickness)` | Offset the zero surface, or wrap it in a layer of the given total thickness |
| `.infill(pattern,wall)` | Keep the exterior, form a wall inward and fill the core with another solid. See [Pattern tools](patterns.md#infill). |
| `.twistY(rate,bound)` | Radians per unit of height. Bound the furthest local distance from Y, including all animation. |
| `.ripple(axis,amplitude,frequency,phase=0)` | Sinusoidal displacement along one axis, with a three-component wave vector |
| `.radial(count,axis='y')`, `.repeat(count,spacing,axis='x')` | Fold into one sector or centered cell. Keep each motif symmetric about its cell centerline and inside that sector or cell to avoid clipping and seams. For Y and Z the radial origin points down +X, for X it points down +Y. |
| `logRepeat(motifs,options)` | Nest motifs in scaled annuli. See [Zoom](../examples/zoom.js) and the [bounds contract](../src/radial.ts). |

Use explicit unions for overlapping copies. A repeat evaluates only the nearest cell, so a motif crossing its boundary can be clipped.

Strong twists and ripples shrink the distance used for both marching and hit testing. The divisors are `1 + abs(rate) * bound` and `1 + abs(amplitude) * length(frequency)`. A ray can run out of steps or report a hit far from the surface, even at the box entry. More steps can help exhaustion. They cannot correct early hits because the tolerance is in field units. Reduce the deformation or use a tighter valid radial bound.

For recursive shapes, apply a large offset or blend to the motif **before** calling `logRepeat`, then check the padded bounds again. A plain repeat evaluates one radial band. Moving its surface with an outer offset, smoothing, morph or infill also checks both neighbors. This avoids seams in small edits. The field still uses a conservative bound beyond those neighbors. A change comparable to the local band width can fill gaps, particularly near the axis where the bands shrink to zero.

## Cut with planes

`halfSpace(normal, offset=0)` represents the side where `dot(unitNormal, p) < offset`. The offset is a signed distance in local units and can be an animated parameter. For example, `box(2,2,2).intersect(halfSpace([0,2,0], .3))` keeps the part below Y = .3. Use `subtract` to keep the other side. Clip a bounded shape because a half space extends indefinitely.

For independent control over direction and distance, create one `movablePlane` per cut. A pair of planes can expose a wedge of the same part.

```js
import {box, movablePlane} from 'three-sdf'

const top = movablePlane([0, 1, 0], .4)
const side = movablePlane([1, 0, 0], -.7)
const solid = box(2, 2, 2, .1)
  .intersect(top.solid.material('#fec460'))
  .subtract(side.solid.material('#03879a'))

// Call from a pointer handler or scene update after compiling the solid.
top.set([0, 3, 4], .25)
side.set([1, 0, 1], -.5)
```

Both `movablePlane(normal, offset=0)` and `set(normal, offset=0)` normalize the supplied direction. Use a finite nonzero vector and a numeric offset. An invalid update leaves the old plane intact. Reusing the same handle shares its position across cuts. Each handle uses one 16-byte storage row and leaves all four `input` slots available. Repeating the same float32 values skips the upload. Use `defineScene` or the Three adapter to render, since `.shader()` alone cannot bind storage. Subsequent draws, [ray queries](raycast.md) and [grid samples](extract.md) see the new plane.

## Animation, lighting and input

- `spin(period,phase=0)` turns once per period. `wave(low,high,period,phase=0)` goes out and back. Periods are seconds and phases are radians. `keyframes([[time,value],...])` eases between increasing times and holds its endpoint values. Loop by wrapping the draw time. Use `add(a,b)` and `mul(a,b)` to combine signals.
- `input(i)` reads one of four numeric uniforms, indexed from zero. `controls: [{label:'Bore scale',min:.65,max:1.35,value:1}]` sets defaults and slider ranges. Pass `draw(seconds,{values:[1.15]})` to override a value. Pass at most four finite float32 values. The standalone renderer clamps labeled inputs and defaults unconfigured slots to zero. A changed graph, such as a different tooth count, requires compilation.
- `.material(color,metallic=0,roughness=.32,emission=0)` accepts six-digit sRGB hex or linear RGB triples. Use metallic and roughness in [0,1] and nonnegative emission. The outermost material paints a whole subtree. `.bands(colors,period,axis='y',warp=0)` paints strata in field coordinates, evaluated only at hits.
- `lighting: {key:[-.63,.84,.52], exposure:1, shadows:.84}` tunes the world-space key direction, exposure multiplier and local shadow strength. `background` is a linear RGB triple. Compilation snapshots the radius, background and lighting. The fast path (`quality:0`) uses one occlusion sample and skips soft shadows. The default (`quality:1`) adds another sample and a short shadow ray.
- `camera(t)` receives seconds and returns `{eye,target,fov}` with Y up and vertical field of view in degrees. Keep the eye outside the geometry. `radius` bounds the entire animation and input range with a sphere at the origin. Too small a bound clips the result. `duration` is the loop period.
- `createRenderer(canvas[, device])` configures a WebGPU canvas. `await renderer.compile(scene)` returns a draw function. Call `renderer.dispose()` on teardown. A supplied device remains yours. Use `createSurface(device,format,size,getTextureView)` for offscreen rendering.
- If either surface dimension is zero, draw and shutter return `0`, skip updates and GPU submission, and reset accumulation. The first valid draw starts at one sample.
- After `device.lost` resolves, drawing throws and compilation rejects. Dispose the renderer, acquire a new device and create a new renderer. Compile the scene again.
- A renderer shares frame data across its compiled draws. Finish each draw or shutter call before starting another on the same renderer. To render from inside a callback, use a separate surface. Both surfaces can share one device.
- When remounting with the same three-sdf module on a canvas, the latest request wins. A pending older request rejects with `Renderer superseded`. Once a new renderer is configured, stop drawing with the previous one and dispose it to release its resources. Late or repeated disposal leaves the replacement configured. Keep a shared device alive until all consumers finish. Do not lend a device owned by a renderer you are about to dispose.

## Custom field

For an analytic shape outside the builder, pass an ordinary scene with a `shader` string directly to `compile`. Supply a conservative signed distance (positive outside) and material ID from `map`. Return linear RGB and metalness from `pigment`. The optional `finish` function returns roughness and emission.

```wgsl
fn map(p:vec3f,t:f32)->vec2f {
  return vec2f(sdTorus(p,1.,.2),0.);
}
fn pigment(p:vec3f,id:f32,t:f32)->vec4f {
  return vec4f(.93,.36,.045,.84);
}
fn finish(p:vec3f,id:f32,t:f32)->vec2f {
  return vec2f(.22,0.);
}
```

[WGSL primitives](../src/fields.ts) take half extents. The renderer evaluates the field repeatedly per ray and again for normals and occlusion. Keep `map`, `pigment` and `finish` independent of evaluation order. Account for stretching when warping coordinates. Use `shaderSource(field)` for compiler line numbers. Custom WGSL is trusted code.

## Morphing between solids

`morph(a, b, amount)` blends the signed fields at a common position. The amount accepts a constant, keyframes or any live parameter and is clamped to [0,1]. Use `morph(car,bike,input(0)).material('#82dcef',.83,.17)` for one shared finish. Without an override, the nearest endpoint in time supplies the material, switching at 0.5. At the endpoints only the active shape is evaluated. Constant endpoints discard the unused shape at compilation.

For a fluid transition between multi-material solids, pass a shared midpoint color and optional finish properties as the fourth argument.

```js
const enamel = {color:'#13a8c8', metallic:.86, roughness:.16}
const shell = morph(coupe, bike, input(0), enamel)
```

Each endpoint’s palette eases through the same finish at 0.5. Both renderers mix linear RGB, metalness, roughness and emission at the surface. The standalone renderer also mixes optical parameters. While both endpoints are active, the field evaluates past their local `.bounded()` proxies to preserve distance and material ownership. This preserves the shape calculations and needs no correspondence between individual parts. A ray pick still reports the active endpoint’s palette index. Applying `.material()` around the morph overrides the transition.

When a part shrinks, scale its blend radius too. For example, `body.union(fin.scale(size), mul(.08, size))` keeps the seam proportional to the fin. A fixed radius can leave a bulge even when the fin is tiny.

Align key features before blending. Disjoint shapes can shrink away in the middle. A field blend changes the surface without establishing vertex correspondence or preserving volume. Keep moving parts such as wheels in a separate animated union if they need to remain circular throughout.
