import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,dbState,editArtifact,probe,publishes} from '../helpers/artifact-frame.mjs';
import {repo} from '../helpers/prepare.mjs';

/* #1475 An artifact Workbench holds one flowspec.json and no provider diagrams, so every spec in
   it is a resolved standalone snapshot (Chuck, 2026-12-02, option B): flowspec.json, each
   versions/<n>.spec.json and each agent proposal. tools/canon/local-imports.mjs flattens a spec:
   it inlines the imported structure, records topologyProvenance and drops topologyImports and
   topologyExports. A snapshot opens and saves like any diagram and keeps its provenance. A spec
   that still imports or exports topology is refused with a message that says to flatten it with
   local-imports.mjs in the diagram's repository, not with the validator's generic "unresolved
   topology declarations" text. Snapshots are made at test time from examples/canon/topology, so
   no committed copy can fall behind the examples. Desktop only. */
const {openArtifact}=artifactHost(test);
const TOPOLOGY=path.join(repo,'examples/canon/topology');
const PROPOSAL='flowview-agent/proposal',DECISION='flowview-agent/decision',AT='2026-12-02T12:00:00.000Z';
const GENERIC='resolve the approved authored provider snapshot in memory';

// The flattened spec text, as an author publishes it: local-imports.mjs output against the registry.
const resolved=name=>execFileSync(process.execPath,[path.join(repo,'tools/canon/local-imports.mjs'),
  path.join(TOPOLOGY,name+'.json'),path.join(TOPOLOGY,'registry.json')],{cwd:repo,encoding:'utf8'});
const unresolved=name=>readFile(path.join(TOPOLOGY,name+'.json'),'utf8');
const diagrams=raw=>(raw.page.sections || raw.page.blocks).map(section=>section.diagram).filter(Boolean);
const declarations=raw=>diagrams(raw).flatMap(diagram=>['topologyImports','topologyExports'].filter(key=>Object.hasOwn(diagram,key)));
const json=body=>({status:200,contentType:'application/json',body});
async function serveFlowspec(page,server,body){await page.context().route(server.origin+'/artifact/flowspec.json',route=>route.fulfill(json(body)));}
const content=file=>file && typeof file==='object'?file.content:file;
// The refusal names the flattening command and where it runs, and replaces the generic text.
function expectFlattenRemedy(text){
  expect(text).toContain('local-imports.mjs');
  expect(text).toContain('standalone');
  expect(text).toContain('in the diagram\'s repository');
  expect(text).not.toContain(GENERIC);
}

