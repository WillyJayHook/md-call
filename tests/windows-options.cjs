// Run with Electron on any desktop. Simulate only the installer status IPC.
const {app,ipcMain,BrowserWindow}=require('electron')
const {mkdtempSync}=require('node:fs')
const {tmpdir}=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
app.setPath('userData',mkdtempSync(path.join(tmpdir(),'md-options-')))
require('../client/main.cjs')
let lanInstalled=false
ipcMain.removeHandler('options')
ipcMain.handle('options',()=>({windows:true,lanInstalled,online:true,addresses:['127.0.0.1'],capacity:32}))
app.whenReady().then(async()=>{
 const w=BrowserWindow.getAllWindows()[0]
 const run=expr=>w.webContents.executeJavaScript(expr,true)
 async function check(expected){
   await w.loadFile(path.resolve('client/index.html'))
   for(let i=0;i<100;i++){
     if(await run('!!document.querySelector("#eligible").onchange'))break
     await new Promise(resolve=>setTimeout(resolve,100))
   }
   assert.equal(await run('!!document.querySelector("#eligible").onchange'),true)
   assert.equal(await run('document.querySelector("#eligible").checked'),expected)
   const hint=await run('document.getElementById("hostHint").textContent')
   assert.match(hint,lanInstalled?/Установщик/:/LiveKit/)
 }
 await check(false)
 await run('document.querySelector("#eligible").click()')
 await check(true)
 await run('localStorage.removeItem("windowsStandby")')
 lanInstalled=true
 await check(true)
 await run('document.querySelector("#eligible").click()')
 await check(false)
 console.log('PASS Windows standby defaults and explicit choices')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
