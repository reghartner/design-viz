import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,FIXTURE} from '../helpers/artifact-frame.mjs';

/* #1511 Artifact Workbench read-only view: claude.ai comment pins. The read-only view uses the
   comment code of a published Flowview page (src/viewer/artifact-comments.js): the page registers
   once with claude.ai through use('comments').customAnchors, follows whichever page is rendered
   (latest or a stored version), and stands down while the editor is open. The shell is the
   recording stub of helpers/artifact-frame.mjs (config.comments): positional paths from <html>,
   ids ignored. Runs in the emulated claude.ai artifact frame. Desktop only.

   Contract matrix:
   | rule                                                                              | test |
   |-----------------------------------------------------------------------------------|------|
   | comment mode on: a step button and Next step change the step and compose nothing  | 1    |
   | a click on the step text composes against the current step's numbered button      | 1    |
   |   (anchor = that button's path, label names the section and the step text)        |      |
   | pins are reported for rendered elements of the shown page                         | 1, 2 |
   | registration happens once per page load, also across re-renders                    | 2    |
   | after a stored version and Back to latest, pins, "Go to" (reveal replays the       | 2    |
   |   step) and step-text comments use the newly rendered page                        |      |
   | editor open: no pins reported, no comment class, clicks do not compose            | 3    |
   | editor open: every listener and observer of the comment code is removed; later    | 5    |
   |   resize and scroll report nothing                                                |      |
   | editor opened while the registration is pending: no pins, nothing wired           | 6    |
   | without window.claude, or with a refused registration, the view is unchanged      | 4    |
   |   (guard: passes before and after #1511)                                          |      |
   The Show switch, Paths, Zoom and "Show detail text" passing through comment mode on a
   published Flowview page: artifact-comment-anchors.spec.mjs. */
const {openArtifact}=artifactHost(test);

/* Records the comment code's listeners and observers on the window, the document and the
   read-only view (#artifact-reader-view) while they are active. A handler is the comment code's
   when its name and a line of its body match src/viewer/artifact-comments.js (the tour has its
   own "schedule"). window.__wiring() lists the active ones as "where:type:name". */
function trackWiring(){
  if(!/\/artifact\/index\.html$/.test(location.pathname))return;
  const BODY={schedule:'safeReport(false)',nestedScroll:'ev.target!==doc',press:'down={x:ev.clientX',click:'stepChip(el)',
    hover:'dv-comment-ring',leave:'ev.relatedTarget)hideRing',hideRing:'ring.hidden=true'},records=[];
  const ours=fn=>typeof fn==='function' && Object.hasOwn(BODY,fn.name) && String(fn).includes(BODY[fn.name]);
  const where=target=>target===window?'window':target===document?'document':target && target.id==='artifact-reader-view'?'view':null;
  const capture=options=>typeof options==='boolean'?options:!!(options && options.capture);
  const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener=function(type,fn,options){
    const at=where(this);
    if(at && ours(fn))records.push({target:this,at,type,fn,capture:capture(options),active:true});
    return add.call(this,type,fn,options);
  };
  EventTarget.prototype.removeEventListener=function(type,fn,options){
    const record=records.find(r=>r.active && r.target===this && r.type===type && r.fn===fn && r.capture===capture(options));
    if(record)record.active=false;
    return remove.call(this,type,fn,options);
  };
  for(const name of ['ResizeObserver','MutationObserver']){
    const Original=window[name];
    window[name]=class extends Original{
      constructor(fn){super(fn);this.__fn=fn;}
      observe(target,options){
        if(ours(this.__fn) && where(target)==='view')records.push({observer:this,at:name,type:'observe',fn:this.__fn,active:true});
        return super.observe(target,options);
      }
      disconnect(){records.forEach(r=>{if(r.observer===this)r.active=false;});return super.disconnect();}
    };
  }
  window.__wiring=()=>records.filter(r=>r.active).map(r=>r.at+':'+r.type+':'+r.fn.name).sort();
}

const AT=n=>'2026-11-2'+n+'T09:00:00.000Z';
// Version 1 renames the sorter; version 2 is flowspec.json (Latest).
async function serveVersions(page,server){
  const base=await readFile(FIXTURE,'utf8'),raw=JSON.parse(base);
  raw.page.blocks[0].diagram.nodes.sorter.title='Sorting hub';
  const copies={1:JSON.stringify(raw,null,2),2:base},root=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  const versions=[
    {n:1,at:AT(1),by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(copies[1])},
    {n:2,at:AT(2),by:null,note:'Published outside the editor',changes:null,bytes:Buffer.byteLength(copies[2])}];
  await page.context().route(root+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions}))));
  await page.context().route(root+'flowspec.json',route=>route.fulfill(json(copies[2])));
  await page.context().route(root+'versions/*.spec.json',route=>route.fulfill(json(copies[Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1])])));
}

