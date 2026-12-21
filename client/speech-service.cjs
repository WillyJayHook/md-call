const {app,ipcMain,utilityProcess}=require('electron')
const path=require('node:path')
const {existsSync}=require('node:fs')
const {pathToFileURL}=require('node:url')
const {prepareSmall}=require('./speech-model.cjs')
const model=require('../dist/whisper-small.json')

module.exports=function speechService(win){
  const binding=path.join(app.isPackaged?path.join(process.resourcesPath,'speech'):
    path.resolve(__dirname,'../node_modules/onnxruntime-node/bin/napi-v3',process.platform,process.arch),'onnxruntime_binding.node')
  const dist=path.resolve(__dirname,'../dist')
  const smallRoot=model.bundled?dist:path.join(app.getPath('userData'),'speech')
  let child,pending,mode,loading,ready=model.bundled
  const trusted=e=>e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame
  ipcMain.handle('speechModel',async(e,action)=>{
    if(!trusted(e))return null
    if(action==='cancel'){loading?.abort();return null}
    if(loading||!['status','download'].includes(action))return null
    if(!ready){
      loading=new AbortController()
      const download=action==='download'
      try{
        ready=await prepareSmall(smallRoot,model,{
          download,signal:AbortSignal.any([loading.signal,AbortSignal.timeout(15*60*1000)]),
          progress:n=>{if(download&&!win.isDestroyed())win.webContents.send('speechProgress',n)}
        })
      }finally{loading=null}
    }
    return ready?pathToFileURL(smallRoot+path.sep).href:null
  })
  function stop(){
    const old=child
    child=null
    pending?.(null)
    old?.kill()
  }
  function reset(){loading?.abort();stop()}
  win.once('closed',reset)
  win.webContents.on('render-process-gone',reset)
  win.webContents.on('did-start-navigation',reset)
  ipcMain.handle('speechRun',(e,data)=>{
    if(!trusted(e))return null
    if(!data){stop();return null}
    const {audio,language,quality}=data
    if(pending||!['small','tiny'].includes(quality)||![undefined,'russian','english'].includes(language)||
      !(audio instanceof Float32Array)||!audio.length||audio.length>480000||!existsSync(binding))return null
    if(quality==='small'&&!ready)return null
    if(mode!==quality)stop()
    if(!child){
      mode=quality
      const proc=child=utilityProcess.fork(path.join(dist,'speech-native.cjs'),[binding,quality==='small'?smallRoot:dist],{serviceName:'МД Связь · Whisper'})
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
