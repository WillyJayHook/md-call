const {reason}=require('./diagnostics.cjs')
// The DHT carries rendezvous and a Noise connection to a single pinned
// gateway. A participant may forward the pinned TLS stream one hop.
const DHT=require('hyperdht')
const net=require('node:net')
const {once}=require('node:events')
const {createHmac,timingSafeEqual}=require('node:crypto')
const validRoute=s=>typeof s==='string'&&/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?::1794[369])?\/[a-f0-9]{64}$/.test(s)
const derive=(secret,tag)=>createHmac('sha256',Buffer.from(secret,'hex')).update('md.internet.v1/'+tag).digest()
const identity=(secret,route)=>DHT.keyPair(derive(secret,'host/'+route))
const proof=(secret,s,mode)=>derive(secret,mode+'/'+s.handshakeHash.toString('hex'))
function track(set,s){
  set.add(s)
  s.once('close',()=>set.delete(s))
  s.on('error',()=>s.destroy())
  return s
}
function pipe(a,b){
  a.once('close',()=>b.destroy())
  b.once('close',()=>a.destroy())
  a.pipe(b)
  b.pipe(a)
}
function timeout(promise,ms,onTimeout){
  let timer
  return Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>{onTimeout?.();reject(Error('Истекло время поиска узла'))},ms)
  })]).finally(()=>clearTimeout(timer))
}
function first(s,event){
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{s.off(event,success);s.off('close',fail)}
    const success=value=>{cleanup();resolve(value)}
    const fail=()=>{cleanup();reject(Error('Узел недоступен'))}
    s.once(event,success);s.once('close',fail)
  })
}
class Internet {
  constructor(secret,options={},log=()=>{}){
    this.log=log
    if(!/^[a-f0-9]{64}$/.test(secret))throw Error('Неверный ключ поиска')
    this.secret=secret
    this.topic=derive(secret,'active')
    this.dht=new DHT({...options,ephemeral:true})
    this.dht.on('error',err=>this.log('dht',reason(err)))
    this.dht.on('network-change',()=>this.log('dht','changed'))
    this.sockets=new Set()
    this.services=new Set()
    this.hints=new Map()
    this.warm=new Map()
    this.closed=false
  }
  serve(session,ip,port,helper=false){
    const {secret,dht}=this
    const topic=helper?derive(secret,'helpers'):this.topic
    const pair=helper?DHT.keyPair():identity(secret,session.route)
    const sockets=new Set()
    let closed=false,timer,announcing=false,activated=false,published=false
    const server=dht.createServer({accept:()=>!closed&&sockets.size<(helper?16:256)},s=>{
      track(sockets,s)
      const expiry=setTimeout(()=>s.destroy(),5000)
      s.once('close',()=>clearTimeout(expiry))
      s.once('data',data=>{
        clearTimeout(expiry)
        if(data.length!==33||!timingSafeEqual(data.subarray(1),proof(secret,s,data[0])))return s.destroy()
        const state=session.state()
        this.log('hostGateway',data[0]===1?'peer':'connected')
        if(!state)return s.destroy()
        if(data[0]===1){
          const response={route:session.route,state}
          if(helper)response.auth=derive(secret,'helper/'+s.handshakeHash.toString('hex')+'/'+session.route).toString('hex')
          if(state!=='active')return s.end(JSON.stringify(response))
          // Older guests simply close the probe. A new guest may reuse this
          // Noise channel for the pinned TLS handshake without a second dial.
          const idle=setTimeout(()=>s.destroy(),10000)
          s.once('close',()=>clearTimeout(idle))
          s.once('data',next=>{
            clearTimeout(idle)
            if(closed||session.state()!=='active'||next.length!==33||next[0]!==2||
               !timingSafeEqual(next.subarray(1),proof(secret,s,2)))return s.destroy()
            pipe(s,track(sockets,net.connect(port,ip)))
          })
          s.write(JSON.stringify({...response,reuse:true}))
          return
        }
        if(data[0]!==2||state!=='active')return s.destroy()
        // Never take a destination from a peer.
        pipe(s,track(sockets,net.connect(port,ip)))
      })
    })
    server.on('error',()=>{})
    const ready=server.listen(pair)
    const announce=async()=>{
      if(closed||announcing||session.state()!=='active')return
      announcing=true
      try{
        await ready
        if(closed)return
        const query=dht.announce(topic,pair,server.relayAddresses.slice(0,3))
        await timeout(query.finished(),15000,()=>query.destroy())
        published=true
        this.log(helper?'participant':'publication','ok')
      }catch(error){published=false;this.log(helper?'participant':'publication',reason(error))}
      finally{
        announcing=false
        if(!closed)timer=setTimeout(announce,published?120000:4000)
      }
    }
    const activate=()=>{
      activated=true
      clearTimeout(timer)
      return announce()
    }
    dht.on('network-change',activateIfActive)
    function activateIfActive(){if(activated)activate()}
    const close=()=>{
      dht.off('network-change',activateIfActive)
      if(closed)return
      closed=true
      this.services.delete(close)
      clearTimeout(timer)
      for(const s of sockets)s.destroy()
      if(activated&&!this.closed)dht.unannounce(topic,pair).catch(()=>{})
      server.close().catch(()=>{})
    }
    ready.catch(close)
    this.services.add(close)
    return {activate,close,ready,get published(){return published&&!closed}}
  }
  async open(publicKey,mode,nodes){
    if(this.closed)throw Error('Поиск завершён')
    const s=track(this.sockets,this.dht.connect(publicKey,{relayAddresses:nodes}))
    const started=Date.now()
    try{await timeout(first(s,'open'),9000,()=>s.destroy())}
    catch(err){this.log('peerHandshake',reason(err),Date.now()-started);throw err}
    this.log('peerHandshake','ok',Date.now()-started)
    s.write(Buffer.concat([Buffer.from([mode]),proof(this.secret,s,mode)]))
    return s
  }
  async inspect(publicKey,nodes,helper=false){
    const s=await this.open(publicKey,1,nodes)
    let kept=false
    try{
      const data=await timeout(first(s,'data'),3000)
      if(data.length>320)throw Error('Неверный маршрут')
      const msg=JSON.parse(data.toString())
      if(!validRoute(msg.route)||!['active','ready'].includes(msg.state)||
         !(helper?msg.auth===derive(this.secret,'helper/'+s.handshakeHash.toString('hex')+'/'+msg.route).toString('hex')
                  :identity(this.secret,msg.route).publicKey.equals(publicKey)))throw Error('Чужая встреча')
      if(msg.reuse===true&&msg.state==='active'&&!this.closed&&!s.destroying&&!s.destroyed){
        const id=publicKey.toString('hex')+'/'+msg.route
        this.warm.get(id)?.destroy()
        this.warm.set(id,s)
        const timer=setTimeout(()=>s.destroy(),7500)
        s.once('close',()=>{clearTimeout(timer);if(this.warm.get(id)===s)this.warm.delete(id)})
        s.cancelExpiry=()=>clearTimeout(timer)
        kept=true
      }
      return msg
    }finally{if(!kept)s.destroy()}
  }
  async check(route){
    if(!validRoute(route))return null
    try{return (await this.inspect(identity(this.secret,route).publicKey)).state}
    catch{return null}
  }
  async discover(helper=false,expected=null){
    const start=Date.now()
    const result=await this.searchRoute(helper,expected)
    this.log(helper?'participant':'dht',result?'ok':helper?'unavailable':this.lookupState,Date.now()-start)
    return result
  }
  async searchRoute(helper,expected){
    if(this.closed)return null
    if(!helper)this.lookupState='offline'
    // Keep probes alive across retries. A slow DHT traversal must not delay
    // an already authenticated host, or miss a host still publishing its ID.
    let stopped=false,done=false,query,wake,timer
    const pending=new Set()
    let finish
    const result=new Promise(resolve=>{finish=resolve})
    const search=async()=>{
      for(let round=0;round<(helper?1:3)&&!stopped&&!this.closed;round++){
        try{
          query=this.dht.lookup(helper?derive(this.secret,'helpers'):this.topic)
          for await(const {peers} of query){
            if(stopped||this.closed)return
            for(const peer of peers){
              if(!helper)this.lookupState='peer'
              const id=peer.publicKey.toString('hex')
              if(pending.has(id)||pending.size>=8)continue
              pending.add(id)
              this.inspect(peer.publicKey,peer.relayAddresses,helper).then(msg=>{
                if(stopped||this.closed||msg.state!=='active')return
                if(helper){
                  if(!expected||expected===msg.route)finish({route:msg.route,peer})
                  return
                }
                this.hints.clear()
                this.hints.set(msg.route,peer.relayAddresses)
                finish(msg.route)
              }).catch(()=>{}).finally(()=>{
                pending.delete(id)
                if(done&&!pending.size)finish(null)
              })
            }
          }
          if(!helper&&this.lookupState==='offline'&&query.closestReplies?.length)this.lookupState='empty'
        }catch{}finally{query?.destroy()}
        if(!helper&&round<2&&!stopped&&!this.closed)
          await new Promise(resolve=>{wake=resolve;timer=setTimeout(resolve,1500*(round+1))})
      }
      done=true
      if(!pending.size)finish(null)
    }
    search().catch(()=>finish(null))
    try{return await timeout(result,helper?9500:14500)}catch{return null}
    finally{stopped=true;clearTimeout(timer);wake?.();query?.destroy()}
  }
  registerRoom(session,port,localKey){
    return require('./community.cjs').register(this.dht,this.secret,session,port,localKey,this.log)
  }
  async communityRoute(expected){
    if(this.closed)return null
    const start=Date.now()
    const result=await require('./community.cjs').find(this.dht,this.secret,this.sockets,expected,this.log)
    this.log('volunteerLookup',validRoute(result?.route)?'ok':'unavailable',Date.now()-start)
    return validRoute(result?.route)?result:null
  }
  async bridge(route,peer){
    if(!validRoute(route))throw Error('Неверный маршрут')
    const {publicKey}=peer||identity(this.secret,route)
    const hints=peer?.relayAddresses||this.hints.get(route)
    const openGateway=()=>{
      const id=publicKey.toString('hex')+'/'+route
      const s=this.warm.get(id)
      if(!s||s.destroying||s.destroyed){
        this.log('bridge','fresh')
        return this.open(publicKey,2,hints)
      }
      this.log('bridge','reused')
      this.warm.delete(id)
      s.cancelExpiry()
      s.write(Buffer.concat([Buffer.from([2]),proof(this.secret,s,2)]))
      return s
    }
    const sockets=new Set()
    const listener=net.createServer(async client=>{
      track(sockets,client)
      try{
        const remote=peer?.community
          ?await require('./community.cjs').request(this.dht,this.secret,peer,this.sockets,route)
          :await openGateway()
        if(client.destroyed)remote.destroy()
        else pipe(client,remote)
      }catch(err){this.log('bridge',reason(err));client.destroy()}
    })
    listener.listen(0,'127.0.0.1')
    await once(listener,'listening')
    const close=()=>{
      this.services.delete(close)
      listener.close()
      for(const s of sockets)s.destroy()
    }
    this.services.add(close)
    return {host:'127.0.0.1',port:listener.address().port,close}
  }
  close(){
    if(this.closed)return
    this.closed=true
    for(const close of this.services)close()
    for(const socket of this.sockets)socket.destroy()
    this.dht.destroy({force:true}).catch(()=>{})
  }
}
module.exports={Internet}
