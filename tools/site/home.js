// The hero is recorded from the live Meridian scene at full quality. Its
// link opens the real thing. Fetch the video only when it may play.
const video=document.querySelector('video')
const play=document.querySelector('#play')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
let wanted=!motion.matches,visible=false
function sync(){
  play.textContent=wanted?'Pause video':'Play video'
  if(wanted&&visible) video.play().catch(()=>{wanted=false;sync()})
  else video.pause()
}
sync()
play.onclick=()=>{wanted=!wanted;sync()}
motion.addEventListener('change',()=>{wanted=!motion.matches;sync()})
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(video)

const copyStatus=document.querySelector('#copy-status')
for(const button of document.querySelectorAll('[data-copy]')){
  button.onclick=async()=>{
    const code=document.getElementById(button.dataset.copy)
    try {
      await navigator.clipboard.writeText(code.textContent)
      copyStatus.textContent=button.textContent='Copied'
      setTimeout(()=>{button.textContent='Copy';copyStatus.textContent=''},1600)
    } catch {
      const range=document.createRange()
      range.selectNodeContents(code)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      copyStatus.textContent='Text selected. Use your system copy shortcut.'
    }
  }
}

// Keep the poster until a card comes into view. A motion change also
// stops clips that have already loaded.
const threshold=.65
const clips=new IntersectionObserver(entries=>{
  for(const {target,intersectionRatio} of entries){
    if(intersectionRatio<threshold||motion.matches) continue
    target.src=target.dataset.clip
    clips.unobserve(target)
  }
},{threshold})
function previews(){
  clips.disconnect()
  for(const image of document.querySelectorAll('[data-clip]')){
    if(motion.matches) image.src=image.dataset.poster
    else clips.observe(image)
  }
}
motion.addEventListener('change',previews)
previews()
