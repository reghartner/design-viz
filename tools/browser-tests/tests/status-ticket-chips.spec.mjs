/* #1497: Epic status ticket chips and "Not on diagram first" (Chuck, 2026-12-07).
| row | rule | test |
|---|---|---|
| C1 | No `tr.dv-live-coverage-row` is rendered. DEPENDENCY ONLY, NOT ON DIAGRAM and MISSING WORK chips sit in the ticket's Key cell, under the link (and under the epic line when there is one). A chip is shorter than 20px and its text is smaller than the ticket key's. | T1 |
| C2 | The Key column is no wider with the chips than without them; a chip stays inside its Key cell. | T1 (wide keys), T4 (short keys) |
| C3 | The NOT IN PARENT EPIC / NOT IN PARENT INITIATIVE chips never appear on rows that show their epic line; the epic line is shown. | T1 |
| C4 | "Not on diagram first (N)" above the table, with `aria-pressed`, N = NOT ON DIAGRAM rows. On: those rows first, in the current column sort, then the rest in that sort. After the State header they stay first, sorted by state. Off: the column sort alone. | T2 (Standard), T3 (Explore) |
| C5 | With no NOT ON DIAGRAM tickets the button is not shown. | T4 |
Desktop only (1440 px). */
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

// Three NOT ON DIAGRAM stories (NX-*), one DEPENDENCY ONLY upstream (UP-1), one MISSING WORK carrier (gap), and
// OUT-1, a carrier from another epic (it used to say NOT IN PARENT EPIC). PLATFORM-1201 keeps the Key column wide
// enough for a one-line chip.
const MAP={
 'EP-1':{kind:'epic',state:'active',title:'Resident notifications'},
 'PLATFORM-1201':{state:'active',epic:'EP-1',title:'Client work',assignee:'Alex',dependsOn:[{key:'UP-1',source:'jira'}]},
 'BB-1':{state:'done',epic:'EP-1',title:'Service work',assignee:'Riley'},
 'OUT-1':{state:'blocked',epic:'OTHER-1',title:'Outside work',assignee:'Sam'},
 'UP-1':{state:'done',title:'Shared upstream',assignee:'Kim'},
 'NX-1':{state:'todo',epic:'EP-1',title:'Zeta unplaced',assignee:'Morgan'},
 'NX-2':{state:'blocked',epic:'EP-1',title:'Alpha unplaced',assignee:'Drew'},
 'NX-3':{state:'done',epic:'EP-1',title:'Mid unplaced',assignee:'Pat'}
};
// Short keys and no NOT ON DIAGRAM story: a narrow Key column with one DEPENDENCY ONLY chip.
const NARROW_MAP={
 'EP-1':{kind:'epic',state:'active',title:'Resident notifications'},
 'HW-123':{state:'active',epic:'EP-1',title:'Button delivery',assignee:'Alex',dependsOn:[{key:'BE-67',source:'jira'}]},
 'FW-45':{state:'done',epic:'EP-1',title:'Firmware events',assignee:'Sam'},
 'BE-67':{state:'done',title:'Notification service',assignee:'Riley'}
};
const TILES=[{x:0,y:0,w:9,h:18},{controls:'steps',x:0,y:18,w:9,h:5},{panel:'status',x:9,y:0,w:15,h:32}];
function board({narrow=false,explore=false}={}){
 const nodes=narrow?{client:{title:'Client',tickets:['HW-123']},service:{title:'Service',tickets:['FW-45']}}:
  {client:{title:'Client',tickets:['PLATFORM-1201','OUT-1']},service:{title:'Service',tickets:['BB-1']},gap:{title:'Uncovered',missingWork:true}};
 const d={nodes,rows:[Object.keys(nodes)],edges:[{from:'client',to:'service',label:'Call'}],steps:[{nodes:['client'],text:'Deliver the client work'}],
  panels:[{id:'status',type:'live-status',title:'Epic status'}]};
 if(explore){
  const layout=extra=>({sectionLayout:{columns:24,default:structuredClone(TILES)},...extra});
  d.layouts=[layout({id:'standard',name:'Standard',presentation:'standard'}),layout({id:'explore',name:'Explore',presentation:'explore'})];d.defaultLayout='standard';
 }else d.sectionLayout={columns:24,default:structuredClone(TILES)};
 return {page:{title:'Chip board',tracking:{jira:{site:'https://acme.atlassian.net',epic:'EP-1'}},sections:[{id:'chips',heading:'Delivery',diagram:d}]}};
}
async function open(page,server,name,spec,map){
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(map=>{try{localStorage.setItem('dv_tour_v1','done');}catch(e){}window.flowviewLiveStatus={provider:async()=>structuredClone(map)};},map);
 const file=path.join(server.root,name+'.json'),out=path.join(server.root,name+'.html');await writeFile(file,JSON.stringify(spec));
 execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);
 await page.goto(server.origin+'/'+name+'.html');return page.locator('#docview');
}
// Body rows in order: the ticket key, "missing" for a Missing work placeholder, else the row's class.
const order=table=>table.locator('tbody > tr').evaluateAll(rows=>rows.map(row=>row.getAttribute('data-live-ticket') || (row.hasAttribute('data-missing-work')?'missing':'?'+row.className)));
const firstButton=panel=>panel.getByRole('button',{name:/^Not on diagram first/});
const sortHeader=(table,label)=>table.locator('th button.dv-live-sort').filter({hasText:new RegExp('^'+label)});
// The Key column's width, and each chip's box against its Key cell and the content above it.
async function chipGeometry(table){
 return table.evaluate(t=>{
  const th=t.querySelector('thead th'),rect=el=>el.getBoundingClientRect();
  return {keyWidth:rect(th).width,chips:[...t.querySelectorAll('.dv-live-coverage-tag')].map(chip=>{
   const cell=chip.closest('td'),row=chip.closest('tr'),above=cell && [...cell.children].filter(el=>!el.contains(chip)),key=cell && cell.querySelector('a,span');
   const c=rect(chip),k=cell?rect(cell):null,low=above && above.length?Math.max(...above.map(el=>rect(el).bottom)):null;
   return {row:row.getAttribute('data-live-ticket') || (row.hasAttribute('data-missing-work')?'missing':'?'+row.className),text:chip.textContent,
    keyCell:!!cell && cell.classList.contains('dv-live-ticket-key'),height:c.height,top:c.top,left:c.left,right:c.right,
    cellLeft:k && k.left,cellRight:k && k.right,aboveBottom:low,
    chipFont:parseFloat(getComputedStyle(chip).fontSize),keyFont:key?parseFloat(getComputedStyle(key).fontSize):null};
  })};
 });
}
// The same width with every chip taken out of layout, then put back.
const keyWidthWithoutChips=table=>table.evaluate(t=>{
 const chips=[...t.querySelectorAll('.dv-live-coverage-tag')],saved=chips.map(chip=>chip.style.display);chips.forEach(chip=>chip.style.display='none');
 const width=t.querySelector('thead th').getBoundingClientRect().width;chips.forEach((chip,i)=>chip.style.display=saved[i]);return width;
});
function expectChipsInKeyCells(geometry,want){
 expect(geometry.chips.map(chip=>[chip.row,chip.text]).sort()).toEqual(want.slice().sort());
 for(const chip of geometry.chips){
  expect(chip.keyCell,chip.row+': the chip sits in the Key cell').toBe(true);
  expect(chip.top,chip.row+': under the link and the epic line').toBeGreaterThanOrEqual(chip.aboveBottom-0.5);
  expect(chip.left,chip.row+': inside the Key cell').toBeGreaterThanOrEqual(chip.cellLeft-0.5);
  expect(chip.right,chip.row+': inside the Key cell').toBeLessThanOrEqual(chip.cellRight+0.5);
  expect(chip.chipFont,chip.row+': chip text smaller than the key').toBeLessThan(chip.keyFont);
 }
}

