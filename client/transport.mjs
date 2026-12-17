// Only use an explicitly configured TURN service. Credentials live in the
// settings window, never in the meeting link, DHT or participant attributes.
export function turnConfig(host,user,password){
  host=host.trim().toLowerCase()
  user=user.trim()
  if(!host&&!user&&!password)return null
  if(host.length>253||!host.includes('.')||!host.split('.').every(part=>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))||!user||!password)
    throw Error('Для TURN укажите домен без протокола и порта, логин и пароль.')
  return {urls:'turns:'+host+':443?transport=tcp',username:user,credential:password}
}
export function nextPath(mode,relayed,configured,tunnel=true){
  if(mode==='auto'&&!tunnel)return 'direct'
  if((mode==='auto'||mode==='direct')&&!relayed)return 'peer'
  if(mode!=='turn'&&configured)return 'turn'
  return null
}
// LiveKit 2.x accepts remote ICE candidates before the offer arrives. Route
// only to the loopback listener tied to this room's pinned TLS connection.
export function tcpCandidate(r,port){
  const manager=r.engine?.pcManager
  if(!manager||!Number.isInteger(port)||port<1||port>65535)return
  for(const pc of [manager.publisher,manager.subscriber]){
    if(!pc)continue
    pc.addIceCandidate({candidate:'candidate:99421 1 tcp 1518280447 127.0.0.1 '+port+' typ host tcptype passive',
      sdpMLineIndex:0}).catch(()=>{})
  }
}
