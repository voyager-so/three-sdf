// Shared browser, PNG sequence and staged MP4 lifecycle for both capture commands.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {parseArgs} from 'node:util'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'

const pngHeader=Buffer.from('89504e470d0a1a0a0000000d49484452','hex')
const pngEnd=Buffer.from('0000000049454e44ae426082','hex')

export function captureArgs(args,options={}){
  // Keep legacy timestamp arguments (including negative numbers) positional.
  return args.some(arg=>arg.startsWith('--')) ? parseArgs({args,allowPositionals:true,options:{
    'start-frame':{type:'string'},count:{type:'string'},...options
  }}) : {positionals:args,values:{}}
}

export function frameRange(fps,duration,stills,values){
  const total=Math.round(fps*duration)
  if(!(fps>0&&fps*duration>=1&&Number.isSafeInteger(total)))
    throw Error('Expected positive fps and duration covering at least one frame')
  const numbered=values['start-frame']!==undefined||values.count!==undefined
  if(numbered&&stills.length) throw Error('Use frame ranges or timestamps, not both')
  if(stills.some(t=>!t.trim()||!Number.isFinite(Number(t)))) throw Error('Expected timestamps in seconds')
  const first=Number(values['start-frame']??0)
  const count=stills.length||Number(values.count??(total-first))
  if([values['start-frame'],values.count].some(v=>v!==undefined&&!/^\d+$/.test(v))||!Number.isSafeInteger(first)||first<0||
      !Number.isSafeInteger(count)||count<1||(numbered&&first+count>total))
    throw Error('Expected a nonnegative start and positive count within '+total+' frames')
  return {first,count,numbered,stills:stills.map(Number)}
}

async function encode(frames,fps,file,run){
  const proc=run('ffmpeg',['-loglevel','error','-xerror','-f','image2pipe','-framerate',String(fps),'-i','-',
    '-vcodec','libx264','-threads','3','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',file],
    {stdio:['pipe','inherit','inherit']})
  const done=once(proc,'close').then(([code,signal])=>{
    if(code!==0) throw Error('ffmpeg failed ('+(signal??code)+')')
  })
  try {
    // Observe both spawn/exit failures and pipe errors from the first write.
    await Promise.all([done,pipeline(frames,proc.stdin)])
  } finally {
    if(proc.pid&&proc.exitCode===null&&proc.signalCode===null) proc.kill('SIGKILL')
    await done.catch(()=>{})
  }
}

// prepare installs window.snap and returns the validated scene and frame
// range. A standalone scene reports its own duration only after import.
export async function capture(prepare,{launch=launchBrowser,run=spawn,output='out'}={}){
  let server,browser,staging
  try {
    const host=await serve()
    server=host.server
    browser=await launch()
    const page=await browser.newPage()
    const errors=[]
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,2048))})
    page.on('pageerror',e=>errors.push(e.message))
    function check(){
      if(errors.length) throw Error(errors.join('\n'))
    }
    const {name,width,fps,first,count,numbered,stills}=await prepare(page,host.url,check)
    check()
    const dir=numbered?join(output,name+'-'+width+'w-'+fps+'fps'):output
    mkdirSync(dir,{recursive:true})
    // Stage on the destination filesystem. A failed render leaves the previous
    // video and every completed frame available for inspection or resumption.
    staging=mkdtempSync(join(dir,'.capture-'))
    const start=performance.now()
    async function* frames(){
      for(let i=0;i<count;i++){
        const t=stills[i]??(first+i)/fps
        const data=Buffer.from(await page.evaluate(t=>window.snap(t),t),'base64')
        check()
        if(data.length<45||!data.subarray(0,16).equals(pngHeader)||!data.subarray(-12).equals(pngEnd)||
            data.readUInt32BE(16)!==width||data.readUInt32BE(20)!==width*5/8)
          throw Error('Expected a '+width+' × '+width*5/8+' PNG at '+t+'s')
        yield data
        if(i%12===0||i+1===count) console.log(name,(i+1)+'/'+count,Math.round(performance.now()-start)+'ms')
      }
    }
    if(numbered||stills.length){
      let i=0
      for await(const data of frames()){
        const file=numbered?String(first+i).padStart(6,'0')+'.png':name+'-'+stills[i]+'.png'
        const temp=join(staging,file)
        check()
        writeFileSync(temp,data)
        renameSync(temp,join(dir,file))
        i++
      }
      console.log('Saved PNGs in',dir)
    }else{
      const file=name+'.mp4'
      await encode(frames(),fps,join(staging,file),run)
      check() // The page can report a late failure during the encoder flush.
      renameSync(join(staging,file),join(dir,file))
      console.log('Saved',join(dir,file))
    }
  } finally {
    server?.close()
    try { await browser?.close() }
    finally { if(staging)rmSync(staging,{recursive:true,force:true}) }
  }
}
