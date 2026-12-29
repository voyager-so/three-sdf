// Pelagic dawn. All geometry, markings and cloud banks are generated locally.
import * as T from 'three/webgpu'
import {attribute, uniform, uv, wgslFn} from 'three/tsl'
import {ellipsoid, wave} from '../../dist/index.js'
import {createSDFMesh} from '../../dist/mesh.js'
import {hybrid} from './hybrid.js'

const {PI,sin,cos,exp,sqrt}=Math, tau=PI*2
const clamp=x=>Math.min(1,Math.max(0,x))

export default hybrid('Leviathan','Wing span', ()=>{
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(35,1.6,.07,120)
  scene.add(camera)
  let seed=11783
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const v=(...args)=>new T.Vector3(...args)
  const clock=uniform(0)
  function mesh(parent,geometry,material) {
    const shape=new T.Mesh(geometry,material)
    parent.add(shape)
    return shape
  }
  function canvas(w,h) {
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    return c.getContext('2d')
  }
  const table=new Float32Array(256*256).map(random)
  function noise(x,y){
    const i=Math.floor(x),j=Math.floor(y)
    const a=(j&255)*256,b=((j+1)&255)*256,c=i&255,d=(i+1)&255
    x-=i;y-=j;x*=x*(3-2*x);y*=y*(3-2*y)
    return (table[a+c]*(1-x)+table[a+d]*x)*(1-y)+(table[b+c]*(1-x)+table[b+d]*x)*y
  }
  function fbm(x,y) {
    let n=0,w=.5
    for(let j=0;j<7;j++){
      n+=noise(x,y)*w
      x=x*2.1+9.1;y=y*2.1+13.7;w*=.51
    }
    return n-.5
  }
  // Three transparent weather layers, each carried by its own parallax plane.
  function sky(layer){
    const w=1536,h=960,ctx=canvas(w,h)
    const pixels=ctx.createImageData(w,h), data=pixels.data
    const sx=.714,sy=.268
    for(let i=0;i<w*h;i++){
      const x=(i%w)/w, y=Math.floor(i/w)/h, u=(x-sx)*1.6, z=y-sy
      const radius=sqrt(u*u+z*z)
      const light=exp(-3.75*radius)
      let r,g,b,a=1
      if(layer===0){
        const angle=Math.atan2(u,z)
        const rays=.5+.3*sin(angle*35)+.2*sin(angle*61)+.17*sin(107*angle)
        const air=fbm(x*4,y*12)
        const cloud=fbm(x*8+7+air,y*32+air*2)
        const streak=clamp((cloud+air*.67-.07)*3)
        const day=clamp(y*1.8+air*.15+streak*.2)
        const shaft=rays*light*.11
        r=23+day*212+light*133+shaft*255
        g=32+day*95+light*119+shaft*195
        b=76+day*63+light*27+shaft*137
        const disc=clamp((.103-radius)*970)
        const halo=exp(-24*Math.abs(radius-.103))
        r+=halo*80+disc*188
        g+=halo*53+disc*132
        b+=halo*29+disc*72
        if(Math.abs(radius-.134)<.00066||Math.abs(radius-.143)<.00039){
          r+=98;g+=71;b+=38
        }
      }else{
        const e=layer
        const edge=.47+e*.125-.86*Math.pow(Math.abs(x-.56),1.65)
        if(y<edge-.33) continue
        const n=fbm(x*9+e*18,y*4)
        const density=fbm(x*14+n*1.9,y*16+n+e*6)
        const d=y-edge+.32*n+.17*density
        a=clamp(95*d+.32)
        const rim=exp(-Math.max(0,d)*28)
        const cloud=clamp(.29+density+.72*n+rim*.42)
        r=80+cloud*108+light*81+rim*73-(e-1)*52
        g=61+cloud*86+light*61+rim*42-(e-1)*35
        b=117+cloud*39+light*21+rim*23-(e-1)*25
      }
      const k=i*4
      data[k]=r;data[k+1]=g;data[k+2]=b;data[k+3]=a*255
    }
    ctx.putImageData(pixels,0,0)
    const texture=new T.CanvasTexture(ctx.canvas)
    texture.colorSpace=T.SRGBColorSpace
    const distance=[80,38,19][layer]
    const plane=mesh(camera,new T.PlaneGeometry(distance*1.19,distance*.74375),new T.MeshBasicMaterial({
      map:texture,depthWrite:false,alphaTest:layer ? .5 : 0
    }))
    plane.renderOrder=-8+layer
    plane.position.z=-distance
    return plane
  }
  const banks=[sky(0),sky(1),sky(2)]
  // The player changes camera.zoom after animate(). Keep the sky covering
  // the full viewport even at minimum zoom, without scaling the subject.
  scene.onBeforeRender=()=>{
    for(const bank of banks){
      bank.scale.setScalar(Math.max(1,1/camera.zoom))
      bank.updateMatrixWorld()
    }
  }
  const whale=new T.Group()
  scene.add(whale)
  const sun=new T.DirectionalLight(0xffb453,4)
  sun.position.set(4,4,-4)
  const key=new T.DirectionalLight(0x94deff,2.1)
  key.position.set(-3,4,3)
  scene.add(sun,key,new T.HemisphereLight(0xbddcff,0xff8a5d,1.4))

  // The changing jaw opening, brow and lower chin are one implicit volume.
  const head=ellipsoid(1.24,.731,.825)
    .union(ellipsoid(.989,.422,.756).translate(-.351,-.197,0),.16)
    .subtract(ellipsoid(1.15,.029,1.01).rotateZ(wave(.014,.058,6)).translate(-1.115,-.175,0),.031)
    .material('#1c3a5a',.27,.31)
  const skull=createSDFMesh(head,{radius:1.397,steps:65})
  skull.position.x=-1.25
  whale.add(skull)
  // Shadowed interior behind the lips as the mouth opens.
  const palate=mesh(whale,new T.SphereGeometry(1,32,16),new T.MeshBasicMaterial({color:0x191329}))
  palate.position.set(-1.94,-.181,0)
  palate.scale.set(.58,.142,.51)
  const hide=wgslFn(`
    fn markings(p:vec3f)->vec3f {
      let y=p.y;
      let x=p.x;
      let q=abs(p.z);
      let throat=smoothstep(.18,.25,-y);
      let stripe=abs(sin(22.*q-3.*y));
      let throatRibs=throat*mix(.4,1.,smoothstep(.07,.3,stripe));
      let under=vec3f(.32,.42,.43)*throatRibs;
      let band=abs(y-.18-.1*sin(3.*x+.14*sin(y*9.)));
      let ridges=abs(sin(19.*x+2.*y+2.*sin(5.*y)));
      let chevron=exp(-6.*ridges)*smoothstep(.0,.54,y)*.23;
      let detail=abs(sin(43.*x+6.*q)*sin(32.*y+2.*x));
      let scales=.037*detail*vec3f(.16,.81,.92);
      return vec3f(.006,.031,.064)+under+chevron*vec3f(.14,1.,.96)+scales+
        vec3f(.012,.09,.08)*exp(-18.*band);
    }`)
  const pulses=wgslFn(`
    fn pulses(p:vec3f,a:f32)->vec3f {
      let y=p.y;
      let x=p.x;
      let turn=y-.18-.1*sin(3.*x+.14*sin(y*9.));
      let line=exp(-85.*abs(turn));
      let glow=exp(-15.*abs(turn))*.29;
      let speck=pow(abs(cos(x*27.+y*5.)*sin(y*35.+sin(7.*x))),12.)*exp(-6.*abs(turn-.14));
      let path=smoothstep(-1.15,-.55,x);
      let sweep=.51+.49*sin(4.*x-2.*a);
      return path*(line+glow+speck*1.44)*mix(vec3f(.01,.48,.76),vec3f(.08,1.53,1.07),sweep);
    }`)
  function paint(mat,point) {
    mat.colorNode=hide(point)
    mat.emissiveNode=pulses(point,clock)
  }
  paint(skull.material,skull.hitPositionNode)

  // A regular parametric grid keeps its indices and UVs throughout the flight.
  const surfaces=[]
  // Each callback writes to a shared attribute, avoiding per-vertex allocation.
  function patch(nx,ny,mat,point) {
    const g=new T.PlaneGeometry(1,1,nx,ny)
    const p=g.attributes.position
    p.setUsage(T.DynamicDrawUsage)
    g.attributes.normal.setUsage(T.DynamicDrawUsage)
    const obj=mesh(whale,g,mat)
    obj.frustumCulled=false
    const update=(a,wing)=>{
      for(let j=0,i=0;j<=ny;j++){
        for(let k=0;k<=nx;k++,i++){
          point(p,i,k/nx,1-j/ny,a,wing)
        }
      }
      p.needsUpdate=true
      if(!mat.isMeshBasicMaterial) g.computeVertexNormals()
    }
    update(0,1)
    surfaces.push(update)
    return g
  }

  const spine=(u,a)=>.09*u+u*u*(.51+.65*sin(a*2-5*u))
  const sway=(u,a)=>u*u*.58*cos(a-4*u)
  const thick=u=>.763*(1-u)**1.04*(1+.17*sin(u*7))+.035
  const skin=new T.MeshStandardNodeMaterial({side:T.DoubleSide,metalness:.28,roughness:.3})
  const body=patch(82,46,skin,(out,index,u,j,a)=>{
    const q=tau*j,r=thick(u),x=u*4.61
    out.setXYZ(index,-1.12+x,spine(u,a)+r*.92*sin(q),sway(u,a)+r*1.04*cos(q))
  })
  // Carry the implicit texture coordinates with the spine as it bends.
  const bind=body.attributes.position.clone().setUsage(T.StaticDrawUsage)
  for(let i=0;i<bind.count;i++)bind.setX(i,bind.getX(i)+1.25)
  body.setAttribute('rest',bind)
  paint(skin,attribute('rest','vec3'))

  const leaf=wgslFn(`
    fn leaf(st:vec2f,a:f32)->vec3f {
      let u=st.x;
      let v=st.y;
      let ribs=pow(abs(cos(30.*u+1.66*sin(v*3.-a))),12.);
      let h=pow(1.-v,4.);
      let rim=exp(-38.*min(1.-u,u))+exp(-45.*abs(1.-v));
      let edge=mix(vec3f(.11,1.,1.12),vec3f(1.9,.66,.15),v);
      let dark=mix(vec3f(.003,.022,.064),vec3f(.003,.102,.121),u);
      return dark+edge*(rim+.41*ribs)*(.36+.64*v)+.12*h;
    }`)
  const fins=new T.MeshStandardNodeMaterial({side:T.DoubleSide,metalness:.41,roughness:.38})
  fins.colorNode=leaf(uv(),clock)
  fins.emissiveNode=fins.colorNode.mul(.69)
  for(const sign of [-1,1]){
    patch(52,38,fins,(out,index,u,w,a,size)=>{
      const v=w*size
      const chord=(1.70+.42*sin(w*PI))*Math.pow(1-w,.77)
      const ripple=.063*sin(52*u+5*w)*sin(PI*w)
      const spread=.48+2.03*v+.13*sin(u*PI)*sin(w*PI)
      const plane=-.08-.11*sin(PI*u)*(1-w)-.25*v
      const roll=v*(1.35*sin(a-v*2.27-u*.74*(1-w))+.19*sin(7*v-4*u*(1-w)))
      out.setXYZ(index,-1.14+2.81*v**1.77+chord*u, plane+roll+ripple, sign*spread)
    })
    patch(36,32,fins,(out,index,u,w,a)=>{
      const base=1-.19*(1-w)*(1-u)
      const shape=.54*w*w+.21*u*(1-w)+.19*w
      out.setXYZ(index,-1.12+4.61*base+shape,
        spine(base,a)+w*sign*(.83+.32*sin(a))+.18*w*sin(2*a+u*(1-w)),
        sway(base,a)+w*sign*.95+.37*sin(PI*w)*sin(PI*u))
    })
  }
  patch(90,17,fins,(out,index,u,w,a)=>{
    const x=.06+.85*u
    const height=.47*sin(PI*u)**.68*(.69+.31*cos(58*u))
    out.setXYZ(index,-1.12+x*4.61+w*height*.96,spine(x,a)+thick(x)*.90+height*w,
      sway(x,a)+.103*w*cos(6*u-a))
  })

  // Three pairs of flexible, tapering gold-edged barbels trail from the brow.
  const tendrils=new T.MeshBasicMaterial({side:T.DoubleSide,color:0xffd384})
  for(const side of [-1,1]){
    for(let i=0;i<3;i++){
      patch(42,1,tendrils,(out,index,f,w,a)=>{
        const h=.46*f*sin(f*7-2*a+i*.45)
        out.setXYZ(index,-1.98+f*(2.39+i*.64),.21+.057*i+(.8+.12*i)*sin(3*f)+h+
          (w-.5)*(.024-.021*f),side*(.59+.39*f+.18*sin(3.7*f)+i*.045))
      })
    }
    // Crests following the curved gill cover.
    for(let i=0;i<6;i++){
      patch(16,4,fins,(out,index,w,u,a)=>{
        const arc=.8*sin(u*PI)
        out.setXYZ(index,-1.35+i*.14+u*.36+arc*w*.14,.22-.59*u+.09*w*sin(a),
          side*(.7-.032*i+(.21+.019*sin(a+i))*arc*w))
      })
    }
  }
  const ball=new T.SphereGeometry(1,32,20)
  const black=new T.MeshStandardMaterial({color:0x020719,roughness:.17})
  const light=new T.MeshBasicMaterial({color:0xffbe2a})
  for(const s of [-1,1]){
    function dot(color,r,z){
      const eye=mesh(whale,ball,color)
      eye.position.set(-1.80,.042,z*s)
      eye.scale.set(r,r*.62,r*.74)
    }
    dot(black,.132,.727)
    dot(light,.091,.772)
    dot(black,.069,.795)
    dot(light,.019,.841)
  }

  // Two flocks of swifts, all silhouettes in a single deforming buffer.
  const flights=Array.from({length:43},(_,i)=>{
    const near=i<17
    return {
      x:(near ? .35 : -2.45)+(random()-.5)*3.7,
      y:(near ? -1.33 : 1.25)+(random()-.5)*.8,
      z:(near ? .8 : -1.4)+random()*.9,
      span:.049+random()**2*.115, phase:tau*random(),
      beat:9+Math.floor(6*random())
    }
  })
  const flock=new T.BufferGeometry()
  const wings=new T.BufferAttribute(new Float32Array(flights.length*18*3),3)
  wings.setUsage(T.DynamicDrawUsage)
  flock.setAttribute('position',wings)
  mesh(scene,flock,new T.MeshBasicMaterial({color:0x292038,side:T.DoubleSide})).frustumCulled=false
  function glide(a){
    let i=0
    for(const {x,y,z,span:r,phase:p,beat} of flights){
      const X=x+.48*sin(a+p*.53), Y=y+.16*sin(2*a+p)+.14*sin(a+x), Z=z+.31*cos(a+p)
      const bend=.64*sin(beat*a+p)+.19
      const bank=.41*sin(2*a+p)
      for(const s of [-1,1]){
        const j=Y+r*(.36*bend+s*bank*.42)
        const k=Z+s*r*.43
        wings.setXYZ(i++,X-r*.39,Y,Z)
        wings.setXYZ(i++,X-r*.18,j,k)
        wings.setXYZ(i++,X+r*.35,Y,Z)
        wings.setXYZ(i++,X+r*.35,Y,Z)
        wings.setXYZ(i++,X-r*.18,j,k)
        wings.setXYZ(i++,X+r*.08,j,k)
        wings.setXYZ(i++,X+r*.08,j,k)
        wings.setXYZ(i++,X-r*.18,j,k)
        wings.setXYZ(i++,X+r*.33,Y+r*(bend+s*bank),Z+s*r*.87)
      }
    }
    wings.needsUpdate=true
  }

  const focus=v(.045,.08,0)
  function animate(t,size) {
    const a=t*tau/6
    skull.setTime(t)
    clock.value=a
    glide(a)
    for(const update of surfaces)update(a,size)
    whale.position.y=.167*sin(a)
    whale.rotation.set(.12*sin(a),.33+.14*sin(a),-.03+.112*sin(a+.5))
    banks.forEach((plane,i)=>plane.position.x=(1+.26*i)*sin(a-.42*i))
    camera.position.set(-1.52+1.66*cos(a),.33+1.54*sin(a),8.57+.51*cos(a))
    camera.lookAt(focus)
    return focus
  }
  return {scene,camera,animate}
})
