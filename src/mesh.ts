// Optional integration. Resolve both Three imports to the host app's own build.
import { BackSide, StorageBufferAttribute, BoxGeometry, Object3D, Mesh, MeshStandardNodeMaterial,
  InstancedMesh, Matrix4, Matrix3, Vector3, Vector4, Ray, type Node } from 'three/webgpu'
import { Fn, context, storage, modelWorldMatrix, cameraWorldMatrix, cameraNear, cameraFar, cameraProjectionMatrix, highpModelViewMatrix, highpModelNormalViewMatrix,
  mat3, mat4, varying, positionGeometry, referenceAttribute, transformNormalToView, positionLocal, uniform, vec3, vec4, wgslFn } from 'three/tsl'
import type { Solid, defineScene } from './index.js'
import { primitives } from './fields.js'
import { createTableSync } from './uploads.js'
import type { RayHit, Ray as LocalRay, createRaycaster, RayState } from './raycast.js'

export interface SDFIntersection {
  object: SDFMesh
  instanceId?: number
  /** World-space position, normal and distance from the ray origin. */
  point: Vector3
  normal: Vector3
  distance: number
  /** Solid-local coordinates and compiled material index for editing. */
  local: RayHit
}

export interface SDFPicker {
  (ray: Ray): Promise<SDFIntersection | null>
  batch(rays: readonly Ray[]): Promise<(SDFIntersection | null)[]>
  dispose(): void
}

export interface SDFMeshOptions {
  /** Local half extent of the bounding cube, enclosing all animation. */
  radius: number
  /** Maximum field samples per view or shadow ray. Default 96. */
  steps?: number
  roughness?: number
  /** Allocate an InstancedMesh with this capacity. */
  count?: number
}

export type SDFMesh = Mesh<BoxGeometry, MeshStandardNodeMaterial> & {
  /** User inputs. For a scene with an update callback, set these before setTime. */
  readonly controls: Vector4
  /** Fragment node for procedural materials in local SDF coordinates. */
  readonly hitPositionNode: typeof import('three/tsl').positionLocal
  /** Also applies scene.update to a fresh copy of controls, if defined. */
  setTime(seconds: number): void
  /** Create a world-ray picker for this mesh. Dispose it separately. */
  createPicker(device: GPUDevice): Promise<SDFPicker>
  dispose(): void
}

export type InstancedSDFMesh = InstancedMesh<BoxGeometry, MeshStandardNodeMaterial> & SDFMesh

const finiteFloat=(x:number)=>Number.isFinite(x)&&Number.isFinite(Math.fround(x))

function checkControls({x,y,z,w}:Vector4){
  if(!finiteFloat(x)||!finiteFloat(y)||!finiteFloat(z)||!finiteFloat(w))
    throw RangeError('Expected four finite float32 controls')
}

function checkBackend(renderer:unknown){
  // r188 types the object hooks as WebGLRenderer even for WebGPURenderer.
  const {backend}=renderer as {backend?:{isWebGPUBackend?:boolean}}
  if(!backend?.isWebGPUBackend){
    const cause=backend ? 'WebGL backend (forceWebGL or automatic fallback)' : 'WebGLRenderer'
    throw Error('three-sdf cannot use '+cause+'. Use WebGPURenderer from three/webgpu with WebGPU enabled.')
  }
}

