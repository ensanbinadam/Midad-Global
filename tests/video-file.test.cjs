/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
require('../file-audio.js');
const {processFile,isVideoFile,CHUNK}=MidadFileAudio;
const kitPromise=import('../vendor/mediabunny/mediabunny.min.mjs');
const fixture=name=>new File([fs.readFileSync(path.join(__dirname,'fixtures',name))],name,{type:name.endsWith('.webm')?'video/webm':name.endsWith('.mkv')?'video/x-matroska':'video/mp4'});
test('preview classification respects MIME and uses file extension when MIME is missing',()=>{
 assert.equal(isVideoFile({name:'recording.mp4',type:'audio/mp4'}),false);
 assert.equal(isVideoFile({name:'lesson.MOV',type:''}),true);
 assert.equal(isVideoFile({name:'unknown',type:'video/webm'}),true);
 assert.equal(isVideoFile({name:'lesson.m4a',type:''}),false);
});
for(const name of ['video-pcm.mp4','video-pcm.mkv']){
 test('actual incremental audio extraction from '+name+' without a video decoder',async()=>{
  let count=0,energy=0,mode,blocks=0;
  const result=await processFile(fixture(name),{library:await kitPromise,onMode:m=>mode=m,onChunk:async x=>{
   assert.ok(x.length<=CHUNK);blocks++;count+=x.length;for(const v of x)energy+=v*v;
  }});
  const seconds=name.endsWith('.mp4')?12:2;assert.equal(mode,'incremental');assert.equal(result.seconds,seconds);assert.equal(count,16000*seconds);assert.equal(blocks,Math.ceil(count/CHUNK));assert.ok(energy>100);
 });
}
test('video containing no audio track fails clearly without trying the native reader',async()=>{
 let modes=0,chunks=0;
 await assert.rejects(processFile(fixture('video-no-audio.mp4'),{library:await kitPromise,onMode:()=>modes++,onChunk:async()=>chunks++}),{name:'NoAudioTrackError'});
 assert.equal(modes,0);assert.equal(chunks,0);
});
for(const [name,codec] of [['video-aac.mp4','aac'],['video-opus.webm','opus']]){
 test('real '+name+' container exposes its compressed audio track and packets',async()=>{
  const kit=await kitPromise,input=new kit.Input({formats:[kit.MP4,kit.WEBM],source:new kit.BlobSource(fixture(name))});
  try{
   const track=await input.getPrimaryAudioTrack();assert.ok(track);assert.equal(await track.getCodec(),codec);
   assert.ok(await input.getPrimaryVideoTrack());
   const sink=new kit.EncodedPacketSink(track);
   let packets=0;for await(const p of sink.packets()){assert.ok(p.data.byteLength>0);packets++}
   assert.ok(packets>10);
  }finally{input.dispose()}
 });
}
