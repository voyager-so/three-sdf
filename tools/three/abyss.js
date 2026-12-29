import * as T from 'three/webgpu'
import { uniform, uv, wgslFn } from 'three/tsl'
import { sphere, cylinder, torus, wave, spin } from '../../dist/index.js'
import { createSDFMesh } from '../../dist/mesh.js'

import { hybrid } from './hybrid.js'

export default hybrid('Abyss','Bell and ribbons', renderer=>{
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(36,1.6,.1,75)
  const tau=Math.PI*2
  const clock=uniform(0)
  let seed=4789
  function random(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return seed/4294967296
  }

  // Refracted surface light fans outward with depth. The backdrop uses the
  // camera's field of view so the silt and the creature parallax against it.
  const ocean = wgslFn(`
  fn deepwater(st:vec2f, a:f32)->vec3f{
    let d=1.-st.y;
    let ray=(st.x-.83+.02*sin(a))/(.36+d);
    let fold=ray+.035*sin(15.*ray+a)+.015*sin(28.*ray-2.*a);
    let shafts=pow(.5+.5*cos(35.*fold+a),3.)*.27+
      .25*pow(.5+.5*cos(17.*fold-2.*a),4.)+.07*cos(108.*fold+2.*a);
    let light=exp(-3.9*d-2.8*abs(st.x-.77+.33*d));
    let haze=.16+.16*cos(.7+st.x*4.);
    return vec3f(.002,.004,.021)+vec3f(.0,.31,.38)*light*(.38+shafts)+
      vec3f(.005,.011,.032)*(1.-d)*haze*5.;
  }`)
  const sky=new T.MeshBasicNodeMaterial({depthWrite:false,depthTest:false})
  sky.colorNode=ocean(uv(),clock)
  const water=new T.Mesh(new T.PlaneGeometry(45,28),sky)
  water.position.z=-34
  water.renderOrder=-10
  camera.add(water)
  scene.add(camera)

  const moon=new T.DirectionalLight(0x6bdcff,2.8)
  const edge=new T.DirectionalLight(0xff5799,3.9)
  moon.position.set(4,6,-3)
  edge.position.set(-5,-3,1)
  scene.add(moon,edge,new T.HemisphereLight(0x2867cf,0x751578,1.1))
  const creature=new T.Group()
  scene.add(creature)

  // A changing shell of twelve fused lobes with a luminous lip. The surfaces
  // of the interior and the skirt deform continuously during the pulse.
  const lobes=sphere(.81).translate(wave(.30,.395,3),-.085,0).radial(12)
  const dome=lobes.union(sphere(.895).translate(0,.025,0),.26)
    .intersect(cylinder(1.29,2.4).translate(0,1.07,0),.135)
    .material('#242b85',.23,.32,.22)
  const cavity=sphere(.94).translate(.163,-.55,0).radial(12)
    .material('#ff4070',.14,.32,.59)
  const lip=sphere(.119).translate(wave(1.009,1.104,3),-.073,0).radial(36)
    .material('#4822c9',.04,.19,.45)
  const glow=torus(.985,.035).material('#ff9078',.1,.28,1.25)
  const bell=dome.subtract(cavity,.07).union(lip,.085).union(glow)
    .ripple('y',.048,[4,0,-4],spin(3))
  const body=createSDFMesh(bell,{radius:1.28,steps:84})
  body.material.transparent=true
  body.material.opacity=.88

  // Each ridge subdivides into glowing radial canals. Sample the actual
  // surface hit, so the patterns adhere to the bell as it flexes.
  const canals=wgslFn(`
  fn canals(p:vec3f,a:f32) -> vec3f{
    let r=length(p.xz);
    let h=p.y;
    let q=atan2(p.z,p.x+1.e-7);
    let v=q*6.+.16*sin(8.*h+2.*a)+.084*sin(15.*r-a);
    let beat=.5+.5*cos(10.*r-7.*h-4.*a);
    let rib=abs(sin(v));
    let branches=abs(cos(v*4.+.64*sin(14.*h+a)));
    let beads=exp(-20.*(1.-cos(49.*h+3.*sin(v*4.)+2.*a)));
    let net=exp(-8.*branches)*(.31+beads)*smoothstep(.11,.65,r);
    let blue=vec3f(.03,.76,1.)*(net+exp(-5.*rib)*.32);
    let gold=vec3f(1.,.32,.12)*exp(-15.*rib)*(.58+beat);
    let rim=vec3f(.025,.62,.87)*exp(-17.*abs(h+.025*sin(24.*q+2.*a)));
    let flush=vec3f(.54,.04,.18)*exp(-6.*abs(h-.14));
    return smoothstep(-.08,.02,h)*(blue+gold+flush)+rim;
  }`)
  body.material.emissiveNode=body.material.emissiveNode.add(canals(body.hitPositionNode,clock))
  body.renderOrder=2
  creature.add(body)

  // Soft additive billboards surround the pulsing organs. The same intensity
  // falloff is sampled by the isolated particles in the water.
  const size=128
  const data=new Uint8Array(size*size*4)
  for(let i=0;i<size*size;i++){
    const x=(i%size+.5)/size*2-1, y=(Math.floor(i/size)+.5)/size*2-1
    const r=x*x+y*y
    data.set([255,255,255,Math.round(255*Math.exp(-r*5.8))],i*4)
  }
  const fogTexture=new T.DataTexture(data,size,size)
  fogTexture.magFilter=T.LinearFilter
  fogTexture.needsUpdate=true
  function aura(x,y,z,r,color,opacity,order=0) {
    const material=new T.SpriteMaterial({map:fogTexture,color,opacity,blending:T.AdditiveBlending,depthWrite:false})
    const sprite=new T.Sprite(material)
    sprite.position.set(x,y,z)
    sprite.scale.set(r,r,1)
    sprite.renderOrder=order
    creature.add(sprite)
    return sprite
  }
  const heart=aura(0,-.24,.1,2.45,0xff7546,.65,1)
  aura(0,.13,-.28,4.8,0x247bea,.24)
  aura(-.4,-.85,0,2.9,0xf92b71,.19)
  aura(.42,.15,0,3.7,0x1fe6f7,.16)

  // A single dynamic batch for all streamers. Three vertices per rib give
  // each a hot center and a translucent fringe without individual draw calls.
  function streamers() {
    const count=100, segments=84, verts=count*(segments+1)*3
    const pos=new T.BufferAttribute(new Float32Array(verts*3),3).setUsage(T.DynamicDrawUsage)
    const col=new T.BufferAttribute(new Float32Array(verts*4),4).setUsage(T.DynamicDrawUsage)
    const g=new T.BufferGeometry()
    const indices=[], lines=[]
    for(let j=0;j<count;j++){
      const lace=j<15, mid=j<40 && !lace
      const phi=j*tau*.381966
      const tint=lace ? (j%4===0 ? 0xffd175 : 0xff6782)
        : mid ? 0xfe6eac : (j%3 ? 0x35d5f8 : 0xbaaaff)
      const length=lace ? 1.48+random()*.68 : mid ? 1.7+random()*1.46 : 1.18+random()*2.15
      lines.push({phi,lace,mid,length,color:new T.Color(tint),
        r:lace ? .13+.29*random() : mid ? .52+.26*random() : 1.047,
        width:lace ? .047+random()*.062 : mid ? .014+random()*.017 : .012+random()*.014})
      for(let i=0;i<segments;i++){
        const b=(j*(segments+1)+i)*3
        for(let a=b;a<b+2;a++)indices.push(a,a+1,a+3,a+1,a+4,a+3)
      }
    }
    g.setIndex(indices)
    g.setAttribute('position',pos)
    g.setAttribute('color',col)
    const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
      blending:T.AdditiveBlending,transparent:true,depthWrite:false,forceSinglePass:true})
    const mesh=new T.Mesh(g,material)
    mesh.frustumCulled=false
    mesh.renderOrder=3
    creature.add(mesh)
    return (a,pulse)=>{
      let k=0
      for(const {phi,lace,mid,length,color,r,width} of lines) {
        for(let i=0;i<=segments;i++){
          const s=i/segments, d=s*length
          const bend=d*(.24*Math.cos(2*a-2.1*d)+.23*Math.cos(a+.66*d))
          const beta=phi+.25*Math.sin(2*a-2*d+phi)+.13*d*(lace?8:1)
          const radius=r*(1-pulse*.095)+.16*Math.sin(1.7*d-2*a+phi*3)*s
          const x=radius*Math.cos(beta)+bend+.07*Math.sin(5*d+phi-2*a)*s
          const z=radius*Math.sin(beta)+.13*s*Math.sin(a+phi+d*2)
          const y=-.065-d+.15*s*Math.sin(phi+2*a-1.4*d)+.08*(1-s)*Math.sin(4*phi-2*a)
          const f=lace?Math.sin(30*d+phi-2*a):0
          const light=Math.pow(.5+.5*Math.cos(d*6+phi-3*a),8)
          const intensity=(.36+.56*light)*(1-s**3)*(lace ? .72 : mid ? .93 : .63)
          const w=width*(1+.34*f)*(.64+.36*(1-s))
          for(let j=-1;j<=1;j++) {
            pos.setXYZ(k,x+j*w,y+j*.6*f*w,z)
            col.setXYZW(k++,color.r+.23*light,color.g+.32*light,color.b+.20*light,j===0?intensity:0)
          }
        }
      }
      pos.needsUpdate=col.needsUpdate=true
    }
  }
  const flow=streamers()

  function plankton(){
    const mat=new T.MeshBasicMaterial({map:fogTexture,transparent:true,blending:T.AdditiveBlending,depthWrite:false})
    const cloud=new T.InstancedMesh(new T.PlaneGeometry(),mat,1600)
    cloud.frustumCulled=false
    cloud.renderOrder=4
    const motes=[]
    for (let i=0;i<cloud.count;i++) {
      const r=.014+.053*random()**4
      const z=7*random()-3
      motes.push([10*random()-5,7*random()-3.5,z,r,i*1.2])
      cloud.setColorAt(i,new T.Color(i%9?0x83eeff:0xffba68).multiplyScalar(.1+random()**4*.9))
    }
    scene.add(cloud)
    const m=new T.Matrix4()
    return a=>{
      motes.forEach(([x,y,z,size,b],i)=>{
        const r=size*(1+.38*Math.cos(a*2+b))
        m.makeScale(r,r,1).setPosition(x+.15*Math.sin(a+b),y+.13*Math.cos(a+b),z)
        cloud.setMatrixAt(i,m)
      })
      cloud.instanceMatrix.needsUpdate=true
    }
  }
  const dust=plankton()

  const focus=new T.Vector3(0,0,0)
  function animate(t,size) {
    const a=t*tau/6
    clock.value=a
    const pulse=.5+.5*Math.cos(2*a)
    body.setTime(t)
    body.scale.set(1,.87+.24*pulse,1)
    creature.position.set(.34+.31*Math.sin(a),.77+.16*Math.sin(2*a-.6),.12*Math.cos(a))
    creature.rotation.set(-.14+.19*Math.sin(a),.35*Math.sin(a),-.43+.17*Math.cos(a))
    heart.material.opacity=.42+.40*pulse
    camera.position.set(1.25*Math.sin(a),-.34+.56*Math.cos(a),7.65+.21*Math.sin(a))
    camera.lookAt(focus)
    flow(a,pulse)
    dust(a)
    creature.scale.setScalar(size)
    return focus
  }
  return {scene,camera,animate}
})
