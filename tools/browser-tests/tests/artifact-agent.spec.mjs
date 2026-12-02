import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,dbState,probe,publishes,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1464 Artifact agent loop (epic #1462): an agent writes a proposal document to the artifact's
   db (flowview-agent/proposal: summary, spec, base, from, at). For editors the page validates
   it, shows "Agent proposal ready" in the read-only view with a preview of the changes, and
   Accept saves it as a normal version (note "Agent: <summary>") then answers accepted with
   that version; Reject answers with the editor's feedback; an invalid proposal is answered with
   its findings and offers no Accept. Answers go to flowview-agent/decision. The page never
   deletes the proposal document (combined review of #1462: the db has no conditional delete);
   an answered proposal stays hidden until the agent replaces it. Non-editors see nothing. Runs
   in the emulated claude.ai artifact frame with a stub db (helpers/artifact-frame.mjs). Desktop
   only. */
const {openArtifact}=artifactHost(test);
const PROPOSAL='flowview-agent/proposal',DECISION='flowview-agent/decision',AT='2026-12-02T10:00:00.000Z';

async function fixture(){return readFile(FIXTURE,'utf8');}
async function renamed(){const raw=JSON.parse(await fixture());raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';return JSON.stringify(raw,null,2);}
// base: the newest history.json version the agent saw, 0 when there was none (agent kit #1463).
function proposal(spec,extra={}){return {summary:'Rename the sorter',spec,base:0,from:'Claude',at:AT,...extra};}
const content=file=>file && typeof file==='object'?file.content:file;
function freshArtifact(server,audit){const url=server.origin+'/artifact/history.json';audit.allowStatus(404,value=>value===url);}
const notice=editor=>editor.locator('#artifact-agent');

test('a valid proposal is previewed and Accept saves it as a version, then answers accepted',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const spec=await renamed();
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(spec)}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await expect(notice(editor)).not.toContainText('made on version');
  // Preview: the compare view, latest saved against the proposal.
  await notice(editor).getByRole('button',{name:'Preview changes',exact:true}).click();
  await expect(editor.locator('#artifact-history')).toBeVisible();
  await expect(editor.locator('#artifact-compare .compare-rail button.compare-rail-item').filter({hasText:'Modified · Node Sorting hub · title'})).toHaveCount(1);
  await editor.locator('#artifact-history').getByRole('button',{name:'Close',exact:true}).click();
  expect(await publishes(frame),'nothing is saved before Accept').toEqual([]);
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect(notice(editor)).toBeHidden();
  const calls=await publishes(frame);expect(calls).toHaveLength(1);
  const [call]=calls;
  expect(Object.keys(call).sort()).toEqual(['flowspec.json','history.json','versions/1.spec.json','versions/2.spec.json']);
  expect(content(call['flowspec.json'])).toBe(spec);expect(content(call['versions/2.spec.json'])).toBe(spec);
  const saved=JSON.parse(content(call['history.json'])).versions;
  expect(saved.map(v=>[v.n,v.note])).toEqual([[1,'Published outside the editor'],[2,'Agent: Rename the sorter']]);
  expect(saved[1].by).toBe('user-1');
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT,findings:[]});
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL],'the accepted proposal is never deleted').toMatchObject({at:AT});
  expect(state.log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION]]);
  await expect(notice(editor),'it stays hidden as answered').toBeHidden();
  // The read-only view now shows the accepted diagram.
  await expect(editor.locator('#artifact-reader-view')).toContainText('Sorting hub');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('Reject answers the agent with the editor\'s feedback and keeps the proposal',async({page,server,audit})=>{
  const spec=await renamed();
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(spec)}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await notice(editor).getByRole('button',{name:'Reject…',exact:true}).click();
  await notice(editor).getByLabel('Feedback for the agent',{exact:true}).fill('Keep the old name; rename the archive instead.');
  await notice(editor).getByRole('button',{name:'Send feedback',exact:true}).click();
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'rejected',text:'Keep the old name; rename the archive instead.',for:AT});
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL],'the proposal stays readable').toMatchObject({summary:'Rename the sorter'});
  expect(state.log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION]]);
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  expect(await publishes(frame)).toEqual([]);
});

