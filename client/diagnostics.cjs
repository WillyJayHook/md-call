const {writeFile}=require('node:fs/promises')
const os=require('node:os')

// Both processes use the same closed vocabulary. Never serialize IPC args,
// exception text, URLs, interface names, WebRTC stats or meeting identifiers.
const stages=new Set(('host guest restore retry network online internet community standby adapters volunteer '+
  'publication probe lan dht participant volunteerLookup transport check join tls link livekit signal media encryption room '+
  'iceSend iceReceive hostGateway nodeRegistration peerHandshake bridge orgCall').split(' '))
const states=new Set(('start ok failed active ready unavailable enabled disabled changed lost reconnecting reconnected left '+
  'offline empty peer lan direct participant community backup host guest reused fresh timeout refused reset unreachable '+
  'certificate denied malformed closed aborted other udp tcp checking disconnected connected new completed '+
  'none one several link id incoming dialing ringing accepted declined missed cancelled dismissed busy').split(' '))
const allowedCodes=new Map(Object.entries({
  ECONNRESET:'reset',ECONNREFUSED:'refused',ETIMEDOUT:'timeout',EHOSTUNREACH:'unreachable',
  ENETUNREACH:'unreachable',EACCES:'denied',EPERM:'denied',ERR_STREAM_PREMATURE_CLOSE:'closed',
  TimeoutError:'timeout',AbortError:'aborted','Таймаут':'timeout','Сертификат хоста не совпадает':'certificate',
  'Доступ закрыт':'denied','Неверный ответ':'malformed','Неверный адрес':'malformed',
  'Истекло время поиска узла':'timeout','Узел недоступен':'unavailable','Маршрут недоступен':'unavailable'
}))
function reason(error){
  return allowedCodes.get(error?.code)||allowedCodes.get(error?.name)||allowedCodes.get(error?.message)||'other'
}
function journal(limit=500){
  const events=[]
  function log(stage,state,elapsed){
    if(!stages.has(stage)||!states.has(state))return
    const event={utc:new Date().toISOString(),stage,state}
    if(Number.isFinite(elapsed)&&elapsed>=0)event.ms=Math.min(3600000,Math.round(elapsed))
    if(events.length===limit)events.shift()
    events.push(event)
  }
  return {log,clear(){events.length=0},snapshot(){return events.map(e=>({...e}))}}
}
const logs=new WeakMap()
function forWindow(sender){
  if(!logs.has(sender))logs.set(sender,journal())
  return logs.get(sender)
}
function setup({app,ipcMain,dialog},win){
  let saving=false
  const valid=e=>!win.isDestroyed()&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame
  ipcMain.on('connectionEvent',(e,stage,state)=>{
    if(valid(e))forWindow(e.sender).log(stage,state)
  })
  ipcMain.handle('diagnostics',async(e,action)=>{
    if(!valid(e))throw Error('Invalid sender')
    const data=forWindow(e.sender)
    if(action==='clear')data.clear()
    const report={format:1,version:app.isPackaged?app.getVersion():require('../package.json').version,platform:process.platform,arch:process.arch,
      osRelease:os.release().match(/^\d+(?:\.\d+){0,2}/)?.[0],events:data.snapshot()}
    if(action==='read'||action==='clear')return report
    if(action!=='save'||saving)return 'busy'
    saving=true
    try{
      const stamp=new Date().toISOString().slice(0,19).replace(/:/g,'-')
      const result=await dialog.showSaveDialog(win,{title:'Сохранить диагностику подключения',
        defaultPath:'MDCall-'+process.platform+'-'+stamp+'Z.json',filters:[{name:'JSON',extensions:['json']}]})
      if(result.canceled)return 'cancel'
      await writeFile(result.filePath,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})
      return 'saved'
    }catch(err){return err.code==='EEXIST'?'exists':'failed'}
    finally{saving=false}
  })
}
module.exports={setup,reason,journal,forWindow}
