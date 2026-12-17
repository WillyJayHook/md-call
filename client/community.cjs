// Volunteer nodes only splice two inbound Noise streams. They never dial an
// address, receive meeting keys, or participate in LiveKit. The only TCP
// destination is the host's own loopback TLS gateway, opened by the host.
const DHT=require('hyperdht')
const net=require('node:net')
const {createHash,createHmac,randomBytes,timingSafeEqual,createCipheriv,createDecipheriv}=require('node:crypto')
const hash=(label,data)=>createHash('sha256').update('md.community.v1/'+label).update(data).digest()
const pool=hash('available','')
const topic=id=>hash('rooms/',id)
const mac=(secret,label,bytes=Buffer.alloc(0))=>createHmac('sha256',Buffer.from(secret,'hex'))
  .update('md.community.v1/'+label).update(bytes).digest()
const slot=secret=>mac(secret,'slot')
const live=s=>!s.destroying&&!s.destroyed
const idle=(s,ms)=>{const t=setTimeout(()=>s.destroy(),ms);s.once('close',()=>clearTimeout(t));return t}
function track(set,s){
  set.add(s)
  s.on('error',()=>s.destroy())
  s.once('close',()=>set.delete(s))
  return s
}
function pair(a,b){
  a.once('close',()=>b.destroy())
  b.once('close',()=>a.destroy())
  a.pipe(b)
  b.pipe(a)
}
function first(s,event,ms=12000){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{fail();s.destroy()},ms)
    function clean(){clearTimeout(timer);s.off(event,ok);s.off('close',fail)}
    function fail(){clean();reject(Error('Узел сети недоступен'))}
    function ok(value){clean();resolve(value)}
    s.once(event,ok);s.once('close',fail)
  })
}
async function dial(dht,peer,sockets){
  const s=track(sockets,dht.connect(peer.publicKey,{relayAddresses:peer.relayAddresses}))
  await first(s,'open',8000)
  return s
}
async function peers(dht,key,limit=6){
  const found=new Map(),query=dht.lookup(key)
  const timer=setTimeout(()=>query.destroy(),4500)
  try{
    for await(const reply of query){
      for(const peer of reply.peers){
        found.set(peer.publicKey.toString('hex'),peer)
        if(found.size>=limit)return [...found.values()]
      }
    }
  }catch{}finally{clearTimeout(timer);query.destroy()}
  return [...found.values()]
}
function advertise(dht,server,keys,key){
  let closed=false,timer,query
  async function send(){
    let ok=false
    try{
      query=dht.announce(key,keys,server.relayAddresses.slice(0,3))
      await query.finished()
      ok=true
    }catch{}
    if(!closed)timer=setTimeout(send,ok?90000:8000)
  }
  send()
  return ()=>{
    closed=true;clearTimeout(timer);query?.destroy()
    if(!dht.destroyed)dht.unannounce(key,keys).catch(()=>{})
  }
}
function volunteer(options={}){
  const dht=new DHT({...options,ephemeral:true}),keys=DHT.keyPair()
  const sockets=new Set(),hosts=new Map(),waiting=new Map()
  let closed=false,online=false,unpublish,channels=0,total=0
  // Shared traffic budget, both directions combined. Refuse excess load
  // rather than buffering unbounded traffic on the volunteer's computer.
  let budget=4*1024*1024,last=Date.now(),starts=0
  const tick=setInterval(()=>{starts=0},10000)
  dht.on('error',()=>{})
  const server=dht.createServer({accept:()=>!closed&&sockets.size<36&&++starts<=60},s=>{
    track(sockets,s)
    if(closed||sockets.size>36)return s.destroy()
    const guard=idle(s,15000)
    s.once('data',data=>{
      if(closed||!live(s)||data.length<33)return s.destroy()
      const key=data.subarray(1,33).toString('hex')
      if(data[0]===1&&data.length===33){
        if(hosts.size>=8||hosts.has(key))return s.destroy()
        clearTimeout(guard)
        const remove=advertise(dht,server,keys,topic(data.subarray(1)))
        hosts.set(key,s)
        const lease=idle(s,65000)
        let heartbeat=0
        s.on('data',d=>{
          if(d.length!==1||d[0]!==0||Date.now()-heartbeat<1000)return s.destroy()
          heartbeat=Date.now()
          lease.refresh()
          s.write(Buffer.from([0]))
        })
        s.once('close',()=>{
          hosts.delete(key);remove()
          for(const [id,p] of waiting)if(p.host===s){waiting.delete(id);p.guest.destroy()}
        })
        s.write(Buffer.from([0]))
        return
      }
      if(data[0]===2&&data.length===98){
        const host=hosts.get(key)
        if(!host||!live(host)||waiting.size>=12||channels>=10)return s.destroy()
        const ticket=randomBytes(32),id=ticket.toString('hex')
        waiting.set(id,{guest:s,host,guard})
        s.once('close',()=>waiting.delete(id))
        // A pending guest cannot transmit data until the host answers.
        s.pause()
        host.write(Buffer.concat([ticket,data.subarray(33)]))
        return
      }
      const p=waiting.get(key)
      if(data[0]!==3||!p||!live(p.guest)||data.length<62||data.length>320||
         channels>=10||!s.remotePublicKey.equals(p.host.remotePublicKey))return s.destroy()
      waiting.delete(key)
      clearTimeout(guard);clearTimeout(p.guard)
      const other=p.guest
      channels++
      s.once('close',()=>channels--)
      const expiry=idle(s,90000)
      function count(bytes){
        const now=Date.now()
        budget=Math.min(4194304,budget+Math.max(0,now-last)*2097)-bytes.length
        last=now;total+=bytes.length
        if(budget<0||bytes.length>262144)s.destroy()
        else expiry.refresh()
      }
      other.write(data.subarray(33))
      s.on('data',count);other.on('data',count)
      pair(s,other)
      other.resume()
    })
  })
  server.on('error',()=>{online=false})
  const ready=server.listen(keys).then(()=>{
    if(closed)return
    online=true
    unpublish=advertise(dht,server,keys,pool)
  })
  ready.catch(()=>{online=false})
  return {ready,publicKey:keys.publicKey,status:()=>({online,channels,total,hosts:hosts.size}),close(){
    if(closed)return
    closed=true;online=false;clearInterval(tick);unpublish?.()
    for(const s of sockets)s.destroy()
    server.close().catch(()=>{})
    dht.destroy({force:true}).catch(()=>{})
  }}
}

