const {test}=require('node:test'),assert=require('node:assert/strict');
const {createRemoteServer}=require('./remote-fixture-server.cjs');
require('../file-audio.js');
const {validateRemoteUrl,inspectUrl,processUrl,CHUNK}=MidadFileAudio;
test('URL validation preserves signed query and rejects unsafe schemes, credentials, playlists and page links',()=>{
 assert.equal(validateRemoteUrl(' https://example.com/get?token=abc%2B1#fragment '),'https://example.com/get?token=abc%2B1');
 for(const url of ['javascript:alert(1)','data:text/html,x','file:///etc/passwd','http://example.com/audio.mp3','https://user:pass@example.com/audio.mp3','https://youtu.be/test','https://www.youtube.com/watch?v=test','https://example.com/live.m3u8','https://example.com/live.mpd','just-a-filename'])assert.throws(()=>validateRemoteUrl(url),{name:'RemoteMediaError'});
});
test('actual URL inspection, ranged WAV decoding, sequential WAV and cancellation on a local synthetic HTTP server',async()=>{
 const s=await createRemoteServer();
 try{
  const info=await inspectUrl(s.origin+'/tone.wav');assert.equal(info.duration,12);assert.equal(info.video,false);
  let frames=0,blocks=0,energy=0;
  const result=await processUrl(s.origin+'/tone.wav',{onChunk:async x=>{assert.ok(x.length<=CHUNK);blocks++;frames+=x.length;for(const v of x)energy+=v*v}});
  assert.equal(result.mode,'incremental');assert.equal(result.seconds,12);assert.equal(frames,192000);assert.equal(blocks,3);assert.ok(energy>1);
  assert.ok(s.requests.some(r=>r.path==='/tone.wav'&&r.range?.startsWith('bytes=')));
  assert.ok(s.requests.every(r=>!r.cookie&&!r.referer));
  const sequential=await processUrl(s.origin+'/sequential.wav',{onChunk:async()=>{}});assert.equal(sequential.seconds,12);
  const ctrl=new AbortController();let chunks=0;
  await assert.rejects(processUrl(s.origin+'/tone.wav',{signal:ctrl.signal,onChunk:async()=>{chunks++;ctrl.abort()}}),{name:'AbortError'});assert.equal(chunks,1);
 }finally{await s.close()}
});
test('media URL verification explains non-media, playlists, missing audio, protected/missing files',async()=>{
 const s=await createRemoteServer();
 try{
  for(const [p,re] of [['/page',/ليس ملف صوت أو فيديو/],['/playlist',/قوائم التشغيل/],['/private',/محمي/],['/missing',/404/],['/silent-video.mp4',/لا يحتوي الملف على مسار صوتي/]])await assert.rejects(inspectUrl(s.origin+p),re);
 }finally{await s.close()}
});
test('1:32:51 virtual WAV above 350 MB is not rejected or fully buffered; abort after first five-second block',async()=>{
 const s=await createRemoteServer(),ctrl=new AbortController();
 const timer=setTimeout(()=>ctrl.abort(),10000);
 try{
  const info=await inspectUrl(s.origin+'/huge.wav',{signal:ctrl.signal});assert.equal(info.duration,5571);
  let first=0;
  await assert.rejects(processUrl(s.origin+'/huge.wav',{signal:ctrl.signal,onChunk:async x=>{first=x.length;ctrl.abort()}}),{name:'AbortError'});
  assert.equal(first,80000);assert.ok(s.stats.hugeBytes>350000000);assert.ok(s.stats.hugeSent<20*1024*1024);console.log('Large remote test:',s.stats);
 }finally{clearTimeout(timer);await s.close()}
});
