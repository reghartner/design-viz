/* #1487 Sequence view: a "Show detail text" switch puts each path's step text beside its diagram
   (rulings in the issue body, Chuck 2026-12-05). Reading only, desktop. Fixtures: the doorbell epic
   status board (examples/live-status/live-status.spec.json, as sequence-live-status.spec.mjs), whose
   step 3 text differs between the paths "Connected" (happy) and "Offline retry" (offline); the
   plain doorbell and the wide Explore board of fixtures/sequence-view.mjs.

   Page contract these tests hold the view to:
   - Switch: a button "Show detail text" (aria-pressed, false by default) at the end of the Sequence
     view's Zoom row (role=group "Zoom", .seq-zoom), after the percentage.
   - On: each shown path's box .seq-diagram[data-seq-path] holds, beside its .seq-scroll, a column
     .seq-detail with one .seq-detail-item[data-seq-number] per step of that path: the number
     (.seq-detail-number) and the step text (.seq-detail-text), the same text the Steps view shows
     for that path and step (.steps-text). Beside the diagram, every item is level with its step row
     (the step's first text.seq-number): its top within 8px of the number box's top. Items never
     overlap. When the items cannot all sit level (rows too close for the text), the column goes
     under the diagram instead (PR #1488 review, Chuck: measured, not a width guess).
   - All the beside columns of one section start at the same x (the room the widest path needs).
   - Fit with the switch on leaves room for the column: diagram and column fit the section width,
     the diagram's scale is smaller than with the switch off. Zoom in / out / 100% change only the
     diagram: the column's text keeps its size and stays level with the rows.
   - Off: no .seq-detail; Fit is back to the old scale.
   - Paths set to one path: only that path's column.
   - Status board: the diagram is drawn exactly as with the switch off (status classes, ticket keys,
     metrics under the arrows).
   - Too narrow for diagram plus column: the column moves under the diagram.
   - Explore: the same switch in the Zoom row on the Explore page, the column beside each diagram.
   - Reader state only: nothing reaches the address bar or storage (nor the spec).

   Contract matrix:
   | rule                                                                       | test |
   |----------------------------------------------------------------------------|------|
   | switch at the end of the Zoom row, aria-pressed false, no column           | 1    |
   | on: a column per shown path, one item per step, number + Steps-view text   | 2    |
   | on: each path its own text (doorbell step 3 differs)                       | 2    |
   | reader state only: address bar and storage unchanged                       | 2    |
   | items level with their step row at Fit (beside, doorbell 1600px); after    | 3    |
   |   Zoom out, 100% and Zoom in level or under; never overlap                 |      |
   | Zoom changes only the diagram: column text size kept                       | 3    |
   | Fit with the switch on: diagram + column fit, no sideways scroll, smaller  | 4    |
   | off: column gone, Fit back to the old scale                                | 5    |
   | Paths set to one path: only that path's column                             | 6    |
   | status board: status, keys and metrics under arrows unchanged              | 7    |
   | plain board, narrow section: the column moves under the diagram            | 8    |
   | Explore: switch in the Zoom row, column beside each diagram, no page scroll | 9    |
   | rows too close for the text (shared-downstream, 900px): every item level   | 10   |
   |   with its row, else the column is under the diagram                       |      |
   | all paths' beside columns share one left edge (shared-blocks, 1600px)      | 11   | */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';
import {doorbell,wide} from '../fixtures/sequence-view.mjs';

const TITLES={'HW-123':'Debounce the doorbell button','HW-124':'Stabilize the hardware event signal','FW-45':'Deliver firmware events',
  'FW-46':'Integrate hardware interrupts','BE-67':'Build the notification service','BE-68':'Accept firmware events over HTTPS','UX-89':'Show resident notifications'};
const MAP_A=Object.fromEntries(Object.entries({'HW-123':'done','HW-124':'done','FW-45':'done','FW-46':'active','BE-67':'done','BE-68':'done','UX-89':'done'})
  .map(([key,state])=>[key,{state,title:TITLES[key],updatedAt:'2026-12-04T10:00:00Z'}]));
