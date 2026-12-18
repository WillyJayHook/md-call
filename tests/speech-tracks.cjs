// Run with electron tests/speech-tracks.cjs. All audio is synthetic and discarded.
const {app,BrowserWindow}=require('electron')
const {buildSync}=require('esbuild')
const assert=require('node:assert/strict')
app.setPath('userData',require('fs').mkdtempSync(require('os').tmpdir()+'/md-turns-'))
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required')
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}})
  const source=buildSync({stdin:{contents:"export * from './client/record.js';export * from './client/speech-audio.mjs'",resolveDir:process.cwd()},bundle:true,format:'iife',globalName:'recorder',write:false}).outputFiles[0].text
  await win.loadURL('about:blank')
  const labels=await win.webContents.executeJavaScript(source+`
    ;(async()=>{
      const ctx=new AudioContext()
      await ctx.resume()
      window.desktop={begin:async()=>true,append:async()=>{},finish:async()=>42}
      const voices=['Анна','Денис'].map((label,i)=>{
        const signal=ctx.createOscillator(),gain=ctx.createGain(),dest=ctx.createMediaStreamDestination()
        signal.frequency.value=250+i*200
        signal.connect(gain);gain.connect(dest);gain.gain.value=0;signal.start()
        return {audio:dest.stream.getAudioTracks()[0],pub:{isMuted:false},label,gain}
      })
      const stop=await recorder.record(()=>voices,()=>{throw Error('Recording failed')})
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
      const results=[]
      for(const mask of [1,2,3]){
        voices.forEach(({gain},i)=>{gain.gain.value=(mask&(1<<i))?.04:0})
        const start=ctx.currentTime
        await wait(1200)
        results.push([start,ctx.currentTime])
      }
      await stop()
      await ctx.close()
      const turns=recorder.recordingTurns(42)
      const zero=results[0][0]
      return results.map(([a,b])=>recorder.speakerAt(turns,a-zero+.25,b-zero-.1))
    })()`)
  assert.deepEqual(labels,['Анна','Денис','Несколько участников'])
  console.log('PASS',labels)
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
