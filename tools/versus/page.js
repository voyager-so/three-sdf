import * as T from 'three/webgpu'
import {background, fixture, height, pixelsPerUnit, width} from './fixtures.js'
import {edgeAudit, geometryBytes, makeMethod, prepareFixture, triangles, verify} from './methods.js'

let renderer, target, device, scene, camera, timer, uploads, variant, shape, prepared
const active = new Map()
const methods = () => [...active.values()].filter(m => m.impl)

function observeGeometryTransfers(device) {
  const geometryUsage = GPUBufferUsage.VERTEX | GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE
  const queue = device.queue
  const write = queue.writeBuffer.bind(queue)
  const create = device.createBuffer.bind(device)
  const storage = new Map()
  let owner
  let geometry = 0, uniforms = 0
  device.createBuffer = descriptor => {
    const buffer = create(descriptor)
    if (descriptor.usage & geometryUsage) {
      if (descriptor.mappedAtCreation) geometry += buffer.size
      if (owner?.startsWith('sdf') && (descriptor.usage & GPUBufferUsage.STORAGE)) {
        storage.set(owner, (storage.get(owner) ?? 0) + buffer.size)
      }
    }
    return buffer
  }
  queue.writeBuffer = (buffer, offset, source, sourceOffset = 0, size) => {
    const units = source.BYTES_PER_ELEMENT ?? 1
    const bytes = size === undefined ? source.byteLength - sourceOffset * units : size * units
    if (buffer.usage & geometryUsage) geometry += bytes
    else if (buffer.usage & GPUBufferUsage.UNIFORM) uniforms += bytes
    write(buffer, offset, source, sourceOffset, size)
  }
  return {
    select(method) { owner = method },
    reset() { geometry = uniforms = 0 },
    frame: () => ({geometryUpload: geometry, uniformUpload: uniforms}),
    held(method, geometries) {
      const attributes = geometries.flatMap(g => [...Object.values(g.attributes), g.index]).filter(Boolean)
      const buffers = new Set(attributes.map(attr => {
        const attribute = renderer.backend.getBufferAttribute(attr)
        return renderer.backend.get(attribute).buffer
      }).filter(Boolean))
      return (storage.get(method) ?? 0) + [...buffers].reduce((bytes, buffer) => bytes + buffer.size, 0)
    }
  }
}

function setCamera(index) {
  const yaw = variant.caseId === 5 ? .25 + .27 * Math.sin(index * .111 + .6) : .27
  camera.position.set(8 * Math.sin(yaw), 1.67, 8 * Math.cos(yaw))
  camera.lookAt(0, 0, 0)
}

export async function init(config) {
  variant = config
  shape = fixture(config.caseId, config.count ?? 0, config.indexed)
  const begin = performance.now()
  renderer = new T.WebGPURenderer({antialias: false})
  renderer.shadowMap.enabled = false
  await renderer.init()
  if (!renderer.backend.isWebGPUBackend) throw Error('WebGPU fallback')
  device = renderer.backend.device
  if (!device.features.has('timestamp-query')) throw Error('Physical WebGPU with timestamp-query required')
  const info = device.adapterInfo
  if (info.isFallbackAdapter || /swiftshader|llvmpipe|software/i.test(info.device + info.architecture + info.description)) {
    throw Error('Software device')
  }
  device.addEventListener('uncapturederror', event => console.error(event.error.message))
  target = new T.RenderTarget(width, height)
  target.texture.colorSpace = T.SRGBColorSpace
  renderer.setRenderTarget(target)
  uploads = observeGeometryTransfers(device)
  timer = new T.GPUTimer(renderer)
  scene = new T.Scene()
  scene.background = new T.Color(background)
  scene.add(new T.HemisphereLight(0xffffff, 0x879bb9, 1.65))
  const sun = new T.DirectionalLight(0xfff3e5, 2.3)
  sun.position.set(3, 5, 6)
  scene.add(sun)
  camera = new T.OrthographicCamera(-width / (2 * pixelsPerUnit), width / (2 * pixelsPerUnit),
    height / (2 * pixelsPerUnit), -height / (2 * pixelsPerUnit), .1, 25)
  setCamera(0)
  const rendererMs = performance.now() - begin
  prepared = await prepareFixture(config, device)
  return {
    rendererMs, fixturePrepMs: prepared.prepMs, fixtureWasmMs: prepared.wasmMs,
    lattice: prepared.audit, width, height, pixelsPerUnit,
    adapter: {
      vendor: info.vendor, architecture: info.architecture, device: info.device,
      description: info.description, isFallbackAdapter: info.isFallbackAdapter
    }, userAgent: navigator.userAgent, crossOriginIsolated
  }
}

