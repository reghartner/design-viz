import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,probe,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1448 Artifact Workbench host mode: the page opens the flowspec.json published beside it
   inside the emulated claude.ai artifact frame (helpers/artifact-frame.mjs). Since #1456 it opens
   read-only; these editing contracts choose Edit first (editArtifact). */
const {openArtifact}=artifactHost(test);

test('the artifact editor opens flowspec.json from beside it in a sandboxed cross-origin frame and edits it',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  expect(await probe(frame),'the sandbox recorder ran in the editor frame').toEqual({calls:[],errors:[]});
  const canvas=editor.locator('#docview');
  // Edit opened the editor on the fixture's nodes, not Home.
  await expect(editor.locator('#workbench-workspace')).toBeVisible();
  await expect(editor.locator('#workbench-welcome')).toBeHidden();
  await expect(canvas.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await expect(canvas.locator('.node[data-dv-node=sorter]')).toContainText('Sorting service');
  await expect(canvas.locator('.node[data-dv-node=archive]')).toContainText('Cold archive');
  // flowspec.json is the saved baseline, not an edit.
  expect(JSON.parse(await editor.locator('#src').inputValue())).toEqual(JSON.parse(await readFile(FIXTURE,'utf8')));
  await expect(editor.locator('#undo-builder')).toBeDisabled();
  // What cannot work in the frame is not offered: exports, working files and folders, local
  // repositories, local agent pairing.
  await expect(editor.locator('#workspace-export')).toBeHidden();
  await editor.locator('#editor-tab-file').click();
  await expect(editor.locator('#editor-file')).toBeVisible();
  for(const id of ['working-file-open','working-folder-open','local-sources-select'])
    await expect(editor.locator('#'+id),id).toBeHidden();
  await expect(editor.locator('#editor-tab-agent')).toBeHidden();
  // An ordinary edit reaches the canvas.
  await editor.locator('#editor-tab-outline').click();await editor.locator('#outline-search').fill('Sorting');
  await editor.locator('.outline-item').filter({hasText:'Sorting service'}).click();await editor.locator('#outline-inspect').click();
  const name=editor.locator('#guide').getByLabel('Name',{exact:true});await name.fill('Renamed sorter');await name.press('Enter');
  await expect(canvas.locator('.node[data-dv-node=sorter]')).toContainText('Renamed sorter');
  await expect(editor.locator('#undo-builder')).toBeEnabled();
  expect(JSON.parse(await editor.locator('#src').inputValue()).page.blocks[0].diagram.nodes.sorter.title).toBe('Renamed sorter');
  expect(await probe(frame),'no dialog, picker or download call, and no page error in the frame').toEqual({calls:[],errors:[]});
});

for(const [label,serve,status] of [
  ['missing',route=>route.fulfill({status:404,body:'not found'}),404],
  ['not JSON',route=>route.fulfill({status:200,contentType:'application/json',body:'{"page": '}),0],
  ['an invalid diagram',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({page:{title:'Broken',blocks:[{heading:'Broken',diagram:{nodes:{a:{title:'A'}},rows:[['a','ghost']]}}]}})}),0],
]){
  test('a '+label+' flowspec.json shows an in-page error, not a blank editor or Home',async({page,server,audit})=>{
    const url=server.origin+'/artifact/flowspec.json';
    if(status)audit.allowStatus(status,value=>value===url);
    await page.context().route(url,serve);
    const {editor,frame}=await openArtifact(page,server,audit);
    const error=editor.getByRole('alert').filter({hasText:'flowspec.json'});
    await expect(error).toBeVisible();
    await expect(editor.locator('#workbench-welcome')).toBeHidden();
    await expect(editor.locator('#docview .node[data-dv-node]')).toHaveCount(0);
    expect(await probe(frame),'no dialog, picker or download call, and no page error in the frame').toEqual({calls:[],errors:[]});
  });
}

/* Combined review of the artifact Workbench: extracting selected nodes into a separate document
   ends in "Download destination JSON", which the artifact frame cannot do. Only Local zoom is
   offered there. */
test('extracting selected nodes offers only Local zoom in the artifact page, never a download',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});await editArtifact(editor);
  const canvas=editor.locator('#docview');
  await canvas.locator('.node[data-dv-node=inbox]').click();
  await canvas.locator('.node[data-dv-node=sorter]').click({modifiers:['Shift']});
  await editor.getByRole('button',{name:'Create domain from selected nodes',exact:true}).click();
  const preview=editor.locator('.extraction-preview');await expect(preview).toBeVisible();
  const destination=preview.getByRole('combobox',{name:'Destination',exact:true});
  await expect(destination).toHaveValue('local');
  await expect(destination.locator('option')).toHaveText(['Local zoom']);
  await expect(preview.getByRole('button',{name:'Download destination JSON',exact:true})).toBeHidden();
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});
