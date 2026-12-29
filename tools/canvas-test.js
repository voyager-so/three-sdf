// Remount onto a real configured canvas and run both closures against one device.
import assert from 'node:assert/strict'
import {launchBrowser} from './browser.js'
import {serve} from './serve.js'
const browser=await launchBrowser()
const {url,server}=await serve()
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url+'/tools/blank.html')
  const result=await page.evaluate(async()=>{
    const {createRenderer,defineScene,sphere,box,groupedUnion}=await import('/dist/index.js')
    const {default:scene}=await import('/examples/starter.js')
    const device=await (await navigator.gpu.requestAdapter()).requestDevice()
    const canvas=document.createElement('canvas')
    canvas.width=80
    canvas.height=50
    device.pushErrorScope('validation')
    const old=await createRenderer(canvas,device)
    let calls=0
    const stale=await old.compile({...scene,lens:{},update(){calls++}})
    stale(0)
    const pending=old.compile(scene).then(()=>null,e=>e.message)
    const active=await createRenderer(canvas,device)
    const draw=await active.compile(scene)
    const reason=await pending
    let rejected
    try {stale.shutter(0,1,4)}catch(e){rejected=e.message}
    old.dispose()
    old.dispose()
    draw(2)
    const first=canvas.toDataURL()
    draw(4)
    const second=canvas.toDataURL()
    const lens=await active.compile({...scene,lens:{}})
    const counts=[64,64,32,0,32,32].map(width=>{
      canvas.width=width
      return lens(0,{accumulate:true})
    })
    canvas.height=0
    counts.push(lens.shutter(0,1,2))
    canvas.height=50
    counts.push(lens(0,{accumulate:true}))
    lens.dispose()

    // The entire red sphere is outside the grid. Rejecting the grid box
    // instead of testing clearance from its edge would lose the center pixel.
    canvas.width=80
    const red=sphere(.4).material('#ff0000',0,.5,5)
    const field=defineScene({solid:groupedUnion(sphere(.1),red.guardedBy(sphere(.5)).translate(2,0,0)),
      title:'Edge',duration:1,radius:3,marchGrid:.01,camera:()=>({eye:[2,0,4],target:[2,0,0],fov:40})})
    const edge=await active.compile(field)
    edge(0)
    const ctx=document.createElement('canvas').getContext('2d')
    ctx.drawImage(canvas,0,0)
    const pixel=Array.from(ctx.getImageData(40,25,1,1).data)
    edge.dispose()

    // gridUnion is only an optimization. Hard, blended and nested unions must
    // match plain unions exactly, with and without the grid.
    const gridDiffs=[]
    for(const marchGrid of [.05,undefined])for(const blend of [0,.2]){
      const shots=[]
      for(const method of ['union','gridUnion']){
        const a=box(1,.7,.8,.05).material('#d04020'),b=sphere(.5).material('#2060d0').translate(.55,.3,.1)
        const solid=a[method](b,blend)[method](sphere(.25).material('#40c060').translate(-.6,.4,.2))
          [method](sphere(.2).translate(0,-.6,.3),blend)
        const shot=await active.compile(defineScene({solid,title:method,duration:1,radius:2,marchGrid,
          camera:()=>({eye:[1.5,1.2,3],target:[0,0,0],fov:40})}))
        shot(0)
        ctx.drawImage(canvas,0,0)
        shots.push(ctx.getImageData(0,0,80,50).data)
        shot.dispose()
      }
      gridDiffs.push([shots[0].filter((x,i)=>x!==shots[1][i]).length,new Set(shots[0]).size>20])
    }

    const {createRaycaster}=await import('/dist/raycast.js')
    const cast=async(solid,x=0)=>{
      const pick=await createRaycaster(device,solid,{radius:2})
      try {return (await pick([x,0,4],[0,0,-1]))?.point[2]??null}
      finally {pick.dispose()}
    }
    // Characterize field-space convergence and single-cell folding.
    const ball=sphere(.5)
    const hits=[await cast(ball),await cast(ball.twistY(100,.5)),
      await cast(ball.ripple('x',.1,[0,500,0])),await cast(ball.twistY(12000,.5),.05),
      await cast(sphere(.1).translate(.55,0,0).repeat(2,1),.05),
      await cast(sphere(.1).translate(.05,0,0),.05)]
    await device.queue.onSubmittedWorkDone()
    const error=await device.popErrorScope()
    device.destroy()
    await device.lost
    let lostDraw,lostCompile
    try {draw(0)}catch(e){lostDraw=e.message}
    try {await active.compile(scene)}catch(e){lostCompile=e.message}
    active.dispose()
    return {gridDiffs,counts,pixel,hits,lostDraw,lostCompile,rejected,pending:reason,calls,different:first!==second,validation:error?.message??null}
  })
  const {gridDiffs,counts,pixel,hits,lostDraw,lostCompile,...mount}=result
  assert.deepEqual(gridDiffs,Array(4).fill([0,true]))
  assert.deepEqual(counts,[1,2,1,0,1,2,0,1])
  assert.ok(pixel[0]>200&&pixel[0]>pixel[1]+60,pixel)
  assert.ok(Math.abs(hits[0]-.5)<.001)
  assert.deepEqual(hits.slice(1,5),[null,null,2,null])
  assert.ok(Math.abs(hits[5]-.1)<.001)
  assert.match(lostDraw,/device lost.*new renderer/i)
  assert.equal(lostCompile,lostDraw)
  assert.deepEqual(mount,{rejected:'Renderer superseded',pending:'Renderer superseded',calls:1,different:true,validation:null})
  assert.deepEqual(errors,[])
  console.log('Superseded draw rejected and replacement rendered two distinct frames')
} finally {server.close();await browser.close()}