function select(impl) {
  for (const m of methods()) {
    m.impl.mesh.visible = m.impl === impl
    if (m.impl === impl) uploads.select(m.method)
  }
}

function render() {
  // Each manual draw is its own frame, including when queue completions
  // and measurements happen faster than the animation heartbeat.
  renderer._nodes.nodeFrame.frameId++
  renderer.render(scene, camera)
}

const draws = impl => impl.visibleGeometries?.() ?? [impl.mesh.geometry]
const buffers = impl => impl.geometries?.() ?? [impl.mesh.geometry]
const drawnTriangles = impl => draws(impl).reduce((n, g) => n + triangles(g), 0)

function validate(m, index) {
  if (m.method.startsWith('sdf')) return
  const check = verify(draws(m.impl), shape, variant, m.impl.baseVolume, index, m.impl.volumeScale)
  if (check.volumeWarning) m.volumeWarnings++
  if (check.relativeError !== undefined) m.maxRemovalError = Math.max(m.maxRemovalError, check.relativeError)
  m.minVolume = Math.min(m.minVolume, check.volume)
  m.maxVolume = Math.max(m.maxVolume, check.volume)
}

async function draw(m, index, timed) {
  uploads.reset()
  if (timed) timer.begin()
  const start = performance.now()
  if (variant.caseId === 5) setCamera(index)
  m.impl.update?.(index)
  render()
  const submitted = performance.now()
  await device.queue.onSubmittedWorkDone()
  const wall = performance.now() - start
  const gpu = timed ? (await timer.end())?.delta : undefined
  const transfer = uploads.frame()
  validate(m, index)
  m.impl.reset?.()
  if (timed && !Number.isFinite(gpu)) throw Error('Missing GPU timestamp')
  return {index, wall, cpu: submitted - start, gpu, triangles: drawnTriangles(m.impl), chunksTouched: m.impl.touchedChunks?.(), ...transfer}
}

export async function prepare(method) {
  const m = {method, rounds: [], volumeWarnings: 0, maxRemovalError: 0, minVolume: Infinity, maxVolume: -Infinity}
  active.set(method, m)
  const started = performance.now()
  try {
    uploads.select(method)
    const selectedShape = method === 'sdf-indexed' ? fixture(variant.caseId, variant.count, true) : shape
    const impl = m.impl = await makeMethod(method, variant, selectedShape, device, prepared)
    const {mesh} = impl
    mesh.frustumCulled = false
    scene.add(mesh)
    select(impl)
    if (impl.chunkCount) {
      // Make every unchanged chunk resident before warming moving cuts.
      render()
      await device.queue.onSubmittedWorkDone()
    }
    const updateStart = performance.now()
    impl.update?.(0)
    const firstUpdateMs = performance.now() - updateStart
    const begin = performance.now()
    await renderer.compileAsync(scene, camera)
    const compileMs = performance.now() - begin
    uploads.reset()
    const firstStart = performance.now()
    render()
    await device.queue.onSubmittedWorkDone()
    const firstFrameMs = performance.now() - firstStart
    const firstTransfers = uploads.frame()
    const gpuBytesAfterFirst = uploads.held(method, buffers(impl))
    validate(m, 0)
    impl.reset?.()
    const warmStart = performance.now()
    const pilot = []
    if (impl.chunkCount) for (let k = 0; k < 12; k++) await draw(m, 210 + k, false)
    for (let k = 0; k < 6; k++) pilot.push(await draw(m, 234 + k, k >= 3))
    const n = pilot.slice(3).map(s => s.wall).sort((a, b) => a - b)[1]
    m.startup = {setupMs: impl.setupMs, wasmMs: impl.wasmMs ?? 0, compileMs, firstUpdateMs, firstFrameMs,
      warmupMs: performance.now() - warmStart, firstTransfers, gpuBytesAfterFirst, pilot}
    m.count = configFrames(n)
    return {method, startup: m.startup, samplesPerRound: m.count}
  } catch (error) {
    m.failure = String(error.stack ?? error)
    m.failedAtMs = performance.now() - started
    m.impl?.dispose()
    m.impl = null
    return {method, failure: m.failure}
  }
}

function configFrames(pilot) {
  if (variant.smoke) return 3
  // A method can spend up to about 8 seconds in measured frames, with at
  // least three frames per round. Keep any fast method at the full count.
  return Math.max(3, Math.min(20, Math.floor(8000 / (3 * Math.max(1, pilot)))))
}

