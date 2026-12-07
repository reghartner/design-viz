/* #1493 Compare view: a section's reader choices in Sequence and Steps reach the other side
   (rulings in the issue body, Chuck 2026-12-07). Desktop only. Real clicks and wheel input only;
   the fixture page is built before interaction. The page is the viewer-only compare page used by
   compare-view-standalone.spec.mjs (the public entry point window.FlowviewCompare), with the
   checkout fixture of sequence-view.spec.mjs: Before is the older checkout (paths Success and
   Storage failure), After adds the return step and a third path "Retry" that Before does not have.
   After also renames the node client ("Checkout web client") and rewrites the text of step
   "persist". A tall "Overview" section without steps comes first on both sides (taller on After).
   A section "Handoff" (packer -> shipper) follows the checkout on both sides: Before has no steps
   there (so no Show switch), After adds a step and relabels the connection. After alone ends with
   a section "Extra flow" that has steps. The reader shows one section per page: a test reaches a
   section by choosing one of its changes in the change list.

   CONTRACT MATRIX
   | rule                                                                              | test |
   |-----------------------------------------------------------------------------------|------|
   | Sequence chosen on After shows Sequence in Before's paired section (both ways)    | 1    |
   | Steps chosen on Before shows Steps on After                                       | 1    |
   | after a change both sides' scroll lines up at the same section (also on a later   | 1    |
   |   wheel scroll while both show Sequence)                                          |      |
   | no loops: one choice fires one change on the side chosen and none on the other    | 1    |
   | Paths: one path chosen on one side is chosen on the other (matched by path id)    | 2    |
   | Paths: a path the other side lacks shows All paths there                          | 2    |
   | Show detail text on and off reaches the other side                                | 2    |
   | Sequence Zoom: 100%, a set percentage (Zoom out) and Fit reach the other side      | 3    |
   | reader choices only: neither document, the address bar nor storage changes        | 3    |
   | Diagram chosen again: both sides show Diagram; reader Zoom in still links cameras | 4    |
   | Added ruling (Chuck 2026-12-07): choosing a change in the change list goes to it   |      |
   |   in the view each side shows, scrolled into its pane, marked data-agent-change:   |      |
   | step change in Sequence: that step's g.seq-entry[data-seq-step] on each side      | 5    |
   | node change in Steps: the first step involving the node on each side              | 6    |
   | connection change, one side Sequence and one Diagram: the Sequence side's arrow   | 7    |
   |   (g.seq-entry[data-seq-key]); the Diagram side frames the edge as today          |      |
   | a section on only one side has no counterpart: nothing is copied                  | 8    |
*/
import {test,expect} from '../helpers/test.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkout} from '../fixtures/sequence-view.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const pageErrors=new WeakMap();
test.afterEach(async({page})=>{expect(pageErrors.get(page) || [],'no page errors').toEqual([]);});

function fixture(){
  const before=checkout(null,{confirm:false}),after=checkout();
  const overview=n=>({id:'overview',heading:'Overview',text:['Context for the checkout.'],diagram:{
    nodes:Object.fromEntries(Array.from({length:n},(_,i)=>['o'+i,{title:'Overview '+i}])),rows:Array.from({length:n},(_,i)=>['o'+i])}});
  before.page.sections.unshift(overview(8));after.page.sections.unshift(overview(12));
  const flow=after.page.sections[1].diagram;
  flow.paths.push({id:'retry',label:'Retry',steps:['request','persist','confirm']});
  flow.nodes.client.title='Checkout web client';flow.steps.find(st=>st.id==='persist').text='Persist the order durably';
  const handoff=()=>({id:'handoff',heading:'Handoff',diagram:{nodes:{packer:{title:'Packer'},shipper:{title:'Shipper'}},rows:[['packer','shipper']],
    edges:[{from:'packer',to:'shipper',label:'hand over'}]}});
  before.page.sections.push(handoff());after.page.sections.push(handoff());
  const hand=after.page.sections[2].diagram;hand.edges[0].label='hand over sealed';hand.steps=[{id:'h1',edge:'packer->shipper',text:'Packer hands the parcel over'}];
  after.page.sections.push({id:'extra',heading:'Extra flow',diagram:{nodes:{x:{title:'Sender'},y:{title:'Receiver'}},rows:[['x','y']],
    edges:[{from:'x',to:'y',label:'ping'}],steps:[{id:'e1',edge:'x->y',text:'Sender pings'}]}});
  return {before,after};
}

