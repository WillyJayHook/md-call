const {app,BrowserWindow}=require('electron')
const path=require('node:path')
const assert=require('node:assert/strict')
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
require('../client/main.cjs')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const windows=[]
const run=(w,c)=>w.webContents.executeJavaScript(c,true)
const click=(w,id)=>run(w,'document.getElementById("'+id+'").click()')
const get=(w,id)=>run(w,'document.getElementById("'+id+'").textContent')
async function wait(test,label,ms=38000){
 const end=Date.now()+ms
 do{if(await test())return;await delay(250)}while(Date.now()<end)
 throw Error('timeout '+label)
}
async function dump(){
 for(const w of windows)console.log(await run(w,'document.body.innerText.slice(0,320)'))
}
async function copy(w){
 await click(w,'copy')
 return run(w,'window.copied')
}
async function main(){
 const a=BrowserWindow.getAllWindows()[0]
 windows.push(a)
 setTimeout(async()=>{
   console.error('timeout')
   await Promise.allSettled(windows.map(w=>run(w,'desktop.release()')))
   app.exit(1)
 },220000).unref()
 for(const name of ['B','C']){
   const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,preload:path.resolve('client/preload.cjs'),sandbox:true}})
   windows.push(w)
   await w.loadFile(path.resolve('client/index.html'))
 }
 const [,b,c]=windows
 for(const [idx,w]of windows.entries()){
   await wait(()=>run(w,'!document.getElementById("create").disabled'),'app ready')
   await run(w,'window.confirm=()=>true;navigator.clipboard.writeText=async s=>window.copied=s;document.getElementById("name").value="'+('ABC'[idx])+'"')
 }
 await click(a,'create')
 await wait(()=>run(a,'!document.getElementById("call").hidden'),'host')
 const link=await copy(a)
 const code=await get(a,'code')
 for(const w of [b,c]){
   await run(w,'document.getElementById("link").value='+JSON.stringify(link))
   await click(w,'join')
   await wait(()=>run(w,'!document.getElementById("call").hidden'),'join')
 }
 await wait(async()=> (await get(a,'next')).includes('→'),'two candidates')
 await click(a,'transfer')
 async function leader(group,exclude){
   let host
   await wait(async()=>{
    const active=[]
    for(const w of group){
      if((await get(w,'status')).includes('Резерв'))throw Error('unexpected backup')
      if(!((await get(w,'count')).endsWith(String(group.length))))return false
      if((await get(w,'status')).startsWith('Вы хост'))active.push(w)
    }
    host=active[0]
    return active.length===1&&host!==exclude&&!(await run(host,'document.getElementById("transfer").hidden'))
   },'new leader')
   const current=await copy(host)
   assert.equal(current,link)
   for(const w of group){
     assert.equal(await get(w,'code'),code)
     assert.equal(await copy(w),current)
   }
   await click(host,'cam')
   await wait(async()=>run(group.find(w=>w!==host),'!!document.querySelector("video")?.videoWidth'),'media after transfer')
   return host
 }
 let next=await leader(windows,a)
 console.log('manual transfer passed')
 await wait(async()=> (await get(next,'next')).includes('→'),'standbys restored')
 // Kill the primary and the first standby together. The former standby
 // participant must stay in the call and reconnect to the second candidate.
 await wait(async()=>{
   for(const w of windows)if(!(await get(w,'next')).includes('→'))return false
   return true
 },'all participants know both routes')
 const names=(await get(next,'next')).split(' · ')[1].split(' → ')
 const [first,second]=names.map(n=>windows['ABC'.indexOf(n)])
 assert.ok(first&&second&&first!==second)
 await Promise.all([run(first,'desktop.prepare(null)'),run(next,'desktop.release()')])
 next=await leader(windows,next)
 assert.equal(next,second)
 console.log('simultaneous loss of host and first standby passed')
 await wait(async()=> (await get(next,'next')).includes('→'),'second pool restored')
 await click(next,'leave')
 await wait(()=>run(next,'document.getElementById("call").hidden'),'host exit')
 const group=windows.filter(w=>w!==next)
 const last=await leader(group,next)
 console.log('planned exit passed')
 await delay(1800)
 await run(last,'desktop.release()')
 const final=await leader(group,last)
 console.log('host loss passed')
 for(const w of [...group.filter(w=>w!==final),final]){
   await click(w,'leave')
   await wait(()=>run(w,'document.getElementById("call").hidden'),'leave')
 }
}
app.on('web-contents-created',(_,wc)=>wc.on('console-message',d=>{if(d.level==='error')console.log(d.message.slice(0,160))}))
app.whenReady().then(main).then(()=>app.quit(),async e=>{console.error(e);await dump();for(const w of windows)await run(w,'desktop.release()');app.exit(1)})
