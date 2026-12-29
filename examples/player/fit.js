// Fit a local STL to Relic's camera. Work on the decoded Float32 positions
// so the budget sees the same rounded extents as the mesh baker.
export function fitImport(positions){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<positions.length;i++){
    min[i%3]=Math.min(min[i%3],positions[i])
    max[i%3]=Math.max(max[i%3],positions[i])
  }
  let extent=0
  for(let i=0;i<positions.length;i+=3){
    for(let k=0;k<3;k++) positions[i+k]-=(min[k]+max[k])*.5
    extent=Math.max(extent,Math.hypot(positions[i],positions[i+1],positions[i+2]))
  }
  if(!(extent>0&&Number.isFinite(extent))) throw RangeError('Invalid STL size')
  const half=[0,0,0]
  for(let i=0;i<positions.length;i++){
    positions[i]*=1.77/extent
    half[i%3]=Math.max(half[i%3],Math.abs(positions[i]))
  }

  // Reinvest unused layers of a padded 60-cell cube in finer spacing.
  // Allow for welding moving each end inward by 1e-7 of the longest side.
  const longest=Math.max(...half)*(1-2e-7)
  for(let n=160;n>60;n--){
    const samples=half.reduce((count,h)=>count*(Math.min(n,Math.ceil(h*n/longest))+4),1)
    if(samples<=64**3) return n
  }
  return 60
}
