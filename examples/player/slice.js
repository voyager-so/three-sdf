// Drag endpoints are in the same normalized coordinates used by ray queries.
export function position(canvas,event) {
  const box=canvas.getBoundingClientRect()
  return [2*(event.clientX-box.left)/box.width-1,1-2*(event.clientY-box.top)/box.height]
}
// Pointer capture continues beyond the canvas. Intersect the segment
// with the visible edge without changing the slope of the guide.
export function clipLine(from,to) {
  let t=1
  for(let k=0;k<2;k++){
    if(Math.abs(to[k])>1) t=Math.min(t,(Math.sign(to[k])-from[k])/(to[k]-from[k]))
  }
  return from.map((x,k)=>x+t*(to[k]-x))
}

export function sliceGuide(canvas,svg,panel,hint,cancel) {
  const label=canvas.getAttribute('aria-label')
  const help=()=>enabled?'Slice across a full floor to collapse it · Esc cancels':'Tap a foreground tower to drill · Drag to orbit'
  const line=svg.querySelector('line')
  const [orbit,slice]=panel.querySelectorAll('button')
  let enabled=false,tracking
  function mode(active) {
    cancel()
    enabled=active
    canvas.classList.toggle('cut',enabled)
    canvas.setAttribute('aria-label',enabled?'3D scene. Drag to slice. Tap to drill. Scroll or pinch to zoom.':label)
    if(!panel.hidden)hint.textContent=help()
    orbit.setAttribute('aria-pressed',String(!active))
    slice.setAttribute('aria-pressed',String(active))
  }
  orbit.onclick=()=>mode(false)
  slice.onclick=()=>mode(true)
  function point(n,[x,y]){
    line.setAttribute('x'+n,800*(x+1))
    line.setAttribute('y'+n,500*(1-y))
  }
  function reset(){
    if(!tracking)return
    // Consume the remaining moves for this pointer even after Escape.
    tracking.cancelled=true
    svg.style.display='none'
  }
  return {
    reset,help,
    show(available){
      panel.hidden=!available
      mode(false)
    },
    wants(event){return !panel.hidden&&(enabled||event.shiftKey)},
    begin(event,resume){
      const from=position(canvas,event)
      tracking={id:event.pointerId,from,resume,x:event.clientX,y:event.clientY}
      point(1,from)
      point(2,from)
      svg.style.display='block'
    },
    move(event){
      if(tracking?.id!==event.pointerId)return false
      if(!tracking.cancelled)point(2,position(canvas,event))
      return true
    },
    end(event,tapSlop){
      if(tracking?.id!==event.pointerId)return
      const {from,cancelled,resume,x,y}=tracking
      reset()
      tracking=undefined
      if(cancelled)return
      const tap=Math.hypot(x-event.clientX,y-event.clientY)<tapSlop
      return {from,to:tap?from:clipLine(from,position(canvas,event)),resume}
    }
  }
}
