// Run via npm run test:package. Use a real consumer with no workspace imports.
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdtempSync,readdirSync,rmSync,statSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,posix,resolve,relative} from 'node:path'
import assert from 'node:assert/strict'

const root=process.cwd()
const cwd=mkdtempSync(join(tmpdir(),'three-sdf-consumer-'))
const run=(script,...args)=>execFileSync(process.execPath,[script,...args],{cwd,stdio:'inherit'})
const install=(...deps)=>run(process.env.npm_execpath,'install','--ignore-scripts','--package-lock=true','--no-fund','--no-audit',...deps)
function check(name){
  copyFileSync(resolve(root,'tools/consumer/'+name+'.mts'),join(cwd,name+'.mts'))
  run(resolve(root,'node_modules/typescript/bin/tsc'),'--strict','--target','es2022','--module','nodenext',name+'.mts')
  run(name+'.mjs')
  console.log(name+' consumer passed')
}

function checkDocs(installed){
  const guides=readdirSync('docs').filter(name=>name.endsWith('.md')&&name!=='ROADMAP.md')
  for(const file of ['README.md',...guides.map(name=>'docs/'+name)]){
    const text=readFileSync(join(installed,file),'utf8').replace(/```[^]*?```/g,'')
    if(file==='README.md'){
      const raw='https://raw.githubusercontent.com/voyager-so/three-sdf/main/'
      const live='https://voyager-so.github.io/three-sdf/'
      const images=[...text.matchAll(/(?:!\[[^\]]*\]\(|<img src=")([^")\s]+)/g)].map(m=>m[1])
      const files=readdirSync('media').sort()
      assert.deepEqual(images.sort(),files.map(name=>raw+'media/'+name))
      assert.ok(files.reduce((size,name)=>size+statSync('media/'+name).size,0)<20000000)
      for(const name of files.filter(name=>name.endsWith('.webp'))){
        const scene=name.slice(0,-5)
        const url=live+'gallery/#'+scene
        const src=raw+'media/'+name
        assert.ok(text.includes(`href="${url}"><img src="${src}"`)||text.includes(`(${src})](${url})`),
          'Missing live scene link for '+name)
      }
      const skill='skills/three-sdf/SKILL.md'
      assert.ok(text.includes(raw+skill)&&existsSync(skill))
    }
    for(const [,link] of text.matchAll(/(?:\]\(|<img src="|<a href=")([^")\s]+)/g)){
      if(/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link)) continue
      const path=decodeURIComponent(link.split(/[?#]/)[0])
      const target=path?posix.join(posix.dirname(file),path):file
      assert.ok(!path.startsWith('/')&&!target.startsWith('../')&&target!=='..',
        file+' links outside the checkout: '+link)
      // These checkout paths are identified in the README and guide index.
      if(/^(?:docs\/images\/|examples\/|tools\/|src\/|index\.html$)/.test(target)){
        assert.ok(existsSync(target),file+' links to missing checkout file: '+link)
        continue
      }
      assert.ok(existsSync(join(installed,target)),file+' links to missing installed file: '+link)
    }
  }
}

try {
  const pkg=JSON.parse(readFileSync('package.json','utf8'))
  execFileSync(process.execPath,[process.env.npm_execpath,'pack','--pack-destination',cwd],{stdio:'inherit'})
  writeFileSync(join(cwd,'package.json'),'{"private":true,"type":"module"}')
  const tarballs=readdirSync(cwd).filter(file=>file.endsWith('.tgz'))
  assert.equal(tarballs.length,1)
  install(join(cwd,tarballs[0]))
  const lock=JSON.parse(readFileSync(join(cwd,'package-lock.json'),'utf8'))
  assert.deepEqual(Object.keys(lock.packages).sort(),['','node_modules/'+pkg.name])
  const installed=join(cwd,'node_modules',pkg.name)
  assert.deepEqual(readFileSync(join(installed,'LICENSE')),readFileSync('LICENSE'))
  const allowed=/^(?:package\.json|README\.md|LICENSE(?:\.md)?|dist\/[^/]+\.(?:js|d\.ts)|docs\/(?!ROADMAP\.md$)[^/]+\.md)$/
  const entries=Object.values(pkg.exports).map(entry=>entry.import.slice(2))
  for(const entry of readdirSync(installed,{recursive:true,withFileTypes:true})){
    if(!entry.isFile()) continue
    const file=relative(installed,join(entry.parentPath,entry.name)).replaceAll('\\','/')
    assert.match(file,allowed,'Unexpected package file: '+file)
    if(file.startsWith('dist/')&&file.endsWith('.js'))
      assert.ok(entries.includes(file),'Unexpected JavaScript entry: '+file)
  }
  checkDocs(installed)
  assert.equal(JSON.parse(readFileSync(join(installed,'package.json'),'utf8')).sideEffects,false)
  check('core')
  if(process.argv.includes('--minimum')){
    // CI installs the minimum separately. An offline checkout can supply its own copy.
    if(!process.env.TSC_MIN)install('typescript@6.0.3')
    const tsc=process.env.TSC_MIN??join(cwd,'node_modules/typescript/bin/tsc')
    assert.match(execFileSync(process.execPath,[tsc,'-v'],{encoding:'utf8'}),/Version 6\.0\.3\b/)
    for(const mode of ['nodenext','bundler'])
      run(tsc,'--strict','--noEmit','--target','es2022','--module',mode==='bundler'?'esnext':mode,'--moduleResolution',mode,'core.mts')
    console.log('TypeScript 6.0.3 core consumer passed')
  }
  install('three@0.188.0','@types/three@0.188.0')
  check('three')
} finally {
  rmSync(cwd,{recursive:true,force:true})
}