test('a flattened snapshot of a nested import opens in the read-only view with its imported nodes',async({page,server,audit})=>{
  const text=resolved('checkout-nested'),raw=JSON.parse(text),[diagram]=diagrams(raw);
  expect(declarations(raw),'the snapshot has no topology declarations').toEqual([]);
  const imported=diagram.topologyProvenance.imports.flatMap(entry=>entry.nodes);
  expect(imported).toContain('checkout::platform::api');
  await serveFlowspec(page,server,text);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const view=editor.locator('#artifact-reader-view');
  await expect(editor.locator('#artifact-reader')).toHaveAttribute('data-access','read');
  for(const id of new Set(imported))await expect(view.locator('[data-dv-node="'+id+'"]'),'imported node '+id).toHaveCount(1);
  await expect(view.locator('[data-dv-node="checkout::platform::api"]')).toContainText('Checkout API');
  await expect(view.locator('[data-dv-node="checkout::platform::store"]')).toContainText('Store');
  await expect(editor.locator('.workbench-artifact-error')).toHaveCount(0);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('Edit and Save of a flattened snapshot keep its topologyProvenance and add no topology declarations',async({page,server,audit})=>{
  const history=server.origin+'/artifact/history.json';audit.allowStatus(404,value=>value===history);
  // checkout: a local client node beside two imported platform nodes.
  const text=resolved('checkout'),raw=JSON.parse(text),[diagram]=diagrams(raw);
  expect(diagram.nodes.client.title).toBe('Checkout client');
  await serveFlowspec(page,server,text);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  await editor.locator('#editor-tab-outline').click();await editor.locator('#outline-search').fill('Checkout client');
  await editor.locator('.outline-item').filter({hasText:'Checkout client'}).click();await editor.locator('#outline-inspect').click();
  const name=editor.locator('#guide').getByLabel('Name',{exact:true});await name.fill('Checkout web client');await name.press('Enter');
  await expect(editor.locator('#docview')).toContainText('Checkout web client');
  await editor.locator('#artifact-save').click();
  const form=editor.locator('#artifact-save-form');await expect(form).toBeVisible();
  await form.getByRole('button',{name:'Save version',exact:true}).click();
  await expect(editor.locator('#artifact-save-status')).toContainText('Saved version 2');
  const [call]=await publishes(frame);
  expect(content(call['versions/1.spec.json']),'the published snapshot is version 1, byte for byte').toBe(text);
  for(const file of ['flowspec.json','versions/2.spec.json']){
    const saved=JSON.parse(content(call[file])),[savedDiagram]=diagrams(saved);
    expect(declarations(saved),file+' has no topology declarations').toEqual([]);
    expect(savedDiagram.topologyProvenance,file+' keeps the provenance').toEqual(diagram.topologyProvenance);
    expect(savedDiagram.nodes.client.title).toBe('Checkout web client');
    for(const id of diagram.topologyProvenance.imports.flatMap(entry=>entry.nodes))
      expect(savedDiagram.nodes[id],file+' keeps imported node '+id).toEqual(diagram.nodes[id]);
  }
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a flowspec.json that still imports topology is refused with the flatten remedy',async({page,server,audit})=>{
  await serveFlowspec(page,server,await unresolved('checkout-nested'));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});
  const box=editor.locator('.workbench-artifact-error');
  await expect(box).toBeVisible();await expect(box).toHaveAttribute('role','alert');
  await expect(box).toContainText('This diagram could not be opened');
  await expect(box).toContainText('flowspec.json could not be opened');
  expectFlattenRemedy(await box.innerText());
  await expect(editor.locator('#artifact-reader')).toHaveCount(0);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a stored version that still imports topology is reported with the flatten remedy and the latest diagram stays',async({page,server,audit})=>{
  const latest=resolved('checkout-nested'),older=await unresolved('checkout-nested');
  const base=server.origin+'/artifact/',copies={1:older,2:latest};
  const versions=[{n:1,at:'2026-12-01T09:00:00.000Z',by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(older)},
    {n:2,at:'2026-12-02T09:00:00.000Z',by:'user-1',note:'Flattened',changes:null,bytes:Buffer.byteLength(latest)}];
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions}))));
  await serveFlowspec(page,server,latest);
  await page.context().route(base+'versions/*.spec.json',route=>route.fulfill(json(copies[Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1])])));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const reader=editor.locator('#artifact-reader'),picker=reader.getByRole('combobox',{name:'Version',exact:true}),error=editor.locator('#artifact-version-error');
  await expect(editor.locator('#artifact-reader-view [data-dv-node="checkout::platform::api"]')).toHaveCount(1);
  await picker.selectOption('1');
  await expect(error).toBeVisible();await expect(error).toContainText('Version 1 could not be opened');
  expectFlattenRemedy(await error.innerText());
  await expect(picker).toHaveValue('latest');
  await expect(editor.locator('#artifact-reader-view [data-dv-node="checkout::platform::api"]')).toHaveCount(1);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

for(const [label,name] of [['imports topology','checkout-nested'],['exports topology','platform']]){
  test('an agent proposal that still '+label+' is answered invalid with the flatten remedy',async({page,server,audit})=>{
    const spec=await unresolved(name);
    expect(declarations(JSON.parse(spec)).length).toBeGreaterThan(0);
    await serveFlowspec(page,server,resolved('checkout-nested'));
    const {editor,frame}=await openArtifact(page,server,audit,{claude:{db:{[PROPOSAL]:{summary:'Use the shared checkout',spec,base:0,from:'Claude',at:AT}}}});
    await expect.poll(async()=>(await dbState(frame)).docs[DECISION]).toMatchObject({decision:'invalid',for:AT});
    const decision=(await dbState(frame)).docs[DECISION];
    expect(Array.isArray(decision.findings) && decision.findings.length>0).toBe(true);
    expectFlattenRemedy(decision.findings.join('\n'));
    await expect(editor.locator('#artifact-agent').getByRole('button',{name:'Accept',exact:true})).toHaveCount(0);
    expect(await publishes(frame)).toEqual([]);
    expect(await probe(frame)).toEqual({calls:[],errors:[]});
  });
}
