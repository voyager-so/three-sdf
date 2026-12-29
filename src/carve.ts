import { Solid, type Color, f, linear } from './graph.js'

type Point = readonly [number, number, number]
type Stamp = { op: 'add' | 'carve', a: Point, b: Point, r: number }

export interface EditOptions {
  /** Maximum retained stamps, including undone edits. Default 256. */
  capacity?: number
  cutColor?: Color
  addColor?: Color
  metallic?: number
  roughness?: number
  /** Disable the ordered bounding tree for comparison with a full scan. */
  accelerate?: boolean
}

function scalar(x: number) {
  // Squared distances and dot products must stay inside f32 range.
  if (typeof x !== 'number' || !(Math.abs(x) <= 1e18)) throw RangeError('Invalid brush dimension')
  return Math.fround(x)
}
function point(p: Point): Point {
  if (!Array.isArray(p) || p.length !== 3) throw TypeError('Expected a brush endpoint')
  return [scalar(p[0]), scalar(p[1]), scalar(p[2])]
}
function stamp(op: Stamp['op'], a: Point, r: number, b: Point): Stamp {
  if (op !== 'add' && op !== 'carve') throw TypeError('Unknown brush operation')
  if (scalar(r) < 1e-30) throw RangeError('Invalid brush radius')
  return { op, a: point(a), b: point(b), r: scalar(r) }
}

// A perspective slice fans out from the eye. Test a plane through the
// outer rays, enclosing every endpoint ball (hence every capsule) even
// for curved gestures. Keep the box unless the slab is appreciably thinner.
function writeSlab(table:Float32Array, offset:number, items:Stamp[], end:number, limit:number, scale:number) {
  const eye = items[0].a, last = items[items.length-1]
  if (!eye.every((x,i)=>x===last.a[i])) return false
  const ray = (s:Stamp) => s.b.map((x,i)=>x-eye[i])
  const [x,y,z] = ray(items[0]), [u,v,w] = ray(last)
  const axis = [y*w-z*v,z*u-x*w,x*v-y*u]
  const length = Math.hypot(...axis)
  if (!length) return false
  // Cover f32 roundoff at the endpoints with padding and at distant
  // samples by shortening the normal. Use the stored f32 plane to fit.
  const slack = .0001
  const [i,j,k] = axis.map(a=>Math.fround((1-slack)*a/length))
  const project = ([a,b,c]:Point) => i*a+j*b+k*c
  const center = Math.fround(project(eye))
  let half = 0
  for (const {a,b,r} of items) {
    half = Math.max(half,Math.abs(project(a)-center)+r,Math.abs(project(b)-center)+r)
  }
  half += scale*slack+1e-16
  if (half >= limit*.6) return false
  table.set([i,j,k,-end/4,center,half,-1,-1],offset)
  return true
}

// Each record uses two vec4s. Branch records hold an AABB, a negative
// escape index and an operation sign. A zero sign means mixed operations.
// Negative half-z tags a slab (normal, escape, offset, thickness, -1, -1).
function writeBranch(table:Float32Array, offset:number, items:Stamp[], end=0, allowSlab=true) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  const first = items[0].op
  let homogeneous = true
  for (const {a, b, r, op} of items) {
    if (op !== first) homogeneous = false
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], a[k] - r, b[k] - r)
      hi[k] = Math.max(hi[k], a[k] + r, b[k] + r)
    }
  }
  const center = lo.map((v,k) => Math.fround((v + hi[k]) * .5))
  const half = lo.map((v,k) => Math.max(center[k] - v, hi[k] - center[k]) * 1.000002)
  if (allowSlab && homogeneous && first==='carve' &&
      writeSlab(table,offset,items,end,Math.min(...half),Math.max(...hi,-Math.min(...lo)))) return true
  table.set([...center, -end/4, ...half, homogeneous ? (first === 'add' ? 1 : -1) : 0], offset)
  return homogeneous
}

