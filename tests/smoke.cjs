const {app,BrowserWindow,dialog}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
const file=path.resolve('.local',Date.now()+'.webm')
fs.mkdirSync('.local',{recursive:true})
dialog.showSaveDialog=async()=>({filePath:file})
app.on('web-contents-created',(_,wc)=>wc.on('console-message', (d)=>{if(d.level!=='debug')console.log(d.message.slice(0,200))}))
require('../client/main.cjs')
const {ipcMain}=require('electron')
app.whenReady().then(()=>{
 for(const k of ['screens','select'])ipcMain.removeHandler(k)
 ipcMain.handle('screens',()=>[1,2].map(n=>({id:String(n),name:'Test '+n,image:''})))
 ipcMain.handle('select',()=>true)
})
setTimeout(()=>app.exit(2),170000)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function run(){
 const a=BrowserWindow.getAllWindows()[0]
 const b=new BrowserWindow({width:1920,height:1180,show:false,webPreferences:{backgroundThrottling:false,preload:path.resolve('client/preload.cjs'),sandbox:true}})
 const js=(w,c)=>w.webContents.executeJavaScript(c,true)
 const wait=async(w,c)=>{for(let i=0;i<175;i++){if(await js(w,c))return;await delay(200)}throw Error(c+' timeout '+await js(w,'document.body.innerText'))}
 await b.loadFile(path.resolve('client/index.html'))
 await wait(a,'!document.querySelector("#create").disabled')
 await js(a,'document.querySelector("#name").value="A";document.querySelector("#create").click()')
 await wait(a,'!document.querySelector("#call").hidden')
 const invite=await js(a,'window.copied="";navigator.clipboard.writeText=async s=>window.copied=s;document.querySelector("#copy").click();window.copied')
 const join=async val=>{await js(b,'document.querySelector("#name").value="B";document.querySelector("#link").value='+JSON.stringify(val)+';document.querySelector("#join").click()');await wait(b,'!document.querySelector("#call").hidden')}
 if(!invite.includes('?via=127.0.0.1/'))throw Error('local host missing')
 const {joinHost}=await import('../client/host.mjs')
 const bad='127.0.0.1/'+'0'.repeat(64)
 const roomId=invite.split('?')[0].split('/').pop()
 await require('node:assert/strict').rejects(joinHost(bad,roomId,'Test'),/Сертификат/)
 console.log('incorrect certificate blocked')
 await join(invite)
 await js(a,'document.querySelector("#cam").click();document.querySelector("#mic").click()')
 await wait(b,'document.querySelector("video")?.videoWidth>0 && !!document.querySelector("audio")')
 console.log('media received')
 for(const w of [a,b]){
   await js(w,`navigator.mediaDevices.getDisplayMedia=async()=>{
     const c=document.createElement('canvas');c.width=640;c.height=360
     const ctx=c.getContext('2d')
     setInterval(()=>{ctx.fillStyle='navy';ctx.fillRect(0,0,640,360);ctx.fillStyle='white';ctx.fillText(String(Date.now()),12,40)},100)
     return c.captureStream(10)
   };true`)
   for(let i=0;i<(w===a?2:1);i++){
     await js(w,'document.querySelector("#share").click()')
     await wait(w,'document.querySelector("#picker").open')
     await js(w,'document.querySelectorAll("#items button")['+i+'].click()')
     await wait(w,'document.querySelectorAll("#sources button").length==='+ (i+1))
   }
 }
 await wait(a,'[...document.querySelectorAll(".screen video")].filter(v=>v.videoWidth).length===3')
 console.log('3 screens received')

 await js(b,'document.querySelector("#rec").click()')
 await wait(a,'document.querySelector("#recorders").textContent.includes("B")')
 await wait(b,'document.querySelector("#rec").classList.contains("active")&&!document.querySelector("#rec").disabled')
 const limit=Date.now()+15000
 while((!fs.existsSync(file)||fs.statSync(file).size<5000)&&Date.now()<limit)await delay(200)
 await js(b,'document.querySelector("#rec").click()')
 await wait(b,'!document.querySelector("#rec").disabled')
 console.log('recording',fs.statSync(file).size)
 if(fs.statSync(file).size<5000)throw Error('short recording')
 fs.unlinkSync(file)
 await js(b,'document.querySelector("#leave").click()')
 await wait(b,'document.querySelector("#call").hidden')
 await join(invite.split('#')[0]+'#'+'0'.repeat(64))
 await wait(b,'!!document.querySelector("video")')
 await delay(2200)
 if(await js(b,'document.querySelector("video").videoWidth'))throw Error('wrong key decoded')
 console.log('wrong key blocked')
 if(process.env.MD_TEST_BACKUP==='1'){
   await js(b,'document.querySelector("#leave").click()')
   await wait(b,'document.querySelector("#call").hidden')
   if(process.env.MD_TEST_LOSS==='1')await js(b,'document.querySelector("#eligible").checked=false')
   await join(invite)
   await wait(b,'document.querySelector("video")?.videoWidth>0')
   if(process.env.MD_TEST_LOSS==='1')await js(a,'desktop.release()')
   else await js(a,'window.confirm=()=>true;document.querySelector("#move").click()')
   for(const w of [a,b])await wait(w,'document.querySelector("#status").textContent.startsWith("Резерв")&&document.querySelector("#count").textContent.includes("2")')
   await wait(b,'document.querySelector("article:not(.screen) video")?.videoWidth>0 && document.querySelectorAll(".screen video").length===2 && !!document.querySelector("audio")')
   if(await js(a,'document.querySelector("#copy").click();window.copied')!==invite)throw Error('invitation changed on backup')
   await js(b,'document.querySelector("#leave").click()')
   await wait(b,'document.querySelector("#call").hidden')
   await join(invite)
   await wait(b,'document.querySelector("#status").textContent.startsWith("Резерв") && !!document.querySelector("audio")')
   console.log('backup migration and late join confirmed')
 }
 for(const w of [b,a]){
   await js(w,'document.querySelector("#leave").click()')
   await wait(w,'document.querySelector("#call").hidden')
 }

}
app.whenReady().then(run).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)})
