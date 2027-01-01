const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
require('../file-audio.js');
const {Resampler,processFile,CHUNK}=globalThis.MidadFileAudio;
function wav(frames,rate=16000){
 const b=Buffer.alloc(44+frames*2);b.write('RIFF');b.writeUInt32LE(36+frames*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*2,40);return b;
}
test('continuous 44.1kHz resampling across packet boundaries, downmix and bounded chunks',()=>{
 const r=new Resampler(1000),a=new Float32Array(44100).fill(.5),b=new Float32Array(44100).fill(.25),out=[];
 for(let i=0;i<a.length;i+=1377)out.push(...r.push([a.subarray(i,i+1377),b.subarray(i,i+1377)],44100));
 out.push(...r.flush());assert.equal(out.reduce((n,c)=>n+c.length,0),16000);assert.ok(out.every(x=>x.length<=1000));assert.ok(out.every(x=>x.every(v=>Math.abs(v-.375)<1e-6)));
});
test('upsampling across short packets preserves exact length and bounded chunks',()=>{
 const r=new Resampler(100),out=[];for(let i=0;i<8000;i+=111)out.push(...r.push([new Float32Array(Math.min(111,8000-i)).fill(.25)],8000));out.push(...r.flush());assert.equal(out.reduce((n,x)=>n+x.length,0),16000);assert.ok(out.every(x=>x.length<=100));
});
test('real local Mediabunny PCM WAV decoding with continuous acknowledged chunks',async()=>{
 const kit=await import('../vendor/mediabunny/mediabunny.min.mjs'),file=new Blob([wav(16000*12)],{type:'audio/wav'});let count=0,blocks=0,mode;
 const result=await processFile(file,{library:kit,onMode:x=>mode=x,onChunk:async(x)=>{assert.ok(x.length<=CHUNK);count+=x.length;blocks++}});
 assert.equal(mode,'incremental');assert.equal(result.seconds,12);assert.equal(count,192000);assert.equal(blocks,3);
});
test('cancellation between chunks stops production',async()=>{
 const kit=await import('../vendor/mediabunny/mediabunny.min.mjs'),file=new Blob([wav(16000*12)],{type:'audio/wav'}),ctrl=new AbortController();let count=0;
 await assert.rejects(processFile(file,{library:kit,signal:ctrl.signal,onChunk:async()=>{count++;ctrl.abort()}}),{name:'AbortError'});assert.equal(count,1);
});

test('16 kHz fast path preserves channel averages, short boundaries and invalid-sample sanitization',()=>{
 for(const channels of [1,2,4]){
  const r=new Resampler(137),output=[];
  for(const length of [1,136,3,999,65]){
   const planes=Array.from({length:channels},(_,c)=>new Float32Array(length).fill((c+1)/10));planes[0][0]=NaN;
   output.push(...r.push(planes,16000));
  }
  output.push(...r.flush());const values=Float32Array.from(output.flatMap(chunk=>[...chunk]));
  assert.equal(values.length,1204);assert.ok(values.every(Number.isFinite));
  let offset=0;for(const length of [1,136,3,999,65]){assert.equal(values[offset],0);if(length>1)assert.ok(Math.abs(values[offset+1]-(channels+1)/20)<1e-6);offset+=length}
 }
});
