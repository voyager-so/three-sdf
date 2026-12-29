import type {DistanceGrid,TriangleMesh,SamplingOptions} from './stl-kernel.js'
import type {ExtractOptions} from './contour.js'
import type {MeshJob} from './stl-worker.js'

// The build embeds the bundled worker so file:// players work offline.
declare const WORKER_SOURCE:string

export interface BakeOptions extends SamplingOptions {
  signal?:AbortSignal
  /** Fraction of completed Z slices in (0, 1]. */
  onProgress?:(fraction:number)=>void
}

/** Bake on a browser worker. The caller retains ownership of the input arrays.
 * Requires permission to create blob workers. Abort terminates the worker. */
export function bakeMeshAsync(mesh:TriangleMesh, {resolution,layout,signal,onProgress}:BakeOptions={}):Promise<DistanceGrid> {
  return run({mesh,resolution,layout},signal,onProgress)
}

/** Extract and encode binary STL on a worker. The grid stays usable by the caller. */
export function writeGridSTLAsync(grid:DistanceGrid,{signal,smooth,method}:ExtractOptions & {signal?:AbortSignal}={}):Promise<ArrayBuffer> {
  return run({grid,smooth,method},signal)
}

async function run<T extends MeshJob>(request:T,signal?:AbortSignal,onProgress?:BakeOptions['onProgress']) {
  type Result=T extends {grid:DistanceGrid}?ArrayBuffer:DistanceGrid
  signal?.throwIfAborted()
  const url=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}))
  let worker:Worker|undefined
  let abort:(()=>void)|undefined
  try {
    const fallback='grid' in request?'writeBinarySTL(extractMesh(grid))':'bakeMesh'
    const failure=(cause:unknown,message='Unable to start mesh worker')=>
      new Error(message+'. Check CSP worker-src blob: or use synchronous '+fallback+'.',{cause})
    try { worker=new Worker(url) }
    catch(error){throw failure(error)}
    const job=worker
    return await new Promise<Result>((resolve,reject)=>{
      abort=()=>reject(signal?.reason)
      signal?.addEventListener('abort',abort,{once:true})
      job.onerror=event=>reject(failure(event,event.message||undefined))
      job.onmessageerror=()=>reject(Error('Invalid mesh worker response'))
      job.onmessage=({data}:MessageEvent<{error:string}|{result:Result}|{progress:number}>)=>{
        if('error' in data) reject(new RangeError(data.error))
        else if('result' in data) resolve(data.result)
        else {
          try { onProgress?.(data.progress) }
          catch(error) { reject(error) }
        }
      }
      if('grid' in request){
        const {origin,size,spacing,distances}=request.grid
        if(!(distances instanceof Float32Array)) throw RangeError('Invalid grid distances')
        // Transfer a private snapshot of just the view, even for a subarray.
        const copy=new Float32Array(distances)
        job.postMessage({method:request.method,smooth:request.smooth,grid:{origin,size,spacing,distances:copy}},[copy.buffer])
      } else {
        const {positions,indices}=request.mesh
        const {resolution,layout}=request
        // Do not clone a previous grid's sample buffer or application metadata.
        job.postMessage({mesh:{positions,indices},resolution,layout:layout&&{
          origin:layout.origin,size:layout.size,spacing:layout.spacing
        }})
      }
    })
  } finally {
    if(abort) signal?.removeEventListener('abort',abort)
    worker?.terminate()
    URL.revokeObjectURL(url)
  }
}
