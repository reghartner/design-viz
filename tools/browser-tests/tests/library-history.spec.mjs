import {mkdir,writeFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {editorSpec} from '../fixtures/editor-spec.mjs';
import {publishLibrary} from '../../canon/library.mjs';

/* #1495 The hosted Workbench's library diagrams get the History that artifacts have, built from
   merged PRs on main (tools/canon/history.mjs writes workbench/library-history/<id>/). Readers
   only view and compare: there is no Save here. Desktop only.

   Contract matrix (rule -> test):
   B1 a library diagram with a generated history.json shows History; it lists the versions
      newest first with their PR titles and merge authors                              -> T1
   B2 comparing two versions opens the shared compare view with the change list          -> T1
   B3 no Save is offered; leaving the reader removes History                             -> T1
   B4 a library diagram without history.json shows no History button                     -> T2 */
const FOLDER='library-history-fixture';
const AT=n=>'2026-11-0'+n+'T09:00:00.000Z';

function spec(backend){
  const raw=editorSpec();
  delete raw.page.canon;delete raw.page.blocks[0].diagram.layouts;delete raw.page.blocks[0].diagram.defaultLayout;
  raw.page.blocks[0].diagram.nodes.b.title=backend;
  return raw;
}
async function publish(server){
  const root=path.join(server.root,FOLDER),workbench=path.join(root,'workbench');
  await mkdir(workbench,{recursive:true});
  for(const [from,to] of [['workbench.html','flowspec.html'],['catalog.json','catalog.json'],['starters.json','starters.json']])await cp(path.join(server.root,from),path.join(workbench,to));
  const copies={1:JSON.stringify(spec('Backend'),null,2)+'\n',2:JSON.stringify(spec('Sorting service'),null,2)+'\n'};
  for(const [id,title,raw] of [['first','First story',copies[2]],['second','Second story',copies[1]]]){
    const parsed=JSON.parse(raw);parsed.page.title=title;
    const folder=path.join(root,'diagrams',id);await mkdir(folder,{recursive:true});
    await writeFile(path.join(folder,id+'.spec.json'),JSON.stringify(parsed));
  }
  // What the generator writes for "first": two merged PRs. "second" has no history.
  const history=path.join(workbench,'library-history/first');
  await mkdir(path.join(history,'versions'),{recursive:true});
  await writeFile(path.join(history,'history.json'),JSON.stringify({version:1,versions:[
    {n:1,at:AT(1),by:null,note:'Add the delivery flow (#11)',author:'Riley Example',changes:null,bytes:Buffer.byteLength(copies[1])},
    {n:2,at:AT(2),by:null,note:'Rename the backend (#12)',author:'Sam Example',changes:null,bytes:Buffer.byteLength(copies[2])}]},null,2));
  for(const n of [1,2])await writeFile(path.join(history,'versions',n+'.spec.json'),copies[n]);
  await writeFile(path.join(root,'canon.json'),JSON.stringify({version:1,diagrams:['first','second'].map(id=>({folder:'diagrams/'+id,owner:'group:default/home'}))}));
  await publishLibrary({registryPath:path.join(root,'canon.json'),output:path.join(workbench,'diagrams.json')});
  return server.origin+'/'+FOLDER+'/workbench/flowspec.html';
}
test.afterEach(async({server})=>{await rm(path.join(server.root,FOLDER),{recursive:true,force:true});});

async function openReader(page,url,id){
  await page.goto(url+'?diagram='+id);
  await expect(page.locator('#canon-reader-edit')).toBeEnabled();
}
const items=page=>page.locator('#artifact-compare .compare-rail button.compare-rail-item');

test('T1 a library diagram lists its merged-PR versions and compares them, read only',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'first');
  const open=page.locator('#artifact-history-open');
  await expect(open,'History is offered for a library diagram with history.json').toBeVisible();
  await open.click();
  const panel=page.locator('#artifact-history');await expect(panel).toBeVisible();
  const rows=panel.locator('#artifact-history-list > li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Version 2');await expect(rows.nth(0)).toContainText('Rename the backend (#12)');await expect(rows.nth(0)).toContainText('Sam Example');
  await expect(rows.nth(1)).toContainText('Version 1');await expect(rows.nth(1)).toContainText('Add the delivery flow (#11)');await expect(rows.nth(1)).toContainText('Riley Example');
  await expect(panel).not.toContainText('Published outside the editor');
  await expect(panel.locator('#artifact-history-removed')).toBeHidden();
  // Compare version 1 with version 2 in the shared compare view.
  await panel.locator('#artifact-compare-from').selectOption('1');
  await panel.locator('#artifact-compare-to').selectOption('2');
  await panel.getByRole('button',{name:'Compare',exact:true}).click();
  await expect(panel.locator('#artifact-compare-status')).toHaveText('Changes from version 1 to version 2.');
  await expect(items(page).filter({hasText:'Modified · Node Sorting service · title'})).toHaveCount(1);
  // Read only: there is nothing to Save on this host.
  await expect(page.locator('#artifact-save')).toHaveCount(0);
  await expect(panel.getByRole('button',{name:/Save/})).toHaveCount(0);
  await panel.getByRole('button',{name:'Close',exact:true}).click();
  await expect(panel).toBeHidden();
  // Leaving the reader removes this diagram's History.
  await page.locator('[data-welcome-back]:visible').first().click();
  await expect(page.locator('#canon-reader-edit')).toBeDisabled();
  await expect(page.locator('#artifact-history-open')).toHaveCount(0);
  await expect(page.locator('#artifact-history')).toHaveCount(0);
});

test('T2 a library diagram without history.json shows no History button',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'second');
  await expect(page.locator('#canon-reader')).toContainText('Backend');
  await expect(page.locator('#artifact-history-open')).toHaveCount(0);
  // The generated folder for another diagram does not leak into this one.
  await openReader(page,url,'first');
  await expect(page.locator('#artifact-history-open')).toHaveCount(1);
});
