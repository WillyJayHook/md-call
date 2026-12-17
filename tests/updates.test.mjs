import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign,createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
const require=createRequire(import.meta.url)
const {privateKey,publicKey}=generateKeyPairSync('ed25519')
// A test-only trust root in this test process. Production has no test key switch.
const file=require.resolve('../client/update-key.cjs')
require(file)
require.cache[file].exports=publicKey
const {newer,suffix,release,select,repo,latest,base,index}=require('../client/update-policy.cjs')
const {check,setup}=require('../client/updates.cjs')
const version='0.5.0',target='Windows-x64.exe',name='MDCall-'+version+'-'+target
const data=Buffer.from('test package')
const descriptor={size:data.length,sha256:createHash('sha256').update(data).digest('hex')}
const metadata={draft:false,prerelease:false,tag_name:'v'+version,assets:[{name:index,state:'uploaded'}]}
function manifest(options={}){
  const payload=JSON.stringify({version,project:repo,files:{[name]:descriptor},...options})
  return {payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')}
}
test('Only a newer, stable, published version qualifies',()=>{
  assert(newer('0.10.0','0.9.9'))
  for(const candidate of ['0.4.0','0.3.9','0.4.1-rc.1','x','01.1.1','../../file'])
    assert.equal(newer(candidate,'0.4.0'),false)
  for(const fields of [{draft:true},{prerelease:true},{tag_name:'0.5.0'},{tag_name:'v0.4.0'}])
    assert.equal(release({...metadata,...fields},'0.4.0'),null)
  assert.equal(release(null,'0.4.0'),null)
  assert.throws(()=>release({...metadata,assets:[]},'0.4.0'))
})
test('Five installer variants follow the local OS and CPU',()=>{
  assert.equal(suffix('win32','x64',10),target)
  for(const [arch,label] of [['arm64','AppleSilicon'],['x64','Intel']]){
    for(const major of [21,22,23])assert.equal(suffix('darwin',arch,major),'macOS12-Mac-'+label+'.dmg')
    for(const major of [24,25,26])assert.equal(suffix('darwin',arch,major),'Mac-'+label+'.dmg')
  }
  assert.throws(()=>suffix('darwin','x64',20))
  assert.throws(()=>suffix('linux','x64',6))
})
test('Manifest binds project, tag, artifact and verification key',()=>{
  const doc=manifest()
  assert.equal(select(doc,version,target).url,base+'v'+version+'/'+name)
  assert.throws(()=>select({...doc,payload:doc.payload+' '},version,target))
  assert.throws(()=>select(doc,version,target,generateKeyPairSync('ed25519').publicKey))
  assert.throws(()=>select(manifest({project:'other'}),version,target))
  assert.throws(()=>select(doc,'0.6.0',target))
  assert.throws(()=>select(doc,version,'other'))
  assert.throws(()=>select(manifest({files:{[name]:{...descriptor,size:2**32}}}),version,target))
})
test('Reject damaged packages, cache verified files, recheck after tampering',async t=>{
  const folder=await mkdtemp(path.join(os.tmpdir(),'md-update-test-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  let transfers=0
  const fixture={folder,current:'0.4.0',target,notify(){},
    read:async url=>{
      if(url===latest)return metadata
      assert.equal(url,base+'v'+version+'/'+index)
      return manifest()
    },
    transfer:async(_,dest)=>{transfers++;await writeFile(dest,data)}}
  await assert.rejects(check({...fixture,transfer:async(_,dest)=>writeFile(dest,Buffer.alloc(data.length))}))
  const result=await check(fixture)
  assert.deepEqual(await readFile(result.file),data)
  await check(fixture)
  assert.equal(transfers,1)
  await writeFile(result.file,'invalid')
  await check(fixture)
  assert.equal(transfers,2)
})
test('IPC rejects foreign senders and never installs a release during a meeting',async t=>{
  const folder=await mkdtemp(path.join(os.tmpdir(),'md-guard-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const cache=path.join(folder,'release-cache')
  const {mkdir}=await import('node:fs/promises')
  await mkdir(cache)
  const assets={[name]:descriptor}
  const win={webContents:{mainFrame:{},send(){}},isDestroyed:()=>false}
  const event={sender:win.webContents,senderFrame:win.webContents.mainFrame}
  let handler
  const app={isPackaged:true,getVersion:()=>'0.4.0',getPath:()=>folder,quit(){assert.fail('never quit')}}
  await writeFile(path.join(cache,name),data)
  const original=global.fetch
  t.after(()=>{global.fetch=original})
  global.fetch=async url=>{
    const response=new Response(JSON.stringify(url===latest?metadata:manifest({files:assets})))
    Object.defineProperty(response,'url',{value:url})
    return response
  }
  t.mock.method(require('../client/update-policy.cjs'),'suffix',()=>target)
  setup({app,ipcMain:{handle:(_,fn)=>handler=fn}},win,()=>true)
  await assert.rejects(handler({},'check'))
  assert.equal((await handler(event,'check')).phase,'ready')
  assert.equal((await handler(event,'install')).phase,'ready')
})
