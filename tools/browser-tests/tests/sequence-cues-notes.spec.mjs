/* #1499 Sequence view: tickets behind a Jira icon, and notes show their step text (rulings in the
   issue body; Chuck approved the mockups 2026-12-07). Desktop only. Fixture: the doorbell epic
   status board (examples/live-status/live-status.spec.json) built with its demo timeline and opened
   with #live=demo, as show-row-scroll.spec.mjs: Day 1, every ticket To do. Step 6 of the Connected
   path is a note on Resident app. Test 5 uses the doorbell fixture without tracking
   (fixtures/sequence-view.mjs), whose step 1 is a note on Hallway chime.

   Page contract these tests hold the Sequence view to:
   - No ticket keys as text: no tspan.seq-label-keys, no text.seq-column-keys.
   - Jira cue g.seq-jira-cue: a focusable button (role=button, tabindex=0, aria-haspopup=dialog)
     with the diagram's Jira icon (use[href="#i-jira"]) in a bordered box (a rect with a stroke),
     and text.seq-jira-count with the number of tickets when there are 2 or more. One per arrow
     (in its g.seq-entry, right after its .seq-label) and one per column (in its g.seq-column, at the
     header box's bottom-left corner) that has tickets; only on a board with live status.
   - Without the keys line the column title (.seq-column-title) is centred vertically in its box.
   - Clicking a cue, or Enter / Space on it, opens the diagram's ticket pop-up (role=dialog): title
     "Tickets · <arrow label or node title>", one .dv-live-ticket[data-live-ticket=<key>] row per
     ticket: a link to the tracker (new tab), the ticket title and a status pill
     (.dv-live-state-pill[data-live-appearance=<state>]). Escape or a click outside closes it and
     focus returns to the cue.
   - Note entry g.seq-entry[data-seq-type="note"]: a box g.seq-note-box holding rect.seq-note,
     text.seq-note-title (the node titles, bold) and text.seq-note-preview (the start of the step's
     text, cut with "…" to fit); never "Note on". The box widens to about 430px at 100% and stays
     inside the diagram. Its <title> holds the full step text (the hover tooltip).
   - Note info button g.seq-note-info (role=button, tabindex=0, aria-haspopup=dialog) at the box's
     right: click, Enter or Space opens a pop-up (role=dialog) titled "Step n · <node title>" with the
     full step text and, on a status board, the node's ticket rows (.dv-live-ticket) with status.
     Escape or a click outside closes it and focus returns to the (i) button.
   - The pop-ups lie inside the view (Standard: the window; Explore: the .explore-alt page) and are
     not clipped by the diagram's sideways scroll (.seq-scroll): the point at each corner of a
     pop-up hits the pop-up.

   Contract matrix:
   | rule                                                                                  | test |
   |---------------------------------------------------------------------------------------|------|
   | no .seq-label-keys / .seq-column-keys on a status board                               | 1    |
   | one Jira cue per arrow and per column with tickets; count when 2+ (mcu 2, push 2)      | 1    |
   | cue = #i-jira icon in a bordered box; arrow cue right after its label; column cue at   | 1    |
   |   the header's bottom-left corner; column title centred vertically                    |      |
   | live state colour stays on the column box and the arrow                               | 1    |
   | click on the "event" cue: pop-up "Tickets · event", FW-45 row: link, title, status;   | 2    |
   |   the close button stays clear of the first row and its status chip                   |      |
   | Escape closes the ticket pop-up, focus back on the cue                                | 2    |
   | click outside closes the ticket pop-up, focus back on the cue                         | 2    |
   | keyboard: Enter and Space on a column cue open its pop-up (both of its tickets)        | 2    |
   | step 6 note box: "Resident app" + text starting "The app shows the alert card", no    | 3    |
   |   "Note on"; about 430px wide at 100%, inside the diagram; full text in its <title>   |      |
   | note (i): click opens "Step 6 · Resident app" with the full text and UX-89 + status   | 4    |
   | note (i) keyboard: Tab from the push cue reaches (i), Enter and Space open, Escape     | 4    |
   |   closes and focus returns to (i); a click outside closes                             |      |
   | board without live status: no Jira cues; the note shows its preview; (i) opens the    | 5    |
   |   text with no ticket rows; a long text is cut with "…" and the box stays inside;     |      |
   |   in the pop-up the long text wraps (scrollWidth <= clientWidth) and the close button |      |
   |   covers neither it nor the heading text                                              |      |
   | Explore: both pop-ups lie inside the .explore-alt page and are not covered or clipped  | 6    |
   | Standard, diagram scrolled sideways: both pop-ups lie inside the window, not clipped   | 7    |
   |   by .seq-scroll                                                                      |      |
   | a live status redraw while the note pop-up is open closes it (none remains); the next  | 8    |
   |   click on the new (i) opens it and Escape returns focus to the new (i)               |      | */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';
