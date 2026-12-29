# Profiles, tubes and clouds

Import these constructors from three-sdf. Each returns an immutable solid that supports the usual transforms, material assignment and Boolean operations. Use `defineScene({solid, ...})` so the renderer packs the geometry into a read-only WebGPU storage buffer. The player and native renderer share this path.

## Split a solid along a plane

`halfSpace(normal, offset = 0)` defines the side where the dot product of a point with the **unit** normal is at most the offset. The library normalizes the supplied direction once. A positive offset moves the face along that normal by the specified number of scene units. Use a number, time track or live input.

```js
import { box, halfSpace, input } from './dist/index.js'

const body = box(2, 5, 2)
const blade = halfSpace([.4, 1, .15], input(0)).material('#ff7b24')
const foot = body.intersect(blade)
const crown = body.subtract(blade)
const gap = body.subtract(blade.shell(.04))
```

The two pieces share a plane. Render them in separate local frames to move the crown independently. To open a slot, subtract the thin shell as in `gap`. Intersecting that shell with a second moving half-space lets a beam cut progressively. A half-space alone extends to infinity. Bound the final result before proxy rendering, marching or extraction.

## Draw a profile

```js
import { extrude, revolve, tube, sphereCloud } from './dist/index.js'

const arrow = extrude([
  [-1,-.14], [.25,-.14], [.25,-.5], [1,0], [.25,.5], [.25,.14], [-1,.14]
], .18).round(.025)

const vase = revolve([
  [0,0], [.5,0], [.7,.9], [.25,1.3], [.25,1.75],
  [.19,1.75], [.19,1.25], [.62,.87], [.43,.07], [0,.07]
]).material('#e38042', .54)
```

- `extrude(points, height)` takes XY pairs and a full depth centered on Z.
- `revolve(points)` takes nonnegative radius and signed Y pairs. Edges that lie entirely on the axis close the profile without adding a spurious surface at radius zero.
- A contour can be concave or convex. The endpoints join automatically. The inside uses the even–odd rule. One contour per solid is supported, so use subtraction to add holes. Edges require nonzero length after float32 conversion. Sampling cost grows linearly with edge count.

## Route a cable

```js
const route = tube([
  [-1,0,0], [-.4,.8,.2], [.5,.4,-.3], [1,-.5,0]
], .06, {segments: 8}).material('#306aee', .2)
```

`tube(points, radius, {segments, closed})` interpolates fixed 3D knots with uniform Catmull–Rom splines. The default is six capsule segments per span. Use one for a polyline, increase it for tighter curvature, or set `closed: true` to join the endpoints. Radius is constant. The distance is evaluated against the capsule chain, so a low segment count can leave visible kinks. The sampler duplicates endpoint knots for open curves.

## Draw thousands of spheres

```js
const samples = Array.from({length:4096}, (_, i) => {
  const y = 2*(i+.5)/4096-1
  const angle = i*2.3999632297
  const r = Math.sqrt(1-y*y)
  return [r*Math.sin(angle), y, r*Math.cos(angle), .017]
})
const beads = sphereCloud(samples).material('#1588cf', .4)
```

`sphereCloud(samples)` accepts static `[x, y, z, radius]` records. It evaluates a hard union with one material. Transform the entire group to animate it. Editing individual points requires rebuilding the solid and recompiling the scene. This API can display a particle snapshot. It does not simulate particles.

## Draw independent streaks

```js
import { capsuleCloud } from './dist/index.js'

const sparks = capsuleCloud([
  [-.7, .1, 0, -.2, .36, .1, .024],
  [ .1, .4, 0,  .8, .53, .2, .017],
  [ .3, .1, 0,  .3, .10,  0, .042]
]).material('#ffad46', {emission: 2})
```

`capsuleCloud(samples)` takes a nonempty list of `[ax, ay, az, bx, by, bz, radius]` records. Each segment joins two cap centers and has its own positive radius. The last record above has coincident endpoints, so it makes a sphere. Separate records have no connecting edges. The solid copies the samples at construction, shares one material and can move as a group. For a motion trail, supply the previous and current positions of each particle as its two endpoints.

## Storage and acceleration

Both cloud types and tube segments use a spatial hierarchy when there are more than six leaves. The compiler splits the longest axis at each median and stores a preorder array. Each query descends toward a nearby leaf to seed an upper distance bound, then uses per-node escape indices to skip boxes that cannot improve that bound. The shader needs no traversal stack. Large or overlapping boxes can reduce the benefit. `{accelerate:false}` retains the exhaustive scan for either cloud type. The material and rendering path remain identical.

