/* Contract matrix (browser and VM coverage together):
| row | rule |
|---|---|
| V1 | New file src/viewer/live-status.js, added to the `engine.js` list in src/source-bundles.json (so standalone, workbench, native/Backstage and forge entrypoints all get it; check tests/source-loader.test.js). ES5 browser code like its neighbours. |
| V2 | `renderPage` attaches `ctl.liveStatus` with: `refs()` → `{tickets:[distinct keys], prs:[distinct urls]}` over every diagram of the page (all sections, all paths, detail flows) using `trackingRefs`; `apply(map)`; `clear()`; `enabled()`; `setEnabled(bool)`; `onChange(fn)` (fires after apply/clear/setEnabled with `{states, counts, updatedAt}`); `state(ref)`. `map` is `{ "<ticket key>": {state, title?, url?, assignee?, prs?: {count, state}, detail?, updatedAt?} }`, `state` ∈ `todo|active|done|blocked|missing`. Unknown state strings are ignored (treated as absent). |
| V3 | Rollup for one carrier with several tickets (docs/live-status.md): any blocked → blocked; else any missing → missing; else any active → active; else all done → done; else all todo → todo; else (mix of done and todo) → active. A carrier whose tickets are all absent from the map gets NO class. Implement as a pure function `liveStatusRollup(states[])` (exported as a global like other engine helpers) so it is unit-testable. |
| V4 | `apply(map)` sets exactly one `dv-live-<state>` class (removing the others) on: every node `g.node[data-dv-node]` with tickets; every edge `path.edge[data-dv-edge]` with tickets, plus its halo path and its `text.lbl` label (same `data-dv-edge` index); every step coin `g.coin[data-dv-step]` and step chip `button.schip[data-step-source]` whose step involves (via `edges`/keys, `nodes`, failures) at least one carrier that has a state — rollup of those carriers' states; in path-timeline chips too. Text boxes (`g.node.node-text`) never get a class. |
| V5 | CSS in src/style.core.css, for EVERY skin selector family that paints `.card`/edges today (aurora, daylight, editorial, terminal, pastel, blueprint, rose, lavender, lilac — check the skin list in the file): `.dv-live-todo` grey, `.dv-live-active` azure, `.dv-live-done` green, `.dv-live-blocked` and `.dv-live-missing` red. Node: card stroke + a soft halo (drop-shadow) in the state color and the status badge; edge: stroke color (main + halo) with the state color; coin: circle fill + ink via the same `--step-color`/`--step-ink` custom properties the `.step-colored` rules use (so precedence and `!important` match); chip: background via the same variables. Define the five colors once as CSS custom properties on `:root` (`--dv-live-todo`, …) and reuse. active/blocked/missing pulse: reuse the existing `runtime-pulse` keyframes (stroke-width) on the badge circle and a slow (≈2.4 s) opacity pulse on the card halo; `@media (prefers-reduced-motion: reduce)` disables both (follow the existing reduced-motion blocks). Live classes win over `tone-*` card fill/stroke while present. Step-mode dimming (`.stepmode .node:not(.lit)` etc.) still applies but with an opacity floor of .55 for live-classed elements, like `.stepmode .coin.step-colored:not(.lit)`. Print: no pulse, keep colors. |
| V6 | No canvas badge (#762, Chuck 2026-10-27): state is carried by card stroke and halo, edge stroke, dashed todo/waiting strokes, step coins and the break glyph. The ticket popover (manual popover in the `.nbackpop` style: one row per ticket with key link to `tracking.jira.site + '/browse/' + key` when site exists, else `url`, else plain text; state pill, title, assignee, "PRs: n open/merged"; then authored `prs` URLs) opens from the carrier itself: a click on a ticketed node card (not its links/detail/handoff controls) or on an edge line, label or live break glyph (one keyboard trigger: the label, or path/visible live break when unlabelled). In the reader the card/label is a named `role="button"` with `tabindex="0"`, opened by Enter/Space; Escape/outside click closes and returns focus to it. Under `authoring` (Workbench) carriers stay inert so selection keeps its clicks. |
| V7 | Node "⋯" menu: `nodeReferenceLinks` (`src/engine.js:257`) gains a "Tickets" group listing ticket keys (browse links when site is set) and authored PR links for that node, so the menu shows them even without a provider. |
| V8 | Live controls live only in the authored `live-status` panel's `.dv-status-header` and `.dv-live-head` (#1131), below its engine-owned title; reader navigation has no Live control row. The header includes `button.dv-live-toggle` ("Live", `aria-pressed` reflecting `enabled()`), per-state counts hidden when zero, `time.dv-live-updated` when a timestamp exists, the provider note and action, First blocker when available, and Play/Pause plus Next day when demo controls are supplied. Without ticket references or epics the panel shows the empty-page message; before a provider or applied map is available it shows only the provider note and any required action. |
| V9 | Re-apply after every rebuild: listen on the section element for `dv:pathrender` and `dv:pathchange`, on the view for `diagram-tab-change`, `tab-view-change`, `diagram-view-change`, `navigation-mounted`, `detail-navigation`, and use one MutationObserver (childList, subtree) scoped to step-control containers for chip rebuilds; coalesce with requestAnimationFrame. The classes survive a path switch (new SVG) and a detail flow open. `ctl.destroy()` disconnects everything. |
| V10 | Host hook: `renderPage(..., {liveStatus: {provider: function(refs, signal) → Promise<map>, refreshMs}})`. When present: call the provider after first paint, then every `max(refreshMs, 30000)` ms while `document.visibilityState === 'visible'` (pause when hidden, one catch-up call on return); an AbortController signal is passed and aborted on destroy; rejections set `note(message,'error')` and keep the last map. `mountNativeSpec` (src/native/mount.js) forwards `liveStatus` and src/native/mount.d.ts declares `liveStatus?: {provider: (refs: {tickets: string[]; prs: string[]}, signal: AbortSignal) => Promise<Record<string, LiveStatusEntry>>; refreshMs?: number}` with a `LiveStatusEntry` type. src/boot.flowview.js passes `window.flowviewLiveStatus` (if set before boot) as that option. |
| V11 | Without live evidence, tracked Step captions still show authored ticket references; no carrier paint is applied. Pages without ticket refs keep no Live control markup or derived ticket row. |
*/
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import vm from 'node:vm';
import sourceLoader from '../../../tools/source-loader.cjs';
import {test,expect,paste,prepareEditorSurface,closeTools,openStatusBoard} from '../helpers/test.mjs';
import {projectFiles,useProjectDownloads} from '../helpers/project-export.mjs';
import {repo} from '../helpers/prepare.mjs';
import {publishLibrary} from '../../canon/library.mjs';
// Freeze the original overlay fixture: the authored story may evolve independently.
const raw={"page":{"title":"Connected doorbell delivery","contract":"1","flowview":{"authoredWith":"0.2.0","minVersion":"0.2.0","features":["flow.live-status"]},"tracking":{"jira":{"site":"https://acme.atlassian.net"}},"sections":[{"heading":"From button press to resident notification","text":["Track implementation work on each component and the interactions between them. The spec stores references; Jira owns live status."],"diagram":{"nodes":{"hardware":{"title":"Hardware","sub":"Doorbell button","tickets":["HW-123"]},"firmware":{"title":"Firmware","sub":"Event delivery","tickets":["FW-45"],"prs":["https://github.com/acme/firmware/pull/88"]},"backend":{"title":"Backend","sub":"Notification service","tickets":["BE-67"]},"ux":{"title":"UX mobile app","sub":"Resident experience","tickets":["UX-89"]}},"rows":[["hardware","firmware","backend","ux"]],"edges":[{"from":"hardware","to":"firmware","label":"press","tickets":["HW-124","FW-46"]},{"from":"firmware","to":"backend","label":"event","kind":"https","tickets":["BE-68"],"prs":["https://github.com/acme/backend/pull/91"]},{"from":"backend","to":"ux","label":"notify","kind":"https"}]}}]}};
raw.page.sections[0].diagram.panels=[{id:'status',type:'live-status',title:'Epic status'}];
const FIXED_MAP={'HW-123':{state:'active',title:'Button delivery',assignee:'Alex',updatedAt:'2026-10-26T12:00:00Z',prs:{count:2,state:'open'}},'FW-45':{state:'done'},'FW-46':{state:'todo'},'BE-67':{state:'done'},'HW-124':{state:'blocked'},'BE-68':{state:'missing'}};
function fixture(){
 const spec=structuredClone(raw),section=spec.page.sections[0],d=section.diagram;section.id='delivery';
 d.nodes.firmware.tickets.push('FW-46');d.nodes.ux.tickets.push('BE-68');d.nodes.hardware.detail={section:'detail'};
 d.nodes.todo={title:'Planned work',tickets:['FW-46']};d.rows.push(['todo']);
 d.steps=[{id:'press',edge:'hardware->firmware',text:'Press'},{id:'notify',edge:'backend->ux',text:'Notify'},{id:'retry',edge:'backend->ux',failures:{'hardware->firmware':'dropped'},text:'Retry'}];
 d.paths=[{id:'normal',label:'Normal',steps:['press','notify']},{id:'retry',label:'Retry',steps:['press','retry','notify']}];
 spec.page.sections.push({id:'detail',heading:'Hardware detail',detailOnly:true,diagram:{nodes:{child:{title:'Child work',tickets:['HW-123']}},rows:[['child']]}});return spec;
}
// Clicks a node card in its empty right margin: the centre holds the title text.
async function cardClick(card){await card.scrollIntoViewIfNeeded();const box=await card.boundingBox();await card.click({position:{x:box.width-6,y:box.height/2}});}
// Find a visible point on the actual stroke, away from labels, coins and cards.
// Use a real mouse click so SVG hit testing participates in the contract.
async function strokeClick(page,path){
 await path.scrollIntoViewIfNeeded();
 const point=await path.evaluate(el=>{
  const matrix=el.getScreenCTM(),length=el.getTotalLength();
  for(const fraction of [.2,.3,.7,.8,.1,.9,.4,.6,.5]){
   const p=el.getPointAtLength(length*fraction),screen=new DOMPoint(p.x,p.y).matrixTransform(matrix);
   if(document.elementFromPoint(screen.x,screen.y)===el)return {x:screen.x,y:screen.y};
  }
  return null;
 });
 expect(point,'edge stroke has a visible pointer target').not.toBeNull();await page.mouse.click(point.x,point.y);
}
async function open(page,server,spec=fixture(),provider=true){
 await page.setViewportSize({width:1440,height:1000});
 if(provider)await page.addInitScript(map=>{window.flowviewLiveStatus={provider:async(refs,signal)=>{window.__liveRefs=refs;return map;}};},FIXED_MAP);
 const file=path.join(server.root,'live-status.json'),out=path.join(server.root,'live-status.html');await writeFile(file,JSON.stringify(spec));execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);await page.goto(server.origin+'/live-status.html');return page.locator('#docview');
}
async function expectCenteredBreak(failure){
 const geometry=await failure.evaluate(group=>{
  const path=group.ownerSVGElement.querySelector('path.edge[data-dv-edge="'+group.getAttribute('data-dv-edge')+'"]');
  const length=path.getTotalLength(),mid=path.getPointAtLength(length / 2);
  const marker=group.querySelector('.comm-break').transform.baseVal.consolidate().matrix;
  const before=group.querySelector('.comm-before'),after=group.querySelector('.comm-after');
  const gap=Math.min(10,length * .5 * .65),left=path.getPointAtLength(length / 2-gap),right=path.getPointAtLength(length / 2+gap);
  const b=before.getPointAtLength(before.getTotalLength()),a=after.getPointAtLength(0);
  return {marker:Math.hypot(marker.e-mid.x,marker.f-mid.y),before:Math.hypot(b.x-left.x,b.y-left.y),after:Math.hypot(a.x-right.x,a.y-right.y),curved:/[CQ]/.test(path.getAttribute('d')),length};
 });
 expect(geometry.marker).toBeLessThan(.01);expect(geometry.before).toBeLessThan(.02);expect(geometry.after).toBeLessThan(.02);
 return geometry;
}
test('failed communications center blocked and dropped gaps on short local and curved imported edges',async({page,server},testInfo)=>{
 const make=(id,diagram)=>({page:{title:'Centered failed connections',canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram}]}});
 const provider=make('provider',{nodes:{a:{title:'Imported sender'},b:{title:'Imported receiver'}},rows:[[]],floats:[{id:'a',x:100,y:100},{id:'b',x:600,y:100}],edges:[{from:'a',to:'b',curvePoints:[{t:.3,dx:0,dy:-150}]}],topologyExports:{core:{nodes:['a','b'],edges:['a->b']}}});
 const source=make('consumer',{view:'step',nodes:{a:{title:'Local sender'},b:{title:'Local receiver'}},rows:[[]],floats:[{id:'a',x:100,y:100},{id:'b',x:280,y:100}],edges:[{from:'a',to:'b'}],topologyImports:[{spec:'provider',export:'core',as:'shared',position:{x:100,y:350}}],steps:[{failures:{'a->b':'blocked','shared::a->shared::b':'dropped'},text:'Failures at each route midpoint'},{failures:{'a->b':'dropped','shared::a->shared::b':'blocked'},text:'Both outcomes share the same midpoint'}]});
 const context=vm.createContext({});vm.runInContext(sourceLoader.composeSources(['validator.js','canon.js']),context);
 const resolved=JSON.parse(JSON.stringify(context.FlowTopology.resolveSource(source,{version:1,id:'consumer',specs:[provider,source]})));
 expect(source.page.sections[0].diagram.nodes['shared::a']).toBeUndefined();expect(resolved.page.sections[0].diagram.nodes['shared::a'].title).toBe('Imported sender');
 const root=await open(page,server,resolved,false),section=root.locator('#section-main');
 for(const step of [0,1]){
  await section.locator('.schip[data-step-source="'+step+'"]').first().click();
  const failures=section.locator('.comm-failure:not(.dv-live-comm-failure)');await expect(failures).toHaveCount(2);
  const metrics=[];for(const failure of await failures.all()){metrics.push(await expectCenteredBreak(failure));await expect(failure.locator('.comm-break')).toHaveCSS('stroke','rgb(180, 35, 56)');}
  expect(metrics.some(g=>g.length<100)).toBe(true);expect(metrics.some(g=>g.curved)).toBe(true);
 }
 await section.locator('.schip[data-step-source="0"]').first().click();
 await section.screenshot({path:testInfo.outputPath('centered-failed-connections.png')});
});
test('V2 V3 V4 V6 V8 V9 V10 live states survive toggles, path rebuilds and detail navigation',async({page,server})=>{
 const root=await open(page,server),section=root.locator('#section-delivery'),node=id=>section.locator('g.node[data-dv-node="'+id+'"]');
 await expect(node('hardware')).toHaveClass(/dv-live-active/);await expect(node('firmware')).toHaveClass(/dv-live-active/);await expect(node('ux')).toHaveClass(/dv-live-missing/);await expect(node('todo')).toHaveClass(/dv-live-todo/);
 for(const tag of ['path.edge','path.halo','text.lbl'])await expect(section.locator(tag+'[data-dv-edge="0"]')).toHaveClass(/dv-live-blocked/);
 await expect(section.locator('g.coin[data-dv-step="0"]')).toHaveClass(/dv-live-blocked/);await expect(section.locator('.schip[data-step-source="0"]').first()).toHaveClass(/dv-live-blocked/);
 const live=root.locator('.dv-live-toggle');await expect(live).toBeVisible();await expect(live).toHaveAttribute('aria-pressed','true');for(const state of ['todo','active','done','blocked','missing'])await expect(root.locator('.dv-live-head').locator('[data-live-count="'+state+'"]')).toContainText(state==='done'?'2':'1');
 await live.click();await expect(root.locator('.dv-live-active,.dv-live-done,.dv-live-todo,.dv-live-blocked,.dv-live-missing')).toHaveCount(0);await expect(live).toHaveAttribute('aria-pressed','false');await live.click();await expect(node('hardware')).toHaveClass(/dv-live-active/);
 await section.locator('.path-chip[data-dv-path="retry"]').click();await expect(section.locator('g.coin[data-dv-step="2"]')).toHaveClass(/dv-live-blocked/);await expect(section.locator('path.edge[data-dv-edge="0"]')).toHaveClass(/dv-live-blocked/);
 // Return to Ambient so the badges are comfortably visible in the overview.
 await section.getByRole('button',{name:'Ambient',exact:true}).click();
 const badge=node('hardware').locator('.card'),pop=root.locator('.dv-live-popover');await cardClick(badge);await expect(pop).toBeVisible();await expect(pop.getByRole('link',{name:'HW-123',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/HW-123');await expect(pop).toContainText('Button delivery');await expect(pop).not.toContainText('Alex');await expect(pop).toContainText('PRs: 2 open');
 await page.keyboard.press('Escape');await expect(pop).toBeHidden();await expect(badge).toBeFocused();await badge.press('Space');await expect(pop).toBeVisible();await root.locator('.doc-title').click();await expect(pop).toBeHidden();await expect(badge).toBeFocused();
 await node('firmware').locator('.card').press('Enter');await expect(pop.getByRole('link',{name:'FW-45',exact:true})).toBeVisible();await expect(pop.getByRole('link',{name:'FW-46',exact:true})).toBeVisible();await expect(pop.getByRole('link',{name:'https://github.com/acme/firmware/pull/88',exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await node('hardware').locator('.detail-trigger').click();await expect(root.locator('[data-dv-detail-preview] [data-dv-node="child"]')).toHaveClass(/dv-live-active/);
});
test('live status preserves step selection dimming across skins and Live toggles',async({page,server})=>{
 for(const skin of ['aurora','editorial','pastel']){
  const spec=fixture();spec.page.skin=skin;
  const d=spec.page.sections[0].diagram;
  d.nodes.unchanged={title:'Existing audit'};d.rows.push(['unchanged']);
  if(skin==='aurora'){d.nodes.backend.delta=true;d.nodes.backend.deltaText='Changed delivery work';}
  const root=await open(page,server,spec),section=root.locator('#section-delivery');
  const node=id=>section.locator('g.node[data-dv-node="'+id+'"]');
  const coin=index=>section.locator('g.coin[data-dv-step="'+index+'"]');
  await expect(node('hardware')).toHaveAttribute('data-live-appearance','active');
  await expect(node('backend')).toHaveAttribute('data-live-appearance','done');
  await expect(node('unchanged')).toHaveAttribute('data-live-appearance','unchanged');
  await expect(coin(0)).toHaveAttribute('data-live-appearance','blocked');
  await section.locator('.schip[data-step-source="0"]').first().click();
  await expect(node('hardware')).toHaveClass(/\blit\b/);
  await expect(node('hardware')).toHaveCSS('opacity','1');
  await expect(node('backend')).toHaveCSS('opacity','0.55');
  await expect(node('unchanged')).toHaveCSS('opacity','0.55');
  await expect(coin(0)).toHaveCSS('opacity','1');
  await expect(coin(1)).toHaveCSS('opacity','0.55');
  if(skin==='aurora'){
   const board=section.locator('.board');
   await board.evaluate(el=>el.style.setProperty('--dv-dim','.8'));
   await expect(node('backend')).toHaveCSS('opacity','0.8');
   await board.evaluate(el=>el.style.removeProperty('--dv-dim'));
   await expect(node('backend')).toHaveCSS('opacity','0.55');
   await section.getByRole('button',{name:'Δ only',exact:true}).click();
   await expect(board).toHaveClass(/dv-deltaonly/);
   await expect(node('backend')).toHaveCSS('opacity','1');
   await expect(node('unchanged')).toHaveCSS('opacity','0.18');
   await section.getByRole('button',{name:'Δ only',exact:true}).click();
   await expect(node('backend')).toHaveCSS('opacity','0.55');
  }
  await section.locator('.schip[data-step-source="1"]').first().click();
  await expect(node('hardware')).toHaveCSS('opacity','0.55');
  await expect(node('backend')).toHaveCSS('opacity','1');
  await expect(coin(0)).toHaveCSS('opacity','0.55');
  await expect(coin(1)).toHaveCSS('opacity','1');
  await expect(node('hardware').locator('.card')).toHaveCSS('stroke','rgb(0, 157, 255)');
  await root.locator('.dv-live-toggle').click();
  await expect(node('hardware')).not.toHaveAttribute('data-live-appearance');
  await expect(node('hardware')).not.toHaveCSS('opacity','1');
  await expect(node('backend')).toHaveCSS('opacity','1');
  await root.locator('.dv-live-toggle').click();
  await expect(node('hardware')).toHaveCSS('opacity','0.55');
  await expect(coin(0)).toHaveCSS('opacity','0.55');
 }
});
// Render CSS colors through the browser so color-mix and alpha are measured.
async function contrast(locator,fillProperty,inkProperty,inkSelector){
 return locator.evaluate((el,{fillProperty,inkProperty,inkSelector})=>{
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');
  const rgba=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].map((v,i)=>i===3?v/255:v);};
  const mix=(top,bottom)=>top.slice(0,3).map((v,i)=>v*top[3]+bottom[i]*(1-top[3]));
  const layers=[];for(let host=el.closest('.board')||el.parentElement;host;host=host.parentElement){const c=rgba(getComputedStyle(host).backgroundColor);layers.push(c);if(c[3]===1)break;}
  let ground=[255,255,255];for(const c of layers.reverse())ground=mix(c,ground);
  const target=el.matches('g.node')?el.querySelector('.card'):el.matches('g.coin')?el.querySelector('circle'):el;
  const fill=rgba(getComputedStyle(target)[fillProperty]),back=mix(fill,ground),ink=rgba(getComputedStyle(inkSelector?el.querySelector(inkSelector):el)[inkProperty]);
  const luminance=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  const l=[luminance(ink),luminance(back)].sort((a,b)=>a-b);const tint=rgba(getComputedStyle(el).getPropertyValue('--dv-live-color'));return {ratio:(l[1]+.05)/(l[0]+.05),alpha:fill[3],back,ground,expected:ground.map((v,i)=>v*.85+tint[i]*.15),ink:ink.slice(0,3)};
 },{fillProperty,inkProperty,inkSelector});
}
test('V5 all nine skins share status backings, patterns, contrast and separate selection',async({page,server},testInfo)=>{
 const spec=fixture(),d=spec.page.sections[0].diagram;d.nodes.unchanged={title:'Existing audit',sub:'No new work'};d.nodes.uncovered={title:'Uncovered work',sub:'Ticket still needed',missingWork:true};d.rows.push(['unchanged','uncovered']);
 for(const [id,node] of [['active','hardware'],['done','backend'],['todo','todo'],['missing','uncovered'],['unchanged','unchanged']]){d.steps.push({id,nodes:[node],text:id,color:'#654321'});d.paths[0].steps.push(id);}
 d.edges.push({from:'hardware',to:'todo',label:'active'},{from:'backend',to:'unchanged',label:'done'});d.steps[3].edge='hardware->todo';d.steps[4].edge='backend->unchanged';
 d.steps[0].tone={hardware:'ok'};
 for(const skin of ['aurora','terminal','pastel','blueprint','rose','lavender','lilac','daylight','editorial']){
  spec.page.skin=skin;const root=await open(page,server,spec),section=root.locator('#section-delivery');
  const hardware=section.locator('[data-dv-node="hardware"]'),activeChip=section.locator('.schip[data-step-source="3"]').first(),activeCoin=section.locator('.coin[data-dv-step="3"]');
  await expect(hardware).toHaveAttribute('data-live-appearance','active');
  await expect(hardware.locator('.card')).toHaveCSS('stroke','rgb(0, 157, 255)');
  await expect(hardware.locator('.t1')).toHaveCSS('fill',await hardware.locator('.t2').evaluate(el=>getComputedStyle(el).fill));
  for(const label of ['.t1','.t2']){const measured=await contrast(hardware,'fill','fill',label);expect(measured.ratio,skin+' node '+label+' contrast').toBeGreaterThanOrEqual(4.5);measured.back.forEach((v,i)=>expect(Math.abs(v-measured.expected[i]),skin+' 15% node backing').toBeLessThan(1.5));}
  await expect(section.locator('[data-dv-node="backend"]>.dv-live-halo')).not.toHaveCSS('filter','none');await expect(section.locator('[data-dv-node="backend"]>.dv-live-halo')).toHaveCSS('animation-name','none');
  await expect(section.locator('.coin[data-dv-step="4"]>circle')).not.toHaveCSS('filter','none');await expect(section.locator('.coin[data-dv-step="4"]>circle')).toHaveCSS('animation-name','none');
  const nodeColors=await hardware.evaluate(el=>({ink:getComputedStyle(el.querySelector('.t1')).fill,fill:getComputedStyle(el.querySelector('.card')).fill}));
  expect(nodeColors.ink).toMatch(/^rgb\((?:0, 0, 0|255, 255, 255)\)$/);
  for(const [id,dash] of [['todo','1px, 4px'],['uncovered','6px, 4px'],['unchanged','none']])await expect(section.locator('[data-dv-node="'+id+'"] .card')).toHaveCSS('stroke-dasharray',dash);
  for(const [index,state] of [[3,'active'],[4,'done'],[5,'todo'],[6,'missing'],[7,'unchanged']]){
   const chip=section.locator('.schip[data-step-source="'+index+'"]').first();await expect(chip).toHaveAttribute('data-live-appearance',state);
   const measured=await contrast(chip,'backgroundColor','color');expect(measured.alpha).toBeCloseTo(state==='done'?.14:state==='unchanged'?.03:.15,2);expect(measured.ratio,skin+' '+state+' chip contrast').toBeGreaterThanOrEqual(4.5);
  }
  await expect(activeCoin.locator('circle')).toHaveCSS('stroke','rgb(0, 157, 255)');const coinContrast=await contrast(activeCoin,'fill','fill','text');expect(coinContrast.alpha).toBeCloseTo(.15,2);expect(coinContrast.ratio,skin+' coin numeral contrast').toBeGreaterThanOrEqual(4.5);
  const edgeLabel=section.locator('text.lbl[data-dv-edge="0"]');
  await expect(edgeLabel).toHaveCSS('opacity','1');expect((await contrast(edgeLabel,'backgroundColor','fill')).ratio,skin+' ambient edge label contrast').toBeGreaterThanOrEqual(4.5);
  await activeChip.click();await expect(activeChip).toHaveCSS('box-shadow','none');
  await expect(edgeLabel).not.toHaveClass(/\blit\b/);await expect(edgeLabel).toHaveCSS('opacity','1');expect((await contrast(edgeLabel,'backgroundColor','fill')).ratio,skin+' inactive step edge label contrast').toBeGreaterThanOrEqual(4.5);
  expect(await activeChip.evaluate(el=>getComputedStyle(el,'::after').height)).toBe('2px');
  await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');await expect(activeChip).toBeFocused();await expect(activeChip).toHaveCSS('outline-style','solid');
  for(const pill of [root.locator('[data-live-count="active"]'),root.locator('tr[data-live-ticket="HW-123"] .dv-live-state-pill')]){await expect(pill).toHaveCSS('border-color','rgb(0, 157, 255)');const measured=await contrast(pill,'backgroundColor','color');expect(measured.alpha).toBeCloseTo(.15,2);expect(measured.ratio).toBeGreaterThanOrEqual(4.5);}
  for(const text of [root.locator('.dv-live-tickets th').first(),root.locator('tr[data-live-ticket="HW-123"] .dv-live-ticket-title')])expect((await contrast(text,'backgroundColor','color')).ratio,skin+' ticket table text contrast').toBeGreaterThanOrEqual(4.5);
  const caption=section.locator('.dv-live-caption');await expect(caption).toHaveCSS('display','inline-flex');expect(await caption.evaluate(el=>el.getBoundingClientRect().width<el.parentElement.getBoundingClientRect().width*.8)).toBe(true);
  await cardClick(hardware.locator('.card'));await expect(root.locator('.dv-live-popover .dv-live-ticket-state')).toHaveAttribute('data-live-appearance','active');await page.keyboard.press('Escape');
  if(['aurora','pastel'].includes(skin))await section.screenshot({path:testInfo.outputPath('status-surfaces-'+skin+'.png')});
  await root.locator('.dv-live-toggle').click();await expect(activeChip).toHaveCSS('background-color','rgb(101, 67, 33)');await expect(hardware).not.toHaveAttribute('data-live-appearance');await root.locator('.dv-live-toggle').click();await expect(activeChip).toHaveAttribute('data-live-appearance','active');
 }
 await page.emulateMedia({reducedMotion:'no-preference'});await expect(page.locator('[data-dv-node="hardware"] .dv-live-halo').first()).toHaveCSS('animation-duration','2.6s');
 await page.emulateMedia({reducedMotion:'reduce'});await expect(page.locator('[data-dv-node="hardware"] .dv-live-halo').first()).toHaveCSS('animation-name','none');
 await page.emulateMedia({media:'print',reducedMotion:'no-preference'});await expect(page.locator('[data-dv-node="hardware"] .dv-live-halo').first()).toHaveCSS('animation-name','none');
});
test('V7 V11 authored reference menus work without provider paint',async({page,server})=>{
 const root=await open(page,server,fixture(),false);await expect(root.locator('.dv-live-badge')).toHaveCount(0);await expect(root.locator('.dv-live-toggle')).toBeHidden();
 await root.locator('#section-delivery [data-dv-node="firmware"] .nrefs-trigger').click();const menu=root.locator('.node-link-menu:visible');await expect(menu).toContainText('Tickets');await expect(menu.getByRole('link',{name:'FW-45',exact:false})).toHaveAttribute('href','https://acme.atlassian.net/browse/FW-45');await expect(menu.getByRole('link',{name:'https://github.com/acme/firmware/pull/88',exact:false})).toHaveAttribute('href','https://github.com/acme/firmware/pull/88');
});
test('V11 a page without tickets has no Live control markup',async({page,server})=>{
 const spec=JSON.parse(await readFile(path.join(repo,'examples/step-colors/step-colors.spec.json')));const root=await open(page,server,spec,false);await expect(root.locator('.dv-live-toggle,.dv-live-badge,.dv-live-note,.dv-live-updated')).toHaveCount(0);
});

/* Story contract matrix S1–S8:
 S1 built story and embedded data; S2 opt-in hash, provider priority and fallback;
 S3 manual/automatic days and reduced motion; S4 dependency waiting (#765: ticket -> ticket from Jira links and authored pairs, tone from the direct upstream; edges propagate nothing);
 S5 ambient/step blocked break + packet suppression/clearing; S6 skin/print tag + popover;
 S7 docs: unit gate; S8 workbench excluded: unit/diff gate. Desktop reader only.
*/
async function openStory(page,server,hash='#live=demo'){
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 // Exercise the production runtime rebuilt by global setup, keeping the
 // authored example and its timeline. The checked-in export can be older.
 const out=path.join(server.root,'story-live.html');
 execFileSync('python3',[path.join(repo,'tools/inject.py'),path.join(repo,'examples/live-status/live-status.spec.json'),path.join(repo,'template/flowview.html'),out,'--timeline',path.join(repo,'examples/live-status/live-status.timeline.json')]);
 await page.goto(server.origin+'/story-live.html'+hash);return page.locator('#docview');
}
test('S1 S2 S3 S4 S5 S6 built demo plays the story through blockers to completion',async({page,server})=>{
 const root=await openStory(page,server),next=root.getByRole('button',{name:'Next day',exact:true});await expect(next).toBeVisible();
 const spec=await page.locator('#flowspec').evaluate(el=>JSON.parse(el.textContent));const d=spec.page.sections[0].diagram;
 expect(spec.page.title).toBe('Doorbell Delivery Live Status');expect(Object.keys(d.nodes)).toHaveLength(6);expect(d.edges).toHaveLength(5);expect(d.steps).toHaveLength(7);
 const timeline=await page.locator('#live-timeline').evaluate(el=>JSON.parse(el.textContent));expect(timeline.days).toHaveLength(12);
 await expect(root.locator('.dv-live-note')).toHaveText('Day 1 — kickoff');await expect(root.locator('.pt-live-status').getByRole('button',{name:/^(Play|Pause)$/})).toHaveCount(0);
 const edge=root.locator('path.edge[data-dv-edge="0"]'),node=id=>root.locator('g.node[data-dv-node="'+id+'"]');
 await expect(edge).toHaveClass(/dv-live-todo/);await expect(edge).toHaveCSS('stroke-dasharray','5px, 5px');
 const edgeDots=()=>root.locator('circle.pkt').filter({has:page.locator('mpath[href$="-e0"]')});
 expect(await edgeDots().count()).toBeGreaterThan(0);for(const dot of await edgeDots().all())await expect(dot).toHaveCSS('display','none');
 for(let day=2;day<=4;day++){await next.click();await expect(root.locator('.dv-live-note')).toContainText('Day '+day+' —');}
 await expect(edge).toHaveClass(/dv-live-blocked/);const failure=root.locator('g.comm-failure[data-dv-edge="0"]');await expect(failure).toHaveCount(1);await expect(failure).toHaveAttribute('aria-label',/Not sent:.*HW-124/);await expect(failure.locator('text')).toHaveCount(0);
 // FW-46 (on the controller) is blocked by HW-124 in Jira: red waiting on an active carrier. Nothing is inferred from the press edge's direction.
 await expect(node('mcu')).toHaveClass(/dv-live-waiting/);await expect(node('mcu')).toHaveClass(/dv-live-active/);await expect(node('mcu')).toHaveAttribute('data-dv-live-waiting-on','HW-124');await expect(node('mcu')).toHaveAttribute('data-dv-live-waiting-tone','red');await expect(node('button')).not.toHaveClass(/dv-live-waiting/);
 await expect(node('ingest')).toHaveClass(/dv-live-waiting/);await expect(node('ingest')).toHaveAttribute('data-dv-live-waiting-tone','grey');await expect(node('ingest')).toHaveAttribute('data-dv-live-waiting-on','FW-45');
 await expect(node('mcu').locator('.dv-live-waiting-tag')).toHaveCount(0);await expect(root.locator('svg .dv-live-waiting-icon')).toHaveCount(0);await node('mcu').locator('.card').press('Enter');await expect(root.locator('.dv-live-popover .dv-live-waiting-detail')).toHaveText('Waiting on HW-124 · blocked');await expect(root.locator('.dv-live-popover .dv-live-waiting-chain')).toHaveText('HW-124 holds FW-46');await page.keyboard.press('Escape');
 for(const skin of ['aurora','terminal','pastel','blueprint','rose','lavender','lilac','daylight','editorial']){await page.evaluate(s=>window.dvSetSkin(s),skin);await expect(node('mcu').locator('.card')).toHaveCSS('stroke',statusLine('blocked'));await expect(node('mcu').locator('.card')).toHaveCSS('stroke-dasharray','5px, 5px');await expect(node('mcu').locator('.dv-live-halo'),skin+' red waiting halo').toHaveCSS('stroke',statusLine('blocked'));await expect(node('ingest').locator('.card'),skin+' grey waiting card').toHaveCSS('stroke',statusLine('todo'));}
 await page.emulateMedia({media:'print'});await expect(node('mcu').locator('.card')).toHaveCSS('stroke',statusLine('blocked'));await expect(node('mcu').locator('.dv-live-halo')).toHaveCSS('animation-name','none');await page.emulateMedia({media:'screen'});
 await root.locator('.schip[data-step-source="0"]').first().click();await expect(failure).toHaveCount(1);await expect(failure).toBeVisible();
 for(let day=5;day<=12;day++){
  await next.click();await expect(root.locator('.dv-live-note')).toContainText('Day '+day+' —');
  if(day===6){await expect(node('app')).toHaveClass(/dv-live-missing/);await expect(root.locator('g.comm-failure[data-dv-edge="4"]')).toHaveCount(0);}
  // Day 7: HW-124 is unblocked but unfinished, so FW-46 still waits, now grey. Day 8: FW-46 is active and nothing waits.
  if(day===7){await expect(root.locator('g.comm-failure')).toHaveCount(0);await expect(node('mcu')).toHaveClass(/dv-live-waiting/);await expect(node('mcu')).toHaveAttribute('data-dv-live-waiting-tone','grey');await expect(node('mcu').locator('.card')).toHaveCSS('stroke',statusLine('todo'));}
  if(day===8)await expect(root.locator('.dv-live-waiting')).toHaveCount(0);
  if(day===9){await expect(node('chime')).toHaveClass(/dv-live-done/);await expect(node('chime')).not.toHaveClass(/dv-live-waiting/);}
 }
 await expect(root.locator('.dv-live-waiting')).toHaveCount(0);await expect(root.locator('g.node.dv-live-done')).toHaveCount(6);await expect(root.locator('path.edge.dv-live-done')).toHaveCount(5);await expect(next).toBeDisabled();
 // Existing reduced-motion and step-mode rules also hide ordinary packets.
 await page.emulateMedia({reducedMotion:'no-preference'});await root.getByRole('button',{name:'Ambient',exact:true}).click();
 for(const dot of await edgeDots().all())await expect(dot).not.toHaveCSS('display','none');
});
/* Over time on the demo (#929, PR 1 of 3). Node coverage in tests/live-status.test.js (OT1-OT13) holds the rows a real
   page cannot show here: change pulses (this page uses reduced motion), stale marks, Edit and imported carriers.
| row | fixture | assertion (scoped) | rejects |
|---|---|---|---|
| O1 | demo on Day 4 | one Over time button, no slider and no history row before the click; slider starts on the demo's current day, row names both ends and says other columns show today | a slider that is always on; a row that opens on another day |
| O2 | arrow keys, Home, End and a real pointer click on the slider | edge, coin, Tickets State, counts, ring and blockers follow each whole day and the slider keeps focus | a control that needs a mouse; fractional days |
| O3 | UX-90 is created on Day 8 (#1012) | before Day 8 its row keeps its title, State reads missing, the story total stays 8, and it is not a blocker | dropping a ticket that does not exist yet; a neutral look that hides the gap; a gap counted as a blocker |
| O4 | Activity on Day 4 | Activity text is identical after every slider move and after returning to Live | moving days through live evidence |
| O5 | Next day on a past day | Next day continues from the slider's day, the slider follows, and Live stays on the day Next day reached | a second day cursor for Next day |
| O6 | Live from a past day | returns to the player's day, removes the row and moves the highlight back to Live | leaving the board on the past day |
| O7 | fetch and XHR listener; embedded spec text | no request and an unchanged embedded spec after the whole flow | a demo that reaches the network or edits the spec |
| O8 | fallback page without a timeline | Over time offers the four synthesized days | an embedded-timeline-only button |
| O10 | Day 4 with long header text, each theme | Live and Over time are the two buttons of their own header row (#1131), with nothing between them; the selected one has a fill the other lacks; Over time's fill differs from Live's; the slider row is tinted | Over time wrapping to a new line; a mode only the label reveals |
| O9 | demo on Over time | `<` and `>` are on the slider's row, step one whole day, move the demo's own day and are disabled at each end | large word buttons elsewhere; a slider-only step that Live forgets |
| O11 | very long status text, then a blocker (#986, #1162) | Live, Over time, the First blocker slot and Next day keep their exact box; the long text wraps in full (the content below may move down for it) and the content below returns to its top with short text | dynamic text or a popping button moving static controls; status text cut off |
*/
test('O1 O2 O3 O4 O5 O6 O7 demo Over time moves through days without changing anything but status',async({page,server})=>{
 const requests=[];page.on('request',request=>{if(['fetch','xhr'].includes(request.resourceType()))requests.push(request.url());});
 const root=await openStory(page,server),panel=root.locator('.pt-live-status'),next=panel.getByRole('button',{name:'Next day',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true}),live=panel.getByRole('button',{name:'Live',exact:true}),slider=panel.getByRole('slider',{name:'Day',exact:true}),row=panel.locator('.dv-live-over-time-row');
 const spec=await page.locator('#flowspec').textContent(),edge=root.locator('path.edge[data-dv-edge="0"]'),coin=root.locator('g.coin[data-dv-step="0"]').first(),ticket=key=>panel.locator('tr[data-live-ticket="'+key+'"]'),state=key=>ticket(key).locator('td').nth(2).locator('.dv-live-state-pill'),progress=panel.locator('.dv-live-epic-progress'),completion=panel.locator('.dv-live-completion'),note=panel.locator('.dv-live-note'),activity=()=>panel.locator('.dv-live-activity-entry').allTextContents();
 for(let day=2;day<=4;day++){await next.click();await expect(note).toContainText('Day '+day+' —');}
 // O1. Contrasting precondition: Day 4 has a blocker, no slider, and UX-90 is not on the board yet.
 await expect(edge).toHaveClass(/dv-live-blocked/);await expect(overTime).toHaveCount(1);await expect(overTime).toHaveAttribute('aria-pressed','false');await expect(live).toHaveAttribute('aria-pressed','true');await expect(slider).toHaveCount(0);await expect(row).toHaveCount(0);await expect(ticket('UX-90')).toHaveCount(0);await expect(panel.locator('.dv-live-blocker')).toHaveCount(1);
 const before=await activity();expect(before.length).toBeGreaterThan(0);
 await overTime.click();await expect(overTime).toHaveAttribute('aria-pressed','true');await expect(live).toHaveAttribute('aria-pressed','false');await expect(slider).toHaveValue('3');await expect(slider).toHaveAttribute('min','0');await expect(slider).toHaveAttribute('max','11');await expect(slider).toHaveAttribute('step','1');
 await expect(row.locator('.dv-live-over-time-end')).toHaveText(['Day 1','Day 12']);await expect(row.locator('.dv-live-over-time-note')).toHaveText('Status as of Day 4 — signal blocker · other columns show today');await expect(row).toBeVisible();
 // #1082: TODAY only when the day's date is today; the shipped demo's dates (2026-10-20 to 2026-10-31) are past, so its heading shows the day's label.
 const heading=row.locator('.dv-live-over-time-day');await expect(heading).toHaveText('Day 4 — signal blocker');await expect(row.locator('.dv-live-over-time-date')).toBeHidden();
 const fontSize=locator=>locator.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));expect(await fontSize(heading),'the day is the most prominent text, at least the epic key size').toBeGreaterThanOrEqual(await fontSize(panel.locator('.dv-live-epic-key').first()));
 // O2 O3. Keyboard back to Day 1.
 await slider.focus();for(const value of ['2','1','0']){await page.keyboard.press('ArrowLeft');await expect(slider).toHaveValue(value);await expect(slider).toBeFocused();}
 await expect(note).toHaveText('Day 1 — kickoff');await expect(slider).toHaveAttribute('aria-valuetext','Day 1 — kickoff');await expect(heading).toHaveText('Day 1 — kickoff');await expect(edge).toHaveClass(/dv-live-todo/);await expect(edge).not.toHaveClass(/dv-live-blocked/);await expect(coin).toHaveClass(/dv-live-todo/);
 await expect(panel.locator('[data-live-count="todo"]')).toHaveText('todo 7');await expect(panel.locator('[data-live-count="blocked"]')).toBeHidden();await expect(panel.locator('[data-live-count="missing"]')).toHaveText('missing 1');await expect(panel.locator('.dv-live-blocker')).toHaveCount(0);await expect(state('HW-124')).toHaveText('todo');
 await expect(state('UX-90')).toHaveText('missing');await expect(state('UX-90')).toHaveClass(/dv-live-missing/);await expect(ticket('UX-90').locator('.dv-live-ticket-title')).toHaveText('Alert sound setting');await expect(progress).toHaveText('0 of 8 stories done · 7 of 8 on diagram');await expect(completion).toContainText('0/11');await expect(panel.getByRole('button',{name:'No blockers',exact:true})).toBeDisabled();
 expect(await activity(),'O4 Day 1').toEqual(before);
 // O2. End, Home and a real pointer click at the right end.
 await page.keyboard.press('End');await expect(slider).toHaveValue('11');await expect(note).toHaveText('Day 12 — delivery complete');await expect(edge).toHaveClass(/dv-live-done/);await expect(coin).toHaveClass(/dv-live-done/);await expect(state('UX-90')).toHaveText('done');await expect(progress).toHaveText('8 of 8 stories done · 7 of 8 on diagram');await expect(completion).toContainText('11/11');
 await page.keyboard.press('Home');await expect(slider).toHaveValue('0');await expect(edge).toHaveClass(/dv-live-todo/);
 const box=await slider.boundingBox();await page.mouse.click(box.x+box.width-1,box.y+box.height/2);await expect(slider).toHaveValue('11');await expect(state('HW-124')).toHaveText('done');
 await page.mouse.click(box.x+1,box.y+box.height/2);await expect(slider).toHaveValue('0');
 expect(await activity(),'O4 after pointer moves').toEqual(before);
 // O6. Live returns to the player's day, not the slider's.
 await live.click();await expect(row).toHaveCount(0);await expect(slider).toHaveCount(0);await expect(overTime).toHaveAttribute('aria-pressed','false');await expect(live).toHaveAttribute('aria-pressed','true');await expect(note).toContainText('Day 4 —');await expect(edge).toHaveClass(/dv-live-blocked/);await expect(ticket('UX-90')).toHaveCount(0);await expect(panel.locator('.dv-live-blocker')).toHaveCount(1);
 expect(await activity(),'O4 Live with no player move').toEqual(before);
 // O5. Next day shares the slider's day: Day 2 → Day 3, then on to Day 5, which Live keeps.
 await overTime.click();await expect(slider).toHaveValue('3');await slider.focus();await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');await expect(slider).toHaveValue('1');await expect(note).toHaveText('Day 2 — hardware starts');
 await next.click();await expect(slider).toHaveValue('2');await expect(note).toHaveText('Day 3 — firmware starts');await expect(heading).toHaveText('Day 3 — firmware starts');await expect(state('HW-124')).toHaveText('active');await expect(overTime).toHaveAttribute('aria-pressed','true');expect(await activity(),'O4 Next day on a past day').toEqual(before);
 for(const value of ['3','4']){await next.click();await expect(slider).toHaveValue(value);}await expect(note).toContainText('Day 5 —');
 await live.click();await expect(note).toContainText('Day 5 —');await expect(state('BE-67')).toHaveText('active');await expect(panel.locator('.dv-live-activity')).toContainText('BE-67 · todo → active');
 expect(requests,'O7 no network').toEqual([]);expect(await page.locator('#flowspec').textContent(),'O7 spec').toBe(spec);
});
test('O10 Live and Over time sit first on one row and the selected one is filled in every theme',async({page,server})=>{
 const root=await openStory(page,server),panel=root.locator('.pt-live-status'),next=panel.getByRole('button',{name:'Next day',exact:true}),live=panel.getByRole('button',{name:'Live',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true}),row=panel.locator('.dv-live-over-time-row'),fill=button=>button.evaluate(el=>getComputedStyle(el).backgroundColor);
 for(let day=2;day<=4;day++)await next.click();await expect(panel.locator('.dv-live-note')).toContainText('Day 4 —');
 const names=await panel.locator('.dv-live-time .reader-button').evaluateAll(els=>els.filter(el=>el.getClientRects().length).map(el=>el.textContent.trim()));expect(names).toEqual(['Live','Over time']);
 const a=await live.boundingBox(),b=await overTime.boundingBox();expect(b.y).toBe(a.y);expect(b.x-(a.x+a.width)).toBeGreaterThanOrEqual(0);expect(b.x-(a.x+a.width)).toBeLessThanOrEqual(8);
 for(const skin of ['aurora','terminal','pastel','blueprint','rose','lavender','lilac','daylight','editorial']){
  // Colors animate between themes and between states: wait until an unselected button reads like the next day button, which never changes state here.
  await page.evaluate(s=>window.dvSetSkin(s),skin);await panel.locator('.dv-live-epic').hover();
  await expect.poll(async()=>await fill(overTime)===await fill(next),{message:skin+' Over time starts unselected'}).toBe(true);
  const plain=await fill(next),selected=await fill(live);expect(selected,skin+' Live is filled').not.toBe(plain);
  await overTime.click();await expect(overTime).toHaveAttribute('aria-pressed','true');await panel.locator('.dv-live-epic').hover();
  await expect.poll(()=>fill(overTime),{message:skin+' Over time is amber'}).toBe('rgb(245, 165, 36)');await expect.poll(()=>fill(live),{message:skin+' Live goes quiet'}).toBe(plain);expect('rgb(245, 165, 36)',skin+' Over time differs from Live').not.toBe(selected);
  expect(await fill(row),skin+' the slider row is tinted').not.toBe('rgba(0, 0, 0, 0)');
  await live.click();await expect(live).toHaveAttribute('aria-pressed','true');await expect(row).toHaveCount(0);
 }
});
test('O8 a demo page without a timeline offers the four synthesized days',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 const spec=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8')),file=path.join(server.root,'fallback-over.json'),out=path.join(server.root,'fallback-over.html');await writeFile(file,JSON.stringify(spec));execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);await page.goto(server.origin+'/fallback-over.html#live=demo');
 const panel=page.locator('#docview .pt-live-status'),slider=panel.getByRole('slider',{name:'Day',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true});await expect(overTime).toHaveCount(1);await overTime.click();await expect(slider).toHaveValue('0');await expect(slider).toHaveAttribute('max','3');await slider.focus();await page.keyboard.press('End');await expect(panel.locator('.dv-live-note')).toContainText('Day 4 — delivery complete');await expect(page.locator('#docview path.edge').first()).toHaveClass(/dv-live-done/);
});
test('O9 the < and > buttons sit on the slider row, step one day and stop at each end',async({page,server})=>{
 const root=await openStory(page,server),panel=root.locator('.pt-live-status'),note=panel.locator('.dv-live-note'),slider=panel.getByRole('slider',{name:'Day',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true}),live=panel.getByRole('button',{name:'Live',exact:true}),prev=panel.getByRole('button',{name:'Previous day',exact:true}),next=panel.getByRole('button',{name:'Next day',exact:true}),middle=async locator=>{const box=await locator.boundingBox();return box.y+box.height/2;};
 await expect(prev).toHaveText('<');await expect(next).toHaveText('>');await overTime.click();await expect(slider).toHaveValue('0');await expect(prev).toBeDisabled();await expect(next).toBeEnabled();
 expect(Math.abs(await middle(prev)-await middle(slider))).toBeLessThanOrEqual(2);expect(Math.abs(await middle(next)-await middle(slider))).toBeLessThanOrEqual(2);
 await next.click();await next.click();await expect(slider).toHaveValue('2');await expect(note).toContainText('Day 3');await prev.click();await expect(slider).toHaveValue('1');await expect(note).toContainText('Day 2');
 // The buttons move the demo's own day, so Live stays there.
 await live.click();await expect(slider).toHaveCount(0);await expect(note).toContainText('Day 2');
 await overTime.click();await slider.focus();await page.keyboard.press('End');await expect(slider).toHaveValue('11');await expect(next).toBeDisabled();await expect(prev).toBeEnabled();
});
test('O11 buttons and the content below them stay in place when status text grows, a blocker appears or the day changes',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 const timeline=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.timeline.json'),'utf8'));timeline.days[1].label='Day 2 — '+'a very long status message that must not move anything on this panel '.repeat(6);
 const file=path.join(server.root,'long-status.timeline.json'),out=path.join(server.root,'long-status.html');await writeFile(file,JSON.stringify(timeline));
 // The shipped board: its Standard View (default) with the Status controls tile hidden, so the controls are in Epic status.
 execFileSync('python3',[path.join(repo,'tools/inject.py'),path.join(repo,'examples/live-status/live-status.spec.json'),path.join(repo,'template/flowview.html'),out,'--timeline',file]);await page.goto(server.origin+'/long-status.html#live=demo');
 const panel=page.locator('#docview .pt-live-status'),live=panel.getByRole('button',{name:'Live',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true}),slot=panel.locator('.dv-live-first'),next=panel.getByRole('button',{name:'Next day',exact:true}),status=panel.locator('.dv-live-status'),epic=panel.locator('.dv-live-epic');
 await expect(page.locator('#docview .pwidget.pt-status-controls'),'guard: the Standard View hides the Status controls panel').toBeHidden();
 // statusTop/statusHeight: the status text row; epicGap: the space from its bottom to the epic box below it.
 const places=async()=>{const out={};for(const [name,item] of Object.entries({live,overTime,slot,next})){const box=await item.boundingBox();out[name]=[box.x,box.y,box.width,box.height];}
  const text=await status.boundingBox(),below=await epic.boundingBox();out.statusTop=text.y;out.statusHeight=text.height;out.epicGap=below.y-(text.y+text.height);out.epicTop=below.y;return out;};
 const fixed=({live,overTime,slot,next,statusTop,epicGap})=>({live,overTime,slot,next,statusTop,epicGap});
 await expect(slot).toHaveText('No blockers');await expect(slot).toBeDisabled();const before=await places();
 await next.click();await expect(status).toHaveAttribute('title',/very long status message/);
 // #1162: long status text wraps in full below the buttons, which keep their place; only the content below moves down.
 const grown=await places();expect(fixed(grown),'long status text').toEqual(fixed(before));expect(grown.epicTop).toBeGreaterThan(before.epicTop);
 expect(await status.locator('.dv-live-note').evaluate(el=>el.scrollWidth<=el.clientWidth),'the long note is shown in full').toBe(true);
 /* A blocker appearing moves no button and adds no space. #1486: on the shipped board the Standard page is narrower
    (its two Views open the Contents sidebar), and Day 4's status line ("Day 4 — signal blocker") wraps where Day 1's
    fits; that text height is the only change allowed, so the epic box keeps its gap below the status text. */
 await next.click();await next.click();await expect(slot).toHaveText('First blocker');await expect(slot).toBeEnabled();
 const blocked=await places();expect(fixed(blocked),'a blocker appears').toEqual(fixed(before));
 expect(blocked.epicTop-before.epicTop,'the content below moves only by the status text\'s own growth').toBeCloseTo(blocked.statusHeight-before.statusHeight,1);
 // Every count chip lies inside the counts strip (#1162: the strip wraps, so none is clipped).
 expect(await panel.locator('.dv-live-counts').evaluate(strip=>{const r=strip.getBoundingClientRect();const chips=[...strip.querySelectorAll('[data-live-count]')].filter(el=>el.getClientRects().length);return chips.length>0 && chips.every(el=>{const b=el.getBoundingClientRect();return b.left>=r.left-1 && b.right<=r.right+1 && b.top>=r.top-1 && b.bottom<=r.bottom+1;});}),'every count chip lies inside the counts strip').toBe(true);
});
// #1131: the Status panel header (Jira | Trace, Metrics overlay; Live | Over time; the day row) is shared by both views.
test('Over time from the Trace view keeps the Trace view and shows the day',async({page,server})=>{
 const root=await openStory(page,server),panel=root.locator('.pt-live-status'),trace=panel.getByRole('button',{name:/^Trace/}),live=panel.getByRole('button',{name:'Live',exact:true}),overTime=panel.getByRole('button',{name:'Over time',exact:true}),slider=panel.getByRole('slider',{name:'Day',exact:true}),row=panel.locator('.dv-live-over-time-row'),day=row.locator('.dv-live-over-time-day'),view=panel.locator('.dv-live-trace');
 await demoDay(root,4);await trace.click();await expect(trace).toHaveAttribute('aria-pressed','true');await expect(view).toBeVisible();await expect(panel.locator('table.dv-live-tickets')).toHaveCount(0);
 await expect(live).toBeVisible();await expect(overTime).toBeVisible();await expect(live).toHaveAttribute('aria-pressed','true');await expect(row).toHaveCount(0);
 await expect(panel.getByRole('switch',{name:'Metrics overlay',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'Enable traces',exact:true})).toHaveCount(0);
 await overTime.click();await expect(overTime).toHaveAttribute('aria-pressed','true');await expect(live).toHaveAttribute('aria-pressed','false');
 await expect(trace).toHaveAttribute('aria-pressed','true');await expect(view).toBeVisible();await expect(panel.locator('table.dv-live-tickets')).toHaveCount(0);
 await expect(row).toBeVisible();await expect(slider).toHaveValue('3');await expect(day).toHaveText('Day 4 — signal blocker');
 await row.getByRole('button',{name:'Previous day',exact:true}).click();await expect(slider).toHaveValue('2');await expect(day).toHaveText(/^Day 3 /);await expect(trace).toHaveAttribute('aria-pressed','true');
 await live.click();await expect(row).toHaveCount(0);await expect(live).toHaveAttribute('aria-pressed','true');await expect(trace).toHaveAttribute('aria-pressed','true');await expect(view).toBeVisible();
});
// #1162: status notes wrap in full instead of ending in an ellipsis, and First blocker sits at the right end of the counts row.
// Each runs at the default panel and at the 480 px minimum desktop panel.
async function storyWithCtl(page,server,width){
 await page.addInitScript(()=>{window.flowviewBooted=ctl=>{window.ctl=ctl;};});
 const root=await openStory(page,server),panel=root.locator('.pt-live-status');await page.waitForFunction(()=>!!window.ctl);
 if(width)await panel.evaluate((el,w)=>{el.style.setProperty('width',w+'px','important');el.style.setProperty('max-width',w+'px','important');el.style.boxSizing='border-box';},width);
 return {root,panel};
}
const LONG_NOTE='Grafana query rate failed: upstream timeout after 30 s on the shared Prometheus data source; retry later or check the connector settings.';
for(const width of [null,480]){
 test('#1162 First blocker sits at the right end of the counts row'+(width?' in a '+width+' px panel':''),async({page,server})=>{
  const {root,panel}=await storyWithCtl(page,server,width),first=panel.locator('.dv-live-first'),counts=panel.getByRole('region',{name:'Status counts',exact:true});
  if(width)expect((await panel.boundingBox()).width).toBeCloseTo(width,0);
  await demoDay(root,4);await expect(first).toHaveText('First blocker');await expect(counts).toBeVisible();
  // Six count pills: every one shows in full (the counts wrap), First blocker keeps the row's top right.
  await page.evaluate(()=>window.ctl.liveStatus.apply({'HW-123':{state:'todo'},'HW-124':{state:'active'},'FW-45':{state:'testing'},'FW-46':{state:'done'},'BE-67':{state:'blocked'},'BE-68':{state:'missing'}}));
  await expect(counts.locator('[data-live-count]:visible')).toHaveCount(6);
  const check=async label=>{
   const head=await panel.locator('.dv-live-head').boundingBox(),slot=await first.boundingBox(),strip=await counts.boundingBox();
   expect(Math.abs(slot.y-strip.y),label+': First blocker shares the counts row top').toBeLessThanOrEqual(2);
   expect(Math.abs(head.x+head.width-(slot.x+slot.width)),label+': at its right end').toBeLessThanOrEqual(2);
   for(const pill of await counts.locator('[data-live-count]:visible').all()){
    const b=await pill.boundingBox(),name=label+': '+await pill.textContent();
    expect(b.x>=strip.x-1 && b.x+b.width<=strip.x+strip.width+1 && b.y>=strip.y-1 && b.y+b.height<=strip.y+strip.height+1,name+' lies inside the counts strip').toBe(true);
    expect(b.x+b.width<=slot.x,name+' stays left of First blocker').toBe(true);
   }
   expect(await counts.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight),label+': nothing in the strip is clipped').toBe(true);
  };
  await check('counts only');const placed=await first.boundingBox();
  await page.evaluate(()=>window.ctl.liveStatus.action('Allow Jira',()=>{}));await expect(panel.getByRole('button',{name:'Allow Jira',exact:true})).toBeVisible();await check('with an action beside it');
  expect(await first.boundingBox(),'an action appearing does not move First blocker').toEqual(placed);
 });
 test('#1162 long status notes wrap in full in both status lines'+(width?' in a '+width+' px panel':''),async({page,server})=>{
  const {root,panel}=await storyWithCtl(page,server,width);await demoDay(root,4);
  await page.evaluate(note=>{window.ctl.telemetry.setAvailable(false,note+' '+note);window.ctl.liveStatus.note(note+' '+note,'warn');},LONG_NOTE);
  for(const [name,text] of [['metrics line',panel.locator('.dv-live-status .dv-live-metrics-connection > span')],['Jira status note',panel.locator('.dv-live-status .dv-live-note')]]){
   await expect(text,name).toContainText('connector settings.');
   const m=await text.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth,height:el.getBoundingClientRect().height}));
   expect(m.scroll,name+' shows its full text').toBeLessThanOrEqual(m.client);expect(m.height,name+' wraps onto more than one line').toBeGreaterThan(24);
  }
 });
}
// #1162 / #986: the Metrics line wraps, so each view draws it below its button rows; a changing note moves no button or slider
// in the header, the Jira counts row (provider action, First blocker) or the Trace controls row (action, Show on diagram).
for(const width of [null,480])test('#1162 a changing Metrics note moves no button or slider in either view, Live or Over time'+(width?' in a '+width+' px panel':''),async({page,server})=>{
 const {root,panel}=await storyWithCtl(page,server,width);await demoDay(root,4);
 await page.evaluate(()=>window.ctl.liveStatus.action('Allow Jira',()=>{}));
 const button=name=>panel.getByRole('button',{name,exact:true}),jira=button('Jira'),trace=panel.getByRole('button',{name:/^Trace/}),line=panel.locator('.dv-live-metrics-connection');
 const notes=['Short note.',LONG_NOTE+' '+LONG_NOTE,'',LONG_NOTE];
 for(const view of ['jira','trace'])for(const mode of ['live','over']){
  await (view==='jira'?jira:trace).click();
  // Live from a past day returns to today; Over time opens the day row. A click on the selected Live would turn colors off.
  if((await button('Over time').getAttribute('aria-pressed')==='true')!==(mode==='over'))await (mode==='live'?button('Live'):button('Over time')).click();
  await expect(button('Over time')).toHaveAttribute('aria-pressed',String(mode==='over'));
  const items={live:button('Live'),overTime:button('Over time'),action:button('Allow Jira')};
  // The demo's Live day buttons belong to the Jira view; Over time's day row shows in both views.
  if(view==='jira' || mode==='over'){items.previous=button('Previous day');items.next=button('Next day');}
  if(mode==='over')items.slider=panel.getByRole('slider',{name:'Day',exact:true});
  // #1173: Show on diagram waits for a shown trace, and this demo shows none, so the Trace controls row holds the action.
  if(view==='jira')items.first=panel.locator('.dv-live-first');else await expect(button('Show on diagram')).toHaveCount(0);
  const places=async()=>{const out={};for(const [name,item] of Object.entries(items)){await expect(item,view+' '+mode+' '+name).toBeVisible();const box=await item.boundingBox();out[name]=[box.x,box.y,box.width,box.height];}return out;};
  await page.evaluate(value=>window.ctl.telemetry.setAvailable(false,value),notes[0]);await expect(line).toContainText(notes[0]);const before=await places();
  for(const note of notes.slice(1)){
   await page.evaluate(value=>window.ctl.telemetry.setAvailable(false,value),note);
   if(note)await expect(line).toContainText(note.slice(0,12));else await expect(line).toBeHidden();
   expect.soft(await places(),view+' '+mode+', note: '+(note.slice(0,24) || '(none)')).toEqual(before);
  }
 }
});
test('S4 waiting follows ticket dependencies from the provider and the authored pairs, never the edges',async({page,server})=>{
 await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>Object.fromEntries(refs.tickets.map(key=>[key,Object.assign({state:key==='HW-123'?'blocked':key==='FW-45'?'done':'todo'},key==='FW-46'?{dependsOn:[{key:'HW-123',source:'jira',linkType:'is blocked by'}]}:{})]))};});
 const root=await openStory(page,server,''),node=id=>root.locator('g.node[data-dv-node="'+id+'"]');
 await expect(node('button')).toHaveClass(/dv-live-blocked/);
 // The controller carries FW-45 (done) and FW-46 (todo, blocked by HW-123): active rollup, red waiting, rose preset.
 await expect(node('mcu')).toHaveClass(/dv-live-active/);await expect(node('mcu')).toHaveClass(/dv-live-waiting/);await expect(node('mcu')).toHaveAttribute('data-dv-live-waiting-on','HW-123');await expect(node('mcu')).toHaveAttribute('data-dv-live-waiting-tone','red');await expect(node('mcu')).toHaveClass(/\bns-rose\b/);
 // Ingest sits downstream of the blocked button by data flow only: no dependency, no waiting.
 await expect(node('ingest')).toHaveClass(/dv-live-todo/);await expect(node('ingest')).not.toHaveClass(/dv-live-waiting/);await expect(node('ingest')).not.toHaveAttribute('data-dv-live-waiting-on',/./);
 // The authored pair UX-89 -> BE-68 (both todo) paints the app and the push edge grey.
 await expect(node('app')).toHaveClass(/dv-live-waiting/);await expect(node('app')).toHaveAttribute('data-dv-live-waiting-tone','grey');await expect(node('app')).toHaveClass(/\bns-slate\b/);await expect(node('app')).toHaveAttribute('data-dv-live-waiting-on','BE-68');
 await expect(root.locator('path.edge[data-dv-edge="4"]')).toHaveClass(/dv-live-waiting/);await expect(root.locator('path.edge[data-dv-edge="4"]')).toHaveAttribute('data-dv-live-waiting-tone','grey');
 const panel=root.locator('.pt-live-status');await expect(panel.locator('.dv-live-suggest')).toHaveText('1 authored dependency (UX-89 → BE-68) has no Jira link. Suggest link in Jira');
 const dep=panel.locator('tr[data-live-ticket="FW-46"] .dv-live-dep');await expect(dep).toHaveAttribute('data-tone','red');await expect(dep.locator('.dv-live-dep-key')).toHaveText('HW-123');await expect(dep.locator('svg[data-icon="alarm"]')).toHaveCount(1);
 await expect(panel.locator('tr[data-live-ticket="UX-89"] .dv-live-dep svg[data-icon="hand"]')).toHaveCount(1);await expect(panel.locator('tr[data-live-ticket="UX-89"] .dv-live-dep')).toHaveAttribute('title','needs the push payload contract');
});
test('S2 S3 without hash there are no demo controls or live classes',async({page,server})=>{
 const root=await openStory(page,server,'');await expect(root.locator('.dv-live-demo')).toHaveCount(0);await expect(root.getByRole('button',{name:'Over time',exact:true})).toHaveCount(0);await expect(root.locator('.dv-live-badge,.dv-live-waiting,.dv-live-todo')).toHaveCount(0);
});
test('S2 host provider takes precedence over the demo hash',async({page,server})=>{
 await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>Object.fromEntries(refs.tickets.map(key=>[key,{state:'done'}]))};});const root=await openStory(page,server);await expect(root.locator('path.edge').first()).toHaveClass(/dv-live-done/);await expect(root.locator('.dv-live-demo')).toHaveCount(0);await expect(root.getByRole('button',{name:'Over time',exact:true})).toHaveCount(0);
});
test('S2 S3 fallback demo stays on its day until a step button moves it',async({page,server})=>{
 await page.clock.install();await page.emulateMedia({reducedMotion:'no-preference'});await page.setViewportSize({width:1440,height:1000});
 const spec={page:{title:'Fallback',sections:[{diagram:{nodes:{a:{title:'A',tickets:['AA-1']},b:{title:'B',tickets:['BB-1']}},rows:[['a','b']],edges:[{from:'a',to:'b'}]}}]}};
 spec.page.sections[0].diagram.panels=[{id:'status',type:'live-status',title:'Live status'}];
 const file=path.join(server.root,'fallback.json'),out=path.join(server.root,'fallback.html');await writeFile(file,JSON.stringify(spec));execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);await page.goto(server.origin+'/fallback.html#live=demo');const root=page.locator('#docview'),demo=root.locator('.dv-live-demo'),note=root.locator('.dv-live-note'),next=demo.getByRole('button',{name:'Next day',exact:true}),prev=demo.getByRole('button',{name:'Previous day',exact:true});
 await expect(demo).toBeVisible();await expect(page.locator('#live-timeline')).toHaveCount(0);await expect(note).toContainText('Day 1');await expect(root.locator('.pt-live-status').getByRole('button',{name:/^(Play|Pause)$/})).toHaveCount(0);
 // Nothing advances by itself: a minute of fake time leaves the demo on Day 1.
 await page.clock.runFor(60000);await expect(note).toContainText('Day 1');await expect(prev).toBeDisabled();
 await next.click();await expect(note).toContainText('Day 2');await prev.click();await expect(note).toContainText('Day 1');
 for(const day of [2,3,4]){await next.click();await expect(note).toContainText('Day '+day);}await expect(next).toBeDisabled();await expect(root.locator('g.node.dv-live-done')).toHaveCount(2);
});

