// The DHT carries rendezvous and a Noise connection to a single pinned
// signaling gateway. WebRTC media is negotiated separately by ICE.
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
  constructor(secret,options={}){
    if(!/^[a-f0-9]{64}$/.test(secret))throw Error('Неверный ключ поиска')
    this.secret=secret
    this.topic=derive(secret,'active')
    this.dht=new DHT({...options,ephemeral:true})
    this.dht.on('error',()=>{})
    this.sockets=new Set()
    this.services=new Set()
    this.closed=false
  }
  serve(session,ip,port){
    const {secret,dht,topic}=this
    const pair=identity(secret,session.route)
    const sockets=new Set()
    let closed=false,timer,announcing=false
    const server=dht.createServer({accept:()=>!closed&&sockets.size<256},s=>{
      track(sockets,s)
      const expiry=setTimeout(()=>s.destroy(),5000)
      s.once('close',()=>clearTimeout(expiry))
      s.once('data',data=>{
        clearTimeout(expiry)
        if(data.length!==33||!timingSafeEqual(data.subarray(1),proof(secret,s,data[0])))return s.destroy()
        const state=session.state()
        if(!state)return s.destroy()
        if(data[0]===1)return s.end(JSON.stringify({route:session.route,state}))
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
        if(!closed)await dht.announce(topic,pair,server.relayAddresses.slice(0,3)).finished()
      }catch{}finally{announcing=false}
    }
    const activate=()=>{
      if(!timer)timer=setInterval(announce,120000)
      return announce()
    }
    const close=()=>{
      if(closed)return
      closed=true
      this.services.delete(close)
      clearInterval(timer)
      for(const s of sockets)s.destroy()
      if(timer&&!this.closed)dht.unannounce(topic,pair).catch(()=>{})
      server.close().catch(()=>{})
    }
    ready.catch(close)
    this.services.add(close)
    return {activate,close,ready}
  }
  async open(publicKey,mode,nodes){
    if(this.closed)throw Error('Поиск завершён')
    const s=track(this.sockets,this.dht.connect(publicKey,{relayAddresses:nodes}))
    await timeout(first(s,'open'),9000,()=>s.destroy())
    s.write(Buffer.concat([Buffer.from([mode]),proof(this.secret,s,mode)]))
    return s
  }
  async inspect(publicKey,nodes){
    const s=await this.open(publicKey,1,nodes)
    try{
      const data=await timeout(first(s,'data'),3000)
      if(data.length>220)throw Error('Неверный маршрут')
      const msg=JSON.parse(data.toString())
      if(!validRoute(msg.route)||!['active','ready'].includes(msg.state)||
         !identity(this.secret,msg.route).publicKey.equals(publicKey))throw Error('Чужая встреча')
      return msg
    }finally{s.destroy()}
  }
  async check(route){
    if(!validRoute(route))return null
    try{return (await this.inspect(identity(this.secret,route).publicKey)).state}
    catch{return null}
  }
  async discover(){
    if(this.closed)return null
    const query=this.dht.lookup(this.topic)
    const seen=new Set(),pending=[]
    const search=async()=>{
      for await(const {peers} of query){
        for(const peer of peers){
          const id=peer.publicKey.toString('hex')
          if(seen.has(id)||seen.size>=8)continue
          seen.add(id)
          const attempt=this.inspect(peer.publicKey,peer.relayAddresses).then(msg=>{
            if(msg.state!=='active')throw Error('Неактивный узел')
            return msg.route
          })
          attempt.catch(()=>{})
          pending.push(attempt)
        }
      }
      return Promise.any(pending)
    }
    try{return await timeout(search(),11500)}catch{return null}
    finally{query.destroy()}
  }
  async bridge(route){
    if(!validRoute(route))throw Error('Неверный маршрут')
    const {publicKey}=identity(this.secret,route)
    const sockets=new Set()
    const listener=net.createServer(async client=>{
      track(sockets,client)
      try{
        const peer=await this.open(publicKey,2)
        if(client.destroyed)peer.destroy()
        else pipe(client,peer)
      }catch{client.destroy()}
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
