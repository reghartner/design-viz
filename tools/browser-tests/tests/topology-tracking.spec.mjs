import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {projectFiles,useProjectDownloads} from '../helpers/project-export.mjs';
import {test,expect,closeTools,chooseNavigation} from '../helpers/test.mjs';
import {digest} from '../../canon/drift.mjs';
import C from '../../canon/core.cjs';

test.beforeEach(useProjectDownloads);
const diagram=raw=>raw.page.sections[0].diagram;
const source=page=>page.locator('#src').inputValue();
const node=(page,id='canon::api')=>page.locator('#docview g.node[data-dv-node="'+id+'"]');
const pr='https://github.com/acme/api/pull/2';
async function fixture(page,server,configure){
  await page.setViewportSize({width:1440,height:1000});
  const model=(id,d)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram:d}]}});
  const provider=model('provider',{nodes:{api:{title:'API',tickets:['CAN-1']},store:{title:'Store'}},rows:[['api','store']],edges:[{from:'api',to:'store',label:'Persist'}],topologyExports:{core:{nodes:['api','store'],edges:['api->store']}}});
  const consumer=model('consumer',{nodes:{},rows:[[]],topologyImports:[{spec:'provider',export:'core',as:'canon'}],panels:[{id:'status',type:'live-status',title:'Delivery status'}],steps:[{id:'persist',edge:'canon::api->canon::store',text:'Persist'}],autoplay:false});
  consumer.page.tracking={jira:{site:'https://acme.atlassian.net'},dependencies:[{ticket:'API-2',on:'CAN-1'}]};
  if(configure)configure(provider,consumer);
  const catalog={version:3,diagrams:[provider,consumer].map(spec=>({id:spec.page.canon.id,title:spec.page.title,canon:spec.page.canon,counts:{nodes:2,steps:0,panels:0},revision:digest(spec),specUrl:spec.page.canon.id+'.json'}))};
  await page.route('**/diagrams.json',route=>route.fulfill({json:catalog}));
  for(const spec of [provider,consumer])await page.route('**/'+spec.page.canon.id+'.json',route=>route.fulfill({json:spec}));
  await page.goto(server.origin+'/workbench.html');
  await page.locator('#welcome-file').setInputFiles({name:'consumer.spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(consumer,null,2))});
  await expect(node(page)).toBeVisible();await closeTools(page);return {provider,consumer};
}
async function select(page,kind,id='canon::api'){
  await closeTools(page);
  if(kind==='node')await node(page,id).click();else await page.locator('#docview path.edge[data-dv-edge="0"]').dispatchEvent('click');
  await page.locator('#editor-tab-inspect').click();
}
async function history(page,before){
  const after=await source(page);expect(after).not.toBe(before);
  await page.locator('#undo-builder').click();await expect(page.locator('#src')).toHaveValue(before);
  await page.locator('#redo-builder').click();await expect(page.locator('#src')).toHaveValue(after);return after;
}
async function add(page,kind,label,value){
  await select(page,kind);const before=await source(page),input=page.getByRole('textbox',{name:label,exact:true});
  await input.fill(value);await input.press('Enter');
  var coverage=page.getByRole('dialog',{name:'Cover missing work',exact:true});if(await coverage.isVisible())await coverage.getByRole('button',{name:'Keep',exact:true}).click();
  await expect.poll(()=>source(page)).not.toBe(before);await history(page,before);
}

test('live step highlighting dims imported and local nodes equally',async({page,server})=>{
  await fixture(page,server,(provider,consumer)=>{
    const d=diagram(consumer);
    d.nodes.local={title:'Local worker',tickets:['LOC-1']};
    d.rows=[['local']];
    d.steps=[{id:'imported',nodes:['canon::api'],text:'Imported work'},{id:'local',nodes:['local'],text:'Local work'}];
  });
  await page.getByLabel('Demo live status',{exact:true}).check();
  const imported=node(page),local=node(page,'local'),section=page.locator('#docview .board').first();
  await expect(imported).toHaveAttribute('data-live-appearance',/./);
  await expect(local).toHaveAttribute('data-live-appearance',/./);
  await page.locator('#docview .schip[data-step-source="0"]').first().click();
  await expect(section).toHaveClass(/stepmode/);
  await expect(imported).toHaveCSS('opacity','1');
  await expect(local).toHaveCSS('opacity','0.55');
  await page.locator('#docview .schip[data-step-source="1"]').first().click();
  await expect(imported).toHaveCSS('opacity','0.55');
  await expect(local).toHaveCSS('opacity','1');
  await page.getByLabel('Demo live status',{exact:true}).uncheck();
  await expect(imported).not.toHaveAttribute('data-live-appearance');
  await expect(imported).not.toHaveCSS('opacity','1');
});

test('desktop imported node and edge tracking edits, history, export and reload feed a live board',async({page,server},info)=>{
  const {provider}=await fixture(page,server);
  await select(page,'node');await expect(page.locator('#guide')).toContainText('Inherited tracking (read only): CAN-1');
  await expect(page.getByRole('button',{name:'Remove ticket 1',exact:true})).toHaveCount(0);
  const original=await source(page);
  for(const value of ['bad-key','CAN-1']){
    const input=page.getByRole('textbox',{name:'Add ticket',exact:true});await input.fill(value);await input.press('Enter');await expect(page.locator('#src')).toHaveValue(original);
  }
  await add(page,'node','Add ticket','API-2');await add(page,'node','Add PR',pr);
  await add(page,'edge','Add ticket','API-2');await add(page,'edge','Add PR',pr);
  for(const kind of ['node','edge'])for(const label of ['ticket','PR']){
    await select(page,kind);const before=await source(page);await page.getByRole('button',{name:'Remove '+label+' 1',exact:true}).click();await history(page,before);
    await page.locator('#undo-builder').click();await expect(page.locator('#src')).toHaveValue(before);
  }
  const authored=JSON.parse(await source(page)),imp=diagram(authored).topologyImports[0];
  expect(imp.nodeTracking).toEqual({api:{tickets:['API-2'],prs:[pr]}});expect(imp.edgeTracking).toEqual({'api->store':{tickets:['API-2'],prs:[pr]}});
  expect(diagram(authored).nodes).toEqual({});expect(diagram(authored).edges).toBeUndefined();
  await closeTools(page);await page.getByLabel('Demo live status',{exact:true}).check();
  await expect(node(page)).toHaveClass(/dv-live-active/);await expect(page.locator('#docview path.edge')).toHaveClass(/dv-live-todo/);
  await expect(page.locator('#docview .pt-live-status tr[data-live-ticket]')).toHaveCount(2);
  await page.screenshot({path:info.outputPath('imported-tracking-editor.png')});
  // Export keeps authoring imports; HTML freezes the effective provider closure.
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],html=files[Object.keys(files).find(n=>n.endsWith('.html'))];
  expect(diagram(JSON.parse(json))).toEqual(diagram(authored));expect(JSON.parse(json).page.tracking).toEqual(authored.page.tracking);expect(json).not.toContain('topologyProvenance');expect(json).not.toContain('"canon::api":');
  diagram(provider).nodes.api.tickets=['CAN-99'];
  await page.locator('#file-input').setInputFiles({name:'saved.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});
  await page.reload();await expect(page.locator('#src')).toHaveValue(json);await select(page,'node');await expect(page.locator('#guide')).toContainText('Inherited tracking (read only): CAN-1');
  await writeFile(path.join(server.root,'imported-tracking.html'),html);
  await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>{
    window.__importedRefs=refs;return {'CAN-1':{state:'blocked'},'API-2':{state:'todo'}};
  }};});
  await page.goto(server.origin+'/imported-tracking.html');
  await expect.poll(()=>page.evaluate(()=>window.__importedRefs)).toMatchObject({tickets:['CAN-1','API-2'],prs:[pr]});
  const root=page.locator('#docview'),panel=root.locator('.pt-live-status'),edge=root.locator('path.edge[data-dv-edge="0"]');
  await expect(node(page)).toHaveClass(/dv-live-blocked/);await expect(edge).toHaveClass(/dv-live-todo/);await expect(edge).toHaveClass(/dv-live-waiting/);
  // This step selects only the imported edge; the blocked source node is implicit.
  await expect(root.locator('g.coin[data-dv-step="0"]')).toHaveClass(/dv-live-todo/);
  await expect(root.locator('.schip[data-step-source="0"]').first()).toHaveClass(/dv-live-todo/);
  await expect(panel.locator('tr[data-live-ticket]')).toHaveCount(2);await expect(panel.locator('[data-live-count="todo"]')).toContainText('1');
  await expect(panel.locator('.dv-live-epic-counts')).toContainText('1 blocked');
  await expect(panel.locator('tr[data-live-ticket="API-2"] .dv-live-coverage-tag,.dv-live-chip')).toHaveCount(0);
  const card=node(page).locator('.card');await card.focus();await expect(card).toBeFocused();
  await page.keyboard.press('Enter');await expect(root.locator('.dv-live-popover')).toContainText('API-2');await expect(root.locator('.dv-live-popover').getByRole('link',{name:pr,exact:true})).toHaveAttribute('href',pr);await page.keyboard.press('Escape');
  const label=root.locator('text.lbl[data-dv-edge="0"]');await label.focus();await expect(label).toBeFocused();await page.keyboard.press('Enter');
  await expect(root.locator('.dv-live-popover').getByRole('link',{name:'API-2',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/API-2');await expect(root.locator('.dv-live-popover')).toContainText(pr);await page.keyboard.press('Escape');
  await node(page).locator('.nrefs-trigger').click();await expect(root.locator('.node-link-menu')).toContainText('CAN-1');await expect(root.locator('.node-link-menu')).toContainText(pr);await page.keyboard.press('Escape');
  await page.screenshot({path:info.outputPath('imported-tracking-live-board.png')});
});

test('retired imported tracking controls cannot edit a changed source',async({page,server})=>{
  await fixture(page,server);await select(page,'edge');
  await page.getByRole('textbox',{name:'Add ticket',exact:true}).evaluate(el=>window.oldTracking=el);
  const raw=JSON.parse(await source(page));diagram(raw).topologyImports[0].export='missing';const changed=JSON.stringify(raw);
  await page.evaluate(text=>{const src=document.querySelector('#src');src.value=text;src.dispatchEvent(new Event('input',{bubbles:true}));window.oldTracking.value='AA-1';window.oldTracking.dispatchEvent(new Event('change',{bubbles:true}));},changed);
  await expect(page.locator('#src')).toHaveValue(changed);await expect(page.locator('#undo-builder')).toBeDisabled();
});

test('an Initiative board discovers stories over imported-only tracking and focuses both imported carriers',async({page,server},info)=>{
  await fixture(page,server,(provider,consumer)=>{
    consumer.page.tracking.jira.epic=['INIT-100','EP-101'];
    const d=diagram(consumer);d.topologyImports[0].nodeTracking={api:{tickets:['API-2'],prs:[pr]}};
    d.topologyImports[0].edgeTracking={'api->store':{tickets:['API-2'],prs:[pr]}};
    d.sectionLayout={columns:24,default:[{x:0,y:0,w:10,h:18},{controls:'steps',x:0,y:18,w:10,h:5},{panel:'status',x:10,y:0,w:14,h:22}]};
  });
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=JSON.parse(files[Object.keys(files).find(n=>n.endsWith('.spec.json'))]);
  expect(diagram(json).nodes).toEqual({});expect(diagram(json).edges).toBeUndefined();expect(json.page.tracking.jira.epic).toEqual(['INIT-100','EP-101']);
  const html=files[Object.keys(files).find(n=>n.endsWith('.html'))];await writeFile(path.join(server.root,'imported-initiative.html'),html);
  await page.addInitScript(()=>{
    const issue=(key,title,level,state,parent)=>({key,fields:{summary:title,issuetype:{name:level===2?'Program':level===1?'Epic':'Story',hierarchyLevel:level},status:{name:state==='done'?'Done':state==='blocked'?'Blocked':'To Do',statusCategory:{key:state==='done'?'done':'new'}},assignee:{displayName:'Alex'},...(parent?{parent:{key:parent}}:{})}});
    const records={
      'INIT-100':issue('INIT-100','Canonical service delivery',2,'todo'),
      'EP-101':issue('EP-101','Service implementation',1,'todo','INIT-100'),
      'EP-102':issue('EP-102','Storage delivery',1,'todo','INIT-100'),
      'CAN-1':issue('CAN-1','Provider API contract',0,'done','EP-101'),
      'API-2':issue('API-2','Consumer persistence integration',0,'todo','EP-101'),
      'ST-3':issue('ST-3','Storage rollout',0,'blocked','EP-102')
    };
    records['API-2'].fields.issuelinks=[{type:{inward:'is blocked by'},inwardIssue:records['ST-3']}];
    window.__initiativeImportWatches=[];
    const result=input=>{
      const parent=/^parent = ([A-Z0-9-]+)/.exec(input.jql),keys=/^key in \(([^)]+)\)/.exec(input.jql);
      let issues=parent?Object.values(records).filter(row=>row.fields.parent?.key===parent[1]):(keys?.[1].split(', ')||[]).map(key=>records[key]).filter(Boolean);
      if(input.jql.includes('Flagged'))issues=issues.filter(row=>row.key==='ST-3');return {payload:{issues}};
    };
    window.claude={use:async()=>({listTools:async()=>[{server:'Atlassian',tools:['getAccessibleAtlassianResources','searchJiraIssuesUsingJql']}],callTool:async(s,t,input)=>t==='getAccessibleAtlassianResources'?{payload:[{id:'cloud',url:'https://acme.atlassian.net'}]}:result(input),watchTool(s,t,input,handler){const watch={input,stopped:false};window.__initiativeImportWatches.push(watch);queueMicrotask(()=>{if(!watch.stopped)handler({type:'data',result:result(input)});});return ()=>{watch.stopped=true;};}})};
  });
  await page.setViewportSize({width:1600,height:1200});await page.goto(server.origin+'/imported-initiative.html');
  const root=page.locator('#docview'),panel=root.locator('.pt-live-status');
  await expect(panel.locator('.dv-live-scope')).toHaveText('Initiative · 2 epics');await expect(panel.locator('.dv-live-epic-progress')).toHaveText('1 of 3 stories done · 2 of 3 on diagram');
  await expect(panel.locator('tr[data-live-ticket]')).toHaveCount(3);await expect(panel.locator('tr[data-live-ticket="API-2"] .dv-live-ticket-epic')).toHaveText('epic EP-101');
  await expect(panel.locator('tr[data-live-ticket="ST-3"] td.dv-live-ticket-key .dv-live-coverage-tag')).toHaveText('NOT ON DIAGRAM');await expect(panel.locator('tr[data-live-ticket="API-2"] .dv-live-dep[data-live-dep-for="ST-3"]')).toHaveAttribute('data-tone','red');
  await expect(node(page)).toHaveClass(/dv-live-active/);await expect(root.locator('path.edge')).toHaveClass(/dv-live-todo/);await expect(root.locator('path.edge')).toHaveClass(/dv-live-waiting/);
  await expect(panel.locator('tr[data-live-ticket="API-2"] .dv-live-coverage-tag,.dv-live-chip')).toHaveCount(0);
  const card=node(page).locator('.card');await card.focus();await expect(card).toBeFocused();
  const label=root.locator('text.lbl[data-dv-edge="0"]');await label.focus();await expect(label).toBeFocused();
  // Dependency navigation covers provider tickets and consumer tracking on real imported nodes.
  const destination=async key=>{
    const target=panel.locator('tr[data-live-ticket="'+key+'"] .dv-live-ticket-key a');
    await expect(target).toBeFocused();await expect(target).toHaveCSS('outline-style','solid');await expect(target).toHaveCSS('outline-width','2px');
    expect(await target.evaluate(el=>{const r=el.getBoundingClientRect(),s=el.closest('.dv-live-tickets-scroll').getBoundingClientRect();return r.left>=s.left-1 && r.right<=s.right+1 && r.top>=s.top-1 && r.bottom<=s.bottom+1;})).toBe(true);
  };
  await panel.locator('tr[data-live-ticket="API-2"] [data-live-dep-for="CAN-1"]').click();await destination('CAN-1');
  await panel.locator('.dv-live-chain [data-live-dep-for="API-2"]').first().press('Enter');await destination('API-2');
  expect(await page.evaluate(()=>window.__initiativeImportWatches.filter(w=>w.input.jql==='parent = EP-101').length)).toBe(1);
  await page.screenshot({path:info.outputPath('initiative-imported-tracking-board.png')});
});

test('import-overlay-only source exports live-status capability without page tracking metadata',async({page,server})=>{
  await fixture(page,server,(provider,consumer)=>{
    delete consumer.page.tracking;delete diagram(provider).nodes.api.tickets;
    diagram(consumer).topologyImports[0].edgeTracking={'api->store':{tickets:['API-2'],prs:[pr]}};
  });
  await expect(page.getByLabel('Demo live status',{exact:true})).toBeVisible();
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],saved=JSON.parse(json);
  expect(saved.page.tracking).toBeUndefined();expect(saved.page.flowview.features).toContain('flow.live-status');
  expect(diagram(saved).nodes).toEqual({});expect(diagram(saved).edges).toBeUndefined();expect(diagram(saved).topologyImports[0].edgeTracking).toEqual({'api->store':{tickets:['API-2'],prs:[pr]}});
  await page.locator('#file-input').setInputFiles({name:'overlay-only.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});
  await page.reload();await expect(page.locator('#src')).toHaveValue(json);await page.getByLabel('Demo live status',{exact:true}).check();
  await expect(page.locator('#docview path.edge')).toHaveClass(/dv-live-todo/);await expect(page.locator('#docview .pt-live-status tr[data-live-ticket="API-2"]')).toHaveCount(1);
});

test('provider-only tracking survives project export while unsupported Confluence imports are refused',async({page,server})=>{
  await fixture(page,server,(provider,consumer)=>{
    delete consumer.page.tracking;diagram(provider).nodes.api.prs=[pr];
  });
  const before=await source(page),pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],saved=JSON.parse(json);
  expect(saved.page.flowview.features).toContain('flow.live-status');expect(saved.page.tracking).toBeUndefined();
  expect(diagram(saved)).toEqual(diagram(JSON.parse(before)));expect(diagram(saved).topologyImports[0].nodeTracking).toBeUndefined();
  await expect(page.locator('#src')).toHaveValue(before);
  // The packaged handoff cannot publish unresolved topology; preserve its
  // explicit refusal instead of downloading a payload without its providers.
  const downloads=[];page.on('download',download=>downloads.push(download));
  await page.locator('#confluence-export').dispatchEvent('click');
  await expect(page.getByText(/Confluence export:.*unresolved topology declarations/)).toBeVisible();
  expect(downloads).toHaveLength(0);await expect(page.locator('#src')).toHaveValue(before);
  await page.locator('#file-input').setInputFiles({name:'inherited-only.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});
  await page.reload();await expect(page.locator('#src')).toHaveValue(json);await select(page,'node');
  await expect(page.locator('#guide')).toContainText('Inherited tracking (read only): CAN-1, '+pr);await expect(page.getByRole('button',{name:'Remove ticket 1',exact:true})).toHaveCount(0);
  const html=files[Object.keys(files).find(n=>n.endsWith('.html'))];await writeFile(path.join(server.root,'provider-only-tracking.html'),html);
  await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>{window.__inheritedTrackingRefs=refs;return {'CAN-1':{state:'done'}};}};});
  await page.goto(server.origin+'/provider-only-tracking.html');
  await expect.poll(()=>page.evaluate(()=>window.__inheritedTrackingRefs)).toMatchObject({tickets:['CAN-1'],prs:[pr]});
  await expect(node(page)).toHaveClass(/dv-live-done/);await expect(page.locator('#docview .pt-live-status tr[data-live-ticket="CAN-1"]')).toHaveCount(1);
});

