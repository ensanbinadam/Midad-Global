const key=require('../package.json').name==='midad-global'?'midad.global.documents.v1':'midad.documents.v1';
async function ready(page){await page.waitForFunction(()=>document.documentElement.dataset.ready==='true')}
async function savedState(page,storageKey=key){
 return page.evaluate(async key=>{
  const raw=localStorage.getItem(key);if(raw===null)return null;const pointer=JSON.parse(raw);
  if(pointer.version!==3)return pointer;
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open(pointer.database);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction(['meta','documents'],'readonly'),head=tx.objectStore('meta').get('head'),documents=tx.objectStore('documents').getAll();
   tx.onabort=()=>reject(tx.error);tx.oncomplete=()=>{const byId=new Map(documents.result.map(doc=>[doc.id,doc]));resolve({version:2,currentId:head.result.currentId,docs:head.result.docs.map(id=>byId.get(id)),trash:head.result.trash.map(id=>byId.get(id))})};
  })}finally{db.close()}
 },storageKey);
}
async function waitSavedText(page,text){
 const start=Date.now();while(Date.now()-start<15000){const saved=await savedState(page);if(saved?.docs.some(doc=>doc.text.includes(text)))return saved;await page.waitForTimeout(50)}
 throw Error('Text was not persisted: '+text);
}
module.exports={key,ready,savedState,waitSavedText};
