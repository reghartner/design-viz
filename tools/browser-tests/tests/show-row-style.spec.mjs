/* #1491: the section's Show row (Diagram, Sequence, Steps) as larger icon buttons, and a tour lesson
   about it (rulings: Chuck, 2026-12-06, in the issue body; mockup "C, icon buttons"). Desktop only
   (1400 x 900). Fixture: the doorbell epic status board (examples/live-status/live-status.spec.json),
   pastel by default; test 1 also opens it in the daylight, aurora and editorial skins.

   Page contract:
   - Each Show button holds a decorative icon (an aria-hidden element): ◇ Diagram, ⇅ Sequence, ☰ Steps.
   - The selected Show button is filled with the skin's accent (the skin's own .mbtn[aria-pressed]
     accent in style.core.css): pastel #5263B9, daylight #4956C9, aurora #38E1FF, editorial #0E5B56.
     An unselected one is not. Its text is larger than a Zoom button's.
   - Its text and icon contrast with the fill (#1491 as edited 2026-12-07): white on a dark accent
     (pastel, daylight, editorial), dark on a light accent (aurora's cyan).
   - The "Show" caption is uppercase IBM Plex Mono 600 12px in the accent colour.
   - The same style on the Explore floating card (.section-show-float) and the Explore Sequence/Steps
     page switch (.explore-alt-switch).
   - Every other small button keeps its look: Paths and Zoom have pastel's .mbtn font, padding and
     background (values on main 7ca18204), and the Paths caption stays as it was.

   Contract matrix:
   | rule                                                                                       | test |
   |--------------------------------------------------------------------------------------------|------|
   | each Show button shows its icon (decorative, aria-hidden)                                  | 1    |
   | the selected button's background is the skin accent, unlike an unselected one; per skin    | 1    |
   |   (pastel, daylight, aurora, editorial)                                                    |      |
   | the selected Show button's text and icon: white on pastel, daylight, editorial; dark on    | 1    |
   |   aurora                                                                                   |      |
   | the selected Show button's font size is larger than a Zoom button's                        | 1    |
   | the Show caption: uppercase, Plex Mono 12px, accent colour                                 | 1    |
   | the same style on the Explore float card and the Explore Sequence/Steps switch             | 1    |
   | accessible names stay exactly Diagram, Sequence, Steps (Standard, float card, page switch) | 2    |
   |   (guard: holds on main)                                                                   |      |
   | Paths and Zoom buttons and the Paths caption look as on main (guard: holds on main)        | 3    |
   | the tour from the TOUR button shows the Show lesson second, ringing the Show group, in     | 4    |
   |   every walkthrough; the lesson leaves the view on Diagram                                 |      |
   | a page without the Show row (no steps) has no Show lesson (guard: holds on main)           | 5    |
   | Explore (Chuck, 2026-12-07): the first view and Fit leave a strip at the top as tall as    | 6    |
   |   the Show card; no diagram node's box overlaps the .section-show-float card, on entering  |      |
   |   Explore, after Fit, and on a page that opens in Explore                                  |      | */
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {test,expect} from '../helpers/test.mjs';
import {repo} from '../helpers/prepare.mjs';

