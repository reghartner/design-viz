/* #1477 Sequence and Steps views of a section's steps (rulings in the issue body, Chuck
   2026-12-04). A per-section "Show: Diagram | Sequence | Steps" switch replaces the whole
   section view with a static sequence diagram or a numbered steps list, drawn from the spec as
   it is: no spec change, nothing saved. Desktop only. Fixtures: fixtures/sequence-view.mjs.

   Page contract these tests hold the views to:
   - Switch: role=group "Show" with buttons Diagram / Sequence / Steps (aria-pressed), only for a
     diagram with steps. Standard: inside the section card, after the section text, before the
     diagram's toolbar (.diagram-views) and board. Explore: in .section-show-float at the
     top-left of .explore-stage while Diagram is on; at the top of .explore-alt otherwise.
   - In Explore with Sequence or Steps on, .explore-alt holds, from the top: the switch, the
     section heading (.section-alt-heading), the section notes (.section-alt-notes), then the view.
   - Sequence or Steps on: .section-alt (Standard) or .explore-alt (Explore) holds the
     "Paths" group (role=group, buttons "All paths" and each path label, only with more than one
     path) and .sequence-view or .steps-view. Board, legend, step bar, caption and panels are
     hidden; in Explore also the canvas, floating windows, player and Zoom/Fit tools.
   - Sequence (#1480): one .seq-diagram[data-seq-path=<path id>] per shown path, each with its
     own SVG and its own [data-seq-node=<id>] column header per node that path uses, holding the
     diagram's .nrefs-trigger when the node has links; [data-seq-group=<path id>] group title per
     shown path when more than one is shown. A "Zoom" group (Zoom out, Fit, 100%, Zoom in and the
     percentage in .seq-zoom-value) above the diagrams sets one scale for all of them; Fit (the
     default) is the section width over the widest shown diagram, kept between 50% and 100%. A
     diagram wider than the section scrolls sideways inside its .seq-scroll box; the page never
     does; .seq-entry[data-seq-path][data-seq-number][data-seq-type][data-seq-key] per entry,
     type message|blocked|note|empty. A message has .seq-arrow and .seq-label; a failure has the
     diagram's g.comm-failure.comm-dropped / .comm-blocked.
   - Steps: .steps-group[data-seq-path] per path, li.steps-step[data-seq-number] per step with
     .steps-connection lines (node names with links are .nrefs-trigger[data-dv-node-id]),
     .steps-tag (.steps-tag-protocol coloured like the legend), .steps-time, .steps-text
     (proseMarkup), .steps-code (a, or plain text without a URL), .steps-source; and a
     "Copy as text" button.

   Contract matrix:
   | rule                                                                  | test |
   |-----------------------------------------------------------------------|------|
   | switch placement (Standard), only with steps, hides the whole view     | 1    |
   | Diagram restores the paused step; nothing in address bar or storage    | 1    |
   | columns in first-use order incl. imported; groups per path; numbering  | 2    |
   | blocked marker, label fallback "From title → To title"                 | 2    |
   | edge colouring and dashes equal the legend, both skins, imported=local | 3    |
   | path filter: All paths stacked, pick one, shared by Sequence and Steps  | 4    |
   | a path choice is not written to the address bar or storage             | 4    |
   | sequence column header opens the diagram's node-links menu             | 5    |
   | Steps node name opens the same menu                                    | 6    |
   | Steps content: tags, protocol colour, time, prose, code, source, notes | 7    |
   | Sequence: dropped, note and empty rows                                 | 7    |
   | Copy as text copies the Markdown                                       | 8    |
   | Explore: floating switch, page replaces canvas, notes box, restore     | 9    |
   | Explore: the reader's Zoom and Fit (top bar) hidden, back on Diagram   | 9    |
   | Workbench preview: spec unchanged, choice survives a rerender          | 10   |
   | claude.ai artifact read-only page                                      | 11   |
   | artifact History: an older version's steps; banner above the switch    | 12   |
   | changing the version keeps Sequence/Steps and redraws; back to Latest  | 13   |
   | artifact compare view: each pane has its own switch and version; a     | 14   |
   |   choice in one pane is mirrored in the other (#1493, Chuck 2026-12-07)|      |
   | Copy as text in an older version copies that version's Markdown        | 15   |
   | the views ignore named views: every path and step is listed            | 16   |
   | #1480 each path's diagram has only the nodes that path uses            | 17   |
   | #1480 Fit: 50% floor (scrolls in its box), between, 100% cap; no page  | 18   |
   |   scroll; Fit follows a window resize                                  |      |
   | #1480 Zoom out / Zoom in / 100% / Fit; zoom kept across Steps and back | 19   |
   | #1480 Explore: same Zoom group, fits the stage, page never scrolls     | 20   |

   Artifact History fixtures (12–15): version 1 is checkout without the local return step
   "confirm"; version 2, also flowspec.json and Latest, has it. So the Success path has 2 steps
   in version 1 and 3 in Latest. */
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect,paste,closeTools} from '../helpers/test.mjs';
import {artifactHost,probe} from '../helpers/artifact-frame.mjs';
import {repo} from '../helpers/prepare.mjs';
import {C,checkout,checkoutBrief,doorbell,delivery,deliveryExplore,wide,WIDE_PATHS,CHECKOUT_MARKDOWN,CHECKOUT_V1_MARKDOWN,PRESS_REF,CLIENT_CATALOG} from '../fixtures/sequence-view.mjs';

const {openArtifact}=artifactHost(test);

