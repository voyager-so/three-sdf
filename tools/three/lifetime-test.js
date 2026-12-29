// Exercise Three's real backend init, CanvasTarget and disposal on the CPU.
// No rendering or browser needed.
import assert from 'node:assert/strict'
import {ACESFilmicToneMapping,NoToneMapping,PerspectiveCamera,Scene} from 'three/webgpu'
import {hybrid} from './hybrid.js'

const canvas=()=>({width:1,height:1,style:{},remove(){this.removed=true}})
globalThis.document={createElementNS:canvas,createElement:canvas}
const frames=new Set()
globalThis.self={
  requestAnimationFrame(fn){frames.add(fn);return fn},
  cancelAnimationFrame(id){frames.delete(id)}
}
const {promise:lost,resolve:lose}=Promise.withResolvers()
const host=()=>{}
const device={lost,features:new Set(),onuncapturederror:host,destroy(){assert.fail('Borrowed device destroyed')}}
const seen=new Set()
let latest
const model=(options={},ready)=>hybrid('Test','Size',async renderer=>{
  seen.add(renderer)
  await ready
  // Keep render() and its internal RAF intact. Skip the actual GPU work.
  renderer._renderScene=()=>{latest=renderer}
  return {scene:new Scene(),camera:new PerspectiveCamera(),animate(){},...options}
})
const {promise:gate,resolve:open}=Promise.withResolvers()
const delayed=model({},gate).mount(device)
const current=await model().mount(device)
assert.equal(device.onuncapturederror,host)
current(0,{width:320})
const target=latest.getCanvasTarget()
assert.equal(latest.domElement,current.canvas)
open()
const stale=await delayed
stale.dispose()
assert(stale.canvas.removed)
assert.equal(latest.getCanvasTarget(),target)
assert(!current.canvas.removed)
assert.equal(seen.size,1)
assert.equal(frames.size,1)

const other=await model({toneMapping:ACESFilmicToneMapping,toneMappingExposure:1.1}).mount(device)
other(0,{width:640})
assert.equal(latest.domElement,other.canvas)
assert.equal(latest.toneMapping,ACESFilmicToneMapping)
current(0,{width:320})
assert.equal(latest.toneMapping,NoToneMapping)
assert.equal(latest.toneMappingExposure,1)
assert.equal(current.canvas.width,320)
assert.equal(other.canvas.width,640)
other.dispose()
await assert.rejects(model({},Promise.reject(Error('aborted'))).mount(device),/aborted/)
assert.equal(latest.getCanvasTarget(),target)
assert(latest.backend.has(target))
current.dispose()
assert.equal(frames.size,0,'No idle RAF after releasing the active canvas')
assert(!latest.backend.has(target))
assert.notEqual(latest.getCanvasTarget(),target)

for(let i=0;i<10;i++) (await model().mount(device)).dispose()
assert.equal(seen.size,1)
assert.equal(device.onuncapturederror,host)
const supplied=canvas()
const survivor=await model().mount(device,supplied)
const alternate=await model().mount(device,supplied)
survivor(0,{width:320})
assert.equal(frames.size,1,'Manual render restarts the frame clock')
alternate(0,{width:640})
survivor(0,{width:320})
assert.equal(supplied.width,320)
supplied.height=10
survivor(0,{width:320})
assert.equal(supplied.height,200)
alternate.dispose()
assert.equal(frames.size,1,'Inactive target disposal preserves the active clock')
const pending=Promise.withResolvers()
let released=false
const loading=model({dispose(){released=true}},pending.promise).mount(device)
let disposals=0
const dispose=latest.dispose.bind(latest)
latest.dispose=()=>{disposals++;return dispose()}
lose({reason:'destroyed'})
await new Promise(setImmediate)
pending.resolve()
await assert.rejects(loading,/device lost/)
assert(released)
assert.equal(disposals,1)
assert.equal(frames.size,0)
assert.throws(()=>survivor(0),/unavailable/)
survivor.dispose()
assert.equal(supplied.removed,undefined)
await assert.rejects(model().mount(device),/device lost/)

// Throw after r188 has bound an offscreen target. A later scene must not
// inherit the failed render's still-bound framebuffer or render depth.
const loss=Promise.withResolvers(), retryDevice={...device,lost:loss.promise}
let broken
const failing=await hybrid('Fail','Size',renderer=>{
  broken=renderer
  const scene=new Scene()
  scene.onBeforeRender=()=>{
    assert.equal(renderer.getRenderTarget().width,320)
    throw Error('render interrupted')
  }
  return {scene,camera:new PerspectiveCamera(),animate(){}}
}).mount(retryDevice)
const disposeBroken=broken.dispose.bind(broken)
const delayDispose=Promise.withResolvers(), late=Promise.withResolvers()
let stopped=0
broken.dispose=async()=>{stopped++;await delayDispose.promise;return disposeBroken()}
const staleBuild=model({},late.promise).mount(retryDevice)
await new Promise(setImmediate)
assert.throws(()=>failing(0,{width:320}),/render interrupted/)
const replacement=await model().mount(retryDevice)
replacement(0,{width:640})
assert(latest!==broken,'A failed render must retire its renderer')
assert.equal(latest.getRenderTarget(),null)
delayDispose.resolve()
await new Promise(setImmediate)
assert.equal(frames.size,1)
late.resolve()
await assert.rejects(staleBuild,/unavailable/)
failing.dispose()
const next=await model().mount(retryDevice)
const live=latest
next(0)
assert.equal(latest,live)
replacement.dispose()
next.dispose()
loss.resolve({reason:'destroyed'})
await new Promise(setImmediate)
assert.equal(stopped,1)
assert.equal(frames.size,0)
console.log('Three device reuse, independent targets, stale loads, renderer failure and host listeners passed')
