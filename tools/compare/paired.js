// For a ratio, swapping builds should invert the median. An even sample
// count is the ordinary case in an alternating-order comparison.
export function pairedRatios(base,next){
  const ratios=[]
  for(let i=0;i<base.length;i++){
    if(!(base[i]>0&&next[i]>0))continue
    const ratio=next[i]/base[i]
    if(Number.isFinite(ratio)&&ratio>0)ratios.push(ratio)
  }
  ratios.sort((a,b)=>a-b)
  const count=ratios.length,wins=ratios.filter(x=>x<1).length
  if(!count)return {count,wins}
  const mid=Math.floor(count/2)
  // Split the square roots so very large finite ratios cannot overflow the product.
  const p50=count%2 ? ratios[mid] : Math.sqrt(ratios[mid-1])*Math.sqrt(ratios[mid])
  return {count,wins,p50,p95:ratios[Math.ceil(count*.95)-1]}
}
