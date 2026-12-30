import {box, gyroid} from '/dist/index.js'
import {MeshoptSimplifier} from '/meshopt-simplifier.js'
import {extractMesh, sampleGrid} from '/dist/extract.js'
import {blockGeometry, geometryFrom, half, fillet, pixelsPerUnit} from './fixtures.js'

const frequency = 7
const sheetWidth = .045
const gradientScale = 1 / (2 * Math.sqrt(3))
const core = half.map(v => v - fillet)

function sheet(x, y, z) {
  const [a, b, c] = [x, y, z].map(v => v * frequency)
  const sx = Math.sin(a), sy = Math.sin(b), sz = Math.sin(c)
  const cx = Math.cos(a), cy = Math.cos(b), cz = Math.cos(c)
  const value = (sx * cy + sy * cz + sz * cx) * (gradientScale / frequency)
  const sign = Math.sign(value) * gradientScale
  return [Math.abs(value) - sheetWidth * .5, sign * (cx * cy - sz * sx),
    sign * (cy * cz - sx * sy), sign * (cz * cx - sy * sz)]
}

function envelope(x, y, z) {
  const p = [x, y, z]
  const q = p.map((v, i) => Math.abs(v) - core[i])
  const positive = q.map(v => Math.max(0, v))
  const h = Math.hypot(...positive)
  if (h) return [h - fillet, ...positive.map((v, i) => v / h * Math.sign(p[i]))]
  const axis = q.indexOf(Math.max(...q))
  return [q[axis] - fillet, ...p.map((v, i) => i === axis ? Math.sign(v) : 0)]
}

function project(p, field) {
  let [x, y, z] = p
  for (let i = 0; i < 10; i++) {
    const [d, a, b, c] = field(x, y, z)
    const norm = a * a + b * b + c * c
    if (Math.abs(d) < 1e-10 || norm < 1e-14) break
    const step = d / norm
    x -= a * step; y -= b * step; z -= c * step
  }
  return [x, y, z]
}

// Project to each analytic branch and reject candidates outside the other
// constraint. Near a crease, solve the two linearized constraints together.
function deviation(p) {
  let error = Infinity
  for (const [a, b] of [[sheet, envelope], [envelope, sheet]]) {
    const q = project(p, a)
    if (b(...q)[0] <= 1e-8 && Math.abs(a(...q)[0]) <= 1e-8) {
      error = Math.min(error, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))
    }
  }
  if (Number.isFinite(error)) return error * pixelsPerUnit
  let [x, y, z] = p
  for (let i = 0; i < 12; i++) {
    const [f, a, b, c] = sheet(x, y, z)
    const [g, d, e, h] = envelope(x, y, z)
    if (Math.max(Math.abs(f), Math.abs(g)) < 1e-8) break
    const aa = a * a + b * b + c * c, ab = a * d + b * e + c * h, bb = d * d + e * e + h * h
    const det = aa * bb - ab * ab
    if (det < 1e-12) break
    const u = (f * bb - g * ab) / det, v = (g * aa - f * ab) / det
    x -= u * a + v * d; y -= u * b + v * e; z -= u * c + v * h
  }
  const residual = Math.max(Math.abs(sheet(x, y, z)[0]), Math.abs(envelope(x, y, z)[0]))
  return residual <= 1e-7 ? pixelsPerUnit * Math.hypot(x - p[0], y - p[1], z - p[2]) : Infinity
}

function errors(mesh) {
  const {vertProperties: p, triVerts: indices} = mesh
  const vertices = new Float64Array(p.length / 3), centers = new Float64Array(indices.length / 3)
  for (let i = 0; i < p.length; i += 3) vertices[i / 3] = deviation(p.subarray(i, i + 3))
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3
    centers[i / 3] = deviation([0, 1, 2].map(j => (p[a + j] + p[b + j] + p[c + j]) / 3))
  }
  const stats = data => {
    data.sort()
    const n = data.length
    const firstBad = data.findIndex(v => !Number.isFinite(v))
    return {samples: n, unconverged: firstBad < 0 ? 0 : n - firstBad,
      p99: data[Math.ceil(n * .99) - 1], max: data.at(firstBad < 0 ? -1 : Math.max(0, firstBad - 1))}
  }
  return {vertices: stats(vertices), centers: stats(centers)}
}

function shade(mesh, capID) {
  const {vertProperties: p, triVerts, runOriginalID, runIndex} = mesh
  const positions = [], normals = []
  const indices = new Uint32Array(triVerts.length)
  const tags = []
  const lookup = new Int32Array(p.length / 3 * 2).fill(-1)
  for (let r = 0; r < runOriginalID.length; r++) {
    const cap = runOriginalID[r] === capID
    const field = cap ? envelope : sheet
    for (let i = runIndex[r]; i < runIndex[r + 1]; i++) {
      const j = triVerts[i], key = j * 2 + Number(cap)
      if (lookup[key] < 0) {
        const v = p.subarray(j * 3, j * 3 + 3)
        const [, x, y, z] = field(...v)
        const n = Math.hypot(x, y, z)
        lookup[key] = positions.length / 3
        positions.push(...v)
        tags.push(cap)
        normals.push(x / n, y / n, z / n)
      }
      indices[i] = lookup[key]
    }
  }
  return {positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices, tags}
}

