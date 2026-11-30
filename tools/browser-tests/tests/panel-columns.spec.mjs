import {test,expect,pastePage,prepareEditorSurface,arrangeChapter,inspectPageElement,closeTools} from '../helpers/test.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {repo} from '../helpers/prepare.mjs';
import {cueSpec,CUE_JIRA} from '../helpers/telemetry-cards.mjs';
const require=createRequire(import.meta.url),{readSource,readStyles}=require('../../../tools/source-loader.cjs');
const width=locator=>locator.evaluate(el=>el.getBoundingClientRect().width);
async function expectNativeColumnWidths(table){
 const geometry=await table.evaluate(table=>{
  const heads=Array.from(table.querySelectorAll('thead th')),read=()=>heads.map(h=>h.getBoundingClientRect().width),before=read();
  const styles=heads.map(h=>h.getAttribute('style'));
  // Hold handle padding constant to isolate the panel's native width rules.
  heads.forEach(h=>{h.style.paddingRight=getComputedStyle(h).paddingRight;h.style.position='relative';});table.classList.remove('panel-columns');
  const native=read();table.classList.add('panel-columns');heads.forEach((h,i)=>{if(styles[i]===null)h.removeAttribute('style');else h.setAttribute('style',styles[i]);});
  return {before,native};
 });
 geometry.before.forEach((value,i)=>expect(value).toBeCloseTo(geometry.native[i],0));
}

async function drag(page,handle,delta){await handle.scrollIntoViewIfNeeded();const b=await handle.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+delta,b.y+b.height/2,{steps:3});await page.mouse.up();}

test('reader data columns resize with real pointer/keyboard geometry and survive body updates',async({page})=>{
 await page.setContent('<style>body{--dink:#123;--dtext:#234;font:14px sans-serif}.pbody{width:700px;margin:20px}</style><main></main>');
 await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{
  window.samples=[
   {id:'truth',type:'truth-table',columns:[{id:'x',label:'Value'}],cases:[{id:'one',cells:{x:'Long data content'}},{id:'two',cells:{x:'Other content'}}]},
   {id:'table',type:'table',columns:[{id:'x',label:'Value',width:180}],initial:{rows:[{id:'a',cells:{x:'text'}}]}},
   {id:'matrix',type:'grid',rows:[{id:'a',label:'A'}],cols:[{id:'x',label:'X'}],initial:{cells:{'a.x':5}}},
   {id:'contract',type:'data-contract',columns:[{id:'x',label:'Type',width:160}],fields:[{id:'a',cells:{x:'string'}}]},
  ];
  samples.forEach(p=>{const h=document.createElement('div');h.id=p.id;h.className='pbody';document.querySelector('main').append(h);h.innerHTML=PanelRegistry.get(p.type).render(h,p,p.initial||{}).html;mountPanelColumns(h,p,p.initial||{});});
  window.original=JSON.stringify(samples);
 });
 await expectNativeColumnWidths(page.locator('#matrix table'));
 for(const id of ['truth','table','matrix','contract']){
  const head=page.locator('#'+id+' thead th').first(),handle=head.locator('.panel-column-resize'),before=await width(head);
  await drag(page,handle,65);expect(await width(head)).toBeCloseTo(before+65,0);
  await handle.focus();await page.keyboard.press('ArrowRight');expect(await width(head)).toBeCloseTo(before+75,0);
  await page.evaluate(id=>{const p=samples.find(p=>p.id===id),h=document.getElementById(id);h._panelColumnsCleanup();h.innerHTML=PanelRegistry.get(p.type).render(h,p,p.initial||{}).html;mountPanelColumns(h,p,p.initial||{});},id);
  expect(await width(head)).toBeCloseTo(before+75,0);
 }
 expect(await page.evaluate(()=>JSON.stringify(samples)===original)).toBe(true);
});