for(const [label,spec,finding] of [
  ['an invalid diagram',JSON.stringify({page:{title:'Broken',blocks:[{heading:'Broken',diagram:{nodes:{a:{title:'A'}},rows:[['a','ghost']]}}]}}),'unknown node id "ghost"'],
  ['not JSON','{"page": ','JSON'],
]){
  test('a proposal that is '+label+' is answered with its findings and offers no Accept',async({page,server,audit})=>{
    const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(spec)}}});
    await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:AT});
    const decision=(await dbState(frame)).docs[DECISION];
    expect(Array.isArray(decision.findings) && decision.findings.length>0).toBe(true);
    expect(decision.findings.join('\n')).toContain(finding);
    await expect(notice(editor)).toContainText('not a valid diagram');
    await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
    expect((await dbState(frame)).log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION]]);
    expect(await publishes(frame)).toEqual([]);
  });
}

test('a non-editor sees no proposal and nothing is answered',async({page,server,audit})=>{
  const spec=await renamed();
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false,db:{[PROPOSAL]:proposal(spec)}}});
  await expect(editor.locator('#artifact-reader')).toHaveAttribute('data-access','read');
  await expect(notice(editor)).toHaveCount(0);
  await expect(editor.locator('#artifact-reader')).not.toContainText('Agent proposal');
  expect((await dbState(frame)).log).toEqual([]);
});

test('a proposal made on an older version says so plainly',async({page,server,audit})=>{
  const base=await fixture(),raw=JSON.parse(base),copies={3:base};
  raw.page.blocks[0].diagram.nodes.archive.title='Deep archive';copies[4]=JSON.stringify(raw,null,2);
  raw.page.blocks[0].diagram.nodes.inbox.title='Front inbox';copies[5]=JSON.stringify(raw,null,2);
  const versions=[3,4,5].map(n=>({n,at:'2026-11-2'+n+'T09:00:00.000Z',by:'user-1',note:'',changes:null,bytes:Buffer.byteLength(copies[n])}));
  const dir=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(dir+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions}))));
  await page.context().route(dir+'flowspec.json',route=>route.fulfill(json(copies[5])));
  await page.context().route(dir+'versions/*.spec.json',route=>route.fulfill(json(copies[Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1])])));
  const older=JSON.parse(copies[4]);older.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';
  const {editor}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(JSON.stringify(older,null,2),{base:4})}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await expect(notice(editor)).toContainText('This proposal was made on version 4; the latest is version 5.');
});

/* Review (cycle 1): Accept saves only the exact proposal the editor previewed, never deletes a
   proposal it did not accept, tells the editor what was saved even when the answer to the
   agent fails (with Retry, never a second publish), and answers an invalid proposal once. */
const AT2='2026-12-02T11:00:00.000Z';
async function archived(){const raw=JSON.parse(await fixture());raw.page.blocks[0].diagram.nodes.archive.title='Deep archive';return JSON.stringify(raw,null,2);}
const put=(frame,path,data)=>frame.evaluate(([where,what])=>window.__stubDb.put(where,what),[path,data]);
const pause=frame=>frame.evaluate(()=>new Promise(resolve=>setTimeout(resolve,400)));
async function preview(editor){
  await notice(editor).getByRole('button',{name:'Preview changes',exact:true}).click();
  await expect(editor.locator('#artifact-history')).toBeVisible();
  await editor.locator('#artifact-history').getByRole('button',{name:'Close',exact:true}).click();
}

test('a proposal replaced after Preview cannot be accepted until it is previewed',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed())}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  const second=await archived();
  await put(frame,PROPOSAL,proposal(second,{summary:'Rename the archive',at:AT2}));
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the archive');
  await expect(notice(editor)).toContainText('The proposal changed since your preview. Preview it again before accepting.');
  const accept=notice(editor).getByRole('button',{name:'Accept',exact:true});
  await expect(accept).toBeDisabled();
  expect(await publishes(frame)).toEqual([]);
  await preview(editor);await expect(accept).toBeEnabled();await accept.click();
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT2});
  const calls=await publishes(frame);expect(calls).toHaveLength(1);expect(content(calls[0]['flowspec.json'])).toBe(second);
});