/* Viewer-only page: the injected viewer template plus a script that mounts the shared compare
   component in Full diagram mode, counts the bubbling section-show-change events per pane, and
   exposes both documents' JSON. */
async function mountPage(page,server){
  const {before,after}=fixture(),name='compare-show-sync-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
  await writeFile(path.join(server.root,name+'.json'),JSON.stringify(before));
  execFileSync('python3',[path.join(root,'tools/inject.py'),path.join(server.root,name+'.json'),path.join(root,'template/flowview.html'),path.join(server.root,name+'.html')]);
  const html=await readFile(path.join(server.root,name+'.html'),'utf8');
  expect(html,'precondition: viewer-only page').not.toContain('initWorkbenchAgentReview');
  const close=html.lastIndexOf('</body>'),at=close>=0?close:html.length;
  await writeFile(path.join(server.root,name+'.html'),html.slice(0,at)+`<div id="compare-host" style="position:fixed;inset:0;z-index:9999;background:#fff"></div>
<script>window.addEventListener('load',function(){
  if(!window.FlowviewCompare)return;
  var a=FlowviewCompare.normalize(${JSON.stringify(before)}),b=FlowviewCompare.normalize(${JSON.stringify(after)});
  var entries=FlowviewCompare.compare({authored:a,resolved:a,ledger:null},{authored:b,resolved:b,ledger:null}),host=document.getElementById('compare-host');
  window.cvEvents={before:0,after:0};
  host.addEventListener('section-show-change',function(ev){var p=ev.target.closest && ev.target.closest('.compare-pane');if(p)window.cvEvents[p.getAttribute('data-side')]++;},true);
  window.cvDocs=function(){return JSON.stringify([a,b]);};
  window.cv=FlowviewCompare.mount(host,{before:a,after:b,entries:entries,mode:'full'});
});</script>`+html.slice(at));
  const errors=[];pageErrors.set(page,errors);page.on('pageerror',error=>errors.push(error.message));
  await page.setViewportSize({width:1600,height:1000});
  await page.goto(server.origin+'/'+name+'.html');
  return page.locator('#compare-host');
}
const pane=(host,side)=>host.locator('.compare-pane[data-side="'+side+'"]');
const scroller=(host,side)=>pane(host,side).locator('.compare-pane-scroll');
const section=(host,side,heading)=>pane(host,side).locator('.doc-sec').filter({hasText:heading}).first();
const showGroup=sec=>sec.getByRole('group',{name:'Show',exact:true});
const show=(sec,name)=>showGroup(sec).getByRole('button',{name,exact:true});
const pathChoice=(sec,name)=>sec.getByRole('group',{name:'Paths',exact:true}).getByRole('button',{name,exact:true});
const zoomGroup=sec=>sec.getByRole('group',{name:'Zoom',exact:true});
const zoomChoice=(sec,name)=>zoomGroup(sec).getByRole('button',{name,exact:true});
const zoomValue=sec=>zoomGroup(sec).locator('.seq-zoom-value');
const detailSwitch=sec=>sec.getByRole('button',{name:'Show detail text',exact:true});
const sequence=sec=>sec.locator('.sequence-view');
const stepsView=sec=>sec.locator('.steps-view');
/* Every click on a control first asserts it is visible, so a RED failure is an expect()
   assertion, not a click timeout. */
async function click(button){await expect(button).toBeVisible();await button.click();}
async function frames(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));}
/* The reader shows one section per page: choosing a checkout change in the change list takes
   both panes to the checkout section. Then both are drawn (Before's background completion has
   rendered the whole document). */
