import {spawn} from 'node:child_process'
import {randomBytes,X509Certificate,createHmac} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import net from 'node:net'
import tls from 'node:tls'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {generate} from 'selfsigned'
import {AccessToken} from 'livekit-server-sdk'

const loop='127.0.0.1'
const defaultPort=17940
const id=()=>randomBytes(32).toString('hex')
const fingerprint=cert=>new X509Certificate(cert).fingerprint256.replaceAll(':','').toLowerCase()
export function interfaces(){
  return Object.values(networkInterfaces()).flat().filter(i=>!i.internal&&i.family==='IPv4'&&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)).map(i=>i.address)
}
async function listen(server,host,number=0){
  server.listen(number,host)
  await once(server,'listening')
  return server.address().port
}
function relay(a,b){
  a.on('error',()=>b.destroy())
  b.on('error',()=>a.destroy())
  a.on('close',()=>b.destroy())
  b.on('close',()=>a.destroy())
  a.pipe(b).pipe(a)
}
function track(set,s){
  set.add(s)
  s.once('close',()=>set.delete(s))
  s.on('error',()=>s.destroy())
  return s
}
async function issue(key,secret,room,name,owner=false,resume){
  if(typeof name!=='string'||!name.trim()||name.length>48)throw Error('Имя')
  if(resume!==undefined&&(typeof resume!=='string'||!/^[a-f0-9]{64}$/.test(resume)))throw Error('Неверная сессия')
  const identity=owner?'host':resume?createHmac('sha256',secret).update('guest/'+resume).digest('hex'):id()
  const token=new AccessToken(key,secret,{identity,name,ttl:'5m'})
  token.addGrant({room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:true,canUpdateOwnMetadata:true})
  return token.toJwt()
}
export async function hostRoom(binary,ip,room,name,port=defaultPort,stun=[]){
  if(!net.isIPv4(ip)||!/^[a-f0-9]{32}$/.test(room))throw Error('Нет адреса хоста')
  const advertised=process.env.MD_PUBLIC_IP||ip
  if(!net.isIPv4(advertised))throw Error('Проверьте MD_PUBLIC_IP')
  const key=id(),secret=id(),sockets=new Set()
  const pair=await generate([{name:'commonName',value:'MD Call'}],{keySize:2048,algorithm:'sha256'})
  const pin=fingerprint(pair.cert)
  const canonical=advertised+(port===defaultPort?'':':'+port)+'/'+pin
  const probe=net.createServer()
  const signal=await listen(probe,loop)
  await new Promise(resolve=>probe.close(resolve))
  let child,failed=false
  let active=true
  const gateway=tls.createServer({key:pair.private,cert:pair.cert,minVersion:'TLSv1.3',
    ALPNProtocols:['md-join-v2','md-join','md-rtc','md-check','md-media'],handshakeTimeout:5000},socket=>{
    socket.setTimeout(5000,()=>socket.destroy())
    let buffer=Buffer.alloc(0)
    function receive(chunk){
      buffer=Buffer.concat([buffer,chunk])
      if(buffer.length<32)return
      if(buffer.subarray(0,32).toString()!==room)return socket.destroy()
      if(socket.alpnProtocol==='md-check'){
        socket.off('data',receive)
        return socket.end(active?'active':'ready')
      }
      if(!active)return socket.destroy()
      if(socket.alpnProtocol==='md-rtc'||socket.alpnProtocol==='md-media'){
        socket.off('data',receive);socket.setTimeout(0)
        const upstream=net.connect(socket.alpnProtocol==='md-media'?port+1:signal,loop)
        upstream.write(buffer.subarray(32))
        relay(socket,upstream)
      }else if(['md-join','md-join-v2'].includes(socket.alpnProtocol)){
        if(buffer.length>512)return socket.destroy()
        if(!buffer.includes(10))return
        socket.off('data',receive)
        try{
          const guest=JSON.parse(buffer.subarray(32).toString())
          const v2=socket.alpnProtocol==='md-join-v2'
          issue(key,secret,room,v2?guest.name:guest,false,v2?guest.resume:undefined).then(jwt=>socket.end(v2?JSON.stringify({jwt,canonical}):jwt)).catch(()=>socket.destroy())
        }catch{socket.destroy()}
      }else socket.destroy()
    }
    socket.on('error',()=>socket.destroy())
    socket.on('data',receive)
  })
  // DHT sessions must remain reachable if the original Wi-Fi address disappears.
  const inside=net.createServer(s=>gateway.emit('connection',s))
  inside.maxConnections=256
  gateway.maxConnections=256
  gateway.on('connection',s=>track(sockets,s))
  let extra,closed=false
  async function rebind(address){
    if(extra?.listening)extra.close()
    extra=null
    if(address!==ip){
      const next=net.createServer(s=>gateway.emit('connection',s))
      next.maxConnections=256
      await listen(next,address,port)
      if(closed){next.close();return null}
      extra=next
    }
    return address+(port===defaultPort?'':':'+port)+'/'+pin
  }
  function close(){
    closed=true
    if(extra?.listening)extra.close()
    if(inside.listening)inside.close()
    if(gateway.listening)gateway.close()
    for(const s of sockets)s.destroy()
    if(child?.pid&&child.exitCode===null&&!child.signalCode)child.kill('SIGKILL')
  }
  try{
    await listen(gateway,ip,port)
    const internalPort=stun.length?await listen(inside,loop):null
    const config={port:signal,bind_addresses:[loop],keys:{[key]:secret},room:{max_participants:50},
      rtc:{node_ip:advertised,advertise_internal_ip:advertised!==ip,use_external_ip:false,udp_port:port+2,tcp_port:port+1,enable_loopback_candidate:ip===loop}}
    if(stun.length&&!process.env.MD_PUBLIC_IP){
      // An explicit node_ip disables Pion server-reflexive ICE gathering.
      // Use per-connection UDP sockets so mapped ports need not be preserved.
      config.rtc={port_range_start:49000,port_range_end:49999,tcp_port:port+1,
        use_external_ip:false,use_ice_lite:false,stun_servers:stun,enable_loopback_candidate:ip===loop}
    }
    child=spawn(binary,[],{windowsHide:true,stdio:'ignore',env:{
      PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,
      LIVEKIT_CONFIG:JSON.stringify(config)}})
    child.on('error',()=>{failed=true;close()})
    child.on('exit',()=>{failed=true;close()})
    for(let i=0;i<240;i++){
      await delay(100)
      if(failed)break
      const ok=await fetch('http://'+loop+':'+signal+'/',{signal:AbortSignal.timeout(400)}).then(r=>r.ok,()=>false)
      if(ok)return {
        close,rebind,internalPort,route:canonical,
        ws:'ws://'+loop+':'+signal,token:await issue(key,secret,room,name,true),
        state(){return failed||!gateway.listening?null:active?'active':'ready'},
        park(){active=false},
        async promote(){
          if(failed||!gateway.listening)throw Error('Сервер остановлен')
          this.token=await issue(key,secret,room,name,true)
          active=true
        }
      }
    }
    throw Error('LiveKit не запустился')
  }catch(e){close();throw e}
}

