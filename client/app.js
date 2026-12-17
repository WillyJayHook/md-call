import {updateUI} from './update-ui.js'
import {profile,calendar} from './planner.js'
import {chat} from './chat.js'
import {speech} from './speech.js'
import {icon,toggle,networkLabel,acquire,previewTracks,busy,explain,recording,begin,panel,setup} from './ui.js'
import {Room, RoomEvent as E, Track, ExternalE2EEKeyProvider, isE2EESupported} from 'livekit-client'
import {newMeeting,resolveId,inviteId,readInvite,routedInvite,discoveryKey} from './invite.mjs'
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
profile()
const conversation=chat(notice,refresh)
const recordingReady=speech()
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
  $('recorders').textContent=recording.length?'● Ведут запись · '+recording.join(', '):''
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
        tiles.set(t,{audio:t.mediaStreamTrack,el,t,pub});continue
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
let backupEnabled=false,moving=false,team,capacity=0
const settings=desktop.options().then(({backup,addresses,capacity:score,online,windows,lanInstalled})=>{
  if(windows){
    const value=localStorage.getItem('windowsStandby')
    $('eligible').checked=value===null?!!lanInstalled:value==='true'
    $('eligible').onchange=()=>localStorage.setItem('windowsStandby',String($('eligible').checked))
    $('hostHint').textContent=lanInstalled
      ?'Установщик добавил правила для частной локальной сети. В других сетях Windows может запросить доступ.'
      :'При включении или создании встречи Windows может запросить доступ для МД Связи и LiveKit. Для участия в звонках эту опцию можно оставить выключенной.'
  }
  $('internetOption').hidden=!online
  $('internet').checked=online
  networkLabel()
  capacity=score
  backupEnabled=backup
  for(const ip of addresses)$('address').add(new Option('Этот компьютер · '+ip,ip))
  if(backup)$('address').add(new Option('Резервный сервер','backup'))
  if(!addresses.length&&!backup)$('address').add(new Option('Нет локальной сети',''))
  $('create').disabled=!$('address').value
  if(!addresses.length&&!backup){$('error').textContent='Нет доступной сети. Проверьте подключение и перезапустите приложение.';$('error').hidden=false}
}).catch(()=>notice('Не удалось получить сетевые адреса'))

