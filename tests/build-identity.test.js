'use strict';
/* #1517: every HTML page tools/build.py writes records the identity it was built with, and in a
   checkout with company/company.json tools/inject.py refuses a template built with identity off.

   Contract matrix (rule -> test):
   S1 upstream checkout (no company/company.json): build.py --artifact and --no-config --artifact
      stamp template/flowview.html, workbench/flowspec.html, workbench/status-colors.html and
      workbench/artifact.html with exactly one line-start
      <meta name="dv-build-identity" content="upstream"> right after <meta charset="utf-8">
      -> 'build.py stamps every HTML output: upstream, company, off'
   S2 company checkout: build.py --artifact stamps "company"; --no-config --artifact and
      FLOWVIEW_COMPANY_IDENTITY=off stamp "off" -> same test
   W1 --no-config in a company checkout prints the loud identity-off warning on stderr; in an
      upstream checkout it prints none -> same test
   R1 company checkout + off-stamped template: inject.py exits 1, names the rebuild command
      (python3 tools/build.py without --no-config) and the override flag, and writes nothing,
      also with --two-file (no page, no flowspec.json) -> 'inject.py refuses an identity-off template ...'
   R2 company checkout + off-stamped template + --allow-identity-off: injects -> same test
   R3 company checkout + company-stamped template: injects -> same test
   R4 company checkout + off-stamped template + FLOWVIEW_COMPANY_IDENTITY=off in inject.py's
      environment (the browser contracts' deliberate sample run): injects -> same test
   G1 (guard, passes today) no company/company.json + off-stamped template: injects as before
      -> 'without company config inject.py injects an off-stamped template as before'
   R5 company checkout + unstamped template (built before the stamp): refused like off, naming the
      missing stamp; --allow-identity-off injects -> 'inject.py refuses an identity-off template ...'
   G2 (guard, passes today) no company/company.json + unstamped template: injects as before
      -> 'without company config inject.py injects an off-stamped template as before' */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {copyCheckout}=require('./helpers/checkout-copy.js');

const PAGES=['template/flowview.html','workbench/flowspec.html','workbench/status-colors.html','workbench/artifact.html'];
const COMPANY={version:1,companyName:'Northwind Fixture',repository:'https://github.com/northwind-fixture/design-viz'};
const STAMP=/^<meta name="dv-build-identity" content="([^"]*)">/gm;
const SPEC={page:{title:'Identity probe'},nodes:{a:{label:'A'},b:{label:'B'}},rows:[['a','b']],edges:[{from:'a',to:'b'}]};

function scratch(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'flowview-build-identity-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  copyCheckout(root);
  return root;
}
function build(root,args=[],env={}){
  const result=spawnSync('python3',['tools/build.py',...args],{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:32*1024*1024,
    env:{...process.env,FLOWVIEW_COMPANY_IDENTITY:'',...env}});
  assert.equal(result.status,0,result.stdout+result.stderr);
  return result;
}
function stamps(root,file){
  const html=fs.readFileSync(path.join(root,file),'utf8');
  return {values:[...html.matchAll(STAMP)].map(match=>match[1]),afterCharset:html.indexOf('<meta charset="utf-8">\n<meta name="dv-build-identity"')>=0};
}
function assertStamped(root,identity,label){
  for(const file of PAGES){
    const found=stamps(root,file);
    assert.deepEqual(found.values,[identity],label+': '+file+' carries exactly one '+identity+' stamp');
    assert.ok(found.afterCharset,label+': '+file+' has the stamp right after <meta charset="utf-8">');
  }
}
const WARNING=/WARNING: IDENTITY OFF[\s\S]*company\/company\.json[\s\S]*python3 tools\/build\.py/;

