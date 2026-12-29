import test from 'node:test'
import assert from 'node:assert/strict'
import { sphere, logRepeat, prism } from '../dist/index.js'

const motif = sphere(.1).translate(.75, 0, 0)
const bounds = { depth:.125, padding:.05, radius:4 }

test('recursive fields coexist and stay composable with regular geometry', () => {
  const a = logRepeat(motif, bounds)
  const b = logRepeat([motif, prism(7, .1, .1, .02).translate(.75, 0, 0)],
    {...bounds, speed:-.5, twist:.16, ratio:2.2, slope:-.03})
  const code = a.subtract(b.translate(0, 1, 0)).shader()
  assert.equal(code.match(/floor\(log2/g)?.length, 2)
  assert.equal(new Set(code.match(/var \w+Sample/g)).size, 2)
  assert.doesNotMatch(code, /NaN|undefined|Infinity/)
  assert.match(code,/polar\(/)
})

test('invalid logarithmic repeat intervals fail before shader compilation', () => {
  assert.throws(() => logRepeat([], bounds))
  for (const opts of [{ratio:1}, {ratio:1.1}, {depth:0}, {padding:0}, {radius:-1}, {speed:Infinity}]) {
    assert.throws(() => logRepeat(motif, {...bounds,...opts}))
  }
})

test('prisms validate both radii, cap extents, bevel and side count', () => {
  assert.doesNotThrow(()=>prism(8, [.1,.2], .4, .1).shader())
  for (const args of [[2,1,1], [3.5,1,1], [8,[1,-1],2], [8,[Infinity,1],1], [4,1,0], [4,1,1,.7]]) {
    assert.throws(()=>prism(...args))
  }
})

test('shifting a repeat visits its neighbors without duplicating the motif shader',()=>{
  const shape=logRepeat(motif,bounds)
  const code=shape.shell(.08).shader()
  assert.equal(code.match(/floor\(log2/g)?.length,1)
  assert.equal(code.match(/length\(/g)?.length,shape.shader().match(/length\(/g)?.length)
  assert.doesNotMatch(shape.shader(),/for\s*\(/)
  assert.match(code,/for\s*\(/)
  assert.doesNotMatch(code,/NaN|undefined|Infinity/)
})