test('desktop Arrange saves truth-table column defaults once with Undo and exports live reader controls',async({page,server})=>{
 const raw=JSON.parse(await readFile(path.join(repo,'examples/device-power-truth-table/device-power-truth-table.spec.json'),'utf8'));
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(raw));await prepareEditorSurface(page);await arrangeChapter(page);
 const source=page.locator('#src'),initial=await source.inputValue(),head=page.locator('#docview .truth-table thead th').first(),before=await width(head);
 await drag(page,head.locator('.panel-column-resize'),70);
 await expect.poll(()=>source.inputValue()).not.toBe(initial);
 const saved=await source.inputValue(),after=await head.evaluate(el=>parseFloat(el.closest('table').querySelector('col').style.width)),p=JSON.parse(saved).page.sections[0].diagram.panels[0];
 expect(await width(head)).toBeCloseTo(before+70,0);expect(p.columnWidths['["truth","case"]']).toBeCloseTo(after,0);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
 await page.locator('#redo-builder').click();await expect(source).toHaveValue(saved);
 const input=path.join(server.root,'column-defaults.json'),output=path.join(server.root,'column-defaults.html');await writeFile(input,saved);
 execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
 await page.goto(server.origin+'/column-defaults.html');const readerHead=page.locator('.truth-table thead th').first();expect(await readerHead.evaluate(el=>parseFloat(el.closest('table').querySelector('col').style.width))).toBeCloseTo(after,0);
 const readerBefore=await width(readerHead);await drag(page,readerHead.locator('.panel-column-resize'),45);expect(await width(readerHead)).toBeCloseTo(readerBefore+45,0);
 await page.reload();expect(await readerHead.evaluate(el=>parseFloat(el.closest('table').querySelector('col').style.width))).toBeCloseTo(after,0);
});

test('real Status refresh preserves in-flight resizing and focus across imported evidence and sibling hosts',async({page,server})=>{
 const config={logGroups:['group'],query:'stats count() as n',valueField:'n',region:'us-east-1',breakdown:{query:'stats count() as n by client',labelField:'client',valueField:'n',columns:[{field:'client',label:'Client again'},{field:'n',label:'Count again'}]}};
 const spec=cueSpec(d=>{
  const binding={kind:'call',signals:{rate:{cloudwatchLogs:config}},proof:{rate:{min:1}}};
  d.nodes.ingest.telemetry=structuredClone(binding);d.topologyImports[0].nodeTracking.api.telemetry=structuredClone(binding);
 });
 await writeFile(path.join(server.root,'columns-native.js'),await readFile(path.join(repo,'apps/backstage/src/generated/nativeViewer.js')));
 await writeFile(path.join(server.root,'columns-native.html'),'<div id="a"></div><div id="b"></div><script type="module">import {mountNativeViewer} from "./columns-native.js";window.mount=mountNativeViewer;</script>');
 await page.goto(server.origin+'/columns-native.html');await page.waitForFunction(()=>!!window.mount);
 await page.evaluate(({spec,jira})=>{
  window.maps={};function provider(bindings){const out=Object.fromEntries(bindings.map(b=>[b.id,{signals:Object.fromEntries(Object.keys(b.signals).map(key=>[key,{value:15,breakdown:{status:'complete',limit:20,returnedRows:1,range:{from:'2026-11-05T00:00:00Z',to:'2026-11-06T00:00:00Z'},rows:[{label:'device',value:15,cells:['device','15']}]}}]))}]));window.maps=out;return Promise.resolve(out);}
  window.a=window.mount(document.querySelector('#a'),spec,{telemetry:{provider}});window.b=window.mount(document.querySelector('#b'),spec,{telemetry:{provider}});
  a.controller.liveStatus.apply(jira);b.controller.liveStatus.apply(jira);a.controller.telemetry.setEnabled(true);b.controller.telemetry.setEnabled(true);
 },{spec,jira:CUE_JIRA});
 const panel=page.locator('#a .pt-live-status');
 await expect(panel.locator('[data-live-ticket="LOC-1"]')).toBeVisible();await expect(panel.locator('[data-live-ticket="IMP-1"]')).toBeVisible();
 await expectNativeColumnWidths(panel.locator('table[aria-label="Tickets"]'));
 await expect(panel.locator('[data-proof-carrier="ingest"]')).toBeVisible();await expect(panel.locator('[data-proof-carrier="shared::api"]')).toBeVisible();
 for(const id of ['ingest','shared::api']){
  const group=panel.locator('[data-log-carrier="'+id+'"]');await group.locator('summary').click();
  await expect(group.locator('.dv-live-log-table')).toBeVisible();
  await expect(group.locator('tbody tr').first().locator('td')).toHaveText(['device','15','device','15']);
 }
 const heads=[panel.locator('table[aria-label="Tickets"] thead th').nth(4),panel.locator('.dv-live-proof-table thead th').first(),panel.locator('[data-log-carrier="shared::api"] .dv-live-log-table thead th').nth(2)];
 for(const head of heads){
  const handle=head.locator('.panel-column-resize');await handle.scrollIntoViewIfNeeded();const before=await width(head),box=await handle.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+30,box.y+box.height/2);
  await page.evaluate(jira=>{a.controller.liveStatus.apply(jira);a.controller.telemetry.apply(maps);b.controller.liveStatus.apply(jira);b.controller.telemetry.apply(maps);},CUE_JIRA);
  await expect(handle).toBeFocused();await page.mouse.move(box.x+box.width/2+70,box.y+box.height/2);await page.mouse.up();
  expect(await width(head)).toBeCloseTo(before+70,0);await expect(handle).toBeFocused();
  await page.evaluate(()=>b.controller.telemetry.apply(maps));await expect(handle).toBeFocused();
 }
 const log=panel.locator('[data-log-carrier="shared::api"] .dv-live-log-table');const keys=await log.locator('.panel-column-resize').evaluateAll(handles=>handles.map(h=>h.getAttribute('data-column-key')));expect(new Set(keys).size).toBe(keys.length);
});

