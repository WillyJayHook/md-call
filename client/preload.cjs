const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('desktop',Object.fromEntries(
 ['lastRecording','recordingPart','calendarRead','calendarWrite','saveLocal','network','discover','commit','rollback','prepare','probe','checkBackup','release','options','join','screens','select','begin','append','finish'].map(k=>[k,(...args)=>ipcRenderer.invoke(k,...args)])))
