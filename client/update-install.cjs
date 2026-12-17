const path=require('node:path')
const fs=require('node:fs/promises')
const {promisify}=require('node:util')
const {execFile,spawn}=require('node:child_process')
const run=promisify(execFile)
const {matches}=require('./update-policy.cjs')

async function stageMac(file,target,version){
  const dir=await fs.mkdtemp(path.join(path.dirname(target),'.mdcall-stage-'))
  const mount=path.join(dir,'volume')
  const bundle=path.join(dir,'МД Связь.app')
  let mounted=false
  try{
    await fs.mkdir(mount)
    await run('/usr/bin/hdiutil',['attach','-nobrowse','-readonly','-mountpoint',mount,file],{timeout:120000})
    mounted=true
    await run('/usr/bin/ditto',[path.join(mount,'МД Связь.app'),bundle],{timeout:180000})
    await run('/usr/bin/hdiutil',['detach',mount])
    mounted=false
    const info=path.join(bundle,'Contents','Info.plist')
    for(const [field,expected] of [['CFBundleIdentifier','app.mdcall.desktop'],['CFBundleShortVersionString',version]]){
      const {stdout}=await run('/usr/bin/plutil',['-extract',field,'raw','-o','-',info])
      if(stdout.trim()!==expected)throw Error('Incorrect bundle')
    }
    await run('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{timeout:120000})
    return {dir,bundle}
  }catch(e){
    if(mounted)await run('/usr/bin/hdiutil',['detach',mount]).then(()=>{mounted=false},()=>{})
    if(!mounted)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
    throw e
  }
}

async function install({app,shell},file,asset,busy){
  if(!await matches(file,asset))throw Error('Corrupt package')
  if(busy())throw Error('Busy')
  if(process.platform==='win32'){
    // NSIS handles elevation for existing machine-wide installs and restarts as user.
    const child=spawn(file,['/S','--updated','--force-run'],{detached:true,stdio:'ignore'})
    await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail)})
    child.unref()
    app.quit()
    return
  }
  const target=path.resolve(process.execPath,'../../..')
  const parent=path.dirname(target)
  const {homedir}=require('node:os')
  if(!['/Applications',path.join(homedir(),'Applications')].includes(parent)||
      path.basename(target)!=='МД Связь.app'||!await fs.access(parent,2).then(()=>true,()=>false)){
    if(await shell.openPath(file))throw Error('Cannot open DMG')
    return 'manual'
  }
  const {dir,bundle}=await stageMac(file,target,asset.version)
  let keepBackup=false
  try{
    if(busy())throw Error('Busy')
    const swap=path.join(process.resourcesPath,'bin','md-swap')
    await run(swap,[target,bundle])
    try{
      // LaunchServices applies normal macOS launch policy to the replacement.
      await run('/usr/bin/open',['-n',target])
    }catch(error){
      keepBackup=true
      await run(path.join(bundle,'Contents/Resources/bin/md-swap'),[target,bundle])
      keepBackup=false
      throw error
    }
  }finally{
    if(!keepBackup)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
  }
  app.quit()
}
module.exports={install,stageMac}
