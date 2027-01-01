/* Real browser, fake microphone and synthetic documents; never records the user's device. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {key,ready,savedState,waitSavedText}=require('./browser-state.cjs');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end()}
 try{res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))}catch{res.writeHead(404);res.end()}
});
const legacy={version:2,currentId:'existing',docs:[{id:'existing',title:'مستند قديم',text:'متن قديم[1]',notes:[{number:1,text:'مرجع محفوظ'}]},{id:'other',title:'آخر',text:'مستند آخر',notes:[]}],trash:[{id:'deleted',title:'محذوف',text:'عمل في السلة',notes:[],deletedAt:1}]};
async function bytes(download){const stream=await download.createReadStream(),parts=[];for await(const chunk of stream)parts.push(chunk);return Buffer.concat(parts)}
async function microphone(page){
 await page.locator('#micBtn').click();
 await page.waitForFunction(()=>document.documentElement.dataset.busy==='recording',null,{timeout:120000});
 await page.waitForFunction(()=>recordingSession?.samples>=20000);
}
(async()=>{
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true,args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const context=await browser.newContext({locale:'ar-SA',viewport:{width:390,height:844},acceptDownloads:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',dialog=>dialog.accept());
  await page.addInitScript(({key,legacy})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(legacy))},{key,legacy});
  const url='http://127.0.0.1:'+server.address().port;
  await page.goto(url);
  await ready(page);
  assert.equal(await page.locator('#editor').inputValue(),legacy.docs[0].text);
  assert.deepEqual(await page.evaluate(()=>({docs:state().docs.length,trash:state().trash.length,note:doc().notes[0].text})),{docs:2,trash:1,note:'مرجع محفوظ'});
  console.log('PASS existing documents, footnotes and trash load unchanged');

  await microphone(page);
  assert.equal(await page.locator('#mobileControls').isVisible(),true);
  const before=await page.evaluate(()=>recordingSession.samples);
  await page.evaluate(()=>fail(new Error('Synthetic recognition error')));
  const retained=await page.evaluate(()=>({bytes:recorderBlob.size,busy}));
  assert.equal(retained.busy,'idle');assert.ok(retained.bytes>=44+before*2);
  const saved=await page.evaluate(()=>MidadRecordings.list());assert.equal(saved.length,1);assert.equal(saved[0].outcome,'interrupted');
  const firstSize=retained.bytes;
  await page.reload();await ready(page);
  await page.locator('#recordingsBtn').click();
  await page.waitForFunction(()=>document.querySelectorAll('#recordingsList .trash-row').length===1);
  const [audioDownload]=await Promise.all([page.waitForEvent('download'),page.locator('[data-recording-download]').click()]);
  const wave=await bytes(audioDownload);assert.equal(wave.length,firstSize);assert.equal(wave.toString('ascii',0,4),'RIFF');assert.equal(wave.readUInt32LE(40),wave.length-44);
  assert.ok(wave.subarray(44).some(value=>value!==0),'fake microphone produced non-silent audio');
  await page.getByRole('button',{name:'فتح للتفريغ',exact:true}).click();
  await page.locator('#recordingsDialog').waitFor({state:'hidden'});
  assert.equal(await page.locator('#filePanel').isVisible(),true);assert.equal(await page.locator('#transcribeBtn').isEnabled(),true);
  assert.equal(await page.evaluate(()=>selectedFile.size),firstSize);await page.locator('#micTab').click();
  console.log('PASS engine error retains audio, and the exact WAV is downloadable after reload');

  await microphone(page);
  const competing=await context.newPage();await competing.goto(url);await ready(competing);
  const activeId=await page.evaluate(()=>recordingSession.meta.id);
  const deletedWhileActive=await competing.evaluate(async id=>{try{await MidadRecordings.remove(id);return true}catch{return false}},activeId);
  assert.equal(deletedWhileActive,false);await competing.close();
  await page.evaluate(()=>{stopMic();return $('cancelBtn').onclick()});
  const cancelled=await page.evaluate(()=>({size:recorderBlob.size,busy}));assert.equal(cancelled.busy,'idle');assert.ok(cancelled.size>32044);
  console.log('PASS active recording cannot be deleted from another tab; cancelling finalization retains audio');

  await microphone(page);
  await page.evaluate(()=>{
   const db=recordingSession.db,original=db.transaction.bind(db);
   globalThis.restoreAudioTransactions=()=>{db.transaction=original};
   db.transaction=(stores,mode)=>{const tx=original(stores,mode);if(mode==='readwrite')queueMicrotask(()=>tx.abort());return tx};
  });
  await page.waitForFunction(()=>document.documentElement.dataset.busy==='idle',null,{timeout:15000});
  assert.ok(await page.evaluate(()=>recorderBlob.size)>32044);
  assert.equal(await page.locator('#recordingWarning').isVisible(),true);
  await page.evaluate(()=>restoreAudioTransactions());
  console.log('PASS audio storage failure stops capture while preserving disk and memory parts');

  await page.evaluate(()=>{
   const db=documentStore.database,original=db.transaction.bind(db);
   globalThis.restoreTextStorage=()=>{db.transaction=original};
   db.transaction=(stores,mode,...rest)=>{const tx=original(stores,mode,...rest);if(mode==='readwrite')queueMicrotask(()=>tx.abort());return tx};
   editor.value='تغييرات أثناء امتلاء التخزين[1]';changed();return fail(new Error('Synthetic engine failure'));
  });
  const failure=await page.locator('#status').textContent();assert.match(failure,/تعذر الحفظ/);assert.doesNotMatch(failure,/حُفظ النص/);
  assert.equal(await page.locator('#storageWarning').isVisible(),true);
  assert.equal((await savedState(page)).docs[0].text,legacy.docs[0].text);
  const [backupDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#backupAll').click()]);
  const backup=JSON.parse((await bytes(backupDownload)).toString());assert.match(backup.docs[0].text,/تغييرات/);assert.equal(backup.docs[0].notes[0].text,'مرجع محفوظ');assert.equal(backup.trash.length,1);
  await page.evaluate(()=>{restoreTextStorage();return save()});assert.equal(await page.locator('#storageWarning').isVisible(),false);
  console.log('PASS truthful quota warnings, full backup of unsaved work, and retry after storage recovers');

  await page.evaluate(async()=>{for(let i=0;i<30;i++){editor.value='كتابة متواصلة '+i+'[1]';changed();await new Promise(r=>setTimeout(r,80))}});
  assert.match((await savedState(page)).docs[0].text,/كتابة متواصلة/);
  await page.evaluate(()=>save());
  const [wordDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#quickDocx').click()]);
  const word=await bytes(wordDownload);assert.equal(word.readUInt32LE(0),0x04034b50);assert.ok(word.includes(Buffer.from('مرجع محفوظ')));
  console.log('PASS continuous saves and existing Word export with native footnotes');

  for(const language of (require('../package.json').name==='midad-global'?['ar','en']:['ar'])){
   if(require('../package.json').name==='midad-global')await page.evaluate(language=>localStorage.setItem('midad.global.interface.v1',language),language);await page.reload();await ready(page);
   for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,language+' '+width);
   }
  }
  await page.setViewportSize({width:390,height:844});await page.locator('#theme').selectOption('dark');
  await microphone(page);
  if(process.env.MIDAD_RELIABILITY_SCREENSHOT)await page.screenshot({path:process.env.MIDAD_RELIABILITY_SCREENSHOT,fullPage:true});
  await page.locator('#mobileStop').click();await page.waitForFunction(()=>document.documentElement.dataset.busy==='idle');
  console.log('PASS bilingual layouts and mobile recording controls, including dark theme');

  const second=await context.newPage();await second.goto(url);await ready(second);
  await second.locator('#editor').fill('عمل تبويب ثان[1]');
  await page.waitForFunction(()=>document.getElementById('storageWarning').hidden===false);
  const otherText=await second.locator('#editor').inputValue();
  await page.evaluate(()=>{editor.value='نسخة في تبويب قديم';changed();save()});
  assert.equal((await savedState(second)).docs[0].text,otherText);
  await second.close();assert.deepEqual(errors,[]);
  console.log('PASS concurrent tab protection and no uncaught page errors');
 }finally{await browser?.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
