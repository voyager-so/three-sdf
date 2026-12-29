import { Solid, exactField, f, param, type Axis, type Parameter } from './graph.js'

type Triple = readonly [number, number, number]
const axes = ['x','y','z'] as const

function domain(child:Solid, transform:(p:string)=>string) {
  return new Solid((ctx,p,paint)=>child.emit(ctx,ctx.bind(transform(p)),paint))
}

/** Reflect the positive half of a solid across a local coordinate plane. */
export function mirror(child:Solid, axis:Axis='x') {
  if(!axes.includes(axis)) throw RangeError('Invalid mirror axis')
  return domain(child,p=>'vec3f('+axes.map(a=>axis===a?'abs('+p+'.'+a+')':p+'.'+a)+')')
}

/** Continuous alternating reflection. Zero spacing disables an axis.
 * Each active axis is unbounded unless a count triple is supplied.
 * A motif can straddle a seam. The neighbor reflects its boundary. */
export function lattice(child:Solid, spacing:Triple, counts?:Triple) {
  if(spacing.length!==3 || !spacing.some(Boolean) || counts && counts.length!==3)
    throw RangeError('Specify three spacings with at least one active axis')
  // Capture values before emission. Callers may reuse their layout arrays.
  const steps=spacing.map((s,i)=>{
    if(s!==0 && !(Math.fround(s)>0)) throw RangeError('Expected nonnegative spacing')
    if(counts && (!Number.isInteger(counts[i]) || counts[i]<1 || counts[i]>65536 ||
      (!s && counts[i]!==1))) throw RangeError('Invalid cell count')
    return s===0?null:{step:f(s),last:counts?counts[i]-1:undefined}
  })
  return new Solid((ctx,p,paint)=>{
    const q=axes.map((a,i)=>{
      const v=p+'.'+a
      const cell=steps[i]
      if(!cell) return v
      const {step,last}=cell
      const half=f((last??0)*.5)
      const k='floor('+v+'/'+step+'+'+half+'+0.5)'
      const index=ctx.bind(last!==undefined?'clamp('+k+',0.,'+f(last)+')':k)
      const offset='('+v+'-('+index+'-'+half+')*'+step+')'
      return offset+'*select(1.,-1.,fract('+index+'*.5)>.25)'
    })
    return child.emit(ctx,ctx.bind('vec3f('+q.join(',')+')'),paint)
  })
}

/** Sweep a vertical profile into two jambs and a circular or pointed arch.
 * The profile at Y=0 continues up the vault. Negative Y forms the jambs.
 * The outermost call can reorient the arch with a standard solid transform. */
export function vault(profile:Solid, halfSpan:number, rise=halfSpan) {
  if(!(Math.fround(halfSpan)>0 && rise>=halfSpan)) throw RangeError('Expected rise >= half span > 0')
  const offset=(rise-halfSpan)*(rise+halfSpan)/(2*halfSpan)
  const shift=f(offset), r=f(halfSpan+offset)
  return domain(profile,p=>{
    const x='length(vec2f(abs('+p+'.x)+'+shift+',max('+p+'.y,0.)))-'+r
    return 'vec3f('+x+',min('+p+'.y,0.),'+p+'.z)'
  })
}

/** Triply periodic implicit surface with angular frequency in radians per unit.
 * Bound each gradient component by 2 for conservative sphere tracing. */
export function gyroid(frequency:number, level:Parameter=0) {
  if(!(Math.fround(frequency)>0)) throw RangeError('Expected a positive frequency')
  const scale=f(1/(2*Math.sqrt(3)*frequency)), threshold=param(level), k=f(frequency)
  return new Solid((ctx,p,paint)=>{
    const q=ctx.bind(p+'*'+k)
    const d='(dot(sin('+q+'),cos('+q+'.yzx))-('+threshold+'))*'+scale
    return ctx.bind('vec2f('+d+','+f(ctx.paint(paint))+')')
  })
}

export interface FractalDisplaceOptions {
  amplitude:number
  frequency:number
  octaves?:number
  gain?:number
  lacunarity?:number
  phase?:Parameter
}

/** Layer smooth value noise. The distance correction includes every octave. */
export function fractalDisplace(child:Solid, options:FractalDisplaceOptions) {
  const {frequency, amplitude, octaves=4, gain=.5, lacunarity=2, phase=0}=options
  if(!Number.isInteger(octaves)||octaves<1||octaves>12||!(Math.fround(frequency)>0)||
    !(gain>=0 && gain<=1)||!(lacunarity>=1)) throw RangeError('Invalid fractal displacement')
  const t=param(phase), k=f(frequency), a=f(amplitude), step=f(lacunarity), fade=f(gain)
  let bound=1
  for(let i=0;i<octaves;i++) {
    f(frequency*lacunarity**i)
    bound+=1.5*Math.sqrt(3)*Math.abs(amplitude)*frequency*(gain*lacunarity)**i
  }
  if(!Math.fround(1/bound)) throw RangeError('Excessive displacement gradient')
  return new Solid((ctx,p,paint)=>{
    const hit=child.emit(amplitude?exactField(ctx):ctx,p,paint)
    const start=ctx.bind(p+'*'+k+'+vec3f(0.,0.,'+t+')')
    const sum=start+'Sum'
    ctx.line('var '+sum+'=0.; { var q='+start+'; var amp='+a+';')
    ctx.line('for(var j=0; j<'+octaves+'; j++){')
    ctx.line(sum+'+=amp*isoNoise(q);')
    ctx.line('q=q.yzx*'+step+'+vec3f(17.1,2.9,5.6); amp*='+fade+'; } }')
    return ctx.bind('vec2f(('+hit+'.x+'+sum+')*'+f(1/bound)+','+hit+'.y)')
  })
}
