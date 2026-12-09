/* #1519 Step-level connection labels (rulings in the issue, Chuck 2026-12-09). A step's
   `edgeLabels` renames connections it lights, for that step only. On the diagram the lit
   connection's label text is the step's name while that step is active (step mode, playback,
   a deep link to the step) and returns to the connection's label when the step is left;
   ambient mode shows the connection's label. The Sequence view and the Steps list use the
   name on that step's arrow. In the Workbench, with a step selected and a connection it
   lights selected, Inspect shows "Label in this step"; typing sets edgeLabels[key], clearing
   removes the key (and the field when empty), with Undo/Redo. Workbench editing is
   desktop-only: no phone-width coverage.

   Page contract read here: an edge label is svg text.lbl[data-dv-edge=<edge index>] on the
   board (open shadow roots are pierced by the locators); the Sequence view entry is
   .seq-entry[data-seq-path][data-seq-number][data-seq-key] with its .seq-label; a Steps list
   step is li.steps-step[data-seq-number] with .steps-connection lines.

   Contract matrix:
   | rule                                                                      | test |
   |---------------------------------------------------------------------------|------|
   | step mode: the renaming step shows its name; the next step restores it     | 1    |
   | an unlabeled connection shows the name only during its step               | 1    |
   | ambient restores every label; playback and a deep link show the name      | 1    |
   | Sequence view arrow and Steps list line use the step's name on that step   | 2    |
   | Workbench: "Label in this step" sets and clears edgeLabels, Undo/Redo      | 3    |
   | Workbench: the board shows the name at once; no field for an unlit edge    | 3    | */
import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect,paste,closeTools} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const spec=()=>({page:{title:'Step labels',sections:[{id:'flow',heading:'Doorbell',diagram:{view:'step',autoplay:false,
  nodes:{cam:{title:'Camera'},cloud:{title:'Cloud'},app:{title:'App'}},rows:[['cam','cloud','app']],
  edges:[{from:'cam',to:'cloud',label:'publish'},{from:'cloud',to:'app'}],
  steps:[{id:'motion',edge:'cam->cloud',edgeLabels:{'cam->cloud':'motion event'},text:'Motion is seen.'},
    {id:'again',edge:'cam->cloud',text:'Another event.'},
    {id:'push',edge:'cloud->app',edgeLabels:{'cloud->app':'push alert'},text:'The app is told.'}]}}]}});

async function open(page,server,name){
  const input=path.join(server.root,name+'.json'),output=path.join(server.root,name+'.html');
  await writeFile(input,JSON.stringify(spec()));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  return server.origin+'/'+name+'.html';
}
/* The visible text of an edge's board label ('' when it has none). */
const labelText=(root,index)=>root.locator('text.lbl[data-dv-edge="'+index+'"]').evaluateAll(nodes=>nodes.map(n=>n.textContent).join(''));
const caption=sec=>sec.locator('.step-text').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>n.textContent).join(' | '));
/* Guard: the existing board and its step bar are up before anything new is read. */
async function boardShown(sec){await expect(sec.locator('.boardcanvas svg').first()).toBeVisible();await expect(sec.locator('path.edge').first()).toBeAttached();}

test('1 the diagram shows the step name while that step is active and restores the label after',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  const url=await open(page,server,'step-labels');
  await page.goto(url);const root=page.locator('#docview'),sec=root.locator('#section-flow');
  await boardShown(sec);
  await expect.poll(()=>caption(sec)).toContain('Motion is seen.');
  await expect.poll(()=>labelText(root,0)).toBe('motion event');
  await expect.poll(()=>labelText(root,1)).toBe('');
  await sec.getByRole('button',{name:'Next step',exact:true}).click();
  await expect.poll(()=>caption(sec)).toContain('Another event.');
  await expect.poll(()=>labelText(root,0),{message:'a step that does not rename shows the connection label'}).toBe('publish');
  await sec.getByRole('button',{name:'Next step',exact:true}).click();
  await expect.poll(()=>caption(sec)).toContain('The app is told.');
  await expect.poll(()=>labelText(root,1)).toBe('push alert');
  await expect.poll(()=>labelText(root,0)).toBe('publish');
  await sec.getByRole('button',{name:'Previous step',exact:true}).click();
  await expect.poll(()=>caption(sec)).toContain('Another event.');
  await expect.poll(()=>labelText(root,1),{message:'leaving the step removes the name from an unlabeled connection'}).toBe('');
  await sec.getByRole('button',{name:'Previous step',exact:true}).click();
  await expect.poll(()=>labelText(root,0)).toBe('motion event');
  await sec.getByRole('button',{name:'Ambient',exact:true}).click();
  await expect.poll(()=>labelText(root,0),{message:'ambient shows the connection label'}).toBe('publish');
  await expect.poll(()=>labelText(root,1)).toBe('');
  // Playback paints each step the same way.
  await sec.getByRole('button',{name:'Play',exact:true}).click();
  await expect.poll(()=>labelText(root,0)).toBe('motion event');
  await expect.poll(()=>labelText(root,0),{timeout:8000}).toBe('publish');
  await sec.getByRole('button',{name:'Pause',exact:true}).click();
  // A deep link to the renaming step.
  await page.goto(url+'#d=flow&m=step&s=push');await page.reload();
  const linked=page.locator('#docview');await boardShown(linked.locator('#section-flow'));
  await expect.poll(()=>caption(linked.locator('#section-flow'))).toContain('The app is told.');
  await expect.poll(()=>labelText(linked,1)).toBe('push alert');
  await expect.poll(()=>labelText(linked,0)).toBe('publish');
});