async function open(page,server,raw,name){
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(raw));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await page.goto(server.origin+'/'+name+'.html');
  return page.locator('#docview');
}
const showGroup=sec=>sec.getByRole('group',{name:'Show',exact:true});
const show=(sec,name)=>showGroup(sec).getByRole('button',{name,exact:true});
const pathChoice=(sec,name)=>sec.getByRole('group',{name:'Paths',exact:true}).getByRole('button',{name,exact:true});
/* Every click on new UI first asserts the control is visible, so a RED failure is an expect()
   assertion on the contract ("element(s) not found"), not a click timeout. */
async function choose(sec,name){const button=show(sec,name);await expect(button).toBeVisible();await button.click();}
async function choosePath(sec,name){const button=pathChoice(sec,name);await expect(button).toBeVisible();await button.click();}
const sequence=sec=>sec.locator('.sequence-view');
// #1480 one path's sequence diagram (its own SVG and column headers).
const seqDiagram=pathId=>'.sequence-view .seq-diagram[data-seq-path="'+pathId+'"]';
const stepsView=sec=>sec.locator('.steps-view');
// Ids of the elements matching selector, ordered left to right (x) or top to bottom (y).
const ordered=(scope,selector,attr,axis)=>scope.locator(selector).evaluateAll((nodes,[attr,axis])=>nodes
  .map(n=>({v:n.getAttribute(attr),p:n.getBoundingClientRect()[axis]})).sort((a,b)=>a.p-b.p).map(n=>n.v),[attr,axis]);
const entries=(sec,pathId)=>sec.locator('.sequence-view .seq-entry'+(pathId?'[data-seq-path="'+pathId+'"]':'')).evaluateAll(nodes=>nodes
  .map(n=>({y:n.getBoundingClientRect().y,v:[n.getAttribute('data-seq-path'),Number(n.getAttribute('data-seq-number')),n.getAttribute('data-seq-type'),n.getAttribute('data-seq-key')]}))
  .sort((a,b)=>a.y-b.y).map(n=>n.v));
const storage=page=>page.evaluate(()=>({href:location.href,local:JSON.stringify(Object.entries(localStorage)),session:JSON.stringify(Object.entries(sessionStorage))}));
const linksOf=dialog=>dialog.locator('a').evaluateAll(as=>as.map(a=>[a.textContent,a.href]));
const caption=sec=>sec.locator('.step-text').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>n.textContent).join(' | '));
// The reader moves the edge legend into its top bar (Legend), outside the section: read it from the page root.
const legendLine=(root,label)=>root.locator('.lg .li').filter({hasText:label}).locator('line').first();
/* Guard: the existing section and its diagram are on the page before any new UI is touched, so a
   RED failure is on the Sequence/Steps UI and not on a fixture or selector of the existing page. */
async function diagramShown(sec){await expect(sec).toBeVisible();await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();}
const strokeOf=locator=>locator.evaluate(n=>{const s=getComputedStyle(n);return {stroke:s.stroke,dash:s.strokeDasharray};});

test('1 Standard: the switch sits under the section text, only with steps, and Sequence/Steps replace the whole view until Diagram restores the paused step',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,delivery(),'sequence-standard'),sec=root.locator('#section-delivery');
  await diagramShown(sec);
  await expect(showGroup(sec)).toBeVisible();
  await expect(show(sec,'Diagram')).toHaveAttribute('aria-pressed','true');
  await expect(showGroup(root.locator('#section-static'))).toHaveCount(0);
  // Placement: inside the section card, after the section text, before the diagram toolbar and board.
  expect(await showGroup(sec).evaluate(group=>{
    const box=group.closest('.doc-sec'),prose=box.querySelector('.sec-prose,.sec-teaser'),toolbar=box.querySelector('.diagram-views'),board=box.querySelector('.board');
    const after=(a,b)=>!!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING);
    return {inSection:box.id,afterText:!!prose && after(group,prose),beforeToolbar:!!toolbar && after(toolbar,group),beforeBoard:after(board,group)};
  })).toEqual({inSection:'section-delivery',afterText:true,beforeToolbar:true,beforeBoard:true});
  // Pause on step 2 of 3, then switch away.
  await sec.getByRole('button',{name:'Next step',exact:true}).click();
  await expect.poll(()=>caption(sec)).toContain('Deliver the clip');
  const before=await storage(page);
  for(const view of ['Sequence','Steps']){
    await choose(sec,view);await expect(show(sec,view)).toHaveAttribute('aria-pressed','true');
    await expect(show(sec,'Diagram')).toHaveAttribute('aria-pressed','false');
    await expect(view==='Sequence'?sequence(sec):stepsView(sec)).toBeVisible();
    for(const hidden of ['.boardcanvas','.lg','.termbar','.step-text','[data-dv-panel="0"]','.diagram-views'])await expect(sec.locator(hidden).first(),view+' hides '+hidden).toBeHidden();
    await expect(sec.locator('.section-alt')).toBeVisible();
  }
  // Section notes stay at the top in Standard.
  await expect(sec.locator('.sec-prose,.sec-teaser').first()).toBeVisible();
  await choose(sec,'Diagram');
  await expect(sec.locator('.boardcanvas')).toBeVisible();await expect(sec.locator('.termbar')).toBeVisible();await expect(sec.locator('[data-dv-panel="0"]').first()).toBeVisible();
  await expect(sec.locator('.section-alt')).toBeHidden();
  await expect.poll(()=>caption(sec)).toContain('Deliver the clip');
  expect(await storage(page)).toEqual(before);
});

