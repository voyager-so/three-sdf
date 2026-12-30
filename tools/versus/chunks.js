import * as T from 'three/webgpu'
import {geometryFrom, half} from './fixtures.js'

// Chunk caps close the operands for CSG. They are interior faces of the
// assembled part. Drop faces that lie on one of the chunk's split planes.
function visibleIndices(positions, stride, indices, count, planes, target) {
  let used = 0
  for (let i = 0; i < count; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    let interior = false
    for (const [axis, value] of planes) {
      if (Math.abs(positions[a * stride + axis] - value) < 2e-6 &&
          Math.abs(positions[b * stride + axis] - value) < 2e-6 &&
          Math.abs(positions[c * stride + axis] - value) < 2e-6) {
        interior = true
        break
      }
    }
    if (!interior) {
      target[used++] = a
      target[used++] = b
      target[used++] = c
    }
  }
  return used
}

function partition(lib, input, divisions) {
  let chunks = [{solid: input, planes: []}]
  for (let axis = 0; axis < 3; axis++) {
    const normal = [0, 0, 0]
    normal[axis] = 1
    const next = []
    for (const chunk of chunks) {
      let {solid, planes} = chunk
      for (let j = 1; j < divisions[axis]; j++) {
        const offset = Math.fround(half[axis] * (2 * j / divisions[axis] - 1))
        const [positive, negative] = solid.splitByPlane(normal, offset)
        solid.delete()
        const cut = [axis, offset]
        if (!negative.isEmpty()) next.push({solid: negative, planes: [...planes, cut]})
        else negative.delete()
        solid = positive
        planes = [...planes.filter(([dimension]) => dimension !== axis), cut]
      }
      if (!solid.isEmpty()) next.push({solid, planes})
      else solid.delete()
    }
    chunks = next
  }
  return chunks
}

function unpack(native) {
  const {vertProperties, triVerts, numProp} = native.getMesh()
  const positions = new Float32Array(vertProperties.length / numProp * 3)
  const normals = new Float32Array(positions.length)
  for (let i = 0, j = 0; i < vertProperties.length; i += numProp, j += 3) {
    positions.set(vertProperties.subarray(i, i + 3), j)
    normals.set(vertProperties.subarray(i + 3, i + 6), j)
  }
  return {positions, normals, triVerts}
}

function touches(bounds, x, y, r) {
  const dx = Math.max(0, bounds.min[0] - x, x - bounds.max[0])
  const dy = Math.max(0, bounds.min[1] - y, y - bounds.max[1])
  return dx * dx + dy * dy <= r * r
}