test('desktop browse URLs edit imported and local tickets and stay clickable without a Jira site',async({page,server},info)=>{
  const url='https://jira.example.test/jira/browse/API-2?view=detail#comments';
  await fixture(page,server,(provider,consumer)=>{
    delete consumer.page.tracking;
    diagram(provider).nodes.api.tickets=['https://provider.example.test/browse/CAN-1'];
    diagram(consumer).nodes={local:{title:'Local'}};diagram(consumer).rows=[['local']];
  });
  await add(page,'node','Add ticket',url);
  await select(page,'node');const after=await source(page);
  for(const value of ['API-2','https://user:pass@jira.example.test/browse/BAD-3','https://jira.example.test/issues/BAD-3']){
    const input=page.getByRole('textbox',{name:'Add ticket',exact:true});await input.fill(value);await input.press('Enter');
    await expect(page.locator('#src')).toHaveValue(after);
  }
  await add(page,'edge','Add ticket',url);
  await closeTools(page);await node(page,'local').click();await page.locator('#editor-tab-inspect').click();
  const localBefore=await source(page),localURL='https://jira.example.test/browse/LOC-4';
  await page.getByRole('textbox',{name:'Add ticket',exact:true}).fill(localURL);await page.getByRole('textbox',{name:'Add ticket',exact:true}).press('Enter');
  await expect.poll(()=>source(page)).not.toBe(localBefore);await history(page,localBefore);
  const raw=JSON.parse(await source(page)),d=diagram(raw);expect(d.nodes.local.tickets).toEqual([localURL]);
  expect(d.nodes['canon::api']).toBeUndefined();expect(d.topologyImports[0].nodeTracking.api.tickets).toEqual([url]);
  expect(d.topologyImports[0].edgeTracking['api->store'].tickets).toEqual([url]);
  await select(page,'node');const beforeRemoval=await source(page);await page.getByRole('button',{name:'Remove ticket 1',exact:true}).click();
  await history(page,beforeRemoval);await page.locator('#undo-builder').click();await expect(page.locator('#src')).toHaveValue(beforeRemoval);
  await closeTools(page);await page.getByLabel('Demo live status',{exact:true}).check();
  await node(page).locator('.nrefs-trigger').click();await expect(page.locator('.node-link-menu').getByRole('link',{name:'API-2 ↗',exact:true})).toHaveAttribute('href',url);await page.keyboard.press('Escape');
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],html=files[Object.keys(files).find(n=>n.endsWith('.html'))];
  expect(diagram(JSON.parse(json))).toEqual(d);
  await writeFile(path.join(server.root,'jira-url-tracking.html'),html);
  await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>{window.__jiraURLRefs=refs;return {'CAN-1':{state:'todo'},'API-2':{state:'active'},'LOC-4':{state:'todo'}};}};});
  await page.goto(server.origin+'/jira-url-tracking.html');
  await expect.poll(()=>page.evaluate(()=>window.__jiraURLRefs)).toMatchObject({tickets:['LOC-4','CAN-1','API-2']});
  const root=page.locator('#docview');await expect(root.locator('tr[data-live-ticket="API-2"]').getByRole('link',{name:'API-2',exact:true})).toHaveAttribute('href',url);
  await node(page).locator('.card').focus();await page.keyboard.press('Enter');
  await expect(root.locator('.dv-live-popover').getByRole('link',{name:'API-2',exact:true})).toHaveAttribute('href',url);
  await expect(root.locator('.dv-live-popover').getByRole('link',{name:'CAN-1',exact:true})).toHaveAttribute('href','https://provider.example.test/browse/CAN-1');
  await page.screenshot({path:info.outputPath('jira-url-tracking-desktop.png')});
});

