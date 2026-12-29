---
name: three-sdf
description: Add editable, animated signed distance field solids to a Three.js r188 WebGPU scene. Use for live cuts, blends, morphs, picking and STL workflows.
---

Install `npm i three@0.188 three-sdf`. For TypeScript add `@types/three@0.188`. Use one Three installation and a bundler. Serve over HTTPS or localhost.

Start with a lit scene and a perspective or orthographic camera. Import `WebGPURenderer` from `three/webgpu`, append its canvas, size it and await `renderer.init()`. Check `renderer.backend.isWebGPUBackend` before drawing. WebGL fallback cannot run the shaders.

Build the solid and mesh once. In an existing render loop, merge these updates before the draw.

```js
import {box, cylinder, wave} from 'three-sdf'
import { createSDFMesh } from 'three-sdf/mesh'

const drill = cylinder(.3, 3)
  .rotateX(Math.PI / 2)
  .translate(wave(-.5, .5, 4), 0, 0)
const block = box(2, 2, 1, .12)
  .material('#168594')
const cut = block.subtract(drill)
const part = createSDFMesh(cut, {radius: 1.1})
scene.add(part)

renderer.setAnimationLoop(ms => {
  part.setTime(ms / 1000)
  renderer.render(scene, camera)
})
```

- Set `radius` to the half-width of an origin-centered cube enclosing every pose plus a small margin. Keep the cube beyond the camera near plane. Use opaque solids and standard depth.
- For a rounded join use `a.union(b, .08)`. For a morph import `morph` and `input`, then use `morph(a, b, input(0))`. Write a value from 0 to 1 to `part.controls.x` before `setTime`. For a section use `intersect(halfSpace([1, 0, 0]))` on the solid. Three clipping planes are unsupported.
- Use `await part.createPicker(renderer.backend.device)` for world rays. Apply edits at `hit.local.point`. Dispose the picker and part separately on teardown.
- Read [docs/recipes.md](https://github.com/voyager-so/three-sdf/blob/main/docs/recipes.md) in the repository or under `node_modules/three-sdf` for runnable pages with controls, drilling, undo, import, export and PNG capture. See [docs/three.md](https://github.com/voyager-so/three-sdf/blob/main/docs/three.md) for lighting and shadows.

Check the first frame, motion, camera clearance and console after reload. Reduce drawing buffer resolution first if the scene is slow.