async function ready(host){
  await choosePlace(host,'Step persist');
  for(const side of ['before','after']){
    const sec=section(host,side,'Checkout narrative');
    await expect(sec.locator('.boardcanvas svg').first(),'precondition: the '+side+' checkout diagram is drawn').toBeVisible({timeout:30000});
    await expect(showGroup(sec),'precondition: the '+side+' checkout section has its Show switch').toBeVisible();
  }
}
/* Wheel the pane (at its left edge, off the diagram) until the section's Show switch sits near
   the pane's top. A wheel is manual navigation: the other pane follows by its scroll sync. */
async function reveal(page,host,side,heading){
  const box=await scroller(host,side).boundingBox(),group=await showGroup(section(host,side,heading)).boundingBox();
  await page.mouse.move(box.x+3,box.y+box.height/2);await page.mouse.wheel(0,group.y-(box.y+80));
  await expect.poll(async()=>{const g=await showGroup(section(host,side,heading)).boundingBox();return !!g && g.y>=box.y && g.y+g.height<=box.y+box.height;},
    {message:'the '+heading+' Show switch is in the '+side+' pane'}).toBe(true);
}
/* The checkout section's Show switch, measured from its pane's top: equal on both sides when the
   two scrolls line up at that section. */
async function offset(host,side){
  const box=await scroller(host,side).boundingBox(),g=await showGroup(section(host,side,'Checkout narrative')).boundingBox();
  return g.y-box.y;
}
async function aligned(host,message){
  await expect.poll(async()=>Math.abs((await offset(host,'before'))-(await offset(host,'after'))),{message}).toBeLessThan(2);
}
const events=page=>page.evaluate(()=>Object.assign({},window.cvEvents));

test('1 Sequence and Steps chosen on either side show on the other, scrolls line up, and a choice is not copied back',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  await reveal(page,host,'after','Checkout narrative');
  await expect(show(before,'Diagram')).toHaveAttribute('aria-pressed','true');await expect(show(after,'Diagram')).toHaveAttribute('aria-pressed','true');
  const start=await events(page);
  await click(show(after,'Sequence'));
  await expect(show(after,'Sequence')).toHaveAttribute('aria-pressed','true');await expect(sequence(after)).toBeVisible();
  await expect(show(before,'Sequence'),'Sequence chosen on After is chosen on Before').toHaveAttribute('aria-pressed','true');
  await expect(show(before,'Diagram')).toHaveAttribute('aria-pressed','false');
  await expect(sequence(before),'Before shows its Sequence view').toBeVisible();
  await expect(before.locator('.boardcanvas')).toBeHidden();
  await aligned(host,'after the choice both scrolls line up at the checkout section');
  await frames(page);
  expect(await events(page),'one choice fires one change on After and none on Before (no copy back)').toEqual({before:start.before,after:start.after+1});
  await click(show(before,'Steps'));
  await expect(show(before,'Steps')).toHaveAttribute('aria-pressed','true');await expect(stepsView(before)).toBeVisible();
  await expect(show(after,'Steps'),'Steps chosen on Before is chosen on After').toHaveAttribute('aria-pressed','true');
  await expect(stepsView(after),'After shows its Steps view').toBeVisible();await expect(sequence(after)).toHaveCount(0);
  await aligned(host,'after the choice both scrolls line up at the checkout section');
  await frames(page);
  expect(await events(page),'the Before choice fires once on Before and not again on After').toEqual({before:start.before+1,after:start.after+1});
  /* Later ordinary scrolling keeps the panes lined up at the section showing Steps. */
  const box=await scroller(host,'after').boundingBox();
  await page.mouse.move(box.x+3,box.y+box.height/2);await page.mouse.wheel(0,60);
  await aligned(host,'a wheel scroll while both show Steps keeps the checkout section lined up');
});

