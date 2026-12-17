const {app,ipcMain,BrowserWindow}=require('electron')
const {mkdtempSync,writeFileSync,mkdirSync}=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
app.setPath('userData',mkdtempSync(path.join(require('node:os').tmpdir(),'md-updates-')))
process.env.MD_TEST_LOOPBACK='1'
require('../client/main.cjs')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
  const w=BrowserWindow.getAllWindows()[0]
  const run=expr=>w.webContents.executeJavaScript(expr,true)
  const click=id=>run('document.getElementById("'+id+'").click()')
  async function until(code){
    for(let i=0;i<100;i++){if(await run(code))return;await delay(100)}
    throw Error(code)
  }
  await until('document.getElementById("updateState").textContent.startsWith("Версия")')
  ipcMain.removeHandler('updates')
  let checks=0,installs=0
  const send=(phase,progress)=>w.webContents.send('updateStatus',{phase,progress,current:'0.4.0',version:'0.5.0'})
  ipcMain.handle('updates',(_,action)=>{
    if(action==='check'){checks++;send('loading',32);return {phase:'loading',progress:32}}
    if(action==='install'){installs++;send('installing');return {phase:'manual',version:'0.5.0'}}
    return {phase:'idle',packaged:true,current:'0.4.0'}
  })
  const load=()=>w.loadFile(path.resolve('client/index.html'))
  await load()
  await until('document.getElementById("updateMeter").value===32')
  assert.equal(checks,1)
  send('ready')
  await until('!document.getElementById("restartUpdate").hidden')
  await delay(350)
  mkdirSync('.local',{recursive:true})
  writeFileSync('.local/updates-preview.png',(await w.webContents.capturePage()).resize({width:840}).toPNG())
  await run('window.alert=()=>{};document.getElementById("progress").hidden=false')
  await click('restartUpdate')
  assert.equal(installs,0)
  await run('document.getElementById("progress").hidden=true;document.getElementById("transcript").value="draft";window.confirm=()=>false;true')
  await click('restartUpdate')
  assert.equal(installs,0)
  await run('document.getElementById("transcript").value=""')
  await click('restartUpdate')
  await until('document.getElementById("restartUpdate").textContent.includes("DMG")')
  assert.equal(installs,1)
  await click('autoUpdates')
  await load()
  await until('document.getElementById("updateState").textContent.startsWith("Версия")')
  assert.equal(checks,1)
  await click('updateAction')
  await until('document.getElementById("updateMeter").value===32')
  assert.equal(checks,2)
  console.log('PASS updater UI, startup, opt-out, manual check and busy guards')
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
