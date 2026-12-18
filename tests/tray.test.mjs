import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import path from 'node:path'

function desktop(platform='win32',missing=false){
  const app=new EventEmitter(),win=new EventEmitter()
  let tray,recording=false,visible=true,alerts=0
  const electron={app,Menu:{buildFromTemplate:items=>items},
    nativeImage:{createFromPath:()=>({isEmpty:()=>missing,resize:()=>({})})},
    dialog:{showMessageBox(){alerts++}},
    Tray:class extends EventEmitter{
      constructor(){super();tray=this}
      setToolTip(){}
      setContextMenu(items){this.menu=items}
      isDestroyed(){return !!this.dead}
      destroy(){this.dead=true}
    }}
  Object.assign(win,{webContents:{send:()=>{}},isDestroyed:()=>false,isMinimized:()=>false,
    hide(){visible=false},show(){visible=true},focus(){},minimize(){win.minimized=true}})
  function preventable(obj,name){
    const e={preventDefault(){this.defaultPrevented=true}}
    obj.emit(name,e)
    return !!e.defaultPrevented
  }
  app.quit=()=>{if(!preventable(app,'before-quit')&&!preventable(win,'close'))win.emit('closed')}
  const module={}
  runInNewContext(readFileSync(new URL('../client/tray.cjs',import.meta.url),'utf8'),
    {module,process:{platform},__dirname:'.',require:k=>k==='electron'?electron:path})
  module.exports(win,()=>false,()=>recording)
  return {app,win,tray,close:()=>preventable(win,'close'),visible:()=>visible,
    recording:v=>{recording=v},alerts:()=>alerts}
}

test('Windows tray click, relaunch and explicit quit',()=>{
  const d=desktop()
  for(const open of [()=>d.tray.emit('click'),()=>d.app.emit('second-instance'),d.tray.menu[0].click]){
    assert(d.close());assert(!d.visible())
    open();assert(d.visible())
  }
  d.close()
  d.tray.menu.at(-1).click()
  assert(d.tray.isDestroyed())
})
test('Recording blocks quit without disabling subsequent background operation',()=>{
  const d=desktop('darwin')
  d.close();d.recording(true);d.app.quit()
  assert(d.visible());assert.equal(d.alerts(),1);assert(!d.tray.isDestroyed())
  d.recording(false);assert(d.close());assert(!d.visible())
  d.app.emit('activate');assert(d.visible())
  d.app.quit();assert(d.tray.isDestroyed())
})
test('Tray unavailable and Windows session shutdown',()=>{
  const d=desktop('win32',true)
  assert(d.close());assert(d.win.minimized)
  d.win.emit('query-session-end')
  assert(!d.close())
})
