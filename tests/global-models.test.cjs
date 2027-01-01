const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),vm=require('node:vm');
require('../model-catalog.js');
const catalog=require('../vendor/tinyasr/global-models.json'),M=MidadModels;
test('37 pinned model files, 94 supported language/variant codes and verified SHA-256 metadata',()=>{
 assert.equal(catalog.models.length,37);assert.equal(M.count,94);
 assert.deepEqual(JSON.parse(JSON.stringify(MidadGlobalCatalog)),catalog);
 for(const m of catalog.models){assert.match(m.sha256,/^[a-f0-9]{64}$/);assert.match(m.gitBlob,/^[a-f0-9]{40}$/);assert.ok(m.bytes>30e6&&m.bytes<40e6);assert.ok(m.langs.length)}
 for(const [code,file] of [['ar','ar.tzf'],['en','en-ru-uk.tzf'],['fr','fr-de.tzf'],['ur','hi-mr-ur.tzf'],['tr','tr-az.tzf'],['fa','fa.tzf'],['es','en-es-it-pt.tzf'],['bn','bn.tzf'],['ku-Sorani','ku.tzf']])assert.equal(M.forLanguage(code).file,file);
 assert.equal(M.forLanguage('unknown'),undefined);
 assert.equal(M.choices('en').flat().length,94);assert.equal(M.choices('ar').flat().length,94);assert.ok(M.rtl('ar-Gulf'));assert.ok(M.rtl('ur'));assert.equal(M.rtl('fr'),false);
});
test('bundled Arabic model matches global catalog, and separate origin storage keys',()=>{
 const dir=path.join(__dirname,'../vendor/tinyasr/models');const b=Buffer.concat(['ar.tzf.gz.part1','ar.tzf.gz.part2'].map(n=>fs.readFileSync(path.join(dir,n))));
 assert.equal(crypto.createHash('sha256').update(b).digest('hex'),M.forLanguage('ar').sha256);
 require('../storage.js');assert.equal(MidadStorage.KEY,'midad.global.documents.v1');
});
test('global contact footer links exact Telegram address; Arabic original credit remains',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.equal((html.match(/href="https:\/\/t\.me\/K_S_A_SA"/g)||[]).length,2);
 assert.ok(html.includes('للتواصل للملاحظات أو الاقتراحات وسؤال الدعم :'));
 assert.ok(html.includes('شكرا لمبرمجي المحترف تشات جي بي تي'));
 assert.ok(html.includes('برمجة تشات جي بي تي'));
});
test('Word exports Arabic and Latin paragraphs with explicit independent directions',()=>{
 require('../docx-export.js');const parts=MidadDocx.parts({title:'English title',text:'Hello [1]\nمرحبا بالعالم',notes:[{number:1,text:'English footnote'}]});
 assert.match(parts['word/document.xml'],/<w:bidi w:val="0"\/>/);assert.match(parts['word/document.xml'],/<w:bidi\/>/);assert.match(parts['word/footnotes.xml'],/<w:bidi w:val="0"\/>/);
});
