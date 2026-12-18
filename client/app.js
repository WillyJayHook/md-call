import {diagnostics,trace,traceMedia} from './diagnostics.js'
import {nextPath,tcpCandidate} from './transport.mjs'
import {updateUI} from './update-ui.js'
import {profile,calendar} from './planner.js'
import {chat} from './chat.js'
import {speech} from './speech.js'
import {icon,toggle,networkLabel,acquire,previewTracks,busy,explain,recording,begin,panel,setup} from './ui.js'
import {Room, RoomEvent as E, Track, ExternalE2EEKeyProvider, isE2EESupported} from 'livekit-client'
import {phone} from './phone.js'
import {workspace} from './workspace.js'
import {newMeeting,shortLink,resolveId,inviteId,readInvite,routedInvite,discoveryKey} from './invite.mjs'
import {election,pause,controlKey} from './election.mjs'
import {record} from './record.js'
import {hasSource,addSource,removeSource,closeSources,republish,detachCopies,recordedSources} from './capture.js'
const $=id=>document.getElementById(id)
let room,invite,stopRecording,noticeTimer,worker
const tiles=new Map()
function notice(text){
  $('notice').textContent=text;$('notice').hidden=false
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,6000)
}
function button(id,action){
  $(id).onclick=async()=>{
    $(id).disabled=true
    try{await action()}catch(e){
      if($('lobby').hidden)notice(explain(e))
      else{
        $('error').textContent=explain(e);$('error').hidden=false
        if(['join','create'].includes(id))$(!$('name').value.trim()?'name':id==='join'?'link':'name').focus()
      }
    }
    finally{$(id).disabled=false}
  }
}
setup(button)
diagnostics()
profile()
const conversation=chat(notice,refresh)
const transcription=speech({meeting:()=>room,sources:()=>recordedSources(tiles),notice})
let privateId
calendar(event=>enter(event.own,event).catch(e=>{
  $('error').textContent=explain(e);$('error').hidden=false
}))
button('meetingId',async()=>{
  if(privateId){
    await navigator.clipboard.writeText(privateId)
    notice('ID скопирован. Передавайте его только участникам.')
  }
})
function fit(){
  const children=$('grid').children
  const n=children.length
  if(!n)return
  const wide=$('grid').clientWidth,h=$('grid').clientHeight
  const screens=$('grid').querySelectorAll('.screen').length
  let best=0,cols=1
  for(let i=1;i<=Math.max(1,Math.min(n,Math.floor(wide/180)));i++){
    const rows=Math.ceil((n+screens)/i)
    const size=Math.min((wide+10)/i-10,((h+10)/rows-10)*1.6)
    if(size>best){best=size;cols=i}
  }
  if(n>12)cols=Math.max(1,Math.floor(wide/200))
  if(screens===1&&n===2)cols=1
  $('grid').style.setProperty('--cols',cols)
}
new ResizeObserver(fit).observe($('grid'))
function speaking(){
  for(const item of tiles.values())if(item.person)
    item.el.classList.toggle('speaking',item.person.isSpeaking)
}
function refresh(){
  if(!room)return
  const people=[room.localParticipant,...room.remoteParticipants.values()]
  $('count').textContent=String(people.length)
  conversation.recipients()
  $('people').title='Участники и управление встречей'
  $('people').setAttribute('aria-label','Участники · '+people.length)
  $('grid').classList.toggle('solo',people.length===1)
  $('roster').replaceChildren()
  $('share').classList.toggle('active',!!$('sources').childElementCount)
  const recording=people.filter(p=>p.attributes.recording==='1').map(p=>p.name)
  const captions=people.filter(p=>p.attributes.transcribing==='1').map(p=>p.name||'Гость')
  $('recorders').textContent=[recording.length?'● Ведут запись · '+recording.join(', '):'',
    captions.length?'Расшифровка · '+captions.join(', '):''].filter(Boolean).join('   /   ')
  for(const id of ['mic','cam'])toggle(id,hasSource(id))
  const visible=new Set()
  for(const p of people){
    const name=p.name||'Гость',title=name+(p.isLocal?' · Вы':'')
    const row=document.createElement('div'),text=document.createElement('span')
    row.className='person';row.dataset.name=name.toLowerCase()
    text.textContent=title+(p.identity==='host'?' · Хост':'');text.title=text.textContent
    const mic=p.isLocal?hasSource('mic'):p.isMicrophoneEnabled
    row.classList.toggle('quiet',!mic)
    row.append(conversation.face(p),text,icon(mic?'mic':'micOff'));$('roster').append(row)
    const tag=el=>{
      const label=document.createElement('div'),span=document.createElement('span')
      label.className='tag'
      span.textContent=title
      label.append(icon(mic?'mic':'micOff'),span);el.append(label)
      return label
    }
    let camera=false
    for(const pub of p.trackPublications.values()){
      const t=pub.track
      if(!t||(!p.isLocal&&!pub.isEncrypted))continue
      const screen=pub.source===Track.Source.ScreenShare
      const audio=t.kind===Track.Kind.Audio
      if(!audio&&!screen&&!pub.isMuted)camera=true
      if(!audio&&pub.isMuted)continue
      visible.add(t)
      if(tiles.has(t))continue
      const label=(p.name||'Гость')+(p.isLocal?' · Вы':'')+(screen?' · Экран':'')
      if(audio){
        const el=p.isLocal?null:t.attach()
        if(el)document.body.append(el)
        tiles.set(t,{audio:t.mediaStreamTrack,el,t,pub,label});continue
      }
      const el=document.createElement('article')
      const video=t.attach();video.muted=true;video.autoplay=true
      el.append(video)
      const caption=tag(el)
      if(screen)caption.replaceChildren(icon('screen'),document.createTextNode(label))
      const expand=document.createElement('div')
      expand.className='expand';expand.append(icon('expand'));el.append(expand)
      el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-label','На весь экран · '+label)
      el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click()}}
      el.classList.toggle('self',p.isLocal)
      el.onclick=()=>document.fullscreenElement?document.exitFullscreen():el.requestFullscreen()
      if(screen){el.className='screen';$('grid').prepend(el)}else $('grid').append(el)
      tiles.set(t,{video,el,t,pub,label,person:screen?null:p,caption})
    }
    if(!camera){
      visible.add(p)
      if(!tiles.has(p)){
        const el=document.createElement('article')
        el.append(conversation.face(p))
        if(p.isLocal){
          const empty=document.createElement('div')
          empty.className='empty'
          const inviteButton=document.createElement('button')
          inviteButton.append(icon('link'),'Скопировать ссылку')
          inviteButton.onclick=()=>$('copy').click()
          empty.append('Вы пока одни во встрече',inviteButton)
          el.append(empty)
        }
        const caption=tag(el)
        $('grid').append(el);tiles.set(p,{el,person:p,caption})
      }
    }
    if(tiles.has(p))tiles.get(p).el.querySelector('.avatar').replaceWith(conversation.face(p))
    for(const tile of tiles.values())if(tile.person===p){
      tile.caption.classList.toggle('quiet',!mic)
      tile.caption.firstElementChild.replaceWith(icon(mic?'mic':'micOff'))
    }
  }
  $('search').oninput()
  for(const [id,item]of tiles)if(!visible.has(id)){
    item.t?.detach();item.el?.remove();tiles.delete(id)
  }
  speaking();fit()
}
const useCommunity=()=>$('internet').checked&&$('community').checked
$('community').checked=localStorage.getItem('useCommunity')!=='off'
$('community').onchange=()=>localStorage.setItem('useCommunity',$('community').checked?'on':'off')
let nodeRevision=0
async function showNode(enabled){
  const revision=++nodeRevision
  try{
    const state=await desktop.volunteer(enabled)
    if(revision!==nodeRevision)return
    const text=!state?'Помощь другим встречам выключена':!state.online?'Подключаем узел…':
      'Узел сети · Каналы '+state.channels+' · Передано '+(state.total/1048576).toFixed(1)+' МБ'
    $('nodeState').textContent=$('nodeText').textContent=text
    $('nodeBar').hidden=!state
    $('volunteer').checked=!!state
  }catch{if(revision===nodeRevision)notice('Не удалось получить состояние узла')}
}
$('volunteer').onchange=()=>showNode($('volunteer').checked&&$('internet').checked)
$('stopNode').onclick=()=>showNode(false)
function toggleCommunity(){
  $('communitySettings').hidden=!$('internet').checked
  if(!$('internet').checked&&$('volunteer').checked)showNode(false)
}
$('internet').addEventListener('change',toggleCommunity)
setInterval(()=>{if($('volunteer').checked)showNode()},2500)
let signature,changedAt=0,awaitingNetwork=false,polling=false
let backupEnabled=false,moving=false,team,capacity=0
const settings=desktop.options().then(({backup,addresses,capacity:score,online,windows,lanInstalled,signature:initial})=>{
  signature=initial
  if(windows){
    const value=localStorage.getItem('windowsStandby')
    $('eligible').checked=value===null?!!lanInstalled:value==='true'
    $('eligible').onchange=()=>localStorage.setItem('windowsStandby',String($('eligible').checked))
    $('hostHint').textContent=lanInstalled
      ?'Установщик добавил правила для частной локальной сети. В других сетях Windows может запросить доступ.'
      :'При включении или создании встречи Windows может запросить доступ для МД Связи и LiveKit. Для участия в звонках эту опцию можно оставить выключенной.'
  }
  $('internetOption').hidden=!online
  $('internet').checked=online&&localStorage.getItem('internetSearch')!=='off'
  $('internet').addEventListener('change',()=>localStorage.setItem('internetSearch',$('internet').checked?'on':'off'))
  networkLabel()
  toggleCommunity()
  capacity=score
  backupEnabled=backup
  for(const ip of addresses)$('address').add(new Option('Этот компьютер · '+ip,ip))
  if(backup)$('address').add(new Option('Резервный сервер','backup'))
  if(!addresses.length&&!backup)$('address').add(new Option('Нет локальной сети',''))
  $('create').disabled=!$('address').value
  if(!addresses.length&&!backup){$('error').textContent='Нет доступной сети. Проверьте подключение и перезапустите приложение.';$('error').hidden=false}
}).catch(()=>notice('Не удалось получить сетевые адреса'))

