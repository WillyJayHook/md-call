import test from 'node:test'
import assert from 'node:assert/strict'
import {createInvite,readInvite} from '../client/invite.mjs'
import {api} from '../server/api.mjs'
import {TokenVerifier} from 'livekit-server-sdk'
test('Ключ приглашения отделён от комнаты',async()=>{
 const link=createInvite()
 const a=await readInvite(link)
 const other=await readInvite(link.split('#')[0]+'#'+'0'.repeat(64))
 assert.equal(a.key.byteLength,32)
 assert.equal(a.room,other.room)
 assert.notEqual(a.code,other.code)
 assert.notEqual(createInvite(),link)
 await assert.rejects(readInvite(link.split('#')[0]))
 await assert.rejects(readInvite(link+'?extra'))
})
test('API принимает только имя и комнату, JWT ограничен комнатой',async t=>{
 const secret='x'.repeat(40)
 const server=api('test',secret)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const {room}=await readInvite(createInvite())
 const call=(fields)=>fetch('http://127.0.0.1:'+server.address().port+'/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Test',room,...fields})})
 assert.equal((await call({key:'bad'})).status,400)
 assert.equal((await call({room:'bad'})).status,400)
 assert.equal((await call({name:''})).status,400)
 const {token}=await (await call({})).json()
 const {video}=await new TokenVerifier('test',secret).verify(token)
 assert.equal(video.room,room)
 assert.equal(video.roomJoin,true)
 assert.ok(!video.roomAdmin)
})
test('При смене маршрута ключ и код остаются на клиентах',async()=>{
 const {routedInvite}=await import('../client/invite.mjs')
 const link=createInvite()
 const route='192.168.10.11/'+'a'.repeat(64)
 const local=routedInvite(link,route)
 assert.equal((await readInvite(local)).route,route)
 assert.equal((await readInvite(local)).code,(await readInvite(link)).code)
 assert.equal(routedInvite(local,'backup'),link)
 for(const bad of ['domain.test','127.0.0.1/abc','http://example.test/',''])await assert.rejects(readInvite(routedInvite(link,bad)))
})
import {rank,verified} from '../client/election.mjs'
test('Кандидаты с хорошей связью и большей ёмкостью идут первыми',()=>{
  const ready=[
    {id:'a',capacity:8,quality:'good'},
    {id:'b',capacity:16,quality:'good'},
    {id:'c',capacity:44,quality:'poor'},
    {id:'d',capacity:20,quality:'lost'},
    {id:'e',capacity:0,quality:'excellent'},
    {id:'f',capacity:16,quality:'good'},
  ]
  assert.deepEqual(rank(ready).map(p=>p.id),['b','f','a','c'])
  assert.deepEqual(rank(ready.reverse()).map(p=>p.id),['b','f','a','c'])
})
test('Маршрут подтверждают все, кроме самого кандидата',()=>{
  const peers=['host','one','two']
  const one={id:'one',route:'first',acks:new Set(['host'])}
  const two={id:'two',route:'second',acks:new Set(['host','one'])}
  assert.deepEqual(verified([one,two],peers),[{id:'two',route:'second'}])
  one.acks.add('two')
  assert.equal(verified([one,two],peers).length,2)
  assert.deepEqual(verified([one,two],[...peers,'new']),[])
})
import {controlKey,seal,unseal} from '../client/election.mjs'
test('Команда передачи привязана к встрече, текущему хосту и отправителю',async()=>{
 const {key,room}=await readInvite(createInvite())
 const k=await controlKey(key,room,'first')
 const command={kind:'go',serial:42}
 const bytes=await seal(k,'host',command)
 assert.deepEqual(await unseal(k,'host',bytes),command)
 await assert.rejects(unseal(k,'guest',bytes))
 await assert.rejects(unseal(await controlKey(key,room,'second'),'host',bytes))
 await assert.rejects(unseal(await controlKey(key,'different','first'),'host',bytes))
 bytes[14]^=1
 await assert.rejects(unseal(k,'host',bytes))
})
test('Ключ обнаружения зависит от встречи и медиаключа, но не от хоста',async()=>{
 const {discoveryKey, routedInvite}=await import('../client/invite.mjs')
 const link=createInvite()
 const info=await readInvite(link)
 const key=await discoveryKey(info)
 const updated=await readInvite(routedInvite(link,'192.168.5.1/'+'e'.repeat(64)))
 assert.equal(await discoveryKey(updated),key)
 assert.notEqual(key,link.split('#')[1])
 assert.notEqual(await discoveryKey({...info,room:'b'.repeat(32)}),key)
 assert.notEqual(await discoveryKey({...info,key:new ArrayBuffer(32)}),key)
})

test('Приватный ID восстанавливает приглашение, включая ведущие нули',async()=>{
 const {newMeeting,resolveId,inviteId,routedInvite}=await import('../client/invite.mjs')
 for(let i=0;i<35;i++){
   const plan=await newMeeting()
   assert.deepEqual(await resolveId(plan.id.toLowerCase().replaceAll('-',' ')),plan)
   assert.equal(await inviteId(routedInvite(plan.link,'192.168.1.1/'+'e'.repeat(64))),plan.id)
   await assert.rejects(resolveId(plan.id.slice(0,-1)+(plan.id.endsWith('0')?'1':'0')))
 }
 assert.equal(await inviteId(createInvite()),null)
})
test('Короткая ссылка восстанавливает ключ и содержит контрольную сумму',async()=>{
 const {shortLink,newMeeting,resolveId}=await import('../client/invite.mjs')
 const plan=await newMeeting()
 const link=shortLink(plan.id)
 assert.equal(link.length,39)
 assert.deepEqual(await resolveId(link),plan)
 await assert.rejects(resolveId(link.slice(0,-1)+(link.endsWith('0')?'1':'0')))
})
