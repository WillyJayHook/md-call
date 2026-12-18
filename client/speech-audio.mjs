// 20 ms frames, each linked to its position in the original recording.
const rate=16000, size=320
export function speechBuffer(live=false){
  let voiced=0
  let frames=[],quiet=0,overlap=false,fresh=false
  function take(final){
    let cut=frames.length,gap=0,best=0
    if(!final){
      for(let i=0;i<frames.length;i++){
        gap=frames[i].voice?0:gap+1
        if(i>=(live?260:1000)&&gap>=10&&gap>=best){cut=i+1-Math.floor(gap/2);best=gap}
      }
    }
    const group=frames.slice(0,cut),shared=overlap
    overlap=!final&&!best
    frames=frames.slice(cut-(overlap?75:0))
    voiced=frames.slice(overlap?75:0).filter(f=>f.voice).length
    fresh=voiced>0
    const audio=new Float32Array(group.length*size)
    const levels=group.filter(f=>f.voice).map(f=>f.rms).sort((a,b)=>a-b)
    const gain=Math.min(16,.105/(levels[Math.floor(levels.length*.9)]||.105))
    for(const [i,f] of group.entries()){
      for(let k=0;k<f.samples.length;k++)audio[i*size+k]=Math.max(-1,Math.min(1,f.samples[k]*gain))
    }
    const times=group.map(f=>f.time)
    const end=times.at(-1)+.02
    const timeAt=t=>times[Math.max(0,Math.round(t*50))]??end
    return {audio,start:times[0],end,timeAt,shared}
  }
  return {
    *push(samples,start,backlog=false){
      const block=[]
      for(let i=0;i<samples.length;i+=size){
        const part=samples.subarray(i,i+size)
        let power=0
        for(const v of part)power+=v*v
        block.push({samples:part,time:start+i/rate,rms:Math.sqrt(power/part.length)})
      }
      const levels=block.map(f=>f.rms).sort((a,b)=>a-b)
      const floor=levels[Math.floor(levels.length*.1)]
      const threshold=Math.max(.00042,Math.min(.004,floor*2.7,levels[Math.floor(levels.length*.9)]*.45))
      for(const f of block){
        f.voice=f.rms>=threshold
        if(f.voice){quiet=0;fresh=true;voiced++}else quiet++
        // Keep both edges of pauses but skip long stretches of silence.
        if(quiet>20&&!fresh&&!overlap&&frames.length>=20)frames.shift()
        else if(quiet>40)frames.splice(frames.length-20,1)
        frames.push(f)
        if(live&&quiet>=32&&voiced>=14&&(!backlog||frames.length>=850)){
          yield take(true)
          quiet=0
        }else if(frames.length>=(live?(backlog?1050:450):1400))yield take(false)
      }
    },
    finish(){if(fresh&&(!live||voiced>=8))return take(true)}
  }
}
const clean=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'')
export function mergeText(previous,value,shared){
  const words=value.trim().split(/\s+/)
  if(shared){
    const tail=previous.trim().split(/\s+/).slice(-16).map(clean)
    for(let n=Math.min(tail.length,words.length);n>0;n--){
      if(n===1&&clean(words[0]).length<4)break
      if(words.slice(0,n).every((w,i)=>clean(w)&&clean(w)===tail[tail.length-n+i])){
        words.splice(0,n);break
      }
    }
  }
  // Suppress decoding loops of four or more identical phrases.
  const out=[]
  for(const word of words){
    out.push(word)
    for(let n=1;n<=Math.min(14,Math.floor(out.length/4));n++){
      const last=out.slice(-n).map(clean).join(' ')
      if(last.trim()&&[2,3,4].every(k=>out.slice(-k*n,-(k-1)*n).map(clean).join(' ')===last)){
        out.splice(-3*n);break
      }
    }
  }
  return out.join(' ')
}
export function speakerAt(turns,from,to){
  const totals=new Map()
  let lo=0,hi=turns.length
  while(lo<hi){const mid=(lo+hi)>>1;if(turns[mid].end<=from)lo=mid+1;else hi=mid}
  for(let i=lo;i<turns.length&&turns[i].start<to;i++){
    const t=turns[i],seconds=Math.min(to,t.end)-Math.max(from,t.start)
    if(seconds>0)totals.set(t.name,(totals.get(t.name)||0)+seconds)
  }
  const [lead]=[...totals].sort((a,b)=>b[1]-a[1])
  if(!lead||lead[1]<.18)return ''
  return lead[1]>=.74*[...totals.values()].reduce((a,b)=>a+b,0)?lead[0]:'Несколько участников'
}
