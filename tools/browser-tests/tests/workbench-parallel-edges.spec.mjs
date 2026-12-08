/* #1505 (epic #1501) parallel connections, phase 2, in the desktop Workbench. Rulings (Chuck,
   2026-12-07 and 2026-12-08): Connect from A to B when A->B already exists creates the new
   connection directly, with an automatic id from its label, else "2", "3", …; the author can
   edit it; the first connection stays untagged. Step references follow every change.
   Editing is desktop-only: no phone-width coverage.

   Contract matrix:
   | rule                                                                          | test |
   |-------------------------------------------------------------------------------|------|
   | Connect offers the node already connected and adds a->b#2                       | 1    |
   | a step takes the second connection on its own (ADD TO STEP)                    | 1    |
   | Inspect: a label edit renames the automatic id; step references follow        | 1    |
   | Inspect: the Connection id field renames it; a later label edit keeps it       | 1    |
   | renaming a node keeps the id; references follow                                | 1    |
   | re-pointing it keeps the id on a pair with a plain connection                  | 1    |
   | deleting it removes only its own references                                    | 1    |
   | guard: Connect on a new pair and Inspect on a single connection are unchanged   | 2    | */
import {test,expect,paste,closeTools,inspectPageElement,openInspectorGroup} from '../helpers/test.mjs';

const initial=()=>({page:{title:'Parallel connections',blocks:[{id:'main',heading:'Doorbell',diagram:{
  nodes:{a:{title:'Doorbell'},b:{title:'Cloud'},c:{title:'App'}},rows:[['a','b','c']],
  edges:[{from:'a',to:'b',label:'publish'},{from:'c',to:'b',label:'reply'}],
  steps:[{id:'one',edge:'a->b',text:'Publish'},{id:'two',nodes:['a'],text:'Fetch'},{id:'three',edge:'c->b',text:'Reply'}],
  autoplay:false,view:'step'}}]}});
const node=(page,id)=>page.locator('#docview g.node[data-dv-node="'+id+'"]');
const edge=(page,index)=>page.locator('#docview path.edge[data-dv-edge="'+index+'"]');
const diagram=async page=>JSON.parse(await page.locator('#src').inputValue()).page.blocks[0].diagram;
const key=e=>e.from+'->'+e.to+(e.id?'#'+e.id:'');
const hops=st=>[].concat(st.edge || [],st.edges || []);
async function inspectEdge(page,index){
  await closeTools(page);await edge(page,index).dispatchEvent('click');
  if(!await page.locator('#workspace-window-inspect').isVisible())await page.locator('#editor-tab-inspect').click();
}
async function commitText(field,value){await field.fill(value);await field.press('Enter');}

test('1 a second connection between two nodes is created, edited, renamed, re-pointed and deleted with its step references',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(initial(),null,2));await closeTools(page);
  const guide=page.locator('#guide');

  // Connect a -> b again: b is offered, and the new connection is tagged "2".
  await node(page,'a').click({modifiers:['Alt']});
  await expect(node(page,'b')).toHaveClass(/dv-connect-candidate/);
  await node(page,'b').click();
  await expect.poll(async()=>(await diagram(page)).edges.length).toBe(3);
  let d=await diagram(page);
  expect(d.edges[0]).toEqual({from:'a',to:'b',label:'publish'});
  expect(d.edges[2]).toEqual({from:'a',to:'b',id:'2',kind:'int',label:'describe the hop'});

  // Step two takes the second connection only.
  await page.locator('#editor-tab-steps').click();await page.locator('#steps-list [data-step-index="1"]').click();await page.locator('#editor-tab-inspect').click();
  await guide.getByRole('button',{name:'ADD TO STEP',exact:true}).click();await closeTools(page);
  await edge(page,2).dispatchEvent('click');await page.keyboard.press('Escape');
  await expect.poll(async()=>hops((await diagram(page)).steps[1])).toEqual(['a->b#2']);
  expect((await diagram(page)).steps[0].edge).toBe('a->b');

  // Inspect: the label renames the automatic id; the id field renames it for good.
  await inspectEdge(page,2);
  const id=guide.getByRole('textbox',{name:'Connection id',exact:true});
  await expect(id).toHaveValue('2');
  await commitText(guide.getByRole('textbox',{name:'label',exact:true}),'fetch config');
  await expect.poll(async()=>key((await diagram(page)).edges[2])).toBe('a->b#fetch-config');
  expect(hops((await diagram(page)).steps[1])).toEqual(['a->b#fetch-config']);
  await inspectEdge(page,2);
  await commitText(guide.getByRole('textbox',{name:'Connection id',exact:true}),'fetch');
  await expect.poll(async()=>key((await diagram(page)).edges[2])).toBe('a->b#fetch');
  expect(hops((await diagram(page)).steps[1])).toEqual(['a->b#fetch']);
  await inspectEdge(page,2);
  await commitText(guide.getByRole('textbox',{name:'label',exact:true}),'load the config');
  await expect.poll(async()=>(await diagram(page)).edges[2].label).toBe('load the config');
  expect(key((await diagram(page)).edges[2])).toBe('a->b#fetch');

  // Rename node b: the id stays and every reference follows.
  await inspectPageElement(page,node(page,'b'));
  await openInspectorGroup(guide.locator('.node-advanced'));
  await commitText(guide.getByLabel('Stable identifier',{exact:true}),'cloud');
  await expect.poll(async()=>(await diagram(page)).edges.map(key)).toEqual(['a->cloud','c->cloud','a->cloud#fetch']);
  d=await diagram(page);
  expect(d.steps.map(hops)).toEqual([['a->cloud'],['a->cloud#fetch'],['c->cloud']]);

  // Re-point it from c: c->cloud has its plain connection, so the id stays.
  await inspectEdge(page,2);
  await guide.getByRole('combobox',{name:'from',exact:true}).selectOption('c');
  await expect.poll(async()=>key((await diagram(page)).edges[2])).toBe('c->cloud#fetch');
  d=await diagram(page);
  expect(d.steps.map(hops)).toEqual([['a->cloud'],['c->cloud#fetch'],['c->cloud']]);

  // Delete it: only its own reference goes.
  await inspectEdge(page,2);await page.evaluate(()=>document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Delete');
  await expect.poll(async()=>(await diagram(page)).edges.length).toBe(2);
  d=await diagram(page);
  expect(d.edges.map(key)).toEqual(['a->cloud','c->cloud']);
  expect(d.steps.map(hops)).toEqual([['a->cloud'],[],['c->cloud']]);
  expect(d.steps[1].nodes).toEqual(['a']);
});

test('2 guard: Connect on a new pair and Inspect on a single connection are unchanged',async({page,server})=>{
  await page.setViewportSize({width:1400,height:900});
  await page.goto(server.origin+'/workbench.html');await paste(page,JSON.stringify(initial(),null,2));await closeTools(page);
  await node(page,'a').click({modifiers:['Alt']});await node(page,'c').click();
  await expect.poll(async()=>(await diagram(page)).edges.length).toBe(3);
  expect((await diagram(page)).edges[2]).toEqual({from:'a',to:'c',kind:'int',label:'describe the hop'});
  await inspectEdge(page,0);
  const guide=page.locator('#guide');
  await expect(guide.getByRole('textbox',{name:'label',exact:true})).toHaveValue('publish');
  await expect(guide.getByRole('textbox',{name:'Connection id',exact:true})).toHaveCount(0);
});