const SAMPLES={'button->mcu':{signals:{rate:{value:484}}},'mcu->chime':{signals:{rate:{value:480}}},
  'mcu->ingest':{signals:{rate:{value:470},errors:{value:19.2},p95:{value:415}}},'ingest->notify':{signals:{in:{value:451},lag:{value:2400},age:{value:270}}},
  'notify->app':{signals:{rate:{value:0},errors:{value:0},p95:{value:0}}},ingest:{signals:{rate:{value:470},errors:{value:19.2}}},notify:{signals:{rate:{value:270}}}};
const STEP3={happy:'Firmware publishes a press event to the cloud.',offline:'Offline: the controller stores the event and retries when the link returns.'};

async function board(){
  const spec=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
  spec.page.sections[0].id='epic';
  return spec;
}
/* The status board, opened like sequence-live-status.spec.mjs: a fixed telemetry provider, then a
   fixed Jira map applied through the controller. */
async function openBoard(page,server,name,{width=1600,height=1000}={}){
  await page.setViewportSize({width,height});
  await page.addInitScript(samples=>{
    window.flowviewBooted=ctl=>{window.ctl=ctl;};
    window.flowviewTelemetry={provider:()=>Promise.resolve(JSON.parse(JSON.stringify(samples)))};
  },SAMPLES);
  const root=await inject(page,server,await board(),name);
  await page.waitForFunction(()=>!!(window.ctl && window.ctl.liveStatus));
  await page.evaluate(map=>window.ctl.liveStatus.apply(map),MAP_A);
  const sec=root.locator('#section-epic');
  // Guard: the board is on the page and painted live before any new UI is read.
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  await expect(sec.locator('.boardcanvas g.node[data-dv-node="mcu"]').first()).toHaveAttribute('data-live-appearance','active');
  return {root,sec};
}
async function inject(page,server,raw,name){
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(raw));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await page.goto(server.origin+'/'+name+'.html');
  return page.locator('#docview');
}
const showGroup=sec=>sec.getByRole('group',{name:'Show',exact:true});
async function choose(sec,name){const b=showGroup(sec).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
async function choosePath(sec,name){const b=sec.getByRole('group',{name:'Paths',exact:true}).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
const zoomGroup=scope=>scope.getByRole('group',{name:'Zoom',exact:true});
const zoomButton=(scope,name)=>zoomGroup(scope).getByRole('button',{name,exact:true});
async function zoom(scope,name){const b=zoomButton(scope,name);await expect(b).toBeVisible();await b.click();}
const detailSwitch=scope=>zoomButton(scope,'Show detail text');
/* Every click on the new switch first asserts it is visible, so a RED failure is an expect()
   on the contract, not a click timeout. */
async function setDetail(scope,on){
  const b=detailSwitch(scope);await expect(b).toBeVisible();
  if((await b.getAttribute('aria-pressed'))!==String(on))await b.click();
  await expect(b).toHaveAttribute('aria-pressed',String(on));
}
const box=(scope,pathId)=>scope.locator('.sequence-view .seq-diagram[data-seq-path="'+pathId+'"]');
const column=(scope,pathId)=>box(scope,pathId).locator('.seq-detail');
const percent=scope=>scope.locator('.seq-zoom-value').first().textContent().then(text=>Number(String(text).replace('%','')));
// Each item of a path's column: number, text, its box, and its step row's number box (first text.seq-number).
const items=(scope,pathId)=>box(scope,pathId).evaluate(b=>[...b.querySelectorAll('.seq-detail .seq-detail-item')].map(item=>{
  const n=item.getAttribute('data-seq-number'),num=b.querySelector('svg.sequence-svg g.seq-entry[data-seq-number="'+n+'"] text.seq-number');
  const r=item.getBoundingClientRect(),nr=num?num.getBoundingClientRect():null;
  return {n,number:(item.querySelector('.seq-detail-number')||{}).textContent,text:((item.querySelector('.seq-detail-text')||{}).textContent||'').trim(),
    top:r.top,bottom:r.bottom,left:r.left,numTop:nr?nr.top:null,font:getComputedStyle(item.querySelector('.seq-detail-text')||item).fontSize};
}));
/* Level: every item starts within TOL px of its number box's top, and never overlaps the item above. */
const TOL=8;
function expectLevel(list,label){
  expect(list.length,label+': items').toBeGreaterThan(0);
  let prevBottom=-Infinity;
  for(const it of list){
    expect(it.numTop,label+': step '+it.n+' has a row').not.toBeNull();
    expect(it.top,label+': step '+it.n+' does not overlap the item above').toBeGreaterThanOrEqual(prevBottom-0.5);
    expect(Math.abs(it.top-it.numTop),label+': step '+it.n+' is level with its row').toBeLessThanOrEqual(TOL);
    prevBottom=it.bottom;
  }
}
/* Where a path's column is: 'beside' (right of its scroll box, starting at its top), 'under' (below
   its scroll box) or 'other'. */
const placement=(scope,pathId)=>box(scope,pathId).evaluate(b=>{
  const s=b.querySelector('.seq-scroll').getBoundingClientRect(),c=b.querySelector('.seq-detail')?.getBoundingClientRect();
  if(!c)return 'none';
  if(c.left>=s.right-1 && c.top<s.bottom)return 'beside';
  if(c.top>=s.bottom-1)return 'under';
  return 'other';
});
/* Level beside the diagram, or the column under it with the items in order. */
async function expectLevelOrUnder(scope,pathId,label){
  const where=await placement(scope,pathId),list=await items(scope,pathId);
  expect(['beside','under'],label+': the column is beside or under the diagram').toContain(where);
  if(where==='beside')expectLevel(list,label+' (beside)');
  else for(let i=1;i<list.length;i++)expect(list[i].top,label+' (under): step '+list[i].n+' is under step '+list[i-1].n).toBeGreaterThanOrEqual(list[i-1].bottom-0.5);
  return list;
}
/* Sizes of the view: its width, each diagram's natural and drawn width, its scroll box, its column,
   and whether the page scrolls sideways. */
const sizes=(scope,page)=>Promise.all([scope.locator('.sequence-view').first().evaluate(view=>{
  const v=view.getBoundingClientRect();
  return {room:view.clientWidth,right:v.right,diagrams:[...view.querySelectorAll('.seq-diagram')].map(b=>{
    const svg=b.querySelector('svg.sequence-svg'),scroll=b.querySelector('.seq-scroll'),col=b.querySelector('.seq-detail');
    const s=scroll.getBoundingClientRect(),c=col?col.getBoundingClientRect():null;
    return {path:b.getAttribute('data-seq-path'),natural:svg.viewBox.baseVal.width,drawn:svg.getBoundingClientRect().width,
      client:scroll.clientWidth,scrollWidth:scroll.scrollWidth,scrollRight:s.right,scrollBottom:s.bottom,
      col:c?{left:c.left,right:c.right,top:c.top,width:c.width}:null};
  })};
}),page.evaluate(()=>{const root=document.scrollingElement;return root.scrollWidth-root.clientWidth;})]).then(([view,pageOverflow])=>Object.assign(view,{pageOverflow}));
const storage=page=>page.evaluate(()=>({href:location.href,local:JSON.stringify(Object.entries(localStorage)),session:JSON.stringify(Object.entries(sessionStorage))}));

test('1 the switch sits at the end of the Zoom row, off by default, with no detail column',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-1');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  const sw=detailSwitch(sec);
  await expect(sw).toBeVisible();
  await expect(sw).toHaveAttribute('aria-pressed','false');
  // At the end of the row: the last button, after the percentage.
  expect(await zoomGroup(sec).evaluate(row=>{
    const buttons=[...row.querySelectorAll('button')],last=buttons[buttons.length-1],value=row.querySelector('.seq-zoom-value');
    return {last:last?last.textContent.trim():null,afterValue:!!value && !!last && !!(value.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING)};
  })).toEqual({last:'Show detail text',afterValue:true});
  await expect(sec.locator('.seq-detail')).toHaveCount(0);
});

test('2 on: each shown path has a column with one item per step, the number and that path\'s Steps-view text; step 3 differs by path; nothing is saved',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-2');
  // The Steps view's text for each path and step.
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const stepsText={};
  for(const pathId of ['happy','offline'])stepsText[pathId]=await sec.locator('.steps-group[data-seq-path="'+pathId+'"] li.steps-step').evaluateAll(lis=>lis.map(li=>
    [li.getAttribute('data-seq-number'),((li.querySelector('.steps-text')||{}).textContent||'').trim()]));
  expect(stepsText.happy.length,'fixture: Connected has 6 steps').toBe(6);
  expect(stepsText.happy[2][1],'fixture: Steps view step 3 of Connected').toBe(STEP3.happy);
  expect(stepsText.offline[2][1],'fixture: Steps view step 3 of Offline retry').toBe(STEP3.offline);
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  const before=await storage(page);
  await setDetail(sec,true);
  await expect(sec.locator('.seq-detail')).toHaveCount(2);
  for(const pathId of ['happy','offline']){
    await expect(column(sec,pathId)).toBeVisible();
    const list=await items(sec,pathId);
    expect(list.map(it=>[it.n,it.number.trim(),it.text]),pathId+': number and text per step').toEqual(stepsText[pathId].map(([n,text])=>[n,n,text]));
    expect(list.find(it=>it.n==='3')?.text).toBe(STEP3[pathId]);
  }
  expect(await storage(page),'the switch is reader state only').toEqual(before);
});