/* Claude provider contract matrix (these browser cases + tests/live-status.test.js):
 P1 standalone boot, async mcp namespace, inert without refs/runtime/with host.
 P2 Jira envelopes/categories/Flagged/Development/missing/chunking (VM helpers).
 P3 connector discovery and visible add-connector note without tool calls.
 P4 resource selection/cache (VM); resource lookup through mcp here.
 P5 paired chunk watches, active node, Flagged edge, missing key, cached updated.
 P6 explicit Allow Jira click calls search once; other error/retry branches in VM.
 P7 Live toggles retain watches; destroy and late results covered by VM.
 P8 publishing declaration checked by VM.
 P9 no network fetch; existing no-provider browser cases remain unchanged.
 All authoring/editing remains desktop-only. */
function stubLiveClaude(mode){
 const log=window.__mcpStub={calls:[],watches:[]};
 const issue=(key,category='indeterminate')=>({key,fields:{summary:'Work '+key,status:{name:'In Progress',statusCategory:{key:category}},assignee:{displayName:'Alex'},updated:'2026-10-20T09:00:00Z'}});
 const result=input=>({payload:{issues:{nodes:input.jql.includes('Flagged')?[issue('HW-124')]:['HW-123','FW-45','BE-67','HW-124','FW-46','BE-68'].map(key=>issue(key))}},cache:{storedAt:1793000000000}});
 const mcp={
  listTools:async()=>mode==='missing'?[]:[{server:'Mock-atlassian',authStatus:'unknown',tools:[{name:'getAccessibleAtlassianResources'},{name:'searchJiraIssuesUsingJql'}]}],
  callTool:async(server,tool,input,opts)=>{log.calls.push({server,tool,input,opts});return tool==='getAccessibleAtlassianResources'?{payload:[{id:'cloud',url:'https://acme.atlassian.net'}]}:result(input);},
  watchTool(server,tool,input,handler,opts){
   const watch={server,tool,input,opts,stopped:false};log.watches.push(watch);
   const deliver=()=>{if(!watch.stopped)handler(mode==='approval'&&!input.jql.includes('Flagged')?{type:'error',error:{code:'approval_required'}}:{type:'data',result:result(input)});};
   setTimeout(deliver,0);watch.deliver=deliver;return ()=>{watch.stopped=true;};
  }
 };
 window.claude={use:name=>Promise.resolve(name==='mcp'?mcp:null)};
}
// GitHub is a separate connector beside Mock-atlassian; no direct network.
function stubLiveGithub(){
 const use=window.claude.use;
 window.claude.use=async name=>{
  const mcp=await use(name);if(name!=='mcp')return mcp;
  const list=mcp.listTools,watch=mcp.watchTool;
  mcp.listTools=async()=>[...await list(),{server:'GitHub',tools:[{name:'search_pull_requests'},{name:'pull_request_read'}]}];
  mcp.watchTool=(server,tool,input,handler,opts)=>{
   if(server!=='GitHub')return watch(server,tool,input,handler,opts);
   const w={server,tool,input,opts,stopped:false};window.__mcpStub.watches.push(w);
   const pr=n=>({number:n,title:'Change '+n,html_url:'https://github.com/acme/firmware/pull/'+n,state:[755,701].includes(n)?'closed':'open',merged:n===755,merged_at:n===755?'2026-10-27T12:00:00Z':null,draft:n===700,user:{login:'sam'},updated_at:'2026-10-27T12:00:00Z',head:{ref:'feature'}});
   const payload=tool==='search_pull_requests'?{items:[]}:input.method==='get_check_runs'?{check_runs:[{status:'completed',conclusion:input.pullNumber===742?'failure':'success'}]}:input.method==='get_reviews'?[{state:'APPROVED',user:{login:'kim'}}]:pr(input.pullNumber);
   setTimeout(()=>{if(!w.stopped)handler({type:'data',result:{payload}});},0);return ()=>{w.stopped=true;};
  };return mcp;
 };
}
async function openClaude(page,server,mode){
 await page.addInitScript(stubLiveClaude,mode);
 // A connector stub is the only allowed transport; fail any attempted fetch/XHR.
 const requests=[];await page.route('**/*',route=>{const request=route.request();if(['fetch','xhr'].includes(request.resourceType())){requests.push(request.url());return route.abort();}return route.continue();});
 const root=await open(page,server,fixture(),false);return {root,requests};
}
test('P1 P4 P5 P7 P9 claude connector paints Jira nodes and Flagged edges with cached time',async({page,server})=>{
 const {root,requests}=await openClaude(page,server,'data'),section=root.locator('#section-delivery');
 await expect(section.locator('g.node[data-dv-node="hardware"]')).toHaveClass(/dv-live-active/);await expect(root.getByRole('button',{name:'Over time',exact:true})).toHaveCount(0);
 await expect(section.locator('g.node[data-dv-node="hardware"]')).toHaveClass(/dv-live-active/);
 await expect(section.locator('path.edge[data-dv-edge="0"]')).toHaveClass(/dv-live-blocked/);
 await expect(section.locator('g.node[data-dv-node="ux"]')).toHaveClass(/dv-live-missing/);
 await expect(root.locator('.dv-live-connection')).toHaveAttribute('data-state','connected');await expect(root.locator('.dv-live-connection')).toContainText('Jira connected, refreshed');
 const registrations=await page.evaluate(()=>__mcpStub.watches.map(({server,tool,input,opts})=>({server,tool,input,opts})));
 expect(registrations).toHaveLength(2);expect(registrations[0].server).toBe('Mock-atlassian');expect(registrations[0].opts).toEqual({refetchInterval:300000});expect(registrations[1].input.jql).toBe(registrations[0].input.jql+' AND Flagged = Impediment');
 await root.locator('.dv-live-toggle').click();await expect(root.locator('.dv-live-active,.dv-live-blocked,.dv-live-missing')).toHaveCount(0);
 await page.evaluate(()=>__mcpStub.watches.forEach(w=>w.deliver()));expect(await page.evaluate(()=>__mcpStub.watches.some(w=>w.stopped))).toBe(false);
 await root.locator('.dv-live-toggle').click();await expect(section.locator('g.node[data-dv-node="hardware"]')).toHaveClass(/dv-live-active/);expect(requests).toEqual([]);
});
/* Connector Over time (#929, PR 3 of 3). Node rows C1-C10 in tests/live-status.test.js cover call budget, paging and failure.
| row | fixture | assertion (scoped) | rejects |
|---|---|---|---|
| P10 | connector offering getJiraIssue, one local and two imported carriers | no history call before the click; real click opens on the last day; Home moves local and imported carriers to the first day's status | a local-only slice; loading at page load |
| P11 | live refresh while a past day shows | carriers and Activity stay on the day; Live shows the newest status and logs it | a refresh overwriting the past day |
| P12 | embedded spec; fetch and XHR listener | spec unchanged; no transport outside mcp | mode that edits the spec |
*/
function stubOverTimeClaude(){
 const log=window.__mcpStub={calls:[],watches:[],today:{'AA-1':'done','IP-1':'done','IE-1':'indeterminate'}};
 const statuses={new:{id:'1',name:'To Do',statusCategory:{key:'new'}},indeterminate:{id:'2',name:'In Progress',statusCategory:{key:'indeterminate'}},done:{id:'3',name:'Done',statusCategory:{key:'done'}}};
 const issue=key=>({key,fields:{summary:'Work '+key,status:statuses[log.today[key]],assignee:{displayName:'Alex'},updated:'2026-10-20T09:00:00Z'}});
 const search=input=>({payload:{issues:{nodes:input.jql.includes('Flagged')?[]:/key in \(([^)]+)\)/.exec(input.jql)[1].split(', ').map(issue)}},cache:{storedAt:1793000000000}});
 const change=(when,from,to)=>({created:when,items:[{field:'status',from:from.id,fromString:from.name,to:to.id,toString:to.name}]});
 const history={'AA-1':[change('2026-10-22T12:00:00.000Z',statuses.new,statuses.done)],'IP-1':[change('2026-10-22T12:00:00.000Z',statuses.new,statuses.done)],'IE-1':[change('2026-10-22T12:00:00.000Z',statuses.new,statuses.indeterminate)]};
 const mcp={
  listTools:async()=>[{server:'Mock-atlassian',authStatus:'unknown',tools:['getAccessibleAtlassianResources','searchJiraIssuesUsingJql','getJiraIssue'].map(name=>({name}))}],
  callTool:async(server,tool,input,opts)=>{log.calls.push({tool,input,opts});
   if(tool==='getAccessibleAtlassianResources')return {payload:[{id:'cloud',url:'https://jira.test'}]};
   if(tool==='getJiraIssue'){const found=issue(input.issueIdOrKey),histories=history[input.issueIdOrKey];found.fields.created='2026-10-20T12:00:00.000Z';found.changelog={startAt:0,maxResults:100,total:histories.length,histories};return {payload:{issues:{nodes:[found]}}};}
   const id=/^status = (\d+) /.exec(input.jql)[1];return {payload:{issues:{nodes:[{key:'XX-1',fields:{status:Object.values(statuses).find(status=>status.id===id)}}]}}};},
  watchTool(server,tool,input,handler,opts){const watch={tool,input,opts,stopped:false};log.watches.push(watch);watch.deliver=()=>{if(!watch.stopped)handler({type:'data',result:search(input)});};setTimeout(watch.deliver,0);return ()=>{watch.stopped=true;};}
 };
 window.claude={use:name=>Promise.resolve(name==='mcp'?mcp:null)};
}
test('P10 P11 P12 connector Over time loads on the click and repaints local and imported carriers while refreshes wait',async({page,server})=>{
 const make=(id,diagram)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram}]}});
 const provider=make('provider',{nodes:{p:{title:'Imported source'},q:{title:'Imported target'}},rows:[['p','q']],edges:[{from:'p',to:'q',label:'Imported delivery'}],topologyExports:{core:{nodes:['p','q'],edges:['p->q']}}});
 const source=make('consumer',{nodes:{a:{title:'Local source',tickets:['AA-1']}},rows:[['a']],panels:[{id:'status',type:'live-status',title:'Status'}],topologyImports:[{spec:'provider',export:'core',as:'imp',nodeTracking:{p:{tickets:['IP-1']}},edgeTracking:{'p->q':{tickets:['IE-1']}}}]});
 source.page.tracking={jira:{site:'https://jira.test'}};const context=vm.createContext({});vm.runInContext(sourceLoader.composeSources(['validator.js','canon.js']),context);
 const spec=JSON.parse(JSON.stringify(context.FlowTopology.resolveSource(source,{version:1,id:'consumer',specs:[provider,source]})));
 await page.addInitScript(stubOverTimeClaude);const requests=[];await page.route('**/*',route=>{const request=route.request();if(['fetch','xhr'].includes(request.resourceType())){requests.push(request.url());return route.abort();}return route.continue();});
 const root=await open(page,server,spec,false),panel=root.locator('.pt-live-status'),local=root.locator('g.node[data-dv-node="a"]'),imported=root.locator('g.node[data-dv-node="imp::p"]'),edge=root.locator('path.edge[data-dv-edge="0"]'),overTime=panel.getByRole('button',{name:'Over time',exact:true}),live=panel.getByRole('button',{name:'Live',exact:true}),slider=panel.getByRole('slider',{name:'Day',exact:true}),history=()=>page.evaluate(()=>__mcpStub.calls.filter(call=>call.tool==='getJiraIssue').length);
 await expect(local).toHaveClass(/dv-live-done/);await expect(imported).toHaveClass(/dv-live-done/);await expect(edge).toHaveClass(/dv-live-active/);await expect(overTime).toBeVisible();await expect(panel.getByRole('button',{name:'Next day',exact:true})).toHaveCount(0);expect(await history(),'P10 nothing before the click').toBe(0);expect(await page.evaluate(()=>__mcpStub.watches.filter(watch=>watch.tool!=='searchJiraIssuesUsingJql').length)).toBe(0);
 const embedded=await page.locator('#flowspec').textContent(),activity=()=>panel.locator('.dv-live-activity-entry').allTextContents(),before=await activity();
 await overTime.click();await expect(overTime).toHaveAttribute('aria-pressed','true');expect(await history(),'P10 one call per ticket').toBe(3);
 await expect(slider).toHaveValue(await slider.getAttribute('max'));await slider.focus();await page.keyboard.press('Home');await expect(slider).toHaveValue('0');await expect(panel.locator('.dv-live-over-time-note')).toHaveText('Status as of Oct 20 · other columns show today');
 await expect(local).toHaveClass(/dv-live-todo/);await expect(imported).toHaveClass(/dv-live-todo/);await expect(edge).toHaveClass(/dv-live-todo/);await expect(local).not.toHaveClass(/dv-live-done/);await expect(imported).not.toHaveClass(/dv-live-done/);
 await expect(panel.getByRole('button',{name:'Next day',exact:true})).toHaveCount(1);await panel.getByRole('button',{name:'Next day',exact:true}).click();await expect(slider).toHaveValue('1');await panel.getByRole('button',{name:'Previous day',exact:true}).click();await expect(slider).toHaveValue('0');
 await page.evaluate(()=>{__mcpStub.today['IE-1']='done';__mcpStub.watches.forEach(watch=>watch.deliver());});await page.waitForTimeout(100);
 await expect(edge).toHaveClass(/dv-live-todo/);expect(await activity(),'P11 a held refresh logs nothing yet').toEqual(before);
 await live.click();await expect(slider).toHaveCount(0);await expect(overTime).toHaveAttribute('aria-pressed','false');await expect(local).toHaveClass(/dv-live-done/);await expect(imported).toHaveClass(/dv-live-done/);await expect(edge).toHaveClass(/dv-live-done/);await expect(panel.locator('.dv-live-activity')).toContainText('IE-1 · active → done');
 expect(await page.locator('#flowspec').textContent(),'P12 spec').toBe(embedded);expect(requests,'P12 transport').toEqual([]);
});
test('P3 missing claude Atlassian connector shows setup note without paint or calls',async({page,server})=>{
 const {root,requests}=await openClaude(page,server,'missing');
 await expect(root.locator('.dv-live-note')).toHaveText('Add the Atlassian connector in claude.ai Settings → Connectors to see live ticket status.');await expect(root.locator('.dv-live-note')).toBeVisible();
 await expect(root.locator('.dv-live-todo,.dv-live-active,.dv-live-done,.dv-live-blocked,.dv-live-missing')).toHaveCount(0);
 expect(await page.evaluate(()=>__mcpStub.calls)).toEqual([]);expect(requests).toEqual([]);
});
test('P6 claude Jira approval is an explicit click and repeats the search exactly once',async({page,server})=>{
 const {root,requests}=await openClaude(page,server,'approval'),action=root.getByRole('button',{name:'Allow Jira',exact:true}),slot=root.locator('.dv-live-first');
 await expect(action).toBeVisible();await expect(root.locator('.dv-live-note')).toHaveText('Jira access needs your approval');const slotBefore=await slot.boundingBox();
 expect(await page.evaluate(()=>__mcpStub.calls.filter(c=>c.tool==='searchJiraIssuesUsingJql').length)).toBe(0);
 await action.click();await expect(root.locator('#section-delivery g.node[data-dv-node="hardware"]')).toHaveClass(/dv-live-active/);
 expect(await page.evaluate(()=>__mcpStub.calls.filter(c=>c.tool==='searchJiraIssuesUsingJql').length)).toBe(1);await expect(action).toBeHidden();expect(requests).toEqual([]);
 // #986: Allow Jira going away does not move the First blocker slot.
 const slotAfter=await slot.boundingBox();expect([slotAfter.x,slotAfter.width]).toEqual([slotBefore.x,slotBefore.width]);
});


