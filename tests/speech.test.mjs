import test from 'node:test'
import assert from 'node:assert/strict'
import {speechBuffer,mergeText,speakerAt} from '../client/speech-audio.mjs'

const samples=(seconds,amplitude=0)=>Float32Array.from({length:seconds*16000},(_,i)=>amplitude*Math.sin(i/8))
test('Silence skips inference and compacted pauses preserve both utterances and timestamps',()=>{
  const q=speechBuffer()
  for(let i=0;i<60;i+=6)assert.deepEqual([...q.push(samples(6),i)],[])
  assert.equal(q.finish(),undefined)
  ;[...q.push(samples(1,.02),60)]
  for(let i=61;i<121;i+=6)assert.deepEqual([...q.push(samples(6),i)],[])
  ;[...q.push(samples(1,.02),121)]
  const {audio,timeAt}=q.finish()
  assert(audio.length<4*16000)
  assert(Math.abs(timeAt(.5)-60.1)<.05)
  assert(Math.abs(timeAt(2.4)-121.2)<.05)
  assert(audio.some(x=>x>.05))
})
test('Continuous speech uses overlap, pause cuts do not duplicate speech',()=>{
  const a=speechBuffer(),[first]=[...a.push(samples(29,.1),0)]
  assert.equal(first.audio.length,28*16000)
  const next=a.finish()
  assert(next.shared)
  assert.equal(next.start,26.5)
  const b=speechBuffer(),input=samples(30,.05)
  input.fill(0,22*16000,23*16000)
  const [cut]=[...b.push(input,0)]
  assert(cut.end>22&&cut.end<23)
  assert(!b.finish().shared)
})
test('Overlap merging respects punctuation and preserves intentional repetitions',()=>{
  assert.equal(mergeText('На этой встрече.', 'Этой встрече обсудим проект',true),'обсудим проект')
  assert.equal(mergeText('Да','Да, да',false),'Да, да')
  assert.equal(mergeText('','Спасибо всем. Спасибо всем. Спасибо всем. Спасибо всем.',false),'Спасибо всем.')
})
test('Speaker labels require measured activity and handle changes and overlap',()=>{
  const list=[{start:0,end:2,name:'Анна'},{start:3,end:5,name:'Денис'}]
  assert.equal(speakerAt(list,0,2),'Анна')
  assert.equal(speakerAt(list,2,3),'')
  assert.equal(speakerAt(list,2,5),'Денис')
  assert.equal(speakerAt(list,1,4),'Несколько участников')
  assert.equal(speakerAt([],0,5),'')
})

test('Live transcription emits phrases during a call and flushes the last words',()=>{
  const q=speechBuffer(true)
  assert.deepEqual([...q.push(samples(3),0)],[])
  assert.deepEqual([...q.push(samples(2,.05),3)],[])
  const [phrase]=[...q.push(samples(1),5)]
  assert(phrase.start>=2.59&&phrase.start<3)
  assert(phrase.end>=5.6&&phrase.end<6)
  assert.equal(phrase.shared,false)
  assert.deepEqual([...q.push(samples(1,.02),6)],[])
  assert(q.finish().start>=5.6)
  assert.equal(q.finish(),undefined)
})
test('Live continuous speech produces bounded overlapping captions and silence stays empty',()=>{
  const q=speechBuffer(true)
  const chunks=[...q.push(samples(20,.04),0)]
  assert.equal(chunks.length,2)
  assert.equal(chunks[0].end,9)
  assert.equal(chunks[1].start,7.5)
  assert(chunks[1].shared)
  const silent=speechBuffer(true)
  assert.deepEqual([...silent.push(samples(45),0)],[])
  assert.equal(silent.finish(),undefined)
})
