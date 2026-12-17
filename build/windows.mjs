// The private key stays in the signing environment, never in the app.
export function windowsSigning(env=process.env,required=false){
  const thumbprint=env.MD_WIN_CERT_SHA1?.replace(/\s/g,'').toUpperCase()
  if(env.MD_WIN_CERT_SHA1!==undefined&&!/^[0-9A-F]{40}$/.test(thumbprint))
    throw Error('Проверьте отпечаток сертификата MD_WIN_CERT_SHA1')
  if(!thumbprint&&!env.WIN_CSC_LINK){
    if(required)throw Error('Для подписанной сборки нужен сертификат издателя Windows. Задайте MD_WIN_CERT_SHA1 или WIN_CSC_LINK.')
    return {win:{signExecutable:false}}
  }
  return {
    forceCodeSigning:true,
    win:{signExecutable:true,signExts:['.dll','win32-x64/sodium-native.node','win32-x64/udx-native.node','win32-x64\\sodium-native.node','win32-x64\\udx-native.node'],
      signtoolOptions:{signingHashAlgorithms:['sha256'],...(thumbprint?{certificateSha1:thumbprint}:{})}}
  }
}
