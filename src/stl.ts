import {Solid} from './index.js'
import {bakeMesh, type DistanceGrid, type TriangleMesh, type SamplingOptions} from './stl-kernel.js'
export {bakeMesh}
export type {DistanceGrid,TriangleMesh,GridLayout,SamplingOptions} from './stl-kernel.js'

function literal(x:number){
  if(!Number.isFinite(Math.fround(x))) throw RangeError('Expected finite coordinates')
  return /[.e]/.test(String(x))?String(x):x+'.0'
}

/** Construct a reusable solid from a sampled grid. Snapshot the data so a
 * transferred ArrayBuffer or an application edit cannot change the graph. */
export function fromGrid({size,origin,spacing,distances}:DistanceGrid) {
  if(size.length!==3||origin.length!==3||![...size].every(n=>Number.isInteger(n)&&n>=2&&n<=164)||
      ![...origin].every(Number.isFinite)||!Number.isFinite(spacing)||!(Math.fround(spacing)>0))
    throw RangeError('Invalid grid dimensions')
  // Float32 can collapse an interior interval even when both ends are distinct.
  const step=Math.fround(spacing)
  for(let axis=0;axis<3;axis++){
    const start=Math.fround(origin[axis])
    let last=start
    for(let i=1;i<size[axis];i++){
      const next=Math.fround(start+Math.fround(step*i))
      if(!Number.isFinite(next)||next<=last)
        throw RangeError('Grid spacing exceeds float32 precision. Recenter the mesh before conversion.')
      last=next
    }
  }
  const [nx,ny,nz]=size
  if(!(distances instanceof Float32Array)||distances.length!==nx*ny*nz) throw RangeError('Invalid sample count')
  // Keep a private, vec4-aligned snapshot. Avoid millions of boxed values
  // on the host when a worker hands back a high-resolution grid.
  const samples=new Float32Array(Math.ceil(distances.length/4)*4)
  samples.set(distances)
  // Partial derivatives of trilinear interpolation are convex combinations
  // of edge slopes. Bound each component even for a caller-supplied grid.
  let dx=0,dy=0,dz=0,i=0
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++){
    const end=i+nx
    // On a boundary face check the whole row. Else check just its ends.
    const step=!y||!z||y===ny-1||z===nz-1 ? 1 : nx-1
    for(let j=i;j<end;j+=step) if(samples[j]<=0 && Number.isFinite(samples[j]))
      throw RangeError('Grid needs a positive exterior border')
    // Missing neighbors compare the sample to itself.
    const row=y?nx:0,plane=z?nx*ny:0
    let left=samples[i]
    for(;i<end;i++) {
      const d=samples[i]
      dx=Math.max(dx,Math.abs(d-left))
      dy=Math.max(dy,Math.abs(d-samples[i-row]))
      dz=Math.max(dz,Math.abs(d-samples[i-plane]))
      left=d
    }
  }
  // Every sample participates in an X difference. Math.max preserves NaN
  // and infinity, so one check catches non-finite values anywhere in the grid.
  if(!Number.isFinite(dx)) throw RangeError('Invalid grid distance')
  const gain=literal(1/Math.max(1,Math.hypot(dx,dy,dz)/spacing))
  const start='vec3f('+Array.from(origin,literal)+')',s=literal(spacing)
  const last='vec3f('+Array.from(size,v=>literal(v-1))+')'
  return new Solid((ctx,p,paint)=>{
    if(!ctx.store) throw Error('Grid solids require compile() or defineScene()')
    const offset=(ctx.store.immutable?.(samples)??ctx.store(samples))*4
    const bind=(expression:string)=>ctx.bind(expression,true)
    const v=bind('('+p+'-'+start+')/'+s)
    const c=bind('clamp('+v+',vec3f(0.),'+last+')')
    const cell=bind('vec3u(min('+c+','+last+'-1.))')
    const u=bind(c+'-vec3f('+cell+')')
    const row=bind(offset+'u+'+cell+'.x+'+nx+'u*('+cell+'.y+'+ny+'u*'+cell+'.z)')
    function load(index:number) {
      const i=bind(row+'+'+index+'u')
      return ctx.table+'['+i+'/4u]['+i+'%4u]'
    }
    const pair=(index:number)=>'mix('+load(index)+','+load(index+1)+','+u+'.x)'
    const plane=(index:number)=>'mix('+pair(index)+','+pair(index+nx)+','+u+'.y)'
    const d=bind('mix('+plane(0)+','+plane(nx*ny)+','+u+'.z)*'+gain)
    // The sampling box contains the whole zero set. Its signed distance
    // accelerates rays outside without clamping negative values inside.
    const bound=bind('sdBox(('+v+'-'+last+'*.5)*'+s+','+last+'*(.5*'+s+'))')
    return ctx.bind('vec2f(max('+bound+','+d+'),'+literal(ctx.paint(paint))+')')
  })
}

export function fromMesh(mesh:TriangleMesh,options?:SamplingOptions) {
  return fromGrid(bakeMesh(mesh,options))
}

/** Binary STL contains 80 header bytes, then count and 50 bytes per face.
 * Ignore supplied normals and attribute words. Validation occurs at bake time. */
export function readBinarySTL(buffer:ArrayBuffer):TriangleMesh {
  const view=new DataView(buffer)
  if(view.byteLength<84) throw RangeError('Expected a binary STL file')
  const count=view.getUint32(80,true)
  if(count<4||view.byteLength!==84+count*50) throw RangeError('Invalid binary STL triangle count')
  const positions=new Float32Array(count*9)
  for(let i=0;i<count;i++) for(let j=0;j<9;j++)
    positions[i*9+j]=view.getFloat32(96+50*i+4*j,true)
  return {positions}
}