test('2 Sequence: columns in first-use order with imported nodes, one titled group per path, numbered entries, blocked marker and title fallback labels',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkout('aurora'),'sequence-checkout'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  await expect(pathChoice(sec,'All paths')).toHaveAttribute('aria-pressed','true');
  // #1480 each path's diagram has its own column headers.
  for(const pathId of ['success','failure']){
    expect(await ordered(sec,seqDiagram(pathId)+' [data-seq-node]','data-seq-node','x')).toEqual(['client','platform::api','platform::store']);
    for(const [id,title] of [['client','Checkout client'],['platform::api','API'],['platform::store','Store']])
      await expect(sec.locator(seqDiagram(pathId)+' [data-seq-node="'+id+'"]')).toContainText(title);
  }
  expect(await ordered(sec,'.sequence-view [data-seq-group]','data-seq-group','y')).toEqual(['success','failure']);
  await expect(sec.locator('.sequence-view [data-seq-group="success"]')).toContainText('Success');
  await expect(sec.locator('.sequence-view [data-seq-group="failure"]')).toContainText('Storage failure');
  expect(await entries(sec)).toEqual([
    ['success',1,'message','client->platform::api'],['success',2,'message','platform::api->platform::store'],['success',3,'message','platform::api->client'],
    ['failure',1,'message','client->platform::api'],['failure',2,'blocked','platform::api->platform::store']]);
  const blocked=sec.locator('.sequence-view .seq-entry[data-seq-path="failure"][data-seq-type="blocked"]');
  await expect(blocked.locator('.comm-failure.comm-blocked')).toHaveCount(1);await expect(blocked.locator('.seq-arrow')).toHaveCount(0);
  const label=key=>sec.locator('.sequence-view .seq-entry[data-seq-path="success"][data-seq-key="'+key+'"] .seq-label');
  await expect(label('client->platform::api')).toHaveText('Checkout client → API');
  await expect(label('platform::api->platform::store')).toHaveText('Persist');
  await expect(label('platform::api->client')).toHaveText('Order id');
});

for(const skin of ['aurora','daylight'])test('3 Sequence arrows use the legend colouring and dashes in '+skin+'; the imported arrow matches the local one',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkout(skin),'sequence-colour-'+skin),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  await expect(legendLine(root,'HTTPS')).toBeAttached();await expect(legendLine(root,'response')).toBeAttached();
  const https=await strokeOf(legendLine(root,'HTTPS')),response=await strokeOf(legendLine(root,'response'));
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  const arrow=key=>sec.locator('.sequence-view .seq-entry[data-seq-path="success"][data-seq-key="'+key+'"] .seq-arrow');
  const local=await strokeOf(arrow('client->platform::api')),imported=await strokeOf(arrow('platform::api->platform::store')),ret=await strokeOf(arrow('platform::api->client'));
  expect(local).toEqual(https);
  expect(imported).toEqual(local);
  expect(ret.dash).toBe(response.dash);expect(ret.stroke).toBe(https.stroke);
  expect(ret.dash).not.toBe(local.dash);
});

test('4 the path filter shows all paths stacked by default, then only the picked path, in Sequence and in Steps',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkout('aurora'),'sequence-paths'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  expect(await ordered(sec,'.steps-view .steps-group','data-seq-path','y')).toEqual(['success','failure']);
  // The shared step "request" is listed in each path.
  for(const id of ['success','failure'])await expect(sec.locator('.steps-group[data-seq-path="'+id+'"] li.steps-step[data-seq-number="1"]')).toContainText('Submit checkout');
  const beforePick=await storage(page);
  await choosePath(sec,'Storage failure');
  await expect(pathChoice(sec,'Storage failure')).toHaveAttribute('aria-pressed','true');await expect(pathChoice(sec,'All paths')).toHaveAttribute('aria-pressed','false');
  expect(await ordered(sec,'.steps-view .steps-group','data-seq-path','y')).toEqual(['failure']);
  await choosePath(sec,'All paths');expect(await ordered(sec,'.steps-view .steps-group','data-seq-path','y')).toEqual(['success','failure']);
  // A path choice is not written to the address bar or storage either.
  expect(await storage(page)).toEqual(beforePick);
  await choosePath(sec,'Storage failure');
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  await expect(pathChoice(sec,'Storage failure')).toHaveAttribute('aria-pressed','true');
  expect((await entries(sec)).map(e=>e[0])).toEqual(['failure','failure']);
  await choosePath(sec,'All paths');
  expect(await ordered(sec,'.sequence-view [data-seq-group]','data-seq-group','y')).toEqual(['success','failure']);
});

test('5 a sequence column header opens the diagram\'s node-links menu with the same Backstage and Code links, for a local and an imported node',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkout('aurora'),'sequence-links'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  const expected={};
  for(const [id,title] of [['client','Checkout client'],['platform::api','API']]){
    await sec.locator('.boardcanvas [data-dv-node="'+id+'"] .nrefs-trigger').click();
    const dialog=page.getByRole('dialog',{name:'Links for '+title,exact:true});await expect(dialog).toBeVisible();
    expected[id]=await linksOf(dialog);await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
  }
  expect(expected.client).toContainEqual(['Backstage · checkout-client ↗',CLIENT_CATALOG]);
  expect(expected.client.some(([text])=>text.startsWith('Code · Submit handler'))).toBe(true);
  expect(expected['platform::api'].some(([text])=>text.startsWith('Code · API entry'))).toBe(true);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  for(const [id,title] of [['client','Checkout client'],['platform::api','API']]){
    const trigger=sec.locator(seqDiagram('success')+' [data-seq-node="'+id+'"] .nrefs-trigger');
    await expect(trigger).toBeVisible();await trigger.click();await expect(trigger).toHaveAttribute('aria-expanded','true');
    const dialog=page.getByRole('dialog',{name:'Links for '+title,exact:true});await expect(dialog).toBeVisible();
    expect(await linksOf(dialog)).toEqual(expected[id]);
    await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(trigger).toBeFocused();
  }
  await expect(sec.locator('.sequence-view [data-seq-node="platform::store"] .nrefs-trigger')).toHaveCount(0);
});

