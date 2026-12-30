/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
/* Browser-local Office Open XML export, with real Word footnotes and styles.
   ZIP uses the permitted store method: no external library or network required. */
'use strict';
(() => {
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const PR='http://schemas.openxmlformats.org/package/2006/relationships';
 const CT='http://schemas.openxmlformats.org/package/2006/content-types';
 const DECL='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const NS=' xmlns:w="'+W+'" xmlns:r="'+R+'"';
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const esc=s=>String(s??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 // Split strong Latin and Arabic text into directional runs.
 function directionalRuns(value){
  let dir=null,chunk='',result='';
  function emit(){if(!chunk)return;result+='<w:r><w:rPr><w:rtl w:val="'+(dir==='ltr'?'0':'1')+'"/></w:rPr><w:t xml:space="preserve">'+esc(chunk)+'</w:t></w:r>';chunk=''}
  for(const c of String(value)){const next=/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thaana}\p{Script=Syriac}]/u.test(c)?'rtl':/\p{L}/u.test(c)?'ltr':null;
   if(next&&dir&&next!==dir)emit();
   if(next)dir=next;
   chunk+=c
  }emit();return result
 }
 const textRun=s=>String(s).split('\t').map((v,i)=>(i?'<w:r><w:tab/></w:r>':'')+directionalRuns(v)).join('');
 const normalizeNum=s=>String(s).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0));
 const markerPattern=()=>/\[([0-9٠-٩۰-۹]+)\]/gu;
 function orphanNotes(d){const seen=new Set(Array.from(String(d.text||'').matchAll(markerPattern()),m=>normalizeNum(m[1])));return (d.notes||[]).filter(n=>!seen.has(String(n.number)))}
 function direction(s,fallback='rtl'){const first=String(s||'').match(/\p{L}/u)?.[0];return first?(/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thaana}\p{Script=Syriac}]/u.test(first)?'rtl':'ltr'):fallback}
 const para=(runs,style='Normal',dir='rtl')=>'<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'+(dir==='rtl'?'<w:bidi/>':'<w:bidi w:val="0"/>')+'<w:jc w:val="start"/></w:pPr>'+runs+'</w:p>';
 const noteRef=(id)=>'<w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">&#x2060;</w:t></w:r><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:rtl/></w:rPr><w:footnoteReference w:id="'+id+'"/></w:r>';
 const noteLabel='<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/><w:rtl/></w:rPr><w:footnoteRef/></w:r>';
 const noteSeparator='<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:bidi/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>';
 const noteContinuation='<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:bidi/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>';
 function styleXml(){
  const base='<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:bidi="ar-SA"/>';
  const ppr='<w:bidi/><w:jc w:val="start"/>';
  return DECL+'<w:styles'+NS+'>'+
   '<w:docDefaults><w:rPrDefault><w:rPr>'+base+'</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'+ppr+'</w:pPr></w:pPrDefault></w:docDefaults>'+
   '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:bidi/><w:spacing w:after="80" w:line="276" w:lineRule="auto"/><w:jc w:val="start"/></w:pPr><w:rPr>'+base+'</w:rPr></w:style>'+
   '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:bidi/><w:spacing w:after="240"/><w:jc w:val="start"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>'+
   ['Heading1','Heading2'].map((id,i)=>'<w:style w:type="paragraph" w:styleId="'+id+'"><w:name w:val="heading '+(i+1)+'"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:bidi/><w:spacing w:before="240" w:after="120"/><w:jc w:val="start"/><w:outlineLvl w:val="'+i+'"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="'+(i?28:32)+'"/><w:szCs w:val="'+(i?28:32)+'"/></w:rPr></w:style>').join('')+
   '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="99"/><w:pPr><w:bidi/><w:spacing w:after="40" w:line="240" w:lineRule="auto"/><w:jc w:val="start"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>'+
   '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'+
   '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:rPr><w:vertAlign w:val="superscript"/><w:rtl/></w:rPr></w:style>'+
   '</w:styles>';
 }
 const contentTypes=(hasFootnotes)=>DECL+'<Types xmlns="'+CT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>'+(hasFootnotes?'<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>':'')+'</Types>';
 const relationships=arr=>DECL+'<Relationships xmlns="'+PR+'">'+arr.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+R+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
 function makeParts(d){
  const records=Array.isArray(d.notes)?d.notes.filter(n=>Number.isSafeInteger(n.number)&&n.number>0):[];
  const byNumber=new Map(records.map(n=>[String(n.number),n])), footnotes=[];
  if(orphanNotes(d).length)throw new Error('توجد حواشٍ بلا إحالة في المتن. أعد إدراج إحالتها قبل التصدير.');
  function ref(n,dir){const id=footnotes.length+1;footnotes.push({id,n,dir});return dir==='rtl'?noteRef(id):noteRef(id).replace(/<w:rtl\/>/g,'<w:rtl w:val="0"/>')}
  function bodyRuns(s,dir){
   let runs='',last=0;
   for(const match of s.matchAll(markerPattern())){runs+=textRun(s.slice(last,match.index));const note=byNumber.get(normalizeNum(match[1]));runs+=note?ref(note,dir):textRun(match[0]);last=match.index+match[0].length}
   return runs+textRun(s.slice(last))
  }
  const baseDir=direction(d.text,direction(d.title));
  let body=para(textRun(d.title||'Untitled document'),'Title',direction(d.title,baseDir));
  for(const line of String(d.text||'').replace(/\r\n?/g,'\n').split('\n')){
   const m=line.match(/^(#{1,2})[ \t]+(.*)$/u);const value=m?m[2]:line,dir=direction(value,baseDir);body+=para(bodyRuns(value,dir),m?(m[1].length===1?'Heading1':'Heading2'):'Normal',dir);
  }
  const hasFootnotes=footnotes.length>0;
  const section='<w:sectPr>'+(hasFootnotes?'<w:footnotePr><w:pos w:val="pageBottom"/><w:numFmt w:val="decimal"/><w:numStart w:val="1"/><w:numRestart w:val="continuous"/></w:footnotePr>':'')+'<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'+(baseDir==='rtl'?'<w:bidi/>':'<w:bidi w:val="0"/>')+'</w:sectPr>';
  const parts={
   '[Content_Types].xml':contentTypes(hasFootnotes),
   '_rels/.rels':relationships([['rId1','officeDocument','word/document.xml']]),
   'word/document.xml':DECL+'<w:document'+NS+'><w:body>'+body+section+'</w:body></w:document>',
   'word/_rels/document.xml.rels':relationships([['rId1','styles','styles.xml'],['rId2','settings','settings.xml'],...(hasFootnotes?[['rId3','footnotes','footnotes.xml']]:[])]),
   'word/styles.xml':styleXml(),
   'word/settings.xml':DECL+'<w:settings'+NS+'>'+(hasFootnotes?'<w:footnotePr><w:pos w:val="pageBottom"/><w:numFmt w:val="decimal"/><w:numStart w:val="1"/><w:numRestart w:val="continuous"/><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>':'')+'</w:settings>'
  };
  if(hasFootnotes)parts['word/footnotes.xml']=DECL+'<w:footnotes'+NS+'>'+noteSeparator+noteContinuation+footnotes.map(({id,n,dir})=>{
   const lines=String(n.text||'').replace(/\r\n?/g,'\n').split('\n');
   return '<w:footnote w:id="'+id+'">'+lines.map((line,i)=>{const noteDir=direction(line,dir);const label=noteDir==='rtl'?noteLabel:noteLabel.replace(/<w:rtl\/>/g,'<w:rtl w:val="0"/>');return para((i===0?label+textRun(' '):'')+textRun(line),'FootnoteText',noteDir)}).join('')+'</w:footnote>'
  }).join('')+'</w:footnotes>';
  return parts
 }
 const CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0});
 function crc32(b){let c=0xffffffff;for(const byte of b)c=CRC_TABLE[(c^byte)&255]^(c>>>8);return (c^0xffffffff)>>>0}
 const enc=new TextEncoder();
 function zip(parts){
  const locals=[],centers=[];let offset=0,centerSize=0;
  const entries=Object.entries(parts);
  for(const [name,s] of entries){
   const n=enc.encode(name),data=enc.encode(s),crc=crc32(data);
   const local=new Uint8Array(30+n.length),l=new DataView(local.buffer);
   l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,n.length,true);local.set(n,30);
   const central=new Uint8Array(46+n.length),c=new DataView(central.buffer);
   c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);central.set(n,46);
   locals.push(local,data);centers.push(central);offset+=local.length+data.length;centerSize+=central.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centerSize,true);e.setUint32(16,offset,true);
  const result=new Uint8Array(offset+centerSize+end.length);let at=0;for(const b of [...locals,...centers,end]){result.set(b,at);at+=b.length}
  return result
 }
 globalThis.MidadDocx=Object.freeze({mime,orphanNotes,parts:makeParts,make:d=>zip(makeParts(d))});
})();
