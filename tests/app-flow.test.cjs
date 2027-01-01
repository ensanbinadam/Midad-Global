const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const source=path.join(__dirname,'..');
const scripts=['i18n.js','model-catalog.js','storage.js','recordings.js','asset-manifest.js','live-edit.js','docx-export.js','file-audio.js','app.js'];
function harness(initial = {}, corruptAsset=false) {
 const storage=new Map(Object.entries(initial));const els=new Map(),events=new Map();let ids=0;
 function E(id=''){
  const options=id==='language'?['ar','ar-Gulf'].map(value=>({value})):id==='quality'?['1','4'].map(value=>({value})):[];
  const value={fontSize:'22',language:'ar',theme:'system',quality:'1',fileReader:'auto'}[id]||'';
  const ev=new Map();return {id,value,options,style:{},dataset:{},hidden:false,open:false,disabled:false,children:[],textContent:'',selectionStart:0,selectionEnd:0,scrollHeight:0,
   classList:{toggle(){},add(){},remove(){}},replaceChildren(){this.children=[];if(id==='docSelect'||id==='language')this.options=[]},
   append(...o){this.children.push(...o);if(id==='docSelect')this.options.push(...o);if(id==='language')this.options.push(...o.flatMap(x=>x.children?.length?x.children:[x]))},
   addEventListener(k,f,opts){ev.set(k,{f,opts})},setAttribute(k,v){this[k]=v},hasAttribute(k){return this[k]!=null},removeAttribute(k){delete this[k]},pause(){},load(){},setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
   focus(){},select(){},click(){this.onclick?.()},remove(){},showModal(){this.open=true},
   close(){this.open=false;const e=ev.get('close');if(e){e.f();if(e.opts?.once)ev.delete('close')}},
   closest(){return this},setRangeText(v,a,b){this.value=this.value.slice(0,a)+v+this.value.slice(b);this.setSelectionRange(a+v.length,a+v.length)}
  }
 }
 const $=id=>{if(!els.has(id))els.set(id,E(id));return els.get(id)};
 const context=vm.createContext({console,crypto:crypto.webcrypto,
   setTimeout,clearTimeout,setInterval,clearInterval,URL,Blob,Response,TextEncoder,TextDecoder,Uint8Array,Float32Array,ArrayBuffer,DecompressionStream,AbortController,DOMException,
   window:{isSecureContext:true,addEventListener:(k,f)=>events.set(k,f)},
   document:{getElementById:$,createElement:()=>E('created'+(++ids)),querySelectorAll:()=>[],addEventListener(){},documentElement:{dataset:{}},body:E('body'),baseURI:'https://midad.invalid/project/'},
   navigator:{mediaDevices:{getUserMedia(){}}},
   localStorage:{getItem:k=>storage.has(k)?storage.get(k):null,setItem(k,v){storage.set(k,String(v))}},
   confirm:()=>true,alert(){},
   fetch:async url=>{const rel=new URL(url).pathname.replace(/^\/project\//,'');let b=fs.readFileSync(path.join(source,rel));if(corruptAsset)b=Buffer.from(b.map((v,i)=>i===0?v^1:v));return new Response(b)},
   caches:undefined,WebAssembly});
 for(const f of scripts)vm.runInContext(fs.readFileSync(path.join(source,f),'utf8'),context,{filename:f});
 return {context,els,storage,events,run:code=>vm.runInContext(code,context)};
}
const starting=JSON.stringify({docs:[{id:'1',title:'أ',text:'متن',notes:[]},{id:'2',title:'ب',text:'نص',notes:[]}],currentId:'1'});

test('continuous edits are persisted within two seconds without waiting for a typing pause',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const h=harness({'midad.global.documents.v1':starting});
 for(let i=0;i<25;i++){h.run(`editor.value='تحديث ${i}';changed()`);t.mock.timers.tick(100)}
 const stored=JSON.parse(h.storage.get('midad.global.documents.v1')).docs[0].text;
 assert.notEqual(stored,'متن');assert.match(stored,/تحديث 19/);
 h.run('save()');
});

test('engine failure and cancellation never claim successful text saving after quota failure',async()=>{
 for(const command of ["fail(new Error('engine'))","$('cancelBtn').onclick()"]){
  const h=harness({'midad.global.documents.v1':starting});
  h.context.localStorage.setItem=()=>{throw new DOMException('full','QuotaExceededError')};
  h.run("editor.value='نص لم يحفظ';changed()");await h.run(command);
  assert.match(h.els.get('status').textContent,/تعذر الحفظ/);
  assert.doesNotMatch(h.els.get('status').textContent,/حُفظ النص/);
  assert.equal(h.els.get('storageWarning').hidden,false);
  assert.equal(JSON.parse(h.storage.get('midad.global.documents.v1')).docs[0].text,'متن');
 }
});

test('a microphone engine failure flushes and preserves all captured samples',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 await h.run(`(async()=>{
  recordingSession=await MidadRecordings.start({title:'تسجيل'});
  worker={postMessage(){},terminate(){}};setBusy('recording');phase='stream';
  mic={stream:{getTracks:()=>[{stop(){}}]},ctx:{close:()=>Promise.resolve()},node:{disconnect(){},port:{postMessage(m){Promise.resolve().then(()=>{
   onMicFrame({data:new Float32Array(123)},generation);
   onMicFrame({data:{type:'flushed',id:m.id}},generation);
  })}}}};
  onMicFrame({data:new Float32Array(16000)},generation);
  await fail(new Error('engine'));
 })()`);
 assert.equal(h.run('recorderBlob.size'),44+(16000+123)*2);
 assert.equal(h.els.get('audioWrap').hidden,false);assert.equal(h.run('busy'),'idle');
 assert.equal(h.run('recordingSession'),null);
 const recordings=await h.run('MidadRecordings.list()');assert.equal(recordings[0].outcome,'interrupted');
});