test('2 the Paths choice and Show detail text reach the other side; a path the other side lacks shows All paths there',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  await reveal(page,host,'before','Checkout narrative');
  await click(show(before,'Sequence'));await expect(sequence(before)).toBeVisible();
  await expect(sequence(after),'precondition (rule 1): After follows to Sequence').toBeVisible();
  await click(pathChoice(before,'Storage failure'));
  await expect(pathChoice(before,'Storage failure')).toHaveAttribute('aria-pressed','true');
  await expect(pathChoice(after,'Storage failure'),'the path chosen on Before is chosen on After').toHaveAttribute('aria-pressed','true');
  await expect(pathChoice(after,'All paths')).toHaveAttribute('aria-pressed','false');
  await expect(after.locator('.sequence-view .seq-diagram'),'After draws only that path').toHaveCount(1);
  await expect(after.locator('.sequence-view .seq-diagram[data-seq-path="failure"]')).toBeVisible();
  await click(pathChoice(after,'Retry'));
  await expect(pathChoice(after,'Retry')).toHaveAttribute('aria-pressed','true');
  await expect(pathChoice(before,'All paths'),'Before has no Retry path: it shows All paths').toHaveAttribute('aria-pressed','true');
  await expect(pathChoice(before,'Storage failure')).toHaveAttribute('aria-pressed','false');
  await expect(before.locator('.sequence-view .seq-diagram')).toHaveCount(2);
  await click(pathChoice(before,'Success'));
  await expect(pathChoice(after,'Success'),'a path both sides have is matched by id').toHaveAttribute('aria-pressed','true');
  await click(detailSwitch(after));
  await expect(detailSwitch(after)).toHaveAttribute('aria-pressed','true');
  await expect(detailSwitch(before),'Show detail text turned on in After is on in Before').toHaveAttribute('aria-pressed','true');
  await expect(before.locator('.sequence-view.seq-with-detail .seq-detail').first()).toBeVisible();
  await click(detailSwitch(before));
  await expect(detailSwitch(before)).toHaveAttribute('aria-pressed','false');
  await expect(detailSwitch(after),'Show detail text turned off in Before is off in After').toHaveAttribute('aria-pressed','false');
  await expect(after.locator('.sequence-view .seq-detail')).toHaveCount(0);
});

test('3 Sequence Zoom (100%, a set percentage, Fit) reaches the other side; nothing reaches the documents, address bar or storage',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  const kept=await page.evaluate(()=>({docs:window.cvDocs(),href:location.href,local:JSON.stringify(Object.entries(localStorage)),session:JSON.stringify(Object.entries(sessionStorage))}));
  await reveal(page,host,'after','Checkout narrative');
  await click(show(after,'Sequence'));await expect(sequence(after)).toBeVisible();
  await expect(sequence(before),'precondition (rule 1): Before follows to Sequence').toBeVisible();
  await expect(zoomChoice(before,'Fit')).toHaveAttribute('aria-pressed','true');
  await click(zoomChoice(after,'100%'));
  await expect(zoomValue(after)).toHaveText('100%');
  await expect(zoomValue(before),'100% chosen on After is 100% on Before').toHaveText('100%');
  await expect(zoomChoice(before,'Fit')).toHaveAttribute('aria-pressed','false');
  await click(zoomChoice(before,'Zoom out'));
  await expect(zoomValue(before)).toHaveText('90%');
  await expect(zoomValue(after),'the percentage set on Before is set on After').toHaveText('90%');
  await click(zoomChoice(after,'Fit'));
  await expect(zoomChoice(after,'Fit')).toHaveAttribute('aria-pressed','true');
  await expect(zoomChoice(before,'Fit'),'Fit chosen on After is chosen on Before').toHaveAttribute('aria-pressed','true');
  const now=await page.evaluate(()=>({docs:window.cvDocs(),href:location.href,local:JSON.stringify(Object.entries(localStorage)),session:JSON.stringify(Object.entries(sessionStorage))}));
  expect(now,'reader choices only: neither document, the address bar nor storage changes').toEqual(kept);
});