test('2 the Sequence view arrow and the Steps list use the step name on that step only',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  await page.goto(await open(page,server,'step-labels-sequence'));
  const sec=page.locator('#docview #section-flow');await boardShown(sec);
  const show=name=>sec.getByRole('group',{name:'Show',exact:true}).getByRole('button',{name,exact:true});
  await expect(show('Sequence')).toBeVisible();await show('Sequence').click();
  const arrow=(n,key)=>sec.locator('.sequence-view .seq-entry[data-seq-path="happy"][data-seq-number="'+n+'"][data-seq-key="'+key+'"] .seq-label');
  await expect(arrow(2,'cam->cloud')).toHaveText('publish');
  await expect(arrow(1,'cam->cloud')).toHaveText('motion event');
  await expect(arrow(3,'cloud->app')).toHaveText('push alert');
  await show('Steps').click();
  // Each line ends with its protocol tag (.steps-tag-protocol, "service call" for int), as on main.
  const line=n=>sec.locator('.steps-view li.steps-step[data-seq-number="'+n+'"] .steps-connection').first();
  await expect(line(2)).toHaveText('Camera → Cloud: publish service call');
  await expect(line(1)).toHaveText('Camera → Cloud: motion event service call');
  await expect(line(3)).toHaveText('Cloud → App: push alert service call');
});

const diagram=async page=>JSON.parse(await page.locator('#src').inputValue()).page.sections[0].diagram;
const edge=(page,index)=>page.locator('#docview path.edge[data-dv-edge="'+index+'"]');
async function selectStep(page,index){
  await page.locator('#editor-tab-steps').click();await page.locator('#steps-list [data-step-index="'+index+'"]').click();
}
async function inspectEdge(page,index){
  await closeTools(page);await edge(page,index).dispatchEvent('click');
  if(!await page.locator('#workspace-window-inspect').isVisible())await page.locator('#editor-tab-inspect').click();
}

test('3 Workbench: "Label in this step" sets and clears the step name, with Undo and Redo',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(spec(),null,2));await closeTools(page);
  const guide=page.locator('#guide'),root=page.locator('#docview');
  await expect(edge(page,0)).toBeAttached();
  // Step "again" lights cam->cloud: its Inspect offers the field, empty.
  await selectStep(page,1);await inspectEdge(page,0);
  await expect(guide.getByRole('textbox',{name:'label',exact:true})).toHaveValue('publish');
  const field=guide.getByRole('textbox',{name:'Label in this step',exact:true});
  await expect(field).toBeVisible();await expect(field).toHaveValue('');
  const before=await page.locator('#src').inputValue();
  await field.fill('second event');await field.press('Enter');
  await expect.poll(async()=>(await diagram(page)).steps[1].edgeLabels).toEqual({'cam->cloud':'second event'});
  const set=await page.locator('#src').inputValue();
  expect((await diagram(page)).edges[0].label,'the connection keeps its own label').toBe('publish');
  await expect.poll(()=>labelText(root,0),{message:'the board shows the name on this step'}).toBe('second event');
  // Clearing removes the key, and the field with it.
  await inspectEdge(page,0);
  const again=guide.getByRole('textbox',{name:'Label in this step',exact:true});
  await expect(again).toHaveValue('second event');
  await again.fill('');await again.press('Enter');
  await expect.poll(async()=>Object.prototype.hasOwnProperty.call((await diagram(page)).steps[1],'edgeLabels')).toBe(false);
  const cleared=await page.locator('#src').inputValue();
  await page.locator('#undo-builder').click();await expect(page.locator('#src')).toHaveValue(set);
  await page.locator('#undo-builder').click();await expect(page.locator('#src')).toHaveValue(before);
  await page.locator('#redo-builder').click();await expect(page.locator('#src')).toHaveValue(set);
  await page.locator('#redo-builder').click();await expect(page.locator('#src')).toHaveValue(cleared);
  // Step "push" does not light cam->cloud: no field for it.
  await selectStep(page,2);await inspectEdge(page,0);
  await expect(guide.getByRole('textbox',{name:'label',exact:true})).toHaveValue('publish');
  await expect(guide.getByRole('textbox',{name:'Label in this step',exact:true})).toHaveCount(0);
});