const log=frame=>frame.evaluate(()=>window.__comments);
const lastPlaced=frame=>frame.evaluate(()=>window.__comments.placed.at(-1));
const placedKeys=async frame=>Object.keys((await lastPlaced(frame)) || {}).sort();
const composeCount=frame=>frame.evaluate(()=>window.__comments.compose.length);
const pathOf=(frame,selector)=>frame.evaluate(selector=>window.__cssPath(document.querySelector(selector)),selector);
const CURRENT='#artifact-reader-view .schip[aria-current="true"]';
// The page registered with the shell and reported its first (empty) pin set.
async function registered(frame){
  await expect.poll(()=>frame.evaluate(()=>window.__comments.registrations),{message:'the read-only view registers custom anchors'}).toBe(1);
  await expect.poll(()=>frame.evaluate(()=>window.__comments.placed.length),{message:'the page reports pins'}).toBeGreaterThan(0);
}
function parts(editor){
  const view=editor.locator('#artifact-reader-view');
  return {view,line:view.locator('.stepline:not(.dv-caption-old)'),chip:n=>view.locator('.schip').nth(n-1)};
}

test('1 comment mode: step controls keep working, a step-text comment is saved against the current step button, pins only for rendered elements',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false,comments:true}});
  const {view,line,chip}=parts(editor);
  await expect(view.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await registered(frame);
  await frame.evaluate(()=>window.__comments.callbacks.mode(true));
  await expect(editor.locator('html')).toHaveClass(/dv-commenting/);
  await chip(2).click();
  await expect(line).toContainText('Filed away');
  await chip(1).click();
  await expect(line).toContainText('Mail arrives');
  await view.getByRole('button',{name:'Next step'}).click();
  await expect(line).toContainText('Filed away');
  expect(await composeCount(frame),'step controls compose nothing').toBe(0);
  // A click on the step text composes against the current (second) numbered step button.
  const box=await line.boundingBox();
  await line.click({position:{x:10,y:box.height/2}});
  await expect.poll(()=>composeCount(frame)).toBe(1);
  const [composed]=(await log(frame)).compose,chip2=await pathOf(frame,CURRENT);
  expect(chip2).toMatch(/button:nth-of-type\(2\)$/);
  expect(composed.anchor).toBe(chip2);
  expect(composed.opts.label).toMatch(/Inbox flow/);expect(composed.opts.label).toMatch(/Filed away/);
  // An ordinary element composes at its own path (the node or an element inside it).
  await view.locator('.node[data-dv-node=sorter]').click();
  await expect.poll(()=>composeCount(frame)).toBe(2);
  const node=(await log(frame)).compose[1];
  expect(node.anchor.startsWith(await pathOf(frame,'#artifact-reader-view .node[data-dv-node=sorter]'))).toBe(true);
  // Threads: the step button and the node are pinned at their centers; a bad path is not.
  await frame.evaluate(([a,b])=>window.__comments.callbacks.threads([
    {id:'t-step',anchor:a,resolved:false,active:false},{id:'t-node',anchor:b,resolved:false,active:false},
    {id:'t-bad',anchor:'div[[',resolved:false,active:false},{id:'t-gone',anchor:'html > body:nth-of-type(1) > aside:nth-of-type(9)',resolved:false,active:false}]),[chip2,node.anchor]);
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-node','t-step']);
  const placed=await lastPlaced(frame),center=await frame.evaluate(s=>window.__center(document.querySelector(s)),CURRENT);
  expect(Math.abs(placed['t-step'].x-center.x)).toBeLessThanOrEqual(1);expect(Math.abs(placed['t-step'].y-center.y)).toBeLessThanOrEqual(1);
  // "Go to" on the step comment from step 1 replays step 2.
  await chip(1).click();await expect(line).toContainText('Mail arrives');
  await frame.evaluate(()=>window.__comments.callbacks.reveal('t-step'));
  await expect(line).toContainText('Filed away');await expect(chip(2)).toHaveAttribute('aria-current','true');
  // Comment mode off: clicks are ordinary again.
  await frame.evaluate(()=>window.__comments.callbacks.mode(false));
  await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
  await line.click();
  expect(await composeCount(frame)).toBe(2);
});

