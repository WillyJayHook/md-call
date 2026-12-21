import { build } from 'esbuild'
import { copyFile } from 'node:fs/promises'
await build({entryPoints:['client/app.js'],bundle:true,minify:true,outfile:'dist/app.js'})
await copyFile('node_modules/livekit-client/dist/livekit-client.e2ee.worker.js','dist/worker.js')
await copyFile('build/icon.png','dist/tray.png')
await import('./build/speech/assets.mjs')
await copyFile('client/live-pcm.js','dist/live-pcm.js')
