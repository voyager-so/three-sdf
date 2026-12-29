import {sampleGrid} from '../../dist/extract.js'
import {writeGridSTLAsync} from '../../dist/stl-async.js'

// Snapshot before yielding. Subsequent playback or edits cannot alter
// the export. Cancelling after dispatch suppresses worker work and download.
export async function saveModel(device,model,{resolution,method,signal}) {
  const {solid,radius,time,values}=model
  const grid=await sampleGrid(device,solid,{radius,time,values,resolution,signal})
  signal.throwIfAborted()
  const data=await writeGridSTLAsync(grid,{method,signal})
  signal.throwIfAborted()
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([data],{type:'model/stl'}))
  link.download='relic-'+resolution+(method==='cubes'?'-compact':'')+'.stl'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  return new DataView(data).getUint32(80,true)
}
