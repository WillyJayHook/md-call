import {controlKey,seal,unseal} from './election.mjs'
import {portrait,renderPhoto} from './planner.js'
import {icon,panel,badge} from './ui.js'

const $=id=>document.getElementById(id)
const topic='md.chat.v1',chunk=6144,limit=10*1024*1024,budget=64*1024*1024
const encoded=data=>btoa(String.fromCharCode(...data))
const hash=async data=>encoded(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))
const sizes=n=>n<1024?n+' Б':n<1048576?Math.ceil(n/1024)+' КБ':(n/1048576).toFixed(1)+' МБ'
const validPhoto=data=>typeof data==='string'&&data.length<=8200&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(data)
export function chat(notice,refresh){
  let active,upload,used=0,unread=0
  const files=new Map(),photos=new Map(),seen=new Set()
  const choices=new Map([['👍','Согласен'],['❤️','Сердце'],['👏','Аплодисменты'],['😂','Смешно'],['🎉','Поздравляю'],['😮','Удивление'],['👋','Привет'],['👎','Не согласен']])
  const recent=new Map()
  function react(p,emoji){
    if(!choices.has(emoji)||Date.now()-(recent.get(p.identity)||0)<700)return
    recent.set(p.identity,Date.now())
    const feed=$('reactionFeed'),item=document.createElement('div'),face=document.createElement('span'),who=document.createElement('bdi')
    face.textContent=emoji;who.textContent=p.isLocal?'Вы':p.name||'Участник'
    item.append(face,who);feed.append(item)
    while(feed.childElementCount>5)feed.firstChild.remove()
    setTimeout(()=>item.remove(),3800)
  }
  $('react').onclick=()=>$('emotes').showModal()
  $('emotes').onclick=e=>{if(e.target===$('emotes'))$('emotes').close()}
  for(const [emoji,label] of choices){
    const button=document.createElement('button')
    button.textContent=emoji;button.title=label;button.setAttribute('aria-label',label)
    button.onclick=async()=>{
      $('emotes').close()
      const ctx=active
      if(!ctx||ctx.r.state!=='connected'){notice('Дождитесь подключения');return}
      const p=ctx.r.localParticipant
      if(Date.now()-(recent.get(p.identity)||0)<700)return
      react(p,emoji)
      try{await send(ctx,{type:'reaction',emoji})}catch{notice('Не удалось отправить реакцию')}
    }
    $('emojiList').append(button)
  }
  function recipients(){
    const available=!!active?.r.remoteParticipants.size
    $('send').disabled=!available||!!active?.sending
    $('attach').disabled=!available||!!upload
    $('draft').placeholder=available?'Сообщение…':'Ждём участников…'
  }
  function updateCount(){
    $('unread').hidden=unread===0;$('unread').textContent=unread>99?'99+':String(unread)
  }
  function show(open){
    if(open&&!$('panel').hidden)panel(false)
    $('chat').hidden=!open;$('chatOpen').setAttribute('aria-expanded',String(open))
    if(open){
      unread=0;updateCount();$('draft').focus();$('messages').scrollTop=$('messages').scrollHeight
    }
  }
  $('chatOpen').onclick=()=>show($('chat').hidden)
  $('hideChat').onclick=()=>show(false)
  $('people').addEventListener('click',()=>show(false))
  function entry(name,mine){
    const box=$('messages'),follow=box.scrollTop+box.clientHeight>=box.scrollHeight-60
    const el=document.createElement('section'),who=document.createElement('small'),body=document.createElement('div')
    who.textContent=(mine?'Вы':name)+' · '+new Date().toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})
    el.classList.toggle('mine',mine);el.append(who,body);box.append(el)
    if(!mine&&$('chat').hidden){unread++;updateCount()}
    if(follow||mine)requestAnimationFrame(()=>box.scrollTop=box.scrollHeight)
    return body
  }
  function download(el,name,data){
    const save=document.createElement('button')
    save.append(icon('download'),'Скачать · '+sizes(data.length))
    save.onclick=async()=>{
      try{if(await desktop.saveLocal(name,data))notice('Файл сохранён')}
      catch{notice('Не удалось сохранить файл. Выберите новое имя.')}
    }
    el.replaceChildren(document.createTextNode(name),save)
  }
  function abort(id){
    const f=files.get(id)
    if(!f)return
    clearTimeout(f.timer);files.delete(id);used-=f.data.length
    f.el.textContent=f.name+' · Передача прервана'
  }
  function reset(){
    $('emotes').close();$('reactionFeed').replaceChildren();recent.clear()
    active=null;show(false);unread=0;updateCount()
    for(const id of files.keys())abort(id)
    photos.clear();seen.clear();used=0;upload=null
    $('messages').replaceChildren();$('draft').value='';$('attachment').value=''
    $('attach').disabled=false;$('upload').hidden=true
  }
  function image(p){return p.isLocal?portrait():photos.get(p.identity)}
  function face(p){
    const el=badge(p.name||'Гость')
    renderPhoto(el,image(p))
    return el
  }
  async function send(ctx,msg,to){
    const data=await seal(await ctx.key,ctx.r.localParticipant.identity,msg)
    if(active!==ctx||ctx.r.state!=='connected')throw Error('Соединение изменилось')
    await ctx.r.localParticipant.publishData(data,{reliable:true,topic,destinationIdentities:to?[to]:undefined})
  }
  // A freshly connected peer can miss the first encrypted packet during setup.
  // Repeat only the small envelope, never a file chunk or a rendered message.
  async function deliver(ctx,msg,job){
    const waiting=new Set(ctx.r.remoteParticipants.keys())
    ctx.pending.set(msg.id,waiting)
    try{
      for(let attempt=0;attempt<6;attempt++){
        if(active!==ctx||job?.cancelled)throw Error()
        await send(ctx,msg)
        for(let i=0;i<12&&waiting.size;i++)await new Promise(r=>setTimeout(r,100))
        if(!waiting.size)return
      }
      throw Error()
    }finally{ctx.pending.delete(msg.id)}
  }
  async function receive(ctx,p,m){
    if(active!==ctx||!m||typeof m!=='object')return
    const sender=p.identity
    if(m.type==='reaction'){react(p,m.emoji);return}
    if(m.type==='profile'){
      if(validPhoto(m.data)&&photos.get(sender)!==m.data){photos.set(sender,m.data);refresh()}
      if(m.hello&&portrait()&&Date.now()-(ctx.replied.get(sender)||0)>600){
        ctx.replied.set(sender,Date.now())
        await send(ctx,{type:'profile',data:portrait()},sender)
      }
      return
    }
    if(typeof m.id!=='string'||!/^[a-f0-9-]{36}$/.test(m.id))return
    const id=sender+':'+m.id
    if(m.type==='ack'){ctx.pending.get(m.id)?.delete(sender);return}
    const ack=()=>send(ctx,{type:'ack',id:m.id},sender).catch(()=>{})
    if(m.type==='text'||m.type==='file'){
      if(seen.has(id)){if(m.type==='text'||files.has(id))await ack();return}
      if(seen.size>=3000)return
      if(m.type==='text'){
        if(typeof m.text==='string'&&m.text.trim()&&m.text.length<=1600){
          seen.add(id);entry(p.name,false).textContent=m.text;await ack()
        }
        return
      }
      if(typeof m.name!=='string'||!m.name||m.name.length>240||!Number.isInteger(m.size)||m.size<1||m.size>limit||
         typeof m.digest!=='string'||m.digest.length!==44)return
      if(used+m.size>budget||files.size>=8){
        seen.add(id);entry(p.name,false).textContent='Лимит вложений исчерпан. Файл отклонён.';return
      }
      seen.add(id);used+=m.size
      const el=entry(p.name,false)
      el.textContent=m.name+' · Приём…'
      files.set(id,{...m,el,data:new Uint8Array(m.size),offset:0,timer:setTimeout(()=>abort(id),60000)})
      await ack()
      return
    }
    const f=files.get(id)
    if(!f)return
    if(m.type==='cancel')return abort(id)
    if(m.type!=='part'||m.offset!==f.offset||typeof m.bytes!=='string'||m.bytes.length>8192)return abort(id)
    let bytes
    try{bytes=Uint8Array.from(atob(m.bytes),c=>c.charCodeAt(0))}catch{return abort(id)}
    if(bytes.length!==Math.min(chunk,f.size-f.offset))return abort(id)
    f.data.set(bytes,f.offset);f.offset+=bytes.length
    clearTimeout(f.timer)
    if(f.offset===f.size){
      const digest=await hash(f.data)
      if(active!==ctx||files.get(id)!==f)return
      if(digest!==f.digest)return abort(id)
      files.delete(id);download(f.el,f.name,f.data)
    }else{
      f.timer=setTimeout(()=>abort(id),60000)
      f.el.textContent=f.name+' · '+Math.floor(100*f.offset/f.size)+'%'
    }
  }
  function bind(r,E,info,route){
    for(const id of files.keys())abort(id)
    photos.clear()
    const ctx=active={r,key:controlKey(info.key,info.room,topic+':'+route),replied:new Map(),pending:new Map()}
    let queue=Promise.resolve(),pending=0
    r.on(E.DataReceived,(data,p,kind,t)=>{
      if(t!==topic||!p||ctx!==active||data.length>12000||pending>300)return
      pending++
      queue=queue.then(async()=>receive(ctx,p,await unseal(await ctx.key,p.identity,data)))
        .catch(()=>{}).finally(()=>pending--)
    })
    r.on(E.ParticipantDisconnected,p=>{
      if(ctx!==active)return
      recent.delete(p.identity);photos.delete(p.identity);ctx.replied.delete(p.identity)
      for(const id of files.keys())if(id.startsWith(p.identity+':'))abort(id)
    })
    const hello=()=>send(ctx,{type:'profile',data:portrait(),hello:true}).catch(()=>{})
    r.on(E.ParticipantConnected,p=>{
      if(!portrait())return
      setTimeout(()=>{if(active===ctx&&r.remoteParticipants.has(p.identity))
        send(ctx,{type:'profile',data:portrait()},p.identity).catch(()=>{})},1200)
    })
    hello();r.on(E.Reconnected,hello)
    for(const ms of [1600,4500])setTimeout(()=>{if(active===ctx)hello()},ms)
  }
  $('send').onclick=async()=>{
    const draft=$('draft'),text=draft.value.trim(),ctx=active
    if(!text||!ctx)return
    if(!ctx.r.remoteParticipants.size)return notice('Во встрече пока нет других участников')
    draft.focus()
    ctx.sending=true;recipients()
    try{
      await deliver(ctx,{type:'text',id:crypto.randomUUID(),text})
      if(ctx!==active)return
      entry('',true).textContent=text
      if(draft.value.trim()===text)draft.value=''
    }catch{notice('Не все участники подтвердили получение сообщения.')}
    finally{
      ctx.sending=false
      if(ctx===active)recipients()
    }
  }
  $('draft').onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('send').click()}
    if(e.key==='Escape')show(false)
  }
  $('attach').onclick=()=>$('attachment').click()
  $('cancelUpload').onclick=()=>{if(upload)upload.cancelled=true}
  $('attachment').onchange=async()=>{
    const [file]=$('attachment').files,ctx=active
    $('attachment').value=''
    if(!file||!ctx||upload)return
    if(!ctx.r.remoteParticipants.size)return notice('Дождитесь других участников')
    if(!file.size||file.size>limit)return notice('Выберите непустой файл до 10 МБ')
    if(used+file.size>budget)return notice('Лимит вложений за встречу — 64 МБ')
    const job=upload={id:crypto.randomUUID()},name=file.name.slice(0,240)
    used+=file.size
    $('attach').disabled=true;$('upload').hidden=false
    const status=$('upload').firstElementChild
    status.textContent='Подготовка файла…'
    try{
      const data=new Uint8Array(await file.arrayBuffer())
      const digest=await hash(data)
      await deliver(ctx,{type:'file',id:job.id,name,size:data.length,digest},job)
      for(let offset=0;offset<data.length;offset+=chunk){
        if(job.cancelled||!ctx.r.remoteParticipants.size)throw Error()
        await send(ctx,{type:'part',id:job.id,offset,bytes:encoded(data.subarray(offset,offset+chunk))})
        status.textContent='Отправка · '+Math.min(100,Math.ceil(100*(offset+chunk)/data.length))+'%'
        if(offset% (chunk*4)===0)await new Promise(r=>setTimeout(r,25))
      }
      if(active===ctx)download(entry('',true),name,data)
      else throw Error()
    }catch{
      if(upload===job){
        used-=file.size
        send(ctx,{type:'cancel',id:job.id}).catch(()=>{})
        notice(job.cancelled?'Передача отменена':'Передача прервана. Отправьте файл ещё раз.')
      }
    }finally{
      if(upload===job){upload=null;recipients();$('upload').hidden=true}
    }
  }
  return {bind,reset,face,recipients}
}
