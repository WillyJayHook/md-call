import {Track} from 'livekit-client'

// The meeting owns the original captures. A Room can only stop its own copies.
const sources=new Map()
export const hasSource=id=>sources.has(id)
export function recordedSources(tiles){
  return [...sources.values(),...[...tiles.values()].filter(item=>item.t&&!item.t.isLocal)]
}
async function publish(item,r){
  if(item.track.readyState!=='live'||item.copies.has(r))return
  const copy=item.track.clone()
  const entry={copy}
  item.copies.set(r,entry)
  try{
    const publication=await r.localParticipant.publishTrack(copy,item.options)
    entry.publication=publication
    if(!item.copies.has(r)&&publication.track)await r.localParticipant.unpublishTrack(publication.track)
  }catch(e){
    copy.stop()
    item.copies.delete(r)
    if(sources.get(item.id)===item)throw e
  }
}
export function detachCopies(r){
  for(const item of sources.values()){
    const entry=item.copies.get(r)
    item.copies.delete(r)
    entry?.copy.stop()
  }
}
export async function republish(r){
  const failed=[]
  await Promise.all([...sources.values()].map(async item=>{
    try{await publish(item,r)}catch{failed.push(item)}
  }))
  for(const item of failed){
    if(sources.get(item.id)!==item)continue
    try{await publish(item,r)}catch{removeSource(item.id)}
  }
  return failed.filter(item=>!sources.has(item.id)).map(item=>item.label)
}
export function removeSource(id){
  const item=sources.get(id)
  if(!item)return
  sources.delete(id)
  item.track.stop()
  if(item.video)item.video.srcObject=null
  for(const [r,{copy,publication}] of item.copies){
    copy.stop()
    if(publication?.track)r.localParticipant.unpublishTrack(publication.track).catch(()=>{})
  }
  item.copies.clear()
  item.removed?.()
}
export function closeSources(){
  for(const id of sources.keys())removeSource(id)
}
export async function addSource(r,id,track,label,removed){
  if(sources.has(id)||r.state!=='connected'){track.stop();throw Error('Источник недоступен')}
  const source=id==='mic'?Track.Source.Microphone:id==='cam'?Track.Source.Camera:Track.Source.ScreenShare
  const options=source===Track.Source.ScreenShare?
    {source,name:'screen-'+crypto.randomUUID(),simulcast:false}:{source}
  const item={id,track,label,options,removed,copies:new Map(),pub:{isMuted:false}}
  if(track.kind==='audio')item.audio=track
  else{
    item.video=document.createElement('video')
    item.video.muted=true
    item.video.srcObject=new MediaStream([track])
    item.video.play().catch(()=>{})
  }
  sources.set(id,item)
  track.onended=()=>{if(sources.get(id)===item)removeSource(id)}
  try{await publish(item,r)}
  catch(e){if(sources.get(id)===item)removeSource(id);throw e}
}
