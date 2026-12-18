const {app,safeStorage,ipcMain}=require('electron')
const {readFile,writeFile,rename}=require('node:fs/promises')
const path=require('node:path')
const org=require('./organization.cjs')
module.exports=function workspace(win,busy){
  const file=path.join(app.getPath('userData'),'workspace.v1')
  let state,node,serial=Promise.resolve(),lastRefresh=0,closed=false
  function notify(event){
    if(closed||win.isDestroyed())return
    require('./diagnostics.cjs').forWindow(win.webContents).log('orgCall',event.type)
    if(event.type==='incoming'){
      if(win.isMinimized())win.restore()
      if(!win.isVisible())win.showInactive()
      if(!win.isFocused())win.flashFrame(true)
      if(process.env.MD_TEST_LOOPBACK!=='1')require('electron').shell.beep()
    }else win.flashFrame(false)
    win.webContents.send('orgCall',{...event,localName:state.name})
  }
  const stop=()=>{node?.close();node=null}
  win.once('closed',()=>{closed=true;stop()})
  win.webContents.on('render-process-gone',stop)
  win.webContents.on('did-start-navigation',stop)
  async function load(){
    if(state)return
    try{
      const data=await readFile(file)
      const plain=safeStorage.decryptStringAsync?(await safeStorage.decryptStringAsync(data)).result:safeStorage.decryptString(data)
      state=JSON.parse(plain)
    }catch(e){if(e.code!=='ENOENT')throw e;state={room:'',org:'',name:''}}
  }
  async function save(change){
    const next={...state,...change}
    const value=JSON.stringify(next)
    const data=safeStorage.encryptStringAsync?await safeStorage.encryptStringAsync(value):safeStorage.encryptString(value)
    await writeFile(file+'.tmp',data,{mode:0o600})
    await rename(file+'.tmp',file)
    state=next
  }
  async function run(action,value,enabled){
    await load()
    if(closed)throw Error()
    if(action==='room'||action==='rotate'){
      if(!state.room||action==='rotate'){
        const {newMeeting}=await import('./invite.mjs')
        await save({room:(await newMeeting()).id})
      }
      return state.room
    }
    const name=typeof value?.name==='string'?value.name.trim().slice(0,48):''
    if(action==='create'||action==='join'){
      const id=action==='create'?org.newId():value?.id
      if(!name||!org.valid(id)||state.org)throw Error()
      await save({org:id,name})
    }
    if(action==='leave'){await save({org:'',name:''});stop()}
    if(action==='rename'&&state.org&&name&&name!==state.name){
      await save({name});node?.rename(name)
    }
    const testing=process.env.MD_TEST_LOOPBACK==='1'
    const allowed=enabled===true&&process.env.MD_INTERNET!=='0'&&(!testing||process.env.MD_TEST_INTERNET==='1')
    if(!allowed||!state.org||closed)stop()
    else if(!node){
      const options=testing?{host:'127.0.0.1',firewalled:false,bootstrap:JSON.parse(process.env.MD_TEST_BOOTSTRAP)}:
        process.env.MD_DHT_BOOTSTRAP?{bootstrap:process.env.MD_DHT_BOOTSTRAP.split(',')}:{}
      node=org.presence(state.org,state.name,options,{notify,busy})
    }
    if(action==='refresh'&&Date.now()-lastRefresh>4000){lastRefresh=Date.now();node?.refresh()}
    return {id:state.org,name:state.name,enabled:!!node,...node?.status()}
  }
  ipcMain.handle('callMember',(e,action,ref,id)=>{
    if(closed||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)return false
    return node?.command(action,ref,id)??false
  })
  ipcMain.handle('workspace',(e,...args)=>{
    if(closed||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('Invalid sender')
    serial=serial.then(()=>run(...args)).catch(()=>null)
    return serial
  })
}
