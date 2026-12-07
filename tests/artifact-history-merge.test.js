'use strict';
/* #1495 Artifacts built from a repo spec: the plain merge of the live history.json (with versions
   saved inside the artifact, #1449) and the versions generated from merged PRs on main.
   mergeArtifactHistory({live, git, limits}) -> {files, history, added, deleted} or {error}
   (src/workbench/artifact-versions.js, DOM-free).

   Contract matrix (rule -> test):
   M1 no live history: the output is the git versions, numbered from 1                -> T1
   M2 live entries are kept unchanged and never renumbered; only git versions newer (by at)
      than the newest live entry are appended, numbered after the last live one       -> T2
   M3 only new copies and history.json are written; live copies are not rewritten     -> T2
   M4 nothing newer: nothing is appended and the live history is unchanged             -> T3
   M5 limits as artifact Save (100 copies, 20 MB): the oldest copies are pruned first and
      deleted in the same publish; the newly added copies never                        -> T4
   M6 a live history.json this editor cannot extend is refused                         -> T5
   M7 no live history and a generated history pruned by the limits: the generated numbers are
      kept (never renumbered), so History still counts the removed versions            -> T6 */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const context={};
for(const name of ['document','window','localStorage','fetch'])Object.defineProperty(context,name,{get(){throw new Error('History merge accessed '+name);}});
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/workbench/artifact-versions.js'),'utf8'),context);
function merge(input){
  assert.equal(typeof context.mergeArtifactHistory,'function','src/workbench/artifact-versions.js must define mergeArtifactHistory (#1495)');
  return JSON.parse(JSON.stringify(context.mergeArtifactHistory(input)));
}
const MB=1024*1024,json=content=>({content,contentType:'application/json'});
const at=day=>'2026-11-'+String(day).padStart(2,'0')+'T10:00:00.000Z';
// Versions saved inside the artifact (#1449): user ids, Save notes, change counts.
const saved=(n,day,bytes=10)=>({n,at:at(day),by:'user-'+n,note:'Saved '+n,changes:{added:0,removed:0,modified:1},bytes});
// Generated from merged PRs: {at, note, author, text}, oldest first.
const pr=(day,number,text='{"v":'+day+'}')=>({at:at(day),note:'Change '+number+' (#'+number+')',author:'Riley Example',text});

test('T1 without a live history the output is the git versions',()=>{
  const git=[pr(1,11),pr(3,12),pr(5,13)];
  const out=merge({live:null,git});
  assert.deepEqual(out.history,{version:1,versions:git.map((v,i)=>({n:i+1,at:v.at,by:null,note:v.note,author:v.author,changes:null,bytes:Buffer.byteLength(v.text)}))});
  assert.deepEqual(Object.keys(out.files).sort(),['history.json','versions/1.spec.json','versions/2.spec.json','versions/3.spec.json']);
  git.forEach((v,i)=>assert.deepEqual(out.files['versions/'+(i+1)+'.spec.json'],json(v.text)));
  assert.deepEqual(JSON.parse(out.files['history.json'].content),out.history);
  assert.deepEqual(out.added,[1,2,3]);assert.deepEqual(out.deleted,[]);
});

test('T2 live Saves are kept unchanged and only newer git versions are appended after them',()=>{
  const live={version:1,versions:[saved(2,2),saved(3,4),saved(6,6)]};
  const before=JSON.parse(JSON.stringify(live));
  // Two PR versions are older than the newest live entry (day 6), one is the same instant, two are newer.
  const git=[pr(1,21),pr(5,22),pr(6,23),pr(7,24),pr(9,25)];
  const out=merge({live,git});
  assert.deepEqual(live,before,'the input is not modified');
  assert.deepEqual(out.history.versions.slice(0,3),before.versions,'every live entry is kept unchanged');
  assert.deepEqual(out.history.versions.slice(3).map(v=>[v.n,v.at,v.by,v.note,v.author]),[
    [7,at(7),null,'Change 24 (#24)','Riley Example'],[8,at(9),null,'Change 25 (#25)','Riley Example']]);
  assert.deepEqual(Object.keys(out.files).sort(),['history.json','versions/7.spec.json','versions/8.spec.json']);
  assert.deepEqual(out.files['versions/8.spec.json'],json(git[4].text));
  assert.deepEqual(out.added,[7,8]);assert.deepEqual(out.deleted,[]);
});