// A long capsule can dominate the box extent even when all the cuts
// lie side by side. Split along the widest spread of their midpoints.
function splitAxis(items:Stamp[]) {
  let axis = 0, spread = 0
  for (let k = 0; k < 3; k++) {
    let lo = Infinity, hi = -Infinity
    for (const {a,b} of items) {
      const sum = a[k] + b[k]
      lo = Math.min(lo,sum)
      hi = Math.max(hi,sum)
    }
    if (hi-lo > spread) { axis = k; spread = hi-lo }
  }
  return axis
}

function packPage(table: Float32Array, cursor:number, stamps: Stamp[], accelerated: boolean) {
  function visit(items: Stamp[], allowSlab=true) {
    if (!accelerated || items.length <= 6) {
      for (const {a, b, r, op} of items) {
        table.set([...a, r, ...b, op === 'add' ? 1 : -1], cursor)
        cursor += 8
      }
      return
    }
    const offset = cursor
    const homogeneous = writeBranch(table,offset,items,0,allowSlab)
    // Inside a slab, keep local boxes to reject samples along the slice.
    allowSlab = allowSlab && table[offset+6]>=0
    cursor += 8
    // A max of cuts (or a min of additions) is commutative. Across an
    // operation change we must preserve chronology, even if the boxes overlap.
    if (homogeneous) {
      const k = splitAxis(items)
      items.sort((l,r) => (l.a[k]+l.b[k]) - (r.a[k]+r.b[k]))
    }
    const mid = items.length >> 1
    visit(items.slice(0,mid),allowSlab)
    visit(items.slice(mid),allowSlab)
    table[offset+3] = -cursor/4
  }
  visit(stamps)
  return cursor
}

// Concatenate chronological pages. The WGSL traversal already advances to
// the next root when it takes an escape link past the end of a page.
const PAGE = 512, GROUP = 8*PAGE
function brushTable(capacity:number, accelerated:boolean) {
  // At most n-1 binary branches and n stamp records, plus a header.
  const table = new Float32Array(4 + (accelerated ? 16 : 8)*capacity)
  const offsets = new Uint32Array(Math.ceil(capacity/PAGE)+1)
  offsets[0] = 4
  let start = 4, end = 4, sealedThrough = 0, rootPatch = 0
  function pack(history: Stamp[], count:number, stable:number) {
    let page = Math.floor(stable / PAGE)
    start = offsets[page]
    let cursor = start
    for(let i=page*PAGE; i<count; i+=PAGE){
      const strokes = history.slice(i,Math.min(count,i+PAGE))
      cursor = packPage(table,cursor,strokes,accelerated)
      offsets[++page] = cursor
    }
    // A sealed group widens its first page root and escape link. Reopen
    // that page on undo. Only one such root can precede the dirty suffix.
    rootPatch = 0
    if(accelerated && capacity>=GROUP) {
      const root = (i:number,n:number) => {
        const offset = offsets[i/PAGE]
        writeBranch(table,offset,history.slice(i,i+n),offsets[(i+n)/PAGE])
        if(offset<start) rootPatch = offset
      }
      const until = count - count%GROUP
      for(let i=stable-stable%GROUP; i<until; i+=GROUP) root(i,GROUP)
      if(until<sealedThrough && count-until>=PAGE) root(until,PAGE)
      sealedThrough = until
    }
    // Undo and clear must also erase retired records from the GPU.
    end = Math.max(cursor, table[0]*4)
    table.fill(0, cursor, end)
    table[0] = cursor/4
  }
  function ranges() {
    if(start===end) return []
    if(start===4) return [{offset:0,length:end}]
    const ranges = [{offset:0,length:4}]
    if(rootPatch) ranges.push({offset:rootPatch,length:8})
    ranges.push({offset:start,length:end-start})
    return ranges
  }
  return {table,pack,ranges}
}

/**
 * Persistent Boolean edits in base-local coordinates. Pass solid to defineScene
 * once. Stamps are uploaded on the next draw, without a pipeline change.
 */
