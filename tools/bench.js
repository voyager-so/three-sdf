import {hybrids,galleries} from './scenes.js'
// One warm WebGPU device per run. No screen capture or per-frame Playwright IPC.
import {launchBrowser} from './browser.js'
import { readFileSync } from 'node:fs'
import { serve } from './serve.js'

const [name = 'all', ...params] = process.argv.slice(2)
const [width = 960, frames = 120, warmup = 12, quality = 0] = params.map(Number)
const {flagship}=galleries
// Only gallery entries are runnable. Scene helpers also live under examples/.
const examples = Array.from(readFileSync('index.html','utf8').matchAll(/href="#(\w+)"/g),m=>m[1]).sort()
if (!['all','flagship',...examples,...hybrids].includes(name) ||
    !Number.isSafeInteger(width) || width < 16 || width % 16 ||
    !Number.isInteger(frames) || frames < 1 || frames > 1024 ||
    !Number.isInteger(warmup) || warmup < 1 || warmup > 1024 || ![0, 1].includes(quality) || params.length > 4) {
  throw Error('Expected [all|flagship|scene] [width multiple of 16] [1–1024 frames] [1–1024 warmup frames] [0|1 quality]')
}
const settings = { scenes: name === 'all' ? examples : name === 'flagship' ? flagship : [name], width, height: width * 5 / 8, frames, warmup, quality }
const { server, url } = await serve()
let browser
try {
  browser = await launchBrowser()
  const page = await browser.newPage()
  page.on('console', m => console.error(m.text()))
  await page.goto(url + '/tools/blank.html')
  await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{
    'three/webgpu':'/tools/three/node_modules/three/build/three.webgpu.js',
    'three/tsl':'/tools/three/node_modules/three/build/three.tsl.js'
  }})})
  const results = await page.evaluate(async ({ scenes, width, height, frames, warmup, quality }) => {
    const { hybrids } = await import('/tools/scenes.js')
    const { createRenderer } = await import('/dist/index.js')
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) throw Error('No WebGPU adapter available')
    const timestamps = adapter.features.has('timestamp-query')
    const device = await adapter.requestDevice({ requiredFeatures: timestamps ? ['timestamp-query'] : [] })
    if (width > device.limits.maxTextureDimension2D) {
      device.destroy()
      throw RangeError('Width exceeds the WebGPU device texture limit')
    }
    const { vendor, architecture, description, isFallbackAdapter } = adapter.info
    const info = { vendor, architecture, description, isFallbackAdapter, timestamps }
    console.log(JSON.stringify(info))
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    document.body.append(canvas)
    const renderer = await createRenderer(canvas, device)
    const count = frames * 2, size = count * 8
    const querySet = timestamps && device.createQuerySet({ type: 'timestamp', count })
    const resolve = timestamps && device.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
    const read = timestamps && device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    const stats = values => {
      if (!values.length) return null
      values.sort((a,b) => a-b)
      const percentile = p => Number(values[Math.ceil(values.length*p)-1].toFixed(3))
      return { count: values.length, p50: percentile(.5), p95: percentile(.95) }
    }
    const rows = []
    for (const name of scenes) {
      const hybrid = hybrids.includes(name)
      const beforeImport = performance.now()
      const { default: scene } = await import((hybrid ? '/tools/three/' : '/examples/') + name + '.js')
      device.pushErrorScope('validation')
      const beforeSetup = performance.now()
      const draw = hybrid ? await scene.mount(device) : await renderer.compile(scene)
      if (hybrid) document.body.append(draw.canvas)
      const beforeFirst = performance.now()
      const startupMs = {
        module: beforeSetup - beforeImport,
        setup: beforeFirst - beforeSetup
      }
      for (let i = 0; i < warmup; i++) {
        draw(scene.duration * i / warmup, { quality, width })
        await device.queue.onSubmittedWorkDone()
        if (i === 0) startupMs.firstFrame = performance.now() - beforeFirst
      }
      const wall = [], submit = [], gpu = []
      for (let i = 0; i < frames; i++) {
        const timestampWrites = timestamps ? { querySet, beginningOfPassWriteIndex: 2*i, endOfPassWriteIndex: 2*i+1 } : undefined
        const start = performance.now()
        draw(scene.duration * i / frames, { quality, width, timestampWrites: hybrid ? undefined : timestampWrites })
        submit.push(performance.now() - start)
        await device.queue.onSubmittedWorkDone()
        wall.push(performance.now() - start)
      }
      // Defer all query resolution and CPU readback until after the timed region.
      if (timestamps && !hybrid) {
        const encoder = device.createCommandEncoder()
        encoder.resolveQuerySet(querySet, 0, count, resolve, 0)
        encoder.copyBufferToBuffer(resolve, 0, read, 0, size)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ)
        const ns = new BigUint64Array(read.getMappedRange())
        for (let j = 0; j < count; j += 2) {
          if (ns[j+1] > ns[j]) gpu.push(Number(ns[j+1] - ns[j]) / 1e6)
        }
        read.unmap()
      }
      const error = await device.popErrorScope()
      if (error) throw Error(name + ': ' + error.message)
      draw.dispose()
      const row = {
        scene: name, backend: hybrid ? 'three' : 'standalone', quality: hybrid ? null : quality,
        startupMs, submitMs: stats(submit), wallMs: stats(wall), gpuMs: stats(gpu),
        droppedGpuSamples: timestamps && !hybrid ? frames - gpu.length : null
      }
      rows.push(row)
      console.log(JSON.stringify(row))
    }
    renderer.dispose()
    device.destroy()
    return { adapter: info, results: rows }
  }, settings)
  console.log(JSON.stringify({ chromium: browser.version(), ...settings, ...results }, null, 2))
} finally {
  server.close()
  await browser?.close()
}
