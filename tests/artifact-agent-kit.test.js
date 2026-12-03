'use strict';
/* #1463 Artifact agent kit: the files published beside an artifact Workbench page (agent/).
   The README names the db paths the page (#1464) uses, and validate.cjs works alone. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),
  path=require('node:path'),vm=require('node:vm'),{spawnSync,execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const kit=fs.mkdtempSync(path.join(os.tmpdir(),'artifact-agent-kit-'));
// The kit generator build.py --artifact uses, run on the runtime CI's build step wrote.
let generated=null;
try { execFileSync('python3',[path.join(root,'tools/artifact_agent_kit.py'),'--out',kit],{cwd:root,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024}); }
catch (error){ generated=error; }
const read=name=>{ assert.equal(generated,null,'tools/artifact_agent_kit.py --out failed'); return fs.readFileSync(path.join(kit,name),'utf8'); };

test('the kit holds the guide, the spec rules and the validator',()=>{
  assert.equal(generated,null,'tools/artifact_agent_kit.py --out failed');
  assert.deepEqual(fs.readdirSync(kit).sort(),['README.md','spec-contract.md','spec-edit.md','validate.cjs']);
  for(const name of fs.readdirSync(kit))assert.ok(read(name).length>1000,name+' is not empty');
});

test('the README names the db paths, fields and limit of the shared contract',()=>{
  const context={};vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,'src/workbench/artifact-agent-contract.js'),'utf8')+'\nthis.DB=ARTIFACT_AGENT_DB;',context);
  const db=context.DB,readme=read('README.md');
  assert.equal(db.collection,'flowview-agent');
  // Where the proposal goes and where the decision comes back.
  assert.ok(readme.includes('collection `'+db.collection+'`, doc_id `'+db.proposal+'`'),'proposal collection and doc_id');
  assert.ok(readme.includes('collection `'+db.collection+'`, doc_id `'+db.decision+'`'),'decision collection and doc_id');
  assert.ok(readme.includes('`'+db.collection+'/'+db.proposal+'`'),'proposal document path');
  assert.ok(readme.includes(String(db.maxBytes)+' bytes'),'size limit in bytes');
  assert.ok(readme.includes(db.maxBytes/1024+' KiB'),'size limit in KiB');
  assert.ok(readme.includes('ArtifactData tool'));
  assert.ok(readme.includes('`if_version`'),'pins if_version when replacing');
  // Proposal and decision fields, and the three decisions.
  for(const field of ['summary','spec','base','from','at','decision','text','findings','version','for'])
    assert.ok(readme.includes('| `'+field+'` |'),'field '+field);
  for(const decision of ['accepted','rejected','invalid'])
    assert.ok(readme.includes('- `'+decision+'`:'),'decision '+decision);
  // Files the agent must never publish itself.
  const never=readme.slice(readme.indexOf('## Never'));
  for(const name of ['`index.html`','`flowspec.json`','`history.json`','`versions/`'])assert.ok(never.includes(name),'never publish '+name);
  // Where the rules and the validator are.
  for(const name of ['agent/spec-edit.md','agent/spec-contract.md','agent/validate.cjs'])assert.ok(readme.includes('`'+name+'`'),name);
});

test('validate.cjs alone in an empty folder prints the same findings as tools/validate.js',()=>{
  assert.equal(generated,null,'tools/artifact_agent_kit.py --out failed');
  const alone=fs.mkdtempSync(path.join(os.tmpdir(),'artifact-agent-validate-'));
  fs.copyFileSync(path.join(kit,'validate.cjs'),path.join(alone,'validate.cjs'));
  const fixtures={'valid.json':'tools/browser-tests/fixtures/artifact-flowspec.json','lint.json':'tests/fixtures/lint-crowded.json',
    'invalid.json':'tests/fixtures/broken-edge-endpoint.json','not-json.json':null};
  for(const [name,source] of Object.entries(fixtures))
    fs.writeFileSync(path.join(alone,name),source?fs.readFileSync(path.join(root,source)):'{"page":');
  const run=(script,file)=>{
    const result=spawnSync(process.execPath,[script,file],{cwd:alone,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
    return {status:result.status,stdout:result.stdout,stderr:result.stderr};
  };
  for(const name of Object.keys(fixtures)){
    const expected=run(path.join(root,'tools/validate.js'),name),actual=run('validate.cjs',name);
    assert.deepEqual(actual,expected,name);
  }
  // The comparison is not vacuous: one fixture passes, the others report findings.
  assert.equal(run('validate.cjs','valid.json').status,0);
  assert.match(run('validate.cjs','valid.json').stdout,/valid\.json: 0 errors/);
  assert.match(run('validate.cjs','lint.json').stdout,/lint\.json: (lint|warn) /);
  const invalid=run('validate.cjs','invalid.json');
  assert.equal(invalid.status,1);assert.match(invalid.stdout,/invalid\.json: ERROR /);
  assert.equal(run('validate.cjs','not-json.json').status,1);
  // Nothing else was needed beside the validator.
  assert.deepEqual(fs.readdirSync(alone).sort(),['invalid.json','lint.json','not-json.json','valid.json','validate.cjs']);
});

/* #1475 An artifact holds only standalone specs (option B, Chuck 2026-12-02). The kit's
   validator refuses any spec that still imports or exports topology, even with its providers
   passed beside it, and names the flattening command (ARTIFACT_STANDALONE_REMEDY, the same text
   the page uses). The repository's tools/validate.js keeps its own behavior byte for byte.

   Contract matrix (fixture -> assertion, scoped -> broken implementation it rejects):
   1. Shared remedy. src/workbench/artifact-agent-contract.js run in a vm -> ARTIFACT_STANDALONE_REMEDY
      is a string naming both declarations, "standalone", "in the diagram's repository",
      python3 tools/build.py and local-imports.mjs -> page and kit texts kept in two places.
   2. Kit refusal. validate.cjs alone in a temp folder with checkout-nested.json; then with
      checkout-shared.json and platform.json beside it; then platform.json alone; then mixed.json
      (the flattened checkout-nested section first, the unresolved one second) -> exit 1 and the
      ERROR line of the refused file contains the contract remedy and neither --resolve-imports nor
      refresh-sources; for mixed.json the one ERROR names sections[1].diagram and none names
      sections[0] -> a kit validator that resolves providers passed beside the spec (0 errors
      for a spec the page refuses), checks only imports, checks only the first section, or keeps
      the repository-only remedy.
   3. Repository unchanged. tools/validate.js on checkout-nested.json alone and with its providers
      -> exact {status, stdout, stderr} of b2ccfae7 -> a change that leaks the artifact rule into
      the repository validator.
   4. README rule. agent/README.md, only the "## Send the proposal" section -> it says a proposal
      must be standalone, names topologyImports, topologyExports, local-imports.mjs and
      topologyProvenance and says to edit inlined structure in place -> a rule that is missing or
      sits only in an unrelated section.
   5. Docs. docs/build-entrypoints.md from "`--artifact` also writes" to "`build:viewer` emits"
      -> names local-imports.mjs, python3 tools/build.py, topologyProvenance, topologyExports,
      snapshot and "same commit" -> a publish recipe or backfill note without the flatten step. */