test('S2 P1 explicit demo takes precedence over the claude connector',async({page,server})=>{
 await page.addInitScript(stubLiveClaude,'data');
 const root=await openStory(page,server);
 // #1486: the example also declares a Status controls panel, hidden in its Standard View, with its own (hidden) day row.
 await expect(root.locator('.dv-live-demo').filter({visible:true})).toBeVisible();
 await expect(root.locator('.dv-live-note')).toContainText('Day 1');
 await root.getByRole('button',{name:'Next day',exact:true}).click();
 await expect(root.locator('.dv-live-note')).toContainText('Day 2');
 expect(await page.evaluate(()=>__mcpStub.calls)).toEqual([]);
 expect(await page.evaluate(()=>__mcpStub.watches)).toEqual([]);
});

/* B1–B10 story panel matrix: B1 per-step tickets/team context; B2 caption;
 B3 shipped Play pauses and focuses badge; B4 First blocker uses current path;
 B5 real demo changes populate Activity; B6 stale helper/paint in VM;
 B7 dialog/ring/verdict/downstream/missing/Escape; B8 built demo final day;
 B9 reduced motion + print here and no-ticket DOM in V11; B10 docs/validator in VM.
 All cases use desktop reader dimensions; mobile document editing is out of scope. */
test('B1 selected edges highlight endpoints but list only directly authored tickets',async({page,server})=>{
 const spec=fixture(),d=spec.page.sections[0].diagram;
 d.view='step';d.autoplay=false;
 d.steps=[
  {id:'edge',edge:'hardware->firmware',text:'Integration work only'},
  {id:'failed',failures:{'hardware->firmware':'dropped'},text:'Failed integration work only'},
  {id:'explicit',edges:['hardware->firmware'],nodes:['firmware'],text:'Include firmware implementation'},
  {id:'untracked',edge:'backend->ux',text:'Untracked integration'}
 ];delete d.paths;
 const root=await open(page,server,spec),section=root.locator('#section-delivery'),bar=section.locator('.termbar'),row=bar.locator('.dv-live-step-tickets');
 async function endpoints(){
  for(const id of ['hardware','firmware'])await expect(section.locator('g.node[data-dv-node="'+id+'"]')).toHaveClass(/\blit\b/);
 }
 await expect(row.locator('a')).toHaveText(['HW-124','FW-46']);await endpoints();
 await expect(bar.locator('.dv-live-caption')).toContainText('BLOCKED · HW-124');
 await section.locator('.schip[data-step-source="1"]').first().click();
 await expect(row.locator('a')).toHaveText(['HW-124','FW-46']);
 // Failed delivery keeps the existing source-only focus.
 await expect(section.locator('g.node[data-dv-node="hardware"]')).toHaveClass(/\blit\b/);
 await expect(section.locator('g.comm-failure')).not.toHaveCount(0);
 await section.locator('.schip[data-step-source="2"]').first().click();
 await expect(row.locator('a')).toHaveText(['HW-124','FW-46','FW-45']);await endpoints();
 await expect(row.getByRole('link',{name:'HW-123',exact:true})).toHaveCount(0);
 await section.locator('.schip[data-step-source="0"]').first().click();
 await expect(row.locator('a')).toHaveText(['HW-124','FW-46']);
 await section.locator('.schip[data-step-source="3"]').first().click();await expect(row).toHaveCount(0);
 await expect(section.locator('g.node[data-dv-node="backend"]')).toHaveClass(/\blit\b/);
 await expect(section.locator('g.node[data-dv-node="ux"]')).toHaveClass(/\blit\b/);
 await expect(bar.locator('.dv-live-caption')).toHaveText('NO CHANGE NEEDED');
});
test('desktop step coins, captions and blocker navigation use only direct local and imported carriers',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'direct-steps-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'direct-steps-native.html'),'<style>body{margin:0}#host{min-height:100vh}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./direct-steps-native.js";window.mount=mountNativeViewer;</script>');
 const make=(id,diagram)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram}]}});
 const provider=make('provider',{nodes:{p:{title:'Imported source'},q:{title:'Imported target',missingWork:true}},rows:[['p','q']],edges:[{from:'p',to:'q',label:'Imported delivery'}],topologyExports:{core:{nodes:['p','q'],edges:['p->q']}}});
 const source=make('consumer',{view:'step',autoplay:false,nodes:{a:{title:'Local source',tickets:['AA-1']},b:{title:'Local target',missingWork:true}},rows:[['a','b']],edges:[{from:'a',to:'b',tickets:['EE-1'],label:'Local delivery'}],topologyImports:[{spec:'provider',export:'core',as:'imp',nodeTracking:{p:{tickets:['IP-1']}},edgeTracking:{'p->q':{tickets:['IE-1']}}}],steps:[{id:'prior',nodes:['a'],text:'Earlier blocked node'},{id:'local',edge:'a->b',text:'Local edge only'},{id:'imported',edge:'imp::p->imp::q',text:'Imported edge only'},{id:'explicit',edge:'imp::p->imp::q',nodes:['imp::p'],text:'Imported source explicitly added'}],paths:[{id:'main',label:'Main',steps:['local','imported','explicit']},{id:'with-prior',label:'With prior',steps:['prior','local','imported','explicit']}],panels:[{id:'status',type:'live-status'}]});
 source.page.tracking={jira:{site:'https://jira.test'}};
 const context=vm.createContext({});vm.runInContext(sourceLoader.composeSources(['validator.js','canon.js']),context);
 const spec=JSON.parse(JSON.stringify(context.FlowTopology.resolveSource(source,{version:1,id:'consumer',specs:[provider,source]})));
 expect(source.page.sections[0].diagram.nodes['imp::p']).toBeUndefined();expect(spec.page.sections[0].diagram.nodes['imp::p'].tickets).toEqual(['IP-1']);
 await page.goto(server.origin+'/direct-steps-native.html');await page.waitForFunction(()=>!!window.mount);
 await page.evaluate(spec=>{window.viewer=window.mount(document.querySelector('#host'),spec,{});window.viewer.controller.liveStatus.apply({'AA-1':{state:'blocked'},'EE-1':{state:'done'},'IP-1':{state:'blocked',detail:'Imported source blocked'},'IE-1':{state:'todo'}});},spec);
 const root=page.locator('#host'),section=root.locator('#section-main'),chip=i=>section.locator('.schip[data-step-source="'+i+'"]').first(),coin=i=>section.locator('g.coin[data-dv-step="'+i+'"]'),caption=section.locator('.dv-live-caption');
 await expect(chip(1)).toHaveAttribute('data-live-appearance','done');await expect(coin(1)).toHaveAttribute('data-live-appearance','done');
 await expect(chip(2)).toHaveAttribute('data-live-appearance','todo');await expect(coin(2)).toHaveAttribute('data-live-appearance','todo');
 await expect(chip(3)).toHaveAttribute('data-live-appearance','blocked');await expect(coin(3)).toHaveAttribute('data-live-appearance','blocked');
 await chip(1).click();await expect(caption).toHaveText('DONE');await expect(section.locator('.dv-live-step-tickets a')).toHaveText(['EE-1']);
 await chip(2).click();await expect(caption).toHaveText('TODO · 1 tickets');await expect(section.locator('.dv-live-step-tickets a')).toHaveText(['IE-1']);
 await section.screenshot({path:testInfo.outputPath('direct-imported-step-status.png')});
 await root.getByRole('button',{name:'First blocker',exact:true}).click();await expect(chip(3)).toHaveAttribute('aria-current','true');await expect(caption).toHaveText('BLOCKED · IP-1 · Imported source blocked');await expect(section.locator('[data-live-carrier="imp::p"]:focus')).toHaveCount(1);
 await section.locator('.path-chip[data-dv-path="with-prior"]').click();await expect(chip(1)).toHaveAttribute('data-live-appearance','done');await expect(chip(2)).toHaveAttribute('data-live-appearance','todo');
 await page.evaluate(()=>window.viewer.controller.liveStatus.apply({'AA-1':{state:'blocked'},'EE-1':{state:'done'},'IP-1':{state:'done'},'IE-1':{state:'done'}}));
 await expect(chip(2)).toHaveAttribute('data-live-appearance','done');await expect(coin(2)).toHaveAttribute('data-live-appearance','done');
 await chip(2).click();await expect(caption).toHaveText('DONE');await page.evaluate(()=>window.viewer.destroy());await expect(root).toBeEmpty();
});
test('B1 step ticket links sit beneath prose before evidence and follow navigation without team-wide tickets',async({page,server},testInfo)=>{
 await page.clock.install();
 await page.addInitScript(()=>{window.flowviewLiveStatus={provider:()=>new Promise(resolve=>{window.__resolveStepStatus=resolve;})};});
 const spec=fixture(),d=spec.page.sections[0].diagram;
 // This layout/focus scenario intentionally includes endpoint work in each step.
 d.steps[0].nodes=['hardware','firmware'];d.steps[1].nodes=['backend','ux'];d.steps[2].nodes=['hardware','firmware','backend','ux'];
 spec.page.lanes={TEAM:{label:'Delivery team',color:'#146d55'}};spec.page.tracking.jira.epic='DEL-1';
 // A local Jira stub exercises real new-tab activation while the browser audit keeps all traffic offline.
 spec.page.tracking.jira.site=server.origin+'/jira';const ticketURL=server.origin+'/jira/browse/HW-124';
 d.view='step';d.autoplay=false;d.steps.forEach(step=>{step.lane='TEAM';});
 d.steps[0].text='Press the **doorbell** to send an event to the controller.';
 d.steps.push({id:'untracked',lane:'TEAM',text:'Describe the next planning discussion.'});d.paths[0].steps.push('untracked');
 const root=await open(page,server,spec,false),section=root.locator('#section-delivery'),bar=section.locator('.termbar'),row=bar.locator('.dv-live-step-tickets');
 const keys=['HW-124','FW-46','HW-123','FW-45'];
 await expect(row.locator('a')).toHaveText(keys);await expect(bar.locator('.dv-live-caption')).toHaveCount(0);
 await expect(row.locator('.dv-live-step-title')).toHaveCount(0);
 await expect(bar.locator('.lanepill')).toBeHidden();await expect(row.locator('.dv-live-step-state')).toHaveText(['No status','No status','No status','No status']);await expect(bar.locator('.step-text strong')).toHaveText('doorbell');
 expect(await row.evaluate(el=>{
  const host=el.parentElement,range=document.createRange();range.setStart(host,0);range.setEndBefore(el);
  return el.getBoundingClientRect().top>=range.getBoundingClientRect().bottom;
 })).toBe(true);
 const ticket=row.getByRole('link',{name:'HW-124',exact:true});
 await expect(ticket).toHaveAttribute('href',ticketURL);await expect(ticket).toHaveAttribute('rel','noopener noreferrer');
 await page.context().route(server.origin+'/jira/browse/**',route=>route.fulfill({body:'Jira ticket'}));
 for(const keyboard of [true,false]){
  const popupPromise=page.waitForEvent('popup');
  if(keyboard){await ticket.focus();await page.keyboard.press('Enter');}else await ticket.click();
  const popup=await popupPromise;await popup.waitForLoadState();expect(popup.url()).toBe(ticketURL);await popup.close();
 }
 await ticket.focus();await expect.poll(()=>page.evaluate(()=>typeof window.__resolveStepStatus)).toBe('function');
 await page.evaluate(()=>window.__resolveStepStatus({'HW-124':{state:'active',title:'Repair <strong>doorbell</strong> & delivery'},'FW-46':{state:'todo',title:'  '},'BE-67':{state:'done'},'DEL-99':{state:'todo',epic:'DEL-1',lane:'TEAM'}}));
 await expect(row.locator('.dv-live-step-title')).toHaveText(['Repair <strong>doorbell</strong> & delivery']);await expect(row.locator('.dv-live-step-title strong')).toHaveCount(0);
 await expect(bar.locator('.dv-live-caption')).toContainText('IN PROGRESS');await expect(ticket).toBeFocused();await expect(row.locator('a')).toHaveText(keys);await expect(row.locator('.dv-live-step-state')).toHaveText(['In progress','To do','No status','No status']);
 await row.scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath('step-ticket-title.png')});
 await page.clock.runFor(30001);await page.evaluate(()=>window.__resolveStepStatus({'HW-124':{state:'done'},'FW-46':{state:'todo'},'HW-123':{state:'blocked'},'FW-45':{state:'missing'}}));
 await expect(bar.locator('.dv-live-caption')).toContainText('BLOCKED');await expect(row).toHaveCount(1);await expect(ticket).toBeFocused();
 await expect(row.locator('.dv-live-step-state')).toHaveText(['Done','To do','Blocked','Missing']);
 await expect(row.locator('.dv-live-step-title')).toHaveCount(0);
 const longTitle='Restore delivery after the controller reconnects and preserve every queued event. '.repeat(12)+'UnbrokenReference'.repeat(18);
 await ticket.evaluate(el=>{el.__titleAnchor=true;});
 await page.clock.runFor(30001);await page.evaluate(title=>window.__resolveStepStatus({'HW-124':{state:'done',title},'FW-46':{state:'todo'},'HW-123':{state:'blocked'},'FW-45':{state:'missing'}}),longTitle);
 await expect(row.locator('.dv-live-step-title')).toHaveText(longTitle);await expect(row.locator('.dv-live-step-title')).toHaveAttribute('title',longTitle);await expect(ticket).toBeFocused();expect(await ticket.evaluate(el=>el.__titleAnchor)).toBe(true);
 expect(await row.locator('.dv-live-step-ticket').first().evaluate(el=>{
  const title=el.querySelector('.dv-live-step-title'),key=el.querySelector('.nbacklink'),state=el.querySelector('.dv-live-step-state');
  const bounds=el.closest('.stepline').getBoundingClientRect(),titleBox=title.getBoundingClientRect(),keyBox=key.getBoundingClientRect(),stateBox=state.getBoundingClientRect();
  const style=getComputedStyle(title),range=document.createRange();range.selectNodeContents(title);
  const lines=Array.from(range.getClientRects());
  return {singleLine:lines.length>0 && lines.every(rect=>Math.abs(rect.top-lines[0].top)<1) && getComputedStyle(el).flexWrap==='nowrap',separate:keyBox.right<=titleBox.left && titleBox.right<=stateBox.left,withinCaption:keyBox.left>=bounds.left-1 && stateBox.right<=bounds.right+1,truncated:title.scrollWidth>title.clientWidth && style.whiteSpace==='nowrap' && style.overflow==='hidden' && style.textOverflow==='ellipsis'};
 })).toEqual({singleLine:true,separate:true,withinCaption:true,truncated:true});
 await row.scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath('step-ticket-long-title.png')});
 await page.clock.runFor(30001);await page.evaluate(()=>window.__resolveStepStatus({'HW-124':{state:'done',title:'  '},'FW-46':{state:'todo'},'HW-123':{state:'blocked'},'FW-45':{state:'missing'}}));
 await expect(row.locator('.dv-live-step-title')).toHaveCount(0);await expect(ticket).toBeFocused();expect(await ticket.evaluate(el=>el.__titleAnchor)).toBe(true);
 expect(await row.locator('.dv-live-step-ticket').evaluateAll(els=>els.every((el,index)=>!index || el.getBoundingClientRect().top>=els[index-1].getBoundingClientRect().bottom))).toBe(true);
 await row.scrollIntoViewIfNeeded();await page.screenshot({path:testInfo.outputPath('step-ticket-links.png')});
 await section.locator('.schip[data-step-source="1"]').first().click();await expect(row.locator('a')).toHaveText(['BE-67','UX-89','BE-68']);
 await section.locator('.path-chip[data-dv-path="retry"]').click();await section.locator('.schip[data-step-source="2"]').first().click();
 await expect(row.locator('a')).toHaveText(['HW-124','FW-46','HW-123','FW-45','BE-67','UX-89','BE-68']);
 await expect(row.locator('.dv-live-step-state')).toHaveText(['Done','To do','Blocked','Missing','No status','No status','No status']);
 await bar.locator('.stepline:not(.dv-caption-old)').scrollIntoViewIfNeeded();
 await expect(row.locator('.dv-live-step-ticket').first()).toBeInViewport();await expect(row.locator('.dv-live-step-ticket').last()).toBeInViewport();await expect(bar.locator('.dv-live-caption')).toBeInViewport();
 await page.screenshot({path:testInfo.outputPath('step-ticket-links-seven.png')});
 await section.getByRole('button',{name:'Ambient',exact:true}).click();await expect(row).toHaveCount(0);
 await section.locator('.schip[data-step-source="0"]').first().click();await expect(row).toHaveCount(1);
 await root.locator('.dv-live-toggle').click();await expect(row).toHaveCount(0);await expect(bar.locator('.lanepill')).toBeHidden();await root.locator('.dv-live-toggle').click();await expect(row).toHaveCount(1);
 await section.locator('.path-chip[data-dv-path="normal"]').click();await section.locator('.schip[data-step-source="3"]').first().click();await expect(row).toHaveCount(0);
});
test('B1 regular diagrams keep authored lane chips beside status boards, including when Live is off',async({page,server})=>{
 const spec=fixture(),board=spec.page.sections[0].diagram;spec.page.lanes={TEAM:{label:'Delivery team',color:'#146d55'}};
 board.view='step';board.autoplay=false;board.steps.forEach(step=>{step.lane='TEAM';});
 spec.page.sections.push({id:'regular',heading:'Ordinary diagram',diagram:{view:'step',autoplay:false,nodes:{a:{title:'Ordinary work'}},rows:[['a']],steps:[{lane:'TEAM',nodes:['a'],text:'Keep the authored team context.'}]}});
 const root=await open(page,server,spec),boardPill=root.locator('#section-delivery .lanepill'),regularPill=root.locator('#section-regular .lanepill');
 await expect(boardPill).toBeHidden();
 await root.getByRole('button',{name:'Ordinary diagram',exact:true}).click();await expect(regularPill).toBeVisible();await expect(regularPill).toHaveText('Delivery team');
 await root.getByRole('button',{name:'From button press to resident notification',exact:true}).click();
 await root.locator('.dv-live-toggle').click();await expect(boardPill).toBeHidden();
 await root.getByRole('button',{name:'Ordinary diagram',exact:true}).click();await expect(regularPill).toBeVisible();
 await root.getByRole('button',{name:'From button press to resident notification',exact:true}).click();
 await root.locator('#section-delivery .schip[data-step-source="1"]').first().click();await expect(boardPill).toBeHidden();
});
test('B1 grid captions retain safe runtime ticket URLs and plain keys beneath authored prose',async({page,server})=>{
 const spec=fixture(),d=spec.page.sections[0].diagram;delete spec.page.tracking;
 // Explicit work keeps four/seven ticket rows for the grid overflow contract.
 d.steps[0].nodes=['hardware','firmware'];d.steps[2].nodes=['hardware','firmware','backend','ux'];
 d.view='step';d.autoplay=false;
 d.layouts=[{id:'chapter',name:'Chapter',presentation:'standard',playbackPosition:'above',sectionLayout:{columns:24,default:[{x:0,y:0,w:24,h:12}]},exploreLayout:{steps:{textPosition:'right'}}}];
 await page.addInitScript(()=>{window.flowviewLiveStatus={provider:()=>({'HW-124':{state:'todo',url:'https://runtime.test/HW-124'},'FW-46':{state:'todo',url:'javascript:alert(1)'}})};});
 const root=await open(page,server,spec,false),bar=root.locator('#section-delivery .termbar'),row=bar.locator('.dv-live-step-tickets');
 await expect(row.locator('.nbacklink')).toHaveText(['HW-124','FW-46','HW-123','FW-45']);await expect(row.locator('a')).toHaveCount(1);await expect(row.locator('a')).toHaveAttribute('href','https://runtime.test/HW-124');
 await expect(row.locator('span.nbacklink')).toHaveText(['FW-46','HW-123','FW-45']);await expect(row.locator('.dv-live-step-state')).toHaveText(['To do','To do','No status','No status']);
 expect(await row.evaluate(el=>{const range=document.createRange();range.setStart(el.parentElement,0);range.setEndBefore(el);return el.getBoundingClientRect().top>=range.getBoundingClientRect().bottom;})).toBe(true);
 await root.locator('#section-delivery .path-chip[data-dv-path="retry"]').click();await root.locator('#section-delivery .schip[data-step-source="2"]').first().click();
 await expect(row.locator('.dv-live-step-ticket')).toHaveCount(7);
 // Authored control regions may scroll; the last ticket and aggregate caption must remain reachable.
 await row.locator('.dv-live-step-ticket').last().scrollIntoViewIfNeeded();await expect(row.locator('.dv-live-step-ticket').last()).toBeInViewport();
 await bar.locator('.dv-live-caption').scrollIntoViewIfNeeded();await expect(bar.locator('.dv-live-caption')).toBeInViewport();
 expect(await row.locator('.dv-live-step-ticket').evaluateAll(els=>els.every((el,index)=>!index || el.getBoundingClientRect().top>=els[index-1].getBoundingClientRect().bottom))).toBe(true);
});
test('B1 B2 B3 B4 B5 B7 B8 story playback stops on blockers and details reach ready',async({page,server})=>{
 const root=await openStory(page,server),next=root.getByRole('button',{name:'Next day',exact:true});
 for(let day=2;day<=4;day++)await next.click();
 const bar=root.locator('.termbar').first();
 // Replay starts at step one, which is the first blocked beat on this path.
 await root.locator('.schip[data-step-source="5"]').first().click();
 await bar.getByRole('button',{name:'Replay',exact:true}).click();
 await expect(bar).toHaveAttribute('data-playback','paused');
 await expect(root.locator('.schip[data-step-source="0"][aria-current="true"]')).toHaveCount(1);
 await expect(bar.locator('.dv-live-caption')).toContainText('BLOCKED · HW-124');
 await expect(root.locator('.dv-live-target:focus').locator('xpath=ancestor-or-self::*[contains(@class,"dv-live-blocked")][1]')).toHaveCount(1);
 await expect(bar.locator('.lanepill')).toBeHidden();
 await root.locator('.schip[data-step-source="5"]').first().click();await root.getByRole('button',{name:'First blocker',exact:true}).click();
 await expect(root.locator('.schip[data-step-source="0"][aria-current="true"]')).toHaveCount(1);await expect(root.locator('.dv-live-target:focus').locator('xpath=ancestor-or-self::*[contains(@class,"dv-live-blocked")][1]')).toHaveCount(1);
 const panel=root.locator('.pt-live-status');
 await expect(panel).toBeVisible();await expect(panel.locator('.ptitle')).toHaveText('Epic status');await expect(panel.locator('.dv-live-verdict')).toHaveCount(0);
 // Epic header box inside the panel (#765): key link, summary, state, stories done / on diagram, counts. Never in the title bar.
 const epic=panel.locator('.dv-live-epic');await expect(epic.locator('.dv-live-epic-key')).toHaveText('DOOR-100');await expect(epic.locator('.dv-live-epic-key')).toHaveAttribute('href','https://acme.atlassian.net/browse/DOOR-100');await expect(epic.locator('.dv-live-epic-title')).toHaveText('Connected doorbell delivery');await expect(epic.locator('.dv-live-epic-state')).toHaveText('active');await expect(epic.locator('.dv-live-epic-progress')).toHaveText(/0 of 7 stories done · 7 of 7 on diagram/);await expect(epic.locator('.dv-live-epic-counts')).toHaveText(/1 blocked · \d+ waiting · 0 outside epic/);await expect(root.locator('.ptitle .dv-live-epic, .reader-nav .dv-live-epic')).toHaveCount(0);
 await expect(panel.locator('h3')).toHaveText(['Tickets','Blockers and dependency chains','Activity']);await expect(panel.locator('.dv-live-tickets th')).toHaveText(['Key','Title','State','Owner','Depends on','PRs']);
 const chain=panel.locator('.dv-live-chain').filter({hasText:'HW-124'});await expect(chain.locator('.dv-live-dep-key')).toHaveText(['HW-124','FW-46']);await expect(chain.locator('.dv-live-chain-holds')).toHaveText(['holds']);
 await expect(panel.locator('.dv-live-completion svg circle')).toHaveCount(2);await expect(panel.locator('[data-live-lane]')).toHaveCount(0);await expect(panel.locator('h3',{hasText:'Teams'})).toHaveCount(0);
 const blocker=panel.locator('.dv-live-blocker').filter({hasText:'HW-124'});await expect(blocker).toContainText(/\d+ downstream carriers · \d+ steps/);await expect(blocker.getByRole('link',{name:'HW-124',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/HW-124');
 await expect(panel.locator('.dv-live-activity')).toContainText('HW-124 · active → blocked');
 await page.emulateMedia({media:'print'});await expect(panel.locator('.pbody')).not.toBeEmpty();await page.emulateMedia({media:'screen'});
 for(let day=5;day<=12;day++){
  await next.click();
  if(day===6)await expect(panel.locator('.dv-live-blocker').filter({hasText:'UX-89'})).toContainText('not found in Jira (deleted, renamed, or no permission)');
 }
 await expect.poll(async()=> (await panel.locator('.dv-live-epic-counts').textContent()).split(' · ')[0]).toBe('Ready to demo');
 // Completed upstream work wears the green check (Chuck, PR #784 review).
 const doneDep=panel.locator('tr[data-live-ticket="FW-46"] .dv-live-dep');await expect(doneDep).toHaveAttribute('data-tone','done');await expect(doneDep.locator('svg[data-icon="check"]')).toHaveCount(1);await expect(doneDep.locator('svg[data-icon="check"]')).toHaveCSS('color',statusLine('done'));await expect(panel.locator('.dv-live-epic-progress')).toHaveText('8 of 8 stories done · 7 of 8 on diagram');await expect(panel.locator('.dv-live-blocker')).toHaveCount(0);await expect(root.getByRole('button',{name:'First blocker',exact:true})).toHaveCount(0);await expect(root.getByRole('button',{name:'No blockers',exact:true})).toBeDisabled();await expect(epic.locator('.dv-live-completion')).toContainText('11/11');await expect(panel.locator('.dv-live-proof')).toBeVisible();await expect(panel.locator('.dv-live-proof-ratio')).toHaveText('4/7 bound proven');
 await page.keyboard.press('Escape');await expect(panel).toBeVisible();await expect(panel.locator('.pbody')).not.toBeEmpty();
});
test('B2 B3 automatic advancement pauses on the newly selected missing beat; manual navigation remains available',async({page,server})=>{
 await page.clock.install();
 const root=await openStory(page,server),next=root.getByRole('button',{name:'Next day',exact:true});
 for(let day=2;day<=6;day++)await next.click();
 // Route is clear; the next beat involves the missing UX-89 ticket.
 await root.locator('.schip[data-step-source="3"]').first().click();const bar=root.locator('.termbar').first();
 await bar.getByRole('button',{name:'Play',exact:true}).click();await expect(bar).toHaveAttribute('data-playback','playing');await page.clock.runFor(3100);
 await expect(bar).toHaveAttribute('data-playback','paused');await expect(root.locator('.schip[data-step-source="4"][aria-current="true"]')).toHaveCount(1);await expect(bar.locator('.dv-live-caption')).toHaveText('MISSING · UX-89');await expect(root.locator('.dv-live-target:focus').locator('xpath=ancestor-or-self::*[contains(@class,"dv-live-missing")][1]')).toHaveCount(1);
 await bar.getByRole('button',{name:'Next step',exact:true}).click();await expect(root.locator('.schip[data-step-source="5"][aria-current="true"]')).toHaveCount(1);
});
test('B5 B9 reduced motion creates no change pulse after real demo changes',async({page,server})=>{
 const root=await openStory(page,server);await root.getByRole('button',{name:'Next day',exact:true}).click();await expect(root.locator('.dv-live-changed')).toHaveCount(0);
});

test('B5 changing evidence keeps text and geometry steady while only active borders pulse',async({page,server})=>{
 const root=await openStory(page,server),node=root.locator('g.node[data-dv-node="button"]');await page.emulateMedia({reducedMotion:'no-preference'});
 const before=await node.getAttribute('transform');await root.getByRole('button',{name:'Next day',exact:true}).click();
 for(const skin of ['aurora','daylight','editorial','terminal','pastel','blueprint','rose','lavender','lilac']){
  await page.evaluate(s=>window.dvSetSkin(s),skin);await expect(node.locator('.card')).toHaveCSS('animation-name','none');await expect(node).toHaveAttribute('transform',before);
  const halo=node.locator('.dv-live-halo');await expect(halo).toHaveCSS('animation-duration','2.6s');
  const states=await node.evaluate(el=>{const a=el.querySelector('.dv-live-halo').getAnimations()[0];a.pause();a.currentTime=0;const low=getComputedStyle(el.querySelector('.dv-live-halo')).opacity;a.currentTime=1300;return {low,high:getComputedStyle(el.querySelector('.dv-live-halo')).opacity,text:getComputedStyle(el.querySelector('.t1')).opacity,transform:getComputedStyle(el.querySelector('.t1')).transform};});
  expect(+states.high).toBeGreaterThan(+states.low);expect(states.text).toBe('1');expect(states.transform).toBe('none');
 }
});

test('E6 E10 E11 built epic Tickets table lists all children without diagram links',async({page,server})=>{
 const root=await openStory(page,server),next=root.getByRole('button',{name:'Next day',exact:true});
 for(let day=2;day<=12;day++)await next.click();const panel=root.locator('.pt-live-status'),table=panel.getByRole('table',{name:'Tickets',exact:true});await expect(panel.getByRole('table',{name:'Proof',exact:true})).toBeVisible();
 await expect(table.locator('tbody tr[data-live-ticket]')).toHaveCount(8);await expect(table.locator('tbody tr.dv-live-coverage-row')).toHaveCount(1);await expect(table.locator('th')).toHaveText(['Key','Title','State','Owner','Depends on','PRs']);
 await expect(table.locator('tr[data-live-coverage-for="UX-90"] .dv-live-coverage-tag')).toHaveText('NOT ON DIAGRAM');await expect(table.locator('tr[data-live-ticket="HW-124"] td').nth(3)).toHaveText('Alex');
 await table.getByRole('button',{name:'Title'}).click();
 await expect(table.locator('th').nth(1)).toHaveAttribute('aria-sort','ascending');
 expect(await table.locator('tbody tr').evaluateAll(rows=>rows.findIndex(row=>row.dataset.liveCoverageFor==='UX-90')===rows.findIndex(row=>row.dataset.liveTicket==='UX-90')+1)).toBe(true);
 await expect(table.locator('tr[data-live-coverage-for="HW-124"],.dv-live-chip')).toHaveCount(0);await expect(panel.locator('.dv-live-epic-counts')).toHaveText(/^Ready to demo · /);await expect(panel.locator('.dv-live-epic-progress')).toHaveText('8 of 8 stories done · 7 of 8 on diagram');
 // #864: the Epic status body takes its content height in Standard layouts, so a narrow page clips no Ticket rows behind an inner scroll.
 await page.setViewportSize({width:390,height:844});await expect(table).toBeVisible();await expect.poll(()=>panel.locator('.pbody').evaluate(el=>el.scrollHeight<=el.clientHeight+1),{message:'Epic status body shows every row without an inner scroll'}).toBe(true);
});
test('desktop Tickets sorting covers local and resolved imported nodes, refreshes and independent viewers',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'sorting-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'sorting-native.html'),'<div id="host-a"></div><div id="host-b"></div><script type="module">import {mountNativeViewer} from "./sorting-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/sorting-native.html');await page.waitForFunction(()=>!!window.mount);
 const provider={page:{title:'Imported ticket carriers',canon:{version:1,id:'provider',kind:'canonical',owner:'group:default/test'},sections:[{diagram:{nodes:{first:{title:'Imported first',tickets:['SORT-2']},second:{title:'Imported second',tickets:['SORT-10']}},rows:[['first','second']],topologyExports:{core:{nodes:['first','second'],edges:[]}}}}]}};
 const consumer={page:{title:'Sort tickets',canon:{version:1,id:'consumer',kind:'canonical',owner:'group:default/test'},sections:[{diagram:{nodes:{local:{title:'Local carrier',tickets:['SORT-1','SORT-3','SORT-11']}},rows:[['local']],topologyImports:[{spec:'provider',export:'core',as:'shared',position:{x:80,y:250}}],panels:[{id:'status',type:'live-status',title:'Status'}]}}]}};
 const context=vm.createContext({});vm.runInContext(sourceLoader.composeSources(['validator.js','canon.js']),context);
 const spec=JSON.parse(JSON.stringify(context.FlowTopology.resolveSource(consumer,{version:1,id:'consumer',specs:[provider,consumer]})));
 expect(consumer.page.sections[0].diagram.nodes['shared::first']).toBeUndefined();
 expect(spec.page.sections[0].diagram.nodes['shared::first'].tickets).toEqual(['SORT-2']);
 const map={'SORT-1':{state:'active',title:'Alpha 2',assignee:'alice'},'SORT-2':{state:'blocked',title:'Zeta',assignee:'Alex'},'SORT-3':{state:'missing',title:'beta',assignee:'Alex'},'SORT-10':{state:'done',title:'alpha 10',assignee:'Bob'}};
 await page.evaluate(({spec,map})=>{window.sortSpec=spec;window.sortSource=JSON.stringify(spec);window.sortMap=map;window.sortA=window.mount(document.querySelector('#host-a'),spec,{});window.sortB=window.mount(document.querySelector('#host-b'),spec,{});window.sortA.controller.liveStatus.apply(map);window.sortB.controller.liveStatus.apply(map);},{spec,map});
 const a=page.locator('#host-a .pt-live-status'),b=page.locator('#host-b .pt-live-status'),keys=panel=>panel.locator('tbody tr[data-live-ticket]').evaluateAll(rows=>rows.map(row=>row.dataset.liveTicket));
 const header=(panel,name)=>panel.getByRole('button',{name,exact:true});
 await expect(a.locator('tbody tr[data-live-ticket]')).toHaveCount(5);
 expect(await keys(a)).toEqual(['SORT-2','SORT-11','SORT-3','SORT-1','SORT-10']);
 const originalSnapshot=await page.evaluate(()=>window.sortA.controller.liveStatus.snapshot().tickets.map(ticket=>ticket.key));
 await header(a,'Key').click();expect(await keys(a)).toEqual(['SORT-1','SORT-2','SORT-3','SORT-10','SORT-11']);
 await expect(a.locator('th').first()).toHaveAttribute('aria-sort','ascending');
 await header(a,'Key').click();expect(await keys(a)).toEqual(['SORT-11','SORT-10','SORT-3','SORT-2','SORT-1']);
 await header(a,'Title').focus();await page.keyboard.press('Enter');expect(await keys(a)).toEqual(['SORT-1','SORT-10','SORT-3','SORT-2','SORT-11']);
 await expect(header(a,'Title')).toBeFocused();await expect(header(a,'Title')).toHaveCSS('outline-style','solid');
 await page.keyboard.press('Space');expect(await keys(a)).toEqual(['SORT-2','SORT-3','SORT-10','SORT-1','SORT-11']);
 await header(a,'Owner').click();expect(await keys(a)).toEqual(['SORT-2','SORT-3','SORT-1','SORT-10','SORT-11']);
 await header(a,'Owner').click();expect(await keys(a)).toEqual(['SORT-10','SORT-1','SORT-2','SORT-3','SORT-11']);
 await header(a,'State').click();expect(await keys(a)).toEqual(['SORT-2','SORT-3','SORT-1','SORT-10','SORT-11']);
 await header(a,'State').click();expect(await keys(a)).toEqual(['SORT-10','SORT-1','SORT-3','SORT-2','SORT-11']);
 await expect(a.locator('th').nth(2)).toHaveAttribute('aria-sort','descending');
 await expect(a.locator('th').first()).toHaveAttribute('aria-sort','none');
 await expect(b.locator('th').nth(2)).toHaveAttribute('aria-sort','none');expect(await keys(b)).toEqual(['SORT-2','SORT-11','SORT-3','SORT-1','SORT-10']);
 expect(await page.evaluate(()=>window.sortA.controller.liveStatus.snapshot().tickets.map(ticket=>ticket.key))).toEqual(originalSnapshot);
 await page.evaluate(()=>{window.sortMap['SORT-1'].state='done';window.sortA.controller.liveStatus.apply(window.sortMap);});
 expect(await keys(a)).toEqual(['SORT-1','SORT-10','SORT-3','SORT-2','SORT-11']);
 expect(await keys(b)).toEqual(['SORT-2','SORT-11','SORT-3','SORT-1','SORT-10']);
 await page.evaluate(()=>{window.sortMap['SORT-20']={state:'done',title:'Dependency',assignee:'Cara'};window.sortMap['SORT-1'].dependsOn=[{key:'SORT-20',source:'jira'}];window.sortA.controller.liveStatus.apply(window.sortMap);});
 expect(await keys(a)).toEqual(['SORT-1','SORT-10','SORT-20','SORT-3','SORT-2','SORT-11']);
 await a.locator('tr[data-live-ticket="SORT-1"] .dv-live-dep').click();
 await expect(a.locator('tr[data-live-ticket="SORT-20"] .dv-live-ticket-key')).toBeFocused();
 expect(await page.evaluate(()=>JSON.stringify(window.sortSpec))).toBe(await page.evaluate(()=>window.sortSource));
 await a.evaluate(el=>{el.style.width='780px';el.style.maxWidth='780px';});
 await a.screenshot({path:testInfo.outputPath('desktop-ticket-sort.png')});
});
test('E6 desktop Ticket columns give long titles and linked owners room to wrap',async({page,server},testInfo)=>{
 const map={'HW-123':{state:'active',title:'Coordinate device firmware events with notification delivery across every supported household configuration',assignee:'Alexandria Catherine Montgomery',assigneeId:'person-1'},'FW-45':{state:'active',title:'Deliver firmware events',dependsOn:[{key:'HW-123',source:'jira',linkType:'is blocked by'}]},'BE-67':{state:'done'}};
 await page.addInitScript(value=>{window.flowviewLiveStatus={provider:async()=>value};},map);
 const root=await open(page,server,fixture(),false),panel=root.locator('.pt-live-status'),scroll=panel.locator('.dv-live-tickets-scroll'),table=panel.locator('.dv-live-tickets');
 await expect(panel.locator('tr[data-live-ticket="HW-123"] .dv-live-ticket-owner a')).toHaveText('Alexandria Catherine Montgomery');
 await panel.evaluate(el=>{el.style.width='700px';el.style.maxWidth='700px';});
 await expect.poll(()=>scroll.evaluate(el=>el.clientWidth)).toBeGreaterThan(600);
 const sizes=await table.evaluate(el=>{const row=el.querySelector('tr[data-live-ticket="HW-123"]'),title=row.querySelector('.dv-live-ticket-title'),owner=row.querySelector('.dv-live-ticket-owner'),link=owner.querySelector('a'),range=document.createRange();range.selectNodeContents(title);return {titleLines:range.getClientRects().length,ownerHeight:link.getBoundingClientRect().height,ownerWidth:owner.getBoundingClientRect().width,linkWidth:link.getBoundingClientRect().width,ownerDisplay:getComputedStyle(link).display,ownerAlignment:getComputedStyle(link).textAlign,scrollWidth:el.scrollWidth};});
 expect(sizes.titleLines).toBeGreaterThan(1);expect(sizes.ownerHeight).toBeGreaterThan(30);expect(sizes.ownerDisplay).toBe('inline-block');expect(sizes.ownerAlignment).toBe('center');expect(sizes.linkWidth).toBeLessThanOrEqual(sizes.ownerWidth);expect(sizes.scrollWidth).toBeLessThanOrEqual(720);
 await panel.screenshot({path:testInfo.outputPath('status-panel-widths.png')});
});
for(const linked of [true,false])test('D8 desktop dependency buttons visibly focus ticket identities '+(linked?'with Jira links':'without Jira links'),async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'dependencies-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'dependencies-native.html'),'<div id="host"></div><script type="module">import {mountNativeViewer} from "./dependencies-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/dependencies-native.html');await page.waitForFunction(()=>!!window.mount);
 const spec={page:{title:'Dependency navigation',tracking:linked?{jira:{site:'https://jira.test'}}:{},sections:[{heading:'Delivery',diagram:{nodes:{work:{title:'Work',tickets:Array.from({length:18},(_,i)=>'WORK-'+(i+1))}},rows:[['work']],panels:[{id:'status',type:'live-status',title:'Status'}]}}]}};
 const map=Object.fromEntries(Array.from({length:18},(_,i)=>['WORK-'+(i+1),{state:'todo',title:'Delivery work '+(i+1)}]));
 Object.assign(map['WORK-1'],{state:'blocked',assignee:'Alex',assigneeId:'alex',prs:{links:[{url:'https://github.com/acme/work/pull/1'}]}});
 map['WORK-18'].dependsOn=[{key:'WORK-1',source:'jira'}];
 await page.evaluate(({spec,map})=>{window.viewer=window.mount(document.querySelector('#host'),spec,{});window.viewer.controller.liveStatus.apply(map);},{spec,map});
 const panel=page.locator('#host .pt-live-status'),scroll=panel.locator('.dv-live-tickets-scroll'),row=panel.locator('tr[data-live-ticket="WORK-1"]'),key=row.locator(linked?'.dv-live-ticket-key a':'.dv-live-ticket-key'),dep=panel.locator('tr[data-live-ticket="WORK-18"] .dv-live-dep');
 await scroll.evaluate(el=>{el.style.maxHeight='180px';});
 await expect(row.locator('.dv-live-ticket-prs a')).toHaveCount(1);
 if(linked){await expect(key).toHaveAttribute('href','https://jira.test/browse/WORK-1');await expect(key).toHaveAttribute('target','_blank');}
 const checkDestination=async()=>{
  await expect(key).toBeFocused();
  await expect(key).toHaveCSS('outline-style','solid');await expect(key).toHaveCSS('outline-width','2px');
  expect(await key.evaluate(el=>getComputedStyle(el).outlineColor)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await key.evaluate(el=>{const r=el.getBoundingClientRect(),s=el.closest('.dv-live-tickets-scroll').getBoundingClientRect();return r.left>=s.left-1 && r.right<=s.right+1;})).toBe(true);
  expect(await row.evaluate(el=>{const r=el.getBoundingClientRect(),s=el.closest('.dv-live-tickets-scroll').getBoundingClientRect();return r.top>=s.top-1 && r.bottom<=s.bottom+1;})).toBe(true);
 };
 await dep.scrollIntoViewIfNeeded();expect(await scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await dep.click();await checkDestination();
 for(const activation of ['Enter','Space']){await dep.focus();await dep.press(activation);await checkDestination();}
 const hop=panel.locator('.dv-live-chain [data-live-dep-for="WORK-1"]').first();await hop.click();await checkDestination();
 // Refresh changes row order and evidence while the destination retains focus.
 await key.evaluate(el=>{window.__dependencyTarget=el;});
 map['WORK-1'].state='done';map['WORK-2'].state='blocked';
 await page.evaluate(map=>window.viewer.controller.liveStatus.apply(map),map);
 await expect(key).toBeFocused();expect(await key.evaluate(el=>el===window.__dependencyTarget)).toBe(true);
 await dep.click();await checkDestination();
 await panel.screenshot({path:testInfo.outputPath('dependency-destination.png')});
 await dep.focus();await expect(key).not.toBeFocused();await expect(key).toHaveCSS('outline-style','none');
});
test('E8 desktop page Parent controls validate preserve history export and demo',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await useProjectDownloads({page});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
 const src=page.locator('#src'),settings=async()=>{await page.locator('#editor-tab-inspect').click();await openStatusBoard(page,'jira');};await settings();
 const input=page.locator('#guide').getByLabel('Parent',{exact:true}),before=await src.inputValue();await input.fill('bad');await input.press('Enter');await expect(src).toHaveValue(before);await expect(page.locator('#guide .ierr')).toContainText('Jira key');
 for(const key of ['DOOR-100','INIT-100']){
  const previous=await src.inputValue();await input.fill(key);await input.press('Enter');await expect.poll(async()=>JSON.parse(await src.inputValue()).page.tracking.jira.epic).toContain(key);const changed=await src.inputValue();
  await page.locator('#undo-builder').click();await expect(src).toHaveValue(previous);await page.locator('#redo-builder').click();await expect(src).toHaveValue(changed);await settings();
 }
 const both=await src.inputValue();await page.locator('#guide').getByRole('button',{name:'Remove parent 1',exact:true}).click();await expect.poll(async()=>JSON.parse(await src.inputValue()).page.tracking.jira.epic).toEqual(['INIT-100']);await page.locator('#undo-builder').click();await expect(src).toHaveValue(both);await page.locator('#redo-builder').click();
 const demo=page.getByRole('checkbox',{name:'Demo live status',exact:true});await demo.check();await expect(page.locator('#docview g.node[data-dv-node="hardware"]')).toHaveClass(/dv-live-(todo|active|done|blocked)/);const final=await src.inputValue();
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();const files=await projectFiles(await pending),saved=JSON.parse(files[Object.keys(files).find(k=>k.endsWith('.spec.json'))]);
 expect(saved.page.sections[0].diagram.panels).toEqual(raw.page.sections[0].diagram.panels);await expect(page.locator('#docview .pt-live-status .dv-live-head .dv-live-note')).toContainText('Demo day');
 expect(saved.page.tracking.jira).toEqual({site:'https://acme.atlassian.net',epic:['INIT-100']});expect(await src.inputValue()).toBe(final);
});

test('E6 detail carrier has no panel link while authored detail navigation still works',async({page,server})=>{
 const root=await open(page,server),panel=root.locator('.pt-live-status');
 await expect(root.locator('#section-delivery [data-dv-node="hardware"] .card.dv-live-target')).toBeVisible();
 for(let visit=0;visit<2;visit++){
  await expect(panel).toBeVisible();
  await expect(panel.locator('tr[data-live-coverage-for="HW-123"],.dv-live-chip')).toHaveCount(0);await root.locator('#section-delivery [data-dv-detail="hardware"]').click();
  const child=root.locator('[data-dv-detail-preview] [data-dv-node="child"] .card');
  await expect(child).toBeVisible();await expect(panel).toBeHidden();
  // The rendered back button includes the arrow in its accessible name.
  const back=root.locator('[data-dv-detail-preview] .detail-breadcrumb').getByRole('button',{name:/Overview$/});
  await expect(back).toBeVisible();await back.click();
  await expect(root.locator('[data-dv-detail-preview]')).toHaveCount(0);
 }
});

test('L4 unlinked detail carriers have no panel links',async({page,server})=>{
 const spec=fixture();delete spec.page.sections[0].diagram.nodes.hardware.detail;
 const child=spec.page.sections[1].diagram;child.nodes.end={title:'End'};child.rows=[['child','end']];child.edges=[{from:'child',to:'end',label:'Unlinked call',tickets:['BE-68']}];
 const root=await open(page,server,spec),panel=root.locator('.pt-live-status');
 for(const key of ['HW-123','BE-68'])await expect(panel.locator('tr[data-live-coverage-for="'+key+'"]')).toHaveCount(0);await expect(panel.locator('.dv-live-chip')).toHaveCount(0);
 await expect(root.locator('.dv-live-carrier-preview')).toHaveCount(0);await expect(root.locator('#section-detail')).toBeHidden();expect(await page.locator('#flowspec').evaluate(el=>JSON.parse(el.textContent))).toEqual(spec);
});

test('L3 L4 L5 L10 live-status panel is beside the diagram without a click and keeps its print paint',async({page,server})=>{
 const root=await openStory(page,server),panel=root.locator('.pt-live-status'),body=panel.locator('.pbody'),head=body.locator('.dv-live-head');
 await expect(body).toBeVisible();await expect(panel.locator('.ptitle')).toHaveText('Epic status');
 const diagram=root.locator('.section-layout-tile[data-layout-key="diagram"]'),tile=panel.locator('xpath=ancestor::*[contains(@class,"section-layout-tile")][1]');
 // Default arrangement (Chuck 2026-10-27): panel in the left half, diagram with attached step controls in the right half, both visible on open.
 const a=await diagram.boundingBox(),b=await tile.boundingBox();expect(b.x+b.width).toBeLessThanOrEqual(a.x+2);expect(Math.abs(b.y-a.y)).toBeLessThan(2);expect(b.width).toBeGreaterThan(300);
 await expect(head.locator('.dv-live-connection')).toHaveAttribute('data-state','demo');await expect(head.locator('.dv-live-connection')).toContainText('Demo, refreshed');await expect(root.locator('time.dv-live-updated')).toHaveCount(0);
 await expect(root.locator('.reader-navigation > .dv-live-control')).toHaveCount(0);await expect(root.locator('.dv-live-popover[popover],.dv-live-panel[popover],.dv-live-carrier-preview[popover]')).toHaveCount(0);
 await body.locator('.dv-live-toggle').click();await expect(root.locator('.dv-live-comm-failure')).toHaveCount(0);await expect(root.locator('.dv-jira-cue').first()).toBeVisible();await body.locator('.dv-live-toggle').click();await expect(root.locator('.dv-live-target').first()).toBeVisible();
 await body.getByRole('button',{name:'Next day',exact:true}).click();await expect(head.locator('.dv-live-note')).toContainText('Day 2');
 for(let day=3;day<=12;day++)await body.getByRole('button',{name:'Next day',exact:true}).click();
 await expect(body.locator('tr[data-live-coverage-for="UX-90"]')).toContainText('NOT ON DIAGRAM');await expect(body.locator('.dv-live-epic-progress')).toContainText('7 of 8 on diagram');
 await expect(body.locator('tr[data-live-coverage-for="HW-124"],.dv-live-chip')).toHaveCount(0);
 await page.emulateMedia({media:'print'});await expect(body).not.toBeEmpty();await expect(body.getByRole('table',{name:'Tickets',exact:true})).toBeVisible();await expect(body.getByRole('table',{name:'Proof',exact:true})).toBeVisible();
});

test('L4 loaded external carriers have no panel links without another load',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'coverage-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'coverage-native.html'),'<style>body{margin:0}#host{position:fixed;inset:0}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./coverage-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/coverage-native.html');await page.waitForFunction(()=>!!window.mount);
 for(const detailOnly of [false,true]){
  await page.evaluate(detailOnly=>{
   const panels=[{id:'status',type:'live-status',title:'Epic status'}];
   const raw={page:{sections:[{id:'main',diagram:{panels,nodes:{parent:{title:'Parent',tickets:['AA-1'],detail:{spec:'approved',section:'entry'}}},rows:[['parent']]}}]}};
   const remote={page:{tracking:{jira:{site:'https://detail.test',epic:'EP-1'}},sections:[{id:'entry',heading:'Entry',diagram:{panels,nodes:{entry:{title:'Entry'}},rows:[['entry']]}},{id:'unrelated',detailOnly,heading:'Unrelated work',diagram:{nodes:{child:{title:'Remote carrier',tickets:['CH-1']},end:{}},rows:[['child','end']],edges:[{from:'child',to:'end',label:'Remote call',tickets:['CH-2']}]}}]}};
   window.__coverageLoads=0;window.__coverageSource=JSON.stringify([raw,remote]);window.__coverageRaw=[raw,remote];
   window.viewer=window.mount(document.querySelector('#host'),raw,{loadDetail:async()=>{window.__coverageLoads++;return remote;},liveStatus:{provider:async()=>({'AA-1':{state:'done'},'CH-1':{state:'active',epic:'EP-1'},'CH-2':{state:'blocked',epic:'EP-1'}})}});
  },detailOnly);
  const root=page.locator('#host');await root.locator('[data-dv-detail="parent"]').click();await expect(root.locator('[data-dv-detail-preview]')).toBeVisible();
  const panel=root.locator('[data-dv-detail-preview] .pt-live-status');
  for(const key of ['CH-1','CH-2'])await expect(panel.locator('tr[data-live-coverage-for="'+key+'"]')).toHaveCount(0);await expect(panel.locator('.dv-live-chip')).toHaveCount(0);
  expect(await page.evaluate(()=>window.__coverageLoads)).toBe(1);await expect(root.locator('.dv-live-carrier-preview')).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify(window.__coverageRaw))).toBe(await page.evaluate(()=>window.__coverageSource));await page.evaluate(()=>window.viewer.destroy());await expect(root).toBeEmpty();
 }
});

