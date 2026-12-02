import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe} from '../helpers/artifact-frame.mjs';

/* #1456 Artifact Workbench: every viewer opens on a read-only view of flowspec.json. Edit shows
   only when use('artifact') has publish and user.canEdit() is true (as on status boards,
   src/viewer/board-edit.js); it opens the editor with Save as before. History works from the
   read-only view. A browser draft resumes only once the editor opens. Desktop only. */
const {openArtifact}=artifactHost(test);

async function expectReadOnly(editor){
  const reader=editor.locator('#artifact-reader');
  await expect(reader).toBeVisible();
  await expect(reader.locator('#artifact-reader-view .node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await expect(reader.locator('#artifact-reader-view .node[data-dv-node=sorter]')).toContainText('Sorting service');
  await expect(reader).toContainText('Read only');
  // No editor: the workspace and its tools stay hidden.
  await expect(editor.locator('#workbench-workspace')).toBeHidden();
  await expect(editor.locator('#workbench-welcome')).toBeHidden();
  for(const id of ['diagram-add','editor-tab-inspect','undo-builder','open-page-preview'])await expect(editor.locator('#'+id),id).toBeHidden();
  return reader;
}

for(const [label,claude] of [['a viewer who cannot edit',{canEdit:false}],['a page without the artifact runtime',{artifact:false}]]){
  test(label+' gets the read-only view with History and no Edit',async({page,server,audit})=>{
    const {editor,frame}=await openArtifact(page,server,audit,{claude});
    const reader=await expectReadOnly(editor);
    // History opens from the read-only view (this fresh artifact has no saved versions yet).
    await reader.locator('#artifact-history-open').click();
    await expect(editor.locator('#artifact-history')).toBeVisible();
    await expect(editor.locator('#artifact-history-status')).toHaveText('No saved versions yet. Each Save adds one.');
    await editor.locator('#artifact-history').getByRole('button',{name:'Close',exact:true}).click();
    // The page has its answer from the runtime: read access only, and no Edit.
    await expect(reader).toHaveAttribute('data-access','read');
    await expect(editor.locator('#artifact-edit')).toHaveCount(0);
    await expect(editor.locator('#artifact-save')).toHaveCount(0);
    expect(await probe(frame)).toEqual({calls:[],errors:[]});
  });
}

test('an editor opens read-only first; Edit opens the editor on the same diagram with Save',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});
  const reader=await expectReadOnly(editor);
  const edit=reader.getByRole('button',{name:'Edit',exact:true});await expect(edit).toBeVisible();
  await expect(reader).toHaveAttribute('data-access','edit');
  await expect(editor.locator('#artifact-save')).toHaveCount(0);
  await edit.click();
  await expect(reader).toBeHidden();
  await expect(editor.locator('#workbench-workspace')).toBeVisible();
  await expect(editor.locator('#docview .node[data-dv-node=sorter]')).toContainText('Sorting service');
  await expect(editor.locator('#artifact-save')).toBeVisible();await expect(editor.locator('#artifact-save')).toBeDisabled();
  await expect(editor.locator('#artifact-history-open')).toBeVisible();
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('a browser draft of the saved version resumes only in the editor, never as the read-only diagram',async({page,server,audit})=>{
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  await editor.locator('#artifact-reader').getByRole('button',{name:'Edit',exact:true}).click();
  await editor.locator('#editor-tab-outline').click();await editor.locator('#outline-search').fill('Sorting');
  await editor.locator('.outline-item').filter({hasText:'Sorting service'}).click();await editor.locator('#outline-inspect').click();
  const name=editor.locator('#guide').getByLabel('Name',{exact:true});await name.fill('Renamed sorter');await name.press('Enter');
  const frame=()=>page.frame({url:server.origin+'/artifact/index.html'});
  await expect.poll(()=>frame().evaluate(()=>localStorage.getItem('dv-workbench-draft') || '')).toContain('Renamed sorter');
  await page.reload();
  const reader=await expectReadOnly(editor);
  await expect(reader).not.toContainText('Renamed sorter');
  await reader.getByRole('button',{name:'Edit',exact:true}).click();
  await expect(editor.locator('#docview .node[data-dv-node=sorter]')).toContainText('Renamed sorter');
  await expect(editor.locator('#artifact-save')).toBeEnabled();
});

/* Review (cycle 1): until the page has flowspec.json and decides on the read-only view, nothing
   editable shows, however slow the response. */
test('nothing editable shows while flowspec.json is still loading',async({page,server,audit})=>{
  const url=server.origin+'/artifact/flowspec.json';
  let release,requested;const held=new Promise(resolve=>{release=resolve;}),asked=new Promise(resolve=>{requested=resolve;});
  await page.context().route(url,async route=>{requested();await held;await route.continue();});
  const {editor}=await openArtifact(page,server,audit,{claude:{}});
  await asked;
  await expect(editor.locator('html')).not.toHaveClass(/workbench-booting/);
  await expect(editor.locator('#workbench-workspace')).toBeHidden();
  for(const id of ['diagram-add','editor-tab-inspect','editor-tab-json','undo-builder','open-page-preview','src'])await expect(editor.locator('#'+id),id).toBeHidden();
  await expect(editor.locator('#artifact-reader')).toHaveCount(0);
  release();
  await expect(editor.locator('#artifact-reader-view .node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await expect(editor.locator('#workbench-workspace')).toBeHidden();
  // Edit still reveals the editor.
  await editor.locator('#artifact-reader').getByRole('button',{name:'Edit',exact:true}).click();
  await expect(editor.locator('#workbench-workspace')).toBeVisible();
  await expect(editor.locator('#diagram-add')).toBeVisible();
});
