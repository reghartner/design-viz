import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1458 Artifact Workbench: the read-only view opens any stored version on its own. A version
   picker in the read-only bar lists Latest and the stored versions, newest first, and History
   rows offer "View this version". While an older version is shown a high-contrast banner under
   the bar says so and offers Back to latest; it cannot be dismissed or scrolled away, and Edit
   is not offered. A missing or invalid version file is reported and the latest diagram stays.
   Latest is flowspec.json: when it is the newest stored copy that version is listed once, as
   Latest; when Claude republished it without a Save, Latest is "not yet saved as a version" and
   the newest stored version is listed (and marked not latest) on its own.
   Runs in the emulated claude.ai artifact frame (helpers/artifact-frame.mjs). Desktop only. */
const {openArtifact}=artifactHost(test);
const AT=n=>'2026-11-2'+n+'T09:00:00.000Z';

// Versions 3 (published outside the editor), 4 (Ann renames the sorter), 5 (adds Audit log).
async function stored(){
  const base=await readFile(FIXTURE,'utf8'),raw=JSON.parse(base),copies={3:base};
  raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';copies[4]=JSON.stringify(raw,null,2);
  raw.page.blocks[0].diagram.nodes.audit={title:'Audit log'};raw.page.blocks[0].diagram.rows[0].push('audit');copies[5]=JSON.stringify(raw,null,2);
  return {copies,versions:[
    {n:3,at:AT(3),by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(copies[3])},
    {n:4,at:AT(4),by:'user-ann',note:'Rename the sorter',changes:{added:0,removed:0,modified:1},bytes:Buffer.byteLength(copies[4])},
    {n:5,at:AT(5),by:'user-gone',note:'',changes:{added:1,removed:0,modified:1},bytes:Buffer.byteLength(copies[5])}]};
}
async function serve(page,server,state){
  const base=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions:state.versions}))));
  // flowspec.json is the newest stored copy unless Claude republished it (state.flowspec).
  await page.context().route(base+'flowspec.json',route=>route.fulfill(json(state.flowspec || state.copies[5])));
  await page.context().route(base+'versions/*.spec.json',route=>{
    const n=Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1]);
    return state.copies[n]?route.fulfill(json(state.copies[n])):route.fulfill({status:404,body:'missing'});
  });
}
const PROFILES={'user-ann':'Ann'};

function parts(editor){
  const reader=editor.locator('#artifact-reader'),view=editor.locator('#artifact-reader-view');
  return {reader,view,picker:reader.getByRole('combobox',{name:'Version',exact:true}),banner:editor.locator('#artifact-version-banner'),
    edit:reader.getByRole('button',{name:'Edit',exact:true})};
}
async function expectLatest(editor){
  const {view,picker,banner}=parts(editor);
  await expect(view).toContainText('Audit log');await expect(view).toContainText('Sorting hub');
  await expect(banner).toBeHidden();
  await expect(picker).toHaveValue('latest');await expect(picker).toHaveAttribute('data-latest','true');
}
async function expectVersion4(editor){
  const {view,picker,banner}=parts(editor);
  await expect(view).toContainText('Sorting hub');await expect(view).not.toContainText('Audit log');
  await expect(banner).toBeVisible();await expect(banner).toHaveAttribute('role','status');
  await expect(banner).toContainText('You are viewing version 4 of 5');
  await expect(banner).toContainText('by Ann');
  await expect(banner).toContainText('This is not the latest version.');
  await expect(picker).toHaveValue('4');await expect(picker).toHaveAttribute('data-latest','false');
  // The banner stays in view and its button stays usable, also after scrolling.
  await editor.locator('body').evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await expect(banner).toBeInViewport();
  await expect(banner.getByRole('button',{name:'Back to latest',exact:true})).toBeVisible();
  await expect(banner.getByRole('button',{name:/dismiss|close/i})).toHaveCount(0);
}

test('a read-only viewer picks an older version, sees it is not the latest, and goes back',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:PROFILES}});
  const {picker,banner}=parts(editor);
  await expectLatest(editor);
  // flowspec.json is the stored version 5: it is listed once, as Latest.
  const options=picker.locator('option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0)).toHaveText(/^Latest · Version 5 · /);await expect(options.nth(0)).toContainText('Someone');
  await expect(options.nth(1)).toContainText('Version 4');await expect(options.nth(1)).toContainText('Ann');await expect(options.nth(1)).toContainText('Rename the sorter');
  await expect(options.nth(2)).toContainText('Version 3');await expect(options.nth(2)).toContainText('Published outside the editor');
  await picker.selectOption('4');
  await expectVersion4(editor);
  await banner.getByRole('button',{name:'Back to latest',exact:true}).click();
  await expectLatest(editor);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('when flowspec.json was republished without a Save, Latest is not yet a version and stored version 5 is not the latest',async({page,server,audit})=>{
  const state=await stored();
  state.flowspec=state.copies[5].replace('Cold archive','Republished archive');
  await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:PROFILES}});
  const {view,picker,banner}=parts(editor),options=picker.locator('option');
  await expect(view).toContainText('Republished archive');
  await expect(options).toHaveCount(4);
  await expect(options.nth(0)).toHaveText('Latest · not yet saved as a version');
  await expect(options.nth(1)).toContainText('Version 5');await expect(options.nth(1)).toContainText('Someone');
  await picker.selectOption('5');
  await expect(view).toContainText('Cold archive');await expect(view).not.toContainText('Republished archive');
  await expect(banner).toContainText('You are viewing version 5 of 5');
  await expect(banner).toContainText('This is not the latest version.');
  await expect(picker).toHaveAttribute('data-latest','false');
  await banner.getByRole('button',{name:'Back to latest',exact:true}).click();
  await expect(view).toContainText('Republished archive');await expect(banner).toBeHidden();
  await expect(picker).toHaveValue('latest');
});

