import {newMeeting,resolveId,shortLink} from './invite.mjs'
import {icon,initials} from './ui.js'
const $=id=>document.getElementById(id)
let photo=''
try{photo=localStorage.getItem('portrait')||''}catch{}
export const portrait=()=>photo
export function renderPhoto(el,data){
  if(!data)return
  const img=new Image()
  img.src=data;img.alt=''
  el.replaceChildren(img)
}
export function profile(){
  let candidate
  const preview=()=>{
    $('portrait').replaceChildren(initials($('profileName').value)||icon('user'))
    renderPhoto($('portrait'),candidate)
    $('clearPhoto').disabled=!candidate
  }
  $('editAvatar').onclick=()=>{
    candidate=photo
    $('profileName').value=$('name').value
    $('photoError').textContent=''
    preview();$('profile').showModal()
  }
  $('profileName').oninput=preview
  $('clearPhoto').onclick=()=>{candidate='';preview()}
  $('choosePhoto').onclick=()=>$('photoFile').click()
  $('photoFile').onchange=async()=>{
    const [file]=$('photoFile').files
    $('photoFile').value=''
    if(!file)return
    $('saveProfile').disabled=true
    try{
      if(file.size>12*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error()
      const img=await createImageBitmap(file)
      const side=Math.min(img.width,img.height)
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=112
      canvas.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,112,112)
      img.close()
      for(const q of [.83,.64,.42,.23]){
        const data=canvas.toDataURL('image/jpeg',q)
        if(data.length<=8200){candidate=data;preview();$('photoError').textContent='';return}
      }
      throw Error()
    }catch{$('photoError').textContent='Выберите фото PNG, JPEG или WebP до 12 МБ.'}
    finally{$('saveProfile').disabled=false}
  }
  $('saveProfile').onclick=()=>{
    try{
      const name=$('profileName').value.trim()
      localStorage.setItem('portrait',candidate)
      localStorage.setItem('displayName',name)
      photo=candidate;$('name').value=name;$('name').oninput();$('profile').close()
    }catch{$('photoError').textContent='Не удалось сохранить профиль.'}
  }
  $('name').addEventListener('input',()=>renderPhoto($('avatar'),photo))
  renderPhoto($('avatar'),photo)
}
const pad=n=>String(n).padStart(2,'0')
const dayKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
const fmt=(d,opts)=>d.toLocaleDateString('ru',opts)
function action(label,fn,title){
  const b=document.createElement('button')
  b.textContent=label;b.onclick=fn
  if(title)b.title=title
  return b
}
export function calendar(enter){
  let selected=new Date(),events=[],edit=null,loaded=false
  async function save(next){
    await desktop.calendarWrite(next)
    events=next
  }
  const hint='Указано местное время. Передавайте ID только приглашённым участникам.'
  function draw(){
    const y=selected.getFullYear(),m=selected.getMonth(),first=new Date(y,m,1)
    $('month').textContent=fmt(first,{month:'long',year:'numeric'})
    $('day').textContent=fmt(selected,{day:'numeric',month:'long'})
    const grid=$('days');grid.replaceChildren()
    for(const d of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']){
      const label=document.createElement('small');label.textContent=d;grid.append(label)
    }
    const dates=new Set(events.map(e=>dayKey(new Date(e.time))))
    for(let i=0;i<42;i++){
      const d=new Date(y,m,1+i-(first.getDay()+6)%7)
      const b=action(d.getDate(),()=>{selected=d;draw()})
      b.classList.toggle('dim',d.getMonth()!==m)
      b.classList.toggle('marked',dates.has(dayKey(d)))
      b.setAttribute('aria-pressed',String(dayKey(selected)===dayKey(d)))
      b.setAttribute('aria-label',fmt(d,{dateStyle:'long'})+(dates.has(dayKey(d))?', есть встречи':''))
      grid.append(b)
    }
    const list=$('events')
    list.replaceChildren()
    for(const event of events.filter(e=>dayKey(new Date(e.time))===dayKey(selected)).sort((a,b)=>a.time-b.time)){
      const card=document.createElement('section'),title=document.createElement('strong')
      title.textContent=new Date(event.time).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})+' · '+event.name
      const code=action(event.id,async()=>{
        try{await navigator.clipboard.writeText(event.id);$('calHint').textContent='ID скопирован. Передавайте его как пароль.'}
        catch{$('calHint').textContent='Не удалось скопировать ID.'}
      },'Скопировать приватный ID')
      code.className='idText';code.append(icon('copy'))
      const row=document.createElement('div')
      const start=action(event.own?'Начать':'Войти',()=>{
        $('calendar').close()
        $('link').value=event.id;$('link').oninput()
        if(!$('name').value.trim()){
          $('name').focus();$('error').hidden=false
          $('error').textContent='Введите имя и откройте встречу в календаре.'
          return
        }
        enter(event)
      })
      start.className='primary'
      const remove=action('',async()=>{
        if(!confirm('Удалить встречу из вашего календаря?'))return
        try{await save(events.filter(e=>e.id!==event.id));draw()}catch{$('calHint').textContent='Не удалось сохранить календарь'}
      },'Удалить из календаря')
      remove.append(icon('trash'));remove.setAttribute('aria-label',remove.title)
      const copyLink=action('',async()=>{
        try{await navigator.clipboard.writeText(shortLink(event.id));$('calHint').textContent='Короткая ссылка скопирована.'}
        catch{$('calHint').textContent='Не удалось скопировать ссылку.'}
      },'Скопировать короткую ссылку')
      copyLink.append(icon('link'));copyLink.setAttribute('aria-label',copyLink.title)
      row.append(start,copyLink,action('Изменить',()=>form(event)),remove)
      card.append(title,code,row);list.append(card)
    }
    if(!list.childElementCount){
      const empty=document.createElement('p');empty.textContent='На этот день встреч нет.'
      list.append(empty)
    }
  }
  function form(e){
    edit=e
    $('eventError').textContent=''
    $('eventTitle').textContent=e?'Изменить встречу':'Новая встреча'
    $('eventCode').value=e?.id||'';$('eventCode').readOnly=!!e
    $('subject').value=e?.name||''
    const t=e?new Date(e.time):new Date(selected)
    if(!e)t.setHours(new Date().getHours()+1,0,0,0)
    $('when').value=dayKey(t)+'T'+pad(t.getHours())+':'+pad(t.getMinutes())
    $('eventForm').showModal();$('subject').focus()
  }
  $('schedule').onclick=()=>form(null)
  $('saveEvent').onclick=async()=>{
    $('saveEvent').disabled=true
    try{
      const name=$('subject').value.trim(),date=new Date($('when').value)
      if(!name||!Number.isFinite(date.getTime()))throw Error('Введите название и время начала')
      const value=$('eventCode').value.trim()
      const {id}=value?await resolveId(value):await newMeeting()
      if(!edit&&events.some(e=>e.id===id))throw Error('Встреча уже есть в календаре')
      await save([...events.filter(e=>e.id!==id),{name,id,time:date.getTime(),own:edit?.own??!value}])
      selected=date;$('eventForm').close();draw()
      $('calHint').textContent='Встреча сохранена. Нажмите на ID, чтобы его скопировать.'
    }catch(e){$('eventError').textContent=e.message}
    finally{$('saveEvent').disabled=false}
  }
  $('today').onclick=()=>{selected=new Date();draw()}
  for(const [id,n] of [['prev',-1],['forward',1]])$(id).onclick=()=>{selected=new Date(selected.getFullYear(),selected.getMonth()+n,1);draw()}
  $('calendarOpen').onclick=async()=>{
    $('calendar').showModal()
    $('schedule').disabled=true
    try{
      if(!loaded){
        events=await desktop.calendarRead()
        const soon=events.filter(e=>e.time>=Date.now()).sort((a,b)=>a.time-b.time)[0]
        if(soon)selected=new Date(soon.time)
        loaded=true
      }
      draw();$('schedule').disabled=false;$('calHint').textContent=hint
    }catch{$('calHint').textContent='Не удалось открыть календарь. Проверьте доступ к системному хранилищу ключей.'}
  }
}