test('T1 chips sit small under the ticket link, no companion rows, no parent chips',async({page,server},info)=>{
 const root=await open(page,server,'chips-standard',board(),MAP),panel=root.locator('.pt-live-status'),table=panel.getByRole('table',{name:'Tickets',exact:true});
 await expect(table.locator('tbody tr[data-live-ticket]')).toHaveCount(7);await expect(table.locator('tbody tr[data-missing-work]')).toHaveCount(1);
 await page.evaluate(()=>document.fonts.ready);
 await expect(table.locator('tr.dv-live-coverage-row,tr[data-live-coverage-for]')).toHaveCount(0);await expect(table.locator('tbody > tr')).toHaveCount(8);
 const geometry=await chipGeometry(table);
 expectChipsInKeyCells(geometry,[['UP-1','DEPENDENCY ONLY'],['NX-1','NOT ON DIAGRAM'],['NX-2','NOT ON DIAGRAM'],['NX-3','NOT ON DIAGRAM'],['missing','MISSING WORK']]);
 for(const chip of geometry.chips)expect(chip.height,chip.row+': a small chip').toBeLessThan(20);
 expect(Math.abs(geometry.keyWidth-await keyWidthWithoutChips(table)),'the chips do not widen the Key column').toBeLessThanOrEqual(0.5);
 // The former NOT IN PARENT EPIC row keeps only its epic line.
 await expect(panel.getByText(/NOT IN PARENT/)).toHaveCount(0);
 await expect(table.locator('tr[data-live-ticket="OUT-1"] .dv-live-ticket-epic')).toHaveText('epic OTHER-1');await expect(table.locator('tr[data-live-ticket="OUT-1"] .dv-live-coverage-tag')).toHaveCount(0);
 await panel.screenshot({path:info.outputPath('t1-chips.png')});
});

