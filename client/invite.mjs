const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
export function createInvite(){
  const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)))
  return 'mdcall://join/'+random(16)+'#'+random(32)
}
export async function readInvite(value){
  const [base,fragment,...tail]=value.trim().split('#')
  const [address,route,...extra]=base.split('?via=')
  if(tail.length||extra.length||(route!==undefined&&!/^([0-9]{1,3}\.){3}[0-9]{1,3}(?::1794[369])?\/[a-f0-9]{64}$/.test(route)))
    throw Error('Неверный маршрут встречи')
  const match=/^mdcall:\/\/join\/([a-f0-9]{32})#([a-f0-9]{64})$/.exec(address+'#'+fragment)
  if(!match) throw Error('Вставьте полную ссылку MD Связь')
  const key=Uint8Array.from(match[2].match(/../g),s=>parseInt(s,16)).buffer
  const hash=hex(await crypto.subtle.digest('SHA-256',key))
  return {route:route??'backup',room:match[1],key,code:hash.slice(0,16).match(/..../g).join(' ').toUpperCase()}
}

export function routedInvite(value,route){
  const [address,key]=value.trim().split('#')
  return address.split('?')[0]+(route==='backup'?'':'?via='+route)+'#'+key
}

// A network discovery credential is scoped to the room, independent of media keys.
export async function discoveryKey({room,key}){
  const utf8=new TextEncoder()
  const raw=await crypto.subtle.importKey('raw',key,'HKDF',false,['deriveBits'])
  return hex(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:utf8.encode(room),
    info:utf8.encode('md.discovery.v1')},raw,256))
}

// An ID is a private invitation. Only a separate hash is exposed as the room name.
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ'
async function fromSeed(seed){
  const digest=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('md.plan.v1:'+seed)))
  const room=digest.slice(0,32)
  const link='mdcall://join/'+room+'#'+seed+digest.slice(32)
  let bits=BigInt('0x'+seed+digest.slice(0,3)),id=''
  for(let i=0;i<28;i++){
    id=alphabet[Number(bits&31n)]+id
    bits>>=5n
  }
  return {id:id.match(/.{4}/g).join('-'),link}
}
export const newMeeting=()=>fromSeed(hex(crypto.getRandomValues(new Uint8Array(16))))
export const shortLink=id=>'mdcall://m/'+id.replaceAll('-','')
export async function resolveId(value){
  value=value.trim().replace(/^mdcall:\/\/m\//i,'')
  const text=value.toUpperCase().replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1')
  if(text.length!==28||[...text].some(c=>!alphabet.includes(c)))throw Error('Введите полный ID встречи или ссылку')
  const bits=[...text].reduce((n,c)=>n*32n+BigInt(alphabet.indexOf(c)),0n)
  const result=await fromSeed((bits>>12n).toString(16).padStart(32,'0'))
  if(result.id.replaceAll('-','')!==text)throw Error('Проверьте символы ID встречи')
  return result
}
export async function inviteId(value){
  const [addr,key]=value.trim().split('#')
  const plan=await fromSeed(key.slice(0,32))
  return plan.link===addr.split('?')[0]+'#'+key?plan.id:null
}
