// Small immutable geometry trees. Compile once per scene; animation reads the
// renderer's t (seconds). All angles are radians. Coordinates are right-handed.
type XYZ = readonly [number, number, number]
type Motion = Readonly<{ period: number, phase: number, range?: readonly [number, number] }>
type Track = Readonly<{ keys: readonly (readonly [number,number])[] }>
type Signal = Readonly<{ expression: string }>
export type Parameter = number | Motion | Track | Signal
export type Axis = 'x' | 'y' | 'z'
export type Color = string | XYZ

function finiteFloat(n: number) {
  const value=typeof n==='number'?Math.fround(n):NaN
  if (!Number.isFinite(value)) throw new RangeError('Expected a finite float')
  return value
}
export function f(n: number): string {
  finiteFloat(n)
  return /[.e]/.test(String(n)) ? String(n) : n + '.0'
}
function positive(n: number, name='Dimensions and periods') {
  if (!(Math.fround(n) > 0)) throw new RangeError(name+' must be positive numbers. For a live size, use .scale(input(i)).')
  return f(n)
}
export function param(value: Parameter): string {
  if (typeof value === 'number') return f(value)
  if ('expression' in value) return value.expression
  if ('keys' in value) {
    const {keys} = value
    return '(' + f(keys[0][1])+keys.slice(1).map(([time,v],i) =>
      '+('+f(v-keys[i][1])+')*smoothstep('+f(keys[i][0])+','+f(time)+',t)').join('') + ')'
  }
  const { period, phase, range } = value
  const angle = `(TAU*t/${positive(period)} + ${f(phase)})`
  return range ? `mix(${f(range[0])},${f(range[1])},0.5-0.5*cos(${angle}))` : angle
}

/** A continuous rotation of one turn per period, with an optional angular offset. */
export function spin(period: number, phase = 0): Parameter {
  positive(period)
  f(phase)
  return {period, phase}
}

/** Cosine interpolation from a to b and back in period seconds. */
export function wave(a: number, b: number, period: number, phase = 0): Parameter {
  positive(period)
  f(phase)
  f(a)
  f(b)
  return {period, phase, range:[a,b]}
}

/** Smooth interpolation with held endpoints. */
export function keyframes(keys: readonly (readonly [number,number])[]): Parameter {
  if(keys.length<2) throw RangeError('At least two keys are required')
  return {keys:keys.map(([time,v],i) => {
    f(time);f(v)
    if(i && Math.fround(time)<=Math.fround(keys[i-1][0])) throw RangeError('Key times must increase')
    return [time,v] as const
  })}
}
export function add(a:Parameter,b:Parameter): Parameter {
  return {expression:'('+param(a)+'+('+param(b)+'))'}
}
export function mul(a:Parameter,b:Parameter): Parameter {
  return {expression:'('+param(a)+'*('+param(b)+'))'}
}
export function input(slot:number): Parameter {
  if(!Number.isInteger(slot)||slot<0||slot>3) throw RangeError('Expected a slot from 0 to 3')
  return {expression:'frame.controls['+slot+']'}
}
export interface Finish {
  metallic?:number
  roughness?:number
  emission?:number
  iridescence?:number
  /** Optical film thickness in nanometers. */
  film?:number
  transmission?:number
  ior?:number
  dispersion?:number
  scatter?:number
}
export interface MutableTable {
  readonly version:number
  readonly data:Float32Array
  /** Changed elements relative to data, in floats. */
  changesSince?(version:number):readonly {offset:number,length:number}[]
}
export interface TableBinding {readonly offset:number, readonly length:number, readonly source:MutableTable}
type Rows = readonly number[] | Float32Array
export const groupHit = Symbol()
export const gridState='var<private> isoBounds:vec3f; var<private> isoReachCell:f32;\n'
export type Context = {
  gridSlots?:(count:number)=>number|undefined
  readonly table:string
  /** Prior hit, only visible to eligible union children. */
  [groupHit]?:{hit:string,radius?:string}
  /** WGSL condition for evaluating the child outside a local bound. */
  blending?:string
  /** Reuse a surface-only scalar across palette entries. */
  surface?:(expression:string)=>string
  dynamic?:(source:MutableTable)=>number
  store?:{
    (...values:number[] | [Rows]):number
    /** Borrow private, immutable samples until the final packing pass. */
    immutable?(samples:Float32Array):number
  }
  /** Only opt in for expressions with immutable operands and no side effects. */
  bind:(expr:string,reuse?:boolean)=>string
  paint:(key?:string)=>number
  line:(code:string)=>void
}
// Custom emitters can inherit compiler methods from their parent.
function overlay(ctx:Context,changes:Partial<Context>):Context {
  return Object.assign(Object.create(Object.getPrototypeOf(ctx)),ctx,changes)
}
// A sphere proxy preserves the sign outside its bound, but its positive
// distance can become a false surface under an offset or blend.
export function exactField(ctx:Context,when='true'):Context {
  if(ctx.blending==='true') return ctx
  const blending=ctx.blending && when!=='true' ? ctx.blending+' || '+when : when
  return overlay(ctx,{blending})
}

