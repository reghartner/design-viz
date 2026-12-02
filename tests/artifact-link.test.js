'use strict';
/* #1465 The artifact page's own claude.ai link: the uuid in its frame host
   (<uuid>.frame.claudeusercontent.com) as a 22-character base58 id (Bitcoin alphabet), and the
   handoff text the "Work with an agent" button copies. DOM-free. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const context={};
for(const name of ['document','window','location','navigator','fetch'])Object.defineProperty(context,name,{get(){throw new Error('Artifact link helpers accessed '+name);}});
vm.createContext(context);
const file=path.join(__dirname,'../src/workbench/artifact-link.js');
if(fs.existsSync(file))vm.runInContext(fs.readFileSync(file,'utf8'),context);
const call=(name,...args)=>{assert.equal(typeof context[name],'function',name+' is defined in src/workbench/artifact-link.js');return context[name](...args);};

// Synthetic pairs, computed independently. Never put a real artifact id in this public repository.
const UUID='12345678-90ab-4cde-8f01-23456789abcd',ID='3FP9ScdoN2QhWiNB2vmDZE';
const PAIRS=[[UUID,ID],['fedcba98-7654-4321-8fed-cba987654321','YUM3BeYUWhEf5ewfyMFRbW'],
  ['00000000-0000-0000-0000-000000000001','1111111111111111111112']];
const ARTIFACT='https://claude.ai/artifact/';

test('a uuid encodes as the 22-character base58 id claude.ai uses',()=>{
  for(const [uuid,id] of PAIRS){
    assert.equal(call('artifactLinkId',uuid),id,uuid);
    assert.equal(call('artifactLinkId',uuid.toUpperCase()),id,'upper case '+uuid);
  }
  // Fixed width: the smallest and largest values keep 22 characters.
  assert.equal(call('artifactLinkId','00000000-0000-0000-0000-000000000000'),'1'.repeat(22));
  assert.equal(call('artifactLinkId','ffffffff-ffff-ffff-ffff-ffffffffffff').length,22);
  assert.equal(call('artifactLinkId','00000000-0000-0000-0000-000000000001'),'1'.repeat(21)+'2');
  for(const bad of ['','not-a-uuid',UUID.replace(/-/g,''),UUID.slice(0,-1),UUID.slice(0,-1)+'g',null,undefined,42])
    assert.equal(call('artifactLinkId',bad),null,String(bad));
});

test('the uuid comes only from an artifact frame host',()=>{
  assert.equal(call('artifactFrameUuid',UUID+'.frame.claudeusercontent.com'),UUID);
  assert.equal(call('artifactFrameUuid',UUID.toUpperCase()+'.frame.claudeusercontent.com'),UUID);
  for(const host of ['127.0.0.1','localhost','claude.ai','frame.claudeusercontent.com','0a1b2c.frame.claudeusercontent.com',
    UUID+'.frame.claudeusercontent.com.evil.example',
    'x.'+UUID+'.frame.claudeusercontent.com',
    UUID+'.claudeusercontent.com','',null,undefined])
    assert.equal(call('artifactFrameUuid',host),null,String(host));
});

test('the link is https://claude.ai/artifact/ and the id',()=>{
  assert.equal(call('artifactLink',UUID),ARTIFACT+ID);
  assert.equal(call('artifactLink','nope'),null);
});

test('the handoff names the link and the agent guide, or the paste placeholder',()=>{
  const link=ARTIFACT+ID;
  const withLink=call('artifactHandoffText',link);
  assert.ok(withLink.includes(link));
  assert.ok(withLink.includes('agent/README.md'));
  assert.ok(withLink.includes('action read'));
  assert.ok(withLink.includes('proposal'));
  assert.ok(!withLink.includes('[paste this artifact\'s link]'));
  for(const missing of [null,undefined,'']){
    const placeholder=call('artifactHandoffText',missing);
    assert.ok(placeholder.includes('[paste this artifact\'s link]'),String(missing));
    assert.ok(!placeholder.includes('claude.ai/artifact/'),String(missing));
    assert.equal(placeholder,withLink.replace(link,'[paste this artifact\'s link]'));
  }
});