export function createSDFMesh(solid: Solid, options: SDFMeshOptions & {count:number}): InstancedSDFMesh
export function createSDFMesh(scene: ReturnType<typeof defineScene>, options: Partial<SDFMeshOptions> & {count:number}): InstancedSDFMesh
export function createSDFMesh(solid: Solid, options: SDFMeshOptions): SDFMesh
export function createSDFMesh(scene: ReturnType<typeof defineScene>, options?: Partial<SDFMeshOptions>): SDFMesh
export function createSDFMesh(source:Solid|ReturnType<typeof defineScene>, options:Partial<SDFMeshOptions>={}) {
  const scene='solid' in source ? source : undefined
  const {radius=scene?.radius,steps=96,roughness,count}=options
  const solid='solid' in source ? source.solid : source
  if (radius===undefined || !finiteFloat(radius) || !(Math.fround(radius*.00015)>0) || !finiteFloat(radius*2))
    throw RangeError('Expected a positive local half extent')
  if (!Number.isInteger(steps) || steps < 1 || steps > 1024) throw Error('Expected 1–1024 steps')
  if (roughness !== undefined && !(Number.isFinite(roughness) && roughness>=0 && roughness<=1)) throw Error('Expected roughness in [0,1]')
  if(count!==undefined && (!Number.isSafeInteger(count)||count<0)) throw RangeError('Expected a nonnegative instance count')
  const initial=new Vector4(0,0,0,0)
  if((scene?.controls?.length??0)>4) throw RangeError('Expected at most four controls')
  scene?.controls?.forEach(({value},i)=>initial.setComponent(i,value))
  checkControls(initial)
  return buildMesh(solid,{radius,steps,roughness,count},scene,initial,0)
}

function instanceNodes(){
  const matrix=referenceAttribute('instanceMatrix','mat4') as unknown as Node<'mat4'>
  // r188 typings only expose element() on arrays.
  const columnAt=(m:Node<'mat4'>,i:number)=>(m as Node<'mat4'> & {element(i:number):Node<'vec4'>}).element(i)
  const a=columnAt(matrix,0).xyz,b=columnAt(matrix,1).xyz,c=columnAt(matrix,2).xyz
  const bc=b.cross(c),det=a.dot(bc)
  // Three chooses winding once per draw. Reflect the cube parameterization
  // for negative determinants so the entry and exit faces stay consistent.
  const local=positionGeometry.mul(vec3(det.sign(),1,1))
  const proxy=matrix.mul(vec4(local,1)).xyz
  const mv=highpModelViewMatrix.mul(matrix)
  const column=(i:number)=>varying(columnAt(mv,i)).setInterpolation('flat')
  const view=mat4(column(0),column(1),column(2),column(3))
  // Cofactors give the inverse transpose even under shear.
  const normal=(v:Node<'vec3'>)=>varying(highpModelNormalViewMatrix.mul(v.div(det))).setInterpolation('flat')
  return {proxy,local:varying(local),view,normal:mat3(normal(bc),normal(c.cross(a)),normal(a.cross(b)))}
}

function instances(geometry:BoxGeometry,material:MeshStandardNodeMaterial,capacity:number){
  const mesh=new InstancedMesh(geometry,material,capacity)
  // Frustum tests precede render hooks, including in the shadow pass.
  let count=capacity,version=-1,active=-1,sphere=mesh.boundingSphere
  Object.defineProperty(mesh,'count',{
    get:()=>count,
    set(value:number){
      if(!Number.isInteger(value)||value<0||value>capacity) throw RangeError('Instance count outside capacity')
      count=value
    }
  })
  Object.defineProperty(mesh,'boundingSphere',{
    get(){
      if(version!==mesh.instanceMatrix.version||active!==count){
        version=mesh.instanceMatrix.version
        active=count
        sphere=null
      }
      return sphere
    },
    set(value){sphere=value}
  })
  mesh.setColorAt=()=>{throw Error('SDF instances share one solid material')}
  mesh.getMorphAt=mesh.setMorphAt=()=>{throw Error('SDF instances do not support morph targets')}
  return mesh
}

