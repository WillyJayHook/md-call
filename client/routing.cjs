const {forWindow,reason}=require('./diagnostics.cjs')
const path=require('node:path')
const {announce,discover}=require('./discovery.cjs')
const api=process.env.MD_API
const ws=process.env.MD_WS
if(api||ws){
  if(!api||!ws||(!api.startsWith('https://')&&api!=='http://127.0.0.1:8787')||
    (!ws.startsWith('wss://')&&ws!=='ws://127.0.0.1:7880'))throw Error('Проверьте MD_API и MD_WS')
}
async function backup(room,name){
  if(!api)throw Error('Резерв не настроен')
  const res=await fetch(api+'/join',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({room,name}),signal:AbortSignal.timeout(10000)})
  if(!res.ok)throw Error('API '+res.status)
  return {ws,token:(await res.json()).token,route:'backup'}
}
module.exports=function routing(app,ipcMain,updating=()=>false){
  const os=require('node:os')
  const fs=require('node:fs')
  const sessions=new Map()
  // Bound to a single window, room and pinned host. Never expose the resume
  // credential in the invitation, DHT, participant identity or renderer.
  const credentials=new WeakMap()
  const binary=path.join(app.isPackaged?process.resourcesPath:path.resolve(__dirname,'../.local'),'bin',
    process.platform==='win32'?'livekit-server.exe':'livekit-server')
  const testing=process.env.MD_TEST_LOOPBACK==='1'
  const networks=new Map()
  const forced=testing&&process.env.MD_TEST_INTERNET==='1'
  const online=forced||(!testing&&process.env.MD_INTERNET!=='0')
  const stun=(process.env.MD_STUN||'stun.cloudflare.com:3478').split(',').map(s=>s.trim()).filter(Boolean)
  const addresses=async()=>testing?['127.0.0.1']:(await import('./host.mjs')).interfaces()
  function dispose(session){
    session?.helper?.close()
    session?.unannounce?.()
    session?.standby?.close()
    session?.close?.()
  }
  function closeNetwork(sender){
    const net=networks.get(sender)
    if(!net)return
    networks.delete(sender)
    sender.off('destroyed',net.cleanup)
    sender.off('render-process-gone',net.cleanup)
    sender.off('did-start-navigation',net.cleanup)
    net.close()
  }
  function networkOptions(){
    const opts={}
    if(forced){
      opts.host='127.0.0.1'
      opts.firewalled=false
      opts.bootstrap=JSON.parse(process.env.MD_TEST_BOOTSTRAP)
    }else if(process.env.MD_DHT_BOOTSTRAP)opts.bootstrap=process.env.MD_DHT_BOOTSTRAP.split(',')
    return opts
  }
  const volunteers=new Map()
  function stopVolunteer(sender){
    const node=volunteers.get(sender)
    if(!node)return
    volunteers.delete(sender)
    for(const event of ['destroyed','render-process-gone','did-start-navigation'])sender.off(event,node.cleanup)
    node.close()
  }
  ipcMain.handle('volunteer',({sender},enabled)=>{
    if(enabled===false)stopVolunteer(sender)
    if(enabled===true&&online&&!volunteers.has(sender)){
      const node=require('./community.cjs').volunteer(networkOptions())
      volunteers.set(sender,node)
      node.cleanup=()=>stopVolunteer(sender)
      for(const event of ['destroyed','render-process-gone','did-start-navigation'])sender.once(event,node.cleanup)
    }
    return volunteers.get(sender)?.status()||null
  })
  ipcMain.handle('network',({sender},key,enabled,guest=false,useCommunity=false)=>{
    const {log}=forWindow(sender)
    log('internet',enabled&&online?'enabled':'disabled')
    log('community',enabled&&online&&useCommunity?'enabled':'disabled')
    if(enabled&&networks.get(sender)?.secret===key)return
    closeNetwork(sender)
    if(!online||!enabled)return
    const {deferredInternet}=require('./deferred.cjs')
    const opts=networkOptions()
    const start=()=>{
      const {Internet}=require('./internet.cjs')
      return new Internet(key,opts,forWindow(sender).log)
    }
    const network=guest?deferredInternet(key,start):start()
    network.useCommunity=!!useCommunity
    networks.set(sender,network)
    network.cleanup=()=>closeNetwork(sender)
    sender.once('destroyed',network.cleanup)
    sender.once('render-process-gone',network.cleanup)
    sender.once('did-start-navigation',network.cleanup)
  })
  async function launch(sender,ip,room,name,port=17940){
    const {hostRoom}=await import('./host.mjs')
    const network=networks.get(sender)
    const session=await hostRoom(binary,ip,room,name,port,network?stun:[])
    if(network&&!network.closed){
      let service
      try{service=network.serve(session,'127.0.0.1',session.internalPort)}
      catch(e){session.close();throw e}
      const stop=session.close
      let registration
      session.close=()=>{registration?.close();service.close();stop()}
      session.activate=()=>{
        if(network.useCommunity)registration??=network.registerRoom(session,session.internalPort,volunteers.get(sender)?.publicKey)
        return service.activate()
      }
      session.published=()=>service.published
    }
    return session
  }
  function release(sender){
    const prev=sessions.get(sender)
    sessions.delete(sender)
    prev?.cleanup()
    dispose(prev?.pendingJoin)
    dispose(prev)
  }
  app.on('before-quit',event=>{
    if(event.defaultPrevented)return
    for(const sender of volunteers.keys())stopVolunteer(sender)
    for(const sender of sessions.keys())release(sender)
    for(const sender of networks.keys())closeNetwork(sender)
  })
  ipcMain.handle('checkBackup',async(_,room,name)=>{await backup(room,name)})
  ipcMain.handle('release',e=>{release(e.sender);closeNetwork(e.sender)})
  ipcMain.handle('refreshNetwork',async({sender},ip,key)=>{
    const current=sessions.get(sender)
    if(!current||current.route==='backup'||!(await addresses()).includes(ip))return
    const network=networks.get(sender)
    if(network)network.recent=null
    if(!current.owner)return
    const route=await current.rebind(ip)
    if(route&&sessions.get(sender)===current){
      current.unannounce?.()
      current.unannounce=announce(ip,key,route)
      current.activate?.()
    }
  })
  ipcMain.handle('options',async()=>{
    const ips=await addresses()
    const capacity=ips.length&&fs.existsSync(binary)?
      Math.min(32,os.availableParallelism())*4+Math.min(32,Math.floor(os.totalmem()/2**30)):0
    const windows=process.platform==='win32'&&!testing
    const lanInstalled=windows&&app.isPackaged&&fs.existsSync(path.join(process.resourcesPath,'lan-host.v1'))
    const signature=require('node:crypto').createHash('sha256').update(
      Object.entries(os.networkInterfaces()).flatMap(([name,entries])=>
        entries.filter(e=>!e.internal).map(e=>name+' '+e.address)).sort().join('|')).digest('hex')
    return {signature,backup:!!api,addresses:ips,capacity,online,windows,lanInstalled}
  })
  ipcMain.handle('probe',async({sender},route,room)=>{
    const {checkHost}=await import('./host.mjs')
    const direct=forced?null:await checkHost(route,room)
    const network=networks.get(sender)
    forWindow(sender).log('probe',direct||'unavailable')
    if(direct||!network)return direct
    const state=await network.check(route)
    forWindow(sender).log('check',state||'unavailable')
    if(state)network.recent={route,until:Date.now()+15000}
    return state
  })
  ipcMain.handle('prepare',async({sender},ip)=>{
    const current=sessions.get(sender)
    if(!current||current.owner||current.route==='backup')return null
    if(!ip){
      current.pending=null
      current.standby?.close()
      current.standby=null
      return null
    }
    if(current.standby)return current.standby.route
    if(current.pending)return current.pending
    const pending=(async()=>{
      if(!(await addresses()).includes(ip))return null
      const ports=testing?[17943,17946,17949]:[17940]
      for(const port of ports){
        try{
          const next=await launch(sender,ip,current.room,current.name,port)
          if(sessions.get(sender)!==current||current.pending!==pending){next.close();return null}
          next.park()
          current.standby=next
          return next.route
        }catch(e){if(e.code!=='EADDRINUSE')return null}
      }
      return null
    })()
    current.pending=pending
    try{return await pending}finally{if(current.pending===pending)current.pending=null}
  })
  ipcMain.handle('published',({sender})=>sessions.get(sender)?.published?.()??null)
  ipcMain.handle('discover',async({sender},ip,key,room,participantsOnly=false)=>{
    const {log}=forWindow(sender)
    const begin=Date.now()
    const local=forced?null:await discover(ip,key)
    log('lan',local?'ok':'unavailable',Date.now()-begin)
    if(local)return local
    const network=networks.get(sender)
    const found=await network?.discover()
    const failure={failure:network?.lookupState||'lan'}
    if(found)networks.get(sender).recent={route:found,until:Date.now()+15000}
    if(found)return found
    if(network){
      const participant=await network.discover(true)
      const relay=participant||(network.useCommunity&&await network.communityRoute())
      if(relay){
        network.recent={...relay,until:Date.now()+30000}
        return relay.route
      }
    }
    if(!api||participantsOnly)return failure
    // A lookup must never create a second, empty room on the reserve.
    const response=await fetch(api+'/active',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({room}),signal:AbortSignal.timeout(4500)})
    return response.status===204?'backup':failure
  })
  ipcMain.handle('rollback',({sender})=>{
    const prev=sessions.get(sender)
    if(prev){dispose(prev.pendingJoin);prev.pendingJoin=null}
  })
  ipcMain.handle('commit',({sender},ip,key,allowRelay=false)=>{
    let current=sessions.get(sender)
    if(!current)throw Error('Соединение закрыто')
    if(current.pendingJoin){
      const staged=current.pendingJoin
      current.pendingJoin=null
      release(sender)
      attach(sender,staged)
      current=staged
    }
    current.activate?.()
    const network=networks.get(sender)
    if(allowRelay&&network&&current.relayEndpoint&&!current.relayed&&!current.helper){
      // A single authenticated hop to this session's verified gateway.
      // No addresses, ports or arbitrary forwarding targets supplied by guests.
      try{
        current.helper=network.serve({route:current.route,state:()=>sessions.get(sender)===current?'active':null},
          current.relayEndpoint.host,current.relayEndpoint.port,true)
        current.helper.activate()
      }catch{ /* Hosting a relay is optional. */ }
    }
    if(current.route==='backup')closeNetwork(sender)
    if(current.owner||current.route==='backup'){
      current.unannounce=announce(ip,key,current.route)
    }
  })
  function attach(sender,session){
    sessions.set(sender,session)
    const cleanup=()=>{
      if(sessions.get(sender)===session)release(sender)
      sender.off('destroyed',cleanup)
      sender.off('render-process-gone',cleanup)
      sender.off('did-start-navigation',cleanup)
    }
    sender.once('destroyed',cleanup)
    sender.once('render-process-gone',cleanup)
    sender.once('did-start-navigation',cleanup)
    session.cleanup=cleanup
  }
  ipcMain.handle('join',async({sender},room,name,route,ip,stage=false,mode='auto')=>{
    if(updating())throw Error('Идёт установка обновления')
    const {joinHost}=await import('./host.mjs')
    const {log}=forWindow(sender)
    const enter=async (bridge,credential,kind)=>{
      const begin=Date.now()
      log('transport',kind)
      try{
        const result=await joinHost(route,room,name,bridge,credential)
        log('tls','ok',Date.now()-begin)
        return result
      }catch(error){log('tls',reason(error),Date.now()-begin);throw error}
    }
    const previous=sessions.get(sender)
    const network=networks.get(sender)
    let session,owner=false,tunnel=false
    if(previous?.standby?.route===route&&previous.room===room){
      session=previous.standby
      await session.promote()
      previous.standby=null
      owner=true
    }
    if(!session){
      if(route==='host'){
        if(!(await addresses()).includes(ip))throw Error('Нет сетевого адреса')
        session=await launch(sender,ip,room,name)
        owner=true
      }else if(route==='backup')session=await backup(room,name)
      else{
        const cached=credentials.get(sender)
        const resume=cached?.room===room&&cached.route.split('/')[1]===route.split('/')[1]?cached.resume:
          require('node:crypto').randomBytes(32).toString('hex')
        credentials.set(sender,{room,route,resume})
        const viaDHT=network?.recent?.route===route&&network.recent.until>Date.now()
        if(!forced&&!viaDHT&&mode==='auto'){
          try{session=await enter(null,resume,'lan')}
          catch(e){if(!network)throw e}
        }
        if(!session&&network){
          const through=async peer=>{
            const bridge=await network.bridge(route,peer)
            try{
              session=await enter(bridge,resume,peer?.community?'community':peer?'participant':'direct')
              session.community=!!peer?.community
              session.relayed=!!peer
              tunnel=true
            }catch(e){bridge.close();throw e}
          }
          const hint=viaDHT&&network.recent.peer
          if(!hint&&(mode==='auto'||mode==='direct')){
            try{await through()}catch{ /* Try a meeting participant next. */ }
          }
          if(!session&&!hint?.community&&mode!=='community'){
            const peer=hint||(await network.discover(true,route))?.peer
            if(peer)try{await through(peer)}catch{ /* Try a volunteer next. */ }
          }
          if(!session&&network.useCommunity){
            const peer=hint?.community?hint:(await network.communityRoute(route))?.peer
            if(peer)await through(peer)
          }
        }
        if(!session)throw Error('Маршрут недоступен')
      }
    }
    if(sender.isDestroyed()||sessions.get(sender)!==previous){session.close?.();throw Error('Окно закрыто')}
    Object.assign(session,{room,name,owner})
    if(stage&&previous){
      dispose(previous.pendingJoin)
      previous.pendingJoin=session
    }else{
      release(sender)
      attach(sender,session)
    }
    return {ws:session.ws,token:session.token,route:session.route,owner,tunnel,community:!!session.community,relayed:!!session.relayed,mediaPort:session.mediaPort,
      iceServers:network&&session.route!=='backup'?[{urls:stun.map(addr=>'stun:'+addr)}]:[]}
  })
  return ()=>sessions.size>0
}
