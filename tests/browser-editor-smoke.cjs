/* Entire multi-million-character documents, not merely a large document library. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {key,ready,savedState}=require('./browser-state.cjs'),root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{const file=path.resolve(root,'.'+(new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html')));if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end()}try{res.setHeader('content-type',({'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))}catch{res.writeHead(404);res.end()}});
async function bytes(download){const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);return Buffer.concat(chunks)}
async function value(page){return page.evaluate(()=>editor.value)}
(async()=>{
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));browser=await chromium.launch({...(process.env.MIDAD_BROWSER_PATH?{executablePath:process.env.MIDAD_BROWSER_PATH}:{}),headless:true});
  const context=await browser.newContext({locale:'ar-SA',acceptDownloads:true,permissions:['clipboard-read','clipboard-write']}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(String(error)));page.on('dialog',dialog=>dialog.accept());
  const url=process.env.MIDAD_EDITOR_URL||'http://127.0.0.1:'+server.address().port;
  await page.goto(url);await ready(page);
  // CR/LF, emoji and combining marks must survive exactly, including through undo.
  const mixed='العربية English 2027\r\nEnglish العربية 🙂\nتَشْكِيل\rنهاية';
  await page.evaluate(text=>{doc().text=text;renderDoc(false)},mixed);assert.equal(await value(page),mixed);assert.equal(await page.evaluate(()=>editor.view.state.doc.toString()),mixed);
  assert.deepEqual(await page.evaluate(()=>[...editor.view.contentDOM.querySelectorAll('.cm-line')].slice(0,2).map(line=>getComputedStyle(line).direction)),['rtl','ltr']);
  await page.locator('#editor').focus();await page.keyboard.insertText(' إضافة');await page.keyboard.press('Control+z');assert.equal(await value(page),mixed);await page.keyboard.press('Control+y');assert.equal(await value(page),mixed+' إضافة');
  await page.evaluate(()=>{editor.focus();editor.setSelectionRange(0,7)});await page.keyboard.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),mixed.slice(0,7));
  await page.evaluate(()=>navigator.clipboard.writeText('لصق 🙂'));await page.keyboard.press('Control+v');await page.waitForFunction(()=>editor.value.startsWith('لصق 🙂'));assert.equal(await value(page),'لصق 🙂'+(mixed+' إضافة').slice(7));await page.keyboard.press('Control+z');assert.equal(await value(page),mixed+' إضافة');
  await page.evaluate(()=>{setBusy('file');editor.focus()});await page.keyboard.insertText('ممنوع');assert.equal(await value(page),mixed+' إضافة');await page.evaluate(()=>setBusy('idle'));
  await page.locator('#newBtn').click();await page.locator('#editor').focus();await page.keyboard.press('Control+z');assert.equal(await value(page),'');
  console.log('PASS exact CRLF/Unicode round trip, native copy/paste, undo/redo, read-only and separate document histories');

  const initial='كلمة '.repeat(1200000)+'علامةالنهاية';
  const timing=await page.evaluate(async()=>{const text='كلمة '.repeat(1200000)+'علامةالنهاية',start=performance.now();doc().title='مستند ضخم';doc().text=text;renderDoc(false);queueSave();await save();await new Promise(requestAnimationFrame);return {openAndSaveMs:performance.now()-start,dom:editor.view.contentDOM.textContent.length,length:editor.value.length}});
  assert.equal(await value(page),initial);assert.ok(timing.dom<100000,'a huge single paragraph must not be rendered in full');
  await page.locator('#editor').focus();await page.keyboard.press('Control+a');await page.keyboard.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),initial);
  await page.reload();await ready(page);assert.equal(await value(page),initial);
  await page.evaluate(()=>{editor.focus();editor.setSelectionRange(3000000,3000000)});const editStart=Date.now();await page.keyboard.insertText('تحرير ');await page.waitForFunction(()=>doc().text.slice(3000000,3000006)==='تحرير ');timing.middleEditMs=Date.now()-editStart;
  let expected=initial.slice(0,3000000)+'تحرير '+initial.slice(3000000);assert.equal(await value(page),expected);assert.equal(await page.evaluate(()=>textMetrics.words),1200002);
  await page.keyboard.press('Control+z');assert.equal(await value(page),initial);await page.keyboard.press('Control+y');assert.equal(await value(page),expected);
  await page.locator('#searchBtn').click();await page.locator('#findInput').fill('علامةالنهاية');await page.locator('#findNext').click();assert.deepEqual(await page.evaluate(()=>[editor.selectionStart,editor.selectionEnd]),[expected.length-12,expected.length]);
  await page.locator('#replaceInput').fill('خاتمة');await page.locator('#replaceAll').click();expected=expected.replace('علامةالنهاية','خاتمة');assert.equal(await value(page),expected);await page.locator('#closeSearch').click();
  await page.evaluate(()=>{editor.focus();editor.setSelectionRange(3000006,3000006)});await page.locator('#addFootnote').click();await page.locator('#noteBody').fill('مرجع المستند الضخم');await page.locator('#saveNote').click();expected=expected.slice(0,3000006)+'[1]'+expected.slice(3000006);assert.equal(await value(page),expected);
  // A distant append during transcription must retain the complete existing body.
  await page.evaluate(async()=>{setBusy('file');fileAt=editor.value.length;for(let i=0;i<1000;i++)appendFileBatch([{text:'مقطع'+i}]);await finishFile()});
  expected+=' '+Array.from({length:1000},(_,i)=>'مقطع'+i).join(' ');assert.equal(await value(page),expected);assert.equal(await page.evaluate(()=>textMetrics.words===MidadTextMetrics.words(editor.value)),true);
  await page.evaluate(()=>save());const saved=await savedState(page);assert.equal(saved.docs.find(doc=>doc.title==='مستند ضخم').text,expected);assert.deepEqual(saved.docs.find(doc=>doc.title==='مستند ضخم').notes,[{number:1,text:'مرجع المستند الضخم'}]);
  await page.locator('#exportBtn').click();let [download]=await Promise.all([page.waitForEvent('download'),page.locator('#exportJson').click()]);assert.equal(JSON.parse((await bytes(download)).toString()).document.text,expected);
  await page.locator('#exportBtn').click();[download]=await Promise.all([page.waitForEvent('download'),page.locator('#exportTxt').click()]);assert.ok((await bytes(download)).toString().includes(expected));
  [download]=await Promise.all([page.waitForEvent('download'),page.locator('#quickDocx').click()]);const word=await bytes(download);assert.equal(word.readUInt32LE(0),0x04034b50);assert.ok(word.includes(Buffer.from('مرجع المستند الضخم')));assert.ok(word.includes(Buffer.from('خاتمة مقطع0')));
  let documentXml='';for(let at=0;word.readUInt32LE(at)===0x04034b50;){const size=word.readUInt32LE(at+18),nameLength=word.readUInt16LE(at+26),extra=word.readUInt16LE(at+28),start=at+30+nameLength+extra;if(word.toString('utf8',at+30,at+30+nameLength)==='word/document.xml')documentXml=word.toString('utf8',start,start+size);at=start+size}
  const bodyText=[...documentXml.replace(/<w:footnoteReference w:id="1"\/>/g,'<w:t>[1]</w:t>').matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(match=>match[1].replaceAll('&#x2060;','')).join('');assert.equal(bodyText,'مستند ضخم'+expected);
  await page.reload();await ready(page);assert.equal(await value(page),expected);assert.ok(await page.evaluate(()=>editor.view.contentDOM.textContent.length)<100000);
  console.log('PASS six-million-character single Arabic paragraph: middle/tail editing, search/replace, footnotes, 1,000 commits, exact saving/reload and full JSON/TXT/Word exports',timing);
  for(const text of ['English text. '.repeat(470000),'漢'.repeat(6000000),'سطر عربي English 🙂\n'.repeat(150000)]){
   await page.evaluate(text=>{doc().text=text;renderDoc(false);editor.focus();editor.setSelectionRange(Math.floor(text.length/2),Math.floor(text.length/2))},text);await page.keyboard.insertText('X');assert.equal(await page.evaluate(()=>editor.value.length),text.length+1);assert.ok(await page.evaluate(()=>editor.view.contentDOM.textContent.length)<100000);
  }
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});await page.locator('#theme').selectOption(width===390?'dark':'light');await page.locator('#fontSize').selectOption('30');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);assert.ok(await page.evaluate(()=>editor.view.contentDOM.textContent.length)<100000)}
  assert.deepEqual(errors,[]);console.log('PASS huge Latin, unspaced CJK and 150,000 mixed paragraphs; bounded DOM, mobile widths, font changes and themes');
  const oldContext=await browser.newContext(),old=await oldContext.newPage(),oldErrors=[];old.on('pageerror',error=>oldErrors.push(String(error)));
  const legacy={version:2,currentId:'old',docs:[{id:'old',title:'بيانات سابقة',text:'قديم[1]',notes:[{number:1,text:'حاشية سابقة'}]}],trash:[{id:'trash',title:'محذوف',text:'محفوظ في السلة',notes:[],deletedAt:1}]};
  await old.addInitScript(({key,legacy})=>localStorage.setItem(key,JSON.stringify(legacy)),{key,legacy});
  const oldHtml=fs.readFileSync(path.join(root,'index.html'),'utf8').split('\n').filter(line=>!line.includes('src="vendor/editor/')&&!line.includes('src="editor.js')).join('\n');
  await old.route(url,route=>route.fulfill({contentType:'text/html',body:oldHtml}));await old.goto(url);await ready(old);
  assert.equal(await old.locator('#editor').evaluate(el=>el.tagName),'TEXTAREA');assert.equal(await old.locator('#editor').inputValue(),'قديم[1]');await old.locator('#editor').fill('نص محفوظ مع الصفحة القديمة[1]');await old.evaluate(()=>save());const oldSaved=await savedState(old);assert.equal(oldSaved.docs[0].text,'نص محفوظ مع الصفحة القديمة[1]');assert.deepEqual(oldSaved.docs[0].notes,legacy.docs[0].notes);assert.deepEqual(oldSaved.trash,legacy.trash);assert.deepEqual(oldErrors,[]);await oldContext.close();
  console.log('PASS cached pre-editor HTML can use the new app and save without losing existing compatibility');
 }finally{await browser?.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
