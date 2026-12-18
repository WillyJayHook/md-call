import {shortLink} from './invite.mjs'
import {initials,icon} from './ui.js'
const $=id=>document.getElementById(id)
export function workspace(settings,enter,notice,dial){
  let room='',org,loaded=false
  const name=()=>$('name').value.trim()
  const message=(id,text)=>{$(id).textContent=text}
  async function copy(value,id){
    try{await navigator.clipboard.writeText(value);message(id,'Скопировано. Делитесь только с теми, кому доверяете.')}
    catch{message(id,'Нет доступа к буферу обмена.')}
  }
  async function personal(action){
    for(const id of ['personalCopy','personalStart','personalRotate'])$(id).disabled=true
    const id=await desktop.workspace(action).catch(()=>null)
    if(!id){message('personalHint','Не удалось открыть хранилище ключей.');return}
    room=id
    message('personalHint',action==='rotate'?'Ссылка заменена. Отправьте участникам новую.':'Ссылка сохраняется между звонками на этом компьютере.')
    for(const id of ['personalCopy','personalStart','personalRotate'])$(id).disabled=false
  }
  $('personalOpen').onclick=()=>{$('personal').showModal();personal('room')}
  $('personalCopy').onclick=()=>copy(shortLink(room),'personalHint')
  $('personalRotate').onclick=()=>{
    if(confirm('Заменить постоянную ссылку? Для следующих встреч в этой комнате понадобится новая ссылка.'))personal('rotate')
  }
  $('personalStart').onclick=async()=>{
    if(!name()){message('personalHint','Сначала введите имя на главном экране.');return}
    $('personal').close()
    try{await enter({id:room,own:true})}catch(e){$('error').hidden=false;message('error',e.message)}
  }
  function display(data){
    org=data
    const joined=!!data.id
    $('orgForm').hidden=joined;$('orgMembers').hidden=!joined
    const others=data.peers||[]
    $('orgCount').hidden=!joined||!data.online
    message('orgCount',others.length+1)
    if(!joined){$('memberList').replaceChildren();return}
    message('orgStatus',!data.enabled?'Поиск приостановлен. Включите «Поиск через интернет».':
      !data.online?'Подключаемся к сети поиска…':'В сети · '+(others.length+1))
    const rows=[{name:data.name},...others].map(({name,ref,callable,ready},i)=>{
      const row=document.createElement('li'),avatar=document.createElement('span'),label=document.createElement('bdi')
      avatar.textContent=initials(name);label.textContent=name+(i?'':' · вы')
      row.append(avatar,label)
      if(i){
        const button=document.createElement('button')
        button.className='memberCall'
        button.disabled=!callable||!ready||!data.online
        const caption=!callable?'Нужно обновление':button.disabled?'Поиск сети':'Позвонить'
        if(!button.disabled)button.append(icon('phone'))
        button.append(caption)
        button.setAttribute('aria-label',caption+' · '+name)
        button.onclick=async()=>{
          button.disabled=true
          try{
            if(!await dial(ref))message('orgHint','Не удалось вызвать участника. Обновите список и повторите звонок.')
          }finally{button.disabled=false}
        }
        row.append(button)
      }
      return row
    })
    const signature=JSON.stringify([data.name,data.online,others])
    if(signature!==$('memberList').dataset.signature||!$('memberList').childElementCount){
      $('memberList').dataset.signature=signature
      $('memberList').replaceChildren(...rows)
    }
  }
  async function request(action){
    await settings
    const enabled=$('internet').checked
    const data=await desktop.workspace(action,{name:name(),id:$('orgInput').value.trim()},enabled).catch(()=>null)
    if(!data){
      message('orgHint',action==='join'?'Проверьте ID организации и доступ к хранилищу.':'Нет доступа к хранилищу организации.')
      return
    }
    loaded=true
    display(data)
    if(['join','create','leave'].includes(action)){
      $('orgInput').value=''
      message('orgHint',action==='leave'?'Вы вышли из организации.':'Скопируйте ID для коллег. Он открывает доступ к списку.')
    }
  }
  for(const action of ['join','create','leave','refresh']){
    const b=$('org-'+action)
    b.onclick=async()=>{
      if(['join','create'].includes(action)){
        if(!name()){message('orgHint','Введите имя на главном экране.');return}
        if(!$('internet').checked){message('orgHint','Включите «Поиск через интернет» в настройках.');return}
      }
      if(action==='leave'&&!confirm('Выйти из организации? Чтобы вернуться, понадобится её ID.'))return
      b.disabled=true;message('orgHint','')
      try{await request(action)}finally{b.disabled=false}
    }
  }
  $('orgCopy').onclick=()=>copy(org.id,'orgHint')
  $('orgInput').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('org-join').click()}
  $('orgOpen').onclick=()=>{
    message('orgHint','');$('organization').showModal();request('refresh')
  }
  $('organization').onclose=()=>{$('orgInput').value=''}
  $('internet').addEventListener('change',()=>request('status'))
  $('name').addEventListener('change',()=>{if(org?.id&&name())request('rename')})
  $('profile').addEventListener('close',()=>{if(org?.id&&name())request('rename')})
  setInterval(()=>{if(loaded&&org?.id&&!$('lobby').hidden)request('status')},5000)
  request('status').catch(()=>notice('Организация недоступна'))
}