const EXAMPLE=JSON.parse(await readFile(path.join(repo,'examples/live-status/live-status.spec.json'),'utf8'));
function example(skin){const spec=structuredClone(EXAMPLE);if(skin)spec.page.skin=skin;return spec;}
async function open(page,server,spec,name){
 await page.setViewportSize({width:1400,height:900});await page.emulateMedia({reducedMotion:'reduce'});
 const file=path.join(server.root,name+'.json'),out=path.join(server.root,name+'.html');await writeFile(file,JSON.stringify(spec));
 execFileSync('python3',[path.join(repo,'tools/inject.py'),file,path.join(repo,'template/flowview.html'),out]);
 await page.goto(server.origin+'/'+name+'.html');
 const root=page.locator('#docview');
 await expect(root.locator('.boardcanvas svg').first(),'guard: the board is drawn').toBeVisible();
 return root;
}
const showGroup=scope=>scope.getByRole('group',{name:'Show',exact:true}).filter({visible:true}).first();
const show=(scope,name)=>showGroup(scope).getByRole('button',{name,exact:true});
const group=(scope,name)=>scope.getByRole('group',{name,exact:true}).filter({visible:true}).first();
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function enterExplore(root){
 const page=root.page(),tab=page.locator('.reader-view-strip [role="tab"]').filter({hasText:/^Explore$/}).first(),picker=page.locator('select.reader-view-picker').first();
 await expect(tab.or(picker).first(),'the board offers an Explore View').toBeVisible();
 if(await tab.isVisible())await tab.click();else await picker.selectOption({label:'Explore'});
 await expect(root.locator('.explore-stage').first()).toBeVisible();
}
const CHOICES=[['Diagram','◇'],['Sequence','⇅'],['Steps','☰']];
const ACCENT={pastel:'rgb(82, 99, 185)',daylight:'rgb(73, 86, 201)',aurora:'rgb(56, 225, 255)',editorial:'rgb(14, 91, 86)'};
// The selected button's text and icon: white on a dark accent, dark on a light one.
const ON_ACCENT={pastel:'white',daylight:'white',aurora:'dark',editorial:'white'};
// Relative luminance (WCAG) of a computed rgb() colour.
function luminance(color){
 const [r,g,b]=(color.match(/[\d.]+/g) || []).slice(0,3).map(Number).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);});
 return .2126*r+.7152*g+.0722*b;
}
const css=(locator,prop)=>locator.evaluate((el,prop)=>getComputedStyle(el)[prop],prop);
const px=async(locator,prop)=>parseFloat(await css(locator,prop));
const SOFT={timeout:3000};

// The look of one Show group with `selected` pressed, in a skin whose accent is `accent`.
async function expectShowStyle(scope,selected,accent,where,ink='white'){
 const g=showGroup(scope);await expect(g,where+': the Show group is shown').toBeVisible();
 for(const [name,icon] of CHOICES){
  const b=button(g,name),mark=b.locator('[aria-hidden="true"]');
  await expect.soft(mark,where+': '+name+' shows its icon '+icon).toHaveText(icon,SOFT);
  if(await mark.count())expect.soft((await mark.first().boundingBox())?.width || 0,where+': the '+name+' icon has a size').toBeGreaterThan(4);
 }
 const on=button(g,selected),off=button(g,CHOICES.map(c=>c[0]).find(n=>n!==selected));
 await expect(on).toHaveAttribute('aria-pressed','true');
 await expect.soft(on,where+': the selected '+selected+' button is filled with the accent').toHaveCSS('background-color',accent,SOFT);
 expect.soft(await css(off,'backgroundColor'),where+': an unselected button is not filled with the accent').not.toBe(accent);
 const text=await css(on,'color'),mark=on.locator('[aria-hidden="true"]').first(),markColor=await mark.count()?await css(mark,'color'):null;
 if(ink==='white'){
  expect.soft(text,where+': the selected text is white on the accent').toBe('rgb(255, 255, 255)');
  expect.soft(markColor,where+': the selected icon is white on the accent').toBe('rgb(255, 255, 255)');
 }else{
  expect.soft(luminance(text),where+': the selected text ('+text+') is dark on the light accent').toBeLessThan(.1);
  expect.soft(markColor && luminance(markColor),where+': the selected icon ('+markColor+') is dark on the light accent').toBeLessThan(.1);
 }
 const caption=g.locator('.section-show-caption');
 await expect.soft(caption,where+': the Show caption is uppercase').toHaveCSS('text-transform','uppercase',SOFT);
 await expect.soft(caption,where+': the Show caption is 12px').toHaveCSS('font-size','12px',SOFT);
 await expect.soft(caption,where+': the Show caption is in the accent colour').toHaveCSS('color',accent,SOFT);
 return on;
}

