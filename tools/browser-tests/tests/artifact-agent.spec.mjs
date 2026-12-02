import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,dbState,probe,publishes,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1464 Artifact agent loop (epic #1462): an agent writes a proposal document to the artifact's
   db (flowview-agent/proposal: summary, spec, base, from, at). For editors the page validates
   it, shows "Agent proposal ready" in the read-only view with a preview of the changes, and
   Accept saves it as a normal version (note "Agent: <summary>") then answers accepted with
   that version and clears the proposal; Reject answers with the editor's feedback; an invalid
   proposal is answered with its findings and offers no Accept. Answers go to
   flowview-agent/decision. Non-editors see nothing. Runs in the emulated claude.ai artifact
   frame with a stub db (helpers/artifact-frame.mjs). Desktop only. */
const {openArtifact}=artifactHost(test);
const PROPOSAL='flowview-agent/proposal',DECISION='flowview-agent/decision',AT='2026-12-02T10:00:00.000Z';

async function fixture(){return readFile(FIXTURE,'utf8');}
async function renamed(){const raw=JSON.parse(await fixture());raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';return JSON.stringify(raw,null,2);}
function proposal(spec,extra={}){return {summary:'Rename the sorter',spec,base:null,from:'Claude',at:AT,...extra};}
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
  expect(state.docs[PROPOSAL],'the accepted proposal is cleared').toBeUndefined();
  expect(state.log.map(entry=>[entry.op,entry.path])).toEqual([['set',DECISION],['delete',PROPOSAL]]);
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
