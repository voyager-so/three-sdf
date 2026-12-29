import type {DistanceGrid} from './stl-kernel.js'

// Cube corners use XYZ bits 1, 2 and 4. Each polygon is a loop of
// crossings. Pack its edge endpoints low first, in two three-bit fields.
const edgeCode=(a:number,b:number)=>8*Math.min(a,b)+Math.max(a,b)

// This walk around the 0–7 diagonal gives six right-handed tetrahedra,
// with matching diagonals on shared faces.
const ring=[1,3,2,6,4,5,1]
function tetrahedra(mask:number) {
  const loops:number[][]=[]
  const inside=(i:number)=>(mask>>i)&1
  // Keep the orientation when permuting a lone vertex or a pair to the
  // front. Complementary cases have opposite winding on the same cut.
  function tip(a:number,b:number,c:number,d:number) {
    if(!inside(a)) [c,d]=[d,c]
    loops.push([edgeCode(a,b),edgeCode(a,c),edgeCode(a,d)])
  }
  function pair(a:number,b:number,c:number,d:number) {
    if(!inside(a)) [a,b,c,d]=[c,d,a,b]
    loops.push([edgeCode(a,c),edgeCode(a,d),edgeCode(b,d),edgeCode(b,c)])
  }
  for(let i=0;i<6;i++){
    const a=0,b=ring[i],c=ring[i+1],d=7
    switch(inside(a)+2*inside(b)+4*inside(c)+8*inside(d)){
      case 1: case 14: tip(a,b,c,d); break
      case 2: case 13: tip(b,a,d,c); break
      case 4: case 11: tip(c,d,a,b); break
      case 8: case 7: tip(d,c,b,a); break
      case 3: case 12: pair(a,b,c,d); break
      case 5: case 10: pair(a,c,d,b); break
      case 6: case 9: pair(a,d,b,c); break
    }
  }
  return loops
}

// Orient each cube face outwards. Walk back along each run of exterior
// corners to pair its crossings. Adjacent cells see opposite winding.
// On a checkerboard face this connects the two material corners.
const sides=[[0,2,3,1],[4,5,7,6],[0,4,6,2],[1,3,7,5],[0,1,5,4],[2,6,7,3]]
function cubes(mask:number) {
  const next:number[]=[],loops:number[][]=[]
  for(const side of sides){
    const inside=(i:number)=>mask&(1<<side[i])
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      if(inside(i)||!inside(j)) continue
      let k=i
      while(!inside((k+3)%4)) k=(k+3)%4
      next[edgeCode(side[i],side[j])]=edgeCode(side[k],side[(k+3)%4])
    }
  }
  // The smallest edge code is 1. Clear links as they are consumed.
  for(let i=1;i<next.length;i++) if(next[i]){
    const loop:number[]=[]
    let k=i
    while(next[k]){
      loop.push(k)
      const following=next[k]
      next[k]=0
      k=following
    }
    loops.push(loop)
  }
  return loops
}

function cases(generate:(mask:number)=>number[][]){
  return Array.from({length:256},(_,mask)=>{
    const loops=generate(mask)
    // Count crossings owned by corner zero. A longer loop also owns a
    // central vertex, never shared with another loop or cell.
    const owned=new Set(loops.flat().filter(code=>code<8))
    let vertices=owned.size,faces=0
    for(const loop of loops){
      if(loop.length>4){vertices++;faces+=loop.length}
      else faces+=loop.length-2
    }
    return {loops,faces,vertices}
  })
}
// Import-only workers never need the contour tables.
let tetraCases:ReturnType<typeof cases>,cubeCases:ReturnType<typeof cases>

export interface ExtractOptions {
  /** Cubes use axis edges only and favor connected material in ambiguous
   * faces. Tetrahedra (default) use the cell diagonals as well. */
  method?:'tetrahedra'|'cubes'
  /** Filter distances over a one-cell neighborhood before extraction.
   * Reduces aliasing at oblique cuts. Can erase thin features. Off by default. */
  smooth?:boolean
}

// One diffusion step. Linear fields stay fixed, convex corners round off,
// and the exterior border keeps its original sign and value.
function filter(d:Float32Array,nx:number,ny:number,nz:number){
  const plane=nx*ny,result=new Float32Array(d)
  for(let z=1;z<nz-1;z++) for(let y=1;y<ny-1;y++) for(let x=1;x<nx-1;x++){
    const i=z*plane+y*nx+x
    result[i]=(2*d[i]+d[i-1]+d[i+1]+d[i-nx]+d[i+nx]+d[i-plane]+d[i+plane])/8
  }
  return result
}

/** Extract an indexed, outward-facing zero surface from a signed grid.
 * Negative samples are inside. Exact zeros lie just outside the surface.
 * Requires a positive border. Output is limited to 128 MiB. */