test('1 Show buttons: icons, the selected one filled with the skin accent, larger than Zoom; the float card and the Explore page switch too',async({page,server},info)=>{
 for(const skin of ['pastel','daylight','aurora','editorial']){
  const root=await open(page,server,example(skin),'show-style-1-'+skin);
  await expectShowStyle(root,'Diagram',ACCENT[skin],skin+' Standard, Diagram',ON_ACCENT[skin]);
  await show(root,'Sequence').click();await expect(root.locator('.section-alt .sequence-view')).toBeVisible();
  const on=await expectShowStyle(root,'Sequence',ACCENT[skin],skin+' Standard, Sequence',ON_ACCENT[skin]);
  const fit=button(group(root,'Zoom'),'Fit');await expect(fit).toBeVisible();
  const showSize=await px(on,'fontSize'),zoomSize=await px(fit,'fontSize');
  expect.soft(showSize,skin+': a Show button ('+showSize+'px) is larger than a Zoom button ('+zoomSize+'px)').toBeGreaterThan(zoomSize);
  await info.attach(skin+'-standard-sequence',{body:await page.screenshot(),contentType:'image/png'});
  await show(root,'Diagram').click();await expect(show(root,'Diagram')).toHaveAttribute('aria-pressed','true');
 }
 // Explore (pastel): the floating card on the stage, then the switch on the Sequence page.
 const root=await open(page,server,example(),'show-style-1-explore');
 await enterExplore(root);
 const float=root.locator('.section-show-float');await expect(float).toBeVisible();
 await expectShowStyle(float,'Diagram',ACCENT.pastel,'Explore float card');
 await info.attach('explore-float',{body:await page.screenshot(),contentType:'image/png'});
 await show(float,'Sequence').click();
 const pageSwitch=root.locator('.explore-alt .explore-alt-switch');await expect(pageSwitch).toBeVisible();
 await expectShowStyle(pageSwitch,'Sequence',ACCENT.pastel,'Explore Sequence page switch');
 await info.attach('explore-sequence',{body:await page.screenshot(),contentType:'image/png'});
});

test('2 Show buttons keep the accessible names Diagram, Sequence and Steps',async({page,server})=>{
 const root=await open(page,server,example(),'show-style-2');
 const names=async(scope,where)=>{
  const buttons=showGroup(scope).getByRole('button');await expect(buttons,where).toHaveCount(3);
  for(const [i,[name]] of CHOICES.entries())await expect(buttons.nth(i),where+': '+name).toHaveAccessibleName(name);
 };
 await names(root,'Standard');
 await enterExplore(root);const float=root.locator('.section-show-float');await names(float,'Explore float card');
 await show(float,'Steps').click();await names(root.locator('.explore-alt .explore-alt-switch'),'Explore Steps page switch');
});

