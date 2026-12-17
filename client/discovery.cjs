const dgram=require('node:dgram')
const {createHmac,randomBytes,timingSafeEqual}=require('node:crypto')
const {isIPv4}=require('node:net')
const port=17939,group='239.255.179.39'
const loop=process.env.MD_TEST_LOOPBACK==='1'
const mac=(key,value)=>createHmac('sha256',Buffer.from(key,'hex')).update(value).digest('hex')
const equal=(a,b)=>typeof b==='string'&&/^[0-9a-f]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const valid=(ip,key)=>isIPv4(ip)&&/^[a-f0-9]{64}$/.test(key)
function close(s){try{s.close()}catch{}}
function announce(ip,key,route){
  if(!valid(ip,key))return ()=>{}
  const s=dgram.createSocket({type:'udp4',reuseAddr:true})
  s.on('error',()=>close(s))
  s.on('message',(buf,peer)=>{
    if(buf.length!==97)return
    const [nonce,signature]=buf.toString().split('|')
    if(!/^[0-9a-f]{32}$/.test(nonce)||!equal(mac(key,'find:'+nonce),signature))return
    s.send(route+'|'+mac(key,'reply:'+nonce+':'+route),peer.port,peer.address)
  })
  s.bind(port,loop?'127.0.0.1':'0.0.0.0',()=>{
    try{if(!loop)s.addMembership(group,ip)}catch{close(s)}
  })
  return ()=>close(s)
}
function discover(ip,key){
  if(!valid(ip,key))return Promise.resolve(null)
  return new Promise(resolve=>{
    const nonce=randomBytes(16).toString('hex')
    const request=nonce+'|'+mac(key,'find:'+nonce)
    const s=dgram.createSocket('udp4')
    let retry,done=false
    const timer=setTimeout(()=>finish(null),1700)
    function finish(route){
      if(done)return
      done=true
      clearTimeout(timer);clearInterval(retry);close(s);resolve(route)
    }
    s.on('error',()=>finish(null))
    s.on('message',buf=>{
      if(buf.length>200)return
      const [route,signature]=buf.toString().split('|')
      if(equal(mac(key,'reply:'+nonce+':'+route),signature))finish(route)
    })
    s.bind(0,ip,()=>{
      if(done)return
      try{
        if(!loop){s.setMulticastInterface(ip);s.setMulticastTTL(1)}
        const send=()=>s.send(request,port,loop?'127.0.0.1':group)
        send();retry=setInterval(send,450)
      }catch{finish(null)}
    })
  })
}
module.exports={announce,discover}
