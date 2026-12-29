import {copyFile,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {hybrids} from '../scenes.js'
import {build} from 'esbuild'

const out='dist/site'
const media={
  mantle:['mantle.jpg','A cutaway of a waterfront city and its underground railway'],
  aftershock:['aftershock.jpg','A laser slicing tower blocks beneath an eclipse']
}
const featured={
  slipstream:'Morph a car into a motorcycle',
  nocturne:'Bore through the skyline',
  mercury:'Blend drops of liquid metal',
  relic:'Slice an imported mesh',
  foundry:'Mill a glowing gear',
  faultline:'Split a tower over the harbor',
  orrery:'Turn a jeweled planetarium',
  pelagic:'Follow a drifting jellyfish',
  leviathan:'Fly above the clouds',
  cathedral:'Pass through repeating arches',
  meridian:'Scan a gyroid core',
  crystal:'Glide between crystal spires'
}
for(const [name,alt] of Object.entries(featured)) media[name]=[name+'.jpg',alt]
const escape=text=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))

export async function hosted({html,css,player,registry,sources}) {
  const pkg=JSON.parse(await readFile('package.json','utf8'))
  const repo=pkg.repository.url.replace(/^git\+/,'').replace(/\.git$/,'')
  await rm(out,{recursive:true,force:true})
  await Promise.all(['gallery','docs','images','source'].map(dir=>mkdir(out+'/'+dir,{recursive:true})))

  const entries=registry.map(({path,file})=>`${JSON.stringify(path)}:()=>import('../${file}')`)
  const gallery=`
const scenes={${entries.join(',')}}
const media=${JSON.stringify(media)}
const fallback=document.querySelector('.poster')
let unavailable=''
let onScreen=false
new IntersectionObserver(([entry])=>{
  onScreen=entry.isIntersecting
  if(!onScreen) measurement?.abort()
  lastTick=0
}).observe(document.querySelector('.surface'))
function centerScene(active) {
  if(!active) return
  const nav=active.parentElement
  nav.scrollLeft=active.offsetLeft-(nav.clientWidth-active.offsetWidth)/2
}
window.addEventListener('resize',()=>centerScene(document.querySelector('nav [aria-current]')))
const motion=matchMedia('(prefers-reduced-motion: reduce)')
motion.addEventListener('change',()=>{ if(motion.matches) play(false) })
function showStill(active) {
  const name=active.hash.slice(1)
  const [file,alt]=media[name]??media.mantle
  const image=fallback.querySelector('img')
  image.src='../images/'+file
  image.alt=alt
  fallback.querySelector('figcaption').textContent=media[name]?active.textContent+' still':'Mantle still'
  fallback.hidden=false
  document.querySelector('.timeline').hidden=true
  document.querySelector('main section').hidden=true
  notice(unavailable+' A still image is shown.')
}
`+player
    .replace('new URL(file, import.meta.url)',"'../source/' + active.hash.slice(1) + '.txt'")
    .replace('if (!renderer) return;','if (!renderer) { showStill(active); return; }')
    .replace(/const nav = active.parentElement;\n  if [^\n]+;/,'centerScene(active);')
    .replace('await import(file)','await scenes[file]()')
    .replace('document.hidden || (!playing','document.hidden || !onScreen || (!playing')
    .replace('} catch (error) { fail(error); }\n// Source browsing',
      "} catch { unavailable='WebGPU is unavailable. Use a WebGPU browser over HTTPS or localhost.'; }\n// Source browsing")
  await build({
    entryPoints:{workbench:'tools/site/workbench.js',home:'tools/site/home.js',gallery:'hosted-gallery'},
    outdir:out,bundle:true,splitting:true,format:'esm',minify:true,legalComments:'linked',
    chunkNames:'chunks/[name]-[hash]',nodePaths:['tools/three/node_modules'],
    plugins:[{name:'gallery',setup(builder){
      builder.onResolve({filter:/^hosted-gallery$/},()=>({path:'gallery',namespace:'hosted'}))
      builder.onLoad({filter:/.*/,namespace:'hosted'},()=>({contents:gallery,resolveDir:resolve('examples')}))
    }}]
  })
  const galleryCss=`
[hidden] { display: none !important }
a.brand { color: var(--text) }
.poster { margin: 0 }
.poster img { display: block; width: 100%; aspect-ratio: 8/5 }
.poster figcaption { padding: 7px 12px; color: var(--sub) }
.surface:has(.poster:not([hidden])) canvas { display: none }
.surface:has(.poster:not([hidden])) #notice { position: static; display: block; padding: 12px }
`
  const cards=Object.entries(featured).map(([name,description])=>{
    if(!registry.some(entry=>entry.path==='./'+name+'.js')) throw Error('Missing live scene '+name)
    const poster='./images/'+name+'.jpg'
    return `<a href="./gallery/#${name}">
      <img loading="lazy" width="512" height="320" alt="" src="${poster}" data-poster="${poster}" data-clip="./images/${name}.webp">
      <div class="row"><strong>${name[0].toUpperCase()+name.slice(1)}</strong><small>${hybrids.includes(name)?'Three.js':'Standalone'}</small></div>
      ${escape(description)}
    </a>`
  }).join('\n')
  const home=await readFile('tools/site/home.html','utf8')
  const workbench=(await readFile('tools/site/workbench.html','utf8'))
    .replace(/<script type="importmap">[\s\S]*?<\/script>/,'')
    .replaceAll('../../docs/images/','./images/').replace('href="../../"','href="./"')
  const guides=await readFile('docs/README.md','utf8')
  const links=[...guides.matchAll(/^- \[([^\]]+)\]\(([^)]+)\) (.*)$/gm)].map(([,label,path,description])=>{
    const file=path.startsWith('../')?path.slice(3):'docs/'+path
    const id=path==='three.md'?' id="three"':''
    return `<li${id}><a href="${escape(repo+'/blob/HEAD/'+file)}">${escape(label)}</a> ${escape(description)}</li>`
  }).join('\n')
  const docs=`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>three-sdf documentation</title>
<link rel="icon" href="../images/mark.svg">
<link rel="stylesheet" href="../site.css">
${home.match(/<header[\s\S]+?<\/header>/)[0].replaceAll('="./','="../').replace('__REPO__',escape(repo))}
<main class="shell docs">
  <h1>Documentation</h1>
  <ul>${links}</ul>
</main>
</html>
`
  await Promise.all([
    writeFile(out+'/index.html',home.replace('__CARDS__',cards)
      .replaceAll('__REPO__',escape(repo)).replaceAll('__SITE__',escape(pkg.homepage))),
    writeFile(out+'/workbench.html',workbench),
    copyFile('tools/site/workbench.jpg',out+'/workbench.jpg'),
    writeFile(out+'/docs/index.html',docs),
    copyFile('tools/site/site.css',out+'/site.css'),
    copyFile('tools/three/node_modules/three/LICENSE',out+'/three-LICENSE.txt'),
    writeFile(out+'/gallery/style.css',css+galleryCss),
    writeFile(out+'/gallery/index.html',html
      .replace('./examples/style.css','./style.css')
      .replace('./examples/player.js','../gallery.js')
      .replace('href="data:,"','href="../images/mark.svg"')
      .replace('<div class="brand">','<a class="brand" href="../">')
      .replace('</div>\n  <nav','</a>\n  <nav')
      .replace('href="./examples/factory.js"','href="../source/mantle.txt"')
      .replace('        <div id="notice"', '        <figure class="poster" hidden><img width="880" height="550" alt=""><figcaption></figcaption></figure>\n        <div id="notice"')),
    ...Object.entries(media).map(([name,[file]])=>
      copyFile((featured[name]?'tools/site/posters/':'docs/images/')+file,out+'/images/'+file)),
    ...Object.keys(featured).map(name=>copyFile('media/'+name+'.webp',out+'/images/'+name+'.webp')),
    ...['hero.jpg','hero.mp4','social.jpg'].map(file=>copyFile('tools/site/'+file,out+'/'+file)),
    copyFile('docs/images/mark.svg',out+'/images/mark.svg'),
    ...registry.map(({path,source})=>writeFile(out+'/source/'+path.slice(2,-3)+'.txt',source.map(name=>sources[name]).join('')))
  ])
  console.log('Hosted site built in '+out)
}
