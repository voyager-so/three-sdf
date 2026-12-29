import { Solid, f, combineHits, groupAware, groupHit, type Context } from './graph.js'

type XY = readonly [number,number]
type XYZ = readonly [number,number,number]
export type SphereSample = readonly [number,number,number,number]
export type CapsuleSample = readonly [number,number,number,number,number,number,number]

function finite(x:number) {
  const v=Math.fround(x)
  if(typeof x!=='number'||!Number.isFinite(v)) throw RangeError('Expected finite coordinates')
  return v
}
function positive(x:number) {
  const v=finite(x)
  if(v<=0) throw RangeError('Expected a positive size')
  return v
}
function point<T extends readonly number[]>(p:T,n:number):T {
  if(p.length!==n) throw RangeError('Unexpected point dimensions')
  return Array.from(p,finite) as unknown as T
}

// Dynamic indexing keeps shader code independent of the vertex count. When
// compiling a standalone string, cap constant expansion to avoid driver stalls.
function records(ctx:Context,data:number[]) {
  const count=data.length/4
  if(ctx.store) {
    const start=ctx.store(data)
    return (i:string)=>`${ctx.table}[${start}u+${i}]`
  }
  if(count>1024) throw RangeError('Large shape tables require defineScene() for GPU storage')
  const rows=[]
  for(let i=0;i<data.length;i+=4) rows.push('vec4f('+data.slice(i,i+4).map(f).join(',')+')')
  const array=ctx.bind('array<vec4f,'+count+'>('+rows.join(',')+')')
  return (i:string)=>array+'['+i+']'
}

function profile(points:readonly XY[],height?:number) {
  const vertices=points.map(p=>point(p,2))
  const first=vertices[0], last=vertices.at(-1)
  if(last && last[0]===first[0] && last[1]===first[1]) vertices.pop()
  if(vertices.length<3) throw RangeError('A profile needs at least three vertices')
  const second=vertices[1]
  let noncollinear=false
  const data:number[]=[]
  vertices.forEach(([x,y],i)=>{
    const [u,v]=vertices[(i+1)%vertices.length]
    if(x===u && y===v) throw RangeError('A profile edge must have length')
    if((x-first[0])*(second[1]-first[1])!==(y-first[1])*(second[0]-first[0])) noncollinear=true
    if(height===undefined) {
      if(x<0) throw RangeError('A revolution requires nonnegative radii')
      // A segment on the axis closes the 2D contour but creates no surface
      // in 3D. It also never crosses our ray towards positive radius.
      if(x===0 && u===0) return
    }
    data.push(x,y,u,v)
  })
  if(!noncollinear) throw RangeError('A profile cannot be collinear')
  return new Solid((ctx,p,paint)=>{
    const at=records(ctx,data)
    const q=ctx.bind(height===undefined?`vec2f(length(${p}.xz),${p}.y)`:`${p}.xy`)
    const dist=q+'Min', inside=q+'Inside'
    ctx.line(`var ${dist}=1e38; var ${inside}=false;
  for (var i=0u; i<${data.length/4}u; i++) {
    let edge=${at('i')};
    let ab=edge.zw-edge.xy;
    let aq=${q}-edge.xy;
    let delta=aq-ab*saturate(dot(aq,ab)/dot(ab,ab));
    ${dist}=min(${dist},dot(delta,delta));
    let crossZ=ab.x*aq.y-ab.y*aq.x;
    if ((edge.y>${q}.y)!=(edge.w>${q}.y) && select((crossZ<0.),(crossZ>0.),(ab.y>0.))) {
      ${inside}=!${inside};
    }
  }`)
    let d=ctx.bind(`sqrt(${dist})*select(1.,-1.,${inside})`)
    if(height!==undefined) {
      const box=ctx.bind(`vec2f(${d},abs(${p}.z)-${f(height/2)})`)
      d=ctx.bind(`min(max(${box}.x,${box}.y),0.)+length(max(${box},vec2f(0)))`)
    }
    return ctx.bind(`vec2f(${d},${f(ctx.paint(paint))})`)
  })
}