test('scaled reader tables use CSS widths and stationary clicks preserve legacy dimensions',async({page})=>{
 await page.setContent('<div style="transform:scale(.6);transform-origin:top left"><div class="pbody" id="host" style="width:700px"></div></div>');await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{window.p={type:'table',columns:[{id:'a',width:32},{id:'b',width:180}],showChange:false};const h=document.getElementById('host');h.innerHTML=PanelRegistry.get('table').render(h,p,{rows:[]}).html;mountPanelColumns(h,p,{});window.commits=[];h.addEventListener('panel-column-resize-start',ev=>ev.detail.commit=v=>{commits.push(v);return true;});});
 const head=page.locator('thead th').first();await head.locator('.panel-column-resize').click();expect(await page.evaluate(()=>commits)).toEqual([]);
 expect(await head.evaluate(el=>el.closest('table').querySelector('col').style.width)).toBe('32px');
 const next=page.locator('thead th').nth(1),before=await next.evaluate(el=>{const table=el.closest('table');return el.getBoundingClientRect().width/(table.getBoundingClientRect().width/table.offsetWidth);});
 await drag(page,next.locator('.panel-column-resize'),60);const commits=await page.evaluate(()=>commits);expect(Object.values(commits[0])[0]).toBeCloseTo(Math.round(before+100),0);expect(Object.keys(commits[0])).toHaveLength(1);
});


test('a mixed saved and unsaved table mounted while hidden sizes unsaved columns natively once shown (#1443)',async({page})=>{
 await page.setContent('<div id="wrap" style="display:none"><div class="pbody" id="hidden" style="width:900px"></div></div><div class="pbody" id="shown" style="width:900px"></div>');await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{
  const p={type:'table',columns:[{id:'a',label:'A'},{id:'b',label:'A considerably longer header label'},{id:'c',label:'C'}],showChange:false,columnWidths:{[JSON.stringify(['table','column:c'])]:260}};
  for(const id of ['hidden','shown']){const h=document.getElementById(id);h.innerHTML=PanelRegistry.get('table').render(h,p,{rows:[{id:'one',cells:{a:'Short',b:'Value',c:'Wide'}}]}).html;mountPanelColumns(h,p,{});}
 });
 const heads=id=>page.locator('#'+id+' thead th').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
 const expected=await heads('shown');expect(expected[2]).toBeCloseTo(260,0);expect(Math.abs(expected[1]-120)).toBeGreaterThan(20);
 await page.locator('#wrap').evaluate(el=>el.style.display='block');
 await expect.poll(()=>heads('hidden')).toEqual(expected);
});