test('3 Paths and Zoom buttons and the Paths caption look as they did',async({page,server})=>{
 const root=await open(page,server,example(),'show-style-3');
 await show(root,'Sequence').click();await expect(root.locator('.section-alt .sequence-view')).toBeVisible();
 const paths=group(root,'Paths'),zoom=group(root,'Zoom');
 // Pastel .mbtn on main: 600 11px IBM Plex Mono, 5px 10px, a 999px pill; white, or #EEF0FF when pressed.
 for(const [b,pressed] of [[button(paths,'All paths'),true],[button(paths,'Offline retry'),false],[button(zoom,'Fit'),true],[button(zoom,'100%'),false]]){
  const what=(await b.textContent())+(pressed?' (pressed)':'');
  // Pressed ones carry aria-pressed="true"; on main Zoom's 100% has no aria-pressed at all.
  if(pressed)await expect(b).toHaveAttribute('aria-pressed','true');else expect(await b.getAttribute('aria-pressed')).not.toBe('true');
  expect.soft(await css(b,'fontFamily'),what+' font').toMatch(/^"?IBM Plex Mono/);
  expect.soft(await css(b,'fontSize'),what+' font size').toBe('11px');
  expect.soft(await css(b,'fontWeight'),what+' font weight').toBe('600');
  expect.soft(await css(b,'padding'),what+' padding').toBe('5px 10px');
  expect.soft(await css(b,'borderRadius'),what+' radius').toBe('999px');
  await expect.soft(b,what+' background').toHaveCSS('background-color',pressed?'rgb(238, 240, 255)':'rgb(255, 255, 255)',SOFT);
  expect.soft(await b.locator('[aria-hidden="true"]').count(),what+' has no Show icon').toBe(0);
 }
 const caption=paths.locator('.section-show-caption');
 await expect.soft(caption,'the Paths caption stays 11px').toHaveCSS('font-size','11px',SOFT);
 await expect.soft(caption,'the Paths caption is not uppercased').toHaveCSS('text-transform','none',SOFT);
});

const heading=page=>page.locator('.dv-tour-ui .dv-tour-heading');
const SHOW_LESSON='Diagram, Sequence or Steps';
const SHOW_BODY='Show picks how this section is drawn. Diagram draws the system and its calls. Sequence draws each path as a sequence diagram, with Zoom and Show detail text. Steps lists every step as text.';
const box=locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return {l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height};});

test('4 The tour from the TOUR button shows the Show lesson second, ringing the Show group, in every walkthrough',async({page,server},info)=>{
 const root=await open(page,server,example(),'show-style-4');
 const launcher=page.locator('.explore-tour-button').filter({visible:true}).first();await expect(launcher).toBeVisible();
 await launcher.click();
 const chooser=page.getByRole('button',{name:/Show me both/});
 await expect(heading(page).or(chooser).first()).toBeVisible();
 if(await chooser.isVisible())await chooser.click();
 await expect(heading(page),'guard: the first lesson is Choose a View').toHaveText('Choose a View');
 await expect(page.locator('.dv-tour-count')).toHaveText(/^1 \/ \d+$/);
 await page.locator('.dv-tour-next').click();
 await expect(heading(page),'the second lesson is about the Show row').toHaveText(SHOW_LESSON);
 await expect(page.locator('.dv-tour-count')).toHaveText(/^2 \/ \d+$/);
 await expect(page.locator('.dv-tour-ui .dv-tour-body').first()).toHaveText(SHOW_BODY);
 const g=showGroup(root);await expect(g).toBeVisible();
 const ring=page.locator('.dv-tour-ring').first();await expect(ring).toBeVisible();
 await expect.poll(async()=>{const a=await box(ring),t=await box(g);
  return a.l<=t.l+2 && a.t<=t.t+2 && a.r>=t.r-2 && a.b>=t.b-2 && a.w<=t.w+48 && a.h<=t.h+48;},{message:'the primary ring sits on the Show group'}).toBe(true);
 await expect(show(root,'Diagram'),'the lesson leaves the view on Diagram').toHaveAttribute('aria-pressed','true');
 await info.attach('tour-show-lesson',{body:await page.screenshot(),contentType:'image/png'});
 await page.locator('.dv-tour-exit').click();await expect(page.locator('.dv-tour')).toBeHidden();
 // Each walkthrough from the chooser: the Show lesson right after Choose a View.
 for(const choice of [/The user experience/,/The engineering/,/Show me both/]){
  await page.evaluate(()=>window.dvStartTour());await page.getByRole('button',{name:choice}).click();
  await expect(heading(page)).toHaveText('Choose a View');await page.locator('.dv-tour-next').click();
  await expect(heading(page),String(choice)+': the Show lesson is second').toHaveText(SHOW_LESSON);
  await expect(page.locator('.dv-tour-count')).toHaveText(/^2 \/ \d+$/);
  await page.locator('.dv-tour-exit').click();await expect(page.locator('.dv-tour')).toBeHidden();
 }
});