test('a proposal that arrives while Accept is saving is not deleted',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const first=await renamed();
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(first)}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  await frame.evaluate(()=>{window.__holdPublish=new Promise(resolve=>{window.__releasePublish=resolve;});});
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect.poll(async()=>(await publishes(frame)).length).toBe(1);
  await put(frame,PROPOSAL,proposal(await archived(),{summary:'Rename the archive',at:AT2}));
  await frame.evaluate(()=>window.__releasePublish());
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT});
  await pause(frame);
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL],'the new proposal stays').toMatchObject({at:AT2,summary:'Rename the archive'});
  expect(state.log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION]]);
  expect(content((await publishes(frame))[0]['flowspec.json'])).toBe(first);
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the archive');
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toBeDisabled();
});

test('an Accept whose Save conflicts writes no decision and the proposal stays',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor}=await openArtifact(page,server,audit,{claude:{reject:{code:'conflict',once:true},db:{[PROPOSAL]:proposal(await renamed())}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  // The shell reloads the view to the winning version (the stub, 100 ms after the rejection):
  // wait for that navigation at page level, then use the reloaded frame.
  const url=server.origin+'/artifact/index.html';
  const reloaded=page.waitForEvent('framenavigated',{predicate:navigated=>navigated!==page.mainFrame() && navigated.url()===url});
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await reloaded;
  // The proposal is still there to review.
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await page.waitForTimeout(400);
  const after=page.frame({url});
  expect(await publishes(after)).toHaveLength(1);
  const state=await dbState(after);
  expect(state.docs[DECISION]).toBeUndefined();expect(state.log).toEqual([]);
  expect(state.docs[PROPOSAL]).toMatchObject({at:AT});
});

test('when the answer to the agent fails after Save, the editor sees the saved version and can Retry',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed())},dbFailSet:{[DECISION]:1}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  const outcome=editor.locator('#artifact-agent-outcome');
  await expect(outcome).toContainText('Saved as version 2.');
  await expect(outcome).toContainText('The agent could not be told');
  expect((await dbState(frame)).docs[DECISION]).toBeUndefined();
  await outcome.getByRole('button',{name:'Retry',exact:true}).click();
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT});
  await expect(outcome.getByRole('button',{name:'Retry',exact:true})).toHaveCount(0);
  await expect(outcome).toContainText('Saved as version 2.');
  expect(await publishes(frame),'never published twice').toHaveLength(1);
});

test('the same invalid proposal is answered exactly once, across snapshots and reloads',async({page,server,audit})=>{
  const bad=proposal(JSON.stringify({page:{title:'Broken',blocks:[{heading:'Broken',diagram:{nodes:{a:{title:'A'}},rows:[['a','ghost']]}}]}}));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:bad}}});
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:AT});
  await put(frame,PROPOSAL,bad);await pause(frame);
  await page.reload();
  await expect(notice(editor)).toContainText('not a valid diagram');
  const after=page.frame({url:server.origin+'/artifact/index.html'});await pause(after);
  const writes=(await dbState(after)).log.filter(entry=>entry.path===DECISION);
  expect(writes).toHaveLength(1);
});

/* Review (cycle 2): a saved proposal is recorded durably (its at in the history.json entry), so
   after a reload it is never offered for Accept again, only "Tell the agent". */
// Serve what the stub published (history.json, flowspec.json, versions) beside the page, as the
// real artifact does after a Save.
async function servePublished(page,server,call){
  const dir=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  for(const [path,file] of Object.entries(call))if(file)await page.context().route(dir+path,route=>route.fulfill(json(content(file))));
}

test('after a reload, a saved proposal whose answer failed offers only Tell the agent, never Accept',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed())},dbFailSet:{[DECISION]:1}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect(editor.locator('#artifact-agent-outcome')).toContainText('The agent could not be told');
  const [call]=await publishes(frame);
  expect(JSON.parse(content(call['history.json'])).versions[1]).toMatchObject({n:2,note:'Agent: Rename the sorter',proposal:AT});
  await servePublished(page,server,call);
  await page.reload();
  await expect(notice(editor)).toContainText('saved as version 2');
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  await notice(editor).getByRole('button',{name:'Tell the agent',exact:true}).click();
  const after=page.frame({url:server.origin+'/artifact/index.html'});
  await expect.poll(async()=>(await dbState(after)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT});
  expect(await publishes(after),'never published again').toHaveLength(1);
  await expect(notice(editor),'answered: hidden').toBeHidden();
  await pause(after);
  expect((await dbState(after)).docs[PROPOSAL],'and never deleted').toMatchObject({at:AT});
  expect((await dbState(after)).log.some(entry=>entry.op==='delete')).toBe(false);
});