test('automatic and mixed-width reader tables follow container resizing until a live override',async({page})=>{
 await page.setContent('<div class="pbody" id="host" style="width:400px"></div>');await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{
  window.p={type:'table',columns:[{id:'a',label:'A'},{id:'b',label:'B'}],showChange:false};
  window.draw=()=>{const h=document.getElementById('host');if(h._panelColumnsCleanup)h._panelColumnsCleanup();h.innerHTML=PanelRegistry.get('table').render(h,p,{rows:[{id:'one',cells:{a:'Short',b:'Value'}}]}).html;mountPanelColumns(h,p,{});};draw();
 });
 const table=page.locator('table'),head=table.locator('thead th').first(),handle=head.locator('.panel-column-resize');
 await expect(table).toHaveCSS('table-layout','auto');await expect(table.locator('colgroup')).toHaveCount(0);
 const initial=await width(table);await page.locator('#host').evaluate(el=>el.style.width='650px');expect(await width(table)).toBeGreaterThan(initial+200);
 // Merely focusing or cancelling a resize restores the automatic table.
 await handle.click();await expect(table).toHaveCSS('table-layout','auto');await expect(table.locator('colgroup')).toHaveCount(0);
 await handle.focus();await page.keyboard.down('ArrowRight');await page.keyboard.press('Escape');await page.keyboard.up('ArrowRight');
 await expect(table).toHaveCSS('table-layout','auto');await expect(table.locator('colgroup')).toHaveCount(0);
 await page.locator('#host').evaluate(el=>el.style.width='400px');expect(await width(table)).toBeCloseTo(initial,0);
 await page.evaluate(()=>{p.columns[0].width=160;draw();});await expect(table).toHaveCSS('table-layout','fixed');
 expect(await width(head)).toBeCloseTo(160,0);const flexible=await width(table.locator('thead th').nth(1));
 await page.locator('#host').evaluate(el=>el.style.width='650px');expect(await width(head)).toBeCloseTo(160,0);expect(await width(table.locator('thead th').nth(1))).toBeGreaterThan(flexible+200);
});

for(const type of ['table','data-contract'])test(`desktop ${type} live drag, numeric edit, and clear share defaults and exact Undo`,async({page,server})=>{
 const panel={id:'data',type,title:'Data',columns:[{id:'x',label:'Value'}],...(type==='table'?{showChange:false,initial:{rows:[{id:'row',cells:{x:'One'}}]}}:{fields:[{id:'row',cells:{x:'One'}}]})};
 const raw={page:{sections:[{heading:'Widths',diagram:{nodes:{a:{}},rows:[['a']],panels:[panel]}}]}};
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(raw));await closeTools(page);
 const source=page.locator('#src'),card=page.locator('#docview .pt-'+type),table=card.locator('table'),column=type==='table'?0:1,head=table.locator('thead th').nth(column),key=JSON.stringify([type==='table'?'table':'contract','column:x']);
 const declaration=async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram.panels[0];
 await drag(page,head.locator('.panel-column-resize'),60);const dragged=await source.inputValue(),saved=(await declaration()).columnWidths[key];
 await inspectPageElement(page,card.locator('.ptitle'));
 const widthInput=type==='table'?page.locator('#guide').getByLabel('Width (px)',{exact:true}).first():page.locator('#guide [data-contract-editor="columns"]:not(.patchedit *)').getByLabel('Width (px)',{exact:true}).first();
 await expect(widthInput).toHaveValue(String(saved));
 await widthInput.fill('260');await widthInput.press('Tab');await expect.poll(async()=>(await declaration()).columns[0].width).toBe(260);
 expect((await declaration()).columnWidths?.[key]).toBeUndefined();expect(await table.locator('col').nth(column).evaluate(el=>el.style.width)).toBe('260px');
 const numeric=await source.inputValue();await page.locator('#undo-builder').click();await expect(source).toHaveValue(dragged);await page.locator('#redo-builder').click();await expect(source).toHaveValue(numeric);
 await inspectPageElement(page,card.locator('.ptitle'));await expect(widthInput).toHaveValue('260');
 await widthInput.fill('');await widthInput.press('Tab');await expect.poll(async()=>(await declaration()).columns[0].width).toBeUndefined();expect((await declaration()).columnWidths?.[key]).toBeUndefined();
 if(type==='table'){await expect(table).toHaveCSS('table-layout','auto');await expect(table.locator('colgroup')).toHaveCount(0);}
 else expect(await table.locator('col').nth(column).evaluate(el=>el.style.width)).toBe('160px');
 const cleared=await source.inputValue();await page.locator('#undo-builder').click();await expect(source).toHaveValue(numeric);await page.locator('#redo-builder').click();await expect(source).toHaveValue(cleared);
 // Clearing immediately after a drag also works when the underlying field was blank.
 await closeTools(page);await drag(page,head.locator('.panel-column-resize'),40);const redragged=await source.inputValue();await inspectPageElement(page,card.locator('.ptitle'));
 await expect(widthInput).not.toHaveValue('');await widthInput.fill('');await widthInput.press('Tab');expect((await declaration()).columnWidths?.[key]).toBeUndefined();
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(redragged);
});


