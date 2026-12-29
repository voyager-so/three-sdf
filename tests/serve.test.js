import test from 'node:test'
import assert from 'node:assert/strict'
import {serve} from '../tools/serve.js'

test('the preview serves the gallery and rejects hidden files and unsupported formats',async t=>{
  const {url,server}=await serve()
  t.after(()=>server.close())
  for(const path of ['/','/examples/starter.js','/examples/style.css']){
    const response=await fetch(url+path)
    assert.equal(response.status,200)
    assert.ok((await response.text()).length)
  }
  for(const path of ['/.git/config','/package.json','/%2e%2e%2Findex.html','/%ZZ.js']){
    assert.equal((await fetch(url+path)).status,404)
  }
})
