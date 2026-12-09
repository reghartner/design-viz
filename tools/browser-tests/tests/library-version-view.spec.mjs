import {mkdir,writeFile,cp,rm} from 'node:fs/promises';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {editorSpec} from '../fixtures/editor-spec.mjs';
import {publishLibrary} from '../../canon/library.mjs';

/* #1514 The hosted Workbench's library reader opens an older version of a diagram on its own, as
   the artifact Workbench read-only view does (#1458): History's "View this version", a Version
   picker beside History, and while an older version is shown a high-contrast not-latest banner
   in the reader's sticky header with Back to latest. Edit is not offered then, and Copy link
   copies the link to the latest diagram. Leaving the diagram returns to normal. A missing or
   invalid version file is reported and the latest stays. Compare keeps working. Desktop only.

   Fixture: "first" has versions 1 (Backend), 2 (Sorting service) and 3 (Routing hub) from merged
   PRs; its published spec is version 3. "second" has no history.

   Contract matrix (rule -> test):
   V1 History lists "View this version" for every version; choosing one shows that version's
      diagram and the banner (which version, of how many, merged by whom, not the latest)       -> T1
   V2 the banner sits in the sticky reader header: in view after scrolling, not covering the
      document navigation, not dismissable                                                       -> T1
   V3 Back to latest shows the latest diagram and hides the banner                               -> T2
   V4 the Version picker lists Latest (the published spec, when it is the newest version, listed
      once) and the older versions newest first; it opens a version and returns to latest      -> T3
   V5 while an older version is shown Edit is not offered and Copy link copies the latest
      diagram's link; Edit returns on latest                                                     -> T4
   V6 Back to the library, or opening another diagram, returns to normal (no banner, latest)     -> T4
   V6b a version still loading when the reader moves to the list and another diagram never
       shows there: no banner, no old version rendered (Codex cycle 1 MINOR)                     -> T6
   V7 a missing or invalid version file is reported and the latest stays                         -> T5
   G  guard: Compare from History works as before (artifact version view specs run unchanged)    -> G1 */
const FOLDER='library-version-fixture';
const AT=n=>'2026-11-0'+n+'T09:00:00.000Z';
const TITLES={1:'Backend',2:'Sorting service',3:'Routing hub'};

function spec(backend,title){
  const raw=editorSpec();
  delete raw.page.canon;delete raw.page.blocks[0].diagram.layouts;delete raw.page.blocks[0].diagram.defaultLayout;
  raw.page.title=title;raw.page.blocks[0].diagram.nodes.b.title=backend;
  return raw;
}
async function publish(server,{copies:edit}={}){
  const root=path.join(server.root,FOLDER),workbench=path.join(root,'workbench');
  await mkdir(workbench,{recursive:true});
  for(const [from,to] of [['workbench.html','flowspec.html'],['catalog.json','catalog.json'],['starters.json','starters.json']])await cp(path.join(server.root,from),path.join(workbench,to));
  const copies={};for(const n of [1,2,3])copies[n]=JSON.stringify(spec(TITLES[n],'First story'),null,2)+'\n';
  // The published spec of "first" is its newest version, byte for byte, as a deploy from main has it.
  for(const [id,text] of [['first',copies[3]],['second',JSON.stringify(spec('Backend','Second story'),null,2)+'\n']]){
    const folder=path.join(root,'diagrams',id);await mkdir(folder,{recursive:true});
    await writeFile(path.join(folder,id+'.spec.json'),text);
  }
  const history=path.join(workbench,'library-history/first');
  await mkdir(path.join(history,'versions'),{recursive:true});
  const authors={1:'Riley Example',2:'Sam Example',3:'Kai Example'},notes={1:'Add the delivery flow (#11)',2:'Rename the backend (#12)',3:'Route through the hub (#13)'};
  await writeFile(path.join(history,'history.json'),JSON.stringify({version:1,versions:[1,2,3].map(n=>(
    {n,at:AT(n),by:null,note:notes[n],author:authors[n],changes:null,bytes:Buffer.byteLength(copies[n])}))},null,2));
  const stored=Object.assign({},copies,edit || {});
  for(const n of [1,2,3])if(stored[n]!=null)await writeFile(path.join(history,'versions',n+'.spec.json'),stored[n]);
  await writeFile(path.join(root,'canon.json'),JSON.stringify({version:1,diagrams:['first','second'].map(id=>({folder:'diagrams/'+id,owner:'group:default/home'}))}));
  await publishLibrary({registryPath:path.join(root,'canon.json'),output:path.join(workbench,'diagrams.json')});
  return server.origin+'/'+FOLDER+'/workbench/flowspec.html';
}
test.afterEach(async({server})=>{await rm(path.join(server.root,FOLDER),{recursive:true,force:true});});

