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
  const buffers=[]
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
    return {start,audio,duration}
  }
  for await(const {timestamp,buffer} of sink.buffers()){
    if(job.cancelled)return
    if(!buffers.length)start=Math.max(0,timestamp)
    buffers.push(buffer);seconds+=buffer.duration
    if(seconds>=27||(seconds>=22&&buffer.getChannelData(0).every(v=>Math.abs(v)<.008)))yield await pack()
  }
  if(buffers.length)yield await pack()
}
export function speech(){
  let selected,last,job,outputName='meeting',edited=false
  const state=text=>$('speechState').textContent=text
  const select=file=>{
    selected=file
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
    for(const id of ['lang','recent','openFile','saveText','copyText'])$(id).disabled=running
    for(const id of ['speechOpen','inSpeech'])$(id).classList.toggle('processing',running)
    text.readOnly=running;$('progress').hidden=!running
    $('recognize').textContent=running?'Отменить':'Расшифровать'
  }
  $('recognize').onclick=async()=>{
    if(job){
      job.cancelled=true;job.worker?.terminate();job.reject?.(Error('Отменено'))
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
      const worker=current.worker=new Worker('../dist/speech-worker.js',{type:'module'})
      const run=audio=>new Promise((resolve,reject)=>{
        current.reject=reject
        worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
        worker.onerror=()=>reject(Error('Whisper недоступен'))
        worker.postMessage({language:$('lang').value||undefined,audio},audio?[audio.buffer]:[])
      })
      await run()
      const input=current.input=new Input({formats:ALL_FORMATS,source:sourceFor(selected)})
      state('Чтение звуковой дорожки…')
      for await(const {audio,start,duration} of windows(input,current)){
        if(current.cancelled)break
        state('Распознавание · '+stamp(start)+' из '+stamp(duration))
        const end=start+audio.length/16000
        if(audio.some(v=>Math.abs(v)>.001)){
          const {chunks,text:plain}=await run(audio)
          for(const segment of chunks?.length?chunks:[{text:plain}]){
            if(segment.text?.trim())text.value+='['+stamp(start+(segment.timestamp?.[0]||0))+'] '+segment.text.trim()+'\n'
          }
          text.scrollTop=text.scrollHeight
        }
        $('progress').value=Math.min(1,end/duration)
      }
      state(current.cancelled?'Остановлено':text.value?'Готово. Проверьте текст перед сохранением.':'Речь не обнаружена')
    }catch(e){
      if(!current.cancelled)console.warn('Whisper',e.message)
      state(current.cancelled?'Остановлено':'Не удалось распознать запись. Проверьте звук и формат файла.')
    }finally{
      current.worker?.terminate();current.input?.dispose()
      job=null;mark(false);edited=!!text.value
    }
  }
  return async()=>{
    await recent()
    if(!job&&last)select(last)
  }
}
