import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer,connect} from 'node:net'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import createNetwork from 'hyperdht/testnet.js'
import {Internet} from '../client/internet.cjs'

test('Закрытая DHT, проверка хоста, поиск и двустороннее соединение', {timeout:40000},async t=>{
  const network=await createNetwork(6)
  const options={host:'127.0.0.1',bootstrap:network.bootstrap,firewalled:false}
  const key=randomBytes(32).toString('hex')
  const host=new Internet(key,options),guest=new Internet(key,options)
  const stranger=new Internet(randomBytes(32).toString('hex'),options)
  const echo=createServer(s=>s.pipe(s))
  t.after(async()=>{
    echo.close()
    host.close();guest.close();stranger.close()
    await network.destroy()
  })
  echo.listen(0,'127.0.0.1')
  await once(echo,'listening')
  const route='192.168.3.5/'+randomBytes(32).toString('hex')
  let state='ready'
  const service=host.serve({route,state:()=>state},'127.0.0.1',echo.address().port)
  await service.ready
  assert.equal(await guest.check(route),'ready')
  state='active'
  assert.equal(service.published,false)
  const early=guest.discover()
  await new Promise(resolve=>setTimeout(resolve,300))
  await service.activate()
  assert.equal(service.published,true)
  assert.equal(await early,route)
  assert.equal(await stranger.discover(),null)
  assert.equal(stranger.lookupState,'empty')
  assert.equal(await guest.check(route),'active')
  // The VPN allows the initial probe but refuses a new DHT handshake.
  let attempts=0
  guest.open=async()=>{attempts++;throw Error('new dial blocked')}
  const bridge=await guest.bridge(route)
  const s=connect(bridge.port,bridge.host)
  const data=randomBytes(4500)
  s.write(data)
  assert.deepEqual((await once(s,'data'))[0],data)
  assert.equal(attempts,0)
  assert.equal(guest.warm.size,0)
  s.destroy()
})

test('Проверенный маршрут доступен до завершения медленного поиска', {timeout:3000},async()=>{
  let end
  const blocked=new Promise(resolve=>{end=resolve})
  const peer={publicKey:randomBytes(32),relayAddresses:[{host:'127.0.0.1',port:1234}]}
  const query={
    async *[Symbol.asyncIterator](){yield {peers:[peer]};await blocked},
    destroy(){end()}
  }
  const guest=Object.create(Internet.prototype)
  guest.log=()=>{}
  guest.dht={lookup:()=>query}
  guest.hints=new Map()
  guest.inspect=async()=>({state:'active',route:'verified'})
  assert.equal(await guest.discover(),'verified')
  assert.deepEqual(guest.hints.get('verified'),peer.relayAddresses)
})

test('После ошибки публикации хост сам повторяет объявление', {timeout:10000},async t=>{
  const network=await createNetwork(6)
  const host=new Internet(randomBytes(32).toString('hex'),{
    host:'127.0.0.1',bootstrap:network.bootstrap,firewalled:false
  })
  t.after(async()=>{host.close();await network.destroy()})
  const route='192.168.3.5/'+randomBytes(32).toString('hex')
  const service=host.serve({route,state:()=>'active'},'127.0.0.1',17940)
  await service.ready
  const announce=host.dht.announce.bind(host.dht)
  let attempts=0
  host.dht.announce=(...args)=>{
    if(++attempts===1)throw Error('offline')
    return announce(...args)
  }
  await service.activate()
  assert.equal(service.published,false)
  for(let i=0;i<60&&!service.published;i++)await new Promise(resolve=>setTimeout(resolve,100))
  assert.equal(attempts,2)
  assert.equal(service.published,true)
  service.close()
  assert.equal(service.published,false)
})