/* Carriers without canvas badges (#762, Chuck 2026-10-27): node/edge paint, coins and the break glyph carry state.
 R1 no .dv-live-badge after apply; a node card click and an edge-label click open the ticket popover; the node
    links trigger keeps its own menu.
 R2 keyboard: in the reader a ticketed node card and edge label are buttons named for their tickets; Enter/Space
    opens the popover, Escape returns focus to the carrier; Tickets table coverage and First blocker focus the carrier.
 R3 Workbench authoring: demo paint shows no badges, carriers stay non-focusable and a card click selects for
    editing without opening the popover. */
const LIVE_SKINS=['aurora','terminal','pastel','blueprint','rose','lavender','lilac','daylight','editorial'];
async function demoDay(root,day){
 const next=root.getByRole('button',{name:'Next day',exact:true});
 for(;;){const note=await root.locator('.dv-live-note').textContent();const current=Number(/Day (\d+)/.exec(note)[1]);if(current>=day)return;await next.click();await expect(root.locator('.dv-live-note')).toContainText('Day '+(current+1)+' —');}
}
test('R1 carriers paint without canvas badges and open the ticket popover from the node card and edge label',async({page,server})=>{
 const root=await openStory(page,server),node=id=>root.locator('g.node[data-dv-node="'+id+'"]'),pop=root.locator('.dv-live-popover');await demoDay(root,4);
 for(const skin of LIVE_SKINS){await page.evaluate(s=>window.dvSetSkin(s),skin);await expect(root.locator('.dv-live-badge'),skin).toHaveCount(0);await expect(node('chime'),skin).toHaveClass(/dv-live-blocked/);}
 await cardClick(node('chime').locator('.card'));await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for Indoor chime');
 await expect(pop.getByRole('link',{name:'HW-124',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(pop).toBeHidden();
 await root.locator('text.lbl[data-dv-edge="0"]').click();await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for press');
 // The press edge carries HW-124 alone (#765 moved FW-46 to the controller); keys stay links named by the key.
 await expect(pop.getByRole('link',{name:'HW-124',exact:true})).toBeVisible();await expect(pop.getByRole('link',{name:'FW-46',exact:true})).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(pop).toBeHidden();
 await cardClick(node('mcu').locator('.card'));await expect(pop).toBeVisible();for(const key of ['FW-45','FW-46'])await expect(pop.getByRole('link',{name:key,exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await expect(pop).toBeHidden();
 await node('mcu').locator('.t1').click();await expect(pop).toHaveAttribute('aria-label','Live tickets for Doorbell controller');await page.keyboard.press('Escape');await expect(pop).toBeHidden();
 await node('mcu').locator('.nrefs-trigger').click();await expect(root.locator('.node-link-menu')).toBeVisible();await expect(pop).toBeHidden();
});
test('R1 edge lines labels live break segments and glyphs open Jira tickets with one keyboard stop',async({page,server})=>{
 const spec=fixture(),d=spec.page.sections[0].diagram;delete d.edges[2].label;d.edges[2].tickets=['FW-45'];
 const root=await open(page,server,spec),section=root.locator('#section-delivery'),pop=root.locator('.dv-live-popover');
 const line=index=>section.locator('path.edge[data-dv-edge="'+index+'"]'),label=index=>section.locator('text.lbl[data-dv-edge="'+index+'"]');
 await expect(line(1)).toHaveClass(/dv-live-missing/);
 await expect(line(1)).not.toHaveAttribute('tabindex');await expect(label(1)).toHaveAttribute('tabindex','0');
 await strokeClick(page,line(1));await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for event');
 await expect(pop.getByRole('link',{name:'BE-68',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/BE-68');await expect(pop.locator('.dv-live-ticket')).toHaveCount(1);
 await root.getByRole('heading',{name:'Connected doorbell delivery',exact:true}).click();await expect(pop).toBeHidden();await expect(label(1)).toBeFocused();
 await label(1).click();await expect(pop).toBeVisible();await page.keyboard.press('Escape');await expect(label(1)).toBeFocused();
 const failure=section.locator('g.dv-live-comm-failure[data-dv-edge="0"]');
 await expectCenteredBreak(failure);
 await strokeClick(page,failure.locator('.comm-before'));await expect(pop).toHaveAttribute('aria-label','Live tickets for press');
 for(const key of ['HW-124','FW-46'])await expect(pop.getByRole('link',{name:key,exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/'+key);
 await expect(pop.locator('.dv-live-ticket')).toHaveCount(2);await page.keyboard.press('Escape');await expect(label(0)).toBeFocused();
 await strokeClick(page,failure.locator('.comm-break path'));await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for press');await page.keyboard.press('Escape');await expect(label(0)).toBeFocused();
 await expect(label(2)).toHaveCount(0);await expect(line(2)).toHaveAttribute('tabindex','0');await strokeClick(page,line(2));
 await expect(pop).toHaveAttribute('aria-label','Live tickets for backend → ux');await expect(pop.getByRole('link',{name:'FW-45',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/FW-45');
 await page.keyboard.press('Escape');await expect(line(2)).toBeFocused();await page.keyboard.press('Enter');await expect(pop).toBeVisible();await page.keyboard.press('Escape');await page.keyboard.press(' ');await expect(pop).toBeVisible();
 await root.locator('.dv-live-toggle').click();await expect(pop).toBeHidden();await expect(root.locator('.dv-live-comm-failure')).toHaveCount(0);await expect(label(1)).toHaveAttribute('tabindex','0');await strokeClick(page,line(1));await expect(pop).toBeVisible();await page.keyboard.press('Escape');
 await root.locator('.dv-live-toggle').click();await section.locator('.path-chip[data-dv-path="retry"]').click();
 await strokeClick(page,line(1));await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for event');
});
test('R1 unlabeled blocked edges use their visible live break for pointer keyboard and restored focus',async({page,server})=>{
 const spec=fixture();delete spec.page.sections[0].diagram.edges[0].label;
 const root=await open(page,server,spec),section=root.locator('#section-delivery'),pop=root.locator('.dv-live-popover');
 const line=section.locator('path.edge[data-dv-edge="0"]'),failure=section.locator('g.dv-live-comm-failure[data-dv-edge="0"]');
 await expect(failure).toHaveAttribute('role','button');await expect(failure).toHaveAttribute('tabindex','0');await expect(line).not.toHaveAttribute('tabindex');
 await strokeClick(page,failure.locator('.comm-before'));await expect(pop).toBeVisible();await expect(pop).toHaveAttribute('aria-label','Live tickets for hardware → firmware');
 await expect(pop.getByRole('link',{name:'HW-124',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/HW-124');
 await page.keyboard.press('Escape');await expect(failure).toBeFocused();await expect(failure).toBeVisible();
 await page.keyboard.press('Enter');await expect(pop).toBeVisible();await page.keyboard.press('Escape');await page.keyboard.press(' ');await expect(pop).toBeVisible();await page.keyboard.press('Escape');
 await root.locator('.dv-live-toggle').click();await expect(root.locator('.dv-live-comm-failure')).toHaveCount(0);await expect(line).toHaveAttribute('tabindex','0');
 await root.locator('.dv-live-toggle').click();await strokeClick(page,failure.locator('.comm-break path'));await expect(pop).toBeVisible();await page.keyboard.press('Escape');await expect(failure).toBeFocused();
});
test('R2 keyboard reaches ticketed carriers without panel diagram links',async({page,server})=>{
 const root=await openStory(page,server),node=id=>root.locator('g.node[data-dv-node="'+id+'"]'),pop=root.locator('.dv-live-popover');await demoDay(root,4);
 const card=node('chime').locator('.card'),label=root.locator('text.lbl[data-dv-edge="1"]');
 await expect(card).toHaveAttribute('role','button');await expect(card).toHaveAttribute('tabindex','0');await expect(card).toHaveAttribute('aria-label',/^Live tickets for Indoor chime/);
 await expect(label).toHaveAttribute('role','button');await expect(label).toHaveAttribute('tabindex','0');await expect(label).toHaveAttribute('aria-haspopup','dialog');
 await card.focus();await page.keyboard.press('Enter');await expect(pop).toBeVisible();await expect(card).toHaveAttribute('aria-expanded','true');
 await page.keyboard.press('Escape');await expect(pop).toBeHidden();await expect(card).toBeFocused();
 await label.focus();await page.keyboard.press(' ');await expect(pop).toHaveAttribute('aria-label','Live tickets for ring');await page.keyboard.press('Escape');await expect(label).toBeFocused();
 await expect(node('mcu').locator('.card')).toHaveAttribute('aria-label',/waiting on HW-124/);
 const panel=root.locator('.pt-live-status');await expect(panel.locator('tr[data-live-coverage-for="HW-124"],.dv-live-chip')).toHaveCount(0);
});
test('R3 Workbench demo paint has no badges and a card click selects without the ticket popover',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).check();const view=page.locator('#docview');
 await expect(view.locator('g.node.dv-live-active,g.node.dv-live-todo,g.node.dv-live-done,g.node.dv-live-blocked').first()).toBeVisible();
 await expect(view.locator('.dv-live-badge')).toHaveCount(0);await expect(view.locator('.card[tabindex],text.lbl[role="button"]')).toHaveCount(0);
 await cardClick(view.locator('g.node[data-dv-node="firmware"] .card'));await expect(view.locator('.dv-live-popover')).toBeHidden();
 await expect(view.locator('g.node[data-dv-node="firmware"]')).toHaveClass(/\bdv-sel\b/);
 await expect(view.locator('.dv-live-pointer')).toHaveCount(0);await strokeClick(page,view.locator('path.edge[data-dv-edge="1"]'));await expect(view.locator('.dv-live-popover')).toBeHidden();
 await expect(view.locator('path.edge[data-dv-edge="1"]')).toHaveClass(/\bdv-sel\b/);
});

/* #863 Epic status panel consistency contract matrix (desktop reader and Workbench; no phone layouts):
| row | required state or element | fixture | scoped assertion | broken implementation it rejects |
|---|---|---|---|---|
| V1a | Live, Over time, First blocker, previous day and next day panel buttons | worked example with #live=demo on day 4, in each selectable theme picked from the reader's Contents Theme menu | inside the Epic status section, Jira controls and Jira/Trace mode buttons are asserted separately; every visible `.pt-live-status .reader-button` equals that section's `.playback-button` in computed border width, border style, border radius, background color, font family, font size and padding, with no property skipped except the background of the selected mode button; Live is asserted pressed, Status modes switch their distinct selected fill in every theme; Play is the shape and typography reference because inside the document no theme gives a pressed `tbtn` its own fill (the only such rule, style.core.css `:is(.mbtn,.tbtn,.schip,.pathbtn)[aria-pressed=true]` for Rose, Lavender and Lilac, is overridden by their later `.docview :is(.mbtn,.tbtn,.schip)` rule), and the reader renders no other pressed `tbtn` (its pressed mode toggles are `.mbtn`, with a different fill) | browser-default buttons (2px outset, radius 0, #efefef); a fixed pastel pill that is wrong in Aurora, Blueprint and Terminal; a special look on any button except the selected mode button, which alone may have its own background (Chuck, 2026-11-04) |
| V1b | the connector action button (Allow Jira) | frozen fixture with the claude connector stub in approval mode, where the Flagged search already answered so Live shows beside it | the visible Live and Allow Jira buttons equal the section's Play button on the same properties | styling only the demo and Live buttons |
| V2 | in-progress color word in the worked example | worked example with #live=demo on day 2 | the section's first prose paragraph names "blue in progress" and no orange or amber while an active edge renders --dv-live-active blue (the skill description is checked in tests/live-status-panel.test.js) | leaving "orange in progress" |
| V3 | Workbench Demo live status connection label | frozen fixture pasted into the Workbench, Demo live status checked, then Next day | the Epic status `.dv-live-connection` has data-state demo and its text starts with the source label "Demo", as the reader's #live=demo does (the refresh wording after the comma is not pinned) | the provider labelled "Host"; relabelling only the source while the state stays connected ("Demo connected") |
*/
test.describe('#863 Epic status panel consistency',()=>{
 const sides=['Top','Right','Bottom','Left'];
 const LOOK=[...sides.map(s=>'border'+s+'Width'),...sides.map(s=>'border'+s+'Style'),'borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius','backgroundColor','fontFamily','fontSize',...sides.map(s=>'padding'+s)];
 // Compare Jira controls and Status modes separately; both retain Play's shape and typography.
 const looks=section=>section.evaluate((sec,props)=>{
  const read=el=>{const style=getComputedStyle(el);return Object.fromEntries(props.map(p=>[p,style[p]]));};
  const shown=el=>el.getClientRects().length>0,plays=[...sec.querySelectorAll('.playback-button')].filter(shown),buttons=[...sec.querySelectorAll('.pt-live-status .reader-button')].filter(shown);
  const record=el=>({name:el.textContent.trim(),pressed:el.getAttribute('aria-pressed')==='true',look:read(el)});
  return {plays:plays.length,play:plays.length===1?read(plays[0]):null,buttons:buttons.filter(el=>!el.classList.contains('dv-status-mode')).map(record),modes:buttons.filter(el=>el.classList.contains('dv-status-mode')).map(record)};
 },LOOK);
 const differences=result=>[...result.buttons,...result.modes].flatMap(b=>LOOK.filter(p=>b.look[p]!==result.play[p] && !(b.pressed && p==='backgroundColor')).map(p=>b.name+' '+p+': '+b.look[p]+' vs Play '+result.play[p]));
 const expectModes=(result,active='Jira')=>{
  expect(result.modes.map(b=>b.name)).toEqual(['Jira','Trace']);
  expect(result.modes.map(b=>b.pressed)).toEqual(result.modes.map(b=>b.name===active));
  const chosen=result.modes.find(b=>b.pressed),other=result.modes.find(b=>!b.pressed);
  expect(chosen.look.backgroundColor,'selected Status mode has a distinct fill').not.toBe(other.look.backgroundColor);
  expect(other.look.backgroundColor,'unselected Status mode retains Play fill').toBe(result.play.backgroundColor);
 };
 test('V1 desktop demo header buttons match the section Play button in every reader theme',async({page,server})=>{
  const root=await openStory(page,server),panel=root.locator('.pt-live-status'),section=root.locator('.doc-sec:has(.pt-live-status)');
  await expect(section).toHaveCount(1);await demoDay(root,4);await expect(panel.getByRole('button',{name:'First blocker',exact:true})).toBeVisible();
  const first=await looks(section);expectModes(first);expect(first.plays).toBe(1);expect(first.buttons.map(b=>b.name)).toEqual(['Live','Over time','<','>','First blocker']);
  // The pressed state is the one compared: Live is on throughout.
  expect(first.buttons.map(b=>b.pressed)).toEqual([true,false,false,false,false]);
  // Contrasting precondition: the reference is the default theme's pill, not a browser default.
  expect(first.play).toMatchObject({borderTopStyle:'solid',borderTopWidth:'1px',borderTopLeftRadius:'999px'});
  const toggle=root.locator('.reader-top>button'),plays=new Set();
  for(const skin of ['pastel','aurora','blueprint','terminal','rose','lavender','lilac']){
   if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
   await root.locator('.reader-theme-menu>summary').click();await root.locator('[data-reader-skin="'+skin+'"]').click();
   await expect(root).toHaveClass(new RegExp('(^|\\s)sk-'+skin+'(\\s|$)'));await page.mouse.move(0,0);
   // Theme transitions settle on both buttons before they are compared.
   await expect.poll(async()=>differences(await looks(section)),{message:skin+' Epic status header buttons match Play'}).toEqual([]);
   const settled=await looks(section);expect(settled.buttons.map(b=>b.name),skin).toEqual(['Live','Over time','<','>','First blocker']);expect(settled.buttons.map(b=>b.pressed),skin+' Live stays pressed').toEqual([true,false,false,false,false]);plays.add(JSON.stringify(settled.play));
   expectModes(settled);
   await panel.getByRole('button',{name:'Trace',exact:true}).click();await expect(panel.locator('.dv-live-head')).toHaveCount(0);
   await expect.poll(async()=>{const result=await looks(section);return differences({...result,buttons:[]});},{message:skin+' Status mode shape matches Play in Trace view'}).toEqual([]);
   expectModes(await looks(section),'Trace');await panel.getByRole('button',{name:'Jira',exact:true}).click();await expect(panel.getByRole('button',{name:'First blocker',exact:true})).toBeVisible();
  }
  expect(plays.size,'the themes give Play different looks').toBeGreaterThanOrEqual(4);
 });
 test('V1 desktop connector action button matches the section Play button',async({page,server})=>{
  const {root}=await openClaude(page,server,'approval'),section=root.locator('#section-delivery'),panel=section.locator('.pt-live-status');
  // Approval mode: the Flagged search has answered, so Live shows beside the action.
  await expect(panel.getByRole('button',{name:'Allow Jira',exact:true})).toBeVisible();await expect(panel.locator('.dv-live-toggle')).toBeVisible();
  const first=await looks(section);expectModes(first);expect(first.plays).toBe(1);expect(first.buttons.map(b=>b.name)).toEqual(['Live','Allow Jira','No blockers']);
  expect(first.play).toMatchObject({borderTopStyle:'solid',borderTopWidth:'1px',borderTopLeftRadius:'999px'});
  await expect.poll(async()=>differences(await looks(section)),{message:'Allow Jira matches Play'}).toEqual([]);
 });
 test('V2 desktop worked example prose names the rendered in-progress color',async({page,server})=>{
  const root=await openStory(page,server),panel=root.locator('.pt-live-status'),section=root.locator('.doc-sec:has(.pt-live-status)');
  await demoDay(root,2);const edge=section.locator('path.edge[data-dv-edge="0"]');await expect(edge).toHaveClass(/dv-live-active/);await expect(edge).toHaveCSS('stroke',statusLine('active'));
  const prose=section.locator('.sec-text[data-dv-para="0"]');await expect(prose).toContainText('blue in progress');await expect(prose).not.toContainText(/orange|amber/i);
 });
 test('V3 desktop Workbench Demo live status names its source Demo like the reader demo',async({page,server})=>{
  const reader=await openStory(page,server),readerConnection=reader.locator('.pt-live-status .dv-live-connection');
  await expect(readerConnection).toHaveAttribute('data-state','demo');await expect(readerConnection).toHaveText(/^Demo(?=,|$)/);
  await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
  const panel=page.locator('#docview .pt-live-status'),connection=panel.locator('.dv-live-connection');
  // Contrasting precondition: without demo data the panel has no connection line.
  await expect(connection).toBeHidden();
  await page.getByRole('checkbox',{name:'Demo live status',exact:true}).check();
  await expect(connection).toBeVisible();await expect(connection).toHaveAttribute('data-state','demo');await expect(connection).toHaveText(/^Demo(?=,|$)/);
  // A real Next day click comes after the preview provider has answered; the label stays Demo.
  await panel.getByRole('button',{name:'Next day',exact:true}).click();await expect(panel.locator('.dv-live-note')).toHaveText('Demo day 2');
  await expect(panel.getByRole('button',{name:'Over time',exact:true})).toHaveCount(0);
  await expect(connection).toHaveAttribute('data-busy','false');await expect(connection).toHaveAttribute('data-state','demo');await expect(connection).toHaveText(/^Demo(?=,|$)/);
  // #986: the Workbench demo steps back as well as forward, and stops at its first day.
  const previous=panel.getByRole('button',{name:'Previous day',exact:true});await expect(previous).toBeEnabled();await previous.click();await expect(panel.locator('.dv-live-note')).toHaveText('Demo day 1');await expect(previous).toBeDisabled();
 });
});

test('R4 desktop status multi-selection stays visible on local and imported nodes after focus and live updates',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1600,height:1200});
 const root=path.join(server.root,'status-selection'),workbench=path.join(root,'workbench');await mkdir(workbench,{recursive:true});
 for(const [from,to] of [['workbench.html','flowspec.html'],['catalog.json','catalog.json'],['starters.json','starters.json']])await cp(path.join(server.root,from),path.join(workbench,to));
 const specs={
  provider:{page:{title:'Shared status nodes',sections:[{diagram:{nodes:{a:{title:'Imported active',tickets:['SEL-2']},b:{title:'Imported blocked',tickets:['SEL-4']}},rows:[['a','b']],topologyExports:{core:{nodes:['a','b'],edges:[]}}}}]}},
  consumer:{page:{title:'Status selection',sections:[{id:'selection',diagram:{nodes:{local:{title:'Local todo',tickets:['SEL-1']},done:{title:'Local done',tickets:['SEL-3']}},rows:[['local','done']],topologyImports:[{spec:'provider',export:'core',as:'shared',position:{x:80,y:250}}],panels:[{id:'status',type:'live-status',title:'Status'}]}}]}}
 };
 for(const [id,spec] of Object.entries(specs)){const folder=path.join(root,'diagrams',id);await mkdir(folder,{recursive:true});await writeFile(path.join(folder,id+'.spec.json'),JSON.stringify(spec));await writeFile(path.join(folder,id+'.html'),'<!doctype html>');}
 const registryPath=path.join(root,'canon.json');await writeFile(registryPath,JSON.stringify({version:1,diagrams:Object.keys(specs).map(id=>({folder:'diagrams/'+id,owner:'group:default/test'}))}));
 await publishLibrary({registryPath,output:path.join(workbench,'diagrams.json')});
 await page.goto(server.origin+'/status-selection/workbench/flowspec.html?diagram=consumer');await expect(page.locator('#canon-reader-edit')).toBeEnabled();await page.locator('#canon-reader-edit').click();await prepareEditorSurface(page);
 const view=page.locator('#docview'),node=id=>view.locator('g.node[data-dv-node="'+id+'"]'),card=id=>node(id).locator('.card');
 const ids=['local','shared::a','done','shared::b'];
 expect(JSON.parse(await page.locator('#src').inputValue()).page.sections[0].diagram.nodes['shared::a']).toBeUndefined();
 await expect(view.locator('.dv-topology-boundary[data-topology-import="shared"]')).toBeVisible();
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).check();
 const paint=async id=>card(id).evaluate(el=>{const s=getComputedStyle(el);return {fill:s.fill,stroke:s.stroke,width:s.strokeWidth,dash:s.strokeDasharray,animation:s.animationName};});
 const assertSelection=async selected=>{
  for(const id of ids){
   if(selected.includes(id)){
    await expect(node(id)).toHaveClass(/\bdv-sel\b/);
    await expect(card(id),id+' persistent selection').toHaveCSS('outline-style','dashed');
    await expect(card(id)).toHaveCSS('outline-width','2px');await expect(card(id)).toHaveCSS('outline-offset','4px');
    expect(await card(id).evaluate(el=>getComputedStyle(el).outlineColor)).not.toBe('rgba(0, 0, 0, 0)');
   }else{await expect(node(id)).not.toHaveClass(/\bdv-sel\b/);await expect(card(id)).toHaveCSS('outline-style','none');}
  }
 };
 const select=async(id,modifiers=[])=>{await card(id).scrollIntoViewIfNeeded();const box=await card(id).boundingBox();await card(id).click({position:{x:box.width-6,y:box.height/2},modifiers});};
 const initial={};for(const [index,id] of ids.entries()){await expect(node(id)).toHaveAttribute('data-live-appearance',['todo','active','done','blocked'][index]);initial[id]=await paint(id);}
 await select('local');await select('shared::a',['Shift']);await expect(node('shared::a')).toBeFocused();await assertSelection(['local','shared::a']);
 await select('done',['ControlOrMeta']);await select('shared::b',['Meta']);await assertSelection(ids);
 // Moving keyboard focus out of the SVG must not erase any selected member.
 await prepareEditorSurface(page);
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).focus();await assertSelection(ids);
 for(const id of ids)expect(await paint(id),id+' status appearance survives selection').toEqual(initial[id]);
 await view.screenshot({path:testInfo.outputPath('status-multi-selection.png')});
 await view.getByRole('button',{name:'Next day',exact:true}).click();await assertSelection(ids);
 for(const [index,id] of ids.entries())await expect(node(id)).toHaveAttribute('data-live-appearance',['active','done','blocked','todo'][index]);
 await select('done',['ControlOrMeta']);await assertSelection(['local','shared::a','shared::b']);
 await select('shared::b',['Meta']);await select('shared::a',['Shift']);await assertSelection(['local']);
 await select('shared::a',['Shift']);await select('done');await assertSelection(['done']);
 await page.keyboard.press('Escape');await assertSelection([]);
 // A full demo toggle rebuilds the SVG. Fresh selections must receive the same
 // treatment, and ordinary cards retain their existing marching-ants stroke.
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).uncheck();
 await select('local');await select('shared::a',['Shift']);
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).focus();
 for(const id of ['local','shared::a']){await expect(card(id)).toHaveCSS('stroke-width','3.5px');await expect(card(id)).toHaveCSS('stroke-dasharray','7px, 5px');await expect(card(id)).toHaveCSS('animation-name','none');}
 await page.getByRole('checkbox',{name:'Demo live status',exact:true}).check();await select('local');await select('shared::a',['Shift']);await assertSelection(['local','shared::a']);
});

/* Canvas label hygiene (#761, Chuck 2026-10-27).
 L1 on every demo day: no per-badge waiting tags; a live-blocked edge shows its break glyph with no canvas text
    (the keys stay in the group's aria-label, the badge and its popover); no dv-live text label box intersects
    another, an edge label, a step coin, a badge or a node card. */
async function liveLabelBoxes(page){
 return page.evaluate(()=>{
  const root=document.querySelector('#docview'),shown=el=>el.checkVisibility() && el.getBoundingClientRect().width>0;
  const box=el=>{const r=el.getBoundingClientRect(),owner=el.closest('[data-dv-edge],[data-dv-node]');return {l:r.left,t:r.top,r:r.right,b:r.bottom,id:(el.getAttribute('class')||el.tagName)+' '+(owner?owner.getAttribute('data-dv-edge')??owner.getAttribute('data-dv-node'):'')+' "'+(el.textContent||'').trim().slice(0,40)+'"'};};
  const all=sel=>[...root.querySelectorAll(sel)].filter(shown).map(box);
  return {labels:all('text[class*="dv-live-"]:not(.lbl)'),edgeLabels:all('text.lbl'),coins:all('g.coin'),cards:all('.node .card'),badges:all('.dv-live-badge>circle'),
   tags:root.querySelectorAll('.dv-live-waiting-tag').length,breakLabels:root.querySelectorAll('.dv-live-break-label').length,
   breaks:[...root.querySelectorAll('g.dv-live-comm-failure')].map(el=>el.getAttribute('aria-label'))};
 });
}
const overlaps=(a,b)=>a.l<b.r && b.l<a.r && a.t<b.b && b.t<a.b;
test('L1 every demo day keeps live text off edge labels, coins, badges and node cards',async({page,server})=>{
 const root=await openStory(page,server);let breaks=0;
 for(let day=1;day<=12;day++){
  await demoDay(root,day);const seen=await liveLabelBoxes(page);
  expect(seen.tags,'day '+day+' waiting tags').toBe(0);
  expect(seen.breakLabels,'day '+day+' live break text').toBe(0);
  for(const label of seen.breaks){breaks++;expect(label,'day '+day+' break keeps its keys for assistive tech').toMatch(/[A-Z]+-\d+/);}
  seen.labels.forEach((a,i)=>{
   seen.labels.slice(i+1).forEach(b=>expect(overlaps(a,b),'day '+day+': '+a.id+' overlaps '+b.id).toBe(false));
   for(const kind of ['edgeLabels','coins','badges','cards'])seen[kind].forEach(c=>expect(overlaps(a,c),'day '+day+': '+a.id+' overlaps '+kind+' '+c.id).toBe(false));
  });
 }
 expect(breaks,'blocked days still draw the break glyph').toBeGreaterThan(0);
});

/* Live paint keeps Node Styles classes while shared status tokens control appearance.
 P1 nodes wear `node-styled ns-<preset>` (todo slate, active azure, done moss, blocked/missing rose, waiting slate or rose by upstream tone);
    edges and node cards use the repository status color in light and dark skins; coins use the status fill tint (Done 14%, other ticket states 15%). Coin numerals follow the
    engine's step-colour rule (stepCircleInk: black or white, whichever contrasts more), which is black on every live fill.
 P2 missing carriers have a dashed red outline/stroke; blocked ones are solid.
 P3 an authored node `style` yields to live state and returns when Live is turned off. */
const LIVE_PRESET={todo:'slate',active:'azure',done:'moss',blocked:'rose',missing:'rose'};
function statusLine(state){return {todo:'rgb(143, 180, 255)',active:'rgb(0, 157, 255)',done:'rgb(46, 214, 0)',blocked:'rgb(232, 23, 23)',missing:'rgb(232, 23, 23)'}[state];}
async function presetLine(page,token){
 return page.evaluate(t=>{
  const svg=document.querySelector('#docview g.node').ownerSVGElement,g=document.createElementNS('http://www.w3.org/2000/svg','g');g.setAttribute('class','node ns-'+t+(t==='azure'?' dv-live-active':''));svg.appendChild(g);
  const probe=document.createElement('span');probe.style.color=getComputedStyle(g).getPropertyValue('--ns-line').trim();document.body.appendChild(probe);const color=getComputedStyle(probe).color;probe.remove();g.remove();return color;
 },token);
}
test('P1 live nodes wear Node Styles presets; Active coins keep pale Azure interiors in daylight and aurora',async({page,server})=>{
 const root=await openStory(page,server),node=id=>root.locator('g.node[data-dv-node="'+id+'"]');
 await demoDay(root,2);
 for(const skin of ['daylight','aurora']){
  await page.evaluate(s=>window.dvSetSkin(s),skin);await expect.poll(()=>node('button').evaluate(el=>el.style.getPropertyValue('--dv-live-ink'))).toBe(skin==='aurora'?'#ffffff':'#000000');
  await expect(root.locator('path.edge[data-dv-edge="0"]'),skin).toHaveClass(/dv-live-active/);
  await expect(root.locator('path.edge[data-dv-edge="0"]'),skin+' active edge').toHaveCSS('stroke',statusLine('active'));
  const coins=await root.locator('g.coin[data-dv-step]').evaluateAll(els=>els.map(el=>({state:(/dv-live-(todo|active|done|blocked|missing)/.exec(el.getAttribute('class'))||[])[1],fill:getComputedStyle(el.querySelector('circle')).fill,ink:getComputedStyle(el.querySelector('text')).fill})).filter(c=>c.state));
  expect(coins.length,skin+' painted coins').toBeGreaterThan(0);
  for(const coin of coins){expect(coin.fill).toContain('/ '+(coin.state==='done'?'0.14':'0.15')+')');expect(coin.ink).toBe(skin==='aurora'?'rgb(255, 255, 255)':'rgb(0, 0, 0)');}
 }
 await demoDay(root,4);
 // Day 4: mcu waits red on blocked HW-124; ingest waits light blue on unfinished FW-45.
 for(const [id,token] of [['chime','rose'],['button','azure'],['mcu','rose'],['ingest','slate']]){await expect(node(id),id).toHaveClass(/\bnode-styled\b/);await expect(node(id),id).toHaveClass(new RegExp('\\bns-'+token+'\\b'));}
 for(const skin of ['daylight','aurora']){
  await page.evaluate(s=>window.dvSetSkin(s),skin);
  for(const [id,token] of [['chime','rose'],['button','azure'],['mcu','rose'],['ingest','slate']])await expect(node(id).locator('.card'),skin+' '+id).toHaveCSS('stroke',statusLine({rose:'blocked',slate:'todo',azure:'active',moss:'done'}[token]));
  await expect(root.locator('path.edge[data-dv-edge="3"]'),skin+' grey waiting edge').toHaveClass(/dv-live-waiting/);await expect(root.locator('path.edge[data-dv-edge="3"]'),skin+' grey waiting edge').toHaveCSS('stroke',statusLine('todo'));
 }
});
test('P2 missing carriers are dotted rose, blocked ones solid rose',async({page,server})=>{
 const root=await openStory(page,server),node=id=>root.locator('g.node[data-dv-node="'+id+'"]');await demoDay(root,6);
 await expect(node('app')).toHaveClass(/dv-live-missing/);await expect(node('app')).toHaveClass(/\bns-rose\b/);
 await expect(node('app').locator('.card')).toHaveCSS('stroke-dasharray','6px, 4px');
 await expect(root.locator('path.edge[data-dv-edge="4"]')).toHaveClass(/dv-live-missing/);await expect(root.locator('path.edge[data-dv-edge="4"]')).toHaveCSS('stroke-dasharray','6px, 4px');
 await expect(node('chime')).toHaveClass(/dv-live-blocked/);await expect(node('chime').locator('.card')).toHaveCSS('stroke-dasharray','none');
});
test('P3 an authored node style yields to live paint and returns when Live is off',async({page,server})=>{
 for(const authored of ['teal','amber']){
  const spec=fixture();spec.page.sections[0].diagram.nodes.hardware.style=authored;
  const root=await open(page,server,spec),hw=root.locator('#section-delivery g.node[data-dv-node="hardware"]');
  await expect(hw).toHaveClass(/dv-live-active/);await expect(hw).toHaveClass(/\bns-azure\b/);await expect(hw).not.toHaveClass(new RegExp('\\bns-'+authored+'\\b'));
  const live=root.locator('.dv-live-toggle');await live.click();await expect(hw).not.toHaveClass(/dv-live-active/);
  await expect(hw).toHaveClass(/\bnode-styled\b/);await expect(hw).toHaveClass(new RegExp('\\bns-'+authored+'\\b'));await expect(hw).not.toHaveClass(/\bns-azure\b/);
  await expect(hw.locator('.card')).toHaveCSS('stroke',await presetLine(page,authored));
  await live.click();await expect(hw).toHaveClass(/\bns-azure\b/);
 }
});

test('G2 G7 G11 GitHub icons carry state checks and review in the Tickets table and popover while Jira-only stays plain',async({page,server})=>{
 await page.addInitScript({content:'('+stubLiveClaude.toString()+')("data");('+stubLiveGithub.toString()+')();'});await page.emulateMedia({reducedMotion:'reduce'});
 const spec={page:{tracking:{jira:{site:'https://acme.atlassian.net'},github:{repos:['acme/firmware']}},sections:[{diagram:{nodes:{a:{title:'Work',tickets:['HW-123'],prs:[742,755,700,701].map(n=>'https://github.com/acme/firmware/pull/'+n).concat('https://code.test/pull/1')}},rows:[['a']],panels:[{id:'status',type:'live-status',title:'Epic status'}]}}]}};
 const root=await open(page,server,spec,false),node=root.locator('g.node[data-dv-node="a"]');await expect(node).toHaveClass(/dv-live-active/);const table=root.locator('.dv-live-tickets'),icons=table.locator('a.dv-live-pr-link[data-pr-state]');
 await expect(icons).toHaveCount(4);await expect(table.locator('a.dv-live-pr-link')).toHaveCount(5);
 // Open PRs share blue with Active; other PR/check colors retain the Pastel preset lines.
 const colour={open:'rgb(0, 157, 255)',merged:'rgb(155, 107, 206)',draft:'rgb(110, 137, 165)',closed:'rgb(209, 90, 99)'};
 for(const [n,state] of [[742,'open'],[755,'merged'],[700,'draft'],[701,'closed']]){const icon=table.locator('a.dv-live-pr-link[href="https://github.com/acme/firmware/pull/'+n+'"]');await expect(icon).toHaveAttribute('data-pr-state',state);await expect(icon).toHaveAttribute('aria-label',new RegExp('^Pull request #'+n+' Change '+n+' · '+state));await expect(icon).toHaveCSS('color',colour[state]);await expect(icon).toHaveCSS('animation-name','none');await expect(icon).not.toHaveText(/\S/);}
 await expect(table.locator('a[href="https://github.com/acme/firmware/pull/742"]')).toHaveAttribute('title',/checks failing · approved/);await expect(table.locator('a[href="https://github.com/acme/firmware/pull/742"]')).not.toHaveAttribute('title',/ago|updated/);
 await expect(table.locator('.dv-live-pr-checks[data-checks="failing"]')).toHaveCSS('background-color',colour.closed);await expect(table.locator('.dv-live-pr-checks[data-checks="passing"]')).toHaveCSS('background-color','rgb(83, 154, 67)');
 const plain=table.locator('a[href="https://code.test/pull/1"]');await expect(plain).toBeVisible();await expect(plain).not.toHaveAttribute('data-pr-state',/./);await expect(plain).toHaveAttribute('aria-label','Pull request #1 on code.test');
 await expect(root.locator('.dv-live-connection-github')).toHaveText('GitHub connected');await expect(root.locator('.dv-live-connection')).toHaveAttribute('data-state','connected');
 const card=node.locator('.card');await card.focus();await page.keyboard.press('Enter');const pop=root.locator('.dv-live-popover');await expect(pop).toBeVisible();await expect(pop.locator('a.dv-live-pr-link[data-pr-state]')).toHaveCount(4);await expect(pop.locator('a.dv-live-pr-link[href="https://github.com/acme/firmware/pull/742"]')).toHaveCSS('color',colour.open);
 await page.keyboard.press('Escape');await expect(pop).toBeHidden();await expect(card).toBeFocused();
});
test('G2 G11 Jira-only connector retains plain PR links without GitHub evidence and says so on the connection line',async({page,server})=>{
 const {root}=await openClaude(page,server,'data');await expect(root.locator('g.node').first()).toHaveClass(/dv-live-active/);
 await expect(root.locator('.dv-live-tickets a[href="https://github.com/acme/firmware/pull/88"]').first()).toBeVisible();await expect(root.locator('a.dv-live-pr-link[data-pr-state]')).toHaveCount(0);await expect(root.locator('.dv-live-pr-checks')).toHaveCount(0);
 await expect(root.locator('.dv-live-connection-github')).toBeHidden();await expect(root.locator('.dv-live-connection')).toHaveAttribute('data-state','connected');await expect(root.locator('.dv-live-connection')).not.toContainText('GitHub');
});
test('G12 desktop GitHub scope validates repos and org with one Undo Redo and export',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await useProjectDownloads({page});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
 const src=page.locator('#src'),settings=async()=>{await page.locator('#editor-tab-inspect').click();await openStatusBoard(page,'jira');};await settings();const input=page.locator('#guide').getByLabel('GitHub scope',{exact:true});
 const before=await src.inputValue();await input.fill('bad scope!');await input.press('Enter');await expect(src).toHaveValue(before);await expect(page.locator('#guide .ierr')).toContainText('owner/repo');
 for(const [value,want] of [['acme/firmware, acme/backend',{repos:['acme/firmware','acme/backend']}],['org:acme',{org:'acme'}]]){
  const previous=await src.inputValue();await input.fill(value);await input.press('Enter');await expect.poll(async()=>JSON.parse(await src.inputValue()).page.tracking.github).toEqual(want);const changed=await src.inputValue();await page.locator('#undo-builder').click();await expect(src).toHaveValue(previous);await page.locator('#redo-builder').click();await expect(src).toHaveValue(changed);await settings();
 }
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();const files=await projectFiles(await pending),saved=JSON.parse(files[Object.keys(files).find(k=>k.endsWith('.spec.json'))]);expect(saved.page.tracking.github).toEqual({org:'acme'});expect(saved.page.tracking.jira).toEqual(raw.page.tracking.jira);
});

test('I1 desktop initiative parent auto-detection renders story totals epic context and undisplayed blockers',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1600,height:1200});
 await page.addInitScript(()=>{
  const issue=(key,title,level,state,parent)=>({key,fields:{summary:title,issuetype:{name:level===2?'Program':level===1?'Epic':'Story',hierarchyLevel:level},status:{name:state==='done'?'Done':state==='blocked'?'Blocked':'In Progress',statusCategory:{key:state==='done'?'done':'indeterminate'}},assignee:{displayName:'Alex'},...(parent?{parent:{key:parent}}:{})}});
  const records={
   'INIT-100':issue('INIT-100','Connected resident experience',2,'active'),
   'EP-101':issue('EP-101','Resident notifications',1,'active','INIT-100'),
   'EP-102':issue('EP-102','Device event delivery',1,'active','INIT-100'),
   'ST-1':issue('ST-1','Show the resident notification',0,'done','EP-101'),
   'ST-2':issue('ST-2','Deliver the notification payload',0,'active','EP-101'),
   'ST-3':issue('ST-3','Stabilize the device event signal',0,'blocked','EP-102')
  };
  records['ST-2'].fields.issuelinks=[{type:{inward:'is blocked by'},inwardIssue:records['ST-3']}];
  window.__initiativeWatches=[];
  const result=input=>{const parent=/^parent = ([A-Z0-9-]+)/.exec(input.jql),keys=/^key in \(([^)]+)\)/.exec(input.jql);let issues=parent?Object.values(records).filter(row=>row.fields.parent?.key===parent[1]):(keys?.[1].split(', ')||[]).map(key=>records[key]).filter(Boolean);if(input.jql.includes('Flagged'))issues=issues.filter(row=>row.key==='ST-3');return {payload:{issues}};};
  window.claude={use:async()=>({listTools:async()=>[{server:'Atlassian',tools:['getAccessibleAtlassianResources','searchJiraIssuesUsingJql']}],callTool:async(s,t,input)=>t==='getAccessibleAtlassianResources'?{payload:[{id:'cloud',url:'https://acme.atlassian.net'}]}:result(input),watchTool(s,t,input,handler){const watch={input,stopped:false};window.__initiativeWatches.push(watch);queueMicrotask(()=>{if(!watch.stopped)handler({type:'data',result:result(input)});});return ()=>{watch.stopped=true;};}})};
 });
 const spec={page:{title:'Connected resident experience',tracking:{jira:{site:'https://acme.atlassian.net',epic:['INIT-100','EP-101']}},sections:[{id:'delivery',heading:'Implementation progress',diagram:{nodes:{resident:{title:'Resident notification',tickets:['ST-1']},service:{title:'Notification service',tickets:['ST-2']}},rows:[['service','resident']],edges:[{from:'service',to:'resident',label:'Notify'}],steps:[{edge:'service->resident',text:'The device event reaches the resident'}],sectionLayout:{columns:24,default:[{x:0,y:0,w:10,h:18},{controls:'steps',x:0,y:18,w:10,h:5},{panel:'status',x:10,y:0,w:14,h:22}]},panels:[{id:'status',type:'live-status',title:'Delivery status'}]}}]}};
 const file=path.join(server.root,'initiative.spec.json'),out=path.join(server.root,'initiative.html');await writeFile(file,JSON.stringify(spec));execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);await page.goto(server.origin+'/initiative.html');
 const panel=page.locator('#docview .pt-live-status');await expect(panel.locator('.dv-live-scope')).toHaveText('Initiative · 2 epics');await expect(panel.locator('.dv-live-epic-key')).toHaveText('INIT-100');await expect(panel.locator('.dv-live-epic-title')).toHaveText('Connected resident experience');await expect(panel.locator('.dv-live-epic-progress')).toHaveText('1 of 3 stories done · 2 of 3 on diagram');
 await expect(panel.locator('tr[data-live-ticket]')).toHaveCount(3);await expect(panel.locator('tr[data-live-ticket="ST-3"] .dv-live-ticket-epic')).toHaveText('epic EP-102');await expect(panel.locator('tr[data-live-ticket="ST-1"] .dv-live-ticket-epic')).toHaveText('epic EP-101');await expect(panel.locator('tr[data-live-coverage-for="ST-3"]')).toContainText('NOT ON DIAGRAM');await expect(panel.locator('tr[data-live-coverage-for="ST-1"]')).toHaveCount(0);
 await expect(panel.locator('tr[data-live-ticket="ST-2"] .dv-live-dep')).toHaveAttribute('data-tone','red');await expect(panel.locator('.dv-live-blocker')).toContainText('ST-3');expect(await page.evaluate(()=>window.__initiativeWatches.filter(w=>w.input.jql==='parent = EP-101').length)).toBe(1);
 await panel.screenshot({path:testInfo.outputPath('initiative-board.png')});
});

test('X desktop exclusions and displayed dependencies use one deduplicated story total',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1600,height:1200});
 const spec={page:{title:'Delivery scope',tracking:{jira:{site:'https://acme.atlassian.net',epic:'IN-100',exclude:['ST-2','ST-3','ST-4','DEP-2']}},sections:[{id:'scope',heading:'Delivery stories',diagram:{
  nodes:{delivery:{title:'Manual additions',tickets:['ST-3','MAN-1','UNKNOWN-1','DEP-1']}},rows:[['delivery']],sectionLayout:{columns:24,default:[{x:0,y:0,w:7,h:12},{controls:'steps',x:0,y:12,w:7,h:5},{panel:'status',x:7,y:0,w:17,h:35}]},panels:[{id:'status',type:'live-status',title:'Delivery status'}],steps:[{nodes:['delivery'],text:'Deliver the selected work'}]
 }}]}};
 const map={'IN-100':{kind:'initiative',state:'active',title:'Resident delivery'},'EP-1':{kind:'epic',state:'active',initiatives:['IN-100']},
  'ST-1':{state:'done',epic:'EP-1',title:'Parent delivery'},'ST-2':{state:'done',epic:'EP-1',title:'Separate project'},'ST-3':{state:'done',epic:'EP-1',title:'Explicitly included work'},
  'ST-4':{state:'blocked',epic:'EP-1',title:'Unrelated blocked work',dependsOn:[{key:'UNRELATED-1',source:'jira'}]},'ST-5':{state:'todo',epic:'EP-1',title:'Waiting delivery',dependsOn:[{key:'DEP-1',source:'jira'},{key:'DEP-2',source:'jira'},{key:'UNKNOWN-2',source:'jira'}]},
  'MAN-1':{state:'done',title:'Manual work without an epic'},'DEP-1':{state:'done',title:'Shared upstream'},'DEP-2':{state:'blocked',title:'Required external delivery',epic:'OTHER-1'}};
 await page.addInitScript(map=>{window.flowviewLiveStatus={provider:async()=>map};},map);await open(page,server,spec,false);
 const panel=page.locator('#docview .pt-live-status');await expect(panel.locator('.dv-live-epic-progress')).toHaveText('4 of 8 stories done · 4 of 8 on diagram');
 await expect(panel.locator('[data-live-count="done"]')).toHaveText('done 4');await expect(panel.locator('[data-live-count="blocked"]')).toHaveText('blocked 1');await expect(panel.locator('.dv-live-epic-counts')).toHaveText('1 blocked · 1 waiting · 5 outside scope');
 const table=panel.getByRole('table',{name:'Tickets',exact:true});await expect(table.locator('tr[data-live-ticket]')).toHaveCount(8);await expect(table.locator('tr[data-live-ticket="ST-2"],tr[data-live-ticket="ST-4"],tr[data-live-ticket="UNRELATED-1"]')).toHaveCount(0);
 await expect(table.locator('tr[data-live-ticket="UNKNOWN-2"]')).toContainText('No status');await expect(table.locator('tr[data-live-coverage-for="DEP-2"]')).toContainText('DEPENDENCY ONLY');
 const exclusions=panel.getByRole('list',{name:'Excluded stories',exact:true});await expect(exclusions.locator('li')).toHaveCount(4);await expect(exclusions.getByRole('link',{name:'ST-2',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/ST-2');
 await expect(exclusions.locator('[data-live-excluded="ST-2"]')).toContainText('Separate project');await expect(exclusions.locator('[data-live-excluded="ST-3"]')).toContainText('Included by manual attachment');await expect(exclusions.locator('[data-live-excluded="DEP-2"]')).toContainText('Included as dependency');
 await expect(exclusions.locator('button,input')).toHaveCount(0);await page.setViewportSize({width:1600,height:1800});expect((await panel.boundingBox()).width).toBeGreaterThan(700);await panel.screenshot({path:testInfo.outputPath('status-exclusions.png')});
 await page.emulateMedia({media:'print'});await expect(panel.locator('.pbody')).toHaveCSS('overflow','visible');await expect(panel.locator('.pbody')).toHaveCSS('max-height','none');await expect(panel.locator('.dv-live-tickets-scroll')).toHaveCSS('overflow','visible');await expect(exclusions).toBeVisible();
});

test('X desktop exclusion controls validate deduplicate undo redo remove and export',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await useProjectDownloads({page});await page.goto(server.origin+'/workbench.html');
 const spec=structuredClone(raw);spec.page.tracking.jira.epic='DOOR-100';spec.page.tracking.github={org:'acme'};await paste(page,JSON.stringify(spec));await prepareEditorSurface(page);
 const src=page.locator('#src'),settings=async()=>{await page.locator('#editor-tab-inspect').click();await openStatusBoard(page,'jira');};await settings();const input=page.locator('#guide').getByLabel('Exclude story',{exact:true});
 const before=await src.inputValue();await input.fill('bad');await input.press('Enter');await expect(src).toHaveValue(before);await expect(page.locator('#guide .ierr')).toContainText('Jira key');
 await input.fill('HW-124');await input.press('Enter');await expect.poll(async()=>JSON.parse(await src.inputValue()).page.tracking.jira.exclude).toEqual(['HW-124']);const added=await src.inputValue();
 await input.fill('HW-124');await input.press('Enter');await expect(src).toHaveValue(added);await page.locator('#undo-builder').click();await expect(src).toHaveValue(before);await page.locator('#redo-builder').click();await expect(src).toHaveValue(added);await settings();
 await page.locator('#guide').getByRole('button',{name:'Remove excluded story 1',exact:true}).click();await expect.poll(async()=>JSON.parse(await src.inputValue()).page.tracking.jira.exclude).toBeUndefined();await page.locator('#undo-builder').click();await expect(src).toHaveValue(added);
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();const files=await projectFiles(await pending),saved=JSON.parse(files[Object.keys(files).find(k=>k.endsWith('.spec.json'))]);
 expect(saved.page.tracking).toEqual({jira:{...spec.page.tracking.jira,exclude:['HW-124']},github:{org:'acme'}});expect(saved.page.sections).toEqual(spec.page.sections);
});

test('A1 planned availability keeps Jira state, breaks incident traffic and restores on Done',async({page,server},testInfo)=>{
 await page.clock.install();
 await page.addInitScript(()=>{window.__availabilityMap=null;window.flowviewLiveStatus={provider:()=>new Promise(resolve=>{window.__availabilityResolve=resolve;if(window.__availabilityMap!==null)resolve(window.__availabilityMap);})};});
 const spec=JSON.parse(await readFile(path.join(repo,'examples/ticket-availability/ticket-availability.spec.json'),'utf8')),d=spec.page.sections[0].diagram;delete d.edges[0].label;
 const root=await open(page,server,spec,false),node=root.locator('g.node[data-dv-node="api"]'),edge=root.locator('path.edge[data-dv-edge="1"]'),incident=root.locator('g.dv-live-comm-failure[data-dv-edge="0"]'),pop=root.locator('.dv-live-popover');
 await expect(node).toHaveClass(/dv-live-unavailable/);await expect(root.locator('.dv-live-comm-failure')).toHaveCount(2);
 await expect(incident).toHaveAttribute('role','button');await expect(incident).toHaveAttribute('aria-label',/Awaiting Jira status.*Planned API requires confirmed Done status for API-1, API-2/);await expect(incident).not.toHaveAttribute('aria-label',/blocked/);
 await incident.press('Enter');await expect(pop).toContainText('Awaiting Jira status');await expect(pop).not.toContainText('Not built yet');await expect(pop.getByRole('link',{name:'API-1',exact:true})).toBeVisible();await expect(pop).toContainText('No status');await page.keyboard.press('Escape');await expect(incident).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>typeof window.__availabilityResolve)).toBe('function');
 await page.evaluate(()=>{window.__availabilityMap={'API-1':{state:'done'},'LINK-1':{state:'active'},'APP-1':{state:'active'}};window.__availabilityResolve(window.__availabilityMap);});
 await expect(node).not.toHaveClass(/dv-live-done/);await expect(node).toHaveClass(/dv-live-unavailable/);await expect(edge).toHaveClass(/dv-live-active/);await expect(edge).not.toHaveClass(/dv-live-blocked/);
 await expect(root.locator('.dv-live-comm-failure')).toHaveCount(2);
 const packets=root.locator('circle.pkt');expect(await packets.count()).toBeGreaterThan(0);
 expect(await packets.evaluateAll(els=>els.filter(el=>el.querySelector('mpath')?.getAttribute('href')===('#'+document.querySelector('path.edge[data-dv-edge="1"]').id)).every(el=>getComputedStyle(el).display==='none'))).toBe(true);
 for(const skin of ['aurora','pastel']){
  await page.evaluate(skin=>window.dvSetSkin(skin),skin);await expect(node.locator('.card')).toHaveCSS('fill-opacity','1');await expect(node.locator('.card')).toHaveCSS('stroke-dasharray','5px, 4px');await expect(node.locator('.t1')).toHaveCSS('opacity','1');
  await root.locator('#section-planned').screenshot({path:testInfo.outputPath('planned-'+skin+'.png')});
 }
 await page.evaluate(()=>{window.__availabilityMap['API-2']={state:'done'};});await page.clock.runFor(30001);
 await expect(node).not.toHaveClass(/dv-live-unavailable/);await expect(root.locator('.dv-live-comm-failure')).toHaveCount(1);await expect(edge).toHaveClass(/dv-live-unavailable/);
 await page.evaluate(()=>{window.__availabilityMap['LINK-1']={state:'done'};});await page.clock.runFor(30001);
 await expect(root.locator('.dv-live-unavailable,.dv-live-comm-failure')).toHaveCount(0);
 expect(await packets.evaluateAll(els=>els.every(el=>!el.classList.contains('dv-live-packet-hidden')))).toBe(true);
 await page.evaluate(()=>{window.__availabilityMap={};});await page.clock.runFor(30001);await expect(node).toHaveClass(/dv-live-unavailable/);
 await root.locator('.dv-live-toggle').click();await expect(root.locator('.dv-live-unavailable,.dv-live-comm-failure')).toHaveCount(0);await expect(node.locator('.dv-live-construction')).toHaveCount(0);
 await root.locator('.dv-live-toggle').click();await expect(node).toHaveClass(/dv-live-unavailable/);
});

