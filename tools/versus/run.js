import {build} from 'esbuild'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {arch, cpus, loadavg, platform, release, totalmem, version} from 'node:os'
import {basename, extname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {launchBrowser} from '../browser.js'
import {primaryRun, readResults, summarizeSaved} from './summary.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = resolve(here, '../..')
const modules = join(here, 'node_modules')
const output = join(root, 'out/versus')
const cases = {
  1: [0, 16, 64, 256],
  2: [0],
  3: [1, 10, 100, 1000],
  4: [0],
  5: [0, 16, 64, 256]
}
const chosen = process.argv[2] ?? '1-0'
if (chosen === 'summary') {
  await summarizeSaved(output, process.argv.includes('--markdown'))
  process.exit(0)
}
const [caseText, countText] = chosen.split('-')
const caseId = Number(caseText)
const reverse = process.argv.includes('--reverse')
const cdt = process.argv.includes('--cdt')
const indexCheck = process.argv.includes('--index-check')
const useIndex = [1, 5].includes(caseId) && !process.argv.includes('--unindexed') && !indexCheck
const smoke = process.argv.includes('--smoke')
const audit = process.argv.includes('--audit')
const replayPrefix = process.argv.includes('--replay-prefix')
const fineOnly = process.argv.includes('--fine-only')
const coarseOnly = process.argv.includes('--coarse-only')
const raw = process.argv.includes('--raw')
const dense = process.argv.includes('--dense')
const columns = process.argv.includes('--columns')
const chunks = Number(process.argv.find(x => x.startsWith('--chunks='))?.split('=')[1] ?? 0)
if (columns && !chunks) throw Error('--columns requires --chunks')
if (chunks && (![8, 27, 64].includes(chunks) || (caseId !== 2 && chosen !== '1-256'))) throw Error('Chunks require case 2 or 1-256 and 8, 27 or 64 chunks')
if (replayPrefix && caseId !== 3) throw Error('--replay-prefix is for case 3')
if (!(caseId in cases) && caseId !== 6 || (countText !== undefined && !cases[caseId]?.includes(Number(countText)))) {
  throw Error('Usage: node tools/versus/run.js [1[-0|16|64|256]|2|3[-1|10|100|1000]|4|5[-0|16|64|256]|6]')
}

const packageNames = ['three', 'three-bvh-csg', 'three-mesh-bvh', 'manifold-3d']
const read = (...parts) => readFile(join(...parts))
const versions = Object.fromEntries(await Promise.all(packageNames.map(async name =>
  [name, JSON.parse(await read(modules, name, 'package.json')).version])))
versions['three-sdf'] = JSON.parse(await read(root, 'package.json')).version
versions.meshoptimizer = JSON.parse(await read(root, 'node_modules/meshoptimizer/package.json')).version
const git = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim()

async function bundle(name, entry) {
  const {outputFiles} = await build({entryPoints: [join(modules, name, entry)], bundle: true,
    minify: true, format: 'esm', write: false, external: ['three', 'three-mesh-bvh']})
  return Buffer.from(outputFiles[0].contents)
}

const browserAssets = new Map()
const libraries = {}
async function asset(library, path, bytes) {
  browserAssets.set(path, bytes)
  const file = {file: basename(path), bytes: bytes.length, gzip: gzipSync(bytes, {level: 9}).length}
  const files = libraries[library] ??= []
  files.push(file)
}
for (const file of ['three.webgpu.js', 'three.core.js', 'three.nodes.js', 'three.tsl.js']) {
  await asset('three (shared)', '/three/' + file, await read(modules, 'three/build', file))
}
await asset('Meshopt simplifier (offline)', '/meshopt-simplifier.js', await read(root, 'node_modules/meshoptimizer/meshopt_simplifier.js'))
await asset('Three MarchingCubes addon', '/marching-cubes.js', await bundle('three', 'examples/jsm/objects/MarchingCubes.js'))
await asset('three-bvh-csg', '/bvh.js', await bundle('three-bvh-csg', 'src/index.js'))
await asset('three-mesh-bvh', '/mesh-bvh.js', await bundle('three-mesh-bvh', 'src/index.js'))
for (const file of ['manifold.js', 'manifold.wasm']) {
  await asset('manifold-3d', '/' + file, await read(modules, 'manifold-3d', file))
}
for (const file of ['index.js', 'mesh.js', 'raycast.js', 'extract.js']) {
  await asset(file === 'extract.js' ? 'three-sdf extraction' : 'three-sdf draw', '/dist/' + file, await read(root, 'dist', file))
}
const downloads = Object.fromEntries(Object.entries(libraries).map(([name, files]) =>
  [name, {gzip: files.reduce((n, f) => n + f.gzip, 0), files}]))
const machine = {cpu: cpus()[0]?.model, logicalCpus: cpus().length, memory: totalmem(),
  platform: platform(), arch: arch(), os: version(), release: release()}
if (platform() === 'darwin') machine.osVersion = execFileSync('sw_vers', ['-productVersion'], {encoding: 'utf8'}).trim()
const meta = {schema: 3, machine, versions, git, date: new Date().toISOString(), initialLoad: loadavg(), downloads}
process.env.CHROME ??= '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
await mkdir(output, {recursive: true})
if (caseId === 6) {
  console.table(Object.fromEntries(Object.entries(downloads).map(([k, v]) => [k, {'gzip bytes': v.gzip}])))
  if (platform() === 'darwin') {
    const plist = resolve(process.env.CHROME, '../../Info.plist')
    try {
      meta.chrome = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', plist],
        {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim()
    } catch {
      meta.chrome = null
    }
  }
  const memory = []
  const saved = (await readResults(output)).filter(primaryRun)
  const missing = Object.entries(cases).flatMap(([id, counts]) => counts.flatMap(count =>
    [.5, 2].filter(px => !saved.some(({config}) =>
      config.caseId === Number(id) && config.count === count && config.px === px))
      .map(px => [id, count, px].join('/'))))
  for (const measured of saved) {
    const label = measured.file.slice(0, -5)
    for (const row of measured.rows) {
      memory.push({label, method: row.method, sourceDate: measured.date,
        geometryUpload: row.summary.geometryUpload, uniformUpload: row.summary.uniformUpload,
        gpuGeometryBytes: row.gpuGeometryBytes, renderGeometryBytes: row.renderGeometryBytes,
        extraGeometryBytes: row.extraGeometryBytes, nativeInputPayloadBytes: row.nativeInputPayloadBytes})
    }
  }
  if (memory.length) console.table(memory.map(row => ({
    case: row.label, method: row.method, 'upload p50': row.geometryUpload.p50,
    'upload p95': row.geometryUpload.p95, 'GPU bytes': row.gpuGeometryBytes,
    'CPU render bytes': row.renderGeometryBytes, 'other counted CPU bytes': row.extraGeometryBytes
  })))
  if (missing.length) console.log('No memory samples yet for', missing.join(', '))
  await writeFile(join(output, '6.json'), JSON.stringify({...meta, memory, missing}, null, 2))
  process.exit(0)
}

const imports = {
  three: '/three/three.webgpu.js',
  'three/webgpu': '/three/three.webgpu.js',
  'three/addons/objects/MarchingCubes.js': '/marching-cubes.js',
  'three/tsl': '/three/three.tsl.js',
  'three-bvh-csg': '/bvh.js',
  'three-mesh-bvh': '/mesh-bvh.js',
  'manifold-3d': '/manifold.js'
}
browserAssets.set('/', Buffer.from(`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<script type="importmap">${JSON.stringify({imports})}</script>`))
for (const file of ['page.js', 'fixtures.js', 'methods.js', 'lattice.js', 'chunks.js']) browserAssets.set('/' + file, await read(here, file))
const compressed = new Map([...browserAssets].map(([path, bytes]) => [path, gzipSync(bytes, {level: 9})]))
const server = createServer((req, res) => {
  const bytes = browserAssets.get(req.url)
  if (!bytes) return res.writeHead(404).end()
  const type = {'.js': 'text/javascript', '.wasm': 'application/wasm'}[extname(req.url)] ?? 'text/html'
  const headers = {'Content-Type': type, 'Cache-Control': 'no-store',
    'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp'}
  if (req.headers['accept-encoding']?.includes('gzip')) {
    res.writeHead(200, {...headers, 'Content-Encoding': 'gzip'}).end(compressed.get(req.url))
  } else res.writeHead(200, headers).end(bytes)
})
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
const url = 'http://127.0.0.1:' + server.address().port
if (process.env.SOFTWARE) throw Error('Unset SOFTWARE for this physical-GPU benchmark')

const quantile = (list, q) => {
  if (!list.length) return null
  return [...list].sort((a, b) => a - b)[Math.ceil(list.length * q) - 1]
}
const pair = array => ({p50: quantile(array, .5), p95: quantile(array, .95)})
function summarize(row) {
  const samples = row.rounds.flat()
  const summary = {frames: samples.length}
  for (const key of ['wall', 'cpu', 'gpu', 'triangles', 'geometryUpload', 'uniformUpload']) {
    summary[key] = pair(samples.map(s => s[key]))
  }
  summary.roundP50 = row.rounds.map(s => quantile(s.map(f => f.wall), .5))
  summary.wallMinusCpuAndGpu = pair(samples.map(s => s.wall - s.cpu - s.gpu))
  summary.badTimestampCount = samples.filter(s => s.gpu < 0 || s.gpu > s.wall - s.cpu + .25).length
  if (row.replay) summary.reverse = pair(row.replay.flat().map(s => s.wall))
  return summary
}

let browser
try {
  browser = await launchBrowser()
  meta.chrome = browser.version()
  for (const count of countText === undefined ? cases[caseId] : [Number(countText)]) {
    for (const px of fineOnly ? [.5] : coarseOnly ? [2] : [.5, 2]) {
      // Render the same SDF in each resolution tier for a paired comparison.
      const indexed = useIndex && count > 0
      const config = {caseId, count, px, smoke, indexed, audit, replayPrefix, chunks, raw, dense, columns}
      const label = [caseId, ...([1, 3, 5].includes(caseId) ? [count] : []),
        px === .5 ? 'fine' : 'coarse', ...(reverse ? ['reverse'] : []),
        ...(cdt ? ['cdt'] : []), ...(indexed ? ['indexed'] : []), ...(indexCheck ? ['index-check'] : []), ...(smoke ? ['smoke'] : []), ...(audit ? ['audit'] : []), ...(replayPrefix ? ['replay-prefix'] : []), ...(chunks ? ['chunks' + chunks] : []), ...(raw ? ['raw'] : []), ...(dense ? ['dense'] : []), ...(columns ? ['columns'] : [])].join('-')
      const order = replayPrefix ? ['manifold'] : indexCheck ? ['sdf', 'sdf-indexed'] : caseId === 4 ? (dense ? ['sdf', 'extract'] : ['sdf', 'extract', 'marching-cubes']) : caseId === 5 ? ['sdf', 'mesh'] :
        ['sdf', cdt ? 'cdt' : 'bvh', 'manifold']
      if (reverse) order.reverse()
      const loads = [{stage: 'before', value: loadavg()}]
      console.log(label, 'load', loads[0].value.map(n => n.toFixed(2)).join(' '))
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      page.on('console', m => {
        if (m.type() === 'error' || m.text().startsWith('THREE.MarchingCubes: Geometry buffers too small')) errors.push(m.text())
      })
      try {
        await page.goto(url)
        const shared = await page.evaluate(async config => {
          globalThis.bench = await import('/page.js')
          return bench.init(config)
        }, config)
        if (shared.lattice) {
          const {algorithm, triangles, deviation} = shared.lattice
          console.log('Lattice', algorithm, triangles, 'triangles',
            'max deviation px', deviation.vertices.max.toFixed(3), deviation.centers.max.toFixed(3))
        }
        for (const method of order) {
          const result = await page.evaluate(name => bench.prepare(name), method)
          const startup = result.startup
          console.log(method, result.failure ?? [
            'setup', startup.setupMs.toFixed(1), 'compile', startup.compileMs.toFixed(1),
            'first', startup.firstFrameMs.toFixed(1), 'wasm', startup.wasmMs.toFixed(1),
            'frames/round', result.samplesPerRound
          ].join(' '))
        }
        const numberOfRounds = smoke ? 1 : 3
        for (let round = 0; round < numberOfRounds; round++) {
          const schedule = round % 2 ? [...order].reverse() : order
          const results = await page.evaluate(([o, r]) => bench.round(o, r), [schedule, round])
          loads.push({stage: 'round ' + (round + 1), value: loadavg(), results})
          console.log('round', round + 1, results.map(r => r.method + '=' + r.count).join(' '))
        }
        if (!smoke && caseId === 1 && count === 0 && px === .5 && !reverse && !cdt && !indexed && !indexCheck) {
          await page.evaluate(o => bench.round(o, 0, true), [...order].reverse())
          loads.push({stage: 'reversed round', value: loadavg()})
        }
        const reruns = smoke ? [] : await page.evaluate(order => bench.retryNoisy(order), order)
        const {rows, photos, comparisons} = await page.evaluate(() => bench.finish())
        for (const {method, png} of photos) await writeFile(join(output, label + '-' + method + '.png'), Buffer.from(png, 'base64'))
        for (const row of rows) row.summary = summarize(row)
        await writeFile(join(output, label + '.json'), JSON.stringify(
          {...meta, config, shared, loads, reruns, rows, comparisons, errors}, null, 2))
        const format = p => p.p50 === null ? '–' : p.p50.toFixed(2) + ' / ' + p.p95.toFixed(2)
        console.table(rows.map(({method, summary: s, captureTriangles, volumeWarnings, failure}) => ({
          method, frames: s.frames, 'wall ms': format(s.wall), 'CPU ms': format(s.cpu), 'GPU ms': format(s.gpu),
          'round p50': s.roundP50.map(n => n?.toFixed(2)).join(', '),
          triangles: captureTriangles, 'upload bytes': s.geometryUpload.p50,
          'volume warnings': volumeWarnings, failure: failure?.split('\n')[0]
        })))
        if (errors.length) console.error(errors)
      } catch (error) {
        if (errors.length) console.error(errors)
        throw error
      } finally {
        await page.close()
      }
    }
  }
} finally {
  await browser?.close()
  await new Promise(ok => server.close(ok))
}
