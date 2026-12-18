import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import createNetwork from 'hyperdht/testnet.js'
import org from '../client/organization.cjs'
import {newMeeting} from '../client/invite.mjs'

test('Адресный вызов, занято, отказ, отмена, ответ и тайм-аут',{timeout:45000},async t=>{
 const network=await createNetwork(6)
 const opts={host:'127.0.0.1',bootstrap:network.bootstrap,firewalled:false}
 const id=org.newId(),events=[[],[],[]]
 let busy=true
 const peers=['Anna','Boris','Boris'].map((name,i)=>org.presence(id,name,opts,{
   ringMs:1500,notify:e=>events[i].push(e),busy:()=>i===1&&busy
 }))
 const [a,b,c]=peers
 t.after(async()=>{for(const p of peers)p.close();await delay(400);await network.destroy()})
 for(let i=0;i<8;i++){
   await Promise.all(peers.map(p=>p.refresh()))
   if(peers.every(p=>p.status().peers.filter(m=>m.callable).length===2))break
   await delay(350)
 }
 const target=a.status().peers.find(m=>c.status().peers.some(n=>n.ref===m.ref))
 assert(target?.callable)
 const dial=()=>assert(a.command('dial',target.ref))
 const next=async(i,type)=>{
   for(let j=0;j<120&&!events[i].length;j++)await delay(30)
   const event=events[i].shift()
   assert.equal(event?.type,type)
   return event
 }
 dial();await next(0,'dialing');await next(0,'busy')
 busy=false
 dial();await next(0,'dialing');await next(0,'ringing')
 const first=await next(1,'incoming')
 assert.equal(first.name,'Anna')
 assert.equal(first.id,undefined)
 assert(!b.command('accept','wrong'))
 assert(b.command('decline',first.ref))
 await next(1,'dismissed');await next(0,'declined')
 await delay(2050)
 dial();const outgoing=await next(0,'dialing');await next(0,'ringing');await next(1,'incoming')
 assert(a.command('cancel',outgoing.ref));await next(0,'cancelled');await next(1,'cancelled')
 await delay(2050)
 dial();await next(0,'dialing');await next(0,'ringing')
 const request=await next(1,'incoming')
 assert(b.command('accept',request.ref))
 await next(1,'accepted')
 const host=await next(0,'host')
 const room=await newMeeting()
 assert(a.command('room',host.ref,room.id))
 assert.equal((await next(1,'join')).id,room.id)
 assert(b.command('joined',request.ref))
 await next(0,'connected');await next(1,'connected')
 await delay(2050)
 dial();await next(0,'dialing');await next(0,'ringing');await next(1,'incoming')
 await delay(1800)
 assert(events[0].some(e=>['missed','cancelled'].includes(e.type)))
 assert(events[1].some(e=>['missed','cancelled'].includes(e.type)))
 assert.deepEqual(events[2],[])
})