test('T3 when no git version is newer, nothing is appended',()=>{
  const live={version:1,versions:[saved(1,3),saved(2,8)]};
  const out=merge({live,git:[pr(1,31),pr(8,32)]});
  assert.deepEqual(out.history,live);
  assert.deepEqual(out.added,[]);assert.deepEqual(out.deleted,[]);
  assert.deepEqual(Object.keys(out.files),['history.json']);
  // An empty live history (a history.json with no versions) takes every git version.
  assert.deepEqual(merge({live:{version:1,versions:[]},git:[pr(1,33)]}).added,[1]);
});

test('T4 limits prune the oldest copies first and never the copies this merge adds',()=>{
  // 100 copies: adding two prunes the two oldest live ones.
  const live={version:1,versions:Array.from({length:100},(_,i)=>saved(i+1,1))};
  let out=merge({live,git:[pr(2,41),pr(3,42)]});
  assert.equal(out.history.versions.length,100);
  assert.deepEqual(out.deleted,[1,2]);assert.deepEqual(out.added,[101,102]);
  assert.equal(out.files['versions/1.spec.json'],null);assert.equal(out.files['versions/2.spec.json'],null);
  assert.deepEqual(out.history.versions.slice(0,98),live.versions.slice(2));
  // 20 MB: big live copies are pruned oldest first until the total fits.
  const big={version:1,versions:[saved(1,1,8*MB),saved(2,2,8*MB),saved(3,3,3*MB)]};
  out=merge({live:big,git:[pr(4,43,'x'.repeat(2*MB))]});
  assert.deepEqual(out.deleted,[1]);assert.deepEqual(out.history.versions.map(v=>v.n),[2,3,4]);
  // New copies that alone exceed the limits are all kept; every live copy goes first.
  out=merge({live:big,git:[pr(4,44,'a'.repeat(11*MB)),pr(5,45,'b'.repeat(11*MB))]});
  assert.deepEqual(out.deleted,[1,2,3]);assert.deepEqual(out.history.versions.map(v=>v.n),[4,5]);
  // The limits can be narrowed by the caller, as planArtifactSave allows.
  out=merge({live:{version:1,versions:[saved(1,1),saved(2,2)]},git:[pr(3,46)],limits:{copies:2}});
  assert.deepEqual(out.deleted,[1]);assert.deepEqual(out.history.versions.map(v=>v.n),[2,3]);
});

test('T5 a live history.json this editor did not write is refused',()=>{
  for(const live of [{version:2,versions:[]},{version:1,versions:[{n:'x'}]},{version:1}])
    assert.match(merge({live,git:[pr(1,51)]}).error,/history\.json/);
});

test('T6 without a live history a pruned generated history keeps its version numbers',()=>{
  // The generator kept the newest two of four versions (numbers 3 and 4).
  const git=[{n:3,...pr(3,63)},{n:4,...pr(4,64)}];
  const out=merge({live:null,git});
  assert.deepEqual(out.history.versions.map(v=>[v.n,v.note]),[[3,'Change 63 (#63)'],[4,'Change 64 (#64)']]);
  assert.deepEqual(Object.keys(out.files).sort(),['history.json','versions/3.spec.json','versions/4.spec.json']);
  assert.deepEqual(out.added,[3,4]);
  assert.equal(context.artifactHistoryRows(out.history).removed,2,'History counts the two pruned versions');
  // With live versions the git numbers are ignored: appended after the last live one.
  assert.deepEqual(merge({live:{version:1,versions:[saved(1,1)]},git}).added,[2,3]);
});
