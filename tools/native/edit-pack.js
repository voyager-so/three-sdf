// Benchmark only the CPU work needed to prepare changed rows. No GPU required.
// Grow the history continuously to cover many different tail lengths.
import {box, editable} from '../../dist/index.js'

const [frames=129,...counts]=process.argv.slice(2).map(Number)
if(!counts.length) counts.push(512,5000,10000,60000)
const warmup=16
if(!Number.isSafeInteger(frames) || frames<1 ||
   counts.some(n=>!Number.isSafeInteger(n) || n<0 || n+frames+warmup>65536))
  throw RangeError('Expected frames and initial counts within editor capacity')

for(const initial of counts) {
  const model=editable(box(2,2,2),{capacity:initial+frames+warmup})
  function drill(i){
    model.carve([Math.cos(i*2.4),Math.sin(i*2.4),.98],.02)
  }
  for(let i=0;i<initial;i++) drill(i)
  const {source}=model.solid.compile().tables[0]
  const times=[], bytes=[]
  for(let i=0;i<warmup+frames;i++){
    const before=source.version
    const start=performance.now()
    drill(initial+i)
    const rows=source.data
    const ranges=source.changesSince?.(before)
    const elapsed=performance.now()-start
    if(i<warmup) continue
    times.push(elapsed)
    bytes.push(ranges ? ranges.reduce((sum,r)=>sum+4*r.length,0) : rows.byteLength)
  }
  times.sort((a,b)=>a-b)
  bytes.sort((a,b)=>a-b)
  const p=percentile=>Number(times[Math.ceil(frames*percentile)-1].toFixed(4))
  console.log({initial,frames,p50Ms:p(.5),p95Ms:p(.95),maxMs:p(1),
    medianUploadBytes:bytes[Math.ceil(frames*.5)-1],maxUploadBytes:bytes.at(-1)})
}
