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
