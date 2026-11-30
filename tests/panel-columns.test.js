'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {readSource}=require('../tools/source-loader.cjs');
function environment(){
 const C={CustomEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}}};vm.createContext(C);vm.runInContext(readSource('validator.js'),C);vm.runInContext(readSource('engine.js'),C);vm.runInContext(readSource('builder.workbench.js'),C);
 const doc={activeElement:null};
 function el(tag){const listeners={},attrs={},classes=new Set();return {tagName:tag,children:[],style:{width:'',minWidth:'',tableLayout:''},ownerDocument:doc,isConnected:true,
   classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)},matches:s=>s==='.'+this?.className || false,
   setAttribute:(k,v)=>attrs[k]=String(v),getAttribute:k=>attrs[k]??null,
   remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(c=>c!==this);this.parentNode=null;}},
   appendChild(c){if(c.parentNode)c.remove();this.children.push(c);c.parentNode=this;return c;},insertBefore(c){return this.appendChild(c);},replaceChildren(){this.children=[];},
   querySelector(s){return this.children.find(c=>s==='colgroup'?c.tagName==='colgroup':s==='.panel-column-resize'?c.className==='panel-column-resize':false)||null;},
   addEventListener(t,f){(listeners[t]??=[]).push(f);},removeEventListener(t,f){listeners[t]=(listeners[t]||[]).filter(x=>x!==f);},
   dispatchEvent(ev){(listeners[ev.type]||[]).slice().forEach(f=>f(ev));},fire(type,props={}){this.dispatchEvent({type,button:0,pointerId:1,clientX:100,preventDefault(){},stopPropagation(){},...props});},
   focus(){doc.activeElement=this;},getBoundingClientRect:()=>({width:120}),setPointerCapture(id){this.capture=id;},hasPointerCapture(id){return this.capture===id;},releasePointerCapture(){this.capture=null;}
 };}
 doc.createElement=el;doc.defaultView=el('window');
 function host(panel,options={}){const h=el('div'),table=el('table'),heads=[el('th'),el('th')];table.offsetWidth=240;table.getBoundingClientRect=()=>({width:240*(options.scale || 1)});heads.forEach((head,i)=>head.getBoundingClientRect=()=>({width:options.layout && !options.layout.ready?0:(parseFloat(table.querySelector('colgroup')?.children[i]?.style.width) || (i===1 && panel.columns[0].width) || options.width || 120)*(options.scale || 1)}));table.matches=s=>s==='.truth-table';
  table.querySelectorAll=s=>s==='thead th'?heads:[];h.querySelectorAll=s=>s==='table'?[table]:[];
  const mount=()=>C.mountPanelColumns(h,panel,{});mount();return {h,table,heads,mount,handle:i=>heads[i].querySelector('.panel-column-resize')};}
 return {C,doc,host};
}
const panel=()=>({id:'p',type:'truth-table',columns:[{id:'case',label:'Value'}],cases:[]});
test('reader pointer finish uses release coordinate, persists through rerenders and isolates hosts',()=>{
 const {C,host}=environment(),p=panel(),before=JSON.stringify(p),a=host(p),b=host(p),handle=a.handle(0);
 handle.fire('pointerdown');handle.fire('pointerup',{clientX:260});assert.equal(a.table.style.width,'400px');
 a.mount();assert.equal(a.table.style.width,'400px');assert.equal(a.handle(0),handle,'unchanged live headers keep their focusable control');
 assert.equal(b.table.style.width,'');assert.equal(JSON.stringify(p),before);
 assert.equal(a.h._panelColumnWidths.get(C.panelColumnKey('truth','case')),280);
 assert.notEqual(C.panelColumnKey('truth','case'),C.panelColumnKey('truth','column:case'));
});
test('one author commit per held keyboard gesture; cancel, rejection and cleanup restore widths',()=>{
 const {host,doc}=environment(),a=host(panel()),commits=[];
 a.h.addEventListener('panel-column-resize-start',ev=>{ev.detail.commit=values=>{commits.push({...values});return false;};});
 const handle=a.handle(1);handle.focus();handle.fire('keydown',{key:'ArrowRight'});handle.fire('keydown',{key:'ArrowRight'});
 assert.equal(commits.length,0);handle.fire('keyup',{key:'ArrowRight'});assert.equal(commits.length,1);assert.equal(a.table.style.width,'');
 handle.fire('pointerdown');handle.fire('pointermove',{clientX:450});handle.fire('pointercancel');assert.equal(a.table.style.width,'');assert.equal(commits.length,1);
 handle.fire('pointerdown');handle.fire('pointermove',{clientX:450});a.h._panelColumnsCleanup();handle.fire('pointerup',{clientX:450});assert.equal(commits.length,1);assert.equal(a.table.style.width,'');
 a.mount();assert.equal(doc.activeElement,handle);handle.fire('keydown',{key:'End'});handle.fire('keydown',{key:'Escape'});assert.equal(a.table.style.width,'');
});
test('saved defaults, limits, malformed input, and legacy column widths are deterministic',()=>{
 const {C,host}=environment(),p=panel();p.columnWidths={[C.panelColumnKey('truth','case')]:245};assert.equal(host(p).table.style.width,'365px');
 p.columnWidths={[C.panelColumnKey('truth','case')]:'999px'};assert.equal(host(p).table.style.width,'');
 const warnings=[];C.panelColumnWarnings({columnWidths:{x:0,y:Infinity,z:39,w:1601,good:120}},'p',warnings);assert.equal(warnings.length,4);
 C.panelColumnWarnings({columnWidths:[]},'p',warnings);assert.equal(warnings.length,5);
 assert.deepEqual(JSON.parse(JSON.stringify(C.panelDataColumns([{id:'a',width:175},{id:'b',width:'bad'}]))),[{key:'column:a',label:'a',width:175},{key:'column:b',label:'b',width:null}]);
 assert.equal(C.panelColumnClamp(-1),40);assert.equal(C.panelColumnClamp(9999),1600);
 const huge=host(panel(),{width:2000}).handle(0);assert.equal(huge.getAttribute('aria-valuenow'),'2000');assert.equal(huge.getAttribute('aria-valuemax'),'2000');
});
test('a table not laid out at mount waits for layout before painting saved and natural widths (#1443)',()=>{
 const {C,doc,host}=environment(),observers=[];
 doc.defaultView.ResizeObserver=class{constructor(cb){this.cb=cb;this.targets=[];observers.push(this);}observe(t){this.targets.push(t);}disconnect(){this.targets=[];this.off=true;}};
 const p=panel();p.columnWidths={[C.panelColumnKey('truth','case')]:245};
 const layout={ready:false},a=host(p,{layout,width:150});
 assert.equal(a.table.style.width,'','no fixed layout is painted from fallback widths');assert.equal(a.table.style.tableLayout,'');assert.equal(a.table.querySelector('colgroup'),null);
 assert.equal(observers.length,1);assert.ok(observers[0].targets.includes(a.table),'waits on the table itself');
 observers[0].cb([{target:a.table}]);assert.equal(a.table.style.width,'','a callback before layout keeps waiting');assert.ok(!observers[0].off);
 layout.ready=true;observers[0].cb([{target:a.table}]);
 assert.equal(a.table.style.width,'395px','unsaved column takes its measured 150px beside the saved 245px');assert.equal(a.table.style.tableLayout,'fixed');assert.ok(observers[0].off,'one-shot');
 const b=host(p,{layout:{ready:false}}),waiting=observers[observers.length-1];b.h._panelColumnsCleanup();assert.ok(waiting.off,'teardown cancels the wait');
});
test('all tabular panel modules declare stable columns, including live Proof and log details',()=>{
 const {C}=environment();for(const type of ['truth-table','table','grid','data-contract','live-status'])assert.equal(typeof C.PanelRegistry.get(type).dataColumns,'function',type);
 const def=C.PanelRegistry.get('live-status');
 function table(cls,labels,attrs={}){return {matches:s=>s==='.dv-live-tickets'||s===cls,getAttribute:k=>attrs[k]??null,querySelectorAll:()=>labels.map(textContent=>({textContent}))};}
 const ticket=def.dataColumns({},null,table('', ['Key','Title','State','Owner','Depends','PRs']));assert.deepEqual(Array.from(ticket.columns,c=>c.key),['key','title','state','owner','depends','prs']);
 const proof=def.dataColumns({},null,table('.dv-live-proof-table',['Carrier','5m window','Signals','Verdict','Link']));assert.deepEqual(Array.from(proof.columns,c=>c.key),['carrier','window','signals','verdict','link']);
 const log=def.dataColumns({},null,table('.dv-live-log-table',['Service','Count'],{'data-column-table':'["import:api","error"]','data-column-keys':'["service","count"]'}));assert.equal(log.key,'log:["import:api","error"]');assert.equal(log.columns[0].key,'service');
});

