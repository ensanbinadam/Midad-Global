const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const dir=path.join(__dirname,'../vendor/tinyasr'),m=require('../vendor/tinyasr/manifest.json');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
test('every pinned binary has an exact size and SHA-256',()=>{
 for(const [f,info] of Object.entries(m.assets)){const b=fs.readFileSync(path.join(dir,f));assert.equal(b.length,info.bytes,f);assert.equal(sha(b),info.sha256,f)}
});
test('model chunks reconstruct to original gzip and pass decompression',()=>{
 const b=Buffer.concat(m.model.parts.map(f=>fs.readFileSync(path.join(dir,f))));assert.equal(b.length,m.model.bytes);assert.equal(sha(b),m.model.sha256);assert.ok(zlib.gunzipSync(b).length>30000000);
});
test('both bundled WASM files are valid compiled modules',()=>{
 for(const f of ['tinyasr.wasm','tinyasr-relaxed.wasm']){const b=fs.readFileSync(path.join(dir,'web',f));assert.ok(WebAssembly.validate(b),f)}
});
