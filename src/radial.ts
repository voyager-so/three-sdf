import { Solid, f, param } from './graph.js'

/** Regular polygon extruded along Z. Radius is the apothem. A pair stretches
 * the polygon along X and Y. The bevel clips both end caps at 45 degrees. */
export function prism(sides:number, radius:number | readonly [number,number], height:number, bevel=0) {
  const [x,y] = typeof radius === 'number' ? [radius,radius] : radius
  for (const value of [x,y,height,bevel]) f(value)
  const r = Math.min(x,y), h = height/2
  if (!Number.isSafeInteger(sides) || sides < 3) throw RangeError('A prism needs at least three sides')
  if (!(Math.fround(r)>0 && Math.fround(h)>0 && bevel>=0 && bevel<=Math.min(r,h))) {
    throw RangeError('Expected positive prism dimensions and a bevel within the end caps')
  }
  const scale = 'vec2f('+f(r/x)+','+f(r/y)+')'
  const extent=f(h), apothem=f(r), chamfer=f(bevel)
  return new Solid((ctx,p,paint)=>{
    // Short even polygons need only a quadrant of plane tests.
    const q=ctx.bind(p+'.xy*'+scale)
    let edge:string
    if (sides%2===0 && sides<=16) {
      const a=ctx.bind('abs('+q+')')
      const planes = Array.from({length:Math.floor(sides/4)+1},(_,i)=>{
        const angle=2*Math.PI*i/sides
        return 'dot('+a+',vec2f('+f(Math.cos(angle))+','+f(Math.sin(angle))+'))'
      })
      edge=planes.reduce((d,e)=>'max('+d+','+e+')')
    } else edge='polar('+q+','+f(sides)+').x'
    const side=ctx.bind(edge+'-'+apothem)
    const cap=ctx.bind('abs('+p+'.z)-'+extent)
    const block='max('+side+','+cap+')'
    const distance=bevel ? 'max('+block+',('+side+'+'+cap+'+'+chamfer+')*0.70710678)' : block
    return ctx.bind('vec2f('+distance+','+f(ctx.paint(paint))+')')
  })
}

export interface LogRepeatOptions {
  /** Consecutive copies differ in size by this factor. Default 2. */
  ratio?: number
  /** Levels per second. One full cycle advances by the number of motifs. */
  speed?: number
  /** Initial phase in levels. */
  offset?: number
  /** Radians of additional rotation about Z at each level. */
  twist?: number
  /** Vertical Z offset per unit of radial distance from the axis. */
  slope?: number
  /** Upper bound on absolute local Z, used to skip empty space. */
  depth: number
  /** Clearance between the motif and each edge of its radial interval. */
  padding: number
  /** Outer clipping radius in world units. */
  radius: number
}

/**
 * Repeat one or more solids recursively around Z, one annulus per level.
 * Each motif must fit between radii 1/ratio + padding and 1 - padding
 * with |z| <= depth. Ordinary tracing evaluates only the local band.
 * Operations that shift the surface also sample its two neighbors. Keep
 * offsets small relative to the surrounding bands. Near the axis the field
 * becomes a conservative bound as the annuli shrink to zero.
 */