const directCalls=phone({
  occupied:()=>entering||joining||!!room||moving||updating()||!!stopRecording,
  enter,leave,connected:()=>!!room
})
workspace(settings,event=>enter(true,event),notice,directCalls.dial)

function displayNext(names,owner){
  $('next').textContent=names.length?'Следующий хост · '+names.join(' → '):'Подбираем следующего хоста…'
  $('next').title=$('next').textContent
  $('transfer').hidden=!owner||!names.length
}
let currentRoute,viaCommunity=false,joining=false
async function checkNetwork(force=false){
  if(polling||!signature)return
  polling=true
  try{
    const state=await desktop.options()
    if(!force&&state.signature===signature)return
    trace('network','changed')
    trace('online',navigator.onLine?'enabled':'disabled')
    signature=state.signature
    const selected=$('address').value
    $('address').replaceChildren()
    for(const ip of state.addresses)$('address').add(new Option('Этот компьютер · '+ip,ip))
    if(backupEnabled)$('address').add(new Option('Резервный сервер','backup'))
    if(!state.addresses.length&&!backupEnabled)$('address').add(new Option('Нет локальной сети',''))
    if(state.addresses.includes(selected)||selected==='backup'&&backupEnabled)$('address').value=selected
    $('create').disabled=joining||!$('address').value
    if(!room||!team)return
    changedAt=Date.now()
    const active=room,epoch=changedAt
    if(!state.addresses.length||!navigator.onLine){
      $('status').textContent='Ждём сеть…'
      return
    }
    const key=await discoveryKey(await readInvite(invite))
    const ip=state.addresses.includes(selected)?selected:state.addresses[0]
    await desktop.refreshNetwork(ip,key)
    if(room!==active||moving||epoch!==changedAt)return
    if(team.owner){
      $('status').textContent='Вы хост · E2EE'
      return
    }
    await pause(1200)
    if(room!==active||moving||epoch!==changedAt)return
    if(active.state!=='connected'||force){recover();return}
    // Keep an intact call up while ICE renegotiates. Do not duplicate a
    // participant or republish captures for every virtual interface event.
    try{await active.engine?.pcManager?.triggerIceRestart()}catch{}
    await pause(4000)
    if(room!==active||moving||epoch!==changedAt)return
    const manager=active.engine?.pcManager
    if(active.state!=='connected'||[manager?.publisher,manager?.subscriber].some(
      pc=>pc?.isICEConnected===false&&['failed','disconnected'].includes(pc?._pc?.iceConnectionState)))
      recover()
    else $('status').textContent=currentStatus
  }finally{polling=false}
}
let currentStatus=''
const networkEvent=()=>{changedAt=Date.now();signature='changed';checkNetwork(true).catch(()=>{})}
window.addEventListener('online',networkEvent)
window.addEventListener('offline',networkEvent)
setInterval(()=>{if(room||!document.hidden)checkNetwork().catch(()=>{})},2000)
async function recover(planned=false,exit=false,unreachable=false){
  if(moving||!room||!invite)return
  moving=true
  const old=team,link=invite,r=room
  const options=old.order
  const mine=old.mine
  try{
    const info=await readInvite(link)
    await desktop.network(await discoveryKey(info),$('internet').checked,false,useCommunity())
    if(planned)await old.announce()
    $('status').textContent='Смена хоста…'
    if(!planned&&!old.owner){
      const localChange=Date.now()-changedAt<45000||!navigator.onLine
      const waitForHost=localChange||!options.length
      const deadline=Date.now()+(waitForHost?90000:0)
      awaitingNetwork=waitForHost
      try{
        do{
          if(room!==r||!invite)return
          if(navigator.onLine&&$('address').value){
            $('status').textContent='Восстанавливаем соединение…'
            try{
              if(!unreachable&&await desktop.probe(currentRoute,info.room)==='active'){
                if(room!==r)return
                await connect(link,false,currentRoute)
                return
              }
              if(waitForHost||!unreachable||viaCommunity){
                const found=await desktop.discover($('address').value,await discoveryKey(info),info.room,true)
                if(room!==r)return
                if(typeof found==='string'){
                  await connect(link,false,found)
                  return
                }
              }
            }catch{}
          }else $('status').textContent='Ждём сеть…'
          if(!waitForHost||Date.now()>=deadline)break
          await pause(2000)
          if(r.state==='connected'&&room===r){$('status').textContent=currentStatus;return}
        }while(room===r)
      }finally{awaitingNetwork=false}
      if(room!==r)return
      // An isolated guest must not turn a local outage into a second room.
      if(localChange&&mine&&options.some(c=>c.route===mine))options.splice(options.findIndex(c=>c.route===mine),1)
    }
    for(const {route} of options){
      if(route!==mine){
        let state
        const until=Date.now()+35000
        do{
          state=await desktop.probe(route,info.room)
          if(state!=='ready')break
          await pause(250)
        }while(Date.now()<until)
        if(state!=='active')continue
      }
      if(exit)break
      try{
        await connect(link,false,route)
        return
      }catch{ /* Try the next confirmed host while retaining the captures. */ }
    }
    if(exit){await leave();return}
    if(backupEnabled){
      try{await connect(link,false,'backup');return}catch{}
    }
    if(r.state==='connected'){
      old.resume()
      $('status').textContent='Текущий хост · E2EE'
      notice('Перенос не удался. Текущее соединение сохранено.')
    }else await leave('Нет доступных хостов. Запись завершена.')
  }catch(e){notice(e.message)}
  finally{moving=false}
}
button('transfer',async()=>{
  if(!team?.owner||!team.order.length)return
  if(confirm('Передать роль следующему хосту и остаться во встрече?'))await recover(true)
})
async function migrate(){
  if(moving||!room||!invite)return
  moving=true
  try{
    $('status').textContent='Подключение к резерву…'
    await connect(invite,false,'backup')
  }catch(e){
    $('status').textContent='Текущий хост · E2EE'
    notice(e.message)
    if(room?.state==='disconnected')await leave()
  }finally{moving=false}
}
button('move',async()=>{
  if(moving||!confirm('Перевести встречу на резерв? У всех участников должен быть настроен резерв.'))return
  await desktop.checkBackup((await readInvite(invite)).room,$('name').value.trim())
  await room.localParticipant.setAttributes({migration:'backup'})
  await pause(900)
  await migrate()
})
async function disconnect(r,w){
  if(!r)return
  r.removeAllListeners(E.Disconnected)
  detachCopies(r)
  try{await r.disconnect()}catch{}finally{w?.terminate()}
}
async function watchPublication(r){
  let warned=false
  while(room===r){
    const ready=await desktop.published()
    if(room!==r||ready===null)return
    if(ready){
      notice('Встреча опубликована в поиске. Можно отправить ссылку или ID.')
      return
    }
    await pause(warned?5000:10000)
    if(room!==r)return
    if(!warned&&await desktop.published()===false&&room===r){
      warned=true
      notice('Встреча пока не появилась в интернет-поиске. Проверьте сеть и VPN. Повторяем попытки.')
    }
  }
}
async function connect(value,create=false,destination=null,byId=false,mode='auto',retried=false){
  const name=$('name').value.trim()
  if(!name)throw Error('Введите имя')
  await settings
  const info=await readInvite(value)
  const id=await inviteId(value)
  if(!isE2EESupported())throw Error('Сквозное шифрование недоступно')
  if(joining)throw Error('Подключение уже выполняется')
  joining=true
  const previous=room,oldWorker=worker
  const ip=$('address').value
  trace(previous?'restore':create?'host':'guest','start')
  trace('online',navigator.onLine?'enabled':'disabled')
  trace('standby',$('eligible').checked?'enabled':'disabled')
  const adapters=Array.from($('address').options).filter(o=>o.value&&o.value!=='backup').length
  trace('adapters',adapters>1?'several':adapters?'one':'none')
  let phase='network'
  const startHost=create&&ip!=='backup'
  let target=destination??(startHost?'host':byId?'find':info.route)
  const canRefresh=!retried&&mode==='auto'&&!previous&&!create&&target!=='backup'&&$('internet').checked
  let r,w,retry=null,tcpTimer,refreshRoute=false
  let failure='Не удалось запустить сетевой модуль. Перезапустите приложение.'
  $('join').disabled=$('create').disabled=true
  if(!previous)$('status').textContent='Подключение…'
  try{
    const lookup=await discoveryKey(info)
    if(!previous)await desktop.network(lookup,$('internet').checked&&target!=='backup',!create&&!$('eligible').checked,useCommunity())
    phase='dht'
    failure='Ошибка поиска встречи. Проверьте сеть и повторите вход.'
    if(!previous&&!create&&target!=='backup')$('status').textContent='Ищем хост встречи…'
    if(mode==='auto'&&!previous&&!create&&target!=='backup'&&(retried||byId||await desktop.probe(target,info.room)!=='active')){
      $('status').textContent='Ищем текущий хост…'
      target=await desktop.discover(ip,lookup,info.room)
      if(target?.failure){
        refreshRoute=canRefresh&&target.failure==='peer'
        failure={
          offline:'Нет ответа от сети поиска. Проверьте, разрешён ли UDP в вашей сети и VPN.',
          empty:'Встреча не найдена. Попросите хоста включить «Через интернет» до создания встречи и прислать актуальную ссылку.',
          peer:useCommunity()?'Встреча видна в сети поиска, но хост не отвечает и доступного посредника нет. Попробуйте другую локацию VPN или попросите третьего пользователя включить «Помогать другим встречам».':'Встреча видна в сети поиска, но хост не отвечает. Включите «Сеть клиентов» или смените локацию VPN.',
          lan:'В локальной сети встреча не найдена. Для разных сетей включите «Через интернет» у обоих участников.'
        }[target.failure]||failure
        throw Error(failure)
      }
    }
    refreshRoute=canRefresh&&target!=='backup'
    failure='Хост ответил при поиске, но защищённый канал для входа открыть не удалось. Проверьте подключение обоих участников и попробуйте другую локацию VPN.'
    const fallback=$('internet').checked&&!create&&target!=='backup'
    phase='join'
    const {token,ws,route,owner,tunnel,iceServers,mediaPort,relayed,community}=await desktop.join(info.room,name,target,ip,!!previous,mode)
    refreshRoute=false
    retry=null
    trace('join',owner?'host':route==='backup'?'backup':community?'community':relayed?'participant':tunnel?'direct':'lan')
    phase='encryption'
    const local=route!=='backup'
    const status=(local?(owner?'Вы хост':community?'Через сеть клиентов':relayed?'Через участника':tunnel?'Хост участника · HyperDHT':'Хост участника'):'Резерв')+' · E2EE'
    failure='Не удалось включить сквозное шифрование. Проверьте версии приложения.'
    const keyProvider=new ExternalE2EEKeyProvider()
    w=new Worker('../dist/worker.js')
    const options={adaptiveStream:true,dynacast:true,encryption:{keyProvider,worker:w}}
    if(local)options.reconnectPolicy={
      nextRetryDelayInMs:({retryCount})=>[300,1000,2500,4000][retryCount]??null
    }
    r=new Room(options)
    await keyProvider.setKey(info.key)
    await r.setE2EEEnabled(true)
    phase='livekit'
    trace('livekit','start')
    failure='Хост ответил, но нет связи с LiveKit. Попробуйте повторить вход из другой сети.'
    if(fallback&&!owner)retry=nextPath(mode,relayed,useCommunity(),tunnel,community)
    r.once(E.SignalConnected,()=>{
      trace('signal','ok')
      phase='media'
      if(mediaPort){
        tcpTimer=setTimeout(()=>tcpCandidate(r,mediaPort),relayed?0:3500)
      }
      failure='Хост ответил, но медиасоединение не установлено. Проверьте UDP и VPN или попробуйте другую сеть.'+
        (backupEnabled?' Попросите хоста перейти на резерв.':'')
    })
    const rtcConfig={iceServers}
    await r.connect(ws,token,local?{rtcConfig,maxRetries:0,peerConnectionTimeout:18000,websocketTimeout:tunnel?14000:5000}:{})
    clearTimeout(tcpTimer)
    retry=null
    trace('media','ok')
    phase='encryption'
    failure='Не удалось подтвердить сквозное шифрование.'
    for(let i=0;i<50&&!r.isE2EEEnabled;i++)await pause(50)
    if(!r.isE2EEEnabled)throw Error('Нет E2EE')
    trace('encryption','ok')
    phase='room'
    failure='Соединение прервалось при входе во встречу. Попробуйте ещё раз.'
    if(stopRecording)await r.localParticipant.setAttributes({recording:'1'})
    const failed=await republish(r)
    if(r.state!=='connected')throw Error('Соединение потеряно')
    if(!stopRecording&&r.localParticipant.attributes.recording==='1')
      await r.localParticipant.setAttributes({recording:'0'})
    if(previous&&room!==previous)throw Error('Встреча завершена')
    await desktop.commit(ip,lookup,$('eligible').checked)
    team?.close();team=null
    trace('room','connected')
    setTimeout(()=>{if(room===r)traceMedia(r)},2000)
    room=r;worker=w;currentRoute=route;viaCommunity=!!community
    transcription.bind(r)
    if(transcription.active())r.localParticipant.setAttributes({transcribing:'1'}).catch(()=>transcription.stopLive())
    if(!previous)invite=create||byId?routedInvite(value,route):value.trim()
    privateId=id
    $('meetingId').hidden=!id
    $('insideId').hidden=!id
    $('insideId').textContent=id?'ID · '+id:''
    $('meetingId').title=id?'Скопировать ID · '+id:''
    conversation.bind(r,E,info,route)
    $('move').hidden=!(owner&&backupEnabled)
    for(const event of [E.ParticipantConnected,E.ParticipantDisconnected,E.TrackSubscribed,E.TrackUnsubscribed,E.TrackUnpublished,
      E.TrackMuted,E.TrackUnmuted,E.LocalTrackPublished,E.LocalTrackUnpublished,E.ParticipantAttributesChanged])
      // LiveKit emits TrackUnsubscribed before clearing publication.track.
      r.on(event,()=>queueMicrotask(()=>{if(room===r)refresh()}))
    r.on(E.ActiveSpeakersChanged,()=>{if(room===r)speaking()})
    let checking=false
    const reconnecting=async()=>{
      trace('room','reconnecting')
      if(room!==r||moving||checking)return
      $('status').textContent='Восстанавливаем соединение…'
      if(community){
        checking=true
        try{
          await pause(1500)
          if(room===r&&!moving&&r.state!=='connected')await recover()
        }finally{checking=false}
        return
      }
      if(!tunnel||!team?.order.length||Date.now()-changedAt<45000)return
      // Do not wait for several stalled signaling reconnects to complete
      // when a successor is ready. Give the primary time to recover first.
      checking=true
      try{
        await pause(2500)
        if(room!==r||moving||r.state==='connected')return
        const state=await desktop.probe(route,info.room)
        if(!state&&room===r&&!moving&&r.state!=='connected'&&team?.order.length)
          await recover(false,false,true)
      }finally{checking=false}
    }
    r.on(E.Reconnecting,reconnecting)
    r.on(E.SignalReconnecting,reconnecting)
    r.on(E.Reconnected,()=>{if(room===r){trace('room','reconnected');traceMedia(r);$('status').textContent=status;refresh()}})
    r.on(E.EncryptionError,()=>{if(room===r)notice('Ошибка шифрования. Сверьте код встречи.')})
    if(local&&!owner)r.on(E.ParticipantAttributesChanged,(changed,p)=>{
      if(room===r&&p.identity==='host'&&changed.migration==='backup'){
        if(backupEnabled)migrate()
        else notice('Организатор переходит на резерв. Настройте MD_API и MD_WS.')
      }
    })
    r.on(E.Disconnected,()=>{
      if(room!==r||moving)return
      trace('room','lost')
      if(local&&team)recover()
      else leave('Соединение завершено')
    })
    $('link').value='';$('link').oninput()
    $('succession').hidden=!local
    displayNext([],owner)
    if(local)team=election(r,E,{owner,key:controlKey(info.key,info.room,route),roomId:info.room,ip,
      capacity:$('eligible').checked&&ip!=='backup'?capacity:0,
      display:displayNext,onMove:()=>{if(room===r)recover(true)}})
    $('code').textContent=info.code
    $('lobby').hidden=true;$('call').hidden=false
    currentStatus=status
    $('status').textContent=status
    if(owner&&$('internet').checked)watchPublication(r).catch(()=>{})
    if(!previous){
      begin()
      for(const [id,track] of previewTracks()){
        try{await addSource(r,id,track,id==='mic'?'Микрофон':'Камера',refresh)}
        catch{notice('Не удалось включить '+(id==='mic'?'микрофон':'камеру'))}
      }
    }
    refresh()
    await disconnect(previous,oldWorker)
    if(failed.length)notice('Не удалось восстановить: '+failed.join(', '))
  }catch(e){
    trace(phase,'failed')
    if(r)traceMedia(r)
    if(room===r&&r)throw e
    clearTimeout(tcpTimer)
    await disconnect(r,w)
    if(previous)await desktop.rollback()
    else{
      await desktop.release()
      $('status').textContent='Локальный клиент'
    }
    if(refreshRoute){
      trace('retry','fresh')
      // release() closed the old guest socket. Rediscover with a fresh NAT
      // mapping once, retaining the original invitation and identity.
      notice('Связь с хостом прервалась. Повторяем поиск…')
      await pause(900)
      joining=false
      return await connect(value,false,null,byId,'auto',true)
    }
    if(retry){
      trace('retry',retry)
      joining=false
      notice(retry==='direct'?'Пробуем интернет напрямую…':retry==='peer'?'Ищем путь через участника…':'Ищем свободный узел сети…')
      return await connect(value,false,target,byId,retry)
    }
    if(mode==='community'||mode==='peer')throw Error('Не удалось установить медиасоединение. Проверьте доступность сети или попросите третьего пользователя включить помощь встречам.')
    if(startHost&&backupEnabled){
      notice('Не удалось запустить хост. Подключаем резерв.')
      joining=false
      return await connect(value)
    }
    if(startHost)throw Error('Не удалось запустить хост. Проверьте сборку LiveKit и доступность портов.')
    throw Error(target==='backup'?'Резерв недоступен. Проверьте MD_API и MD_WS.':failure)
  }finally{joining=false;$('join').disabled=false;$('create').disabled=!ip}
}
async function leave(reason){
  transcription.stopLive()
  trace('room','left')
  changedAt=0
  team?.close();team=null
  const r=room;room=null;invite=null;currentRoute=null;privateId=null
  transcription.bind(null)
  $('meetingId').title='';$('insideId').textContent='';conversation.reset()
  await stop()
  closeSources()
  $('sources').replaceChildren()
  await disconnect(r,worker)
  await desktop.release()
  for(const {el}of tiles.values())el?.remove()
  tiles.clear()
  for(const d of document.querySelectorAll('dialog[open]:not(#speech)'))d.close()
  panel(false)
  $('notice').hidden=true
  $('lobby').hidden=false;$('call').hidden=true;$('status').textContent='Локальный клиент'
  if(reason)notice(reason)
}
let entering=false
const updating=updateUI(()=>entering||joining||!!room||moving||!!stopRecording||directCalls.busy(),notice)
async function enter(create,event){
  if(entering||joining||room||updating())return
  if(create&&!event&&$('link').value.trim()&&!confirm('Вы вставили приглашение. Создать отдельную встречу?'))return
  entering=true
  try{
    busy(true)
    const value=$('link').value.trim()
    if(!create)trace('link',value.startsWith('mdcall://')?'link':'id')
    if(event)await connect((await resolveId(event.id)).link,create,null,!create)
    else if(create)await connect((await newMeeting()).link,true)
    else if(value.startsWith('mdcall://join/'))await connect(value)
    else await connect((await resolveId(value)).link,false,null,true)
  }
  finally{entering=false;busy(false)}
}
button('create',()=>enter(true))
button('join',()=>enter(false))
button('fullLink',async()=>{await navigator.clipboard.writeText(invite);$('fullLink').textContent='Полная ссылка скопирована';setTimeout(()=>$('fullLink').textContent='Скопировать полную ссылку',2500)})
button('copy',async()=>{await navigator.clipboard.writeText(privateId?shortLink(privateId):invite);notice('Ссылка с ключом скопирована')})
button('leave',async()=>{
  if(awaitingNetwork&&!joining)return leave()
  if(moving)return notice('Дождитесь переподключения')
  if(team?.owner&&room.remoteParticipants.size){
    const until=Date.now()+4500
    while(team&&!team.order.length&&Date.now()<until)await pause(200)
    if(team?.order.length)return recover(true,true)
  }
  await leave()
})
for(const id of ['mic','cam'])button(id,async()=>{
  if(hasSource(id)){removeSource(id);refresh();return}
  if(moving||!room)return notice('Дождитесь переподключения')
  const r=room
  const track=await acquire(id)
  if(moving||room!==r){track.stop();return}
  await addSource(r,id,track,id==='mic'?'Микрофон':'Камера',refresh)
  refresh()
})
button('share',async()=>{
  if(moving)return notice('Дождитесь переподключения')
  const activeRoom=room
  $('items').replaceChildren()
  for(const s of await desktop.screens()){
    const b=document.createElement('button'),img=new Image()
    img.src=s.image;b.append(img,s.name);b.disabled=hasSource(s.id)
    b.onclick=()=>{$('picker').close();share(s).catch(e=>notice(e.message))}
    $('items').append(b)
  }
  if(!room||room!==activeRoom)return
  if(!$('items').childElementCount)return notice('Нет доступных экранов. Проверьте разрешение на запись экрана.')
  $('picker').showModal()
})
async function share(s){
  const r=room
  if(!r||moving)return
  await desktop.select(s.id)
  const stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:15},audio:false})
  const [track]=stream.getVideoTracks()
  if(room!==r||moving){track.stop();return}
  const b=document.createElement('button')
  b.append(icon('stop'),'Остановить · '+s.name.slice(0,30));b.title=s.name
  b.onclick=()=>removeSource(s.id)
  $('sources').append(b)
  await addSource(r,s.id,track,'Ваш экран',()=>{b.remove();refresh()})
  refresh()
}
async function stop(){
  const finish=stopRecording;stopRecording=null
  if(finish){
    await finish()
    await transcription.recordingReady().catch(()=>{})
    if(room)notice('Запись сохранена. Откройте «Расшифровка» внизу слева.')
  }
  recording(false)
  if(room)await room.localParticipant.setAttributes({recording:'0'})
}
button('rec',async()=>{
  if(stopRecording)return stop()
  if(moving)return notice('Дождитесь переподключения')
  const p=room.localParticipant
  await p.setAttributes({recording:'1'})
  try{
    stopRecording=await record(()=>recordedSources(tiles),()=>{notice('Ошибка записи файла');stop()})
    if(!stopRecording)return stop()
    recording(true)
  }catch(e){await stop();throw e}
})
window.onbeforeunload=e=>{
  if(stopRecording){e.preventDefault();e.returnValue=false;notice('Сначала остановите запись')}
}
