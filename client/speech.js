import {speechBuffer,mergeText,speakerAt} from './speech-audio.mjs'
import {recordingTurns} from './record.js'
import {Input,ALL_FORMATS,BlobSource,CustomSource,AudioBufferSink} from 'mediabunny'
const $=id=>document.getElementById(id)
const stamp=time=>new Date(Math.floor(time)*1000).toISOString().slice(11,19)
function sourceFor(file){
  if(file instanceof File)return new BlobSource(file)
  return new CustomSource({getSize:()=>file.size,prefetchProfile:'fileSystem',read:async(start,end)=>{
    const bytes=new Uint8Array(end-start)
    for(let i=start;i<end;i+=1048576)bytes.set(await desktop.recordingPart(file.id,i,Math.min(end,i+1048576)),i-start)
    return bytes
  }})
}
// Decode a bounded window, including just the audio track of a long WebM.
async function* windows(input,job){
  const track=await input.getPrimaryAudioTrack()
  if(!track||!await track.canDecode())throw Error('Нет поддерживаемой звуковой дорожки')
  const sink=new AudioBufferSink(track)
  const duration=await track.computeDuration()
  const buffers=[],queue=speechBuffer()
  let seconds=0,start=0
  async function pack(){
    const sampleRate=buffers[0].sampleRate
    const frames=buffers.reduce((sum,b)=>sum+b.length,0)
    const length=Math.ceil(frames*16000/sampleRate)
    const ctx=new OfflineAudioContext(1,Math.max(1,length),16000)
    const mono=ctx.createBuffer(1,frames,sampleRate)
    const samples=mono.getChannelData(0)
    let offset=0
    for(const b of buffers){
      for(let j=0;j<b.numberOfChannels;j++){
        const channel=b.getChannelData(j)
        for(let i=0;i<b.length;i++)samples[offset+i]+=channel[i]/b.numberOfChannels
      }
      offset+=b.length
    }
    const node=ctx.createBufferSource()
    node.buffer=mono;node.connect(ctx.destination);node.start()
    const audio=(await ctx.startRendering()).getChannelData(0).slice()
    buffers.length=0;seconds=0
    return queue.push(audio,start)
  }
  for await(const {timestamp,buffer} of sink.buffers()){
    if(job.cancelled)return
    if(!buffers.length)start=Math.max(0,timestamp)
    buffers.push(buffer);seconds+=buffer.duration
    if(seconds>=6){
      for(const chunk of await pack())yield {...chunk,duration}

    }
  }
  if(buffers.length)for(const chunk of await pack())yield {...chunk,duration}
  const final=queue.finish()
  if(final)yield {...final,duration}
}
export function speech(){
  let selected,last,job,outputName='meeting',edited=false
  const state=text=>$('speechState').textContent=text
  const quality=$('speechQuality')
  quality.value=localStorage.getItem('speechQuality')==='tiny'?'tiny':'small'
  function hint(){
    const mode=quality.value==='small'?'Точный режим требует больше времени.':'Быстрый режим может чаще ошибаться.'
    $('speechHint').textContent=mode+(recordingTurns(selected?.id).length?' Имена по активности микрофонов приблизительны.':'')
  }
  quality.onchange=()=>{localStorage.setItem('speechQuality',quality.value);hint()}
  hint()
  const select=file=>{
    selected=file;hint()
    $('sourceName').textContent=file.name
    $('recognize').disabled=false
  }
  const recent=async()=>{
    last=await desktop.lastRecording()
    $('recent').hidden=!last
    if(last&&!job&&!selected)select(last)
  }
  $('speechOpen').onclick=$('inSpeech').onclick=()=>{
    $('speech').showModal()
    recent().catch(()=>state('Выберите файл вручную'))
  }
  $('recent').onclick=()=>select(last)
  $('openFile').onclick=()=>$('mediaFile').click()
  $('mediaFile').onchange=()=>{
    if($('mediaFile').files[0])select($('mediaFile').files[0])
    $('mediaFile').value=''
  }
  const text=$('transcript')
  text.oninput=()=>{edited=!!text.value}
  $('copyText').onclick=async()=>{
    if(!text.value.trim())return
    try{await navigator.clipboard.writeText(text.value);state('Текст скопирован')}
    catch{state('Выделите текст и скопируйте вручную')}
  }
  $('saveText').onclick=async()=>{
    if(!text.value.trim())return
    try{
      if(await desktop.saveLocal(outputName+'.txt',new TextEncoder().encode(text.value))){
        edited=false;state('Текст сохранён')
      }
    }catch{state('Выберите другое имя файла или другую папку')}
  }
  function mark(running){
    for(const id of ['lang','speechQuality','recent','openFile','saveText','copyText'])$(id).disabled=running
    for(const id of ['speechOpen','inSpeech'])$(id).classList.toggle('processing',running)
    text.readOnly=running;$('progress').hidden=!running
    $('recognize').textContent=running?'Отменить':'Расшифровать'
  }
  $('recognize').onclick=async()=>{
    if(job){
      job.cancelled=true;desktop.speechRun(null).catch(()=>{});job.worker?.terminate();job.reject?.(Error('Отменено'))
      job.input?.dispose()
      return
    }
    if(!selected||edited&&!confirm('Заменить несохранённый текст новой расшифровкой?'))return
    const current=job={cancelled:false}
    text.value='';edited=false;mark(true)
    outputName=selected.name.replace(/\.[^.]+$/,'')+'-текст'
    state('Запуск Whisper на этом компьютере…')
    $('progress').removeAttribute('value')
    try{
      const options={language:$('lang').value||undefined,quality:quality.value}
      const turns=recordingTurns(selected.id)
      let previous='',previousLine='',repeat=0,lastTime=0
      async function run(audio){
        if(!current.worker){
          const result=await desktop.speechRun({...options,audio}).catch(()=>null)
          if(current.cancelled)throw Error('Отменено')
          if(result&&!result.error)return result
          await desktop.speechRun(null).catch(()=>{})
          if(current.cancelled)throw Error('Отменено')
          current.worker=new Worker('../dist/speech-worker.js',{type:'module'})
        }
        const worker=current.worker
        return new Promise((resolve,reject)=>{
          current.reject=reject
          worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
          worker.onerror=()=>reject(Error('Whisper недоступен'))
          worker.postMessage({...options,audio},[audio.buffer])
        })
      }
      const input=current.input=new Input({formats:ALL_FORMATS,source:sourceFor(selected)})
      state('Чтение звуковой дорожки…')
      for await(const {audio,start,end,duration,timeAt,shared} of windows(input,current)){
        if(current.cancelled)break
        $('progress').value=Math.min(1,start/duration)
        state('Распознавание · '+stamp(start)+' из '+stamp(duration))
        const {chunks,text:plain}=await run(audio)
        const segments=chunks?.length?chunks:[{text:plain}]
        let boundary=shared
        const lines=[]
        let lastSpeaker,lastEnd=0
        for(const [index,segment] of segments.entries()){
          const value=mergeText(previous,segment.text||'',boundary)
          if(!value)continue
          boundary=false
          const from=timeAt(segment.timestamp?.[0]||0)
          const to=timeAt(segment.timestamp?.[1]??segments[index+1]?.timestamp?.[0]??Infinity)
          const speaker=speakerAt(turns,from,to)
          const line=speaker+' '+value
          repeat=line===previousLine?repeat+1:0
          previousLine=line
          if(repeat>=2&&value.length>12)continue
          lastTime=Math.max(lastTime,from)
          if(lines.length&&lastSpeaker===speaker&&from-lastEnd<1.2&&lines.at(-1).length<210&&!/[.!?…]$/u.test(lines.at(-1)))
            lines[lines.length-1]+=' '+value
          else lines.push('['+stamp(lastTime)+'] '+(speaker?speaker+' — ':'')+value)
          lastSpeaker=speaker;lastEnd=to
          previous=(previous+' '+value).slice(-300)
        }
        if(lines.length)text.value+=lines.join('\n')+'\n'
        text.scrollTop=text.scrollHeight
        $('progress').value=Math.min(1,end/duration)
      }
      state(current.cancelled?'Остановлено':text.value?'Готово. Проверьте текст перед сохранением.':'Речь не обнаружена')
    }catch(e){
      if(!current.cancelled)console.warn('Whisper: transcription failed')
      state(current.cancelled?'Остановлено':'Не удалось распознать запись. Проверьте формат файла или попробуйте быстрый режим.')
    }finally{
      desktop.speechRun(null).catch(()=>{})
      current.worker?.terminate();current.input?.dispose()
      job=null;mark(false);edited=!!text.value
    }
  }
  return async()=>{
    await recent()
    if(!job&&last)select(last)
  }
}