test('3 each item is level with its step row at Fit, and after Zoom out, 100% and Zoom in (or the column is under the diagram); items never overlap; the column keeps its text size',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-3');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await setDetail(sec,true);
  await expect(zoomButton(sec,'Fit')).toHaveAttribute('aria-pressed','true');
  const fit={};
  for(const pathId of ['happy','offline']){
    await expect(column(sec,pathId)).toBeVisible();
    expect(await placement(sec,pathId),pathId+' at Fit: beside the diagram at 1600px').toBe('beside');
    fit[pathId]=await items(sec,pathId);expectLevel(fit[pathId],pathId+' at Fit');
  }
  let last=await percent(sec);
  for(const [name,moves] of [['Zoom out',p=>p<last],['100%',p=>p===100],['Zoom in',p=>p>100]]){
    await zoom(sec,name);
    await expect.poll(async()=>moves(await percent(sec)),{message:name+' changes the scale'}).toBe(true);
    last=await percent(sec);
    for(const pathId of ['happy','offline']){
      const zoomed=await expectLevelOrUnder(sec,pathId,pathId+' after '+name);
      expect(zoomed.map(it=>it.font),pathId+' after '+name+': text size kept').toEqual(fit[pathId].map(it=>it.font));
    }
  }
});

test('4 Fit with the switch on leaves room for the column: diagram and column fit the section, nothing scrolls sideways, and the diagram is smaller',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-4');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(zoomButton(sec,'Fit')).toHaveAttribute('aria-pressed','true');
  const off=await sizes(sec,page),offPercent=await percent(sec);
  expect(off.diagrams.length,'fixture: two paths shown').toBe(2);
  expect(offPercent,'fixture: Fit is above 50% without the column').toBeGreaterThan(50);
  await setDetail(sec,true);
  await expect(sec.locator('.seq-detail')).toHaveCount(2);
  await expect.poll(()=>percent(sec),{message:'Fit with the column is smaller'}).toBeLessThan(offPercent);
  const on=await sizes(sec,page),onPercent=await percent(sec);
  for(const d of on.diagrams){
    expect(Math.abs(d.drawn-d.natural*onPercent/100),d.path+': drawn at the shown percentage').toBeLessThan(d.natural*0.006+2);
    expect(d.drawn,d.path+': smaller than without the column').toBeLessThan(off.diagrams.find(o=>o.path===d.path).drawn-1);
    expect(d.scrollWidth,d.path+': the diagram does not scroll sideways').toBeLessThanOrEqual(d.client);
    expect(d.col,d.path+': has a column').not.toBeNull();
    expect(d.col.left,d.path+': the column is beside the diagram').toBeGreaterThanOrEqual(d.scrollRight-1);
    expect(d.col.right,d.path+': the column fits the section').toBeLessThanOrEqual(on.right+1);
  }
  expect(on.pageOverflow,'the page does not scroll sideways').toBeLessThanOrEqual(0);
});

