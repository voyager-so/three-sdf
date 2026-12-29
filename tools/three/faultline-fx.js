// Build the emitter history once. Every frame is an absolute-time evaluation
// so scrubbing backwards and rendering isolated frames follow the same paths.
import * as T from 'three/webgpu'

const {sin,cos,PI,exp,sqrt,min,max}=Math
const v=(...xyz)=>new T.Vector3(...xyz)
const up=v(0,1,0)
const color=(...rgb)=>new T.Color().setRGB(...rgb)

// A shared, feathered noise map for smoke and the finer mist over the water.
function billow(rand){
  const n=128,data=new Uint8Array(n*n*4).fill(255)
  const grain=Float32Array.from({length:n*n},rand)
  const at=(x,y)=>grain[y*n+x]
  const mix=(a,b,u)=>a+(b-a)*u
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let f=0
    for(let size=32;size>=2;size/=2){
      const i=Math.floor(x/size),j=Math.floor(y/size)
      const u=x/size-i,w=y/size-j
      f+=sqrt(size)*mix(mix(at(i,j),at(i+1,j),u),mix(at(i,j+1),at(i+1,j+1),u),w)
    }
    const r=Math.hypot(x-64,y-64)/64
    data[(y*n+x)*4+3]=255*min(1,max(0,1-r)**1.5*max(0,.31*f-1.18))
  }
  const map=new T.DataTexture(data,n,n)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

function instances(scene,shape,material,count){
  const mesh=new T.InstancedMesh(shape,material,count)
  mesh.frustumCulled=false
  mesh.setColorAt(0,color(1,1,1))
  scene.add(mesh)
  return mesh
}

function update(mesh,count){
  mesh.count=count
  if(!count)return
  for(const attribute of [mesh.instanceMatrix,mesh.instanceColor]){
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0,count*attribute.itemSize)
    attribute.needsUpdate=true
  }
}

export function effects(scene,{begin,end,water,hit,edge}){
  let seed=815
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const signed=()=>rand()*2-1
  const shards=[],plumes=[]
  const ember=()=>color(2+4*rand(),.17+1.9*rand()**3,.015)
  const steel=()=>rand()<.37?color(.17,.48,.75):color(.016,.031,.057)
  const spray=()=>rand()<.24?color(.68,.34,.29):color(.19,.46,.71)
  for(let i=0;i<1370;i++){
    const born=begin+.09+rand()*(end-begin-.18)
    const p=hit(born),angle=2*PI*rand(),speed=.29+rand()*2.85
    const velocity=v(-.28-speed*rand(),.26+cos(angle)*speed,.37+speed*rand())
    shards.push({born,p,velocity,life:.35+.69*rand(),size:.008+.016*rand(),tint:ember()})
  }
  // Shed part of the moving rim with its inherited velocity and part of
  // the static rim at rest. Positions are evaluated in the two local frames.
  for(let i=0;i<690;i++){
    const born=end+rand()*2.1,u=rand(),moving=rand()<.64
    const p=edge(u,moving?born:undefined)
    const velocity=v(-.2+signed(),.53*signed(),.4+.63*rand())
    if(moving)velocity.addScaledVector(edge(u,born+.01).sub(p),100)
    const chunk=rand()<.29
    shards.push({born,p,velocity,life:1.41,size:chunk ? .023+.062*rand() : .01+.016*rand(),
      tint:chunk?steel():ember(),spin:chunk?6+9*rand():0})
  }
  for(let i=0;i<54;i++){
    const born=begin+.12+rand()*2.92
    const p=born<end?hit(born):edge(rand())
    plumes.push({born,p,life:1.47+rand(),velocity:v(-.25+.23*signed(),.29+.51*rand(),.3+.31*rand()),
      size:.64+rand(),spin:signed(),tint:color(.045,.027,.034)})
  }
  // The splash front travels from the near corner to the roof as it lands.
  for(let i=0;i<2760;i++){
    const u=rand(),born=4.13+u*.31+.15*rand()
    const side=rand()<.5?-1:1
    const p=v(1.72+u*1.35+side*.81,water,2.43+u*3.68+.18*signed())
    const velocity=v(side*(1+rand()*1.48),1.31+rand()**2*(4.2+1.8*sin(u*PI)),(u-.4)*3+1.3*signed())
    if(i<106)plumes.push({born,p,life:1.48,velocity:velocity.multiplyScalar(.58),
      size:.72+1.1*rand(),spin:signed(),tint:spray().multiplyScalar(.16+.89*rand()**2),span:u})
    else shards.push({born,p,velocity,life:1.6,size:.006+.018*rand(),tint:spray(),span:u})
  }
  const bits=instances(scene,new T.BoxGeometry(),new T.MeshBasicMaterial(),shards.length)
  const mist=instances(scene,new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map:billow(rand),transparent:true,depthWrite:false,opacity:.74
  }),plumes.length)
  mist.renderOrder=5
  const obj=new T.Object3D(),tint=new T.Color(),velocity=v(),hot=color(2.8,.53,.067)
  let time=0,shift=0
  // Raising the hinge translates the whole rim by the same amount. The
  // shorter crown lands later, with its tip closer to the near corner.
  function launch(p,span,born){
    obj.position.copy(p)
    if(span===undefined){
      obj.position.y+=shift
      return time-born
    }
    obj.position.x+=shift*(.15-.47*span)
    obj.position.z+=shift*(.31-.95*span)
    return time-born-shift*(.35-.12*span)
  }
  // Face the final camera, including manual orbit offsets.
  scene.onBeforeRender=(_,scene,camera)=>{
    let n=0
    for(const {born,life,p,velocity,size,tint:base,spin,span} of plumes){
      const age=launch(p,span,born)
      if(age<=0||age>=life)continue
      const wet=span!==undefined
      const r=size*sqrt(age)*(1-(age/life)**3)
      obj.position.addScaledVector(velocity,age)
      if(wet)obj.position.y-=1.45*age*age
      obj.quaternion.copy(camera.quaternion)
      obj.rotateZ(spin*(age+.4)*(wet ? .45 : 1))
      obj.scale.set(r,wet?r*2:r,1)
      obj.updateMatrix()
      mist.setMatrixAt(n,obj.matrix)
      mist.setColorAt(n++,tint.copy(base).lerp(hot,wet?0:exp(-age*5)))
    }
    update(mist,n)
  }
  return (t,power,delta)=>{
    time=t
    shift=delta
    let n=0
    for(const {born,p,velocity:initial,life,size,tint:base,spin,span} of shards){
      const age=launch(p,span,born)
      if(age<=0||age>=life)continue
      const wet=span!==undefined
      const g=wet?9.8:6.2
      obj.position.addScaledVector(initial,age)
      obj.position.y-=.5*g*age*age
      if(obj.position.y<water)continue
      const w=size*(wet?1:power)*min(1,(life-age)*4)
      if(spin){
        obj.rotation.set(age*spin,age*spin*.6,spin)
        obj.scale.set(w,1.91*w,.42*w)
      }else{
        velocity.copy(initial)
        velocity.y-=g*age
        const length=min(.18,velocity.length()*.031)
        obj.quaternion.setFromUnitVectors(up,velocity.normalize())
        obj.scale.set(w,length,w)
      }
      obj.updateMatrix()
      bits.setMatrixAt(n,obj.matrix)
      bits.setColorAt(n++,tint.copy(base).multiplyScalar(spin||wet?1:power*exp(-age*2.1)))
    }
    update(bits,n)
  }
}