import {doorbell} from '../fixtures/sequence-view.mjs';

const SITE='https://acme.atlassian.net/browse/';
const EXAMPLE=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
function example(){const spec=structuredClone(EXAMPLE);spec.page.sections[0].id='epic';return spec;}
const STEP6='The app shows the alert card with a live view button.';
async function open(page,server,spec,name,{demo=true,width=1600,height=1100}={}){
  await page.setViewportSize({width,height});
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
const showGroup=scope=>scope.getByRole('group',{name:'Show',exact:true}).filter({visible:true}).first();
async function choose(scope,name){const b=showGroup(scope).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
async function zoom(scope,name){const b=scope.getByRole('group',{name:'Zoom',exact:true}).filter({visible:true}).first().getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();}
/* Guard: Sequence is shown on the status board with Day 1 painted (the button column To do). */
async function sequenceShown(scope){
  await choose(scope,'Sequence');
  await expect(scope.locator('.sequence-view').first()).toBeVisible();
  await expect(column(scope,'button'),'guard: Day 1, the button column is To do').toHaveAttribute('data-live-appearance','todo');
}
const column=(scope,id,pathId='happy')=>scope.locator('.sequence-view .seq-diagram[data-seq-path="'+pathId+'"] g.seq-column[data-seq-node="'+id+'"]');
const entry=(scope,key,pathId='happy')=>scope.locator('.sequence-view .seq-entry[data-seq-path="'+pathId+'"][data-seq-key="'+key+'"]');
const noteOf=(scope,number,pathId='happy')=>scope.locator('.sequence-view .seq-entry[data-seq-path="'+pathId+'"][data-seq-number="'+number+'"][data-seq-type="note"]');
const cueOf=scope=>scope.locator('g.seq-jira-cue');
const infoOf=note=>note.locator('g.seq-note-info');
const dialog=(page,text)=>page.locator('[role="dialog"]').filter({visible:true}).filter({hasText:text});
const box=locator=>locator.evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};});
const focused=page=>page.evaluate(()=>{let a=document.activeElement;while(a && a.shadowRoot && a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;return a?(a.getAttribute('class') || a.tagName):null;});
/* Every corner (inset 3px) and the centre of a pop-up hit the pop-up itself: it is on top and not clipped. */
async function onTop(pop){
  return pop.evaluate(el=>{
    const r=el.getBoundingClientRect(),root=el.getRootNode(),pts=[[r.left+3,r.top+3],[r.right-3,r.top+3],[r.left+3,r.bottom-3],[r.right-3,r.bottom-3],[(r.left+r.right)/2,(r.top+r.bottom)/2]];
    return pts.map(([x,y])=>{const hit=(root.elementFromPoint?root:document).elementFromPoint(x,y);return !!hit && (hit===el || el.contains(hit));});
  });
}
const overlap=(a,b)=>a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom;
const inside=(inner,outer,slack=1)=>inner.left>=outer.left-slack && inner.right<=outer.right+slack && inner.top>=outer.top-slack && inner.bottom<=outer.bottom+slack;

test('1 tickets behind Jira cues: no key text; one cue per arrow and column with tickets, with the count at 2 or more, placed after the label and at the header\'s bottom-left corner',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-1'),sec=root.locator('#section-epic');
  await sequenceShown(sec);
  await expect(sec.locator('.sequence-view tspan.seq-label-keys'),'no ticket keys after arrow labels').toHaveCount(0);
  await expect(sec.locator('.sequence-view text.seq-column-keys'),'no keys line in column headers').toHaveCount(0);
  for(const [id,count] of [['button',1],['mcu',2],['chime',1],['ingest',1],['notify',1],['app',1]]){
    const cue=cueOf(column(sec,id));
    await expect(cue,id+' column has one Jira cue').toHaveCount(1);
    if(count>1)await expect(cue.locator('text.seq-jira-count'),id+' cue count').toHaveText(String(count));
    else await expect(cue.locator('text.seq-jira-count'),id+' cue has no count').toHaveCount(0);
    // The live state colour stays on the column box.
    await expect(column(sec,id)).toHaveAttribute('data-live-appearance','todo');
  }
  for(const [key,count] of [['button->mcu',1],['mcu->chime',1],['mcu->ingest',1],['ingest->notify',1],['notify->app',2]]){
    const cue=cueOf(entry(sec,key));
    await expect(cue,key+' arrow has one Jira cue').toHaveCount(1);
    if(count>1)await expect(cue.locator('text.seq-jira-count'),key+' cue count').toHaveText(String(count));
    else await expect(cue.locator('text.seq-jira-count')).toHaveCount(0);
    await expect(entry(sec,key)).toHaveAttribute('data-live-appearance','todo');
  }
  // The cue: the diagram's Jira icon in a bordered box, a keyboard button that opens a dialog.
  const event=cueOf(entry(sec,'mcu->ingest'));
  await expect(event).toHaveAttribute('role','button');await expect(event).toHaveAttribute('tabindex','0');await expect(event).toHaveAttribute('aria-haspopup','dialog');
  await expect(event.locator('use')).toHaveAttribute('href','#i-jira');
  expect(await event.locator('rect').first().evaluate(n=>getComputedStyle(n).stroke),'the cue box has a border').not.toBe('none');
  // Arrow cue right after its label, on the label's line.
  const label=await box(entry(sec,'mcu->ingest').locator('.seq-label')),cue=await box(event);
  expect(cue.left-label.right,'the cue starts just after the label').toBeGreaterThanOrEqual(0);
  expect(cue.left-label.right,'the cue starts just after the label').toBeLessThanOrEqual(12);
  expect(Math.min(cue.bottom,label.bottom)-Math.max(cue.top,label.top),'the cue is level with the label').toBeGreaterThan(0);
  // Column cue at the header box's bottom-left corner; the title centred vertically.
  const head=await box(column(sec,'mcu').locator('.seq-column-box')),colCue=await box(cueOf(column(sec,'mcu')));
  expect(colCue.left-head.left,'the column cue is at the left of the header').toBeLessThanOrEqual(24);
  expect(colCue.left-head.left).toBeGreaterThanOrEqual(-4);
  expect(Math.abs((colCue.top+colCue.bottom)/2-head.bottom),'the column cue sits on the header\'s bottom edge').toBeLessThanOrEqual(6);
  const title=await box(column(sec,'mcu').locator('.seq-column-title'));
  expect(Math.abs((title.top+title.bottom)/2-(head.top+head.bottom)/2),'the title is centred vertically').toBeLessThanOrEqual(3);
});

