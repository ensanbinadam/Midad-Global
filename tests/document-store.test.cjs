const {test}=require('node:test'),assert=require('node:assert/strict');
const {IDBFactory}=require('fake-indexeddb');
const fs=require('node:fs'),vm=require('node:vm');
require('../storage.js');require('../document-store.js');
const S=MidadStorage;
const initial={version:2,docs:[{id:'a',title:'قديم',text:'نص[1]',notes:[{number:1,text:'مرجع'}]},{id:'b',title:'ثان',text:'نص ثان',notes:[]}],trash:[{id:'trash',title:'في السلة',text:'محفوظ',notes:[],deletedAt:123}],currentId:'a'};
const raw=JSON.stringify(initial),clone=x=>JSON.parse(JSON.stringify(x));
const makeDoc=()=>({id:'blank-'+Math.random(),title:'جديد',text:'',notes:[]});
function environment(values={[S.KEY]:raw}){
 const valuesMap=new Map(Object.entries(values));
 const storage={getItem:key=>valuesMap.get(key)??null,setItem:(key,value)=>valuesMap.set(key,String(value)),removeItem:key=>valuesMap.delete(key)};
 const indexedDB=new IDBFactory();
 return {storage,indexedDB,values:valuesMap,store:options=>MidadDocuments.createStore({storage,indexedDB,...options})};
}
function modify(db,store,work){return new Promise((resolve,reject)=>{const tx=db.transaction(store,'readwrite');tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);work(tx.objectStore(store))})}

test('migration retains exact legacy bytes, all IDs, notes and trash before activating the new backend',async()=>{
 const previous='PREVIOUS-EXACT-BYTES',env=environment({[S.KEY]:raw,[S.PREVIOUS]:previous});
 const repository=env.store(),opened=await repository.open(makeDoc);
 assert.equal(opened.backend,'indexeddb');assert.deepEqual(opened.state,initial);assert.equal(env.storage.getItem(S.PREVIOUS),raw);
 const pointer=JSON.parse(env.storage.getItem(S.KEY));assert.equal(pointer.version,3);assert.equal(pointer.kind,'midad-document-store');
 const archived=await new Promise((resolve,reject)=>{const q=repository.database.transaction('legacy').objectStore('legacy').get(pointer.token);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
 assert.equal(archived.primary,raw);assert.equal(archived.previous,previous);
 assert.equal(await repository.original(),raw);assert.equal(repository.hasOriginal,true);
 assert.equal(S.commit(env.storage,initial,raw).conflict,true,'an old release must not overwrite the migrated library');
 repository.close();
});

test('saving one document writes one row and keeps unrelated documents unchanged after reopening',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);
 opened.state.docs[0].text='عمل جديد[1]';const result=await repository.commit(opened.state,{changedIds:['a']});
 assert.equal(result.ok,true);assert.equal(result.writtenDocuments,1);
 const reopened=env.store(),next=await reopened.open(makeDoc);
 assert.equal(next.state.docs[0].text,'عمل جديد[1]');assert.deepEqual(next.state.docs[1],initial.docs[1]);assert.deepEqual(next.state.trash,initial.trash);
 repository.close();reopened.close();
});

test('version-one libraries migrate with notes intact and an empty trash when none was stored',async()=>{
 const before={version:1,docs:clone(initial.docs),currentId:'a'},env=environment({[S.KEY]:JSON.stringify(before)}),repository=env.store();
 const opened=await repository.open(makeDoc);assert.deepEqual(opened.state.docs,before.docs);assert.deepEqual(opened.state.trash,[]);assert.equal(await repository.original(),JSON.stringify(before));repository.close();
});

test('simultaneous first opens activate one library without creating different blank documents',async()=>{
 const env=environment({}),a=env.store(),b=env.store();
 const [first,second]=await Promise.all([a.open(makeDoc),b.open(makeDoc)]);assert.equal(first.state.currentId,second.state.currentId);assert.equal(first.state.docs.length,1);assert.deepEqual(first.state,second.state);a.close();b.close();
});

