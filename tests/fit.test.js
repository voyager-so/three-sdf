import test from 'node:test'
import assert from 'node:assert/strict'
import {bakeMesh} from '../dist/stl.js'
import {fitImport} from '../examples/player/fit.js'

test('Relic preserves the import sample budget across aspect ratios and axis orders',()=>{
  const ratios=[.0001,.01,.1,.25,.5,.7,.9,.95,.9999999,1]
  for(const y of ratios)for(const z of ratios)for(let k=0;k<3;k++){
    const sides=[1,y,z]
    sides.push(...sides.splice(0,k))
    const p=new Float32Array([0,0,0,...sides])
    const n=fitImport(p)
    assert.ok(Number.isInteger(n)&&n>=60&&n<=160)
    const span=sides.map((_,i)=>p[i+3]-p[i])
    const step=Math.max(...span)/n
    const samples=span.reduce((count,d)=>count*(4+Math.min(n,Math.ceil(d/step))),1)
    assert.ok(samples<=64**3)
    if(y>.999&&z>.999) assert.equal(n,60)
    if(y<.1&&z<.1) assert.equal(n,160)
  }
})

test('Relic retains both thin end walls of a translated hollow part',()=>{
  const corners=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],
    [-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]
  const faces=[0,1,2,2,3,0,4,5,6,6,7,4,0,1,5,5,4,0,3,2,6,6,7,3,0,3,7,7,4,0,1,2,6,6,5,1]
  const shell=d=>faces.flatMap(i=>corners[i].map((s,k)=>4+k+s*([3,.3,.2][k]-d)))
  const positions=new Float32Array([...shell(0),...shell(.04)])
  const resolution=fitImport(positions)
  assert.equal(resolution,160)
  assert.ok(Math.abs(Math.hypot(...positions.slice(0,3))-1.77)<1e-6)
  function section(n){
    const {size:[x,y,z],distances,origin,spacing}=bakeMesh({positions},{resolution:n})
    for(const [k,size] of [x,y,z].entries()) assert.ok(Math.abs(origin[k]+(size-1)*spacing/2)<1e-6)
    const row=x*(Math.floor(y/2)+y*Math.floor(z/2))
    return distances.slice(row,row+x)
  }
  assert.ok(section(60).every(d=>d>0),'the previous bake missed the end walls')
  const line=section(resolution)
  assert.ok(line[2]<0&&line.at(-3)<0&&line[line.length/2]>0)
})
