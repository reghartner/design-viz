import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test,expect} from '../helpers/test.mjs';

/* #1448 Artifact Workbench host mode. Claude publishes the artifact editor page as
   artifact/index.html with the diagram beside it as artifact/flowspec.json. claude.ai shows
   that page in a cross-origin frame (measured 2026-11-30, epic #1447) whose sandbox has no
   allow-modals or allow-downloads: alert/confirm/prompt are ignored and the File System
   Access pickers throw "Cross origin sub frames aren't allowed to show a file picker".
   This host page reproduces that frame on a second, cross-site origin: a real loopback server
   at localhost, while the editor is served from 127.0.0.1. Both are local addresses, so
   Chromium's Local Network Access checks allow the frame, as they do for a public claude.ai
   page framing a public artifact origin. The editor frame records every dialog, picker and
   download-anchor call; none may happen. Desktop only. */
const SANDBOX='allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups';
const FIXTURE=new URL('../fixtures/artifact-flowspec.json',import.meta.url);

function recordSandboxCalls(){
  if(!/\/artifact\/index\.html$/.test(location.pathname))return;
  const probe=window.__artifactProbe={calls:[],errors:[]};
  for(const [name,result] of [['alert',undefined],['confirm',false],['prompt',null]])
    window[name]=function(){probe.calls.push(name);return result;};
  // The real frame keeps these functions; calling one fails. The editor must not call them.
  for(const name of ['showOpenFilePicker','showDirectoryPicker','showSaveFilePicker'])
    window[name]=function(){probe.calls.push(name);return Promise.reject(new DOMException('Cross origin sub frames aren\'t allowed to show a file picker.','SecurityError'));};
  const click=HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click=function(){if(this.hasAttribute('download')){probe.calls.push('download '+this.download);return;}return click.call(this);};
  window.addEventListener('error',event=>probe.errors.push(String(event.message)));
  window.addEventListener('unhandledrejection',event=>probe.errors.push(String(event.reason && event.reason.message || event.reason)));
}

let hostPage='',host;
test.beforeAll(async()=>{
  // Unspecified address: dual-stack, so localhost reaches it over ::1 or 127.0.0.1.
  host=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(hostPage);});
  await new Promise(resolve=>host.listen(0,resolve));
});
test.afterAll(async()=>{if(host)await new Promise(resolve=>host.close(resolve));});

async function openArtifact(page,server,audit){
  const url='http://localhost:'+host.address().port+'/claude-frame.html';
  hostPage='<!doctype html><meta charset="utf-8"><title>Artifact host</title>'+
    '<style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style>'+
    '<iframe title="Artifact" sandbox="'+SANDBOX+'" src="'+server.origin+'/artifact/index.html"></iframe>';
  // The audit aborts other origins; this one exact page goes through to the host server.
  await audit.mockExternal(url,route=>route.continue());
  await page.addInitScript(recordSandboxCalls);
  await page.goto(url);
  const frame=page.frame({url:server.origin+'/artifact/index.html'});
  expect(frame,'the editor frame loaded from the page origin').not.toBeNull();
  expect(new URL(page.url()).origin).not.toBe(server.origin);
  return {editor:page.frameLocator('iframe'),frame};
}
async function probe(frame){return frame.evaluate(()=>window.__artifactProbe);}

test('the artifact editor opens flowspec.json from beside it in a sandboxed cross-origin frame and edits it',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit);
  expect(await probe(frame),'the sandbox recorder ran in the editor frame').toEqual({calls:[],errors:[]});
  const canvas=editor.locator('#docview');
  // Opened straight into the editor: the fixture's nodes, not Home.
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
