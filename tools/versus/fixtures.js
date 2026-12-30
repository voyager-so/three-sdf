import * as T from 'three/webgpu'
import {box, capsuleCloud, cylinder, gyroid, input, sphere, wave} from '/dist/index.js'
import {extractMesh, sampleGrid} from '/dist/extract.js'

export const width = 1920, height = 1080
export const half = [1.6, 1.15, .52], fillet = .16
export const proxy = 1.605
export const color = '#689ec7', metalness = .15, roughness = .42
export const background = 0x202631
export const pixelsPerUnit = 252
const drillRadius = .245, strokeRadius = .024
const tau = 2 * Math.PI
const fract = n => n - Math.floor(n)
export const block = box(...half.map(x => 2 * x), fillet)

function sites(nx, ny, dx, dy, multiplier, radius) {
  return Array.from({length: nx * ny}, (_, i) => {
    const j = (i * multiplier + 17) % (nx * ny)
    return [(j % nx - (nx - 1) / 2) * dx, (Math.floor(j / nx) - (ny - 1) / 2) * dy, radius]
  })
}
const holes = sites(16, 16, .173, .121, 109, .047)
const strokes = sites(40, 32, .071, .060, 523, strokeRadius)

export const appearance = solid => solid.material(color, metalness, roughness)
export const cutter = (r, x = input(0), y = input(1)) =>
  cylinder(r, 2.5).rotateX(Math.PI / 2).translate(x, y, 0)
export const gyroidPart = block.intersect(gyroid(7).shell(.045))

export function fixture(caseId, count, indexed = false) {
  const accumulated = caseId === 3
  const sites = accumulated ? strokes.slice(0, count) : holes.slice(0, count)
  const staticField = caseId === 2 ? gyroidPart : sites.length
    ? block.subtract(capsuleCloud(sites.map(([x, y, r]) => [x, y, -1.25, x, y, 1.25, r]),
      indexed ? {indexRadius: proxy} : undefined))
    : block
  const radius = accumulated ? strokeRadius : drillRadius
  return {
    sites, radius, staticField,
    movingField: staticField.subtract(cutter(radius)),
    pose(i) {
      if (accumulated) return strokes[count + i]
      const a = tau * fract(.173 + i * .618033988749895)
      return [.92 * Math.cos(a), .59 * Math.sin(a)]
    }
  }
}

// A spherical corner cell lies inside a cap centered at its angular
// midpoint. Its cap angle is at most sqrt(2)*step/2, by the metric of
// latitude and longitude. Chords are bounded by that cap’s sagitta.
export function segments(radius, px, span = tau, diagonal = 1, minimum = 3) {
  const limit = 2 * Math.acos(1 - px / (pixelsPerUnit * radius))
  return Math.max(minimum, Math.floor(span * diagonal / limit) + 1)
}

function builder() {
  const positions = [], normals = [], indices = []
  return {
    vertex(x, y, z, nx, ny, nz) {
      const i = positions.length / 3
      positions.push(x, y, z)
      normals.push(nx, ny, nz)
      return i
    },
    triangle(a, b, c) {
      if (a !== b && b !== c && c !== a) indices.push(a, b, c)
    },
    geometry() {
      return geometryFrom(new Float32Array(positions), new Uint32Array(indices), new Float32Array(normals))
    }
  }
}

export function geometryFrom(positions, indices, normals) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  if (normals) geometry.setAttribute('normal', new T.BufferAttribute(normals, 3))
  else geometry.computeVertexNormals()
  return geometry
}

function circle(x, y, radius, n) {
  return Array.from({length: n}, (_, i) => {
    const a = i * tau / n
    return new T.Vector2(x + radius * Math.cos(a), y + radius * Math.sin(a))
  })
}