// The guest's random challenge binds the encrypted route to this attempt.
// The nonce and key are independent of LiveKit media and invitation keys.
function seal(secret,challenge,route){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',mac(secret,'route',challenge),iv)
  return Buffer.concat([iv,cipher.update(route,'utf8'),cipher.final(),cipher.getAuthTag()])
}
function unseal(secret,challenge,data){
  if(data.length<29||data.length>280)throw Error('Неверный ответ')
  const cipher=createDecipheriv('aes-256-gcm',mac(secret,'route',challenge),data.subarray(0,12))
  cipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString()
}
function register(dht,secret,session,port,localKey,log=()=>{}){
  const sockets=new Set(),links=new Map(),seen=new Set()
  let closed=false,scanning=false,lastPool
  async function respond(peer,data){
    if(closed||data.length!==97||session.state()!=='active'||sockets.size>=40)return
    const challenge=data.subarray(32,65)
    const id=challenge.toString('hex')
    if(challenge[0]>1||seen.has(id)||!timingSafeEqual(mac(secret,'request',challenge),data.subarray(65)))return
    seen.add(id)
    if(seen.size>1024)seen.delete(seen.values().next().value)
    const s=await dial(dht,peer,sockets)
    if(closed||session.state()!=='active')return s.destroy()
    const reply=Buffer.concat([Buffer.from([3]),data.subarray(0,32),seal(secret,challenge,session.route)])
    s.write(reply)
    if(!challenge[0]){idle(s,5000);return}
    pair(s,track(sockets,net.connect(port,'127.0.0.1')))
  }
  async function attach(peer){
    const id=peer.publicKey.toString('hex')
    if(closed||links.has(id)||links.size>=2||localKey?.equals(peer.publicKey))return
    links.set(id,null)
    try{
      const s=await dial(dht,peer,sockets)
      if(closed||!live(s))return s.destroy()
      links.set(id,s)
      let confirmed=false
      const lease=idle(s,50000)
      const ping=setInterval(()=>s.write(Buffer.from([0])),20000)
      s.once('close',()=>{links.delete(id);clearInterval(ping);if(!closed)log('nodeRegistration','lost')})
      s.on('data',d=>{
        if(d.length===1&&d[0]===0){
          if(!confirmed)log('nodeRegistration','ok')
          confirmed=true
          lease.refresh()
        }
        else respond(peer,d).catch(()=>{})
      })
      s.write(Buffer.concat([Buffer.from([1]),slot(secret)]))
    }catch{links.delete(id);log('nodeRegistration','failed')}
  }
  async function refresh(){
    if(closed||scanning||links.size>=2)return
    scanning=true
    try{
      const available=await peers(dht,pool)
      if(closed)return
      const poolState=available.length?'peer':'empty'
      if(poolState!==lastPool)log('volunteer',poolState)
      lastPool=poolState
      for(const peer of available){
        if(closed||links.size>=2)break
        await attach(peer)
      }
    }catch{}finally{scanning=false}
  }
  function changed(){
    for(const s of links.values())s?.destroy()
  }
  dht.on('network-change',changed)
  const timer=setInterval(refresh,12000)
  refresh()
  return {close(){
    closed=true;clearInterval(timer);dht.off('network-change',changed)
    for(const s of sockets)s.destroy()
  }}
}
async function request(dht,secret,peer,sockets,route){
  const s=await dial(dht,peer,sockets)
  try{
    const challenge=Buffer.concat([Buffer.from([route?1:0]),randomBytes(32)])
    const response=first(s,'data')
    s.write(Buffer.concat([Buffer.from([2]),slot(secret),challenge,mac(secret,'request',challenge)]))
    const result=unseal(secret,challenge,await response)
    if(!route){s.destroy();return result}
    if(result!==route)throw Error('Другой хост')
    return s
  }catch(e){s.destroy();throw e}
}
async function find(dht,secret,sockets,expected,log=()=>{}){
  try{
    const candidates=await peers(dht,topic(slot(secret)),4)
    log('volunteer',candidates.length?'peer':'empty')
    return await Promise.any(candidates.map(async peer=>{
      const route=await request(dht,secret,peer,sockets)
      if(expected&&expected!==route)throw Error('Другой хост')
      return {route,peer:{...peer,community:true}}
    }))
  }catch{return null}
}
module.exports={volunteer,register,find,request}