test('5 A page without the Show row has no Show lesson',async({page,server})=>{
 // Two Views of a diagram without steps: Choose a View is offered, no Show row is drawn.
 const diagram={view:'ambient-only',nodes:{a:{title:'Client'},b:{title:'Service'}},rows:[['a','b']],edges:[{from:'a',to:'b'}],
  layouts:[{id:'overview',name:'Overview',presentation:'standard',sectionLayout:{default:[{x:0,y:0,w:12,h:18}]}},
   {id:'roomy',name:'Roomy',presentation:'explore',sectionLayout:{default:[{x:0,y:0,w:12,h:18}]}}]};
 const spec={page:{title:'No steps',skin:'pastel',sections:[{id:'plain',heading:'Plain flow',diagram}]}};
 const root=await open(page,server,spec,'show-style-5');
 await expect(root.locator('.section-show-group'),'guard: no Show row on this page').toHaveCount(0);
 await page.evaluate(()=>window.dvStartTour());await page.getByRole('button',{name:/Show me both/}).click();
 const titles=[];
 for(let i=0;i<20;i++){
  await expect(page.locator('.dv-tour-ui')).toBeVisible();titles.push(await heading(page).textContent());
  const next=page.locator('.dv-tour-next'),done=await next.textContent()==='Done';await next.click();
  if(done)break;await expect(heading(page)).not.toHaveText(titles.at(-1));
 }
 expect(titles,'guard: the built-in tour ran its lessons').toContain('Choose a View');
 expect(titles).not.toContain(SHOW_LESSON);
});

// Diagram nodes (on screen) whose box overlaps the Show card's box.
async function nodesUnderCard(root){
 return root.locator('.section-show-float').evaluate((card,scope)=>{
  const c=card.getBoundingClientRect();
  return [...scope.querySelectorAll('.explore-stage g.node[data-dv-node]')].filter(n=>{
   const r=n.getBoundingClientRect();return r.width>0 && r.height>0 && r.left<c.right && r.right>c.left && r.top<c.bottom && r.bottom>c.top;
  }).map(n=>n.getAttribute('data-dv-node'));
 },await root.elementHandle());
}
test('6 Explore: the first view and Fit keep every diagram node below the Show card',async({page,server},info)=>{
 const root=await open(page,server,example(),'show-style-6');
 await enterExplore(root);
 const float=root.locator('.section-show-float');await expect(float).toBeVisible();
 await expect(root.locator('.explore-stage g.node[data-dv-node]').first(),'guard: the diagram is drawn on the stage').toBeVisible();
 await expect.poll(()=>nodesUnderCard(root),{message:'entering Explore: no node under the Show card'}).toEqual([]);
 await info.attach('explore-first-view',{body:await page.screenshot(),contentType:'image/png'});
 // Move the camera so the graph sits under the card, then Fit.
 await root.locator('.explore-stage .board').first().evaluate(board=>{board.scrollTop+=40;board.scrollLeft+=40;});
 const fit=page.getByRole('button',{name:'Fit',exact:true}).filter({visible:true}).first();await expect(fit).toBeVisible();
 await fit.click();
 await expect.poll(()=>nodesUnderCard(root),{message:'after Fit: no node under the Show card'}).toEqual([]);
 await info.attach('explore-after-fit',{body:await page.screenshot(),contentType:'image/png'});
 // A page that opens in Explore.
 const spec=example(),d=spec.page.sections[0].diagram;d.defaultLayout='explore';
 const opened=await open(page,server,spec,'show-style-6-open');
 await expect(opened.locator('.section-show-float')).toBeVisible();
 await expect(opened.locator('.explore-stage g.node[data-dv-node]').first()).toBeVisible();
 await expect.poll(()=>nodesUnderCard(opened),{message:'opening in Explore: no node under the Show card'}).toEqual([]);
 await info.attach('explore-opened',{body:await page.screenshot(),contentType:'image/png'});
});
