// A closed triangle knot converted once, then animated with the solid API.
import {box,defineScene,input,add,mul,sphere,spin,torus,union,wave} from '../dist/index.js'
import {drillModel} from './player/drill.js'
import {bakeMeshAsync} from '../dist/stl-async.js'
import {fitImport} from './player/fit.js'
import {bakeMesh,fromGrid,fromMesh,readBinarySTL} from '../dist/stl.js'

// Replace this function with positions and triangle indices from an asset.
function knot(){
  const positions=[],indices=[]
  const {cos,sin,PI}=Math, n=96, m=16
  const curve=t=>[.525*(sin(t)+2*sin(2*t)),.525*(cos(t)-2*cos(2*t)),-.56*sin(3*t)]
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const unit=v=>v.map(x=>x/Math.hypot(...v))
  for(let i=0;i<n;i++){
    const t=2*PI*i/n, p=curve(t), before=curve(t-.001)
    const dir=unit(curve(t+.001).map((x,k)=>x-before[k]))
    const side=unit(cross(dir,[0,0,1])),up=cross(dir,side)
    for(let j=0;j<m;j++){
      const u=2*PI*j/m
      positions.push(...p.map((x,k)=>x+.343*(cos(u)*side[k]+sin(u)*up[k])))
      const a=i*m+j,b=i*m+(j+1)%m
      const c=(a+m)%(m*n),d=(b+m)%(m*n)
      indices.push(a,c,b,b,c,d)
    }
  }
  return {positions,indices}
}
export function relic(mesh){
  return cutaway(fromMesh(mesh,{resolution:60}))
}
function cutaway(cast,{normalRadius=.024,radius}={}){
  const jade=cast.material('#0e897c',{metallic:.63,roughness:.21,iridescence:.31,film:544})
  const brass=s=>s.material('#ff9b24',.87,.19,.15)
  const glow=s=>s.material('#ff7314',.23,.15,3.7)
  const slot=brass(box(.063,5,5).repeat(46,.118))
  const opening=add(input(0),wave(-2.4,2.4,6))
  const cutter=slot.intersect(box(6,6,6).translate(add(opening,-3),0,0))
  const shell=jade.subtract(cutter,.006)
  const core=glow(cast.round(-.066))
  const hoops=union(
    brass(torus(2.124,.016)),
    glow(torus(2.165,.004)),
    brass(box(.061,.019,.029).translate(2.031,0,0).radial(108)),
    glow(sphere(.028).translate(2.126,0,0).radial(12))
  ).rotateX(Math.PI/2).rotateZ(mul(spin(6),1/3)).translate(0,0,-1.23)
  const body=union(shell,core)
  const present=(part,y,z)=>union(part.rotateY(y).rotateZ(z),hoops)
  const scene=defineScene({
    title:'Relic · cutaway',duration:6,radius:3.5,normalRadius,
    solid:present(body,wave(-.45,.45,6),mul(spin(6),1/3)),
    controls:[{label:'Cut position',min:-4.8,max:4.8,value:0}],
    environment:{sky:'#060f1f',horizon:'#165169',ground:'#02151f',studio:1.24,
      falloff:6,stars:2.4,nebula:'#1c554f'},
    lens:{bloom:.43,vignette:.87,fringe:.0007,grain:.008},
    lighting:{key:[-.55,.87,.33],exposure:1.06,shadows:.8},
    camera(t){
      const a=t*Math.PI/3
      return {eye:[1.7*Math.sin(a),.35+.48*Math.sin(a),7.16+.67*Math.cos(a)],
        target:[0,0,0],fov:33}
    }
  })
  // The CLI receives an ordinary immutable scene. The player creates a new
  // editor per mount so Reset model never reuses a cached brush history.
  scene.compileModel=function(renderer,options){
    const angles=t=>[-.45*Math.cos(Math.PI*t/3),Math.PI*t/9]
    return drillModel(renderer,this,body,part=>present(part,input(2),input(3)),angles,radius,options)
  }
  return scene
}
// Keep headless imports usable in Node and avoid blocking the browser
// during the default knot bake. The gallery module caches this scene.
export default typeof Worker==='undefined' ? relic(knot()) :
  cutaway(fromGrid(await bakeMeshAsync(knot(),{resolution:60})))

// Gallery imports stay local. Center the object and fit the same camera.
export async function openModel(file,{signal,onProgress}={}) {
  if(file.size>84+50000*50) throw RangeError('Choose a binary STL with at most 50,000 triangles.')
  const bytes=await file.arrayBuffer()
  signal?.throwIfAborted()
  const {positions}=readBinarySTL(bytes)
  const resolution=fitImport(positions)
  const bake=typeof Worker==='undefined' ? bakeMesh : bakeMeshAsync
  const grid=await bake({positions},{resolution,signal,onProgress})
  // Slots and drills only remove material. Keep the baked padding on
  // both sides of the local origin even if welding moved one edge.
  const radius=grid.origin.map((v,i)=>Math.max(-v,v+(grid.size[i]-1)*grid.spacing))
  const normalRadius=Math.min(.024,.4*grid.spacing)
  return {...cutaway(fromGrid(grid),{normalRadius,radius}),title:'Relic · '+file.name.slice(0,42)}
}