/** Extrude an XY polygon along Z, centered about zero. The last edge closes automatically. */
export function extrude(points:readonly XY[],height:number) { return profile(points,positive(height)) }
/** Rotate a closed [radius, y] profile about the Y axis. */
export function revolve(points:readonly XY[]) { return profile(points) }

type Leaf = {a:XYZ, b?:XYZ, r:number}
type Bounds = {lo:number[],hi:number[]}
function bounds(items:Leaf[]):Bounds {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
  for(const {a,b=a,r} of items) {
    for(let i=0;i<3;i++){
      lo[i]=Math.min(lo[i],a[i]-r,b[i]-r)
      hi[i]=Math.max(hi[i],a[i]+r,b[i]+r)
    }
  }
  return {lo,hi}
}

// Preorder linear BVH. An interior record stores its center, negative escape
// index, half size and right-child index. A leaf stores a sphere or two endpoints with radius.
// Skipping a rejected subtree requires neither recursion nor a GPU stack.
function flatten(items:Leaf[],accelerate:boolean) {
  const table:number[]=[]
  function visit(list:Leaf[]) {
    if(!accelerate || list.length<=6){
      for(const {a,b,r} of list) {
        table.push(...a,r)
        if(b) table.push(...b,r)
      }
      return
    }
    const {lo,hi}=bounds(list)
    const center=lo.map((x,i)=>finite((x+hi[i])/2))
    const half=lo.map((x,i)=>finite(Math.max(center[i]-x,hi[i]-center[i])*1.000002))
    const axis=half.indexOf(Math.max(...half))
    const slot=table.length+3
    table.push(...center,0,...half,0)
    list.sort(({a,b=a},{a:c,b:d=c})=>a[axis]+b[axis]-c[axis]-d[axis])
    const mid=list.length>>1
    visit(list.slice(0,mid))
    table[slot+4]=table.length/4
    visit(list.slice(mid))
    table[slot]=-table.length/4
  }
  visit(items)
  if(table.length/4>2**24) throw RangeError('Exceeded exact BVH escape-index range')
  return table
}

