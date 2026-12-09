'use strict';
/* Company identity from the fork-owned company/company.json: repository links,
   company labels and brand come from configuration, never from source edits.
   Without the file (or with build.py --no-config) outputs are unchanged.

   Contract matrix, #873 PR 1: the company repository travels in the agent context.
   Source: issue #873 ("names the address from the kit's agent context") and Chuck's
   ruling of 2026-11-02 ("Ship repository from company/company.json in the kit's agent
   context"). CONNECT.md rule text rows A1-A11 live in tests/agent-instructions.test.js.

   row | fixture | assertion (scoped) | rejects
   C1 context carries repository | CONFIG with repository '…/acme/design-viz.git' | loader.
      companyAgentContext() deepEqual {repository:'https://github.com/acme/design-viz',
      backstage} | omitting it, or the raw unnormalized '.git' value
   C2 CONNECT.md names the configured address | same config; assembled agent-chat.js,
      external+embedded x pilotCapture true/false | the 'New exporting diagram:' paragraph names
      "https://github.com/acme/design-viz", its only URL is that address, and it has no
      reghartner address | an upstream-hardcoded address, or one naming both repositories
   C3 shipped kit carries repository | branded tools/build.py | kit
      tools/company-agent-context.json deepEqual {backstage, repository}; packet metadata
      companyContext from checkout and extracted kit deepEqual the same | a kit export that
      filters repository out
   C4 identity off falls back to upstream | FLOWVIEW_COMPANY_IDENTITY=off, same combinations |
      context {} and the rule paragraph names "https://github.com/reghartner/design-viz", its
      only URL is that address, and it has no acme address | a stale company address, or a
      contradictory paragraph naming both repositories
   Guards (pass today): no company.json -> {}; site-only config -> {site} (no repository key);
   --no-config build ships no context file. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {copyCheckout,kitFiles}=require('./helpers/checkout-copy.js');
const ROOT=path.join(__dirname,'..');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const CONFIG={version:1,companyName:'Acme',repository:'https://github.com/acme/design-viz.git',revision:'release/2',brand:'brand.json',
  backstage:{baseUrl:'https://portal.acme.example/developer///'}};
const BRAND={logo:'acme.png',primaryColor:'#123456',secondaryColor:'#fff'};

// A loader whose own checkout is a scratch copy of src/, so its company/ is ours.
function scratchLoader(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'flowview-company-identity-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.cpSync(path.join(ROOT,'src'),path.join(root,'src'),{recursive:true});
  fs.mkdirSync(path.join(root,'tools'));fs.mkdirSync(path.join(root,'company'));
  fs.copyFileSync(path.join(ROOT,'tools/source-loader.cjs'),path.join(root,'tools/source-loader.cjs'));
  const write=(name,value)=>fs.writeFileSync(path.join(root,'company',name),typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value));
  return {root,write,loader:require(path.join(root,'tools/source-loader.cjs'))};
}
function brandConfig(source){
  const context={};vm.runInNewContext(source,context);return JSON.parse(JSON.stringify(context.FLOWVIEW_COMPANY_BRAND_CONFIG));
}

test('without company.json every marked source assembles exactly as upstream text',t=>{
  const {loader}=scratchLoader(t),real=require('../tools/source-loader.cjs');
  assert.equal(loader.companyConfig(),null);
  assert.deepEqual(loader.companyAgentContext(),{});
  for(const file of ['canon.workbench.js','library.workbench.js','welcome.workbench.js','workbench/inspector.js','workbench/onboarding.js','company-brand.config.js']){
    const source=loader.readSource(file);
    assert.equal(source.includes('/*@company:'),false,file);
    assert.equal(source,fs.readFileSync(path.join(ROOT,'src',file),'utf8').replace(/\r\n?/g,'\n').trimEnd().replace(/\/\*@company:[a-z-]+\*\//g,''),file);
    if(!real.companyConfig())assert.equal(source,real.readSource(file),file);
  }
  assert.match(loader.readSource('canon.workbench.js'),/summary\.textContent='Company repository'/);
  assert.match(loader.readSource('workbench/inspector.js'),/frow\('Company service',picker\)/);
  assert.match(loader.readSource('workbench/inspector.js'),/'https:\/\/github\.com\/reghartner\/design-viz\/blob\/main\/docs\/tour\.md'/);
  assert.match(loader.readSource('welcome.workbench.js'),/'Use the repository root, such as https:\/\/github\.com\/your-team\/design-viz\.'/);
  assert.deepEqual(brandConfig(loader.readSource('company-brand.config.js')),
    {companyName:'YOUR COMPANY',logo:'YC',primaryColor:'#6750A4',secondaryColor:'#FFFFFF'});
});

test('company.json replaces the labels, repository links and brand in assembled sources',t=>{
  const {loader,write}=scratchLoader(t);
  write('company.json',CONFIG);write('brand.json',BRAND);write('acme.png',PNG);
  const config=loader.companyConfig();
  assert.equal(config.repository,'https://github.com/acme/design-viz');
  assert.equal(config.revision,'release/2');
  assert.deepEqual(config.backstage,{baseUrl:'https://portal.acme.example/developer'});
  // C1, C2: the normalized repository reaches the agent context and the CONNECT.md rule.
  assert.deepEqual(loader.companyAgentContext(),{repository:'https://github.com/acme/design-viz',backstage:config.backstage});
  const canonRule=()=>{
    const chat={};vm.runInNewContext(loader.readSource('workbench/agent-chat.js'),chat);
    return ['external','embedded'].flatMap(mode=>[false,true].map(pilot=>{
      const rules=chat.folderAgentInstructions('Story','mixed',false,{sessionId:'session',connectionId:'connection'},mode,pilot)
        .split('\n\n').filter(paragraph=>paragraph.startsWith('New exporting diagram:'));
      assert.equal(rules.length,1,mode+' pilot='+pilot);return rules[0];
    }));
  };
  const urls=rule=>rule.match(/https?:\/\/[^\s"]+/g)||[];
  for(const rule of canonRule()){
    assert.ok(rule.includes('The company Flowview repository that holds canon.json is "https://github.com/acme/design-viz".'));
    assert.deepEqual(urls(rule),['https://github.com/acme/design-viz']);
    assert.doesNotMatch(rule,/reghartner/);
  }
  assert.deepEqual(config.brand,{companyName:'Acme',logo:'data:image/png;base64,'+PNG.toString('base64'),primaryColor:'#123456',secondaryColor:'#fff'});
  const canon=loader.readSource('canon.workbench.js');
  assert.match(canon,/summary\.textContent="Acme repository"/);
  assert.match(canon,/new Error\("Acme repository unavailable\. Use the local portal/);
  assert.match(loader.readSource('library.workbench.js'),/origin="Acme repository snapshot"/);
  const inspector=loader.readSource('workbench/inspector.js');
  assert.match(inspector,/frow\("Acme service",picker\)/);
  assert.match(inspector,/"https:\/\/github\.com\/acme\/design-viz\/blob\/release%2F2\/docs\/tour\.md"/);
  const onboarding=loader.readSource('workbench/onboarding.js');
  assert.match(onboarding,/"Use Acme service, then Service API/);
  assert.match(onboarding,/label\.textContent==="Acme service"/);
  assert.match(loader.readSource('welcome.workbench.js'),/"Use the repository root, such as https:\/\/github\.com\/acme\/design-viz\."/);
  assert.deepEqual(brandConfig(loader.readSource('company-brand.config.js')),config.brand);
  // The bundled validator brand is what every viewer and Phone panel inherits.
  const context={};vm.runInNewContext(loader.readSource('validator.js'),context);
  assert.equal(context.FlowBrand.global().app,'Acme');assert.equal(context.FlowBrand.global().accent,'#123456');
  // Brand name falls back to companyName; an explicit brand name wins. Labels keep companyName.
  write('brand.json',{companyName:'Acme Devices',logo:'AD'});
  assert.equal(loader.companyConfig().brand.companyName,'Acme Devices');
  assert.match(loader.readSource('workbench/inspector.js'),/frow\("Acme service",picker\)/);
  // Disabled identity (build.py --no-config) restores upstream text.
  process.env.FLOWVIEW_COMPANY_IDENTITY='off';
  t.after(()=>{delete process.env.FLOWVIEW_COMPANY_IDENTITY;});
  assert.equal(loader.companyConfig(),null);
  assert.deepEqual(loader.companyAgentContext(),{});
  assert.match(loader.readSource('workbench/inspector.js'),/frow\('Company service',picker\)/);
  // C4: without company identity the rule names the upstream repository.
  for(const rule of canonRule()){
    assert.ok(rule.includes('The company Flowview repository that holds canon.json is "https://github.com/reghartner/design-viz".'));
    assert.deepEqual(urls(rule),['https://github.com/reghartner/design-viz']);
    assert.doesNotMatch(rule,/acme/i);
  }
});

test('invalid company identity fails the build with the field to fix',t=>{
  const {loader,write}=scratchLoader(t);
  const fails=(config,brand,pattern)=>{
    write('company.json',config);if(brand!==undefined)write('brand.json',brand);
    assert.throws(()=>loader.companyConfig(),pattern);
  };
  fails('{','',/Invalid company config .*company\.json/);
  fails({version:2},undefined,/version must be 1/);
  fails({version:1,owner:'x'},undefined,/unknown field owner/);
  fails({version:1,repository:'http://github.com/acme/design-viz'},undefined,/repository must be an https:\/\/ repository root/);
  fails({version:1,repository:'https://github.com/acme'},undefined,/repository must be an https:\/\/ repository root/);
  fails({version:1,repository:'https://u:p@github.com/acme/x'},undefined,/repository must be/);
  fails({version:1,companyName:'<b>Acme</b>'},undefined,/companyName must be/);
  fails({version:1,revision:'main branch'},undefined,/revision must be/);
  fails({version:1,brand:'missing.json'},undefined,/brand file not found: missing\.json/);
  fails({version:1,brand:'../src/flowview.demo.json'},undefined,/brand must be a relative path inside company\//);
  fails({version:1,brand:'/etc/hosts'},undefined,/brand must be a relative path inside company\//);
  fails({version:1,brand:'brand.json'},{logo:'../src/fonts/x.png'},/logo \.\.\/src\/fonts\/x\.png must be a relative path inside company\//);
  fails({version:1,brand:'brand.json'},{tagline:'x'},/unknown field tagline/);
  fails({version:1,brand:'brand.json'},{primaryColor:'blue'},/primaryColor must be #RGB or #RRGGBB/);
  fails({version:1,brand:'brand.json'},{logo:'TOOLONG'},/logo must be a 1–4 character monogram/);
  fails({version:1,brand:'brand.json'},{logo:'logo.png'},/brand\.json: logo file not found: logo\.png/);
  write('fake.png','not a png');
  fails({version:1,brand:'brand.json'},{logo:'fake.png'},/logo fake\.png must be a PNG, JPEG or WebP file/);
  fails({version:1,package:{registry:'ftp://x'}},undefined,/package\.registry must be an http\(s\) URL/);
  fails({version:1,package:{token:'x'}},undefined,/unknown package field token/);
});

test('Backstage context validates URL structure, preserves subpaths and reaches both connection modes',t=>{
  const {loader,write}=scratchLoader(t);
  for(const value of [null,[],true,'https://portal.example',{}, {baseUrl:null}, {baseUrl:42},
    {baseUrl:''}, {baseUrl:'/backstage'}, {baseUrl:'//portal.example'}, {baseUrl:'ftp://portal.example'},
    {baseUrl:'https:portal.example'}, {baseUrl:'https://user:pass@portal.example'},
    {baseUrl:'https://portal.example?token=secret'}, {baseUrl:'https://portal.example#home'},
    {baseUrl:'https://portal.example?'}, {baseUrl:'https://portal.example#'},
    {baseUrl:' https://portal.example'}, {baseUrl:'https://portal.example/a b'},
    {baseUrl:'https://portal.example/\npath'}, {baseUrl:'https://portal.example/\u0000path'},
    {baseUrl:'https://portal.example/\\path'}, {baseUrl:'https://portal.example',token:'secret'}]){
    write('company.json',{version:1,backstage:value});
    assert.throws(()=>loader.companyConfig(),/backstage/,JSON.stringify(value));
  }
  for(let code=0x80;code<=0x9f;code++){
    write('company.json',{version:1,backstage:{baseUrl:'https://portal.example/'+String.fromCharCode(code)+'team'}});
    assert.throws(()=>loader.companyConfig(),/backstage\.baseUrl.*control characters/,'C1 control U+'+code.toString(16));
  }
  const identity={sessionId:'session',connectionId:'connection'};
  for(const [input,expected] of [
    ['https://PORTAL.example/','https://portal.example'],
    ['http://localhost:7007/backstage/','http://localhost:7007/backstage'],
    ['https://portal.example/team/backstage','https://portal.example/team/backstage']]){
    write('company.json',{version:1,backstage:{baseUrl:input}});
    assert.equal(loader.companyConfig().backstage.baseUrl,expected);
    const context={};vm.runInNewContext(loader.readSource('workbench/agent-chat.js'),context);
    for(const mode of ['external','embedded']){
      const prompt=context.folderAgentInstructions('Story','mixed',false,identity,mode);
      assert.ok(prompt.includes('Company Backstage base URL: '+JSON.stringify(expected)),mode);
      assert.match(prompt,/does not identify a catalog entity, supply authentication or grant access/);
    }
  }
  write('company.json',{version:1});
  assert.deepEqual(loader.companyAgentContext(),{});
  const context={};vm.runInNewContext(loader.readSource('workbench/agent-chat.js'),context);
  assert.doesNotMatch(context.folderAgentInstructions('Story','mixed',false,identity,'external'),/Company Backstage base URL/);
});

test('a marker must name a known placeholder that its literal contains',t=>{
  const {root,loader}=scratchLoader(t);
  fs.writeFileSync(path.join(root,'src/probe.js'),"var a=/*@company:name*/'Our service';");
  assert.throws(()=>loader.readSource('probe.js'),/Company marker name in probe\.js has no placeholder/);
  fs.writeFileSync(path.join(root,'src/probe.js'),"var a=/*@company:owner*/'Company';");
  assert.throws(()=>loader.readSource('probe.js'),/Unknown company marker owner/);
  fs.writeFileSync(path.join(root,'src/probe.js'),"var a=/*@company:name*/'Company\\'s service';");
  assert.throws(()=>loader.readSource('probe.js'),/must precede a single-quoted literal/);
});