const within = (audit, px) => [audit.vertices, audit.centers].every(s => !s.unconverged && s.max <= px)

function meshoptCandidate(lib, source, tolerance, expectedVolume) {
  const {positions, indices, tags} = source
  const [result, estimatedError] = MeshoptSimplifier.simplify(
    indices, positions, 3, 0, tolerance, ['ErrorAbsolute', 'LockBorder'])
  const remap = new Int32Array(positions.length / 3).fill(-1)
  const compact = [], kinds = [], from = [], to = []
  const points = new Map()
  for (let i = 0; i < result.length; i++) {
    const index = result[i]
    if (remap[index] < 0) {
      const vertex = compact.length / 3
      remap[index] = vertex
      const p = positions.subarray(index * 3, index * 3 + 3)
      compact.push(...p)
      kinds.push(tags[index])
      const key = p.join(',')
      if (points.has(key)) {
        from.push(vertex)
        to.push(points.get(key))
      } else {
        points.set(key, vertex)
      }
    }
    result[i] = remap[index]
  }
  const caps = [], sheet = []
  for (let i = 0; i < result.length; i += 3) {
    const a = result[i], b = result[i + 1], c = result[i + 2]
    const target = kinds[a] && kinds[b] && kinds[c] ? caps : sheet
    target.push(a, b, c)
  }
  const row = {algorithm: 'Meshopt', tolerance, estimatedError, triangles: result.length / 3}
  let solid
  try {
    const id = lib.Manifold.reserveIDs(2)
    solid = new lib.Manifold(new lib.Mesh({
      numProp: 3, vertProperties: Float32Array.from(compact), triVerts: Uint32Array.from(sheet.concat(caps)),
      runIndex: new Uint32Array([0, sheet.length, result.length]), runOriginalID: new Uint32Array([id, id + 1]),
      mergeFromVert: Uint32Array.from(from), mergeToVert: Uint32Array.from(to)
    }))
    if (Math.abs(solid.volume() / expectedVolume - 1) > .01) throw Error('Static volume changed by more than 1%')
    const clean = solid.getMesh()
    const audit = errors(clean)
    return {...row, triangles: clean.triVerts.length / 3, geometry: shade(clean, id + 1),
      deviation: audit, topologyVertices: clean.vertProperties.length / 3}
  } catch (error) {
    return {...row, rejected: String(error)}
  } finally {
    solid?.delete()
  }
}

export async function prepareLattice(device, lib, px) {
  const pad = [1.67, 1.22, .59]
  const solid = gyroid(frequency).shell(sheetWidth).intersect(box(3.28, 2.38, 1.12))
  const grid = await sampleGrid(device, solid, {radius: pad, resolution: 160})
  const {positions, indices} = extractMesh(grid, {method: 'cubes'})
  const collision = new lib.Manifold(new lib.Mesh({numProp: 3, vertProperties: positions, triVerts: indices}))
  const original = collision.asOriginal()
  collision.delete()

  // Cut the fine sheet with an analytical rounded-block triangulation.
  // The cap run is preserved across edge collapses and gets its own normals.
  const cap = blockGeometry([], px)
  const p = cap.attributes.position.array, triVerts = cap.index.array
  const capID = lib.Manifold.reserveIDs(1)
  const envelopeMesh = new lib.Manifold(new lib.Mesh({numProp: 3, vertProperties: p, triVerts,
    runIndex: new Uint32Array([0, triVerts.length]), runOriginalID: new Uint32Array([capID])}))
  cap.dispose()
  const clipped = original.intersect(envelopeMesh)
  original.delete()
  envelopeMesh.delete()

  const requested = px / pixelsPerUnit
  const candidates = []
  let picked
  for (const factor of [1, .85, .7, .5, .25]) {
    const simplified = clipped.simplify(requested * factor)
    const mesh = simplified.getMesh()
    const deviation = errors(mesh)
    const audited = {algorithm: 'Manifold', tolerance: requested * factor, triangles: mesh.triVerts.length / 3, deviation}
    candidates.push(audited)
    const geometry = shade(mesh, capID)
    simplified.delete()
    picked = {geometry, ...audited, topologyVertices: mesh.vertProperties.length / 3}
    if (within(deviation, px)) break
  }
  const source = shade(clipped.getMesh(), capID)
  const expectedVolume = clipped.volume()
  clipped.delete()
  await MeshoptSimplifier.ready
  for (const factor of [1, .5, .45, .4, .35, .25]) {
    const candidate = meshoptCandidate(lib, source, requested * factor, expectedVolume)
    const {geometry, ...audit} = candidate
    candidates.push(audit)
    if (geometry && within(audit.deviation, px)) {
      if (candidate.triangles < .95 * picked.triangles || !within(picked.deviation, px)) picked = candidate
      break
    }
    if (candidate.triangles >= picked.triangles) break
  }
  const {geometry, ...audit} = picked
  return {
    geometry: () => geometryFrom(geometry.positions.slice(), geometry.indices.slice(), geometry.normals.slice()),
    audit: {...audit, requested, candidates, sourceTriangles: indices.length / 3, vertices: geometry.positions.length / 3}
  }
}
