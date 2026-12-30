/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
'use strict';
(() => {
  const KEY='midad.global.documents.v1', PREVIOUS=KEY+'.previous', QUARANTINE=KEY+'.quarantine.';
  const clone=x=>JSON.parse(JSON.stringify(x));
  const validNote=n=>n&&Number.isSafeInteger(n.number)&&n.number>0&&typeof n.text==='string';
  function validDoc(d,requireId=true){
    return !!d&&typeof d==='object'&&(!requireId||typeof d.id==='string'&&d.id.length>0)&&
      typeof d.title==='string'&&typeof d.text==='string'&&Array.isArray(d.notes)&&
      d.notes.every(validNote)&&new Set(d.notes.map(n=>n.number)).size===d.notes.length;
  }
  function normalize(raw){
    if(!raw||typeof raw!=='object'||!Array.isArray(raw.docs))throw Error('بيانات المستندات غير صالحة');
    if(raw.version!==undefined&&raw.version!==1&&raw.version!==2)throw Error('إصدار بيانات غير مدعوم');
    const trash=raw.trash===undefined?[]:raw.trash;
    if(!Array.isArray(trash)||!raw.docs.every(d=>validDoc(d))||!trash.every(d=>validDoc(d)))throw Error('مستند أو حاشية غير صالحة');
    const all=[...raw.docs,...trash];
    if(new Set(all.map(d=>d.id)).size!==all.length)throw Error('معرّفات مكررة');
    if(!raw.docs.length)throw Error('لا يوجد مستند نشط');
    if(!raw.docs.some(d=>d.id===raw.currentId))throw Error('المستند النشط غير صالح');
    return {version:2,docs:clone(raw.docs),currentId:raw.currentId,trash:clone(trash)};
  }
  function decode(raw){return normalize(JSON.parse(raw))}
  function open(storage,makeDoc){
    const blank=()=>{const d=makeDoc();return {version:2,docs:[d],currentId:d.id,trash:[]}};
    let primary, previous;
    try{primary=storage.getItem(KEY);previous=storage.getItem(PREVIOUS)}
    catch(error){return {state:blank(),raw:null,mode:'unavailable',error:String(error)}}
    if(primary!==null){
      try{return {state:decode(primary),raw:primary,mode:'normal'}}
      catch(error){
        try{if(previous!==null)return {state:decode(previous),raw:primary,mode:'recovery',hasPrevious:true,error:String(error)}}
        catch{}
        return {state:blank(),raw:primary,mode:'recovery',hasPrevious:false,error:String(error)}
      }
    }
    if(previous!==null){
      try{return {state:decode(previous),raw:null,mode:'recovery',hasPrevious:true}}
      catch{return {state:blank(),raw:previous,expected:null,mode:'recovery',hasPrevious:false}}
    }
    return {state:blank(),raw:null,mode:'normal'};
  }
  function commit(storage,state,expected){
    let old;
    try{
      old=storage.getItem(KEY);
      if(old!==expected)return {ok:false,conflict:true,error:'تغيرت البيانات في تبويب آخر'};
      const next=JSON.stringify(normalize(state));
      if(old===next)return {ok:true,raw:next};
      // Never replace a damaged primary through an ordinary save.
      if(old!==null){try{decode(old)}catch{return {ok:false,conflict:true,error:'بيانات قديمة غير صالحة؛ يلزم الاسترداد'}}}
      storage.setItem(KEY,next);
      let warning=false;
      if(old!==null)try{storage.setItem(PREVIOUS,old)}catch{warning=true}
      return {ok:true,raw:next,warning};
    }catch(error){return {ok:false,error:String(error)}}
  }
  function recover(storage,state,expected,raw){
    try{
      if(storage.getItem(KEY)!==expected)return {ok:false,conflict:true,error:'تغيرت البيانات في تبويب آخر'};
      const next=JSON.stringify(normalize(state));
      // Retain a byte-for-byte copy before overwriting corrupted data.
      if(raw!==null&&raw!==undefined)storage.setItem(QUARANTINE+Date.now()+'-'+Math.random().toString(36).slice(2,8),raw);
      storage.setItem(KEY,next);
      return {ok:true,raw:next};
    }catch(error){return {ok:false,error:String(error)}}
  }
  function parseBackup(raw){
    const parsed=JSON.parse(raw);
    if(parsed?.version===1&&validDoc(parsed.document,false))return {docs:[clone(parsed.document)],trash:[]};
    if(parsed?.version===2&&parsed.kind==='midad-backup'){
      const state=normalize(parsed);
      return {docs:state.docs,trash:state.trash};
    }
    throw Error('ملف مداد غير صالح أو بإصدار غير مدعوم');
  }
  function backup(state){return JSON.stringify({kind:'midad-backup',...normalize(state),exportedAt:new Date().toISOString()},null,2)}
  function moveToTrash(state,id,makeDoc){
    const i=state.docs.findIndex(d=>d.id===id);
    if(i<0)return false;
    const [d]=state.docs.splice(i,1);state.trash.unshift({...d,deletedAt:Date.now()});
    if(!state.docs.length)state.docs.push(makeDoc());
    if(state.currentId===id)state.currentId=state.docs[Math.min(i,state.docs.length-1)].id;
    return true;
  }
  function restore(state,id){
    const i=state.trash.findIndex(d=>d.id===id);if(i<0)return false;
    const [d]=state.trash.splice(i,1);delete d.deletedAt;state.docs.unshift(d);state.currentId=d.id;return true;
  }
  globalThis.MidadStorage=Object.freeze({KEY,PREVIOUS,QUARANTINE,validDoc,normalize,decode,open,commit,recover,parseBackup,backup,moveToTrash,restore});
})();
