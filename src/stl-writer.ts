import type {TriangleMesh} from './stl.js'

/** Write a binary STL in mesh coordinates. The face normals follow the
 * exported float32 positions. Winding, topology and units belong to the input. */
export function writeBinarySTL({positions, indices}:TriangleMesh):ArrayBuffer {
  const vertices=positions.length/3
  const count=(indices?.length??vertices)/3
  if(!Number.isSafeInteger(vertices)||vertices<4||!Number.isSafeInteger(count)||count<4||count>0xffffffff)
    throw RangeError('Expected complete triangles')
  const bytes=84+count*50
  if(bytes>512*1024*1024) throw RangeError('STL exceeds 512 MiB')
  const data=new DataView(new ArrayBuffer(bytes))
  data.setUint32(80,count,true)
  const face=new Float32Array(9)
  for(let f=0;f<count;f++){
    const start=84+f*50
    for(let k=0;k<3;k++){
      const index=indices?indices[3*f+k]:3*f+k
      if(!Number.isInteger(index)||index<0||index>=vertices) throw RangeError('Invalid triangle index')
      for(let j=0;j<3;j++){
        const x=positions[index*3+j]
        if(!Number.isFinite(x)||!Number.isFinite(Math.fround(x))) throw RangeError('Invalid vertex')
        face[k*3+j]=x
      }
    }
    const ux=face[3]-face[0],uy=face[4]-face[1],uz=face[5]-face[2]
    const vx=face[6]-face[0],vy=face[7]-face[1],vz=face[8]-face[2]
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx
    const length=Math.hypot(x,y,z)
    if(!length) throw RangeError('Degenerate triangle after rounding to float32')
    data.setFloat32(start,x/length,true)
    data.setFloat32(start+4,y/length,true)
    data.setFloat32(start+8,z/length,true)
    for(let i=0;i<9;i++) data.setFloat32(start+12+i*4,face[i],true)
  }
  return data.buffer
}