// Opened from the library list (as a reader does), so Back returns to the list. A direct
// ?diagram= link has no earlier entry: its Back goes to Welcome home.
async function openFromLibrary(page,url,id){
  await page.locator('.canon-library-card[data-id="'+id+'"] .canon-library-open').click();
  await expect(page.locator('#canon-reader-edit')).toBeEnabled();
}
async function openReader(page,url,id){
  await page.goto(url+'?diagram='+id);
  await expect(page.locator('#canon-reader-edit')).toBeEnabled();
  await expect(page.locator('#artifact-history-open')).toBeVisible();
}
function parts(page){
  return {reader:page.locator('#canon-reader'),picker:page.getByRole('combobox',{name:'Version',exact:true}),
    banner:page.locator('#artifact-version-banner'),error:page.locator('#artifact-version-error'),
    edit:page.locator('#canon-reader-edit'),copy:page.locator('#canon-reader-copy'),history:page.locator('#artifact-history')};
}
async function expectLatest(page){
  const {reader,banner,picker}=parts(page);
  await expect(reader).toContainText(TITLES[3]);await expect(reader).not.toContainText(TITLES[1]);
  await expect(banner).toBeHidden();
  await expect(picker).toHaveValue('latest');await expect(picker).toHaveAttribute('data-latest','true');
}
async function expectVersion(page,n){
  const {reader,banner,picker}=parts(page);
  await expect(reader).toContainText(TITLES[n]);await expect(reader).not.toContainText(TITLES[3]);
  await expect(banner).toBeVisible();await expect(banner).toHaveAttribute('role','status');
  await expect(banner).toContainText('You are viewing version '+n+' of 3');
  await expect(banner).toContainText('This is not the latest version.');
  await expect(picker).toHaveValue(String(n));await expect(picker).toHaveAttribute('data-latest','false');
}
async function viewFromHistory(page,n){
  await page.locator('#artifact-history-open').click();
  const {history}=parts(page);await expect(history).toBeVisible();
  const row=history.locator('#artifact-history-list > li').filter({hasText:'Version '+n});
  await expect(row.getByRole('button',{name:'View this version',exact:true}),'History offers View this version').toBeVisible();
  await row.getByRole('button',{name:'View this version',exact:true}).click();
  await expect(history).toBeHidden();
}

test('T1 History offers View this version; it shows that version under a not-latest banner in the sticky header',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'first');
  const {history,banner,reader}=parts(page);
  await expect(reader).toContainText(TITLES[3]);await expect(banner).toBeHidden();
  await page.locator('#artifact-history-open').click();
  const rows=history.locator('#artifact-history-list > li');
  await expect(rows).toHaveCount(3);
  for(let i=0;i<3;i++)await expect(rows.nth(i).getByRole('button',{name:'View this version',exact:true}),'row '+i+' offers View this version').toHaveCount(1);
  await history.getByRole('button',{name:'Close',exact:true}).click();
  await viewFromHistory(page,1);
  await expectVersion(page,1);
  await expect(banner).toContainText('by Riley Example');
  await expect(banner.getByRole('button',{name:/dismiss|close/i})).toHaveCount(0);
  // In the reader's sticky header: it stays in view after scrolling and never covers the
  // document navigation below it.
  await expect(page.locator('.workbench-header #artifact-version-banner')).toHaveCount(1);
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await expect(banner).toBeInViewport();
  await expect(banner.getByRole('button',{name:'Back to latest',exact:true})).toBeVisible();
  const layout=await page.evaluate(()=>{
    const bar=document.getElementById('artifact-version-banner').getBoundingClientRect(),nav=document.querySelector('#canon-reader .explore-navigation');
    const back=document.querySelector('#artifact-version-banner .artifact-version-back').getBoundingClientRect();
    const hit=document.elementFromPoint(back.left+back.width/2,back.top+back.height/2);
    return {navBelow:!nav || nav.getBoundingClientRect().top>=bar.bottom-0.5,backHit:!!hit && !!hit.closest('.artifact-version-back')};
  });
  expect(layout,'the banner is uncovered and the document navigation starts below it').toEqual({navBelow:true,backHit:true});
});

test('T2 Back to latest shows the latest diagram and hides the banner',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'first');
  await viewFromHistory(page,2);
  await expectVersion(page,2);
  await parts(page).banner.getByRole('button',{name:'Back to latest',exact:true}).click();
  await expectLatest(page);
});

test('T3 the Version picker lists Latest and the older versions, opens one and returns to latest',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'first');
  const {picker}=parts(page);
  await expect(picker,'the reader offers a Version picker').toBeVisible();
  // The published spec is version 3: it is listed once, as Latest.
  const options=picker.locator('option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0)).toHaveText(/^Latest · Version 3 · /);await expect(options.nth(0)).toContainText('Kai Example');
  await expect(options.nth(1)).toContainText('Version 2');await expect(options.nth(1)).toContainText('Sam Example');await expect(options.nth(1)).toContainText('Rename the backend (#12)');
  await expect(options.nth(2)).toContainText('Version 1');await expect(options.nth(2)).toContainText('Riley Example');
  await picker.selectOption('2');
  await expectVersion(page,2);
  await expect(parts(page).banner).toContainText('by Sam Example');
  await picker.selectOption('latest');
  await expectLatest(page);
});