export function editable(base: Solid, options: EditOptions = {}) {
  const {capacity=256, accelerate=true, cutColor='#b7a28b', addColor='#8eaabd',
    metallic=.35, roughness=.3} = options
  if (!Number.isInteger(capacity) || capacity<1 || capacity>65536) throw RangeError('Invalid edit capacity')
  if (!(metallic>=0 && metallic<=1 && roughness>=0 && roughness<=1)) throw RangeError('Invalid brush material')
  const paint = (color: Color) => `vec4f(${linear(color)},${f(metallic)})|vec2f(${f(roughness)},0.)`
  const addition = paint(addColor), cutter = paint(cutColor)
  let history: Stamp[] = []
  let count = 0, version = 0, packedVersion = -1, previousVersion = -1
  let stable = 0
  const {table,pack,ranges} = brushTable(capacity,accelerate)
  function changed(first:number) {
    stable = Math.min(stable,first)
    version++
  }
  function prepare() {
    if(version===packedVersion) return
    pack(history,count,stable)
    stable = count
    previousVersion = packedVersion
    packedVersion = version
  }
  const source = {
    get version() { return version },
    get data() { prepare(); return table },
    changesSince(before:number) {
      prepare()
      if(before===version) return []
      // Consumers can draw at different rates. If a render skipped an
      // intermediate pack, the latest ranges alone cannot refresh its copy.
      if(before<0 || before!==previousVersion) return [{offset:0,length:table.length}]
      return ranges()
    }
  }
  const applyTo = (other: Solid) => new Solid((ctx,p,override) => {
    if (!ctx.dynamic) throw Error('Editable geometry requires defineScene() and the WebGPU storage path')
    const initial = other.emit(ctx,p,override)
    const offset = ctx.dynamic(source)
    const cutId = f(ctx.paint(override ?? cutter))
    const addId = f(ctx.paint(override ?? addition))
    const end = ctx.bind(`u32(${ctx.table}[${offset}u].x)`)
    const hit = end+'Edited'
    // If child distance >= d an addition cannot lower d; >= -d means a
    // cut cannot raise d. Mixed subtrees need both inequalities.
    ctx.line(`var ${hit}=${initial};
  for(var i=1u; i<${end};){
    let brush=${ctx.table}[${offset}u+i];
    let tip=${ctx.table}[${offset}u+i+1u];
    if(brush.w<0.){
      var lower:f32;
      if(tip.z<0.){ lower=abs(dot(${p},brush.xyz)-tip.x)-tip.y; }
      else { lower=sdBox(${p}-brush.xyz,tip.xyz); }
      let limit=select(tip.w*${hit}.x,abs(${hit}.x),tip.w==0.);
      i=select(i+2u,u32(-brush.w),lower>limit);
      continue;
    }
    let d=sdCapsule(${p},brush.xyz,tip.xyz,brush.w);
    if(d<${hit}.x*tip.w){
      ${hit}=vec2f(d*tip.w,select(${cutId},${addId},tip.w>0.));
    }
    i+=2u;
  }`)
    return hit
  })
  function append(edit: Stamp) {
    if (count === capacity) throw RangeError('Edit capacity exhausted')
    history.length = count
    history.push(edit)
    changed(count)
    count++
  }
  return {
    solid: applyTo(base), capacity,
    /** Apply this same live history, including additions, in another solid's local space. */
    applyTo,
    get count() { return count },
    get version() { return version },
    carve(a:Point,r:number,b:Point=a) { append(stamp('carve',a,r,b)) },
    add(a:Point,r:number,b:Point=a) { append(stamp('add',a,r,b)) },
    undo() {
      if (!count) return false
      count--
      changed(count)
      return true
    },
    redo() {
      if (count===history.length) return false
      changed(count)
      count++
      return true
    },
    clear() {
      if (history.length) { history=[]; count=0; changed(0) }
    },
    serialize() { return JSON.stringify({schema:1,count,history}) },
    restore(json:string) {
      const saved=JSON.parse(json)
      if (saved?.schema!==1 || !Array.isArray(saved.history) || saved.history.length>capacity ||
          !Number.isInteger(saved.count) || saved.count<0 || saved.count>saved.history.length)
        throw TypeError('Invalid edit history')
      const validated=saved.history.map(({op,a,r,b}:Stamp) => stamp(op,a,r,b))
      history=validated
      count=saved.count
      changed(0)
    }
  }
}