test('6 a node name in the Steps view opens the same node-links menu',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkout('aurora'),'sequence-steps-links'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  await sec.locator('.boardcanvas [data-dv-node="client"] .nrefs-trigger').click();
  const dialog=page.getByRole('dialog',{name:'Links for Checkout client',exact:true});await expect(dialog).toBeVisible();
  const expected=await linksOf(dialog);await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  const name=sec.locator('.steps-group[data-seq-path="success"] li.steps-step[data-seq-number="1"] .steps-connection .nrefs-trigger[data-dv-node-id="client"]');
  await expect(name).toHaveText('Checkout client');
  await name.click();await expect(dialog).toBeVisible();
  expect(await linksOf(dialog)).toEqual(expected);
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();
});

test('7 Steps lists connections with tags, story time, prose, code refs and the source link; Sequence draws dropped, note and empty rows',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const raw=doorbell(),root=await open(page,server,raw,'sequence-doorbell'),sec=root.locator('#section-chime');
  await diagramShown(sec);
  await expect(legendLine(root,'MQTT')).toBeAttached();
  const mqtt=await legendLine(root,'MQTT').evaluate(n=>getComputedStyle(n).stroke);
  const d=C.normalize(raw).sections[0].diagram,story=C.storyTimeSequence(C.diagramForPath(d,'happy'));
  const at=i=>C.storyTimeLabel(story.times[i],story.config);
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  await expect(sec.getByRole('group',{name:'Paths',exact:true})).toHaveCount(0);
  const step=n=>sec.locator('li.steps-step[data-seq-number="'+n+'"]');
  await expect(sec.locator('li.steps-step')).toHaveCount(4);
  await expect(step(1).locator('.steps-connection')).toHaveText('Note on Hallway chime');
  await expect(step(1).locator('.steps-time')).toHaveText(at(0));
  await expect(step(1).locator('.steps-text')).toHaveText('The hallway chime is ready for a visitor.');
  // Step 2: connection with its protocol tag in the protocol colour, time, prose, code and source.
  await expect(step(2).locator('.steps-connection')).toContainText('Front door → Hallway chime: Ring');
  const tag=step(2).locator('.steps-tag-protocol');await expect(tag).toHaveText('MQTT');
  expect(await tag.evaluate(n=>getComputedStyle(n).color)).toBe(mqtt);
  await expect(step(2).locator('.steps-time')).toHaveText('+1s · '+at(1));
  await expect(step(2).locator('.steps-text li')).toHaveCount(2);
  await expect(step(2).locator('.steps-text li').first()).toHaveText('The button debounces the press for 50 ms.');
  await expect(step(2).locator('.steps-text pre.prose-code')).toContainText('debounce(50);');
  const code=step(2).locator('.steps-code a');
  await expect(code).toHaveAttribute('href',C.FlowCanon.codeUrl(PRESS_REF));
  await expect(code).toContainText('Code · doorbell.press · src/button.c L40–58');
  await expect(step(2).locator('.steps-code')).toContainText('Press is debounced before the chime is told');
  const source=step(2).locator('.steps-source a');
  await expect(source).toHaveText('source ↗');await expect(source).toHaveAttribute('href','https://example.com/hld/doorbell#press');
  // Step 3: dropped tag; a non-https link is plain text, never an anchor.
  await expect(step(3).locator('.steps-connection')).toContainText('Hallway chime → Phone app');
  await expect(step(3).locator('.steps-tag')).toHaveText(['SQS','dropped: sent, never arrived']);
  await expect(step(3).locator('.steps-source')).toContainText('ftp://example.com/hld/notify');
  await expect(step(3).locator('.steps-source a')).toHaveCount(0);
  await expect(step(4).locator('.steps-connection')).toHaveText('No connection or node');
  await expect(step(4).locator('.steps-text')).toHaveText('Nothing happens.');
  // Sequence: the same steps as a note, an arrow, a dropped arrow and a full-width row.
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  expect((await entries(sec)).map(e=>[e[1],e[2],e[3]])).toEqual([[1,'note',null],[2,'message','button->chime'],[3,'message','chime->app'],[4,'empty',null]]);
  const dropped=sec.locator('.sequence-view .seq-entry[data-seq-key="chime->app"]');
  await expect(dropped.locator('.comm-failure.comm-dropped')).toHaveCount(1);
  await expect(dropped.locator('.seq-label')).toHaveText('Hallway chime → Phone app');
  await expect(sec.locator('.sequence-view .seq-entry[data-seq-type="empty"]')).toContainText('No connection or node');
  await expect(sec.locator('.sequence-view .seq-entry[data-seq-type="note"]')).toContainText('Hallway chime');
});

test('8 Copy as text puts the steps on the clipboard as Markdown',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:server.origin});
  const root=await open(page,server,checkout('aurora'),'sequence-copy'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  await page.evaluate(()=>navigator.clipboard.writeText(''));
  const copy=sec.getByRole('button',{name:'Copy as text',exact:true});await expect(copy).toBeVisible();await copy.click();
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(CHECKOUT_MARKDOWN);
});

