export function nextPath(mode,relayed,enabled,tunnel=true,community=false){
  if(community||mode==='community')return null
  if(mode==='auto'&&!tunnel)return 'direct'
  if((mode==='auto'||mode==='direct')&&!relayed)return 'peer'
  return enabled?'community':null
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
