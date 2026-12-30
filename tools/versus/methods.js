import * as T from 'three/webgpu'
import {createSDFMesh} from '/dist/mesh.js'
import {editable} from '/dist/index.js'
import {chunkRoute} from './chunks.js'
import {appearance, blobCenters, blobField, blobRadius, blobSampling, blendRadius, block, blockGeometry, drillGeometry, half,
  latticeGeometry, proxy, color, roughness, metalness, segments} from './fixtures.js'

const brushMaterial = () => new T.MeshStandardNodeMaterial({color, roughness, metalness})

export const triangles = g => Math.min(g.drawRange.count, g.index?.count ?? g.attributes.position.count) / 3

export function geometryBytes(g) {
  const arrays = Object.values(g.attributes).map(a => a.isInterleavedBufferAttribute ? a.data.array : a.array)
  if (g.index) arrays.push(g.index.array)
  return [...new Set(arrays)].reduce((sum, array) => sum + array.byteLength, 0)
}

// GPU storage is grown on overflow and only active ranges are written.
function streaming(mesh, interleaved) {
  let capacity = 0, indexCapacity = 0
  return (positions, indices, stride = 3) => {
    const n = positions.length
    if (n > capacity || indices.length > indexCapacity) {
      capacity = Math.max(n, capacity * 2)
      indexCapacity = Math.max(indices.length, indexCapacity * 2)
      mesh.geometry.dispose()
      const g = mesh.geometry = new T.BufferGeometry()
      const array = new Float32Array(capacity)
      if (interleaved) {
        const data = new T.InterleavedBuffer(array, stride).setUsage(T.DynamicDrawUsage)
        g.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0))
        g.setAttribute('normal', new T.InterleavedBufferAttribute(data, 3, 3))
      } else {
        g.setAttribute('position', new T.BufferAttribute(array, 3).setUsage(T.DynamicDrawUsage))
        g.setAttribute('normal', new T.BufferAttribute(new Float32Array(capacity), 3).setUsage(T.DynamicDrawUsage))
      }
      g.setIndex(new T.BufferAttribute(new Uint32Array(indexCapacity), 1).setUsage(T.DynamicDrawUsage))
    }
    const g = mesh.geometry
    const pos = interleaved ? g.attributes.position.data : g.attributes.position
    pos.array.set(positions)
    g.index.array.set(indices)
    g.setDrawRange(0, indices.length)
    pos.addUpdateRange(0, n)
    pos.needsUpdate = true
    g.index.addUpdateRange(0, indices.length)
    g.index.needsUpdate = true
    if (!interleaved) {
      // Limit Three's indexed normal computation to current live triangles
      // and vertices even when the backing arrays have spare capacity.
      const savedCount = g.index.count
      const savedVertices = pos.count
      g.index.count = indices.length
      pos.count = g.attributes.normal.count = n / 3
      g.computeVertexNormals()
      g.index.count = savedCount
      pos.count = g.attributes.normal.count = savedVertices
      g.attributes.normal.addUpdateRange(0, n)
    }
  }
}

// GeometryBuilder in 0.0.19 compares array.type to its constructor.
// Tag our output arrays so the evaluator can reuse them, and reserve
// headroom to avoid resizing GPU buffers on small pose-dependent changes.
class CsgTargetGeometry extends T.BufferGeometry {
  setAttribute(name, attribute) {
    const previous = this.getAttribute(name)
    if (previous) this.dispose()
    return super.setAttribute(name, this.reserve(attribute))
  }

  setIndex(attribute) {
    if (this.index) this.dispose()
    return super.setIndex(this.reserve(attribute))
  }

  reserve(attribute) {
    const {array, itemSize} = attribute
    const ArrayType = array.constructor
    const data = new ArrayType(Math.ceil(attribute.count * 1.125) * itemSize)
    attribute.array = data
    attribute.count = data.length / itemSize
    attribute.setUsage(T.DynamicDrawUsage)
    data.type = ArrayType
    data.set = (source, offset = 0) => {
      ArrayType.prototype.set.call(data, source, offset)
      attribute.addUpdateRange(offset, source.length)
    }
    return attribute
  }
}

export function solidVolume(g) {
  const i = g.index.array, p = g.attributes.position
  const v = p.isInterleavedBufferAttribute ? p.data.array : p.array
  const s = p.isInterleavedBufferAttribute ? p.data.stride : 3
  const end = Math.min(i.length, g.drawRange.count)
  let sum = 0
  for (let j = 0; j < end; j += 3) {
    const a = s * i[j], b = s * i[j + 1], c = s * i[j + 2]
    sum += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1])
      + v[a + 1] * (v[b + 2] * v[c] - v[b] * v[c + 2])
      + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])
  }
  return sum / 6
}

