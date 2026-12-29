// The builder supplies two standalone scenes and createSurface factories.
import {pairedRatios} from './paired.js'
const $=id=>document.getElementById(id)
const canvas=$('frame'),chart=$('chart'),run=$('run'),note=$('status')
const scenes=[scene0,scene1],title=scene0.title.split('·')[0].trim()
const now=()=>performance.now()
const median=(values,p=.5)=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(p*values.length)-1]:null
const valid=x=>Number.isFinite(x)&&x>0
const ms=x=>x==null?'—':x.toFixed(2)
const size={width:640,height:400}
const controls=['width','quality','pairs','view','time','reverse']
for(const id of controls)$(id).disabled=true
let report,running=false,cancelled=false,dead=false

function results(samples,drift){
  const ready=samples[0].length
  const rows=[]
  const row=(label,...cells)=>rows.push('<tr><th>'+label+'</th>'+cells.map(x=>'<td>'+ms(x)+'</td>').join('')+'</tr>')
  for(const [key,label] of [['wall','Queue'],['gpu','GPU']]){
    const values=samples.map(list=>list.map(v=>v[key]).filter(valid))
    for(const p of [.5,.95])row(label+' p'+Math.round(p*100),...values.map(v=>median(v,p)))
  }
  $('metrics').innerHTML=rows.join('')
  const ctx=chart.getContext('2d'),{width:w,height:h}=chart
  ctx.clearRect(0,0,w,h)
  const limit=Math.ceil(Math.max(1,...samples.flat().map(s=>s.wall))*1.05)
  $('scale').textContent=ready?'0 – '+Math.ceil(limit)+' ms':''
  for(let i=1;i<=4;i++){
    ctx.fillStyle='#343943'
    ctx.fillRect(0,h*i/4-1,w,1)
  }
  const dx=w/Number($('pairs').value)
  samples.forEach((list,i)=>{
    ctx.fillStyle=['#ffab6e','#72e7cf'][i]
    list.forEach(({wall},j)=>ctx.fillRect(dx*(j+.04+i*.46),h,dx*.42,-wall*h/limit))
  })
  const {count,p50:delta=null}=pairedRatios(...samples.map(list=>list.map(s=>s.wall)))
  $('summary').textContent=delta==null?'':('Median queue ratio · B / A  '+delta.toFixed(2)+'×')
  $('match').textContent=ready?drift.frames?
    drift.frames+' of '+ready+' frames differ · max channel delta '+drift.max+' / 255':
    'Identical pixels in all '+ready+' pairs':''
  return {count,median:delta,method:'log-median'}
}
results([[],[]])
$('title').textContent=title+' · Render comparison'
$('time').max=scene0.duration
$('builds').textContent='A · '+builds[0]+'   /   B · '+builds[1]
const progress=x=>$('progress').firstElementChild.style.width=(x*100)+'%'
const reset=()=>{
  report=undefined
  $('save').disabled=true
  progress(0)
  results([[],[]])
}
function fail(e){
  if(dead)return
  dead=true
  reset()
  for(const id of controls)$(id).disabled=true
  run.disabled=true
  note.textContent=e.message
}

