const {app,BrowserWindow,desktopCapturer,dialog,ipcMain,session}=require('electron')
const {open}=require('node:fs/promises')
const path=require('node:path')
let updating=()=>false
const inCall=require('./routing.cjs')(app,ipcMain,()=>updating())
let file,selected,win,currentPath,last,serial=0
async function finish(){
  const current=file;file=null
  if(!current)return
  const size=await current.stat().then(s=>s.size).finally(()=>current.close())
  last={id:++serial,size,path:currentPath}
  return last.id
}
// The macOS updater launches the replacement before quitting the old process.
if(process.platform==='win32'&&app.isPackaged&&!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(()=>{
  win=new BrowserWindow({width:1180,height:800,minWidth:750,minHeight:520,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,backgroundThrottling:false}})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  require('./tray.cjs')(win,inCall,()=>!!file)
  win.on('closed',()=>finish().finally(()=>app.quit()))
  session.defaultSession.setDisplayMediaRequestHandler(async(req,callback)=>{
    const source=selected;selected=null
    if(source&&req.frame===win.webContents.mainFrame) callback({video:source})
    else callback({})
  })
  const sources=()=>desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:240,height:135}})
  ipcMain.handle('screens',async()=> (await sources()).map(s=>({id:s.id,name:s.name,image:s.thumbnail.toDataURL()})))
  ipcMain.handle('select',async(_,id)=>{
    selected=(await sources()).find(s=>s.id===id)
    if(!selected) throw Error('Источник уже закрыт')
  })
  ipcMain.handle('begin',async()=>{
    if(file) throw Error('Запись активна')
    const result=await dialog.showSaveDialog(win,{defaultPath:'MD-'+Date.now()+'.webm',filters:[{name:'WebM',extensions:['webm']}]})
    if(result.canceled)return false
    file=await open(result.filePath,'wx',0o600)
    currentPath=result.filePath
    return true
  })
  ipcMain.handle('append',async(_,bytes)=>{
    if(!file)throw Error('Файл закрыт')
    await file.writeFile(Buffer.from(bytes))
  })
  ipcMain.handle('finish',finish)
  require('./local.cjs')(win)
  require('./speech-service.cjs')(win)
  require('./workspace.cjs')(win,()=>inCall()||updating())
  require('./diagnostics.cjs').setup(require('electron'),win)
  ipcMain.handle('lastRecording',()=>last?{name:path.basename(last.path),size:last.size,id:last.id}:null)
  ipcMain.handle('recordingPart',async(_,id,start,end)=>{
    if(!last||last.id!==id||![start,end].every(Number.isSafeInteger)||start<0||end>last.size||end<=start||end-start>1048576)
      throw Error('Запись недоступна')
    const handle=await open(last.path,'r')
    try{
      const data=Buffer.alloc(end-start)
      let pos=0
      while(pos<data.length){
        const {bytesRead}=await handle.read(data,pos,data.length-pos,start+pos)
        if(!bytesRead)throw Error('Файл изменён')
        pos+=bytesRead
      }
      return data
    }finally{await handle.close()}
  })
  updating=require('./updates.cjs').setup(require('electron'),win,()=>!!file||inCall())
  win.loadFile(path.join(__dirname,'index.html'))
})
