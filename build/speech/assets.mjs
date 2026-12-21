import {readFileSync,writeFileSync,existsSync,mkdirSync,copyFileSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
for(const [dir,model,revision,checksums] of [
  ['whisper','whisper-tiny','5332fcc35e32a33b86612b9a57a89be7906102b1','SHA256.txt'],
  ['whisper-small','whisper-small','2d67713f236afa48a18992566e7647f6ca848e13','small-SHA256.txt']
]){
  const url='https://huggingface.co/Xenova/'+model+'/resolve/'+revision+'/'
  const files=readFileSync('build/speech/'+checksums,'utf8').trim().split(/\r?\n/).map(line=>line.split('  '))
  if(dir==='whisper-small'){
    const bundled=process.env.MD_BUNDLE_SMALL==='1'
    writeFileSync('dist/whisper-small.json',JSON.stringify({bundled,url,files,bytes:251875316}))
    if(!bundled){
      // Drop the generated copy left by an offline build, keeping the .local cache.
      rmSync('dist/whisper-small',{recursive:true,force:true})
      continue
    }
  }
  mkdirSync('dist/'+dir+'/onnx',{recursive:true})
  mkdirSync('.local/'+dir+'/onnx',{recursive:true})
  for(const [hash,name] of files){
    const src='.local/'+dir+'/'+name,dest='dist/'+dir+'/'+name
    const valid=file=>existsSync(file)&&createHash('sha256').update(readFileSync(file)).digest('hex')===hash
    if(valid(dest))continue
    if(!valid(src))execFileSync('curl',['-fsSL','--retry','3',url+name,'-o',src],{stdio:'inherit'})
    if(!valid(src))throw Error('Whisper checksum mismatch '+name)
    copyFileSync(src,dest)
  }
}
for(const file of ['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm']){
  copyFileSync('node_modules/@huggingface/transformers/dist/'+file,'dist/'+file)
}
copyFileSync('client/speech-worker.js','dist/speech-worker.js')
await import('./native.mjs')
