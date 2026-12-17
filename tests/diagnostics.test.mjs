import test from 'node:test'
import assert from 'node:assert/strict'
import diagnostics from '../client/diagnostics.cjs'
const {journal,reason,forWindow}=diagnostics

test('Отчёт не принимает ссылки, ключи, IP, имена и текст исключений',()=>{
 const j=journal()
 for(const secret of ['mdcall://join/test','192.0.2.1','secret-key','Иван','__proto__','constructor']){
   j.log(secret,'ok')
   j.log('room',secret)
   j.log('tls',reason(new Error(secret)),secret)
   j.log('join',{message:secret})
 }
 assert.equal(j.snapshot().length,6)
 for(const {utc,...event} of j.snapshot())assert.deepEqual(event,{stage:'tls',state:'other'})
 assert.equal(reason(Object.assign(new Error('192.0.2.1'),{code:'ECONNRESET'})),'reset')
 assert.equal(reason(new Error('Сертификат хоста не совпадает')),'certificate')
})
test('Журналы окон изолированы, ограничены и очищаются',()=>{
 const a={},b={}
 const j=forWindow(a)
 for(let i=0;i<530;i++)j.log('dht','ok',i)
 assert.equal(j.snapshot().length,500)
 assert.equal(j.snapshot()[0].ms,30)
 assert.equal(forWindow(b).snapshot().length,0)
 j.clear()
 assert.deepEqual(forWindow(a).snapshot(),[])
})
