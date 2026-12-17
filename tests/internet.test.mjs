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
  await service.activate()
  assert.equal(await guest.discover(),route)
  assert.equal(await stranger.discover(),null)
  assert.equal(await guest.check(route),'active')
  const bridge=await guest.bridge(route)
  const s=connect(bridge.port,bridge.host)
  const data=randomBytes(4500)
  s.write(data)
  assert.deepEqual((await once(s,'data'))[0],data)
  s.destroy()
})
