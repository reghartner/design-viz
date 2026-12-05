import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe} from '../helpers/artifact-frame.mjs';
import {checkout} from '../fixtures/sequence-view.mjs';

/* #1482 The claude.ai artifact read-only view fills the window width under every skin, as
   the standalone viewer does. The pastel skin (the default; rose, lavender and lilac carry it
   too) caps .docview at 1280px, and editorial, terminal and blueprint at 1320px
   (src/style.core.css). The standalone page removes the cap on #docview; the read-only view
   (#artifact-reader-view) and each version compare pane (.compare-pane-scroll>.docview) must
   remove it too, so the page is not a left-aligned column with a blank strip on the right.
   The compare view fills the window (a version list plus two panes), so its panes pass the
   cap only on very wide screens: test 2 uses a 4200px window.

   The fixture is a one-section page (checkout): a page with several sections gets the reader's
   contents column, whose layout already sets the page width, and hides the cap. Before the
   fix every skin, aurora and daylight included, measured 1336px (the 1280px cap plus padding)
   in a 2000px window: the artifact page's body carries the pastel class under every skin.

   Contract matrix:
   | rule                                                                    | test |
   |-------------------------------------------------------------------------|------|
   | read-only view fills its container, every skin with and without a cap  | 1    |
   | each compare pane's page fills its pane (pastel, 4200px window)        | 2    |
   Desktop only. */
const {openArtifact}=artifactHost(test);

/* The element's border-box width and left edge, and its parent's content-box width and left
   edge (inside the parent's padding and border). */
const fill=locator=>locator.evaluate(el=>{
  const parent=el.parentElement,cs=getComputedStyle(parent),r=el.getBoundingClientRect(),p=parent.getBoundingClientRect();
  const padL=parseFloat(cs.paddingLeft)||0,padR=parseFloat(cs.paddingRight)||0,borderL=parseFloat(cs.borderLeftWidth)||0;
  return {width:Math.round(r.width),left:Math.round(r.left),room:Math.round(parent.clientWidth-padL-padR),roomLeft:Math.round(p.left+borderL+padL)};
});

for(const skin of ['pastel','rose','lavender','lilac','editorial','terminal','blueprint','aurora','daylight'])
  test('1 the read-only view fills the window width under the '+skin+' skin',async({page,server,audit})=>{
    await page.setViewportSize({width:2000,height:900});
    await page.context().route(server.origin+'/artifact/flowspec.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(checkout(skin))}));
    const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
    const view=editor.locator('#artifact-reader-view');
    await expect(view.locator('#section-checkout .boardcanvas svg').first()).toBeVisible();
    const f=await fill(view);
    expect(f.room,skin+': container is wider than the skin caps').toBeGreaterThan(1400);
    expect(Math.abs(f.width-f.room),skin+': page width '+f.width+' fills its container '+f.room).toBeLessThanOrEqual(1);
    expect(Math.abs(f.left-f.roomLeft),skin+': page starts at its container\'s left edge').toBeLessThanOrEqual(1);
    expect(await probe(frame)).toEqual({calls:[],errors:[]});
  });

const AT=n=>'2026-12-0'+n+'T09:00:00.000Z';
test('2 each version compare pane\'s page fills its pane on a very wide screen',async({page,server,audit})=>{
  await page.setViewportSize({width:4200,height:1100});
  const copies={1:JSON.stringify(checkout('pastel',{confirm:false}),null,2),2:JSON.stringify(checkout('pastel'),null,2)};
  const versions=[{n:1,at:AT(1),by:null,note:'First publish',changes:null,bytes:Buffer.byteLength(copies[1])},
    {n:2,at:AT(2),by:null,note:'Add the confirmation',changes:{added:2,removed:0,modified:1},bytes:Buffer.byteLength(copies[2])}];
  const base=server.origin+'/artifact/',json=body=>({status:200,contentType:'application/json',body});
  await page.context().route(base+'history.json',route=>route.fulfill(json(JSON.stringify({version:1,versions}))));
  await page.context().route(base+'flowspec.json',route=>route.fulfill(json(copies[2])));
  await page.context().route(base+'versions/*.spec.json',route=>{
    const n=Number(/versions\/(\d+)\.spec\.json$/.exec(route.request().url())[1]);
    return copies[n]?route.fulfill(json(copies[n])):route.fulfill({status:404,body:'missing'});
  });
  const {editor,frame}=await openArtifact(page,server,audit,{claude:{canEdit:false}});
  await editor.locator('#artifact-history-open').click();
  const panel=editor.locator('#artifact-history');await expect(panel).toBeVisible();
  await panel.getByLabel('From',{exact:true}).selectOption('1');await panel.getByLabel('To',{exact:true}).selectOption('2');
  await panel.getByRole('button',{name:'Compare',exact:true}).click();
  await panel.locator('#artifact-compare').getByRole('button',{name:'Full diagram',exact:true}).click();
  for(const side of ['before','after']){
    const docview=panel.locator('#artifact-compare .compare-pane[data-side="'+side+'"] .compare-pane-scroll>.docview');
    await expect(docview.locator('.doc-sec').first()).toBeVisible();
    const f=await fill(docview);
    expect(f.room,side+': pane is wider than the skin caps').toBeGreaterThan(1400);
    expect(Math.abs(f.width-f.room),side+': page width '+f.width+' fills its pane '+f.room).toBeLessThanOrEqual(1);
    expect(Math.abs(f.left-f.roomLeft),side+': page starts at its pane\'s left edge').toBeLessThanOrEqual(1);
  }
  expect(await probe(frame)).toEqual({calls:[],errors:[]});
});
