/* Actual browser and WASM; synthetic media on a separate HTTP origin. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {ready}=require('./browser-state.cjs');
const {createRemoteServer}=require('./remote-fixture-server.cjs');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),p=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return}
 try{const b=fs.readFileSync(p);res.setHeader('content-type',types[path.extname(p)]||'application/octet-stream');res.end(b)}catch{res.writeHead(404);res.end()}
});
(async()=>{
 let browser,remote;
 try{
  await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)});
  remote=await createRemoteServer();
  browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-software-rasterizer','--disable-gpu-compositing','--use-gl=disabled','--no-zygote']});
  const page=await browser.newPage({locale:'ar-SA',viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.context().addCookies([{name:'midad_private_test',value:'cookie-not-for-media',url:remote.origin}]);
  await page.goto('http://127.0.0.1:'+server.address().port);
  await ready(page);
  await page.locator('#linkTab').click();
  assert.equal(await page.locator('#linkPanel').isVisible(),true);
  assert.equal(await page.locator('#linkTranscribeBtn').isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  for(const p of ['/tone.wav','/tone.mp3','/tone.m4a','/video.mp4','/video.webm','/sequential.wav']){
   const u=remote.origin+p;
   await page.locator('#linkInput').fill(u);
   assert.equal(await page.locator('#linkTranscribeBtn').isDisabled(),true);
   await page.locator('#checkLink').click();
   await page.waitForFunction(()=>document.getElementById('linkMeta').hidden===false||document.getElementById('status').className.includes('error'),{},{timeout:20000});
   const checked=await page.locator('#status').textContent();assert.match(checked,/تم التحقق/,p+' '+checked);
   console.log('verified',p,await page.locator('#linkMeta').textContent());
   await page.locator('#linkTranscribeBtn').click();
   await page.waitForFunction(()=>/اكتمل التفريغ|تعذر إكمال العملية/.test(document.getElementById('status').textContent),{},{timeout:120000});
   const status=await page.locator('#status').textContent();assert.match(status,/اكتمل التفريغ/,p+' '+status);
   console.log('PASS: actual remote audio to TinyASR',p,status);
  }
  for(const [p,re] of [['/blocked.wav',/CORS/],['/page',/ليس ملف صوت أو فيديو/],['/private',/محمي/],['/silent-video.mp4',/لا يحتوي الملف على مسار صوتي/]]){
   await page.locator('#linkInput').fill(remote.origin+p);await page.locator('#checkLink').click();
   await page.waitForFunction(()=>document.getElementById('status').className.includes('error'),{},{timeout:20000});
   assert.match(await page.locator('#status').textContent(),re);assert.equal(await page.locator('#linkTranscribeBtn').isDisabled(),true);
   console.log('PASS blocked or invalid:',p,await page.locator('#status').textContent());
  }
  await page.locator('#linkInput').fill(remote.origin+'/slow.wav');await page.locator('#checkLink').click();
  for(let i=0;i<25&&!remote.requests.some(r=>r.path==='/slow.wav');i++)await new Promise(r=>setTimeout(r,10));
  assert.ok(remote.requests.some(r=>r.path==='/slow.wav'));
  await page.evaluate(()=>document.getElementById('cancelBtn').click());
  assert.match(await page.locator('#status').textContent(),/أُلغي التحقق/);
  assert.equal(await page.locator('#linkTranscribeBtn').isDisabled(),true);
  await page.locator('#linkInput').fill(remote.origin+'/tone.wav?private-token=test');
  await page.locator('#checkLink').click();await page.waitForFunction(()=>!document.getElementById('linkMeta').hidden,{},{timeout:20000});
  assert.equal(await page.evaluate(()=>Object.values(localStorage).some(v=>v.includes('private-token'))),false);
  assert.ok(remote.requests.some(r=>r.range?.startsWith('bytes=')&&r.origin));assert.ok(remote.requests.every(r=>!r.cookie&&!r.referer),'remote requests must not send cookies or referrer');
  if(process.env.MIDAD_SCREENSHOT)await page.screenshot({path:process.env.MIDAD_SCREENSHOT,fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS: CORS, cancellation, credential-free network requests, mobile-width layout');
 }finally{await browser?.close();await remote?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
