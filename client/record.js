// Mix only local media and decrypted remote tracks, never the Electron window.
let latest
export function recordingTurns(id){return id&&latest?.id===id?latest.turns:[]}
export async function record(tiles,onError){
  const audio=new AudioContext()
  const output=audio.createMediaStreamDestination()
  const inputs=new Map(),turns=[]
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
  const canvas=document.createElement('canvas')
  canvas.width=1920;canvas.height=1080
  const ctx=canvas.getContext('2d')
  function draw(){
    const list=tiles()
    for(const [t,{node,meter}] of inputs)if(!list.includes(t)||t.pub.isMuted||t.audio.readyState==="ended"){node.disconnect();meter.disconnect();inputs.delete(t)}
    for(const t of list)if(t.audio&&!t.pub.isMuted&&t.audio.readyState==="live"&&!inputs.has(t)){
      const node=audio.createMediaStreamSource(new MediaStream([t.audio]))
      const meter=audio.createAnalyser()
      meter.fftSize=4096
      node.connect(meter);meter.connect(output)
      inputs.set(t,{node,meter,samples:new Float32Array(meter.fftSize)})
    }
    activity()
    const videos=list.filter(t=>t.video?.videoWidth&&!t.pub.isMuted)
    ctx.fillStyle='#10151d';ctx.fillRect(0,0,1920,1080)
    const n=Math.ceil(Math.sqrt(videos.length))
    const w=1920/n,h=1080/Math.ceil(videos.length/n)
    videos.forEach(({video:v,label},i)=>{
      const s=Math.min(w/v.videoWidth,h/v.videoHeight)
      const x=i%n*w,y=Math.floor(i/n)*h
      ctx.drawImage(v,x+(w-v.videoWidth*s)/2,y+(h-v.videoHeight*s)/2,v.videoWidth*s,v.videoHeight*s)
      ctx.fillStyle='#10151dcc';ctx.fillRect(x,y+h-32,w,32)
      ctx.fillStyle='white';ctx.font='20px sans-serif';ctx.fillText(label,x+8,y+h-9,w-16)
    })
  }
  const stream=canvas.captureStream(15)
  stream.addTrack(output.stream.getAudioTracks()[0])
  const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus'})
  let timer,queue=Promise.resolve(),failed=false
  const done=new Promise(resolve=>{
    recorder.onstop=async()=>{
      clearInterval(timer)
      stream.getTracks().forEach(t=>t.stop())
      await audio.close()
      await queue
      const id=await desktop.finish().catch(onError)
      latest={id,turns}
      resolve()
    }
  })
  recorder.ondataavailable=e=>{
    if(e.data.size)queue=queue.then(async()=>{if(!failed)await desktop.append(await e.data.arrayBuffer())})
      .catch(()=>{failed=true;onError()})
  }
  recorder.onerror=onError
  try{
    await audio.resume()
    if(!await desktop.begin()){await audio.close();stream.getTracks().forEach(t=>t.stop());return}
    draw();started=audio.currentTime;recorder.start(1000);timer=setInterval(draw,66)
  }catch(e){await recorder.onstop();throw e}
  return ()=>{if(recorder.state!=='inactive')recorder.stop();return done}
}