// Local loopback bridge keeps certificate exceptions out of the browser.
// No identifying bytes are sent until the invitation fingerprint matches.
function channel(route,room,sockets,bridge){
  const [addr,pin,...rest]=route.split('/')
  const [ip,custom,...extra]=addr.split(':')
  const port=custom===undefined?defaultPort:Number(custom)
  if(rest.length||extra.length||!net.isIPv4(ip)||!/^([a-f0-9]{64})$/.test(pin)||!/^[a-f0-9]{32}$/.test(room)
     ||(custom!==undefined&&!(ip===loop&&process.env.MD_TEST_LOOPBACK==='1'&&[17943,17946,17949].includes(port))))
    throw Error('Неверный адрес')
  return async function dial(protocol){
    const protocols=protocol==='md-join-v2'?['md-join-v2','md-join']:[protocol]
    const s=track(sockets,tls.connect({host:bridge?.host??ip,port:bridge?.port??port,minVersion:'TLSv1.3',ALPNProtocols:protocols,rejectUnauthorized:false}))
    s.setTimeout(bridge?14000:protocol==='md-check'?2200:5000,()=>s.destroy(Error('Таймаут')))
    await once(s,'secureConnect')
    if(!protocols.includes(s.alpnProtocol)||fingerprint(s.getPeerCertificate().raw)!==pin){
      s.destroy();throw Error('Сертификат хоста не совпадает')
    }
    s.write(room)
    return s
  }
}
export async function checkHost(route,room){
  const sockets=new Set()
  try{
    const socket=await channel(route,room,sockets)('md-check')
    let state=''
    for await(const part of socket){
      state+=part
      if(state.length>6)return null
    }
    return ['active','ready'].includes(state)?state:null
  }catch{return null}
  finally{for(const socket of sockets)socket.destroy()}
}
export async function joinHost(route,room,name,bridge,resume){
  const sockets=new Set()
  const dial=channel(route,room,sockets,bridge)
  const forward=protocol=>net.createServer(s=>{
    track(sockets,s)
    dial(protocol).then(remote=>{
      remote.setTimeout(0)
      if(s.destroyed)remote.destroy()
      else relay(s,remote)
    }).catch(()=>s.destroy())
  })
  const proxy=forward('md-rtc')
  const media=forward('md-media')
  function close(){
    if(media.listening)media.close()
    bridge?.close()
    if(proxy.listening)proxy.close()
    for(const s of sockets)s.destroy()
  }
  try{
    const s=await dial(resume?'md-join-v2':'md-join')
    s.write(JSON.stringify(s.alpnProtocol==='md-join-v2'?{name,resume}:name)+'\n')
    let token=''
    for await(const part of s){
      token+=part
      if(token.length>8192)throw Error('Ошибка токена')
    }
    if(!token)throw Error('Доступ закрыт')
    // A LAN address may change while the original invitation and keys stay
    // valid. Use the original route for elections and authenticated chat.
    let canonical=route
    if(s.alpnProtocol==='md-join-v2'){
      const reply=JSON.parse(token)
      channel(reply.canonical,room,sockets)
      if(reply.canonical.split('/')[1]!==route.split('/')[1]||typeof reply.jwt!=='string')throw Error('Неверный ответ')
      token=reply.jwt
      canonical=reply.canonical
    }
    const local=await listen(proxy,loop)
    const mediaPort=bridge?await listen(media,loop):null
    const [host,port]=route.split('/')[0].split(':')
    const relayEndpoint=bridge||{host,port:Number(port||defaultPort)}
    return {close,ws:'ws://'+loop+':'+local,token,route:canonical,mediaPort,relayEndpoint}
  }catch(e){close();throw e}
}