test('the built workbench shows configured links, labels and brand; without config it is unchanged',t=>{
  const checkout=fs.mkdtempSync(path.join(os.tmpdir(),'flowview-company-build-'));
  t.after(()=>fs.rmSync(checkout,{recursive:true,force:true}));
  copyCheckout(checkout);
  const build=(...args)=>{
    execFileSync('python3',['tools/build.py',...args],{cwd:checkout,encoding:'utf8',timeout:120000,maxBuffer:20*1024*1024});
    return Object.fromEntries(['template/flowview.html','workbench/flowspec.html','tools/canon/generated-runtime.cjs']
      .map(file=>[file,fs.readFileSync(path.join(checkout,file),'utf8')]));
  };
  const plain=build();
  assert.equal(kitFiles(plain['workbench/flowspec.html'])['tools/company-agent-context.json'],undefined);
  const workbench=plain['workbench/flowspec.html'];
  assert.ok(workbench.includes('<a id="welcome-repo-link" href="https://github.com/reghartner/design-viz"'));
  assert.ok(workbench.includes('<input id="welcome-repository" type="url" value="https://github.com/reghartner/design-viz"'));
  assert.ok(workbench.includes('<input id="welcome-revision" type="text" value="main"'));
  assert.ok(workbench.includes('href="https://github.com/reghartner/design-viz/blob/main/.claude/skills/hld-to-page/SKILL.md"'));
  assert.ok(workbench.includes("summary.textContent='Company repository'"));
  assert.ok(workbench.includes('<b>Company service</b>'));

  for(const [name,value] of [['company.json',JSON.stringify(CONFIG)],['brand.json',JSON.stringify(BRAND)],['acme.png',PNG]])
    fs.writeFileSync(path.join(checkout,'company',name),value);
  const branded=build();
  const html=branded['workbench/flowspec.html'];
  assert.ok(html.includes('<a id="welcome-repo-link" href="https://github.com/acme/design-viz"'));
  assert.ok(html.includes('<input id="welcome-repository" type="url" value="https://github.com/acme/design-viz"'));
  assert.ok(html.includes('<input id="welcome-revision" type="text" value="release/2"'));
  assert.ok(html.includes('id="welcome-skill-link" href="https://github.com/acme/design-viz/blob/release%2F2/.claude/skills/hld-to-page/SKILL.md"'));
  assert.ok(html.includes('summary.textContent="Acme repository"'));
  assert.ok(html.includes('frow("Acme service",picker)'));
  assert.ok(html.includes('<b>Acme service</b>')&&html.includes('File → Acme repository'));
  assert.equal(html.includes('reghartner/design-viz"'),false);
  const brand='var FLOWVIEW_COMPANY_BRAND_CONFIG = Object.freeze({"companyName":"Acme","logo":"data:image/png;base64,';
  for(const file of ['template/flowview.html','workbench/flowspec.html','tools/canon/generated-runtime.cjs'])
    assert.ok(branded[file].includes(brand),file);

  // C3: the exact kit shipped in the Workbench carries only public authoring context: the
  // company repository address and Backstage base URL, never company.json, brand files or
  // the loader.
  const files=kitFiles(html),expected={repository:'https://github.com/acme/design-viz',backstage:{baseUrl:'https://portal.acme.example/developer'}};
  assert.deepEqual(JSON.parse(files['tools/company-agent-context.json']),expected);
  for(const name of ['company/company.json','company/brand.json','company/acme.png','tools/source-loader.cjs'])
    assert.equal(files[name],undefined,name);
  const kit=path.join(checkout,'portable');
  for(const [name,content] of Object.entries(files)){
    const destination=path.join(kit,name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,content);
  }
  const generate=(root,disabled=false)=>{
    execFileSync('python3',[path.join(root,'tools/authoring-packet.py'),'--mode','edit','--out',path.join(root,'packet.md')],
      {cwd:root,encoding:'utf8',env:{...process.env,...(disabled?{FLOWVIEW_COMPANY_IDENTITY:'off'}:{})}});
    return {text:fs.readFileSync(path.join(root,'packet.md'),'utf8'),meta:JSON.parse(fs.readFileSync(path.join(root,'packet.md.json'),'utf8'))};
  };
  for(const root of [checkout,kit]){
    const packet=generate(root);
    assert.ok(packet.text.includes('Backstage base URL: '+JSON.stringify(expected.backstage.baseUrl)));
    assert.deepEqual(packet.meta.companyContext,expected);
    assert.equal(packet.meta.size.bytes,Buffer.byteLength(packet.text));
    assert.equal(packet.meta.size.characters,[...packet.text].length);
    const disabled=generate(root,true);
    assert.doesNotMatch(disabled.text,/## Company Backstage context/);
    assert.equal(disabled.meta.companyContext,undefined);
  }

  // --no-config ignores company.json; deleting it gives the same bytes, apart from the build
  // identity stamp, which says off instead of upstream (#1517).
  const off=build('--no-config'),stamp=identity=>'<meta name="dv-build-identity" content="'+identity+'">';
  assert.ok(off['template/flowview.html'].includes(stamp('off'))&&off['workbench/flowspec.html'].includes(stamp('off')));
  assert.deepEqual(Object.fromEntries(Object.entries(off).map(([file,text])=>[file,text.replace(stamp('off'),stamp('upstream'))])),plain);
  fs.rmSync(path.join(checkout,'company/company.json'));
  assert.deepEqual(build(),plain);
});

test('site.baseUrl is configured once, validated and embedded in runtime and agent context',t=>{
 const {loader,write}=scratchLoader(t);write('company.json',{version:1,site:{baseUrl:'https://internal.example/teams/diagrams/'}});
 assert.equal(loader.companyConfig().site.baseUrl,'https://internal.example/teams/diagrams/');
 assert.deepEqual(loader.companyAgentContext(),{site:{baseUrl:'https://internal.example/teams/diagrams/'}});
 const B={};vm.runInNewContext(loader.readSource('core/document-links.js'),B);assert.equal(B.FLOWVIEW_SITE_BASE_URL,'https://internal.example/teams/diagrams/');
 for(const baseUrl of ['//internal.example/','https://user:pw@internal.example/','https://internal.example/?x=1','https://internal.example/#','https://internal.example/\\evil',' https://internal.example/']){
  write('company.json',{version:1,site:{baseUrl}});assert.throws(()=>loader.companyConfig(),/site.baseUrl/);
 }
});

test('page builds warn for unwired brand files and rebuild stale configured template branding',t=>{
  const checkout=fs.mkdtempSync(path.join(os.tmpdir(),'flowview-brand-page-'));
  t.after(()=>fs.rmSync(checkout,{recursive:true,force:true}));copyCheckout(checkout);
  const {spawnSync}=require('node:child_process');
  const run=(tool,args=[])=>spawnSync('python3',[tool,...args],{cwd:checkout,encoding:'utf8',timeout:120000,maxBuffer:20*1024*1024});
  fs.writeFileSync(path.join(checkout,'company/brand.json'),JSON.stringify({companyName:'Local Brand',logo:'LB',primaryColor:'#123456'}));
  let result=run('tools/build.py');assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stderr,/WARNING:.*DEFAULT BRANDING/);
  fs.writeFileSync(path.join(checkout,'company/company.json'),JSON.stringify({version:1,brand:'brand.json'}));
  const source=fs.readFileSync(path.join(checkout,'cookbook/temperature.md'),'utf8').match(/```json\n(.*?)\n```/s)[1];
  fs.writeFileSync(path.join(checkout,'brand-test.spec.json'),source);
  result=run('tools/page_build.py',['brand-test.spec.json']);assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stderr,/stale template branding/);
  const html=fs.readFileSync(path.join(checkout,'brand-test.html'),'utf8');assert.match(html,/FLOWVIEW_COMPANY_BRAND_CONFIG = Object.freeze\(\{"companyName":"Local Brand"/);
  assert.doesNotMatch(html,/companyName: 'YOUR COMPANY'/);
  result=run('tools/page_build.py',['brand-test.spec.json']);assert.equal(result.status,0,result.stdout+result.stderr);assert.doesNotMatch(result.stderr,/stale template branding|DEFAULT BRANDING/);
  result=run('tools/build.py',['--no-config']);assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stderr,/WARNING:.*DEFAULT BRANDING/);
  for(const value of ['{',JSON.stringify({version:1,brand:'missing.json'})]){
    fs.writeFileSync(path.join(checkout,'company/company.json'),value);
    for(const [tool,args] of [['tools/page_build.py',['brand-test.spec.json']],['tools/build.py',['--runtime-only']]]){
      result=run(tool,args);assert.notEqual(result.status,0);assert.match(result.stderr,/BUILD FAIL: Invalid company config/);
      assert.doesNotMatch(result.stderr,/Traceback|CalledProcessError|at companyConfig/);
      if(value!=='{')assert.match(result.stderr,/brand file not found: missing.json/);
    }
  }
});