function buildMesh(solid:Solid,options:SDFMeshOptions & {steps:number},
  scene:ReturnType<typeof defineScene>|undefined,initial:Vector4,time:number):SDFMesh {
  const {radius,steps,roughness,count}=options
  const {shader:field,shapeData,tables}=solid.compile({storageReference:'isoTable.value'})
  // Three allocates its own binding slots. Give its storage node a stable
  // name so all field calls (including surface normals) use the same table.
  const rows=shapeData && new StorageBufferAttribute(shapeData,4)
  const buffer=rows && storage(rows,'vec4').toReadOnly().setName('isoTable')
  const sync=createTableSync(tables,shapeData?.length??0)
  // rows already contains the fresh compile snapshot. Prime our version
  // tracking now. Three retains ranges queued before allocating the buffer,
  // which would force a second full transfer on the first edit.
  sync(()=>{})
  function upload(){
    if(!rows)return
    if(sync((offset,data)=>{
      rows.array.set(data,offset)
      rows.addUpdateRange(offset,data.length)
    })) rows.needsUpdate=true
  }
  const controls=uniform(initial)
  const clock=uniform(time)
  const trace=wgslFn(`
fn isoTrace(start:vec3f, direction:vec3f, seconds:f32, knobs:vec4f${rows?', firstRow:vec4f':''}) -> vec4f {
  frame.controls=knobs;
  let ray=normalize(direction);
  frame.ray=ray;
  var p=start;
  for(var step=0;step<${steps};step++){
    let hit=map(p,seconds);
    if(hit.x < ${radius} * .00015) { return vec4f(p,hit.y); }
    p+=ray*hit.x;
    if(any(abs(p)>vec3f(${radius} * 1.0001))) { break; }
  }
  discard;
  return vec4f(0.);
}
struct IsoFrame { controls: vec4f, ray: vec3f }
var<private> frame: IsoFrame;
${primitives}
${field}`)
  const normalAt=wgslFn(`
fn isoNormal(p:vec3f,seconds:f32) -> vec3f {
  let h=vec2f(1.,-1.)*(${radius}*.00045);
  // Keep a single call site for large fields that the driver inlines.
  let offsets=array<vec3f,4>(h.xyy,h.yyx,h.yxy,h.xxx);
  var g=vec3f(0.);
  for(var i=0;i<4;i++){
    let d=offsets[i];
    g+=d*map(p+d,seconds).x;
  }
  if(dot(g,g)>0.){return normalize(g);}
  // A flat or singular field still needs a nonzero normal for Three.
  return -frame.ray;
}`)
  const paintAt=wgslFn(`
fn isoPaint(hit:vec4f,seconds:f32) -> vec4f {
  return pigment(hit.xyz,hit.w,seconds);
}`)
  const finishAt=wgslFn(`
fn isoFinish(hit:vec4f,seconds:f32) -> vec2f {
  return finish(hit.xyz,hit.w,seconds);
}`)
  const instance=count===undefined?undefined:instanceNodes()
  const local=instance?.local??positionLocal
  const view=instance?.view??highpModelViewMatrix
  const normal=instance?.normal??highpModelNormalViewMatrix
  // For model-view Lp+t the normal matrix is transpose(inverse(L)).
  // Multiply a row vector by it to apply inverse(L) to the view ray or eye.
  const direction=Fn(({camera})=>{
    if(camera && 'isOrthographicCamera' in camera)return vec3(0,0,-1).mul(normal)
    const eye=view.mul(vec4(0,0,0,1)).xyz.negate().mul(normal)
    return local.sub(eye)
  })()
  // r188 forwards depthNode to the shadow override. Rasterize exit faces
  // so a near plane inside the box still covers the entire shadow ray.
  const start=Fn(({material})=>{
    if(!material || !('isShadowPassMaterial' in material))return local
    const entry=wgslFn(`
fn isoEntry(p:vec3f, delta:vec3f, remaining:f32) -> vec3f {
  let ray=normalize(delta);
  let extent=vec3f(${radius});
  let t=(extent+sign(ray)*p)/max(abs(ray),vec3f(1e-20));
  let back=min(min(t.x,t.y),min(t.z,remaining*length(delta)));
  return p-ray*max(back,0.);
}`)
    const depth=view.mul(vec4(local,1)).z.negate()
    // Local distance vector per unit of shadow-camera depth.
    const delta=direction.div(view.mul(vec4(direction,0)).z.negate())
    return entry(local,delta,depth.sub(cameraNear)) as Node<'vec3'>
  })()
  const args:Node[]=[start,direction,clock,controls]
  if(buffer) args.push(buffer.element(0))
  const sample=(trace(...args) as Node<'vec4'>).toVar()
  const viewHit=view.mul(vec4(sample.xyz,1)).toVar()
  // A visible proxy can hide a hit beyond the far plane. Clip in view
  // space before depth clamping, independent of projection and maskNode.
  const hit=Fn(()=>{
    viewHit.z.lessThan(cameraFar.negate()).discard()
    return sample
  })().toVar()
  const finish=(finishAt(hit,clock) as Node<'vec2'>).toVar()
  const paint=(paintAt(hit,clock) as Node<'vec4'>).toVar()
  const clip=cameraProjectionMatrix.mul(viewHit).toVar()
  const material=new MeshStandardNodeMaterial()
  // Material bindings do not own storage attributes in Three. The rows
  // belong to this material, including when a host disposes it directly.
  if(rows) material.addEventListener('dispose',()=>rows.dispose())
  if(roughness===undefined) material.roughnessNode=finish.x
  else material.roughness=roughness
  material.emissiveNode=paint.rgb.mul(finish.y)
  material.shadowSide=BackSide
  if(instance) material.positionNode=instance.proxy
  material.receivedShadowPositionNode=instance?cameraWorldMatrix.mul(viewHit).xyz:modelWorldMatrix.mul(vec4(hit.xyz,1)).xyz
  material.depthNode=clip.z.div(clip.w)
  // Point and spot lights use the same surface position as depth.
  // Use the same camera-relative transform for proxy vertices and implicit hits.
  material.contextNode=context({positionView:viewHit.xyz,getViewZ:()=>viewHit.z,
    modelViewMatrix:highpModelViewMatrix,modelNormalViewMatrix:highpModelNormalViewMatrix})
  const gradient=normalAt(hit.xyz,clock) as Node<'vec3'>
  material.normalNode=(instance?normal.mul(gradient):transformNormalToView(gradient)).normalize()
  material.colorNode=paint.rgb
  material.metalnessNode=paint.a
  const geometry=new BoxGeometry(radius*2,radius*2,radius*2)
  const group=count===undefined?undefined:instances(geometry,material,count)
  const mesh=Object.assign(group??new Mesh(geometry,material),{
    controls:scene?.update ? controls.value.clone() : controls.value,
    hitPositionNode:hit.xyz
  }) as SDFMesh
  // A proxy triangle is never a picking hit.
  mesh.raycast=()=>{}
  mesh.createPicker=device=>createPicker(device,mesh,solid,{radius,steps},controls,clock,group)
  let disposed=false
  // WebGLRenderer.compile skips object hooks.
  material.onBeforeCompile=(_,renderer)=>checkBackend(renderer)
  mesh.onBeforeShadow=checkBackend
  mesh.onBeforeRender=renderer=>{
    checkBackend(renderer)
    if(disposed) throw Error('Disposed SDF mesh. Create a fresh mesh with createSDFMesh().')
    checkControls(controls.value)
    upload()
  }
  mesh.clone=(recursive=true)=>{
    // Preserve both pending inputs and the last applied pose without replaying update.
    const clone=buildMesh(solid,options,scene,controls.value.clone(),clock.value)
    if(group){
      const target=clone as InstancedSDFMesh
      target.instanceMatrix.copy(group.instanceMatrix)
      target.count=group.count
    }
    clone.controls.copy(mesh.controls)
    Object3D.prototype.copy.call(clone,mesh,recursive)
    return clone
  }
  mesh.copy=()=>{ throw Error('SDF mesh copy() cannot replace bindings. Use clone() or createSDFMesh().') }
  // A scene update transforms a fresh copy of the caller's inputs. Feeding
  // the previous frame's output back in would accumulate offsets on seeks.
  mesh.setTime=seconds=>{
    if(!finiteFloat(seconds)) throw RangeError('Invalid time')
    checkControls(mesh.controls)
    if(scene?.update) {
      const values=mesh.controls.toArray()
      scene.update(seconds,values)
      if(values.length!==4 || ![0,1,2,3].every(i=>finiteFloat(values[i])))
        throw RangeError('Expected four finite slots')
      controls.value.fromArray(values)
    }
    clock.value=seconds
  }
  const dispose=mesh.dispose.bind(mesh)
  mesh.dispose=()=>{
    if(disposed)return
    disposed=true
    mesh.removeFromParent()
    dispose()
    mesh.geometry.dispose()
    material.dispose()
  }
  return mesh
}

