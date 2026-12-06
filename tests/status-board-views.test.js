'use strict';
/* #1486: status boards include an Explore View and the Status controls panel by default (rulings: Chuck, 2026-12-05).
   The Workbench "Epic status board" starter and the doorbell demo board (examples/live-status) both carry:
   | rule                                                                                       | test |
   |--------------------------------------------------------------------------------------------|------|
   | a `status-controls` panel beside the `live-status` panel                                    | 1, 2 |
   | two Views: Standard (presentation standard) then Explore (presentation explore)             | 1, 2 |
   | Standard is the default View; no bare sectionLayout beside the Views                       | 1, 2 |
   | Standard keeps today's arrangement in every host profile, plus a hidden controls tile      | 1, 2 |
   | Explore shows the Epic status panel and the Status controls panel in every host profile    | 1, 2 |
   | page.contentsOpen:false: the reader opens with Contents closed                              | 1, 2 |
   | both validate with no errors and no warnings                                                | 1, 2 |
   The browser half (Standard, Explore, Sequence and Steps) is tools/browser-tests/tests/status-board-views.spec.mjs. */
const {readSource}=require('../tools/source-loader.cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
// URL is a host global the validator's link checks use; a bare vm context lacks it.
const root=path.join(__dirname,'..'),context={URL,URLSearchParams};
vm.createContext(context);
vm.runInContext(['validator.js','engine.js'].map(name=>readSource(name)).join('\n'),context);
const read=rel=>JSON.parse(fs.readFileSync(path.join(root,rel),'utf8'));
const PROFILES=['default','backstage','confluence'];
// Today's Standard arrangements (origin/main before #1486), per host profile.
const STARTER_STANDARD={
  default:[{x:12,y:0,w:12,h:21},{x:12,y:30,w:12,h:5,controls:'steps',attachTo:'diagram'},{x:0,y:0,w:12,h:31,panel:'status'},{x:12,y:21,w:12,h:10,panel:'history'}],
  backstage:[{x:0,y:0,w:24,h:10},{controls:'steps',x:0,y:10,w:24,h:6},{panel:'status',x:0,y:16,w:24,h:16},{panel:'history',x:0,y:32,w:24,h:8}]
};
STARTER_STANDARD.confluence=STARTER_STANDARD.backstage;
const EXAMPLE_STANDARD={
  default:[{x:12,y:0,w:12,h:21},{x:12,y:30,w:12,h:5,controls:'steps',attachTo:'diagram'},{x:0,y:0,w:12,h:27,panel:'status'},{panel:'history',x:0,y:35,w:24,h:8}],
  backstage:STARTER_STANDARD.backstage,confluence:STARTER_STANDARD.backstage
};
const tileOf=(tiles,id)=>tiles.filter(t=>t.panel===id);

function checkBoard(rel,standard){
  const spec=read(rel),d=spec.page.sections[0].diagram;
  // Panels: Epic status, then the Status controls panel declared on the same diagram.
  const status=(d.panels || []).filter(p=>p.type==='live-status'),controls=(d.panels || []).filter(p=>p.type==='status-controls');
  assert.equal(status.length,1,rel+': one live-status panel');
  assert.equal(controls.length,1,rel+': one status-controls panel');
  const cid=controls[0].id,sid=status[0].id;
  // Views.
  assert.ok(Array.isArray(d.layouts),rel+': diagram.layouts holds the Views');
  assert.deepEqual(d.layouts.map(l=>[l.id,l.name,l.presentation]),[['standard','Standard','standard'],['explore','Explore','explore']],rel+': Standard then Explore');
  assert.equal(d.defaultLayout,'standard',rel+': Standard stays the default View');
  assert.equal(spec.page.contentsOpen,false,rel+': opens with Contents closed (Chuck, 2026-12-06)');
  assert.equal(d.sectionLayout,undefined,rel+': the arrangement lives in the Views, not a bare sectionLayout');
  const [std,exp]=d.layouts;
  for(const profile of PROFILES){
    const tiles=std.sectionLayout[profile];
    assert.ok(Array.isArray(tiles),rel+': Standard has the '+profile+' profile');
    const hidden=tileOf(tiles,cid);
    assert.equal(hidden.length,1,rel+': Standard '+profile+' lists the controls tile');
    assert.equal(hidden[0].hidden,true,rel+': Standard '+profile+' hides the Status controls panel');
    assert.deepEqual(tiles.filter(t=>t.panel!==cid),standard[profile],rel+': Standard '+profile+' keeps today\'s arrangement');
    const ex=exp.sectionLayout[profile];
    assert.ok(Array.isArray(ex),rel+': Explore has the '+profile+' profile');
    for(const id of [sid,cid]){
      const tile=tileOf(ex,id);
      assert.equal(tile.length,1,rel+': Explore '+profile+' lists '+id);
      assert.notEqual(tile[0].hidden,true,rel+': Explore '+profile+' shows '+id);
    }
  }
  assert.equal(std.sectionLayout.columns,24);assert.equal(exp.sectionLayout.columns,24);
  // The validator runs in its own vm realm: compare plain copies of its arrays.
  const result=JSON.parse(JSON.stringify(context.validate(spec.page)));
  assert.deepEqual(result.errors,[],rel+': no errors');
  assert.deepEqual(result.warnings,[],rel+': no warnings');
}

test('1 the Epic status board starter has Standard and Explore Views and the Status controls panel, hidden in Standard',()=>{
  checkBoard('src/starters/epic-status-board.json',STARTER_STANDARD);
});

test('2 the doorbell demo board has Standard and Explore Views and the Status controls panel, hidden in Standard',()=>{
  checkBoard('examples/live-status/live-status.spec.json',EXAMPLE_STANDARD);
});