export async function chunkRoute(method, variant, fixture, lib, geometry, cutter, api) {
  const {manifoldFrom, CsgTargetGeometry, streaming, geometryBytes, solidVolume, brushMaterial} = api
  const material = brushMaterial()
  const root = new T.Group()
  const axis = Math.round(Math.cbrt(variant.chunks))
  const dimensions = variant.columns ? ({8: [4, 2, 1], 27: [9, 3, 1], 64: [8, 8, 1]})[variant.chunks]
    : [axis, axis, axis]
  const cells = partition(lib, manifoldFrom(lib, geometry), dimensions)
  const baseVolume = solidVolume(geometry)
  geometry.dispose()
  const inputTriangles = [cells.reduce((n, c) => n + c.solid.numTri(), 0), cutter.index.count / 3]
  let operand, evaluator, subtraction, Brush
  const bvh = method === 'bvh' || method === 'cdt'
  if (bvh) {
    const library = await import('three-bvh-csg')
    Brush = library.Brush
    operand = new Brush(cutter, material)
    operand.updateMatrixWorld()
    operand.prepareGeometry()
    evaluator = new library.Evaluator()
    evaluator.attributes = ['position', 'normal']
    evaluator.useGroups = false
    evaluator.useCDTClipping = method === 'cdt'
    subtraction = library.SUBTRACTION
  } else operand = manifoldFrom(lib, cutter)
  let extra = bvh ? geometryBytes(cutter) : 0
  const {MeshBVH} = bvh ? await import('three-mesh-bvh') : {}
  function cacheBytes(brush) {
    const g = brush.geometry
    const data = MeshBVH.serialize(g.boundsTree, {cloneBuffers: false})
    return data.roots.reduce((n, a) => n + a.byteLength, 0)
      + (data.indirectBuffer?.byteLength ?? 0) + g.halfEdges.data.byteLength + g.groupIndices.byteLength
  }
  if (bvh) extra += cacheBytes(operand)
  for (const cell of cells) {
    const {solid, planes} = cell
    cell.bounds = solid.boundingBox()
    const {positions, normals, triVerts} = unpack(solid)
    const surface = new Uint32Array(triVerts.length)
    const size = visibleIndices(positions, 3, triVerts, triVerts.length, planes, surface)
    const open = geometryFrom(positions, surface.slice(0, size), normals)
    cell.fixed = new T.Mesh(open, material)
    if (bvh) {
      const closed = geometryFrom(positions, triVerts, normals)
      cell.brush = new Brush(closed, material)
      cell.brush.updateMatrixWorld()
      cell.brush.prepareGeometry()
      extra += geometryBytes(closed) + cacheBytes(cell.brush)
      cell.changed = new Brush(new CsgTargetGeometry(), material)
      solid.delete()
    } else {
      cell.changed = new T.Mesh(new T.BufferGeometry(), material)
      cell.upload = streaming(cell.changed, true)
      cell.visibleIndices = new Uint32Array(0)
    }
    cell.changed.frustumCulled = false
    cell.changed.visible = false
    root.add(cell.fixed, cell.changed)
  }

  let touched = 0
  return {
    mesh: root, inputTriangles, baseVolume,
    chunkCount: cells.length, dimensions,
    touchedChunks: () => touched,
    geometries: () => cells.flatMap(c => [c.fixed.geometry, c.changed.geometry])
      .filter(g => g.hasAttribute('position')),
    visibleGeometries: () => cells.flatMap(c => [c.fixed, c.changed])
      .filter(mesh => mesh.visible && mesh.geometry.hasAttribute('position')).map(mesh => mesh.geometry),
    extraGeometryBytes: () => extra + cells.reduce((n, c) => n + (c.visibleIndices?.byteLength ?? 0), 0),
    update(index) {
      const [x, y] = fixture.pose(index)
      let moved
      if (bvh) {
        operand.position.set(x, y, 0)
        operand.updateMatrixWorld()
      } else moved = operand.translate([x, y, 0])
      touched = 0
      try {
        for (const cell of cells) {
          const cut = touches(cell.bounds, x, y, fixture.radius)
          cell.fixed.visible = !cut
          cell.changed.visible = cut
          if (!cut) continue
          touched++
          if (bvh) {
            evaluator.evaluate(cell.brush, operand, subtraction, cell.changed)
            const g = cell.changed.geometry
            const indices = g.index.array
            const used = visibleIndices(g.attributes.position.array, 3, indices, g.drawRange.count, cell.planes, indices)
            g.setDrawRange(0, used)
            g.index.clearUpdateRanges()
            if (used) g.index.addUpdateRange(0, used)
            else cell.changed.visible = false
          } else {
            const result = cell.solid.subtract(moved)
            try {
              const {vertProperties, triVerts, numProp} = result.getMesh()
              if (cell.visibleIndices.length < triVerts.length) cell.visibleIndices = new Uint32Array(triVerts.length)
              const used = visibleIndices(vertProperties, numProp, triVerts, triVerts.length, cell.planes, cell.visibleIndices)
              if (used) cell.upload(vertProperties, cell.visibleIndices.subarray(0, used), numProp)
              else cell.changed.visible = false
            } finally {
              result.delete()
            }
          }
        }
      } finally {
        moved?.delete()
      }
    },
    dispose() {
      if (bvh) operand.disposeCacheData()
      else operand.delete()
      for (const cell of cells) {
        if (bvh) {
          cell.brush.disposeCacheData()
          cell.brush.geometry.dispose()
        } else cell.solid.delete()
        cell.fixed.geometry.dispose()
        cell.changed.geometry.dispose()
      }
      cutter.dispose()
      material.dispose()
    }
  }
}
