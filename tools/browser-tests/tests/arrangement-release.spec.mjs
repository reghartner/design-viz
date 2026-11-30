import {test,expect,pastePage,prepareEditorSurface,arrangeChapter} from '../helpers/test.mjs';
function fixture(explore=false){
 const sectionLayout={columns:24,default:[{x:0,y:0,w:8,h:8},{panel:'queue',x:8,y:0,w:8,h:8}]};
 const diagram={nodes:{a:{title:'Request'}},rows:[['a']],panels:[{id:'queue',type:'queue',title:'Queue'}]};
 const view={id:'main',name:explore?'Explore':'Standard',presentation:explore?'explore':'standard'};
 if(explore){
  view.layout='release-explore';
  diagram.layouts=[{id:'release-explore',name:'Release Explore',presentation:'explore',sectionLayout,
   exploreLayout:{panels:[{panel:'queue',x:.15,y:.15,w:.3,h:.4,stacked:false}]}}];
 }else diagram.sectionLayout=sectionLayout;
 return {page:{title:'Release coordinates',sections:[{id:'story',heading:'Story',defaultView:'main',views:[view],diagram}]}};
}
// Keep a real pointerdown/capture and pointerup, deliberately withholding the
// intermediate move delivery. This exercises coalesced/missing final samples
// without replacing production DOM handlers or synthesizing pointer capture.
async function pressHandle(page,handle){
 await handle.scrollIntoViewIfNeeded();const b=await handle.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
 // Standard's view capture handler stops propagation before the target.
 // Observe at window capture, and remove the recorder even if mouse.down fails.
 await page.evaluate(()=>{
  delete window.arrangementPointer;
  window.recordArrangementPointer=ev=>{window.arrangementPointer=ev.pointerId;};
  window.addEventListener('pointerdown',window.recordArrangementPointer,{capture:true,once:true});
 });
 try{await page.mouse.move(x,y);await page.mouse.down();}
 finally{await page.evaluate(()=>{window.removeEventListener('pointerdown',window.recordArrangementPointer,true);delete window.recordArrangementPointer;});}
 const pointer=await page.evaluate(()=>window.arrangementPointer);expect(Number.isInteger(pointer)&&pointer>0).toBe(true);
 // The locator resolves again after focus, which may replace the original tile.
 await expect.poll(()=>handle.evaluate((el,id)=>el.hasPointerCapture(id),pointer)).toBe(true);
 return {x,y};
}
async function releaseOnly(page,handle,dx,dy,cancel=false){
 const {x,y}=await pressHandle(page,handle);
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

for(const explore of [false,true])test(`desktop ${explore?'Explore':'Standard'} uses the final sample after an earlier move and ignores foreign cancellation`,async({page,server})=>{
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(fixture(explore)));await prepareEditorSurface(page);await arrangeChapter(page);
 const source=page.locator('#src'),initial=await source.inputValue(),tile=page.locator(explore?'[data-explore-panel="queue"]':'[data-layout-key="panel:queue"]'),handle=tile.locator(explore?'.explore-window-grip':'.section-tile-move'),before=await tile.boundingBox();
 const {x,y}=await pressHandle(page,handle);await page.mouse.move(x+20,y+15);
 await handle.evaluate(el=>{for(const type of ['pointercancel','lostpointercapture'])el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:window.arrangementPointer+1000}));});
 await page.evaluate(()=>{window.blockArrangementMove=ev=>ev.stopImmediatePropagation();window.addEventListener('pointermove',window.blockArrangementMove,true);});
 try{await page.mouse.move(x+130,y+80);await page.mouse.up();}
 finally{await page.evaluate(()=>window.removeEventListener('pointermove',window.blockArrangementMove,true));}
 await expect.poll(()=>source.inputValue()).not.toBe(initial);const after=await tile.boundingBox();expect(after.x-before.x).toBeGreaterThan(85);expect(after.y-before.y).toBeGreaterThan(40);
 await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
});

for(const explore of [false,true])test(`desktop ${explore?'Explore':'Standard'} cancels lost capture and source replacement without committing stale geometry`,async({page,server})=>{
 await page.goto(server.origin+'/workbench.html');await pastePage(page,JSON.stringify(fixture(explore)));await prepareEditorSurface(page);await arrangeChapter(page);
 const source=page.locator('#src'),initial=await source.inputValue(),tile=page.locator(explore?'[data-explore-panel="queue"]':'[data-layout-key="panel:queue"]'),handle=tile.locator(explore?'.explore-window-grip':'.section-tile-move');
 let start=await pressHandle(page,handle);await page.mouse.move(start.x+70,start.y+40);
 // Releasing actual capture makes the browser deliver lostpointercapture.
 await handle.evaluate(el=>el.releasePointerCapture(window.arrangementPointer));await page.mouse.move(start.x+90,start.y+60);await page.mouse.up();
 await expect(source).toHaveValue(initial);
 // The same handle remains usable after the cancelled gesture.
 await releaseOnly(page,handle,90,60);await expect.poll(()=>source.inputValue()).not.toBe(initial);await page.locator('#undo-builder').click();await expect(source).toHaveValue(initial);
 start=await pressHandle(page,handle);await page.mouse.move(start.x+70,start.y+40);
 const changed=JSON.parse(initial);changed.page.title='Source changed during resize';const changedText=JSON.stringify(changed,null,2);
 await source.evaluate((el,text)=>{el.value=text;el.dispatchEvent(new Event('input',{bubbles:true}));},changedText);
 await page.mouse.move(start.x+130,start.y+80);await page.mouse.up();await expect(source).toHaveValue(changedText);
 expect(JSON.parse(await source.inputValue()).page.sections[0].diagram).toEqual(JSON.parse(initial).page.sections[0].diagram);
});
