'use strict';
/* #1450 Artifact Workbench history: DOM-free list rows, compare pairs and "since you last looked". */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const context={};
for(const name of ['document','window','localStorage','fetch'])Object.defineProperty(context,name,{get(){throw new Error('History planning accessed '+name);}});
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/workbench/artifact-versions.js'),'utf8'),context);
const plain=value=>JSON.parse(JSON.stringify(value));
const entry=(n,extra={})=>Object.assign({n,at:'2026-11-2'+n+'T09:00:00.000Z',by:'user-'+n,note:'',changes:{added:0,removed:0,modified:1},bytes:10},extra);
const history=(...versions)=>({version:1,versions});
const rows=value=>plain(context.artifactHistoryRows(value));
const pair=(...args)=>plain(context.artifactComparePair(...args));
const since=(...args)=>plain(context.artifactSinceLastLooked(...args));

test('History rows list stored versions newest first and count the pruned older ones',()=>{
  const out=rows(history(entry(3,{by:null,note:'Published outside the editor'}),entry(4,{note:'Rename'}),entry(5)));
  assert.deepEqual(out.rows.map(row=>row.n),[5,4,3]);
  assert.deepEqual(out.rows[1],entry(4,{note:'Rename'}));
  assert.equal(out.removed,2);
  assert.deepEqual(rows(history(entry(1),entry(2))).removed,0);
  assert.deepEqual(rows(null),{rows:[],removed:0},'no history.json yet');
  assert.equal(context.artifactHistoryRows({version:2,versions:[]}),null,'not a history this editor wrote');
});

test('choosing a version compares it with the stored version before it; any two compare oldest to newest',()=>{
  const versions=history(entry(3),entry(4),entry(7)).versions;
  assert.deepEqual(pair(versions,7),{from:4,to:7});
  assert.deepEqual(pair(versions,4),{from:3,to:4});
  assert.deepEqual(pair(versions,3),{from:null,to:3},'the oldest stored version has nothing before it');
  assert.deepEqual(pair(versions,7,3),{from:3,to:7});
  assert.deepEqual(pair(versions,3,7),{from:3,to:7});
  assert.equal(context.artifactComparePair(versions,5),null,'not a stored version');
  assert.equal(context.artifactComparePair(versions,4,4),null,'a version against itself');
});

test('"since you last looked": the first visit only remembers; a later visit offers newer versions until opened or dismissed',()=>{
  const versions=history(entry(3),entry(4),entry(5)).versions;
  assert.deepEqual(since(versions,null),{remember:5,banner:null},'first visit: remember, no banner');
  assert.deepEqual(since(versions,5),{remember:null,banner:null},'nothing newer');
  assert.deepEqual(since(versions,4),{remember:null,banner:{from:4,to:5,count:1,pruned:false}});
  assert.deepEqual(since(versions,3),{remember:null,banner:{from:3,to:5,count:2,pruned:false}});
});

test('"since you last looked" compares from the oldest stored version when the remembered one was pruned',()=>{
  const versions=history(entry(3),entry(4),entry(5)).versions;
  assert.deepEqual(since(versions,1),{remember:null,banner:{from:3,to:5,count:4,pruned:true}});
  // Only the newest is stored: nothing to compare, so remember it instead of offering a banner.
  assert.deepEqual(since(history(entry(9)).versions,2),{remember:9,banner:null});
});

test('"since you last looked" treats unusable remembered values as a first visit',()=>{
  const versions=history(entry(3),entry(4)).versions;
  for(const value of [undefined,'4',4.5,-1,0,99])assert.deepEqual(since(versions,value),{remember:4,banner:null},String(value));
  assert.deepEqual(since([],null),{remember:null,banner:null},'no versions yet');
});

/* Review ruling (cycle 1): the remembered version only moves forward. Every write is
   max(remembered, candidate): (a) opening any comparison remembers its newer version, (b)
   dismissing the banner remembers the newest stored version, (c) this viewer's Save remembers
   the version it created. After each write the banner is recomputed from the new value. */
test('the remembered version only moves forward',()=>{
  const remember=context.artifactRememberVersion;
  assert.equal(remember(null,5),5,'first write');
  assert.equal(remember(3,5),5);assert.equal(remember(5,3),5,'never back to an older version');assert.equal(remember(5,5),5);
  for(const unusable of [undefined,'4',4.5,-1,0,NaN])assert.equal(remember(unusable,4),4,String(unusable));
  for(const candidate of [null,undefined,'7',0,2.5])assert.equal(remember(5,candidate),5,'ignores '+String(candidate));
});

test('opening a comparison, dismissing the banner or saving moves the remembered version forward and recomputes the banner',()=>{
  const versions=history(entry(3),entry(4),entry(5),entry(6)).versions,remember=context.artifactRememberVersion;
  // A banner from 3 to 6 is pending.
  assert.deepEqual(since(versions,3).banner,{from:3,to:6,count:3,pruned:false});
  // (a) Opening 4 → 5 from History: remembered 5, the banner now offers only version 6.
  const opened=remember(3,5);assert.equal(opened,5);
  assert.deepEqual(since(versions,opened),{remember:null,banner:{from:5,to:6,count:1,pruned:false}});
  // Opening an older comparison afterwards keeps 5.
  assert.equal(remember(opened,4),5);
  // (c) This viewer saves version 7: remembered 7, no banner for their own Save.
  const saved=remember(opened,7),after=history(entry(3),entry(4),entry(5),entry(6),entry(7)).versions;
  assert.deepEqual(since(after,saved),{remember:null,banner:null});
  // (b) The banner that was pending before the Save is dismissed later: still 7, not 6.
  assert.equal(remember(saved,6),7);
});