test('after Accept the proposal is never deleted, and there is nothing to clear or retry',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed())}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT});
  const outcome=editor.locator('#artifact-agent-outcome');
  await expect(outcome).toContainText('Saved as version 2. The agent was told.');
  await pause(frame);
  await expect(outcome).not.toContainText('could not be cleared');
  await expect(outcome.getByRole('button',{name:'Retry',exact:true})).toHaveCount(0);
  await expect(notice(editor)).toBeHidden();
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL]).toMatchObject({at:AT});
  expect(state.log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION]]);
  expect(await publishes(frame)).toHaveLength(1);
});

/* Review (cycle 3): Accept is offered only after history.json was read, and Accept re-reads it
   just before saving, so a proposal already saved as a version is never published again. A
   proposal that already has an accepted answer stays hidden and is never deleted. */
test('when history.json cannot be read there is no Accept, and Retry offers it once it can',async({page,server,audit})=>{
  const url=server.origin+'/artifact/history.json';let failing=true;
  audit.allowStatus(500,value=>value===url);
  await page.context().route(url,route=>failing?route.fulfill({status:500,body:'unavailable'}):route.fulfill({status:404,body:'none'}));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed())}}});
  await expect(notice(editor)).toContainText('Could not read the version history');
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  failing=false;
  await notice(editor).getByRole('button',{name:'Retry',exact:true}).click();
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(1);
  await preview(editor);
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'accepted',version:2,for:AT});
  expect(await publishes(frame)).toHaveLength(1);
});

test('a proposal already saved by the time Accept runs is not published again',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const spec=await renamed();
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(spec)}}});
  await expect(notice(editor)).toContainText('Agent proposal ready: Rename the sorter');
  await preview(editor);
  // Meanwhile the proposal was saved as version 2 (history.json now records it).
  const base=await fixture(),dir=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  const versions=[{n:1,at:AT,by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(base)},
    {n:2,at:AT,by:'user-2',note:'Agent: Rename the sorter',changes:{added:0,removed:0,modified:1},bytes:Buffer.byteLength(spec),proposal:AT}];
  await page.context().route(dir+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions}))));
  await page.context().route(dir+'versions/1.spec.json',route=>route.fulfill(json(base)));
  await page.context().route(dir+'versions/2.spec.json',route=>route.fulfill(json(spec)));
  await notice(editor).getByRole('button',{name:'Accept',exact:true}).click();
  await expect(notice(editor)).toContainText('saved as version 2');
  await expect(notice(editor).getByRole('button',{name:'Tell the agent',exact:true})).toBeVisible();
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  expect(await publishes(frame),'no second publish').toEqual([]);
});

test('on load, a proposal that already has an accepted answer stays hidden and is never deleted',async({page,server,audit})=>{
  const answered={decision:'accepted',text:'',findings:[],version:2,for:AT,at:'2026-12-02T10:05:00.000Z'};
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:proposal(await renamed()),[DECISION]:answered}}});
  await expect(editor.locator('#artifact-reader')).toHaveAttribute('data-access','edit');
  await pause(frame);
  await expect(notice(editor)).toBeHidden();
  await expect(editor.locator('#artifact-agent-outcome')).toBeHidden();
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL]).toMatchObject({at:AT});
  expect(state.log).toEqual([]);
  expect(state.docs[DECISION]).toEqual(answered);
  expect(await publishes(frame)).toEqual([]);
});

/* Review (cycle 4): a proposal without a string `at` cannot be recorded durably, so it is invalid:
   answered once (for: null) with a finding naming `at`, never offered for Accept, and not
   answered again after a reload. */
test('a proposal without at is invalid, answered once with an at finding, across a reload',async({page,server,audit})=>{
  const {at,...noAt}=proposal(await renamed());void at;
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:noAt}}});
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:null});
  const decision=(await dbState(frame)).docs[DECISION];
  expect(decision.findings.some(finding=>/^at:/.test(finding)),'a finding names at').toBe(true);
  await expect(notice(editor)).toBeVisible();
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  await expect(notice(editor).getByRole('button',{name:'Preview changes',exact:true})).toHaveCount(0);
  await pause(frame);
  await page.reload();
  await expect(notice(editor)).toBeVisible();
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  const after=page.frame({url:server.origin+'/artifact/index.html'});await pause(after);
  expect((await dbState(after)).log.filter(entry=>entry.path===DECISION),'answered exactly once').toHaveLength(1);
  expect(await publishes(after)).toEqual([]);
});

