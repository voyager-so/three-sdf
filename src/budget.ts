/** Measure isolated submit-to-completion latency. Presentation and display
 * sync are excluded. Compile before measuring, keep resolution fixed and stop
 * other work on the same queue for the duration of the run. */
export async function measureFrames(
  queue: Pick<GPUQueue,'onSubmittedWorkDone'>,
  draw:(phase:number)=>void,
  options:{
    samples?:number
    warmup?:number
    signal?:AbortSignal
    progress?:(count:number,total:number,elapsedMs:number)=>void
  }={}
) {
  const {samples=60,warmup=6,signal,progress}=options
  if(!Number.isSafeInteger(samples)||samples<1||!Number.isSafeInteger(warmup)||warmup<0)
    throw RangeError('Invalid sample count')
  signal?.throwIfAborted()
  const times:number[]=[]
  await queue.onSubmittedWorkDone()
  for(let i=-warmup;i<samples;i++) {
    signal?.throwIfAborted()
    const start=performance.now()
    draw(i<0?(i+warmup)/warmup:i/samples)
    await queue.onSubmittedWorkDone()
    const elapsed=performance.now()-start
    signal?.throwIfAborted()
    if(i>=0) {
      times.push(elapsed)
      progress?.(times.length,samples,elapsed)
    }
  }
  signal?.throwIfAborted()
  times.sort((a,b)=>a-b)
  return {samples,p50:times[Math.ceil(.5*samples)-1],p95:times[Math.ceil(.95*samples)-1]}
}