test('2 the "event" cue opens the diagram\'s ticket pop-up; Escape or a click outside closes it and focus returns to the cue; Enter and Space open it too',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-2'),sec=root.locator('#section-epic');
  await sequenceShown(sec);
  const cue=cueOf(entry(sec,'mcu->ingest'));
  await expect(cue).toBeVisible();
  await cue.click();
  const pop=dialog(page,/Tickets · event/i);
  await expect(pop,'the ticket pop-up is open').toBeVisible();
  await expect(cue).toHaveAttribute('aria-expanded','true');
  const row=pop.locator('.dv-live-ticket[data-live-ticket="FW-45"]');
  await expect(row).toHaveCount(1);
  await expect(pop.locator('.dv-live-ticket')).toHaveCount(1);
  const link=row.locator('a').first();
  await expect(link).toContainText('FW-45');await expect(link).toHaveAttribute('href',SITE+'FW-45');await expect(link).toHaveAttribute('target','_blank');
  await expect(row).toContainText('Deliver firmware events');
  await expect(row.locator('.dv-live-state-pill')).toHaveAttribute('data-live-appearance','todo');
  expect(overlap(await box(pop.locator('.node-link-close')),await box(row.locator('.dv-live-state-pill'))),'the close button stays clear of the status chip').toBe(false);
  expect(overlap(await box(pop.locator('.node-link-close')),await box(row)),'the close button stays clear of the first ticket row').toBe(false);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(cue,'Escape returns focus to the cue').toBeFocused();
  await expect(cue).toHaveAttribute('aria-expanded','false');
  // A click outside closes it, focus back on the cue.
  await cue.click();await expect(pop).toBeVisible();
  await sec.getByRole('group',{name:'Status',exact:true}).locator('.section-show-caption').click();
  await expect(pop).toHaveCount(0);
  await expect(cue,'a click outside returns focus to the cue').toBeFocused();
  // Keyboard: Enter and Space on the Doorbell controller column cue list both of its tickets.
  const mcu=cueOf(column(sec,'mcu'));
  for(const key of ['Enter',' ']){
    await mcu.focus();await expect(mcu).toBeFocused();
    await page.keyboard.press(key);
    const list=dialog(page,/Tickets · Doorbell controller/i);
    await expect(list,(key==='Enter'?'Enter':'Space')+' opens the column pop-up').toBeVisible();
    expect(await list.locator('.dv-live-ticket').evaluateAll(rows=>rows.map(r=>r.getAttribute('data-live-ticket')))).toEqual(['FW-45','FW-46']);
    await page.keyboard.press('Escape');await expect(list).toHaveCount(0);await expect(mcu).toBeFocused();
  }
});

