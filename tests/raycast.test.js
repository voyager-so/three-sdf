import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sphere} from '../dist/index.js'
import {createRaycaster} from '../dist/raycast.js'

const ray={origin:[0,0,3],direction:[0,0,-1]}
const outside={...ray,origin:[4,0,3]}
const compileOnly={
  createShaderModule:()=>({}),
  createComputePipelineAsync:async()=>({getBindGroupLayout:()=>({})})
}

test('a batch validates all inputs and rejects slab misses before GPU allocation',async()=>{
  const cast=await createRaycaster(compileOnly,sphere(1),{radius:2})
  for(const invalid of [
    null,Array(2),[ray,{}],[ray,{...ray,origin:[1,2]}],[ray,{...ray,origin:[1e40,0,3]}],
    [outside,{...ray,direction:[0,0,0]}],[{...ray,direction:[NaN,0,1]}],Array(1025).fill(ray)
  ]) await assert.rejects(cast.batch(invalid),RangeError)
  await assert.rejects(cast.batch([],{time:NaN}),RangeError)
  await assert.rejects(cast.batch([ray],{values:[1,2,3,4,5]}),RangeError)
  await assert.rejects(cast.batch([outside],{values:[Infinity]}),RangeError)
  await assert.rejects(cast.batch([ray,{...ray,origin:[0,0,1e25]}]),/precision/)
  assert.deepEqual(await cast.batch([]),[])
  assert.deepEqual(await cast.batch([outside,outside]),[null,null])
  cast.dispose()
  await assert.rejects(cast.batch([]),/disposed/i)
})

test('a compacted ray batch uses one dispatch and one exact-size readback',async t=>{
  // Exercise the host command sequence only. Native checks cover real WGSL results.
  for(const name of ['GPUBufferUsage','GPUMapMode']) if(!(name in globalThis)){
    globalThis[name]={}
    t.after(()=>{delete globalThis[name]})
  }
  const reads=[],dispatches=[],buffers=new Set()
  let submissions=0
  const device={
    ...compileOnly,
    createBindGroup:()=>({}),
    queue:{writeBuffer(){},submit(){submissions++}},
    createBuffer({size}){
      const buffer={size,mapAsync:async()=>{reads.push(size)},
        getMappedRange:()=>new ArrayBuffer(size),destroy:()=>buffers.delete(buffer)}
      buffers.add(buffer)
      return buffer
    },
    createCommandEncoder:()=>({
      beginComputePass:()=>({setPipeline(){},setBindGroup(){},end(){},
        dispatchWorkgroups(n){dispatches.push(n)}}),
      copyBufferToBuffer(){},finish(){}
    })
  }
  const cast=await createRaycaster(device,sphere(1),{radius:2})
  const one=cast(ray.origin,ray.direction)
  const many=cast.batch([...Array(1023).fill(ray),outside])
  cast.dispose()
  await one
  const hits=await many
  assert.equal(hits.length,1024)
  assert.equal(hits.at(-1),null)
  assert.equal(submissions,2)
  assert.equal(dispatches.length,2)
  assert.deepEqual(reads,[32,1023*32])
  assert.equal(buffers.size,0)
})
