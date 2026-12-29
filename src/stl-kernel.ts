// CPU-only triangle sampler. A worker can run bakeMesh and transfer the result.
import type {Vec3} from './index.js'

export interface TriangleMesh {
  /** Flat xyz coordinates. Unindexed inputs use three consecutive vertices per face. */
  positions:ArrayLike<number>
  indices?:ArrayLike<number>
}
export interface GridLayout {
  origin:Vec3
  size:Vec3
  spacing:number
}
export interface DistanceGrid extends GridLayout {
  /** X changes fastest. Values are signed distances in scene units. */
  distances:Float32Array
}

type Face = {
  points:[Vec3,Vec3,Vec3]
  normal:Vec3
  invNorm2:number
  edges:[Vec3,Vec3,Vec3]
  lo:Vec3
  hi:Vec3
}
function sub(a:Vec3,b:Vec3):Vec3 {return [a[0]-b[0],a[1]-b[1],a[2]-b[2]]}
function dot(a:Vec3,b:Vec3){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]}
function cross(a:Vec3,b:Vec3):Vec3 {
  return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
}
function xyz(fn:(i:number)=>number):Vec3 {return [fn(0),fn(1),fn(2)]}
function face(a:Vec3,b:Vec3,c:Vec3):Face {
  const edges:[Vec3,Vec3,Vec3]=[sub(b,a),sub(c,b),sub(a,c)]
  const n=cross(edges[0],edges[1])
  const norm2=dot(n,n)
  if(!norm2) throw RangeError('Degenerate triangle')
  return {points:[a,b,c],edges,normal:n,invNorm2:1/norm2,
    lo:xyz(k=>Math.min(a[k],b[k],c[k])),hi:xyz(k=>Math.max(a[k],b[k],c[k]))}
}

// Closest projection is either on the face or on one of the three segments.
function squaredDistance(f:Face,p:Vec3){
  let inside=true, best=Infinity
  for(let i=0;i<3;i++){
    const a=f.points[i],e=f.edges[i],n=f.normal
    const x=p[0]-a[0],y=p[1]-a[1],z=p[2]-a[2]
    if((e[1]*z-e[2]*y)*n[0]+(e[2]*x-e[0]*z)*n[1]+(e[0]*y-e[1]*x)*n[2]<0) inside=false
    const t=Math.max(0,Math.min(1,(x*e[0]+y*e[1]+z*e[2])/dot(e,e)))
    best=Math.min(best,(x-t*e[0])**2+(y-t*e[1])**2+(z-t*e[2])**2)
  }
  if(!inside) return best
  const a=f.points[0],n=f.normal
  // Normalize after projection. Rounding the three components separately
  // can turn an exact zero on a slanted face into a tiny interior sample.
  return ((p[0]-a[0])*n[0]+(p[1]-a[1])*n[1]+(p[2]-a[2])*n[2])**2*f.invNorm2
}

interface Node {lo:Vec3,hi:Vec3,faces?:Face[],children?:[Node,Node]}
function tree(faces:Face[]):Node {
  const lo=[Infinity,Infinity,Infinity] as [number,number,number]
  const hi=[-Infinity,-Infinity,-Infinity] as [number,number,number]
  for(const f of faces) for(let k=0;k<3;k++){
    lo[k]=Math.min(lo[k],f.lo[k])
    hi[k]=Math.max(hi[k],f.hi[k])
  }
  if(faces.length<=6) return {lo,hi,faces}
  const spans=sub(hi,lo),k=spans.indexOf(Math.max(...spans))
  faces.sort((a,b)=>(a.lo[k]+a.hi[k])-(b.lo[k]+b.hi[k]))
  const mid=faces.length>>1
  return {lo,hi,children:[tree(faces.slice(0,mid)),tree(faces.slice(mid))]}
}
function bound(node:Node,p:Vec3){
  let sum=0
  for(let k=0;k<3;k++) sum+=Math.max(0,node.lo[k]-p[k],p[k]-node.hi[k])**2
  return sum
}
function nearest(node:Node,p:Vec3,best:number):number {
  if(node.children){
    const [a,b]=node.children,x=bound(a,p),y=bound(b,p)
    if(Math.min(x,y)<best) best=nearest(x<y?a:b,p,best)
    if(Math.max(x,y)<best) best=nearest(x<y?b:a,p,best)
  } else for(const f of node.faces!) best=Math.min(best,squaredDistance(f,p))
  return best
}

