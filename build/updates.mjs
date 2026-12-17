import {readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,basename} from 'node:path'
import {sign} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import policy from '../client/update-policy.cjs'
const {repo,index,valid,digest,select}=policy
const {version}=JSON.parse(await readFile('package.json','utf8'))
if(!valid(version))throw Error('Use a stable version')
const tag='v'+version,root='release'
const targets=['Windows-x64.exe',...['','macOS12-'].flatMap(prefix=>['Intel','AppleSilicon'].map(cpu=>prefix+'Mac-'+cpu+'.dmg'))]
const files={},paths=[]
for(const target of targets){
  const file=join(root,target.startsWith('macOS12-')?'monterey':'','MDCall-'+version+'-'+target)
  files[basename(file)]=await digest(file)
  paths.push(file)
}
const payload=JSON.stringify({project:repo,version,files})
const secret=await readFile(process.env.MD_UPDATE_KEY_PATH||join(homedir(),'.config','md-call','release-ed25519.pem'))
const manifest={payload,signature:sign(null,Buffer.from(payload),secret).toString('base64')}
for(const target of targets)select(manifest,version,target)
const output=join(root,index)
await writeFile(output,JSON.stringify(manifest,null,2)+'\n')
console.log('Verified',output,tag,paths.length,'installers')
if(process.argv.includes('--draft')){
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
  if(git('status','--porcelain'))throw Error('Commit reviewed changes before creating a draft')
  const head=git('rev-parse','HEAD')
  if(!git('ls-remote','https://github.com/'+repo+'.git','refs/heads/main').startsWith(head+'\t'))
    throw Error('The build commit must match GitHub main')
  execFileSync('gh',['release','create',tag,...paths,output,'--repo',repo,'--draft','--target',head,
    '--title','МД Связь '+version,'--notes','[Code signing policy](https://github.com/'+repo+'/blob/main/CODE_SIGNING.md) · [Privacy policy](https://github.com/'+repo+'/blob/main/PRIVACY.md)'],{stdio:'inherit'})
}
