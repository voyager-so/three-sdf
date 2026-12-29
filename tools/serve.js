import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname,relative,sep,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
export function serve(port=0){
  const server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost')
      const path=resolve('.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''))
      const type=({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.mp4':'video/mp4','.txt':'text/plain'})[extname(path)]
      const local=relative(process.cwd(),path)
      if(extname(path)==='.txt'&&!local.startsWith(['dist','site',''].join(sep))) throw Error()
      if(!type||isAbsolute(local)||local.split(sep).some(part=>part.startsWith('.'))) throw Error()
      const data=await readFile(path)
      const headers={'content-type':type,'cache-control':'no-cache','accept-ranges':'bytes'}
      // Browsers seek with ranges when a video loops.
      const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'')
      if(!range||+range[1]>=data.length) return res.writeHead(200,headers).end(data)
      const end=Math.min(data.length-1,range[2]?+range[2]:Infinity)
      res.writeHead(206,{...headers,'content-range':`bytes ${range[1]}-${end}/${data.length}`}).end(data.subarray(+range[1],end+1))
    }catch{ res.writeHead(404).end() }
  })
  return new Promise(ok=>server.listen(port,'127.0.0.1',()=>ok({url:'http://127.0.0.1:'+server.address().port,server})))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) console.log((await serve(8080)).url)
