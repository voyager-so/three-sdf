// CPU only. Each pass reads the previous binary STL in the original units.
import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {sides,washer,slot,slotClearance,tilted,inspect} from './washer.js'
import {bakeMesh,readBinarySTL} from '../dist/stl.js'
import {extractMesh,writeBinarySTL} from '../dist/extract.js'

const {positionals,values:{smooth,fixed,cubes,tilt:angle}}=parseArgs({
  allowPositionals:true,options:{
    fixed:{type:'boolean',default:false},smooth:{type:'boolean',default:false},
    cubes:{type:'boolean',default:false},tilt:{type:'string'}
  }
})
const [resolution=16,passes=3]=positionals.map(Number)
if(positionals.length>2 || !Number.isInteger(resolution) || resolution<8 || resolution>160 ||
   !Number.isSafeInteger(passes) || passes<1)
  throw RangeError('Expected 8–160 cells and a positive integer pass count')

const tilt=angle===undefined?undefined:Number(angle)
if(tilt!==undefined&&!Number.isFinite(tilt)) throw RangeError('Expected a finite tilt in degrees')
const point=tilt===undefined?undefined:tilted(tilt)
const method=cubes?'cubes':'tetrahedra'

function ring(fixture,bore,cavity=false){
  const area=sides*Math.sin(2*Math.PI/sides)/2
  const expected=area*((1-bore**2)*.75-(cavity?(.875**2-.375**2)*.5:0))
  return {fixture,source:washer(bore,cavity,point),expected,count:cavity?2:1}
}

for(const {fixture,source,expected,count,probe} of [
  ring('washer',.35),ring('pilot bore',.1),ring('hollow rim',.25,true),
  {fixture:'thin slot',source:slot(point),expected:(2*1.5-1.25*.09)*.75,count:1,probe:slotClearance}
]){
  let mesh=readBinarySTL(writeBinarySTL(source))
  let baseline,layout
  for(let pass=0;pass<=passes;pass++){
    let grid
    if(pass){
      try{
        grid=bakeMesh(mesh,layout?{layout}:{resolution})
        if(fixed)layout??=grid
        mesh=readBinarySTL(writeBinarySTL(extractMesh(grid,{smooth,method})))
      }catch(error){
        if(!(error instanceof RangeError && error.message.startsWith('No interior samples'))) throw error
        console.log(JSON.stringify({fixture,resolution,smooth,fixed,method,tilt,pass,error:error.message}))
        break
      }
    }
    const {faces,shells,handles,volume}=inspect(mesh)
    const clearance=probe?+probe(mesh,point).toFixed(6):undefined
    if(!pass){
      assert.ok(Math.abs(volume-expected)<1e-6)
      assert.equal(shells,count)
      assert.equal(handles,shells)
      if(probe)assert.equal(clearance,.09)
      baseline=volume
    }
    console.log(JSON.stringify({fixture,resolution,smooth,fixed,method,tilt,pass,size:grid?.size,
      faces,shells,handles,volume:+volume.toFixed(6),clearance,changePct:+(100*(volume/baseline-1)).toFixed(3)}))
  }
}
