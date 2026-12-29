import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sampleGrid} from '../dist/extract.js'
import {sphere} from '../dist/index.js'

test('grid sampling rejects malformed and collapsed coordinates before accessing the device',async()=>{
  for(const bad of [{radius:0},{radius:[1,1]},{radius:[1,Infinity,1]},{radius:[0,1,1]},
    {radius:[-1,1,1]},{radius:[1,1,NaN]},{radius:-1},{radius:1e-48},{time:NaN},{values:[1,2,3,4,5]},
    {resolution:9.5},{resolution:161},{center:[1,2]},{center:[1,2,NaN]},
    {center:[8388611,0,0],radius:3,resolution:8}]){
    await assert.rejects(sampleGrid(null,sphere(1),{radius:1.5,...bad}),RangeError)
  }
  await assert.rejects(sampleGrid(undefined,sphere(1),{radius:1.5}),/initialized WebGPU GPUDevice/)
})

test('cancelling during compilation prevents dispatch and allocation',async()=>{
  const task=new AbortController()
  const device={
    limits:{maxStorageBufferBindingSize:1e8,maxBufferSize:1e8},
    createShaderModule:()=>({}),
    createComputePipelineAsync:async()=>({})
  }
  const promise=sampleGrid(device,sphere(1),{radius:2,signal:task.signal})
  task.abort()
  await assert.rejects(promise,{name:'AbortError'})
  await assert.rejects(sampleGrid(null,sphere(1),{radius:2,signal:task.signal}),{name:'AbortError'})
})
