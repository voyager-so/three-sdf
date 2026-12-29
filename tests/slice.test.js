import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clipLine} from '../examples/player/slice.js'
import {sweep} from '../tools/three/sweep.js'

test('a captured line ends on the first visible edge at the original angle',()=>{
  assert.deepEqual(clipLine([-.25,0],[2.125,-1]),[1,-1.25/2.375])
  assert.deepEqual(clipLine([0,.5],[.5,1.5]),[.25,1])
  assert.deepEqual(clipLine([.5,-1],[1,-3]),[.5,-1])
  assert.deepEqual(clipLine([.5,0],[-1.5,1]),[-1,.75])
  assert.deepEqual(clipLine([0,0],[.1,.5]),[.1,.5])
})

test('a sweeping cut reveals its contacts once and retains the original impact times',()=>{
  const contacts=Array.from({length:9},(_,i)=>({i,f:i/8}))
  const stamps=[]
  const cut=sweep(contacts,100,400,c=>stamps.push(c.i))
  assert.equal(cut.head.i,0)
  cut.advance(310)
  assert.deepEqual(stamps,[0,1,2,3,4])
  assert.equal(cut.head.born,300)
  cut.advance(311)
  cut.advance(4000)
  assert.deepEqual(stamps,contacts.map(c=>c.i))
  assert.equal(cut.head.born,cut.end)
  assert.equal(cut.end,500)
  assert.equal(new Set(Array.from({length:570},(_,i)=>cut.fragment(i))).size,contacts.length)
})

test('a second command can finish a partial cut immediately without future heat',()=>{
  const stamps=[]
  const cut=sweep([0,1/3,2/3,1].map(f=>({f})),200,300,c=>stamps.push(c.born))
  cut.finish(320)
  cut.finish(350)
  cut.advance(450)
  assert.deepEqual(stamps,[200,300,320,320])
  assert.equal(cut.end,320)
})

test('taps and reduced-motion slices finish on the first tick',()=>{
  for(const [n,ms] of [[1,80],[64,0]]){
    const stamps=[]
    const cut=sweep(Array.from({length:n},(_,i)=>({f:i/n})),50,ms,c=>stamps.push(c.born))
    assert.equal(cut.end,50)
    assert.deepEqual(stamps,Array(n).fill(50))
  }
})

test('a gap between two visible towers keeps its travel time',()=>{
  const stamps=[]
  const cut=sweep([.1,.2,.8,.9].map(f=>({f})),100,400,c=>stamps.push(c.born))
  cut.advance(300)
  assert.deepEqual(stamps,[100,140])
  cut.advance(500)
  assert.deepEqual(stamps,[100,140,380,420])
})

test('seek a recorded swipe backwards across the first hit without retiming it',()=>{
  const stamps=[]
  const contacts=[.2,.5,.6,1].map(f=>({f}))
  const cut=sweep(contacts,20,100,c=>stamps.push(c))
  const seek=t=>cut.seek(t,c=>assert.equal(stamps.pop(),c))
  seek(110)
  const original=contacts.map(c=>c.born)
  assert.deepEqual(stamps,contacts)
  seek(50)
  assert.deepEqual(stamps,contacts.slice(0,2))
  seek(19)
  assert.equal(cut.head,undefined)
  assert.deepEqual(stamps,[])
  seek(20)
  seek(1000)
  assert.deepEqual(stamps,contacts)
  assert.deepEqual(contacts.map(c=>c.born),original)
})