test('a failed IndexedDB transaction cannot partially replace documents or their index',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);
 const original=repository.database.transaction.bind(repository.database);
 repository.database.transaction=(stores,mode,...rest)=>{const tx=original(stores,mode,...rest);if(mode==='readwrite')queueMicrotask(()=>tx.abort());return tx};
 opened.state.docs[0].text='لم يحفظ';opened.state.docs.push(makeDoc());
 assert.equal((await repository.commit(opened.state)).ok,false);
 repository.database.transaction=original;
 const reopened=env.store();assert.deepEqual((await reopened.open(makeDoc)).state,initial);
 repository.close();reopened.close();
});

test('simultaneous writers use an atomic revision check so exactly one succeeds',async()=>{
 const env=environment(),a=env.store(),b=env.store(),first=await a.open(makeDoc),second=await b.open(makeDoc);
 first.state.docs[0].text='A';second.state.docs[0].text='B';
 const results=await Promise.all([a.commit(first.state,{changedIds:['a']}),b.commit(second.state,{changedIds:['a']})]);
 assert.equal(results.filter(result=>result.ok).length,1);assert.equal(results.filter(result=>result.conflict).length,1);
 a.close();b.close();
});

test('legacy storage remains usable and unchanged when IndexedDB is unavailable',async()=>{
 const env=environment(),repository=env.store({indexedDB:null}),opened=await repository.open(makeDoc);
 assert.equal(opened.backend,'legacy');assert.equal(env.storage.getItem(S.KEY),raw);
 opened.state.docs[0].text='حفظ تقليدي';assert.equal((await repository.commit(opened.state)).ok,true);
 assert.equal(JSON.parse(env.storage.getItem(S.KEY)).docs[0].text,'حفظ تقليدي');repository.close();
});

test('an unavailable migrated database shows the frozen pre-update copy without overwriting its pointer',async()=>{
 const env=environment(),repository=env.store();await repository.open(makeDoc);const pointer=env.storage.getItem(S.KEY);
 const fallback=env.store({indexedDB:null}),opened=await fallback.open(makeDoc);
 assert.equal(opened.mode,'recovery');assert.equal(opened.databaseUnavailable,true);assert.deepEqual(opened.state,initial);
 assert.equal((await fallback.commit(opened.state)).ok,false);assert.equal(env.storage.getItem(S.KEY),pointer);repository.close();fallback.close();
});

test('failure to activate migration leaves the original authoritative data intact and can be retried',async()=>{
 const env=environment(),set=env.storage.setItem;
 env.storage.setItem=(key,value)=>{if(key===S.KEY&&JSON.parse(value).version===3)throw Error('unavailable');return set(key,value)};
 const deferred=env.store();assert.equal((await deferred.open(makeDoc)).backend,'legacy');assert.equal(env.storage.getItem(S.KEY),raw);
 const altered=clone(initial);altered.docs[0].text='تغيير قبل إعادة المحاولة';set(S.KEY,JSON.stringify(altered));
 env.storage.setItem=set;deferred.close();
 const retry=env.store(),pending=await retry.open(makeDoc);assert.equal(pending.legacyConflict,true);
 const recovered=await retry.recover(pending.state);assert.equal(recovered.ok,true);assert.ok(recovered.state.docs.some(doc=>doc.text===altered.docs[0].text));assert.ok(recovered.state.docs.some(doc=>doc.text===initial.docs[0].text));retry.close();
});

test('corrupt legacy data is never migrated or overwritten without explicit recovery',async()=>{
 const env=environment({[S.KEY]:'DAMAGED',[S.PREVIOUS]:raw}),repository=env.store();
 const opened=await repository.open(makeDoc);assert.equal(opened.mode,'recovery');assert.equal(env.storage.getItem(S.KEY),'DAMAGED');
 assert.equal((await repository.commit(opened.state)).ok,false);
 assert.equal((await repository.recover(opened.state)).ok,true);
 assert.ok([...env.values.values()].includes('DAMAGED'));repository.close();
});

test('a damaged current document is shown from history and ordinary saving remains blocked',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);
 opened.state.docs[0].text='نسخة أحدث';await repository.commit(opened.state,{changedIds:['a']});
 await modify(repository.database,'documents',store=>store.put({id:'a',text:42},'a'));
 const reopened=env.store(),recovery=await reopened.open(makeDoc);assert.equal(recovery.mode,'recovery');assert.equal(recovery.state.docs[0].text,initial.docs[0].text);
 assert.equal((await reopened.commit(recovery.state)).recoveryRequired,true);
 assert.equal((await reopened.recover(recovery.state)).ok,true);
 repository.close();reopened.close();
});

