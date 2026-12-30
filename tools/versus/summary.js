import {readdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'

const names = {
  bvh: 'BVH CSG',
  cdt: 'BVH CDT',
  manifold: 'Manifold',
  extract: 'Field extraction',
  'marching-cubes': 'MarchingCubes',
  mesh: 'Static mesh'
}

export async function readResults(output) {
  const files = await readdir(output)
  return Promise.all(files.filter(file => file.endsWith('.json') && file !== '6.json').map(async file =>
    ({file, ...JSON.parse(await readFile(join(output, file), 'utf8'))})))
}

export function primaryRun(run) {
  const c = run.config
  const audit = run.shared?.lattice
  const satisfiesFieldAudit = audit && [audit.deviation.vertices, audit.deviation.centers]
    .every(result => !result.unconverged && result.max <= c.px)
  return c && !c.smoke && !c.raw && !c.dense && !c.audit && !c.replayPrefix
    && !/reverse|index-check|cdt/.test(run.file)
    && (![1, 5].includes(c.caseId) || c.count === 0 || c.indexed)
    && (c.caseId !== 2 || satisfiesFieldAudit)
    && (c.caseId !== 4 || run.rows.some(row => row.method === 'marching-cubes'))
}

export function routeName(row, run) {
  return names[row.method] + (run.config.chunks ? ' ' + run.config.chunks + (run.config.columns ? ' tiles' : ' chunks') : '')
}

export function wallText(wall) {
  return [wall.p50, wall.p95].map(ms => ms.toFixed(2)).join(' / ')
}

export function usable(row) {
  return row?.summary?.frames >= 9 && row.summary.wall.p50 > 0 && !row.failure &&
    !row.captureFailure && !row.volumeWarnings && !row.summary.badTimestampCount
}

function fixtureName(caseId, count) {
  switch (caseId) {
    case 1: return 'Drill ' + count
    case 2: return 'Gyroid'
    case 3: return 'Next cut ' + count
    case 4: return 'Blend'
    case 5: return 'Static ' + count
  }
}

export async function summarizeSaved(output, markdown = false) {
  const groups = new Map()
  const runs = (await readResults(output)).filter(primaryRun)
  for (const run of runs) {
    const {caseId, count, px} = run.config
    const key = [caseId, count, px].join('/')
    if (!groups.has(key)) groups.set(key, {caseId, count, px, entries: []})
    const field = run.rows.find(row => row.method === 'sdf')
    if (!usable(field) || (run.errors?.length ?? 0)) continue
    for (const row of run.rows) {
      if (row.method !== 'sdf' && usable(row) && names[row.method]) groups.get(key).entries.push({row, field, run})
    }
  }
  const lines = [...groups.values()]
    .sort((a, b) => a.caseId - b.caseId || a.count - b.count || a.px - b.px)
    .flatMap(({caseId, count, px, entries}) => {
      const best = entries.sort((a, b) => a.row.summary.wall.p50 - b.row.summary.wall.p50)[0]
      if (!best) return []
      const {row, field, run} = best
      const ratio = row.summary.wall.p50 / field.summary.wall.p50
      const label = fixtureName(caseId, count) + (px === .5 ? ' fine' : ' coarse')
      return [{
        Case: markdown ? '[' + label + '](' + run.file + ')' : label,
        'SDF p50/p95 ms': wallText(field.summary.wall),
        'Best triangle route': routeName(row, run),
        'Triangle p50/p95 ms': wallText(row.summary.wall),
        'Triangle/SDF p50': ratio.toFixed(2) + '×',
        'Median winner': ratio < 1 ? 'Triangles' : ratio > 1 ? 'SDF' : 'Tie'
      }]
    })
  if (!lines.length) throw Error('No complete saved comparisons in ' + output)
  if (markdown) {
    console.log('| ' + Object.keys(lines[0]).join(' | ') + ' |')
    console.log('| ' + Object.keys(lines[0]).map(() => '---').join(' | ') + ' |')
    for (const line of lines) console.log('| ' + Object.values(line).join(' | ') + ' |')
  } else console.table(lines)
}
