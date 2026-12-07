/* #1490: on a status board, switching the section's Show row (Diagram, Sequence, Steps) and a live
   status redraw while Sequence or Steps is shown keep the reader's scroll position (rulings in the
   issue body). Desktop only (1400 x 800). Fixture: the doorbell epic status board
   (examples/live-status/live-status.spec.json). Tests 1 and 2 build it with its demo timeline and open
   it with #live=demo, so the Status legend is drawn and the Status controls' day buttons drive it;
   test 3 builds it without the timeline and applies fixed Jira maps through the controller.

   Contract matrix:
   | rule                                                                                       | test |
   |--------------------------------------------------------------------------------------------|------|
   | Standard: Diagram→Sequence, Sequence→Steps, Steps→Diagram, Diagram→Steps each keep scrollY  | 1    |
   |   and the Show row's top on screen (within 2px); a real click leaves focus on the pressed    |      |
   |   Show button                                                                               |      |
   | Explore: a day change from the Status controls window while Sequence is shown keeps the     | 2    |
   |   .explore-alt scrollTop (within 2px)                                                       |      |
   | Standard: a live status change while Sequence or Steps is shown keeps scrollY and the Show  | 3    |
   |   row's top (within 2px)                                                                    |      | */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const EXAMPLE=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
const example=()=>structuredClone(EXAMPLE);
async function open(page,server,spec,name,{demo=true}={}){
 await page.setViewportSize({width:1400,height:800});await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{window.flowviewBooted=ctl=>{window.ctl=ctl;};});
 const file=path.join(server.root,name+'.json'),out=path.join(server.root,name+'.html');await writeFile(file,JSON.stringify(spec));
 const args=[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out];
 if(demo)args.push('--timeline',path.join(repo,'examples/live-status/live-status.timeline.json'));
 execFileSync('python3',args);
 await page.goto(server.origin+'/'+name+'.html'+(demo?'#live=demo':''));
 const root=page.locator('#docview');
 // Guard: the board is on the page and its live-status controller is running.
 await expect(root.locator('.boardcanvas svg').first()).toBeVisible();
 await page.waitForFunction(()=>!!(window.ctl && window.ctl.liveStatus));
 return root;
}
const showGroup=root=>root.getByRole('group',{name:'Show',exact:true}).filter({visible:true}).first();
const show=(root,name)=>showGroup(root).getByRole('button',{name,exact:true});
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const win=(root,id)=>root.locator('[data-explore-panel="'+id+'"]');
const frames=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function enterExplore(root){
 const page=root.page(),tab=page.locator('.reader-view-strip [role="tab"]').filter({hasText:/^Explore$/}).first(),picker=page.locator('select.reader-view-picker').first();
 await expect(tab.or(picker).first(),'the board offers an Explore View').toBeVisible();
 if(await tab.isVisible())await tab.click();else await picker.selectOption({label:'Explore'});
 await expect(root.locator('.explore-stage').first()).toBeVisible();
}
// The page scroll and the Show row's top in the window.
const where=row=>row.evaluate(el=>({y:Math.round(window.scrollY),top:Math.round(el.getBoundingClientRect().top)}));
// Scroll the page so the Show row sits 120px below the top of the window.
async function rowAt120(page,row){
 await row.evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-120));await frames(page);
 const at=await where(row);
 expect(at.y,'guard: the page is scrolled down').toBeGreaterThan(100);
 expect(Math.abs(at.top-120),'guard: the Show row sits 120px below the top').toBeLessThanOrEqual(2);
 return at;
}
const VIEWS={Diagram:root=>root.locator('.doc-sec .section-viewport').first(),Sequence:root=>root.locator('.section-alt .sequence-view'),Steps:root=>root.locator('.section-alt .steps-view')};

test('1 Standard: switching Diagram, Sequence and Steps keeps the page scroll and the Show row in place',async({page,server},info)=>{
 const root=await open(page,server,example(),'show-scroll-1');
 const row=root.locator('.doc-sec .section-show').first();await expect(row).toBeVisible();
 await expect(show(root,'Diagram')).toHaveAttribute('aria-pressed','true');
 // Each switch starts with the row 120px below the top, so one switch's jump cannot hide the next one's.
 for(const [from,to] of [['Diagram','Sequence'],['Sequence','Steps'],['Steps','Diagram'],['Diagram','Steps']]){
  const before=await rowAt120(page,row);
  await show(root,to).click();await expect(show(root,to)).toHaveAttribute('aria-pressed','true');
  await expect(VIEWS[to](root)).toBeVisible();await frames(page);
  const after=await where(row);
  await expect.soft(show(root,to),from+'→'+to+': focus stays on the pressed Show button').toBeFocused({timeout:1000});
  expect.soft(Math.abs(after.y-before.y),from+'→'+to+': scrollY stays (before '+before.y+', after '+after.y+')').toBeLessThanOrEqual(2);
  expect.soft(Math.abs(after.top-before.top),from+'→'+to+': the Show row stays on screen (before '+before.top+', after '+after.top+')').toBeLessThanOrEqual(2);
  await info.attach(from+'-to-'+to,{body:await page.screenshot(),contentType:'image/png'});
 }
});