// Index nearest candidates in an octree. A fixed point on the reference
// segment gives an upper distance at every query in the cell. For each
// point on a rival segment, the difference of squared distances is affine.
// Testing its minimum at all eight corners therefore covers the whole cell.
function cells(items:Leaf[],extent:number) {
  const data:number[]=[]
  // Budget both CPU work and storage. Fall back to the ordinary BVH
  // for dense overlaps, extreme scales or an oversized index.
  if(extent<1e-12 || extent>1e15 || items.length>4096 ||
     items.some(({a,b=a,r})=>Math.max(...a.map(Math.abs),...b.map(Math.abs),r)>extent)) return
  let budget=5000000
  const pad=extent*.00002
  const rows=items.map(({a,b=a,r},i)=>{
    const offset=data.length/4
    data.push(...a,r)
    if(items[i].b)data.push(...b,r)
    const u=b[0]-a[0],v=b[1]-a[1],w=b[2]-a[2]
    return {offset,x:a[0],y:a[1],z:a[2],r,u,v,w,len:u*u+v*v+w*w||1}
  })
  type Row=typeof rows[number]
  function squared(row:Row,x:number,y:number,z:number) {
    x-=row.x; y-=row.y; z-=row.z
    const t=Math.min(1,Math.max(0,(x*row.u+y*row.v+z*row.w)/row.len))
    x-=t*row.u; y-=t*row.v; z-=t*row.w
    return x*x+y*y+z*z
  }
  const root=data.length/4
  const upper=new Float64Array(8)
  function visit(list:Row[],x:number,y:number,z:number,h:number,depth:number):number {
    if((budget-=list.length)<0 || data.length>=2**21)return 0
    let best=Infinity,ref=list[0]
    for(const row of list){
      const d=Math.sqrt(squared(row,x,y,z))-row.r
      if(d<best){best=d;ref=row}
    }
    const dx=x-ref.x,dy=y-ref.y,dz=z-ref.z
    const t=Math.min(1,Math.max(0,(dx*ref.u+dy*ref.v+dz*ref.w)/ref.len))
    const a=dx-t*ref.u,b=dy-t*ref.v,c=dz-t*ref.w
    for(let i=0;i<8;i++)upper[i]=(a+(i&1?h:-h))**2+(b+(i&2?h:-h))**2+(c+(i&4?h:-h))**2
    const keep:Row[]=[]
    for(const row of list){
      // Bound the radius correction 2*d*diff+diff² over the cell.
      const diff=row.r-ref.r+pad
      const reach=Math.max(0,best+ref.r+(diff>0?2:-2)*h)
      const adjust=diff*(2*reach+diff)
      for(let i=0;i<8;i++){
        if(squared(row,x+(i&1?h:-h),y+(i&2?h:-h),z+(i&4?h:-h))<=upper[i]+adjust){
          keep.push(row)
          break
        }
      }
    }
    const start=data.length/4
    if(keep.length<=8 || depth===0) {
      for(let i=0;i<keep.length;i+=4){
        for(let j=0;j<4;j++) data.push((keep[i+j]??keep[i]).offset)
      }
      // The first index and block count share one exact f32 integer.
      data[4*start]+=8192*Math.ceil(keep.length/4)
      return -start
    }
    data.push(0,0,0,0,0,0,0,0)
    h/=2
    for(let i=0;i<8;i++){
      const child=visit(keep,x+(i&1?h:-h),y+(i&2?h:-h),z+(i&4?h:-h),h,depth-1)
      if(!child)return 0
      data[4*start+i]=child
    }
    return start
  }
  if(visit(rows,0,0,0,extent,8)>0)return {data,root}
}
function cluster(items:Leaf[],accelerate:boolean,extent?:number) {
  const segments=!!items[0].b
  const tree=accelerate && items.length>6
  const table=flatten(items,tree)
  if(extent!==undefined)extent=positive(extent)
  const index=tree && extent?cells(items,extent):undefined
  return groupAware((ctx,p,paint)=>{
    const previous=tree && ctx[groupHit]
    const at=records(ctx,table)
    const count=ctx.bind(table.length/4+"u")
    // Test the existing padded BVH root. Always visit inside the box
    // and include near ties so the later material can still win. The
    // absolute floor protects lengths whose squared f32 value flushes to zero.
    const result=count+'Group'
    if(previous) {
      // A smooth union can lower the prior result by blending with a
      // more distant group. Include the full positive blend radius.
      const gap=previous.radius?'+max(0.,'+previous.radius+')':''
      ctx.line(`var ${result}:vec2f=${previous.hit};
  if(all(abs(${p}-${at('0u')}.xyz) <= (${at('1u')}.xyz+vec3f(max(1e-18,${result}.x${gap})))*1.00001)){`)
    }
    const distance=count+'Min'
    const leaf=segments
      ? `sdCapsule(${p},row.xyz,${at('i+1u')}.xyz,row.w)`
      : `length(${p}-row.xyz)-row.w`
    const grid=ctx.store && index
    ctx.line(`var ${distance}=1e38;`)
    if(grid && extent){
      const cell=records(ctx,grid.data)
      ctx.line(`if(all(abs(${p})<=vec3f(${f(extent)}))){
    var q=${p};
    var h=${f(extent)};
    var node=${grid.root};
    for(var j=0;j<8;j++){
      let side=q>vec3f(0.);
      let k=select(0u,1u,side.x)+select(0u,2u,side.y);
      node=i32(${cell('u32(node)+select(0u,1u,side.z)')}[k]);
      if(node<0){break;}
      h*=.5;
      q-=select(vec3f(-h),vec3f(h),side);
    }
    let start=u32(-node);
    let end=start+u32(${cell('start')}.x)/8192u;
    for(var block=start;block<end;block++){
      var ids=vec4u(${cell('block')});
      ids.x%=8192u;
      ${[0,1,2,3].map(k=>`{
        let i=ids[${k}];
        let row=${cell('i')};
        ${distance}=min(${distance},${segments?`sdCapsule(${p},row.xyz,${cell('i+1u')}.xyz,row.w)`:leaf});
      }`).join('\n')}
    }
  }else{`)
    }
    ctx.line(`${tree?`
  {
    // Seed the upper bound by descending towards a nearby leaf.
    var i=0u;
    for (var depth=0u;depth<24u;depth++) {
      let row=${at('i')};
      if(row.w>0.) {
        ${distance}=${leaf};
        break;
      }
      let right=u32(${at('i+1u')}.w);
      let dl=${p}-${at('i+2u')}.xyz;
      let dr=${p}-${at('right')}.xyz;
      i=select(right,i+2u,dot(dl,dl)<dot(dr,dr));
    }
  }`:''}
  for(var i=0u; i<${count};) {
    let row=${at('i')};${tree?`
    if(row.w<0.) {
      let lower=sdBox(${p}-row.xyz,${at('i+1u')}.xyz);
      i=select(i+2u,u32(-row.w),lower>${distance});
      continue;
    }`:''}
    ${distance}=min(${distance},${leaf});
    i+=${segments?2:1}u;
  }`)
    if(grid)ctx.line('}')
    const value=ctx.bind(`vec2f(${distance},${f(ctx.paint(paint))})`)
    if(!previous) return value
    ctx.line(`${result}=${combineHits(result,value,'union',previous.radius)}; }`)
    return result
  },tree)
}

