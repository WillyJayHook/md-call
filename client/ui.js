import {Phone,Smile,CalendarDays,FileText,Paperclip,Send,Trash2,Camera,Download,File,ChevronLeft,ChevronRight,MessageCircle,Copy,Hash,createElement,Mic,MicOff,Video,VideoOff,ScreenShare,ShieldCheck,ClipboardPaste,CircleDot,PhoneOff,Settings2,UserRound,UserRoundPlus,UsersRound,Settings,Plus,ChevronDown,Link2,ArrowRight,Globe,X,Maximize2,Square,Wifi} from 'lucide'
import {landscape} from './vista.js'
const $=id=>document.getElementById(id)
const icons={phone:Phone,smile:Smile,calendar:CalendarDays,transcript:FileText,attach:Paperclip,send:Send,trash:Trash2,photo:Camera,download:Download,
  file:File,prev:ChevronLeft,forward:ChevronRight,chat:MessageCircle,copy:Copy,key:Hash,mic:Mic,micOff:MicOff,cam:Video,camOff:VideoOff,screen:ScreenShare,shield:ShieldCheck,paste:ClipboardPaste,
  rec:CircleDot,leave:PhoneOff,sliders:Settings2,user:UserRound,invite:UserRoundPlus,users:UsersRound,settings:Settings,
  plus:Plus,chevron:ChevronDown,link:Link2,arrow:ArrowRight,globe:Globe,close:X,expand:Maximize2,stop:Square,wifi:Wifi}