function manifoldFrom(lib, geometry) {
  const p = geometry.attributes.position.array
  const n = geometry.attributes.normal.array
  const properties = new Float32Array(2 * p.length)
  const originals = new Map(), from = [], to = []
  for (let i = 0; i < p.length; i += 3) {
    const j = i * 2
    properties.set(p.subarray(i, i + 3), j)
    properties.set(n.subarray(i, i + 3), j + 3)
    const key = [p[i], p[i + 1], p[i + 2]].join(',')
    if (originals.has(key)) {
      from.push(i / 3)
      to.push(originals.get(key))
    } else originals.set(key, i / 3)
  }
  const triVerts = geometry.index.array
  const input = new lib.Mesh({
    numProp: 6, vertProperties: properties, triVerts,
    mergeFromVert: Uint32Array.from(from), mergeToVert: Uint32Array.from(to),
    runIndex: new Uint32Array([0, triVerts.length]),
    runOriginalID: new Uint32Array([lib.Manifold.reserveIDs(1)]),
    runFlags: new Uint8Array([2])
  })
  return new lib.Manifold(input)
}

export async function loadManifold() {
  const {default: Module} = await import('manifold-3d')
  const lib = await Module()
  lib.setup()
  return lib
}

export async function prepareFixture(variant, device) {
  if (variant.caseId !== 2 || variant.raw) return {}
  const start = performance.now()
  const lib = await loadManifold()
  const wasmMs = performance.now() - start
  const prep = performance.now()
  const {prepareLattice} = await import('./lattice.js')
  const lattice = await prepareLattice(device, lib, variant.px)
  return {lattice, lib, audit: lattice.audit, prepMs: performance.now() - prep, wasmMs}
}