test('desktop availability controls respect provider inheritance and preserve consumer overlay history',async({page,server})=>{
 await fixture(page,server,(provider)=>{diagram(provider).nodes.api.existsWhen='tickets-done';diagram(provider).edges[0].tickets=['CAN-2'];});
 await select(page,'node');const control=page.locator('#guide').getByRole('checkbox',{name:'Exists when tickets are complete',exact:true});await expect(control).toBeChecked();await expect(control).toBeDisabled();await expect(page.locator('#guide')).toContainText('Inherited from the provider.');
 await select(page,'edge');await expect(control).toBeEnabled();await expect(control).not.toBeChecked();const before=await source(page);await control.check();await history(page,before);
 await expect.poll(async()=>diagram(JSON.parse(await source(page))).topologyImports[0].edgeTracking).toEqual({'api->store':{existsWhen:'tickets-done'}});
 await add(page,'edge','Add ticket','CAN-3');await select(page,'edge');await expect(control).toBeChecked();
 await control.uncheck();await expect.poll(async()=>diagram(JSON.parse(await source(page))).topologyImports[0].edgeTracking).toEqual({'api->store':{tickets:['CAN-3']}});
 await select(page,'node');await expect(control).toBeChecked();await expect(control).toBeDisabled();
});

test('desktop imported missing-work marker uses consumer history and preserves inherited intent',async({page,server})=>{
 const {provider}=await fixture(page,server);await select(page,'node');const before=await source(page),control=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true});
 await control.check();await expect.poll(async()=>diagram(JSON.parse(await source(page))).topologyImports[0].nodeTracking.api.missingWork).toBe(true);await history(page,before);
 expect(diagram(provider).nodes.api.missingWork).toBeUndefined();await select(page,'node');await control.uncheck();await expect.poll(async()=>diagram(JSON.parse(await source(page))).topologyImports[0].nodeTracking).toBeUndefined();
});

