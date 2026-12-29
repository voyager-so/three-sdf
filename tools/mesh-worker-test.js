// Run after build. No GPU required.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { serve } from './serve.js'

const browser=await chromium.launch({executablePath:process.env.CHROME})
const {server,url}=await serve()
try {
  const page=await browser.newPage()
  await page.goto(url+'/tools/blank.html')
  const result=await page.evaluate(async()=>{
    const {bakeMeshAsync,writeGridSTLAsync}=await import('/dist/stl-async.js')
    const {bakeMesh}=await import('/dist/stl.js')
    const {extractMesh,writeBinarySTL}=await import('/dist/extract.js')
    const mesh={
      // Asset metadata outside the TriangleMesh contract need not be cloneable.
      onLoad(){},
      positions:new Float32Array([1,1,1, 1,-1,-1, -1,1,-1, -1,-1,1]),
      indices:new Uint16Array([0,1,2, 1,2,3, 2,3,0, 3,0,1])
    }
    const resolution=44
    const reference=bakeMesh(mesh,{resolution})
    let progress=[],beats=0
    const timer=setInterval(()=>beats++,1)
    const worker=await bakeMeshAsync(mesh,{resolution,onProgress:f=>progress.push(f)})
    clearInterval(timer)
    const error=async promise=>{
      try { await promise }
      catch(e){return e.name}
      return 'succeeded'
    }
    // Passing a previous grid only needs its spatial layout.
    const layout={...reference,get distances(){throw Error('Old samples requested')},onLoad(){}}
    const smaller={...mesh,positions:mesh.positions.map(x=>x*.75)}
    const fixed=await bakeMeshAsync(smaller,{layout})
    const clipped=await error(bakeMeshAsync(mesh,{layout:{...fixed,origin:[0,0,0]}}))
    const same=bakeMesh(smaller,{layout})
    const cancel=new AbortController()
    let calls=0
    const cancelled=await error(bakeMeshAsync(mesh,{resolution:100,signal:cancel.signal,
      onProgress:()=>{calls++;cancel.abort()}}))
    const beforeStart=await error(bakeMeshAsync(mesh,{signal:cancel.signal}))
    const invalid=await error(bakeMeshAsync({positions:[]}))
    const callback=await error(bakeMeshAsync(mesh,{onProgress:()=>{throw new TypeError()}}))
    // Snapshot just the grid view. A host edit after dispatch must not
    // change the result, nor may posting the job detach the backing array.
    const expected=new Uint8Array(writeBinarySTL(extractMesh(reference)))
    const backing=new Float32Array(worker.distances.length+2).fill(NaN)
    const distances=backing.subarray(1,-1)
    distances.set(worker.distances)
    const exporting=writeGridSTLAsync({...worker,distances,onLoad(){}})
    distances[0]=-1
    const stl=await exporting
    const stop=new AbortController()
    const interrupted=writeGridSTLAsync(worker,{signal:stop.signal})
    stop.abort()
    const aborted=await error(interrupted)
    const skipped=await error(writeGridSTLAsync(worker,{signal:stop.signal}))
    const badGrid=await error(writeGridSTLAsync({...worker,distances}))
    const retry=await writeGridSTLAsync(worker)
    const cubes=new Uint8Array(await writeGridSTLAsync(worker,{method:'cubes'}))
    const referenceCubes=new Uint8Array(writeBinarySTL(extractMesh(reference,{method:'cubes'})))
    const smoothed=new Uint8Array(await writeGridSTLAsync(worker,{smooth:true}))
    const referenceSmooth=new Uint8Array(writeBinarySTL(extractMesh(reference,{smooth:true})))
    const matches=file=>file instanceof ArrayBuffer&&file.byteLength===expected.length&&
      new Uint8Array(file).every((v,i)=>v===expected[i])
    return {
      fixed:fixed.distances.length===same.distances.length&&fixed.distances.every((x,i)=>x===same.distances[i]),
      cubes:cubes.length===referenceCubes.length && cubes.every((v,i)=>v===referenceCubes[i]) && !matches(cubes.buffer),
      clipped,filtered:smoothed.length===referenceSmooth.length && smoothed.every((v,i)=>v===referenceSmooth[i]) && !matches(smoothed.buffer),
      exported:matches(stl)&&matches(retry)&&distances[0]===-1,
      aborted,skipped,badGrid,
      owned:mesh.positions.length===12&&mesh.indices.length===12,
      equal:worker.distances instanceof Float32Array &&
        worker.distances.length===reference.distances.length &&
        worker.distances.every((x,i)=>x===reference.distances[i]) &&
        worker.spacing===reference.spacing &&
        ['origin','size'].every(k=>worker[k].every((x,i)=>x===reference[k][i])),
      monotone:progress.length===worker.size[2]&&progress.every((x,i)=>x===(i+1)/progress.length),
      beats,calls,cancelled,beforeStart,invalid,callback
    }
  })
  const {beats,...checks}=result
  assert.ok(beats>0,'host event loop should remain active')
  assert.deepEqual(checks,{fixed:true,cubes:true,clipped:'RangeError',filtered:true,exported:true,aborted:'AbortError',skipped:'AbortError',badGrid:'RangeError',
    owned:true,equal:true,monotone:true,calls:1,
    cancelled:'AbortError',beforeStart:'AbortError',invalid:'RangeError',callback:'TypeError'})
  const blocked=await page.evaluate(async()=>{
    const {bakeMeshAsync,writeGridSTLAsync}=await import('/dist/stl-async.js')
    const meta=document.createElement('meta')
    meta.httpEquiv='Content-Security-Policy'
    meta.content="worker-src 'self'"
    document.head.append(meta)
    return Promise.all([bakeMeshAsync({}),writeGridSTLAsync({distances:new Float32Array(1)})]
      .map(job=>job.catch(error=>error.message)))
  })
  assert.match(blocked[0],/CSP.*blob:.*bakeMesh/)
  assert.match(blocked[1],/CSP.*blob:.*writeBinarySTL/)
  console.log('Mesh worker matched synchronous grid and binary STL, host timer ticks:',beats)
} finally {
  await browser.close()
  server.close()
}
