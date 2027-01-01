/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
'use strict';
const T=MidadI18n.t, $=id=>document.getElementById(id);
// Cached HTML from before the viewport editor may arrive during a Pages update.
const editor=globalThis.MidadEditor?MidadEditor.create($('editor')):Object.assign($('editor'),{load(value){this.value=value},refresh(){}}), title=$('docTitle');
const STORE=MidadStorage.KEY, PREF='midad.global.prefs.v1';
const unique=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const makeDoc=(name=T('مستند دون عنوان'))=>({id:unique(),title:name,text:'',notes:[]});
let docs=[],trash=[],currentId,saveTimer,saveDeadlineTimer,toastTimer,cursor={start:0,end:0},pendingNote=null,busy='idle',sourceType='mic';
let expectedRaw=null,recoveryRaw=null,storageMode='normal',saveDirty=false,saveProblem=false;
let documentsReady=false,editRevision=0,savedRevision=0,requestedSave=-1,saving=null;
const dirtyDocuments=new Map(),textMetrics=new MidadTextMetrics.TextMetrics();
const documentStore=(()=>{let indexedDB=null;try{indexedDB=globalThis.indexedDB}catch{}return MidadDocuments.createStore({indexedDB,storage:{getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)}})})();
const state=()=>({version:2,docs,currentId,trash});
function adopt(s){docs=s.docs;trash=s.trash;currentId=s.currentId}
function storageAlert(mode,detail=''){
 clearTimeout(saveTimer);clearTimeout(saveDeadlineTimer);saveTimer=saveDeadlineTimer=null;
 storageMode=mode;$('storageWarning').hidden=false;
 $('recoveryMessage').textContent=mode==='conflict'?T('تغيرت المستندات في تبويب آخر؛ أوقفنا الحفظ لمنع ضياع العمل. نزّل نسخة من عملك ثم أعد تحميل الصفحة.'):mode==='unavailable'?T('التخزين المحلي غير متاح. يمكنك متابعة التحرير وتنزيل نسخة احتياطية، لكن الحفظ التلقائي غير مضمون.'):detail||T('تعذر قراءة البيانات الأصلية. منعنا الكتابة فوقها. نزّل الأصل أو اعتمد النسخة المستعادة بعد حفظه.');
 $('downloadRaw').hidden=recoveryRaw===null;$('acceptRecovery').hidden=mode!=='recovery';
 $('saveState').textContent=T('⚠ الحفظ متوقف — نزّل نسخة');
}
async function load(){
 let opened;
 try{opened=await documentStore.open(makeDoc)}catch{let fallback;try{fallback=MidadStorage.open(localStorage,makeDoc)}catch{}const d=makeDoc();opened={...fallback,state:fallback?.state||{docs:[d],currentId:d.id,trash:[]},raw:fallback?.raw??null,mode:'unavailable'}}
 adopt(opened.state);expectedRaw=opened.expected===undefined?opened.raw:opened.expected;recoveryRaw=opened.mode==='recovery'?opened.raw:null;
 try{const p=JSON.parse(localStorage.getItem(PREF)||'{}');if([...$('language').options].some(o=>o.value===p.lang))$('language').value=p.lang;if(['16','18','20','22','24','26','30','34'].includes(p.font))$('fontSize').value=p.font;if(['1','4'].includes(p.beam))$('quality').value=p.beam;if(['system','light','dark'].includes(p.theme))$('theme').value=p.theme}catch{}
 editor.style.fontSize=$('fontSize').value+'px';applyTheme();renderDoc(false);
 if(opened.mode==='normal'){storageMode='normal';$('saveState').textContent=expectedRaw===null?T('مستند جديد'):T('✓ محفوظ محلياً')}
  else storageAlert(opened.mode,opened.databaseUnavailable?T('تعذر فتح مخزن المستندات الحديث. لا نعتمد النسخة القديمة تلقائيًا؛ حاول إعادة فتح الصفحة قبل الاسترداد.'):opened.legacyConflict?T('توجد تغييرات من تبويب قديم. يمكنك تنزيل الأصل، ثم حفظ النسختين والمتابعة دون استبدال العمل الأحدث.'):opened.databaseDamaged?T('تعذرت قراءة بعض المستندات. عرضنا البيانات المتاحة وأوقفنا الحفظ إلى حين الاسترداد، دون استبدال الأصل تلقائيًا.'):opened.mode==='recovery'?(opened.hasPrevious?T('تعذر قراءة البيانات الأصلية. أظهرنا آخر نسخة سليمة دون استبدال الأصل.'):T('تعذر قراءة البيانات الأصلية. أظهرنا مستنداً جديداً دون استبدال الأصل.')):'');
 $('acceptRecovery').textContent=opened.legacyConflict?T('حفظ النسختين والمتابعة'):T('اعتماد النسخة الظاهرة');
 documentStore.onExternalChange(()=>storageAlert('conflict'));
}
const doc=()=>docs.find(d=>d.id===currentId);
async function save(){
 flushFileText();
 clearTimeout(saveTimer);clearTimeout(saveDeadlineTimer);saveTimer=saveDeadlineTimer=null;
 if(storageMode!=='normal'){saveDirty=true;return false;}
 const target=editRevision;requestedSave=Math.max(requestedSave,target);
 if(!saving)saving=(async()=>{
  do{
   const capturedRevision=editRevision,capturedDirty=new Map(dirtyDocuments);
   let result;try{result=await documentStore.commit(state(),{changedIds:[...capturedDirty.keys()]})}catch(error){result={ok:false,error:String(error)}}
   if(!result.ok){
    if(result.conflict)storageAlert('conflict');else {
     saveProblem=true;$('storageWarning').hidden=false;
     $('recoveryMessage').textContent=T('تعذر حفظ أحدث التغييرات. النص موجود في هذه الجلسة فقط؛ نزّل نسخة شاملة قبل مغادرة الصفحة أو مسح بيانات المتصفح.');
     $('downloadRaw').hidden=true;$('acceptRecovery').hidden=true;$('saveState').textContent=T('⚠ تعذر الحفظ — نزّل نسخة');
    }
    saveDirty=true;return false;
   }
   savedRevision=capturedRevision;expectedRaw=result.raw;
   for(const [id,version] of capturedDirty)if(dirtyDocuments.get(id)===version)dirtyDocuments.delete(id);
   saveDirty=editRevision>savedRevision;
   if(saveProblem){saveProblem=false;$('storageWarning').hidden=true}
   $('saveState').textContent=saveDirty?T('جارٍ الحفظ…'):result.warning?T('✓ محفوظ — تعذر تحديث النسخة السابقة'):T('✓ محفوظ محلياً');
  }while(savedRevision<requestedSave&&storageMode==='normal');
  return storageMode==='normal';
 })().finally(()=>{saving=null});
 const ok=await saving;return ok&&savedRevision>=target;
}
function queueSave(id=currentId){
 editRevision++;if(id)dirtyDocuments.set(id,editRevision);
 saveDirty=true;clearTimeout(saveTimer);
 if(storageMode==='normal'){
  if(!saveProblem)$('saveState').textContent=T('جارٍ الحفظ…');
  saveTimer=setTimeout(save,350);
  // Continuous dictation must not postpone persistence indefinitely.
  if(!saveDeadlineTimer)saveDeadlineTimer=setTimeout(save,2000);
 }
}
function savedStatus(ok){return ok?T('حُفظ النص محليًا.'):T('النص موجود في الجلسة فقط؛ تعذر الحفظ. نزّل نسخة شاملة.');}
function applyTheme(){document.documentElement.dataset.theme=$('theme').value}
function prefs(){try{localStorage.setItem(PREF,JSON.stringify({lang:$('language').value,font:$('fontSize').value,beam:$('quality').value,theme:$('theme').value}))}catch{}}
$('downloadRaw').onclick=()=>saveFile(recoveryRaw??'','midad-recovery-original.txt','text/plain;charset=utf-8');
$('acceptRecovery').onclick=async()=>{
 if(busy!=='idle'||storageMode!=='recovery'||!confirm(T('اعتماد البيانات الظاهرة مع الاحتفاظ بالأصل وأي تغييرات من تبويب قديم؟')))return;
 setBusy('loading');
 try{
  const result=await documentStore.recover(state());
  if(!result.ok){toast(T('تعذر الاسترداد الآمن. نزّل النسخة الاحتياطية أولاً.'));return}
  if(result.state)adopt(result.state);
  expectedRaw=result.raw;recoveryRaw=null;storageMode='normal';$('storageWarning').hidden=true;saveDirty=false;dirtyDocuments.clear();savedRevision=++editRevision;requestedSave=savedRevision;renderDoc(false);$('saveState').textContent=T('✓ تم الاسترداد والحفظ');toast(T('تم حفظ البيانات واستبقاء الأصل'));
 }catch{toast(T('تعذر الاسترداد الآمن. نزّل النسخة الاحتياطية أولاً.'))}
 finally{setBusy('idle')}
};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&saveDirty)save()});
function track(){cursor={start:editor.selectionStart,end:editor.selectionEnd}}
function words(s){return MidadTextMetrics.words(s)}
function counts(edit){const value=doc().text;if(edit?.edits){for(const e of edit.edits)textMetrics.replace(e.source,e.start,e.end,e.replacement,e.value)}else if(edit&&typeof edit.source==='string'&&Number.isInteger(edit.start))textMetrics.replace(edit.source,edit.start,edit.end,edit.replacement,value);else if(textMetrics.source!==value)textMetrics.reset(value);$('wordCount').textContent=textMetrics.words+T(' كلمة');$('charCount').textContent=value.length+T(' حرف');$('noteCount').textContent=doc().notes.length+T(' حاشية')}
function renderSelect(){
 const sel=$('docSelect');sel.replaceChildren();
  for(const d of docs){const o=document.createElement('option');o.value=d.id;o.textContent=(d.title||T('مستند دون عنوان'))+(d.recoveredFromLegacy?T(' — نسخة مستعادة'):'');sel.append(o)}
 sel.value=currentId
}
function renderDoc(persist=true){title.value=doc().title;editor.load(doc().text);cursor={start:editor.value.length,end:editor.value.length};editor.setSelectionRange(cursor.start,cursor.end);renderSelect();renderNotes();counts();$('trashBtn').textContent=T('المحذوفات (')+trash.length+')';if(persist){queueSave();return save()}return true}
function changed(edit){doc().text=editor.value;track();counts(edit);queueSave()}
editor.addEventListener('input',changed);
for(const e of ['click','keyup','select','focus','blur'])editor.addEventListener(e,track);
title.addEventListener('input',()=>{doc().title=title.value;renderSelect();queueSave()});
$('docSelect').onchange=e=>{currentId=e.target.value;renderDoc()};
$('newBtn').onclick=async()=>{const d=makeDoc();docs.unshift(d);currentId=d.id;const ok=await renderDoc();title.focus();title.select();toast(ok?T('تم إنشاء مستند جديد'):T('أُنشئ المستند في الجلسة؛ نزّل نسخة'))};
$('deleteDoc').onclick=async()=>{if(!confirm(T('نقل هذا المستند وحواشيه إلى سلة المحذوفات؟ يمكنك استعادته لاحقاً.')))return;
 queueSave(currentId);const st=state();MidadStorage.moveToTrash(st,currentId,makeDoc);adopt(st);const ok=await renderDoc();toast(ok?T('نُقل المستند إلى المحذوفات'):T('نُقل في الجلسة فقط؛ نزّل نسخة احتياطية'))
};
$('duplicateDoc').onclick=async()=>{const d={...makeDoc((doc().title||T('مستند'))+T(' — نسخة')),text:doc().text,notes:doc().notes.map(n=>({...n}))};docs.unshift(d);currentId=d.id;const ok=await renderDoc();toast(ok?T('تم إنشاء نسخة مستقلة'):T('أُنشئت نسخة في الجلسة فقط'))};
function renderTrash(){
 const list=$('trashList');list.replaceChildren();
 if(!trash.length){const p=document.createElement('p');p.className='muted';p.textContent=T('لا توجد مستندات محذوفة.');list.append(p);return}
 for(const d of trash){
  const row=document.createElement('div');row.className='trash-row';const label=document.createElement('div');const name=document.createElement('strong');name.textContent=d.title||T('مستند دون عنوان');const date=document.createElement('small');date.textContent=d.deletedAt?new Date(d.deletedAt).toLocaleString('ar-SA'):'';label.append(name,date);
   const restore=document.createElement('button');restore.className='secondary';restore.textContent=T('استعادة');restore.onclick=async()=>{const st=state();MidadStorage.restore(st,d.id);adopt(st);const ok=await renderDoc();renderTrash();toast(ok?T('تمت استعادة المستند'):T('تمت الاستعادة في الجلسة فقط'))};
   const remove=document.createElement('button');remove.className='quiet';remove.textContent=T('حذف نهائي');remove.onclick=async()=>{if(!confirm(T('حذف هذا المستند من السلة نهائياً؟ يُنصح بتنزيل نسخة شاملة أولاً.')))return;trash=trash.filter(v=>v.id!==d.id);const ok=await renderDoc();renderTrash();toast(ok?T('تم الحذف النهائي'):T('تعذر تثبيت الحذف؛ نزّل نسخة'))};row.append(label,restore,remove);list.append(row)
 }
}
$('trashBtn').onclick=()=>{renderTrash();$('trashDialog').showModal()};
$('backupAll').onclick=()=>{flushFileText();saveFile(MidadStorage.backup(state()),'midad-backup-'+new Date().toISOString().slice(0,10)+'.json','application/json');toast(T('تم طلب تنزيل النسخة الشاملة'))};

