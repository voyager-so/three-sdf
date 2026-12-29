import { CanvasTarget, NoToneMapping, WebGPURenderer, WebGPUCoordinateSystem, Spherical, Vector3 } from 'three/webgpu'

// A front-face proxy disappears if an orbit puts the eye inside it.
// For a focus inside the padded cube, extend only the clipped directions.
export function placeOrbit(eye,focus,orbit,halfExtent) {
  eye.setFromSpherical(orbit.makeSafe())
  if(halfExtent){
    const face=(p,d)=>d===0 ? Infinity : (Math.sign(d)*halfExtent-p)/d
    const exit=Math.min(face(focus.x,eye.x),face(focus.y,eye.y),face(focus.z,eye.z))
    if(exit>1) eye.multiplyScalar(exit)
  }
  return eye.add(focus)
}

// Three r188 subscribes the renderer to device.lost for the device's
// lifetime. Keep a single renderer per borrowed device, even during races.
const shared=new WeakMap()
function retire(stage,message) {
  if(stage.failure) return
  stage.failure=Error(message)
  stage.renderer.dispose().catch(error=>console.error(error))
}

async function initialize(device,canvas) {
  const renderer=new WebGPURenderer({canvas,antialias:true,device})
  const handler=device?.onuncapturederror
  try {
    await renderer.init()
    if(renderer.coordinateSystem!==WebGPUCoordinateSystem) throw Error('Requires WebGPU')
    const stage={renderer,home:renderer.getCanvasTarget(),failure:null}
    if(device) device.lost.then(()=>retire(stage,'GPU device lost'))
    return stage
  } catch(error) {
    if(device) shared.delete(device)
    await renderer.dispose()
    throw error
  } finally {
    // Three assigns this property during init. Keep host error routing.
    if(device) device.onuncapturederror=handler
  }
}

function acquire(device,canvas) {
  if(!device) return initialize(undefined,canvas)
  if(!shared.has(device)) shared.set(device,initialize(device))
  return shared.get(device)
}

// Keep the canvas and its attachments separate from the standalone pass.
// Both renderers submit work on the player's device and share its frame budget.
export function hybrid(title,label,build) {
  return {
    title:title+' · Three.js', duration:6,
    controls:[{label,min:.65,max:1.18,value:1}],
    async mount(device,providedCanvas) {
      const canvas=providedCanvas??document.createElement('canvas')
      const stage=await acquire(device,canvas)
      if(stage.failure) throw stage.failure
      const {renderer,home}=stage
      let content
      try {
        content=await build(renderer)
      } catch(error) {
        if(!device) await renderer.dispose()
        throw error
      }
      // Only a successful mount needs a target. A stale build can finish
      // after a new scene has already drawn to its own canvas.
      const target=device?new CanvasTarget(canvas):home
      const {scene,camera,animate,actions,toneMapping=NoToneMapping,toneMappingExposure=1}=content
      const spherical=new Spherical(), offset=new Vector3()
      let size,disposed=false
      function prepare(t,{yaw=0,pitch=0,zoom=1,values=[1]}={}) {
        if(camera.zoom!==zoom) { camera.zoom=zoom; camera.updateProjectionMatrix() }
        const focus=animate(t,values[0])
        if(yaw || pitch) {
          spherical.setFromVector3(offset.copy(camera.position).sub(focus))
          spherical.theta+=yaw
          spherical.phi-=pitch
          content.adjustOrbit?.(spherical,yaw)
          placeOrbit(camera.position,focus,spherical,content.orbitHalfExtent)
          camera.lookAt(focus)
        }
      }
      function draw(t,options={}) {
        if(disposed||stage.failure) throw Error('Hybrid renderer unavailable')
        const {width=960}=options
        if(renderer.getCanvasTarget()!==target) renderer.setCanvasTarget(target)
        renderer.toneMapping=toneMapping
        renderer.toneMappingExposure=toneMappingExposure
        // A host or another mount can resize the same supplied canvas.
        const height=width*5/8
        if(width!==size || canvas.width!==Math.floor(width) || canvas.height!==Math.floor(height)) {
          renderer.setSize(width,height,false)
          size=width
        }
        prepare(t,options)
        try {
          // Three r188 advances this counter in RAF. Each explicit draw
          // needs fresh FRAME nodes, without advancing Three's clock.
          renderer._nodes.nodeFrame.frameId++
          renderer.render(scene,camera)
        } catch(error) {
          // A failed Three pass can leave its framebuffer and render stack
          // active. Retire only this renderer and let a later mount retry.
          if(device && !stage.failure) {
            shared.delete(device)
            retire(stage,'Hybrid renderer unavailable')
          }
          throw error
        }
      }
      if(actions) draw.prepare=(t,options)=>{
        prepare(t,options)
        // Raycaster reads matrixWorld. A normal frame updates it in render().
        camera.updateMatrixWorld()
      }
      draw.canvas=canvas
      draw.actions=actions
      draw.dispose=()=>{
        if(disposed) return
        disposed=true
        content.dispose?.()
        scene.traverse(child=>{
          child.geometry?.dispose()
          child.material?.map?.dispose()
          child.material?.dispose()
          if(child.isInstancedMesh) child.dispose()
        })
        if(device) {
          if(renderer.getCanvasTarget()===target) {
            // r188 render() starts an internal RAF. setAnimationLoop(null)
            // only clears its callback. The next render restarts this clock.
            renderer._animation?.stop?.()
            renderer.setCanvasTarget(home)
          }
          target.dispose()
        } else renderer.dispose()
        if(!providedCanvas) canvas.remove()
      }
      if(stage.failure) {
        draw.dispose()
        throw stage.failure
      }
      return draw
    }
  }
}

