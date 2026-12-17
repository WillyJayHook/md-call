import test from 'node:test'
import assert from 'node:assert/strict'
import {windowsSigning} from '../build/windows.mjs'
test('Подписанная сборка не переходит к выпуску без сертификата',()=>{
  assert.throws(()=>windowsSigning({},true),/сертификат/)
  assert.throws(()=>windowsSigning({MD_WIN_CERT_SHA1:'invalid'}),/отпечаток/)
  assert.equal(windowsSigning({}).win.signExecutable,false)
})
test('Сертификат из хранилища или защищённой среды включает обязательную подпись',()=>{
  for(const env of [{MD_WIN_CERT_SHA1:'aa '.repeat(20)},{WIN_CSC_LINK:'example.pfx'}]){
    const config=windowsSigning(env,true)
    assert.equal(config.forceCodeSigning,true)
    assert.equal(config.win.signExecutable,true)
    assert.deepEqual(config.win.signtoolOptions.signingHashAlgorithms,['sha256'])
    if(env.MD_WIN_CERT_SHA1)assert.equal(config.win.signtoolOptions.certificateSha1,'AA'.repeat(20))
  }
})
