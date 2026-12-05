import {test,expect} from '../helpers/test.mjs';
import {artifactHost,probe} from '../helpers/artifact-frame.mjs';
import {checkout} from '../fixtures/sequence-view.mjs';

/* #1482 The claude.ai artifact read-only view fills the window width under every skin, as
   the standalone viewer does. The pastel skin (the default; rose, lavender and lilac carry it
   too) caps .docview at 1280px, and editorial, terminal and blueprint at 1320px
   (src/style.core.css). The standalone page removes the cap on #docview; the read-only view
   (#artifact-reader-view) must remove it too, so the page is not a left-aligned column with a
   blank strip on the right.

   The fixture is a one-section page (checkout): a page with several sections gets the reader's
   contents column, whose layout already sets the page width, and hides the cap. Before the
   fix every skin, aurora and daylight included, measured 1336px (the 1280px cap plus padding)
   in a 2000px window: the artifact page's body carries the pastel class under every skin.

   Contract matrix:
   | rule                                                                    | test |
   |-------------------------------------------------------------------------|------|
   | read-only view fills its container, every skin with and without a cap  | 1    |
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