export async function makeMethod(method, variant, fixture, device, prepared) {
  const {caseId, count, px} = variant
  const start = performance.now()
  if (method.startsWith('sdf')) {
    // The editor retains the entire checkpoint, including prior strokes.
    const history = caseId === 3 ? editable(block, {capacity: count + 1}) : null
    const carve = (x, y, r) => history.carve([x, y, -1.25], r, [x, y, 1.25])
    if (history) for (const [x, y, r] of fixture.sites) carve(x, y, r)
    const solid = caseId === 4 ? blobField : history?.solid ??
      (caseId === 5 ? fixture.staticField : fixture.movingField)
    const mesh = createSDFMesh(appearance(solid), {
      radius: caseId === 4 ? 1.38 : proxy,
      steps: caseId === 2 ? 256 : undefined
    })
    return {
      mesh,
      setupMs: performance.now() - start,
      update(index) {
        if (history) carve(...fixture.pose(index), fixture.radius)
        else if (caseId === 4) mesh.setTime(phase(index))
        else if (caseId !== 5) {
          const [x, y] = fixture.pose(index)
          mesh.controls.set(x, y, 0, 0)
        }
      },
      reset: history ? () => history.undo() : undefined,
      dispose: () => mesh.dispose()
    }
  }

  if (method === 'marching-cubes') {
    const {MarchingCubes} = await import('three/addons/objects/MarchingCubes.js')
    const resolution = px === .5 ? 160 : 80
    const mesh = new MarchingCubes(resolution, brushMaterial(), false, false, px === .5 ? 220000 : 65000)
    const radius = 1.38
    mesh.scale.setScalar(radius)
    // Calibrate both the isolated radius and the equal-contribution
    // two-ball distance where polynomial smooth-min subtracts k/4.
    const normalizedRadius = blobRadius / (2 * radius)
    const normalizedJoin = (blobRadius + blendRadius / 4) / (2 * radius)
    const falloff = (normalizedRadius ** 2 + 1e-6) / (normalizedJoin ** 2 + 1e-6)
    const subtract = mesh.isolation * (falloff - .5) / (1 - falloff)
    const strength = (mesh.isolation + subtract) * (normalizedRadius ** 2 + 1e-6)
    return {
      mesh,
      volumeScale: radius ** 3,
      setupMs: performance.now() - start,
      extraGeometryBytes: () => mesh.field.byteLength,
      update(index) {
        mesh.reset()
        for (const [x, y, z] of blobCenters(phase(index))) {
          mesh.addBall(.5 + x / (2 * radius), .5 + y / (2 * radius), .5 + z / (2 * radius), strength, subtract)
        }
        mesh.update()
        if (mesh.geometry.drawRange.count >= (px === .5 ? 220000 : 65000) * 3) throw Error('MarchingCubes overflow')
      },
      dispose: () => { mesh.geometry.dispose(); mesh.material.dispose() }
    }
  }

  if (method === 'extract') {
    const grid = blobSampling(px, !variant.dense)
    const mesh = new T.Mesh(new T.BufferGeometry(), brushMaterial())
    const upload = streaming(mesh, false)
    return {
      mesh,
      setupMs: performance.now() - start,
      extraGeometryBytes: () => grid.bytes,
      update(index) {
        const {positions, indices} = grid.extract(phase(index))
        upload(positions, indices)
      },
      dispose: () => { mesh.geometry.dispose(); mesh.material.dispose() }
    }
  }

  const replayPrefix = variant.replayPrefix && method === 'manifold'
  const geometry = replayPrefix ? blockGeometry([], px) : caseId === 2
    ? prepared.lattice?.geometry() ?? await latticeGeometry(device, px)
    : blockGeometry(fixture.sites, px)
  if (caseId === 5) {
    const mesh = new T.Mesh(geometry, brushMaterial())
    return {
      mesh,
      setupMs: performance.now() - start,
      dispose: () => { geometry.dispose(); mesh.material.dispose() }
    }
  }
  const cutter = drillGeometry(fixture.radius, px)
  if (variant.chunks) {
    const loadStart = performance.now()
    const lib = prepared.lib ?? await loadManifold()
    const wasmMs = prepared.lib ? 0 : performance.now() - loadStart
    const route = await chunkRoute(method, variant, fixture, lib, geometry, cutter, {
      manifoldFrom, CsgTargetGeometry, streaming, geometryBytes, solidVolume, brushMaterial
    })
    return {...route, setupMs: performance.now() - start - wasmMs, wasmMs}
  }
  const baseVolume = solidVolume(geometry)
  const inputTriangles = [triangles(geometry), triangles(cutter)]
  const inputBytes = geometryBytes(geometry) + geometryBytes(cutter)

  if (method === 'bvh' || method === 'cdt') {
    const {Brush, Evaluator, SUBTRACTION} = await import('three-bvh-csg')
    const {MeshBVH} = await import('three-mesh-bvh')
    const a = new Brush(geometry, brushMaterial())
    const b = new Brush(cutter, a.material)
    const mesh = new Brush(new CsgTargetGeometry(), a.material)
    a.updateMatrixWorld()
    b.updateMatrixWorld()
    a.prepareGeometry()
    b.prepareGeometry()
    const evaluator = new Evaluator()
    evaluator.attributes = ['position', 'normal']
    evaluator.useGroups = false
    evaluator.useCDTClipping = method === 'cdt'
    const extra = [a, b].reduce((bytes, brush) => {
      const {geometry} = brush
      const serialized = MeshBVH.serialize(geometry.boundsTree, {cloneBuffers: false})
      return bytes + serialized.roots.reduce((n, b) => n + b.byteLength, 0)
        + (serialized.indirectBuffer?.byteLength ?? 0)
        + geometry.groupIndices.byteLength + geometry.halfEdges.data.byteLength
    }, inputBytes)
    return {
      mesh, inputTriangles, baseVolume,
      setupMs: performance.now() - start,
      extraGeometryBytes: () => extra,
      update(index) {
        const [x, y] = fixture.pose(index)
        b.position.set(x, y, 0)
        b.updateMatrixWorld()
        evaluator.evaluate(a, b, SUBTRACTION, mesh)
      },
      dispose: () => {
        a.disposeCacheData()
        b.disposeCacheData()
        mesh.geometry.dispose()
        geometry.dispose()
        cutter.dispose()
        a.material.dispose()
      }
    }
  }

  const loadStart = performance.now()
  const lib = prepared.lib ?? await loadManifold()
  const wasmMs = prepared.lib ? 0 : performance.now() - loadStart
  let a = manifoldFrom(lib, geometry)
  const b = manifoldFrom(lib, cutter)
  if (replayPrefix) {
    for (const [x, y] of fixture.sites) {
      const moved = b.translate([x, y, 0])
      const next = a.subtract(moved)
      // Force one incremental evaluation before preparing the next cut.
      next.numTri()
      moved.delete()
      a.delete()
      a = next
    }
  }
  inputTriangles[0] = a.numTri()
  inputTriangles[1] = b.numTri()
  const nativeVolume = a.volume() // Force static construction outside measured frames.
  b.volume()
  const mesh = new T.Mesh(new T.BufferGeometry(), brushMaterial())
  const upload = streaming(mesh, true)
  geometry.dispose()
  cutter.dispose()
  return {
    mesh, inputTriangles, baseVolume: nativeVolume, wasmMs,
    setupMs: performance.now() - start - wasmMs,
    nativeInputPayloadBytes: replayPrefix ? undefined : inputBytes,
    update(index) {
      const [x, y] = fixture.pose(index)
      const moved = b.translate([x, y, 0])
      const result = a.subtract(moved)
      try {
        const {vertProperties, triVerts, numProp} = result.getMesh()
        if (numProp !== 6) throw Error('Missing Manifold normals')
        upload(vertProperties, triVerts, numProp)
      } finally {
        result.delete()
        moved.delete()
      }
    },
    dispose: () => { a.delete(); b.delete(); mesh.geometry.dispose(); mesh.material.dispose() }
  }
}

