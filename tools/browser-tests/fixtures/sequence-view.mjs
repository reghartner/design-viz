/* #1477 fixtures for the Sequence and Steps views (tests/sequence-view.spec.mjs).
   Built from source at run time so every fixture is a valid, resolved standalone spec:
   checkout     examples/canon/topology/checkout.json resolved against platform.json, with
                node links (Backstage catalog and code refs) on the local client and on the
                imported platform::api, and one local return step.
   doorbell     every Steps-view rule: story time, prose with a list and a code fence, a
                step code ref, an https and a non-https step link, a dropped connection, a
                note and a step with nothing to draw.
   delivery     panels, section prose and an Explore layout (as explore-prose.spec.mjs). */
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(import.meta.url);
const {composeSources}=require(path.join(repo,'tools/source-loader.cjs'));
export const C=(()=>{const c={URL,TextEncoder};vm.createContext(c);vm.runInContext(composeSources(['canon.js','validator.js']),c);return c;})();
const TOPOLOGY=path.join(repo,'examples/canon/topology');
const read=name=>JSON.parse(readFileSync(path.join(TOPOLOGY,name),'utf8'));
const plain=value=>JSON.parse(JSON.stringify(value));

export const REPO='https://github.com/example/doorbell';
const SHA='1111111111111111111111111111111111111111';
export function codeRef(id,label,file,startLine,endLine,purpose){
  return Object.assign({id,repository:REPO,path:file,revision:SHA,anchor:{start:'// '+id+':start',end:'// '+id+':end'}},
    label?{label}:{},startLine?{startLine}:{},endLine?{endLine}:{},purpose?{purpose}:{});
}
export const CLIENT_CATALOG='https://backstage.example.com/catalog/default/component/checkout-client';

function valid(raw,name){
  const errors=C.validate(C.normalize(raw)).errors;
  if(errors.length)throw Error(name+' fixture is invalid: '+errors.join('; '));
  const canon=C.FlowCanon.validate?C.FlowCanon.validate(raw):null;
  const canonErrors=canon && Array.isArray(canon.errors)?canon.errors:Array.isArray(canon)?canon:[];
  if(canonErrors.length)throw Error(name+' fixture fails canon checks: '+canonErrors.join('; '));
  return raw;
}

/* confirm:false gives the older stored version used by the artifact History tests: the same
   diagram without the local return step "confirm". */
export function checkout(skin,{confirm=true}={}){
  const consumer=read('checkout.json'),provider=read('platform.json');
  const d=consumer.page.sections[0].diagram;
  consumer.page.sections[0].text=['Checkout sends the order to the shared platform.'];
  d.nodes.client.binding={entityRef:'component:default/checkout-client',label:'checkout-client',catalogUrl:CLIENT_CATALOG};
  d.nodes.client.codeRefs=[codeRef('checkout.submit','Submit handler','src/checkout.js',10,24,'Builds the order')];
  if(confirm){
    d.edges.push({from:'platform::api',to:'client',kind:'https',ret:true,label:'Order id'});
    d.steps.splice(2,0,{id:'confirm',edge:'platform::api->client',text:'Confirm the order'});
    d.paths[0].steps.push('confirm');
  }
  provider.page.sections[0].diagram.nodes.api.codeRefs=[codeRef('platform.api','API entry','src/api.js',3,9,'Accepts orders')];
  const raw=plain(C.FlowTopology.materialize([consumer,provider])[0]);
  if(skin)raw.page.skin=skin;
  return valid(raw,'checkout');
}
/* The Markdown "Copy as text" gives for checkout() with all paths shown. */
export const CHECKOUT_MARKDOWN=[
  '### Success',
  '1. Checkout client → API (HTTPS)',
  '   Submit checkout',
  '2. API → Store: Persist (HTTPS, imported)',
  '   Persist the order',
  '3. API → Checkout client: Order id (HTTPS, response)',
  '   Confirm the order',
  '### Storage failure',
  '1. Checkout client → API (HTTPS)',
  '   Submit checkout',
  '2. API → Store: Persist (HTTPS, imported, blocked: not sent)',
  '   Storage unavailable',
  ''
].join('\n');

/* The same for checkout(skin,{confirm:false}), the older version. */
export const CHECKOUT_V1_MARKDOWN=CHECKOUT_MARKDOWN.replace('3. API → Checkout client: Order id (HTTPS, response)\n   Confirm the order\n','');
export const PRESS_REF=codeRef('doorbell.press','doorbell.press','src/button.c',40,58,'Press is debounced before the chime is told');
export function doorbell(){
  return valid({page:{title:'Doorbell chime',sections:[{id:'chime',heading:'Doorbell chime',text:['Illustrative playback states.'],diagram:{
    view:'step',autoplay:false,storyTime:{start:'2026-09-24T09:00:00',clock:'24h'},
    nodes:{button:{title:'Front door'},chime:{title:'Hallway chime'},app:{title:'Phone app'}},
    rows:[['button','chime','app']],
    edges:[{from:'button',to:'chime',kind:'mqtt',label:'Ring'},{from:'chime',to:'app',kind:'sqs'}],
    steps:[
      {id:'ready',nodes:['chime'],text:'The hallway chime is ready for a visitor.'},
      {id:'press',edge:'button->chime',time:'+1s',
        text:'The visitor presses the doorbell.\n- The button debounces the press for 50 ms.\n- The chime plays the tune chosen in the app.\n\n```c\ndebounce(50);\n```',
        codeRefs:[PRESS_REF],link:'https://example.com/hld/doorbell#press'},
      {id:'notify',edges:['chime->app'],failures:{'chime->app':'dropped'},time:'+2s',text:'The notification is lost.',link:'ftp://example.com/hld/notify'},
      {id:'pause',text:'Nothing happens.'}
    ]}}]}},'doorbell');
}

