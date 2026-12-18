import {initials} from './ui.js'
import {newMeeting} from './invite.mjs'
const $=id=>document.getElementById(id)
const labels={incoming:'Входящий звонок',dialing:'Устанавливаем связь…',ringing:'Идёт вызов…',
  accepted:'Ожидаем подключения…',host:'Создаём защищённую встречу…',join:'Подключаемся…',
  failed:'Не удалось соединиться',missed:'Нет ответа',busy:'Занято',declined:'Вызов отклонён',cancelled:'Вызов отменён'}
export function phone({occupied,enter,leave,connected}){
  let current,processing=false
  const dialog=$('phoneDialog'),answer=$('phoneAnswer'),reject=$('phoneReject')
  const command=(action,ref,id)=>desktop.callMember(action,ref,id).catch(()=>false)
  function show(event,ended=false){
    const incoming=event.type==='incoming'
    const ringing=incoming||event.type==='ringing'||event.type==='dialing'
    $('phonePhase').textContent=labels[event.type]
    $('callerName').textContent=event.name
    $('callerBadge').textContent=initials(event.name)
    $('phoneHint').textContent=ended?(event.type==='failed'?'Проверьте сеть и обновите список организации.':''):
      ringing?$('mediaHint').textContent:'Сквозное шифрование'
    dialog.classList.toggle('ringing',ringing)
    answer.hidden=!incoming;answer.disabled=false;reject.disabled=false
    reject.querySelector('span').textContent=ended?'Закрыть':incoming?'Отклонить':'Отменить'
    if(!dialog.open)dialog.showModal()
  }
  async function stop(){
    if(!current){dialog.close();return}
    const c=current
    c.cancelled=true
    answer.disabled=reject.disabled=true
    if(!await command(c.type==='incoming'?'decline':'cancel',c.ref)&&current===c){
      current=null;dialog.close()
    }
  }
  answer.onclick=async()=>{
    const c=current
    if(!c||c.type!=='incoming'||c.cancelled)return
    answer.disabled=true
    if(!await command('accept',c.ref)&&current===c){current=null;dialog.close()}
  }
  reject.onclick=stop
  dialog.oncancel=e=>{e.preventDefault();stop()}
  async function handle(event){
    const {type,ref,localName}=event
    if(type==='incoming'||type==='dialing'){
      if(current||processing||occupied()){
        await command(type==='incoming'?'busy':'cancel',ref)
        return
      }
      current={ref,type,incoming:type==='incoming'}
      show(event)
      return
    }
    const c=current
    if(!c||c.ref!==ref)return
    c.type=type
    if(type==='ringing'||type==='accepted'){if(!c.cancelled)show(event);return}
    if(type==='host'||type==='join'){
      if(c.cancelled)return
      processing=true
      show(event)
      try{
        const id=type==='host'?(await newMeeting()).id:event.id
        if(current!==c||c.cancelled)return
        if(!$('name').value.trim()){$('name').value=localName;$('name').oninput()}
        for(const d of document.querySelectorAll('dialog[open]:not(#phoneDialog)'))d.close()
        await enter(type==='host',{id})
        if(!connected())throw Error('Connection failed')
        c.started=true
        if(current!==c||c.cancelled){await leave();return}
        if(!await command(type==='host'?'room':'joined',ref,id)&&current===c)throw Error('Call ended')
      }catch{
        if(current===c)await command('failed',ref)
      }finally{processing=false}
      return
    }
    const wasIncoming=c.incoming
    current=null
    dialog.close()
    if(type==='connected')return
    if(c.started&&connected())await leave()
    if(!c.cancelled&&type!=='dismissed'&&!current){
      show(event,true)
      if(wasIncoming&&type==='missed')$('phonePhase').textContent='Пропущенный звонок'
    }
  }
  window.watchCalls(e=>handle(e).catch(()=>command('failed',e.ref)))
  return {dial:ref=>!current&&!processing&&!occupied()&&command('dial',ref),busy:()=>!!current||processing}
}
