import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,probe,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1450 Artifact Workbench history: History lists the versions #1449 stores (history.json and
   versions/<n>.spec.json beside the page) newest first, and compares any two with the shared
   compare view. Each viewer's browser remembers the newest version they have looked at and later
   offers "N changes since you last looked". Runs in the emulated claude.ai artifact frame
   (helpers/artifact-frame.mjs). Desktop only. */
const {openArtifact}=artifactHost(test);
const SEEN='flowview-artifact-seen:/artifact/index.html';
const AT=n=>'2026-11-2'+n+'T09:00:00.000Z';

async function stored(){
  const base=await readFile(FIXTURE,'utf8'),raw=JSON.parse(base),copies={3:base};
  raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';copies[4]=JSON.stringify(raw,null,2);
  raw.page.blocks[0].diagram.nodes.audit={title:'Audit log'};raw.page.blocks[0].diagram.rows[0].push('audit');copies[5]=JSON.stringify(raw,null,2);
  return {raw,copies,versions:[
    {n:3,at:AT(3),by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(copies[3])},
    {n:4,at:AT(4),by:'user-ann',note:'Rename the sorter',changes:{added:0,removed:0,modified:1},bytes:Buffer.byteLength(copies[4])},
    {n:5,at:AT(5),by:'user-gone',note:'',changes:{added:1,removed:0,modified:1},bytes:Buffer.byteLength(copies[5])}]};
}
// Serves history.json, the version copies and flowspec.json (the newest copy) from `state`.
async function serve(page,server,state){
  const base=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions:state.versions}))));
  await page.context().route(base+'flowspec.json',route=>route.fulfill(json(state.copies[state.versions.at(-1).n])));
  await page.context().route(base+'versions/*.spec.json',route=>{
    const n=Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1]);
    return state.copies[n]?route.fulfill(json(state.copies[n])):route.fulfill({status:404,body:'missing'});
  });
}
// Someone else saves version n, renaming the archive node.
function addVersion(state,n,title){
  state.raw.page.blocks[0].diagram.nodes.archive.title=title;
  state.copies[n]=JSON.stringify(state.raw,null,2);
  state.versions.push({n,at:AT(n % 10),by:'user-ann',note:'',changes:{added:0,removed:0,modified:1},bytes:Buffer.byteLength(state.copies[n])});
}
const frameOf=(page,server)=>page.frame({url:server.origin+'/artifact/index.html'});
const seen=(page,server)=>frameOf(page,server).evaluate(key=>{try{return localStorage.getItem(key);}catch(error){return 'unavailable';}},SEEN);
const items=editor=>editor.locator('#artifact-compare .compare-rail button.compare-rail-item');

async function openHistory(editor){
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history');await expect(panel).toBeVisible();
  return panel;
}
async function closeHistory(editor){
  await editor.locator('#artifact-history').getByRole('button',{name:'Close',exact:true}).click();
  await expect(editor.locator('#artifact-history')).toBeHidden();
}

test('a read-only viewer lists the stored versions newest first and compares any two',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:{'user-ann':'Ann'}}});
  // #1456: a read-only viewer reads the diagram; History works from that view.
  await expect(editor.locator('#artifact-reader-view')).toContainText('Audit log');
  const panel=await openHistory(editor),rows=panel.locator('#artifact-history-list > li');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Version 5');await expect(rows.nth(0)).toContainText('Someone');
  await expect(rows.nth(1)).toContainText('Version 4');await expect(rows.nth(1)).toContainText('Ann');await expect(rows.nth(1)).toContainText('Rename the sorter');
  await expect(rows.nth(2)).toContainText('Version 3');await expect(rows.nth(2)).toContainText('Published outside the editor');
  await expect(panel.locator('#artifact-history-removed')).toHaveText('2 older versions were removed.');
  // Choosing a version compares it with the version before it, Focused first, Full diagram available.
  await rows.nth(1).getByRole('button').first().click();
  await expect(items(editor).filter({hasText:'Modified · Node Sorting hub · title'})).toHaveCount(1);
  await expect(items(editor).filter({hasText:'Audit log'})).toHaveCount(0);
  await expect(panel.locator('#artifact-compare').getByRole('button',{name:'Full diagram',exact:true})).toBeVisible();
  await expect(panel.locator('#artifact-compare').getByRole('button',{name:'Focused',exact:true})).toBeVisible();
  // Any two versions.
  await panel.getByLabel('From',{exact:true}).selectOption('3');await panel.getByLabel('To',{exact:true}).selectOption('5');
  await panel.getByRole('button',{name:'Compare',exact:true}).click();
  await expect(items(editor).filter({hasText:'Added · Node Audit log'})).toHaveCount(1);
  await expect(items(editor).filter({hasText:'Modified · Node Sorting hub · title'})).toHaveCount(1);
  await closeHistory(editor);
  await expect(editor.locator('#artifact-save')).toHaveCount(0);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('"changes since you last looked" appears only once newer versions exist, until opened or dismissed',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  const banner=editor.locator('#artifact-since');
  // First visit: the newest version is remembered and nothing is offered.
  await expect.poll(()=>seen(page,server)).toBe('5');await expect(banner).toBeHidden();
  await page.reload();await openHistory(editor);await expect(banner).toBeHidden();await closeHistory(editor);
  // Someone saves version 6: offered on the next visit, and a reload does not hide it.
  addVersion(state,6,'Deep archive');
  await page.reload();await expect(banner).toBeVisible();await expect(banner).toContainText('1 change since you last looked');
  await page.reload();await expect(banner).toBeVisible();expect(await seen(page,server)).toBe('5');
  await banner.getByRole('button',{name:'Show changes',exact:true}).click();
  await expect(editor.locator('#artifact-history')).toBeVisible();
  await expect(items(editor).filter({hasText:'Modified · Node Deep archive · title'})).toHaveCount(1);
  await expect.poll(()=>seen(page,server)).toBe('6');await expect(banner).toBeHidden();
  await page.reload();await openHistory(editor);await expect(banner).toBeHidden();await closeHistory(editor);
  // Version 7, dismissed instead of opened.
  addVersion(state,7,'Cold storage');
  await page.reload();await expect(banner).toContainText('1 change since you last looked');
  await banner.getByRole('button',{name:'Dismiss',exact:true}).click();await expect(banner).toBeHidden();
  await expect.poll(()=>seen(page,server)).toBe('7');
  await page.reload();await openHistory(editor);await expect(banner).toBeHidden();
});

