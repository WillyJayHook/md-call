import {execFileSync} from 'node:child_process'
import {mkdirSync,copyFileSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
const source='github.com/livekit/livekit-server@v1.14.1'
const {Dir,Sum}=JSON.parse(execFileSync('go',['mod','download','-json',source],{encoding:'utf8'}))
if(!Dir||!Sum)throw Error('LiveKit module unavailable')
const target=process.argv[2]
const os=target?.split('-')[0]??(process.platform==='win32'?'windows':process.platform)
const arch=target?.split('-')[1]??(process.arch==='x64'?'amd64':process.arch)
if(target&&!/^(darwin-(amd64|arm64)|windows-amd64)$/.test(target))throw Error('Unknown target')
const folder=resolve(target?'.local/release/'+target:'.local/bin')
mkdirSync(folder,{recursive:true})
const output=resolve(folder,'livekit-server'+(os==='windows'?'.exe':''))
execFileSync('go',['build','-ldflags=-s -w','-o',output,'./cmd/server'],{cwd:Dir,stdio:'inherit',
  env:{...process.env,...(target?{GOOS:os,GOARCH:arch,CGO_ENABLED:os==='darwin'?'1':'0'}:{})}})
rmSync(resolve(folder,'LICENSE-LiveKit.txt'),{force:true})
copyFileSync(resolve(Dir,'LICENSE'),resolve(folder,'LICENSE-LiveKit.txt'))
console.log(source,Sum,output)
