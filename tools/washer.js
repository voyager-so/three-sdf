import assert from 'node:assert/strict'

// Rotate and translate both the source mesh and any drill coordinates.
export function tilted(degrees){
  const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return (x,y,z)=>[x+.11,c*y-s*z-.22,s*y+c*z+.38]
}

// Connect successive four-point profiles, including the last to the first.
function stitch(indices,start,n){
  for(let j=0;j<n;j++)for(let k=0;k<4;k++){
    const a=start+4*j,b=start+4*((j+1)%n),l=(k+1)%4
    indices.push(a+k,b+k,b+l,a+k,b+l,a+l)
  }
}

// Revolve rectangular profiles about Z. A reversed inner profile encloses
// a cavity. The reference volume comes from the faceted input.
export const sides=24
export function washer(bore,cavity,point=(x,y,z)=>[x,y,z]){
  const positions=[],indices=[]
  function ring(profile){
    const start=positions.length/3
    for(let j=0;j<sides;j++){
      const t=j*2*Math.PI/sides
      for(const [r,z] of profile) positions.push(...point(r*Math.cos(t),r*Math.sin(t),z))
    }
    stitch(indices,start,sides)
  }
  ring([[bore,-.375],[1,-.375],[1,.375],[bore,.375]])
  if(cavity)ring([[.375,-.25],[.375,.25],[.875,.25],[.875,-.25]])
  return {positions,indices}
}

// A 2 × 1.5 plate with a 1.25 × .09 through slot, slightly off center.
const shift=.015
export function slot(point=(x,y,z)=>[x,y,z]){
  const positions=[],indices=[]
  for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    const inner=z=>point(.625*x,shift+.045*y,z)
    positions.push(...inner(-.375),...point(x,.75*y,-.375),...point(x,.75*y,.375),...inner(.375))
  }
  stitch(indices,0,4)
  return {positions,indices}
}

// Intersect STL triangles with the plane halfway along the slot. Project
// these segments across its width to measure clear passage straight through
// the plate, centered on the original axis. The optional tilt preserves X.
export function slotClearance({positions:p},point=(x,y,z)=>[x,y,z]){
  const [x,y,z]=point(0,shift,0),[,u,v]=point(0,shift+1,0)
  const across=i=>(p[i+1]-y)*(u-y)+(p[i+2]-z)*(v-z)
  let radius=Infinity
  for(let i=0;i<p.length;i+=9){
    let lo=Infinity,hi=-Infinity
    for(let j=i;j<i+9;j+=3){
      const k=j===i?i+6:j-3
      if((p[j]-x)*(p[k]-x)>0)continue
      const t=p[j]===x?0:(x-p[j])/(p[k]-p[j])
      const d=across(j)+t*(across(k)-across(j))
      lo=Math.min(lo,d)
      hi=Math.max(hi,d)
    }
    // Distance from the axis to [lo, hi] is zero if the segment crosses it.
    radius=Math.min(radius,Math.max(lo,-hi,0))
  }
  assert.ok(Number.isFinite(radius),'Missing slot section')
  return 2*radius
}

// Reindex exactly coincident float32 STL vertices. Check oriented edge
// pairing before applying Euler's formula to closed surface components.
export function inspect({positions:p},{components=false}={}){
  const ids=new Map(),edges=new Map(),parent=[]
  let volume=0,shells=0
  function vertex(i){
    const key=p[i]+','+p[i+1]+','+p[i+2]
    if(!ids.has(key)){
      ids.set(key,parent.length)
      parent.push(parent.length)
      shells++
    }
    return ids.get(key)
  }
  function root(i){
    while(i!==parent[i])i=parent[i]=parent[parent[i]]
    return i
  }
  function edge(a,b){
    const key=Math.min(a,b)*p.length+Math.max(a,b),sign=a<b?1:-1
    if(edges.has(key)){
      assert.equal(edges.get(key),-sign,'Nonmanifold edge or inconsistent winding')
      edges.set(key,0)
    }else edges.set(key,sign)
    const u=root(a),v=root(b)
    if(u!==v){parent[u]=v;shells--}
  }
  function contribution(i){
    const [x,y,z,u,v,w,l,m,n]=p.subarray(i,i+9)
    return x*(v*n-w*m)+y*(w*l-u*n)+z*(u*m-v*l)
  }
  for(let i=0;i<p.length;i+=9){
    const a=vertex(i),b=vertex(i+3),c=vertex(i+6)
    edge(a,b);edge(b,c);edge(c,a)
    volume+=contribution(i)
  }
  for(const count of edges.values())assert.equal(count,0,'Open surface')
  const faces=p.length/9,chi=ids.size-edges.size+faces
  const result={faces,shells,handles:shells-chi/2,volume:volume/6}
  if(components){
    // A trapped void can replace a chamber without changing shell count.
    // Track signed volumes and X extents after all unions are complete.
    const parts=new Map()
    for(let i=0;i<p.length;i+=9){
      const id=root(vertex(i))
      if(!parts.has(id))parts.set(id,{minX:Infinity,maxX:-Infinity,volume:0})
      const part=parts.get(id)
      part.minX=Math.min(part.minX,p[i],p[i+3],p[i+6])
      part.maxX=Math.max(part.maxX,p[i],p[i+3],p[i+6])
      part.volume+=contribution(i)/6
    }
    result.components=[...parts.values()]
  }
  return result
}