test('5 off: the column is gone and Fit is back to the old scale',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-5');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  const off=await sizes(sec,page),offPercent=await percent(sec);
  await setDetail(sec,true);await expect(sec.locator('.seq-detail')).toHaveCount(2);
  await expect.poll(()=>percent(sec)).toBeLessThan(offPercent);
  await setDetail(sec,false);
  await expect(sec.locator('.seq-detail')).toHaveCount(0);
  await expect.poll(()=>percent(sec)).toBe(offPercent);
  const back=await sizes(sec,page);
  expect(back.diagrams.map(d=>[d.path,Math.round(d.drawn)])).toEqual(off.diagrams.map(d=>[d.path,Math.round(d.drawn)]));
});

test('6 Paths set to one path: only that path\'s column shows',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-6');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await setDetail(sec,true);await expect(sec.locator('.seq-detail')).toHaveCount(2);
  await choosePath(sec,'Offline retry');
  await expect(sec.locator('.seq-detail')).toHaveCount(1);
  await expect(column(sec,'offline')).toBeVisible();
  await expect(detailSwitch(sec)).toHaveAttribute('aria-pressed','true');
  const list=await items(sec,'offline');
  expect(list.map(it=>it.n)).toEqual(['1','2','3','4','5','6']);
  expect(list[2].text).toBe(STEP3.offline);
  expectLevel(list,'offline alone');
});