const TOPOLOGY=['examples/canon/topology/checkout-nested.json','examples/canon/topology/checkout-shared.json','examples/canon/topology/platform.json'];
function contractRemedy(){
  const context={};vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,'src/workbench/artifact-agent-contract.js'),'utf8')+
    '\nthis.REMEDY=typeof ARTIFACT_STANDALONE_REMEDY==="string"?ARTIFACT_STANDALONE_REMEDY:null;',context);
  return context.REMEDY;
}
const runIn=(cwd,script,files)=>{
  const result=spawnSync(process.execPath,[script,...files],{cwd,encoding:'utf8',timeout:60000,maxBuffer:16*1024*1024});
  return {status:result.status,stdout:result.stdout,stderr:result.stderr};
};

test('the shared contract holds the flatten remedy the page and the kit print',()=>{
  const remedy=contractRemedy();
  assert.equal(typeof remedy,'string','ARTIFACT_STANDALONE_REMEDY is defined in src/workbench/artifact-agent-contract.js');
  for(const words of ['topologyImports','topologyExports','standalone','in the diagram\'s repository','python3 tools/build.py','local-imports.mjs'])
    assert.ok(remedy.includes(words),words);
});

test('validate.cjs refuses a spec that still imports topology and names the flatten remedy, alone or with its providers',()=>{
  assert.equal(generated,null,'tools/artifact_agent_kit.py --out failed');
  const remedy=contractRemedy(),alone=fs.mkdtempSync(path.join(os.tmpdir(),'artifact-agent-flatten-'));
  fs.copyFileSync(path.join(kit,'validate.cjs'),path.join(alone,'validate.cjs'));
  const names=TOPOLOGY.map(file=>{const name=path.basename(file);fs.copyFileSync(path.join(root,file),path.join(alone,name));return name;});
  for(const files of [[names[0]],names]){
    const result=runIn(alone,'validate.cjs',files);
    assert.equal(result.status,1,files.join(' ')+': '+result.stdout);
    const line=result.stdout.split('\n').find(text=>text.startsWith('checkout-nested.json: ERROR '));
    assert.ok(line,'checkout-nested.json gets an ERROR line ('+files.join(' ')+'): '+result.stdout);
    assert.ok(typeof remedy==='string' && line.includes(remedy),'the ERROR line carries the contract remedy: '+line);
    assert.ok(!line.includes('--resolve-imports') && !line.includes('refresh-sources'),'no repository-only remedy: '+line);
  }
  /* Only the second section imports: the flattened checkout-nested section first, the
     unresolved one second. The refusal names sections[1] and nothing in sections[0]. */
  const flat=JSON.parse(execFileSync(process.execPath,[path.join(root,'tools/canon/local-imports.mjs'),path.join(root,TOPOLOGY[0]),
    path.join(root,'examples/canon/topology/registry.json')],{cwd:root,encoding:'utf8'}));
  const raw=JSON.parse(fs.readFileSync(path.join(root,TOPOLOGY[0]),'utf8'));
  flat.page.sections=[Object.assign({},flat.page.sections[0],{id:'snapshot',heading:'Flattened checkout'}),raw.page.sections[0]];
  assert.ok(!('topologyImports' in flat.page.sections[0].diagram) && !('topologyExports' in flat.page.sections[0].diagram),'sections[0] is flattened');
  assert.ok('topologyImports' in flat.page.sections[1].diagram,'sections[1] imports topology');
  fs.writeFileSync(path.join(alone,'mixed.json'),JSON.stringify(flat,null,2));
  const mixed=runIn(alone,'validate.cjs',['mixed.json']);
  assert.equal(mixed.status,1,mixed.stdout);
  const errors=mixed.stdout.split('\n').filter(text=>text.startsWith('mixed.json: ERROR '));
  assert.equal(errors.length,1,mixed.stdout);
  assert.ok(typeof remedy==='string' && errors[0]==='mixed.json: ERROR sections[1].diagram: '+remedy,errors[0]);
  assert.ok(!mixed.stdout.includes('sections[0]'),mixed.stdout);
  // A provider is refused too: flattening drops its topologyExports.
  const provider=runIn(alone,'validate.cjs',['platform.json']);
  assert.equal(provider.status,1,provider.stdout);
  assert.ok(typeof remedy==='string' && provider.stdout.includes('platform.json: ERROR ') && provider.stdout.includes(remedy),provider.stdout);
});