/** Static union of [x, y, z, radius] spheres sharing a single material.
 * Disable acceleration only to compare against the exhaustive scan. */
export function sphereCloud(samples:readonly SphereSample[],options:{accelerate?:boolean,indexRadius?:number}={}) {
  if(!samples.length) throw RangeError('Empty sphere cloud')
  return cluster(samples.map(sample=>{
    const [x,y,z,r]=point(sample,4)
    return {a:[x,y,z],r:positive(r)}
  }),options.accelerate??true,options.indexRadius)
}

/** Static union of independent [ax, ay, az, bx, by, bz, radius] capsules.
 * Coincident endpoints make a sphere. All samples share one material. */
export function capsuleCloud(samples:readonly CapsuleSample[],options:{accelerate?:boolean,indexRadius?:number}={}) {
  if(!samples.length) throw RangeError('Empty capsule cloud')
  return cluster(samples.map(sample=>{
    const [ax,ay,az,bx,by,bz,r]=point(sample,7)
    return {a:[ax,ay,az],b:[bx,by,bz],r:positive(r)}
  }),options.accelerate??true,options.indexRadius)
}

/** Uniform Catmull–Rom tube approximated by round-ended capsules.
 * segments is the subdivision count per span. Set it to one for a polyline. */
export function tube(points:readonly XYZ[],radius:number,options:{closed?:boolean,segments?:number,indexRadius?:number}={}) {
  const r=positive(radius)
  const {closed=false,segments=6}=options
  if(!Number.isInteger(segments)||segments<1||segments>1024) throw RangeError('Expected 1–1024 subdivisions per span')
  const knots=points.map(p=>point(p,3))
  if(closed && knots.length>1 && knots[0].every((v,j)=>v===knots.at(-1)![j])) knots.pop()
  const n=knots.length
  if(n<(closed?3:2)) throw RangeError('A tube needs at least two open or three closed knots')
  const at=(i:number)=>knots[closed?(i+n)%n:Math.max(0,Math.min(i,n-1))]
  const leaves:Leaf[]=[]
  let previous=knots[0]
  for(let i=0;i<(closed?n:n-1);i++){
    const a=at(i-1), b=at(i), c=at(i+1), d=at(i+2)
    for(let j=1;j<=segments;j++){
      const t=j/segments
      const next:XYZ=j===segments?c:[0,1,2].map(k=>{
        const m=.5*(c[k]-a[k]), h=.5*(d[k]-b[k]), v=c[k]-b[k]
        return finite(b[k]+t*(m+t*(3*v-2*m-h+t*(m+h-2*v))))
      }) as unknown as XYZ
      leaves.push({a:previous,b:next,r})
      previous=next
    }
  }
  return cluster(leaves,true,options.indexRadius)
}
