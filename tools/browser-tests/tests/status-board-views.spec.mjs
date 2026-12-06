/* #1486: status boards include an Explore View and the Status controls panel by default (rulings: Chuck,
   2026-12-05, in the issue body). Desktop only (1440 px). Fixture: the doorbell demo board
   (examples/live-status/live-status.spec.json) built with its demo timeline and opened with #live=demo,
   so the day buttons drive the Jira map and the demo telemetry together.

   Contract matrix:
   | rule                                                                                         | test |
   |----------------------------------------------------------------------------------------------|------|
   | Standard is the default View and looks as today: no Status controls panel shown; the Epic   | 1    |
   |   status panel holds Jira | Trace and the Metrics switch                                      |      |
   | the board offers two Views, Standard (selected on open) and Explore                          | 1    |
   | Explore shows the Epic status panel and the Status controls panel, both uncovered; the       | 2    |
   |   controls sit in the Status controls panel, not in Epic status                              |      |
   | closing Epic status with its × keeps the Status controls panel                               | 2    |
   | Metrics on from the Status controls panel draws metric cards on the Explore canvas           | 2    |
   | the Panels menu brings Epic status back                                                      | 2    |
   | Explore, Show → Sequence: the Status controls panel stays visible and uncovered (every        | 3    |
   |   overflow ancestor and elementFromPoint); Epic status and Edit history are hidden           |      |
   | its day button changes the Sequence column status                                            | 3    |
   | its Metrics switch adds and removes the Sequence arrow metrics                               | 3    |
   | its Live | Over time: Over time and a day on the Day slider show that day's status in        | 3    |
   |   Sequence; Live brings back the live day                                                    |      |
   | its Jira | Trace switches the board's status view (controller mode). By design Sequence and   | 3    |
   |   Steps read no mode (viewStatus, #1479), so they keep showing the same status: asserted as  |      |
   |   mode changed + the view unchanged                                                          |      |
   | the same for Steps (node status dots, Over time / Live, Jira | Trace, the Steps Metrics rows) | 3    |
   | back on Diagram, the windows return                                                          | 3    |
   | Explore, Status controls closed by the reader, Show → Sequence or Steps: it stays closed     | 4    |
   | the board opens with Contents closed (Chuck, 2026-12-06): at 1600 px the Standard page is as | 5    |
   |   wide as the same board with a single View; the Contents button still opens the sidebar     |      |

   Tests 1 and 2 use the example as it is. Tests 3 and 4 use the example's own Views when it has them; before
   #1486 they add the same Views (the Status controls panel hidden in Standard, shown in Explore) so their red
   run fails on the Sequence/Steps rule, not on a missing View. Test 4 is a guard (it holds before #1486). */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const EXAMPLE=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
