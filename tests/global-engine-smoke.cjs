/* Real pinned recognition model smoke; use a directory of verified compressed model files. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),vm=require('node:vm'),crypto=require('node:crypto');
const catalog=require('../vendor/tinyasr/global-models.json'),dir=path.join(__dirname,'../vendor/tinyasr');
const ab=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),buf=f=>fs.readFileSync(path.join(dir,f));
async function main(){
 const filename=process.argv[2],modelDir=process.argv[3],m=catalog.models.find(m=>m.file===filename);assert.ok(m,'choose a catalog model');
 const gzip=filename==='ar.tzf'?Buffer.concat(['models/ar.tzf.gz.part1','models/ar.tzf.gz.part2'].map(buf)):fs.readFileSync(path.join(modelDir,filename+'.gz'));
 assert.equal(gzip.length,m.bytes);assert.equal(crypto.createHash('sha256').update(gzip).digest('hex'),m.sha256);
 const messages=[],context=vm.createContext({console,performance,WebAssembly,TextEncoder,TextDecoder,Uint8Array,Float32Array,Int32Array,ArrayBuffer,SharedArrayBuffer,Atomics,Date,Math,JSON,Promise,setTimeout,clearTimeout,postMessage:m=>messages.push(m),onmessage:null,self:{crossOriginIsolated:false}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../vendor/tinyasr-worker.js'),'utf8'),context);
 const send=async data=>{messages.length=0;await context.onmessage({data});const e=messages.find(x=>x.type==='error');if(e)throw Error(e.text);return messages.slice()};
 let r=await send({type:'init',wasm:ab(buf('web/tinyasr-relaxed.wasm')),vad:ab(zlib.gunzipSync(buf('models/silero_vad.onnx.gz'))),para:ab(zlib.gunzipSync(buf('models/tinypar.tpar.gz'))),threads:1});assert.equal(r[0].type,'ready');
 r=await send({type:'model',file:m.file,buf:ab(zlib.gunzipSync(gzip))});assert.equal(r[0].type,'loaded');
 for(const lang of m.langs){
  r=await send({type:'fileBegin',file:m.file,lang,beam:1});assert.equal(r[0].type,'fileReady');
  r=await send({type:'fileChunk',x:new Float32Array(16000)});assert.ok(r.some(x=>x.type==='fileChunkDone'));
  r=await send({type:'fileEnd'});assert.ok(r.some(x=>x.type==='filedone'));
  console.log('PASS',m.file,lang);
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
