import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {AccessToken,RoomServiceClient} from 'livekit-server-sdk'

export function api(key,secret,livekitURL=process.env.LIVEKIT_HTTP_URL) {
  if(!key || !secret) throw Error('Укажите LIVEKIT_API_KEY и LIVEKIT_API_SECRET')
  const service=livekitURL?new RoomServiceClient(livekitURL,key,secret):null
  return createServer(async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(!['/join','/active'].includes(req.url)||req.method!='POST'||req.headers['content-type']!='application/json')
      return res.writeHead(404).end()
    try {
      let body=''
      for await(const part of req){ body+=part; if(body.length>512) throw Error() }
      const {room,name,...extra}=JSON.parse(body)
      if(req.url==='/active'){
        if(!service||typeof room!=='string'||!/^[a-f0-9]{32}$/.test(room)||name!==undefined||Object.keys(extra).length)
          return res.writeHead(404).end()
        const rooms=await service.listRooms([room])
        return res.writeHead(rooms.some(r=>r.name===room&&r.numParticipants>0)?204:404).end()
      }
      if(typeof room!=='string'|| !/^[a-f0-9]{32}$/.test(room)|| typeof name!=='string'||
         !name.trim()||name.length>48||Object.keys(extra).length) throw Error()
      const token=new AccessToken(key,secret,{identity:randomUUID(),name:name.trim(),ttl:'5m'})
      token.addGrant({room,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:true,canUpdateOwnMetadata:true})
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({token:await token.toJwt()}))
    } catch {res.writeHead(400).end()}
  })
}
if(import.meta.main) api(process.env.LIVEKIT_API_KEY,process.env.LIVEKIT_API_SECRET)
  .listen(8787,'127.0.0.1',()=>console.log('API на 127.0.0.1:8787'))
