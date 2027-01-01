/* Synthetic migration, large documents and transcript bursts in a real browser. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {key,ready,savedState,waitSavedText}=require('./browser-state.cjs');
const root=path.resolve(__dirname,'..'),types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
const legacy={version:2,currentId:'a',docs:[{id:'a',title:'مستند قديم',text:'المتن[1]',notes:[{number:1,text:'الحاشية الأصلية'}]},{id:'b',title:'مستقل',text:'لا يتغير',notes:[]}],trash:[{id:'deleted',title:'محذوف',text:'عمل محفوظ في السلة',notes:[],deletedAt:1}]};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');if(url.pathname==='/legacy.html'){res.setHeader('content-type','text/html');return res.end('<!doctype html><title>Legacy storage test</title>')}
 const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end()}
 try{res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))}catch{res.writeHead(404);res.end()}
});
(async()=>{
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({locale:'ar-SA',acceptDownloads:true}),url='http://127.0.0.1:'+server.address().port;
  const old=await context.newPage();await old.goto(url+'/legacy.html');
  await old.evaluate(({key,legacy})=>localStorage.setItem(key,JSON.stringify(legacy)),{key,legacy});await old.addScriptTag({url:url+'/storage.js'});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(String(error)));page.on('dialog',dialog=>dialog.accept());
  await page.goto(url);await ready(page);
  assert.equal(await page.evaluate(()=>documentStore.backend),'indexeddb');assert.deepEqual(await savedState(page),legacy);
  assert.equal(await page.evaluate(()=>documentStore.original()),JSON.stringify(legacy));
  const oldWrite=await old.evaluate(({legacy,raw})=>MidadStorage.commit(localStorage,legacy,raw),{legacy,raw:JSON.stringify(legacy)});assert.equal(oldWrite.conflict,true);
  console.log('PASS exact migration and original archive; older tab cannot overwrite the upgraded library');

  await page.evaluate(()=>{globalThis.documentWrites=[];const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(value,key){if(this.name==='documents')documentWrites.push(key);return original.call(this,value,key)}});
  await page.locator('#editor').fill('نص أحدث[1]');await waitSavedText(page,'نص أحدث');
  assert.deepEqual(await page.evaluate(()=>documentWrites),['a']);
  await page.locator('#exportBtn').click();const [originalDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#exportBeforeUpdate').click()]);
  const stream=await originalDownload.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);const originalBackup=JSON.parse(Buffer.concat(chunks).toString());
  assert.deepEqual(originalBackup.docs,legacy.docs);assert.deepEqual(originalBackup.trash,legacy.trash);
  console.log('PASS one edited document writes one row; pre-update backup retains all original contents');

  const sizes=await page.evaluate(async()=>{for(let i=0;i<12;i++){const d=makeDoc('ملحق '+i);d.text='مادة '.repeat(100000);docs.push(d);queueSave(d.id)}editor.value='كلمة '.repeat(60000)+'[1]';changed();if(!await save())throw Error('Large library save failed');return {active:editor.value.length,total:docs.reduce((sum,doc)=>sum+doc.text.length,0)}});const length=sizes.active;
  const durable=await savedState(page);assert.equal(durable.docs[0].text.length,length);assert.equal(durable.docs[1].text,'لا يتغير');assert.deepEqual(durable.trash,legacy.trash);
  const exceedsLegacyQuota=await page.evaluate(key=>{try{localStorage.setItem(key+'.quota-probe',JSON.stringify(state()));return false}catch(error){return error.name==='QuotaExceededError'}finally{localStorage.removeItem(key+'.quota-probe')}},key);
  assert.equal(exceedsLegacyQuota,true,'the synthetic library must exceed the real legacy storage quota');
  assert.ok(await page.evaluate(key=>localStorage.getItem(key).length,key)<250);
  await page.reload();await ready(page);assert.equal(await page.evaluate(()=>editor.value.length),length);
  const burst=await page.evaluate(async()=>{
   let writes=0;const original=editor.setRangeText.bind(editor);editor.setRangeText=(...args)=>{writes++;return original(...args)};
   setBusy('file');fileAt=editor.value.length;
   for(let i=0;i<1000;i++)appendFileBatch([{text:'مقطع'+i}]);
   await finishFile();return {writes,words:textMetrics.words,fullCount:MidadTextMetrics.words(editor.value),endsCorrectly:editor.value.endsWith('مقطع999')};
  });
  assert.ok(burst.writes<10);assert.equal(burst.words,burst.fullCount);assert.equal(burst.endsCorrectly,true);
  console.log('PASS '+sizes.total+'-character library beyond legacy storage capacity, '+length+'-character active transcript; 1,000 commits used '+burst.writes+' textarea updates');

  // Preserve independent copies if an older release explicitly restores its previous data.
  await old.evaluate(({key,legacy})=>{legacy.docs[0].text='تغيير تبويب قديم[1]';localStorage.setItem(key,JSON.stringify(legacy))},{key,legacy});
  await page.reload();await ready(page);assert.equal(await page.locator('#storageWarning').isVisible(),true);
  assert.match(await page.locator('#acceptRecovery').textContent(),/حفظ النسختين/);
  await page.locator('#acceptRecovery').click();await page.waitForFunction(()=>document.getElementById('storageWarning').hidden);
  const merged=await savedState(page);assert.ok(merged.docs.some(doc=>doc.text==='تغيير تبويب قديم[1]'&&doc.id!=='a'));assert.ok(merged.docs.some(doc=>doc.id==='a'&&doc.text.endsWith('مقطع999')));
  console.log('PASS old-release changes recovered as copies alongside the latest large document');
  assert.deepEqual(errors,[]);await old.close();

  const fallbackContext=await browser.newContext({locale:'ar-SA'}),fallback=await fallbackContext.newPage();
  await fallback.addInitScript(({key,legacy})=>{Object.defineProperty(globalThis,'indexedDB',{value:undefined});localStorage.setItem(key,JSON.stringify(legacy))},{key,legacy});
  await fallback.goto(url);await ready(fallback);assert.equal(await fallback.evaluate(()=>documentStore.backend),'legacy');assert.equal(await fallback.locator('#editor').inputValue(),'المتن[1]');
  await fallback.locator('#editor').fill('حفظ متوافق[1]');await waitSavedText(fallback,'حفظ متوافق');await fallbackContext.close();
  console.log('PASS legacy fallback remains usable when IndexedDB is unavailable');
 }finally{await browser?.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
