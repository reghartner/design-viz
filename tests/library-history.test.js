'use strict';
/* #1495 Version history from merged PRs on main: the generator (tools/canon/history.mjs) that
   writes history.json and versions/<n>.spec.json for a spec from the git history of main, and the
   library pointer tools/canon/library.mjs publishes for the hosted Workbench.

   Contract matrix (rule -> test):
   R1 each merged PR on main that changed the spec is one version; direct commits, merges that did
      not change the spec and merges that are not pull requests are not versions      -> T1
   R2 at is the merge time, note is the PR title with its number, by is null, author is the merge
      commit's author name, the stored copy is the spec text at that merge            -> T1
   R3 a version the current validator rejects (after the compatibility upgrade) and every older
      version are dropped, even when older ones would validate                         -> T2
   R4 limits: at most 100 copies and 20 MB of copies, the oldest pruned first, numbers kept,
      the newest copy always kept                                                       -> T3
   R5 a spec with topology imports is stored standalone, resolved against its providers
      at the same merge; provider-only merges are not consumer versions                -> T4
   R6 library: one folder per canon.json diagram with history (history.json in the artifact
      format plus its copies); none for a diagram no merged PR changed; diagrams.json points
      at history.json only when it exists                                              -> T5
   R7 the CLI writes the same files for one spec (the build.py --artifact path)          -> T6
   R8 the generator owns its library output: a diagram removed from canon.json loses its
      history folder on the next run; a folder it did not write is refused             -> T7

   Test repositories use made-up authors and example.com addresses. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const ROOT=path.join(__dirname,'..');
const MODULE=path.join(ROOT,'tools/canon/history.mjs');

async function generator(){
  assert.ok(fs.existsSync(MODULE),'tools/canon/history.mjs (the #1495 history generator) is missing');
  const mod=await import(pathToFileURL(MODULE).href);
  for(const name of ['gitSpecVersions','publishLibraryHistory'])assert.equal(typeof mod[name],'function','history.mjs must export '+name);
  return mod;
}

const BASE_ENV=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_')));
function git(dir,args,{name='Pat Example',at='2026-01-01T00:00:00Z'}={}){
  return execFileSync('git',['-C',dir,...args],{encoding:'utf8',env:{...BASE_ENV,GIT_CONFIG_GLOBAL:os.devNull,GIT_CONFIG_NOSYSTEM:'1',
    GIT_AUTHOR_NAME:name,GIT_AUTHOR_EMAIL:'pat@example.com',GIT_COMMITTER_NAME:name,GIT_COMMITTER_EMAIL:'pat@example.com',
    GIT_AUTHOR_DATE:at,GIT_COMMITTER_DATE:at}});
}
const OWNER='group:default/team';
function ordersSpec(shop){
  return {page:{title:'Orders',blocks:[{heading:'Flow',diagram:{nodes:{shop:{title:shop},orders:{title:'Orders'}},rows:[['shop','orders']],edges:[{from:'shop',to:'orders'}]}}]}};
}
// Rejected by the validator: the edge names a node that is not placed.
function brokenSpec(){const spec=ordersSpec('Broken');spec.page.blocks[0].diagram.edges[0].to='nowhere';return spec;}
const text=spec=>JSON.stringify(spec,null,2)+'\n';

function repository(t,folders=['diagrams/team/orders']){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'flowview-history-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  git(dir,['init','-q','-b','main']);
  fs.writeFileSync(path.join(dir,'canon.json'),JSON.stringify({version:1,diagrams:folders.map(folder=>({folder,owner:OWNER}))},null,2));
  fs.writeFileSync(path.join(dir,'README.md'),'Example repository\n');
  git(dir,['add','canon.json','README.md']);git(dir,['commit','-q','-m','Initial commit']);
  let branch=0;
  return {
    dir,
    write(file,value){const target=path.join(dir,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,typeof value==='string'?value:text(value));},
    // A pull request: a branch with one commit, merged into main with GitHub's merge commit message.
    pr(number,title,files,{name='Pat Example',at}={}){
      const head='pr-'+(++branch);
      git(dir,['checkout','-q','-b',head,'main']);
      for(const [file,value] of Object.entries(files))this.write(file,value);
      git(dir,['add','-A']);git(dir,['commit','-q','-m',title],{name:'Branch Author',at});
      git(dir,['checkout','-q','main']);
      git(dir,['merge','--no-ff','-q','-m','Merge pull request #'+number+' from example/'+head,'-m',title,head],{name,at});
    },
    // A commit straight onto main (not a pull request).
    direct(message,files,at){
      for(const [file,value] of Object.entries(files))this.write(file,value);
      git(dir,['add','-A']);git(dir,['commit','-q','-m',message],{at});
    },
    // A merge that is not a pull request merge.
    localMerge(files,at){
      const head='local-'+(++branch);
      git(dir,['checkout','-q','-b',head,'main']);
      for(const [file,value] of Object.entries(files))this.write(file,value);
      git(dir,['add','-A']);git(dir,['commit','-q','-m','Local work'],{at});
      git(dir,['checkout','-q','main']);
      git(dir,['merge','--no-ff','-q','-m',"Merge branch '"+head+"'",head],{at});
    }
  };
}
const SPEC='diagrams/team/orders/orders.spec.json';
const ENTRY={id:'orders',owner:OWNER};
const strip=versions=>versions.map(({text,...entry})=>entry);

test('T1 each merged pull request that changed the spec is one version, with its title, merge time and author',async t=>{
  const {gitSpecVersions}=await generator(),repo=repository(t);
  repo.pr(11,'Add the orders flow',{[SPEC]:ordersSpec('Shop')},{name:'Riley Example',at:'2026-03-01T10:00:00Z'});
  repo.direct('Hotfix straight on main',{[SPEC]:ordersSpec('Shop (hotfix)')},'2026-03-02T10:00:00Z');
  repo.pr(12,'Rename the shop',{[SPEC]:ordersSpec('Storefront')},{name:'Sam Example',at:'2026-03-03T10:00:00Z'});
  repo.pr(13,'Unrelated docs',{'docs/notes.md':'Notes\n'},{at:'2026-03-04T10:00:00Z'});
  repo.localMerge({[SPEC]:ordersSpec('Local merge')},'2026-03-05T10:00:00Z');
  repo.pr(14,'Rename the shop again',{[SPEC]:ordersSpec('Web shop')},{name:'Riley Example',at:'2026-03-06T10:00:00Z'});
  const versions=await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY});
  assert.deepEqual(strip(versions).map(v=>[v.n,v.at,v.note,v.by,v.author,v.changes]),[
    [1,'2026-03-01T10:00:00.000Z','Add the orders flow (#11)',null,'Riley Example',null],
    [2,'2026-03-03T10:00:00.000Z','Rename the shop (#12)',null,'Sam Example',null],
    [3,'2026-03-06T10:00:00.000Z','Rename the shop again (#14)',null,'Riley Example',null]]);
  assert.deepEqual(versions.map(v=>JSON.parse(v.text).page.blocks[0].diagram.nodes.shop.title),['Shop','Storefront','Web shop']);
  for(const v of versions){
    assert.equal(typeof v.text,'string','each version carries its stored copy');
    assert.equal(v.bytes,Buffer.byteLength(v.text),'bytes is the UTF-8 size of the copy');
  }
  // The stored copy is the spec text exactly as merged.
  const merges=git(repo.dir,['log','--first-parent','--merges','--format=%H','main']).trim().split('\n');
  assert.equal(versions[2].text,git(repo.dir,['show',merges[0]+':'+SPEC]));
});

test('T2 a version the validator rejects, and everything older, is dropped',async t=>{
  const {gitSpecVersions}=await generator(),repo=repository(t);
  repo.pr(21,'First version',{[SPEC]:ordersSpec('Shop')},{at:'2026-04-01T10:00:00Z'});
  repo.pr(22,'Broken version',{[SPEC]:brokenSpec()},{at:'2026-04-02T10:00:00Z'});
  repo.pr(23,'Fixed version',{[SPEC]:ordersSpec('Fixed shop')},{at:'2026-04-03T10:00:00Z'});
  repo.pr(24,'Latest version',{[SPEC]:ordersSpec('Latest shop')},{at:'2026-04-04T10:00:00Z'});
  const versions=await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY});
  // #21 would validate, but history stops at the first rejected version going back in time.
  assert.deepEqual(versions.map(v=>[v.n,v.note]),[[1,'Fixed version (#23)'],[2,'Latest version (#24)']]);
  // A spec that is not JSON is rejected the same way.
  repo.pr(25,'Not JSON',{[SPEC]:'{ not json'},{at:'2026-04-05T10:00:00Z'});
  repo.pr(26,'Valid again',{[SPEC]:ordersSpec('Again')},{at:'2026-04-06T10:00:00Z'});
  assert.deepEqual((await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY})).map(v=>v.note),['Valid again (#26)']);
});

test('T3 limits keep at most the copy count and size, pruning the oldest and keeping numbers',async t=>{
  const {gitSpecVersions}=await generator(),repo=repository(t);
  for(let i=1;i<=4;i++)repo.pr(30+i,'Version '+i,{[SPEC]:ordersSpec('Shop '+i)},{at:'2026-05-0'+i+'T10:00:00Z'});
  const all=await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY});
  assert.deepEqual(all.map(v=>v.n),[1,2,3,4]);
  assert.deepEqual((await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY,limits:{copies:2}})).map(v=>[v.n,v.note]),
    [[3,'Version 3 (#33)'],[4,'Version 4 (#34)']]);
  const size=all[3].bytes+all[2].bytes;
  assert.deepEqual((await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY,limits:{bytes:size}})).map(v=>v.n),[3,4]);
  // The newest copy is kept even when it alone is over the size limit.
  assert.deepEqual((await gitSpecVersions({repo:repo.dir,spec:SPEC,ref:'main',entry:ENTRY,limits:{bytes:1}})).map(v=>v.n),[4]);
  // The default limits are the artifact Save limits: 100 copies and 20 MB.
  const {ARTIFACT_VERSION_LIMITS}=await import(pathToFileURL(MODULE).href);
  assert.deepEqual(ARTIFACT_VERSION_LIMITS && {copies:ARTIFACT_VERSION_LIMITS.copies,bytes:ARTIFACT_VERSION_LIMITS.bytes},{copies:100,bytes:20*1024*1024});
});

function providerSpec(api){
  return {page:{title:'Provider',blocks:[{heading:'Core',diagram:{nodes:{a:{title:api},b:{title:'Database'}},rows:[['a','b']],edges:[{from:'a',to:'b'}],
    topologyExports:{core:{nodes:['a','b'],edges:['a->b']}}}}]}};
}
function consumerSpec(local){
  return {page:{title:'Consumer',blocks:[{heading:'Uses core',diagram:{nodes:{local:{title:local}},rows:[['local']],edges:[],
    topologyImports:[{spec:'provider',export:'core',as:'shared'}]}}]}};
}

test('T4 a consumer version is stored standalone, resolved against its providers at the same merge',async t=>{
  const {gitSpecVersions}=await generator(),repo=repository(t,['diagrams/team/provider','diagrams/team/consumer']);
  const P='diagrams/team/provider/provider.spec.json',C='diagrams/team/consumer/consumer.spec.json';
  repo.pr(41,'Add provider and consumer',{[P]:providerSpec('API v1'),[C]:consumerSpec('Client')},{at:'2026-06-01T10:00:00Z'});
  repo.pr(42,'Provider only',{[P]:providerSpec('API v2')},{at:'2026-06-02T10:00:00Z'});
  repo.pr(43,'Rename the client',{[C]:consumerSpec('Web client')},{at:'2026-06-03T10:00:00Z'});
  const versions=await gitSpecVersions({repo:repo.dir,spec:C,ref:'main',entry:{id:'consumer',owner:OWNER}});
  assert.deepEqual(versions.map(v=>v.note),['Add provider and consumer (#41)','Rename the client (#43)']);
  const copies=versions.map(v=>JSON.parse(v.text).page.blocks[0].diagram);
  for(const diagram of copies){
    assert.equal(diagram.topologyImports,undefined,'stored copies are standalone');
    assert.ok(diagram.topologyProvenance,'imported structure is recorded in topologyProvenance');
  }
  // Each copy shows the provider as it was at that merge, not today's provider.
  assert.equal(copies[0].nodes['shared::a'].title,'API v1');
  assert.equal(copies[1].nodes['shared::a'].title,'API v2');
  assert.equal(copies[1].nodes.local.title,'Web client');
});

test('T5 the library gets one history folder per changed diagram, and diagrams.json points at it',async t=>{
  const {publishLibraryHistory}=await generator(),repo=repository(t,['diagrams/team/orders','diagrams/team/quiet']);
  const QUIET='diagrams/team/quiet/quiet.spec.json';
  // quiet arrives in a direct commit only: no merged PR ever changed it.
  repo.direct('Add quiet',{[QUIET]:ordersSpec('Quiet')},'2026-07-01T09:00:00Z');
  repo.pr(51,'Add orders',{[SPEC]:ordersSpec('Shop')},{name:'Riley Example',at:'2026-07-01T10:00:00Z'});
  repo.pr(52,'Rename the shop',{[SPEC]:ordersSpec('Storefront')},{name:'Sam Example',at:'2026-07-02T10:00:00Z'});
  const output=path.join(repo.dir,'workbench/library-history');
  await publishLibraryHistory({repo:repo.dir,registryPath:path.join(repo.dir,'canon.json'),output,ref:'main'});
  const history=JSON.parse(fs.readFileSync(path.join(output,'orders/history.json'),'utf8'));
  assert.equal(history.version,1);
  assert.deepEqual(history.versions.map(v=>[v.n,v.note,v.by,v.author,v.changes]),[[1,'Add orders (#51)',null,'Riley Example',null],[2,'Rename the shop (#52)',null,'Sam Example',null]]);
  for(const v of history.versions){
    assert.equal(v.text,undefined,'history.json holds no copies');
    const copy=fs.readFileSync(path.join(output,'orders/versions/'+v.n+'.spec.json'),'utf8');
    assert.equal(v.bytes,Buffer.byteLength(copy));
  }
  assert.equal(fs.existsSync(path.join(output,'quiet')),false,'no history for a diagram no merged PR changed');
  // library.mjs publishes the pointer beside diagrams.json only for a diagram that has history.json.
  const {publishLibrary}=await import(pathToFileURL(path.join(ROOT,'tools/canon/library.mjs')).href);
  const library=await publishLibrary({registryPath:path.join(repo.dir,'canon.json'),output:path.join(repo.dir,'workbench/diagrams.json')});
  const byId=Object.fromEntries(library.diagrams.map(entry=>[entry.id,entry]));
  assert.equal(byId.orders.history,'library-history/orders/history.json');
  assert.equal(Object.hasOwn(byId.quiet,'history'),false);
  // A rerun replaces the folder: stale copies do not survive.
  fs.writeFileSync(path.join(output,'orders/versions/99.spec.json'),'{}');
  await publishLibraryHistory({repo:repo.dir,registryPath:path.join(repo.dir,'canon.json'),output,ref:'main'});
  assert.deepEqual(fs.readdirSync(path.join(output,'orders/versions')).sort(),['1.spec.json','2.spec.json']);
});

test('T6 the CLI writes one spec history to a folder',async t=>{
  await generator();
  const repo=repository(t);
  repo.pr(61,'Add orders',{[SPEC]:ordersSpec('Shop')},{at:'2026-08-01T10:00:00Z'});
  repo.pr(62,'Rename the shop',{[SPEC]:ordersSpec('Storefront')},{at:'2026-08-02T10:00:00Z'});
  const out=path.join(repo.dir,'out');
  execFileSync(process.execPath,[MODULE,'spec',SPEC,'--repo',repo.dir,'--ref','main','--out',out],{encoding:'utf8'});
  const history=JSON.parse(fs.readFileSync(path.join(out,'history.json'),'utf8'));
  assert.deepEqual(history.versions.map(v=>v.note),['Add orders (#61)','Rename the shop (#62)']);
  assert.equal(fs.readFileSync(path.join(out,'versions/2.spec.json'),'utf8'),text(ordersSpec('Storefront')));
});

test('T7 library generation owns its output: a diagram removed from canon.json loses its history',async t=>{
  const {publishLibraryHistory}=await generator(),repo=repository(t,['diagrams/team/orders','diagrams/team/billing']);
  const BILLING='diagrams/team/billing/billing.spec.json';
  repo.pr(71,'Add orders and billing',{[SPEC]:ordersSpec('Shop'),[BILLING]:ordersSpec('Billing')},{at:'2026-09-01T10:00:00Z'});
  const output=path.join(repo.dir,'workbench/library-history'),registryPath=path.join(repo.dir,'canon.json');
  await publishLibraryHistory({repo:repo.dir,registryPath,output,ref:'main'});
  assert.ok(fs.existsSync(path.join(output,'orders/history.json')));
  assert.ok(fs.existsSync(path.join(output,'billing/history.json')));
  // billing leaves canon.json; its history must not stay published at its old address.
  fs.writeFileSync(registryPath,JSON.stringify({version:1,diagrams:[{folder:'diagrams/team/orders',owner:OWNER}]}));
  await publishLibraryHistory({repo:repo.dir,registryPath,output,ref:'main'});
  assert.equal(fs.existsSync(path.join(output,'billing')),false,'history of a removed diagram is gone');
  assert.ok(fs.existsSync(path.join(output,'orders/history.json')),'the remaining diagram keeps its history');
  // A non-empty folder the generator did not write is never cleared.
  const foreign=path.join(repo.dir,'foreign');
  fs.mkdirSync(foreign);fs.writeFileSync(path.join(foreign,'keep.txt'),'mine');
  await assert.rejects(publishLibraryHistory({repo:repo.dir,registryPath,output:foreign,ref:'main'}),/did not write/);
  assert.equal(fs.readFileSync(path.join(foreign,'keep.txt'),'utf8'),'mine');
});
