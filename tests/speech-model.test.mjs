import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {prepareSmall} from '../client/speech-model.cjs'

const url='https://example.test/whisper-small/'
const samples={'config.json':'{}','onnx/encoder.onnx':'audio model'}
const model={url,bytes:13,files:Object.entries(samples).map(([name,value])=>[
  createHash('sha256').update(value).digest('hex'),name
])}
const response=value=>({ok:true,url,body:new Response(value).body})
async function cache(t){
  const root=await mkdtemp(join(tmpdir(),'md-model-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  return root
}

test('Small is opt-in, works offline and repairs only damaged files',async t=>{
  const root=await cache(t)
  const requests=[]
  const request=async path=>{
    requests.push(path)
    return response(samples[path.slice(url.length)])
  }
  assert.equal(await prepareSmall(root,model,{request}),false)
  assert.deepEqual(requests,[])
  const progress=[]
  assert(await prepareSmall(root,model,{download:true,request,progress:n=>progress.push(n)}))
  assert.equal(progress.at(-1),100)
  assert(await prepareSmall(root,model,{request}))
  assert.deepEqual(requests,Object.keys(samples).map(name=>url+name))
  const file=join(root,'whisper-small','onnx','encoder.onnx')
  await writeFile(file,'bad')
  assert.equal(await prepareSmall(root,model,{request}),false)
  assert(await prepareSmall(root,model,{download:true,request}))
  assert.equal(requests.length,3)
  assert.equal(await readFile(file,'utf8'),samples['onnx/encoder.onnx'])
})

test('Small rejects invalid content and leaves no partial files after cancellation',async t=>{
  const root=await cache(t)
  for(const body of ['!!','x'.repeat(model.bytes+1)]){
    await assert.rejects(prepareSmall(root,model,{download:true,request:async()=>response(body)}))
    assert.deepEqual(await readdir(join(root,'whisper-small')),[])
  }
  const controller=new AbortController()
  await assert.rejects(prepareSmall(root,model,{download:true,signal:controller.signal,
    request:async()=>response('{}'),progress:()=>controller.abort()}),{name:'AbortError'})
  assert.deepEqual(await readdir(join(root,'whisper-small')),[])
})