export function delivery(){
  const tiles=[{x:0,y:0,w:8,h:12},{panel:'queue',x:8,y:0,w:4,h:7},{controls:'steps',x:0,y:12,w:8,h:4}];
  return valid({page:{title:'Visitor delivery',sections:[
    {id:'delivery',heading:'Delivery explained',
      text:['**Why this matters.** The visitor gets a recording even when the upload must wait.'],
      diagram:{view:'step',autoplay:false,
        nodes:{camera:{title:'Doorbell',icon:'camera'},service:{title:'Recording service',icon:'cloud'}},rows:[['camera','service']],
        edges:[{from:'camera',to:'service',kind:'https',label:'Upload'}],
        panels:[{id:'queue',type:'queue',title:'Upload queue',initial:{state:'held',label:'Clip ready'}}],
        steps:[{id:'capture',text:'Capture the visitor',nodes:['camera']},{id:'upload',text:'Deliver the clip',edge:'camera->service',panels:{queue:{state:'dequeue'}}},{id:'done',text:'Clip stored',nodes:['service']}],
        layouts:[{id:'business',name:'Business',presentation:'standard',sectionLayout:{default:tiles}},
          {id:'explore',name:'Explore',presentation:'explore',sectionLayout:{default:tiles},exploreLayout:{prose:{x:.65,y:.23,w:.32,h:.38,stacked:false},panels:[{panel:'queue',x:.76,y:.64,w:.2,h:.18,stacked:false}]}}],
        defaultLayout:'business'}},
    {id:'static',heading:'Static overview',diagram:{nodes:{camera:{title:'Doorbell'}},rows:[['camera']],edges:[]}}
  ]}},'delivery');
}

/* delivery() opened directly in Explore: a page view with the Explore layout is the default
   view (as explore-domain-navigation.spec.mjs), so no click is needed to enter Explore. */
export function deliveryExplore(){
  const raw=delivery();
  raw.page.views=[{id:'explore',name:'Explore',presentation:'explore',sections:[{section:'delivery',layout:'explore'}]}];
  raw.page.defaultView='explore';
  return valid(raw,'deliveryExplore');
}

/* checkout() opened on a named view (layout "brief") that limits playback to the Success path
   and its first two steps. The Sequence and Steps views ignore named views (issue #1477), so
   they still list both paths and every step, "Confirm the order" included. */
export function checkoutBrief(){
  const raw=checkout('aurora'),d=raw.page.sections[0].diagram;
  const tiles={default:[{x:0,y:0,w:12,h:12},{controls:'steps',x:0,y:12,w:12,h:4}]};
  d.layouts=[{id:'full',name:'Full',presentation:'standard',sectionLayout:tiles},
    {id:'brief',name:'Brief',presentation:'standard',sectionLayout:tiles,paths:['success'],steps:['request','persist']}];
  d.defaultLayout='brief';
  return valid(raw,'checkoutBrief');
}

/* #1480 a wide diagram: 18 nodes and three paths that each use a different set of nodes.
   north: n1→…→n14 (14 nodes: wider than the section even at 50%, so Fit stops at 50%).
   east:  n1, n15, n16, n17, n2, n3, n4, n5 (8 nodes: Fit shrinks it between 50% and 100%).
   south: n1, n18, n2 (3 nodes: narrower than the section, so Fit keeps it at 100%).
   explore: true opens it directly in Explore, as deliveryExplore(). */
export const WIDE_PATHS={
  north:['n1','n2','n3','n4','n5','n6','n7','n8','n9','n10','n11','n12','n13','n14'],
  east:['n1','n15','n16','n17','n2','n3','n4','n5'],
  south:['n1','n18','n2']
};
export function wide({explore=false}={}){
  const nodes={},edges=[],steps=[],paths=[];
  for(let i=1;i<=18;i++)nodes['n'+i]={title:'Service '+i};
  for(const [id,chain] of Object.entries(WIDE_PATHS)){
    const ids=[];
    for(let i=1;i<chain.length;i++){
      const key=chain[i-1]+'->'+chain[i];
      if(!edges.some(e=>e.from+'->'+e.to===key))edges.push({from:chain[i-1],to:chain[i],kind:'https'});
      const stepId=id+'-'+i;steps.push({id:stepId,edge:key,text:'Hop '+i+' of '+id});ids.push(stepId);
    }
    paths.push({id,label:id[0].toUpperCase()+id.slice(1),steps:ids});
  }
  const rows=[[],[],[]];Object.keys(nodes).forEach((id,i)=>rows[Math.floor(i/6)].push(id));
  const diagram={view:'step',autoplay:false,nodes,rows,edges,steps,paths};
  const raw={page:{title:'Wide sequence',sections:[{id:'wide',heading:'Wide sequence',text:['Eighteen services, three paths.'],diagram}]}};
  if(explore){
    const tiles={default:[{x:0,y:0,w:12,h:12},{controls:'steps',x:0,y:12,w:12,h:4}]};
    diagram.layouts=[{id:'explore',name:'Explore',presentation:'explore',sectionLayout:tiles}];
    raw.page.views=[{id:'explore',name:'Explore',presentation:'explore',sections:[{section:'wide',layout:'explore'}]}];
    raw.page.defaultView='explore';
  }
  return valid(raw,explore?'wideExplore':'wide');
}
