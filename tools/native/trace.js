// Consume raw RGBA8 diagnostics from render.js --trace. Stdout is JSONL.
// With --heat, send colored RGBA8 frames to stdout and the report to stderr.
import {once} from 'node:events'
import {parseArgs} from 'node:util'
const {positionals,values}=parseArgs({allowPositionals:true,options:{heat:{type:'boolean'}}})
const [w]=positionals,width=Number(w)
if(positionals.length!==1||!Number.isInteger(width)||width<64||width>8192||width%64)
  throw Error('Expected width in multiples of 64, at most 8192, and optional --heat')
const pixels=width*width*5/8
const buffer=Buffer.allocUnsafe(pixels*4)
let frame=0,offset=0
function summarize(){
  const histogram=new Uint32Array(256)
  let hits=0,exhausted=0,late76=0,late144=0,total=0
  for(let i=0;i<buffer.length;i+=4){
    const steps=buffer[i],hit=buffer[i+1],limit=buffer[i+2]
    if((hit&&hit!==255)||(limit&&limit!==255)||hit&&limit||buffer[i+3]!==255||
        (limit&&steps!==255)||(hit&&!steps))throw Error('Expected raw trace pixels')
    histogram[steps]++
    total+=steps
    if(hit) {
      hits++
      if(steps>76)late76++
      if(steps>144)late144++
    }
    if(limit)exhausted++
    if(values.heat) {
      // Primary work runs from navy to cyan. Mark hits beyond the
      // default fast and full budgets in amber and red. Pink is unresolved.
      const c=steps/76
      const rgb=limit?[255,54,202]:hit&&steps>144?[255,32,8]:
        hit&&steps>76?[255,182,34]:[8,Math.min(242,12+206*c),Math.min(250,32+324*c)]
      buffer[i]=rgb[0];buffer[i+1]=rgb[1];buffer[i+2]=rgb[2]
    }
  }
  function percentile(q){
    let target=q*pixels
    return histogram.findIndex(n=>(target-=n)<=0)
  }
  return {frame:frame++,pixels,hits,late76,late144,exhausted,total,p50:percentile(.5),p95:percentile(.95)}
}

for await(const chunk of process.stdin){
  let start=0
  while(start<chunk.length){
    const n=chunk.copy(buffer,offset,start)
    start+=n
    offset+=n
    if(offset===buffer.length){
      const line=JSON.stringify(summarize())
      if(values.heat){
        console.error(line)
        // Never reuse a buffer still owned by the output stream.
        if(!process.stdout.write(Buffer.from(buffer)))await once(process.stdout,'drain')
      } else console.log(line)
      offset=0
    }
  }
}
if(offset||!frame)throw Error('Missing or incomplete trace frame')