test('3 the step 6 note shows "Resident app" and the start of its text, never "Note on"; about 430px wide at 100%, inside the diagram; its tooltip is the full text',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-3'),sec=root.locator('#section-epic');
  await sequenceShown(sec);await zoom(sec,'100%');
  const note=noteOf(sec,6);
  await expect(note).toHaveCount(1);
  await expect(note.locator('.seq-note-box text.seq-note-title')).toHaveText('Resident app');
  expect(await note.locator('.seq-note-box text.seq-note-title').evaluate(n=>Number(getComputedStyle(n).fontWeight)),'the node title is bold').toBeGreaterThanOrEqual(600);
  await expect(note.locator('.seq-note-box text.seq-note-preview')).toHaveText(/^The app shows the alert card/);
  await expect(note).not.toContainText('Note on');
  await expect(note.locator('.seq-note-box > title')).toHaveText(STEP6);
  const rect=await box(note.locator('rect.seq-note')),svg=await box(sec.locator('.sequence-view .seq-diagram[data-seq-path="happy"] svg.sequence-svg'));
  expect(rect.width,'the note box widens across empty columns (about 430px at 100%)').toBeGreaterThanOrEqual(400);
  expect(inside(rect,svg),'the note box stays inside the diagram').toBe(true);
  // The preview line fits in the box.
  const preview=await box(note.locator('text.seq-note-preview'));
  expect(inside(preview,rect),'the preview stays inside its box').toBe(true);
});

test('4 the note\'s (i) opens "Step 6 · Resident app" with the full text and UX-89; Tab reaches it and Enter or Space opens it; Escape returns focus',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-4'),sec=root.locator('#section-epic');
  await sequenceShown(sec);
  const note=noteOf(sec,6),info=infoOf(note);
  await expect(info).toHaveCount(1);
  await expect(info).toHaveAttribute('role','button');await expect(info).toHaveAttribute('tabindex','0');await expect(info).toHaveAttribute('aria-haspopup','dialog');
  // (i) sits at the box's right.
  const rect=await box(note.locator('rect.seq-note')),i=await box(info);
  expect(rect.right-i.right,'(i) is at the right of the box').toBeLessThanOrEqual(24);
  expect(inside(i,rect),'(i) is inside the box').toBe(true);
  await info.click();
  const pop=dialog(page,/Step 6 · Resident app/i);
  await expect(pop,'the note pop-up is open').toBeVisible();
  await expect(info).toHaveAttribute('aria-expanded','true');
  await expect(pop).toContainText(STEP6);
  const row=pop.locator('.dv-live-ticket[data-live-ticket="UX-89"]');
  await expect(row).toHaveCount(1);
  await expect(row.locator('a').first()).toHaveAttribute('href',SITE+'UX-89');
  await expect(row.locator('.dv-live-state-pill')).toHaveAttribute('data-live-appearance','todo');
  // A click outside closes it, focus back on (i).
  await sec.getByRole('group',{name:'Status',exact:true}).locator('.section-show-caption').click();
  await expect(pop).toHaveCount(0);
  await expect(info,'a click outside returns focus to (i)').toBeFocused();
  // Keyboard: from the push arrow's cue, Tab reaches (i); Enter and Space open the pop-up; Escape closes it.
  for(const key of ['Enter',' ']){
    const push=cueOf(entry(sec,'notify->app'));
    await push.focus();await expect(push).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(info,'Tab from the push cue reaches (i) (focused: '+await focused(page)+')').toBeFocused();
    await page.keyboard.press(key);
    await expect(pop,(key==='Enter'?'Enter':'Space')+' opens the note pop-up').toBeVisible();
    await expect(pop).toContainText(STEP6);
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
    await expect(info,'Escape returns focus to (i)').toBeFocused();
  }
});