test('T2 Not on diagram first puts the NOT ON DIAGRAM rows first in the current column sort',async({page,server},info)=>{
 const root=await open(page,server,'chips-first',board(),MAP),panel=root.locator('.pt-live-status'),table=panel.getByRole('table',{name:'Tickets',exact:true});
 await expect(table.locator('tbody tr[data-live-ticket]')).toHaveCount(7);
 const toggle=firstButton(panel);await expect(toggle).toHaveText('Not on diagram first (3)');await expect(toggle).toHaveAttribute('aria-pressed','false');
 // Default order: state priority, then key; the Missing work placeholder comes last.
 await expect.poll(()=>order(table)).toEqual(['NX-2','OUT-1','PLATFORM-1201','NX-1','BB-1','NX-3','UP-1','missing']);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>order(table)).toEqual(['NX-2','NX-1','NX-3','OUT-1','PLATFORM-1201','BB-1','UP-1','missing']);
 await sortHeader(table,'Key').click();await expect(table.locator('th').first()).toHaveAttribute('aria-sort','ascending');
 await expect.poll(()=>order(table)).toEqual(['NX-1','NX-2','NX-3','BB-1','OUT-1','PLATFORM-1201','UP-1','missing']);
 await sortHeader(table,'State').click();await expect(table.locator('th').nth(2)).toHaveAttribute('aria-sort','ascending');
 await expect.poll(()=>order(table)).toEqual(['NX-2','NX-1','NX-3','OUT-1','missing','PLATFORM-1201','BB-1','UP-1']);
 await expect(toggle).toHaveAttribute('aria-pressed','true');await panel.screenshot({path:info.outputPath('t2-first-by-state.png')});
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','false');
 await expect.poll(()=>order(table)).toEqual(['NX-2','OUT-1','missing','PLATFORM-1201','NX-1','BB-1','NX-3','UP-1']);
});

test('T3 Not on diagram first works in the Explore View',async({page,server},info)=>{
 const root=await open(page,server,'chips-explore',board({explore:true}),MAP);await expect(root.locator('.pt-live-status').first()).toBeVisible();
 const tab=page.locator('.reader-view-strip [role="tab"]').filter({hasText:/^Explore$/}).first(),picker=page.locator('select.reader-view-picker').first();
 await expect(tab.or(picker).first()).toBeVisible();if(await tab.isVisible())await tab.click();else await picker.selectOption({label:'Explore'});
 await expect(root.locator('.explore-stage').first()).toBeVisible();
 const panel=root.locator('[data-explore-panel="status"]'),table=panel.getByRole('table',{name:'Tickets',exact:true});await expect(table.locator('tbody tr[data-live-ticket]')).toHaveCount(7);
 await expect(table.locator('tr[data-live-ticket="NX-1"] td.dv-live-ticket-key .dv-live-coverage-tag')).toHaveText('NOT ON DIAGRAM');await expect(table.locator('tr.dv-live-coverage-row')).toHaveCount(0);
 const toggle=firstButton(panel);await expect(toggle).toHaveText('Not on diagram first (3)');await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>order(table)).toEqual(['NX-2','NX-1','NX-3','OUT-1','PLATFORM-1201','BB-1','UP-1','missing']);
 await sortHeader(table,'State').click();
 await expect.poll(()=>order(table)).toEqual(['NX-2','NX-1','NX-3','OUT-1','missing','PLATFORM-1201','BB-1','UP-1']);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-pressed','false');
 await expect.poll(()=>order(table)).toEqual(['NX-2','OUT-1','missing','PLATFORM-1201','NX-1','BB-1','NX-3','UP-1']);
 await panel.screenshot({path:info.outputPath('t3-explore.png')});
});

test('T4 short keys: no button without NOT ON DIAGRAM tickets, and the chip does not widen the Key column',async({page,server},info)=>{
 const root=await open(page,server,'chips-narrow',board({narrow:true}),NARROW_MAP),panel=root.locator('.pt-live-status'),table=panel.getByRole('table',{name:'Tickets',exact:true});
 await expect(table.locator('tbody tr[data-live-ticket]')).toHaveCount(3);await page.evaluate(()=>document.fonts.ready);
 await expect(firstButton(panel)).toHaveCount(0);
 const geometry=await chipGeometry(table);expectChipsInKeyCells(geometry,[['BE-67','DEPENDENCY ONLY']]);
 expect(Math.abs(geometry.keyWidth-await keyWidthWithoutChips(table)),'the chip does not widen the Key column').toBeLessThanOrEqual(0.5);
 await panel.screenshot({path:info.outputPath('t4-narrow.png')});
});
