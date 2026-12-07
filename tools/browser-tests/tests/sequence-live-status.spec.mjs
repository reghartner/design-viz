/* #1479 Sequence and Steps views show live ticket status and metrics on status boards (rulings in
   the issue body; Chuck approved the mockups 2026-12-05). Standard reader view, desktop only.
   Fixture: the doorbell epic status board (examples/live-status/live-status.spec.json), with a
   fixed Jira map applied through the controller and a fixed telemetry provider
   (window.flowviewTelemetry), so every colour, value and verdict is known.

   Page contract these tests hold the views to (live board: Live on and ticket references):
   - Status legend: role=group "Status" (.seq-status-legend) above the views with the six state
     pills To do, In progress, Testing, Done, Blocked, Missing (.dv-live-state-pill.dv-live-<state>).
     While Metrics is on it also shows .seq-status-metrics.
   - Sequence column header g.seq-column[data-seq-node] carries the node's live state as the
     diagram node does (class dv-live-<state>, data-live-appearance) and its tickets behind a Jira
     cue (g.seq-jira-cue, aria-label "Tickets for <title>: <keys>"; #1499 replaced the keys line).
     Its box stroke is the diagram node card's stroke.
   - Sequence entry g.seq-entry carries the connection's state; its .seq-arrow stroke is the
     diagram edge's stroke and keeps the protocol dash; its tickets sit behind a Jira cue after its
     .seq-label (#1499 replaced the keys after the label). A note entry takes its node's state.
   - Steps: each node name has a .steps-status-dot with the node's state; a connection line
     (.steps-connection) carries the connection's state. A .steps-tickets row (role=group
     "Tickets") lists the connection's tickets and both end nodes' tickets, each once, as
     .steps-ticket[data-ticket=<key>]: a link (a.steps-ticket-key, the tracker URL, new tab), the
     title (.steps-ticket-title) and a status pill (.dv-live-state-pill).
   - Metrics (only while the board's Metrics overlay switch is on): under each bound arrow a
     text.seq-metric[data-verdict] with the primary value; a node column header with metrics has a
     g.seq-verdict-mark[data-verdict]; Steps has a .steps-metrics row (role=group "Metrics") of
     .steps-metric[data-carrier=<id>] groups, each with a .seq-verdict[data-verdict] chip.
     BLOCKED is in the Blocked colour.
   - A status refresh (controller apply) and a telemetry refresh redraw the shown view.
   - A board with no tracking data shows none of the above.
   - "Copy as text" adds a Tickets line (and a Metrics line while Metrics is on) per step.

   Contract matrix:
   | rule                                                                     | test |
   |--------------------------------------------------------------------------|------|
   | Status legend above the views on a live board                            | 1    |
   | Sequence column: node state class and Jira cue keys; box stroke = node   | 1    |
   | Sequence arrow: connection state, stroke = diagram edge, protocol dash   | 1    |
   | Sequence arrow's Jira cue names the connection's ticket keys             | 1    |
   | Sequence note box takes its node's state                                 | 1    |
   | Steps: node status dots and connection line state                        | 2    |
   | Steps: Tickets row = connection + both end nodes, each once; key, title, | 2    |
   |   status pill; key links to the tracker                                  |      |
   | Metrics switch off: no metric text in either view                        | 2, 3 |
   | Metrics on: arrow value + verdict, node column verdict mark              | 3    |
   | Metrics on: Steps Metrics row, connection then end nodes, verdict chips  | 3    |
   | a telemetry refresh redraws the shown view                               | 3    |
   | a status change redraws Sequence and Steps                               | 4    |
   | BLOCKED verdict chip is the Blocked colour                               | 4    |
   | no tracking data: no legend, no status classes, no Tickets/Metrics       | 5    |
   | Copy as text: ticket keys and statuses; metrics only while on            | 6    |
   | missing-work markers alone (no ticket keys) make a live board: Missing   | 7    |
   |   state on the Sequence column and arrow and the Steps dot and line      |      |
   | imported node and connection (topology import nodeTracking/edgeTracking):| 8    |
   |   Sequence column/arrow state and cue keys, Steps Tickets row, tracker   |      |
   |   links, arrow metric, node verdict mark, Steps Metrics row              |      | */
