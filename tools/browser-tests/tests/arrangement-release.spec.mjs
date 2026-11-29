import {test,expect,pastePage,prepareEditorSurface,arrangeChapter} from '../helpers/test.mjs';
function fixture(explore=false){return {page:{title:'Release coordinates',views:[{id:'main',name:explore?'Explore':'Standard',presentation:explore?'explore':'standard',sections:['story']}],sections:[{id:'story',heading:'Story',diagram:{nodes:{a:{title:'Request'}},rows:[['a']],panels:[{id:'queue',type:'queue',title:'Queue'}],sectionLayout:{columns:24,default:[{x:0,y:0,w:8,h:8},{panel:'queue',x:8,y:0,w:8,h:8}]},...(explore?{exploreLayout:{panels:[{panel:'queue',x:.15,y:.15,w:.3,h:.4,stacked:false}]}}:{})}}]}};}
// Keep a real pointerdown/capture and pointerup, deliberately withholding the
// intermediate move delivery. This exercises coalesced/missing final samples
// without replacing production DOM handlers or synthesizing pointer capture.
async function releaseOnly(page,handle,dx,dy,cancel=false){
 await handle.scrollIntoViewIfNeeded();const b=await handle.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await page.evaluate(()=>{window.blockArrangementMove=ev=>ev.stopImmediatePropagation();window.addEventListener('pointermove',window.blockArrangementMove,true);});
 try{await page.mouse.move(x+dx,y+dy);if(cancel)await page.keyboard.press('Escape');await page.mouse.up();}
 finally{await page.evaluate(()=>window.removeEventListener('pointermove',window.blockArrangementMove,true));}
}
test('desktop Standard accepts first large move and resize at release with one Undo each',async({page,server})=>{
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(fixture()));await prepareEditorSurface(page);await arrangeChapter(page);
 const source=page.locator('#src'),initial=await source.inputValue(),tile=page.locator('[data-layout-key="panel:queue"]'),grid=page.locator('.section-layout-grid');
 const dimensions=await grid.evaluate(el=>{const scale=el.getBoundingClientRect().width/el.offsetWidth;return {cell:(el.clientWidth+8)*scale/24,row:40*scale};});
 const panel=async()=>JSON.parse(await source.inputValue()).page.sections[0].diagram.sectionLayout.default.find(x=>x.panel==='queue');
 await releaseOnly(page,tile.locator('.section-tile-move'),7*dimensions.cell,5*dimensions.row);
 await expect.poll(panel).toEqual({panel:'queue',x:15,y:5,w:8,h:8});const moved=await source.inputValue();
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);await page.locator('#redo-builder').click();await expect(source).toHaveValue(moved);await page.locator('#undo-builder').click();
 await releaseOnly(page,tile.locator('.section-tile-resize'),7*dimensions.cell,5*dimensions.row);
 await expect.poll(panel).toEqual({panel:'queue',x:8,y:0,w:15,h:13});await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
 await releaseOnly(page,tile.locator('.section-tile-move'),7*dimensions.cell,5*dimensions.row,true);await expect(source).toHaveValue(initial);
 await releaseOnly(page,tile.locator('.section-tile-move'),7*dimensions.cell,5*dimensions.row);await expect.poll(panel).toEqual({panel:'queue',x:15,y:5,w:8,h:8});
});
test('desktop Explore move and resize sample release coordinates and preserve Undo',async({page,server})=>{
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(fixture(true)));await prepareEditorSurface(page);await arrangeChapter(page);
 const source=page.locator('#src'),initial=await source.inputValue(),panel=page.locator('[data-explore-panel="queue"]');await expect(panel).toBeVisible();
 const before=await panel.boundingBox();await releaseOnly(page,panel.locator('.explore-window-grip'),90,50);
 await expect.poll(()=>source.inputValue()).not.toBe(initial);expect((await panel.boundingBox()).x).toBeGreaterThan(before.x+50);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);const size=await panel.boundingBox();
 await releaseOnly(page,panel.locator('.explore-window-resize'),90,50);await expect.poll(()=>source.inputValue()).not.toBe(initial);expect((await panel.boundingBox()).width).toBeGreaterThan(size.width+50);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
});