function cap(mesh, outline, holes, z, sign, outerIndices) {
  const faces = T.ShapeUtils.triangulateShape(outline, holes)
  const ids = outerIndices ?? outline.map(p => mesh.vertex(p.x, p.y, z, 0, 0, sign))
  const capIds = ids.concat(holes.flatMap(ring => ring.map(p => mesh.vertex(p.x, p.y, z, 0, 0, sign))))
  for (const [a, b, c] of faces) {
    if (sign > 0) mesh.triangle(capIds[a], capIds[b], capIds[c])
    else mesh.triangle(capIds[c], capIds[b], capIds[a])
  }
}

function tube(mesh, loop, x, y, r, z, inward) {
  const sign = inward ? -1 : 1
  const rings = [-z, z].map(pz => loop.map(p =>
    mesh.vertex(p.x, p.y, pz, sign * (p.x - x) / r, sign * (p.y - y) / r, 0)))
  connect(mesh, rings[0], rings[1], inward)
}

function connect(mesh, lo, hi, flip = false) {
  for (let i = 0; i < lo.length; i++) {
    const j = (i + 1) % lo.length
    if (flip) {
      mesh.triangle(lo[i], hi[j], lo[j])
      mesh.triangle(lo[i], hi[i], hi[j])
    } else {
      mesh.triangle(lo[i], lo[j], hi[j])
      mesh.triangle(lo[i], hi[j], hi[i])
    }
  }
}

export function blockGeometry(sites, px) {
  const mesh = builder()
  const [cx, cy, cz] = half.map(x => x - fillet)
  const n = segments(fillet, px, Math.PI / 2, Math.SQRT2, 1)
  const corners = [[cx, cy], [-cx, cy], [-cx, -cy], [cx, -cy]]
  const outline = corners.map(([x, y]) => new T.Vector2(x, y))
  const rings = []
  for (const sign of [-1, 1]) {
    for (let k = 0; k <= n; k++) {
      const latitude = (sign < 0 ? n - k : k) * Math.PI / (2 * n)
      const pole = sign < 0 ? k === 0 : k === n
      const rho = fillet * Math.cos(latitude)
      const z = sign * (cz + fillet * Math.sin(latitude))
      const capIds = []
      const ring = corners.flatMap(([x, y], q) => {
        if (pole) {
          const idx = mesh.vertex(x, y, z, 0, 0, sign)
          capIds.push(idx)
          return Array(n + 1).fill(idx)
        }
        return Array.from({length: n + 1}, (_, j) => {
          const angle = (q + j / n) * Math.PI / 2
          const dx = Math.cos(angle), dy = Math.sin(angle)
          return mesh.vertex(x + rho * dx, y + rho * dy, z,
            Math.cos(latitude) * dx, Math.cos(latitude) * dy, sign * Math.sin(latitude))
        })
      })
      rings.push({ring, capIds})
    }
  }
  for (let i = 1; i < rings.length; i++) connect(mesh, rings[i - 1].ring, rings[i].ring)
  const loops = sites.map(([x, y, r]) => circle(x, y, r, segments(r, px)))
  cap(mesh, outline, loops, -half[2], -1, rings[0].capIds)
  cap(mesh, outline, loops, half[2], 1, rings.at(-1).capIds)
  sites.forEach(([x, y, r], i) => tube(mesh, loops[i], x, y, r, half[2], true))
  return mesh.geometry()
}

export function drillGeometry(radius, px) {
  const mesh = builder()
  const loop = circle(0, 0, radius, segments(radius, px))
  cap(mesh, loop, [], -1.25, -1)
  cap(mesh, loop, [], 1.25, 1)
  tube(mesh, loop, 0, 0, radius, 1.25, false)
  return mesh.geometry()
}

export async function latticeGeometry(device, px) {
  const grid = await sampleGrid(device, gyroidPart, {
    radius: [1.63, 1.18, .55], resolution: px === .5 ? 160 : 80
  })
  const {positions, indices} = extractMesh(grid, {method: 'cubes'})
  return geometryFrom(positions, indices)
}

