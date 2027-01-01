const {test}=require('node:test'),assert=require('node:assert/strict');
require('../text-metrics.js');
const count=text=>text.trim()?text.trim().split(/\s+/u).length:0;
test('incremental word counts match full counts across mixed scripts, notes and whitespace edits',()=>{
 let source='عربي English[1]\n\tأهلًا  25% 🙂\u00a0نص',seed=83;
 const metrics=new MidadTextMetrics.TextMetrics(source),random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
 const edits=['كلمة',' another ','\n','\t','[٢]','🙂','', '\u00a0','x',' ، '];
 for(let i=0;i<4000;i++){
  const start=random(source.length+1),end=start+random(source.length-start+1),replacement=edits[random(edits.length)];
  const next=source.slice(0,start)+replacement+source.slice(end);
  assert.equal(metrics.replace(source,start,end,replacement,next),count(next));source=next;
 }
});
test('large transcript insertion does not change headings or footnote markers and preserves word totals',()=>{
 let source='# عنوان\n'+'كلام '.repeat(100000)+'نهاية[١]';
 const metrics=new MidadTextMetrics.TextMetrics(source);
 for(let i=0;i<100;i++){const at=source.length,replacement=' كلمة[2]',next=source+replacement;metrics.replace(source,at,at,replacement,next);source=next}
 assert.equal(metrics.words,100103);assert.ok(source.startsWith('# عنوان\n'));assert.ok(source.includes('نهاية[١]'));
});
test('edits to a long unspaced transcript retain a single word without scanning its prefix',()=>{
 let source='文'.repeat(1000000);const metrics=new MidadTextMetrics.TextMetrics(source);
 for(let i=0;i<100;i++){const next=source+'字';assert.equal(metrics.replace(source,source.length,source.length,'字',next),1);source=next}
});
