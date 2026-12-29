// npm run capture -- slipstream 1152 24 --start-frame 60 --count 12
// Without range flags, append timestamps for PNG stills or omit them for MP4.
import {lensOptions,sampling} from './lens-options.js'
import {existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {capture,captureArgs,frameRange} from './record.js'

export async function record(args,options){
  const {positionals,values}=captureArgs(args,lensOptions)
  const {samples,shutter}=sampling(values)
  const [name='factory',w='640',rate='24',...stills]=positionals
  const width=Number(w),fps=Number(rate)
  if(!/^\w+$/.test(name)||!existsSync(new URL('../examples/'+name+'.js',import.meta.url)))
    throw Error('Expected a scene in examples/')
  if(!Number.isSafeInteger(width)||width<16||width%16||!(fps>0&&Number.isFinite(fps)))
    throw Error('Expected a positive width in multiples of 16 and a positive fps')
  return capture(async(page,url)=>{
    await page.goto(url+'/tools/blank.html')
    const {duration,adapter}=await page.evaluate(async({name,width,samples,half})=>{
      const {createRenderer}=await import('/dist/index.js')
      const {default:scene}=await import('/examples/'+name+'.js')
      if(!scene?.shader)throw Error('Expected a standalone scene in examples/')
      if(samples>1&&!scene.lens)throw Error(name+' has no lens for accumulation. Use --samples 1.')
      const canvas=document.createElement('canvas')
      canvas.width=width
      canvas.height=width*5/8
      document.body.append(canvas)
      const renderer=await createRenderer(canvas)
      if(canvas.width!==width||width>renderer.device.limits.maxTextureDimension2D)
        throw RangeError('Capture exceeds canvas or device limits')
      const draw=await renderer.compile(scene)
      window.snap=t=>{
        if(samples===1)draw(t)
        else if(half)draw.shutter(Math.max(0,t-half),Math.min(scene.duration,t+half),samples)
        else draw.shutter(t,t,samples)
        return canvas.toDataURL('image/png').split(',')[1]
      }
      const info=renderer.device.adapterInfo
      return {duration:scene.duration,adapter:info.description||info.architecture}
    },{name,width,samples,half:shutter/(720*fps)})
    if(adapter)console.log(adapter)
    const range=frameRange(fps,duration,stills,values)
    if(shutter && range.stills.some(t=>t<0||t>duration))throw Error('Shutter stills must be inside the scene')
    const label=samples===1?name:name+'-'+samples+'spp-'+shutter+'deg'
    return {name:label,width,fps,...range}
  },options)
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try { await record(process.argv.slice(2)) }
  catch(error){ console.error(error.message); process.exitCode=1 }
}