test('9 Explore: the switch floats at the top-left of the canvas; Sequence and Steps replace the canvas with a page that has the section notes; Diagram restores the camera and windows',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  // deliveryExplore() opens on a page view that shows the section in its Explore layout.
  const root=await open(page,server,deliveryExplore(),'sequence-explore'),sec=root.locator('#section-delivery');
  await expect(sec.locator('.explore-stage')).toBeVisible();await expect(sec.locator('.explore-canvas .boardcanvas svg').first()).toBeVisible();
  const stage=sec.locator('.explore-stage');await expect(stage).toBeVisible();
  const float=stage.locator('.section-show-float');await expect(float).toBeVisible();
  await expect(showGroup(float)).toBeVisible();
  const [s,f]=[await stage.boundingBox(),await float.boundingBox()];
  expect(f.x-s.x).toBeGreaterThanOrEqual(0);expect(f.x-s.x).toBeLessThanOrEqual(48);
  expect(f.y-s.y).toBeGreaterThanOrEqual(0);expect(f.y-s.y).toBeLessThanOrEqual(48);
  await expect(page.locator('.reader-top').getByRole('group',{name:'Show',exact:true})).toHaveCount(0);
  const windows=['[data-explore-content="prose"]','[data-explore-panel="queue"]'];
  const camera=()=>sec.evaluate((box,windows)=>{
    const board=box.querySelector('.explore-board'),rect=el=>{const r=el.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];};
    return {scroll:[board.scrollLeft,board.scrollTop],zoom:board.style.getPropertyValue('--board-zoom-width'),windows:windows.map(w=>rect(box.querySelector(w)))};
  },windows);
  for(const w of windows)await expect(sec.locator(w)).toBeVisible();
  // The reader's Zoom and Fit live in its top bar: explore.css:536 hides the section's .explore-tools there.
  const zoomFit=[root.locator('.reader-zoom-controls'),root.locator('.reader-toolbar>.reader-button[aria-label="Fit"]')];
  for(const control of zoomFit)await expect(control,'Zoom and Fit are shown in Explore Diagram').toBeVisible();
  const before=await camera();
  for(const view of ['Sequence','Steps']){
    await choose(sec,view);
    const alt=sec.locator('.explore-alt');await expect(alt).toBeVisible();
    for(const hidden of ['.explore-canvas','.explore-player',...windows])await expect(sec.locator(hidden).first(),view+' hides '+hidden).toBeHidden();
    for(const control of zoomFit)await expect(control,view+' hides Zoom and Fit').toBeHidden();
    await expect(showGroup(alt)).toBeVisible();await expect(float).toBeHidden();
    await expect(alt.locator('.section-alt-notes')).toContainText('The visitor gets a recording even when the upload must wait.');
    // Order from the top: switch, heading, notes box, the view.
    await expect(alt.locator('.section-alt-heading')).toHaveText('Delivery explained');
    const tops=await alt.evaluate(a=>['[role="group"][aria-label="Show"]','.section-alt-heading','.section-alt-notes',a.querySelector('.sequence-view')?'.sequence-view':'.steps-view'].map(s=>a.querySelector(s).getBoundingClientRect().top));
    expect(new Set(tops).size,'switch, heading, notes and view are on separate rows').toBe(4);
    expect(tops).toEqual([...tops].sort((x,y)=>x-y));
    await expect(alt.locator(view==='Sequence'?'.sequence-view':'.steps-view')).toBeVisible();
  }
  await choose(sec,'Diagram');
  await expect(sec.locator('.explore-canvas')).toBeVisible();await expect(sec.locator('.explore-player')).toBeVisible();
  for(const control of zoomFit)await expect(control).toBeVisible();
  await expect(float).toBeVisible();await expect(sec.locator('.explore-alt')).toBeHidden();
  expect(await camera()).toEqual(before);
});

test('10 Workbench preview: switching views leaves the spec byte-identical, and the Show and path choices survive a preview rerender',async({page,server})=>{
  await page.setViewportSize({width:1800,height:1000});await page.goto(server.origin+'/workbench.html');
  const raw=checkout('aurora');await paste(page,JSON.stringify(raw));await closeTools(page);
  const sec=page.locator('#docview #section-checkout'),before=await page.locator('#src').inputValue();
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  await choose(sec,'Steps');await choosePath(sec,'Storage failure');
  await choose(sec,'Sequence');await choose(sec,'Diagram');
  await expect(sec.locator('.boardcanvas')).toBeVisible();
  await expect(page.locator('#src')).toHaveValue(before);
  await choose(sec,'Sequence');await choosePath(sec,'Storage failure');
  expect((await entries(sec)).map(e=>e[0])).toEqual(['failure','failure']);
  await page.locator('#editor-tab-json').click();raw.page.title='Checkout renamed';await page.locator('#src').fill(JSON.stringify(raw));await page.locator('#go').click();
  await expect(page.locator('#docview')).toContainText('Checkout renamed');
  await expect(show(sec,'Sequence')).toHaveAttribute('aria-pressed','true');await expect(sequence(sec)).toBeVisible();
  await expect(pathChoice(sec,'Storage failure')).toHaveAttribute('aria-pressed','true');
  expect((await entries(sec)).map(e=>e[0])).toEqual(['failure','failure']);
});

