// A single measured Nocturne gesture, played back on a moving camera.
// The handoff from slow motion to real time follows the falling crowns.
import {createNocturne} from './nocturne.js'

export default {
  title:'Aftershock · Three.js',duration:6,
  controls:[{label:'Dolly',min:.75,max:1.18,value:1},
    {label:'Next cut width',min:.65,max:1.18,value:.77}],
  async mount(device,canvas){
    const playhead={ms:0}
    const draw=await createNocturne(playhead).mount(device,canvas)
    const {from,to,radius}=draw.actions.sampleCut
    const values=[radius]
    try{
      draw.actions.clear()
      draw.prepare(0,{values})
      if(!await draw.actions.slice(from,to))throw Error('Opening cut missed the skyline')
    }catch(error){
      draw.dispose()
      throw error
    }
    playhead.impact=.913 // Lead the authored impact slightly.
    const pose=render=>(seconds,{width,values:[dolly=1,brush=radius]=[],yaw=0,pitch=0,zoom=1}={})=>{
      const s=(seconds===6?6:seconds%6)-1
      const glide=.5-.5*Math.cos((s+1)*Math.PI/6)
      const u=Math.min(1,Math.max(0,(s-1.61)/1.34))
      const clock=s*(.52+.26*u*u*(3-2*u))
      playhead.ms=1000*clock
      const jolt=Math.max(0,clock-(playhead.impact??Infinity))
      const shock=(1-Math.exp(-120*jolt))*Math.exp(-6*jolt)
      const push=.972+.047*Math.sin(1.15*s-.8)+.103*Math.exp(-(((s-2.085)/.61)**2))+.035*shock
      render(.32*s,{
        width,values:[brush],zoom:zoom*dolly*push,
        yaw:yaw+.063*s+.095*glide-.00636+.006*shock*Math.sin(33*jolt),
        pitch:pitch-.027*s+.016*Math.sin(2*s)+.006*shock*Math.cos(43*jolt)
      })
    }
    const shot=pose(draw)
    shot.prepare=pose(draw.prepare)
    const hint='Pause before 1 s to replace the cut · Drag to orbit'
    let message=hint
    async function record(from,to){
      // Never aim through an already falling tower. Rewinding restores
      // the entire section and keeps the old take intact until a hit.
      if(playhead.impact!==undefined&&playhead.ms>=0){
        message='Rewound · Tap or slice across a floor now'
        return {time:0}
      }
      if(!await draw.actions.slice(from,to)||playhead.impact===undefined)return false
      message='Cut recorded · Replay or scrub through impact'
      return {time:1.96,replay:true}
    }
    shot.actions={
      get hint(){return message},
      fire:(x,y)=>record([x,y],[x,y]),
      slice:record,
      cancelPick:draw.actions.cancelPick,
      clear(){
        draw.actions.clear()
        playhead.impact=undefined
        message='Tap a tower or slice across a floor'
        return {time:0}
      },
      replay(){
        draw.actions.cancelPick()
        if(playhead.impact===undefined)return {time:0}
        message=hint
        return {time:0,replay:true}
      }
    }
    shot.canvas=draw.canvas
    shot.dispose=draw.dispose
    return shot
  }
}
