// CPU study. Start with the sampled field of a cross-drilled block, then
// repeat STL export and reimport without changing the original grid layout.
import {pathToFileURL} from 'node:url'
import {extractMesh,writeBinarySTL} from '../dist/extract.js'
import {readBinarySTL,bakeMesh} from '../dist/stl.js'
import {inspect} from './washer.js'

const axis=[.18,.012,-.25],r=.1
const cavity=[-.573,.25,.387],radius=.2
// Add the overlap of the two perpendicular cylinders back once.
const volume=3-3.5*Math.PI*r*r+16*r**3/3-4*Math.PI*radius**3/3

function sample(n){
  if(!Number.isInteger(n)||n<8||n>160||n%4)throw RangeError('Use a multiple of 4 from 8–160')
  const size=[n+4,n/2+4,3*n/4+4],spacing=2/n
  const origin=size.map(s=>(1-s)*spacing/2)
  const distances=new Float32Array(size[0]*size[1]*size[2])
  const [a,b,c]=axis
  let i=0
  for(let iz=0;iz<size[2];iz++)for(let iy=0;iy<size[1];iy++)for(let ix=0;ix<size[0];ix++){
    const x=origin[0]+ix*spacing,y=origin[1]+iy*spacing,z=origin[2]+iz*spacing
    const u=Math.abs(x)-1,v=Math.abs(y)-.5,w=Math.abs(z)-.75
    const block=Math.hypot(Math.max(u,0),Math.max(v,0),Math.max(w,0))+Math.min(0,Math.max(u,v,w))
    const chamber=radius-Math.hypot(x-cavity[0],y-cavity[1],z-cavity[2])
    distances[i++]=Math.max(block,chamber,r-Math.hypot(y-b,z-c),r-Math.hypot(x-a,y-b))
  }
  return {origin,size,spacing,distances}
}

// Project every triangle along the pin. Either one covers the center or
// the closest projected edge limits the diameter, including at both exits.
export function pinDiameter(p,u,v,center){
  let d2=Infinity
  for(let k=0;k<p.length;k+=9){
    let lo=Infinity,hi=-Infinity
    for(let i=k;i<k+9;i+=3){
      const j=i===k?k+6:i-3
      const x=p[i+u]-center[u],y=p[i+v]-center[v],a=p[j+u]-p[i+u],b=p[j+v]-p[i+v]
      const cross=x*b-y*a
      lo=Math.min(lo,cross)
      hi=Math.max(hi,cross)
      const t=Math.max(0,Math.min(1,-(x*a+y*b)/(a*a+b*b||1)))
      d2=Math.min(d2,(x+a*t)**2+(y+b*t)**2)
    }
    if(lo>0||hi<0)return 0
  }
  return 2*Math.sqrt(d2)
}

// Intersect a vertical line through the chamber center. A wall above
// the center does not preclude a breach elsewhere. Also check shell count.
function roof({positions:p}){
  const [x,y,z]=cavity,heights=[]
  for(let i=0;i<p.length;i+=9){
    const a=p[i+3]-p[i],b=p[i+5]-p[i+2],c=p[i+6]-p[i],d=p[i+8]-p[i+2]
    const u=x-p[i],v=z-p[i+2],det=a*d-b*c
    if(!det)continue
    const s=(u*d-v*c)/det,t=(a*v-b*u)/det
    if(s<0||t<0||s+t>1)continue
    heights.push(p[i+1]+s*(p[i+4]-p[i+1])+t*(p[i+7]-p[i+1]))
  }
  const h=heights.sort((a,b)=>b-a).filter((h,i,all)=>!i||all[i-1]-h>1e-6)
  return h.length===4 && h[1]>y && h[2]<y ? h[0]-h[1] : null
}

export function* study(resolution,passes,{method,smooth}){
  if(!Number.isSafeInteger(passes)||passes<1)throw RangeError('Expected a positive pass count')
  const layout=sample(resolution)
  let grid=layout
  for(let pass=1;pass<=passes;pass++){
    const mesh=readBinarySTL(writeBinarySTL(extractMesh(grid,{method,smooth})))
    const stats=inspect(mesh,{components:true})
    yield {resolution,pass,method,smooth,...stats,changePct:100*(stats.volume/volume-1),
      roof:roof(mesh),pinX:pinDiameter(mesh.positions,1,2,axis),pinZ:pinDiameter(mesh.positions,0,1,axis)}
    if(pass<passes)grid=bakeMesh(mesh,{layout})
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length>4)throw Error('Expected grid resolution and pass count')
  const [n=24,passes=3]=process.argv.slice(2).map(Number)
  for(const method of ['tetrahedra','cubes'])for(const smooth of [false,true]){
    for(const row of study(n,passes,{method,smooth}))console.log(JSON.stringify(row))
  }
}
