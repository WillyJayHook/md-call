import {microphoneMix} from './mix.js'
import {speechBuffer} from './speech-audio.mjs'

// Decouple the microphone clock from inference. A slow CPU must never block the call.
export async function* liveWindows(job,sources,turns,ready){
  const audio=new AudioContext({sampleRate:16000})
  const segments=speechBuffer(true),queue=[]
  let offset=0,wake,closed=false,timer,pcm
  function close(){
    if(closed)return
    closed=true
    clearTimeout(timer)
    if(pcm)pcm.port.onmessage=null
    audio.close().catch(()=>{})
    wake?.()
    if(job.problem)job.onProblem()
  }
  job.endInput=()=>{
    if(!pcm||closed)return close()
    pcm.port.postMessage('flush')
    timer=setTimeout(close,500)
  }
  try{
    await audio.resume()
    await audio.audioWorklet.addModule('../dist/live-pcm.js')
    if(job.stopping)return
    pcm=new AudioWorkletNode(audio,'live-pcm',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]})
    const mix=microphoneMix(audio,pcm,turns)
    pcm.onprocessorerror=()=>{job.problem='Ошибка чтения звука';close()}
    pcm.port.onmessage=({data})=>{
      if(!data)return close()
      try{
        if(!job.stopping)mix.update(sources())
        for(const chunk of segments.push(data,offset/16000,queue.length>0))queue.push(chunk)
        offset+=data.length
        if(queue.length&&offset/16000-queue[0].start>65){
          job.problem='Компьютер не успевает распознавать речь. Приём звука остановлен.'
          close()
        }
        if(queue.length)wake?.()
      }catch{job.problem='Не удалось прочитать звук встречи';close()}
    }
    mix.start()
    mix.update(sources())
    pcm.connect(audio.destination)
    ready()
    while(!closed||queue.length){
      if(job.cancelled)return
      if(!queue.length){await new Promise(resolve=>{wake=resolve});continue}
      const chunk=queue.shift()
      job.lag=Math.floor(offset/16000-chunk.end)
      yield chunk
    }
    const last=segments.finish()
    if(last&&!job.cancelled)yield last
  }finally{close()}
}
