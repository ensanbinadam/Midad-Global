/* Midad — SPDX-License-Identifier: GPL-3.0-only */
/* The document stays complete. Only its visible text is rendered in the DOM. */
'use strict';
globalThis.MidadEditor=Object.freeze({create(textarea){
 const {EditorState,EditorSelection,Compartment,EditorView,Decoration,ViewPlugin,keymap,drawSelection,dropCursor,placeholder,defaultKeymap,history,historyKeymap}=MidadEditorCore;
 const listeners=new Map(),editable=new Compartment();let cached=textarea.value,readOnly=false,programmatic=0;
 const emit=(type,event)=>{for(const listener of listeners.get(type)||[])listener(event)};
 // Native dir=auto on each displayed paragraph also informs bidi cursor movement.
 const directions=ViewPlugin.fromClass(class{
  constructor(view){this.decorations=this.build(view)}
  update(update){if(update.docChanged||update.viewportChanged)this.decorations=this.build(update.view)}
  build(view){const starts=new Set();for(const range of view.visibleRanges){let line=view.state.doc.lineAt(range.from);while(line.from<=range.to){starts.add(line.from);if(line.to===view.state.doc.length)break;line=view.state.doc.lineAt(line.to+1)}}return Decoration.set([...starts].sort((a,b)=>a-b).map(from=>Decoration.line({attributes:{dir:'auto'}}).range(from)))}
 },{decorations:plugin=>plugin.decorations});
 const extensions=()=>[
  EditorState.lineSeparator.of('\n'), // Keep CR and CRLF verbatim in existing backups.
  EditorState.allowMultipleSelections.of(false),EditorView.lineWrapping,EditorView.perLineTextDirection.of(true),directions,
  editable.of([EditorState.readOnly.of(readOnly),EditorView.editable.of(!readOnly)]),
  history(),keymap.of([...defaultKeymap,...historyKeymap]),drawSelection(),dropCursor(),placeholder(textarea.placeholder),
  EditorView.contentAttributes.of({id:textarea.id,role:'textbox','aria-multiline':'true','aria-label':textarea.getAttribute('aria-label')||'',spellcheck:'true',autocapitalize:'sentences'}),
  EditorView.updateListener.of(update=>{
   if(update.docChanged){
    const changes=[];update.changes.iterChanges((from,to,_fromB,_toB,inserted)=>changes.push({start:from,end:to,replacement:inserted.toString()}));
    const edits=[];
    for(const change of changes.reverse()){const source=cached;cached=source.slice(0,change.start)+change.replacement+source.slice(change.end);edits.push({...change,source,value:cached})}
    if(!programmatic)emit('input',{type:'input',edits});
   }
   if(update.selectionSet)emit('select',{type:'select'});
  })
 ];
 const view=new EditorView({state:EditorState.create({doc:cached,extensions:extensions()}),parent:textarea.parentNode});
 view.dom.classList.add('midad-editor');view.dom.style.fontSize=textarea.style.fontSize;textarea.remove();
 const transact=spec=>{programmatic++;try{view.dispatch(spec)}finally{programmatic--}};
 const api={view,style:view.dom.style,
  get value(){return cached},set value(value){value=String(value);if(value!==cached)transact({changes:{from:0,to:view.state.doc.length,insert:value}})},
  // Loading another document starts a separate undo history.
  load(value){cached=String(value);view.setState(EditorState.create({doc:cached,extensions:extensions()}))},
  get selectionStart(){return view.state.selection.main.from},get selectionEnd(){return view.state.selection.main.to},
  setSelectionRange(start,end,direction){const length=view.state.doc.length;start=Math.max(0,Math.min(length,start));end=Math.max(start,Math.min(length,end));transact({selection:EditorSelection.single(direction==='backward'?end:start,direction==='backward'?start:end),scrollIntoView:view.hasFocus})},
  setRangeText(value,start,end,mode='preserve'){
   value=String(value);const old=view.state.selection.main,delta=value.length-(end-start),after=start+value.length;
   const map=pos=>pos<=start?pos:pos>=end?pos+delta:after;
   const anchor=mode==='start'?start:mode==='end'?after:mode==='select'?start:map(old.anchor),head=mode==='start'?start:mode==='end'||mode==='select'?after:map(old.head);
   transact({changes:{from:start,to:end,insert:value},selection:EditorSelection.single(anchor,head)});
  },
  get readOnly(){return readOnly},set readOnly(value){readOnly=!!value;transact({effects:editable.reconfigure([EditorState.readOnly.of(readOnly),EditorView.editable.of(!readOnly)])});view.contentDOM.setAttribute('aria-readonly',String(readOnly))},
  get scrollTop(){return view.scrollDOM.scrollTop},set scrollTop(value){view.scrollDOM.scrollTop=value},get scrollHeight(){return view.scrollDOM.scrollHeight},
  focus(){view.focus()},scrollIntoView(options){view.dom.scrollIntoView(options)},refresh(){view.requestMeasure()},
  addEventListener(type,listener){if(type==='input'||type==='select'){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(listener)}else view.contentDOM.addEventListener(type,listener)}
 };
 return api;
}});