test('when the remembered version was pruned, the changes are shown from the oldest stored version',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  await expect.poll(()=>seen(page,server)).toBe('5');
  await frameOf(page,server).evaluate(key=>localStorage.setItem(key,'1'),SEEN);
  await page.reload();
  const banner=editor.locator('#artifact-since');
  await expect(banner).toContainText('4 changes since you last looked');
  await expect(banner).toContainText('Versions before 3 were removed');
  await banner.getByRole('button',{name:'Show changes',exact:true}).click();
  await expect(items(editor).filter({hasText:'Modified · Node Sorting hub · title'})).toHaveCount(1);
  await expect(items(editor).filter({hasText:'Added · Node Audit log'})).toHaveCount(1);
  await expect.poll(()=>seen(page,server)).toBe('5');
});

/* Review ruling (cycle 1): the remembered version only moves forward. Opening any comparison
   remembers its newer version, dismissing remembers the newest, this viewer's Save remembers the
   version it created, and the banner is recomputed after each; a reload never moves it back. */
test('opening a comparison from History is remembered, so a reload offers only what was not opened',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  await expect.poll(()=>seen(page,server)).toBe('5');
  addVersion(state,6,'Deep archive');addVersion(state,7,'Cold storage');
  await page.reload();
  const banner=editor.locator('#artifact-since');await expect(banner).toContainText('2 changes since you last looked');
  const panel=await openHistory(editor),row=n=>panel.locator('#artifact-history-list button.artifact-history-row[data-version="'+n+'"]');
  await row(6).click();await expect(items(editor).filter({hasText:'Modified · Node Deep archive · title'})).toHaveCount(1);
  await expect.poll(()=>seen(page,server)).toBe('6');
  await expect(banner).toContainText('1 change since you last looked');
  // An older comparison does not move it back.
  await row(4).click();await expect(items(editor).filter({hasText:'Modified · Node Sorting hub · title'})).toHaveCount(1);
  expect(await seen(page,server)).toBe('6');
  await row(7).click();await expect(items(editor).filter({hasText:'Modified · Node Cold storage · title'})).toHaveCount(1);
  await expect.poll(()=>seen(page,server)).toBe('7');await expect(banner).toBeHidden();
  await page.reload();await openHistory(editor);await expect(banner).toBeHidden();expect(await seen(page,server)).toBe('7');
});

test('this viewer\'s Save is remembered, hides the pending banner, and nothing moves it back',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  await expect.poll(()=>seen(page,server)).toBe('5');
  await frameOf(page,server).evaluate(key=>localStorage.setItem(key,'4'),SEEN);
  await page.reload();
  const banner=editor.locator('#artifact-since');await expect(banner).toContainText('1 change since you last looked');
  // Save version 6 (#1456: from the editor, which Edit opens).
  await editArtifact(editor);await expect(banner).toContainText('1 change since you last looked');
  await editor.locator('#editor-tab-outline').click();await editor.locator('#outline-search').fill('Cold archive');
  await editor.locator('.outline-item').filter({hasText:'Cold archive'}).click();await editor.locator('#outline-inspect').click();
  const name=editor.locator('#guide').getByLabel('Name',{exact:true});await name.fill('Deep archive');await name.press('Enter');
  await editor.locator('#artifact-save').click();
  await editor.locator('#artifact-save-form').getByRole('button',{name:'Save version',exact:true}).click();
  await expect(editor.locator('#artifact-save-status')).toContainText('Saved version 6');
  await expect.poll(()=>seen(page,server)).toBe('6');await expect(banner).toBeHidden();
  // The page beside this view still serves version 5 (the stub publishes nowhere): a reload must not move it back.
  await page.reload();await openHistory(editor);await expect(banner).toBeHidden();expect(await seen(page,server)).toBe('6');
});
