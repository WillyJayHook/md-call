// Direct connections and successful LAN discovery don't need a DHT socket.
// Keep the internet option available for a later fallback or host handoff.
function deferredInternet(secret,create){
  let instance,closed=false
  function active(){
    if(closed)throw Error('Поиск завершён')
    return instance??=create()
  }
  return {
    secret,
    get lookupState(){return instance?.lookupState},
    get closed(){return closed},
    serve(...args){return active().serve(...args)},
    check(...args){return active().check(...args)},
    discover(...args){return active().discover(...args)},
    registerRoom(...args){return active().registerRoom(...args)},
    communityRoute(...args){return active().communityRoute(...args)},
    bridge(...args){return active().bridge(...args)},
    close(){
      if(closed)return
      closed=true
      instance?.close()
    }
  }
}
module.exports={deferredInternet}
