const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../live-edit.js');
require('../docx-export.js');
const {compose,deleteWord}=globalThis.MidadLive;
const {make,orphanNotes}=globalThis.MidadDocx;

test('live insertion retains spacing and correct caret',()=>{
  assert.deepEqual(compose('أهلاًالعالم',5,5,'بكم'),{replacement:' بكم ',end:10,caret:9});
});
test('delete last word preserves footnote marker',()=>{
  const text='هذا نص[1]';
  const r=deleteWord(text,text.length);
  assert.equal(text.slice(0,r.start)+text.slice(r.end),'هذا[1]');
});
test('recognizes Arabic footnote reference digits and flags missing ones',()=>{
  assert.deepEqual(orphanNotes({text:'مرجع [١]',notes:[{number:1,text:'أ'},{number:2,text:'ب'}]}),[{number:2,text:'ب'}]);
});
test('DOCX creates real references, styles, and valid archive header',()=>{
  const data=make({title:'مداد',text:'# عنوان\nهذا نص[1]',notes:[{number:1,text:'مرجع عربي'}]});
  assert.equal(new DataView(data.buffer).getUint32(0,true),0x04034b50);
  const raw=new TextDecoder().decode(data);
  assert.match(raw,/word\/footnotes\.xml/);
  assert.match(raw,/<w:footnoteReference w:id="1"\/>/);
  assert.match(raw,/Heading1/);
  assert.match(raw,/مرجع عربي/);
});
test('DOCX rejects a note without its body reference',()=>{
  assert.throws(()=>make({title:'مداد',text:'نص',notes:[{number:1,text:'مرجع'}]}),/توجد حواشٍ بلا إحالة/);
});
test('deleteWord preserves Arabic-Indic and Eastern Arabic footnote markers',()=>{
 for(const marker of ['[١]','[۱]']){
  const text='هذا نص'+marker,r=deleteWord(text,text.length);
  assert.equal(text.slice(0,r.start)+text.slice(r.end),'هذا'+marker);
 }
});
