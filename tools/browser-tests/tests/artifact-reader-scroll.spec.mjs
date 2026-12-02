import {readFile} from 'node:fs/promises';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,probe} from '../helpers/artifact-frame.mjs';

/* #1473 The artifact read-only view is a reading page, like the standalone viewer: the wheel
   scrolls the page over section text, the sticky bar and a diagram, and every section can be
   reached. The editor's fixed-canvas body layout (body.workspace-canvas, overflow hidden) and its
   selection and drag cursors do not apply while reading; after Edit the editor keeps both.
   The fixture has five sections with long text, bullets and a diagram each (the first with a
   group), much taller than the window. Desktop only. */
const {openArtifact}=artifactHost(test);
const LONG=new URL('../fixtures/artifact-flowspec-long.json',import.meta.url);

async function openLong(page,server,audit){
  await page.setViewportSize({width:1400,height:800});
  const body=await readFile(LONG,'utf8');
  await page.context().route(server.origin+'/artifact/flowspec.json',route=>route.fulfill({status:200,contentType:'application/json',body}));
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{}});
  const reader=editor.locator('#artifact-reader');
  await expect(reader).toHaveAttribute('data-access','edit');
  await expect(reader.locator('#artifact-reader-view .node[data-dv-node=in0]')).toContainText('Inbox 1');
  await expect(reader.locator('#artifact-reader-view .sec-h')).toHaveCount(5);
  return {editor,frame,reader};
}
const scrollTop=frame=>frame.evaluate(()=>document.scrollingElement.scrollTop);
/* A visible point of the first element matching selector that is not under the sticky bar and
   that the element itself (or a descendant) receives. The artifact frame fills the page at 0,0,
   so frame coordinates are page coordinates. */
async function pointOn(frame,selector,{belowBar=true}={}){
  const point=await frame.evaluate(([selector,belowBar])=>{
    const top=belowBar?document.querySelector('.artifact-reader-top').getBoundingClientRect().bottom+4:0;
    for(const node of document.querySelectorAll(selector)){
      const r=node.getBoundingClientRect();
      for(let y=Math.max(r.top+4,top);y<Math.min(r.bottom-4,innerHeight-4);y+=12)
        for(const x of [r.left+r.width/2,r.left+12,r.right-12]){
          const hit=document.elementFromPoint(x,y);
          if(hit && (hit===node || node.contains(hit)))return {x,y};
        }
    }
    return null;
  },[selector,belowBar]);
  expect(point,'a visible point on '+selector).not.toBeNull();
  return point;
}
async function wheelScrolls(page,frame,point,label){
  const before=await scrollTop(frame);
  await page.mouse.move(point.x,point.y);
  await page.mouse.wheel(0,240);
  await expect.poll(()=>scrollTop(frame),{message:'the wheel over '+label+' scrolls the page'}).toBeGreaterThan(before);
}
const cursor=(frame,selector)=>frame.evaluate(selector=>{
  const node=document.querySelector(selector);
  return node?getComputedStyle(node).cursor:'missing: '+selector;
},selector);

test('the wheel scrolls the read-only page over text, the bar and a diagram, to the last section',async({page,server,audit})=>{
  const {editor,frame}=await openLong(page,server,audit);
  // A reading page, not the editor's fixed canvas. Soft, so one run reports all three.
  expect.soft(await frame.evaluate(()=>getComputedStyle(document.body).overflowY),'body overflow while reading').not.toBe('hidden');
  expect.soft(await frame.evaluate(()=>getComputedStyle(document.documentElement).overflowY),'root overflow while reading').not.toBe('hidden');
  expect.soft(await frame.evaluate(()=>document.scrollingElement.scrollHeight-innerHeight),'scrollable height of five long sections').toBeGreaterThan(1600);
  expect(await scrollTop(frame)).toBe(0);
  await wheelScrolls(page,frame,await pointOn(frame,'#artifact-reader-view .sec-text'),'section text');
  await wheelScrolls(page,frame,await pointOn(frame,'.artifact-reader-bar',{belowBar:false}),'the bar');
  await wheelScrolls(page,frame,await pointOn(frame,'#artifact-reader-view .board'),'a diagram');
  // Every section is reachable: wheel until the last heading is in view below the bar.
  const last=editor.locator('#artifact-reader-view .sec-h').last();
  await expect(last).toContainText('Fifth section: archive');
  const inView=()=>frame.evaluate(()=>{
    const heading=[...document.querySelectorAll('#artifact-reader-view .sec-h')].at(-1).getBoundingClientRect();
    const bar=document.querySelector('.artifact-reader-top').getBoundingClientRect().bottom;
    return heading.top>=bar && heading.bottom<=innerHeight;
  });
  const bar=await pointOn(frame,'.artifact-reader-bar',{belowBar:false});
  await page.mouse.move(bar.x,bar.y);
  for(let turn=0;turn<60 && !await inView();turn++){await page.mouse.wheel(0,240);await page.waitForTimeout(40);}
  await expect.poll(inView,{message:'the last section heading can be scrolled into view'}).toBe(true);
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('editor selection and drag cursors stay off in the read-only view and return after Edit',async({page,server,audit})=>{
  const {editor,frame}=await openLong(page,server,audit);
  const reading={
    'section text':'#artifact-reader-view .sec-text[data-dv-para]',
    'a bullet':'#artifact-reader-view .sec-bullets li[data-dv-bullet]',
    'a group':'#artifact-reader-view g.grp',
    'a group box':'#artifact-reader-view g.grp .grpbox',
  };
  for(const [label,selector] of Object.entries(reading)){
    const value=await cursor(frame,selector);
    expect(value,label+' is not an editor selection target while reading').not.toMatch(/^missing/);
    expect(value,label+' has no pointer cursor while reading').not.toBe('pointer');
    expect(value,label+' has no drag cursor while reading').not.toBe('grab');
  }
  // Edit opens the editor with its fixed canvas and its selection cursors.
  await editArtifact(editor);
  await expect(editor.locator('#docview .sec-text[data-dv-para]').first()).toBeVisible();
  expect(await frame.evaluate(()=>document.body.classList.contains('workspace-canvas'))).toBe(true);
  expect(await frame.evaluate(()=>getComputedStyle(document.body).overflowY)).toBe('hidden');
  for(const selector of ['#docview .sec-text[data-dv-para]','#docview .sec-bullets li[data-dv-bullet]','#docview g.grp'])
    expect(await cursor(frame,selector),selector+' in the editor').toBe('pointer');
  expect(await cursor(frame,'#docview g.grp .grpbox'),'a group box in the editor').toBe('grab');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});