test('7 status board: with Metrics on, the diagram keeps its status colours, ticket keys and metrics under the arrows',async({page,server})=>{
  const {sec}=await openBoard(page,server,'seq-detail-7');
  const metrics=sec.getByRole('switch',{name:'Metrics overlay',exact:true});
  await expect(metrics).toBeVisible();await metrics.click();await expect(metrics).toHaveAttribute('aria-checked','true');
  await expect(sec.locator('.dv-metrics-card[data-metrics-card="button->mcu"]').first()).toContainText('484');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(sec.locator('.seq-entry[data-seq-path="happy"][data-seq-key="button->mcu"] .seq-metric')).toContainText('484 presses/h');
  // The drawing at one fixed zoom, with and without the column.
  await zoom(sec,'100%');
  const drawing=()=>sec.locator('.sequence-view svg.sequence-svg').evaluateAll(svgs=>svgs.map(svg=>svg.innerHTML));
  const without=await drawing();
  expect(without.join('')).toContain('seq-label-keys');
  await setDetail(sec,true);await expect(sec.locator('.seq-detail')).toHaveCount(2);
  expect(await drawing()).toEqual(without);
  await expect(sec.locator('.seq-entry[data-seq-path="happy"][data-seq-key="mcu->ingest"]')).toHaveAttribute('data-live-appearance','done');
  await expect(sec.locator('.seq-entry[data-seq-path="happy"][data-seq-key="mcu->ingest"] .seq-metric')).toContainText('470 req/h');
  await expect(sec.locator('.seq-status-legend')).toBeVisible();
});

test('8 plain board in a narrow window: the column moves under the diagram, in step order',async({page,server})=>{
  await page.setViewportSize({width:760,height:1000});
  const root=await inject(page,server,doorbell(),'seq-detail-8'),sec=root.locator('#section-chime');
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await setDetail(sec,true);
  const pathId=await sec.locator('.sequence-view .seq-diagram').first().getAttribute('data-seq-path');
  await expect(column(sec,pathId)).toBeVisible();
  const s=await sizes(sec,page),d=s.diagrams[0];
  expect(d.col,'the column is shown').not.toBeNull();
  expect(d.col.top,'the column is under the diagram').toBeGreaterThanOrEqual(d.scrollBottom-1);
  const list=await items(sec,pathId);
  expect(list.map(it=>it.n)).toEqual(list.map((_,i)=>String(i+1)));
  for(let i=1;i<list.length;i++)expect(list[i].top,'step '+list[i].n+' is under step '+list[i-1].n).toBeGreaterThanOrEqual(list[i-1].bottom-0.5);
  expect(list.length,'one item per step').toBe(4);
  expect(list[0].text).toBe('The hallway chime is ready for a visitor.');
  await expect(column(sec,pathId).locator('.seq-detail-item[data-seq-number="2"] .seq-detail-text')).toContainText('The visitor presses the doorbell.');
  expect(s.pageOverflow,'the page does not scroll sideways').toBeLessThanOrEqual(0);
});

