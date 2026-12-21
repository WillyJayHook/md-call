import {liveWindows} from './live-speech.js'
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
export function speech({meeting,sources,notice}){
  let selected,last,job,outputName='meeting',edited=false
  const state=text=>$('speechState').textContent=text
  const quality=$('speechQuality')
  quality.value=localStorage.getItem('speechQuality')==='small'?'small':'tiny'
  function hint(){
    const mode=quality.value==='small'?'Точный режим требует больше времени.':'Быстрый режим может чаще ошибаться.'
    $('speechHint').textContent=mode+(recordingTurns(selected?.id).length?' Имена по активности микрофонов приблизительны.':'')
  }
  quality.onchange=()=>{localStorage.setItem('speechQuality',quality.value);hint();controls()}
  hint()
  const select=file=>{
    selected=file;hint()
    $('sourceName').textContent=file.name
    controls()
  }
  const recent=async()=>{
    last=await desktop.lastRecording()
    $('recent').hidden=!last
    if(last&&!job&&!selected)select(last)
  }
  $('speechOpen').onclick=$('inSpeech').onclick=$('readLive').onclick=()=>{
    controls()
    $('speech').showModal()
    if(smallRoot===undefined&&!checking)prepareModel(false)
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
  const liveQuality=$('liveQuality')
  liveQuality.value=localStorage.getItem('liveQuality')==='small'?'small':'tiny'
  liveQuality.onchange=()=>{localStorage.setItem('liveQuality',liveQuality.value);controls()}
  let smallRoot,checking=false,downloading=false,cancelling=false
  const modelHint=$('modelHint')
  const prompt='Для точного режима один раз скачайте модель с Hugging Face (252 МБ).'
  window.watchSpeechProgress(n=>{modelHint.textContent='Загрузка Whisper Small · '+n+'%'})
  $('getSmall').onclick=()=>{
    if(!downloading)return prepareModel(true)
    cancelling=true
    desktop.speechModel('cancel').catch(()=>{})
  }
  async function prepareModel(download){
    checking=!download
    downloading=download
    cancelling=false
    modelHint.textContent=download?'Загрузка Whisper Small…':'Проверяем модель…'
    controls()
    try{
      smallRoot=await desktop.speechModel(download?'download':'status')
      modelHint.textContent=prompt
    }catch{
      smallRoot=null
      modelHint.textContent=cancelling?prompt:'Не удалось загрузить Small. Повторите попытку или выберите «Быстрый».'
    }finally{
      checking=downloading=false
      controls()
    }
  }
  const active=()=>!!job?.live&&!job.stopping
  function controls(){
    const live=!!job?.live
    $('liveBox').hidden=!live&&!meeting()
    $('liveBox').classList.toggle('running',live)
    $('fileOptions').hidden=live
    liveQuality.disabled=$('liveLang').disabled=!!job
    const needFile=quality.value==='small'&&!smallRoot
    const needLive=liveQuality.value==='small'&&!smallRoot
    $('smallModel').hidden=!downloading&&(!!job||!(needFile||needLive&&meeting()))
    $('getSmall').disabled=checking
    $('getSmall').textContent=downloading?'Отменить':'Скачать Small'
    $('recognize').disabled=!job&&(!selected||needFile)
    $('liveToggle').disabled=job?!live:needLive
    $('liveToggle').textContent=live?(job.stopping?'Отменить обработку':'Остановить'):'Начать'
    $('liveHint').textContent=live?(job.stopping?'Обрабатываем последние фразы. При отмене они не попадут в текст.':'Текст виден только вам. Подписи участников приблизительны.'):
      liveQuality.value==='small'?'Точный режим может отставать от разговора. В версии 0.6.4 и новее участники увидят индикатор.':
      'Без записи файла. В версии 0.6.4 и новее участники увидят индикатор.'
    $('captions').hidden=!active()
    $('inSpeech').classList.toggle('active',active())
  }
  function stopLive(){
    if(!active())return
    job.stopping=true
    job.endInput?.()
    job.participant?.setAttributes({transcribing:'0'}).catch(()=>{})
    controls()
    state('Завершаем расшифровку…')
  }
  function mark(running){
    controls()
    for(const id of ['lang','speechQuality','recent','openFile','saveText','copyText'])$(id).disabled=running
    for(const id of ['speechOpen','inSpeech'])$(id).classList.toggle('processing',running)
    text.readOnly=running;$('progress').hidden=!running
    $('recognize').textContent=running?'Отменить':'Расшифровать'
  }
  $('stopLive').onclick=stopLive
  $('liveToggle').onclick=()=>active()?stopLive():recognize(true)
  $('recognize').onclick=()=>recognize(false)
  async function recognize(live){
    if(job){
      if(live!==job.live)return
      job.cancelled=true;desktop.speechRun(null).catch(()=>{});job.worker?.terminate();job.reject?.(Error('Отменено'))
      job.input?.dispose()
      return
    }
    if((live?!meeting():!selected)||edited&&!confirm('Заменить несохранённый текст новой расшифровкой?'))return
    const current=job={cancelled:false,live}
    $('subtitle').textContent=''
    $('liveStatus').textContent='Подключаем расшифровку…'
    text.value='';edited=false;mark(true)
    outputName=live?'Встреча-'+Date.now():selected.name.replace(/\.[^.]+$/,'')+'-текст'
    state('Запуск Whisper на этом компьютере…')
    $('progress').removeAttribute('value')
    try{
      const options={language:$(live?'liveLang':'lang').value||undefined,quality:live?liveQuality.value:quality.value}
      const turns=live?[]:recordingTurns(selected.id)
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
          worker.postMessage({...options,audio,smallRoot},[audio.buffer])
        })
      }
      let stream
      if(live){
        const r=meeting()
        current.onProblem=()=>{stopLive();notice(current.problem)}
        current.participant=r.localParticipant
        await current.participant.setAttributes({transcribing:'1'})
        if(current.stopping||meeting()!==r)return
        stream=liveWindows(current,sources,turns,()=>{
          $('speech').close()
          $('liveStatus').textContent='Расшифровка включена · Ждём речь'
          state('Слушаем встречу…')
        })
      }else{
        const input=current.input=new Input({formats:ALL_FORMATS,source:sourceFor(selected)})
        state('Чтение звуковой дорожки…')
        stream=windows(input,current)
      }
      for await(const {audio,start,end,duration,timeAt,shared} of stream){
        if(current.cancelled)break
        if(live){
          $('liveStatus').textContent=current.lag>4?'Расшифровка · Задержка '+current.lag+' с':'Распознаём речь…'
          if(!current.stopping)state('Расшифровка идёт · '+stamp(end))
        }else{
          $('progress').value=Math.min(1,start/duration)
          state('Распознавание · '+stamp(start)+' из '+stamp(duration))
        }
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
        if(live)while(turns.length&&turns[0].end<end-2)turns.shift()
        if(live){
          if(lines.length){
            $('saveText').disabled=$('copyText').disabled=false
            $('subtitle').textContent=lines.map(line=>line.slice(11)).join(' ')
            $('subtitle').scrollTop=$('subtitle').scrollHeight
          }
          $('liveStatus').textContent='Расшифровка · Открыть текст'
        }else $('progress').value=Math.min(1,end/duration)
      }
      state(current.problem|| (current.cancelled?'Остановлено':text.value?'Готово. Проверьте текст перед сохранением.':'Речь не обнаружена'))
      if(live)notice(current.problem||(text.value?'Текст доступен в разделе «Расшифровка»':'Речь не обнаружена'))
    }catch(e){
      if(!current.cancelled)console.warn('Whisper: transcription failed')
      if(live){
        const message=current.cancelled||current.stopping?'Расшифровка остановлена':'Не удалось расшифровать разговор. Попробуйте ещё раз.'
        state(message);notice(message)
      }else state(current.cancelled?'Остановлено':'Не удалось распознать запись. Проверьте формат файла или попробуйте быстрый режим.')
    }finally{
      if(active())current.participant?.setAttributes({transcribing:'0'}).catch(()=>{})
      desktop.speechRun(null).catch(()=>{})
      current.worker?.terminate();current.input?.dispose()
      job=null;mark(false);edited=!!text.value
    }
  }
  return {
    active,stopLive,
    bind(r){
      if(active())job.participant=r.localParticipant
      controls()
    },
    async recordingReady(){
      await recent()
      if(!job&&last)select(last)
    }
  }
}