test('screen scale is removed from baseline measurements and final authored defaults',()=>{
 const {C,host}=environment(),p=panel(),a=host(p,{scale:2}),commits=[];
 assert.equal(a.table.style.width,'');a.h.addEventListener('panel-column-resize-start',ev=>{ev.detail.commit=values=>{commits.push({...values});return true;};});
 a.handle(0).fire('pointerdown');a.handle(0).fire('pointerup',{clientX:200});assert.equal(commits[0][C.panelColumnKey('truth','case')],170);
 assert.equal(Object.keys(commits[0]).length,1,'unchanged columns retain their authored and step-specific fallback');
});
test('stationary clicks do not round automatic widths or clamp untouched legacy columns',()=>{
 const {C,host}=environment(),p=panel();p.columns[0].width=32;const a=host(p,{width:120.5}),commits=[];
 assert.equal(a.handle(1).getAttribute('aria-valuenow'),'32');assert.equal(a.handle(1).getAttribute('aria-valuemin'),'32');
 a.h.addEventListener('panel-column-resize-start',ev=>{ev.detail.commit=values=>{commits.push({...values});return true;};});
 for(const i of [0,1]){a.handle(i).fire('pointerdown');a.handle(i).fire('pointerup');}
 assert.equal(commits.length,0);assert.equal(a.table.style.width,'');assert.equal(a.table.querySelector('colgroup'),null);
 a.handle(0).fire('keydown',{key:'ArrowRight'});a.handle(0).fire('keyup',{key:'ArrowRight'});
 assert.deepEqual(Object.keys(commits[0]),[C.panelColumnKey('truth','case')]);assert.equal(a.table.style.width,'163px');
});
test('contract column defaults use the same sanitized resolved content as rendering',()=>{
 const {C}=environment(),def=C.PanelRegistry.get('data-contract'),table={matches:s=>s==='.dcontract-table'};
 for(const invalid of ['240',-1,Infinity,{},null]){
  const p={fieldWidth:invalid,columns:[{id:'x',width:20}]},result=def.dataColumns(p,{fieldWidth:invalid},table);
  assert.equal(result.columns[0].width,180);assert.equal(result.columns[1].width,160);
 }
 const result=def.dataColumns({fieldWidth:210,columns:[{id:'declared'}]},{fieldWidth:'240',columns:null},table);
 assert.equal(result.columns[0].width,210);assert.equal(result.columns[1].key,'column:declared');
});
test('log field reuse has stable role and occurrence identities',()=>{
 const {C}=environment(),keys=Array.from(C.liveStatusLogColumnKeys({labelField:'n',valueField:'n',columns:[{field:'n'},{field:'n'}]}));
 assert.equal(new Set(keys).size,4);assert.deepEqual(keys.map(JSON.parse),[['label','n'],['value','n'],['extra','n',0],['extra','n',1]]);
});
test('pending live refresh is released after resize commit or cancel, and discarded on teardown',()=>{
 const {host}=environment(),a=host(panel());let paints=0;
 a.handle(0).fire('pointerdown');assert.equal(a.h._panelColumnsBusy(),true);a.h._panelColumnsPending=()=>paints++;
 a.handle(0).fire('pointerup',{clientX:180});assert.equal(paints,1);assert.equal(a.h._panelColumnsBusy(),false);
 a.handle(0).fire('pointerdown');a.h._panelColumnsPending=()=>paints++;a.handle(0).fire('pointercancel');assert.equal(paints,2);
 a.handle(0).fire('pointerdown');a.h._panelColumnsPending=()=>paints++;a.h._panelColumnsCleanup();assert.equal(paints,2);
});