test('desktop provider missing-work intent can be suppressed in its consumer',async({page,server})=>{
 await fixture(page,server,(provider)=>{diagram(provider).nodes.api.missingWork=true;});await select(page,'node');const control=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true});await expect(control).toBeChecked();await expect(control).toBeEnabled();const before=await source(page);await control.uncheck();await history(page,before);expect(diagram(JSON.parse(await source(page))).topologyImports[0].nodeTracking.api.missingWork).toBe(false);
});


test('desktop resolved imported nodes accept missing work and tracking without a provider catalog',async({page,server},info)=>{
  const model=(id,d)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram:d}]}});
  const provider=model('provider',{nodes:{api:{title:'API',tickets:['CAN-1']},store:{title:'Store'}},rows:[['api','store']],edges:[{from:'api',to:'store',label:'Persist'}],topologyExports:{core:{nodes:['api','store'],edges:['api->store']}}});
  const consumer=model('consumer',{nodes:{local:{title:'Local'}},rows:[['local']],topologyImports:[{spec:'provider',export:'core',as:'canon'}],panels:[{id:'status',type:'live-status'}],steps:[{id:'persist',edge:'canon::api->canon::store'}]});
  const beforeProvider=JSON.stringify(provider),snapshot=C.materializeTopology([provider,consumer])[1];
  await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');
  await page.locator('#welcome-file').setInputFiles({name:'resolved.spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot,null,2))});
  await expect(node(page)).toBeVisible();await select(page,'node');
  const marker=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true}),before=await source(page);
  await expect(marker).toBeVisible();await expect(marker).toBeEnabled();await marker.check();await history(page,before);
  expect(diagram(JSON.parse(await source(page))).nodes['canon::api'].missingWork).toBe(true);
  await select(page,'node');const marked=await source(page);await marker.uncheck();await history(page,marked);
  expect(diagram(JSON.parse(await source(page))).nodes['canon::api'].missingWork).toBeUndefined();
  await select(page,'node');await marker.check();
  await add(page,'node','Add ticket','API-2');await add(page,'node','Add PR',pr);
  const availability=page.locator('#guide').getByRole('checkbox',{name:'Exists when tickets are complete',exact:true});
  await select(page,'node');const beforeAvailability=await source(page);await availability.check();await history(page,beforeAvailability);
  await add(page,'edge','Add ticket','EDGE-2');await add(page,'edge','Add PR',pr);
  await select(page,'edge');const beforeEdgeRule=await source(page);await availability.check();await history(page,beforeEdgeRule);
  await select(page,'node','local');const localBefore=await source(page);await marker.check();await history(page,localBefore);
  await select(page,'node');await expect(marker).toBeChecked();await expect(node(page)).toHaveAttribute('data-live-appearance','missing');
  await page.screenshot({path:info.outputPath('snapshot-imported-missing-work-assigned.png')});
  const authored=JSON.parse(await source(page)),d=diagram(authored);
  expect(d.nodes['canon::api']).toMatchObject({missingWork:true,tickets:['CAN-1','API-2'],prs:[pr],existsWhen:'tickets-done'});
  expect(d.edges[0]).toMatchObject({tickets:['EDGE-2'],prs:[pr],existsWhen:'tickets-done'});
  expect(d.topologyImports).toBeUndefined();expect(d.topologyProvenance).toEqual(diagram(snapshot).topologyProvenance);
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],html=files[Object.keys(files).find(n=>n.endsWith('.html'))];
  expect(diagram(JSON.parse(json))).toEqual(d);
  await page.locator('#file-input').setInputFiles({name:'saved-resolved.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});await page.reload();
  await select(page,'node');await expect(marker).toBeChecked();await expect(availability).toBeChecked();
  await expect(page.getByRole('textbox',{name:'Add ticket',exact:true})).toBeVisible();await expect(page.locator('#guide')).toContainText('API-2');
  await writeFile(path.join(server.root,'resolved-status.html'),html);
  await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>{window.__snapshotRefs=refs;return {'CAN-1':{state:'done'},'API-2':{state:'done'},'EDGE-2':{state:'done'}};}};});
  await page.goto(server.origin+'/resolved-status.html');
  await expect.poll(()=>page.evaluate(()=>window.__snapshotRefs)).toMatchObject({tickets:['CAN-1','API-2','EDGE-2'],prs:[pr]});
  for(const id of ['local','canon::api'])await expect(node(page,id)).toHaveAttribute('data-live-appearance','missing');
  await expect(page.locator('#docview .dv-live-completion strong')).toHaveText('1/3 carriers done');
  await node(page).locator('.card').focus();await page.keyboard.press('Enter');await expect(page.locator('.dv-live-popover')).toContainText('Missing work: additional work remains');
  expect(JSON.stringify(provider)).toBe(beforeProvider);
});

