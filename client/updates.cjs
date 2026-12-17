const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const policy=require('./update-policy.cjs')
const {install}=require('./update-install.cjs')

async function json(url){
  const res=await fetch(url,{headers:{'User-Agent':'MDCall-updates'},signal:AbortSignal.timeout(20000)})
  if(url===policy.latest&&res.status===404)return null
  if(!res.ok||!res.url.startsWith('https://'))throw Error('Release unavailable')
  const parts=[]
  let total=0
  for await(const part of res.body){
    if((total+=part.length)>512*1024)throw Error('Release data too large')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString())
}

// An isolated, non-persistent Chromium session keeps the OS download protections.
function download(session,asset,file,progress){
  const channel=session.fromPartition('mdcall-release')
  return new Promise((resolve,reject)=>{
    let item,done=false
    const finish=error=>{
      if(done)return
      done=true
      clearTimeout(timer)
      channel.removeListener('will-download',begin)
      if(error)reject(error)
      else resolve()
    }
    const timer=setTimeout(()=>{item?.cancel();finish(Error('Download timed out'))},15*60*1000)
    function begin(event,value){
      if(value.getURLChain()[0]!==asset.url||value.getURLChain().some(u=>!u.startsWith('https://'))){
        event.preventDefault()
        return finish(Error('Unexpected download'))
      }
      item=value
      item.setSavePath(file)
      item.on('updated',()=>{
        const n=item.getReceivedBytes()
        if(n>asset.size)item.cancel()
        else progress(Math.floor(n*100/asset.size))
      })
      item.once('done',(_,state)=>finish(state==='completed'?null:Error('Incomplete download')))
    }
    channel.once('will-download',begin)
    try{channel.downloadURL(asset.url)}catch(e){finish(e)}
  })
}

async function check({current,target,folder,read=json,transfer,notify}){
  const version=policy.release(await read(policy.latest),current)
  if(!version)return null
  const manifest=await read(policy.base+'v'+version+'/'+policy.index)
  const asset=policy.select(manifest,version,target)
  const file=path.join(folder,asset.name)
  await fs.mkdir(folder,{recursive:true,mode:0o700})
  if(!await policy.matches(file,asset).catch(()=>false)){
    const temp=await fs.mkdtemp(path.join(folder,'.partial-'))
    const partial=path.join(temp,asset.name)
    try{
      notify(version,0)
      await transfer(asset,partial,n=>notify(version,n))
      if(!await policy.matches(partial,asset))throw Error('Corrupt download')
      await fs.rename(partial,file)
    }finally{await fs.rm(temp,{recursive:true,force:true}).catch(()=>{})}
  }
  return {asset,file}
}

function setup(electron,win,busy){
  const {app,ipcMain,session}=electron
  const current=app.getVersion()
  const folder=path.join(app.getPath('userData'),'release-cache')
  let ready,state={current,phase:'idle'},running=false,installing=false
  const publish=(phase,version,progress)=>{
    state={current,phase,version,progress}
    if(!win.isDestroyed())win.webContents.send('updateStatus',state)
  }
  const run=async()=>{
    if(running||installing||ready)return state
    running=true
    publish('checking')
    try{
      ready=await check({current,target:policy.suffix(process.platform,process.arch,parseInt(os.release(),10)),folder,
        transfer:(...args)=>download(session,...args),
        notify:(version,n)=>{if(state.progress!==n)publish('loading',version,n)}})
      if(ready)publish('ready',ready.asset.version)
      else publish('current')
    }catch{publish('error')}
    finally{running=false}
    return state
  }
  ipcMain.handle('updates',async(e,action)=>{
    if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('Invalid sender')
    if(action==='check')return run()
    if(action==='install'&&ready&&!installing&&!busy()&&app.isPackaged){
      installing=true
      publish('installing',ready.asset.version)
      try{
        const result=await install(electron,ready.file,ready.asset,busy)
        if(result==='manual')publish('manual',ready.asset.version)
      }catch{ready=null;publish('failed')}
      finally{installing=false}
    }
    return {...state,packaged:app.isPackaged}
  })
  // Only remove files from our dedicated cache after a successful upgrade.
  fs.readdir(folder).then(async names=>{
    for(const name of names){
      const match=/^MDCall-(\d+\.\d+\.\d+)-(?:Windows-x64\.exe|(?:macOS12-)?Mac-(?:Intel|AppleSilicon)\.dmg)$/.exec(name)
      if(match&&(current===match[1]||policy.newer(current,match[1])))await fs.unlink(path.join(folder,name)).catch(()=>{})
    }
  }).catch(()=>{})
  return ()=>installing
}
module.exports={setup,check,download}
