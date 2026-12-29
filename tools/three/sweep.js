// One gesture owns one undo group. Reveal the measured hits in drag order,
// even on a display that skips several emission times between submissions.
export function sweep(contacts, start, duration, apply) {
  let shown=0
  const last=contacts.length-1
  // Preserve gaps at sky and water misses but start at the first solid.
  for(const contact of contacts) contact.born=start+duration*(contact.f-contacts[0].f)
  const advance=now=>{
    while(shown<=last && contacts[shown].born<=now) apply(contacts[shown++])
  }
  advance(start)
  return {
    advance,
    // A recorded gesture can be scrubbed in either direction. Retain
    // the original birth times and only change the crossed contacts.
    seek(now,retract){
      while(shown&&contacts[shown-1].born>now){
        retract(contacts[shown-1])
        shown--
      }
      advance(now)
    },
    get head(){return contacts[shown-1]},
    get end(){return contacts[last].born},
    finish(now){
      while(shown<=last){
        const cut=contacts[shown++]
        cut.born=Math.min(cut.born,now)
        apply(cut)
      }
    },
    // Permute the 570 fragment indices with a coprime stride. A source
    // must see a spread of angles, delays and both debris materials.
    fragment:i=>contacts[Math.floor((i*52%571)/571*contacts.length)]
  }
}

// The camera may be paused while a live cut is moving. Count visible
// milliseconds separately so hiding the tab freezes both clocks.
export function visibleClock(page=document,read=()=>performance.now()){
  let paused,hidden=0
  function change(){
    if(page.hidden)paused??=read()
    else if(paused!==undefined){
      hidden+=read()-paused
      paused=undefined
    }
  }
  page.addEventListener('visibilitychange',change)
  change()
  return {
    now:()=>(paused??read())-hidden,
    dispose:()=>page.removeEventListener('visibilitychange',change)
  }
}