test('build.py stamps every HTML output: upstream, company, off',t=>{
  const root=scratch(t);
  const upstream=build(root,['--artifact']);
  assertStamped(root,'upstream','upstream build');
  assert.doesNotMatch(upstream.stderr,WARNING);
  const sample=build(root,['--no-config','--artifact']);
  assertStamped(root,'upstream','upstream --no-config build');
  assert.doesNotMatch(sample.stderr,WARNING,'no company config, so no identity-off warning');

  fs.writeFileSync(path.join(root,'company/company.json'),JSON.stringify(COMPANY));
  build(root,['--artifact']);
  assertStamped(root,'company','company build');
  const off=build(root,['--no-config','--artifact']);
  assertStamped(root,'off','company checkout, --no-config');
  assert.match(off.stderr,WARNING,'--no-config in a company checkout warns loudly');
  build(root,['--template-only'],{FLOWVIEW_COMPANY_IDENTITY:'off'});
  assert.deepEqual(stamps(root,'template/flowview.html').values,['off'],'FLOWVIEW_COMPANY_IDENTITY=off stamps off');
});

function template(identity){
  return '<meta charset="utf-8">\n'+(identity?'<meta name="dv-build-identity" content="'+identity+'">\n':'')+
    '<title>Flowview</title>\n<script type="application/json" id="flowspec">\n{}\n</script>\n';
}
function inject(root,tpl,args=[],identity=''){
  const dir=fs.mkdtempSync(path.join(root,'inject-'));
  const spec=path.join(dir,'probe.spec.json'),input=path.join(dir,'template.html'),out=path.join(dir,'out','page.html');
  fs.mkdirSync(path.dirname(out));
  fs.writeFileSync(spec,JSON.stringify(SPEC));fs.writeFileSync(input,tpl);
  const result=spawnSync('python3',['tools/inject.py',spec,input,out,...args],{cwd:root,encoding:'utf8',timeout:120000,
    env:{...process.env,FLOWVIEW_COMPANY_IDENTITY:identity}});
  return {...result,out,written:fs.existsSync(out),specFile:fs.existsSync(path.join(path.dirname(out),'flowspec.json'))};
}

test('inject.py refuses an identity-off template in a company checkout unless --allow-identity-off',t=>{
  const root=scratch(t);
  fs.writeFileSync(path.join(root,'company/company.json'),JSON.stringify(COMPANY));
  for(const args of [[],['--two-file']]){
    const refused=inject(root,template('off'),args);
    assert.equal(refused.status,1,'refused '+args.join(' ')+': '+refused.stdout+refused.stderr);
    assert.match(refused.stderr,/identity off/i);
    assert.match(refused.stderr,/python3 tools\/build\.py/);
    assert.match(refused.stderr,/--no-config/);
    assert.match(refused.stderr,/--allow-identity-off/);
    assert.equal(refused.written,false,'no page written');
    assert.equal(refused.specFile,false,'no flowspec.json written');
  }
  const allowed=inject(root,template('off'),['--allow-identity-off']);
  assert.equal(allowed.status,0,allowed.stdout+allowed.stderr);
  assert.ok(fs.readFileSync(allowed.out,'utf8').includes('<title>Identity probe</title>'));
  const deliberate=inject(root,template('off'),[],'off');
  assert.equal(deliberate.status,0,'FLOWVIEW_COMPANY_IDENTITY=off: '+deliberate.stdout+deliberate.stderr);
  const unstamped=inject(root,template(null));
  assert.equal(unstamped.status,1,'unstamped refused: '+unstamped.stdout+unstamped.stderr);
  assert.match(unstamped.stderr,/no build identity stamp/);
  assert.match(unstamped.stderr,/python3 tools\/build\.py/);
  assert.equal(unstamped.written,false);
  const unstampedAllowed=inject(root,template(null),['--allow-identity-off']);
  assert.equal(unstampedAllowed.status,0,unstampedAllowed.stdout+unstampedAllowed.stderr);
  const company=inject(root,template('company'));
  assert.equal(company.status,0,company.stdout+company.stderr);
  assert.ok(company.written);
});

test('without company config inject.py injects an off-stamped template as before',t=>{
  const root=scratch(t);
  for(const identity of ['off','upstream',null]){
    const result=inject(root,template(identity));
    assert.equal(result.status,0,identity+': '+result.stdout+result.stderr);
    assert.ok(fs.readFileSync(result.out,'utf8').includes('<title>Identity probe</title>'));
  }
});