export async function launch(model) {
  const canvas=document.querySelector('canvas')
  const params=new URLSearchParams(location.search)
  const width=Math.min(1920,Math.max(160,Number(params.get('w'))||960))
  const draw=await model.mount(undefined,canvas)
  if(params.has('capture')){
    window.snap=t=>{draw(t,{width});return canvas.toDataURL('image/png').split(',')[1]}
    return
  }

  // Present the opening pose before measuring playback time. The first
  // submission can compile shaders long after the page has loaded.
  await new Promise(resolve=>requestAnimationFrame(resolve))
  try {
    draw(0,{width})
    await canvas.getContext('webgpu')?.getConfiguration?.()?.device.queue.onSubmittedWorkDone()
  } catch(error) {
    draw.dispose()
    throw error
  }
  let previous,frame,seconds=0
  function resetClock(){previous=undefined}
  function animate(ms){
    if(previous!==undefined&&!document.hidden){
      seconds+=(ms-previous)/1000
      try{draw(seconds,{width})}
      catch(error){
        motion.removeEventListener('change',preference)
        document.removeEventListener('visibilitychange',resetClock)
        draw.dispose()
        document.body.textContent=error.message
        throw error
      }
    }
    previous=ms
    frame=requestAnimationFrame(animate)
  }
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const button=document.createElement('button')
  button.style.cssText='position:fixed;right:1rem;bottom:1rem;min-height:44px;padding:0 1rem;border:1px solid #456077;border-radius:8px;background:#0b1c2e;color:#ebf5ff;font:inherit;cursor:pointer'
  document.body.append(button)
  function play(active){
    if(frame!==undefined)cancelAnimationFrame(frame)
    previous=undefined
    frame=active?requestAnimationFrame(animate):undefined
    button.textContent=active?'Pause animation':'Play animation'
  }
  function preference(){
    button.hidden=!motion.matches
    play(!motion.matches)
  }
  button.onclick=()=>play(frame===undefined)
  document.addEventListener('visibilitychange',resetClock)
  motion.addEventListener('change',preference)
  preference()
}
