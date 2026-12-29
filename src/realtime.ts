/** Resolution policy for an existing animation loop. Widths are in physical
 * pixels. This helper never submits work or owns the application's queue. */
export interface FramePacerOptions {
  fps?: number
  initialWidth?: number
  minWidth?: number
}

export function createFramePacer({fps=60,initialWidth=640,minWidth=240}:FramePacerOptions={}) {
  if(!(fps>0 && Number.isFinite(fps) && Number.isFinite(1000/fps)) ||
      ![initialWidth,minWidth].every(w=>Number.isFinite(w)&&w>=1))
    throw RangeError('Expected positive fps and positive widths')
  const budget=1000/fps
  let width=Math.max(initialWidth,minWidth)
  let due=0,start:number|undefined,frames=0,latency:number|undefined,spare=0
  let slow=0,blocked=0,waitingSince:number|undefined,previousWait=0
  return {
    /** Suggested width before the next viewport clamp. */
    get width(){return width},
    /** Call once per animation tick, including ticks with a full queue (busy).
     * Force bypasses the deadline for input. Busy always skips the frame.
     * Returns a pixel width or undefined. Round for your aspect ratio. */
    next(now:number,maxWidth:number,{force=false,busy=false}:{force?:boolean,busy?:boolean}={}):number|undefined {
      if(!Number.isFinite(now)||now<0||!Number.isFinite(maxWidth)||maxWidth<1)
        throw RangeError('Expected a nonnegative timestamp and a positive width')
      if(!force && now+Math.min(1,budget*.05)<due)return
      if(busy){
        if(start!==undefined)waitingSince??=now
        return
      }
      // A single cold draw can block many ticks. Count distinct waits and
      // use the shorter of two consecutive waits to estimate the backlog.
      const wait=now-(waitingSince??now)
      if(wait>0)blocked++
      const backlog=Math.min(wait,previousWait)
      const severe=backlog>1.5*budget
      previousWait=wait
      waitingSince=undefined
      // Charge forced input to the present. Preserve phase on uneven displays.
      due=(start===undefined || (force && now<due) || now-due>=budget ? now : due)+budget
      const limit=Math.floor(maxWidth)
      width=Math.min(limit,Math.max(minWidth,width))
      if(start===undefined)start=now
      else frames++
      if(severe || (frames>=3 && now-start>=650)){
        const ms=(now-start)/frames
        // A 30 Hz display can deliver every frame while missing a 60 Hz
        // target. Require evidence of expensive draws before losing detail.
        const congested=slow>=3 || (blocked ? blocked>Math.max(1,frames*.1) : (latency??0)>Math.max(budget,.95*ms))
        if(severe || (ms>budget*1.12 && congested)){
          // Under severe pressure assume cost scales with pixel count.
          const scale=severe ? Math.sqrt(.8*budget/(budget+backlog)) : .8
          width=Math.min(limit,Math.max(minWidth,width*scale))
          spare=0
        } else if(latency!==undefined && latency<budget*.73){
          if(++spare>=2){
            width=Math.min(limit,width*1.15)
            // Keep one window of credit when comfortably below budget.
            spare=latency<budget*.5 ? 1 : 0
          }
        } else spare=0
        frames=blocked=previousWait=slow=0
        latency=undefined
        start=now
      }
      return Math.min(limit,Math.round(width))
    },
    /** Wall milliseconds from before draw until queue completion. */
    completed(elapsedMs:number) {
      if(!Number.isFinite(elapsedMs)||elapsedMs<0)throw RangeError('Invalid frame time')
      // RAF may be throttled by presentation before the queue ever fills.
      slow=elapsedMs>1.5*budget ? slow+1 : 0
      latency=.85*(latency??budget)+.15*elapsedMs
    }
  }
}