test('2 after a stored version and Back to latest the comment code follows the newly rendered page; it registers once',async({page,server,audit})=>{
  await serveVersions(page,server);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false,comments:true}});
  const {view,line,chip}=parts(editor),picker=editor.getByRole('combobox',{name:'Version',exact:true});
  await expect(view).toContainText('Sorting service');
  await registered(frame);
  await frame.evaluate(()=>window.__comments.callbacks.mode(true));
  const chip2=await frame.evaluate(()=>window.__cssPath(document.querySelectorAll('#artifact-reader-view .schip')[1]));
  await frame.evaluate(a=>window.__comments.callbacks.threads([{id:'t-step2',anchor:a,resolved:false,active:false}]),chip2);
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-step2']);
  // A stored version: its own page is rendered and the comment code works on it.
  await picker.selectOption('1');
  await expect(view).toContainText('Sorting hub');
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-step2']);
  await frame.evaluate(()=>window.__comments.callbacks.reveal('t-step2'));
  await expect(line).toContainText('Filed away');
  // Back to latest (outside the diagram, so it is not a comment target).
  await editor.locator('#artifact-version-banner').getByRole('button',{name:'Back to latest',exact:true}).click();
  await expect(view).toContainText('Sorting service');await expect(view).not.toContainText('Sorting hub');
  expect(await composeCount(frame),'Version and Back to latest compose nothing').toBe(0);
  // The pin is on the newly rendered step button, at its center.
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-step2']);
  const center=await frame.evaluate(()=>window.__center(document.querySelectorAll('#artifact-reader-view .schip')[1]));
  await expect.poll(async()=>{const p=(await lastPlaced(frame))['t-step2'];return Math.abs(p.x-center.x)<=1 && Math.abs(p.y-center.y)<=1;}).toBe(true);
  // "Go to" replays the step on the new page.
  await chip(1).click();await expect(line).toContainText('Mail arrives');
  await frame.evaluate(()=>window.__comments.callbacks.reveal('t-step2'));
  await expect(line).toContainText('Filed away');await expect(chip(2)).toHaveAttribute('aria-current','true');
  // A step-text comment on the new page names its section and its current step button.
  const box=await line.boundingBox();
  await line.click({position:{x:10,y:box.height/2}});
  await expect.poll(()=>composeCount(frame)).toBe(1);
  const composed=(await log(frame)).compose[0];
  expect(composed.anchor).toBe(chip2);
  expect(composed.opts.label).toMatch(/Inbox flow/);
  expect(await frame.evaluate(()=>window.__comments.registrations),'one registration per page load').toBe(1);
});

test('3 while the editor is open no pins are reported and clicks do not compose',async({page,server,audit})=>{
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{comments:true}});
  const {view}=parts(editor);
  await expect(view.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await registered(frame);
  await frame.evaluate(()=>window.__comments.callbacks.mode(true));
  const chip1=await frame.evaluate(()=>window.__cssPath(document.querySelectorAll('#artifact-reader-view .schip')[0]));
  await frame.evaluate(a=>window.__comments.callbacks.threads([{id:'t-step1',anchor:a,resolved:false,active:false}]),chip1);
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-step1']);
  // Edit sits in the read-only bar, outside the diagram: it opens the editor in comment mode too.
  await editArtifact(editor);
  expect(await composeCount(frame),'Edit composes nothing').toBe(0);
  await expect.poll(()=>placedKeys(frame),{message:'pins are withdrawn when the editor opens'}).toEqual([]);
  await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
  // Threads on editor elements and comment mode toggled again: still nothing.
  const sorter=editor.locator('#docview .node[data-dv-node=sorter]');
  await expect(sorter).toBeVisible();
  const editorPath=await frame.evaluate(()=>window.__cssPath(document.querySelector('#docview .node[data-dv-node=sorter]')));
  await frame.evaluate(([a,b])=>{const c=window.__comments.callbacks;c.mode(false);c.mode(true);
    c.threads([{id:'t-step1',anchor:a,resolved:false,active:false},{id:'t-editor',anchor:b,resolved:false,active:false}]);},[chip1,editorPath]);
  await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
  await sorter.click();
  await editor.locator('#editor-tab-outline').click();
  await expect(editor.locator('#outline-search')).toBeVisible();
  expect(await placedKeys(frame)).toEqual([]);
  expect(await composeCount(frame)).toBe(0);
  await expect(editor.locator('.dv-comment-ring:visible')).toHaveCount(0);
});