test('desktop Contract saved defaults keep state editors scoped until Setup clears the override',async({page,server})=>{
 const fieldKey=JSON.stringify(['contract','field']),otherKey=JSON.stringify(['contract','column:x']);
 const raw={page:{sections:[{heading:'Contract steps',diagram:{view:'step',autoplay:false,nodes:{a:{}},rows:[['a']],primaryPanel:'contract',
  panels:[{id:'contract',type:'data-contract',title:'Contract',fieldWidth:180,columns:[{id:'x',label:'Value',width:120}],fields:[{id:'row',cells:{x:'One'}}],initial:{fieldWidth:190},columnWidths:{[otherKey]:230}}],
  steps:[{id:'first',text:'First'},{id:'second',text:'Second',panels:{contract:{fieldWidth:210,note:'Keep this note'}}},{id:'third',text:'Third',panels:{contract:{fieldWidth:220}}}]
 }}]}};
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(raw));
 const source=page.locator('#src'),diagram=async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram;
 async function selectStep(){await page.locator('#editor-tab-steps').click();await page.locator('#steps-list [data-step-index="1"]').click();await page.locator('#editor-tab-inspect').click();}
 const patch=page.locator('#guide .patchedit[data-panel-state="step"][data-panel-id="contract"]');
 async function openPatch(){await selectStep();if(await patch.getAttribute('open')===null)await patch.locator(':scope > summary').click();}
 const input=patch.getByText('Field name width (px)',{exact:true}).locator('..').getByRole('textbox');
 const head=page.locator('#docview .dcontract-table thead th').first();
 await selectStep();await closeTools(page);await drag(page,head.locator('.panel-column-resize'),50);
 const dragged=await source.inputValue(),saved=(await diagram()).panels[0].columnWidths[fieldKey];
 await openPatch();await expect(input).toHaveValue(String(saved));await expect(input).toBeDisabled();
 await expect(patch.getByText('A saved column width applies across steps. Edit or clear it in panel Setup to use step widths.',{exact:true})).toHaveCount(2);
 const stateColumn=patch.locator('[data-contract-editor="columns"]').getByLabel('Width (px)',{exact:true}).first();
 await expect(stateColumn).toHaveValue('230');await expect(stateColumn).toBeDisabled();await expect(source).toHaveValue(dragged);
 const label=patch.locator('[data-contract-editor="columns"]').getByLabel('Column name',{exact:true}).first();await expect(label).toBeEnabled();await label.fill('Step value');await label.press('Tab');
 await expect.poll(async()=>(await diagram()).steps[1].panels.contract.columns?.[0].label).toBe('Step value');
 expect((await diagram()).panels[0].columnWidths[fieldKey]).toBe(saved);expect((await diagram()).panels[0].columnWidths[otherKey]).toBe(230);expect((await diagram()).steps[1].panels.contract.columns[0].width).toBe(120);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(dragged);
 // Global defaults are removed in Setup, never as a side effect of a step edit.
 await closeTools(page);await inspectPageElement(page,page.locator('#docview .pt-data-contract .ptitle'));
 const setup=page.locator('#guide').getByLabel('Field name width (px)',{exact:true});await expect(setup).toHaveValue(String(saved));await setup.fill('');await setup.press('Tab');
 await expect.poll(async()=>(await diagram()).panels[0].columnWidths[fieldKey]).toBeUndefined();
 const cleared=await source.inputValue();let d=await diagram();expect(d.panels[0].columnWidths).toEqual({[otherKey]:230});expect(d.panels[0].initial.fieldWidth).toBe(190);expect(d.steps).toEqual(raw.page.sections[0].diagram.steps);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(dragged);await page.locator('#redo-builder').click();await expect(source).toHaveValue(cleared);
 await openPatch();await expect(input).toBeEnabled();await expect(input).toHaveValue('210');await input.fill('260');await input.press('Tab');
 await expect.poll(async()=>(await diagram()).steps[1].panels.contract.fieldWidth).toBe(260);
 d=await diagram();expect(d.panels[0].columnWidths).toEqual({[otherKey]:230});expect(d.panels[0].initial.fieldWidth).toBe(190);expect(d.steps[1].panels.contract.note).toBe('Keep this note');expect(d.steps[2].panels.contract.fieldWidth).toBe(220);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(cleared);
});
