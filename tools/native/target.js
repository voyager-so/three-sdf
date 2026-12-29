// A multiple of 64 pixels keeps RGBA8 rows aligned to 256 bytes without padding.
export function frameSize(width){
  if(!Number.isSafeInteger(width)||width<64||width%64) throw Error('Width must be a positive multiple of 64')
  return {width,height:width*5/8}
}

export function createTarget(device,size){
  const {width,height}=size,bytes=width*height*4,format='rgba8unorm'
  if(width>device.limits.maxTextureDimension2D||bytes>device.limits.maxBufferSize)
    throw Error('Frame exceeds the device texture or readback buffer limit')
  const texture=device.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  const buffer=device.createBuffer({size:bytes,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
  const view=texture.createView()
  async function read(){
    const encoder=device.createCommandEncoder()
    encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:width*4},size)
    device.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    try{return Buffer.from(new Uint8Array(buffer.getMappedRange()))}
    finally{buffer.unmap()}
  }
  return {format,view:()=>view,read,dispose(){buffer.destroy();texture.destroy()}}
}
