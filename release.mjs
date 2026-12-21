import {windowsSigning} from './build/windows.mjs'
import {stage} from './build/monterey/stage.mjs'
import {execFileSync} from 'node:child_process'
import {build, Platform, Arch} from 'electron-builder'
const targets=['darwin-amd64','darwin-arm64','windows-amd64']
const monterey=process.argv[2]==='--monterey'
const signed=process.argv[2]==='--signed-windows'
const selected=signed?['windows-amd64']:process.argv.slice(monterey?3:2)
const signing=(!monterey&&(!selected.length||selected.includes('windows-amd64')))?windowsSigning(process.env,signed):null
if(signing&&!signing.forceCodeSigning)console.warn('Windows без подписи издателя. Сборка предназначена для локальных тестов.')
if(monterey&&!selected.length)selected.push('darwin-amd64','darwin-arm64')
execFileSync(process.execPath,['build.mjs'],{stdio:'inherit'})
for(const target of selected.length?selected:targets){
  if(!targets.includes(target))throw Error('Unknown target '+target)
  const windows=target.startsWith('windows')
  if(monterey&&windows)throw Error('Monterey is macOS only')
  const arm=target.endsWith('arm64')
  const nativeTarget=windows?'win32-x64':arm?'darwin-arm64':'darwin-x64'
  execFileSync(process.execPath,['build-host.mjs',target],{stdio:'inherit',env:monterey?
    {...process.env,GOTOOLCHAIN:'go1.26.12',MACOSX_DEPLOYMENT_TARGET:'12.0'}:process.env})
  if(!windows)execFileSync('xcrun',['clang','-arch',arm?'arm64':'x86_64','-mmacosx-version-min=12.0',
    '-Os','build/mac-swap.c','-o','.local/release/'+target+'/md-swap'])
  await build({
    targets:(windows?Platform.WINDOWS:Platform.MAC).createTarget(windows?'nsis':'dmg',arm?Arch.arm64:Arch.x64),
    publish:'never',
    config:{
      electronDist:process.env.MD_ELECTRON_DIST,appId:'app.mdcall.desktop',productName:'МД Связь',directories:{output:'release'},
      ...(monterey?stage(arm?'arm64':'x64'):{}),
      ...(monterey?{afterPack:async ({appOutDir})=>{
        execFileSync('python3',['build/monterey/verify.py',appOutDir+'/МД Связь.app',arm?'arm64':'x86_64'],{stdio:'inherit'})
      }}:{}),
      electronLanguages:['ru','en-US'],
      files:['client/*.cjs','client/host.mjs','client/invite.mjs','client/index.html','client/style.css',
        'dist/speech-native.cjs','dist/tray.png','dist/*.js','dist/*.mjs','dist/*.wasm','dist/whisper/**/*','dist/whisper-small.json',
        ...(process.env.MD_BUNDLE_SMALL==='1'?['dist/whisper-small/**/*']:[]),
        '!node_modules/**/prebuilds/!('+nativeTarget+')/**/*','!node_modules/**/*.{bare,map,d.ts}'],
      extraResources:[...(monterey?[]:[{from:'node_modules/onnxruntime-node/bin/napi-v3/'+(windows?'win32/x64':arm?'darwin/arm64':'darwin/x64'),to:'speech'}]),{from:'build/notices',to:'notices'},{from:'.local/release/'+target,to:'bin',filter:['livekit-server*','LICENSE-LiveKit.txt',...(windows?[]:['md-swap'])]}],
      asarUnpack:['**/*.node'],npmRebuild:false,
      artifactName:'MDCall-${version}-'+(monterey?'macOS12-':'')+(windows?'Windows-x64':arm?'Mac-AppleSilicon':'Mac-Intel')+'.${ext}',
      mac:{...(monterey?{minimumSystemVersion:'12.0',signIgnore:['\\.pak$']}:{}),category:'public.app-category.social-networking',identity:'-',hardenedRuntime:false,
        notarize:false,extendInfo:{
          NSMicrophoneUsageDescription:'Микрофон нужен для передачи голоса во встрече.',
          NSCameraUsageDescription:'Камера нужна для видеосвязи.',
          NSLocalNetworkUsageDescription:'Поиск и подключение к участникам встречи в вашей сети.'}},
      dmg:{sign:false,writeUpdateInfo:false},
      ...(windows?signing:{}),
      nsis:{oneClick:false,perMachine:false,allowElevation:true,selectPerMachineByDefault:true,
        include:"build/windows-firewall.nsh",createDesktopShortcut:true,
        createStartMenuShortcut:true,runAfterFinish:true,unicode:true}
    }
  })
}