export function phase(i) {
  return .137 + i * .02973
}

function circleOverlap(r, s, distance) {
  if (distance >= r + s) return 0
  if (distance <= Math.abs(r - s)) return Math.PI * Math.min(r, s) ** 2
  const d = distance
  return r * r * Math.acos((d * d + r * r - s * s) / (2 * d * r))
    + s * s * Math.acos((d * d + s * s - r * r) / (2 * d * s))
    - .5 * Math.sqrt((-d + r + s) * (d + r - s) * (d - r + s) * (d + r + s))
}

export function verify(geometry, fixture, variant, baseVolume, index, volumeScale = 1) {
  const parts = Array.isArray(geometry) ? geometry : [geometry]
  const volume = parts.reduce((v, g) => v + solidVolume(g), 0) * volumeScale
  if (!(parts.some(g => triangles(g) > 0) && volume > .05 && volume < 20)) {
    throw Error('Empty, inverted or implausible result: ' + volume)
  }
  if (baseVolume === undefined) return {volume}
  const removed = baseVolume - volume
  if (variant.caseId === 2) {
    if (!(removed > .005 && removed < .24)) throw Error('Implausible lattice removal: ' + removed)
    return {volume, removed}
  }
  const [x, y] = fixture.pose(index)
  const r = fixture.radius
  const intersected = fixture.sites.reduce((sum, [a, b, s]) =>
    sum + circleOverlap(r, s, Math.hypot(x - a, y - b)), 0)
  const expected = (Math.PI * r * r - intersected) * 2 * half[2]
  const relativeError = Math.abs(removed - expected) / expected
  // The non-overlapping accumulated strokes have an exact prism volume
  // at the chosen polygon count; use that for the validity check.
  const n = segments(r, variant.px)
  const polygonExpected = n * r * r * Math.sin(2 * Math.PI / n) * half[2]
  const volumeWarning = variant.caseId === 3
    ? Math.abs(removed / polygonExpected - 1) > .01
    : !(removed > 0 && relativeError <= (variant.px === .5 ? .14 : .24))
  return {volume, removed, expected, relativeError, volumeWarning}

}

// Diagnostic only. Welds quantized positions so crease normals can use
// duplicate attribute vertices. T-junctions will still fail paired edges.
export function edgeAudit(g) {
  const scale = 1e6
  const positions = g.attributes.position
  const indices = g.index.array
  const end = Math.min(g.drawRange.count, indices.length)
  const welded = new Map(), vertices = new Int32Array(positions.count)
  let next = 0
  vertices.fill(-1)
  const vertex = index => {
    if (vertices[index] >= 0) return vertices[index]
    const key = [positions.getX(index), positions.getY(index), positions.getZ(index)]
      .map(v => Math.round(v * scale)).join(',')
    if (!welded.has(key)) welded.set(key, next++)
    return vertices[index] = welded.get(key)
  }
  const edges = new Map()
  let collapsedFaces = 0
  const edge = (a, b) => {
    const orientation = a < b ? 1 : -1
    const key = a < b ? a * positions.count + b : b * positions.count + a
    const entry = edges.get(key)
    if (entry) {
      entry.count++
      entry.balance += orientation
    } else edges.set(key, {count: 1, balance: orientation})
  }
  for (let i = 0; i < end; i += 3) {
    const a = vertex(indices[i]), b = vertex(indices[i + 1]), c = vertex(indices[i + 2])
    if (a === b || b === c || a === c) {
      collapsedFaces++
      continue
    }
    edge(a, b)
    edge(b, c)
    edge(c, a)
  }
  let unpairedEdges = 0, overusedEdges = 0, orientationErrors = 0
  for (const {count, balance} of edges.values()) {
    if (count === 1) unpairedEdges++
    if (count > 2) overusedEdges++
    if (count === 2 && balance !== 0) orientationErrors++
  }
  return {quantization: 1 / scale, collapsedFaces, unpairedEdges, overusedEdges, orientationErrors}
}