export function logRepeat(pattern:Solid | readonly Solid[], options:LogRepeatOptions) {
  const bands = pattern instanceof Solid ? [pattern] : [...pattern]
  const {ratio=2,speed=0,offset=0,twist=0,slope=0,depth,padding,radius}=options
  if (!bands.length) throw RangeError('Provide at least one repetition motif')
  if (!(Math.fround(ratio)>1 && Math.fround(depth)>0 && Math.fround(radius)>0 &&
    Math.fround(padding)>0 && 2*padding<1-1/ratio)) throw RangeError('Invalid log repetition bounds')
  for (const value of [ratio,speed,offset,twist,slope,depth,padding,radius]) f(value)
  // The envelope is a double cone. The field is normalized by the maximum
  // slope. Inside a band, scale steps by the inverse operator norm of shear.
  const steepness = depth*ratio
  const coneNorm = 1/Math.hypot(1,steepness+Math.abs(slope))
  const shear = 2/(Math.hypot(2,slope)+Math.abs(slope))
  return new Solid((ctx,p,paint)=>{
    const {bind,line}=ctx
    const r=bind('length('+p+'.xy)')
    const z=bind(`${p}.z-(${f(slope)})*${r}`)
    const cone=bind(`(abs(${z})-${f(steepness)}*${r})*${f(coneNorm)}`)
    const result=r+'Sample'
    // A blend can turn the cone or an adjacent-band bound into a surface.
    const active=ctx.blending && ctx.blending!=='true' ? bind(ctx.blending) : ctx.blending
    line(`var ${result}=vec2f(${cone},0.0);
  if (${cone}<${f(radius*.004)}${active?' || '+active:''}) {`)
    const phase=bind(`t*(${f(speed)})+(${f(offset)})`)
    // Cut off the logarithmic singularity at a millionth of the outer radius.
    const center=bind(`floor(log2(max(${r},${f(radius*1e-6)}))*${f(1/Math.log2(ratio))}-${phase})+1.`)
    const reach=active ? bind(`select(0,1,${active})`) : '0'
    const step=r+'Step', sample=active ? r+'Band' : result
    if(active) line(`for(var ${step}= -${reach};${step}<=${reach};${step}++){
      var ${sample}:vec2f;`)
    const level=active ? bind(`${center}+f32(${step})`) : center
    const scale=bind(`exp2((${level}+${phase})*${f(Math.log2(ratio))})`)
    const xy=twist===0 ? p+'.xy' : `rot(${p}.xy,${level}*(${f(-twist)}))`
    const q=bind(`vec3f(${xy},${z})/${scale}`)
    const index=bands.length>1 ? bind(`round(fract(${level}/${f(bands.length)})*${f(bands.length)})`) : ''
    bands.forEach((child,i)=>{
      if(index) line(`if (${index}==${f(i)}) {`)
      const hit=child.emit(ctx,q,paint)
      line(`${sample}=${hit};`+(index?' }':''))
    })
    // When the surface can shift, visit adjacent motifs too. Clamp each
    // to its radial envelope so a distant underestimate cannot survive
    // as a hit when that motif leaves the three-band window.
    const distance=`${sample}.x*${scale}*${f(shear)}`
    if(active){
      const envelope=bind(`max(${r}-${scale}*${f(1-padding)},${scale}*${f(1/ratio+padding)}-${r})`)
      line(`${sample}.x=select(${distance},max(${distance},${envelope}),${active});
      if(${step}== -${reach} || ${sample}.x<${result}.x){${result}=${sample};} }`)
    }
    // Every unvisited inner band ends at or before r*(1-padding)/ratio.
    // The unvisited outer bands are at least as far. This radial cap
    // remains continuous when the active band changes.
    const cap=`${r}*${f(1-(1-padding)/ratio)}`
    let guard=cap
    if(active!=='true'){
      const extent=active ? bind(`exp2((${center}+${phase})*${f(Math.log2(ratio))})`) : scale
      const local=bind(`min(${r}-${extent}*${f((1-padding)/ratio)},${extent}*${f(1+padding*ratio)}-${r})`)
      guard=active ? `select(${local},${cap},${active})` : local
    }
    line(`${result}.x=max(${cone},min(${guard},${active?result+'.x':distance})); }`)
    return bind(`vec2f(max(${result}.x,${r}-${f(radius)}),${result}.y)`)
  })
}

/** Wrap a straight Z-axis motif around Y. Each copy spans one sector.
 * The motif must fit inside sectionRadius in XY. Nonintegral turns require
 * rotational symmetry of the section for a seamless loop. */
export function sweepRing(motif:Solid,radius:number,options:{
  copies:number, sectionRadius:number, turns?:number, phase?:import('./graph.js').Parameter
}) {
  const {copies,sectionRadius,turns=0,phase=0}=options
  if(!(radius>sectionRadius && sectionRadius>0 && Number.isInteger(copies)&&copies>0))
    throw RangeError('Invalid sweep radius or copies')
  const arc=2*Math.PI/copies
  const k=(radius-sectionRadius)/(radius+Math.abs(turns)*sectionRadius)
  return new Solid((ctx,p,paint)=>{
    const a=ctx.bind('atan2('+p+'.z,'+p+'.x+1e-12)')
    const q=ctx.bind('vec2f(length('+p+'.xz)-'+f(radius)+','+p+'.y)')
    const rot=ctx.bind('rot('+q+','+a+'*('+f(turns)+')+('+param(phase)+'))')
    const z=ctx.bind('('+a+'-round('+a+'/'+f(arc)+')*'+f(arc)+')*'+f(radius))
    const hit=motif.emit(ctx,ctx.bind('vec3f('+rot+','+z+')'),paint)
    return ctx.bind('vec2f(max(length('+q+')-'+f(sectionRadius)+','+hit+'.x*'+f(k)+'),'+hit+'.y)')
  })
}
