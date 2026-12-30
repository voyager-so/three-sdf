# SDFs and triangles

Triangles are faster to draw when nothing changes. A signed distance field pays more per pixel and nothing to rebuild, so it pulls ahead when a detailed or blended shape changes every frame.

We timed both in the same Three.js r188 scene at 1920 × 1080, from moving the cutter to the GPU finishing the frame. The triangle side uses [three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg) 0.0.19 and [Manifold](https://github.com/elalish/manifold) 4.0.0. The table shows the fastest triangle setup we found for each case, including meshes split ahead of time so that only the tiles under the drill are cut again.

Times are median / 95th percentile in milliseconds. Lower is better.

| Case | three-sdf | Fastest triangle setup | Faster |
| --- | ---: | ---: | --- |
| Moving drill, plain block | 0.8 / 0.9 | 2.3 / 2.7 Manifold | three-sdf, 2.9× |
| Moving drill, block with 256 holes | 4.4 / 5.3 | 4.9 / 5.5 Manifold, 64 tiles | about even |
| Moving drill, gyroid lattice, 207,000 triangles | 2.1 / 2.4 | 30.5 / 36.7 Manifold, 64 tiles | three-sdf, 15× |
| Moving drill, gyroid lattice, 30,000 triangles | 2.0 / 2.3 | 10.1 / 12.2 Manifold, 64 tiles | three-sdf, 5× |
| 16 blended blobs, fine grid | 2.4 / 2.7 | 14.1 / 15.0 MarchingCubes | three-sdf, 6× |
| 16 blended blobs, coarse grid | 2.2 / 2.6 | 3.2 / 3.6 MarchingCubes | three-sdf, 1.4× |
| One more cut after 100 cuts | 5.2 / 5.5 | 3.3 / 3.5 three-bvh-csg | triangles, 1.6× |
| One more cut after 1,000 cuts | 9.6 / 18.7 | 14.0 / 15.0 three-bvh-csg | mixed |
| Unchanging block with 256 holes | 2.7 / 4.2 | 0.7 / 1.2 static mesh | triangles, 4× |

Without tiles, three-bvh-csg took 19.8 ms on the 30,000-triangle lattice and 95.8 ms on the 207,000-triangle one.

## Which to use

- Keep a mesh for a model that never changes, and for cuts that happen occasionally and then stay put.
- Use a field for shapes that move through each other, blend or morph, especially with fine internal detail. Both can share one scene.

## How to read this

- One Apple M5 Max in Chrome 159, December 2026. Other GPUs will differ. SDF cost grows with the pixels covered, while mesh cutting depends mostly on the CPU.
- Rows without a triangle count use meshes accurate to half a pixel at this camera. With a 2 pixel tolerance, triangles win the 256-hole drill by a small margin and the next cut after 1, 10, 100 and 1,000 cuts.
- The gyroid suits a field, because it is a short formula. An arbitrary mesh has to be [sampled into a field](stl.md) first and was not measured here.
- MarchingCubes uses a slightly different blend formula, so its blobs match closely but not exactly.
- Shader compilation is excluded. It took 24–270 ms once per SDF in these runs. Manifold took about 10 ms to load.
- The times cover a finished GPU frame, not display refresh.

The method, fairness choices and every other case are in the [benchmark guide](../tools/versus/README.md). To run it, follow the setup there and use `node tools/versus/run.js 2` for the lattice.
