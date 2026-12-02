import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {artifactHost,editArtifact,probe} from '../helpers/artifact-frame.mjs';
import {repo} from '../helpers/prepare.mjs';

/* #1473 The artifact read-only view is a reading page, like the standalone viewer: the wheel
   scrolls the page over section text, the sticky bar and a diagram, so all of the current page
   can be reached. The reader shows one section per page (Contents · 5 pages), as the viewer does. The editor's fixed-canvas body layout (body.workspace-canvas, overflow hidden) and its
   selection and drag cursors do not apply while reading; after Edit the editor keeps both.
   The fixture has five sections with long text, bullets and a diagram each (the first with a
   group); each page is taller than the 800 px window. Desktop only. */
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
const setScroll=(frame,where)=>frame.evaluate(where=>{const root=document.scrollingElement;root.scrollTop=where==='end'?root.scrollHeight:0;},where);
// The wheel at point moves the page down (dy > 0) or up (dy < 0).
async function wheelScrolls(page,frame,point,label,dy=240){
  const before=await scrollTop(frame);
  await page.mouse.move(point.x,point.y);
  await page.mouse.wheel(0,dy);
  const poll=expect.poll(()=>scrollTop(frame),{message:'the wheel over '+label+' scrolls the page'});
  if(dy>0)await poll.toBeGreaterThan(before);else await poll.toBeLessThan(before);
}
// The current page's last block (its diagram, or its last bullet) lies fully below the sticky bar.
const pageEndInView=frame=>frame.evaluate(()=>{
  const shown=[...document.querySelectorAll('#artifact-reader-view .board, #artifact-reader-view .sec-bullets li')].filter(node=>node.getClientRects().length);
  const last=shown.map(node=>node.getBoundingClientRect()).sort((a,b)=>b.bottom-a.bottom)[0];
  const bar=document.querySelector('.artifact-reader-top').getBoundingClientRect().bottom;
  return !!last && last.top>=bar && last.bottom<=innerHeight;
});
const cursor=(frame,selector)=>frame.evaluate(selector=>{
  const node=document.querySelector(selector);
  return node?getComputedStyle(node).cursor:'missing: '+selector;
},selector);

test('the wheel scrolls the read-only page over text, the bar and a diagram, to the end of each page',async({page,server,audit})=>{
  const {editor,frame}=await openLong(page,server,audit);
  const label=editor.locator('#artifact-reader-view .reader-page-label');
  await expect(label).toHaveText('Page 1 of 5');
  // A reading page, not the editor's fixed canvas, and page 1 is taller than the window.
  expect.soft(await frame.evaluate(()=>getComputedStyle(document.body).overflowY),'body overflow while reading').not.toBe('hidden');
  expect.soft(await frame.evaluate(()=>getComputedStyle(document.documentElement).overflowY),'root overflow while reading').not.toBe('hidden');
  expect(await frame.evaluate(()=>document.scrollingElement.scrollHeight-innerHeight),'page 1 needs scrolling').toBeGreaterThan(100);
  expect(await scrollTop(frame)).toBe(0);
  expect(await pageEndInView(frame),'page 1 ends below the window').toBe(false);
  await wheelScrolls(page,frame,await pointOn(frame,'#artifact-reader-view .sec-text'),'section text');
  await setScroll(frame,'top');
  await wheelScrolls(page,frame,await pointOn(frame,'.artifact-reader-bar',{belowBar:false}),'the bar');
  // The diagram sits at the end of the page: from the end, the wheel over it scrolls back up.
  await setScroll(frame,'end');
  await wheelScrolls(page,frame,await pointOn(frame,'#artifact-reader-view .board'),'a diagram',-240);
  // The wheel alone reaches the end of page 1.
  await setScroll(frame,'top');
  const bar=await pointOn(frame,'.artifact-reader-bar',{belowBar:false});
  await page.mouse.move(bar.x,bar.y);
  for(let turn=0;turn<20 && !await pageEndInView(frame);turn++){await page.mouse.wheel(0,240);await page.waitForTimeout(40);}
  await expect.poll(()=>pageEndInView(frame),{message:'the end of page 1 can be scrolled into view'}).toBe(true);
  // Page 2 scrolls the same way.
  await editor.locator('#artifact-reader-view').getByRole('button',{name:'Next page',exact:true}).click();
  await expect(label).toHaveText('Page 2 of 5');
  await setScroll(frame,'top');
  await wheelScrolls(page,frame,await pointOn(frame,'#artifact-reader-view .sec-text'),'section text on page 2');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});

