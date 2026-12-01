import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,probe,publishes,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1449 Artifact Workbench: edits stay a draft until Save, and each Save stores a version with
   one artifact.publish(files) call: flowspec.json, versions/<n>.spec.json and history.json.
   The editor runs in the emulated claude.ai artifact frame with a stub runtime that records
   each publish (helpers/artifact-frame.mjs). Desktop only. */
const {openArtifact}=artifactHost(test);
const MB=1024*1024;

async function fixture(){return readFile(FIXTURE,'utf8');}
function urls(server){const base=server.origin+'/artifact/';return {history:base+'history.json',flowspec:base+'flowspec.json',version:n=>base+'versions/'+n+'.spec.json'};}
// A freshly published artifact has no history.json; the static server answers 404.
function freshArtifact(server,audit){const url=urls(server).history;audit.allowStatus(404,value=>value===url);}
async function serve(page,url,body){await page.context().route(url,route=>route.fulfill({status:200,contentType:'application/json',body}));}
function stored(versions){return JSON.stringify({version:1,versions});}
function entry(n,bytes){return {n,at:'2026-11-20T09:00:00.000Z',by:'user-0',note:'',changes:null,bytes};}

async function rename(editor,from,to){
  await editor.locator('#editor-tab-outline').click();await editor.locator('#outline-search').fill(from);
  await editor.locator('.outline-item').filter({hasText:from}).click();await editor.locator('#outline-inspect').click();
  const name=editor.locator('#guide').getByLabel('Name',{exact:true});await name.fill(to);await name.press('Enter');
  await expect(editor.locator('#docview')).toContainText(to);
}
async function save(editor,note){
  await editor.locator('#artifact-save').click();
  const form=editor.locator('#artifact-save-form');await expect(form).toBeVisible();
  if(note!==undefined)await form.getByLabel('Note (optional)',{exact:true}).fill(note);
  await form.getByRole('button',{name:'Save version',exact:true}).click();
}
const content=file=>file && typeof file==='object'?file.content:file;
const history=call=>JSON.parse(content(call['history.json']));

test('Save is offered only for unsaved edits, and the first Save of a fresh artifact stores versions 1 and 2',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  const published=await fixture(),button=editor.locator('#artifact-save'),status=editor.locator('#artifact-save-status');
  await expect(editor.locator('#docview')).toContainText('Sorting service');
  await expect(button).toBeVisible();await expect(button).toBeDisabled();
  await rename(editor,'Sorting service','Renamed sorter');
  await expect(button).toBeEnabled();
  expect(await publishes(frame),'an edit stays a local draft').toEqual([]);
  await save(editor,'Renamed the sorter');
  await expect(status).toContainText('Saved version 2');
  const [first]=await publishes(frame),edited=await editor.locator('#src').inputValue();
  expect(Object.keys(first).sort()).toEqual(['flowspec.json','history.json','versions/1.spec.json','versions/2.spec.json']);
  expect(content(first['flowspec.json'])).toBe(edited);
  expect(content(first['versions/1.spec.json']),'the published diagram is version 1, byte for byte').toBe(published);
  expect(content(first['versions/2.spec.json'])).toBe(edited);
  const [v1,v2]=history(first).versions;
  expect(history(first).versions).toHaveLength(2);
  expect(v1).toMatchObject({n:1,by:null,note:'Published outside the editor'});
  expect(v2).toMatchObject({n:2,by:'user-1',note:'Renamed the sorter',bytes:Buffer.byteLength(edited)});
  expect(Date.parse(v2.at)).toBeGreaterThan(Date.now()-5*60*1000);
  expect(v2.changes).toEqual({added:expect.any(Number),removed:expect.any(Number),modified:expect.any(Number)});
  expect(v2.changes.added+v2.changes.removed+v2.changes.modified).toBeGreaterThan(0);
  // Saved: nothing is unsaved until the next edit, and that Save is version 3 with no note.
  await expect(button).toBeDisabled();
  await rename(editor,'Cold archive','Deep archive');await expect(button).toBeEnabled();
  await save(editor);await expect(status).toContainText('Saved version 3');
  const second=(await publishes(frame))[1];
  expect(Object.keys(second).sort()).toEqual(['flowspec.json','history.json','versions/3.spec.json']);
  expect(history(second).versions.map(v=>[v.n,v.note])).toEqual([[1,'Published outside the editor'],[2,'Renamed the sorter'],[3,'']]);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a Save on a diagram republished from outside the editor records that file first',async({page,server,audit})=>{
  const u=urls(server);await serve(page,u.history,stored([entry(4,10),entry(5,10)]));await serve(page,u.version(5),'{"older":"copy"}');
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{userId:'user-7'}});await editArtifact(editor);
  await rename(editor,'Sorting service','Renamed sorter');await save(editor);
  await expect(editor.locator('#artifact-save-status')).toContainText('Saved version 7');
  const [call]=await publishes(frame);
  expect(Object.keys(call).sort()).toEqual(['flowspec.json','history.json','versions/6.spec.json','versions/7.spec.json']);
  expect(content(call['versions/6.spec.json'])).toBe(await fixture());
  expect(history(call).versions.map(v=>[v.n,v.by,v.note])).toEqual([[4,'user-0',''],[5,'user-0',''],[6,null,'Published outside the editor'],[7,'user-7','']]);
});

