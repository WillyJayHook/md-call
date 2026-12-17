const $=id=>document.getElementById(id)
export function trace(stage,state){
  try{window.connectionEvent(stage,state)}catch{ /* Diagnostics never block a call. */ }
}
export function traceMedia(room){
  const manager=room.engine?.pcManager
  for(const [stage,pc] of [['iceSend',manager?.publisher],['iceReceive',manager?.subscriber]]){
    if(!pc)continue
    try{
      pc.getStats()?.then(stats=>{
        stats.forEach(item=>{
          if(item.type!=='transport'||!item.selectedCandidatePairId)return
          const pair=stats.get(item.selectedCandidatePairId)
          const protocol=stats.get(pair?.localCandidateId)?.protocol
          if(protocol==='tcp'||protocol==='udp')trace(stage,protocol)
        })
      }).catch(()=>{})
    }catch{}
  }
}
export function diagnostics(){
  const dialog=$('diagnosticDialog'),status=$('diagnosticStatus')
  const controls=['diagnosticRefresh','diagnosticSave','diagnosticClear']
  async function perform(action){
    for(const id of controls)$(id).disabled=true
    status.textContent=''
    try{
      const data=await desktop.diagnostics(action)
      if(action==='save'){
        status.textContent=({saved:'Отчёт сохранён. Передайте файл вручную.',cancel:'Сохранение отменено.',
          exists:'Файл уже существует. Выберите другое имя.'})[data]||'Не удалось сохранить отчёт. Выберите другую папку.'
      }else{
        $('diagnosticPreview').textContent=JSON.stringify(data,null,2)
        $('diagnosticPreview').scrollTop=$('diagnosticPreview').scrollHeight
        status.textContent=(action==='clear'?'Журнал очищен. ':'')+'Событий в памяти · '+data.events.length
      }
    }catch{status.textContent='Не удалось получить отчёт. Попробуйте ещё раз.'}
    finally{for(const id of controls)$(id).disabled=false}
  }
  for(const id of ['diagnosticSettings','diagnosticError','diagnosticCall'])$(id).onclick=()=>{
    $('diagnosticPreview').textContent=''
    dialog.showModal()
    perform('read')
  }
  $('diagnosticRefresh').onclick=()=>perform('read')
  $('diagnosticClear').onclick=()=>{if(confirm('Очистить журнал в памяти? Сохранённые файлы останутся на диске.'))perform('clear')}
  $('diagnosticSave').onclick=()=>perform('save')
}
