const path=require('node:path')
const {mkdir,rename,rm}=require('node:fs/promises')
const {createWriteStream}=require('node:fs')
const {createHash,randomUUID}=require('node:crypto')
const {pipeline}=require('node:stream/promises')
const {digest}=require('./update-policy.cjs')

// Only the build's pinned manifest supplies URLs, filenames and hashes.
// Keep verified files across retries, never expose a partial file to Whisper.
async function prepareSmall(root,model,{download=false,signal,progress=()=>{},request=fetch}={}){
  let bytes=0,percent=-1
  function count(n){
    bytes+=n
    if(bytes>model.bytes)throw Error('Whisper download too large')
    const value=Math.floor(100*bytes/model.bytes)
    if(value!==percent)progress(percent=value)
  }
  for(const [hash,name] of model.files){
    signal?.throwIfAborted()
    const file=path.join(root,'whisper-small',name)
    const cached=await digest(file).catch(()=>null)
    if(cached?.sha256===hash){count(cached.size);continue}
    if(!download)return false
    await mkdir(path.dirname(file),{recursive:true,mode:0o700})
    const temp=file+'.'+randomUUID()+'.part'
    try{
      const res=await request(model.url+name,{signal})
      if(!res.ok||!res.url.startsWith('https://'))throw Error('Whisper unavailable')
      const sha=createHash('sha256')
      await pipeline(res.body,async function* (source){
        for await(const part of source){
          count(part.length)
          sha.update(part)
          yield part
        }
      },createWriteStream(temp,{flags:'wx',mode:0o600}),{signal})
      if(sha.digest('hex')!==hash)throw Error('Whisper checksum mismatch')
      await rename(temp,file)
    }finally{await rm(temp,{force:true})}
  }
  return bytes===model.bytes
}
module.exports={prepareSmall}
