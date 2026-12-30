const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../storage.js');
const S=globalThis.MidadStorage;
const makeDoc=()=>({id:'new'+Math.random(),title:'جديد',text:'',notes:[]});
const doc={id:'a',title:'مداد',text:'متن[1]',notes:[{number:1,text:'مرجع'}]};
const doc2={id:'b',title:'آخر',text:'آخر',notes:[]};
function mem(initial={}){const data=new Map(Object.entries(initial));return {getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),data}}
const original=JSON.stringify({docs:[doc,doc2],currentId:'a'});
test('migrates version 1 without discarding notes',()=>{
 const m=mem({[S.KEY]:original}),o=S.open(m,makeDoc);assert.equal(o.mode,'normal');assert.equal(o.state.docs[0].notes[0].text,'مرجع');const r=S.commit(m,o.state,o.raw);assert.equal(r.ok,true);assert.equal(JSON.parse(m.getItem(S.KEY)).version,2);assert.equal(m.getItem(S.PREVIOUS),original);
});
test('corrupt primary is never overwritten by automatic commit',()=>{
 const m=mem({[S.KEY]:'broken',[S.PREVIOUS]:original}),o=S.open(m,makeDoc);assert.equal(o.mode,'recovery');assert.equal(o.state.docs[0].id,'a');const r=S.commit(m,o.state,o.raw);assert.equal(r.ok,false);assert.equal(m.getItem(S.KEY),'broken');
});
test('explicit recovery quarantines exact corrupted original',()=>{
 const m=mem({[S.KEY]:'broken',[S.PREVIOUS]:original}),o=S.open(m,makeDoc);const r=S.recover(m,o.state,o.raw,o.raw);assert.equal(r.ok,true);assert.equal(JSON.parse(m.getItem(S.KEY)).docs[0].id,'a');assert.ok([...m.data].some(([k,v])=>k.startsWith(S.QUARANTINE)&&v==='broken'));
});
test('recovery refuses overwrite if quarantine cannot be saved',()=>{
 const m=mem({[S.KEY]:'broken',[S.PREVIOUS]:original}),o=S.open(m,makeDoc),set=m.setItem;m.setItem=(k,v)=>{if(k.startsWith(S.QUARANTINE))throw Error('quota');set(k,v)};assert.equal(S.recover(m,o.state,o.raw,o.raw).ok,false);assert.equal(m.getItem(S.KEY),'broken');
});
test('concurrent tab changes are not overwritten',()=>{
 const m=mem({[S.KEY]:original}),o=S.open(m,makeDoc);m.setItem(S.KEY,JSON.stringify({docs:[doc2],currentId:'b'}));assert.equal(S.commit(m,o.state,o.raw).conflict,true);assert.equal(JSON.parse(m.getItem(S.KEY)).docs[0].id,'b');
});
test('quota failure does not report successful save',()=>{
 const m=mem({[S.KEY]:original}),o=S.open(m,makeDoc);m.setItem=()=>{throw Error('quota')};o.state.docs[0].text='عمل جديد';assert.equal(S.commit(m,o.state,o.raw).ok,false);assert.equal(m.getItem(S.KEY),original);
});
test('backup and restoration include active and trashed documents',()=>{
 const o=S.open(mem({[S.KEY]:original}),makeDoc);assert.ok(S.moveToTrash(o.state,'a',makeDoc));assert.equal(o.state.currentId,'b');const exported=S.backup(o.state);const decoded=S.parseBackup(exported);assert.equal(decoded.trash[0].text,'متن[1]');assert.ok(S.restore(o.state,'a'));assert.equal(o.state.currentId,'a');assert.equal(o.state.trash.length,0);assert.equal(o.state.docs[0].notes[0].number,1);
});
test('legacy single-document backups and duplicate-note rejection',()=>{
 assert.equal(S.parseBackup(JSON.stringify({version:1,document:doc})).docs[0].id,'a');assert.throws(()=>S.parseBackup(JSON.stringify({version:1,document:{...doc,notes:[doc.notes[0],doc.notes[0]]}})));
});
test('deleting last document creates a fresh empty document but preserves deleted one',()=>{
 const state={version:2,docs:[structuredClone(doc)],currentId:'a',trash:[]};assert.ok(S.moveToTrash(state,'a',makeDoc));assert.equal(state.docs.length,1);assert.equal(state.trash[0].id,'a');assert.notEqual(state.currentId,'a');assert.equal(S.normalize(state).trash[0].notes.length,1);
});