test('editor selection and drag cursors stay off in the read-only view and return after Edit',async({page,server,audit})=>{
  const {editor,frame}=await openLong(page,server,audit);
  // Outside the diagram: neither the editor's selection pointer nor a drag cursor.
  const reading={
    'section text':'#artifact-reader-view .sec-text[data-dv-para]',
    'a bullet':'#artifact-reader-view .sec-bullets li[data-dv-bullet]',
    // The step caption under the diagram: only the Workbench makes it selectable.
    'the step caption':'#artifact-reader-view .stepline',
  };
  for(const [label,selector] of Object.entries(reading)){
    const value=await cursor(frame,selector);
    expect(value,label+' is not an editor selection target while reading').not.toMatch(/^missing/);
    expect(value,label+' has no pointer cursor while reading').not.toBe('pointer');
    expect(value,label+' has no drag cursor while reading').not.toBe('grab');
  }
  /* Every cursor matches the published viewer (template/flowview.html with the same diagram).
     The viewer gives the board area .boardcanvas the grab cursor, which groups, nodes and labels
     inherit (src/style.core.css; dragging the board's empty area pans it). To tell that inherited
     value apart from an editor rule that sets grab or pointer on the element itself, both pages
     get a test-only crosshair on .boardcanvas: an element with no cursor of its own then shows
     crosshair in both, and an editor rule shows only in the read-only view. */
  const viewerPage=await page.context().newPage();
  await viewerPage.setViewportSize({width:1400,height:800});
  const input=path.join(server.root,'artifact-reader-long.json'),output=path.join(server.root,'artifact-reader-long.html');
  await writeFile(input,await readFile(LONG,'utf8'));
  execFileSync('python3',[path.join(repo,'tools/inject.py'),input,path.join(repo,'template/flowview.html'),output]);
  await viewerPage.goto(server.origin+'/artifact-reader-long.html');
  await expect(viewerPage.locator('#docview .node[data-dv-node=in0]')).toContainText('Inbox 1');
  const compared=['.sec-text[data-dv-para]','.sec-bullets li[data-dv-bullet]','.stepline','g.grp','g.grp .grpbox','g.grp .grptitle','g.node','g.edge','text.lbl'];
  const cursors=(target,scope)=>target.evaluate(([scope,compared])=>{
    const style=document.createElement('style');style.textContent='.boardcanvas{cursor:crosshair!important}';document.head.append(style);
    const out={};
    for(const selector of compared){const node=document.querySelector(scope+' '+selector);out[selector]=node?getComputedStyle(node).cursor:'missing';}
    style.remove();
    return out;
  },[scope,compared]);
  const viewer=await cursors(viewerPage,'#docview'),read=await cursors(frame,'#artifact-reader-view');
  for(const selector of ['.sec-text[data-dv-para]','.sec-bullets li[data-dv-bullet]','.stepline','g.grp','g.grp .grpbox'])
    expect(viewer[selector],selector+' is drawn by the published viewer').not.toBe('missing');
  expect(read,'the read-only view shows the published viewer\'s cursors').toEqual(viewer);
  await viewerPage.close();
  // Edit opens the editor with its fixed canvas and its selection cursors.
  await editArtifact(editor);
  await expect(editor.locator('#docview .sec-text[data-dv-para]').first()).toBeVisible();
  expect(await frame.evaluate(()=>document.body.classList.contains('workspace-canvas'))).toBe(true);
  expect(await frame.evaluate(()=>getComputedStyle(document.body).overflowY)).toBe('hidden');
  for(const selector of ['#docview .sec-text[data-dv-para]','#docview .sec-bullets li[data-dv-bullet]','#docview g.grp','#docview .stepline'])
    expect(await cursor(frame,selector),selector+' in the editor').toBe('pointer');
  expect(await cursor(frame,'#docview g.grp .grpbox'),'a group box in the editor').toBe('grab');
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});
