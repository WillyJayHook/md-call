const {createHmac,timingSafeEqual,randomBytes}=require('node:crypto')
const token=()=>randomBytes(16).toString('hex')
const validId=id=>typeof id==='string'&&/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){6}$/.test(id)
// Messages stay on the original authenticated Noise stream. Only the two
// endpoints receive the new room credential, after an explicit acceptance.
module.exports=function calls({dht,pair,key,members,name,notify,busy=()=>false,ringMs=35000}){
  let active,closed=false,ready=false
  const sockets=new Set(),recent=new Map()
  function emit(c,type,id){
    notify({ref:c.ref,type,name:c.name,...(id?{id}:{})})
  }
  function finish(c,type,reply){
    if(!c||active!==c)return
    active=null
    clearTimeout(c.timer)
    if(reply&&!c.s.destroyed&&!c.s.destroying&&c.s.handshakeHash){
      const expiry=setTimeout(()=>c.s.destroy(),3000)
      c.s.once('close',()=>clearTimeout(expiry))
      c.s.end(reply)
    }
    else c.s.destroy()
    emit(c,type)
  }
  function deadline(c,ms,type='failed'){
    clearTimeout(c.timer)
    c.timer=setTimeout(()=>finish(c,type,type==='missed'?'missed':'failed'),ms)
  }
  function watch(s){
    sockets.add(s)
    const guard=setTimeout(()=>s.destroy(),14000)
    s.on('error',()=>s.destroy())
    s.once('close',()=>{
      clearTimeout(guard);sockets.delete(s)
      if(active?.s===s)finish(active,'failed')
    })
    return ()=>clearTimeout(guard)
  }
  const proof=(s,text)=>createHmac('sha256',key).update(s.handshakeHash).update(text).digest()
  function listen(c){
    c.s.on('data',bytes=>{
      if(active!==c)return
      if(bytes.length>100)return finish(c,'failed')
      const msg=bytes.toString()
      if(msg==='missed')return finish(c,'missed')
      if(msg==='cancel'||msg==='failed')return finish(c,msg==='cancel'?'cancelled':'failed')
      if(['dial','waiting'].includes(c.phase)&&msg==='busy')return finish(c,'busy')
      if(c.phase==='dial'&&msg==='ring'){
        c.phase='waiting';deadline(c,ringMs,'missed');emit(c,'ringing');return
      }
      if(c.phase==='waiting'&&msg==='decline')return finish(c,'declined')
      if(c.phase==='waiting'&&msg==='accept'){
        c.phase='hosting';deadline(c,60000);emit(c,'host');return
      }
      if(c.phase==='accepted'&&msg.startsWith('room:')&&validId(msg.slice(5))){
        c.phase='joining';deadline(c,100000);emit(c,'join',msg.slice(5));return
      }
      if(c.phase==='sent'&&msg==='joined')return finish(c,'connected','ok')
      if(c.phase==='confirm'&&msg==='ok')return finish(c,'connected')
      finish(c,'failed')
    })
  }
  const server=dht.createServer({accept:()=>!closed&&sockets.size<12},s=>{
    const clear=watch(s)
    s.once('data',bytes=>{
      if(closed||bytes.length<=32||bytes.length>240)return s.destroy()
      const text=bytes.subarray(32)
      if(!timingSafeEqual(proof(s,text),bytes.subarray(0,32)))return s.destroy()
      const caller=text.toString().trim()
      if(!caller||caller.length>48||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(caller))return s.destroy()
      const peer=s.remotePublicKey.toString('hex'),now=Date.now()
      if(active||busy()||recent.get(peer)>now)return s.end('busy')
      if(recent.size>=128)recent.delete(recent.keys().next().value)
      recent.set(peer,now+2000)
      clear()
      const c=active={s,ref:token(),name:caller,phase:'incoming'}
      listen(c);deadline(c,ringMs,'missed')
      s.write('ring');emit(c,'incoming')
    })
  })
  server.on('error',()=>{ready=false})
  const listening=server.listen(pair).then(()=>{ready=!closed},()=>{ready=false})
  function command(action,ref,value){
    if(closed)return false
    if(action==='dial'){
      const member=members.get(ref)
      if(!ready||active||busy()||!member?.callable||member.until<=Date.now())return false
      const s=dht.connect(Buffer.from(ref,'hex'),{keyPair:pair,relayAddresses:member.relays})
      const clear=watch(s)
      const c=active={s,ref:token(),name:member.name,phase:'dial'}
      deadline(c,14000)
      listen(c)
      s.once('open',()=>{
        if(active!==c)return s.destroy()
        clear()
        const text=Buffer.from(name())
        s.write(Buffer.concat([proof(s,text),text]))
      })
      emit(c,'dialing')
      return true
    }
    const c=active
    if(!c||ref!==c.ref)return false
    if(action==='cancel')finish(c,'cancelled','cancel')
    else if(action==='failed')finish(c,'failed','failed')
    else if(c.phase==='incoming'&&action==='busy')finish(c,'dismissed','busy')
    else if(c.phase==='incoming'&&action==='decline')finish(c,'dismissed','decline')
    else if(c.phase==='incoming'&&action==='accept'){
      c.phase='accepted';deadline(c,60000);c.s.write('accept');emit(c,'accepted')
    }else if(c.phase==='hosting'&&action==='room'&&validId(value)){
      c.phase='sent';deadline(c,100000);c.s.write('room:'+value)
    }else if(c.phase==='joining'&&action==='joined'){
      c.phase='confirm';deadline(c,12000);c.s.write('joined')
    }else return false
    return true
  }
  return {command,listening,get ready(){return ready},get relays(){return server.relayAddresses.slice(0,3)},
    close(){
      closed=true;ready=false
      finish(active,'cancelled')
      for(const s of sockets)s.destroy()
      server.close().catch(()=>{})
    }}
}
