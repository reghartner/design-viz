'use strict';
/* #1460 Artifact Workbench history: change counts computed from the stored copies for entries
   whose changes are null or missing (for example a history an agent backfilled), with the same
   comparison the editor uses at Save. Display only; history.json is never written from viewing. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {readSource}=require('../tools/source-loader.cjs');
const context={URL,console};vm.createContext(context);
vm.runInContext(readSource('validator.js'),context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/workbench/artifact-versions.js'),'utf8'),context);
const plain=value=>JSON.parse(JSON.stringify(value));
const fixture=fs.readFileSync(path.join(__dirname,'../tools/browser-tests/fixtures/artifact-flowspec.json'),'utf8');
function copies(){
  const raw=JSON.parse(fixture),out={1:fixture};
  raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';out[2]=JSON.stringify(raw,null,2);
  raw.page.blocks[0].diagram.nodes.audit={title:'Audit log'};raw.page.blocks[0].diagram.rows[0].push('audit');out[3]=JSON.stringify(raw,null,2);
  return out;
}
const entry=(n,changes)=>Object.assign({n,at:'2026-11-2'+n+'T09:00:00.000Z',by:null,note:'',bytes:10},changes===undefined?{}:{changes});

test('entries without counts are compared with the stored version before them; the oldest has none',()=>{
  const versions=[entry(1,null),entry(2,null),entry(3)];
  assert.deepEqual(plain(context.artifactCountsNeeded(versions)),[{n:2,from:1},{n:3,from:2}]);
  // Stored counts are kept: nothing to compute for them.
  assert.deepEqual(plain(context.artifactCountsNeeded([entry(4,null),entry(5,{added:2,removed:0,modified:0}),entry(6,null)])),[{n:6,from:5}]);
  assert.deepEqual(plain(context.artifactCountsNeeded([entry(9,null)])),[],'only the oldest');
  assert.deepEqual(plain(context.artifactCountsNeeded([])),[]);
});

test('the counts are the editor\'s Save comparison of the two stored copies',()=>{
  const c=copies();
  assert.deepEqual(plain(context.artifactEntryChanges(entry(2,null),c[1],c[2])),{added:0,removed:0,modified:1});
  assert.deepEqual(plain(context.artifactEntryChanges(entry(3),c[2],c[3])),{added:1,removed:0,modified:1});
  // The same function the editor's Save uses.
  assert.deepEqual(plain(context.artifactEntryChanges(entry(3,null),c[2],c[3])),plain(context.artifactChangeCounts(c[2],c[3])));
});

test('stored counts are kept, and a missing or invalid copy leaves the row without counts',()=>{
  const c=copies(),stored={added:7,removed:1,modified:0};
  assert.deepEqual(plain(context.artifactEntryChanges(entry(2,stored),c[1],c[2])),stored,'stored counts win');
  assert.deepEqual(plain(context.artifactEntryChanges(entry(2,stored),null,null)),stored);
  assert.equal(context.artifactEntryChanges(entry(1,null),null,c[1]),null,'oldest: no earlier copy');
  assert.equal(context.artifactEntryChanges(entry(2,null),c[1],null),null,'missing copy');
  assert.equal(context.artifactEntryChanges(entry(2,null),'{"page": ',c[2]),null,'invalid earlier copy');
  assert.equal(context.artifactEntryChanges(entry(2,null),c[1],'not json'),null,'invalid copy');
});
