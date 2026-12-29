// Explicit draws can share a browser tick while changing Three's light uniforms.
import assert from 'node:assert/strict'
import {launchBrowser} from '../browser.js'
import {serve} from '../serve.js'

const browser=await launchBrowser()
const {url,server}=await serve()
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/frame-test.html',route=>route.fulfill({
    contentType:'text/html',body:`<!doctype html><link rel="icon" href="data:,">
    <script type="importmap">
    {"imports":{"three/webgpu":"./node_modules/three/build/three.webgpu.js","three/tsl":"./node_modules/three/build/three.tsl.js"}}
    </script>`
  }))
  await page.goto(url+'/tools/three/frame-test.html')
  const [lit,dark,rewound]=await page.evaluate(async()=>{
    const T=await import('three/webgpu')
    const {hybrid}=await import('./hybrid.js')
    const model=hybrid('Light probe','',()=>{
      const scene=new T.Scene(), camera=new T.PerspectiveCamera(45,1.6,.1,10)
      const light=new T.DirectionalLight(0xffffff,1)
      light.position.z=1
      camera.position.z=3
      scene.add(light,new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshStandardMaterial()))
      return {scene,camera,animate:t=>{light.intensity=1-t}}
    })
    const draw=await model.mount()
    try{
      // Start the renderer, then let Three run its RAF before comparing.
      draw(0,{width:64})
      await new Promise(requestAnimationFrame)
      return [0,1,0].map(t=>{
        draw(t,{width:64})
        return draw.canvas.toDataURL()
      })
    }finally{draw.dispose()}
  })
  assert.deepEqual(errors,[])
  assert.notEqual(dark,lit,'Same-tick draw reused the previous light')
  assert.equal(rewound,lit,'Rewinding did not restore the light')
  console.log('Same-tick draws updated and restored the light')
}finally{server.close();await browser.close()}