test('tools/validate.js in the repository keeps its output on an importing spec byte for byte',()=>{
  const nested=TOPOLOGY[0];
  assert.deepEqual(runIn(root,path.join(root,'tools/validate.js'),[nested]),{status:1,stderr:'',stdout:
    nested+': ERROR Topology checkout-nested section flow import checkout (checkout-shared export checkout): missing spec checkout-shared. '+
    'To load providers, pass --resolve-imports <repository folder or registry>, or in a connected folder run folder-agent.py refresh-sources --source-repo <repository>.\n'+
    nested+': 1 errors, 0 warnings\n'});
  assert.deepEqual(runIn(root,path.join(root,'tools/validate.js'),TOPOLOGY),{status:0,stderr:'',
    stdout:TOPOLOGY.map(file=>file+': 0 errors, 0 warnings\n').join('')});
});

test('the README says a proposal must be a standalone spec and how a snapshot is edited',()=>{
  const readme=read('README.md'),start=readme.indexOf('\n## Send the proposal\n');
  assert.ok(start>=0,'the README has a "## Send the proposal" section');
  const next=readme.indexOf('\n## ',start+1),section=readme.slice(start,next<0?readme.length:next);
  assert.match(section,/proposal[^.]*must be a standalone spec/,'the proposal rules say a proposal must be a standalone spec');
  for(const words of ['topologyImports','topologyExports','local-imports.mjs','topologyProvenance','in place'])
    assert.ok(section.includes(words),'the proposal rules name '+words);
});

test('the artifact publish recipe flattens imports and the history backfill resolves each version at its own commit',()=>{
  const docs=fs.readFileSync(path.join(root,'docs/build-entrypoints.md'),'utf8');
  const start=docs.indexOf('`--artifact` also writes `workbench/artifact.html`'),end=docs.indexOf('`build:viewer` emits');
  assert.ok(start>=0 && end>start,'the artifact section of docs/build-entrypoints.md');
  const section=docs.slice(start,end);
  for(const words of ['tools/canon/local-imports.mjs','python3 tools/build.py','topologyProvenance','topologyExports','snapshot','same commit'])
    assert.ok(section.includes(words),'the artifact section names '+words);
});
