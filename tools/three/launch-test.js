// CPU test for the standalone pages. A slow first submission must not
// skip the opening cut, even when the scene mounted several seconds in.
import assert from 'node:assert/strict'
import {launch} from './hybrid.js'

let frame,button,change,visibility,disposed=0,fail=false
globalThis.requestAnimationFrame=fn=>{assert(!frame);return frame=fn}
globalThis.cancelAnimationFrame=fn=>{assert.equal(frame,fn);frame=undefined}
function tick(ms){const next=frame;frame=undefined;next(ms)}
const motion={matches:false,addEventListener(type,fn){change=fn},removeEventListener(type,fn){assert.equal(fn,change);change=null}}
globalThis.matchMedia=()=>motion
const {promise,resolve}=Promise.withResolvers()
const queue={onSubmittedWorkDone:()=>promise}
const canvas={getContext:()=>({getConfiguration:()=>({device:{queue}})}),toDataURL:()=>',png'}
globalThis.document={
  addEventListener(type,fn){visibility=fn},
  removeEventListener(type,fn){assert.equal(fn,visibility);visibility=null},
  querySelector:()=>canvas,createElement:()=>({style:{}}),body:{append:b=>button=b}}
globalThis.window={}
globalThis.location={search:'?w=320'}
const times=[]
const model={async mount(){
  const draw=(t,{width})=>{
    if(fail)throw Error('Frame failed')
    assert.equal(width,320)
    times.push(t)
  }
  draw.dispose=()=>{disposed++}
  return draw
}}
const start=launch(model)
await Promise.resolve()
tick(4500)
await Promise.resolve()
assert.deepEqual(times,[0])
assert(!frame)
resolve()
await start
tick(8500)
tick(8625)
assert.deepEqual(times,[0,.125])
assert(button.hidden)
motion.matches=true
change()
assert(!frame&&!button.hidden)
button.onclick()
tick(14500)
tick(14750)
button.onclick()
assert(!frame)
assert.deepEqual(times,[0,.125,.375])
button.onclick()
tick(15000)
visibility()
tick(45000)
tick(45125)
assert.deepEqual(times,[0,.125,.375,.5])
fail=true
assert.throws(()=>tick(45250),/Frame failed/)
assert.equal(disposed,1)
assert.equal(document.body.textContent,'Frame failed')
assert(!change&&!visibility&&!frame)
fail=false

times.length=0
const still=launch(model)
await Promise.resolve()
tick(17000)
await still
assert(!frame&&!button.hidden)
assert.deepEqual(times,[0])
location.search+='&capture'
await launch(model)
assert.equal(window.snap(3.5),'png')
assert.deepEqual(times,[0,3.5])
assert(!frame)
console.log('Standalone opening pose, slow submission, reduced motion, play/pause and capture passed')