import {readFile,writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';
import {C,checkout,doorbell} from '../fixtures/sequence-view.mjs';

const SITE='https://acme.atlassian.net/browse/';
const TITLES={'HW-123':'Debounce the doorbell button','HW-124':'Stabilize the hardware event signal','FW-45':'Deliver firmware events',
  'FW-46':'Integrate hardware interrupts','BE-67':'Build the notification service','BE-68':'Accept firmware events over HTTPS','UX-89':'Show resident notifications'};
function jira(states){const map={};for(const [key,state] of Object.entries(states))map[key]={state,title:TITLES[key],updatedAt:'2026-12-04T10:00:00Z'};return map;}
// Day A: everything done but FW-46 (in progress). Day B: BE-67 blocked.
const MAP_A=jira({'HW-123':'done','HW-124':'done','FW-45':'done','FW-46':'active','BE-67':'done','BE-68':'done','UX-89':'done'});
const MAP_B=jira({'HW-123':'done','HW-124':'done','FW-45':'done','FW-46':'active','BE-67':'blocked','BE-68':'done','UX-89':'done'});
/* Verdicts with MAP_A (src/core/proof.js): button->mcu and mcu->chime PROVEN; mcu->ingest, ingest->notify
   and the ingest node DONE · DEGRADED; notify->app DONE · UNPROVEN (silent); the notify node PROVEN. */
const SAMPLES={'button->mcu':{signals:{rate:{value:484}}},'mcu->chime':{signals:{rate:{value:480}}},
  'mcu->ingest':{signals:{rate:{value:470},errors:{value:19.2},p95:{value:415}}},'ingest->notify':{signals:{in:{value:451},lag:{value:2400},age:{value:270}}},
  'notify->app':{signals:{rate:{value:0},errors:{value:0},p95:{value:0}}},ingest:{signals:{rate:{value:470},errors:{value:19.2}}},notify:{signals:{rate:{value:270}}}};

async function board(){
  const spec=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
  spec.page.sections[0].id='epic';
  return spec;
}
async function open(page,server,raw,name,{telemetry=SAMPLES}={}){
  await page.setViewportSize({width:1600,height:1100});
  await page.addInitScript(samples=>{
    window.flowviewBooted=ctl=>{window.ctl=ctl;};
    if(samples)window.flowviewTelemetry={provider:()=>Promise.resolve(JSON.parse(JSON.stringify(samples)))};
  },telemetry || null);
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(raw));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await page.goto(server.origin+'/'+name+'.html');
  await page.waitForFunction(()=>!!(window.ctl && window.ctl.liveStatus));
  return page.locator('#docview');
}
/* The checkout board (examples/canon/topology) importing platform/core as platform::*. tickets and
   telemetry on the imported API node and Persist connection come from the import's nodeTracking
   and edgeTracking, as an importer adds them. */
