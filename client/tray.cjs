const {app,Tray,Menu,nativeImage,dialog}=require('electron')
const path=require('node:path')

module.exports=function background(win,inCall,recording){
  let tray,quitting=false,confirming=false,endingSession=false
  function restore(){
    if(quitting||win.isDestroyed())return
    if(win.isMinimized())win.restore()
    win.show()
    win.focus()
  }
  app.on('activate',restore)
  app.on('second-instance',restore)
  app.prependListener('before-quit',e=>{
    if(!endingSession&&recording()&&!win.isDestroyed()){
      e.preventDefault()
      restore()
      dialog.showMessageBox(win,{message:'Сначала остановите запись',detail:'После сохранения записи можно выйти из приложения.'})
      return
    }
    quitting=true
  })
  win.on('query-session-end',()=>{endingSession=true})
  win.on('session-end',()=>{endingSession=true})
  win.on('focus',()=>win.flashFrame(false))
  win.once('closed',()=>{
    tray?.destroy()
    app.off('activate',restore)
    app.off('second-instance',restore)
  })
  try{
    const icon=nativeImage.createFromPath(path.join(__dirname,'../dist/tray.png'))
    if(icon.isEmpty())throw Error('Missing tray icon')
    const mac=process.platform==='darwin'
    tray=new Tray(icon.resize({width:mac?18:32,quality:'best'}))
    tray.setToolTip('МД Связь')
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'Открыть МД Связь',click:restore},
      {type:'separator'},
      {label:'Выйти из приложения',click:()=>app.quit()}
    ]))
    if(!mac)tray.on('click',restore)
  }catch{
    tray?.destroy()
    console.warn('Значок недоступен. Окно будет сворачиваться.')
  }
  win.on('close',async e=>{
    if(quitting||endingSession)return
    e.preventDefault()
    if(confirming)return
    if(inCall()||recording()){
      confirming=true
      try{
        const {response}=await dialog.showMessageBox(win,{
          message:'Продолжить встречу в фоне?',
          detail:'Включённые микрофон, камера, демонстрация экрана и запись продолжат работать. Чтобы покинуть встречу, нажмите «Выйти» в окне звонка.',
          buttons:['Оставить окно открытым','Свернуть'],defaultId:0,cancelId:0
        })
        if(response!==1||quitting||win.isDestroyed())return
      }finally{confirming=false}
    }
    win.webContents.send('hidePreview')
    if(!tray||tray.isDestroyed())win.minimize()
    else win.hide()
  })
}