for(const id of ['fontSize','quality','theme'])$(id).onchange=()=>{editor.style.fontSize=$('fontSize').value+'px';editor.refresh();applyTheme();prefs()};
window.addEventListener('beforeunload',e=>{if(saveDirty||mic||busy==='finishing'||temporaryAudio){e.preventDefault();e.returnValue=''}});
window.addEventListener('pagehide',()=>{if(saveDirty)save();recordingSession?.checkpoint();if(mic)closeMic()});
$('saveNow').onclick=async()=>toast(await save()?T('تم الحفظ محلياً'):T('تعذر الحفظ؛ نزّل نسخة احتياطية'));
function toast(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3400)}
function insert(s,{focus=true,space=false}={}){
 let a=Math.min(cursor.start,editor.value.length),b=Math.min(cursor.end,editor.value.length);
 if(space&&a>0&&!/\s$/.test(editor.value.slice(0,a))&&!/^[\s،؛:.!؟!?»\]\)]/.test(s))s=' '+s;
  const source=doc().text;if(focus)editor.focus();editor.setRangeText(s,a,b,'end');changed({source,start:a,end:b,replacement:s});
}
function setCaret(i){i=Math.min(editor.value.length,Math.max(0,i));editor.setSelectionRange(i,i);cursor={start:i,end:i}}
function punctuation(value){
 if((busy==='recording'||busy==='file'||busy==='finishing')&&/^[،؛:.؟!]$/.test(value)){
  const m=editor.value.slice(0,cursor.end).match(/[،؛:.؟!][ \t]*$/u);
  if(m)cursor={start:cursor.end-m[0].length,end:cursor.end};
 }
 insert(value)
}
for(const b of document.querySelectorAll('[data-insert]'))b.onclick=()=>manualAction(()=>punctuation(b.dataset.insert));
$('lineBtn').onclick=()=>manualAction(()=>insert('\n'));$('paraBtn').onclick=()=>manualAction(()=>insert('\n\n'));
$('deleteWord').onclick=()=>manualAction(()=>{
 const r=MidadLive.deleteWord(editor.value,cursor.end);if(!r){toast(T('لا توجد كلمة قبل موضع الكتابة'));return}
 editor.setRangeText('',r.start,r.end,'end');setCaret(r.caret);changed();toast(T('تم مسح الكلمة الأخيرة'))
});
function markHeading(level){
 const at=cursor.start, start=at===0?0:editor.value.lastIndexOf('\n',at-1)+1;
 let end=editor.value.indexOf('\n',at);if(end<0)end=editor.value.length;
 const old=editor.value.slice(start,end),m=old.match(/^(#{1,2})[ \t]+/),prefix='#'.repeat(level)+' ';
 const plain=m?old.slice(m[0].length):old;
 const result=m&&m[1].length===level?plain:prefix+plain;
 const delta=result.length-old.length,pos=Math.min(start+result.length,Math.max(start,at+delta));
 editor.focus();editor.setRangeText(result,start,end,'end');editor.setSelectionRange(pos,pos);changed();
 toast(m&&m[1].length===level?T('أزيل نمط العنوان'):T('تم تعيين نمط عنوان ')+(level===1?T('رئيسي'):T('فرعي')));
}
$('heading1Btn').onclick=()=>manualAction(()=>markHeading(1));$('heading2Btn').onclick=()=>manualAction(()=>markHeading(2));
$('searchBtn').onclick=()=>{$('searchBox').hidden=!$('searchBox').hidden;if(!$('searchBox').hidden)$('findInput').focus()};
$('closeSearch').onclick=()=>{$('searchBox').hidden=true;editor.focus()};
$('findNext').onclick=()=>{const s=$('findInput').value;if(!s)return;let i=editor.value.indexOf(s,cursor.end);if(i<0)i=editor.value.indexOf(s);if(i<0){toast(T('لم يتم العثور على النص'));return}editor.focus();editor.setSelectionRange(i,i+s.length);track()};
$('replaceAll').onclick=()=>{let s=$('findInput').value;if(!s)return;const n=editor.value.split(s).length-1;if(!n){toast(T('لم يتم العثور على النص'));return}editor.value=editor.value.split(s).join($('replaceInput').value);changed();toast(T('تم استبدال ')+n+T(' موضع'))};
const clean=s=>s.replace(/[ \t]+/g,' ').replace(/[ \t]+([،؛:.!؟!?])/g,'$1').replace(/([،؛؟!])(?=[^\s\n])/g,'$1 ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n');
$('cleanBtn').onclick=()=>{editor.value=clean(editor.value);changed();toast(T('تم تنظيم المسافات وعلامات الترقيم'))};
async function copy(s){try{await navigator.clipboard.writeText(s);toast(T('تم النسخ'))}catch{const t=document.createElement('textarea');t.value=s;t.style.position='fixed';t.style.opacity=0;document.body.append(t);t.select();try{if(!document.execCommand('copy'))throw Error();toast(T('تم النسخ'))}catch{toast(T('تعذر النسخ تلقائياً، استخدم التنزيل'))}t.remove()}}
$('copyBtn').onclick=()=>copy(fullText(doc()));
const normalizeNumber=v=>String(v).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0));
const referencePattern=()=>/\[([0-9٠-٩۰-۹]+)\]/gu;
function nextNum(){
 let max=0;for(const n of doc().notes)if(Number.isSafeInteger(n.number))max=Math.max(max,n.number);
 for(const m of editor.value.matchAll(referencePattern())){const n=Number(normalizeNumber(m[1]));if(Number.isSafeInteger(n)&&n<Number.MAX_SAFE_INTEGER)max=Math.max(max,n)}
 return max+1
}
function marker(n){return '['+n+']'}
function renderNotes(){
 const list=$('notesList');list.replaceChildren();
 if(!doc().notes.length){let p=document.createElement('div');p.className='empty';p.textContent=T('لا توجد حواشٍ بعد. ضع المؤشر في النص وأضف حاشية.');list.append(p);return}
 for(const n of doc().notes){const row=document.createElement('div');row.className='note-row';const tag=document.createElement('span');tag.className='note-num';tag.textContent=marker(n.number);const t=document.createElement('textarea');t.value=n.text;t.setAttribute('dir','auto');t.rows=2;t.readOnly=busy!=='idle';t.setAttribute('aria-label',T('نص الحاشية ')+n.number);t.oninput=()=>{n.text=t.value;queueSave()};const b=document.createElement('button');b.textContent=T('حذف');b.disabled=busy!=='idle';b.dataset.noteDelete='1';b.onclick=()=>{if(!confirm(T('حذف الحاشية ')+marker(n.number)+T(' وإشارتها من المتن؟')))return;doc().notes=doc().notes.filter(v=>v!==n);editor.value=editor.value.replace(referencePattern(),(m,v)=>Number(normalizeNumber(v))===n.number?'':m);changed();renderNotes();save()};const link=document.createElement('button');link.type='button';link.dataset.noteLink='1';link.disabled=!(busy==='idle'||busy==='recording'||busy==='file');link.className='note-link';link.textContent=T('إدراج الإحالة');link.title=T('أدرج رقم هذه الحاشية عند موضع الكتابة');link.onclick=()=>manualAction(()=>{if(!MidadDocx.orphanNotes(doc()).some(v=>v.number===n.number)){toast(T('إحالة هذه الحاشية موجودة في المتن بالفعل'));return}insert(marker(n.number));toast(T('أضيفت إحالة الحاشية في موضع الكتابة'))});row.append(tag,t,link,b);list.append(row)}
}
function openNote(){
 pendingNote={...cursor,docId:currentId};$('noteBody').value='';$('noteDialogTitle').textContent=T('إضافة حاشية ')+marker(nextNum());
 if(mic){micPausedForNote=true;mic.stream.getAudioTracks().forEach(t=>t.enabled=false);status(T('الإملاء متوقف مؤقتاً حتى حفظ الحاشية أو إلغائها.'))}
 $('noteDialog').showModal();$('noteBody').focus();
 return new Promise(resolve=>$('noteDialog').addEventListener('close',()=>{
  pendingNote=null;
  if(mic){micPausedForNote=false;if(!stopRequested)mic.stream.getAudioTracks().forEach(t=>t.enabled=true)}
  resolve()
 },{once:true}))
}
$('addFootnote').onclick=$('addFootnote2').onclick=()=>manualAction(openNote);
$('saveNote').onclick=async()=>{
 if(!pendingNote||pendingNote.docId!==currentId)return;let t=$('noteBody').value.trim();if(!t){$('noteBody').focus();return}
 const n=nextNum();doc().notes.push({number:n,text:t});const at=pendingNote.end;
  $('noteDialog').close();cursor={start:at,end:at};insert(marker(n));renderNotes();await save();toast(T('تمت إضافة الحاشية ')+marker(n))
};
function fullText(d){return d.title+'\n\n'+d.text.replace(/^#{1,2}[ \t]+/gm,'')+(d.notes.length?T('\n\nالحواشي والمراجع\n')+d.notes.map(n=>marker(n.number)+' '+n.text).join('\n\n'):'')}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function htmlDoc(d){
 const linked=t=>esc(t).replace(referencePattern(),(m,n)=>{const id=normalizeNumber(n);return d.notes.some(x=>String(x.number)===id)?'<sup><a href="#note-'+id+'">'+m+'</a></sup>':m});
 const body=String(d.text||'').split('\n').map(line=>{const h=line.match(/^(#{1,2})[ \t]+(.*)$/u);return h?'<h'+(h[1].length+1)+'>'+linked(h[2])+'</h'+(h[1].length+1)+'>':'<p dir="auto">'+ (linked(line)||'&nbsp;')+'</p>'}).join('');
 return '<!doctype html><html lang="'+MidadI18n.locale+'" dir="auto"><meta charset="utf-8"><title>'+esc(d.title)+'</title><style>body{font-family:Tahoma,Arial,sans-serif;max-width:800px;margin:40px auto;padding:22px;line-height:2;font-size:20px;color:#253b33}h1{font-size:30px}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}a{color:inherit}sup{font-size:.68em}@media print{body{margin:0}}</style><h1>'+esc(d.title)+'</h1>'+body+(d.notes.length?T('<hr><h2>الحواشي والمراجع</h2>')+d.notes.map(n=>'<p dir="auto" id="note-'+Number(n.number)+'"><b>'+esc(marker(n.number))+'</b> '+esc(n.text).replace(/\n/g,'<br>')+'</p>').join(''):'')+'</html>'
}
function saveFile(body,filename,type){const a=document.createElement('a');a.href=URL.createObjectURL(body instanceof Blob?body:new Blob([body],{type}));a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
function download(body,ext,type){const file=(doc().title||T('مستند')).replace(/[\\/:*?"<>|]/g,'-').slice(0,100)||T('مستند');saveFile(body,file+'.'+ext,type);toast(T('تم طلب تنزيل ملف ')+ext.toUpperCase())}
$('exportBtn').onclick=()=>$('exportDialog').showModal();
$('quickDocx').onclick=$('exportDocx').onclick=()=>{try{const missing=MidadDocx.orphanNotes(doc());if(missing.length){if($('exportDialog').open)$('exportDialog').close();alert(T('هذه الحواشي لا يوجد لها رقم إحالة في المتن: ')+missing.map(n=>marker(n.number)).join('، ')+T('\nضع المؤشر في المكان الصحيح واضغط «إدراج الإحالة» بجانب الحاشية ثم أعد التنزيل.'));return}download(MidadDocx.make(doc()),'docx',MidadDocx.mime);if($('exportDialog').open)$('exportDialog').close()}catch(err){console.error(err);toast(T('تعذر إعداد ملف Word. يرجى المحاولة مجدداً.'))}};
$('exportTxt').onclick=()=>{download('\ufeff'+fullText(doc()),'txt','text/plain;charset=utf-8');$('exportDialog').close()};
$('exportHtml').onclick=()=>{download(htmlDoc(doc()),'html','text/html;charset=utf-8');$('exportDialog').close()};
$('exportMd').onclick=()=>{const d=doc();download('# '+d.title+'\n\n'+d.text.replace(referencePattern(),(m,n)=>{const id=normalizeNumber(n);return d.notes.some(x=>String(x.number)===id)?'[^'+id+']':m})+(d.notes.length?'\n\n'+d.notes.map(n=>'[^'+n.number+']: '+n.text.replace(/\n/g,'\n    ')).join('\n'):'')+'\n','md','text/markdown;charset=utf-8');$('exportDialog').close()};
$('exportJson').onclick=()=>{download(JSON.stringify({version:1,document:doc()},null,2),'json','application/json');$('exportDialog').close()};
$('exportBeforeUpdate').onclick=async()=>{
 try{const raw=await documentStore.original();if(raw===null)throw Error();saveFile(MidadStorage.backup(MidadStorage.decode(raw)),'midad-before-update.json','application/json');$('exportDialog').close()}
 catch{toast(T('تعذر قراءة نسخة ما قبل التحديث. لم نغيّر البيانات المحفوظة.'))}
};
$('importJson').onclick=$('importAll').onclick=()=>$('importInput').click();
$('importInput').onchange=async()=>{
 const input=$('importInput');
 if(busy!=='idle'){input.value='';return}
 const g=generation;let importing=false;
 try{
  const f=input.files[0];if(!f)return;
   importing=true;setBusy('importing');status(T('جارٍ قراءة النسخة الاحتياطية والتحقق منها…'));
   const raw=await f.text();if(g!==generation)return;
   const incoming=MidadStorage.parseBackup(raw);
  const count=incoming.docs.length+incoming.trash.length;
   if(!confirm(T('استيراد ')+count+T(' مستند/مستندات كنسخ جديدة دون استبدال المستندات الحالية؟'))){status(T('أُلغي الاستيراد.'));return}
  const copyDoc=d=>({...makeDoc(d.title),text:d.text,notes:d.notes.map(n=>({...n})),...(d.deletedAt?{deletedAt:d.deletedAt}:{})});
   const added=incoming.docs.map(copyDoc),addedTrash=incoming.trash.map(copyDoc);docs.unshift(...added);trash.unshift(...addedTrash);if(added.length)currentId=added[0].id;
   for(const document of [...added,...addedTrash])queueSave(document.id);
   const ok=await renderDoc();if(g!==generation)return;if($('exportDialog').open)$('exportDialog').close();
  toast(ok?T('تم الاستيراد دون استبدال المستندات'):T('استُوردت النسخة في الجلسة فقط؛ نزّل نسخة شاملة'))
   status(savedStatus(ok),ok?'success':'error');
 }catch(err){toast(T('تعذر الاستيراد: ')+(err.message||T('ملف غير صالح')))}
  finally{input.value='';if(importing&&g===generation)setBusy('idle')}
};
$('printBtn').onclick=()=>{const frame=document.createElement('iframe');frame.style.cssText='position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0';document.body.append(frame);frame.onload=()=>{try{frame.contentWindow.focus();frame.contentWindow.print()}catch{toast(T('تعذرت الطباعة، نزّل مستند HTML واطبعه'))}setTimeout(()=>frame.remove(),60000)};frame.srcdoc=htmlDoc(doc())};
$('helpBtn').onclick=()=>$('helpDialog').showModal();
document.querySelectorAll('.close-dialog').forEach(b=>b.onclick=()=>b.closest('dialog').close());

// TinyASR: load upstream WebAssembly and model assets; no audio leaves this page.
const UP='vendor/tinyasr/', CACHE='midad-global-tinyasr-'+MidadAssetManifest.revision;
let worker=null,engineLoaded=false,loadedModelFile=null,loadPromise=null,waiter=null,generation=0,abortFetch=null, mic=null,tick=0,startedAt=0,selectedFile=null,mediaUrl=null, recorderBlob=null;
let committed=[],openWords=[],tailWords=[],live=null,phase='idle',pendingAudio=[],actions=[],stopRequested=false,micPausedForNote=false,micHadText=false,flushSeq=0,drainId=0,drainTimer=0,stopFlushId=0,stopFlushTimer=0,captureStopPromise=null,captureStopResolve=null;
let recordingSession=null,captureFinalizePromise=null,captureOutcome='complete',endingPromise=null,flowEnding=false,micQueuedSamples=0,temporaryAudio=false,currentRecordingId=null;
const MIC_MAX_QUEUED_SAMPLES=80000;
let fileAt=0,fileBatches=[],fileManualRunning=false,fileDone=false,fileHadText=false,fileAbort=null,verifiedLink=null,fileInsertText='',fileRenderTimer=null,fileActionBarrier=null,fileLastSave=0;
function status(s,kind=''){$('status').textContent=s;$('status').className='status'+(kind?' '+kind:'')}
function progress(n){$('progress').hidden=n===null;if(n!==null)$('progress').value=Math.min(100,Math.max(0,n))}
function setBusy(b){
 busy=b;const isIdle=b==='idle',isMic=b==='recording',canTools=isIdle||isMic||b==='file';
 document.documentElement.dataset.busy=b;
 $('mobileStop').hidden=!isMic;$('mobileStatus').textContent=isMic?T('الإملاء جارٍ'):b==='finishing'?T('جارٍ إنهاء التسجيل'):T('جارٍ التفريغ');
 $('mobileControls').hidden=!(isMic||b==='file'||b==='finishing');
 $('micTab').disabled=!isIdle;$('fileTab').disabled=!isIdle;$('linkTab').disabled=!isIdle;if($('interfaceLanguage'))$('interfaceLanguage').disabled=!isIdle;$('language').disabled=!isIdle;$('quality').disabled=!isIdle;$('prepareModel').disabled=!isIdle;
 $('micTestBtn').disabled=!isIdle;$('micBtn').disabled=!isIdle&&!isMic;$('micBtn').classList.toggle('danger',isMic);$('micCircle').classList.toggle('recording',isMic);
 $('micBtn').textContent=isMic?T('■ إيقاف الإملاء'):T('● بدء الإملاء');
 $('fileInput').disabled=!isIdle;$('fileReader').disabled=!isIdle;$('transcribeBtn').disabled=!isIdle||!selectedFile;
 $('linkInput').disabled=!isIdle;$('checkLink').disabled=!isIdle||!$('linkInput').value.trim();$('linkTranscribeBtn').disabled=!isIdle||!verifiedLink;
 $('cancelBtn').hidden=!documentsReady||isIdle||isMic;
 for(const id of ['newBtn','docSelect','deleteDoc','duplicateDoc','trashBtn','recordingsBtn','importAll','quickDocx','exportBtn','searchBtn','findNext','replaceAll','cleanBtn','printBtn'])$(id).disabled=!isIdle;
 for(const id of ['addFootnote','addFootnote2','deleteWord','lineBtn','paraBtn','heading1Btn','heading2Btn'])$(id).disabled=!canTools;
 document.querySelectorAll('[data-insert]').forEach(b=>b.disabled=!canTools);
 document.querySelectorAll('[data-note-delete]').forEach(b=>b.disabled=!isIdle);
 document.querySelectorAll('[data-note-link]').forEach(b=>b.disabled=!canTools);
 document.querySelectorAll('#notesList textarea').forEach(t=>t.readOnly=!isIdle);
 title.readOnly=!isIdle;editor.readOnly=!isIdle&&b!=='testing';
 if(!isIdle)$('searchBox').hidden=true;
 $('liveNotice').hidden=!(isMic||b==='file'||b==='finishing');
 $('liveNoticeText').textContent=b==='file'?T('يُدرج النص مباشرة في المستند. يمكنك إضافة علامات الترقيم والحواشي من الأدوات.'):T('يُكتب الكلام مباشرةً هنا. استخدم أدوات الترقيم والحواشي، وأوقف الإملاء لتعديل المتن بحرية.');
}
function switchTab(t){if(busy!=='idle')return;sourceType=t;for(const k of ['mic','file','link']){$(k+'Panel').hidden=k!==t;$(k+'Tab').classList.toggle('active',k===t);$(k+'Tab').setAttribute('aria-selected',String(k===t))}setAudio(t==='file'?selectedFile:t==='mic'?recorderBlob:null)}
$('micTab').onclick=()=>switchTab('mic');$('fileTab').onclick=()=>switchTab('file');$('linkTab').onclick=()=>switchTab('link');
async function verifyBytes(buffer,expected,path){
 if(buffer.byteLength!==expected.bytes)throw Error(T('حجم غير مطابق: ')+path);
 if(!globalThis.crypto?.subtle)throw Error(T('يلزم HTTPS أو localhost للتحقق من سلامة المحرك'));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==expected.sha256)throw Error(T('بصمة غير مطابقة: ')+path);
 return buffer;
}
async function fetchBinary(path,{signal,report,remote=null}={}){
 const expected=remote||MidadAssetManifest.assets[path];if(!expected)throw Error(T('ملف غير مسجل: ')+path);
 const url=remote?MidadModels.base+remote.file+'.gz':new URL(UP+path,document.baseURI).href;let cache;
 try{cache=await caches.open(CACHE);const hit=await cache.match(url);if(hit){try{const b=await verifyBytes(await hit.arrayBuffer(),expected,path);report?.(b.byteLength);return b}catch{await cache.delete(url)}}}catch{}
 if(signal?.aborted)throw Error(T('أُلغيت العملية'));const res=await fetch(url,{signal,cache:'no-cache',...(remote?{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer'}:{})});if(!res.ok)throw Error(T('تعذر تحميل ')+path+' ('+res.status+')');
 let buffer;
 if(!report||!res.body){buffer=await res.arrayBuffer();report?.(buffer.byteLength)}
 else{const reader=res.body.getReader(),parts=[];let got=0;for(;;){const {done,value}=await reader.read();if(done)break;parts.push(value);got+=value.byteLength;report(got)}buffer=await new Blob(parts).arrayBuffer()}
 await verifyBytes(buffer,expected,path);if(signal?.aborted)throw Error(T('أُلغيت العملية'));
 if(cache)try{await cache.put(url,new Response(buffer))}catch{}
 return buffer;
}
async function fetchAsset(path,{show=false,signal}={}){
 if(path!=='models/ar.tzf.gz')return fetchBinary(path,{signal});
 const m=MidadAssetManifest.model,parts=[];let complete=0;
 for(const part of m.parts){const b=await fetchBinary(part,{signal,report:got=>{if(show){progress(100*(complete+got)/m.bytes);status(T('تحميل النموذج العربي من ملفات مداد… ')+((complete+got)/1e6).toFixed(1)+' / '+(m.bytes/1e6).toFixed(1)+T(' م.ب'))}}});parts.push(b);complete+=b.byteLength}
 return verifyBytes(await new Blob(parts).arrayBuffer(),m,path);
}
async function gunzip(b){const v=new Uint8Array(b);if(v[0]===31&&v[1]===139){if(!globalThis.DecompressionStream)throw Error(T('المتصفح لا يدعم فك ضغط النموذج؛ استخدم متصفحاً حديثاً'));return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}return b}
function resetEngine(reason){generation++;abortFetch?.abort();abortFetch=null;if(worker){worker.terminate();worker=null}engineLoaded=false;loadedModelFile=null;loadPromise=null;if(waiter){clearTimeout(waiter.timer);waiter.reject(Error(reason||T('أُلغيت العملية')));waiter=null}}
function request(msg,expected,transfer=[]){
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(waiter?.timer===timer){waiter=null;reject(Error(T('استغرق تشغيل النموذج وقتاً طويلاً؛ أعد المحاولة')))}},120000);waiter={expected,resolve,reject,timer};try{worker.postMessage(msg,transfer)}catch(err){clearTimeout(timer);waiter=null;reject(err)}})
}
function selectedModel(){const m=MidadModels.forLanguage($('language').value);if(!m)throw Error(T('اختر لغة مدعومة'));return m}
function ensureEngine(){
 const m=selectedModel();
 if(engineLoaded&&loadedModelFile===m.file)return Promise.resolve();if(loadPromise)return loadPromise;
 const g=generation;abortFetch=new AbortController();const signal=abortFetch.signal;
 loadPromise=(async()=>{
  if(!globalThis.WebAssembly||!globalThis.Worker)throw Error(T('متصفحك لا يدعم تشغيل TinyASR محلياً'));
  status(T('تهيئة محرك TinyASR…'));progress(null);
  let wasm=await fetchAsset('web/tinyasr-relaxed.wasm',{signal}).catch(()=>null);
  if(!wasm||!WebAssembly.validate(wasm))wasm=await fetchAsset('web/tinyasr.wasm',{signal});
  const [vad,para]=await Promise.all([fetchAsset('models/silero_vad.onnx.gz',{signal}).then(gunzip),fetchAsset('models/tinypar.tpar.gz',{signal}).then(gunzip)]);
  if(g!==generation)throw Error(T('أُلغيت العملية'));
  worker=new Worker('vendor/tinyasr-worker.js?v=global1.1');worker.onmessage=handleWorker;worker.onerror=e=>{e.preventDefault();fail(Error(e.message||T('تعذر تشغيل محرك التعرف')))};
  const transfers=[wasm,vad];if(para)transfers.push(para);await request({type:'init',wasm,vad,para,threads:1},'ready',transfers);
  const report=got=>{progress(100*got/m.bytes);status(T('تحميل نموذج ')+MidadModels.label($('language').value,MidadI18n.locale)+'… '+(got/1e6).toFixed(1)+' / '+(m.bytes/1e6).toFixed(1)+T(' م.ب'))};
  const compressed=m.file==='ar.tzf'?await fetchAsset('models/ar.tzf.gz',{show:true,signal}):await fetchBinary('models/'+m.file+'.gz',{signal,report,remote:m});
  const buf=await gunzip(compressed);
  if(g!==generation)throw Error(T('أُلغيت العملية'));
  progress(null);status(T('تحميل النموذج في ذاكرة الجهاز…'));await request({type:'model',file:m.file,buf},'loaded',[buf]);engineLoaded=true;loadedModelFile=m.file;status(T('النموذج جاهز.'),'success');
 })();
 return loadPromise
}
function joinWords(list){return list.map((w,i)=>{const s=String(w.text??'');if(/^\n+$/.test(s))return s;return (i&&!w.join&&!/^\s/.test(s)&&!/[\n]$/.test(String(list[i-1]?.text??''))?' ':'')+s}).join('').replace(/[ \t]+([،؛:.!؟!?])/g,'$1').trim()}
function beginSegment(at){
 committed=[];openWords=[];tailWords=[];live={start:at,end:at,caret:at};phase='stream';
 worker.postMessage({type:'start',file:selectedModel().file,lang:$('language').value,beam:Number($('quality').value)})
}
function renderLive(){
 if(!live)return;const text=joinWords([...committed,...openWords,...tailWords]);
 const r=MidadLive.compose(editor.value,live.start,live.end,text);
 if(editor.value.slice(live.start,live.end)!==r.replacement){const source=doc().text,start=live.start,end=live.end;editor.setRangeText(r.replacement,start,end,'end');live.end=r.end;live.caret=r.caret;setCaret(r.caret);changed({source,start,end,replacement:r.replacement});if(live.end>=editor.value.length-1)editor.scrollTop=editor.scrollHeight}
 else {live.caret=r.caret;live.end=r.end}
 if(text)micHadText=true
}
function finishCapture(){
 clearTimeout(stopFlushTimer);stopFlushId=0;closeMic();
 if(captureFinalizePromise)return captureFinalizePromise;
 const recording=recordingSession;recordingSession=null;
 captureFinalizePromise=(async()=>{
  try{
   if(recording){
    const blob=await recording.finish(captureOutcome);
    if(recording.samples){recorderBlob=blob;currentRecordingId=recording.meta.id;setAudio(blob)}
    if(!recording.persistent)recordingWarning(T('التسجيل متاح للتنزيل في هذه الجلسة فقط. نزّله قبل مغادرة الصفحة.'));
    await refreshRecordings();
   }
  }catch(error){recordingWarning(T('تعذر تجهيز معاينة التسجيل. افتح التسجيلات المحفوظة لمحاولة تنزيل الأجزاء المتاحة.'));console.error(error)}
  finally{if(captureStopResolve){const resolve=captureStopResolve;captureStopResolve=null;resolve()}}
 })();
 return captureFinalizePromise;
}
function stopCaptureWithFlush(outcome='complete'){
 captureOutcome=outcome;
 if(!mic?.node)return finishCapture();
 if(captureStopPromise)return captureStopPromise;
 captureStopPromise=new Promise(resolve=>{captureStopResolve=resolve;stopFlushId=++flushSeq;mic.node.port.postMessage({type:'flush',id:stopFlushId});stopFlushTimer=setTimeout(finishCapture,350)});
 return captureStopPromise
}
function endDrain(id){
 if(phase!=='draining'||id!==drainId)return;
 clearTimeout(drainTimer);phase='flushing';
 if(stopRequested)finishCapture();
 worker.postMessage({type:'stop'})
}
function requestDrain(){
 if(phase!=='stream')return;
 phase='draining';drainId=++flushSeq;
 if(!mic?.node){endDrain(drainId);return}
 mic.node.port.postMessage({type:'flush',id:drainId});drainTimer=setTimeout(()=>endDrain(drainId),350);
}
function onMicFrame(e,g){
 if(g!==generation||!['recording','finishing'].includes(busy))return;
 const x=e.data;
 if(x?.type==='flushed'){if(x.id===drainId)endDrain(x.id);if(x.id===stopFlushId)finishCapture();return}
 if(!(x instanceof Float32Array)||micPausedForNote)return;
 if(!recordingSession)return;
 recordingSession.append(x);
 if(recordingSession.pendingBytes>512*1024||recordingSession.memoryBytes>8*1024*1024){fail(Error(T('أوقفنا الإملاء لحماية التسجيل لأن تخزين الصوت لا يواكب الالتقاط. نزّل التسجيل المتاح.')));return}
 if(flowEnding)return;
 const pendingSamples=pendingAudio.reduce((sum,frame)=>sum+frame.length,0);
 if(micQueuedSamples+pendingSamples+x.length>MIC_MAX_QUEUED_SAMPLES){fail(Error(T('أوقفنا الإملاء لأن الجهاز لا يواكب التعرف المباشر. يمكنك تنزيل الصوت وإعادة تفريغه كملف.')));return}
 if(phase==='stream'||phase==='draining')sendMicAudio(x);else pendingAudio.push(x)
}
function sendMicAudio(x){micQueuedSamples+=x.length;worker.postMessage({type:'audio',x},[x.buffer])}
async function finishMicRun(){
 live=null;phase='idle';pendingAudio=[];actions=[];stopRequested=false;captureStopPromise=null;micPausedForNote=false;
 const g=generation;progress(null);const ok=await save();if(g!==generation||flowEnding)return;setBusy('idle');$('micHint').textContent=T('تم إيقاف التسجيل');
 status((micHadText?T('اكتمل الإملاء.'):T('لم يُكتشف كلام واضح. تأكد من الميكروفون.'))+' '+savedStatus(ok),ok&&micHadText?'success':!ok?'error':'')
}
async function finishMicSegment(){
 if(phase!=='flushing')return;
 openWords=[];tailWords=[];renderLive();const pos=live?.caret??cursor.end;live=null;phase='applying';setCaret(pos);
 const g=generation;
 try{
  while(actions.length){const action=actions.shift();await action();if(g!==generation)return}
   if(stopRequested)await (captureFinalizePromise||captureStopPromise||Promise.resolve());
  if(g!==generation)return;
  const frames=pendingAudio;pendingAudio=[];
   if(stopRequested&&!frames.length){await finishMicRun();return}
  beginSegment(cursor.end);
   for(const x of frames)sendMicAudio(x);
  if(stopRequested){phase='flushing';worker.postMessage({type:'stop'})}
  else status(T('استُؤنف الإملاء. تحدث الآن…'),'success')
 }catch(err){if(g===generation)fail(err)}
}
function appendFileBatch(list){
 const text=joinWords(list);if(!text)return;
 fileInsertText+=MidadLive.compose(fileInsertText,fileInsertText.length,fileInsertText.length,text).replacement;
 if(fileInsertText.length>=8192)flushFileText();else if(!fileRenderTimer)fileRenderTimer=setTimeout(flushFileText,80);
}
function flushFileText(){
 clearTimeout(fileRenderTimer);fileRenderTimer=null;if(!fileInsertText)return;
 const text=fileInsertText;fileInsertText='';const source=doc().text,start=fileAt,r=MidadLive.compose(source,start,start,text);
 editor.setRangeText(r.replacement,start,start,'end');fileAt=r.caret;setCaret(fileAt);changed({source,start,end:start,replacement:r.replacement});fileHadText=true;
 if(fileAt>=editor.value.length-1)editor.scrollTop=editor.scrollHeight;
}
async function finishFile(){
 if(fileManualRunning)return;
 for(const list of fileBatches.splice(0))appendFileBatch(list);
 flushFileText();setCaret(fileAt);progress(null);setBusy('finishing');const g=generation,ok=await save();if(g!==generation||flowEnding)return;setBusy('idle');
 status((fileHadText?T('اكتمل التفريغ وأُدرج النص مباشرةً في المستند.'):T('اكتمل التفريغ، ولم يُكتشف كلام واضح.'))+' '+savedStatus(ok),ok?'success':'error')
}
async function runFileActions(){
 if(fileManualRunning)return;
 flushFileText();fileManualRunning=true;const g=generation;let release;
 const barrier=new Promise(resolve=>{release=resolve});fileActionBarrier=barrier;
 try{
  while(actions.length){setCaret(fileAt);await actions.shift()();if(g!==generation)return;fileAt=cursor.end}
  for(const list of fileBatches.splice(0))appendFileBatch(list);
   flushFileText();
  }catch(err){if(g===generation)await fail(err)}
  finally{release();if(fileActionBarrier===barrier){fileActionBarrier=null;fileManualRunning=false}}
 if(g===generation&&fileDone)await finishFile();
}
function waitForFileTools(signal){
 const barrier=fileActionBarrier;if(!barrier)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const finish=error=>{signal.removeEventListener('abort',abort);error?reject(error):resolve()};
  const abort=()=>finish(new DOMException(T('أُلغيت العملية'),'AbortError'));
  if(signal.aborted){abort();return}
  signal.addEventListener('abort',abort,{once:true});barrier.then(()=>finish(),finish);
 });
}
function manualAction(action){
 if(busy==='idle'){try{Promise.resolve(action()).catch(e=>toast(e?.message||T('تعذر تنفيذ الأمر')))}catch(e){toast(e?.message||T('تعذر تنفيذ الأمر'))}return}
 if(busy==='recording'){actions.push(action);status(T('جارٍ تثبيت الكلام السابق لتنفيذ الأمر…'));if(phase==='stream')requestDrain();return}
 if(busy==='file'){flushFileText();actions.push(action);runFileActions()}
}
function handleWorker(e){
 const m=e.data;
 if(flowEnding)return;
 if(m.type==='audioDone'){micQueuedSamples=Math.max(0,micQueuedSamples-(m.samples||0));return}
 if(m.type==='error'){const msg=String(m.text||T('خطأ غير معروف')).split('\n')[0];if(waiter){const p=waiter;waiter=null;clearTimeout(p.timer);p.reject(Error(msg))}else fail(Error(msg));return}
 if(waiter&&m.type===waiter.expected){const p=waiter;waiter=null;clearTimeout(p.timer);p.resolve(m);return}
 if(m.type==='events'){
  if(busy==='file'){for(const ev of m.ev||[])if(ev.type==='commit'){if(fileManualRunning)fileBatches.push(ev.words||[]);else appendFileBatch(ev.words||[])}return}
  if(!live)return;
  if(m.reset)committed=[];
  for(const ev of m.ev||[]){
   if(ev.type==='commit'){committed.push(...(ev.words||[]));openWords=[];tailWords=[]}
   else if(ev.type==='replace'){committed=ev.words||[];openWords=[];tailWords=[]}
   else if(ev.type==='partial'){openWords=ev.open||[];tailWords=ev.tail||[]}
  }
  renderLive()
 }
 else if(m.type==='progress'&&busy==='file'){progress(m.done*100);status(T('جارٍ تفريغ الملف… ')+Math.round(m.done*100)+'٪')}
 else if(m.type==='filedone'&&busy==='file'){fileDone=true;finishFile()}
 else if(m.type==='stopped')finishMicSegment()
}
function resetFlow(){
 fileAbort?.abort();fileAbort=null;
 clearTimeout(fileRenderTimer);fileRenderTimer=null;fileInsertText='';fileActionBarrier=null;
 clearTimeout(drainTimer);clearTimeout(stopFlushTimer);live=null;phase='idle';actions=[];pendingAudio=[];fileBatches=[];fileManualRunning=false;fileDone=false;stopRequested=false;micPausedForNote=false;captureStopPromise=null;captureFinalizePromise=null;captureOutcome='complete';micQueuedSamples=0;
 if(captureStopResolve){captureStopResolve();captureStopResolve=null}
}
function embedded(){try{return window.self!==window.top}catch{return true}}
function policyBlocksMic(){try{const p=document.permissionsPolicy||document.featurePolicy;return p?.allowsFeature?.('microphone')===false}catch{return false}}
function showMicHelp(head,body){$('micPermissionHelp').hidden=false;$('permissionHelpTitle').textContent=head;$('permissionHelpText').textContent=body}
function hideMicHelp(){$('micPermissionHelp').hidden=true}
function micPreflight(){
 if(policyBlocksMic()){
  const inside=embedded(),msg=inside?T('المعاينة الحالية لا تسمح للموقع بطلب إذن الميكروفون. افتح مداد في تبويب مستقل ثم أعد المحاولة.'):T('سياسة هذه الصفحة تمنع الوصول إلى الميكروفون. جرّب فتح مداد مباشرةً في متصفح آخر.');
  showMicHelp(T('الميكروفون محظور في هذه الصفحة'),msg);status(msg,'error');return false
 }
 if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){const msg=T('الميكروفون غير متاح في هذه الصفحة أو المتصفح. افتح الرابط مباشرةً في Chrome أو Edge حديث.');showMicHelp(T('الميكروفون غير متاح'),msg);status(msg,'error');return false}
 return true
}
async function micError(err){
 const name=err?.name;
 if(name==='NotAllowedError'||name==='PermissionDeniedError'||name==='SecurityError'){
  let denied=false;try{denied=(await navigator.permissions.query({name:'microphone'})).state==='denied'}catch{}
  const policy=policyBlocksMic(),inside=embedded();
  const msg=policy||inside?T('قد تكون نافذة المعاينة تمنع طلب إذن الميكروفون. افتح مداد في تبويب مستقل، ثم اضغط اختبار إذن الميكروفون.'):denied?T('إذن الميكروفون محظور مسبقاً لهذا الموقع. افتح إعدادات الموقع بجوار العنوان وغيّر الميكروفون إلى «سماح»، ثم أعد تحميل الصفحة.'):T('لم يسمح المتصفح بالميكروفون. راجع إعدادات الموقع وإذن الميكروفون للمتصفح في نظام جهازك، ثم أعد المحاولة.');
  showMicHelp(T('يلزم السماح باستخدام الميكروفون'),msg);status(msg,'error')
 }else if(name==='NotFoundError'||name==='DevicesNotFoundError'){const msg=T('لم يجد المتصفح ميكروفوناً متاحاً. تأكد من توصيله واختياره من إعدادات جهازك.');showMicHelp(T('لم يُعثر على ميكروفون'),msg);status(msg,'error')}
 else if(name==='NotReadableError'||name==='TrackStartError'){const msg=T('تعذر تشغيل الميكروفون. تأكد من عدم استخدامه في برنامج آخر وأنه يعمل في إعدادات الجهاز.');showMicHelp(T('تعذر تشغيل الميكروفون'),msg);status(msg,'error')}
 else {const msg=T('تعذر تشغيل الميكروفون: ')+(err?.message||err);showMicHelp(T('خطأ في تشغيل الميكروفون'),msg);status(msg,'error')}
}
const micConstraints={audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}};
$('micTestBtn').onclick=async()=>{
 if(busy!=='idle'||!micPreflight())return;
 setBusy('testing');const g=generation;status(T('بانتظار إذن الميكروفون… وافق على رسالة المتصفح.'));
 try{const stream=await navigator.mediaDevices.getUserMedia(micConstraints);stream.getTracks().forEach(t=>t.stop());if(g!==generation)return;hideMicHelp();status(T('تم السماح بالميكروفون بنجاح. اضغط بدء الإملاء للكتابة بصوتك.'),'success')}
 catch(err){if(g===generation)await micError(err)}
 finally{if(g===generation)setBusy('idle')}
};
function endRun(err,cancelled=false){
 if(endingPromise)return endingPromise;
 flowEnding=true;fileAbort?.abort();worker?.terminate?.();setBusy('finishing');
 endingPromise=(async()=>{
  await stopCaptureWithFlush('interrupted');
  for(const list of fileBatches.splice(0))appendFileBatch(list);
  flushFileText();
  resetEngine(err?.message||T('أُلغيت العملية'));resetFlow();
  if($('noteDialog').open)$('noteDialog').close();
  clearInterval(tick);progress(null);const ok=await save();setBusy('idle');
  const message=cancelled?T('أُلغيت العملية.'):T('تعذر إكمال العملية: ')+(err?.message||err);
  status(message+' '+savedStatus(ok),cancelled&&ok?'':'error');$('micHint').textContent=T('ضع المؤشر في المحرر ثم ابدأ الإملاء.');
 })().finally(()=>{flowEnding=false;endingPromise=null});
 return endingPromise;
}
function fail(err){return endRun(err)}
let audioSourceBlob=null;
function setAudio(b){
 const video=MidadFileAudio.isVideoFile(b);
 for(const id of ['audio','videoPreview']){
  const player=$(id);player.pause();player.removeAttribute('src');player.load();player.hidden=true;
 }
 if(mediaUrl)URL.revokeObjectURL(mediaUrl);
 audioSourceBlob=b;mediaUrl=null;$('previewHint').hidden=true;
 if(!b){$('audioWrap').hidden=true;return}
 mediaUrl=URL.createObjectURL(b);
 const player=$(video?'videoPreview':'audio');
 player.hidden=false;player.src=mediaUrl;$('audioWrap').hidden=false;
 $('previewLabel').textContent=video?T('معاينة الفيديو الأصلي'):T('الاستماع إلى المصدر');
 $('downloadAudio').textContent=video?T('تنزيل الفيديو الأصلي'):T('تنزيل نسخة من الصوت');
 $('previewHint').hidden=true;
}
for(const id of ['audio','videoPreview'])$(id).addEventListener('error',()=>{
 const player=$(id);if(!player.hidden&&player.hasAttribute('src')&&player.error){$('previewHint').hidden=false}
});
$('downloadAudio').onclick=()=>{if(audioSourceBlob)saveFile(audioSourceBlob,audioSourceBlob.name||'midad-recording.wav',audioSourceBlob.type||'application/octet-stream')};
function closeMic(){if(!mic)return;const m=mic;mic=null;try{m.node?.disconnect();m.stream?.getTracks().forEach(t=>t.stop());m.ctx?.close().catch(()=>{})}catch{}clearInterval(tick)}
function updateTime(){const seconds=Math.floor((Date.now()-startedAt)/1000);$('time').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')}
async function startMic(){
 if(busy!=='idle'||!micPreflight())return;
 const at=cursor.end;resetFlow();micHadText=false;setBusy('loading');const g=generation;
 let stream;
 status(T('بانتظار إذن الميكروفون… وافق على رسالة المتصفح.'));
 try{stream=await navigator.mediaDevices.getUserMedia(micConstraints)}
 catch(err){if(g===generation){await micError(err);if(g===generation)setBusy('idle')}return}
 if(g!==generation){stream.getTracks().forEach(t=>t.stop());return}
 try{
  hideMicHelp();const ctx=new AudioContext();mic={stream,ctx,node:null};
  stream.getAudioTracks().forEach(t=>t.enabled=false);
  status(T('تم السماح بالميكروفون. جارٍ تجهيز نموذج اللغة…'));
  await ensureEngine();if(g!==generation)return;
  await ctx.audioWorklet.addModule('mic-worklet.js?v=2');if(g!==generation)return;
  const src=ctx.createMediaStreamSource(stream),node=new AudioWorkletNode(ctx,'midad-mic',{numberOfInputs:1,numberOfOutputs:0});mic.node=node;
  node.port.onmessage=e=>onMicFrame(e,g);
   await ctx.resume();if(g!==generation)return;
   const recording=await MidadRecordings.start({title:doc().title,docId:currentId,language:$('language').value},{onError:()=>{if(recordingSession===recording&&!flowEnding)fail(Error(T('تعذر الاستمرار في حفظ الصوت محليًا. احتفظنا بالأجزاء المتاحة؛ نزّل التسجيل.')))}});
   if(g!==generation||flowEnding){await recording.finish('interrupted');return}
   recordingSession=recording;recorderBlob=null;currentRecordingId=null;setAudio(null);$('recordingWarning').hidden=true;
   if(!recording.persistent)recordingWarning(T('حفظ التسجيلات الدائم غير متاح. سيبقى الصوت مؤقتًا في الذاكرة؛ نزّله قبل مغادرة الصفحة.'));
  setCaret(at);beginSegment(at);setBusy('recording');stream.getAudioTracks().forEach(t=>t.enabled=true);src.connect(node);
  startedAt=Date.now();updateTime();tick=setInterval(updateTime,1000);status(T('أستمع إليك الآن… النص يظهر مباشرةً في المحرر.'));$('micHint').textContent=T('الإملاء جارٍ — استخدم أدوات المحرر');
 }catch(err){if(g===generation)fail(err)}
}
function stopMic(){
 if(busy!=='recording')return;
 stopRequested=true;setBusy('finishing');status(T('جارٍ تثبيت النص النهائي…'));$('micHint').textContent=T('جارٍ إنهاء التسجيل');
 if(phase==='stream')requestDrain();else if(phase!=='draining')stopCaptureWithFlush()
}
$('micBtn').onclick=()=>busy==='recording'?stopMic():startMic();
$('mobileStop').onclick=stopMic;
$('mobileEditor').onclick=()=>editor.scrollIntoView({behavior:'smooth',block:'center'});
function chooseFile(f){if(!f||busy!=='idle')return;selectedFile=f;$('fileName').hidden=false;$('fileName').textContent=f.name+' · '+(f.size/1e6).toFixed(1)+T(' م.ب');$('transcribeBtn').disabled=false;setAudio(f);status(MidadFileAudio.isVideoFile(f)?T('تم اختيار الفيديو. سيُستخرج مساره الصوتي محليًا؛ اختر اللغة واضغط بدء التفريغ.'):T('اختر اللغة واضغط بدء التفريغ.'))}
$('dropZone').onclick=()=>{if(busy==='idle')$('fileInput').click()};
$('dropZone').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('dropZone').click()}};
$('fileInput').onchange=()=>chooseFile($('fileInput').files[0]);$('dropZone').ondragover=e=>{e.preventDefault();if(busy==='idle')$('dropZone').classList.add('drag')};$('dropZone').ondragleave=()=>$('dropZone').classList.remove('drag');$('dropZone').ondrop=e=>{e.preventDefault();$('dropZone').classList.remove('drag');chooseFile(e.dataTransfer.files[0])};
function formatDuration(seconds){const n=Math.max(0,Math.floor(seconds||0));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':')}
function clearLinkVerification(){verifiedLink=null;$('linkMeta').hidden=true;$('linkMeta').textContent='';$('linkTranscribeBtn').disabled=true}
$('linkInput').oninput=()=>{clearLinkVerification();$('checkLink').disabled=busy!=='idle'||!$('linkInput').value.trim()};
$('linkInput').onkeydown=e=>{if(e.key==='Enter'&&busy==='idle'&&!$('checkLink').disabled){e.preventDefault();$('checkLink').click()}};
$('checkLink').onclick=async()=>{
 if(busy!=='idle')return;
 clearLinkVerification();
 const raw=$('linkInput').value,ctrl=new AbortController();
 fileAbort=ctrl;setBusy('checking');status(T('جارٍ التحقق من الرابط والمسار الصوتي…'));progress(null);
 try{
  const info=await MidadFileAudio.inspectUrl(raw,{signal:ctrl.signal});
  if(ctrl.signal.aborted||fileAbort!==ctrl)return;
  verifiedLink={...info,raw};
  $('linkMeta').textContent=(info.video?T('فيديو'):T('صوت'))+' · '+(info.duration?T('المدة ')+formatDuration(info.duration):T('المدة غير متاحة مسبقًا'))+T(' · متاح للقراءة التدريجية');
  $('linkMeta').hidden=false;status(T('تم التحقق من المسار الصوتي. اختر اللغة وابدأ التفريغ.'),'success');
 }catch(err){if(!ctrl.signal.aborted&&fileAbort===ctrl)status(T('تعذر التحقق: ')+err.message,'error')}
 finally{if(fileAbort===ctrl){fileAbort=null;setBusy('idle')}}
};
$('transcribeBtn').onclick=()=>{if(selectedFile)return transcribeMedia(selectedFile,false)};
$('linkTranscribeBtn').onclick=()=>{
 if(!verifiedLink||verifiedLink.raw!==$('linkInput').value){clearLinkVerification();status(T('تحقق من الرابط أولًا.'));return}
 return transcribeMedia(verifiedLink.url,true);
};
async function transcribeMedia(source,remote){
 if(busy!=='idle'||!source)return;
 const at=cursor.end,lang=$('language').value,beam=Number($('quality').value),preferred=remote?'auto':$('fileReader').value;
 resetFlow();fileAt=at;fileHadText=false;fileLastSave=Date.now();setBusy('loading');const g=generation;const ctrl=new AbortController();fileAbort=ctrl;
 let mode='';let total=0;
 try{
  await ensureEngine();if(g!==generation)return;
  setCaret(at);setBusy('file');status(remote?T('تهيئة قراءة المسار الصوتي من الرابط…'):T('تهيئة قراءة المسار الصوتي…'));progress(null);
  await request({type:'fileBegin',file:selectedModel().file,lang,beam},'fileReady');
  const process=remote?MidadFileAudio.processUrl:MidadFileAudio.processFile;
  await process(source,{
   signal:ctrl.signal,preferred,
   onMode:(m,d)=>{
    if(g!==generation)return;
    mode=m;total=d||0;progress(total?0:null);
    if(m==='incremental')status(remote?T('قراءة الصوت من الرابط تدريجيًا وتفريغه محليًا…'):T('استخراج المسار الصوتي تدريجيًا وتفريغه محليًا…'));
    else if(m==='fallback')status(T('القارئ التدريجي غير متاح لهذا الترميز؛ نجرّب قارئ المتصفح المتوافق…'));
    else status(T('قراءة الملف بوساطة المتصفح؛ قد تحتاج ذاكرة إضافية…'))
   },
   onChunk:async(pcm,info)=>{
    await waitForFileTools(ctrl.signal);
    if(g!==generation||ctrl.signal.aborted)throw Error(T('أُلغيت العملية'));
    await request({type:'fileChunk',x:pcm},'fileChunkDone',[pcm.buffer]);
    flushFileText();
    if(saveDirty&&Date.now()-fileLastSave>=2000){fileLastSave=Date.now();await save()}
    if(g!==generation||ctrl.signal.aborted)throw Error(T('أُلغيت العملية'));
    const d=info.total||total,p=d?Math.min(99,100*info.seconds/d):null;progress(p);
    status(T('جارٍ التفريغ ')+(remote?T('من الرابط'):mode==='incremental'?T('التدريجي'):T('المحلي'))+'… '+formatDuration(info.seconds)+(d?' / '+formatDuration(d)+' ('+Math.floor(p)+'٪)':''));
   }
  });
  if(g!==generation)return;
  status(T('جارٍ تثبيت المقاطع الأخيرة…'));await request({type:'fileEnd'},'filedone');
   if(g!==generation)return;fileDone=true;await finishFile();
  }catch(err){if(g===generation)await fail(err)}
 finally{if(fileAbort===ctrl)fileAbort=null}
}
$('cancelBtn').onclick=()=>{if(busy==='checking'){fileAbort?.abort();fileAbort=null;clearLinkVerification();setBusy('idle');progress(null);status(T('أُلغي التحقق من الرابط.'));return}return endRun(null,true)};
$('prepareModel').onclick=async()=>{if(busy!=='idle')return;if(engineLoaded&&loadedModelFile===selectedModel().file){toast(T('المحرك جاهز بالفعل'));return}setBusy('loading');const g=generation;try{await ensureEngine();if(g===generation){setBusy('idle');toast(T('تم تجهيز المحرك والتحقق من الملفات'))}}catch(err){if(g===generation)fail(err)}};
function populateLanguages(){
 const select=$('language');select.replaceChildren();
 for(const [i,group] of MidadModels.choices(MidadI18n.locale).entries()){
  const optgroup=document.createElement('optgroup');optgroup.label=i?MidadI18n.t('لغات أخرى') :MidadI18n.t('اللغات الأكثر طلبًا');
  for(const entry of group){const option=document.createElement('option');option.value=entry.code;option.textContent=entry.label;optgroup.append(option)}
  select.append(optgroup)
 }
 select.value=MidadI18n.locale==='en'?'en':'ar';
}
function updateGlobalPunctuation(){
 const code=$('language').value,arabic=/^(ar(?:-|$)|fa$|ur$|ku-Sorani$)/.test(code),cjk=/^(zh-|ja(?:-|$)|yue$)/.test(code);
 const marks=cjk?['、','；','。','：','？','！','「','」','（','）']:arabic?['،','؛','.',':','؟','!','«','»','(',')']:[',',';','.',':','?','!','“','”','(',')'];
 document.querySelectorAll('.punct [data-insert]').forEach((b,i)=>{if(marks[i]){b.dataset.insert=marks[i];b.textContent=marks[i]}});
}
function modelInfo(){
 updateGlobalPunctuation();
 const m=selectedModel();$('modelInfo').textContent=MidadI18n.t('نموذج مثبت الإصدار')+' · '+(m.bytes/1048576).toFixed(1)+' MiB · '+(m.file==='ar.tzf'?MidadI18n.t('مضمن في المشروع'):MidadI18n.t('يُحمّل عند الطلب ويُخزن محليًا إن أمكن'));
}
$('language').onchange=()=>{if(busy!=='idle')return;const m=selectedModel();if(loadedModelFile&&loadedModelFile!==m.file)resetEngine();modelInfo();prefs();status(T('تم اختيار اللغة. يمكنك تجهيز النموذج أو بدء التفريغ.'))};
if($('interfaceLanguage'))$('interfaceLanguage').onchange=async()=>{if(busy!=='idle')return;if((saveDirty||saving)&&!await save()){toast(T('تعذر حفظ المستند؛ نزّل نسخة احتياطية أولًا.'));$('interfaceLanguage').value=MidadI18n.locale;return}MidadI18n.setLocale($('interfaceLanguage').value);location.reload()};
function recordingWarning(message){$('recordingWarning').hidden=false;$('recordingWarning').textContent=message}
async function refreshRecordings(){
 try{const recordings=await MidadRecordings.list();temporaryAudio=recordings.some(recording=>!recording.persistent);$('recordingsBtn').textContent=T('التسجيلات المحفوظة')+' ('+recordings.length+')';$('recordingRecovery').hidden=!recordings.length}
 catch{$('recordingsBtn').textContent=T('التسجيلات المحفوظة')}
}
async function renderRecordings(){
 const list=$('recordingsList');list.replaceChildren();
 try{
  const recordings=await MidadRecordings.list();
  if(!recordings.length){list.textContent=T('لا توجد تسجيلات محفوظة.');return}
  for(const recording of recordings){
   const row=document.createElement('div');row.className='trash-row recording-row';
   const label=document.createElement('div'),name=document.createElement('strong'),details=document.createElement('small');
   name.textContent=recording.title||T('مستند دون عنوان');name.dir='auto';
   details.textContent=new Date(recording.createdAt).toLocaleString(MidadI18n.locale)+' · '+formatDuration(recording.samples/16000)+(recording.persistent?'':T(' · مؤقت في هذه الجلسة'))+(recording.active?T(' · جارٍ التسجيل'): '');
   label.append(name,details);
   const download=document.createElement('button');download.className='secondary';download.textContent=T('تنزيل الصوت');
   download.dataset.recordingDownload='1';
   download.onclick=async()=>{download.disabled=true;try{const blob=await MidadRecordings.blob(recording.id);const filename=(recording.title||'midad-recording').replace(/[\\/:*?"<>|]/g,'-').slice(0,80);saveFile(blob,filename+'-'+new Date(recording.createdAt).toISOString().replace(/[:.]/g,'-')+'.wav','audio/wav')}catch{toast(T('تعذر قراءة التسجيل. لم نحذف الأجزاء المحفوظة.'))}finally{download.disabled=false}};
   const remove=document.createElement('button');remove.className='quiet';remove.textContent=T('حذف نهائي');
   remove.disabled=recording.active;
   remove.onclick=async()=>{if(!confirm(T('حذف هذا التسجيل نهائيًا من هذا المتصفح؟ نزّل نسخة منه أولًا.')))return;try{await MidadRecordings.remove(recording.id);if(currentRecordingId===recording.id){recorderBlob=null;currentRecordingId=null;if(sourceType==='mic')setAudio(null)}await renderRecordings();await refreshRecordings()}catch{toast(T('تعذر حذف التسجيل. أعد المحاولة.'))}};
   const transcribe=document.createElement('button');transcribe.className='secondary';transcribe.textContent=T('فتح للتفريغ');transcribe.disabled=recording.active;
   transcribe.onclick=async()=>{transcribe.disabled=true;try{const blob=await MidadRecordings.blob(recording.id);if(busy!=='idle')return;switchTab('file');chooseFile(new File([blob],(recording.title||'midad-recording')+'.wav',{type:'audio/wav'}));$('recordingsDialog').close()}catch{toast(T('تعذر قراءة التسجيل. لم نحذف الأجزاء المحفوظة.'))}finally{transcribe.disabled=false}};
   row.append(label,download,transcribe,remove);list.append(row);
  }
 }catch{list.textContent=T('تعذر فتح التسجيلات المحفوظة في هذا المتصفح.')}
}
$('recordingsBtn').onclick=async()=>{$('recordingsDialog').showModal();await renderRecordings()};
$('openRecordings').onclick=()=>$('recordingsBtn').click();
async function initialize(){
 populateLanguages();setBusy('loading');if($('workspace'))$('workspace').inert=true;
 await load();modelInfo();documentsReady=true;setBusy('idle');if($('workspace'))$('workspace').inert=false;
 $('exportBeforeUpdate').hidden=!documentStore.hasOriginal;
 if($('startupState'))$('startupState').hidden=true;document.documentElement.dataset.ready='true';refreshRecordings();
 if(policyBlocksMic()||!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)micPreflight();
}
globalThis.midadReady=initialize();
