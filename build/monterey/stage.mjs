import {copyFileSync,cpSync,mkdirSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
export function stage(arch){
  const root=resolve('.local/mac12')
  const app=root+'/app-'+arch
  rmSync(app,{recursive:true,force:true})
  cpSync(root+'/app',app,{recursive:true})
  for(const name of ['client','dist'])cpSync(name,app+'/'+name,{recursive:true})
  for(const name of ['sodium-native','udx-native']){
    const prebuilds=app+'/node_modules/'+name+'/prebuilds'
    rmSync(prebuilds,{force:true,recursive:true})
    const dest=prebuilds+'/darwin-'+arch
    mkdirSync(dest,{recursive:true})
    copyFileSync(root+'/'+arch+'/'+name+'.node',dest+'/'+name+'.node')
  }
  return {electronDist:root,electronVersion:'43.9.2',directories:{app,output:'release/monterey',buildResources:'build'}}
}