test('9 Explore: the switch is at the end of the Zoom row on the Explore page; each diagram gets its column beside it; the page never scrolls sideways',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await inject(page,server,wide({explore:true}),'seq-detail-9'),sec=root.locator('#section-wide');
  await expect(sec.locator('.explore-stage')).toBeVisible();
  await choose(sec,'Sequence');
  const alt=sec.locator('.explore-alt');await expect(alt.locator('.sequence-view')).toBeVisible();
  await setDetail(alt,true);
  await expect(alt.locator('.seq-detail')).toHaveCount(3);
  const s=await sizes(alt,page);
  for(const d of s.diagrams){
    expect(d.col,d.path+': has a column').not.toBeNull();
    expect(d.col.left,d.path+': the column is beside the diagram').toBeGreaterThanOrEqual(d.scrollRight-1);
    expect(d.col.right,d.path+': the column fits the page').toBeLessThanOrEqual(s.right+1);
  }
  expect(s.pageOverflow).toBeLessThanOrEqual(0);
  expect(await alt.evaluate(a=>a.scrollWidth-a.clientWidth),'the Explore page does not scroll sideways').toBeLessThanOrEqual(0);
  const south=await items(alt,'south');
  expect(south.map(it=>it.text)).toEqual(['Hop 1 of south','Hop 2 of south']);
  expectLevel(south,'explore south');
});

/* The examples/shared-downstream boards, opened as they are (no tracking data). */
async function openExample(page,server,file,name,width){
  await page.setViewportSize({width,height:1000});
  const raw=JSON.parse(await readFile(path.join(repo,'examples/shared-downstream',file),'utf8'));
  const root=await inject(page,server,raw,name),sec=root.locator('#section-'+raw.page.sections[0].id);
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await setDetail(sec,true);
  return sec;
}

test('10 rows too close for the text (shared-downstream in a 900px window): every item is level with its row, or the column is under the diagram',async({page,server})=>{
  const sec=await openExample(page,server,'shared-downstream.spec.json','seq-detail-10',900);
  const paths=await sec.locator('.sequence-view .seq-diagram').evaluateAll(boxes=>boxes.map(b=>b.getAttribute('data-seq-path')));
  expect(paths,'fixture: both paths shown').toEqual(['button','motion']);
  for(const pathId of paths){await expect(column(sec,pathId)).toBeVisible();await expectLevelOrUnder(sec,pathId,pathId+' at 900px');}
  expect((await sizes(sec,page)).pageOverflow,'the page does not scroll sideways').toBeLessThanOrEqual(0);
  // Wider, the doorbell board keeps its column beside the diagram.
  const {sec:wideSec}=await openBoard(page,server,'seq-detail-10b');
  await choose(wideSec,'Sequence');await setDetail(wideSec,true);
  for(const pathId of ['happy','offline'])expect(await placement(wideSec,pathId),pathId+' at 1600px').toBe('beside');
});

test('11 all paths of a section start their beside columns at the same x (shared-blocks, 1600px)',async({page,server})=>{
  const sec=await openExample(page,server,'shared-blocks.spec.json','seq-detail-11',1600);
  const paths=await sec.locator('.sequence-view .seq-diagram').evaluateAll(boxes=>boxes.map(b=>b.getAttribute('data-seq-path')));
  expect(paths,'fixture: three paths shown').toEqual(['normal','retry','offline']);
  const s=await sizes(sec,page);
  expect(new Set(s.diagrams.map(d=>Math.round(d.natural))).size,'fixture: the paths have different widths').toBeGreaterThan(1);
  for(const pathId of paths)expect(await placement(sec,pathId),pathId+' beside its diagram').toBe('beside');
  const lefts=s.diagrams.map(d=>d.col.left);
  expect(Math.max(...lefts)-Math.min(...lefts),'columns share one left edge: '+lefts.map(Math.round).join(', ')).toBeLessThanOrEqual(1);
  for(const d of s.diagrams)expect(d.col.right,d.path+': the column fits the section').toBeLessThanOrEqual(s.right+1);
  for(const pathId of paths)expectLevel(await items(sec,pathId),pathId);
});
