// Keep local filenames, model geometry and browser identifiers out of the report.
export function measurement({scene, hybrid, imported, view, duration, adapter, opening, summary, warmup, frames}) {
  const {width,quality,...camera}=view
  const {vendor,architecture,device,isFallbackAdapter}=adapter??{}
  const within=fps=>frames.filter(ms=>ms<=1000/fps).length
  return {
    format:'three-sdf/queue/1',
    scene,imported,backend:hybrid?'three-webgpu':'webgpu',
    adapter:{vendor,architecture,device,isFallbackAdapter:isFallbackAdapter??null},
    width,height:width*5/8,quality:hybrid?'scene':quality?'full':'fast',
    view:camera,duration,opening,warmup,
    ...summary,within60Hz:within(60),within30Hz:within(30),
    frames:frames.map((elapsedMs,i)=>({seconds:i/frames.length*duration,elapsedMs}))
  }
}

export function clearReport(link) {
  if(link.hasAttribute('href'))URL.revokeObjectURL(link.href)
  link.removeAttribute('href')
  link.hidden=true
}

export function offerReport(link,data) {
  clearReport(link)
  link.download='three-sdf-'+data.scene+'-'+data.width+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.hidden=false
}
