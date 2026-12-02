'use strict';
/* #1449 Artifact Workbench: the DOM-free plan for one Save (version files, history and pruning). */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const context={};
for(const name of ['document','window','localStorage','fetch'])Object.defineProperty(context,name,{get(){throw new Error('Version planning accessed '+name);}});
vm.createContext(context);
const file=path.join(__dirname,'../src/workbench/artifact-versions.js');
if(fs.existsSync(file))vm.runInContext(fs.readFileSync(file,'utf8'),context);
const plan=input=>JSON.parse(JSON.stringify(context.planArtifactSave(input)));
const AT='2026-12-01T10:00:00.000Z',MB=1024*1024;
const entry=(n,bytes=10)=>({n,at:'2026-11-01T00:00:00.000Z',by:'u'+n,note:'',changes:null,bytes});
const history=(...versions)=>({version:1,versions});
const json=content=>({content,contentType:'application/json'});

test('the first Save of a freshly published diagram records it as version 1 and the edit as version 2',()=>{
  const out=plan({history:null,published:'{"a":1}',newest:null,text:'{"a":2}',note:'  Renamed  ',by:'user-1',at:AT,
    changes:{outside:null,edit:{added:0,removed:0,modified:1}}});
  assert.deepEqual(Object.keys(out.files).sort(),['flowspec.json','history.json','versions/1.spec.json','versions/2.spec.json']);
  assert.deepEqual(out.files['versions/1.spec.json'],json('{"a":1}'));
  assert.deepEqual(out.files['versions/2.spec.json'],json('{"a":2}'));
  assert.deepEqual(out.files['flowspec.json'],json('{"a":2}'));
  assert.deepEqual(JSON.parse(out.files['history.json'].content),out.history);
  assert.deepEqual(out.history,history(
    {at:AT,by:null,note:'Published outside the editor',changes:null,n:1,bytes:7},
    {at:AT,by:'user-1',note:'Renamed',changes:{added:0,removed:0,modified:1},n:2,bytes:7}));
  assert.equal(out.number,2);assert.deepEqual(out.added,[1,2]);assert.deepEqual(out.deleted,[]);
});

test('a Save on top of its own newest version writes only the next copy',()=>{
  const out=plan({history:history(entry(1),entry(2)),published:'B',newest:'B',text:'C',note:'',by:'user-2',at:AT});
  assert.deepEqual(Object.keys(out.files).sort(),['flowspec.json','history.json','versions/3.spec.json']);
  assert.deepEqual(out.history.versions.map(v=>v.n),[1,2,3]);
  assert.deepEqual(out.history.versions[2],{at:AT,by:'user-2',note:'',changes:null,n:3,bytes:1});
});

test('a flowspec.json republished from outside the editor becomes its own version before the edit',()=>{
  const out=plan({history:history(entry(4),entry(7)),published:'claude',newest:'older',text:'mine',by:'user-3',at:AT,
    changes:{outside:{added:1,removed:0,modified:0},edit:{added:0,removed:1,modified:0}}});
  assert.deepEqual(out.history.versions.map(v=>[v.n,v.by,v.note]),[[4,'u4',''],[7,'u7',''],[8,null,'Published outside the editor'],[9,'user-3','']]);
  assert.deepEqual(out.files['versions/8.spec.json'],json('claude'));
  assert.deepEqual(out.files['versions/9.spec.json'],json('mine'));
  assert.deepEqual(out.history.versions[2].changes,{added:1,removed:0,modified:0});
  // An unreadable newest copy is treated the same way: the loaded file is kept as a version.
  assert.deepEqual(plan({history:history(entry(1)),published:'P',newest:null,text:'T',at:AT}).added,[2,3]);
});

