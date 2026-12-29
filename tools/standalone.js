import {hybrids,galleries} from './scenes.js'
// Bundle a disconnected player with readable source links. Three is opt-in.
import { readFileSync as read, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import {basename,dirname} from 'node:path/posix'
import {hosted} from './site/build.js'

const site=process.argv.includes('--site')
const showcase=site||process.argv.includes('--showcase')
let html=read('index.html','utf8')
const names=site?[...new Set(['mantle',...galleries.flagship,...galleries.frontiers,...galleries.classic,
  ...Array.from(html.matchAll(/href="#(\w+)"/g),([,name])=>name)])] :
  process.argv.includes('--classic') ? galleries.classic :
  process.argv.includes('--frontiers') ? galleries.frontiers : galleries.flagship
const label=name=>name==='roadster'?'Argent':name[0].toUpperCase()+name.slice(1)
if(showcase) {
  const tabs=names.map(n=>'<a href="#'+n+'">'+label(n)+'</a>').join('\n')
  html=html.replace(/<nav[^>]*>[\s\S]*?<\/nav>/,'<nav aria-label="Scenes">'+tabs+'</nav>')
}
// Keep the author's comments and original module boundaries. Ask esbuild
// for the local import graph so transitive helpers appear once per link.
const entries=Array.from(html.matchAll(/href="#(\w+)"/g),([,name])=>
  (hybrids.includes(name)?'tools/three/':'examples/')+name+'.js')
const {metafile:{inputs}}=await build({entryPoints:entries,bundle:true,format:'esm',write:false,
  outdir:'dist',metafile:true,packages:'external',external:['./dist/*']})
const sources={}
const registry=entries.map(file=>{
  const path='./'+basename(file),folder=dirname(file)+'/'
  const seen=new Set([file])
  for(const name of seen){
    sources[name]??='// --- '+name+' ---\n'+read(name,'utf8')+'\n'
    for(const dep of inputs[name].imports){
      // A hybrid can reuse a standalone model such as the vehicle.
      const authored=dep.path.startsWith(folder)||dep.path.startsWith('examples/')
      if(!dep.external&&authored&&!dep.path.includes('/node_modules/'))seen.add(dep.path)
    }
  }
  return {path,file,source:[...seen]}
})
const player=read('examples/player.js','utf8')
const css=read('examples/style.css','utf8')
if(site) await hosted({html,css,player,registry,sources})
else {
  const entriesCode=registry.map(({path,file,source})=>
    `${JSON.stringify(path)}:{load:()=>import('../${file}'),source:source(${JSON.stringify(source)})}`)
  const contents=`const files=${JSON.stringify(sources)}
function source(names){
  return URL.createObjectURL(new Blob(names.map(name=>files[name]),{type:'text/plain;charset=utf-8'}))
}
const scenes={${entriesCode.join(',')}}
`+player
    .replace('new URL(file, import.meta.url)','scenes[file].source')
    .replace('import(file)','scenes[file].load()')
  const result=await build({stdin:{contents,resolveDir:'examples'},write:false,bundle:true,format:'esm',minify:true,legalComments:'inline',
    nodePaths:showcase?['tools/three/node_modules']:[]})
  const license=showcase?'/*! Three.js\n'+read('tools/three/node_modules/three/LICENSE','utf8')+'*/\n':''
  const code=license+result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
  writeFileSync(showcase?'dist/three-sdf-showcase.html':'dist/three-sdf.html',html
   .replace('<link rel="stylesheet" href="./examples/style.css">',()=>'<style>'+css+'</style>')
   .replace('<script type="module" src="./examples/player.js"></script>',()=>'<script type="module">'+code+'</script>'))
}
