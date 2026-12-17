import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {deferredInternet} from '../client/deferred.cjs'

test('Прямой вход и завершение звонка не создают узел поиска',()=>{
  let starts=0
  const network=deferredInternet('meeting',()=>{starts++})
  assert.equal(network.secret,'meeting')
  assert.equal(network.closed,false)
  network.close()
  assert.equal(starts,0)
  assert.throws(()=>network.discover(),/завершён/)
})

test('Поиск, мост и смена роли используют один узел до выхода',()=>{
  let starts=0,stops=0
  const network=deferredInternet('meeting',()=>{
    starts++
    return {check:r=>r,discover:()=>42,bridge:r=>r,serve:(s,ip,port)=>port,close:()=>stops++}
  })
  assert.equal(network.check('active'),'active')
  assert.equal(network.discover(),42)
  assert.equal(network.bridge('route'),'route')
  assert.equal(network.serve({},'127.0.0.1',17940),17940)
  network.close()
  network.close()
  assert.equal(starts,1)
  assert.equal(stops,1)
})

test('Установщик ограничивает входящие правила программой, частной сетью и подсетью',()=>{
  const text=readFileSync(new URL('../build/windows-firewall.nsh',import.meta.url),'utf8')
  const commands=text.split('\n').filter(l=>l.includes('netsh.exe'))
  assert.equal(commands.length,2)
  for(const cmd of commands){
    assert.match(cmd,/dir=in /)
    assert.match(cmd,/profile=private\b/)
    assert.match(cmd,/program="\$INSTDIR\\/)
    assert.match(cmd,/name="app\.mdcall\.desktop\.LAN\.v1\./)
  }
  assert.match(commands.find(l=>l.includes('add rule')),/remoteip=LocalSubnet /)
  assert.match(text,/MB_DEFBUTTON2.*\/SD IDNO IDNO mdLANEnd/)
  assert(text.includes('StrCmp $mdHadLAN "1" mdApplyLAN mdLANEnd'))
  const add=[...text.matchAll(/!insertmacro mdAllowLAN ("[^"]+" "[^"]+") (TCP|UDP) "([0-9,-]+)"/g)]
  assert.deepEqual(add.map(m=>m[2]+' '+m[3]),['UDP 17939','TCP 17940','TCP 17941','UDP 17942,49000-49999'])
  for(const [,pair] of add)assert(text.includes('!insertmacro mdRemoveRule '+pair))
  assert.match(text,/!macro customUnInstall[\s\S]+!insertmacro mdRemoveLAN/)
})