const CALL={kind:'call',signals:{rate:{grafana:'sum(rate(persist_total[5m]))*3600',unit:'req/h'}},proof:{rate:{min:1}}};
const SERVICE={kind:'service',signals:{rate:{grafana:'sum(rate(http_requests_total{app="api"}[5m]))*3600',unit:'req/h'}},proof:{rate:{min:1}}};
const IMPORT_SAMPLES={'platform::api':{signals:{rate:{value:50}}},'platform::api->platform::store':{signals:{rate:{value:500}}}};
const IMPORT_MAP={'LOC-1':{state:'done',title:'Checkout form'},'LOC-2':{state:'done',title:'Submit call'},'IMP-1':{state:'active',title:'Platform API'},'IMP-2':{state:'blocked',title:'Persist orders'}};
function importedBoard(){
  const read=name=>JSON.parse(readFileSync(path.join(repo,'examples/canon/topology',name),'utf8'));
  const consumer=read('checkout.json'),provider=read('platform.json'),d=consumer.page.sections[0].diagram;
  d.nodes.client.tickets=['LOC-1'];d.edges[0].tickets=['LOC-2'];
  d.topologyImports[0].nodeTracking={api:{tickets:['IMP-1'],telemetry:SERVICE}};
  d.topologyImports[0].edgeTracking={'api->store':{tickets:['IMP-2'],telemetry:CALL}};
  consumer.page.tracking={jira:{site:'https://jira.test'}};
  const raw=JSON.parse(JSON.stringify(C.FlowTopology.materialize([consumer,provider])[0]));
  const errors=C.validate(C.normalize(raw)).errors;if(errors.length)throw Error('imported fixture is invalid: '+errors.join('; '));
  return raw;
}
/* The checkout board with no ticket anywhere, only missing-work markers on the client and its call. */
function missingWorkBoard(){
  const raw=checkout('aurora'),d=raw.page.sections[0].diagram;
  d.nodes.client.missingWork=true;d.edges.find(e=>e.from==='client' && e.to==='platform::api').missingWork=true;
  const errors=C.validate(C.normalize(raw)).errors;if(errors.length)throw Error('missing-work fixture is invalid: '+errors.join('; '));
  return raw;
}
const apply=(page,map)=>page.evaluate(map=>window.ctl.liveStatus.apply(map),map);
const showGroup=sec=>sec.getByRole('group',{name:'Show',exact:true});
async function choose(sec,name){const b=showGroup(sec).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
/* Guard: the board and its diagram are on the page (and painted live) before any new UI is read,
   so a RED failure is on the Sequence/Steps status contract, not on the fixture. */
async function diagramShown(sec){
  await expect(sec).toBeVisible();await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  await expect(sec.locator('.boardcanvas g.node[data-dv-node="mcu"]').first()).toHaveAttribute('data-live-appearance','active');
}
const column=(sec,id,pathId='happy')=>sec.locator('.sequence-view .seq-diagram[data-seq-path="'+pathId+'"] g.seq-column[data-seq-node="'+id+'"]');
const entry=(sec,key,pathId='happy')=>sec.locator('.sequence-view .seq-entry[data-seq-path="'+pathId+'"][data-seq-key="'+key+'"]');
const step=(sec,number,pathId='happy')=>sec.locator('.steps-view .steps-group[data-seq-path="'+pathId+'"] li.steps-step[data-seq-number="'+number+'"]');
/* #1499: a carrier's tickets as its Jira cue names them ("Tickets for <name>: KEY, KEY"). */
const cueKeys=(scope,name,keys)=>expect(scope.locator('g.seq-jira-cue'),name+' Jira cue').toHaveAttribute('aria-label','Tickets for '+name+': '+keys.join(', '));
const keysOf=scope=>scope.locator('.steps-ticket').evaluateAll(items=>items.map(n=>n.getAttribute('data-ticket')));
const strokeOf=locator=>locator.evaluate(n=>{const s=getComputedStyle(n);return {stroke:s.stroke,dash:s.strokeDasharray};});
const METRIC_NODES='.seq-metric,.seq-verdict-mark,.steps-metrics,.steps-metric,.seq-verdict,.seq-status-metrics';
// The colour a CSS colour expression computes to inside the section (for the Blocked colour).
const colourOf=(sec,expr)=>sec.evaluate((el,expr)=>{const p=document.createElement('span');p.style.color=expr;el.appendChild(p);const c=getComputedStyle(p).color;p.remove();return c;},expr);

test('1 Sequence: the Status legend, column headers and arrows in the diagram\'s live colours with their ticket keys; the note box in its node\'s colour',async({page,server})=>{
  const root=await open(page,server,await board(),'seq-live-1'),sec=root.locator('#section-epic');
  await apply(page,MAP_A);await diagramShown(sec);
  // The diagram's own paint for the same carriers (Metrics off).
  const nodeCard=sec.locator('.boardcanvas g.node[data-dv-node="mcu"] .card').first();
  const diagramNode=await strokeOf(nodeCard);
  const spec=await board(),edgeIndex=spec.page.sections[0].diagram.edges.findIndex(e=>e.from==='mcu' && e.to==='ingest');
  expect(edgeIndex,'the board has the mcu -> ingest connection').toBeGreaterThanOrEqual(0);
  const diagramEdge=sec.locator('.boardcanvas path.edge[data-dv-edge="'+edgeIndex+'"]').first();
  await expect(diagramEdge).toHaveAttribute('data-live-appearance','done');
  // Expected colours: In progress line (mcu) and Done colour (mcu -> ingest), as the diagram paints them.
  const activeLine=await colourOf(sec,'var(--dv-live-active-border-color,var(--dv-live-active))'),done=await colourOf(sec,'var(--dv-live-done)');
  expect(diagramNode.stroke,'guard: the diagram node card has the In progress line').toBe(activeLine);
  expect((await strokeOf(diagramEdge)).stroke,'guard: the diagram edge has the Done colour').toBe(done);
  const https=await strokeOf(root.locator('.lg .li').filter({hasText:'HTTPS'}).locator('line').first());
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  const legend=sec.getByRole('group',{name:'Status',exact:true});
  await expect(legend).toBeVisible();
  await expect(legend.locator('.dv-live-state-pill')).toHaveText(['To do','In progress','Testing','Done','Blocked','Missing']);
  for(const [i,state] of ['todo','active','testing','done','blocked','missing'].entries())await expect(legend.locator('.dv-live-state-pill').nth(i)).toHaveClass(new RegExp('dv-live-'+state));
  // Column headers: the node's live state and its tickets behind its Jira cue.
  for(const [id,state,title,keys] of [['button','done','Doorbell button',['HW-123']],['mcu','active','Doorbell controller',['FW-45','FW-46']],['chime','done','Indoor chime',['HW-124']],['ingest','done','Event ingest',['BE-67']]]){
    await expect(column(sec,id),id+' column state').toHaveAttribute('data-live-appearance',state);
    await expect(column(sec,id)).toHaveClass(new RegExp('dv-live-'+state));
    await cueKeys(column(sec,id),title,keys);
  }
  expect((await strokeOf(column(sec,'mcu').locator('.seq-column-box'))).stroke,'column box stroke = diagram node card stroke').toBe(activeLine);
  // Arrows: the connection's state and colour, the protocol dash kept, tickets behind the cue after the label.
  const event=entry(sec,'mcu->ingest');
  await expect(event).toHaveAttribute('data-live-appearance','done');await expect(event).toHaveClass(/dv-live-done/);
  const arrow=await strokeOf(event.locator('.seq-arrow'));
  expect(arrow.stroke,'arrow stroke = diagram edge stroke').toBe(done);
  expect(arrow.dash,'arrow keeps the HTTPS dash').toBe(https.dash);
  await cueKeys(event,'event',['FW-45']);
  await cueKeys(entry(sec,'notify->app'),'push',['BE-68','UX-89']);
  // The note on the Resident app takes the node's state.
  const note=sec.locator('.sequence-view .seq-entry[data-seq-path="happy"][data-seq-type="note"]');
  await expect(note).toHaveAttribute('data-live-appearance','done');
  // Metrics is off: no metric text.
  await expect(sec.locator(METRIC_NODES)).toHaveCount(0);
  await expect(sec.locator('.sequence-view')).not.toContainText('presses/h');
});

test('2 Steps: node status dots, the connection line state, and a Tickets row with the connection\'s and both end nodes\' tickets once each',async({page,server})=>{
  const root=await open(page,server,await board(),'seq-live-2'),sec=root.locator('#section-epic');
  await apply(page,MAP_A);await diagramShown(sec);
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  await expect(sec.getByRole('group',{name:'Status',exact:true})).toBeVisible();
  // Step 1 press: button -> mcu (HW-124); button HW-123; mcu FW-45, FW-46.
  const press=step(sec,1);
  await expect(press.locator('.steps-status-dot')).toHaveCount(2);
  expect(await press.locator('.steps-status-dot').evaluateAll(n=>n.map(x=>x.getAttribute('data-live-appearance')))).toEqual(['done','active']);
  await expect(press.locator('.steps-connection').first()).toHaveAttribute('data-live-appearance','done');
  const tickets=press.getByRole('group',{name:'Tickets',exact:true});
  await expect(tickets).toBeVisible();
  expect(await keysOf(tickets)).toEqual(['HW-124','HW-123','FW-45','FW-46']);
  for(const [key,label,state] of [['HW-124','Done','done'],['FW-46','In progress','active']]){
    const item=tickets.locator('.steps-ticket[data-ticket="'+key+'"]');
    await expect(item.locator('a.steps-ticket-key')).toHaveText(key);
    await expect(item.locator('a.steps-ticket-key')).toHaveAttribute('href',SITE+key);
    await expect(item.locator('a.steps-ticket-key')).toHaveAttribute('target','_blank');
    await expect(item.locator('.steps-ticket-title')).toHaveText(TITLES[key]);
    await expect(item.locator('.dv-live-state-pill')).toHaveText(label);
    await expect(item.locator('.dv-live-state-pill')).toHaveClass(new RegExp('dv-live-'+state));
  }
  // Step 2 ring: HW-124 is on the connection and on the chime: listed once.
  expect(await keysOf(step(sec,2).getByRole('group',{name:'Tickets',exact:true}))).toEqual(['HW-124','FW-45','FW-46']);
  // Step 6 is a note on the Resident app: its node's ticket.
  expect(await keysOf(step(sec,6).getByRole('group',{name:'Tickets',exact:true}))).toEqual(['UX-89']);
  // Metrics is off: no metric text.
  await expect(sec.locator(METRIC_NODES)).toHaveCount(0);
  await expect(sec.locator('.steps-view')).not.toContainText('presses/h');
});

test('3 Metrics on: arrow values and verdicts, node verdict marks and the Steps Metrics row; a telemetry refresh redraws the view',async({page,server})=>{
  const root=await open(page,server,await board(),'seq-live-3'),sec=root.locator('#section-epic');
  await apply(page,MAP_A);await diagramShown(sec);
  // Turn the board's Metrics overlay on in Diagram, as a reader does.
  const metrics=sec.getByRole('switch',{name:'Metrics overlay',exact:true});
  await expect(metrics).toBeVisible();await metrics.click();await expect(metrics).toHaveAttribute('aria-checked','true');
  await expect(sec.locator('.dv-metrics-card[data-metrics-card="button->mcu"]').first()).toContainText('484');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(sec.locator('.seq-status-metrics')).toBeVisible();
  const press=entry(sec,'button->mcu').locator('.seq-metric');
  await expect(press).toContainText('484 presses/h');await expect(press).toHaveAttribute('data-verdict','proven');
  const event=entry(sec,'mcu->ingest').locator('.seq-metric');
  await expect(event).toContainText('470 req/h');await expect(event).toHaveAttribute('data-verdict','done-degraded');
  await expect(entry(sec,'notify->app').locator('.seq-metric')).toHaveAttribute('data-verdict','done-unproven');
  await expect(column(sec,'ingest').locator('.seq-verdict-mark')).toHaveAttribute('data-verdict','done-degraded');
  await expect(column(sec,'notify').locator('.seq-verdict-mark')).toHaveAttribute('data-verdict','proven');
  await expect(column(sec,'button').locator('.seq-verdict-mark')).toHaveCount(0);
  // Steps: the connection's group first, then the end nodes that have metrics; a verdict chip each.
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const row=n=>step(sec,n).getByRole('group',{name:'Metrics',exact:true});
  const groups=n=>row(n).locator('.steps-metric').evaluateAll(items=>items.map(i=>[i.getAttribute('data-carrier'),i.querySelector('.seq-verdict').textContent.trim()]));
  await expect(row(1)).toBeVisible();
  expect(await groups(1)).toEqual([['button->mcu','PROVEN']]);
  expect(await groups(3)).toEqual([['mcu->ingest','DONE · DEGRADED'],['ingest','DONE · DEGRADED']]);
  expect(await groups(4)).toEqual([['ingest->notify','DONE · DEGRADED'],['ingest','DONE · DEGRADED'],['notify','PROVEN']]);
  expect(await groups(5)).toEqual([['notify->app','DONE · UNPROVEN'],['notify','PROVEN']]);
  await expect(row(3).locator('.steps-metric[data-carrier="mcu->ingest"]')).toContainText('470 req/h');
  await expect(row(3).locator('.steps-metric[data-carrier="mcu->ingest"]')).toContainText('19.2 req/h');
  await expect(row(1).locator('.seq-verdict')).toHaveAttribute('data-verdict','proven');
  // A telemetry refresh redraws the shown view, with no switch back to Diagram.
  await page.evaluate(()=>window.ctl.telemetry.apply({'button->mcu':{signals:{rate:{value:999}}}}));
  await expect(row(1).locator('.steps-metric[data-carrier="button->mcu"]')).toContainText('999 presses/h');
  await choose(sec,'Sequence');await expect(entry(sec,'button->mcu').locator('.seq-metric')).toContainText('999 presses/h');
  // Switched off (from the controller, as the panel switch does): no metric text again.
  await page.evaluate(()=>window.ctl.telemetry.setEnabled(false));
  await expect(sec.locator(METRIC_NODES)).toHaveCount(0);
  await expect(sec.locator('.sequence-view')).not.toContainText('presses/h');
});

test('4 a status change redraws Sequence and Steps; a BLOCKED verdict is in the Blocked colour',async({page,server})=>{
  const root=await open(page,server,await board(),'seq-live-4'),sec=root.locator('#section-epic');
  await apply(page,MAP_A);await diagramShown(sec);
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(column(sec,'ingest')).toHaveAttribute('data-live-appearance','done');
  await apply(page,MAP_B);
  await expect(column(sec,'ingest')).toHaveAttribute('data-live-appearance','blocked');
  await expect(entry(sec,'ingest->notify')).toHaveAttribute('data-live-appearance','blocked');
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const be67=step(sec,4).locator('.steps-ticket[data-ticket="BE-67"] .dv-live-state-pill');
  await expect(be67).toHaveText('Blocked');await expect(be67).toHaveClass(/dv-live-blocked/);
  await apply(page,MAP_A);
  await expect(be67).toHaveText('Done');
  // BLOCKED verdict: red (the Blocked colour), not amber.
  await page.evaluate(()=>window.ctl.telemetry.setEnabled(true));
  await expect(step(sec,4).locator('.steps-metric[data-carrier="ingest->notify"] .seq-verdict')).toHaveText('DONE · DEGRADED');
  await apply(page,MAP_B);
  const chip=step(sec,4).locator('.steps-metric[data-carrier="ingest->notify"] .seq-verdict');
  await expect(chip).toHaveText('BLOCKED');await expect(chip).toHaveAttribute('data-verdict','blocked');
  expect(await chip.evaluate(n=>getComputedStyle(n).color)).toBe(await colourOf(sec,'var(--dv-live-blocked)'));
});

test('5 a board with no tracking data: Sequence and Steps show no legend, status, tickets or metrics',async({page,server})=>{
  const root=await open(page,server,doorbell(),'seq-live-5',{telemetry:false}),sec=root.locator('#section-chime');
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  for(const view of ['Sequence','Steps']){
    await choose(sec,view);await expect(sec.locator(view==='Sequence'?'.sequence-view':'.steps-view')).toBeVisible();
    await expect(sec.getByRole('group',{name:'Status',exact:true})).toHaveCount(0);
    await expect(sec.locator('.section-alt [data-live-appearance],.section-alt [class*="dv-live-"]')).toHaveCount(0);
    await expect(sec.locator('.seq-jira-cue,.steps-status-dot,.steps-tickets,'+METRIC_NODES)).toHaveCount(0);
  }
  // The same board as #1477 in Steps: one row per step and nothing between its connection and its text.
  await expect(sec.locator('.steps-view li.steps-step').first().locator('.steps-body > :first-child')).not.toHaveClass(/steps-tickets/);
});

test('6 Copy as text includes the ticket keys and statuses, and the metrics only while Metrics is on',async({page,server})=>{
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:server.origin});
  const root=await open(page,server,await board(),'seq-live-6'),sec=root.locator('#section-epic');
  await apply(page,MAP_A);await diagramShown(sec);
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const copy=sec.getByRole('button',{name:'Copy as text',exact:true});
  const copied=async()=>{await page.evaluate(()=>navigator.clipboard.writeText(''));await expect(copy).toBeVisible();await copy.click();
    await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).not.toBe('');return page.evaluate(()=>navigator.clipboard.readText());};
  const t=key=>'['+key+']('+SITE+key+') '+TITLES[key];
  let text=await copied();
  expect(text).toContain('   Tickets: '+t('HW-124')+' (Done); '+t('HW-123')+' (Done); '+t('FW-45')+' (Done); '+t('FW-46')+' (In progress)\n');
  expect(text).toContain('   Tickets: '+t('UX-89')+' (Done)\n');
  expect(text).not.toContain('Metrics:');
  await page.evaluate(()=>window.ctl.telemetry.setEnabled(true));
  await expect(step(sec,1).getByRole('group',{name:'Metrics',exact:true})).toBeVisible();
  text=await copied();
  expect(text).toContain('   Metrics: press: rate 484 presses/h (PROVEN)\n');
  expect(text).toContain('   Metrics: event: rate 470 req/h · errors 19.2 req/h · p95 415 ms (DONE · DEGRADED); Event ingest: rate 470 req/h · errors 19.2 req/h (DONE · DEGRADED)\n');
});

