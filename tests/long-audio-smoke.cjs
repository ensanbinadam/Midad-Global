// Actual incremental WAV decode of a sparse 1:32:51, >250 MiB recording.
// The file is synthetic silence and is removed even if the test fails.
const {openAsBlob}=require('node:fs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
require('../file-audio.js');
const {processFile,CHUNK}=MidadFileAudio;
(async()=>{
 const seconds=5571,rate=16000,channels=2,frames=seconds*rate,bytes=frames*channels*2;
 const filename=path.join(__dirname,'.long-audio-smoke-'+process.pid+'.wav');
 const b=Buffer.alloc(44);b.write('RIFF');b.writeUInt32LE(36+bytes,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(channels,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*channels*2,28);b.writeUInt16LE(channels*2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(bytes,40);
 try{
  fs.writeFileSync(filename,b);fs.truncateSync(filename,44+bytes);
  const file=await openAsBlob(filename,{type:'audio/wav'}),kit=await import('../vendor/mediabunny/mediabunny.min.mjs');
  let decoded=0,blocks=0,maxBlock=0,mode,maxRss=0;
  const r=await processFile(file,{library:kit,onMode:m=>mode=m,onChunk:async x=>{decoded+=x.length;blocks++;maxBlock=Math.max(maxBlock,x.length);maxRss=Math.max(maxRss,process.memoryUsage().rss);assert.ok(x.length<=CHUNK)}});
  assert.equal(mode,'incremental');assert.equal(r.seconds,seconds);assert.equal(decoded,frames);assert.ok(file.size>250*1024*1024);
  console.log(JSON.stringify({durationSeconds:seconds,fileBytes:file.size,decodedSamples:decoded,blocks,maxBlock,peakObservedRssMiB:Math.round(maxRss/1024/1024),mode},null,2));
 }finally{fs.rmSync(filename,{force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
