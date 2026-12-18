// Run with node tests/call-ui.cjs. Two isolated desktop profiles, local DHT.
const {mkdtempSync,writeFileSync,readFileSync,existsSync}=require('node:fs')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {spawn}=require('node:child_process')
const assert=require('node:assert/strict')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const testnet=require('hyperdht/testnet.js')
async function runPair(){
 const network=await testnet(6)
 const folder=mkdtempSync(path.join(tmpdir(),'md-call-pair-'))
 const children=['caller','recipient'].map(role=>spawn(require('electron'),[__filename],{
   env:{...process.env,MD_PAIR_FOLDER:folder,MD_PAIR_ROLE:role,MD_TEST_LOOPBACK:'1',MD_TEST_INTERNET:'1',
     MD_STUN:'127.0.0.1:3478',MD_TEST_BOOTSTRAP:JSON.stringify(network.bootstrap)},stdio:'inherit'
 }))
 try{await Promise.all(children.map(p=>new Promise((resolve,reject)=>p.once('exit',code=>code===0?resolve():reject(Error('Client failed'))))))}
 finally{for(const child of children)if(child.exitCode===null)child.kill();await network.destroy()}
 console.log('PASS two isolated clients, incoming decline, cancel, answer, media')
}
async function client(){
 const {app,BrowserWindow}=require('electron')
 const dir=process.env.MD_PAIR_FOLDER,role=process.env.MD_PAIR_ROLE,caller=role==='caller'
 app.setPath('userData',mkdtempSync(path.join(dir,role)))
 for(const f of ['use-fake-device-for-media-stream','use-fake-ui-for-media-stream'])app.commandLine.appendSwitch(f)
 app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
 require('../client/main.cjs')
 await app.whenReady()
 const w=BrowserWindow.getAllWindows()[0]
 const run=expr=>w.webContents.executeJavaScript(expr,true)
 const click=id=>run('document.getElementById("'+id+'").click()')
 const until=async(expr,ms=55000)=>{
   const end=Date.now()+ms
   while(Date.now()<end){if(await run(expr))return;await delay(200)}
   throw Error(role+' '+expr+' '+await run('["error","phonePhase","orgHint","orgStatus","status"].map(id=>document.getElementById(id).textContent).join(" ")'))
 }
 const snap=async label=>{await delay(300);writeFileSync(path.join(dir,label+'.png'),(await w.webContents.capturePage()).resize({width:820}).toPNG())}
 const idfile=path.join(dir,'id')
 await until('document.querySelector("#create:enabled")!==null')
 await run('navigator.clipboard.writeText=async v=>window.testID=v;document.getElementById("eligible").checked=false;document.getElementById("name").value="'+(caller?'Анна':'Денис')+'";true')
 await click('orgOpen')
 if(caller){
   await click('org-create')
   await until('!document.getElementById("orgMembers").hidden')
   await click('orgCopy')
   await until('!!window.testID')
   writeFileSync(idfile,await run('window.testID'),{mode:0o600})
   console.log('test images',dir)
 }else{
   for(let i=0;i<200&&!existsSync(idfile);i++)await delay(200)
   await run('document.getElementById("orgInput").value='+JSON.stringify(readFileSync(idfile,'utf8')))
   await click('org-join')
 }
 await until('!document.getElementById("orgMembers").hidden')
 const incoming='document.getElementById("phoneDialog").open&&!document.getElementById("phoneAnswer").hidden'
 const phase=label=>'document.getElementById("phoneDialog").open&&document.getElementById("phonePhase").textContent==="'+label+'"'
 const dial=async()=>{
   await until('!!document.querySelector(".memberCall:enabled")')
   await run('document.querySelector(".memberCall").click()')
 }
 const idle='!document.getElementById("phoneDialog").open'
 if(caller){
   await until('!!document.querySelector(".memberCall:enabled")')
   for(let i=0;i<200&&!existsSync(path.join(dir,'hidden'));i++)await delay(100)
   assert(existsSync(path.join(dir,'hidden')))
   await snap('list')
   await dial()
   await until(phase('Вызов отклонён'))
   await click('phoneReject');await delay(2500)
   await dial();await until(phase('Идёт вызов…'))
   await delay(500);await click('phoneReject')
   await until(idle);await delay(2800)
   await dial()
 }else{
   await run('document.getElementById("organization").close()')
   await click('preCam')
   await until('!!document.querySelector("#preview video")')
   await run('window.previewTest=document.querySelector("#preview video").srcObject.getVideoTracks()[0];true')
   w.close()
   await until('window.previewTest.readyState==="ended"')
   assert(!w.isVisible())
   app.emit('activate')
   assert(w.isVisible())
   w.close()
   assert(!w.isVisible())
   writeFileSync(path.join(dir,'hidden'),'ok')
   await until(incoming)
   assert(w.isVisible())
   assert(await run('document.getElementById("call").hidden&&!document.querySelector("audio,video")'))
   await snap('incoming');await click('phoneReject')
   await until(phase('Вызов отменён'));await click('phoneReject')
   w.close()
   assert(!w.isVisible())
   await until(incoming)
   assert(w.isVisible())
   await click('phoneAnswer')
 }
 await until(idle+'&&!document.getElementById("call").hidden&&document.getElementById("count").textContent==="2"',105000)
 assert(await run('document.getElementById("status").textContent.includes("E2EE")'))
 if(caller){
   const {dialog}=require('electron')
   const original=dialog.showMessageBox
   try{
     let confirms=0
     dialog.showMessageBox=async()=>({response:confirms++})
     w.close();await delay(250);assert(w.isVisible())
     w.close();await delay(250);assert(!w.isVisible())
     assert.equal(confirms,2)
     app.emit('activate')
   }finally{dialog.showMessageBox=original}
   await click('mic')
   for(let i=0;i<150&&!existsSync(path.join(dir,'media'));i++)await delay(200)
   assert(existsSync(path.join(dir,'media')))
   await until('document.getElementById("count").textContent==="1"')
 }else{
   await until('document.querySelector("audio")?.srcObject?.getAudioTracks()[0]?.readyState==="live"')
   writeFileSync(path.join(dir,'media'),'ok')
 }
 const history=await run('desktop.diagnostics("read").then(d=>d.events.filter(e=>e.stage==="orgCall"))')
 assert(history.some(e=>e.state==='connected'))
 assert(!/Анна|Денис|org-|mdcall:/.test(JSON.stringify(history)))
 await click('leave');await until('document.getElementById("call").hidden')
 w.close()
 assert(!w.isVisible())
 const timeout=setTimeout(()=>app.exit(1),5000)
 w.once('closed',()=>clearTimeout(timeout))
 app.quit()
}
if(process.versions.electron)client().catch(e=>{console.error(e);require('electron').app.exit(1)})
else runPair().catch(e=>{console.error(e);process.exitCode=1})
