const {app,BrowserWindow,dialog,ipcMain}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'md-handoff-')))
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
require('../client/main.cjs')
const file=path.resolve('.local',Date.now()+'-continuity.webm')
fs.mkdirSync('.local',{recursive:true})
let saves=0
dialog.showSaveDialog=async()=>{saves++;return {filePath:file}}
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const windows=[]
const run=(w,c)=>w.webContents.executeJavaScript(c,true)
const click=(w,id)=>run(w,'document.getElementById("'+id+'").click()')
async function wait(test,label,ms=55000){
 const end=Date.now()+ms
 do{if(await test())return;await delay(200)}while(Date.now()<end)
 throw Error('timeout '+label)
}
const until=(w,expr)=>wait(()=>run(w,expr),expr)
async function copy(w){
 await click(w,'copy')
 return run(w,'window.copied')
}
async function setup(w,name){
 windows.push(w)
 await until(w,'!!document.querySelector("#create")?.onclick&&!document.querySelector("#create").disabled')
 if(process.env.MD_TEST_INTERNET==='1')await run(w,`
   // Only server-reflexive candidates may cross the simulated networks.
   const clean=s=>s.sdp?{type:s.type,sdp:s.sdp.replace(/^a=candidate:.* typ host.*[\\r\\n]*/gm,'')}:s
   window.RTCPeerConnection=class extends window.RTCPeerConnection {
     constructor(...args){
       super(...args)
       this.addEventListener('icecandidate',event=>{
         if(event.candidate?.type==='host')event.stopImmediatePropagation()
         if(event.candidate?.type==='srflx')console.log('ICE local mapped')
       },true)
     }
     setRemoteDescription(s){return super.setRemoteDescription(clean(s))}
     addIceCandidate(c){
       if(c?.candidate?.includes(' typ host'))return Promise.resolve()
       if(c?.candidate?.includes(' typ srflx'))console.log('ICE remote mapped')
       return super.addIceCandidate(c)
     }
   };true`)
 await run(w,`window.confirm=()=>true;navigator.clipboard.writeText=async s=>window.copied=s
 document.getElementById("name").value="${name}"
 window.requests={mic:0,cam:0,screens:0}
 const devices=navigator.mediaDevices,get=devices.getUserMedia.bind(devices)
 devices.getUserMedia=c=>{requests[c.audio?'mic':'cam']++;return get(c)}
 devices.getDisplayMedia=async()=>{
    requests.screens++
    const c=document.createElement('canvas');c.width=480;c.height=270
    const ctx=c.getContext('2d')
    const timer=setInterval(()=>{ctx.fillStyle='darkgreen';ctx.fillRect(0,0,480,270);ctx.fillStyle='white';ctx.fillText(String(Date.now()),12,40)},100)
    return c.captureStream(10)
 };true`)
}
async function join(name,link,input=link){
 const w=new BrowserWindow({width:1920,height:1180,show:false,webPreferences:{backgroundThrottling:false,preload:path.resolve('client/preload.cjs'),sandbox:true}})
 await w.loadFile(path.resolve('client/index.html'))
 await setup(w,name)
 await run(w,'document.getElementById("link").value='+JSON.stringify(input))
 await click(w,'join')
 await until(w,'!document.getElementById("call").hidden')
 assert.equal(await copy(w),link)
 if(process.env.MD_TEST_INTERNET==='1')assert.match(await run(w,'document.getElementById("status").textContent'),/HyperDHT/)
 return w
}
async function chat(from,to,message){
 const quoted=JSON.stringify(message)
 // Media can arrive before the sender has received all roster updates.
 await until(from,'Number(document.getElementById("count").textContent)>='+String(to.length+1))
 await until(from,'!document.getElementById("send").disabled')
 await run(from,'document.getElementById("draft").value='+quoted)
 await click(from,'send')
 for(const w of [from,...to])await until(w,'document.getElementById("messages").textContent.includes('+quoted+')')
}
async function media(w){
 await until(w,`document.querySelectorAll("article.screen video").length===2 &&
  [...document.querySelectorAll("article video")].filter(v=>v.videoWidth>0).length===3 &&
  document.querySelector("audio")?.srcObject?.getAudioTracks()[0]?.readyState==='live' &&
  !document.getElementById('mic').classList.contains('active') &&
  !document.getElementById('cam').classList.contains('active') &&
  document.getElementById("recorders").textContent.includes("A")`)
}
const size=()=>fs.existsSync(file)?fs.statSync(file).size:0
async function main(){
 for(const k of ['screens','select'])ipcMain.removeHandler(k)
 ipcMain.handle('screens',()=>[1,2].map(n=>({id:'s'+n,name:'Test '+n,image:''})))
 ipcMain.handle('select',()=>true)
 const a=BrowserWindow.getAllWindows()[0]
 await setup(a,'A')
 await click(a,'create')
 await until(a,'!document.getElementById("call").hidden')
 assert(await run(a,'document.getElementById("send").disabled && document.getElementById("attach").disabled'))
 const link=await copy(a)
 const b=await join('B',link,process.env.MD_TEST_INTERNET==='1'?await run(a,'document.getElementById("insideId").textContent.slice(5)'):link)
 await click(a,'mic')
 await click(a,'cam')
 for(let i=0;i<2;i++){
    await click(a,'share')
    await until(a,'document.getElementById("picker").open')
    await run(a,'document.querySelectorAll("#items button")['+i+'].click()')
    await until(a,'document.querySelectorAll("#sources button").length==='+(i+1))
 }
 await click(a,'rec')
 await media(b)
 await chat(a,[b],'before transfer')
 console.log('initial media')
 await wait(()=>size()>5000,'recording starts')
 const before=size()
 await until(a,'!document.querySelector("#transfer").hidden')
 await click(a,'transfer')
 await until(b,'document.querySelector("#status").textContent.startsWith("Вы хост")')
 await until(a,'document.querySelector("#status").textContent.startsWith("Хост участника")')
 await media(b)
 await wait(()=>size()>before+10000,'recording continues')
 assert.equal(await copy(b),link)
 console.log('media and recording after manual handoff')
 const c=await join('C',link)
 await media(c)
 assert.equal(await run(c,'document.getElementById("messages").textContent.includes("before transfer")'),false)
 await chat(b,[a,c],'after transfer')
 console.log('late join with identical invitation')
 await click(c,'leave')
 await until(c,'document.getElementById("call").hidden')
 await until(b,'document.getElementById("next").textContent.endsWith("· A")')
 await until(a,'document.getElementById("next").textContent.endsWith("· вы")')
 const second=size()
 await run(b,'desktop.release()')
 await until(a,'document.querySelector("#status").textContent.startsWith("Вы хост")')
 await until(b,'document.querySelector("#status").textContent.startsWith("Хост участника")')
 await media(b)
 await wait(()=>size()>second+10000,'recording survives outage')
 await chat(a,[b],'after outage')
 assert(await run(b,'document.getElementById("messages").textContent.includes("before transfer")'))
 console.log('group chat survived both handoffs, late join received only new messages')
 assert.equal(await copy(a),link)
 assert.deepEqual(await run(a,'window.requests'),{mic:1,cam:1,screens:2})
 assert.equal(saves,1)
 await click(a,'rec')
 await until(a,'!document.querySelector("#rec").disabled && !document.querySelector("#rec").classList.contains("active")')
 const data=fs.readFileSync(file)
 const magic=Buffer.from('1a45dfa3','hex')
 assert.equal(data.indexOf(magic),0)
 assert.equal(data.lastIndexOf(magic),0)
 assert.ok(data.includes(Buffer.from('V_VP8'))&&data.includes(Buffer.from('A_OPUS')))
 console.log('single WebM with audio and video, bytes',before,second,data.length)
 fs.unlinkSync(file)
 await click(a,'mic');await click(a,'cam')
 await run(a,'for(const b of [...document.querySelectorAll("#sources button")])b.click()')
 await until(b,'!document.querySelector("article video")&&!document.querySelector("audio")')
 console.log('restored devices and both screens stopped')
 for(const w of [b,a]){
   await click(w,'leave')
   await until(w,'document.getElementById("call").hidden')
 }
}
app.on('web-contents-created',(_,wc)=>wc.on('console-message',d=>{if(d.level==='error'||d.message.startsWith('ICE '))console.log(d.message.slice(0,160))}))
async function fail(e){
 console.error(e)
 for(const w of windows){
   try{console.log(await run(w,'[document.querySelector("#notice").textContent,document.querySelector("#messages").textContent,document.querySelector("#next").textContent,document.body.innerText.slice(0,380),[...document.querySelectorAll("video")].map(v=>v.videoWidth),document.querySelector("audio")?.srcObject?.getAudioTracks()[0]?.readyState]'));await run(w,'desktop.release()')}catch{}
 }
 app.exit(1)
}
setTimeout(()=>fail('global timeout'),220000).unref()
app.whenReady().then(main).then(()=>app.quit(),fail)