test('5 a board without live status: no Jira cues; the note shows its preview and (i) opens its text; a long text is cut with "…" inside the diagram',async({page,server})=>{
  const root=await open(page,server,doorbell(),'seq-cues-5',{demo:false}),sec=root.locator('#section-chime');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  // Guard: no live status on this board.
  await expect(sec.getByRole('group',{name:'Status',exact:true})).toHaveCount(0);
  await expect(sec.locator('.sequence-view g.seq-jira-cue')).toHaveCount(0);
  const pathId=await sec.locator('.sequence-view .seq-diagram').first().getAttribute('data-seq-path');
  const note=noteOf(sec,1,pathId);
  await expect(note).toHaveCount(1);
  await expect(note.locator('text.seq-note-title')).toHaveText('Hallway chime');
  await expect(note.locator('text.seq-note-preview')).toHaveText('The hallway chime is ready for a visitor.');
  await expect(note).not.toContainText('Note on');
  await infoOf(note).click();
  const pop=dialog(page,/Step 1 · Hallway chime/i);
  await expect(pop).toBeVisible();
  await expect(pop).toContainText('The hallway chime is ready for a visitor.');
  await expect(pop.locator('.dv-live-ticket')).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(pop).toHaveCount(0);await expect(infoOf(note)).toBeFocused();
  // A long text: the preview is cut with "…", the box and its text stay inside the diagram.
  const long=doorbell(),text='The hallway chime is ready for a visitor. '+'It waits for the next press and keeps its last tune. '.repeat(6);
  long.page.sections[0].diagram.steps[0].text=text;
  const root2=await open(page,server,long,'seq-cues-5b',{demo:false}),sec2=root2.locator('#section-chime');
  await choose(sec2,'Sequence');await zoom(sec2,'100%');
  const note2=noteOf(sec2,1,pathId),shown=await note2.locator('text.seq-note-preview').textContent();
  expect(shown.endsWith('…'),'the preview ends with "…" ('+shown+')').toBe(true);
  expect(text.startsWith(shown.slice(0,-1)),'the preview is the start of the text').toBe(true);
  await expect(note2.locator('.seq-note-box > title')).toHaveText(text.trim());
  const svg=await box(sec2.locator('.sequence-view svg.sequence-svg').first()),rect=await box(note2.locator('rect.seq-note'));
  expect(inside(rect,svg),'the note box stays inside the diagram').toBe(true);
  expect(inside(await box(note2.locator('text.seq-note-preview')),rect),'the cut preview fits its box').toBe(true);
  // The pop-up shows the whole long text: it wraps (never wider than its box) and the close button stays clear of it.
  await infoOf(note2).click();
  const pop2=dialog(page,/Step 1 · Hallway chime/i);await expect(pop2).toBeVisible();
  const said=pop2.locator('.seq-note-popover-text');
  await expect(said).toContainText('keeps its last tune');
  const fits=await said.evaluate(n=>({scroll:n.scrollWidth,client:n.clientWidth,height:n.getBoundingClientRect().height}));
  expect(fits.scroll,'the step text wraps: scrollWidth '+fits.scroll+' <= clientWidth '+fits.client).toBeLessThanOrEqual(fits.client);
  expect(fits.height,'the long text takes several lines').toBeGreaterThan(30);
  expect(overlap(await box(pop2.locator('.node-link-close')),await box(said)),'the close button does not cover the step text').toBe(false);
  // The heading's words (not its padded box, whose right padding holds the button) stay clear of the close button.
  expect(await pop2.locator('.node-link-title').evaluate(n=>{const r=document.createRange();r.selectNodeContents(n);const t=r.getBoundingClientRect(),c=n.parentNode.querySelector('.node-link-close').getBoundingClientRect();
    return t.right>c.left && t.left<c.right && t.bottom>c.top && t.top<c.bottom;}),'the close button does not cover the heading text').toBe(false);
});

async function enterExplore(root){
  const page=root.page(),tab=page.locator('.reader-view-strip [role="tab"]').filter({hasText:/^Explore$/}).first(),picker=page.locator('select.reader-view-picker').first();
  await expect(tab.or(picker).first(),'the board offers an Explore View').toBeVisible();
  if(await tab.isVisible())await tab.click();else await picker.selectOption({label:'Explore'});
  await expect(root.locator('.explore-stage').first()).toBeVisible();
}