test('A2 desktop node and edge availability controls preserve source history and exported project',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});await useProjectDownloads({page});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
 const source=page.locator('#src'),guide=page.locator('#guide'),control=guide.getByRole('checkbox',{name:'Exists when tickets are complete',exact:true});
 const node=page.locator('#docview g.node[data-dv-node="hardware"] .card');await cardClick(node);await page.locator('#editor-tab-inspect').click();
 const before=await source.inputValue();await expect(control).not.toBeChecked();await control.check();
 await expect.poll(async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram.nodes.hardware.existsWhen).toBe('tickets-done');const changed=await source.inputValue();
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(before);await page.locator('#redo-builder').click();await expect(source).toHaveValue(changed);
 await cardClick(node);await control.uncheck();await expect.poll(async()=>Object.hasOwn(JSON.parse(await source.inputValue()).page.sections[0].diagram.nodes.hardware,'existsWhen')).toBe(false);await control.check();
 await page.locator('#docview text.lbl[data-dv-edge="1"]').click();await expect(control).not.toBeChecked();await control.check();
 await expect.poll(async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram.edges[1].existsWhen).toBe('tickets-done');
 await guide.screenshot({path:testInfo.outputPath('availability-inspector.png')});
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();const files=await projectFiles(await pending),saved=JSON.parse(files[Object.keys(files).find(k=>k.endsWith('.spec.json'))]);
 expect(saved.page.sections[0].diagram.nodes.hardware).toEqual({...raw.page.sections[0].diagram.nodes.hardware,existsWhen:'tickets-done'});
 expect(saved.page.sections[0].diagram.edges[1]).toEqual({...raw.page.sections[0].diagram.edges[1],existsWhen:'tickets-done'});
 expect(saved.page.flowview.features).toContain('flow.ticket-availability');
});