// Keep the transformed inputs used by this mesh. Replaying scene.update here
// would both duplicate work and risk picking a pose that was never rendered.
async function createPicker(device:GPUDevice,mesh:SDFMesh,solid:Solid,bounds:SDFMeshOptions,
  controls:{value:Vector4},clock:{value:number},group?:InstancedMesh):Promise<SDFPicker> {
  const {createRaycaster}=await import('./raycast.js')
  const cast=await createRaycaster(device,solid,bounds)
  const batch=async (rays:readonly Ray[])=>{
    if(!Array.isArray(rays)||rays.length>1024) throw RangeError('Expected up to 1024 Three rays')
    mesh.updateWorldMatrix(true,false)
    // Snapshot everything before submission. A pointer, parent or animated
    // control can move while the readback is still in flight.
    if(group)return pickInstances(mesh,group,rays,cast,{time:clock.value,values:controls.value.toArray()})
    const world=mesh.matrixWorld.clone()
    const det=world.determinant()
    if(!det||!Number.isFinite(det)) throw RangeError('Expected an invertible world transform')
    const inverse=world.clone().invert()
    const normalMatrix=new Matrix3().setFromMatrix4(inverse).transpose()
    const origins=rays.map(ray=>ray.origin.clone())
    const local=rays.map(ray=>{
      const {origin,direction}=ray.clone().applyMatrix4(inverse)
      return {origin:origin.toArray(),direction:direction.toArray()}
    })
    const hits=await cast.batch(local,{time:clock.value,values:controls.value.toArray()})
    return hits.map((hit,i)=>{
      if(!hit)return null
      const point=new Vector3(...hit.point).applyMatrix4(world)
      const normal=new Vector3(...hit.normal).applyNormalMatrix(normalMatrix)
      return {object:mesh,point,normal,distance:point.distanceTo(origins[i]),local:hit}
    })
  }
  return Object.assign(async (ray:Ray)=>(await batch([ray]))[0],{batch,dispose:cast.dispose})
}