test('changes made by an older release can be recovered as independent copies without replacing newer work',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);
 opened.state.docs[0].text='أحدث عمل';await repository.commit(opened.state,{changedIds:['a']});
 const old=clone(initial);old.docs[0].text='عمل من تبويب قديم';env.storage.setItem(S.KEY,JSON.stringify(old));
 const reopened=env.store(),recovery=await reopened.open(makeDoc);assert.equal(recovery.legacyConflict,true);assert.equal(recovery.state.docs[0].text,'أحدث عمل');
 const recovered=await reopened.recover(recovery.state);assert.equal(recovered.ok,true);assert.equal(recovered.merged,1);
 assert.equal(recovered.state.docs[0].text,'أحدث عمل');assert.ok(recovered.state.docs.some(doc=>doc.text==='عمل من تبويب قديم'&&doc.id!=='a'));
 assert.equal(JSON.parse(env.storage.getItem(S.KEY)).version,3);repository.close();reopened.close();
});

test('an old tab restoring a previous copy immediately after migration cannot replace the imported latest version',async()=>{
 const env=environment(),repository=env.store();await repository.open(makeDoc);
 const previous=clone(initial);previous.docs[0].text='نسخة أقدم';env.storage.setItem(S.KEY,JSON.stringify(previous));
 const reopened=env.store(),pending=await reopened.open(makeDoc);assert.equal(pending.legacyConflict,true);assert.equal(pending.state.docs[0].text,initial.docs[0].text);
 const recovered=await reopened.recover(pending.state);assert.equal(recovered.ok,true);assert.ok(recovered.state.docs.some(doc=>doc.text==='نسخة أقدم'));assert.ok(recovered.state.docs.some(doc=>doc.text===initial.docs[0].text));
 repository.close();reopened.close();
});

test('failed recovery does not replace the old release data pointer or discard either version',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);await repository.commit(opened.state);
 const old=clone(initial);old.docs[0].text='يجب إبقاؤه';const legacyRaw=JSON.stringify(old);env.storage.setItem(S.KEY,legacyRaw);
 const reopened=env.store(),recovery=await reopened.open(makeDoc),original=reopened.database.transaction.bind(reopened.database);
 reopened.database.transaction=(stores,mode,...rest)=>{const tx=original(stores,mode,...rest);if(mode==='readwrite')queueMicrotask(()=>tx.abort());return tx};
 assert.equal((await reopened.recover(recovery.state)).ok,false);assert.equal(env.storage.getItem(S.KEY),legacyRaw);
 repository.close();reopened.close();
});

test('permanent deletion removes only the intended document and its history',async()=>{
 const env=environment(),repository=env.store(),opened=await repository.open(makeDoc);opened.state.trash=[];
 assert.equal((await repository.commit(opened.state,{changedIds:[]})).ok,true);
 const reopened=env.store();assert.deepEqual((await reopened.open(makeDoc)).state.trash,[]);assert.deepEqual((await reopened.open(makeDoc)).state.docs,initial.docs);
 repository.close();reopened.close();
});

test('Arabic and global libraries keep independent pointers, databases and document contents on one origin',async()=>{
 const source=fs.readFileSync(require.resolve('../storage.js'),'utf8');
 const context=vm.createContext({});vm.runInContext(source.replace(S.KEY,S.KEY==='midad.documents.v1'?'midad.global.documents.v1':'midad.documents.v1'),context);
 const otherLegacy=context.MidadStorage,env=environment({[S.KEY]:raw,[otherLegacy.KEY]:JSON.stringify({...initial,docs:[{...initial.docs[0],text:'مكتبة مستقلة'}],trash:[]})});
 const first=env.store(),other=env.store({legacy:otherLegacy});
 await first.open(makeDoc);const opened=await other.open(makeDoc);assert.equal(opened.state.docs[0].text,'مكتبة مستقلة');assert.notEqual(first.databaseName,other.databaseName);
 assert.notEqual(JSON.parse(env.storage.getItem(S.KEY)).database,JSON.parse(env.storage.getItem(otherLegacy.KEY)).database);
 first.close();other.close();
});
