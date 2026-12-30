# Changelog

## 0.1.1

- Compare moving cuts, blends and static models with triangle meshes in
  `docs/triangles.md`, including the cases triangles win.
- Reproduce the comparison with the benchmark in `tools/versus`.

The library code is unchanged from 0.1.0.

## 0.1.0

First public release.

- Build solids from primitives, profiles, splines and imported meshes. Cut,
  blend, repeat and morph them, and animate any of it without rebuilding a mesh.
- Add a solid to a Three.js r188 WebGPU scene with `createSDFMesh`. It shares
  the scene's depth, lights and shadows, and supports clones and instances.
- Pick, drill, undo and redo on the GPU, and import or export binary STL.
- Render without Three.js using the standalone WebGPU renderer.
- Try Workbench, the gallery and the tested copy-and-paste recipes.