export async function round(order, number, replay = false) {
  const selected = order.map(key => active.get(key)).filter(m => m?.impl && !m.failure)
  const rows = new Map(selected.map(m => [m, []]))
  // Alternate method order at matched poses as well as between rounds.
  for (let i = 0; i < 20; i++) {
    const schedule = i % 2 ? [...selected].reverse() : selected
    for (const m of schedule) {
      if (m.failure || Math.floor((i + 1) * m.count / 20) === Math.floor(i * m.count / 20)) continue
      try {
        select(m.impl)
        rows.get(m).push(await draw(m, 20 * number + i, true))
      } catch (error) {
        m.failure = String(error.stack ?? error)
      }
    }
  }
  for (const [m, samples] of rows) {
    if (replay) (m.replay ??= []).push(samples)
    else m.rounds[number] = samples
  }
  return selected.map(m => ({method: m.method, count: rows.get(m).length, failure: m.failure}))
}

function rgbaScore(a, b) {
  let overlap = 0, union = 0, changed = 0, absolute = 0, foregroundA = 0, foregroundB = 0
  for (let i = 0; i < a.length; i += 4) {
    const fa = Math.max(...[0, 1, 2].map(k => Math.abs(a[i + k] - a[k]))) > 6
    const fb = Math.max(...[0, 1, 2].map(k => Math.abs(b[i + k] - b[k]))) > 6
    foregroundA += fa; foregroundB += fb
    if (fa && fb) overlap++
    if (!fa && !fb) continue
    union++
    const dr = Math.abs(a[i] - b[i]), dg = Math.abs(a[i + 1] - b[i + 1]), db = Math.abs(a[i + 2] - b[i + 2])
    absolute += dr + dg + db
    if (Math.max(dr, dg, db) > 16) changed++
  }
  return {foregroundA, foregroundB, silhouetteIoU: overlap / union,
    meanRgbAbsoluteInUnion: absolute / (3 * union), fractionOver16InUnion: changed / union}
}

export async function finish() {
  const photos = [], images = []
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  for (const m of methods()) {
    try {
      select(m.impl)
      setCamera(0)
      m.impl.update?.(0)
      uploads.reset()
      render()
      const rgba = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)
      m.gpuGeometryBytes = uploads.held(m.method, buffers(m.impl))
      m.renderGeometryBytes = buffers(m.impl).reduce((n, g) => n + geometryBytes(g), 0)
      m.chunkCount = m.impl.chunkCount
      m.chunkDimensions = m.impl.dimensions
      m.extraGeometryBytes = m.impl.extraGeometryBytes?.() ?? 0
      m.nativeInputPayloadBytes = m.impl.nativeInputPayloadBytes
      m.inputTriangles = m.impl.inputTriangles
      m.captureTriangles = drawnTriangles(m.impl)
      m.captureValidation = m.method.startsWith('sdf') ? undefined :
        verify(draws(m.impl), shape, variant, m.impl.baseVolume, 0, m.impl.volumeScale)
      if (variant.audit && !m.impl.chunkCount && !m.method.startsWith('sdf')) m.edgeAudit = edgeAudit(m.impl.mesh.geometry)
      m.impl.reset?.()
      const pixels = new Uint8ClampedArray(rgba)
      context.putImageData(new ImageData(pixels, width, height), 0, 0)
      photos.push({method: m.method, png: canvas.toDataURL().split(',')[1]})
      images.push({method: m.method, pixels})
    } catch (error) {
      m.captureFailure = String(error.stack ?? error)
    }
  }
  const comparisons = []
  for (let i = 0; i < images.length; i++) for (let j = i + 1; j < images.length; j++) {
    comparisons.push({a: images[i].method, b: images[j].method, ...rgbaScore(images[i].pixels, images[j].pixels)})
  }
  for (const m of methods()) {
    m.impl.dispose()
    m.impl = null
  }
  target.dispose()
  renderer.dispose()
  return {rows: [...active.values()], photos, comparisons}
}

export async function retryNoisy(order) {
  const retries = []
  for (let r = 0; r < 3; r++) {
    const medians = samples => {
      const values = samples.map(s => s.wall).sort((a, b) => a - b)
      return values[Math.ceil(values.length / 2) - 1]
    }
    const outliers = methods().filter(m => !m.failure && m.rounds.length === 3 && (() => {
      const sorted = m.rounds.map(medians).sort((a, b) => a - b)
      const current = medians(m.rounds[r])
      return Math.max(current, sorted[1]) > 1.4 * Math.min(current, sorted[1])
        && Math.abs(current - sorted[1]) > .4
    })()).map(m => m.method)
    if (!outliers.length) continue
    const original = Object.fromEntries(methods().map(m => [m.method, m.rounds[r]]))
    await round(r % 2 ? [...order].reverse() : order, r)
    retries.push({round: r + 1, outliers, original})
  }
  return retries
}
