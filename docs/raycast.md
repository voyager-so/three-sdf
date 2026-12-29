# Pick a point on an implicit surface

Use `three-sdf/raycast` to aim a tool at a solid. Compile once per solid and device. Each ray walks the generated field in a WebGPU compute pass, including any edits already made, then asynchronously returns the first hit or `null`.

```js
import { box, editable } from 'three-sdf'
import { createRaycaster } from 'three-sdf/raycast'

const stock = editable(box(2, 2, 2))
const cast = await createRaycaster(device, stock.solid, { radius: 2 })
const hit = await cast([0, 0, 5], [0, 0, -1])
if (hit) stock.carve(hit.point, .25)
const after = await cast([0, 0, 5], [0, 0, -1])
console.log(hit?.distance, after?.distance) // approximately 4 and 4.25
cast.dispose()
```

- Use the same `radius` and `steps` as the [Three adapter](three.md). Radius is the positive half extent of an origin-centered local cube. Enclose all animation and edits with a margin. Steps default to 96 and can range from 1 to 1024.
- Supply origin and direction in the solid's local coordinate system. Start outside the surface. The direction is normalized internally. For Three meshes, [create a world-space picker](three.md#pick-a-transformed-mesh) to share mesh inputs and transforms. For manual conversion, use `raycaster.setFromCamera(ndc, camera)`, then `raycaster.ray.clone().applyMatrix4(mesh.matrixWorld.clone().invert())` to obtain a local ray. Ensure world matrices are current. Pass the resulting origin and direction as arrays.
- For animation, use `await cast(origin, direction, { time: seconds, values: [slider] })`. Omitted values and time default to zero. Pass up to four final input values, after any scene update. The query does not invoke scene callbacks.
- Hits include the local `point`, local `distance` from the supplied origin, approximate local `normal` and compiled `material` palette index. Six nearby field samples estimate the normal by central differences. It can be zero at a singularity. Palette indices may change after recompilation. For nonuniform transforms, convert the point with the mesh's world matrix and recompute distance in world space.
- A ray can miss because it leaves the cube or exhausts the step budget. Use a tight bound for better precision. Extremely distant origins are rejected when even the double-precision slab entry loses the local hit tolerance. Move the origin closer along the same ray in that case. The hit tolerance is 0.00015 times the radius. The query evaluates only the supplied field. It has no visibility into other objects, raster depth, transparency or the camera's clipping planes.
- Each call that reaches the cube requires a GPU readback. For continuous dragging, coalesce requests and ignore stale responses after a camera or scene change. Concurrent submissions keep separate readbacks. Each caster owns independent geometry buffers, updated on demand. Dispose it when switching solids. Pending queries can still finish after disposal. The caller owns the device.

## Query a row of points

Send up to 1,024 local rays through the same state with `cast.batch(rays, state?)`. For example, to trace a brush stroke across the front of the stock, insert this before `cast.dispose()` above.

```js
const rays = Array.from({length: 32}, (_, i) => ({
  origin: [i / 16 - 1, 0, 5],
  direction: [0, 0, -1]
}))
const hits = await cast.batch(rays, {time: 0, values: []})
for (const hit of hits) {
  if (hit) stock.carve(hit.point, .04)
}
```

The returned array preserves input order, including `null` for misses. Every ray sees the same edits at submission. In the example all picks finish before the first cut. Use separate calls when one cut should change the next pick.

The host removes rays that miss the local cube. The remaining rays share one compute dispatch and one readback. An empty batch returns `[]`. If every ray misses the cube, the call skips GPU work. Invalid coordinates, zero directions or too many rays reject the entire batch before submission.

## Verify and measure

After building and installing the optional native WebGPU dependency, run these checks.

```sh
node tools/native/raycast-check.js
node tools/native/raycast-bench.js 64 7
```

The regression check covers distances, normals, moving controls, static and editable storage, bore walls, overlapping calls and disposal. The benchmark compares sequential scalar calls, concurrent scalar calls and a single batch against a drilled sphere. It checks the signed distance at every hit and compares results across all three modes. The arguments are rays per trial and measured trials. Times include transfers and readback, with pipeline setup and warmup excluded.