async function main(){
  if(!navigator.gpu)throw Error('WebGPU is unavailable. Open this file in a WebGPU-enabled browser.')
  const adapter=await navigator.gpu.requestAdapter()
  if(!adapter)throw Error('No WebGPU adapter available.')
  const timestamps=adapter.features.has('timestamp-query')
  const device=await adapter.requestDevice({requiredFeatures:timestamps?['timestamp-query']:[]})
  const {vendor,architecture,description,isFallbackAdapter}=adapter.info
  const info={vendor,architecture,description,isFallbackAdapter,timestamps}
  $('device').textContent=[vendor,description||architecture,isFallbackAdapter?'Fallback':'',timestamps?'GPU timers':'Queue timing'].filter(Boolean).join(' · ')
  device.lost.then(()=>fail(Error('Device lost. Reload to reconnect.')))
  device.onuncapturederror=e=>fail(e.error)
  const gpu=canvas.getContext('webgpu'),format=navigator.gpu.getPreferredCanvasFormat()
  const src=GPUTextureUsage.COPY_SRC,dst=GPUBufferUsage.COPY_DST,read=GPUBufferUsage.MAP_READ
  gpu.configure({device,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_DST})
  // Present and read back after timing, never in the measured interval.
  let texture,buffer
  function resize(width=Number($('width').value)){
    texture?.destroy()
    buffer?.destroy()
    canvas.width=size.width=width
    canvas.height=size.height=size.width*5/8
    texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|src})
    buffer=device.createBuffer({size:size.width*size.height*4,usage:dst|read})
  }
  resize(192)
  const total=144*4
  const querySet=timestamps&&device.createQuerySet({type:'timestamp',count:total})
  const resolve=timestamps&&device.createBuffer({size:total*8,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
  const times=timestamps&&device.createBuffer({size:total*8,usage:dst|read})
  // Submit before setting up the other build. Some drivers defer expensive
  // work to the first draw. Keep this measurement independent of the sweep.
  let pose=scene0.camera(0)
  const draws=[],compileMs=[],factories=[factory0,factory1]
  const first=new URLSearchParams(location.search).get('first')==='B'?1:0
  const order=first?'BA':'AB'
  const startup={order,width:size.width,height:size.height,quality:1,totalMs:[],visible:!document.hidden}
  const hide=()=>{if(document.hidden)startup.visible=false}
  document.addEventListener('visibilitychange',hide)
  try{
    for(const i of [first,1-first]){
      note.textContent='Preparing build '+('AB'[i])+'…'
      const start=now()
      const core=factories[i](device,format,size,()=>texture.createView())
      const setup=now()
      draws[i]=await core.compile({...scenes[i],camera:()=>pose})
      compileMs[i]=now()-setup
      draws[i](0,{quality:1})
      await device.queue.onSubmittedWorkDone()
      startup.totalMs[i]=now()-start
      if(dead)return
    }
  }finally{document.removeEventListener('visibilitychange',hide)}
  $('order').textContent=order[0]+' then '+order[1]+(startup.visible?'':' · tab hidden during startup')
  $('startup').textContent=startup.totalMs.map((t,i)=>'AB'[i]+'  '+ms(t)+' ms').join('    /    ')
  $('reverse').onclick=()=>{location.search='?first='+order[1]}
  const quality=()=>Number($('quality').value)
  const ready=()=>device.queue.onSubmittedWorkDone()
  async function copy(show,check){
    const cmd=device.createCommandEncoder()
    if(show)cmd.copyTextureToTexture({texture},{texture:gpu.getCurrentTexture()},size)
    if(check)cmd.copyTextureToBuffer({texture},{buffer,bytesPerRow:size.width*4},size)
    device.queue.submit([cmd.finish()])
    if(!check)return ready()
    await buffer.mapAsync(GPUMapMode.READ)
    try{return new Uint8Array(buffer.getMappedRange().slice(0))}
    finally{buffer.unmap()}
  }
  let busy=false,dirty=false
  async function preview(){
    dirty=true
    if(busy||running||dead)return
    busy=true
    try{
      do{
        dirty=false
        const t=Number($('time').value)
        $('stamp').textContent=t.toFixed(2)+' s'
        if(size.width!==Number($('width').value))resize()
        pose=scene0.camera(t)
        draws[Number($('view').value)](t,{quality:quality()})
        await copy(true,false)
      }while(dirty&&!running&&!dead)
    }finally{busy=false}
  }
  async function compare(){
    reset()
    const n=Number($('pairs').value),samples=[[],[]],drift={frames:0,max:0,changedBytes:0,firstTime:null}
    const check=()=>{if(cancelled||document.hidden||dead)throw Error('Run cancelled. Keep this window visible.')}
    note.textContent='Warming both pipelines…'
    await ready()
    if(size.width!==Number($('width').value))resize()
    for(let i=-3;i<n;i++){
      const t=scene0.duration*(i<0?(i+3)/3:i/n)
      pose=scene0.camera(t)
      let previous
      for(const j of i%2?[1,0]:[0,1]){
        check()
        const idx=4*i+2*j
        const timestampWrites=timestamps&&i>=0?{querySet,beginningOfPassWriteIndex:idx,endOfPassWriteIndex:idx+1}:undefined
        const start=now()
        draws[j](t,{quality:quality(),timestampWrites})
        await ready()
        const wall=now()-start
        check()
        if(i<0)continue
        samples[j].push({t,wall})
        const bytes=await copy(j===Number($('view').value),true)
        check()
        if(previous){
          let changed=0
          for(let k=0;k<bytes.length;k++){
            if(bytes[k]===previous[k])continue
            changed++
            drift.max=Math.max(drift.max,Math.abs(bytes[k]-previous[k]))
          }
          if(changed){
            drift.frames++
            drift.firstTime??=t
            drift.changedBytes+=changed
          }
        }
        previous=bytes
      }
      if(i<0)continue
      $('time').value=t
      $('stamp').textContent=t.toFixed(2)+' s'
      note.textContent='Comparing pair '+(i+1)+' of '+n
      progress((i+1)/n)
      results(samples,drift)
    }
    if(timestamps){
      const cmd=device.createCommandEncoder()
      cmd.resolveQuerySet(querySet,0,n*4,resolve,0)
      cmd.copyBufferToBuffer(resolve,0,times,0,n*32)
      device.queue.submit([cmd.finish()])
      await times.mapAsync(GPUMapMode.READ)
      try{
        const data=new BigUint64Array(times.getMappedRange())
        samples.forEach((list,j)=>list.forEach((s,i)=>{
          const k=4*i+2*j,duration=Number(data[k+1]-data[k])/1e6
          s.gpu=duration>0?duration:null
        }))
      }finally{times.unmap()}
    }
    check()
    const pairedQueueRatio=results(samples,drift)
    report={scene:title,pairedQueueRatio,adapter:info,builds,compileMs,startup,size:{...size},quality:quality(),warmup:3,samples,drift}
    $('save').disabled=false
    note.textContent=n+' pairs complete · '+pairedQueueRatio.count+' valid queue ratios'
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelled=true})
  run.onclick=async()=>{
    if(dead)return
    if(running){cancelled=true;return}
    cancelled=false
    running=true
    for(const id of controls)$(id).disabled=true
    run.textContent='Cancel'
    try{await compare()}
    catch(e){reset();if(!dead)note.textContent=e.message}
    finally{
      running=false
      for(const id of controls)$(id).disabled=dead
      run.textContent='Compare builds'
    }
  }
  $('save').onclick=()=>{
    if(dead||!report)return
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
    link.download='three-sdf-pairs.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  for(const id of controls)$(id).oninput=()=>{
    if(dead||running)return
    if(['pairs','width','quality'].includes(id)){reset();note.textContent='Ready'}
    preview().catch(fail)
  }
  await preview()
  if(!dead){
    for(const id of controls)$(id).disabled=false
    run.disabled=false
    note.textContent='Ready'
  }
}
main().catch(fail)
