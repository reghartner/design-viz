/* #1506 (epic #1501) parallel connections, phase 3: data on connections, in the reader. Rulings
   (Chuck, 2026-12-07): the first connection on a pair stays from->to everywhere; a later one has
   an `id` and is from->to#id. Each connection carries its own tickets, live status colour,
   metrics and wire contract. Fixture: a status board with two connections door -> cloud, the
   plain one ("publish event", PE-1, Done, 10 req/s) and the tagged one ("fetch config", PE-2,
   Blocked, 99 req/s), each with its own telemetry binding and JSON wire contract. The Jira map is
   applied through the controller and the telemetry provider is fixed (window.flowviewTelemetry).
   Desktop only.

   Contract matrix:
   | rule                                                                              | test |
   |-----------------------------------------------------------------------------------|------|
   | Diagram: each connection's line and label wear its own state (guard on main)     | 1    |
   | Diagram: each label is the carrier button of its own connection key               | 1    |
   | Diagram: the tagged connection's ticket popover lists its own ticket only         | 1    |
   | Sequence: the plain arrow is Done with PE-1 behind its cue (guard on main)        | 2    |
   | Sequence: the tagged arrow is Blocked with PE-2 behind its cue                    | 2    |
   | Steps: the tagged step's Tickets row and connection line are its connection's     | 2    |
   | Metrics: each connection's card and Sequence value read its own sample            | 3    |
   | Wire contracts: each step shows its own connection's JSON contract marker         | 4    | */
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const MAP={'PE-1':{state:'done',title:'Publish the event',updatedAt:'2026-12-08T10:00:00Z'},'PE-2':{state:'blocked',title:'Fetch the config',updatedAt:'2026-12-08T10:00:00Z'}};
const SAMPLES={'door->cloud':{signals:{rate:{value:10}}},'door->cloud#fetch':{signals:{rate:{value:99}}}};
const CALL=query=>({kind:'call',signals:{rate:{grafana:query,unit:'req/s'}}});
function board(){
  return {page:{title:'Parallel connections data',tracking:{jira:{site:'https://jira.test'},telemetry:{grafana:{prometheus:'prom-main'},window:'24h'}},sections:[{id:'par',heading:'Parallel connections',diagram:{view:'step',autoplay:false,
    panels:[{id:'status',type:'live-status',title:'Status'},{id:'controls',type:'status-controls',title:'Status controls'}],
    nodes:{door:{title:'Door'},cloud:{title:'Cloud'}},rows:[['door','cloud']],
    edges:[{from:'door',to:'cloud',label:'publish event',tickets:['PE-1'],telemetry:CALL('sum(rate(publish_total[5m]))'),contract:{title:'Publish payload',json:{event:'press'}}},
      {from:'door',to:'cloud',id:'fetch',label:'fetch config',tickets:['PE-2'],telemetry:CALL('sum(rate(fetch_total[5m]))'),contract:{title:'Fetch payload',json:{config:'v2'}}}],
    steps:[{id:'publish',edge:'door->cloud',text:'The door publishes the press.'},{id:'fetch',edge:'door->cloud#fetch',text:'The door fetches its config.'}]}}]}};
}
async function open(page,server,name,{telemetry=SAMPLES}={}){
  await page.setViewportSize({width:1400,height:900});
  await page.addInitScript(samples=>{
    window.flowviewBooted=ctl=>{window.ctl=ctl;};
    if(samples)window.flowviewTelemetry={provider:()=>Promise.resolve(JSON.parse(JSON.stringify(samples)))};
  },telemetry || null);
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(board()));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await page.goto(server.origin+'/'+name+'.html');
  await page.waitForFunction(()=>!!(window.ctl && window.ctl.liveStatus));
  const root=page.locator('#docview'),sec=root.locator('#section-par');
  await page.evaluate(map=>window.ctl.liveStatus.apply(map),MAP);
  // Guard: the board and both connections are drawn before any data on them is read, so a RED
  // failure is on the per-connection contract, not on the fixture. The Blocked connection's line
  // is replaced by its live break (the path stays, hidden), so the break is what shows.
  await expect(sec.locator('.boardcanvas svg path.edge[data-dv-edge="0"]')).toBeVisible();
  await expect(sec.locator('.boardcanvas svg path.edge[data-dv-edge="1"]')).toHaveCount(1);
  await expect(sec.locator('.boardcanvas svg g.dv-live-comm-failure[data-dv-edge="1"]')).toBeVisible();
  return {root,sec};
}
const line=(sec,i)=>sec.locator('.boardcanvas svg path.edge[data-dv-edge="'+i+'"]');
const label=(sec,i)=>sec.locator('.boardcanvas svg text.lbl[data-dv-edge="'+i+'"]');
const showGroup=sec=>sec.getByRole('group',{name:'Show',exact:true});
async function choose(sec,name){const b=showGroup(sec).getByRole('button',{name,exact:true});await expect(b).toBeVisible();await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
const entry=(sec,key)=>sec.locator('.sequence-view .seq-entry[data-seq-key="'+key+'"]');
const step=(sec,n)=>sec.locator('.steps-view li.steps-step[data-seq-number="'+n+'"]');
const cue=scope=>scope.locator('g.seq-jira-cue');

test('1 Diagram: each connection wears its own state and is the carrier button of its own key',async({page,server})=>{
  const {root,sec}=await open(page,server,'parallel-data-1');
  // Guard (as on main): the canvas paints each connection from its own tickets.
  await expect(line(sec,0)).toHaveAttribute('data-live-appearance','done');
  await expect(line(sec,1)).toHaveAttribute('data-live-appearance','blocked');
  // Each label is its own connection's carrier button: from->to and from->to#id.
  await expect(label(sec,0)).toHaveAttribute('data-live-carrier','door->cloud');
  await expect(label(sec,1)).toHaveAttribute('data-live-carrier','door->cloud#fetch');
  const pop=root.locator('.dv-live-popover');
  await label(sec,1).click();await expect(pop).toBeVisible();
  await expect(pop).toHaveAttribute('aria-label','Live tickets for fetch config');
  await expect(pop.getByRole('link',{name:'PE-2',exact:true})).toBeVisible();
  await expect(pop.getByRole('link',{name:'PE-1',exact:true})).toHaveCount(0);
});

test('2 Sequence and Steps: the tagged connection shows its own status and tickets',async({page,server})=>{
  const {sec}=await open(page,server,'parallel-data-2');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  const plain=entry(sec,'door->cloud'),tagged=entry(sec,'door->cloud#fetch');
  await expect(plain).toHaveCount(1);await expect(tagged).toHaveCount(1);
  // Guard (as on main): the plain connection.
  await expect(plain).toHaveAttribute('data-live-appearance','done');
  await expect(cue(plain)).toHaveAttribute('aria-label','Tickets for publish event: PE-1');
  // The tagged connection: its own state and ticket.
  await expect(tagged).toHaveAttribute('data-live-appearance','blocked');
  await expect(tagged).toHaveClass(/dv-live-blocked/);
  await expect(cue(tagged)).toHaveAttribute('aria-label','Tickets for fetch config: PE-2');
  await choose(sec,'Steps');await expect(sec.locator('.steps-view')).toBeVisible();
  const keys=n=>step(sec,n).locator('.steps-ticket').evaluateAll(items=>items.map(i=>i.getAttribute('data-ticket')));
  await expect(step(sec,1).locator('.steps-ticket')).toHaveCount(1);
  expect(await keys(1)).toEqual(['PE-1']);
  await expect(step(sec,2).locator('.steps-ticket')).toHaveCount(1);
  expect(await keys(2)).toEqual(['PE-2']);
  await expect(step(sec,2).locator('.steps-connection')).toHaveAttribute('data-live-appearance','blocked');
});

test('3 Metrics: each connection\'s card and Sequence value read its own sample',async({page,server})=>{
  const {sec}=await open(page,server,'parallel-data-3');
  const metrics=sec.getByRole('switch',{name:'Metrics overlay',exact:true});
  await expect(metrics).toBeVisible();await metrics.click();await expect(metrics).toHaveAttribute('aria-checked','true');
  const card=key=>sec.locator('.dv-metrics-card[data-metrics-card="'+key+'"]');
  await expect(card('door->cloud')).toHaveCount(1);
  await expect(card('door->cloud')).toContainText('10');
  await expect(card('door->cloud#fetch')).toHaveCount(1);
  await expect(card('door->cloud#fetch')).toContainText('99');
  await choose(sec,'Sequence');await expect(sec.locator('.sequence-view')).toBeVisible();
  await expect(entry(sec,'door->cloud').locator('.seq-metric')).toContainText('10 req/s');
  await expect(entry(sec,'door->cloud#fetch').locator('.seq-metric')).toContainText('99 req/s');
});

test('4 Wire contracts: each step shows its own connection\'s JSON contract',async({page,server})=>{
  const {sec}=await open(page,server,'parallel-data-4',{telemetry:null});
  const markers=sec.locator('.wire-contract-marker');
  // Step 1 (door->cloud): the plain connection's contract.
  await expect(markers).toHaveCount(1);
  await expect(markers).toHaveAttribute('data-wire-edge','door->cloud');
  await expect(markers).toHaveAttribute('aria-label','Contract: Publish payload on door->cloud');
  await sec.getByRole('button',{name:'Next step',exact:true}).click();
  // Step 2 (door->cloud#fetch): the tagged connection's contract.
  await expect(markers).toHaveCount(1);
  await expect(markers).toHaveAttribute('data-wire-edge','door->cloud#fetch');
  await expect(markers).toHaveAttribute('aria-label','Contract: Fetch payload on door->cloud#fetch');
});
