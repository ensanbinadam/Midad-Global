/* مداد — برمجة تشات جي بي تي | SPDX-License-Identifier: GPL-3.0-only */
/* Small pure helpers shared by live microphone and file insertion. */
'use strict';
(() => {
 const closing=/^[\s،؛:.!؟!?»\]\)\}]/u;
 const opening=/[\s«\[\(\{]$/u;
 function compose(source,start,end,text){
  const left=source.slice(0,start),right=source.slice(end);
  const prefix=text&&left&&!opening.test(left)&&!closing.test(text)?' ':'';
  const suffix=text&&right&&!/\s$/u.test(text)&&!closing.test(right)&&!opening.test(text)?' ':'';
  const replacement=prefix+text+suffix;
  return {replacement,end:start+replacement.length,caret:start+prefix.length+text.length}
 }
 function deleteWord(text,caret){
  const before=text.slice(0,caret);let last=null;
  for(const m of before.matchAll(/\[[0-9٠-٩۰-۹]+\]|[\p{L}\p{M}\p{N}]+(?:['’_-][\p{L}\p{M}\p{N}]+)*/gu))
    if(!/^\[[0-9٠-٩۰-۹]+\]$/.test(m[0]))last=m;
  if(!last)return null;
  let start=last.index,end=start+last[0].length;
  const punctuation=before.slice(end).match(/^[،؛:.!؟!?]+/u);if(punctuation)end+=punctuation[0].length;
  // Keep a heading prefix, line breaks and all footnote markers.
  if(start>0&&/[ \t]/.test(text[start-1])&&!/(?:^|\n)#{1,2}[ \t]+$/u.test(text.slice(0,start)))while(start>0&&/[ \t]/.test(text[start-1]))start--;
  while(end<caret&&/[ \t]/.test(text[end]))end++;
  return {start,end,caret:Math.max(start,caret-(end-start))}
 }
 globalThis.MidadLive=Object.freeze({compose,deleteWord});
})();