test('pruning keeps at most 100 copies, deleting the oldest in the same publish',()=>{
  const full=history(...Array.from({length:100},(_,i)=>entry(i+1)));
  const out=plan({history:full,published:'X',newest:'X',text:'Y',at:AT});
  assert.equal(out.history.versions.length,100);
  assert.deepEqual([out.history.versions[0].n,out.history.versions.at(-1).n],[2,101]);
  assert.equal(out.files['versions/1.spec.json'],null);assert.deepEqual(out.deleted,[1]);
  // Recording an outside publish as well adds two copies, so two go.
  const both=plan({history:full,published:'X',newest:'old',text:'Y',at:AT});
  assert.deepEqual(both.deleted,[1,2]);assert.deepEqual([both.history.versions[0].n,both.history.versions.at(-1).n],[3,102]);
});

test('pruning keeps the version copies within 20 MB, oldest first, and never deletes the newest',()=>{
  const out=plan({history:history(entry(1,9*MB),entry(2,9*MB),entry(3,2*MB)),published:'X',newest:'X',text:'Y',at:AT});
  assert.deepEqual(out.deleted,[1]);assert.deepEqual(out.history.versions.map(v=>v.n),[2,3,4]);
  // One copy above the cap stays: it is the newest.
  const big='x'.repeat(21*MB);
  const alone=plan({history:history(entry(1,2*MB)),published:'X',newest:'X',text:big,at:AT,limits:{publishBytes:64*MB}});
  assert.deepEqual(alone.history.versions.map(v=>v.n),[2]);assert.deepEqual(alone.deleted,[1]);
  assert.equal(alone.history.versions[0].bytes,21*MB);
});

test('the copies one Save adds are never pruned by that Save, even above 20 MB (review ruling)',()=>{
  const big='x'.repeat(18*MB),huge='x'.repeat(21*MB),limits={publishBytes:64*MB};
  // Older copies go first; the outside publish and the edit recorded by this Save both stay.
  const out=plan({history:history(entry(1,5*MB)),published:big,newest:'old',text:'Y',at:AT,limits});
  assert.deepEqual(out.history.versions.map(v=>[v.n,v.note]),[[2,'Published outside the editor'],[3,'']]);
  assert.deepEqual(out.added,[2,3]);assert.deepEqual(out.deleted,[1]);
  assert.deepEqual(out.files['versions/2.spec.json'],json(big));assert.equal(out.files['versions/1.spec.json'],null);
  // When this Save's own copies alone exceed 20 MB they are kept anyway.
  const alone=plan({history:null,published:huge,newest:null,text:'Y',at:AT,limits});
  assert.deepEqual(alone.history.versions.map(v=>v.n),[1,2]);assert.deepEqual(alone.added,[1,2]);
  assert.deepEqual(Object.keys(alone.files).sort(),['flowspec.json','history.json','versions/1.spec.json','versions/2.spec.json']);
  // The size one publish accepts still refuses such a Save before anything is published.
  assert.match(plan({history:null,published:huge,newest:null,text:'Y',at:AT}).error,/too large to save here/);
});

test('one publish never names more than 256 paths; the rest is pruned by later Saves',()=>{
  const many=history(...Array.from({length:400},(_,i)=>entry(i+1,1)));
  const out=plan({history:many,published:'X',newest:'X',text:'Y',at:AT});
  assert.equal(Object.keys(out.files).length,256);
  assert.equal(out.deleted.length,253);assert.equal(out.history.versions.length,401-253);
});

test('UTF-8 sizes count multi-byte characters, and a Save above the publish size is refused before publishing',()=>{
  assert.equal(context.artifactUtf8Bytes('aé€😀'),1+2+3+4);
  const out=plan({history:null,published:'é',newest:null,text:'€',at:AT});
  assert.deepEqual(out.history.versions.map(v=>v.bytes),[2,3]);
  const refused=plan({history:null,published:'x'.repeat(6*MB),newest:null,text:'y'.repeat(6*MB),at:AT});
  assert.match(refused.error,/too large to save here/);assert.equal(refused.files,undefined);
});

test('a history.json this editor did not write is refused rather than overwritten',()=>{
  for(const bad of [{versions:[]},{version:2,versions:[]},history({n:1}),history(entry(2),entry(1)),[]])
    assert.match(plan({history:bad,published:'X',newest:null,text:'Y',at:AT}).error,/not a version history/);
});
