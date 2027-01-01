/* Browser integration with verified, locally cached copies of the pinned upstream models.
   Set MIDAD_TEST_MODEL_DIR to the directory containing en-ru-uk.tzf.gz and fr-de.tzf.gz. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {ready,waitSavedText}=require('./browser-state.cjs');
const root=path.resolve(__dirname,'..'),catalog=require('../vendor/tinyasr/global-models.json');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),p=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return}try{const b=fs.readFileSync(p);res.setHeader('content-type',types[path.extname(p)]||'application/octet-stream');res.end(b)}catch{res.writeHead(404);res.end()}});
(async()=>{
 let browser;
 try{
  const modelDir=process.env.MIDAD_TEST_MODEL_DIR;assert.ok(modelDir,'set MIDAD_TEST_MODEL_DIR');
  await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)});
  browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-software-rasterizer','--disable-gpu-compositing','--use-gl=disabled','--no-zygote']});
  const page=await browser.newPage({locale:'en-US',viewport:{width:390,height:844}});
  const errors=[],downloads=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route(catalog.base+'**',async route=>{
   const name=route.request().url().slice(catalog.base.length);const f=path.join(modelDir,name);
   downloads.push(name);if(!['en-ru-uk.tzf.gz','fr-de.tzf.gz'].includes(name)||!fs.existsSync(f))return route.abort();
   await route.fulfill({path:f,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/octet-stream'}});
  });
  await page.addInitScript(()=>{if(!localStorage.getItem('midad.documents.v1'))localStorage.setItem('midad.documents.v1','ARABIC-PROJECT-UNTOUCHED')});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await ready(page);
  assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.equal(await page.locator('html').getAttribute('dir'),'ltr');
  assert.equal(await page.locator('#language option').count(),94);assert.equal(await page.locator('#language').inputValue(),'en');
  assert.equal(await page.locator('.support-credit a').getAttribute('href'),'https://t.me/K_S_A_SA');
  assert.equal(await page.locator('.support-en a').getAttribute('href'),'https://t.me/K_S_A_SA');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  await page.locator('#editor').fill('A global document.');await waitSavedText(page,'A global document.');
  assert.equal(await page.evaluate(()=>localStorage.getItem('midad.documents.v1')),'ARABIC-PROJECT-UNTOUCHED');
  await page.locator('#fileTab').click();
  const wave=Buffer.alloc(44+16000*2);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(16000,24);wave.writeUInt32LE(32000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(32000,40);
  for(const lang of ['en','fr','de','en','ar']){
   await page.locator('#language').selectOption(lang);
   await page.locator('#fileInput').setInputFiles({name:'silence.wav',mimeType:'audio/wav',buffer:wave});
   await page.locator('#transcribeBtn').click();
   await page.waitForFunction(()=>/Transcription complete|Operation could not finish/.test(document.getElementById('status').textContent),{},{timeout:120000});
   const status=await page.locator('#status').textContent();assert.match(status,/Transcription complete/,lang+' '+status);
   console.log('PASS actual Global browser recognition',lang,status);
  }
  assert.deepEqual(downloads,['en-ru-uk.tzf.gz','fr-de.tzf.gz'],'cache and same-model language reuse');
  if(process.env.MIDAD_SCREENSHOT)await page.screenshot({path:process.env.MIDAD_SCREENSHOT,fullPage:true});
  await page.locator('#interfaceLanguage').selectOption('ar');
  await page.waitForFunction(()=>document.documentElement.lang==='ar');
  await ready(page);
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');assert.equal(await page.locator('#editor').inputValue(),'A global document.');
  assert.equal(await page.evaluate(()=>localStorage.getItem('midad.documents.v1')),'ARABIC-PROJECT-UNTOUCHED');
  assert.deepEqual(errors,[]);
  console.log('PASS Arabic and English UI, 94 options, exact contact link, caches, and independent Arabic project storage');
 }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
