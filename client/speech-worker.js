import {env,pipeline} from './transformers.min.js'
const root=new URL('.',self.location.href).href
env.allowRemoteModels=false
env.allowLocalModels=true
env.localModelPath=root
env.useBrowserCache=false
env.backends.onnx.wasm.numThreads=1
env.backends.onnx.wasm.wasmPaths=root
const localFetch=self.fetch.bind(self)
self.fetch=async (input,opts)=>{
  const url=new URL(input.url||input,root)
  if(!url.href.startsWith(root)&&!url.href.startsWith(env.localModelPath+'whisper-small/'))throw Error('Only local speech assets are allowed')
  return localFetch(url,opts)
}
let transcriber
onmessage=async({data:{audio,language,quality,smallRoot}})=>{
  try{
    if(quality==='small'&&smallRoot){
      const local=new URL(smallRoot)
      if(local.protocol!=='file:'||local.host)throw Error('Expected local speech model')
      env.localModelPath=local.href
    }
    transcriber??=await pipeline('automatic-speech-recognition',quality==='small'?'whisper-small':'whisper',{device:'wasm',dtype:'q8'})
    if(!audio)return postMessage({ready:true})
    const result=await transcriber(audio,{language,task:'transcribe',return_timestamps:true})
    postMessage({chunks:result.chunks,text:result.text})
  }catch(e){postMessage({error:String(e.message||e)})}
}
