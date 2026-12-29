import {bakeMesh, type TriangleMesh, type DistanceGrid, type SamplingOptions} from './stl-kernel.js'
import {extractMesh,type ExtractOptions} from './contour.js'
import {writeBinarySTL} from './stl-writer.js'

export type MeshJob=({mesh:TriangleMesh}&SamplingOptions)|({grid:DistanceGrid}&ExtractOptions)

// One job per worker. Transfer the completed grid or binary STL to the host.
self.onmessage=({data}:MessageEvent<MeshJob>)=>{
  try {
    const result='grid' in data ? writeBinarySTL(extractMesh(data.grid,data)) :
      bakeMesh(data.mesh,{
        resolution:data.resolution,layout:data.layout,
        onProgress:progress=>postMessage({progress})
      })
    const buffer=result instanceof ArrayBuffer?result:result.distances.buffer
    postMessage({result},{transfer:[buffer]})
  } catch(error) {
    postMessage({error:error instanceof Error ? error.message : String(error)})
  }
}
