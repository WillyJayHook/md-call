const {verify,createHash}=require('node:crypto')
const {createReadStream}=require('node:fs')
const key=require('./update-key.cjs')
const repo='WillyJayHook/md-call'
const base='https://github.com/'+repo+'/releases/download/'
const latest='https://api.github.com/repos/'+repo+'/releases/latest'
const index='mdcall-update.json'
const valid=v=>typeof v==='string'&&/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(v)
function newer(version,current){
  if(!valid(version)||!valid(current))return false
  const a=version.split('.'),b=current.split('.')
  for(let i=0;i<3;i++)if(a[i]!==b[i])return +a[i]>+b[i]
  return false
}
function suffix(platform,arch,darwinMajor){
  if(platform==='win32'&&arch==='x64')return 'Windows-x64.exe'
  if(platform==='darwin'&&['arm64','x64'].includes(arch)&&darwinMajor>=21)
    return (darwinMajor<24?'macOS12-':'')+'Mac-'+(arch==='arm64'?'AppleSilicon':'Intel')+'.dmg'
  throw Error('Unsupported system')
}
function release(data,current){
  if(!data||data.draft!==false||data.prerelease!==false||typeof data.tag_name!=='string'||!data.tag_name.startsWith('v'))return null
  const version=data.tag_name.slice(1)
  if(!newer(version,current))return null
  if(!data.assets?.some(a=>a.name===index&&a.state==='uploaded'))throw Error('Missing signed manifest')
  return version
}
function select(doc,version,target,publicKey=key){
  if(!valid(version)||typeof doc?.payload!=='string'||typeof doc.signature!=='string'||
    !verify(null,Buffer.from(doc.payload),publicKey,Buffer.from(doc.signature,'base64')))throw Error('Invalid update signature')
  const manifest=JSON.parse(doc.payload)
  if(manifest.project!==repo||manifest.version!==version)throw Error('Wrong release')
  const name='MDCall-'+version+'-'+target
  const asset=manifest.files?.[name]
  if(!asset||!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>1024**3||typeof asset.sha256!=='string'||!/^[a-f0-9]{64}$/.test(asset.sha256))throw Error('Missing update package')
  return {version,name,url:base+'v'+version+'/'+name,size:asset.size,sha256:asset.sha256}
}
async function digest(file){
  const hash=createHash('sha256')
  let size=0
  for await(const part of createReadStream(file)){hash.update(part);size+=part.length}
  return {size,sha256:hash.digest('hex')}
}
async function matches(file,expected){
  const actual=await digest(file)
  return actual.size===expected.size&&actual.sha256===expected.sha256
}
module.exports={repo,base,latest,index,valid,newer,suffix,release,select,digest,matches}
