import * as T from 'three/webgpu'

const {sin,cos,exp,min,max}=Math
const clamp=x=>max(0,min(1,x))

// Bake overlapping waves at different scales once. Each cloud rolls a
// different part of this soft charcoal texture into the light.
export function dustMap(){
  const n=64,data=new Uint8Array(n*n*4)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1
    const edge=max(0,1-u*u-v*v)
    let noise=0
    for(let i=0;i<20;i++){
      const q=u*cos(i*2.4)+v*sin(i*2.4)
      noise+=.17*.93**i*sin(q*4*2**(i/4)+i*1.7)
    }
    const shade=255*clamp(.79+.32*noise)
    const alpha=edge*clamp(.86*edge+noise-.13)
    data.set([shade,shade,shade,255*alpha],4*(y*n+x))
  }
  const map=new T.DataTexture(data,n,n)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

export function implosion(scene,tower,map){
  let seed=741+Math.floor(tower.cx*100)
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const dust=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map,transparent:true,depthWrite:false
  }),80)
  const chips=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),256)
  dust.renderOrder=3
  dust.visible=chips.visible=false
  dust.frustumCulled=chips.frustumCulled=false
  scene.add(dust,chips)
  const obj=new T.Object3D(),tint=new T.Color()
  // Fixed vents along the four faces. The cut plane determines their height.
  const vents=length=>Array.from({length},(_,i)=>{
    const a=i%4*Math.PI/2,dx=cos(a),dz=sin(a),side=(rand()-.5)*1.58
    const x=tower.cx+tower.x*(.85*dx+side*dz),z=tower.cz+tower.z*(.85*dz-side*dx)
    // First pressure pulse followed by smaller, staggered jets as floors crush.
    return {x,z,dx,dz,born:.46*rand()**3,speed:.47+.84*rand(),
      lift:rand(),spin:rand()*2-1,size:rand(),heat:rand()**2}
  })
  const puffs=vents(dust.count),rubble=vents(chips.count)
  puffs[0].born=0
  // A second wave of ejecta vents from the failing floors, cooling
  // from orange to grey as it rolls outward. Reuse both instance pools.
  for(let i=0;i<puffs.length;i++)if(i%5>=3)puffs[i].born+=.13+.29*puffs[i].size
  for(let i=0;i<rubble.length;i++)if(i%5>=3)rubble[i].born+=.12+.4*rubble[i].size
  let cut,time,remaining
  // Resolve billboards after manual orbit, without taking over scene callbacks.
  dust.onBeforeRender=(_,scene,camera)=>emit(dust,camera)
  function emit(mesh,camera){
    const {normal,offset,radius}=cut
    const smoke=mesh===dust
    const flash=exp(-210*time*time)
    let count=0
    for(const p of smoke?puffs:rubble){
      const {x,z,dx,dz,speed,lift,spin,size,heat}=p
      const t=time-p.born
      if(t<=0||(!smoke&&t>=1.05))continue
      const y=(offset-normal.x*x-normal.z*z-radius)/normal.y-.035
      const travel=smoke?1-exp(-3.1*t):t*2.8
      const out=speed*travel*(smoke?1.42:1),drift=spin*travel*.36
      obj.position.set(x+dx*out+dz*drift,y,z+dz*out-dx*drift)
      if(smoke){
        obj.position.y+=(1.48*lift-.72)*travel-.45*t*t
        const width=(.66+1.28*size)*travel+.12*clamp(t*30)
        obj.scale.set(width,.86*width,1)
        obj.quaternion.copy(camera.quaternion)
        obj.rotateZ(spin*(3+2*t))
        const glow=(.19+2.05*heat*heat)*exp(-3.4*t)*(1-flash)
        tint.setRGB(.046+glow+.36*flash,.052+.23*glow+flash,.069+.045*glow+2*flash)
      }else{
        obj.position.y+=(2.3*lift-.42)*t-4.3*t*t
        const width=(.009+.025*size**2)*clamp(min(1.05-t,remaining)*4)
        obj.scale.set(width,1.8*width,.53*width)
        obj.rotation.set(spin*16*t,lift*13*t,spin*4)
        const glow=heat**3*exp(-2.8*t)
        tint.setRGB(.027+3*glow+.22*flash,.042+.63*glow+.56*flash,.063+.08*glow+flash)
      }
      obj.updateMatrix()
      mesh.setMatrixAt(count,obj.matrix)
      mesh.setColorAt(count++,tint)
    }
    mesh.count=count
    if(count)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
  return (split,age,sinceContact)=>{
    dust.visible=chips.visible=!!split&&sinceContact>0&&age<2.4
    if(!dust.visible)return
    cut=split
    time=sinceContact
    remaining=2.4-age
    dust.material.opacity=.73*clamp(time/.065)*clamp(remaining/1.15)**2
    dust.visible=dust.material.opacity>=.003
    emit(chips)
    chips.visible=chips.count>0
  }
}
