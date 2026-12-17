const $=id=>document.getElementById(id)
export function updateUI(unavailable,notice){
  let state,locked=false
  const auto=$('autoUpdates')
  auto.checked=localStorage.getItem('autoUpdates')!=='off'
  auto.onchange=()=>localStorage.setItem('autoUpdates',auto.checked?'on':'off')
  const display=data=>{
    state=data
    const {phase,current,version,progress}=data
    const ready=phase==='ready'||phase==='manual'
    const text={
      idle:'Версия '+current,checking:'Проверяем GitHub…',current:'Установлена последняя версия · '+current,
      loading:'Загрузка '+version+' · '+progress+'%',ready:'Обновление '+version+' готово',
      error:'Не удалось проверить или загрузить обновление',failed:'Обновление не установлено. Повторите проверку.',
      installing:'Устанавливаем '+version+'…',manual:'Откройте DMG и перенесите приложение в «Программы».'
    }[phase]
    $('updateState').textContent=text
    $('updateAction').disabled=['loading','checking','installing'].includes(phase)
    $('updateAction').textContent=ready?(phase==='manual'?'Открыть DMG':'Установить'):'Проверить'
    $('updateBanner').hidden=!ready&&phase!=='loading'&&phase!=='failed'
    $('updateText').textContent=text
    $('restartUpdate').hidden=!ready
    $('restartUpdate').textContent=phase==='manual'?'Открыть DMG':'Обновить и перезапустить'
    $('updateMeter').hidden=phase!=='loading'
    if(phase==='loading')$('updateMeter').value=progress
  }
  async function action(){
    if(!state||locked)return
    if(!['ready','manual'].includes(state.phase)){
      display(await desktop.updates('check'))
      return
    }
    if(unavailable()||!$('progress').hidden){
      alert('Дождитесь окончания встречи, записи или расшифровки.')
      return
    }
    if($('transcript').value.trim()&&!confirm('После перезапуска текст расшифровки исчезнет из окна. Если вы ещё не сохранили его, нажмите «Отмена». Продолжить?'))return
    if($('settings').open)$('settings').close()
    locked=true
    $('updating').showModal()
    try{display(await desktop.updates('install'))}
    catch{notice('Не удалось запустить обновление')}
    finally{locked=false;$('updating').close()}
  }
  $('updating').oncancel=e=>e.preventDefault()
  $('updateAction').onclick=$('restartUpdate').onclick=action
  window.watchUpdates(display)
  desktop.updates('state').then(data=>{
    display(data)
    if(auto.checked&&data.phase==='idle'&&data.packaged)desktop.updates('check').catch(()=>{})
  }).catch(()=>{$('updateState').textContent='Проверка недоступна'})
  return ()=>locked
}
