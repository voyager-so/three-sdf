// Shared by the Three.js shot and its native WebGPU ray-budget check.
import {movablePlane,gyroid} from '../../dist/index.js'
import {driving} from '../../examples/vehicle.js'

export function specimen(){
  const axis=[0,0,1],section=movablePlane(axis)
  const core=gyroid(20,-.59).material('#163038',.64,.14)
  const solid=driving.infill(core,.038).intersect(section.solid.material('#100502',.53,.4))
  return {solid,setDepth:z=>section.set(axis,z)}
}

const pulse=x=>Math.exp(-x*x)
export function scanPose(t,phase,bias){
  const scan=pulse((t-1.38)/.69)+pulse((t-4.68)/.65)
  // Both limits give a stable section throughout playback. The resting
  // value of 1 follows the two authored passes of the scanner.
  const sweep=1.26-(.975+.16*phase)*scan
  const z=bias<1?sweep*(bias-.65)/.35:sweep+(1.34-sweep)*(bias-1)/.18
  const angle=.69-.56*Math.sin(.52*t)+.15*Math.sin(1.11*t)
  const distance=7.48-.92*phase-.37*scan
  const height=.88+.91*scan+.48*Math.cos(t)
  return {z,angle,distance,height}
}
