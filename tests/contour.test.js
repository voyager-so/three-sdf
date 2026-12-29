import test from 'node:test'
import assert from 'node:assert/strict'
import {extractMesh,writeBinarySTL} from '../dist/extract.js'
import {bakeMesh,readBinarySTL} from '../dist/stl.js'
import {inspect,slot,slotClearance,tilted} from '../tools/washer.js'

function grid(size,fn,spacing=1,origin=size.map(n=>(1-n)*spacing/2)){
  const [nx,ny,nz]=size,distances=new Float32Array(nx*ny*nz)
  let i=0
  for(let z=0;z<nz;z++) for(let y=0;y<ny;y++) for(let x=0;x<nx;x++)
    distances[i++]=fn(origin[0]+x*spacing,origin[1]+y*spacing,origin[2]+z*spacing)
  return {origin,size,distances,spacing}
}

function verify({positions,indices},outward){
  assert.ok(positions instanceof Float32Array&&positions.every(Number.isFinite))
  assert.ok(indices instanceof Uint32Array&&indices.length>0&&indices.length%3===0)
  const vertices=Array.from({length:positions.length/3},(_,i)=>positions.slice(i*3,i*3+3))
  assert.equal(new Set(vertices.map(v=>v.join(','))).size,vertices.length,'duplicate crossing')
  const edges=new Map(),used=new Set()
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.subarray(i,i+3)
    for(const [u,v] of [[a,b],[b,c],[c,a]]){
      assert.ok(u<vertices.length)
      used.add(u)
      const key=Math.min(u,v)*vertices.length+Math.max(u,v)
      const sign=u<v?1:-1
      if(!edges.has(key)) edges.set(key,sign)
      else {
        assert.equal(edges.get(key),-sign,'shared edge must occur twice with opposite winding')
        edges.set(key,0)
      }
    }
    const [p,q,r]=[vertices[a],vertices[b],vertices[c]]
    const [x,y,z]=Array.from(q,(v,k)=>v-p[k])
    const [u,v,w]=Array.from(r,(s,k)=>s-p[k])
    const normal=[y*w-z*v,z*u-x*w,x*v-y*u]
    assert.ok(Math.hypot(...normal)>0,'degenerate face')
    if(outward) assert.ok(outward(p,normal),'face points inward')
  }
  assert.equal(used.size,vertices.length)
  assert.ok([...edges.values()].every(x=>x===0),'open boundary')
  return vertices.length-edges.size+indices.length/3
}

const stl=mesh=>readBinarySTL(writeBinarySTL(mesh))

test('a thin tilted slot keeps a straight opening with cube contours',()=>{
  const point=tilted(45)
  const source=stl(slot(point))
  const baseline=inspect(source).volume
  assert.ok(Math.abs(slotClearance(source,point)-.09)<1e-6)
  // Moving the probe .01 closer to one wall costs .02 of centered width.
  const shifted=dy=>slotClearance(source,(x,y,z)=>point(x,y+dy,z))
  assert.ok(Math.abs(shifted(.01)-.07)<1e-6)
  assert.equal(shifted(.05),0)
  const grid=bakeMesh(source,{resolution:28})
  for(const method of ['tetrahedra','cubes']){
    const result=stl(extractMesh(grid,{method}))
    const {shells,handles,volume}=inspect(result)
    assert.equal(shells,1)
    assert.equal(handles,1)
    assert.ok(Math.abs(volume/baseline-1)<.01)
    if(method==='cubes')assert.ok(slotClearance(result,point)>.089)
  }
})

test('samples on a slanted slot wall stay exactly zero and leave one opening',()=>{
  // Rotate by a 3:4:5 triangle. All corners are exactly representable in STL.
  const plate=slot((x,y,z)=>{
    const outer=Math.abs(x)===1
    const u=outer?1.25*x:x, v=Math.sign(y)*(outer ? .625 : .078125)
    return [(3*u-4*v)/5+(outer?0:.125),(4*u+3*v)/5+(outer?0:.015625),z]
  })
  const sampled=bakeMesh(stl(plate),{resolution:22})
  // Intersect the planar difference of two rectangles with the thickness.
  const rect=(x,y)=>Math.hypot(Math.max(0,x),Math.max(0,y))+Math.min(0,Math.max(x,y))
  const reference=grid(sampled.size,(x,y,z)=>{
    const u=x-.125,v=y-.015625
    const body=rect(Math.abs(3*x+4*y)/5-1.25,Math.abs(3*y-4*x)/5-.625)
    const hole=rect(Math.abs(3*u+4*v)/5-.625,Math.abs(3*v-4*u)/5-.078125)
    return rect(Math.max(body,-hole),Math.abs(z)-.375)
  },sampled.spacing,sampled.origin)
  assert.equal(reference.distances.filter(d=>d===0).length,18)
  assert.ok(sampled.distances.every((d,i)=>d===reference.distances[i]))
  for(const method of ['tetrahedra','cubes']){
    const {shells,handles,volume}=inspect(stl(extractMesh(sampled,{method})))
    assert.equal(shells,1)
    assert.equal(handles,1)
    assert.ok(Math.abs(volume/((2.5*1.25-1.25*.15625)*.75)-1)<.03)
  }
})