// Count intersections on parallel X rays. A half-open projected edge rule
// assigns a ray on a shared diagonal to one face, independent of winding.
function crossings(node:Node,y:number,z:number,hits:number[]){
  if(y<node.lo[1]||y>node.hi[1]||z<node.lo[2]||z>node.hi[2]) return
  if(node.children){
    for(const child of node.children) crossings(child,y,z,hits)
    return
  }
  for(const f of node.faces!){
    const [a,u,v]=f.points
    if(f.normal[0]===0) continue
    const b=f.normal[0]>0?u:v,c=f.normal[0]>0?v:u
    const edge=(s:Vec3,t:Vec3)=>(s[1]-y)*(t[2]-z)-(s[2]-z)*(t[1]-y)
    const incl=(w:number,s:Vec3,t:Vec3)=>w>0 || w===0&&(s[2]<t[2]||s[2]===t[2]&&s[1]>t[1])
    const wa=edge(b,c),wb=edge(c,a),wc=edge(a,b)
    if(incl(wa,b,c)&&incl(wb,c,a)&&incl(wc,a,b))
      hits.push((wa*a[0]+wb*b[0]+wc*c[0])/(wa+wb+wc))
  }
}

// Only compare a candidate to an actual retained vertex. Snap chains cannot
// pull the endpoints of a long row of close vertices onto the same point.
function welder(points:Vec3[],tolerance:number){
  const cells=new Map<string,number[]>()
  // Track occupied slices on each axis before building up to 27 string
  // keys per vertex. Low-bit collisions only trigger extra exact lookups.
  const mask=0xffff,axes=new Uint8Array(mask+1)
  return (p:Vec3)=>{
    const [x,y,z]=p.map(v=>Math.floor(v/tolerance))
    for(let i=-1;i<=1;i++) if(axes[(x+i)&mask]&1){
      for(let j=-1;j<=1;j++) if(axes[(y+j)&mask]&2){
        for(let k=-1;k<=1;k++) if(axes[(z+k)&mask]&4){
          const bucket=cells.get([x+i,y+j,z+k].join(','))
          if(bucket) for(const id of bucket){
            const diff=sub(points[id],p)
            if(dot(diff,diff)<=tolerance*tolerance) return id
          }
        }
      }
    }
    const key=[x,y,z].join(','), id=points.length
    const bucket=cells.get(key)
    axes[x&mask]|=1
    axes[y&mask]|=2
    axes[z&mask]|=4
    if(bucket) bucket.push(id)
    else cells.set(key,[id])
    points.push(p)
    return id
  }
}

function readFaces({positions,indices}:TriangleMesh){
  const count=positions.length/3, length=indices?.length??count
  if(!Number.isSafeInteger(count)||count<4||!Number.isSafeInteger(length)||length%3||length<12)
    throw RangeError('Expected complete triangles enclosing a volume')
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  const vertices=new Map<number,Vec3>()
  for(let i=0;i<length;i++){
    const index=indices?indices[i]:i
    if(!Number.isInteger(index)||index<0||index>=count) throw RangeError('Invalid triangle index')
    if(vertices.has(index)) continue
    const p=xyz(k=>{
      const v=positions[3*index+k]
      if(!Number.isFinite(v)||!Number.isFinite(Math.fround(v))) throw RangeError('Invalid vertex')
      lo[k]=Math.min(lo[k],v)
      hi[k]=Math.max(hi[k],v)
      return Math.fround(v)
    })
    vertices.set(index,p)
  }
  const span=Math.max(...lo.map((v,k)=>hi[k]-v))
  if(!(span>0)) throw RangeError('Mesh has no volume')
  const points:Vec3[]=[],ids=new Map<number,number>()
  const weld=welder(points,span*1e-7)
  for(const [index,p] of vertices) ids.set(index,weld(p))
  const vertex=(i:number)=>ids.get(indices?indices[i]:i)!
  const edges=new Map<string,number>()
  function edge(a:number,b:number){
    const key=Math.min(a,b)+'/'+Math.max(a,b)
    edges.set(key,(edges.get(key)??0)+1)
  }
  const faces:Face[]=[]
  for(let i=0;i<length;i+=3){
    const a=vertex(i),b=vertex(i+1),c=vertex(i+2)
    faces.push(face(points[a],points[b],points[c]))
    edge(a,b);edge(b,c);edge(c,a)
  }
  for(const n of edges.values()) if(n!==2) throw RangeError('Expected closed mesh with two triangles per edge')
  return faces
}