test('A3 availability survives rebuilt native diagrams and clear or destroy restores authored visuals',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'availability-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'availability-native.html'),'<style>body{margin:0}#host{position:fixed;inset:0}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./availability-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/availability-native.html');await page.waitForFunction(()=>!!window.mount);
 const spec=JSON.parse(await readFile(path.join(repo,'examples/ticket-availability/ticket-availability.spec.json'),'utf8'));
 Object.assign(spec.page.sections[0].diagram.nodes.api,{icon:'server',sub:'Requests',link:'https://example.com/api',detail:{section:'inside'}});
 spec.page.sections.push({id:'inside',heading:'API internals',detailOnly:true,diagram:{nodes:{inside:{title:'Internal'}},rows:[['inside']],edges:[]}});
 const diagram=spec.page.sections[0].diagram;diagram.nodes.image={title:'Image node',sub:'Thumbnail',image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1kAAAAASUVORK5CYII=',alt:'Test image',tickets:['API-1','API-2'],existsWhen:'tickets-done'};diagram.nodes.handoff={title:'API continuation',handoff:{spec:'api',claudeUrl:'https://claude.ai/artifact/api'},tickets:['API-1','API-2'],existsWhen:'tickets-done'};diagram.floats=[{id:'image',x:350,y:260},{id:'handoff',x:800,y:260}];
 spec.page.sections[0].diagram.paths=[{id:'forward',steps:['request','store','response']},{id:'reverse',steps:['response','request','store']}];
 await page.evaluate(spec=>{window.availabilitySpec=spec;window.viewer=window.mount(document.querySelector('#host'),spec,{});},spec);
 const root=page.locator('#host'),node=root.locator('g.node[data-dv-node="api"]');await expect(node).toHaveClass(/dv-live-unavailable/);
 const geometry=await node.evaluate(el=>({transform:el.getAttribute('transform'),h:el.querySelector('.card').getAttribute('height'),detail:el.querySelector('.detail-trigger rect').getAttribute('y')}));
 expect(geometry.h).toBe('86');expect(Number(geometry.detail)+22).toBeLessThanOrEqual(54);
 const imageNode=root.locator('g.node[data-dv-node="image"]'),handoff=root.locator('g.node[data-dv-node="handoff"]');
 expect(await imageNode.locator('.node-image').evaluate(el=>Number(el.getAttribute('y'))+Number(el.getAttribute('height')))).toBeLessThanOrEqual(58);
 expect(Number(await handoff.locator('.t2').getAttribute('y'))).toBeLessThan(50);
 const apply=async map=>page.evaluate(map=>window.viewer.controller.liveStatus.apply(map),map);
 const color=async token=>node.evaluate((el,token)=>{const g=el.cloneNode(false);g.setAttribute('class','node node-styled ns-'+token);el.parentNode.appendChild(g);const style=getComputedStyle(g),probe=document.createElement('span');el.getRootNode().appendChild(probe);const resolve=k=>{probe.style.color=style.getPropertyValue(k).trim();return getComputedStyle(probe).color;};const out={bg:resolve('--ns-bg'),line:resolve('--ns-line')};probe.remove();g.remove();return out;},token);
 for(const skin of ['aurora','pastel']){
  await page.evaluate(skin=>(window.viewer.destroy(),window.viewer=window.mount(document.querySelector('#host'),window.availabilitySpec,{skin})),skin);
  await root.getByRole('button',{name:'Readable',exact:true}).first().click();
  await apply({});await expect(node).toHaveClass(/dv-live-reserved/);await expect(node.locator('.dv-live-reservation-title')).toHaveText('AWAITING JIRA STATUS');
  await expect(imageNode.locator('.node-image')).toHaveCSS('visibility','hidden');await expect(handoff.locator('.dv-live-reservation-title')).toHaveText('AWAITING JIRA STATUS');expect(await handoff.locator('.dv-live-reservation-title').evaluate(el=>el.getBBox().x+el.getBBox().width)).toBeLessThanOrEqual(122);
  await expect(node.locator('.dv-live-reservation-tickets')).toHaveCSS('font-size','10px');
  expect(await node.locator('.dv-live-construction text').evaluateAll(els=>els.every(el=>{const b=el.getBBox();return b.x>=0&&b.x+b.width<=150&&b.y+b.height<=86;}))).toBe(true);
  await node.screenshot({path:testInfo.outputPath('reserved-'+skin+'.png')});
  const content=await node.locator('.t1,.t2').evaluateAll(els=>els.map(el=>({y:el.getAttribute('y'),box:el.getBBox().y+el.getBBox().height})));expect(content.every(el=>el.box<54)).toBe(true);
  await apply({'API-1':{state:'done'}});await expect(node).not.toHaveClass(/dv-live-done/);await expect(node).toHaveClass(/ns-slate/);await expect(node).not.toHaveClass(/ns-moss/);await expect(node.locator('.dv-live-reservation-title')).toHaveText('AWAITING JIRA STATUS');await expect(node.locator('.card')).toHaveAttribute('aria-label',/Awaiting Jira status/);await expect(node.locator('.card')).not.toHaveAttribute('aria-label',/Not built/);
  await apply({'API-1':{state:'active'},'API-2':{state:'todo'}});await expect(node).toHaveClass(/dv-live-blueprint/);await expect(node).toHaveClass(/ns-azure/);await expect(node.locator('.dv-live-hatching')).toHaveCount(1);await expect(node.locator('.dv-live-hatching')).toHaveCSS('stroke',statusLine('active'));await expect(node.locator('.dv-live-construction-frame')).toHaveCSS('stroke',statusLine('active'));await expect(node.locator('.dv-live-reservation-title')).toHaveCount(0);await expect(node.locator('use').first()).toHaveCSS('visibility','visible');
  await expect(imageNode.locator('.node-image')).toHaveCSS('visibility','visible');await expect(handoff.locator('.dv-live-hatching')).toHaveCount(1);
  await node.screenshot({path:testInfo.outputPath('blueprint-'+skin+'.png')});
  await apply({'API-1':{state:'todo'},'API-2':{state:'todo'}});await expect(node).toHaveClass(/dv-live-reserved/);await expect(node).toHaveClass(/ns-slate/);await expect(node.locator('.dv-live-hatching')).toHaveCount(0);await expect(node.locator('.dv-live-reservation-title')).toHaveText('NOT BUILT YET');await expect(node.locator('.card')).toHaveAttribute('aria-label',/Not built yet/);await node.screenshot({path:testInfo.outputPath('known-todo-'+skin+'.png')});
  await apply({'API-1':{state:'blocked'},'API-2':{state:'todo'}});await expect(node).toHaveClass(/dv-live-reserved/);await expect(node).toHaveClass(/ns-rose/);await expect(node).not.toHaveClass(/dv-live-blueprint/);
  await apply({'API-1':{state:'missing'}});await expect(node).toHaveClass(/ns-rose/);
  await apply({'API-1':{state:'done'},'API-2':{state:'todo'}});await expect(node).toHaveClass(/dv-live-blueprint/);
  await apply({'API-1':{state:'done'},'API-2':{state:'done'},'LINK-1':{state:'done'}});await expect(node).toHaveClass(/dv-live-done/);await expect(node).toHaveClass(/ns-moss/);await expect(node.locator('.dv-live-construction')).toHaveCount(0);
  await expect(node.locator('.card')).toHaveCSS('stroke',statusLine('done'));await expect(node.locator('.card')).toHaveCSS('stroke-dasharray','none');
  await node.screenshot({path:testInfo.outputPath('completed-green-'+skin+'.png')});
  expect(await node.locator('.t1,.t2').evaluateAll(els=>els.map(el=>({y:el.getAttribute('y'),box:el.getBBox().y+el.getBBox().height})))).toEqual(content);
  await root.locator('#section-planned .board').screenshot({path:testInfo.outputPath('completed-board-'+skin+'.png')});
  expect(await node.evaluate(el=>({transform:el.getAttribute('transform'),h:el.querySelector('.card').getAttribute('height'),detail:el.querySelector('.detail-trigger rect').getAttribute('y')}))).toEqual(geometry);
 }
 await page.evaluate(()=>{const spec=structuredClone(window.availabilitySpec);spec.page.sections[0].diagram.nodes.api.tickets=Array.from({length:9},(_,i)=>'LONGPROJECTKEY-1234567890'+i);window.longTicketSpec=spec;window.viewer.destroy();window.viewer=window.mount(document.querySelector('#host'),spec,{});});
 await expect(node.locator('.dv-live-reservation-tickets')).toContainText('+8');
 expect(await node.locator('.dv-live-reservation-tickets').evaluate(el=>el.getBBox().x+el.getBBox().width)).toBeLessThan(150);
 await node.locator('.card').press('Enter');for(let i=0;i<9;i++)await expect(root.locator('.dv-live-popover').getByRole('link',{name:'LONGPROJECTKEY-1234567890'+i,exact:true})).toBeVisible();await page.keyboard.press('Escape');
 await page.evaluate(()=>{window.viewer.destroy();window.viewer=window.mount(document.querySelector('#host'),window.availabilitySpec,{});});
 await apply({'API-1':{state:'active'}});await page.evaluate(()=>window.viewer.controller.liveStatus.setEnabled(false));await expect(root.locator('.dv-live-construction,.dv-live-blueprint,.dv-live-reserved')).toHaveCount(0);expect(await node.evaluate(el=>getComputedStyle(el).getPropertyValue('--ns-line').trim())).not.toBe('#009dff');
 await page.evaluate(()=>window.viewer.controller.liveStatus.setEnabled(true));await expect(node).toHaveClass(/dv-live-blueprint/);
 await root.locator('.path-chip[data-dv-path="reverse"]').click();await expect(node).toHaveClass(/dv-live-blueprint/);await expect(root.locator('.dv-live-comm-failure')).toHaveCount(2);
 await page.evaluate(()=>window.viewer.controller.liveStatus.clear());await expect(root.locator('.dv-live-unavailable,.dv-live-comm-failure')).toHaveCount(0);await expect(node.locator('.dv-jira-cue')).toBeVisible();await expect(node.locator('.card')).toHaveAttribute('tabindex','0');await expect(node.locator('.dv-live-construction')).toHaveCount(0);
 await page.evaluate(()=>window.viewer.controller.liveStatus.apply({'API-1':{state:'active'}}));await expect(node).toHaveClass(/dv-live-blueprint/);
 await page.evaluate(()=>window.viewer.controller.liveStatus.destroy());await expect(root.locator('.dv-live-unavailable,.dv-live-comm-failure,.dv-live-target')).toHaveCount(0);await expect(node.locator('.dv-live-construction')).toHaveCount(0);
 await page.evaluate(()=>window.viewer.destroy());await expect(root).toBeEmpty();
});

