import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
// Only audio is used. Keep the platform binding outside the application archive.
await build({entryPoints:['client/speech-native.cjs'],bundle:true,platform:'node',minify:true,
  outfile:'dist/speech-native.cjs',plugins:[{name:'speech-only',setup(b){
    b.onResolve({filter:/^sharp$/},()=>({path:'sharp',namespace:'unused'}))
    b.onLoad({filter:/.*/,namespace:'unused'},()=>({contents:'module.exports=()=>{throw Error("Images disabled")}' }))
    b.onLoad({filter:/onnxruntime-node[/\\]dist[/\\]binding\.js$/},({path})=>{
      const source=readFileSync(path,'utf8')
      const contents=source.replace(/require\(`\.\.\/bin\/napi-v3\/.*?\.node`\)/,'require(process.argv[2])')
      if(contents===source)throw Error('Check ONNX binding path')
      return {contents}
    })
  }}]})
