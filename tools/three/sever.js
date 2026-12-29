import {Line3,Vector3} from 'three/webgpu'

// Above the bridge (top y=.141), each box contains just one tower.
// The apex reaches |x|=1.02 and z=.921. The mirrored relays span
// 2.15 <= |x| <= 3.585 and -.63 <= z <= .9255, including the low wing.
export const crownBounds={cx:0,cz:0,x:1.04,z:.94,bottom:.16,top:4.26,maxHeight:2.58}
const relay={cz:.15,x:.75,z:.81,bottom:.16,top:3.05,maxHeight:1.94}
export const towers=[crownBounds,{...relay,cx:-2.87},{...relay,cx:2.87}]
export const boreLength=40
const stored=p=>new Vector3(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z))

// A capsule is convex. If all four corners lie inside one finite
// brush, the entire tile is gone. Subdivide across brush seams. The
// budget can reject narrow overlaps, never accept an unverified gap.
// Keep the widest bore proving each tile so superseded small cuts don't
// rush the impact.
function coveredRadius(corners,axes,impactRadius){
  const closest=new Vector3()
  const distance=(line,p)=>line.closestPointToPoint(p,true,closest).distanceTo(p)
  const mid=(a,b)=>a.clone().lerp(b,.5)
  let budget=65536,usedCurrent=false
  function tile(a,b,c,d,cuts,depth){
    budget-=cuts.length
    if(budget<0)return false
    const center=mid(a,c)
    const reach=Math.max(center.distanceTo(a),center.distanceTo(b))
    const nearby=[]
    let hit=false,widest=0
    for(const cut of cuts){
      if(cut.radius<=widest)continue
      const {axis,r}=cut
      const gap=distance(axis,center)-r
      if(gap>reach)continue
      if(gap<=0){
        hit=true
        if(distance(axis,a)<=r&&distance(axis,b)<=r&&distance(axis,c)<=r&&distance(axis,d)<=r){
          usedCurrent ||= cut.current
          if(cut.radius>=impactRadius)return true
          widest=cut.radius
        }
      }
      if(!widest)nearby.push(cut)
    }
    if(widest){impactRadius=widest;return true}
    if(!hit||depth>=8)return false
    const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),da=mid(d,a)
    const next=depth+1
    return tile(a,ab,center,da,nearby,next)&&tile(ab,b,bc,center,nearby,next)
      &&tile(center,bc,c,cd,nearby,next)&&tile(da,center,cd,d,nearby,next)
  }
  // An unrelated gesture must never dislodge an old unsupported section.
  if(tile(...corners,axes,0)&&usedCurrent)return impactRadius
}

// Sparse bores leave scallops. Probe the actual front and back walls from
// breach.js. Two uncut points on one vertical line meet after a drop of 2h.
// These pairs can advance impact only after full separation is proven.
function contactRadius(cx,n,offset,radius,axes){
  const [center,z0,w,d,top]=cx?[Math.sign(cx)*2.79,.08,.615,.68,1.83]:[0,0,.87,.79,2.27]
  const upper=new Vector3(),lower=new Vector3(),q=new Vector3()
  // Long histories can include hundreds of holes in unrelated buildings.
  // The confirmed plane is above zero and a probe extends at most r/n.y.
  if(axes.length>64){
    const height=(top+radius/n.y)/2
    const mid=new Vector3(center,top-height,z0)
    const reach=Math.hypot(w,height,d)+.003
    axes=axes.filter(({axis,radius})=>axis.closestPointToPoint(mid,true,q).distanceToSquared(mid)<=(radius+reach)**2)
  }
  function removed({axis,radius}){
    const r2=(radius+.003)**2
    return axis.closestPointToPoint(upper,true,q).distanceToSquared(upper)<=r2||
      axis.closestPointToPoint(lower,true,q).distanceToSquared(lower)<=r2
  }
  const levels=32
  let level=levels,bestX,bestZ,budget=65536
  function probe(x,z){
    const y=(offset-n.x*x-n.z*z)/n.y
    for(let k=level-1;k>0;k--){
      const h=radius*k/(levels*n.y)
      if(y+h>top)continue
      upper.set(x,y+h,z)
      lower.set(x,y-h,z)
      if((budget-=axes.length)<0)return
      const blocker=axes.find(removed)
      if(blocker){
        // A separate, older hole can block just this height. Stop only
        // when the same convex brush covers the path to the cut plane.
        upper.y=y
        if(blocker.axis.closestPointToPoint(upper,true,q).distanceToSquared(upper)<=(blocker.radius+.003)**2)break
        continue
      }
      level=k
      bestX=x
      bestZ=z
    }
  }
  for(const z of [z0-d,z0+d])for(let i=-10;i<=10;i++)probe(center+w*i/10,z)
  // The narrowest part can fall between columns. Refine only around
  // a shorter gap, without revisiting the full grid.
  if(level<levels)for(const step of [w/20,w/40]){
    const x=bestX
    if(x-step>=center-w)probe(x-step,bestZ)
    if(x+step<=center+w)probe(x+step,bestZ)
  }
  return radius*level/levels
}

// Propose a plane from the latest perspective stroke. Previous bores
// may come from other cameras, use other radii or end inside the tower.
export function sever(contacts,tower=crownBounds,earlier=[]){
  const first=contacts[0],eye=first?.start
  if(!first||!contacts.every(c=>c.start.equals(eye)))return
  // For a single new hit, try continuing a row of taps at this pose.
  const last=contacts.length>1?contacts.at(-1):earlier.findLast(c=>c.start.equals(eye))
  if(!last)return
  const normal=new Vector3().crossVectors(first.ray,last.ray).normalize()
  if(normal.y<0)normal.negate()
  if(!(normal.y>=.72))return
  const offset=eye.dot(normal)
  const {cx,cz,x:w,z:d,bottom,maxHeight}=tower
  const corners=[]
  for(const [x,z] of [[cx-w,cz-d],[cx+w,cz-d],[cx+w,cz+d],[cx-w,cz+d]]){
    const y=(offset-normal.x*x-normal.z*z)/normal.y
    if(!(y>=bottom+.02&&y<=maxHeight))return
    corners.push(new Vector3(x,y,z))
  }
  const axes=[]
  function add({start,end,radius},current){
    const r=Math.fround(radius)-.01 // leave clearance for field and hit tolerances
    if(radius>0&&Number.isFinite(r))axes.push({axis:new Line3(stored(start),stored(end)),r,current,radius})
  }
  for(const cut of contacts)add(cut,true)
  for(const cut of earlier)add(cut,false)
  // Even a cut too small to certify a tile can remove a contact point.
  const radius=coveredRadius(corners,axes.filter(c=>c.r>0),first.radius)
  if(radius)return {normal,offset,radius,impactRadius:contactRadius(cx,normal,offset,radius,axes)}
}