const PROFILES=['default','backstage','confluence'];
function example(){return structuredClone(EXAMPLE);}
function withViews(){
 const spec=example(),d=spec.page.sections[0].diagram;
 if(Array.isArray(d.layouts))return spec;
 d.panels.push({id:'controls',type:'status-controls',title:'Status controls'});
 const tiles=hide=>({columns:24,...Object.fromEntries(PROFILES.map(p=>[p,[...structuredClone(d.sectionLayout[p]),{panel:'controls',x:0,y:60,w:24,h:4,...(hide?{hidden:true}:{})}]]))});
 d.layouts=[{id:'standard',name:'Standard',presentation:'standard',sectionLayout:tiles(true)},{id:'explore',name:'Explore',presentation:'explore',sectionLayout:tiles(false)}];
 d.defaultLayout='standard';delete d.sectionLayout;return spec;
}
async function open(page,server,spec,name,width=1440){
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{try{localStorage.setItem('dv_tour_v1','done');}catch(e){}window.flowviewBooted=ctl=>{window.ctl=ctl;};});
 const file=path.join(server.root,name+'.json'),out=path.join(server.root,name+'.html');await writeFile(file,JSON.stringify(spec));
 execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out,'--timeline',path.join(repo,'examples/live-status/live-status.timeline.json')]);
 await page.goto(server.origin+'/'+name+'.html#live=demo');
 const root=page.locator('#docview');
 // Guard: the board is on the page, the demo is on Day 1 and painting the diagram.
 await expect(root.locator('.boardcanvas svg').first()).toBeVisible();
 await page.waitForFunction(()=>!!(window.ctl && window.ctl.liveStatus));
 await expect.poll(()=>dayNote(page)).toBe('Day 1 — kickoff');
 await expect(root.locator('g.node[data-dv-node="button"][data-live-appearance]').first()).toBeVisible();
 return root;
}
// The demo day, from the page's live-status controller (the day note is drawn in the Epic status panel, which is
// closed or hidden in some of these steps).
const dayNote=page=>page.evaluate(()=>{const v=window.ctl.liveStatus.snapshot();return v && v.note?v.note.text:null;});
async function demoDay(page,scope,day){
 for(;;){
  const current=Number(/Day (\d+)/.exec(await dayNote(page) || '')?.[1] || 0);if(current>=day)return;
  await button(scope,'Next day').click();await expect.poll(()=>dayNote(page)).toMatch(new RegExp('^Day '+(current+1)+' —'));
 }
}
// Over time's Day slider (index 0 = Day 1) in a scope, moved with the keyboard as a reader does.
async function slideTo(scope,index){const s=scope.getByRole('slider',{name:'Day',exact:true});await expect(s).toBeVisible();await s.focus();await s.press('Home');for(let i=0;i<index;i++)await s.press('ArrowRight');await expect(s).toHaveValue(String(index));}
const statusMode=page=>page.evaluate(()=>window.ctl.liveStatus.snapshot().mode);
const trace=scope=>scope.getByRole('button',{name:/^Trace( · \d+)?$/});
// The reader's Explore View: its tab in the toolbar's Views strip, else the Choose View picker.
async function enterExplore(root){
 const page=root.page(),tab=page.locator('.reader-view-strip [role="tab"]').filter({hasText:/^Explore$/}).first(),picker=page.locator('select.reader-view-picker').first();
 await expect(tab.or(picker).first(),'the board offers an Explore View').toBeVisible();
 if(await tab.isVisible())await tab.click();else await picker.selectOption({label:'Explore'});
 await expect(root.locator('.explore-stage').first()).toBeVisible();
}
const win=(root,id)=>root.locator('[data-explore-panel="'+id+'"]');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const metrics=scope=>scope.getByRole('switch',{name:'Metrics overlay',exact:true});
const showGroup=root=>root.getByRole('group',{name:'Show',exact:true}).filter({visible:true}).first();
async function choose(root,name){const b=showGroup(root).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
const column=(root,id)=>root.locator('.explore-alt .sequence-view .seq-diagram[data-seq-path="happy"] g.seq-column[data-seq-node="'+id+'"]');
const step=(root,number)=>root.locator('.explore-alt .steps-view .steps-group[data-seq-path="happy"] li.steps-step[data-seq-number="'+number+'"]');
const shot=async(page,info,name)=>info.attach(name,{body:await page.screenshot(),contentType:'image/png'});
/* On screen and on top: the element's box, cut by the viewport and by every ancestor that clips (across shadow
   roots), keeps a usable area, and the topmost element at its centre and four inset corners is inside it. */
async function onTop(locator){
 return locator.evaluate(el=>{
  const r=el.getBoundingClientRect();let box={l:r.left,t:r.top,r:r.right,b:r.bottom};
  const cut=c=>{box={l:Math.max(box.l,c.left),t:Math.max(box.t,c.top),r:Math.min(box.r,c.right),b:Math.min(box.b,c.bottom)};};
  cut({left:0,top:0,right:innerWidth,bottom:innerHeight});
  const clips=[];
  for(let at=el.parentNode || el.host;at;at=at.parentNode || at.host || null){
   if(at.nodeType!==1)continue;const s=getComputedStyle(at);
   if(['overflow','overflowX','overflowY'].some(k=>s[k]!=='visible')){cut(at.getBoundingClientRect());clips.push(at.className && String(at.className).slice(0,40) || at.tagName);}
  }
  const w=box.r-box.l,h=box.b-box.t,root=el.getRootNode();
  const inset=Math.min(6,w/4,h/4);
  const points=w>0 && h>0?[[(box.l+box.r)/2,(box.t+box.b)/2],[box.l+inset,box.t+inset],[box.r-inset,box.t+inset],[box.l+inset,box.b-inset],[box.r-inset,box.b-inset]]:[];
  const covered=points.map(([x,y])=>{const at=root.elementFromPoint(x,y);return at && el.contains(at)?null:Math.round(x)+','+Math.round(y)+' → '+(at?(String(at.className && at.className.baseVal!==undefined?at.className.baseVal:at.className) || at.tagName):'nothing');}).filter(Boolean);
  return {visibility:getComputedStyle(el).visibility,width:Math.round(w),height:Math.round(h),points:points.length,covered,clips};
 });
}
async function expectOnTop(locator,what,{width=200,height=60}={}){
 const r=await onTop(locator);
 expect(r.visibility,what+': not visibility:hidden').toBe('visible');
 expect(r.width,what+': a usable width inside every clipping ancestor and the viewport').toBeGreaterThanOrEqual(width);
 expect(r.height,what+': a usable height inside every clipping ancestor and the viewport').toBeGreaterThanOrEqual(height);
 expect(r.covered,what+': nothing covers it (elementFromPoint)').toEqual([]);
 expect(r.points).toBe(5);
}

test('1 Standard: the default View looks as today; the Epic status panel holds the controls; Explore is offered',async({page,server},info)=>{
 const root=await open(page,server,example(),'views-1');
 const status=root.locator('.pwidget.pt-live-status').first();
 await expect(status).toBeVisible();
 await expect(status.getByRole('group',{name:'Status view',exact:true}),'Jira | Trace in Epic status').toBeVisible();
 await expect(button(status,'Jira')).toBeVisible();
 await expect(metrics(status),'the Metrics switch in Epic status').toBeVisible();
 await expect(root.locator('.pwidget.pt-status-controls'),'no Status controls panel shown in Standard').toBeHidden();
 await shot(page,info,'1-standard');
 // The Views: Standard (open) and Explore.
 const tabs=page.locator('.reader-view-strip [role="tab"]');
 await expect(tabs,'the board has a Standard and an Explore View').toHaveText(['Standard','Explore']);
 await expect(tabs.first(),'Standard is the default View').toHaveAttribute('aria-selected','true');
});

test('2 Explore: Epic status and Status controls; closing Epic status keeps the controls; Metrics cards; the Panels menu restores Epic status',async({page,server},info)=>{
 const root=await open(page,server,example(),'views-2');
 await enterExplore(root);
 const controls=win(root,'controls'),status=win(root,'status');
 await expect(status,'Epic status floats in Explore').toBeVisible();
 await expect(controls,'the Status controls panel floats in Explore').toBeVisible();
 await expect(metrics(controls),'the controls sit in the Status controls panel').toBeVisible();
 await expect(button(controls,'Next day')).toBeVisible();
 await expect(metrics(status),'and not in Epic status').toHaveCount(0);
 await expect(status.locator('.dv-live-panel-body').first()).toBeVisible();
 await expectOnTop(controls,'Status controls on the Explore canvas');await expectOnTop(status,'Epic status on the Explore canvas');
 await shot(page,info,'2-explore');
 // Close Epic status: the controls stay and still drive the canvas.
 await button(status,'Hide Epic status').click();await expect(status).toBeHidden();
 await expect(controls,'the Status controls panel stays').toBeVisible();
 await demoDay(page,controls,10);
 await metrics(controls).click();await expect(metrics(controls)).toHaveAttribute('aria-checked','true');
 await expect(root.locator('.explore-stage .dv-metrics-card').filter({visible:true}).first(),'metric cards on the Explore canvas').toBeVisible();
 await shot(page,info,'2-explore-status-closed-metrics');
 // The Panels menu brings Epic status back, with the controls still in their own panel.
 await root.locator('.explore-panel-menu summary').first().click();
 const choice=root.locator('.explore-panel-choices label').filter({hasText:'Epic status'}).getByRole('checkbox');
 await expect(choice).not.toBeChecked();await choice.check();await page.keyboard.press('Escape');
 await expect(status).toBeVisible();await expect(controls).toBeVisible();
 await expect(status.getByRole('table',{name:'Tickets',exact:true})).toBeVisible();
 await expect(metrics(status)).toHaveCount(0);
});

test('3 Explore, Show → Sequence and Steps: the Status controls panel stays on top and its controls drive the view',async({page,server},info)=>{
 const root=await open(page,server,withViews(),'views-3');
 await enterExplore(root);
 const controls=win(root,'controls'),status=win(root,'status'),history=win(root,'history');
 await expect(controls).toBeVisible();await expect(status).toBeVisible();
 // Sequence.
 await choose(root,'Sequence');await expect(root.locator('.explore-alt .sequence-view')).toBeVisible();
 await expect(status,'Epic status is hidden over Sequence (today\'s behaviour)').toBeHidden();
 await expect(history,'Edit history is hidden over Sequence').toBeHidden();
 await expect(controls,'the Status controls panel stays over Sequence').toBeVisible();
 await expectOnTop(controls,'Status controls over Sequence');
 await expectOnTop(button(controls,'Next day'),'Next day over Sequence',{width:16,height:16});
 await expectOnTop(metrics(controls),'the Metrics switch over Sequence',{width:16,height:12});
 await shot(page,info,'3-sequence');
 const col=column(root,'button');
 await expect(col,'Day 1: the button column is To do').toHaveAttribute('data-live-appearance','todo');
 await button(controls,'Next day').click();
 await expect(col,'a day button in Status controls changes the Sequence column').toHaveAttribute('data-live-appearance','active');
 // Live | Over time: Over time, then Day 12 on its slider, shows that day in Sequence; Live returns to the live day (Day 2).
 await button(controls,'Over time').click();await slideTo(controls,11);
 await expect(col,'Over time Day 12 in Status controls changes the Sequence column').toHaveAttribute('data-live-appearance','done');
 await button(controls,'Live').click();await expect(col,'Live brings back the live day').toHaveAttribute('data-live-appearance','active');
 // Jira | Trace: the board's status view switches; Sequence keeps the same status (it reads no mode).
 expect(await statusMode(page)).toBe('jira');
 await trace(controls).click();await expect.poll(()=>statusMode(page),{message:'Trace in Status controls switches the board to the Trace view'}).toBe('trace');
 await expect(root.locator('.explore-alt .sequence-view'),'Sequence stays shown').toBeVisible();await expect(col,'and keeps its status').toHaveAttribute('data-live-appearance','active');
 await button(controls,'Jira').click();await expect.poll(()=>statusMode(page)).toBe('jira');
 await demoDay(page,controls,10);
 const arrowMetrics=root.locator('.explore-alt .sequence-view .seq-metric');
 await expect(arrowMetrics,'Metrics off: no arrow metrics').toHaveCount(0);
 await metrics(controls).click();await expect(metrics(controls)).toHaveAttribute('aria-checked','true');
 await expect.poll(()=>arrowMetrics.count(),{message:'the Metrics switch adds the arrow metrics'}).toBeGreaterThan(0);
 await shot(page,info,'3-sequence-metrics');
 await metrics(controls).click();await expect(metrics(controls)).toHaveAttribute('aria-checked','false');
 await expect(arrowMetrics,'and removes them').toHaveCount(0);
 // Steps.
 await choose(root,'Steps');await expect(root.locator('.explore-alt .steps-view')).toBeVisible();
 await expect(status).toBeHidden();await expect(history).toBeHidden();
 await expect(controls,'the Status controls panel stays over Steps').toBeVisible();
 await expectOnTop(controls,'Status controls over Steps');
 const dots=step(root,1).locator('.steps-status-dot'),states=()=>dots.evaluateAll(n=>n.map(x=>x.getAttribute('data-live-appearance')));
 await expect.poll(states,{message:'Day 10: button done, mcu in progress'}).toEqual(['done','active']);
 await demoDay(page,controls,12);
 await expect.poll(states,{message:'a day button in Status controls changes the Steps status'}).toEqual(['done','done']);
 // Live | Over time in Steps: Over time Day 1 shows that day's dots; Live returns to Day 12.
 await button(controls,'Over time').click();await slideTo(controls,0);
 await expect.poll(states,{message:'Over time Day 1 in Status controls changes the Steps status'}).toEqual(['todo','todo']);
 await button(controls,'Live').click();await expect.poll(states,{message:'Live brings back the live day in Steps'}).toEqual(['done','done']);
 // Jira | Trace in Steps: the mode switches, the Steps status stays.
 await trace(controls).click();await expect.poll(()=>statusMode(page),{message:'Trace in Status controls over Steps'}).toBe('trace');
 await expect(root.locator('.explore-alt .steps-view')).toBeVisible();await expect.poll(states,{message:'Steps keeps its status in Trace'}).toEqual(['done','done']);
 await button(controls,'Jira').click();await expect.poll(()=>statusMode(page)).toBe('jira');
 const stepMetrics=root.locator('.explore-alt .steps-view .steps-metric');
 await expect(stepMetrics).toHaveCount(0);
 await metrics(controls).click();await expect.poll(()=>stepMetrics.count(),{message:'the Metrics switch adds the Steps metrics'}).toBeGreaterThan(0);
 await shot(page,info,'3-steps-metrics');
 await metrics(controls).click();await expect(stepMetrics,'and removes them').toHaveCount(0);
 // Back on Diagram the windows return.
 await choose(root,'Diagram');await expect(root.locator('.explore-alt')).toBeHidden();
 await expect(status).toBeVisible();await expect(controls).toBeVisible();
});

test('4 Explore: a Status controls panel the reader closed stays closed over Sequence and Steps',async({page,server})=>{
 const root=await open(page,server,withViews(),'views-4');
 await enterExplore(root);
 const controls=win(root,'controls'),status=win(root,'status');
 await expect(controls).toBeVisible();await expect(status).toBeVisible();
 await button(controls,'Hide Status controls').click();await expect(controls).toBeHidden();
 await expect(metrics(status),'the controls return to Epic status').toBeVisible();
 for(const view of ['Sequence','Steps']){
  await choose(root,view);await expect(root.locator('.explore-alt')).toBeVisible();
  await expect(controls,'closed by the reader: stays closed over '+view).toBeHidden();
 }
 await choose(root,'Diagram');await expect(controls,'and on Diagram').toBeHidden();await expect(status).toBeVisible();
});

test('5 Standard opens with Contents closed: as wide as the single-View board; the Contents button still opens it',async({page,server},info)=>{
 // The same board with one View (its Standard tiles, no Views, no Status controls panel): one page, so no Contents sidebar.
 const single=example(),sd=single.page.sections[0].diagram,std=sd.layouts.find(l=>l.id===sd.defaultLayout).sectionLayout;
 sd.sectionLayout=Object.fromEntries(Object.entries(std).map(([key,value])=>[key,Array.isArray(value)?value.filter(t=>t.panel!=='controls'):value]));
 delete sd.layouts;delete sd.defaultLayout;sd.panels=sd.panels.filter(p=>p.type!=='status-controls');
 const statusBox=root=>root.locator('.pwidget.pt-live-status').first().boundingBox();
 let root=await open(page,server,single,'views-5-single',1600);
 const reference=await statusBox(root);
 root=await open(page,server,example(),'views-5',1600);
 const toggle=page.getByRole('button',{name:/^(Open|Close) Contents$/}).first(),sidebar=page.locator('aside.reader-contents').first();
 await expect(toggle).toBeVisible();
 await expect(toggle,'Contents starts closed').toHaveAttribute('aria-expanded','false');
 await expect(sidebar,'no Contents sidebar on load').toBeHidden();
 const shipped=await statusBox(root);
 expect(Math.abs(shipped.x-reference.x),'Epic status starts where it does on the single-View board').toBeLessThanOrEqual(1);
 expect(Math.abs(shipped.width-reference.width),'and is as wide').toBeLessThanOrEqual(1);
 await shot(page,info,'5-standard-contents-closed');
 // The Contents button still opens it, and the Views still switch from the top bar.
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(sidebar).toBeVisible();
 expect((await statusBox(root)).x,'the open sidebar pushes the page right').toBeGreaterThan(reference.x+100);
 await enterExplore(root);
});
