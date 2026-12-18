// Read only the active microphone tracks the meeting already owns.
export function microphoneMix(audio,output,turns){
  const inputs=new Map()
  let started
  function activity(){
    if(started===undefined)return
    let peak=.003,second=0,name=''
    for(const [t,{meter,samples}] of inputs){
      meter.getFloatTimeDomainData(samples)
      let total=0
      for(const v of samples)total+=v*v
      const rms=Math.sqrt(total/samples.length)
      if(rms>peak){
        second=peak;peak=rms;name=t.id==='mic'?'Вы':t.label
      }else second=Math.max(second,rms)
    }
    if(!name)return
    name=second>.003&&peak<second*1.6?'Несколько участников':name.replace(/[\r\n]+/g,' ').slice(0,64)
    const end=audio.currentTime-started,prev=turns.at(-1)
    if(prev?.name===name&&end-prev.end<.28)prev.end=end
    else turns.push({start:Math.max(prev?.end||0,end-.1),end,name})
  }
  function update(list){
    for(const [t,{node,meter}] of inputs)if(!list.includes(t)||t.pub.isMuted||t.audio.readyState==="ended"){node.disconnect();meter.disconnect();inputs.delete(t)}
    for(const t of list)if(t.audio&&!t.pub.isMuted&&t.audio.readyState==="live"&&!inputs.has(t)){
      const node=audio.createMediaStreamSource(new MediaStream([t.audio]))
      const meter=audio.createAnalyser()
      meter.fftSize=audio.sampleRate===16000?2048:4096
      node.connect(meter);meter.connect(output)
      inputs.set(t,{node,meter,samples:new Float32Array(meter.fftSize)})
    }
    activity()
  }
  return {update,start(){started=audio.currentTime}}
}
