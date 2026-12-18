// The output stays silent. Batch PCM in 100 ms messages for the renderer.
class LivePCM extends AudioWorkletProcessor{
  constructor(){
    super()
    this.buffer=new Float32Array(1600)
    this.used=0
    this.port.onmessage=()=>{
      if(this.used)this.port.postMessage(this.buffer.slice(0,this.used))
      this.port.postMessage(null)
      this.done=true
    }
  }
  process(inputs,outputs){
    if(this.done)return false
    const input=inputs[0][0]
    for(let i=0;i<outputs[0][0].length;i++){
      this.buffer[this.used++]=input?.[i]||0
      if(this.used===1600){
        this.port.postMessage(this.buffer,[this.buffer.buffer])
        this.buffer=new Float32Array(1600)
        this.used=0
      }
    }
    return true
  }
}
registerProcessor('live-pcm',LivePCM)