for(const resolved of [false,true])test('desktop nested imported missing-work assignment stays in its '+(resolved?'snapshot':'authored')+' tab',async({page,server})=>{
  const model=(id,d)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram:d}]}});
  const provider=model('provider',{nodes:{api:{title:'API'},store:{title:'Store'}},rows:[['api','store']],edges:[{from:'api',to:'store'}],topologyExports:{core:{nodes:['api','store'],edges:['api->store']}}});
  const middle=model('middle',{nodes:{},rows:[[]],topologyImports:[{spec:'provider',export:'core',as:'inner'}],topologyExports:{core:{nodes:['inner::api','inner::store'],edges:['inner::api->inner::store']}}});
  const consumer=model('consumer',{}),id='outer::inner::api';
  consumer.page.sections=[{tabs:[{label:'Overview',sections:[{id:'overview',diagram:{nodes:{local:{title:'Overview node'}},rows:[['local']]}}]},{label:'Delivery',sections:[{id:'delivery',diagram:{nodes:{},rows:[[]],topologyImports:[{spec:'middle',export:'core',as:'outer'}],panels:[{id:'status',type:'live-status'}],steps:[{id:'persist',edge:'outer::inner::api->outer::inner::store'}]}}]}]}];
  const delivery=raw=>raw.page.sections[0].tabs[1].sections[0].diagram,models=[provider,middle,consumer],providersBefore=JSON.stringify([provider,middle]);
  const raw=resolved?C.materializeTopology(models)[2]:consumer;
  if(!resolved){
    const catalog={version:3,diagrams:models.map(spec=>({id:spec.page.canon.id,title:spec.page.title,canon:spec.page.canon,counts:{nodes:2,steps:0,panels:0},revision:digest(spec),specUrl:spec.page.canon.id+'.json'}))};
    await page.route('**/diagrams.json',route=>route.fulfill({json:catalog}));
    for(const spec of models)await page.route('**/'+spec.page.canon.id+'.json',route=>route.fulfill({json:spec}));
  }
  await page.setViewportSize({width:1440,height:1000});await page.goto(server.origin+'/workbench.html');
  await page.locator('#welcome-file').setInputFiles({name:'nested.spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw,null,2))});
  await chooseNavigation(page.locator('#docview .explore-navigation'),'Tab','Delivery');await select(page,'node',id);
  const marker=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true}),before=await source(page);
  await marker.check();await history(page,before);await expect(node(page,id)).toHaveAttribute('data-live-appearance','missing');
  let authored=JSON.parse(await source(page));
  if(resolved)expect(delivery(authored).nodes[id].missingWork).toBe(true);
  else {expect(delivery(authored).topologyImports[0].nodeTracking).toEqual({'inner::api':{missingWork:true}});expect(delivery(authored).nodes[id]).toBeUndefined();}
  expect(authored.page.sections[0].tabs[0]).toEqual(raw.page.sections[0].tabs[0]);
  await select(page,'node',id);const checked=await source(page);await marker.uncheck();await history(page,checked);await select(page,'node',id);await marker.check();
  await closeTools(page);await clickEdgeStroke(page,0);await page.locator('#editor-tab-inspect').click();const edgeBefore=await source(page);await marker.check();await history(page,edgeBefore);
  await closeTools(page);await page.locator('#docview g.dv-live-comm-failure[data-dv-edge="0"] .comm-break').click();await page.locator('#editor-tab-inspect').click();
  const edgeMarked=await source(page);await marker.uncheck();await history(page,edgeMarked);await closeTools(page);await clickEdgeStroke(page,0);await page.locator('#editor-tab-inspect').click();await marker.check();
  authored=JSON.parse(await source(page));
  if(resolved)expect(delivery(authored).edges[0].missingWork).toBe(true);else expect(delivery(authored).topologyImports[0].edgeTracking).toEqual({'inner::api->inner::store':{missingWork:true}});
  await expect(page.locator('#docview g.dv-live-comm-failure[data-dv-edge="0"]')).toBeVisible();
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))];
  await page.locator('#file-input').setInputFiles({name:'nested-saved.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});await page.reload();
  await chooseNavigation(page.locator('#docview .explore-navigation'),'Tab','Delivery');await select(page,'node',id);await expect(marker).toBeChecked();await expect(node(page,id)).toHaveAttribute('data-live-appearance','missing');
  await expect(page.locator('#docview g.dv-live-comm-failure[data-dv-edge="0"]')).toBeVisible();
  expect(JSON.stringify([provider,middle])).toBe(providersBefore);
});

