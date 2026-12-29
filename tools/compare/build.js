// Build a single offline page from two trusted, already built checkouts.
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
const [a,b,name='roadster',...rest]=process.argv.slice(2)
if(!a||!b||!/^[-\w]+$/.test(name)||name==='player'||rest.length)
  throw Error('Expected baseline directory, candidate directory and an optional standalone scene name')
const path=(root,file)=>JSON.stringify(resolve(root,file))
const inputs=[a,b].map((root,i)=>`
  import {createSurface as factory${i}} from ${path(root,'dist/index.js')}
  import scene${i} from ${path(root,'examples/'+name+'.js')}
`).join('')
const revisions=[a,b].map((root,i)=>{
  const label=i?process.env.LABEL_B:process.env.LABEL_A
  if(label)return label
  try{return execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}
  catch{return 'local'}
})
const main='const builds='+JSON.stringify(revisions)+';'+await readFile('tools/compare/main.js','utf8')
const output=await build({stdin:{contents:inputs+main,resolveDir:resolve('tools/compare')},write:false,
  bundle:true,format:'esm',minify:true,legalComments:'inline'})
const html=await readFile('tools/compare/index.html','utf8')
const script=output.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
await mkdir('dist',{recursive:true})
await writeFile('dist/three-sdf-comparison.html',html.replace('/* build */',()=>script))