export function linear(color:Color) {
  const rgb=typeof color==='string' ? (() => {
    if(!/^#[0-9a-f]{6}$/i.test(color)) throw TypeError('Expected #rrggbb')
    return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  })():color
  if(rgb.length!==3) throw TypeError('Expected three linear RGB channels')
  return Array.from(rgb,f).join(',')
}
const defaultPaint='vec4f(0.8,0.8,0.8,0.0)|vec2f(.32,0.)'
function materialKey(color:Color,options:number|Finish,rough=.32,glow=0) {
  const {metallic=0,roughness=rough,emission=glow,iridescence=0,film=540,
    transmission=0,ior=1.48,dispersion=0,scatter=0}=typeof options==='number'?{metallic:options}:options
  if([metallic,roughness,transmission,iridescence,dispersion,scatter].some(v=>!(v>=0&&v<=1)) ||
     emission<0||film<0||ior<1) throw RangeError('Invalid material')
  const lens=[iridescence,film,transmission,ior,dispersion,scatter].map(f)
  let paint=`vec4f(${linear(color)},${f(metallic)})|vec2f(${f(roughness)},${f(emission)})`
  if(iridescence||transmission||scatter) {
    paint+='|vec4f('+lens.slice(0,4)+')'
    if(transmission||dispersion||scatter) paint+='|vec2f('+lens.slice(4)+')'
    if(transmission) paint+='|transmit'
  }
  return paint
}
function checkCount(n:number){
  if(!Number.isInteger(n)||n<1||n>65536) throw RangeError('Invalid count')
  return f(n)
}
function checkAxis(axis:Axis) {
  if(axis!=='x' && axis!=='y' && axis!=='z') throw RangeError('Invalid axis')
}
function axial(axis:Axis, op:(q:string,p:string)=>string) {
  return (p:string)=>{
    const swizzle=axis==='y'?'xzy':axis==='x'?'yzx':'xyz'
    return 'vec3f('+op(p+'.'+swizzle.slice(0,2),p)+','+p+'.'+axis+').'+(axis==='x'?'zxy':swizzle)
  }
}
// Snapshot custom and mutable rows at emission time. Private grids already
// own a snapshot and can copy straight into the final packed array.
class GeometryData {
  readonly tables:TableBinding[]=[]
  private offsets=new Map<MutableTable | Rows,number>()
  private chunks:Float32Array[]=[]
  private borrowed=false
  length=0

  private append(key:MutableTable|Rows,values:Rows,immutable=false){
    const offset=this.length/4
    this.offsets.set(key,offset)
    if(immutable && values instanceof Float32Array){
      this.borrowed=true
      this.chunks.push(values)
    } else this.chunks.push(new Float32Array(values))
    this.length+=values.length
    return offset
  }
  private pack(values:Rows,immutable=false){
    if(values.length%4) throw RangeError('Pack data into vec4s')
    return this.offsets.get(values)??this.append(values,values,immutable)
  }
  // Keep the original variadic form for custom emitters.
  readonly store=Object.assign((...args:number[] | [Rows])=>
    this.pack(args.length===1 && typeof args[0]!=='number'?args[0]:args as number[]),
    {immutable:(samples:Float32Array)=>this.pack(samples,true)})

  readonly dynamic=(source:MutableTable)=>{
    const existing=this.offsets.get(source)
    if(existing!==undefined) return existing
    const values=source.data
    if(!values.length||values.length%4) throw RangeError('Expected a nonempty vec4 table')
    this.tables.push({source,offset:this.length,length:values.length})
    return this.append(source,values)
  }
  finish(){
    if(!this.length) return undefined
    if(this.chunks.length===1&&!this.borrowed) return this.chunks[0]
    const data=new Float32Array(this.length)
    let offset=0
    for(const chunk of this.chunks){
      data.set(chunk,offset)
      offset+=chunk.length
    }
    return data
  }
}

type Operation = 'union'|'cut'|'intersection'
type Emit = (ctx: Context, p: string, override?: string) => string

// Keep this capability internal. In particular, a custom wrapper that
// forwards its arguments may change the returned distance afterwards.
const groupable=new WeakSet<Solid>()
export function groupAware(emit:Emit, enabled:boolean) {
  const solid=new Solid(emit)
  if(enabled) groupable.add(solid)
  return solid
}

/** A solid is immutable. Reusing a child with another transform leaves it intact. */
export class Solid {
  /** @internal */
  readonly emit:Emit
  /** @internal */
  constructor(emit:Emit) {this.emit=emit}

  private domain(point: (p: string) => string, factor: Parameter = 1) {
    return groupAware((ctx, p, material) => {
      const hit = this.emit(ctx,ctx.bind(point(p)),material)
      return factor === 1 ? hit : ctx.bind(`vec2f(${hit}.x*${param(factor)},${hit}.y)`)
    },factor===1 && groupable.has(this))
  }

  translate(x: Parameter, y: Parameter, z: Parameter) {
    const delta = [x,y,z].map(param).join(',')
    return this.domain(p => `${p}-vec3f(${delta})`)
  }
  rotateX(a: Parameter) { return this.domain(p => `vec3f(${p}.x,rot(${p}.yz,-(${param(a)})))`) }
  rotateY(a: Parameter) { return this.domain(p => `vec3f(rot(${p}.xz,${param(a)}),${p}.y).xzy`) }
  rotateZ(a: Parameter) { return this.domain(p => `vec3f(rot(${p}.xy,-(${param(a)})),${p}.z)`) }
  scale(s: Parameter) {
    if(typeof s==='number') positive(s)
    const divisor=typeof s==='number'?f(s):`max(0.000001,${param(s)})`
    return this.domain(p => `${p}/${divisor}`,{expression:divisor})
  }
  /** Rotational copies, with local +X at zero for Y and Z axes. */
  radial(count:number,axis:Axis='y') {
    checkAxis(axis)
    const n=checkCount(count)
    return this.domain(axial(axis,q=>`polar(${q},${n})`))
  }
  /** Fold into one cell. Keep the motif centered, symmetric and inside the cell.
   * Overlapping copies are clipped. Use explicit unions for overlaps. */
  repeat(count:number, spacing:number, axis:Axis='x') {
    checkAxis(axis)
    checkCount(count)
    const limit=f((count-1)/2)
    const step=positive(spacing)
    return this.domain(p=>{
      const delta=`clamp(round(${p}.${axis}/${step}+${limit})-${limit},-${limit},${limit})*${step}`
      return `${p}-vec3f(${['x','y','z'].map(a=>a===axis?delta:'0.0').join(',')})`
    })
  }
  /** Bound the full animated radius about Y. Large rate × bound can exhaust
   * the march or produce early hits because tolerance is in field units. */
  twistY(rate:Parameter,radialBound:number) {
    const a=param(rate)
    return this.domain(axial('y',(q,p)=>`rot(${q},-(${a})*${p}.y)`),
      {expression:`(1./(1.+abs(${a})*${positive(radialBound)}))`})
  }
  /** Large amplitude × frequency magnitude can exhaust the march or
   * produce early hits because tolerance is in field units. */
  ripple(axis:Axis, amplitude:number, frequency:XYZ, phase:Parameter=0) {
    checkAxis(axis)
    if(frequency.length!==3) throw RangeError('Expected three ripple frequencies')
    const freq=Array.from(frequency,f)
    const dir=axis==='x'?'1,0,0':axis==='y'?'0,1,0':'0,0,1'
    return this.domain(p=>`${p}-vec3f(${dir})*${f(amplitude)}*sin(dot(${p},vec3f(${freq}))+${param(phase)})`,
      1/(1+Math.abs(amplitude)*Math.hypot(...frequency)))
  }
  /** Supply a field no greater than this one everywhere, even inside and
   * during blends. An overestimate can skip geometry in grouped unions. */
  guardedBy(lower:Solid) {
    if(!(lower instanceof Solid)) throw TypeError('Expected a Solid lower bound')
    return groupAware((ctx,p,paint)=>{
      const prior=ctx[groupHit]
      if(!prior) return this.emit(ctx,p,paint)
      // Consume the prior hit here, never forward it into either subtree.
      const local=overlay(ctx,{[groupHit]:undefined})
      const bound=lower.emit(overlay(local,{paint:()=>0}),p)
      const hit=ctx.bind(`vec2f(${prior.hit})`)+'Guard'
      const pad=prior.radius?`+max(0.,${prior.radius})`:''
      ctx.line(`var ${hit}=${prior.hit}; if(${bound}.x<=${hit}.x${pad}){`)
      const value=this.emit(local,p,paint)
      ctx.line(`${hit}=${combineHits(hit,value,'union',prior.radius)}; }`)
      return hit
    },true)
  }
  /** Skip distant samples unless a parent needs the underlying field. */
  bounded(radius:number,margin=radius*.1) {
    const r=positive(radius), guard=positive(margin)
    return new Solid((ctx,p,paint)=>{
      if(ctx.blending==='true') return this.emit(ctx,p,paint)
      const d=ctx.bind('length('+p+')-'+r)
      const hit=d+'Bound'
      const active=ctx.blending?' || '+ctx.blending:''
      ctx.line(`var ${hit}=vec2f(${d},0.0); if (${d}<${guard}${active}) {`)
      const child=this.emit(ctx,p,paint)
      ctx.line(`${hit}=${child}; }`)
      return hit
    })
  }
  /** Displace the surface by band-limited procedural noise in local space. */
  displace(amplitude:number, frequency:number, phase:Parameter=0) {
    const k=positive(frequency), a=f(amplitude)
    const ratio=f(1/(1+Math.sqrt(3)*1.5*Math.abs(amplitude)*frequency))
    return new Solid((ctx,p,paint)=>{
      const hit=this.emit(amplitude?exactField(ctx):ctx,p,paint)
      return ctx.bind(`vec2f((${hit}.x+(${a})*isoNoise(${p}*${k}+vec3f(0.,0.,${param(phase)})))*${ratio},${hit}.y)`)
    })
  }
  private offset(by:Parameter,shell=false) {
    return new Solid((ctx,p,paint)=>{
      const amount=param(by)
      if(by!==0) ctx=exactField(ctx,typeof by==='number'?'true':`((${amount})!=0.)`)
      const d=this.emit(ctx,p,paint)
      const value=shell?`abs(${d}.x)`:`${d}.x`
      return ctx.bind(`vec2f(${value}-(${amount}),${d}.y)`)
    })
  }
  round(amount:Parameter){return this.offset(amount)}
  shell(thickness:number){positive(thickness);return this.offset(thickness*.5,true)}
  /** Keep a wall of positive field-space thickness and fill its interior with a pattern. */
  infill(pattern:Solid,wall:number) {
    const w=positive(wall)
    return new Solid((ctx,p,paint)=>{
      // A bounded cutter's proxy could otherwise become a false inner wall.
      const skin=ctx.bind(`vec2f(${this.emit(exactField(ctx),p,paint)})`)
      const hit=skin+'Fill'
      // max(d, min(-d-wall, pattern)) is exactly d until halfway into the wall.
      ctx.line(`var ${hit}=${skin}; if(${skin}.x< -.5*${w}){`)
      const core=ctx.bind(`nearer(${pattern.emit(ctx,p,paint)},vec2f(-${skin}.x-${w},${skin}.y))`)
      ctx.line(`${hit}=${combineHits(core,skin,'intersection')}; }`)
      return hit
    })
  }
  /** Hex colors are sRGB. Numeric triples are linear RGB. */
  material(color:Color, options:number|Finish=0, rough=.32, glow=0) {
    const paint=materialKey(color,options,rough,glow)
    return groupAware((ctx,p,override)=>this.emit(ctx,p,override??paint),groupable.has(this))
  }
  /** Repeating world-space bands, evaluated only at the surface. */
  bands(colors:readonly Color[],period:number,axis:Axis='y',warp=0) {
    checkAxis(axis)
    if(!colors.length) throw RangeError('Supply at least one color')
    const coord=`(p.${axis}+${f(warp)}*sin(3.0*p.x+1.2*p.z))`
    const paint=`array<vec4f,${colors.length}>(${colors.map(c=>'vec4f('+linear(c)+',0.)')})[min(${colors.length-1}u,u32(fract(${coord}/${positive(period)})*${f(colors.length)}))]|vec2f(.75,0.)`
    return groupAware((ctx,p,override)=>this.emit(ctx,p,override??paint),groupable.has(this))
  }

  private combine(b: Solid, op: Operation, k: Parameter) {
    if (typeof k === 'number' && k < 0) throw new RangeError('Blend radius cannot be negative')
    const radius = param(k)
    return new Solid((ctx,p,material) => {
      if(k!==0) ctx=exactField(ctx,typeof k==='number'?'true':`((${radius})>0.)`)
      const aHit = this.emit(ctx,p,material)
      if(op==='union' && k!==0 && groupable.has(b))
        return b.emit(groupContext(ctx,aHit,radius),p,material)
      return ctx.bind(combineHits(aHit,b.emit(ctx,p,material),op,k===0?undefined:radius))
    })
  }
  /** Cache the right field for a hard union, both fields for a blend.
   * Cached fields must be 1-Lipschitz in world space. See docs/bench.md. */
  gridUnion(b:Solid,blend:Parameter=0) {
    const fallback=this.union(b,blend)
    const k=blend===0?undefined:param(blend)
    return new Solid((ctx,p,paint)=>{
      const slot=ctx.gridSlots?.(k?2:1)
      if(slot===undefined)return fallback.emit(ctx,p,paint)
      if(k)ctx=exactField(ctx,`((${k})>0.)`)
      const right=`isoBounds[${slot}]`
      const pad=k?`+max(0.,${k})`:''
      // Fill and non-grid queries evaluate both sides. In a cell, keep
      // ties and the full blend band. Never substitute a bound for a hit.
      function guarded(part:Solid,index:number,best:string) {
        const bound=`isoBounds[${index}]`
        const hit='isoPart'+index
        ctx.line(`var ${hit}=vec2f(3.4e38);
    if(isoReachCell==0. || ${bound}-isoReachCell<=${best}${pad}){`)
        const value=part.emit(ctx,p,paint)
        ctx.line(`${hit}=${value}; if(isoReachCell==0.){${bound}=${hit}.x;} }`)
        return hit
      }
      const x=k?guarded(this,slot+1,right+'+isoReachCell'):this.emit(ctx,p,paint)
      const y=guarded(b,slot,x+'.x')
      return ctx.bind(combineHits(x,y,'union',k))
    })
  }

  /** Positive radii smooth the geometry. Nonpositive live values produce hard edges. */
  union(b: Solid, k: Parameter = 0) { return this.combine(b,'union',k) }
  /** Newly exposed surfaces use the cutter's material. */
  subtract(b: Solid, k: Parameter = 0) { return this.combine(b,'cut',k) }
  intersect(b: Solid, k: Parameter = 0) { return this.combine(b,'intersection',k) }

  /** Generate the map and pigment functions consumed by scene.shader. */
  shader():string {return this.generate()}
  /** Keep large geometry payloads out of shader text. The storageReference
   * override is an internal adapter hook and may change. */
  compile({storageReference}:{storageReference?:string}={}) {
    if(storageReference!==undefined && !/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*$/.test(storageReference))
      throw RangeError('Invalid buffer reference')
    const data=new GeometryData()
    const shader=this.generate(data,storageReference)
    return {shader,shapeData:data.finish(),tables:data.tables}
  }
  private generate(data?:GeometryData,storageReference?:string):string {
    const lines: string[] = [], palette: string[] = []
    const expressions=new Map<string,string>()
    const weights=new Map<string,string>()
    let serial=0,slots=0
    const result = this.emit({
      table:storageReference??'shapeData',
      // Three uses a separate table reference and has no march grid.
      gridSlots(count){
        if(!data || storageReference || slots+count>3)return
        slots+=count
        return slots-count
      },
      dynamic:data?.dynamic,
      store:data?.store,
      surface(expression){
        const name=weights.get(expression)??'weight'+weights.size
        weights.set(expression,name)
        return name
      },
      paint(key=defaultPaint) {
        let id=palette.indexOf(key)
        if(id===-1) id=palette.push(key)-1
        return id
      },
      // Raw statements may mutate state or change scope. Never carry a
      // cached name across a control-flow boundary or custom statement.
      line(code){expressions.clear();lines.push(code)},
      bind(expr,reuse=false) {
        const prior=reuse && expressions.get(expr)
        if(prior) return prior
        const name = 'g'+serial++
        if(reuse) expressions.set(expr,name)
        lines.push(`let ${name}=${expr};`)
        return name
      }
    },'p')
    // A distance-only custom emitter can return material zero directly.
    if(!palette.length) palette.push(defaultPaint)
    const layers=palette.map(k=>k.split('|'))
    const clear=layers.some(k=>k[4]==='transmit')
    // A keyed weight may contain dozens of smoothsteps. Bind it once
    // per lookup, even when many independently painted parts share it.
    function lookup(name:string,i:number,type:string,fallback?:string) {
      const values=layers.map(k=>k[i]??fallback).join(',')
      const lets=Array.from(weights,([expr,id])=>values.includes(id)?'let '+id+'='+expr+';':'').join('')
      return `fn ${name}(p:vec3f,id:f32,t:f32)->${type} {
  ${lets}return array<${type},${palette.length}>(${values})[u32(id)];
}`
    }
    let extra=layers.some(k=>k[2])?'\n'+lookup('optics',2,'vec4f','vec4f(0.,0.,0.,1.)'):''
    if(layers.some(k=>k[3])) extra+='\n'+lookup(clear?'glass':'scatterParams',3,'vec2f','vec2f(0.)')
    // Keep the storage binding in inferred layouts even in distance-only
    // passes when a custom emitter reads its rows solely from pigment().
    const storage=data?.length&&!storageReference
    const grid=slots?gridState:''
    return `${grid}${storage?'@group(0) @binding(1) var<storage,read> shapeData:array<vec4f>;\n':''}fn map(p:vec3f,t:f32)->vec2f {
  ${storage?'_ = &shapeData;':''}
  ${lines.join('\n  ')}
  return ${result};
}
${lookup('pigment',0,'vec4f')}
${lookup('finish',1,'vec2f')}${extra}`
  }
}


function shape(fn: string, ...args: string[]) {
  return new Solid(({bind,paint},p,key) => {
    const id=paint(key)
    return bind(`vec2f(${fn}(${p},${args.join(',')}),${f(id)})`)
  })
}

function normalLength(normal:XYZ) {
  if(normal.length!==3 || !normal.every(Number.isFinite)) throw RangeError('Expected a finite 3D normal')
  const length=Math.hypot(...normal)
  if(!(Math.fround(length)>0) || !Number.isFinite(length)) throw RangeError('Invalid plane normal')
  return length
}

/** Negative on the side dot(unitNormal, p) < offset. Clip a bounded shape
 * with intersect or subtract before rendering or extracting a mesh. */
export function halfSpace(normal:XYZ,offset:Parameter=0) {
  const length=normalLength(normal)
  const n='vec3f('+Array.from(normal,x=>f(x/length))+')'
  const h=param(offset)
  return new Solid(({bind,paint},p,key)=>bind(`vec2f(dot(${p},${n})-(${h}),${f(paint(key))})`))
}

/** A half space with an independently adjustable normal and signed offset.
 * Reuse its solid to share one live plane across multiple cuts. */
export function movablePlane(normal:XYZ,offset=0) {
  const data=new Float32Array(4), source={data,version:0}
  function set(normal:XYZ,offset=0) {
    const length=normalLength(normal)
    const x=Math.fround(normal[0]/length), y=Math.fround(normal[1]/length)
    const z=Math.fround(normal[2]/length), w=finiteFloat(offset)
    if(data[0]===x && data[1]===y && data[2]===z && data[3]===w) return
    data[0]=x; data[1]=y; data[2]=z; data[3]=w
    source.version++
  }
  set(normal,offset)
  const solid=new Solid((ctx,p,key)=>{
    if(!ctx.dynamic) throw Error('Movable planes require defineScene() and the WebGPU storage path')
    const plane=ctx.bind(`${ctx.table}[${ctx.dynamic(source)}u]`,true)
    return ctx.bind(`vec2f(dot(${p},${plane}.xyz)-${plane}.w,${f(ctx.paint(key))})`)
  })
  return {solid,set}
}

export function ellipsoid(x:number,y:number,z:number) {
  return shape('sdEllipsoid','vec3f('+[x,y,z].map(n=>positive(n))+')')
}
export function sphere(radius: number) { return shape('sdSphere',positive(radius)) }
/** Full outer dimensions and an optional corner radius. */
export function box(x: number, y: number, z: number, round = 0) {
  if (round < 0 || round > Math.min(x,y,z)/2) throw new RangeError('Invalid corner radius')
  const size = 'vec3f('+[x,y,z].map(n => positive(n/2)).join(',')+')'
  return round === 0 ? shape('sdBox',size) : shape('sdRoundBox',size,f(round))
}
/** Y-axis cylinder with full height. */
export function cylinder(radius: number, height: number, bevel=0): Solid {
  finiteFloat(bevel)
  if(bevel<0||bevel>=Math.min(radius,height/2)) throw RangeError('Invalid bevel')
  if(bevel) return cylinder(radius-bevel,height-bevel*2).round(bevel)
  return shape('sdCylinder',positive(radius,'Cylinder radius and height'),positive(height/2,'Cylinder radius and height'))
}
/** Y-axis torus with centerline and tube radii. */
export function torus(major: number, minor: number) {
  return shape('sdTorus',positive(major),positive(minor))
}
/** Endpoints are the centers of the spherical caps. */
export function capsule(a: XYZ,b: XYZ,radius: number) {
  if (a.length !== 3 || b.length !== 3) throw new TypeError('Expected two 3D endpoints')
  return shape('sdCapsule',`vec3f(${Array.from(a,f)})`,`vec3f(${Array.from(b,f)})`,positive(radius))
}

export function cone(radius:number,height:number) {
  return shape('sdCone',positive(radius),positive(height*.5))
}
export function union(...items:Solid[]) { return join(items,false) }

/** Same hard union and tie order. Skip entire spatially separated cloud
 * and tube trees when their root bounds cannot improve the current hit. */
export function groupedUnion(...items:Solid[]) { return join(items,true) }

export function combineHits(a:string,b:string,op:Operation,k?:string) {
  if(op==='union' && !k) return `nearer(${a},${b})`
  const sign = op === 'union' ? '' : '-'
  const aDist = sign+a+'.x'
  const bDist = (op === 'cut' ? '' : sign)+b+'.x'
  // For nonpositive live radii smin's correction is exactly zero.
  const d = k ? `smin(${aDist},${bDist},${k})` : `min(${aDist},${bDist})`
  return `vec2f(${sign}${d},select(${b}.y,${a}.y,${aDist}<${bDist}))`
}

function groupContext(ctx:Context,hit:string,radius?:string):Context {
  return overlay(ctx,{[groupHit]:{hit,radius}})
}

function join(items:Solid[],grouped:boolean) {
  if(!items.length) throw RangeError('No solids supplied')
  // Keep the JS call stack bounded for large procedural assemblies.
  if(items.length===1) return items[0]
  return new Solid((ctx,p,paint)=>{
    let hit=items[0].emit(ctx,p,paint)
    for(let i=1;i<items.length;i++) {
      const item=items[i]
      if(grouped && groupable.has(item)) {
        // The guarded emitter initializes its result from this hit once.
        hit=item.emit(groupContext(ctx,hit),p,paint)
      } else {
        const next=item.emit(ctx,p,paint)
        hit=ctx.bind(`nearer(${hit},${next})`)
      }
    }
    return hit
  })
}

// Change palette entries at the surface, leaving the field march
// unchanged. Every entry reaches the same finish at the handoff.
function throughMaterial(ctx:Context,via:string,value:string):Context {
  const target=via.split('|')
  const expr='(1.-smoothstep(0.,.5,abs(('+value+')-.5)))'
  const weight=ctx.surface?.(expr)??expr
  return overlay(ctx,{paint(key=defaultPaint){
    const source=key.split('|')
    const layer=(i:number,fallback='')=>{
      const a=source[i]??fallback,b=target[i]??fallback
      return a===b?a:'mix('+a+','+b+','+weight+')'
    }
    let paint=layer(0)+'|'+layer(1)
    if(source[2]||target[2]) paint+='|'+layer(2,'vec4f(0.,540.,0.,1.48)')
    if(source[3]||target[3]) paint+='|'+layer(3,'vec2f(0.)')
    if(source[4]||target[4]) paint+='|transmit'
    return ctx.paint(paint)
  }})
}

/** Blend signed fields, optionally fading every finish through a common
 * midpoint material. The endpoints skip the unused subtree. */
export function morph(a:Solid,b:Solid,amount:Parameter,via?:Finish & {color:Color}):Solid {
  const value=param(amount)
  if(typeof amount==='number') {
    if(amount<=0) return a
    if(amount>=1) return b
  }
  const bridge=via && materialKey(via.color,via)
  return new Solid((ctx,p,key)=>{
    if(bridge && !key) ctx=throughMaterial(ctx,bridge,value)
    const t=ctx.bind('clamp('+value+',0.,1.)')
    // At either endpoint the usual bound applies. In between, a point
    // outside one child can lie directly on the interpolated surface.
    const active='('+t+'>0. && '+t+'<1.)'
    ctx=exactField(ctx,active)
    const x=t+'A',y=t+'B'
    ctx.line('var '+x+':vec2f; var '+y+':vec2f; if('+t+'<1.){')
    const left=a.emit(ctx,p,key)
    ctx.line(x+'='+left+'; } if('+t+'>0.){')
    const right=b.emit(ctx,p,key)
    ctx.line(y+'='+right+'; }')
    return ctx.bind('vec2f(mix('+x+'.x,'+y+'.x,'+t+'),select('+x+'.y,'+y+'.y,'+t+'>=.5))')
  })
}