test('desktop Missing work is one undoable edit and survives exported project reload',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});await useProjectDownloads({page});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);const source=page.locator('#src'),node=page.locator('#docview g.node[data-dv-node="hardware"] .card');
 await cardClick(node);await page.locator('#editor-tab-inspect').click();const control=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true}),before=await source.inputValue();
 await control.check();await expect.poll(async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram.nodes.hardware.missingWork).toBe(true);const after=await source.inputValue();
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(before);await page.locator('#redo-builder').click();await expect(source).toHaveValue(after);
 await cardClick(node);await expect(control).toBeChecked();await page.locator('#guide').screenshot({path:testInfo.outputPath('missing-work-inspector.png')});
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();const files=await projectFiles(await pending),saved=files[Object.keys(files).find(k=>k.endsWith('.spec.json'))];
 expect(JSON.parse(saved).page.flowview.features).toContain('flow.missing-work');
 await page.goto(server.origin+'/workbench.html');await page.locator('#welcome-file').setInputFiles({name:'missing-work.spec.json',mimeType:'application/json',buffer:Buffer.from(saved)});
 await expect(node).toBeVisible();await closeTools(page);await cardClick(node);await page.locator('#editor-tab-inspect').click();await expect(control).toBeChecked();
 await control.uncheck();await expect.poll(async()=>Object.hasOwn(JSON.parse(await source.inputValue()).page.sections[0].diagram.nodes.hardware,'missingWork')).toBe(false);
});