For static clouds and tubes, `{indexRadius:8}` requests an extra index inside the local cube from −8 to 8 on each axis. An octree lists candidate leaves per cell. The shader evaluates their original distances. Queries outside the cube still use the hierarchy. Choose a positive half-width that covers the endpoints and radii. The compiler can skip the index for small clouds, extreme scales or when the build exceeds its work or memory budget. Indexing trades construction time and storage for fewer distance tests. Pelagic uses about 12 MiB of geometry with four indexes.

For standalone `.shader()` users without a storage buffer, the fallback emits inline constants up to 1,024 vec4 records per table including BVH nodes. Use `defineScene` for large sets. The device's storage binding limit still applies. A leaf uses 16 bytes per sphere or 32 bytes per capsule. Each internal node uses 32 bytes.

## Combine separate groups

```js
import { groupedUnion } from './dist/index.js'

const pair = groupedUnion(
  beads.translate(-1.5, 0, 0),
  beads.translate(1.5, 0, 0).material('#e38042')
)
```

`groupedUnion(...solids)` has the same signed-distance minimum and material order as `union`. A later item wins a tie. The first item always runs. For later clouds or tubes with a hierarchy, a sample outside the root box can skip the whole tree when the gap exceeds the distance already found. Samples inside the box still run the full query. The box never supplies a replacement distance.

For `a.union(b,k)` with a positive or animated smoothing radius, the compiler automatically tests the root of an eligible cloud or tube on the right. The gap must exceed the current distance **plus the full positive smoothing radius** to skip the lookup. This preserves the blend and the winning material.

The test uses existing geometry storage and works through translation, rotation, repeat, radial copies and paint. Other children, including scaled, displaced, blended, and morphed groups, keep their ordinary evaluation. Use this for a few spatially separated, expensive groups. Overlapping groups can make the extra branches a net cost. Each group still adds shader code and may increase compile time. Prefer a single cloud when all the spheres share a material and transform.

For other shapes, provide a lower bound with `part.guardedBy(lower)`. For example, a sphere of radius 1.2 encloses both capsules and bounds their signed distances.

```js
const trim = union(
  capsule([-.9,0,0],[.9,0,0],.05),
  capsule([0,-.9,0],[0,.9,0],.05)
)
const assembly = groupedUnion(body, trim.guardedBy(sphere(1.2)))
```

The lower field must be at or below the part’s field everywhere, including inside, at every pose and after any distance scaling. Allow for rounding, smoothing and any proxies returned by `.bounded()`. Enclosing the visible surface alone can be insufficient. The test runs inside each union even during a morph. A wrong bound can remove geometry. See [the vehicle](../examples/vehicle.js) for examples.

## Reproduce the comparison

```sh
npm ci
npm run build
npm install --prefix tools/native
node tools/native/shapes-check.js
node tools/native/cloud-bench.js 1024 128 9
node tools/native/cloud-bench.js 4096 128 7
node tools/native/group-check.js
node tools/native/cloud-bench.js 512 128 11 grouped
```

The three arguments are sphere count, width divisible by 64 and measured frames. The program draws a Fibonacci shell with a moving camera using the fast rendering path. After three warm-ups per variant, it alternates the order, waits for each render to complete, then reads back every pixel outside the timing window. It fails if any RGBA8 value differs. The shape check compares the storage and inline paths in a mixed scene. It also checks the accelerated and exhaustive capsule distances at 15,625 grid points.

The `grouped` variant compares ordinary and grouped hard unions of three separately painted and translated shells, with the given sphere count per shell. Both use the same underlying BVH. The group check compares signed distances and material IDs over 16,384 WebGPU samples, including coincident surfaces and overlapping interiors.

One development run used Node WebGPU and Mesa 25.0.7 llvmpipe **software rendering** at 128 × 80. These are median submit-to-queue-completion times. They exclude pipeline compilation, geometry construction, presentation and readback.

| Spheres | Matching frames | Scan | BVH | Ratio |
| ---: | ---: | ---: | ---: | ---: |
| 1,024 | 9/9 | 327.91 ms | 89.60 ms | 3.66× |
| 4,096 | 7/7 | 1,225.39 ms | 106.63 ms | 11.49× |

In a separate run on the same software adapter with two rendering threads and three 512-sphere shells, ordinary union took 276.41 ms and grouped union took 175.62 ms (1.57×). All 11 frames matched. Cold shader compilation took over a minute on this system.

The samples are small and specific to uniformly distributed shells. Host contention, scene geometry, GPU architecture and cache behavior can change the results. Re-run on the target device before making performance claims.
