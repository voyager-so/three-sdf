import {build} from 'esbuild'
import {gzipSync} from 'node:zlib'
import {readFileSync,rmSync} from 'node:fs'
// Old declarations would otherwise be packed by the dist/*.d.ts glob.
for(const file of ['three.js','three.d.ts','mesh-async.js','mesh-async.d.ts','mesh-kernel.d.ts','mesh-worker.d.ts'])
  rmSync('dist/'+file,{force:true})
await build({entryPoints:['src/index.ts'],bundle:true,format:'esm',minify:true,outfile:'dist/index.js'})
const bytes=gzipSync(readFileSync('dist/index.js')).length
console.log('three-sdf ESM (gzip)',bytes,'bytes')
if(bytes>50*1024) throw Error('Core bundle exceeded 50 KiB')
// Local tests and diagnostic tools use helpers outside the package exports.
await build({entryPoints:['src/fields.ts','src/uploads.ts'],outdir:'dist',format:'esm'})
for(const name of ['stl','raycast','extract','realtime','mesh']){
  const outfile='dist/'+name+'.js'
  await build({entryPoints:['src/'+name+'.ts'],bundle:true,format:'esm',minify:true,
    external:['./index.js','./raycast.js','three/webgpu','three/tsl'],outfile})
  console.log('Optional '+name+' (gzip)',gzipSync(readFileSync(outfile)).length,'bytes')
}

const worker=await build({entryPoints:['src/stl-worker.ts'],bundle:true,minify:true,write:false})
await build({entryPoints:['src/stl-async.ts'],bundle:true,format:'esm',minify:true,
  define:{WORKER_SOURCE:JSON.stringify(worker.outputFiles[0].text)},outfile:'dist/stl-async.js'})
console.log('Optional STL worker (gzip)',gzipSync(readFileSync('dist/stl-async.js')).length,'bytes')
