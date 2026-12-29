import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {dirname,join} from 'node:path'

test('the landing page and guides link to real examples, sections and media',()=>{
  const guides=readdirSync('docs').filter(name=>name.endsWith('.md')).map(name=>join('docs',name))
  for(const file of ['README.md','tools/README.md',...guides]){
    const text=readFileSync(file,'utf8').replace(/```[^]*?```/g,'')
    for(const [,link] of text.matchAll(/(?:\]\(|<img src=")([^")\s]+)/g)){
      if(/^https?:/.test(link))continue
      const [path,hash]=link.split('#')
      const target=path?join(dirname(file),path):file
      assert.ok(existsSync(target),file+' links to missing '+target)
      if(!hash||!target.endsWith('.md'))continue
      const headings=[...readFileSync(target,'utf8').matchAll(/^#+ (.+)$/gm)]
        .map(([,s])=>s.toLowerCase().replace(/[^\w -]/g,'').replaceAll(' ','-'))
      assert.ok(headings.includes(hash),file+' links to missing '+link)
    }
  }
})
