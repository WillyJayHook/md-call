const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(
 ['workspace','diagnostics','updates','lastRecording','recordingPart','calendarRead','calendarWrite','saveLocal','network','volunteer','refreshNetwork','discover','published','commit','rollback','prepare','probe','checkBackup','release','options','join','screens','select','begin','append','finish'].map(k=>[k,(...args)=>ipcRenderer.invoke(k,...args)])))
contextBridge.exposeInMainWorld('watchUpdates',callback=>{ipcRenderer.on('updateStatus',(_,data)=>callback(data))})
contextBridge.exposeInMainWorld('connectionEvent',(stage,state)=>ipcRenderer.send('connectionEvent',stage,state))
