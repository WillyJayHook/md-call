import {spawn} from 'node:child_process'
import {once} from 'node:events'
import electron from 'electron'
import {api} from './server/api.mjs'
import './build.mjs'
const env={...process.env}
let server,requests=0
if(process.argv.includes('--backup')){
  server=api('devkey','secret','http://127.0.0.1:7880')
  server.on('request',()=>requests++)
  server.listen(8787,'127.0.0.1')
  await once(server,'listening')
  Object.assign(env,{MD_API:'http://127.0.0.1:8787',MD_WS:'ws://127.0.0.1:7880',MD_TEST_BACKUP:'1'})
}else{
  delete env.MD_API
  delete env.MD_WS
}
if(process.argv.includes('--test')){
  env.MD_TEST_LOOPBACK='1'
  delete env.MD_PUBLIC_IP
}
const stopLab=process.argv.includes('--internet')?await (await import('./tests/ice-lab.mjs')).lab(env):null
const test=process.argv.includes('--continuity')?'continuity':process.argv.includes('--transfer')?'transfer':'smoke'
const child=spawn(electron,[process.argv.includes('--test')?'tests/'+test+'.cjs':'.'],{stdio:'inherit',env})
try{process.exitCode=(await once(child,'exit'))[0]??1}finally{server?.close();await stopLab?.()}

if(server&&test!=='smoke'){
  console.log('Backup API requests:',requests)
  if(requests!==0)process.exitCode=1
}