function displayNext(names,owner){
  $('next').textContent=names.length?'Следующий хост · '+names.join(' → '):'Подбираем следующего хоста…'
  $('next').title=$('next').textContent
  $('transfer').hidden=!owner||!names.length
}
let currentRoute,joining=false
async function recover(planned=false,exit=false,unreachable=false){
  if(moving||!room||!invite)return
  moving=true
  const old=team,link=invite,r=room
  const options=old.order
  const mine=old.mine
  try{
    const info=await readInvite(link)
    await desktop.network(await discoveryKey(info),$('internet').checked)
    if(planned)await old.announce()
    $('status').textContent='Смена хоста…'
    if(!planned&&!unreachable&&!old.owner&&await desktop.probe(currentRoute,info.room)==='active'){
      options.unshift({route:currentRoute})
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
async function connect(value,create=false,destination=null,byId=false){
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
  const startHost=create&&ip!=='backup'
  let target=destination??(startHost?'host':byId?'find':info.route)
  let r,w
  $('join').disabled=$('create').disabled=true
  if(!previous)$('status').textContent='Подключение…'
  try{
    const lookup=await discoveryKey(info)
    if(!previous)await desktop.network(lookup,$('internet').checked&&target!=='backup',!create&&!$('eligible').checked)
    if(!previous&&!create&&target!=='backup')$('status').textContent='Ищем хост встречи…'
    if(!previous&&!create&&target!=='backup'&&(byId||await desktop.probe(target,info.room)!=='active')){
      $('status').textContent='Ищем текущий хост…'
      target=await desktop.discover(ip,lookup,info.room)
      if(!target)throw Error('Не удалось найти хост')
    }
    const {token,ws,route,owner,tunnel,iceServers}=await desktop.join(info.room,name,target,ip,!!previous)
    const local=route!=='backup'
    const status=(local?(owner?'Вы хост':tunnel?'Хост участника · HyperDHT':'Хост участника'):'Резерв')+' · E2EE'
    const keyProvider=new ExternalE2EEKeyProvider()
    w=new Worker('../dist/worker.js')
    const options={adaptiveStream:true,dynacast:true,encryption:{keyProvider,worker:w}}
    if(local)options.reconnectPolicy={
      nextRetryDelayInMs:({retryCount})=>[300,1000,2500,4000][retryCount]??null
    }
    r=new Room(options)
    await keyProvider.setKey(info.key)
    await r.setE2EEEnabled(true)
    await r.connect(ws,token,local?{rtcConfig:{iceServers},maxRetries:0,peerConnectionTimeout:18000,websocketTimeout:tunnel?14000:5000}:{})
    for(let i=0;i<50&&!r.isE2EEEnabled;i++)await pause(50)
    if(!r.isE2EEEnabled)throw Error('Нет E2EE')
    if(stopRecording)await r.localParticipant.setAttributes({recording:'1'})
    const failed=await republish(r)
    if(r.state!=='connected')throw Error('Соединение потеряно')
    if(!stopRecording&&r.localParticipant.attributes.recording==='1')
      await r.localParticipant.setAttributes({recording:'0'})
    await desktop.commit(ip,lookup)
    team?.close();team=null
    room=r;worker=w;currentRoute=route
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
      if(room!==r||moving||checking)return
      $('status').textContent='Восстанавливаем соединение…'
      if(!tunnel||!team?.order.length)return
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
    r.on(E.Reconnected,()=>{if(room===r){$('status').textContent=status;refresh()}})
    r.on(E.EncryptionError,()=>{if(room===r)notice('Ошибка шифрования. Сверьте код встречи.')})
    if(local&&!owner)r.on(E.ParticipantAttributesChanged,(changed,p)=>{
      if(room===r&&p.identity==='host'&&changed.migration==='backup'){
        if(backupEnabled)migrate()
        else notice('Организатор переходит на резерв. Настройте MD_API и MD_WS.')
      }
    })
    r.on(E.Disconnected,()=>{
      if(room!==r||moving)return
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
    $('status').textContent=status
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
    if(room===r&&r)throw e
    await disconnect(r,w)
    if(previous)await desktop.rollback()
    else{
      await desktop.release()
      $('status').textContent='Локальный клиент'
    }
    if(startHost&&backupEnabled){
      notice('Не удалось запустить хост. Подключаем резерв.')
      joining=false
      return await connect(value)
    }
    if(startHost)throw Error('Не удалось запустить хост. Проверьте сборку LiveKit и доступность портов.')
    throw Error(target==='backup'?'Резерв недоступен. Проверьте MD_API и MD_WS.':'Хост недоступен. Проверьте режим интернета у обоих участников или попросите хоста перейти на резерв.')
  }finally{joining=false;$('join').disabled=false;$('create').disabled=!ip}
}
async function leave(reason){
  team?.close();team=null
  const r=room;room=null;invite=null;currentRoute=null;privateId=null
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
const updating=updateUI(()=>entering||joining||!!room||moving||!!stopRecording,notice)
async function enter(create,event){
  if(entering||joining||room||updating())return
  if(create&&!event&&$('link').value.trim()&&!confirm('Вы вставили приглашение. Создать отдельную встречу?'))return
  entering=true
  busy(true)
  try{
    const value=$('link').value.trim()
    if(event)await connect((await resolveId(event.id)).link,create,null,!create)
    else if(create)await connect((await newMeeting()).link,true)
    else if(value.startsWith('mdcall://'))await connect(value)
    else await connect((await resolveId(value)).link,false,null,true)
  }
  finally{entering=false;busy(false)}
}
button('create',()=>enter(true))
button('join',()=>enter(false))
button('copy',async()=>{await navigator.clipboard.writeText(invite);notice('Ссылка с ключом скопирована')})
button('leave',async()=>{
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
    await recordingReady().catch(()=>{})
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
