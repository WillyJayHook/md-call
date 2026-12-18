const DHT=require('hyperdht'),lab=require('hyperdht/testnet.js'),org=require('../client/organization.cjs')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function main(){
 const network=await lab(8)
 const options={host:'127.0.0.1',bootstrap:network.bootstrap,firewalled:false,ephemeral:true}
 const id=org.newId(),topic=org.derive(id,'lookup'),key=org.derive(id,'names')
 const dht=new DHT(options),queue=Array.from({length:49},(_,i)=>'Peer '+i)
 let guest
 try{
   await Promise.all(Array.from({length:4},async()=>{
    while(queue.length){
      const name=queue.shift(),pair=DHT.keyPair()
      await dht.mutablePut(pair,org.pack(key,pair.publicKey,name,Date.now()),{seq:1})
      await dht.announce(topic,pair,[]).finished()
    }
   }))
   guest=org.presence(id,'Me',options)
   for(let i=0;i<4;i++){
     await guest.refresh()
     const n=new Set(guest.status().names).size
     console.log('Round',i+1, 'visible including self',n+1)
     if(n===49)return
     await delay(500)
   }
   throw Error('incomplete')
 }finally{guest?.close();await dht.destroy({force:true});await delay(400);await network.destroy()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
