const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(
 ['speechRun','speechModel','callMember','workspace','diagnostics','updates','lastRecording','recordingPart','calendarRead','calendarWrite','saveLocal','network','volunteer','refreshNetwork','discover','published','commit','rollback','prepare','probe','checkBackup','release','options','join','screens','select','begin','append','finish'].map(k=>[k,(...args)=>ipcRenderer.invoke(k,...args)])))
contextBridge.exposeInMainWorld('watchSpeechProgress',fn=>{ipcRenderer.on('speechProgress',(_,n)=>fn(n))})
contextBridge.exposeInMainWorld('watchUpdates',callback=>{ipcRenderer.on('updateStatus',(_,data)=>callback(data))})
contextBridge.exposeInMainWorld('connectionEvent',(stage,state)=>ipcRenderer.send('connectionEvent',stage,state))
contextBridge.exposeInMainWorld('onHidePreview',fn=>{ipcRenderer.on('hidePreview',()=>fn())})
contextBridge.exposeInMainWorld('watchCalls',fn=>{ipcRenderer.on('orgCall',(_,data)=>fn(data))})
