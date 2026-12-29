// CHROME=/path/to/chromium node tools/three/record.js observatory 896 24 6
// Append timestamps in seconds for stills, or --start-frame 12 --count 12 for a PNG sequence.
import {existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {capture,captureArgs,frameRange} from '../record.js'

export function captureOptions(args){
  const {positionals,values}=captureArgs(args)
  const [name='mixed',w='800',rate='24',seconds=name==='mixed'?'4':'6',...stills]=positionals
  const path=name==='nocturne'?'breach.html?night&':name+'.html?'
  if(!/^\w+$/.test(name)||name==='index'||!existsSync(new URL(path,import.meta.url)))
    throw Error('Expected a scene in tools/three/')
  const width=Number(w),fps=Number(rate),duration=Number(seconds)
  if(!Number.isInteger(width)||width%16||width<160||width>1920)
    throw Error('Expected width in multiples of 16 from 160 to 1920')
  return {name,path,width,fps,...frameRange(fps,duration,stills,values)}
}

export async function record(args,options){
  const job=captureOptions(args)
  return capture(async(page,url,check)=>{
    await page.goto(url+'/tools/three/'+job.path+'capture&w='+job.width)
    check()
    try { await page.waitForFunction(()=>typeof window.snap==='function',null,{timeout:120000}) }
    catch(error){check();throw error}
    return job
  },options)
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try { await record(process.argv.slice(2)) }
  catch(error){ console.error(error.message); process.exitCode=1 }
}