test('2 Explore: a day change from Status controls while Sequence is shown keeps the Sequence page scroll',async({page,server},info)=>{
 const root=await open(page,server,example(),'show-scroll-2');
 await enterExplore(root);
 const controls=win(root,'controls');await expect(controls).toBeVisible();
 await show(root,'Sequence').click();
 const alt=root.locator('.explore-alt');await expect(alt.locator('.sequence-view')).toBeVisible();
 await expect(controls,'guard: the Status controls window stays over the views').toBeVisible();
 const room=await alt.evaluate(el=>el.scrollHeight-el.clientHeight);
 expect(room,'guard: the Sequence page is taller than the stage').toBeGreaterThan(150);
 await alt.evaluate(el=>{el.scrollTop=Math.min(300,el.scrollHeight-el.clientHeight-40);});await frames(page);
 const before=await alt.evaluate(el=>Math.round(el.scrollTop));expect(before,'guard: the Sequence page is scrolled down').toBeGreaterThan(100);
 const col=root.locator('.explore-alt .sequence-view .seq-diagram[data-seq-path="happy"] g.seq-column[data-seq-node="button"]');
 await expect(col,'guard: Day 1, the button column is To do').toHaveAttribute('data-live-appearance','todo');
 await button(controls,'Next day').click();
 await expect(col,'guard: the day change redrew Sequence').toHaveAttribute('data-live-appearance','active');await frames(page);
 const after=await alt.evaluate(el=>Math.round(el.scrollTop));
 await info.attach('explore-after-day',{body:await page.screenshot(),contentType:'image/png'});
 expect(Math.abs(after-before),'the .explore-alt scrollTop stays (before '+before+', after '+after+')').toBeLessThanOrEqual(2);
});

const TITLES={'HW-123':'Debounce the doorbell button','HW-124':'Stabilize the hardware event signal','FW-45':'Deliver firmware events',
 'FW-46':'Integrate hardware interrupts','BE-67':'Build the notification service','BE-68':'Accept firmware events over HTTPS','UX-89':'Show resident notifications'};
const jira=states=>Object.fromEntries(Object.entries(states).map(([key,state])=>[key,{state,title:TITLES[key],updatedAt:'2026-12-04T10:00:00Z'}]));
const MAP_A=jira({'HW-123':'done','HW-124':'done','FW-45':'done','FW-46':'active','BE-67':'done','BE-68':'done','UX-89':'done'});
const MAP_B=jira({'HW-123':'done','HW-124':'done','FW-45':'done','FW-46':'active','BE-67':'blocked','BE-68':'done','UX-89':'done'});

test('3 Standard: a live status change while Sequence or Steps is shown keeps the page scroll',async({page,server})=>{
 const root=await open(page,server,example(),'show-scroll-3',{demo:false});
 const row=root.locator('.doc-sec .section-show').first();await expect(row).toBeVisible();
 for(const [name,map,blocked] of [['Sequence',MAP_B,true],['Steps',MAP_A,false]]){
  await page.evaluate(map=>window.ctl.liveStatus.apply(map),blocked?MAP_A:MAP_B);
  await show(root,name).click();const view=VIEWS[name](root);await expect(view).toBeVisible();
  await expect(view.locator('[data-live-appearance="blocked"]').first(),'guard: the view shows the status before the change').toHaveCount(blocked?0:1);
  const before=await rowAt120(page,row);
  await page.evaluate(map=>window.ctl.liveStatus.apply(map),map);
  await expect(view.locator('[data-live-appearance="blocked"]').first(),'guard: the status change redrew '+name).toHaveCount(blocked?1:0);
  await frames(page);
  const after=await where(row);
  expect.soft(Math.abs(after.y-before.y),name+' redraw: scrollY stays (before '+before.y+', after '+after.y+')').toBeLessThanOrEqual(2);
  expect.soft(Math.abs(after.top-before.top),name+' redraw: the Show row stays on screen (before '+before.top+', after '+after.top+')').toBeLessThanOrEqual(2);
 }
});
