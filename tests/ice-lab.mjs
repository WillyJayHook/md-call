import {createSocket} from 'node:dgram'
import {once} from 'node:events'
import {networkInterfaces} from 'node:os'
import createNetwork from 'hyperdht/testnet.js'

// A private DHT and an endpoint-independent UDP mapping for each test socket.
// Only accepts this computer’s own addresses, for local WebRTC test endpoints.
export async function lab(env){
  const net=await createNetwork(6)
  const server=createSocket('udp4')
  const sockets=new Map()
  let checks=0,media=0
  const loop=Object.values(networkInterfaces()).flat().find(i=>!i.internal&&i.family==='IPv4'&&/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(i.address))?.address||'127.0.0.1'
  const owned=new Set([loop,'127.0.0.1'])
  async function allocate(privatePort,privateAddress){
    const outside=createSocket('udp4')
    outside.on('error',()=>{})
    outside.on('message',async(data,peer)=>{
      if(!owned.has(peer.address)||peer.port===privatePort||!sockets.has(peer.port))return
      const from=await sockets.get(peer.port)
      if(!sockets.size)return
      if(data.length>=20&&data.readUInt32BE(4)===0x2112a442)checks++
      else if(data.length>=12&&data[0]>>6===2)media++
      from.send(data,privatePort,privateAddress)
    })
    outside.bind(0,loop)
    await once(outside,'listening')
    return outside
  }
  server.on('message',async(buf,peer)=>{
    if(!owned.has(peer.address)||buf.length<20||buf.readUInt16BE()!==1||buf.readUInt32BE(4)!==0x2112a442)return
    if(!sockets.has(peer.port))sockets.set(peer.port,allocate(peer.port,peer.address))
    const mapped=await sockets.get(peer.port)
    if(!sockets.size)return
    const result=Buffer.alloc(32)
    result.writeUInt16BE(0x101);result.writeUInt16BE(12,2)
    buf.copy(result,4,4,20)
    result.writeUInt16BE(0x20,20);result.writeUInt16BE(8,22)
    result[25]=1
    result.writeUInt16BE(mapped.address().port^0x2112,26)
    loop.split('.').forEach((octet,i)=>{result[i+28]=Number(octet)^buf[4+i]})
    server.send(result,peer.port,peer.address)
  })
  server.bind(0,loop)
  await once(server,'listening')
  Object.assign(env,{MD_TEST_INTERNET:'1',MD_TEST_BOOTSTRAP:JSON.stringify(net.bootstrap),
    MD_STUN:loop+':'+server.address().port})
  return async()=>{
    console.log('STUN binding sources:',sockets.size,'mapped checks:',checks,'mapped RTP:',media)
    if(sockets.size<2||checks===0||media===0)process.exitCode=1
    server.close()
    const active=Array.from(sockets.values())
    sockets.clear()
    for(const entry of active)(await entry).close()
    await net.destroy()
  }
}