test('numeric setup edits and clear reconcile live defaults atomically without changing generated columns',()=>{
 const {C}=environment(),key=(table,col)=>C.panelColumnKey(table,col);
 const raw={nodes:{},rows:[[]],panels:[{id:'t',type:'table',columns:[{id:'a',label:'A'},{id:'b',width:90}],columnWidths:{[key('table','column:a')]:210,[key('table','column:b')]:180,[key('table','change')]:120}}]};
 const path=['panels',0],original=JSON.stringify(raw,null,2),p=raw.panels[0];
 const displayed=C.panelColumnEditorValue(p,'columns',p.columns);assert.equal(displayed[0].width,210);assert.equal(displayed[1].width,180);
 const renamed=JSON.parse(JSON.stringify(displayed));renamed[0].label='Renamed';
 const rename=C.planPanelColumnField(original,raw,path,'columns',JSON.stringify(renamed));const renamePanel=JSON.parse(rename.text).panels[0];
 assert.equal(renamePanel.columns[0].width,undefined);assert.equal(renamePanel.columns[1].width,90);assert.deepEqual(renamePanel.columnWidths,p.columnWidths);
 const edited=JSON.parse(JSON.stringify(displayed));edited[0].width=260;
 const plan=C.planPanelColumnField(original,raw,path,'columns',JSON.stringify(edited)),after=JSON.parse(plan.text).panels[0];
 assert.equal(after.columns[0].width,260);assert.equal(after.columns[1].width,90);assert.deepEqual(after.columnWidths,{[key('table','column:b')]:180,[key('table','change')]:120});
 delete edited[0].width;const clear=C.planPanelColumnField(original,raw,path,'columns',JSON.stringify(edited));
 assert.equal(JSON.parse(clear.text).panels[0].columns[0].width,undefined);assert.equal(JSON.parse(clear.text).panels[0].columnWidths[key('table','column:a')],undefined);
 assert.equal(JSON.stringify(raw,null,2),original);
});
test('Contract Setup clear removes only its global default and leaves all states untouched',()=>{
 const {C}=environment(),first=C.panelColumnKey('contract','field'),other=C.panelColumnKey('contract','column:x');
 const raw={nodes:{},rows:[[]],panels:[{id:'c',type:'data-contract',fieldWidth:180,columns:[{id:'x',width:120}],columnWidths:{[first]:240,[other]:200},initial:{fieldWidth:190}}],steps:[{panels:{c:{fieldWidth:210,note:'Keep'}}},{panels:{c:{fieldWidth:220}}}]};
 const text=JSON.stringify(raw),plan=C.planPanelColumnField(text,raw,['panels',0],'fieldWidth',null),out=JSON.parse(plan.text);
 const expected={...raw.panels[0],columnWidths:{[other]:200}};delete expected.fieldWidth;
 assert.deepEqual(out.panels[0],expected);assert.deepEqual(out.steps,raw.steps);
 assert.equal(C.panelColumnEditorValue(raw.panels[0],'fieldWidth',210),240);
 const initialColumns=[{id:'x',width:175}],displayed=C.panelColumnEditorValue(raw.panels[0],'columns',initialColumns);displayed[0].label='Initial label';
 assert.equal(C.panelColumnStoredValue(raw.panels[0],'columns',displayed,initialColumns)[0].width,175);
});
