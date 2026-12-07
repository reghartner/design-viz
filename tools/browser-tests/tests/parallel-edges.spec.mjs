/* #1502 (epic #1501) parallel connections, phase 1, in the reader. Rulings (Chuck,
   2026-12-07): the first connection on a pair stays from->to; a later one carries an `id`
   and is referenced as from->to#id. Each connection is lit, animated and labelled on its own
   path, and the Sequence view draws each as its own arrow with its own label. Existing specs
   render exactly as before.

   Contract matrix:
   | rule                                                                    | test |
   |-------------------------------------------------------------------------|------|
   | the two paths are visibly apart (midpoints >= 10px, existing spreading) | 1    |
   | step 1 (door->cloud) lights only the first path and its label           | 1    |
   | step 2 (door->cloud#fetch) lights only the second path and its label    | 1    |
   | each label belongs to its own path and the two labels do not overlap    | 1    |
   | Sequence: step 1's arrow reads "publish event", step 2's "fetch config" | 2    |
   | Steps: each step names its own connection's label                       | 2    |
   | guard: the doorbell example's edge paths and labels match main (<=1px)  | 3    |

   The doorbell geometry in fixtures/parallel-edges-doorbell.json was measured by this test
   in CI with origin/main's product code (a850acb4), before any phase-1 product change:
   block 0 in run 47889762507, block 1 in the next red run. */
import {readFileSync,existsSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const BASELINE=path.join(repo,'tools/browser-tests/fixtures/parallel-edges-doorbell.json');

async function open(page,server,raw,name){
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(raw));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await page.goto(server.origin+'/'+name+'.html');
  return page.locator('#docview');
}
const parallel=()=>({page:{title:'Parallel connections',sections:[{id:'par',heading:'Parallel connections',diagram:{view:'step',autoplay:false,
  nodes:{door:{title:'Door'},cloud:{title:'Cloud'}},rows:[['door','cloud']],
  edges:[{from:'door',to:'cloud',label:'publish event'},{from:'door',to:'cloud',id:'fetch',label:'fetch config'}],
  steps:[{id:'publish',edge:'door->cloud',text:'Publish the event.'},{id:'fetch',edge:'door->cloud#fetch',text:'Fetch the config.'}]}}]}});

const edgePath=(sec,i)=>sec.locator('.boardcanvas svg path.edge[data-dv-edge="'+i+'"]');
const edgeLabel=(sec,i)=>sec.locator('.boardcanvas svg text.lbl[data-dv-edge="'+i+'"]');
async function lit(sec){
  return {paths:await sec.locator('.boardcanvas svg path.edge.lit').evaluateAll(n=>n.map(e=>e.getAttribute('data-dv-edge')).sort()),
    labels:await sec.locator('.boardcanvas svg text.lbl.lit').evaluateAll(n=>n.map(e=>e.textContent+'@'+e.getAttribute('data-dv-edge')).sort())};
}

test('1 each parallel connection is lit and labelled on its own path',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  const root=await open(page,server,parallel(),'parallel-edges'),sec=root.locator('#section-par');
  await expect(edgePath(sec,0)).toBeVisible();await expect(edgePath(sec,1)).toBeVisible();
  await expect(edgeLabel(sec,0)).toHaveText('publish event');
  await expect(edgeLabel(sec,1)).toHaveText('fetch config');
  // The existing geometry spreading (core/geometry.js edgeAutoAdjust) keeps the two paths apart.
  const mids=await sec.locator('.boardcanvas svg path.edge').evaluateAll(n=>n.map(p=>{const m=p.getPointAtLength(p.getTotalLength()/2);return {x:m.x,y:m.y};}));
  expect(mids).toHaveLength(2);
  expect(Math.hypot(mids[0].x-mids[1].x,mids[0].y-mids[1].y),'the two paths are visibly apart: '+JSON.stringify(mids)).toBeGreaterThanOrEqual(10);
  const boxes=await sec.locator('.boardcanvas svg text.lbl').evaluateAll(n=>n.map(e=>{const b=e.getBBox();return {x:b.x,y:b.y,w:b.width,h:b.height};}));
  expect(boxes).toHaveLength(2);
  const [a,b]=boxes,overlap=a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h;
  expect(overlap,'the two labels do not sit on top of each other: '+JSON.stringify(boxes)).toBe(false);
  // The reader opens on step 1.
  await expect.poll(()=>lit(sec)).toEqual({paths:['0'],labels:['publish event@0']});
  const next=sec.getByRole('button',{name:'Next step',exact:true});
  await expect(next).toBeVisible();await next.click();
  await expect.poll(()=>lit(sec)).toEqual({paths:['1'],labels:['fetch config@1']});
  await sec.getByRole('button',{name:'Previous step',exact:true}).click();
  await expect.poll(()=>lit(sec)).toEqual({paths:['0'],labels:['publish event@0']});
});