test('T4 no Edit and a latest-diagram Copy link while an older version is shown; leaving returns to normal',async({page,server})=>{
  await page.addInitScript(()=>{window.__copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied.push(text);}}});});
  const url=await publish(server);
  await page.goto(url+'?browse');
  await openFromLibrary(page,url,'first');
  const {picker,edit,copy,banner}=parts(page);
  await expect(edit).toBeVisible();
  await expect(picker,'the reader offers a Version picker').toBeVisible();
  await picker.selectOption('1');
  await expectVersion(page,1);
  await expect(edit,'Edit is not offered on an older version').toBeHidden();
  await copy.click();
  await expect.poll(()=>page.evaluate(()=>window.__copied.at(-1))).toBe(url+'?diagram=first');
  await picker.selectOption('latest');
  await expectLatest(page);await expect(edit).toBeVisible();
  // Back to the library list while an older version is shown, then another diagram, then this one.
  await picker.selectOption('2');await expectVersion(page,2);
  await page.locator('[data-welcome-back]:visible').first().click();
  await expect(edit).toBeDisabled();
  await expect(banner).toHaveCount(0);
  await openFromLibrary(page,url,'second');
  await expect(edit).toBeVisible();
  await expect(page.locator('#canon-reader')).toContainText('Backend');
  await expect(banner).toHaveCount(0);await expect(picker).toHaveCount(0);
  await page.locator('[data-welcome-back]:visible').first().click();
  await openFromLibrary(page,url,'first');
  await expectLatest(page);await expect(edit).toBeVisible();
});

test('T5 a missing or invalid version file is reported and the latest stays',async({page,server,audit})=>{
  const url=await publish(server,{copies:{2:null,1:'{"page": '}});
  const missing=url.replace(/flowspec\.html$/,'library-history/first/versions/2.spec.json');
  audit.allowStatus(404,value=>value===missing);
  await openReader(page,url,'first');
  const {picker,banner,error,edit}=parts(page);
  await expect(picker,'the reader offers a Version picker').toBeVisible();
  for(const n of ['2','1']){
    await picker.selectOption(n);
    await expect(error).toBeVisible();await expect(error).toHaveAttribute('role','alert');
    await expect(error).toContainText('Version '+n+' could not be opened');
    await expect(banner).toBeHidden();await expect(picker).toHaveValue('latest');
    await expectLatest(page);await expect(edit).toBeVisible();
  }
});

test('T6 a version still loading when the reader moves to another diagram is never shown there',async({page,server})=>{
  const url=await publish(server);
  let held=null,arrived;const requested=new Promise(resolve=>{arrived=resolve;});
  await page.route('**/'+FOLDER+'/workbench/library-history/first/versions/2.spec.json',route=>{held=route;arrived();});
  await page.goto(url+'?browse');
  await openFromLibrary(page,url,'first');
  const {picker,edit,banner,error,reader}=parts(page);
  await expect(picker,'the reader offers a Version picker').toBeVisible();
  await picker.selectOption('2');
  await requested;
  // While version 2 is still loading, go back to the list and open another diagram.
  await page.locator('[data-welcome-back]:visible').first().click();
  await expect(edit).toBeDisabled();
  await openFromLibrary(page,url,'second');
  await expect(reader).toContainText('Backend');
  await held.continue();
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,750)));
  await expect(reader).toContainText('Backend');await expect(reader).not.toContainText(TITLES[2]);
  await expect(banner).toHaveCount(0);await expect(error).toHaveCount(0);await expect(picker).toHaveCount(0);
  await expect(edit).toBeVisible();
  // The first diagram opens on its latest again.
  await page.locator('[data-welcome-back]:visible').first().click();
  await openFromLibrary(page,url,'first');
  await expectLatest(page);await expect(edit).toBeVisible();
});

test('G1 guard: Compare from History works as before',async({page,server})=>{
  const url=await publish(server);
  await openReader(page,url,'first');
  await page.locator('#artifact-history-open').click();
  const {history}=parts(page);
  await history.locator('#artifact-compare-from').selectOption('1');
  await history.locator('#artifact-compare-to').selectOption('3');
  await history.getByRole('button',{name:'Compare',exact:true}).click();
  await expect(history.locator('#artifact-compare-status')).toHaveText('Changes from version 1 to version 3.');
  await expect(page.locator('#artifact-compare .compare-rail button.compare-rail-item').filter({hasText:'Modified · Node Routing hub · title'})).toHaveCount(1);
  // Choosing a row compares it with the version before it.
  await history.locator('#artifact-history-list > li').filter({hasText:'Version 2'}).locator('.artifact-history-row').click();
  await expect(history.locator('#artifact-compare-status')).toHaveText('Changes from version 1 to version 2.');
  await history.getByRole('button',{name:'Close',exact:true}).click();
  await expect(history).toBeHidden();
  await expect(page.locator('#artifact-version-banner:visible')).toHaveCount(0);
});