// Pointer gestures deliberately hit the rendered stroke, not a synthetic event
// or the empty center of a curved path's bounding box.
async function clickEdgeStroke(page,index){
  const edge=page.locator('#docview path.edge[data-dv-edge="'+index+'"]');
  await edge.scrollIntoViewIfNeeded();
  const point=await edge.evaluate(el=>{const p=el.getPointAtLength(el.getTotalLength()*.23),screen=new DOMPoint(p.x,p.y).matrixTransform(el.getScreenCTM());return {x:screen.x,y:screen.y};});
  await page.mouse.click(point.x,point.y);
}
for(const resolved of [false,true])test('desktop pointer clicks reveal Jira tickets on local and imported edges in '+(resolved?'snapshots':'authored imports'),async({page,server},info)=>{
  const {provider,consumer}=await fixture(page,server,(provider,consumer)=>{
    diagram(provider).edges[0].tickets=['CAN-3'];
    const d=diagram(consumer);d.nodes={localA:{title:'Local A'},localB:{title:'Local B'}};d.rows=[['localA','localB']];
    d.edges=[{from:'localA',to:'localB',label:'Local delivery',tickets:['LOCAL-4']}];
    d.topologyImports[0].edgeTracking={'api->store':{tickets:['API-2']}};
  });
  if(resolved){
    const snapshot=C.materializeTopology([provider,consumer])[1];
    await page.locator('#file-input').setInputFiles({name:'resolved-edges.spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(snapshot,null,2))});
  }
  const cases=[{index:0,keys:['LOCAL-4']},{index:1,keys:['CAN-3','API-2']}];
  for(const {index,keys} of cases)for(const gesture of ['stroke','label']){
    await closeTools(page);
    if(gesture==='stroke')await clickEdgeStroke(page,index);else await page.locator('#docview text.lbl[data-dv-edge="'+index+'"]').click();
    await page.locator('#editor-tab-inspect').click();
    await expect(page.locator('#guide').getByRole('textbox',{name:'Add ticket',exact:true})).toBeVisible();
    for(const key of keys)await expect(page.locator('#guide')).toContainText(key);
  }
  const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
  const files=await projectFiles(await pending),html=files[Object.keys(files).find(n=>n.endsWith('.html'))];
  await writeFile(path.join(server.root,'pointer-edges.html'),html);
  await page.addInitScript(()=>{window.flowviewLiveStatus={provider:()=>({'CAN-1':{state:'done'},'CAN-3':{state:'todo'},'API-2':{state:'todo'},'LOCAL-4':{state:'todo'}})};});
  await page.goto(server.origin+'/pointer-edges.html');
  for(const {index,keys} of cases)for(const gesture of ['stroke','label']){
    await expect(page.locator('#docview path.edge[data-dv-edge="'+index+'"]').first()).toHaveClass(/dv-live-todo/);
    if(gesture==='stroke')await clickEdgeStroke(page,index);else await page.locator('#docview text.lbl[data-dv-edge="'+index+'"]').click();
    const pop=page.locator('#docview .dv-live-popover');await expect(pop).toBeVisible();
    for(const key of keys)await expect(pop.getByRole('link',{name:key,exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/'+key);
    if(index===1 && gesture==='label')await page.screenshot({path:info.outputPath('imported-edge-jira-pointer.png')});
    await page.keyboard.press('Escape');await expect(pop).not.toBeVisible();
  }
});


for(const kind of ['imported','local','snapshot'])test('desktop '+kind+' edge Missing work assigns a broken connection and preserves history',async({page,server},info)=>{
 const {provider,consumer}=await fixture(page,server,(provider,consumer)=>{
  delete diagram(provider).nodes.api.tickets;diagram(provider).edges[0].tickets=['EDGE-1'];
  if(kind==='snapshot')delete diagram(provider).edges[0].label;
  if(kind==='local'){
   const d=diagram(consumer);d.nodes={a:{title:'Local A'},b:{title:'Local B'}};d.rows=[['a','b']];d.edges=[{from:'a',to:'b',label:'Local delivery',tickets:['EDGE-1']}];d.steps=[{edge:'a->b'}];
  }
 });
 const providerBefore=JSON.stringify(provider);
 if(kind==='snapshot')await page.locator('#file-input').setInputFiles({name:'snapshot.spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(C.materializeTopology([provider,consumer])[1],null,2))});
 const readMarker=raw=>kind==='imported'?diagram(raw).topologyImports[0].edgeTracking?.['api->store']?.missingWork:diagram(raw).edges[0].missingWork;
 await closeTools(page);await clickEdgeStroke(page,0);await page.locator('#editor-tab-inspect').click();
 const marker=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true}),before=await source(page),broken=page.locator('#docview g.dv-live-comm-failure[data-dv-edge="0"]'),line=page.locator('#docview path.edge[data-dv-edge="0"]');
 await expect(marker).toBeVisible();await expect(marker).toBeEnabled();await marker.check();await history(page,before);
 expect(readMarker(JSON.parse(await source(page)))).toBe(true);await expect(broken).toBeVisible();await expect(line).toHaveCSS('visibility','hidden');
 await closeTools(page);await broken.locator('.comm-break').click();await page.locator('#editor-tab-inspect').click();
 const marked=await source(page);await marker.uncheck();await history(page,marked);expect(readMarker(JSON.parse(await source(page)))).toBeUndefined();await expect(broken).toHaveCount(0);
 await closeTools(page);await clickEdgeStroke(page,0);await page.locator('#editor-tab-inspect').click();await marker.check();await expect(broken).toBeVisible();
 await page.screenshot({path:info.outputPath('edge-missing-work-assigned.png')});
 const pending=page.waitForEvent('download');await page.locator('#workspace-export-trigger').click();await page.locator('#file-save').click();
 const files=await projectFiles(await pending),json=files[Object.keys(files).find(n=>n.endsWith('.spec.json'))],html=files[Object.keys(files).find(n=>n.endsWith('.html'))];
 expect(readMarker(JSON.parse(json))).toBe(true);
 await page.locator('#file-input').setInputFiles({name:'saved.spec.json',mimeType:'application/json',buffer:Buffer.from(json)});await page.reload();
 await closeTools(page);await broken.locator('.comm-break').click();await page.locator('#editor-tab-inspect').click();await expect(marker).toBeChecked();
 await writeFile(path.join(server.root,'edge-missing.html'),html);
 await page.addInitScript(()=>{window.flowviewLiveStatus={provider:refs=>{window.__edgeMissingRefs=refs;return {'EDGE-1':{state:'done'}};}};});
 await page.goto(server.origin+'/edge-missing.html');await expect.poll(()=>page.evaluate(()=>window.__edgeMissingRefs?.tickets)).toEqual(['EDGE-1']);
 await expect(broken).toBeVisible();await expect(broken).toHaveAttribute('data-live-appearance','missing');await expect(line).toHaveCSS('visibility','hidden');
 await expect(page.locator('#docview .dv-live-completion strong')).toHaveText(kind==='local'?'1/2 carriers done':'0/1 carriers done');
 await expect(page.locator('#docview [data-live-count="done"]')).toContainText('1');
 const packets=page.locator('#docview circle.pkt').filter({has:page.locator('mpath[href$="-e0"]')});expect(await packets.count()).toBeGreaterThan(0);for(const dot of await packets.all())await expect(dot).toHaveClass(/dv-live-packet-hidden/);
 const label=page.locator('#docview text.lbl[data-dv-edge="0"]'),keyboard=kind==='snapshot'?broken:label;
 for(const gesture of ['glyph','keyboard',...(kind==='snapshot'?[]:['label'])]){
  if(gesture==='glyph')await broken.locator('.comm-break').click();else if(gesture==='label')await label.click();else {await keyboard.focus();await page.keyboard.press('Enter');}
  const pop=page.locator('#docview .dv-live-popover');await expect(pop).toBeVisible();await expect(pop).toContainText('Missing work: additional work remains');await expect(pop.getByRole('link',{name:'EDGE-1',exact:true})).toHaveAttribute('href','https://acme.atlassian.net/browse/EDGE-1');
  await page.keyboard.press('Escape');await expect(keyboard).toBeFocused();
 }
 await page.screenshot({path:info.outputPath('edge-missing-work-reader.png')});
 const live=page.locator('#docview .dv-live-toggle');await live.click();await expect(broken).toHaveCount(0);await expect(line).not.toHaveClass(/dv-live-comm-hidden/);for(const dot of await packets.all())await expect(dot).not.toHaveClass(/dv-live-packet-hidden/);
 await live.click();await expect(broken).toBeVisible();await page.emulateMedia({media:'print'});await expect(broken).toHaveCSS('display','inline');await expect(line).toHaveCSS('visibility','hidden');await page.emulateMedia({media:'screen'});
 expect(JSON.stringify(provider)).toBe(providerBefore);
});

test('desktop inherited edge Missing work can be covered while local additions remain editable',async({page,server})=>{
 await fixture(page,server,provider=>{diagram(provider).edges[0].missingWork=true;});await closeTools(page);await page.locator('#docview g.dv-live-comm-failure[data-dv-edge="0"] .comm-break').click();await page.locator('#editor-tab-inspect').click();
 const marker=page.locator('#guide').getByRole('checkbox',{name:'Missing work',exact:true});await expect(marker).toBeChecked();await expect(marker).toBeEnabled();
 const input=page.locator('#guide').getByRole('textbox',{name:'Add ticket',exact:true}),before=await source(page);await input.fill('EXTRA-1');await input.press('Enter');await page.getByRole('dialog',{name:'Cover missing work'}).getByRole('button',{name:'Keep',exact:true}).click();await history(page,before);expect(diagram(JSON.parse(await source(page))).topologyImports[0].edgeTracking).toEqual({'api->store':{tickets:['EXTRA-1']}});
});

/* #828 shared-board Edit mode on imported carriers (standalone two-file board whose
   flowview-topology block holds the frozen provider). Contract source: #828 "What changes"
   (imported nodes and edges) + "Test + flip"; §0 ruling (Chuck 2026-10-30): the issue's own
   Test + flip plan. Local-carrier rows E1–E15 live in tests/board-edit.spec.mjs.
| row | fixture | assertion (scoped) | rejects |
|---|---|---|---|
| I1 imported node | provider api holds CAN-1; consumer overlay nodeTracking.api holds LOC-1 | in Edit mode canon::api's popover: CAN-1 has no Remove, LOC-1 has Remove; Remove LOC-1 + drop EX-1 → Save → only flowspec.json is published; consumer nodeTracking == {api:{tickets:["EX-1"]}}, no "canon::api" key under nodes, no provider ticket copied in; changes carry node "canon::api" and the overlay path | writing to the resolved carrier (nodes["canon::api"]); Remove on provider-inherited tickets |
| I2 imported edge | provider edge api → store holds CAN-2; overlay edgeTracking["api->store"] holds LOC-2 | same through the edge label: edgeTracking == {"api->store":{tickets:["EX-1"]}}; change edge ["canon::api","canon::store"], label "API → Store" | writing to the resolved edge; Remove on CAN-2 |
| I3 conflict replay: imports swapped | two imports of core as "one" and "two"; editor drops on two::api; the winner swaps the imports | after the reload and Save, EX-1 is in the import whose `as` is "two" (now index 0) and not in "one" | replay by stored import index |
Flip: write to the resolved imported carrier instead of the overlay → I1/I2 overlay assertions fail.

#855 Clear Missing work on imported carriers. Contract source: #855 "How it should look and behave"
+ "Test + flip"; Chuck's rulings 2026-11-01 (imported carriers clear their consumer overlay marker;
a provider-inherited marker, including one the consumer overlay repeats, shows an explanation naming
the same consumer coverage question for provider work).
own Test + flip plan. Local rows E16–E20 live in tests/board-edit.spec.mjs.
| row | fixture | assertion (scoped) | rejects |
|---|---|---|---|
| I4 imported node Clear | overlay nodeTracking.api {tickets [LOC-1], missingWork} | canon::api is dv-live-missing; in Edit mode its popover's Clear Missing work → not missing; Save → only flowspec.json; nodeTracking == {api:{tickets:["LOC-1"]}}, edgeTracking untouched, nodes keys ["local"], no CAN-1 in the text; change {op clear-missing-work, path to the overlay entry, node "canon::api", label "API"} | writing to nodes["canon::api"]; dropping the overlay tickets with the marker |
| I4 clear only, no Undo (test review c1, c2) | same board: the unmarked imported edge canon::api → canon::store and the unmarked imported node canon::store (its "No change needed" popover) in Edit mode; after the clear | both popovers have no button named /missing work/i and no checkbox; after the clear the Live status panel and canon::api's reopened popover (it lists CAN-1 and LOC-1) have no button named /undo/i, and that popover has no Clear button | a Set/Mark Missing work control on imported carriers; an Undo control. Absence guards: they pass at the baseline |
| I5 imported edge coverage Clear | consumer edge marker plus EX-1 drop | shared modal Clear saves the ticket and suppression in one pending add with coveredMissingWork | provider mutation, two pending operations, lost ticket |
| I6 provider-inherited markers | provider node and edge marked | both offer Clear and coverage questions; Clear on node stores consumer false, Keep on edge retains inherited work; provider unchanged | exempting provider work from replacement or modifying provider source |
| I7 conflict replay after imports swap | imports "one" and "two", two's overlay marks api; clear on two::api; the winner swaps the imports | notice "1 of your changes was re-applied"; Save → overlay 0 (as "two") has no nodeTracking, overlay 1 (as "one") none; change path to topologyImports[0] | replay by stored import index |
Flip: skip provider work in the coverage question → I6 fails; write onto resolved imported carriers → I4/I5 fail.
*/
import {buildBoard as buildEditBoard,serveWinner,mockRuntime,publishes,openBoard,showBoard,TRACKING,PANELS,cardPoint,nodeCard,edgeLabel,dragTicket,startEditing,saveButton,reloadRecordingDialogs,
 save as saveBoard} from '../helpers/board-edit.mjs';
function importedBoard(imports=[{spec:'provider',export:'core',as:'canon',position:{x:80,y:250},nodeTracking:{api:{tickets:['LOC-1']}},edgeTracking:{'api->store':{tickets:['LOC-2']}}}]){
  const model=(id,d)=>({page:{title:id,canon:{version:1,id,kind:'canonical',owner:'group:default/test'},sections:[{id:'main',diagram:d}]}});
  const provider=model('provider',{nodes:{api:{title:'API',tickets:['CAN-1']},store:{title:'Store'}},rows:[['api','store']],edges:[{from:'api',to:'store',label:'Persist',tickets:['CAN-2']}],topologyExports:{core:{nodes:['api','store'],edges:['api->store']}}});
  const consumer=model('consumer',{nodes:{local:{title:'Local worker'}},rows:[['local']],topologyImports:imports,panels:structuredClone(PANELS)});
  consumer.page.tracking=structuredClone(TRACKING);
  return {provider,consumer,context:specs=>({version:1,id:'consumer',specs})};
}
const editPopover=async(page,target)=>{await target.scrollIntoViewIfNeeded();const box=await target.boundingBox();await page.mouse.click(box.x+box.width-8,box.y+box.height/2);const pop=page.locator('.dv-live-popover');await expect(pop).toBeVisible();return pop;};
const overlay=(saved,index=0)=>saved.page.sections[0].diagram.topologyImports[index];

test('I1 desktop board Edit mode writes an imported node through the consumer overlay',async({page,server})=>{
  const {provider,consumer,context}=importedBoard(),board=await buildEditBoard(server,'imported-node',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page);const {root,panel}=await openBoard(page,board);await startEditing(panel);
  const pop=await editPopover(page,nodeCard(root,'canon::api'));
  await expect(pop.locator('.dv-live-ticket').filter({hasText:'CAN-1'})).toHaveCount(1);
  await expect(pop.getByRole('button',{name:'Remove CAN-1 from API',exact:true})).toHaveCount(0);
  await pop.getByRole('button',{name:'Remove LOC-1 from API',exact:true}).click();
  await dragTicket(page,panel,'EX-1',await cardPoint(nodeCard(root,'canon::api')));
  const text=await saveBoard(page,panel,2),saved=JSON.parse(text);
  expect((await publishes(page))[0].paths).toEqual(['flowspec.json']);
  expect(overlay(saved).nodeTracking).toEqual({api:{tickets:['EX-1']}});
  expect(overlay(saved).edgeTracking).toEqual({'api->store':{tickets:['LOC-2']}});
  expect(Object.keys(saved.page.sections[0].diagram.nodes)).toEqual(['local']);
  expect(text).not.toContain('CAN-1');
  const at=['page','sections',0,'diagram','topologyImports',0,'nodeTracking','api'];
  expect(saved.page.editHistory[0].changes).toEqual([{op:'remove',ticket:'LOC-1',path:at,node:'canon::api',label:'API'},{op:'add',ticket:'EX-1',path:at,node:'canon::api',label:'API'}]);
});

test('I2 desktop board Edit mode writes an imported edge through the consumer overlay',async({page,server})=>{
  const {provider,consumer,context}=importedBoard(),board=await buildEditBoard(server,'imported-edge',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page);const {root,panel}=await openBoard(page,board);await startEditing(panel);
  const pop=await editPopover(page,edgeLabel(root,0));
  await expect(pop.locator('.dv-live-ticket').filter({hasText:'CAN-2'})).toHaveCount(1);
  await expect(pop.getByRole('button',{name:/^Remove CAN-2 /})).toHaveCount(0);
  await pop.getByRole('button',{name:/^Remove LOC-2 /}).click();
  await dragTicket(page,panel,'EX-1',await cardPoint(edgeLabel(root,0)));
  const text=await saveBoard(page,panel,2),saved=JSON.parse(text);
  expect(overlay(saved).edgeTracking).toEqual({'api->store':{tickets:['EX-1']}});
  expect(overlay(saved).nodeTracking).toEqual({api:{tickets:['LOC-1']}});
  expect(saved.page.sections[0].diagram.edges).toBeUndefined();expect(text).not.toContain('CAN-2');
  const at=['page','sections',0,'diagram','topologyImports',0,'edgeTracking','api->store'];
  expect(saved.page.editHistory[0].changes).toEqual([{op:'remove',ticket:'LOC-2',path:at,edge:['canon::api','canon::store'],label:'API → Store'},{op:'add',ticket:'EX-1',path:at,edge:['canon::api','canon::store'],label:'API → Store'}]);
});

test('I3 desktop board conflict replay finds a swapped topology import by its provider reference',async({page,server})=>{
  const imports=[{spec:'provider',export:'core',as:'one',position:{x:80,y:250}},{spec:'provider',export:'core',as:'two',position:{x:80,y:450}}];
  const {provider,consumer,context}=importedBoard(imports),board=await buildEditBoard(server,'imported-swap',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page,{reject:'conflict',rejectOnce:true});
  let {root,panel}=await openBoard(page,board);await startEditing(panel);
  await dragTicket(page,panel,'EX-1',await cardPoint(nodeCard(root,'two::api')));
  await saveButton(panel).click();await expect.poll(()=>publishes(page).then(list=>list.length)).toBe(1);
  const winner=structuredClone(consumer);winner.page.sections[0].diagram.topologyImports.reverse();
  await serveWinner(board,winner);expect(await reloadRecordingDialogs(page)).toEqual([]);({root,panel}=await showBoard(page));
  await expect(panel.locator('.dv-live-edit-notice')).toHaveText(/1 of your changes was re-applied\./);
  await page.waitForTimeout(500);expect(await publishes(page)).toEqual([]);
  const saved=JSON.parse(await saveBoard(page,panel,1));
  expect(overlay(saved,0).as).toBe('two');expect(overlay(saved,0).nodeTracking).toEqual({api:{tickets:['EX-1']}});
  expect(overlay(saved,1).as).toBe('one');expect(overlay(saved,1).nodeTracking).toBeUndefined();
});

/* #855 rows I4–I7 above. */
const liveNode=(root,id)=>root.locator('g.node[data-dv-node="'+id+'"]');
const liveBreak=root=>root.locator('g.dv-live-comm-failure[data-dv-edge="0"]');
const clearMissing=pop=>pop.getByRole('button',{name:'Clear Missing work',exact:true});
const missingQuestion=page=>page.locator('.dv-missing-work-dialog .dv-missing-work-question');
const canonImport=(tracking={})=>[{spec:'provider',export:'core',as:'canon',position:{x:80,y:250},...tracking}];

test('I4 desktop board Clear Missing work on an imported node removes only the consumer overlay marker',async({page,server})=>{
  const {provider,consumer,context}=importedBoard(canonImport({nodeTracking:{api:{tickets:['LOC-1'],missingWork:true}},edgeTracking:{'api->store':{tickets:['LOC-2']}}}));
  const board=await buildEditBoard(server,'imported-clear-node',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page);const {root,panel}=await openBoard(page,board);
  await expect(liveNode(root,'canon::api')).toHaveClass(/\bdv-live-missing\b/);
  await startEditing(panel);
  for(const target of [edgeLabel(root,0),nodeCard(root,'canon::store')]){
    const unmarked=await editPopover(page,target);
    await expect(unmarked.getByRole('button',{name:/missing work/i})).toHaveCount(0);await expect(unmarked.getByRole('checkbox')).toHaveCount(0);
    await page.keyboard.press('Escape');await expect(unmarked).toBeHidden();
  }
  const pop=await editPopover(page,nodeCard(root,'canon::api'));
  const clear=clearMissing(pop);await expect(clear).toBeVisible();await clear.click();await expect(pop).toBeHidden();
  await expect(liveNode(root,'canon::api')).not.toHaveClass(/\bdv-live-missing\b/);
  await expect(panel.getByRole('button',{name:/undo/i})).toHaveCount(0);
  const after=await editPopover(page,nodeCard(root,'canon::api'));
  await expect(after.locator('.dv-live-ticket').filter({hasText:'LOC-1'})).toHaveCount(1);
  await expect(after.getByRole('button',{name:/undo/i})).toHaveCount(0);await expect(clearMissing(after)).toHaveCount(0);
  await page.keyboard.press('Escape');await expect(after).toBeHidden();
  const text=await saveBoard(page,panel,1),saved=JSON.parse(text);
  expect((await publishes(page))[0].paths).toEqual(['flowspec.json']);
  expect(overlay(saved).nodeTracking).toEqual({api:{tickets:['LOC-1']}});
  expect(overlay(saved).edgeTracking).toEqual({'api->store':{tickets:['LOC-2']}});
  expect(Object.keys(saved.page.sections[0].diagram.nodes)).toEqual(['local']);expect(text).not.toContain('CAN-1');
  expect(saved.page.editHistory[0].changes).toEqual([{op:'clear-missing-work',path:['page','sections',0,'diagram','topologyImports',0,'nodeTracking','api'],node:'canon::api',label:'API'}]);
});

test('I5 desktop board post-drop Clear Missing work on an imported edge keeps the dropped ticket in the overlay',async({page,server})=>{
  const {provider,consumer,context}=importedBoard(canonImport({nodeTracking:{api:{tickets:['LOC-1']}},edgeTracking:{'api->store':{tickets:['LOC-2'],missingWork:true}}}));
  const board=await buildEditBoard(server,'imported-clear-edge',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page);const {root,panel}=await openBoard(page,board);
  await expect(liveBreak(root)).toBeVisible();await startEditing(panel);
  await dragTicket(page,panel,'EX-1',await cardPoint(edgeLabel(root,0)));
  await expect(missingQuestion(page)).toHaveText('Does EX-1 cover the missing work?');
  const pop=page.getByRole('dialog',{name:'Cover missing work'}),clear=pop.getByRole('button',{name:'Clear',exact:true});await expect(clear).toBeVisible();await clear.click();await expect(pop).toBeHidden();
  await expect(liveBreak(root)).toHaveCount(0);
  const saved=JSON.parse(await saveBoard(page,panel,1)),at=['page','sections',0,'diagram','topologyImports',0,'edgeTracking','api->store'];
  expect(overlay(saved).edgeTracking).toEqual({'api->store':{tickets:['LOC-2','EX-1'],missingWork:false}});
  expect(overlay(saved).nodeTracking).toEqual({api:{tickets:['LOC-1']}});expect(saved.page.sections[0].diagram.edges).toBeUndefined();
  const edge=['canon::api','canon::store'];
  expect(saved.page.editHistory[0].changes).toEqual([{op:'add',ticket:'EX-1',path:at,edge,label:'API → Store',coveredMissingWork:{id:null,title:'Missing work'},missingWorkBefore:true,filterReplacements:[]}]);
});

test('I6 desktop board provider-inherited Missing work offers consumer Clear and the coverage question',async({page,server})=>{
  const {provider,consumer,context}=importedBoard(canonImport({nodeTracking:{api:{missingWork:true}}}));
  diagram(provider).nodes.api.missingWork=true;diagram(provider).edges[0].missingWork=true;
  const board=await buildEditBoard(server,'imported-inherited-missing',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page);const {root,panel}=await openBoard(page,board);
  await expect(liveNode(root,'canon::api')).toHaveClass(/\bdv-live-missing\b/);await expect(liveBreak(root)).toBeVisible();
  let pop=await editPopover(page,nodeCard(root,'canon::api'));
  await expect(pop.locator('.dv-live-missing-source'),'outside Edit mode the popover is unchanged').toHaveCount(0);
  await page.keyboard.press('Escape');await expect(pop).toBeHidden();
  await startEditing(panel);
  for(const target of [nodeCard(root,'canon::api'),edgeLabel(root,0)]){
    pop=await editPopover(page,target);
    await expect(pop.locator('.dv-live-missing-source')).toHaveCount(0);
    await expect(clearMissing(pop)).toBeVisible();
    await page.keyboard.press('Escape');await expect(pop).toBeHidden();
  }
  await dragTicket(page,panel,'EX-1',await cardPoint(nodeCard(root,'canon::api')));await page.getByRole('dialog',{name:'Cover missing work'}).getByRole('button',{name:'Clear',exact:true}).click();await expect(saveButton(panel)).toHaveText('Save 1 change');
  await page.waitForTimeout(600);await expect(pop).toBeHidden();
  await dragTicket(page,panel,'EX-1',await cardPoint(edgeLabel(root,0)));await page.getByRole('dialog',{name:'Cover missing work'}).getByRole('button',{name:'Keep',exact:true}).click();await expect(saveButton(panel)).toHaveText('Save 2 changes');
  await page.waitForTimeout(600);await expect(pop).toBeHidden();
  const saved=JSON.parse(await saveBoard(page,panel,2));
  expect(overlay(saved).nodeTracking).toEqual({api:{tickets:['EX-1'],missingWork:false}});
  expect(overlay(saved).edgeTracking).toEqual({'api->store':{tickets:['EX-1']}});
  expect(saved.page.editHistory[0].changes.map(change=>change.op)).toEqual(['add','add']);
  await expect(liveNode(root,'canon::api')).not.toHaveClass(/\bdv-live-missing\b/);await expect(liveBreak(root)).toBeVisible();
});

test('I7 desktop board conflict replay re-applies an imported clear onto a swapped import by its provider reference',async({page,server})=>{
  const imports=[{spec:'provider',export:'core',as:'one',position:{x:80,y:250}},{spec:'provider',export:'core',as:'two',position:{x:80,y:450},nodeTracking:{api:{missingWork:true}}}];
  const {provider,consumer,context}=importedBoard(imports),board=await buildEditBoard(server,'imported-clear-swap',consumer,{topology:context([provider,consumer])});
  await mockRuntime(page,{reject:'conflict',rejectOnce:true});
  let {root,panel}=await openBoard(page,board);await startEditing(panel);
  const pop=await editPopover(page,nodeCard(root,'two::api')),clear=clearMissing(pop);await expect(clear).toBeVisible();await clear.click();
  await expect(saveButton(panel)).toHaveText('Save 1 change');
  await saveButton(panel).click();await expect.poll(()=>publishes(page).then(list=>list.length)).toBe(1);
  const winner=structuredClone(consumer);winner.page.sections[0].diagram.topologyImports.reverse();
  await serveWinner(board,winner);expect(await reloadRecordingDialogs(page)).toEqual([]);({root,panel}=await showBoard(page));
  await expect(panel.locator('.dv-live-edit-notice')).toHaveText(/1 of your changes was re-applied\./);
  await page.waitForTimeout(500);expect(await publishes(page)).toEqual([]);
  const saved=JSON.parse(await saveBoard(page,panel,1));
  expect(overlay(saved,0).as).toBe('two');expect(overlay(saved,0).nodeTracking).toBeUndefined();
  expect(overlay(saved,1).as).toBe('one');expect(overlay(saved,1).nodeTracking).toBeUndefined();
  expect(saved.page.editHistory[0].changes).toEqual([{op:'clear-missing-work',path:['page','sections',0,'diagram','topologyImports',0,'nodeTracking','api'],node:'two::api',label:'API'}]);
});
