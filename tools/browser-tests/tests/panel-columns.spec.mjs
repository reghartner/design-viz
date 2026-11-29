import {test,expect,pastePage,prepareEditorSurface,arrangeChapter} from '../helpers/test.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {repo} from '../helpers/prepare.mjs';
const require=createRequire(import.meta.url),{readSource,readStyles}=require('../../../tools/source-loader.cjs');
const width=locator=>locator.evaluate(el=>el.getBoundingClientRect().width);
async function drag(page,handle,delta){await handle.scrollIntoViewIfNeeded();const b=await handle.boundingBox();await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+delta,b.y+b.height/2,{steps:3});await page.mouse.up();}

test('reader data columns resize with real pointer/keyboard geometry and survive body updates',async({page})=>{
 await page.setContent('<style>body{--dink:#123;--dtext:#234;font:14px sans-serif}.pbody{width:700px;margin:20px}</style><main></main>');
 await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{
  window.samples=[
   {id:'truth',type:'truth-table',columns:[{id:'x',label:'Value'}],cases:[{id:'local',cells:{x:'Long data content'}},{id:'imported',cells:{x:'Other content'}}]},
   {id:'table',type:'table',columns:[{id:'x',label:'Value',width:180}],initial:{rows:[{id:'a',cells:{x:'text'}}]}},
   {id:'matrix',type:'grid',rows:[{id:'a',label:'A'}],cols:[{id:'x',label:'X'}],initial:{cells:{'a.x':5}}},
   {id:'contract',type:'data-contract',columns:[{id:'x',label:'Type',width:160}],fields:[{id:'a',cells:{x:'string'}}]},
  ];
  samples.forEach(p=>{const h=document.createElement('div');h.id=p.id;h.className='pbody';document.querySelector('main').append(h);h.innerHTML=PanelRegistry.get(p.type).render(h,p,p.initial||{}).html;mountPanelColumns(h,p,p.initial||{});});
  window.original=JSON.stringify(samples);
 });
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
 const saved=await source.inputValue(),after=await width(head),p=JSON.parse(saved).page.sections[0].diagram.panels[0];
 expect(after).toBeCloseTo(before+70,0);expect(p.columnWidths['["truth","case"]']).toBeCloseTo(after,0);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
 await page.locator('#redo-builder').click();await expect(source).toHaveValue(saved);
 const input=path.join(server.root,'column-defaults.json'),output=path.join(server.root,'column-defaults.html');await writeFile(input,saved);
 execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
 await page.goto(server.origin+'/column-defaults.html');const readerHead=page.locator('.truth-table thead th').first();expect(await width(readerHead)).toBeCloseTo(after,0);
 await drag(page,readerHead.locator('.panel-column-resize'),45);expect(await width(readerHead)).toBeCloseTo(after+45,0);
 await page.reload();expect(await width(readerHead)).toBeCloseTo(after,0);
});

test('status table refresh retains widths and focused handles for local and imported carrier evidence',async({page})=>{
 await page.setContent('<div class="pbody" id="status"></div>');await page.addStyleTag({content:readStyles('style.core.css')});await page.addScriptTag({content:readSource('validator.js')});
 await page.evaluate(()=>{
  const h=document.getElementById('status');h.innerHTML='<table class="dv-live-tickets"><thead><tr>'+['Key','Title','State','Owner','Depends on','PRs'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody><tr data-carrier="local"><td>A-1</td><td>Local</td><td>active</td><td>Sam</td><td></td><td></td></tr><tr data-carrier="import:remote"><td>A-2</td><td>Imported</td><td>done</td><td>Riley</td><td></td><td></td></tr></tbody></table>';
  mountPanelColumns(h,{type:'live-status'},{});
 });
 const head=page.locator('thead th').nth(1),handle=head.locator('.panel-column-resize'),before=await width(head);await handle.focus();await page.keyboard.press('ArrowRight');
 await page.evaluate(()=>{const h=document.getElementById('status');mountPanelColumns(h,{type:'live-status'},{});});
 await expect(handle).toBeFocused();expect(await width(head)).toBeCloseTo(before+10,0);
 for(const row of ['local','import:remote'])expect(await width(page.locator('[data-carrier="'+row+'"] td').nth(1))).toBeCloseTo(before+10,0);
});
