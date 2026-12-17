import test from 'node:test'
import assert from 'node:assert/strict'
import {turnConfig,nextPath,tcpCandidate} from '../client/transport.mjs'

test('TURN отключён по умолчанию и разрешён только после прямого пути и участника',()=>{
  assert.equal(turnConfig('','',''),null)
  assert.equal(nextPath('auto',false,true,false),'direct')
  assert.equal(nextPath('direct',false,true),'peer')
  assert.equal(nextPath('auto',false,true),'peer')
  assert.equal(nextPath('peer',false,true),'turn')
  assert.equal(nextPath('auto',true,true),'turn')
  assert.equal(nextPath('peer',false,false),null)
  assert.equal(nextPath('turn',false,true),null)
})
test('Резерв ограничен TURN через TLS на TCP 443',()=>{
  assert.deepEqual(turnConfig(' relay.example.org ',' a ','b'),{
    urls:'turns:relay.example.org:443?transport=tcp',username:'a',credential:'b'
  })
  for(const host of ['foo','relay.example:80','a.b?transport=udp','x@y.z','turn:abc.de','https://relay.example'])
    assert.throws(()=>turnConfig(host,'a','b'))
  assert.throws(()=>turnConfig('relay.example','a',''))
})
test('Для обоих ICE-транспортов используется только локальный порт защищённого канала',()=>{
  const seen=[]
  const pc={async addIceCandidate(c){seen.push(c)}}
  const room={engine:{pcManager:{publisher:pc,subscriber:pc}}}
  for(const port of [-1,0,65536,'80',null])tcpCandidate(room,port)
  assert.equal(seen.length,0)
  tcpCandidate(room,51111)
  assert.equal(seen.length,2)
  assert.match(seen[0].candidate,/127\.0\.0\.1 51111 typ host tcptype passive$/)
})