// A two-ring moving cluster. Each center component uses the same explicit
// period and phase as the CPU grid sampler.
export const blendRadius = .17
export const blobRadius = .355
const blobs = Array.from({length: 16}, (_, i) => {
  const a = tau * (i % 8) / 8 + (i >= 8 ? tau / 16 : 0)
  const center = [.79 * Math.cos(a), .65 * Math.sin(a), i < 8 ? -.24 : .24]
  return center.map((x, axis) => [x, 2.15 + .085 * i + .19 * axis, .37 * i + .9 * axis])
})
const amplitude = .14
export const blobField = blobs.map(axes => sphere(blobRadius).translate(...axes.map(([x, period, phase]) =>
  wave(x - amplitude, x + amplitude, period, phase)))).reduce((a, b) => a.union(b, blendRadius))

export function blobCenters(time) {
  return blobs.map(axes => axes.map(([x, period, phase]) =>
    x - amplitude * Math.cos(tau * time / period + phase)))
}

export function blobSampling(px, sparse = true) {
  const extents = [1.38, 1.26, .84]
  const longest = px === .5 ? 160 : 80
  const spacing = extents[0] * 2 / longest
  const size = extents.map(r => 2 * Math.ceil(r / spacing) + 1)
  const origin = size.map(n => -spacing * (n - 1) / 2)
  const distances = new Float32Array(size[0] * size[1] * size[2])
  const active = new Uint8Array(size[0])
  const coordinates = size.map((n, i) => Float64Array.from({length: n}, (_, j) => origin[i] + j * spacing))
  return {
    bytes: distances.byteLength + coordinates.reduce((n, a) => n + a.byteLength, 0),
    extract(time) {
      const centers = blobCenters(time)
      const cutoff = blobRadius + blendRadius * (1 + (centers.length - 1) / 4)
      const axis = coordinates.map((a, j) => centers.map(center =>
        a.map(v => (v - center[j]) ** 2)))
      // A left fold of polynomial smooth min is >= min(d_i) - k.
      // Include a full voxel diagonal beyond that bound so every cell
      // that crosses the surface keeps its original eight samples.
      const support = (blobRadius + blendRadius + Math.sqrt(3) * spacing) ** 2
      if (sparse) distances.fill(cutoff - blobRadius)
      for (let z = 0; z < size[2]; z++) for (let y = 0; y < size[1]; y++) {
        let first = 0, last = size[0] - 1
        if (sparse) {
          first = size[0]
          last = -1
          active.fill(0)
          for (let i = 0; i < centers.length; i++) {
            const remaining = support - axis[1][i][y] - axis[2][i][z]
            if (remaining <= 0) continue
            const dx = Math.sqrt(remaining)
            const lo = Math.max(0, Math.floor((centers[i][0] - dx - origin[0]) / spacing))
            const hi = Math.min(size[0] - 1, Math.ceil((centers[i][0] + dx - origin[0]) / spacing))
            first = Math.min(first, lo)
            last = Math.max(last, hi)
            active.fill(1, lo, hi + 1)
          }
          first = Math.max(0, first)
          last = Math.min(last, size[0] - 1)
        }
        const row = (z * size[1] + y) * size[0]
        for (let x = first; x <= last; x++) {
          if (sparse && !active[x]) continue
          let d = cutoff - blobRadius
          for (let i = 0; i < centers.length; i++) {
            const squared = axis[0][i][x] + axis[1][i][y] + axis[2][i][z]
            const limit = d + blendRadius + blobRadius
            if (squared >= limit * limit && limit >= 0) continue
            const b = Math.sqrt(squared) - blobRadius
            const h = Math.max(0, 1 - Math.abs(d - b) / blendRadius)
            d = Math.min(d, b) - h * h * (blendRadius / 4)
          }
          distances[row + x] = d
        }
      }
      return extractMesh({size, origin, spacing, distances}, {method: 'cubes'})
    }
  }
}