test('an editor gets no Edit while an older version is shown, and Edit again on Latest',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{profiles:PROFILES}});
  const {picker,edit,reader}=parts(editor);
  await expect(reader).toHaveAttribute('data-access','edit');await expect(edit).toBeVisible();
  await picker.selectOption('4');await expectVersion4(editor);
  await expect(edit).toBeHidden();
  await picker.selectOption('3');await expect(parts(editor).banner).toContainText('You are viewing version 3 of 5');
  await expect(parts(editor).banner).toContainText('Published outside the editor');await expect(edit).toBeHidden();
  await picker.selectOption('latest');
  await expectLatest(editor);await expect(edit).toBeVisible();
  // Edit opens the latest saved diagram.
  await edit.click();await expect(editor.locator('#workbench-workspace')).toBeVisible();
  await expect(editor.locator('#docview')).toContainText('Audit log');
});

test('View this version in History opens that version in the read-only view',async({page,server,audit})=>{
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:PROFILES}});
  await expectLatest(editor);
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history');await expect(panel).toBeVisible();
  const row=panel.locator('#artifact-history-list > li').filter({hasText:'Version 4'});
  await row.getByRole('button',{name:'View this version',exact:true}).click();
  await expect(panel).toBeHidden();
  await expectVersion4(editor);
});

test('a missing or invalid version file is reported and the latest diagram stays',async({page,server,audit})=>{
  const state=await stored();delete state.copies[4];state.copies[3]='{"page": ';
  const missing=server.origin+'/artifact/versions/4.spec.json';audit.allowStatus(404,value=>value===missing);
  await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:PROFILES}});
  const {picker,banner}=parts(editor),error=editor.locator('#artifact-version-error');
  await expectLatest(editor);
  for(const n of ['4','3']){
    await picker.selectOption(n);
    await expect(error).toBeVisible();await expect(error).toHaveAttribute('role','alert');
    await expect(error).toContainText('Version '+n+' could not be opened');
    await expect(banner).toBeHidden();await expect(picker).toHaveValue('latest');
    await expect(parts(editor).view).toContainText('Audit log');
  }
});

test('a fresh artifact without history.json offers no version picker',async({page,server,audit})=>{
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const {reader,picker}=parts(editor);
  await expect(reader).toHaveAttribute('data-access','read');
  await expect(parts(editor).view).toContainText('Artifact inbox');
  await expect(picker).toBeHidden();
});

/* Review (cycle 1): nothing may cover the not-latest banner, including a pending "changes since
   you last looked" notice, at a small desktop window. Hit-tested at the centers of the banner's
   text and its Back to latest button, and checked against every clipping ancestor. */
test('the not-latest banner stays uncovered while a since-you-last-looked notice is pending',async({page,server,audit})=>{
  await page.setViewportSize({width:1024,height:768});
  const state=await stored();await serve(page,server,state);
  const {editor}=await openArtifact(page,server,audit,{claude:{canEdit:false,profiles:PROFILES}});
  const SEEN='flowview-artifact-seen:/artifact/index.html',frame=()=>page.frame({url:server.origin+'/artifact/index.html'});
  await expect.poll(()=>frame().evaluate(key=>localStorage.getItem(key),SEEN)).toBe('5');
  await frame().evaluate(key=>localStorage.setItem(key,'4'),SEEN);
  await page.reload();
  await expect(editor.locator('#artifact-since')).toContainText('1 change since you last looked');
  const {picker,banner}=parts(editor);
  await picker.selectOption('4');
  await expect(banner).toContainText('This is not the latest version.');
  await expect(editor.locator('#artifact-since')).toBeVisible();
  for(const [name,target] of [['banner text',banner.locator('> span').first()],['Back to latest',banner.getByRole('button',{name:'Back to latest',exact:true})]]){
    await expect(target,name).toBeVisible();
    const result=await target.evaluate(element=>{
      const rect=element.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2,hit=document.elementFromPoint(x,y);
      const clipped=[];
      for(let node=element.parentElement;node;node=node.parentElement){
        const style=getComputedStyle(node);
        if(style.overflowX==='visible' && style.overflowY==='visible')continue;
        const box=node.getBoundingClientRect();
        if(rect.left<box.left-0.5 || rect.right>box.right+0.5 || rect.top<box.top-0.5 || rect.bottom>box.bottom+0.5)clipped.push(node.id || node.className || node.tagName);
      }
      const inside=rect.left>=0 && rect.top>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight;
      return {hit:!!hit && (hit===element || element.contains(hit)),by:hit?(hit.id || hit.className || hit.tagName):null,clipped,inside};
    });
    expect(result,name+' is not covered or clipped').toEqual({hit:true,by:result.by,clipped:[],inside:true});
  }
});
