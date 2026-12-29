// Offline CPU check of first contact after a confirmed separation.
// Each sample intersects every finite brush analytically. The footprint
// and height model only approximate the occupied columns of the center tower.
import {Ray,Vector3} from 'three/webgpu'
import {boreLength,crownBounds,sever} from './sever.js'

function prep({start,end,radius}){
  const [x,y,z]=start.toArray().map(Math.fround),[a,b,c]=end.toArray().map(Math.fround)
  const u=a-x,v=b-y,w=c-z,h=u*u+w*w,L=h+v*v
  const r=Math.fround(radius)
  return {x,y,z,u,v,w,h,L,r2:r*r}
}
// Exact finite capsule gives a single Y interval for every (x,z) by optimizing
// a ball centered along the line. Clamp the two extrema to the capsule caps.
function interval(axis,x,z){
  const {x:X,y,z:Z,u,v,w,h,L,r2}=axis
  x-=X;z-=Z
  if(!h){
    let q=r2-x*x-z*z
    if(q<0)return
    return [y+Math.min(0,v)-Math.sqrt(q),y+Math.max(0,v)+Math.sqrt(q)]
  }
  let t=(x*u+z*w)/h,q=r2-(x-u*t)**2-(z-w*t)**2
  if(q<0)return
  const d=v*Math.sqrt(q/(L*h)),a=Math.max(0,Math.min(1,t-d)),b=Math.max(0,Math.min(1,t+d))
  const A=r2-(x-u*a)**2-(z-w*a)**2,B=r2-(x-u*b)**2-(z-w*b)**2
  if(A<0||B<0)return
  return [y+v*a-Math.sqrt(A),y+v*b+Math.sqrt(B)]
}
const byStart=(a,b)=>a[0]-b[0]
function gate(axes,x,z,y){
  const hits=[]
  for(const axis of axes){
    const h=interval(axis,x,z)
    if(h)hits.push(h)
  }
  hits.sort(byStart)
  let low=Infinity,high=-Infinity
  for(const [a,b] of hits){
    if(a>high){
      if(high>=y)break
      low=a
    }
    high=Math.max(high,b)
  }
  if(!(low<y&&high>y))return null
  return [low,high]
}
// Rooflines from breach.js with a small inset at the chamfers.
function height(x,z){
  x=Math.abs(x)
  const box=(a,b,w,d)=>Math.abs(x-a)<w/2-.012&&Math.abs(z-b)<d/2-.012
  return Math.max(
    box(0,0,1.38,1.34)?2.858:0,
    box(0,0,.95,.91)?3.218:0,
    box(.89,0,.26,1.28)?2.538:0,
    box(.56,.69,.19,.4)?2.608:0,
    (x>.89&&x<.93&&Math.abs(z)<.76||Math.abs(Math.abs(z)-.79)<.02&&x<.88)?2.27:0
  )
}

function reference(axes,{normal:n,offset}){
  const {x:w,z:d}=crownBounds
  let best=Infinity
  for(let i=-32;i<=32;i++)for(let j=-32;j<=32;j++){
    const x=w*i/32,z=d*j/32,y=(offset-n.x*x-n.z*z)/n.y
    const range=gate(axes,x,z,y)
    if(!range)throw Error('Uncut material on separation plane at '+[x,y,z])
    const [low,high]=range
    if(high<height(x,z))best=Math.min(best,high-low)
  }
  return best
}

function row(xs,radius,y,slope,eye){
  return xs.map(x=>{
    const ray=new Ray(eye,new Vector3(x,y+x*slope,0).sub(eye).normalize())
    return {start:eye,end:ray.at(boreLength,new Vector3()),ray:ray.direction,radius}
  })
}
const thin=.65*.57,wide=1.18*.57
const ms=fall=>Math.round(1000*Math.sqrt(fall/3.6))
let state=2731
const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
const samples=[]
for(let i=0;i<480;i++){
  const radius=thin+rand()*(wide-thin)
  const gap=radius*(.95+.86*rand()),slope=.97*(rand()-.5),y=1.39+.35*(rand()-.5)
  const xs=Array.from({length:1+Math.ceil(2.4/gap)},(_,j)=>-1.2+gap*j+rand()*.044)
  const v=1+rand()*2
  const eye=new Vector3(rand()-.5,rand()*v-.15,8+rand()*4)
  const split=i%3===0?0:Math.floor(xs.length/2)
  const prior=row(xs.slice(0,split),thin+rand()*(wide-thin),y+.44*(rand()-.5),slope+.18*(rand()-.5),i%3===1?eye:new Vector3(.32,1.36,-9.6))
  const contacts=row(xs.slice(split),radius,y,slope,eye)
  const cut=sever(contacts,crownBounds,prior)
  if(!cut)continue
  const clearance=reference([...contacts,...prior].map(prep),cut)
  if(!Number.isFinite(clearance))continue
  const impact=r=>ms(2*r/cut.normal.y)
  samples.push({reference:ms(clearance),nominal:impact(cut.radius),probed:impact(cut.impactRadius)})
  if(samples.length===150)break
}
if(samples.length!==150)throw Error('Too few confirmed cuts')
function error(key){
  const abs=samples.map(s=>Math.abs(s[key]-s.reference)).sort((a,b)=>a-b)
  return {meanMs:Math.round(abs.reduce((a,b)=>a+b)/abs.length),
    p95Ms:abs[Math.ceil(abs.length*.95)-1],over75ms:abs.filter(x=>x>75).length}
}
console.table({nominal:error('nominal'),probed:error('probed')})
