// Browser and native captures use the same sampling limits and shutter units.
export const lensOptions={samples:{type:'string'},shutter:{type:'string'}}

export function sampling({samples='1',shutter='0'}){
  const count=Number(samples),degrees=Number(shutter)
  if(!Number.isInteger(count)||count<1||count>64) throw Error('Expected 1–64 samples per frame')
  if(!shutter.trim()||!(degrees>=0&&degrees<=360)||degrees>0&&count===1)
    throw Error('Use a shutter angle from 0 to 360 degrees and at least two samples for motion')
  return {samples:count,shutter:degrees}
}
