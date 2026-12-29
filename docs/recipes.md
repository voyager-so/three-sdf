# Three.js recipes

Use the [Vite setup](../README.md#get-started) and replace `index.html` with one page at a time. Each page uses Three r188 and WebGPU.

## Spin a part with three adjustable holes

The cylinder constructor takes a numeric radius. Use `cylinder(1, h).scale(input(0))` to drive the radius with a uniform. Scale also changes the cutter height, so at the minimum radius the cutter is still `4 * .22 = .88` units tall, enough to pass through the .65-unit plate. Translate after scaling to keep the bore centers fixed. The loop checks both viewport size and capped DPR so it also responds to DPR changes without a resize event.

```html
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spin a drilled part</title>
<link rel="icon" href="data:,">
<style>
  body { margin: 0; }
  canvas { display: block; }
  label { position: absolute; top: 12px; left: 12px; padding: 8px; background: white; }
</style>
<label>Bore radius <input id="radius" type="range" min=".22" max=".36" step=".01" value=".22"></label>
<script type="module">
  import {
    WebGPURenderer, Scene, PerspectiveCamera, Mesh, PlaneGeometry,
    MeshStandardMaterial, HemisphereLight, DirectionalLight
  } from 'three/webgpu'
  import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
  import {box, cylinder, input} from 'three-sdf'
  import {createSDFMesh} from 'three-sdf/mesh'

  const renderer = new WebGPURenderer({antialias: true})
  renderer.shadowMap.enabled = true
  document.body.append(renderer.domElement)
  await renderer.init()
  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 1, .1, 30)
  camera.position.set(3, 4, 5)
  const orbit = new OrbitControls(camera, renderer.domElement)
  orbit.minDistance = 3

  let solid = box(3, .65, 2.2, .1).material('#237e90', .42)
  for (const [x, z] of [[-.86, -.36], [.86, -.36], [0, .52]]) {
    const cutter = cylinder(1, 4).scale(input(0)).translate(x, 0, z).material('#ce8d39')
    solid = solid.subtract(cutter)
  }
  const part = createSDFMesh(solid, {radius: 1.6})
  part.castShadow = part.receiveShadow = true
  const radius = document.querySelector('#radius')
  part.controls.x = radius.valueAsNumber
  radius.addEventListener('input', () => { part.controls.x = radius.valueAsNumber })

  const floor = new Mesh(new PlaneGeometry(20, 20), new MeshStandardMaterial({color: '#b8b1a8'}))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -.55
  floor.receiveShadow = true
  const sun = new DirectionalLight(0xfff3df, 3)
  sun.position.set(-3, 5, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(512, 512)
  sun.shadow.bias = -.0025
  scene.add(part, floor, sun, new HemisphereLight(0xddeeff, 0xa89685, 1.5))

  let width, height, dpr
  renderer.setAnimationLoop(ms => {
    const ratio = Math.min(devicePixelRatio, 2)
    if (innerWidth !== width || innerHeight !== height || ratio !== dpr) {
      width = innerWidth
      height = innerHeight
      dpr = ratio
      renderer.setPixelRatio(dpr)
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    orbit.update()
    part.rotation.y = ms / 2200
    renderer.render(scene, camera)
  })
</script>
```

## Click to drill and undo

Mount the [editable solid](edits.md) once. Use the local point and normal from the picker so the bore stays attached to the rotated part. Set the depth to span the part in the cut direction. The 3-unit cut here exceeds the diagonal of the block. Track movement throughout the gesture so a drag that returns to its start still counts as a drag.

```html
<!doctype html>
<title>Click to drill</title>
<link rel="icon" href="data:,">
<p>Click the part to drill. Drag to orbit.</p>
<button id="undo" disabled>Undo</button>
<script type="module">
  import {
    WebGPURenderer, Scene, PerspectiveCamera, Raycaster, HemisphereLight, DirectionalLight
  } from 'three/webgpu'
  import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
  import {box, editable} from 'three-sdf'
  import {createSDFMesh} from 'three-sdf/mesh'

  const renderer = new WebGPURenderer({antialias: true})
  renderer.setSize(480, 320)
  const canvas = renderer.domElement
  canvas.style.display = 'block'
  document.body.append(canvas)
  await renderer.init()

  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 480 / 320, .1, 30)
  camera.position.set(0, 0, 5)
  const orbit = new OrbitControls(camera, canvas)
  orbit.minDistance = 2.5
  const editor = editable(box(2, 1.6, .9, .09).material('#237e90'), {cutColor: '#d79746'})
  const part = createSDFMesh(editor.solid, {radius: 1.1})
  part.rotation.y = .24
  const sun = new DirectionalLight(0xfff3df, 3)
  sun.position.set(-3, 4, 5)
  scene.add(part, sun, new HemisphereLight(0xddeeff, 0xa89685, 1.5))
  const pick = await part.createPicker(renderer.backend.device)
  const raycaster = new Raycaster()
  const undo = document.querySelector('#undo')
  let gesture, busy = false

  canvas.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) {
      gesture = {id: event.pointerId, x: event.clientX, y: event.clientY, moved: false}
    }
  })
  function track(event) {
    if (gesture?.id === event.pointerId &&
        Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 5) {
      gesture.moved = true
    }
  }
  canvas.addEventListener('pointermove', track)
  canvas.addEventListener('pointercancel', event => {
    if (gesture?.id === event.pointerId) gesture = undefined
  })
  canvas.addEventListener('pointerup', async event => {
    if (gesture?.id !== event.pointerId) return
    track(event)
    const {moved} = gesture
    gesture = undefined
    if (moved || busy) return
    const rect = canvas.getBoundingClientRect()
    camera.updateMatrixWorld()
    raycaster.setFromCamera({
      x: 2 * (event.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (event.clientY - rect.top) / rect.height
    }, camera)
    busy = true
    undo.disabled = true
    try {
      const hit = await pick(raycaster.ray)
      if (hit) {
        const {point: p, normal: n} = hit.local
        editor.carve(p, .3, p.map((v, i) => v - 3 * n[i]))
      }
    } finally {
      busy = false
      undo.disabled = editor.count === 0
    }
  })
  undo.addEventListener('click', () => {
    editor.undo()
    undo.disabled = editor.count === 0
  })

  renderer.setAnimationLoop(() => {
    orbit.update()
    renderer.render(scene, camera)
  })
</script>
```

## Cut and export a binary STL

Choose a closed binary STL. The page places a spherical cutter at the center of the bounding box’s +Z face. Try a box to see the recess. The mesh preview fits the view, while the file keeps the input coordinates and units. Both the import and export sample a grid, so check thin features after conversion.

Pass the initialized Three renderer’s `renderer.backend.device` to `sampleGrid`. With three-sdf’s [standalone renderer](../README.md#standalone-webgpu), pass `renderer.device` as the first argument to the same call.

```html
<!doctype html>
<title>Cut a binary STL</title>
<link rel="icon" href="data:,">
<label>Binary STL <input id="file" type="file" accept=".stl"></label>
<button id="save" disabled>Export STL</button>
<p id="status" role="status"></p>
<script type="module">
  import {
    WebGPURenderer, Scene, PerspectiveCamera, Box3, Vector3, HemisphereLight, DirectionalLight
  } from 'three/webgpu'
  import {sphere} from 'three-sdf'
  import {fromMesh, readBinarySTL} from 'three-sdf/stl'
  import {sampleGrid, extractMesh, writeBinarySTL} from 'three-sdf/extract'
  import {createSDFMesh} from 'three-sdf/mesh'

  const renderer = new WebGPURenderer({antialias: true})
  renderer.setSize(480, 320)
  document.body.append(renderer.domElement)
  await renderer.init()
  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 480 / 320, .1, 30)
  camera.position.set(2, 1.7, 4)
  camera.lookAt(0, 0, 0)
  const sun = new DirectionalLight(0xfff3df, 3)
  sun.position.set(-3, 4, 5)
  scene.add(sun, new HemisphereLight(0xddeeff, 0xa89685, 1.5))

  const file = document.querySelector('#file')
  const save = document.querySelector('#save')
  const status = document.querySelector('#status')
  let part, model
  file.addEventListener('change', async () => {
    if (!file.files[0]) return
    file.disabled = save.disabled = true
    try {
      const mesh = readBinarySTL(await file.files[0].arrayBuffer())
      const bounds = new Box3().setFromArray(mesh.positions)
      const center = bounds.getCenter(new Vector3())
      const size = bounds.getSize(new Vector3())
      const radius = 1.1 * Math.max(size.x, size.y, size.z) / 2
      const shell = fromMesh(mesh, {resolution: 48}).material('#237e90')
      const cutter = sphere(.3 * Math.min(size.x, size.y, size.z))
        .translate(center.x, center.y, bounds.max.z).material('#d79746')
      const solid = shell.subtract(cutter)
      const preview = createSDFMesh(solid.translate(-center.x, -center.y, -center.z), {radius})
      preview.scale.setScalar(1 / radius)
      part?.dispose()
      part = preview
      scene.add(part)
      model = {solid, radius, center: center.toArray()}
      status.textContent = 'Model ready'
    } catch (error) {
      status.textContent = error.message
    } finally {
      file.disabled = false
      save.disabled = !model
    }
  })

  save.addEventListener('click', async () => {
    file.disabled = save.disabled = true
    try {
      const {solid, radius, center} = model
      const grid = await sampleGrid(renderer.backend.device, solid, {radius, center, resolution: 64})
      const mesh = extractMesh(grid)
      const blob = new Blob([writeBinarySTL(mesh)], {type: 'model/stl'})
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'cut.stl'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      status.textContent = 'STL exported'
    } catch (error) {
      status.textContent = error.message
    } finally {
      file.disabled = save.disabled = false
    }
  })
  renderer.setAnimationLoop(() => renderer.render(scene, camera))
</script>
```

## Save a still with shadows

Set the fixed pose inside `setAnimationLoop`, render, and call `toBlob` on that frame. Three r188 caches shadow maps within an animation frame. Changing the pose and rendering again directly in the same frame can reuse a shadow from the earlier pose. Request the PNG before the browser presents and clears the canvas drawing buffer.

```html
<!doctype html>
<title>Save a still with shadows</title>
<link rel="icon" href="data:,">
<button id="capture">Save PNG at fixed pose</button>
<p id="status" role="status"></p>
<script type="module">
  import {
    WebGPURenderer, Scene, PerspectiveCamera, Mesh, PlaneGeometry,
    MeshStandardMaterial, HemisphereLight, DirectionalLight
  } from 'three/webgpu'
  import {box, cylinder} from 'three-sdf'
  import {createSDFMesh} from 'three-sdf/mesh'

  const renderer = new WebGPURenderer({antialias: true})
  renderer.setSize(640, 400)
  renderer.shadowMap.enabled = true
  document.body.append(renderer.domElement)
  await renderer.init()
  const scene = new Scene()
  const camera = new PerspectiveCamera(42, 640 / 400, .1, 30)
  camera.position.set(3, 3, 5)
  camera.lookAt(0, 0, 0)

  const solid = box(2.6, 1.2, .85, .1).material('#237e90')
    .subtract(cylinder(.34, 2).rotateX(Math.PI / 2).material('#d79746'))
  const part = createSDFMesh(solid, {radius: 1.4})
  part.castShadow = true
  const floor = new Mesh(new PlaneGeometry(16, 16), new MeshStandardMaterial({color: '#b8b1a8'}))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -.72
  floor.receiveShadow = true
  const sun = new DirectionalLight(0xfff3df, 3)
  sun.position.set(-3, 5, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(512, 512)
  sun.shadow.bias = -.0025
  scene.add(part, floor, sun, new HemisphereLight(0xddeeff, 0xa89685, 1.5))

  const capture = document.querySelector('#capture')
  const status = document.querySelector('#status')
  let requested = false, frozen = false
  capture.addEventListener('click', () => {
    requested = true
    capture.disabled = true
  })

  renderer.setAnimationLoop(ms => {
    if (requested) frozen = true
    part.rotation.y = frozen ? .65 : ms / 1400
    renderer.render(scene, camera)
    if (!requested) return
    requested = false
    renderer.domElement.toBlob(blob => {
      capture.disabled = false
      if (!blob) {
        status.textContent = 'PNG capture failed'
        return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'still.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      status.textContent = 'PNG saved'
    }, 'image/png')
  })
</script>
```

## Draw a row of cut parts

One draw places three copies of a drilled block. The last copy mirrors the offset hole. Each matrix is local to the row.

```html
<!doctype html>
<title>Instanced cut parts</title>
<link rel="icon" href="data:,">
<script type="module">
  import {WebGPURenderer, Scene, OrthographicCamera, Matrix4, HemisphereLight} from 'three/webgpu'
  import {box, cylinder} from 'three-sdf'
  import {createSDFMesh} from 'three-sdf/mesh'

  const renderer = new WebGPURenderer()
  renderer.setSize(480, 160)
  document.body.append(renderer.domElement)
  await renderer.init()
  const scene = new Scene()
  const camera = new OrthographicCamera(-3, 3, 1, -1, .1, 10)
  camera.position.z = 4
  const drill = cylinder(.29, 2).rotateX(Math.PI / 2).translate(.3, 0, 0)
  const solid = box(1.6, 1.4, 1, .14).material('#248ec1').subtract(drill)
  const row = createSDFMesh(solid, {radius: .9, count: 3})
  const matrix = new Matrix4()
  for (let i = 0; i < row.count; i++) {
    matrix.makeScale(i === 2 ? -1 : 1, 1, 1).setPosition(2 * i - 2, 0, 0)
    row.setMatrixAt(i, matrix)
  }
  row.instanceMatrix.needsUpdate = true
  scene.add(row, new HemisphereLight(0xffffff, 0x99bbff, 2))
  renderer.render(scene, camera)
</script>
```