export function icon(name){
  const el=createElement(icons[name])
  el.setAttribute('aria-hidden','true')
  return el
}
export function initials(name){return name.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]).join('').toUpperCase()}
export function badge(name){
  const b=document.createElement('div')
  b.className='avatar'
  b.textContent=initials(name)||'?'
  b.style.setProperty('--tone',String([163,204,36,258,345,184][(name.charCodeAt(0)||0)%6]))
  return b
}
export function toggle(id,on,preview=false){
  const el=$(preview?'pre'+(id==='mic'?'Mic':'Cam'):id)
  const title=(on?'Выключить ':'Включить ')+(id==='mic'?'микрофон':'камеру')
  el.title=title+(preview?'':id==='mic'?' (Ctrl/⌘ + Shift + M)':' (Ctrl/⌘ + Shift + V)')
  el.setAttribute('aria-label',title)
  el.setAttribute('aria-pressed',String(on))
  el.classList.toggle('active',on)
  el.replaceChildren(icon(on?id:id+'Off'))
  if(!preview)el.append(id==='mic'?'Микрофон':'Камера')
}
export function networkLabel(){
  const online=$('internet').checked
  $('ipHint').hidden=!online
  $('mode').querySelector('span').textContent=online?'Через интернет':'Локальная сеть'
  $('mode').firstElementChild.replaceWith(icon(online?'globe':'wifi'))
  $('mode').title=online?'Узлы HyperDHT и STUN видят ваш IP-адрес. Настроить подключение':'Настроить подключение'
}
const devices={mic:'',cam:''},captures=new Map()
let audio,frame,transition=false,pending=0
export async function acquire(id,device=devices[id]){
  const opts=id==='mic'?{echoCancellation:true,noiseSuppression:true,autoGainControl:true}:
    {width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}}
  if(device)opts.deviceId={exact:device}
  const stream=await navigator.mediaDevices.getUserMedia({[id==='mic'?'audio':'video']:opts})
  return stream.getTracks()[0]
}
function hint(){
  const mic=captures.has('mic'),cam=captures.has('cam')
  $('mediaHint').textContent=mic&&cam?'При входе камера и микрофон будут включены':mic?'При входе будет включён микрофон':
    cam?'При входе будет включена камера':'Камера и микрофон выключены'
  toggle('mic',mic,true);toggle('cam',cam,true)
}
function release(id,stop=true){
  const t=captures.get(id)
  if(!t)return
  t.onended=null
  captures.delete(id)
  if(stop)t.stop()
  if(id==='mic'){
    cancelAnimationFrame(frame);audio?.close();audio=null;$('meter').hidden=true
  }else $('preview').querySelector('video')?.remove()
  hint()
}
let previewGeneration=0
async function startPreview(id,device){
  const generation=previewGeneration
  const t=await acquire(id,device)
  if(generation!==previewGeneration){t.stop();return}
  release(id)
  captures.set(id,t)
  t.onended=()=>release(id)
  hint()
  if(id==='cam'){
    const v=document.createElement('video')
    v.muted=true;v.autoplay=true;v.srcObject=new MediaStream([t]);$('preview').append(v)
  }else{
    audio=new AudioContext()
    const analyser=audio.createAnalyser()
    audio.createMediaStreamSource(new MediaStream([t])).connect(analyser)
    const data=new Float32Array(256)
    $('meter').hidden=false
    const update=()=>{
      analyser.getFloatTimeDomainData(data)
      $('meter').firstElementChild.style.width=Math.min(100,Math.sqrt(data.reduce((s,n)=>s+n*n,0)/data.length)*520)+'%'
      frame=requestAnimationFrame(update)
    }
    update()
  }
}
export function previewTracks(){
  const list=[...captures]
  for(const [id] of list)release(id,false)
  return list
}
export function busy(state){
  if(state&&pending)throw Error('Дождитесь включения устройства')
  transition=state
  for(const id of ['name','link','paste','options','mode','preMic','preCam','hardware','editAvatar','calendarOpen','speechOpen','orgOpen','personalOpen'])$(id).disabled=state
  $('error').hidden=true
  $('lobby').setAttribute('aria-busy',String(state))
}
export function explain(err){
  return ({NotAllowedError:'Доступ запрещён. Проверьте разрешения приложения в настройках системы.',
    NotReadableError:'Устройство занято. Закройте другие приложения и повторите попытку.',
    NotFoundError:'Устройство не найдено. Проверьте подключение.',
    OverconstrainedError:'Устройство недоступно. Выберите другое в настройках предпросмотра.'})[err.name]||err.message
}
let start=0,recordStart=0
function duration(since){
  const n=Math.floor((Date.now()-since)/1000)
  return [n>=3600?Math.floor(n/3600):null,Math.floor(n/60)%60,n%60].filter(v=>v!==null).map(v=>String(v).padStart(2,'0')).join(':')
}
export function recording(on){
  recordStart=on?Date.now():0
  $('rec').classList.toggle('active',on)
  $('rec').title=on?'Остановить запись':'Записать встречу на этот компьютер'
  $('rec').setAttribute('aria-label',$('rec').title)
  $('rec').replaceChildren(icon(on?'stop':'rec'),on?'00:00':'Запись')
}
export function begin(){
  start=Date.now();$('elapsed').textContent='00:00'
  try{localStorage.setItem('displayName',$('name').value.trim())}catch{}
}
export function panel(open){
  $('panel').hidden=!open;$('people').setAttribute('aria-expanded',String(open))
  if(!open){$('search').value='';$('search').oninput();$('people').focus()}
}
export function setup(button){
  window.onHidePreview(()=>{
    previewGeneration++
    release('mic')
    release('cam')
    if($('phoneDialog').open&&!$('phoneAnswer').hidden)$('phoneHint').textContent=$('mediaHint').textContent
  })
  for(const el of document.querySelectorAll('[data-icon]'))el.prepend(icon(el.dataset.icon))
  landscape($('vista'));hint();recording(false)
  const clock=()=>{
    $('clock').textContent=new Date().toLocaleString('ru',{day:'numeric',month:'long'})+'  ·  '+new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})
    if(start&&!$('call').hidden)$('elapsed').textContent=duration(start)
    if(recordStart)$('rec').lastChild.textContent=duration(recordStart)
  }
  clock();setInterval(clock,1000)
  try{$('name').value=localStorage.getItem('displayName')||''}catch{}
  $('name').oninput=()=>{
    $('avatar').replaceChildren(initials($('name').value)||icon('user'))
    $('error').hidden=true
  }
  $('name').oninput()
  $('link').oninput=()=>{
    $('error').hidden=true
    const hasLink=!!$('link').value.trim()
    $('join').classList.toggle('ready',hasLink)
    $('create').classList.toggle('secondary',hasLink)
  }
  $('name').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$($('link').value.trim()?'join':'create').click()}
  $('link').onkeydown=e=>{if(e.key==='Enter')$('join').click()}
  button('paste',async()=>{
    const s=(await navigator.clipboard.readText()).trim()
    if(!s.startsWith('mdcall://m/')&&!s.startsWith('mdcall://join/')&&!/^[0-9a-z]{28}$/i.test(s.replace(/[\s-]/g,'')))throw Error('Скопируйте ссылку или ID встречи')
    $('link').value=s;$('link').oninput();$('link').focus()
  })
  $('options').onclick=$('mode').onclick=()=>$('settings').showModal()
  $('internet').onchange=networkLabel
  $('security').onclick=()=>$('secure').showModal()
  for(const b of document.querySelectorAll('.close'))b.onclick=()=>b.closest('dialog').close()
  for(const [id,key] of [['mic','preMic'],['cam','preCam']])button(key,async()=>{
    if(captures.has(id))return release(id)
    pending++
    try{await startPreview(id)}finally{pending--}
  })
  const inputs=[['mic','audioInput','audioinput'],['cam','videoInput','videoinput']]
  button('hardware',async()=>{
    const all=await navigator.mediaDevices.enumerateDevices()
    if(transition||$('lobby').hidden)return
    for(const [id,key,kind] of inputs){
      $(key).replaceChildren(new Option('Системное устройство',''))
      for(const d of all)if(d.kind===kind&&d.deviceId&&d.deviceId!=='default'&&d.label)
        $(key).add(new Option(d.label,d.deviceId))
      $(key).value=devices[id]
    }
    $('deviceDialog').showModal()
  })
  button('apply',async()=>{
    $('deviceDialog').close()
    pending++
    try{
      for(const [id,key] of inputs){
        const next=$(key).value
        if(next!==devices[id]&&captures.has(id))await startPreview(id,next)
        devices[id]=next
      }
    }finally{pending--}
  })
  $('people').onclick=()=>panel($('panel').hidden)
  $('hidePanel').onclick=()=>panel(false)
  $('search').oninput=()=>{
    const query=$('search').value.toLowerCase().trim()
    for(const el of $('roster').children)el.hidden=!el.dataset.name.includes(query)
    $('noMatch').hidden=!query||!!$('roster').querySelector('.person:not([hidden])')
  }
  document.addEventListener('keydown',e=>{
    if($('call').hidden||document.querySelector('dialog[open]')||e.repeat)return
    if(e.key==='Escape'&&!$('panel').hidden)panel(false)
    if((e.metaKey||e.ctrlKey)&&e.shiftKey&&['KeyM','KeyV'].includes(e.code)){
      e.preventDefault();$(e.code==='KeyM'?'mic':'cam').click()
    }
  })
}