test('7 missing-work markers alone make a live board: the Missing state on the Sequence column and arrow and on the Steps dot and line',async({page,server})=>{
  const root=await open(page,server,missingWorkBoard(),'seq-live-7',{telemetry:null}),sec=root.locator('#section-checkout');
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  // Guard: the diagram paints the marked node Missing with no ticket and no Jira answer.
  await expect(sec.locator('.boardcanvas g.node[data-dv-node="client"]').first()).toHaveAttribute('data-live-appearance','missing');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(sec.getByRole('group',{name:'Status',exact:true})).toBeVisible();
  await expect(column(sec,'client','success')).toHaveAttribute('data-live-appearance','missing');
  await expect(entry(sec,'client->platform::api','success')).toHaveAttribute('data-live-appearance','missing');
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const first=step(sec,1,'success');
  await expect(first.locator('.steps-status-dot').first()).toHaveAttribute('data-live-appearance','missing');
  await expect(first.locator('.steps-connection').first()).toHaveAttribute('data-live-appearance','missing');
  await expect(first.locator('.steps-tickets')).toHaveCount(0);
});

test('8 an imported node and connection: their status and keys in Sequence, their tickets in Steps, and their metrics',async({page,server})=>{
  const root=await open(page,server,importedBoard(),'seq-live-8',{telemetry:IMPORT_SAMPLES}),sec=root.locator('#section-checkout');
  await apply(page,IMPORT_MAP);
  await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();
  await expect(sec.locator('.boardcanvas g.node[data-dv-node="platform::api"]').first()).toHaveAttribute('data-live-appearance','active');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  for(const [id,state,keys] of [['client','done','LOC-1'],['platform::api','active','IMP-1']]){
    await expect(column(sec,id,'success'),id+' column state').toHaveAttribute('data-live-appearance',state);
    await expect(column(sec,id,'success').locator('g.seq-jira-cue'),id+' Jira cue').toHaveAttribute('aria-label',new RegExp(': '+keys+'$'));
  }
  const persist=entry(sec,'platform::api->platform::store','success');
  await expect(persist).toHaveAttribute('data-live-appearance','blocked');
  await expect(persist.locator('g.seq-jira-cue')).toHaveAttribute('aria-label',/: IMP-2$/);
  await expect(entry(sec,'client->platform::api','success').locator('g.seq-jira-cue')).toHaveAttribute('aria-label',/: LOC-2$/);
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const tickets=step(sec,2,'success').getByRole('group',{name:'Tickets',exact:true});
  await expect(tickets).toBeVisible();
  expect(await keysOf(tickets)).toEqual(['IMP-2','IMP-1']);
  for(const [key,label] of [['IMP-2','Blocked'],['IMP-1','In progress']]){
    const item=tickets.locator('.steps-ticket[data-ticket="'+key+'"]');
    await expect(item.locator('a.steps-ticket-key')).toHaveAttribute('href','https://jira.test/browse/'+key);
    await expect(item.locator('.steps-ticket-title')).toHaveText(IMPORT_MAP[key].title);
    await expect(item.locator('.dv-live-state-pill')).toHaveText(label);
  }
  expect(await keysOf(step(sec,1,'success').getByRole('group',{name:'Tickets',exact:true}))).toEqual(['LOC-2','LOC-1','IMP-1']);
  // Metrics on: the imported connection's value and verdict, the imported node's mark and Steps groups.
  await page.evaluate(()=>window.ctl.telemetry.setEnabled(true));
  const metrics=step(sec,2,'success').getByRole('group',{name:'Metrics',exact:true});
  await expect(metrics).toBeVisible();
  expect(await metrics.locator('.steps-metric').evaluateAll(items=>items.map(i=>[i.getAttribute('data-carrier'),i.querySelector('.seq-verdict').textContent.trim()])))
    .toEqual([['platform::api->platform::store','BLOCKED'],['platform::api','IN PROGRESS · LIVE EARLY']]);
  await expect(metrics.locator('.steps-metric[data-carrier="platform::api->platform::store"]')).toContainText('500 req/h');
  await choose(sec,'Sequence');
  await expect(persist.locator('.seq-metric')).toContainText('500 req/h');await expect(persist.locator('.seq-metric')).toHaveAttribute('data-verdict','blocked');
  await expect(column(sec,'platform::api','success').locator('.seq-verdict-mark')).toHaveAttribute('data-verdict','active-live-early');
});
