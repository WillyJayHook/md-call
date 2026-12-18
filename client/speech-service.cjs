const {app,ipcMain,utilityProcess}=require('electron')
const path=require('node:path')
const {existsSync}=require('node:fs')

module.exports=function speechService(win){
  const binding=path.join(app.isPackaged?path.join(process.resourcesPath,'speech'):
    path.resolve(__dirname,'../node_modules/onnxruntime-node/bin/napi-v3',process.platform,process.arch),'onnxruntime_binding.node')
  let child,pending,mode
  function stop(){
    const old=child
    child=null
    pending?.(null)
    old?.kill()
  }
  win.once('closed',stop)
  win.webContents.on('render-process-gone',stop)
  win.webContents.on('did-start-navigation',stop)
  ipcMain.handle('speechRun',(e,data)=>{
    if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)return null
    if(!data){stop();return null}
    const {audio,language,quality}=data
    if(pending||!['small','tiny'].includes(quality)||![undefined,'russian','english'].includes(language)||
      !(audio instanceof Float32Array)||!audio.length||audio.length>480000||!existsSync(binding))return null
    if(mode!==quality)stop()
    if(!child){
      mode=quality
      const proc=child=utilityProcess.fork(path.resolve(__dirname,'../dist/speech-native.cjs'),[binding],{serviceName:'МД Связь · Whisper'})
      proc.on('error',()=>{if(child===proc)stop()})
      proc.on('message',result=>{if(child===proc)pending?.(result)})
      proc.once('exit',()=>{if(child===proc){child=null;pending?.(null)}})
    }
    return new Promise(resolve=>{
      const timer=setTimeout(stop,240000)
      pending=value=>{clearTimeout(timer);pending=null;resolve(value)}
      try{child.postMessage({audio,language,quality})}catch{stop()}
    })
  })
}