// Guard (passes before and after #1511): without the runtime or with a refused registration.
for(const [label,claude] of [['without window.claude',null],['with a refused comments registration',{canEdit:false,comments:'refuse'}]]){
  test('4 '+label+' the read-only view is unchanged',async({page,server,audit})=>{
    const {editor,frame}=await openArtifact(page,server,audit,{claude});
    const {view,line,chip}=parts(editor);
    await expect(view.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
    await expect(editor.locator('#artifact-reader')).toHaveAttribute('data-access','read');
    if(!claude)expect(await frame.evaluate(()=>typeof window.claude)).toBe('undefined');
    await chip(2).click();
    await expect(line).toContainText('Filed away');
    await view.locator('.node[data-dv-node=sorter]').click();
    await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
    await expect(editor.locator('.dv-comment-ring')).toHaveCount(0);
    if(claude)expect(await frame.evaluate(()=>window.__comments.compose.length)).toBe(0);
  });
}

test('5 opening the editor removes every listener and observer of the comment code',async({page,server,audit})=>{
  await page.addInitScript(trackWiring);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{comments:true}});
  const {view}=parts(editor);
  await expect(view.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await registered(frame);
  await frame.evaluate(()=>window.__comments.callbacks.mode(true));
  const chip1=await frame.evaluate(()=>window.__cssPath(document.querySelectorAll('#artifact-reader-view .schip')[0]));
  await frame.evaluate(a=>window.__comments.callbacks.threads([{id:'t-step1',anchor:a,resolved:false,active:false}]),chip1);
  await expect.poll(()=>placedKeys(frame)).toEqual(['t-step1']);
  // Sanity: the tracker sees the comment code's wiring while the read-only view is shown.
  const wired=await frame.evaluate(()=>window.__wiring());
  for(const entry of ['window:resize:schedule','document:scroll:nestedScroll','document:click:click','view:tab-view-change:schedule','ResizeObserver:observe:schedule','MutationObserver:observe:schedule'])
    expect(wired,entry).toContain(entry);
  await editArtifact(editor);
  await expect.poll(()=>placedKeys(frame)).toEqual([]);
  expect(await frame.evaluate(()=>window.__wiring()),'nothing of the comment code stays wired').toEqual([]);
  await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
  // Later resize and scroll report nothing.
  const reports=await frame.evaluate(()=>window.__comments.placed.length);
  await page.setViewportSize({width:1100,height:700});
  await frame.evaluate(()=>{window.dispatchEvent(new Event('resize'));const s=document.querySelector('#docview');if(s)s.dispatchEvent(new Event('scroll'));window.scrollTo(0,200);});
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await frame.evaluate(()=>window.__comments.placed.length)).toBe(reports);
  expect(await placedKeys(frame)).toEqual([]);
});

test('6 a registration still pending when the editor opens reports no pins and wires nothing',async({page,server,audit})=>{
  await page.addInitScript(trackWiring);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{comments:'hold'}});
  const {view}=parts(editor);
  await expect(view.locator('.node[data-dv-node=inbox]')).toContainText('Artifact inbox');
  await expect.poll(()=>frame.evaluate(()=>window.__comments.registrations)).toBe(1);
  expect(await frame.evaluate(()=>window.__comments.placed.length)).toBe(0);
  await editArtifact(editor);
  await frame.evaluate(()=>window.__releaseComments());
  await expect.poll(()=>frame.evaluate(()=>window.__comments.placed.length)).toBeGreaterThan(0);
  expect(await frame.evaluate(()=>window.__comments.placed.every(map=>Object.keys(map).length===0)),'only empty pin sets').toBe(true);
  expect(await frame.evaluate(()=>window.__wiring()),'nothing is wired').toEqual([]);
  // Comment mode and threads after the release still do nothing.
  const sorter=await frame.evaluate(()=>window.__cssPath(document.querySelector('#docview .node[data-dv-node=sorter]')));
  await frame.evaluate(a=>{const c=window.__comments.callbacks;c.mode(true);c.threads([{id:'t-editor',anchor:a,resolved:false,active:false}]);},sorter);
  await expect(editor.locator('html')).not.toHaveClass(/dv-commenting/);
  expect(await placedKeys(frame)).toEqual([]);
  expect(await frame.evaluate(()=>window.__wiring())).toEqual([]);
  await editor.locator('#docview .node[data-dv-node=sorter]').click();
  expect(await composeCount(frame)).toBe(0);
});
