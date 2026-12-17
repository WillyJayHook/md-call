import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import DHT from 'hyperdht'
import testnet from 'hyperdht/testnet.js'
import community from '../client/community.cjs'

test('Добровольный узел вне встречи соединяет два клиента без раскрытия ключа', {timeout:40000},async t=>{
  const lab=await testnet(6)
  const opts={host:'127.0.0.1',bootstrap:lab.bootstrap,firewalled:false,ephemeral:true}
  const relay=community.volunteer(opts)
  const host=new DHT(opts),guest=new DHT(opts),sockets=new Set()
  const key=randomBytes(32).toString('hex'),route='127.0.0.1/'+randomBytes(32).toString('hex')
  const echo=createServer(s=>{s.on('error',()=>s.destroy());s.pipe(s)})
  let registration
  t.after(async()=>{
    registration?.close();relay.close();echo.close()
    for(const s of sockets)s.destroy()
    await Promise.all([host.destroy({force:true}),guest.destroy({force:true})])
    await lab.destroy()
  })
  echo.listen(0,'127.0.0.1')
  await once(echo,'listening')
  await relay.ready
  await delay(350)
  registration=community.register(host,key,{route,state:()=>'active'},echo.address().port)
  let result
  for(let n=0;n<40&&!result;n++){
    await delay(150)
    result=await community.find(guest,key,sockets)
  }
  assert.equal(result?.route,route,JSON.stringify(relay.status()))
  assert.equal(await community.find(guest,'0'.repeat(64),sockets),null)
  await assert.rejects(community.request(guest,key,result.peer,sockets,route+'x'))
  const stream=await community.request(guest,key,result.peer,sockets,route)
  const bytes=randomBytes(4096)
  stream.write(bytes)
  assert.deepEqual((await once(stream,'data'))[0],bytes)
  assert(relay.status().total>=8192)
  const ended=new Promise(resolve=>stream.once('close',resolve))
  relay.close()
  await ended
  assert(!relay.status().online)
})
