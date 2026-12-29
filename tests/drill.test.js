import test from 'node:test'
import assert from 'node:assert/strict'
import {localRay} from '../examples/player/drill.js'

const camera={eye:[0,0,6],target:[0,0,0],fov:90}
const close=(a,b)=>a.forEach((value,i)=>assert.ok(Math.abs(value-b[i])<1e-10, value+' vs '+b[i]))

test('gallery picking uses the displayed aspect, zoom and upright screen coordinates',()=>{
  const {origin,direction}=localRay(camera,{zoom:2},[0,0],.5,-1)
  close(origin,camera.eye)
  close(direction,[.4,-.5,-1])
})

test('model-space drills follow the object through orbit and presentation rotations',()=>{
  const turn=Math.PI/2
  const {origin,direction}=localRay(camera,{yaw:turn},[0,turn],0,0)
  close(origin,[0,-6,0])
  close(direction,[0,1,0])
  const tilted=localRay(camera,{pitch:Math.PI/4},[turn,0],0,0)
  close(tilted.origin,[-6*Math.SQRT1_2,6*Math.SQRT1_2,0])
  close(tilted.direction,[Math.SQRT1_2,-Math.SQRT1_2,0])
})