/* Review (cycle 5): the in-page "already answered" check uses the same key as the stored one, so
   a missing-at proposal replaced by the same spec with another summary gets its own answer. */
test('a missing-at proposal replaced by the same spec with another summary is answered again without a reload',async({page,server,audit})=>{
  const {at,...noAt}=proposal(await renamed());void at;
  const {frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:noAt}}});
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:null});
  const first=(await dbState(frame)).docs[DECISION].proposal;
  await put(frame,PROPOSAL,{...noAt,summary:'Rename the sorter, take two'});
  await expect.poll(async()=>(await dbState(frame)).log.filter(entry=>entry.path===DECISION).length).toBe(2);
  const writes=(await dbState(frame)).log.filter(entry=>entry.path===DECISION).map(entry=>entry.data);
  expect(writes.map(data=>[data.decision,data.for])).toEqual([['invalid',null],['invalid',null]]);
  expect(typeof first).toBe('string');
  expect(writes[0].proposal).toBe(first);
  expect(writes[1].proposal,'each answer has its own digest').not.toBe(first);
  expect(await publishes(frame)).toEqual([]);
});

/* Review (cycle 6): every proposal whose at is not a string with non-blank text is invalid,
   stored with for: null plus its digest, and answered exactly once across a reload. */
for(const [label,value] of [['missing',undefined],['""',''],['"   "','   '],['123',123],['{}',{}],['null',null]]){
  test('a proposal with at '+label+' is answered invalid once, for null with a digest, across a reload',async({page,server,audit})=>{
    const sent=proposal(await renamed());
    if(value===undefined)delete sent.at;else sent.at=value;
    const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:sent}}});
    await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:null});
    const decision=(await dbState(frame)).docs[DECISION];
    expect(decision.findings.some(finding=>/^at:/.test(finding)),'a finding names at').toBe(true);
    expect(decision.proposal).toMatch(/^[0-9a-f]{8}$/);
    await expect(notice(editor)).toBeVisible();
    await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
    await pause(frame);
    await page.reload();
    await expect(notice(editor)).toBeVisible();
    await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
    const after=page.frame({url:server.origin+'/artifact/index.html'});await pause(after);
    expect((await dbState(after)).log.filter(entry=>entry.path===DECISION),'answered exactly once').toHaveLength(1);
    expect(await publishes(after)).toEqual([]);
  });
}

/* Review (cycle 7): decisions in the db are untrusted. An accepted decision whose for is the same
   blank text as an invalid proposal's at never clears (deletes) that proposal. */
test('an accepted decision with a blank for never clears a blank-at proposal',async({page,server,audit})=>{
  const sent={...proposal(await renamed()),at:'   '};
  const seeded={decision:'accepted',text:'',findings:[],version:2,for:'   ',at:'2026-12-02T10:05:00.000Z'};
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:sent,[DECISION]:seeded}}});
  await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:null});
  await pause(frame);
  const state=await dbState(frame);
  expect(state.docs[PROPOSAL],'the proposal is not deleted').toMatchObject({summary:'Rename the sorter'});
  expect(state.log.map(entry=>[entry.op,entry.path]),'one invalid answer and no delete').toEqual([['set',DECISION]]);
  expect(state.docs[DECISION].proposal).toMatch(/^[0-9a-f]{8}$/);
  await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
  expect(await publishes(frame)).toEqual([]);
});

/* Combined review of #1462: base must be an integer >= 0 (0 when the agent saw no history.json);
   anything else makes the proposal invalid, with a finding naming base. */
for(const [label,value] of [['missing',undefined],['null',null],['"3"','3'],['1.5',1.5],['-1',-1]]){
  test('a proposal with base '+label+' is invalid with a base finding and offers no Accept',async({page,server,audit})=>{
    const sent=proposal(await renamed());
    if(value===undefined)delete sent.base;else sent.base=value;
    const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:sent}}});
    await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:AT});
    const decision=(await dbState(frame)).docs[DECISION];
    expect(decision.findings.some(finding=>/^base:/.test(finding)),'a finding names base').toBe(true);
    await expect(notice(editor)).toContainText('not a valid diagram');
    await expect(notice(editor).getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
    expect(await publishes(frame)).toEqual([]);
  });
}