test('6 Explore: the ticket and note pop-ups open inside the Sequence page, on top and whole',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-6');
  await enterExplore(root);
  await choose(root,'Sequence');
  const alt=root.locator('.explore-alt');await expect(alt.locator('.sequence-view')).toBeVisible();
  await expect(column(alt,'button'),'guard: Day 1 is painted').toHaveAttribute('data-live-appearance','todo');
  const cue=cueOf(entry(alt,'mcu->ingest'));
  await cue.scrollIntoViewIfNeeded();await cue.click();
  const tickets=dialog(page,/Tickets · event/i);await expect(tickets).toBeVisible();
  const page_=await box(alt);
  expect(inside(await box(tickets),page_),'the ticket pop-up lies inside the Sequence page').toBe(true);
  expect(await onTop(tickets),'the ticket pop-up is on top and not clipped').toEqual([true,true,true,true,true]);
  await page.keyboard.press('Escape');await expect(tickets).toHaveCount(0);
  const info=infoOf(noteOf(alt,6));
  await info.scrollIntoViewIfNeeded();await info.click();
  const note=dialog(page,/Step 6 · Resident app/i);await expect(note).toBeVisible();
  expect(inside(await box(note),await box(alt)),'the note pop-up lies inside the Sequence page').toBe(true);
  expect(await onTop(note),'the note pop-up is on top and not clipped').toEqual([true,true,true,true,true]);
});

test('7 Standard, diagram scrolled sideways: the pop-ups lie inside the window and are not clipped by the diagram\'s scroll box',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-7',{width:900,height:1000}),sec=root.locator('#section-epic');
  await sequenceShown(sec);await zoom(sec,'100%');
  const scroll=sec.locator('.sequence-view .seq-diagram[data-seq-path="happy"] .seq-scroll');
  expect(await scroll.evaluate(el=>el.scrollWidth-el.clientWidth),'guard: the diagram scrolls sideways at 100%').toBeGreaterThan(100);
  await scroll.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
  const view={left:0,top:0,right:900,bottom:1000};
  const info=infoOf(noteOf(sec,6));
  await info.scrollIntoViewIfNeeded();await info.click();
  const note=dialog(page,/Step 6 · Resident app/i);await expect(note).toBeVisible();
  expect(inside(await box(note),view),'the note pop-up lies inside the window').toBe(true);
  expect(await onTop(note),'the note pop-up is not clipped').toEqual([true,true,true,true,true]);
  await page.keyboard.press('Escape');await expect(note).toHaveCount(0);
  const cue=cueOf(entry(sec,'notify->app'));
  await cue.scrollIntoViewIfNeeded();await cue.click();
  const tickets=dialog(page,/Tickets · push/i);await expect(tickets).toBeVisible();
  expect(inside(await box(tickets),view),'the ticket pop-up lies inside the window').toBe(true);
  expect(await onTop(tickets),'the ticket pop-up is not clipped').toEqual([true,true,true,true,true]);
});

test('8 a live status redraw while the note pop-up is open closes it; the next click on the redrawn (i) opens it',async({page,server})=>{
  const root=await open(page,server,example(),'seq-cues-8'),sec=root.locator('#section-epic');
  await sequenceShown(sec);
  const info=infoOf(noteOf(sec,6));
  await info.click();
  const pop=dialog(page,/Step 6 · Resident app/i);await expect(pop).toBeVisible();
  // A status change (the next day's map, as the demo's day buttons apply it) redraws the view.
  const TITLES={'HW-123':'Debounce the doorbell button','HW-124':'Stabilize the hardware event signal','FW-45':'Deliver firmware events',
    'FW-46':'Integrate hardware interrupts','BE-67':'Build the notification service','BE-68':'Accept firmware events over HTTPS','UX-89':'Show resident notifications'};
  const map=Object.fromEntries(Object.entries(TITLES).map(([key,title])=>[key,{state:key==='UX-89'?'active':'todo',title}]));
  await page.evaluate(map=>window.ctl.liveStatus.apply(map),map);
  await expect(column(sec,'app'),'guard: the redraw happened').toHaveAttribute('data-live-appearance','active');
  await expect(page.locator('[role="dialog"]').filter({visible:true}),'no pop-up remains after the redraw').toHaveCount(0);
  await expect(page.locator('.seq-note-popover'),'the note pop-up is gone from the page').toHaveCount(0);
  const again=infoOf(noteOf(sec,6));
  await expect(again).toHaveAttribute('aria-expanded','false');
  await again.click();
  await expect(pop,'the first click on the redrawn (i) opens the pop-up').toBeVisible();
  await expect(pop).toContainText(STEP6);
  await expect(again).toHaveAttribute('aria-expanded','true');
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(again,'Escape returns focus to the redrawn (i)').toBeFocused();
});
