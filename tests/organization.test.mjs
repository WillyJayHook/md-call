import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import createNetwork from 'hyperdht/testnet.js'
import org from '../client/organization.cjs'

test('Presence requires the shared ID, correct publisher and fresh timestamp',()=>{
 const id=org.newId(),key=org.derive(id,'names'),pk=randomBytes(32)
 assert(org.valid(id))
 assert(!org.valid('office'))
 const data=org.pack(key,pk,'PrivateName',100000)
 assert(!data.includes('PrivateName'))
 assert.equal(org.unpack(key,pk,data,110000).name,'PrivateName')
 assert(!org.unpack(org.derive(org.newId(),'names'),pk,data,110000))
 assert(!org.unpack(key,randomBytes(32),data,110000))
 assert(!org.unpack(key,pk,data,200000))
 data[18]^=1
 assert(!org.unpack(key,pk,data,110000))
})
test('Organization members see each other but not another group',{timeout:35000},async t=>{
 const lab=await createNetwork(6)
 const opts={host:'127.0.0.1',bootstrap:lab.bootstrap,firewalled:false}
 const id=org.newId(),a=org.presence(id,'Anna',opts),b=org.presence(id,'Boris',opts),c=org.presence(org.newId(),'Chris',opts)
 t.after(async()=>{for(const x of [a,b,c])x.close();await delay(400);await lab.destroy()})
 for(let i=0;i<8;i++){
   await delay(350)
   await Promise.all([a.refresh(),b.refresh(),c.refresh()])
   if(a.status().names.length&&b.status().names.length)break
 }
 assert.deepEqual(a.status(),{online:true,names:['Boris']})
 assert.deepEqual(b.status().names,['Anna'])
 assert.deepEqual(c.status().names,[])
 b.rename('Bob')
 await b.refresh()
 await a.refresh()
 assert.deepEqual(a.status().names,['Bob'])
})