export interface SamplingOptions {
  /** Cells on the longest axis. Defaults to 48 when layout is absent. */
  resolution?:number
  /** Reuse sample positions for a new mesh. The border must stay outside. */
  layout?:GridLayout
}

function fit(root:Node,span:Vec3,resolution:number):GridLayout {
  const spacing=Math.max(...span)/resolution
  // Rounding the endpoints to f32 can nudge an integral span above a
  // whole cell, shifting every sample by half a cell. Use the shortest
  // span and largest step within rounding error, capped at .001 cell.
  const error=xyz(i=>(Math.abs(root.lo[i])+Math.abs(root.hi[i]))*2**-24)
  const maxStep=Math.max(...span.map((w,i)=>w+error[i]))/resolution
  const size=xyz(i=>{
    const lower=(span[i]-error[i])/maxStep
    return Math.ceil(Math.max(1,span[i]/spacing-.001,lower))+4
  })
  const origin=xyz(i=>(root.lo[i]+root.hi[i]-(size[i]-1)*spacing)/2)
  return {size,origin,spacing}
}

/** Sample a closed, non-self-intersecting surface. Nested shells use even/odd fill.
 * Split UV and pole vertices within 1e-7 of the longest referenced bounding-box
 * side are welded before testing for closure. */
export function bakeMesh(mesh:TriangleMesh,options:SamplingOptions & {onProgress?:(fraction:number)=>void}={}):DistanceGrid {
  const {layout,resolution=48,onProgress}=options
  if(layout!==undefined && options.resolution!==undefined) throw RangeError('Choose resolution or layout')
  if(!Number.isInteger(resolution)||resolution<8||resolution>160) throw RangeError('Expected 8–160 cells')
  const root=tree(readFaces(mesh)),span=sub(root.hi,root.lo)
  if(!(Math.min(...span)>0)) throw RangeError('Mesh has no volume')
  const grid=layout===undefined?fit(root,span,resolution):layout
  if(grid?.size?.length!==3||grid.origin?.length!==3) throw RangeError('Invalid grid dimensions')
  // Own the layout even if onProgress mutates the caller’s grid.
  const size=xyz(i=>grid.size[i]),origin=xyz(i=>grid.origin[i]),spacing=grid.spacing
  if(!Number.isFinite(spacing)||!(Math.fround(spacing)>0)) throw RangeError('Invalid grid spacing')
  if(size.some(n=>!Number.isInteger(n)||n<3||n>164)) throw RangeError('Invalid grid dimensions')
  for(let i=0;i<3;i++){
    const lo=origin[i],hi=lo+(size[i]-1)*spacing
    if(!Number.isFinite(lo)||!Number.isFinite(Math.fround(lo))||!Number.isFinite(Math.fround(hi)))
      throw RangeError('Grid bounds exceed float range')
    if(!(Math.fround(root.lo[i]-lo)>0 && Math.fround(hi-root.hi[i])>0))
      throw RangeError('Layout must surround the mesh with a positive border')
  }
  const [nx,ny,nz]=size,distances=new Float32Array(nx*ny*nz)
  let at=0
  for(let iz=0;iz<nz;iz++) for(let iy=0;iy<ny;iy++){
    const z=origin[2]+iz*spacing,y=origin[1]+iy*spacing
    const hits:number[]=[]
    crossings(root,y,z,hits)
    if(hits.length%2) throw RangeError('Unpaired mesh crossing')
    hits.sort((a,b)=>a-b)
    let index=0
    for(let ix=0;ix<nx;ix++){
      const x=origin[0]+ix*spacing
      while(index<hits.length&&hits[index]<x) index++
      distances[at]=(index%2?-1:1)*Math.sqrt(nearest(root,[x,y,z],Infinity))
      if(!Number.isFinite(distances[at])) throw RangeError('Grid distance exceeds float range')
      at++
    }
    if(iy===ny-1) onProgress?.((iz+1)/nz)
  }
  if(!distances.some(d=>d<0)) throw RangeError('No interior samples. Check the mesh or increase resolution')
  return {origin,size,spacing,distances}
}
