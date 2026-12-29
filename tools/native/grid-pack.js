// CPU preparation only. No triangle bake, shader compilation or GPU upload.
// Use a padded cubic grid like bakeMesh and retain the default brush table.
import assert from 'node:assert/strict'
import {editable} from '../../dist/index.js'
import {fromGrid} from '../../dist/stl.js'

function sphereGrid(resolution){
  const n=resolution+4,half=(n-1)/2
  const distances=new Float32Array(n**3)
  for(let z=0,i=0;z<n;z++) for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const r=Math.sqrt((x-half)**2+(y-half)**2+(z-half)**2)
    distances[i++]=(r-resolution/2)/resolution
  }
  const start=-half/resolution
  return {size:[n,n,n],spacing:1/resolution,origin:[start,start,start],distances}
}

function measure(grid){
  const start=performance.now()
  const solid=fromGrid(grid)
  const ready=performance.now()
  const {shapeData,tables}=editable(solid).solid.compile()
  const end=performance.now()
  assert.equal(tables[0].offset,grid.distances.length)
  assert.equal(shapeData.length,tables[0].offset+tables[0].length)
  assert.equal(shapeData[0],grid.distances[0])
  return {fromGridMs:ready-start,editablePackMs:end-ready,totalMs:end-start}
}

for(const resolution of [60,96,160]){
  const grid=sphereGrid(resolution)
  for(let i=0;i<4;i++) measure(grid)
  const samples=Array.from({length:15},()=>measure(grid))
  const medians=Object.fromEntries(Object.keys(samples[0]).map(k=>
    [k,Number(samples.map(row=>row[k]).sort((a,b)=>a-b)[7].toFixed(2))]))
  console.log({resolution,gridBytes:grid.distances.byteLength,...medians})
}
