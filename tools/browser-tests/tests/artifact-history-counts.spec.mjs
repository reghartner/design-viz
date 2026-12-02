import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe,publishes,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1460 Artifact Workbench history: entries whose changes are null (a history an agent wrote,
   for example backfilled from git) show counts computed from the stored copies, version n-1
   against n, with the editor's Save comparison. The oldest has none. Display only: viewing
   History publishes nothing. Runs in the emulated claude.ai artifact frame. Desktop only. */
const {openArtifact}=artifactHost(test);

async function stored(){
  const base=await readFile(FIXTURE,'utf8'),raw=JSON.parse(base),copies={1:base};
  raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';copies[2]=JSON.stringify(raw,null,2);
  raw.page.blocks[0].diagram.nodes.audit={title:'Audit log'};raw.page.blocks[0].diagram.rows[0].push('audit');copies[3]=JSON.stringify(raw,null,2);
  const versions=[1,2,3].map(n=>({n,at:'2026-11-2'+n+'T09:00:00.000Z',by:null,note:'From git',changes:null,bytes:Buffer.byteLength(copies[n])}));
  return {copies,versions};
}
async function serve(page,server,state){
  const base=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions:state.versions}))));
  await page.context().route(base+'flowspec.json',route=>route.fulfill(json(state.copies[3])));
  await page.context().route(base+'versions/*.spec.json',route=>{
    const n=Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1]);
    return state.copies[n]?route.fulfill(json(state.copies[n])):route.fulfill({status:404,body:'missing'});
  });
}

test('History computes the counts an agent-written history.json leaves out, from the stored copies',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history');await expect(panel).toBeVisible();
  const row=n=>panel.locator('#artifact-history-list button.artifact-history-row[data-version="'+n+'"]');
  await expect(panel.locator('#artifact-history-list > li')).toHaveCount(3);
  await expect(row(3).locator('.artifact-history-counts')).toHaveText('1 added, 1 changed');
  await expect(row(2).locator('.artifact-history-counts')).toHaveText('1 changed');
  await expect(row(1)).toContainText('Version 1');
  await expect(row(1).locator('.artifact-history-counts')).toHaveCount(0);
  // Viewing never writes history.json.
  expect(await publishes(frame)).toEqual([]);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a missing stored copy leaves those rows without counts and History keeps working',async({page,server,audit})=>{
  const state=await stored();delete state.copies[2];
  const missing=server.origin+'/artifact/versions/2.spec.json';audit.allowStatus(404,value=>value===missing);
  await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history'),row=n=>panel.locator('#artifact-history-list button.artifact-history-row[data-version="'+n+'"]');
  await expect(panel.locator('#artifact-history-list > li')).toHaveCount(3);
  await expect(row(3)).toContainText('Version 3');await expect(row(2)).toContainText('Version 2');
  // Neither 1 → 2 nor 2 → 3 can be compared without copy 2.
  await expect(row(3).locator('.artifact-history-counts')).toHaveCount(0);
  await expect(row(2).locator('.artifact-history-counts')).toHaveCount(0);
  // The compare of two available versions still works.
  await panel.getByLabel('From',{exact:true}).selectOption('1');await panel.getByLabel('To',{exact:true}).selectOption('3');
  await panel.getByRole('button',{name:'Compare',exact:true}).click();
  await expect(editor.locator('#artifact-compare .compare-rail button.compare-rail-item').filter({hasText:'Added · Node Audit log'})).toHaveCount(1);
});