test('Save prunes to 100 copies and to 20 MB of copies in the same publish, oldest first',async({page,server,audit})=>{
  const u=urls(server),published=await fixture();
  await serve(page,u.history,stored(Array.from({length:100},(_,i)=>entry(i+1,10))));await serve(page,u.version(100),published);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  await rename(editor,'Sorting service','Renamed sorter');await save(editor);
  await expect(editor.locator('#artifact-save-status')).toContainText('Saved version 101');
  const [call]=await publishes(frame);
  expect(call['versions/1.spec.json'],'the oldest copy is deleted').toBeNull();
  expect(Object.keys(call).sort()).toEqual(['flowspec.json','history.json','versions/1.spec.json','versions/101.spec.json']);
  const kept=history(call).versions;expect(kept).toHaveLength(100);expect([kept[0].n,kept.at(-1).n]).toEqual([2,101]);
});

test('Save prunes version copies above 20 MB, oldest first',async({page,server,audit})=>{
  const u=urls(server),published=await fixture();
  await serve(page,u.history,stored([entry(1,9*MB),entry(2,9*MB),entry(3,2*MB)]));await serve(page,u.version(3),published);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  await rename(editor,'Sorting service','Renamed sorter');await save(editor);
  await expect(editor.locator('#artifact-save-status')).toContainText('Saved version 4');
  const [call]=await publishes(frame);
  expect(call['versions/1.spec.json']).toBeNull();expect(call).not.toHaveProperty('versions/2.spec.json');
  expect(history(call).versions.map(v=>v.n)).toEqual([2,3,4]);
});

test('a conflicting Save keeps the draft: the editor reopens on the newer version and offers the draft back',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{reject:{code:'conflict',once:true}}});await editArtifact(editor);
  await rename(editor,'Sorting service','Renamed sorter');const draft=await editor.locator('#src').inputValue();
  // Someone else's Save wins first: the shell reloads this view to their flowspec.json.
  const theirs=(await fixture()).replace('Cold archive','Their archive');await serve(page,urls(server).flowspec,theirs);
  await save(editor);
  // The reload opens the read-only view of their version, never the draft; Edit opens the editor.
  await expect(editor.locator('#artifact-reader-view')).toContainText('Their archive');
  await expect(editor.locator('#artifact-reader-view')).not.toContainText('Renamed sorter');
  await editArtifact(editor);
  await expect(editor.locator('#docview')).toContainText('Their archive');
  await expect(editor.locator('#docview')).not.toContainText('Renamed sorter');
  expect(await editor.locator('#src').inputValue(),'the newer version opens, the draft is not applied').toBe(theirs);
  await expect(editor.locator('#artifact-save')).toBeDisabled();
  const offer=editor.locator('#artifact-draft-offer');await expect(offer).toBeVisible();
  await offer.getByRole('button',{name:'Restore my changes',exact:true}).click();
  expect(await editor.locator('#src').inputValue()).toBe(draft);
  await expect(editor.locator('#docview')).toContainText('Renamed sorter');await expect(offer).toBeHidden();
  await expect(editor.locator('#artifact-save')).toBeEnabled();
  expect(await publishes(frame),'only the rejected publish was attempted').toHaveLength(1);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a viewer without write access has no Save control and is told saving is not available',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  // #1456: such a viewer reads the diagram; there is no editor and no Edit.
  const reader=editor.locator('#artifact-reader');await expect(reader).toHaveAttribute('data-access','read');
  await expect(reader).toContainText('Read only');
  await expect(editor.locator('#artifact-edit')).toHaveCount(0);await expect(editor.locator('#workbench-workspace')).toBeHidden();
  await expect(editor.locator('#artifact-save')).toHaveCount(0);
  expect(await publishes(frame)).toEqual([]);
});

test('a not_writer rejection removes Save and keeps the edit',async({page,server,audit})=>{
  freshArtifact(server,audit);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{reject:{code:'not_writer'}}});await editArtifact(editor);
  await rename(editor,'Sorting service','Renamed sorter');const draft=await editor.locator('#src').inputValue();
  await save(editor);
  await expect(editor.locator('#artifact-readonly')).toContainText('Saving is not available to you');
  await expect(editor.locator('#artifact-save')).toHaveCount(0);
  expect(await editor.locator('#src').inputValue()).toBe(draft);
  expect(await publishes(frame)).toHaveLength(1);
});

test('without the artifact runtime the page offers no Save',async({page,server,audit})=>{
  const {editor}=await openArtifact(page,server,audit,{claude:{artifact:false}});
  // #1456: read-only view only; no Edit, so no editor and no Save.
  const reader=editor.locator('#artifact-reader');await expect(reader).toHaveAttribute('data-access','read');
  await expect(editor.locator('#artifact-reader-view')).toContainText('Sorting service');
  await expect(editor.locator('#artifact-edit')).toHaveCount(0);await expect(editor.locator('#artifact-save')).toHaveCount(0);
});
