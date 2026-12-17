// The current host orders candidates. Clients retain the same confirmed list
// across a disconnect instead of recomputing it from a disappearing roster.
const topic='md.host.v1'
const encoder=new TextEncoder(),decoder=new TextDecoder()
export const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
export function rank(candidates){
  const quality={excellent:3,good:2,unknown:1,poor:0,lost:-1}
  const grade=c=>quality[c.quality]??1
  return candidates.filter(c=>Number.isInteger(c.capacity)&&c.capacity>0&&c.capacity<=160&&grade(c)>=0)
    .sort((a,b)=>grade(b)-grade(a)||b.capacity-a.capacity||a.id.localeCompare(b.id))
}
export function verified(candidates,participants){
  return candidates.filter(c=>c.route&&participants.every(id=>id===c.id||c.acks.has(id)))
    .map(({id,route})=>({id,route}))
}
function valid(candidate){
  return typeof candidate?.id==='string'&&/^[a-f0-9]{64}$/.test(candidate.id)&&
    typeof candidate.route==='string'&&/^(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?::1794[369])?\/[a-f0-9]{64}$/.test(candidate.route)
}
// LiveKit 2.26 can deliver encrypted user packets with encryptionType=NONE.
// Authenticate the control plane independently, scoped to this host certificate.
export async function controlKey(key,room,route){
  const raw=await crypto.subtle.importKey('raw',key,'HKDF',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(room),
    info:encoder.encode(topic+':'+route)},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function seal(key,sender,msg){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(sender)},key,encoder.encode(JSON.stringify(msg)))
  const data=new Uint8Array(12+ciphertext.byteLength)
  data.set(iv);data.set(new Uint8Array(ciphertext),12)
  return data
}
export async function unseal(key,sender,data){
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:encoder.encode(sender)},key,data.slice(12))
  return JSON.parse(decoder.decode(plain))
}
export function election(r,E,{owner,roomId,ip,capacity,display,onMove,key}){
  const me=r.localParticipant.identity, peers=r.remoteParticipants
  const offers=new Map(), slots=new Map(), probes=new Map()
  let stopped=false,order=[],mine=null,busy=false,tick=0,sequence=0,latest=0,frozen=false
  let counter=0
  const received=new Map()
  const send=async(msg,target)=>{
    try{
      const payload=await seal(await key,me,{...msg,serial:++counter})
      if(!stopped)await r.localParticipant.publishData(payload,{
        reliable:true,topic,destinationIdentities:target?[target]:undefined
      })
    }catch{ /* The next pulse retries after transient connection errors. */ }
  }
  function show(){
    if(!stopped)display(order.map(c=>c.id===me?'вы':peers.get(c.id)?.name||'участник'),owner)
  }
  async function check(c){
    if(c.id===me)return
    if(probes.has(c.route))return
    probes.set(c.route,true)
    try{
      const ok=await desktop.probe(c.route,roomId)==='ready'
      if(stopped||frozen)return
      if(owner)report(c.id,c.route,'host',ok)
      else await send({kind:'ack',id:c.id,route:c.route,ok},'host')
    }finally{probes.delete(c.route)}
  }
  function report(id,route,from,ok){
    const c=slots.get(id)
    if(!c||!route||c.route!==route)return
    if(ok)c.acks.add(from)
    else c.acks.delete(from)
  }
  function update(){
    if(stopped||frozen||!owner)return
    const now=Date.now()
    // A client without the meeting key cannot validate a successor or veto one.
    const ids=['host',...[...peers.keys()].filter(id=>offers.has(id))]
    for(const id of offers.keys())if(!peers.has(id)){offers.delete(id);received.delete(id)}
    for(const [id,c] of slots){
      if(verified([c],ids).length)c.started=now
      if(!peers.has(id)||peers.get(id).connectionQuality==='lost'||now-c.started>15000){
        slots.delete(id)
        if(peers.has(id)){
          offers.set(id,{capacity:0,until:now+30000})
          send({kind:'cancel'},id)
        }
      }
    }
    const available=rank([...peers].map(([id,p])=>({
      id,quality:p.connectionQuality,capacity:offers.get(id)?.capacity
    })))
    // Retain a proven first choice. Upgrade the other slot when a stronger
    // participant joins. Never invalidate both verified routes at once.
    if(slots.size===2&&order.length===2&&available.length>2){
      const primary=order[0].id
      const best=available.find(c=>c.id!==primary)
      const second=order[1].id
      if(best&&!slots.has(best.id)&&slots.has(second)){
        slots.delete(second)
        send({kind:'cancel'},second)
      }
    }
    for(const {id} of available){
      if(slots.size>=2)break
      if(!slots.has(id))slots.set(id,{id,acks:new Set(),started:now})
    }
    const ready=[]
    for(const {id} of available){
      const c=slots.get(id)
      if(!c)continue
      if(!c.route)send({kind:'prepare'},id)
      else{
        ready.push(c)
        if(!c.acks.has('host')||tick%5===0)check(c)
      }
    }
    const next=verified(ready,ids)
    // Keep an established primary ahead of the second choice during minor
    // fluctuations in quality, but remove a departed or failed candidate.
    if(order.length&&next.some(c=>c.id===order[0].id))next.sort((a,b)=>Number(b.id===order[0].id)-Number(a.id===order[0].id))
    order=next
    show()
    send({kind:'plan',seq:++sequence,order,checks:ready.map(({id,route,acks})=>({
      id,route,all:tick%5===0,missing:ids.filter(p=>p!==id&&!acks.has(p))
    }))})
  }
  async function receive(data,p,kind,channel){
    if(stopped||frozen||channel!==topic||!p||data.length>12000)return
    const id=p.identity
    let m
    try{m=await unseal(await key,id,data)}catch{return}
    if(stopped||frozen||!Number.isSafeInteger(m?.serial)||m.serial<=(received.get(id)??0))return
    received.set(id,m.serial)
    if(owner){
      if(m.kind==='offer'&&!(offers.get(id)?.until>Date.now()))offers.set(id,{capacity:m.capacity})
      if(m.kind==='ready'&&slots.has(id)&&valid({id,route:m.route})){
        const c=slots.get(id)
        if(!c.route)c.route=m.route
      }
      if(m.kind==='failed'&&slots.has(id)){
        offers.set(id,{capacity:0,until:Date.now()+30000})
        slots.delete(id)
      }
      if(m.kind==='ack')report(m.id,m.route,id,m.ok===true)
      return
    }
    if(id!=='host')return
    if(m.kind==='prepare'&&capacity&&ip&&!busy){
      busy=true
      try{
        const route=await desktop.prepare(ip)
        if(stopped||frozen)return
        mine=route
        await send(route?{kind:'ready',route}:{kind:'failed'},'host')
      }finally{busy=false}
    }
    if(m.kind==='cancel'){
      mine=null
      await desktop.prepare(null)
    }
    if(m.kind==='plan'&&Number.isSafeInteger(m.seq)&&m.seq>latest&&Array.isArray(m.order)&&
       m.order.length<=2&&m.order.every(valid)&&Array.isArray(m.checks)){
      latest=m.seq
      order=m.order
      show()
      for(const c of m.checks.slice(0,2))if(valid(c)&&(c.all||c.missing?.includes?.(me)))check(c)
    }
    if(m.kind==='go'&&Array.isArray(m.order)&&m.order.length&&m.order.length<=2&&m.order.every(valid)){
      order=m.order
      frozen=true
      onMove()
    }
  }
  function pulse(){
    if(stopped||frozen||r.state!=='connected')return
    tick++
    if(owner)update()
    else if(tick<4||tick%5===0)send({kind:'offer',capacity},'host')
  }
  r.on(E.DataReceived,receive)
  r.on(E.Reconnecting,()=>{frozen=true})
  r.on(E.Reconnected,()=>{frozen=false})
  const timer=setInterval(pulse,1100)
  pulse()
  return {
    owner,
    get order(){return order.slice()},
    get mine(){return mine},
    async announce(){
      if(!owner||!order.length)return false
      frozen=true
      await send({kind:'go',order})
      return true
    },
    resume(){frozen=false},
    close(){stopped=true;clearInterval(timer);r.off(E.DataReceived,receive)}
  }
}
