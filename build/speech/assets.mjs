import {readFileSync,existsSync,mkdirSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
for(const [dir,model,revision,checksums] of [
  ['whisper','whisper-tiny','5332fcc35e32a33b86612b9a57a89be7906102b1','SHA256.txt'],
  ['whisper-small','whisper-small','2d67713f236afa48a18992566e7647f6ca848e13','small-SHA256.txt']
]){
  mkdirSync('dist/'+dir+'/onnx',{recursive:true})
  mkdirSync('.local/'+dir+'/onnx',{recursive:true})
  const url='https://huggingface.co/Xenova/'+model+'/resolve/'+revision+'/'
  for(const line of readFileSync('build/speech/'+checksums,'utf8').trim().split('\n')){
    const [hash,name]=line.split('  ')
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
