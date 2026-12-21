const {env,pipeline}=require('@huggingface/transformers')
env.allowRemoteModels=false
env.localModelPath=process.argv[3]+'/'
env.useFSCache=false
let model
process.parentPort.on('message',async({data:{audio,quality,language}})=>{
  try{
    model??=await pipeline('automatic-speech-recognition',quality==='small'?'whisper-small':'whisper',{
      device:'cpu',dtype:'q8',session_options:{enableCpuMemArena:false,graphOptimizationLevel:'extended',intraOpNumThreads:4,interOpNumThreads:1}
    })
    const {text,chunks}=await model(audio,{language,task:'transcribe',return_timestamps:true})
    process.parentPort.postMessage({text,chunks})
  }catch{process.parentPort.postMessage({error:true})}
})
