import type { TableBinding } from './graph.js'

/** Create one synchronizer per destination buffer. Offsets and lengths use
 * floats throughout. Each consumer can skip frames independently. */
export function createTableSync(tables:readonly TableBinding[],capacity:number) {
  if(!Number.isSafeInteger(capacity)||capacity<0) throw RangeError('Invalid geometry buffer capacity')
  const seen=new Map<TableBinding,number>()
  return (write:(offset:number,values:Float32Array)=>void)=>{
    let changed=false
    for(const table of tables) {
      const {offset,length,source}=table
      const version=source.version, before=seen.get(table)
      if(before===version) continue
      const rows=source.data
      if(!Number.isInteger(offset)||offset<0||length!==rows.length||offset+length>capacity)
        throw RangeError('Geometry table shape changed')
      const ranges=before===undefined ? undefined : source.changesSince?.(before)
      if(!ranges) {
        write(offset,rows)
        changed=true
      } else for(const {offset:start,length:n} of ranges) {
        if(!Number.isInteger(start)||!Number.isInteger(n)||n<0||start<0||start+n>length)
          throw RangeError('Invalid geometry update range')
        if(n) {
          write(offset+start,rows.subarray(start,start+n))
          changed=true
        }
      }
      seen.set(table,version)
    }
    return changed
  }
}
