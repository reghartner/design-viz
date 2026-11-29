'use strict';
// Execute the actual registered release handlers with bounded geometry stubs.
// Packing and constraints below are the production pure commands, not replicas.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {readSource}=require('../tools/source-loader.cjs');
const plain=x=>JSON.parse(JSON.stringify(x));
function grid(){
 const C={};vm.createContext(C);for(const file of ['validator.js','engine.js','builder.workbench.js'])vm.runInContext(readSource(file),C);
 const handlers={},commits=[],feedback=[];
 Object.assign(C,{life:{listen(_el,type,fn){handlers[type]=fn;}},view:{},opts:{src:{value:'initial'}},rawDiagram:()=>({}),paint(){},fields(){},feedback:message=>feedback.push(message),persist:(_section,items)=>commits.push(plain(items))});
 C.cancel=()=>{C.drag=null;};
 const source=fs.readFileSync('src/layout.workbench.js','utf8');
 // Start before the production update callback on either side of this fix.
 const start=source.includes('  function updateGesture(ev)')?source.indexOf('  function updateGesture(ev)'):source.indexOf("  life.listen(view,'pointermove',function(ev)");
 vm.runInContext(source.slice(start,source.indexOf("  life.listen(view,'keydown'",start)),C);
 function begin(options={}){
  const items=[{x:0,y:0,w:8,h:8},{panel:'p',x:8,y:0,w:8,h:8}],rect={left:0,top:0};
  C.drag={grid:{getBoundingClientRect:()=>rect},items,next:items,key:'panel:p',section:0,pointer:7,text:'initial',x:0,y:0,left:0,top:0,cell:10,row:40,handle:{closest:()=>({})},...options};return rect;
 }
 const fire=(type,x,y,id=7)=>handlers[type]({pointerId:id,clientX:x,clientY:y,preventDefault(){},stopPropagation(){}});
 return {C,begin,fire,commits,feedback};
}
test('Standard first large drag and resize commit the release position with no intermediate move',()=>{
 const h=grid();h.begin();h.fire('pointerup',70,200);assert.equal(h.commits.length,1,'release-only move commits on its first attempt');assert.deepEqual(h.commits[0].find(x=>x.panel),{panel:'p',x:15,y:5,w:8,h:8});
 h.begin({resize:true});h.fire('pointerup',70,200);assert.deepEqual(h.commits[1].find(x=>x.panel),{panel:'p',x:8,y:0,w:15,h:13});
 h.begin({edge:'nw'});h.fire('pointerup',-60,-80);assert.deepEqual(h.commits[2].find(x=>x.panel),{panel:'p',x:2,y:0,w:14,h:8});
});
test('Standard final sample replaces earlier small movement and corrects a changed grid origin',()=>{
 const h=grid(),rect=h.begin();h.fire('pointermove',10,40);rect.top=-80;h.fire('pointerup',60,120);
 assert.deepEqual(h.commits[0].find(x=>x.panel),{panel:'p',x:14,y:5,w:8,h:8});
 h.begin();h.fire('pointerup',-80,0);const result=h.commits[1];assert.equal(result.find(x=>x.panel).x,0);assert.equal(result.find(x=>!x.panel).y,8,'colliding neighbour still packed below the dragged tile');
});
test('cancel, foreign pointer, source changes and boundary no-ops remain protected',()=>{
 const h=grid();h.begin();h.fire('pointerup',60,120,99);assert.ok(h.C.drag);h.fire('pointercancel',0,0,99);assert.ok(h.C.drag);h.fire('pointercancel',0,0);h.fire('pointerup',60,120);assert.equal(h.commits.length,0);
 h.begin();h.C.opts.src.value='replacement';h.fire('pointerup',60,120);assert.equal(h.commits.length,0);assert.match(h.feedback[0],/Source changed/);
 h.C.opts.src.value='initial';h.begin();h.fire('pointerup',0,0);assert.equal(h.commits.length,0);
 h.begin();h.fire('pointerup',99999,99999);assert.equal(h.commits[0].find(x=>x.panel).x,16);assert.equal(h.commits[0].find(x=>x.panel).y,500);
});
function explore(kind){
 const source=fs.readFileSync('src/viewer/explore.js','utf8'),C={},commits=[];vm.createContext(C);
 const r={x:20,y:20,w:300,h:200},w={state:{...r},rect:{...r}},gesture={w,kind,handle:{hasPointerCapture:()=>false},id:7,startX:0,startY:0,rect:{...r},before:{...r},token:{source:'initial'}};
 Object.assign(C,{gesture,stage:{offsetWidth:800,getBoundingClientRect:()=>({width:800})},canvasWindow:()=>false,canvasSizing:()=>null,constrain:(_w,r)=>r,scaledRect:(_w,r)=>r,paint:()=>{w.rect={...w.state};},playerWindow:{},shell:{classList:{remove(){}}},rememberRect(){},publish:token=>{commits.push({...w.state,source:token.source});return true;}});
 vm.runInContext(source.slice(source.indexOf('  function pointerMove(ev)'),source.indexOf('  function keyboard(ev')),C);
 vm.runInContext(source.slice(source.indexOf('  function finish(cancel)'),source.indexOf('  function gestureHandle(')),C);
 vm.runInContext(source.slice(source.indexOf('  function pointerEnd(ev)'),source.indexOf('  function pointerCancel(ev)')),C);
 return {C,commits,w,end:(x,y)=>C.pointerEnd({pointerId:7,buttons:0,clientX:x,clientY:y})};
}
test('Explore move and resize also consume release coordinates exactly once',()=>{
 for(const kind of ['move','resize']){const h=explore(kind);h.end(160,100);assert.equal(h.commits.length,1);assert.equal(h.commits[0].source,'initial');assert.equal(h.w.rect[kind==='move'?'x':'w'],kind==='move'?180:460);h.end(160,100);assert.equal(h.commits.length,1);}
});
