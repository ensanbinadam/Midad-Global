const {test}=require('node:test');
const assert=require('node:assert/strict');
const {IDBFactory,IDBKeyRange}=require('fake-indexeddb');
require('../storage.js');require('../recordings.js');
const R=MidadRecordings;
const store=()=>R.createStore({indexedDB:new IDBFactory(),keyRange:IDBKeyRange});

test('PCM16 clamps input and a WAV preserves exact sample count and byte order',async()=>{
 const recording=await store().start({title:'اختبار'});
 recording.append(new Float32Array([-2,-1,0,1,2,NaN]));
 const wav=await recording.finish();
 const view=new DataView(await wav.arrayBuffer());
 assert.equal(view.byteLength,44+12);assert.equal(view.getUint32(40,true),12);
 assert.deepEqual(Array.from({length:6},(_,i)=>view.getInt16(44+i*2,true)),[-32767,-32767,0,32767,32767,0]);
});

test('persisted recording survives a new store, releases buffered PCM and finishes idempotently',async()=>{
 const indexedDB=new IDBFactory(),options={indexedDB,keyRange:IDBKeyRange};
 const first=R.createStore(options),recording=await first.start({title:'محاضرة',docId:'existing-document'});
 for(let i=0;i<30;i++)recording.append(new Float32Array(1280).fill(0.25));
 await recording.checkpoint();
 assert.equal(recording.memoryBytes,0);assert.equal(recording.pendingBytes,0);assert.equal(recording.parts.length,0);
 const [a,b]=await Promise.all([recording.finish(),recording.finish()]);assert.equal(a,b);
 const reopened=R.createStore(options),sessions=await reopened.list();
 assert.equal(sessions.length,1);assert.equal(sessions[0].samples,38400);assert.equal(sessions[0].outcome,'complete');
 assert.equal((await reopened.blob(sessions[0].id)).size,44+38400*2);
});

test('interrupted session exposes its committed audio without a normal finish',async()=>{
 const indexedDB=new IDBFactory(),options={indexedDB,keyRange:IDBKeyRange};
 const recording=await R.createStore(options).start({title:'انقطاع'});
 recording.append(new Float32Array(16000).fill(0.5));await recording.chain;
 // Simulate losing the tab with an uncommitted tail: the journal still recovers the committed second.
 recording.append(new Float32Array(100));
 const reopened=R.createStore(options),sessions=await reopened.list();
 assert.equal(sessions[0].samples,16000);assert.equal(sessions[0].outcome,'interrupted');
 assert.equal((await reopened.blob(sessions[0].id)).size,32044);
});

test('a failed audio transaction retains both persisted prefix and in-memory tail for download',async()=>{
 const archive=store();let failures=0;
 const recording=await archive.start({title:'quota'},{onError:()=>failures++});
 recording.append(new Float32Array(16000).fill(0.25));await recording.chain;
 const original=recording.db.transaction.bind(recording.db);
 recording.db.transaction=(names,mode)=>{const tx=original(names,mode);if(mode==='readwrite')queueMicrotask(()=>tx.abort());return tx};
 recording.append(new Float32Array(16000).fill(-0.25));await recording.chain;
 recording.append(new Float32Array(100).fill(0.5));
 const blob=await recording.finish('interrupted'),view=new DataView(await blob.arrayBuffer());
 assert.equal(failures,1);assert.equal(recording.persistent,false);assert.equal(view.byteLength,44+32100*2);
 assert.equal(view.getInt16(44,true),8192);assert.equal(view.getInt16(44+16000*2,true),-8192);
 assert.equal(view.getInt16(44+32000*2,true),16384);
 assert.equal((await archive.list())[0].persistent,false);
});

test('unavailable IndexedDB keeps an explicitly temporary downloadable recording',async()=>{
 const archive=R.createStore({indexedDB:null,keyRange:null}),recording=await archive.start();
 recording.append(new Float32Array(17000));
 assert.equal((await recording.finish('interrupted')).size,34044);
 assert.equal((await archive.list())[0].persistent,false);
 await archive.remove(recording.meta.id);assert.deepEqual(await archive.list().catch(()=>[]),[]);
});

test('a read error never returns a partial recording as a successful WAV',async()=>{
 const archive=store(),recording=await archive.start();recording.append(new Float32Array(16000));await recording.chain;
 const original=recording.db.transaction.bind(recording.db);
 recording.db.transaction=(names,mode)=>{const tx=original(names,mode);if(mode==='readonly')queueMicrotask(()=>tx.abort());return tx};
 await assert.rejects(recording.finish('interrupted'));
 recording.db.transaction=original;
 assert.equal((await archive.blob(recording.meta.id)).size,32044);
});

test('deleting one finished recording keeps all other sessions and audio',async()=>{
 const archive=store(),a=await archive.start(),b=await archive.start();
 a.append(new Float32Array(1));b.append(new Float32Array(2));await a.finish();await b.finish();
 await archive.remove(a.meta.id);const remaining=await archive.list();
 assert.equal(remaining.length,1);assert.equal(remaining[0].id,b.meta.id);assert.equal((await archive.blob(b.meta.id)).size,48);
 await assert.rejects(archive.blob(a.meta.id),/not found/);
});

test('RF64 header retains sizes above 4 GiB without allocating the recording',()=>{
 const samples=0x80000000,header=R.waveHeader(samples),view=new DataView(header.buffer);
 assert.equal(new TextDecoder().decode(header.slice(0,4)),'RF64');assert.equal(header.length,80);
 assert.equal(view.getBigUint64(28,true),BigInt(samples*2));assert.equal(view.getBigUint64(36,true),BigInt(samples));
});
