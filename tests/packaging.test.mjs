import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'

test('Все модули mjs, которые загружает главный процесс, входят в установщики',()=>{
 const release=readFileSync('release.mjs','utf8')
 const files=release.match(/files:\[([^\]]+)\]/)?.[1]||''
 for(const file of readdirSync('client').filter(name=>name.endsWith('.cjs'))){
   const code=readFileSync('client/'+file,'utf8')
   for(const [,dependency] of code.matchAll(/import\(['"]\.\/(.+?\.mjs)['"]\)/g))
     assert(files.includes('client/'+dependency)||files.includes('client/*.mjs'),file+' → '+dependency)
 }
})