test('cancelling a file while a manual action is open preserves queued recognized words',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 await h.run("fileAt=editor.value.length;fileBatches=[[{text:'كلام منجز'}]];setBusy('file');endRun(null,true)");
 assert.match(h.els.get('editor').value,/كلام منجز/);
 assert.match(JSON.parse(h.storage.get('midad.global.documents.v1')).docs[0].text,/كلام منجز/);
});

test('a stalled recognition worker stops safely without losing the unprocessed microphone audio',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 await h.run(`(async()=>{
  recordingSession=await MidadRecordings.start({title:'جهاز بطيء'});
  worker={postMessage(){},terminate(){}};setBusy('recording');phase='stream';
  for(let i=0;i<63;i++)onMicFrame({data:new Float32Array(1280)},generation);
  await endingPromise;
 })()`);
 assert.equal(h.run('recorderBlob.size'),44+63*1280*2);
 assert.equal(h.run('busy'),'idle');assert.match(h.els.get('status').textContent,/لا يواكب التعرف المباشر/);
});
test('app integration: mutation, saving, notes, duplication, trash, restore, import and preferences',async()=>{
 const h=harness({'midad.global.documents.v1':starting});const get=()=>JSON.parse(h.storage.get('midad.global.documents.v1'));
 assert.equal(h.els.get('editor').value,'متن');
 h.run("editor.value='متن جديد';editor.setSelectionRange(8,8);changed();save()");assert.equal(get().docs[0].text,'متن جديد');
 h.els.get('addFootnote').onclick();h.els.get('noteBody').value='مرجع';h.els.get('saveNote').onclick();assert.equal(get().docs[0].notes[0].text,'مرجع');
 h.els.get('duplicateDoc').onclick();assert.equal(get().docs.length,3);assert.notEqual(get().docs[0].id,'1');
 h.els.get('deleteDoc').onclick();assert.equal(get().trash.length,1);assert.equal(get().docs.length,2);
 h.els.get('trashBtn').onclick();h.els.get('trashList').children[0].children[1].onclick();assert.equal(get().trash.length,0);assert.equal(get().docs.length,3);
 const input=h.els.get('importInput');input.files=[{size:200,text:async()=>JSON.stringify({version:1,document:{title:'مستورد',text:'متن[1]',notes:[{number:1,text:'مرجع'}]}})}];
 await input.onchange();assert.equal(get().docs.length,4);
 input.files=[{size:100,text:async()=>JSON.stringify({version:1,document:{title:'خطأ',text:'نص',notes:[{number:1,text:'أ'},{number:1,text:'ب'}]}})}];
 await input.onchange();assert.equal(get().docs.length,4);
 h.els.get('theme').value='dark';h.els.get('theme').onchange();assert.equal(JSON.parse(h.storage.get('midad.global.prefs.v1')).theme,'dark');
});
test('app integration: corruption stays intact and user can recover',()=>{
 const h=harness({'midad.global.documents.v1':'CORRUPT','midad.global.documents.v1.previous':starting});
 assert.equal(h.els.get('storageWarning').hidden,false);assert.equal(h.storage.get('midad.global.documents.v1'),'CORRUPT');
 h.run("editor.value='استعدت نسخة';changed();save()");assert.equal(h.storage.get('midad.global.documents.v1'),'CORRUPT');
 h.els.get('acceptRecovery').onclick();assert.ok([...h.storage].some(([k,v])=>k.includes('quarantine')&&v==='CORRUPT'));assert.equal(h.els.get('storageWarning').hidden,true);
});
test('app integration: asset loader validates pinned bytes and rejects corruption',async()=>{
 const h=harness(),bad=harness({},true);
 const b=await h.run("fetchAsset('models/ar.tzf.gz')");
 assert.equal(b.byteLength,31288207);
 await assert.rejects(bad.run("fetchAsset('web/tinyasr.wasm')"),/بصمة غير مطابقة/);
});
test('app accepts a file above the previous limits and completes acknowledged streaming',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 h.run(`setAudio=()=>{};chooseFile({name:'long.m4a',size:356544044});
   engineLoaded=true;loadedModelFile=selectedModel().file;globalThis.testMessages=[];
   worker={postMessage(m){testMessages.push(m.type);
    if(m.type==='fileBegin')handleWorker({data:{type:'fileReady'}});
    if(m.type==='fileChunk'){handleWorker({data:{type:'events',ev:[{type:'commit',words:[{text:'اختبار'}]}]}});handleWorker({data:{type:'fileChunkDone'}})}
    if(m.type==='fileEnd')handleWorker({data:{type:'filedone'}})
   }};
   globalThis.MidadFileAudio={processFile:async(file,opts)=>{opts.onMode('incremental',5571);await opts.onChunk(new Float32Array(80000),{seconds:5,total:5571});await opts.onChunk(new Float32Array(80000),{seconds:5571,total:5571});return {seconds:5571}}};
 `);
 assert.equal(h.els.get('transcribeBtn').disabled,false);
 await h.els.get('transcribeBtn').onclick();
 assert.match(h.els.get('status').textContent,/اكتمل التفريغ/);
 assert.match(h.els.get('editor').value,/اختبار/);
 assert.deepEqual(JSON.parse(h.run('JSON.stringify(testMessages)')),['fileBegin','fileChunk','fileChunk','fileEnd']);
});
test('selecting video enables transcription, preview and original download; switching to audio resets preview',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 h.context.videoFixture=new File([fs.readFileSync(path.join(source,'tests/fixtures/video-pcm.mp4'))],'lecture.mp4',{type:'video/mp4'});
 h.context.audioFixture=new File([new Uint8Array(24)],'lecture.m4a',{type:'audio/mp4'});
 h.run('chooseFile(videoFixture)');
 assert.equal(h.els.get('videoPreview').hidden,false);assert.equal(h.els.get('audio').hidden,true);
 assert.equal(h.els.get('downloadAudio').textContent,'تنزيل الفيديو الأصلي');
 assert.equal(h.els.get('transcribeBtn').disabled,false);
 assert.match(h.els.get('status').textContent,/مساره الصوتي/);
 h.run('globalThis.downloaded=null; saveFile=(b,n,t)=>{downloaded=[b,n,t]}');
 h.els.get('downloadAudio').onclick();
 assert.equal(h.context.downloaded[0],h.context.videoFixture);assert.equal(h.context.downloaded[1],'lecture.mp4');
 h.run("switchTab('mic')");assert.equal(h.els.get('audioWrap').hidden,true);
 h.run("switchTab('file')");assert.equal(h.els.get('videoPreview').hidden,false);assert.equal(h.els.get('audioWrap').hidden,false);
 h.run('chooseFile(audioFixture)');
 assert.equal(h.els.get('videoPreview').hidden,true);assert.equal(h.els.get('audio').hidden,false);
 assert.equal(h.els.get('downloadAudio').textContent,'تنزيل نسخة من الصوت');
 assert.equal(h.els.get('videoPreview').src,undefined);
});
test('link controller verifies before transcription, invalidates edited URL and preserves local documents',async()=>{
 const h=harness({'midad.global.documents.v1':starting});
 h.run(`globalThis.testMessages=[];globalThis.verifiedCalls=[];globalThis.MidadFileAudio={...MidadFileAudio,
  inspectUrl:async(raw)=>{verifiedCalls.push(raw);return {url:raw,duration:12,video:true}},
  processUrl:async(url,opts)=>{verifiedCalls.push(url);opts.onMode('incremental',12);await opts.onChunk(new Float32Array(80000),{seconds:5,total:12});return {seconds:5}}
 };
 engineLoaded=true;loadedModelFile=selectedModel().file;worker={postMessage(m){testMessages.push(m.type);if(m.type==='fileBegin')handleWorker({data:{type:'fileReady'}});if(m.type==='fileChunk'){handleWorker({data:{type:'events',ev:[{type:'commit',words:[{text:'نص الرابط'}]}]}});handleWorker({data:{type:'fileChunkDone'}})}if(m.type==='fileEnd')handleWorker({data:{type:'filedone'}})}};
 switchTab('link'); $('linkInput').value='https://example.com/one.mp4';$('linkInput').oninput();
 `);
 assert.equal(h.els.get('linkTranscribeBtn').disabled,true);assert.equal(h.els.get('linkPanel').hidden,false);
 await h.els.get('checkLink').onclick();assert.equal(h.els.get('linkTranscribeBtn').disabled,false);assert.match(h.els.get('linkMeta').textContent,/فيديو/);
 h.run("$('linkInput').value='https://example.com/two.mp4';$('linkInput').oninput()");
 assert.equal(h.els.get('linkTranscribeBtn').disabled,true);
 await h.els.get('checkLink').onclick();await h.els.get('linkTranscribeBtn').onclick();
 assert.match(h.els.get('editor').value,/نص الرابط/);
 assert.deepEqual(JSON.parse(h.run('JSON.stringify(testMessages)')),['fileBegin','fileChunk','fileEnd']);
 assert.deepEqual(JSON.parse(h.run('JSON.stringify(verifiedCalls)')),['https://example.com/one.mp4','https://example.com/two.mp4','https://example.com/two.mp4']);
 assert.ok(![...h.storage.values()].some(v=>v.includes('example.com')));
});
