// Run after build, with Three installed. Inherits CHROME and SOFTWARE.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { galleries, hybrids } from './scenes.js'

const bench = (...args) => execFileSync(process.execPath, ['tools/bench.js', ...args],
  {encoding:'utf8', stdio:['ignore','pipe','pipe']})
for (const args of [['vehicle'], ['starter', 160, 1, 1e20], ['starter', 160, 1025], ['starter', 161]]) {
  assert.throws(() => bench(...args), /Expected \[all/)
}
const { results, adapter } = JSON.parse(bench('flagship', 160, 2, 1, 0))
assert.deepEqual(results.map(row => row.scene), galleries.flagship)
for (const row of results) {
  const hybrid = hybrids.includes(row.scene)
  assert.equal(row.backend, hybrid ? 'three' : 'standalone')
  assert.equal(row.quality, hybrid ? null : 0)
  for (const key of ['module', 'setup', 'firstFrame']) assert.ok(row.startupMs[key] >= 0)
  for (const stat of [row.submitMs, row.wallMs]) {
    assert.equal(stat.count, 2)
    assert.ok(stat.p95 >= stat.p50 && stat.p50 >= 0)
  }
  assert.ok(row.submitMs.p50 <= row.wallMs.p50)
  if (hybrid || !adapter.timestamps) {
    assert.equal(row.gpuMs, null)
    assert.equal(row.droppedGpuSamples, null)
  } else {
    assert.equal((row.gpuMs?.count ?? 0) + row.droppedGpuSamples, 2)
  }
}
console.log('Verified benchmark output for', results.map(row => row.scene).join(', '))