test('4 Diagram chosen again shows Diagram on both sides and the reader Zoom still links the two cameras',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  await reveal(page,host,'after','Checkout narrative');
  await click(show(after,'Steps'));await expect(stepsView(after)).toBeVisible();
  await expect(stepsView(before),'precondition (rule 1): Before follows to Steps').toBeVisible();
  await click(show(before,'Diagram'));
  for(const [sec,name] of [[before,'Before'],[after,'After']]){
    await expect(show(sec,'Diagram'),name+' shows Diagram').toHaveAttribute('aria-pressed','true');
    await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
    await expect(stepsView(sec)).toHaveCount(0);await expect(sequence(sec)).toHaveCount(0);
  }
  await aligned(host,'back on Diagram both scrolls line up at the checkout section');
  /* Camera sync as compare-view.spec.mjs V5: each pane's reader Zoom in updates the other pane. */
  const zoomOf=p=>p.locator('.reader-zoom-menu>summary').first();
  for(const [own,other,name] of [[pane(host,'before'),pane(host,'after'),'Before'],[pane(host,'after'),pane(host,'before'),'After']]){
    const old=await zoomOf(own).innerText();
    await click(own.getByRole('button',{name:'Zoom in',exact:true}).filter({visible:true}).first());
    await expect(zoomOf(own),'zooming the '+name+' pane changes its zoom').not.toHaveText(old);
    await expect.poll(()=>zoomOf(other).innerText(),{message:'zooming '+name+' updates the other pane'}).toBe(await zoomOf(own).innerText());
  }
});

test('8 a section on only one side has no counterpart: choosing Sequence there changes nothing on the other side',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const extra=section(host,'after','Extra flow');
  await choosePlace(host,'Section Extra flow');
  await expect(showGroup(extra),'precondition: the After-only section has its Show switch').toBeVisible();
  await expect(pane(host,'before').locator('.doc-sec').filter({hasText:'Extra flow'})).toHaveCount(0);
  await reveal(page,host,'after','Extra flow');
  await click(show(extra,'Sequence'));await expect(sequence(extra)).toBeVisible();
  await frames(page);
  const before=section(host,'before','Checkout narrative');
  await expect(show(before,'Diagram'),'Before keeps Diagram').toHaveAttribute('aria-pressed','true');
  await expect(pane(host,'before').locator('.sequence-view,.steps-view')).toHaveCount(0);
  /* The checkout section is on another reader page now (hidden): include hidden elements. */
  const hiddenShow=(sec,name)=>sec.getByRole('group',{name:'Show',exact:true,includeHidden:true}).getByRole('button',{name,exact:true,includeHidden:true});
  await expect(hiddenShow(section(host,'after','Checkout narrative'),'Diagram'),'After\'s other section keeps Diagram').toHaveAttribute('aria-pressed','true');
  /* Still linked afterwards: the paired section follows. */
  await choosePlace(host,'Step persist');
  await reveal(page,host,'after','Checkout narrative');
  await click(show(section(host,'after','Checkout narrative'),'Steps'));
  await expect(stepsView(before),'the paired checkout section still follows').toBeVisible();
});

/* ---------- Added ruling: choosing a change goes to it in Sequence and Steps (tests 5-7) ---------- */
const railItem=(host,text)=>host.locator('.compare-rail button.compare-rail-item').filter({hasText:text});
async function choosePlace(host,text){
  const item=railItem(host,text);await expect(item,'precondition: the change list has '+text).toHaveCount(1);
  await item.click();await expect(item).toHaveAttribute('aria-current','true');
}
/* Entirely inside its pane's scroll box, and inside every sideways-scrolling box around it. */
async function inPane(host,side,node){
  return node.evaluate((n,box)=>{
    const r=n.getBoundingClientRect();if(!r.width && !r.height)return false;
    for(let a=n.parentElement;a;a=a.parentElement){
      const s=getComputedStyle(a);if(!/(auto|scroll|hidden)/.test(s.overflowX+s.overflowY))continue;
      const b=a.getBoundingClientRect();if(r.left<b.left-1 || r.right>b.right+1 || r.top<b.top-1 || r.bottom>b.bottom+1)return false;
      if(a===box)return true;
    }
    return false;
  },await scroller(host,side).elementHandle());
}
async function shownAndMarked(host,side,node,what){
  await expect(node,what+' on '+side).toHaveCount(1);
  await expect(node,what+' on '+side+' carries the change mark').toHaveAttribute('data-agent-change','modified');
  await expect.poll(()=>inPane(host,side,node),{message:what+' is scrolled into the '+side+' pane'}).toBe(true);
}
/* Away from the checkout: the Overview change scrolls both panes to the top. */
async function leaveCheckout(host){await choosePlace(host,'Section Overview');}