async function pickInstances(mesh:SDFMesh,group:InstancedMesh,rays:readonly Ray[],
  cast:Awaited<ReturnType<typeof createRaycaster>>,state:RayState){
  const origins=rays.map(ray=>ray.origin.clone())
  const nearest=Array<SDFIntersection|null>(rays.length).fill(null)
  const {geometry}=mesh
  if(!geometry.boundingBox)geometry.computeBoundingBox()
  const ray=new Ray(),inverse=new Matrix4()
  type Candidate=LocalRay & {index:number,instanceId:number,world:Matrix4}
  const batches:Candidate[][]=[[]]
  let batch=batches[0]
  for(let instanceId=0;instanceId<group.count;instanceId++){
    const world=new Matrix4()
    group.getMatrixAt(instanceId,world)
    world.premultiply(mesh.matrixWorld)
    const det=world.determinant()
    if(!Number.isFinite(det)) throw RangeError('Expected a finite instance world transform')
    // Zero scale is Three's usual way to hide one instance.
    if(!det)continue
    inverse.copy(world).invert()
    for(let index=0;index<rays.length;index++){
      ray.copy(rays[index]).applyMatrix4(inverse)
      if(!ray.intersectsBox(geometry.boundingBox!))continue
      if(batch.length===1024){
        batch=[]
        batches.push(batch)
      }
      batch.push({index,instanceId,world,origin:ray.origin.toArray(),direction:ray.direction.toArray()})
    }
  }
  // Submit all chunks before yielding so edits cannot split a stroke.
  const results=await Promise.all(batches.map(chunk=>cast.batch(chunk,state)))
  results.forEach((hits,k)=>hits.forEach((hit,j)=>{
    if(!hit)return
    const {index,instanceId,world}=batches[k][j]
    const point=new Vector3(...hit.point).applyMatrix4(world)
    const distance=point.distanceTo(origins[index]),old=nearest[index]
    if(old && old.distance<=distance)return
    const normal=new Vector3(...hit.normal).applyNormalMatrix(new Matrix3().getNormalMatrix(world))
    nearest[index]={object:mesh,instanceId,point,normal,distance,local:hit}
  }))
  return nearest
}