const radial=([x,y,z],[u,v,w])=>x*u+y*v+z*w>0
test('sphere has shared indices, outward faces and Euler characteristic two',()=>{
  const g=grid([17,15,13],(x,y,z)=>Math.hypot(x,y,z)-1.1,.25)
  const mesh=extractMesh(g)
  assert.equal(verify(mesh,radial),2)
  for(let i=0;i<mesh.positions.length;i+=3){
    const radius=Math.hypot(...mesh.positions.subarray(i,i+3))
    assert.ok(Math.abs(radius-1.1)<.025)
  }
  assert.deepEqual(extractMesh(g),mesh)
  assert.deepEqual(extractMesh(g,{method:'tetrahedra'}),mesh)
  const cubes=extractMesh(g,{method:'cubes'})
  assert.equal(verify(cubes,radial),2)
  assert.ok(cubes.indices.length<mesh.indices.length)
})

test('a cube on exact zero samples survives rebaking in world coordinates',()=>{
  const cube=grid([11,11,11],(x,y,z)=>Math.max(Math.abs(x-4),Math.abs(y-2),Math.abs(z+3))-1,
    .25,[2.75,.75,-4.25])
  const mesh=extractMesh(cube)
  assert.equal(verify(mesh,([x,y,z],n)=>radial([x-4,y-2,z+3],n)),2)
  const rebaked=bakeMesh(mesh,{resolution:10})
  assert.ok(Math.abs(rebaked.spacing-.2)<.0001)
  assert.ok(rebaked.distances.some(x=>x<-.8))
  assert.equal(verify(extractMesh(rebaked)),2)
})

test('all local sign cases stay closed across shared faces, including zero ties',()=>{
  for(let mask=1;mask<256;mask++){
    const g=grid([4,4,4],(x,y,z)=>{
      if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>1) return 1
      const corner=Number(x>0)+2*Number(y>0)+4*Number(z>0)
      return mask&(1<<corner)?-1:corner%2?-0:1e-38
    })
    verify(extractMesh(g))
    verify(extractMesh(g,{method:'cubes'}))
  }
})

test('reject malformed, unbounded, empty and imprecise grids',()=>{
  const g=grid([3,3,3],(x,y,z)=>Math.hypot(x,y,z)-.5)
  assert.throws(()=>extractMesh(g,{method:'unknown'}),RangeError)
  for(const invalid of [
    {size:[1,3,3]}, {size:[165,3,3]}, {spacing:0}, {spacing:1e-50}, {spacing:Infinity},
    {origin:[1e8,0,0]}, {origin:[0,0,NaN]}, {distances:new Float32Array(4)},
    {distances:new Float32Array(27).fill(1)}, {distances:g.distances.with(13,Infinity)},
    {distances:g.distances.with(0,-1)}, {distances:g.distances.with(26,0)}
  ]) assert.throws(()=>extractMesh({...g,...invalid}),RangeError)
})

test('a closed cavity has outward normals pointing into the void',()=>{
  const g=grid([15,15,15],(x,y,z)=>Math.abs(Math.hypot(x,y,z)-2)-.66,.5)
  for(const method of ['tetrahedra','cubes'])
    assert.equal(verify(extractMesh(g,{method}),(p,n)=>radial(p,n)===(Math.hypot(...p)>2)),4)
})

test('reject alternating signs before allocating excessive output buffers',()=>{
  const n=96,distances=new Float32Array(n**3).fill(1)
  for(let z=1;z<n-1;z++) for(let y=1;y<n-1;y++) for(let x=1;x<n-1;x++)
    if((x+y+z)%2) distances[x+n*(y+n*z)]=-1
  assert.throws(()=>extractMesh({size:[n,n,n],origin:[0,0,0],spacing:1,distances}),/128 MiB/)
})

test('filtering resolves an aliased rim on a tilted seven-bore plate without touching the source',()=>{
  const holes=Array.from({length:7},(_,i)=>{
    const t=i*Math.PI/3
    return i ? [.97*Math.cos(t),.97*Math.sin(t)] : [0,0]
  })
  const plate=grid([29,29,29],(x,y,z)=>{
    let d=Math.max(Math.hypot(x,y)-1.63,Math.abs(z)-.33+.1*Math.cos(4*x+y))
    for(const [u,v] of holes)d=Math.max(d,.19-Math.hypot(x-u-z*.16*u,y-v-z*.16*v))
    return d
  },4.2/28)
  const before=plate.distances.slice()
  const direct=extractMesh(plate)
  assert.equal(verify(direct),-14)
  assert.equal(verify(extractMesh(plate,{smooth:true})),-12)
  assert.equal(verify(extractMesh(plate,{method:'cubes'})),-12)
  assert.deepEqual(plate.distances,before)
  assert.deepEqual(extractMesh(plate,{smooth:false}),direct)
})

test('the optional filter preserves planes and the positive border contract',()=>{
  const g=grid([13,11,15],(x,y,z)=>Math.max(Math.abs(x)-1.25,Math.abs(y)-1.3,Math.abs(z)-1.35),.4)
  const {positions}=extractMesh(g,{smooth:true})
  let count=0
  for(let i=0;i<positions.length;i+=3) {
    if(Math.max(Math.abs(positions[i+1]),Math.abs(positions[i+2]))>.4)continue
    count++
    assert.ok(Math.abs(Math.abs(positions[i])-1.25)<1e-5)
  }
  assert.ok(count>=2)
  g.distances[1]=-1
  assert.throws(()=>extractMesh(g,{smooth:true}),/border/)
})
