const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {ready}=require('./browser-state.cjs');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.mp4':'video/mp4','.webm':'video/webm'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');const p=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return}
 try{const b=fs.readFileSync(p);res.setHeader('content-type',types[path.extname(p)]||'application/octet-stream');res.end(b)}catch{res.writeHead(404);res.end()}
});
(async()=>{
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)});
  browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-software-rasterizer','--disable-gpu-compositing','--use-gl=disabled','--no-zygote']});
  const page=await browser.newPage({locale:'ar-SA',viewport:{width:390,height:844},acceptDownloads:true});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')console.log('browser console:',m.text().slice(0,200))});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await ready(page);
  await page.locator('#fileTab').click();
  console.log('WebCodecs:',await page.evaluate(async()=>({decoder:typeof AudioDecoder,aac:typeof AudioDecoder!=='undefined'&&(await AudioDecoder.isConfigSupported({codec:'mp4a.40.2',sampleRate:16000,numberOfChannels:1})).supported,opus:typeof AudioDecoder!=='undefined'&&(await AudioDecoder.isConfigSupported({codec:'opus',sampleRate:48000,numberOfChannels:1})).supported})));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  await page.locator('#prepareModel').click();await page.waitForFunction(()=>document.getElementById('status').textContent.includes('النموذج جاهز'),{},{timeout:120000});
  console.log('PASS browser actual pinned engine');
  for(const n of ['video-pcm.mp4','video-aac.mp4','video-opus.webm','video-no-audio.mp4']){
   await page.locator('#fileInput').setInputFiles(path.join(root,'tests','fixtures',n));
   assert.equal(await page.locator('#videoPreview').isVisible(),true);
   assert.equal(await page.locator('#audio').isVisible(),false);
   if(n!=='video-no-audio.mp4'){
    const decoded=await page.evaluate(async()=>{
     let frames=0,energy=0;const file=document.getElementById('fileInput').files[0];
     const result=await MidadFileAudio.processFile(file,{onChunk:async x=>{frames+=x.length;for(const v of x)energy+=v*v}});
     return {frames,energy,mode:result.mode};
    });
    console.log('actual browser audio decoding:',n,decoded);assert.equal(decoded.mode,'incremental');assert.ok(decoded.frames>16000&&decoded.energy>1);
   }
   await page.locator('#transcribeBtn').click();
   await page.waitForFunction(()=>/اكتمل التفريغ|تعذر إكمال العملية/.test(document.getElementById('status').textContent),{},{timeout:120000});
   const status=await page.locator('#status').textContent();console.log(n,status);
   if(n==='video-no-audio.mp4')assert.match(status,/لا يحتوي الملف على مسار صوتي/);
   else assert.match(status,/اكتمل التفريغ/);
  }

  const wav=Buffer.alloc(44+16000*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(32000,40);
  await page.locator('#fileInput').setInputFiles({name:'sound.wav',mimeType:'audio/wav',buffer:wav});
  assert.equal(await page.locator('#videoPreview').isVisible(),false);assert.equal(await page.locator('#audio').isVisible(),true);
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadAudio').click()]);
  assert.equal(download.suggestedFilename(),'sound.wav');
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS mobile-width layout and source previews; no page errors');
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