test('2 Sequence and Steps: each step\'s arrow carries its own connection\'s label',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  const root=await open(page,server,parallel(),'parallel-edges-sequence'),sec=root.locator('#section-par');
  await expect(edgePath(sec,0)).toBeVisible();
  const show=name=>sec.getByRole('group',{name:'Show',exact:true}).getByRole('button',{name,exact:true});
  await expect(show('Sequence')).toBeVisible();await show('Sequence').click();
  const entry=n=>sec.locator('.sequence-view .seq-entry[data-seq-number="'+n+'"]');
  await expect(entry(1)).toHaveCount(1);await expect(entry(2)).toHaveCount(1);
  await expect(entry(1)).toHaveAttribute('data-seq-type','message');
  await expect(entry(2)).toHaveAttribute('data-seq-type','message');
  await expect(entry(1).locator('.seq-label')).toHaveText('publish event');
  await expect(entry(2).locator('.seq-label')).toHaveText('fetch config');
  await expect(show('Steps')).toBeVisible();await show('Steps').click();
  const step=n=>sec.locator('.steps-view li.steps-step[data-seq-number="'+n+'"] .steps-connection');
  await expect(step(1)).toContainText('publish event');
  await expect(step(2)).toContainText('fetch config');
  await expect(step(2)).not.toContainText('publish event');
});

/* One shown diagram's edge paths and labels, in graph (SVG user) units. */
async function geometry(root){
  return root.locator('svg:has(path.edge)').evaluateAll(svgs=>svgs.filter(svg=>svg.getClientRects().length).map(svg=>{
    const box=el=>{const b=el.getBBox();return [b.x,b.y,b.width,b.height].map(v=>Math.round(v*100)/100);};
    return {paths:[...svg.querySelectorAll('path.edge')].map(p=>({edge:p.getAttribute('data-dv-edge'),box:box(p)})),
      labels:[...svg.querySelectorAll('text.lbl')].map(t=>({edge:t.getAttribute('data-dv-edge'),text:t.textContent,box:box(t)}))};
  }));
}
/* The doorbell example has one diagram per block, and the reader shows one at a time. Each
   block is opened on its own page so its diagram is measured while shown. */
test('3 guard: the doorbell example\'s edge paths and labels are where they were on main',async({page,server})=>{
  await page.setViewportSize({width:1600,height:1000});
  const raw=JSON.parse(readFileSync(path.join(repo,'examples/doorbell/doorbell.spec.json'),'utf8'));
  const stored=existsSync(BASELINE)?JSON.parse(readFileSync(BASELINE,'utf8')):[],missing=[];
  expect(raw.page.blocks.length).toBe(2);
  for(let block=0;block<raw.page.blocks.length;block++){
    const one=structuredClone(raw);one.page.blocks=[raw.page.blocks[block]];
    const root=await open(page,server,one,'parallel-edges-doorbell-'+block);
    await expect(root.locator('svg path.edge').first()).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    const shown=await geometry(root);
    expect(shown,'block '+block+' shows one diagram').toHaveLength(1);
    const now=Object.assign({block},shown[0]);
    for(const p of now.paths)expect(p.box[2]+p.box[3],'block '+block+' path '+p.edge+' is drawn').toBeGreaterThan(0);
    for(const l of now.labels)expect(l.box[2]*l.box[3],'block '+block+' label "'+l.text+'" is drawn').toBeGreaterThan(0);
    const was=stored.find(d=>d.block===block);
    if(!was){missing.push(now);continue;}
    expect([now.paths.length,now.labels.length],'block '+block+' counts').toEqual([was.paths.length,was.labels.length]);
    now.paths.forEach((p,j)=>{
      expect(p.edge).toBe(was.paths[j].edge);
      p.box.forEach((v,k)=>expect(Math.abs(v-was.paths[j].box[k]),'block '+block+' path '+p.edge+' box['+k+']').toBeLessThanOrEqual(1));
    });
    now.labels.forEach((l,j)=>{
      expect([l.edge,l.text]).toEqual([was.labels[j].edge,was.labels[j].text]);
      l.box.forEach((v,k)=>expect(Math.abs(v-was.labels[j].box[k]),'block '+block+' label "'+l.text+'" box['+k+']').toBeLessThanOrEqual(1));
    });
  }
  expect(missing,'every block has stored geometry from main; measured here: '+JSON.stringify(missing)).toEqual([]);
});