test('native status ink follows shadow-host and SVG board surfaces and restores on destroy',async({page,server},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'status-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'status-native.html'),'<style>body{margin:0}#host{background:#0b1220;min-height:100vh}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./status-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/status-native.html');await page.waitForFunction(()=>!!window.mount);
 for(const skin of ['aurora','pastel']){
  await page.evaluate(({spec,skin,map})=>{if(window.viewer)window.viewer.destroy();window.viewer=window.mount(document.querySelector('#host'),spec,{skin});window.viewer.controller.liveStatus.apply(map);},{spec:fixture(),skin,map:FIXED_MAP});
  const root=page.locator('#host'),node=root.locator('#section-delivery [data-dv-node="hardware"]'),pill=root.locator('tr[data-live-ticket="HW-123"] .dv-live-state-pill');
  await expect(node).toHaveAttribute('data-live-appearance','active');
  for(const label of ['.t1','.t2'])expect((await contrast(node,'fill','fill',label)).ratio).toBeGreaterThanOrEqual(4.5);
  expect((await contrast(pill,'backgroundColor','color')).ratio).toBeGreaterThanOrEqual(4.5);
  await cardClick(node.locator('.card'));const pop=root.locator('.dv-live-popover .dv-live-ticket-state');await expect(pop).toBeVisible();expect((await contrast(pop,'backgroundColor','color')).ratio).toBeGreaterThanOrEqual(4.5);await page.keyboard.press('Escape');
  await root.screenshot({path:testInfo.outputPath('native-status-'+skin+'.png')});
  // SVG ground remains the actual substrate even if its wrapping HTML is transparent.
  await node.evaluate(el=>{el.closest('.board').style.background='transparent';});await page.evaluate(map=>window.viewer.controller.liveStatus.apply(map),FIXED_MAP);
  await expect(node.locator('.t1')).toHaveCSS('fill',skin==='aurora'?'rgb(255, 255, 255)':'rgb(0, 0, 0)');
  await page.evaluate(()=>window.viewer.controller.liveStatus.destroy());await expect(root.locator('[data-live-appearance]')).toHaveCount(0);
 }
});

test('marker-only Live activates nodes steps and captions across sections before provider data',async({page,server},testInfo)=>{
 const spec={page:{title:'Coverage without a provider',sections:[{id:'gap',heading:'Remaining work',diagram:{nodes:{gap:{title:'Missing work',missingWork:true}},rows:[['gap']],steps:[{nodes:['gap']}]}} ,{id:'reuse',heading:'Existing work',diagram:{nodes:{reuse:{title:'Existing component'},peer:{title:'Existing peer'},tracked:{title:'Unknown ticket',tickets:['AA-1']}},rows:[['reuse','peer','tracked']],edges:[{from:'reuse',to:'peer',label:'Existing connection'}],steps:[{edge:'reuse->peer'},{nodes:['tracked']}]}}]}};
 const root=await open(page,server,spec,false),section=root.locator('#section-reuse');
 await page.getByRole('button',{name:/Existing work/}).click();
 await expect(root.locator('[data-dv-node="gap"]')).toHaveAttribute('data-live-appearance','missing');
 await expect(section.locator('[data-dv-node="reuse"]')).toHaveAttribute('data-live-appearance','unchanged');
 await expect(section.locator('[data-dv-node="tracked"]')).not.toHaveAttribute('data-live-appearance');
 await expect(section.locator('.coin[data-dv-step="0"]')).toHaveAttribute('data-live-appearance','unchanged');
 const chip=section.locator('.schip[data-step-source="0"]').first();await expect(chip).toHaveAttribute('data-live-appearance','unchanged');await chip.click();
 await expect(section.locator('.dv-live-caption')).toHaveText('NO CHANGE NEEDED');
 await section.screenshot({path:testInfo.outputPath('marker-only-coverage.png')});
 await section.locator('.schip[data-step-source="1"]').first().click();await expect(section.locator('.dv-live-caption')).toHaveText('AWAITING TICKET STATUS');
});


test('marker-only edges break before provider data and restore authored failures across Live lifecycle',async({page,server},info)=>{
 await page.setViewportSize({width:1440,height:1000});
 await writeFile(path.join(server.root,'edge-marker-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'edge-marker-native.html'),'<style>body{margin:0}#host{position:fixed;inset:0}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./edge-marker-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/edge-marker-native.html');await page.waitForFunction(()=>!!window.mount);
 const spec={page:{title:'Uncovered delivery',sections:[{id:'delivery',diagram:{view:'step',autoplay:false,nodes:{a:{title:'API'},b:{title:'Store'},c:{title:'Audit'}},rows:[['a','b','c']],edges:[{from:'a',to:'b',label:'Missing delivery',missingWork:true},{from:'b',to:'c',label:'Authored failure'}],steps:[{id:'send',edge:'a->b',failures:{'a->b':'dropped','b->c':'dropped'}}],paths:[{id:'main',label:'Main',steps:['send']},{id:'alternate',label:'Alternate',steps:['send']}],panels:[{id:'status',type:'live-status'}]}}]}};
 await page.evaluate(spec=>{window.viewer=window.mount(document.querySelector('#host'),spec,{});},spec);
 const root=page.locator('#host'),broken=root.locator('g.dv-live-comm-failure[data-dv-edge="0"]'),authored=root.locator('g.comm-dropped:not(.dv-live-comm-failure)'),line=root.locator('path.edge[data-dv-edge="0"]');
 await expect(broken).toBeVisible();await expectCenteredBreak(broken);await expect(broken).toHaveAttribute('aria-label',/Missing work/);
 await expect(root.locator('.schip[data-step-source="0"]').first()).toHaveAttribute('data-live-appearance','missing');await expect(root.locator('.dv-live-caption')).toHaveText('MISSING WORK · unlinked work remains');
 await expect(root.locator('.dv-live-completion strong')).toHaveText('0/1 carriers done');await expect(root.locator('tr[data-live-ticket]')).toHaveCount(0);
 await expect(authored).toHaveCount(2);await expect(authored.filter({has:page.locator('.comm-break')}).nth(1)).toBeVisible();
 await expect(root.locator('g.comm-dropped[data-dv-edge="0"]')).toHaveClass(/dv-live-comm-suppressed/);await expect(root.locator('g.comm-dropped[data-dv-edge="1"]')).not.toHaveClass(/dv-live-comm-suppressed/);
 await broken.locator('.comm-break').click();await expect(root.locator('.dv-live-popover')).toContainText('Missing work: additional work remains');await expect(root.locator('.dv-live-popover a')).toHaveCount(0);await page.keyboard.press('Escape');
 await root.screenshot({path:info.outputPath('marker-only-broken-edge.png')});
 await root.locator('.path-chip[data-dv-path="alternate"]').click();await expect(broken).toBeVisible();await expectCenteredBreak(broken);
 for(const action of ['off','clear','destroy']){
  await page.evaluate(action=>{const api=window.viewer.controller.liveStatus;if(action==='off')api.setEnabled(false);else api[action]();},action);
  await expect(root.locator('.dv-live-comm-failure,.dv-live-comm-suppressed,.dv-live-comm-hidden,.dv-live-packet-hidden')).toHaveCount(0);await expect(authored).toHaveCount(2);for(const failure of await authored.all())await expect(failure).toBeVisible();await expect(line).toHaveClass(/comm-hidden/);
  if(action!=='destroy'){await page.evaluate(()=>window.viewer.controller.liveStatus.apply({}));await page.evaluate(()=>window.viewer.controller.liveStatus.setEnabled(true));await expect(broken).toBeVisible();}
 }
 await page.evaluate(()=>window.viewer.destroy());await expect(root).toBeEmpty();
});

test('Jira cues reserve hit areas around local and imported controls, shared coins and centered breaks',async({page,server},info)=>{
 await page.setViewportSize({width:1600,height:1100});
 await writeFile(path.join(server.root,'jira-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'jira-native.html'),'<style>body{margin:0}#host{min-height:100vh}</style><div id="host"></div><script type="module">import {mountNativeViewer} from "./jira-native.js";window.mount=mountNativeViewer;</script>');
 const make=(id,diagram)=>({page:{title:'Jira collision placement',canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram}]}});
 const provider=make('provider',{nodes:{p:{title:'Imported sender',link:'https://example.test/source',delta:true,deltaText:'Changed',status:'proposed'},q:{title:'Imported receiver'}},rows:[[]],floats:[{id:'p',x:100,y:100},{id:'q',x:650,y:100}],edges:[{from:'p',to:'q',label:'Curved shared delivery',curvePoints:[{t:.3,dx:0,dy:-90}],delta:true}],topologyExports:{core:{nodes:['p','q'],edges:['p->q']}}});
 const source=make('consumer',{view:'ambient',autoplay:false,nodes:{a:{title:'Local sender',tickets:['AA-1'],link:'https://example.test/source',detail:{section:'detail'},delta:true,deltaText:'Changed',status:'proposed'},b:{title:'Local receiver',tickets:['BB-1','BB-2']},c:{title:'Other endpoint'},v:{title:'Vertical target'},h:{title:'Continuation',tickets:['HH-1'],handoff:{localSection:'destination'}},note:{type:'text',text:'Untracked note',tickets:['NO-1']}},rows:[[]],floats:[{id:'a',x:100,y:100},{id:'b',x:280,y:100},{id:'c',x:650,y:100},{id:'v',x:280,y:640},{id:'h',x:900,y:400},{id:'note',x:900,y:640}],edges:[{from:'a',to:'b',label:'Short',tickets:['EE-1','EE-2']},{from:'c',to:'b',label:'Reversed',tickets:['RR-1'],delta:true},{from:'b',to:'v',tickets:['VV-1']}],topologyImports:[{spec:'provider',export:'core',as:'shared',position:{x:100,y:390},nodeTracking:{p:{tickets:['IP-1','IP-2']},q:{tickets:['IQ-1']}},edgeTracking:{'p->q':{tickets:['IE-1']}}}],steps:[{id:'one',edge:'a->b'},{id:'two',edge:'a->b',delta:true},{id:'three',edge:'a->b'},{id:'reverse',edge:'c->b'},{id:'vertical',edge:'b->v'},{id:'curve',edge:'shared::p->shared::q'}],paths:[{id:'all',label:'All',steps:['one','two','three','reverse','vertical','curve']},{id:'few',label:'Fewer',steps:['one','reverse','vertical','curve']}],panels:[{id:'status',type:'live-status'}]});
 source.page.tracking={jira:{site:'https://jira.test'}};source.page.sections.push({id:'destination',heading:'Destination',diagram:{nodes:{end:{title:'Destination'}},rows:[['end']]}});source.page.sections.push({id:'detail',heading:'Details',detailOnly:true,diagram:{nodes:{child:{title:'Details'}},rows:[['child']]}});
 const context=vm.createContext({});vm.runInContext(sourceLoader.composeSources(['validator.js','canon.js']),context);
 const spec=JSON.parse(JSON.stringify(context.FlowTopology.resolveSource(source,{version:1,id:'consumer',specs:[provider,source]})));
 expect(spec.page.sections[0].diagram.nodes['shared::p'].tickets).toEqual(['IP-1','IP-2']);
 await page.goto(server.origin+'/jira-native.html');await page.waitForFunction(()=>!!window.mount);
 await page.evaluate(spec=>{window.jiraInput=spec;window.jiraBefore=JSON.stringify(spec);window.viewer=window.mount(document.querySelector('#host'),spec,{});},spec);
 const root=page.locator('#host'),section=root.locator('#section-main'),cues=section.locator('.dv-jira-cue'),pop=root.locator('.dv-live-popover');
 await expect(cues).toHaveCount(9);await expect(section.locator('[data-dv-node="note"] .dv-jira-cue,[data-dv-node="c"] .dv-jira-cue')).toHaveCount(0);
 await expect(section.locator('.dv-jira-stack')).toHaveCount(3);
 const imported=section.locator('[data-dv-node="shared::p"] .dv-jira-cue');await imported.click();await expect(pop.getByRole('link',{name:'IP-1',exact:true})).toHaveAttribute('href','https://jira.test/browse/IP-1');await expect(pop.getByRole('link',{name:'IP-2',exact:true})).toBeVisible();await expect(pop).toContainText('No status');await page.keyboard.press('Escape');await expect(section.locator('[data-dv-node="shared::p"] .card')).toBeFocused();
 const map={'EE-1':{state:'blocked'},'RR-1':{state:'blocked'},'VV-1':{state:'blocked'},'IE-1':{state:'blocked'}};
 const measure=()=>section.locator('.board svg').first().evaluate(svg=>{
  const visible=el=>{const s=getComputedStyle(el);return s.display!=='none'&&s.visibility!=='hidden'&&!el.closest('.view-step-hidden,.dv-fragment-hidden,.comm-hidden,.dv-live-comm-suppressed');};
  const overlap=(a,b)=>a.left<b.right-.1&&a.right>b.left+.1&&a.top<b.bottom-.1&&a.bottom>b.top+.1;
  const markers=[...svg.querySelectorAll('.dv-jira-cue')].filter(visible),issues=[];
  const obstacles=[...svg.querySelectorAll('.card,.icbg,.node use:not(.dv-jira-icon):not(.dv-jira-back),.node text,.nlink,.nbackref,.detail-trigger,.handoff-link,.dvdelta,.node-review-badge,.coin,.comm-break,text.lbl')].filter(el=>visible(el)&&!el.closest('.dv-jira-cue'));
  for(const marker of markers){const r=marker.getBoundingClientRect(),node=marker.closest('.node');for(const el of obstacles){if(el===node?.querySelector('.card'))continue;if(overlap(r,el.getBoundingClientRect()))issues.push(marker.getAttribute('data-jira-carrier')+' overlaps '+el.getAttribute('class'));}
   for(const other of markers){if(other!==marker&&overlap(r,other.getBoundingClientRect()))issues.push('cue overlap');}
   const frame=svg.getBoundingClientRect();if(r.left<frame.left||r.right>frame.right||r.top<frame.top||r.bottom>frame.bottom)issues.push('clipped cue');
  }
  for(const coin of [...svg.querySelectorAll('.coin')].filter(visible))for(const broken of [...svg.querySelectorAll('.comm-break')].filter(visible))if(overlap(coin.getBoundingClientRect(),broken.getBoundingClientRect()))issues.push('coin overlaps break');
  return {issues,coins:[...svg.querySelectorAll('.coin')].filter(visible).length};
 });
 await expect.poll(async()=>(await measure()).issues).toEqual([]);
 await page.evaluate(map=>window.viewer.controller.liveStatus.apply(map),map);
 await expect(section.locator('.dv-live-comm-failure')).toHaveCount(4);for(const broken of await section.locator('.dv-live-comm-failure').all())await expectCenteredBreak(broken);
 await expect.poll(async()=>(await measure()).issues).toEqual([]);expect((await measure()).coins).toBe(6);
 const edgeCue=section.locator('.dv-jira-cue[data-jira-carrier="a->b"]');await edgeCue.click();await expect(pop.getByRole('link',{name:'EE-1',exact:true})).toBeVisible();await expect(pop.getByRole('link',{name:'EE-2',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(section.locator('text.lbl[data-dv-edge="0"]')).toBeFocused();
 await section.screenshot({path:info.outputPath('jira-coins-breaks-imported.png')});
 await section.locator('.path-chip[data-dv-path="few"]').click();await expect(cues).toHaveCount(9);await expect.poll(async()=>(await measure()).coins).toBe(4);await expect.poll(async()=>(await measure()).issues).toEqual([]);
 for(const action of ['off','on','clear','on']){await page.evaluate(action=>{const api=window.viewer.controller.liveStatus;if(action==='clear')api.clear();else api.setEnabled(action==='on');},action);await expect(cues).toHaveCount(9);await expect.poll(async()=>(await measure()).issues).toEqual([]);}
 await imported.click();await expect(pop).toContainText('No status');await page.keyboard.press('Escape');
 // Whole-card handoffs retain their original action and have one separate ticket button.
 const handoff=section.locator('[data-dv-node="h"]');await expect(handoff.locator('.card')).not.toHaveAttribute('role','button');await expect(handoff.locator('.dv-jira-cue')).toHaveAttribute('tabindex','0');await handoff.locator('.dv-jira-cue').press('Enter');await expect(pop.getByRole('link',{name:'HH-1',exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(handoff.locator('.dv-jira-cue')).toBeFocused();await handoff.locator('.handoff-link').click();await expect(root.locator('#section-destination')).toBeVisible();await expect(pop).toBeHidden();await root.locator('.handoff-back').click();await expect(section).toBeVisible();await expect(cues).toHaveCount(9);
 expect(await page.evaluate(()=>JSON.stringify(window.jiraInput)===window.jiraBefore)).toBe(true);
 await page.evaluate(()=>window.viewer.controller.liveStatus.destroy());await expect(root.locator('.dv-jira-cue,.dv-live-pointer,.dv-live-target')).toHaveCount(0);await page.evaluate(()=>window.viewer.destroy());await expect(root).toBeEmpty();
});

test('desktop Jira cues retain node and edge authoring selection without opening tickets or changing source',async({page,server})=>{
 await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(raw));await prepareEditorSurface(page);
 const source=page.locator('#src'),before=await source.inputValue(),root=page.locator('#docview');
 await root.locator('[data-dv-node="hardware"] .dv-jira-cue').click();await page.locator('#editor-tab-inspect').click();await expect(page.locator('#guide').getByLabel('Name',{exact:true})).toHaveValue('Hardware');
 await root.locator('.dv-jira-cue[data-dv-edge="0"]').click();await expect(page.locator('#guide').getByLabel('label',{exact:true})).toHaveValue('press');
 await expect(root.locator('.dv-live-popover')).toHaveCount(0);await expect(source).toHaveValue(before);await expect(root.locator('.dv-jira-cue[tabindex="0"]')).toHaveCount(0);
});

/* #864 Epic status panel grows to its content in Standard layouts. Contract matrix:
| row | fixture | structurally scoped assertion | broken implementation it rejects |
|---|---|---|---|
| C1 (a) | worked board, Epic status tile x0 y12 w16 h40, Edit history directly below, 1440 wide (zoom 1), demo day 1; precondition: content shorter than 39 rows | Epic status tile height = 40*32+39*8 = 1592px; Edit history top stays at row 52 | sizing the tile to its content (shrinking below the authored h) |
| C2 (b) | same board with Epic status h6, Edit history h3 at row 18; precondition: content taller than 7 rows | inside the Epic status tile: card and .pbody scrollHeight <= clientHeight+1; tile spans whole rows, holds the content and one row fewer would not; Edit history top - Epic status bottom = 8px and Edit history moved down by exactly the growth; the .doc-sec bottom is below both tiles | today's fixed tile with an inner scroll; growing the card but not the tile (overlap); growing without pushing the tile below; pixel instead of whole-row heights |
| C3 (c) | C2, then real clicks on the panel's Next day until content grows by at least two rows | C2's invariants with the new content; the tile is taller than on day 1 | measuring once at load |
| C4 (d) | C2's Edit history (another panel type) authored 3 rows; precondition: its content is taller than 4 rows | Edit history tile stays 3*32+2*8 = 112px and its body still scrolls | growing every panel type instead of the declaring type |
| C5 (e) | C2 at 960 wide; precondition: --section-layout-scale < 1 | C2's invariants with every rect divided by the scale | mixing zoomed rects with unzoomed rows |
| C6 (f) | Workbench, Paste JSON of C2, real check of Demo live status, Arrange selected section, Layout element = Epic status | the preview Epic status tile spans more than 6 rows while the Height spinbutton shows 6; #src never changes | writing measured rows into the saved document or the Height field |
| C7 (f) | C6, real mouse down on Move Epic status, Escape | the tile spans its authored 6 rows while the pointer is down, and grows again after Escape | growth during drags; growth never re-applied after a cancelled drag |
Geometry is read in the section grid's unzoomed CSS pixels: client rects divided by --section-layout-scale, as
standard-layout.spec.mjs reads it. A row is 32px plus an 8px gap. The content height never reads the card's or the
body's own height (today both are stretched to the tile, and scrollHeight is never below clientHeight): it is the body's
top inside the card + the bottom of the body's lowest rendered child (scroll offset added back) + the body's bottom
padding, border and any horizontal scrollbar + the card's bottom padding and border. The body is a scroll container in
both states, so its children's margins stay inside it, and the number is the same whether the body is stretched and
scrolls (today) or takes its content height (#864). */
import {arrangeChapter} from '../helpers/test.mjs';
const CH_ROW=40,CH_GAP=8,CH_TOP=12,chPx=rows=>rows*CH_ROW-CH_GAP;
const chSettle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function contentHeightSpec(statusRows){
 const spec=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8')),d=spec.page.sections[0].diagram,history=spec.page.editHistory;
 // #1486: this fixture's own arrangement replaces the example's Views; it keeps the Status panel's controls.
 delete d.layouts;delete d.defaultLayout;d.panels=d.panels.filter(p=>p.type!=='status-controls');
 d.sectionLayout={columns:24,default:[{x:0,y:0,w:24,h:CH_TOP},{panel:'status',x:0,y:CH_TOP,w:16,h:statusRows},{panel:'history',x:0,y:CH_TOP+statusRows,w:24,h:3},{controls:'steps',attachTo:'diagram',x:0,y:CH_TOP+statusRows+3,w:24,h:5}]};
 // Eight Edit history entries: that panel's content is taller than its 3-row tile.
 spec.page.editHistory=Array.from({length:8},(_,i)=>({...structuredClone(history[i%history.length]),at:'2026-10-'+(20+i)+'T10:00:00Z'}));
 return spec;
}
async function openContentBoard(page,server,statusRows,width=1440){
 await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 const name='content-height-'+statusRows+'-'+width,file=path.join(server.root,name+'.json'),out=path.join(server.root,name+'.html');
 await writeFile(file,JSON.stringify(await contentHeightSpec(statusRows)));
 execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out,'--timeline',path.join(repo,'examples/live-status/live-status.timeline.json')]);
 await page.goto(server.origin+'/'+name+'.html#live=demo');const root=page.locator('#docview');
 await expect(root.locator('.pt-live-status table.dv-live-tickets')).toBeVisible();await page.evaluate(()=>document.fonts.ready);
 return root;
}
async function contentBoard(root){
 return root.locator('.section-layout-grid').first().evaluate(grid=>{
  const scale=parseFloat(getComputedStyle(grid).getPropertyValue('--section-layout-scale'))||1,origin=grid.getBoundingClientRect().top;
  const box=el=>{const r=el.getBoundingClientRect();return {top:(r.top-origin)/scale,bottom:(r.bottom-origin)/scale,height:r.height/scale};};
  const panel=key=>{
   const tile=grid.querySelector('.section-layout-tile[data-layout-key="panel:'+key+'"]'),card=tile.querySelector(':scope>.pwidget'),body=card.querySelector(':scope>.pbody'),style=getComputedStyle(card);
   const bodyBox=body.getBoundingClientRect(),bodyStyle=getComputedStyle(body),px=value=>parseFloat(value) || 0;
   const lowest=Array.from(body.children).filter(child=>child.getClientRects().length).reduce((bottom,child)=>Math.max(bottom,(child.getBoundingClientRect().bottom-bodyBox.top)/scale+body.scrollTop+px(getComputedStyle(child).marginBottom)),0);
   const bodyChrome=px(bodyStyle.paddingBottom)+px(bodyStyle.borderBottomWidth)+Math.max(0,body.offsetHeight-body.clientHeight-px(bodyStyle.borderTopWidth)-px(bodyStyle.borderBottomWidth));
   const content=(bodyBox.top-card.getBoundingClientRect().top)/scale+lowest+bodyChrome+px(style.paddingBottom)+px(style.borderBottomWidth);
   return {...box(tile),content,card:{scroll:card.scrollHeight,client:card.clientHeight},body:{scroll:body.scrollHeight,client:body.clientHeight}};
  };
  return {scale,status:panel('status'),history:panel('history'),section:box(grid.closest('.doc-sec'))};
 });
}
async function grownBoard(root){
 await expect.poll(async()=>{const s=(await contentBoard(root)).status;return s.body.scroll<=s.body.client+1 && s.height>=s.content-1;},{message:'the Epic status tile grows to its content without an inner scroll'}).toBe(true);
 return contentBoard(root);
}
function expectGrown(m,authored,label){
 const s=m.status;
 expect(s.content,label+': precondition, demo content is taller than the authored tile').toBeGreaterThan(chPx(authored)+CH_ROW);
 expect(s.body.scroll,label+': the Epic status body does not scroll').toBeLessThanOrEqual(s.body.client+1);
 expect(s.card.scroll,label+': the Epic status card does not scroll').toBeLessThanOrEqual(s.card.client+1);
 const rows=(s.height+CH_GAP)/CH_ROW;
 expect(Math.abs(rows-Math.round(rows)),label+': the Epic status tile spans whole rows').toBeLessThan(.05);
 expect(s.height,label+': the Epic status tile holds its content').toBeGreaterThanOrEqual(s.content-1);
 expect(s.height-CH_ROW,label+': one row fewer would not hold the content').toBeLessThan(s.content+1);
 expect(s.top,label+': the Epic status tile keeps its authored row').toBeCloseTo(CH_TOP*CH_ROW,0);
 expect(m.history.top-s.bottom,label+': the tile below keeps the authored gap').toBeCloseTo(CH_GAP,0);
 expect(m.history.top-(CH_TOP+authored)*CH_ROW,label+': the tile below moves down by the growth').toBeCloseTo(s.height-chPx(authored),0);
 expect(m.section.bottom,label+': the section box holds the Epic status tile').toBeGreaterThanOrEqual(s.bottom-.5);
 expect(m.section.bottom,label+': the section box holds the tile below').toBeGreaterThanOrEqual(m.history.bottom-.5);
}
test.describe('Epic status content height in Standard layouts (#864)',()=>{
 test('C1 (a) demo content shorter than the authored tile keeps the authored height',async({page,server})=>{
  const root=await openContentBoard(page,server,40);await chSettle(page);await chSettle(page);
  const m=await contentBoard(root);expect(m.scale,'measured at section zoom 1').toBe(1);
  expect(m.status.content,'precondition: day-one demo content is shorter than 39 rows').toBeLessThan(chPx(40)-CH_ROW);
  expect(m.status.height,'the Epic status tile keeps its authored 40 rows').toBeCloseTo(chPx(40),0);
  expect(m.history.top,'the tile below keeps its authored row').toBeCloseTo((CH_TOP+40)*CH_ROW,0);
 });
 test('C2 C3 C4 (b) (c) (d) taller demo content grows the tile, pushes the tile below, grows again on Next day; Edit history keeps its rows',async({page,server})=>{
  const root=await openContentBoard(page,server,6),before=await grownBoard(root);
  expect(before.scale,'measured at section zoom 1').toBe(1);expectGrown(before,6,'day 1');
  expect(before.history.content,'precondition: Edit history content is taller than its 3-row tile').toBeGreaterThan(chPx(3)+CH_ROW);
  expect(before.history.height,'Edit history keeps its authored 3 rows').toBeCloseTo(chPx(3),0);
  expect(before.history.body.scroll,'Edit history still scrolls inside its tile').toBeGreaterThan(before.history.body.client);
  const panel=root.locator('.pt-live-status'),next=panel.getByRole('button',{name:'Next day',exact:true});let day=1,after=before;
  while(after.status.content<before.status.content+2*CH_ROW && day<8){
   await next.click();day++;await expect(panel.locator('.dv-live-note')).toContainText('Day '+day+' —');after=await contentBoard(root);
  }
  expect(after.status.content,'precondition: Next day adds at least two rows of content').toBeGreaterThanOrEqual(before.status.content+2*CH_ROW);
  after=await grownBoard(root);expectGrown(after,6,'day '+day);
  expect(after.status.height,'the Epic status tile grows again').toBeGreaterThan(before.status.height);
  expect(after.history.height,'Edit history still keeps its authored 3 rows').toBeCloseTo(chPx(3),0);
 });
 test('C5 (e) section zoom below 1 grows the tile in unzoomed rows',async({page,server})=>{
  const root=await openContentBoard(page,server,6,960),m=await grownBoard(root);
  expect(m.scale,'precondition: a layout width under 1000px zooms the section grid').toBeLessThan(1);
  expectGrown(m,6,'zoom '+m.scale);
 });
 test('C6 C7 (f) Workbench Height shows the authored rows while the preview tile is grown; a drag shows authored rows',async({page,server})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');
  const text=JSON.stringify(await contentHeightSpec(6));await paste(page,text);await prepareEditorSurface(page);
  await page.getByRole('checkbox',{name:'Demo live status',exact:true}).check();
  const view=page.locator('#docview'),tile=view.locator('.section-layout-tile[data-layout-key="panel:status"]');
  const rows=()=>tile.evaluate(el=>{const scale=parseFloat(getComputedStyle(el.closest('.section-layout-grid')).getPropertyValue('--section-layout-scale'))||1;return Math.round((el.getBoundingClientRect().height/scale+8)/40);});
  await expect(tile.locator('.dv-live-panel-body')).toBeVisible();
  await expect.poll(rows,{message:'precondition: the preview Epic status tile grows past its authored 6 rows'}).toBeGreaterThan(6);
  await arrangeChapter(page);
  await page.getByRole('combobox',{name:'Layout element',exact:true}).selectOption('panel:status');
  await expect(page.getByRole('spinbutton',{name:'Height',exact:true})).toHaveValue('6');
  await expect.poll(rows,{message:'the preview tile stays grown while arranging'}).toBeGreaterThan(6);
  const grip=tile.getByRole('button',{name:'Move Epic status',exact:true});await grip.scrollIntoViewIfNeeded();const box=await grip.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await expect.poll(rows,{message:'tiles show authored heights during a drag'}).toBe(6);
  await page.keyboard.press('Escape');await page.mouse.up();
  await expect.poll(rows,{message:'growth returns after the drag is cancelled'}).toBeGreaterThan(6);
  await expect(page.getByRole('spinbutton',{name:'Height',exact:true})).toHaveValue('6');
  await expect(page.locator('#src'),'the saved document never changes').toHaveValue(text);
 });
});