export function extractMesh({size,origin,spacing,distances}:DistanceGrid,{smooth=false,method='tetrahedra'}:ExtractOptions={}) {
  if(method!=='tetrahedra'&&method!=='cubes') throw RangeError('Expected tetrahedra or cubes')
  const patterns=method==='cubes'?(cubeCases??=cases(cubes)):(tetraCases??=cases(tetrahedra))
  if(size.length!==3||origin.length!==3||!size.every(n=>Number.isInteger(n)&&n>=3&&n<=164)||
      !origin.every(Number.isFinite)||!(spacing>0&&Number.isFinite(spacing)))
    throw RangeError('Invalid grid dimensions')
  const [nx,ny,nz]=size,plane=nx*ny
  if(!(distances instanceof Float32Array)||distances.length!==plane*nz) throw RangeError('Invalid sample count')

  // Keep crossings off the endpoints, even after Float32 rounding. A
  // zero-valued corner shared by multiple sheets must not weld them.
  let margin=2**-14
  for(let i=0;i<3;i++){
    const extent=Math.max(Math.abs(origin[i]),Math.abs(origin[i]+(size[i]-1)*spacing))
    if(!Number.isFinite(Math.fround(extent))) throw RangeError('Non-finite grid bounds')
    margin=Math.max(margin,extent*2**-21/spacing,2**-147/spacing)
  }
  if(margin>1/32) throw RangeError('Insufficient Float32 precision for grid spacing')

  if(smooth) distances=filter(distances,nx,ny,nz)

  // Count before allocation. A noisy checkerboard can emit millions of
  // triangles even in a fairly small volume.
  const masks=new Uint8Array(distances.length)
  const offsets=[0,1,nx,nx+1,plane,plane+1,plane+nx,plane+nx+1]
  let faces=0,vertices=0,i=0
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++,i++){
    const value=distances[i]
    if(!Number.isFinite(value)) throw RangeError('Invalid grid distance')
    const last=x===nx-1||y===ny-1||z===nz-1
    if(value<=0&&(last||!x||!y||!z)) throw RangeError('Grid needs a positive exterior border')
    if(last) continue
    let mask=0
    for(let j=0;j<8;j++) if(distances[i+offsets[j]]<0) mask|=1<<j
    if(mask===0||mask===255) continue
    masks[i]=mask
    faces+=patterns[mask].faces
    vertices+=patterns[mask].vertices
  }
  if(!faces) throw RangeError('No interior samples')
  if(12*(vertices+faces)>128*1024*1024) throw RangeError('Mesh exceeds 128 MiB. Reduce resolution')
  const positions=new Float32Array(vertices*3),indices=new Uint32Array(faces*3)
  const cache=new Int32Array(2*plane*7).fill(-1)
  let x=0,y=0,z=0,vertex=0,index=0
  function edge(code:number){
    const a=code>>3,b=code&7
    const lo=i+offsets[a],hi=i+offsets[b]
    // Every used edge joins nested corner bit sets. Subtraction
    // gives the same XYZ direction in every incident cell.
    const direction=b-a
    const slot=7*(lo%(plane*2))+direction-1
    if(cache[slot]!==-1) return cache[slot]
    const u=distances[lo],v=distances[hi]
    const t=Math.max(margin,Math.min(1-margin,u/(u-v)))
    positions[vertex*3]=origin[0]+spacing*(x+(a&1)+(direction&1?t:0))
    positions[vertex*3+1]=origin[1]+spacing*(y+((a>>1)&1)+(direction&2?t:0))
    positions[vertex*3+2]=origin[2]+spacing*(z+(a>>2)+(direction&4?t:0))
    return cache[slot]=vertex++
  }
  function triangle(a:number,b:number,c:number){
    indices[index++]=a
    indices[index++]=b
    indices[index++]=c
  }
  function length2(a:number,b:number){
    return (positions[3*a]-positions[3*b])**2+(positions[3*a+1]-positions[3*b+1])**2+
      (positions[3*a+2]-positions[3*b+2])**2
  }
  // Recycle the lower plane after each Z slab. Only its shared upper
  // edges can appear again in the next slab.
  for(z=0;z<nz-1;z++){
    const next=((z+1)%2)*plane*7
    cache.fill(-1,next,next+plane*7)
    for(y=0;y<ny-1;y++) for(x=0;x<nx-1;x++){
      i=x+y*nx+z*plane
      if(!masks[i]) continue
      for(const loop of patterns[masks[i]].loops){
        if(loop.length===3) triangle(edge(loop[0]),edge(loop[1]),edge(loop[2]))
        else if(loop.length===4){
          // Join the quad on its shorter diagonal.
          const p=edge(loop[0]),q=edge(loop[1]),r=edge(loop[2]),s=edge(loop[3])
          if(length2(p,r)<length2(q,s)){triangle(p,q,r); triangle(p,r,s)}
          else {triangle(p,q,s); triangle(q,r,s)}
        } else {
          // Fan longer loops into the cell. A diagonal between boundary
          // vertices could lie on a face shared with another cell.
          const center=vertex++
          let u=0,v=0,w=0,previous=edge(loop[loop.length-1])
          for(const code of loop){
            const j=edge(code)
            triangle(center,previous,j)
            previous=j
            u+=positions[3*j]
            v+=positions[3*j+1]
            w+=positions[3*j+2]
          }
          positions[3*center]=u/loop.length
          positions[3*center+1]=v/loop.length
          positions[3*center+2]=w/loop.length
        }
      }
    }
  }
  return {positions,indices}
}