test('11 the claude.ai artifact read-only page offers Sequence and Steps without publishing anything',async({page,server,audit})=>{
  await page.setViewportSize({width:1600,height:1000});
  await page.context().route(server.origin+'/artifact/flowspec.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(checkout('aurora'))}));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const sec=editor.locator('#artifact-reader-view #section-checkout');
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  expect(await ordered(sec,seqDiagram('success')+' [data-seq-node]','data-seq-node','x')).toEqual(['client','platform::api','platform::store']);
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  await expect(sec.locator('.steps-group[data-seq-path="success"] li.steps-step[data-seq-number="2"] .steps-connection')).toContainText('API → Store: Persist');
  await choose(sec,'Diagram');await expect(sec.locator('.boardcanvas')).toBeVisible();
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

/* ---- claude.ai artifact History, version picker and compare view (12–15) ---- */

const AT=n=>'2026-12-0'+n+'T09:00:00.000Z';
function stored(){
  const copies={1:JSON.stringify(checkout('aurora',{confirm:false}),null,2),2:JSON.stringify(checkout('aurora'),null,2)};
  return {copies,versions:[
    {n:1,at:AT(1),by:null,note:'First publish',changes:null,bytes:Buffer.byteLength(copies[1])},
    {n:2,at:AT(2),by:null,note:'Add the confirmation',changes:{added:2,removed:0,modified:1},bytes:Buffer.byteLength(copies[2])}]};
}
// As artifact-version-view.spec.mjs: history.json, versions/<n>.spec.json, and flowspec.json = newest copy.
async function serveVersions(page,server,state){
  const base=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions:state.versions}))));
  await page.context().route(base+'flowspec.json',route=>route.fulfill(json(state.copies[state.versions.at(-1).n])));
  await page.context().route(base+'versions/*.spec.json',route=>{
    const n=Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1]);
    return state.copies[n]?route.fulfill(json(state.copies[n])):route.fulfill({status:404,body:'missing'});
  });
}
function reader(editor){
  const bar=editor.locator('#artifact-reader');
  return {view:editor.locator('#artifact-reader-view'),picker:bar.getByRole('combobox',{name:'Version',exact:true}),banner:editor.locator('#artifact-version-banner')};
}
const successSteps=sec=>sec.locator('.steps-group[data-seq-path="success"] li.steps-step');
const successKeys=async sec=>(await entries(sec,'success')).map(e=>e[3]);

