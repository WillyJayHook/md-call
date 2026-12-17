import test from 'node:test'
import assert from 'node:assert/strict'
import {nextPath,tcpCandidate} from '../client/transport.mjs'

test('Сеть клиентов используется после прямых маршрутов и участника',()=>{
  assert.equal(nextPath('auto',false,true,false),'direct')
  assert.equal(nextPath('direct',false,true),'peer')
  assert.equal(nextPath('auto',false,true),'peer')
  assert.equal(nextPath('peer',false,true),'community')
  assert.equal(nextPath('auto',true,true),'community')
  assert.equal(nextPath('peer',false,false),null)
  assert.equal(nextPath('community',false,true),null)
  assert.equal(nextPath('auto',true,true,true,true),null)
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
