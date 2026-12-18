const DHT=require('hyperdht')
const {randomBytes,createHash,createCipheriv,createDecipheriv}=require('node:crypto')
const newId=()=> 'org-'+randomBytes(16).toString('base64url')
const valid=id=>typeof id==='string'&&/^org-[a-zA-Z0-9_-]{22}$/.test(id)&&Buffer.from(id.slice(4),'base64url').toString('base64url')===id.slice(4)
const derive=(id,label)=>createHash('sha256').update('md.org.v1/'+label+'/'+id).digest()
const lifetime=85000
function clean(name){
  return typeof name==='string'?name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,48):''
}
// Signed DHT records are bound to an ephemeral publisher and expire locally.
// The record also advertises support for incoming calls.
function pack(key,pk,name,now,callable=false){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv)
  c.setAAD(pk)
  return Buffer.concat([iv,c.update(JSON.stringify([name,now,callable])),c.final(),c.getAuthTag()])
}
function unpack(key,pk,bytes,now){
  try{
    if(!bytes||bytes.length<30||bytes.length>512)return
    const c=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
    c.setAAD(pk)
    c.setAuthTag(bytes.subarray(-16))
    const [name,stamp,callable]=JSON.parse(Buffer.concat([c.update(bytes.subarray(12,-16)),c.final()]).toString())
    if(clean(name)&&Number.isSafeInteger(stamp)&&stamp<=now+15000&&stamp>now-lifetime)
      return {name:clean(name),callable:callable===true,until:stamp+lifetime}
  }catch{}
}
function presence(id,name,options={},calls){
  if(!valid(id)||!clean(name))throw Error('Invalid organization profile')
  const dht=new DHT({...options,ephemeral:true}),pair=DHT.keyPair()
  const topic=derive(id,'lookup'),key=derive(id,'names'),members=new Map()
  let stopped=false,seq=0,flight,announced=0,online=false,current=clean(name),timer
  dht.on('error',()=>{online=false})
  const phone=calls&&require('./calls.cjs')({...calls,dht,pair,members,key:derive(id,'calls'),name:()=>current})
  async function cycle(force){
    try{
      if(phone&&!phone.ready)await Promise.race([phone.listening,new Promise(resolve=>setTimeout(resolve,3000))])
      if(stopped)return
      const now=Date.now()
      const ad=await dht.mutablePut(pair,pack(key,pair.publicKey,current,now,!!phone?.ready),{seq:++seq})
      if(stopped)return
      if(!ad.closestNodes?.length)throw Error('No DHT peers')
      const publish=now-announced>45000
      const query=publish?dht.announce(topic,pair,phone?.ready?phone.relays:[],{lookup:true}):dht.lookup(topic)
      const pending=new Map()
      for await(const reply of query){
        if(stopped)return
        for(const peer of reply.peers||[]){
          if(peer.publicKey.equals(pair.publicKey)||pending.size>=80)continue
          pending.set(peer.publicKey.toString('hex'),peer)
        }
      }
      if(publish)announced=now
      online=true
      const queue=[...pending].filter(([k])=>force||(members.get(k)?.until||0)<Date.now()+55000)
      await Promise.all(Array.from({length:5},async()=>{
        while(queue.length&&!stopped){
          const [k,{publicKey:pk,relayAddresses:relays}]=queue.shift()
          try{
            const rec=await dht.mutableGet(pk,{latest:true})
            const profile=unpack(key,pk,rec?.value,Date.now())
            if(profile&&!stopped)members.set(k,{...profile,relays})
          }catch{}
        }
      }))
    }catch{online=false}
  }
  function refresh(force=false){
    if(stopped||flight)return flight
    clearTimeout(timer)
    flight=cycle(force).finally(()=>{
      flight=null
      if(!stopped)timer=setTimeout(refresh,online?18000:7000)
    })
    return flight
  }
  dht.on('network-change',()=>{announced=0;refresh()})
  refresh()
  return {command:(...args)=>phone?.command(...args)??false,refresh:()=>refresh(true),rename(value){if(clean(value)&&clean(value)!==current){current=clean(value);refresh()}},
    status(){
      for(const [k,v] of members)if(v.until<Date.now())members.delete(k)
      const result={online,names:[...members.values()].map(v=>v.name).sort()}
      if(phone)result.peers=[...members].map(([ref,v])=>({ref,name:v.name,callable:v.callable,ready:phone.ready})).sort((a,b)=>a.name.localeCompare(b.name))
      return result
    },
    close(){
      if(stopped)return
      stopped=true;clearTimeout(timer);phone?.close();members.clear()
      const destroy=()=>dht.destroy({force:true}).catch(()=>{})
      const timeout=setTimeout(destroy,1800)
      dht.unannounce(topic,pair).catch(()=>{}).finally(()=>{clearTimeout(timeout);if(!dht.destroyed)destroy()})
    }}
}
module.exports={presence,valid,newId,derive,pack,unpack}