test('5 a step change chosen with both sides on Sequence scrolls each side to that step\'s row and marks it',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  /* Each side's own Show button, so this test does not depend on mirroring (rule 1). */
  await reveal(page,host,'after','Checkout narrative');
  await click(show(after,'Sequence'));await expect(sequence(after)).toBeVisible();
  await reveal(page,host,'before','Checkout narrative');
  await click(show(before,'Sequence'));await expect(sequence(before)).toBeVisible();
  await leaveCheckout(host);
  await choosePlace(host,'Step persist');
  /* persist is source step 1 on both sides; its row in the Success diagram (the first path). */
  for(const [sec,side] of [[before,'before'],[after,'after']])
    await shownAndMarked(host,side,sec.locator('.sequence-view .seq-diagram[data-seq-path="success"] g.seq-entry[data-seq-step="1"]'),'the persist row');
});

test('6 a node change chosen with both sides on Steps scrolls each side to the first step involving the node and marks it',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Checkout narrative'),after=section(host,'after','Checkout narrative');
  /* Each side's own Show button, so this test does not depend on mirroring (rule 1). */
  await reveal(page,host,'before','Checkout narrative');
  await click(show(before,'Steps'));await expect(stepsView(before)).toBeVisible();
  await reveal(page,host,'after','Checkout narrative');
  await click(show(after,'Steps'));await expect(stepsView(after)).toBeVisible();
  await leaveCheckout(host);
  await choosePlace(host,'Node Checkout web client');
  /* The client's first step is "request" (source step 0), first in the Success group. */
  for(const [sec,side] of [[before,'before'],[after,'after']]){
    const first=sec.locator('.steps-view li.steps-step[data-agent-change]').first();
    await shownAndMarked(host,side,first,'the first step involving the client');
    await expect(first).toHaveAttribute('data-seq-step','0');
    await expect(first).toContainText('Submit checkout');
  }
});

test('7 a connection change with After on Sequence and Before on Diagram: After shows the arrow, Before frames the edge as today',async({page,server})=>{
  const host=await mountPage(page,server);await ready(host);
  const before=section(host,'before','Handoff'),after=section(host,'after','Handoff');
  await choosePlace(host,'Step h1');
  await expect(before.locator('.boardcanvas svg').first(),'precondition: Before draws the Handoff diagram').toBeVisible();
  await expect(showGroup(before),'precondition: Before\'s Handoff has no steps, so no Show switch').toHaveCount(0);
  await reveal(page,host,'after','Handoff');
  await click(show(after,'Sequence'));await expect(sequence(after)).toBeVisible();
  await expect(before.locator('.boardcanvas svg').first(),'Before keeps its diagram').toBeVisible();
  await leaveCheckout(host);
  await choosePlace(host,'Connection packer → shipper');
  await shownAndMarked(host,'after',after.locator('.sequence-view g.seq-entry[data-seq-key="packer->shipper"]'),'the packer -> shipper arrow');
  /* As compare-view-standalone.spec.mjs V7b: a marked copy of edge 0 lies inside the Before pane. */
  await expect(before.locator('[data-dv-edge="0"][data-agent-change="modified"]').first(),'Before marks the edge in its diagram').toBeAttached();
  const box=await scroller(host,'before').boundingBox();
  await expect.poll(()=>before.locator('[data-dv-edge="0"][data-agent-change="modified"]').evaluateAll((nodes,b)=>nodes.some(n=>{
    const r=n.getBoundingClientRect();return r.width+r.height>0 && r.left>=b.x && r.right<=b.x+b.width && r.top>=b.y && r.bottom<=b.y+b.height;}),box),
    {message:'Before frames the edge as today'}).toBe(true);
});
