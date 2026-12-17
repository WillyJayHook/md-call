const {app,safeStorage,dialog,ipcMain}=require('electron')
const {readFile,writeFile,rename}=require('node:fs/promises')
const path=require('node:path')
module.exports=function local(win){
  const calendar=path.join(app.getPath('userData'),'meetings.v1')
  let writing=false
  ipcMain.handle('calendarRead',async()=>{
    try{
      const data=await readFile(calendar)
      const plain=safeStorage.decryptStringAsync?(await safeStorage.decryptStringAsync(data)).result:safeStorage.decryptString(data)
      return JSON.parse(plain)
    }
    catch(e){if(e.code==='ENOENT')return []
      throw Error('Не удалось расшифровать календарь в этом профиле системы')}
  })
  ipcMain.handle('calendarWrite',async(_,events)=>{
    if(!(safeStorage.isAsyncEncryptionAvailable?await safeStorage.isAsyncEncryptionAvailable():safeStorage.isEncryptionAvailable()))throw Error('Системное хранилище ключей недоступно')
    if(writing)throw Error('Дождитесь сохранения')
    writing=true
    try{
      const data=JSON.stringify(events)
      if(!Array.isArray(events)||data.length>2000000)throw Error('Превышен размер календаря')
      await writeFile(calendar+'.tmp',safeStorage.encryptStringAsync?await safeStorage.encryptStringAsync(data):safeStorage.encryptString(data),{mode:0o600})
      await rename(calendar+'.tmp',calendar)
    }finally{writing=false}
  })
  ipcMain.handle('saveLocal',async(_,name,data)=>{
    if(!(data instanceof Uint8Array)||data.length>10*1024*1024)throw Error('Максимальный размер файла — 10 МБ')
    let clean=String(name).replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,170)
    if(!clean||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean))clean='file-'+clean
    const result=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('downloads'),clean)})
    if(result.canceled)return false
    await writeFile(result.filePath,data,{flag:'wx',mode:0o600})
    return true
  })
}