test('12 artifact History: an older version shows its own steps in Sequence and Steps, under the not-latest banner',async({page,server,audit})=>{
  await page.setViewportSize({width:1600,height:1000});
  const state=stored();await serveVersions(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const {view,picker,banner}=reader(editor),sec=view.locator('#section-checkout');
  await diagramShown(sec);
  await expect(picker).toHaveValue('latest');
  await picker.selectOption('1');await expect(banner).toBeVisible();await expect(banner).toContainText('This is not the latest version.');
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  expect(await successKeys(sec)).toEqual(['client->platform::api','platform::api->platform::store']);
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  await expect(successSteps(sec)).toHaveCount(2);await expect(stepsView(sec)).not.toContainText('Confirm the order');
  // The banner stays visible and above the switch.
  await expect(banner).toBeVisible();await expect(banner).toBeInViewport();
  const [b,g]=[await banner.boundingBox(),await showGroup(sec).boundingBox()];
  expect(b.y+b.height).toBeLessThanOrEqual(g.y+1);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('13 changing the version with Sequence or Steps on keeps that view and redraws it from the version shown, also back to Latest',async({page,server,audit})=>{
  await page.setViewportSize({width:1600,height:1000});
  const state=stored();await serveVersions(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const {view,picker,banner}=reader(editor),sec=view.locator('#section-checkout');
  await diagramShown(sec);
  await choose(sec,'Sequence');
  expect(await successKeys(sec)).toEqual(['client->platform::api','platform::api->platform::store','platform::api->client']);
  await picker.selectOption('1');await expect(banner).toBeVisible();
  await expect(show(sec,'Sequence')).toHaveAttribute('aria-pressed','true');await expect(sequence(sec)).toBeVisible();
  await expect.poll(()=>successKeys(sec)).toEqual(['client->platform::api','platform::api->platform::store']);
  await choose(sec,'Steps');await expect(successSteps(sec)).toHaveCount(2);
  await picker.selectOption('latest');await expect(banner).toBeHidden();
  await expect(show(sec,'Steps')).toHaveAttribute('aria-pressed','true');await expect(stepsView(sec)).toBeVisible();
  await expect(successSteps(sec)).toHaveCount(3);await expect(stepsView(sec)).toContainText('Confirm the order');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('14 artifact compare view: each pane has its own switch and shows its own version; a choice in one pane is mirrored in the other',async({page,server,audit})=>{
  await page.setViewportSize({width:1800,height:1100});
  const state=stored();await serveVersions(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history');await expect(panel).toBeVisible();
  await panel.getByLabel('From',{exact:true}).selectOption('1');await panel.getByLabel('To',{exact:true}).selectOption('2');
  await panel.getByRole('button',{name:'Compare',exact:true}).click();
  await panel.locator('#artifact-compare').getByRole('button',{name:'Full diagram',exact:true}).click();
  const pane=side=>panel.locator('#artifact-compare .compare-pane[data-side="'+side+'"] .doc-sec').filter({hasText:'Checkout narrative'}).first();
  const before=pane('before'),after=pane('after');
  for(const p of [before,after])await diagramShown(p);
  await expect(showGroup(before)).toBeVisible();await expect(showGroup(after)).toBeVisible();
  await choose(before,'Sequence');await expect(sequence(before)).toBeVisible();
  expect(await successKeys(before)).toEqual(['client->platform::api','platform::api->platform::store']);
  /* #1493 (Chuck 2026-12-07) replaces "switching one pane leaves the other": the paired section
     on the other side shows the same choice, each from its own version. */
  await expect(show(after,'Sequence')).toHaveAttribute('aria-pressed','true');await expect(sequence(after)).toBeVisible();
  expect(await successKeys(after)).toEqual(['client->platform::api','platform::api->platform::store','platform::api->client']);
  await choose(after,'Steps');await expect(stepsView(after)).toBeVisible();
  await expect(successSteps(after)).toHaveCount(3);
  await expect(show(before,'Steps')).toHaveAttribute('aria-pressed','true');await expect(stepsView(before)).toBeVisible();
  await expect(successSteps(before)).toHaveCount(2);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('15 Copy as text in an older version copies that version\'s Markdown',async({page,server,audit})=>{
  await page.setViewportSize({width:1600,height:1000});
  // The sandboxed artifact frame gets no clipboard permission here: record what the page
  // hands to navigator.clipboard.writeText, the first step of the Text view's copy route.
  await page.addInitScript(()=>{
    if(!navigator.clipboard)Object.defineProperty(navigator,'clipboard',{value:{},configurable:true});
    navigator.clipboard.writeText=text=>{window.__copied=text;return Promise.resolve();};
  });
  const state=stored();await serveVersions(page,server,state);
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  const {view,picker,banner}=reader(editor),sec=view.locator('#section-checkout');
  await diagramShown(sec);
  await picker.selectOption('1');await expect(banner).toBeVisible();
  await choose(sec,'Steps');await expect(successSteps(sec)).toHaveCount(2);
  const copy=sec.getByRole('button',{name:'Copy as text',exact:true});await expect(copy).toBeVisible();await copy.click();
  await expect.poll(()=>frame.evaluate(()=>window.__copied)).toBe(CHECKOUT_V1_MARKDOWN);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('16 the views ignore named views: a view limited to one path and two steps still lists every path and step in Sequence and Steps',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,checkoutBrief(),'sequence-named-view'),sec=root.locator('#section-checkout');
  await diagramShown(sec);
  // The named view "Brief" limits the diagram's playback to Success, so its path chip for
  // Storage failure is not offered.
  await expect(sec.locator('.path-chip').filter({hasText:'Storage failure'})).toBeHidden();
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();
  await expect(pathChoice(sec,'All paths')).toHaveAttribute('aria-pressed','true');
  await expect(pathChoice(sec,'Storage failure')).toBeVisible();
  expect(await ordered(sec,'.steps-view .steps-group','data-seq-path','y')).toEqual(['success','failure']);
  await expect(sec.locator('.steps-group[data-seq-path="success"] li.steps-step')).toHaveCount(3);
  await expect(stepsView(sec)).toContainText('Confirm the order');
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  expect(await entries(sec)).toEqual([
    ['success',1,'message','client->platform::api'],['success',2,'message','platform::api->platform::store'],['success',3,'message','platform::api->client'],
    ['failure',1,'message','client->platform::api'],['failure',2,'blocked','platform::api->platform::store']]);
});

/* ---- #1480 per-path columns, Fit and Zoom ---- */

const zoomGroup=scope=>scope.getByRole('group',{name:'Zoom',exact:true});
const zoomButton=(scope,name)=>zoomGroup(scope).getByRole('button',{name,exact:true});
async function zoom(scope,name){const button=zoomButton(scope,name);await expect(button).toBeVisible();await button.click();}
/* Per shown diagram: its natural width (the SVG viewBox), its drawn width, and its scroll box's
   client and scroll widths; plus the width the views have (.sequence-view) and whether the page
   scrolls sideways. Null-safe: before #1480 there are no .seq-diagram boxes, so diagrams is []. */
const sizes=(scope,page)=>Promise.all([scope.locator('.sequence-view').first().evaluate(view=>({
  room:view.clientWidth,
  diagrams:[...view.querySelectorAll('.seq-diagram')].map(box=>{
    const svg=box.querySelector('svg.sequence-svg'),scroll=box.querySelector('.seq-scroll');
    return {path:box.getAttribute('data-seq-path'),natural:svg?svg.viewBox.baseVal.width:null,drawn:svg?svg.getBoundingClientRect().width:null,
      client:scroll?scroll.clientWidth:null,scrollWidth:scroll?scroll.scrollWidth:null};
  })
})),page.evaluate(()=>{const root=document.scrollingElement;return root.scrollWidth-root.clientWidth;})]).then(([view,pageOverflow])=>Object.assign(view,{pageOverflow}));
const percent=scope=>scope.locator('.seq-zoom-value').first().textContent().then(text=>Number(String(text).replace('%','')));
// Fit's scale for these sizes: the room over the widest diagram, kept between 50% and 100%.
const fitScale=s=>Math.min(1,Math.max(.5,s.room/Math.max(...s.diagrams.map(d=>d.natural))));
function expectScale(s,scale,label){
  expect(s.diagrams.length,label+': diagrams shown').toBeGreaterThan(0);
  for(const d of s.diagrams)expect(Math.abs(d.drawn-d.natural*scale),label+': '+d.path+' drawn at '+Math.round(scale*100)+'%').toBeLessThan(2);
  expect(s.pageOverflow,label+': the page does not scroll sideways').toBeLessThanOrEqual(0);
}

test('17 each path\'s sequence diagram has only the nodes that path uses, in first-use order',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,wide(),'sequence-wide-columns'),sec=root.locator('#section-wide');
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  expect(await ordered(sec,'.sequence-view [data-seq-group]','data-seq-group','y')).toEqual(['north','east','south']);
  for(const [pathId,ids] of Object.entries(WIDE_PATHS))
    expect(await ordered(sec,seqDiagram(pathId)+' [data-seq-node]','data-seq-node','x'),pathId).toEqual(ids);
  await choosePath(sec,'South');
  expect(await ordered(sec,'.sequence-view [data-seq-node]','data-seq-node','x')).toEqual(WIDE_PATHS.south);
});

test('18 Fit is the default: diagrams shrink to the section, never below 50% (then scroll in their own box) or above 100%, and the page never scrolls sideways',async({page,server})=>{
  await page.setViewportSize({width:1280,height:900});
  const root=await open(page,server,wide(),'sequence-wide-fit'),sec=root.locator('#section-wide');
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  await expect(zoomButton(sec,'Fit')).toHaveAttribute('aria-pressed','true');
  // All paths: north (14 nodes) is the widest and does not fit even at 50%.
  let s=await sizes(sec,page);
  expect(s.room*1,'fixture: north at 50% is wider than the section').toBeLessThan(Math.max(...s.diagrams.map(d=>d.natural))*.5);
  expectScale(s,.5,'all paths');expect(await percent(sec)).toBe(50);
  const north=s.diagrams.find(d=>d.path==='north');
  expect(north?.scrollWidth,'north scrolls sideways inside its own box').toBeGreaterThan(north?.client);
  // East alone (8 nodes): between 50% and 100%.
  await choosePath(sec,'East');s=await sizes(sec,page);
  const east=fitScale(s);expect(east).toBeGreaterThan(.5);expect(east).toBeLessThan(1);
  expectScale(s,east,'east');expect(await percent(sec)).toBe(Math.round(east*100));
  expect(s.diagrams[0].scrollWidth,'east fits its box').toBeLessThanOrEqual(s.diagrams[0].client);
  // South alone (3 nodes): narrower than the section, so it stays at 100%.
  await choosePath(sec,'South');s=await sizes(sec,page);
  expectScale(s,1,'south');expect(await percent(sec)).toBe(100);
  // Fit follows the window: wider window, east fits at a larger scale.
  await choosePath(sec,'East');const narrow=(await sizes(sec,page));
  await page.setViewportSize({width:1600,height:900});
  await expect.poll(async()=>{const w=await sizes(sec,page);return w.room>narrow.room && Math.abs(w.diagrams[0].drawn-w.diagrams[0].natural*fitScale(w))<2;},{message:'Fit follows a window resize'}).toBe(true);
});

test('19 Zoom out, Zoom in and 100% change one scale for all diagrams; Fit goes back; the zoom is kept across Steps and back',async({page,server})=>{
  // 1280 wide, as test 18: east (8 nodes) is wider than the section, so at 100% it scrolls.
  await page.setViewportSize({width:1280,height:900});
  const root=await open(page,server,wide(),'sequence-wide-zoom'),sec=root.locator('#section-wide');
  await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();
  await choosePath(sec,'East');
  const fitted=await sizes(sec,page),fit=fitScale(fitted);
  expect(fitted.room,'fixture: east is wider than the section at 100%').toBeLessThan(fitted.diagrams[0]?.natural);
  await zoom(sec,'100%');
  await expect(zoomButton(sec,'Fit')).toHaveAttribute('aria-pressed','false');
  let s=await sizes(sec,page);expectScale(s,1,'100%');expect(await percent(sec)).toBe(100);
  expect(s.diagrams[0].scrollWidth,'east at 100% scrolls inside its box').toBeGreaterThan(s.diagrams[0].client);
  await zoom(sec,'Zoom in');s=await sizes(sec,page);
  expect(s.diagrams[0].drawn,'Zoom in makes it larger').toBeGreaterThan(s.diagrams[0].natural+2);
  expect(s.pageOverflow).toBeLessThanOrEqual(0);
  const zoomedIn=await percent(sec);expect(zoomedIn).toBeGreaterThan(100);
  await zoom(sec,'Zoom out');await zoom(sec,'Zoom out');s=await sizes(sec,page);
  expect(s.diagrams[0].drawn,'Zoom out makes it smaller').toBeLessThan(s.diagrams[0].natural-2);
  const zoomedOut=await percent(sec);expect(zoomedOut).toBeLessThan(100);
  // All paths share the one scale.
  await choosePath(sec,'All paths');s=await sizes(sec,page);expectScale(s,zoomedOut/100,'all paths at '+zoomedOut+'%');
  // Kept across Steps and back.
  await choose(sec,'Steps');await expect(stepsView(sec)).toBeVisible();await expect(zoomGroup(sec)).toBeHidden();
  await choose(sec,'Sequence');await expect(sequence(sec)).toBeVisible();expect(await percent(sec)).toBe(zoomedOut);
  await zoom(sec,'Fit');await expect(zoomButton(sec,'Fit')).toHaveAttribute('aria-pressed','true');
  await choosePath(sec,'East');expectScale(await sizes(sec,page),fit,'Fit again');
});

test('20 Explore: the same Zoom group, Fit to the stage width, and the page never scrolls sideways',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const root=await open(page,server,wide({explore:true}),'sequence-wide-explore'),sec=root.locator('#section-wide');
  await expect(sec.locator('.explore-stage')).toBeVisible();
  await choose(sec,'Sequence');
  const alt=sec.locator('.explore-alt');await expect(alt.locator('.sequence-view')).toBeVisible();
  await expect(zoomButton(alt,'Fit')).toHaveAttribute('aria-pressed','true');
  let s=await sizes(alt,page);expectScale(s,fitScale(s),'explore fit');
  await zoom(alt,'100%');s=await sizes(alt,page);expectScale(s,1,'explore 100%');
});
