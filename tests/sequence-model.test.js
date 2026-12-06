'use strict';
/* #1477: the shared model behind a section's Sequence and Steps views
   (src/core/sequence.js). Pure: sequenceModel(diagram, {pathId}) reads the diagram
   the viewer holds (topology imports already resolved) and never edits it;
   sequenceStepsMarkdown(model, protocols) is the "Copy as text" Markdown.

   Contract matrix (issue #1477):
   | rule                                                      | test                                    |
   |-----------------------------------------------------------|-----------------------------------------|
   | columns: nodes of shown steps, first-use order, unused out | columns follow first use                |
   | columns: failure-only keys count                          | a failure-only step adds its keys       |
   | columns: imported nodes count like local ones             | checkout: imported nodes are columns    |
   | one entry per edge, list order, shared step number        | a multi-edge step shares one number     |
   | ret / kind / dropped carried                              | return, kind and dropped                |
   | arrow label: edge label, else node titles                 | arrow labels                            |
   | hidden edges (and edges to hidden nodes) left out         | hidden edges are left out               |
   | blocked: blocked entry, no message                        | checkout: one group per path            |
   | no edges: note over nodes, else over tone keys            | notes over nodes and tone               |
   | nothing to draw: empty entry                              | a step with nothing to draw             |
   | imported edges carried like local, flagged imported       | checkout: imported edge like local      |
   | paths: one titled group each; shared step in each         | checkout: one group per path            |
   | shared step numbered by its position in each path         | shared step numbered per path           |
   | path filter: pathId shows only that path                  | pathId shows only that path             |
   | per path: group columns hold only that path's nodes (#1480)| each group has its own columns          |
   | every path and step, whatever named views show            | (model takes no view filter)            |
   | no paths: one group                                       | a diagram without paths has one group   |
   | step text carried                                         | step text and story time                |
   | story time reuses storyTimeSequence + storyTimeLabel      | step text and story time                |
   | step code refs: label fallback, codeUrl link              | code refs are listed                    |
   | code ref with no codeUrl still listed, url null           | code refs are listed                    |
   | step link: https is a url, anything else plain text only  | step link                               |
   | Markdown: connection first, time, text as written, code,  | Markdown tests                          |
   |   source; headings per path; tags; notes; empty           |                                         |
   | the model never edits the diagram                         | the diagram is not changed              |
   | #1487 detail text: per path number + text, own text where | detail text: one list per shown path    |
   |   a step differs by path                                  |                                         |
   | #1487 detail text: path filter, empty text kept           | detail text: the path filter ...        |
   | #1487 detail text: same source as Steps view and Markdown | detail text: the text is the model's    |
   | #1487 doorbell step 3 differs by path                     | detail text: on the doorbell example    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {composeSources} = require('../tools/source-loader.cjs');

const TOPOLOGY = path.join(__dirname, '../examples/canon/topology');
const read = name => JSON.parse(fs.readFileSync(path.join(TOPOLOGY, name), 'utf8'));
const plain = value => JSON.parse(JSON.stringify(value));

function context(){
  const C = {URL, TextEncoder};
  vm.createContext(C);
  vm.runInContext(composeSources(['canon.js', 'validator.js']), C);
  /* Loaded separately so that, before src/core/sequence.js exists, each test
     fails on its own assertion rather than the whole file failing to load. */
  const sequence = path.join(__dirname, '../src/core/sequence.js');
  if (fs.existsSync(sequence)) vm.runInContext(fs.readFileSync(sequence, 'utf8'), C);
  return C;
}
const C = context();
/* Safe wrappers: null while src/core/sequence.js does not define the function, so each test
   fails at RED on its own contract assertion (an expected/actual diff), not on a TypeError or
   a shared guard. Every helper and assertion below is written to accept that null. */
function model(diagram, options){
  return typeof C.sequenceModel === 'function' ? plain(C.sequenceModel(diagram, options || {})) : null;
}
function markdown(diagram, options, page){
  return typeof C.sequenceModel === 'function' && typeof C.sequenceStepsMarkdown === 'function'
    ? C.sequenceStepsMarkdown(C.sequenceModel(diagram, options || {}), C.resolveProtocols(page || {})) : null;
}

/* Canon fixture: checkout imports platform/core (platform::api, platform::store and
   the edge platform::api->platform::store labelled "Persist"). Two paths share the
   step "request"; "unavailable" is a failure-only blocked step. */
function checkout(){
  const page = C.normalize(C.FlowTopology.materialize([read('checkout.json'), read('platform.json')])[0]);
  assert.equal(C.validate(page).errors.length, 0, 'resolved checkout is valid');
  const diagram = page.sections[0].diagram;
  assert.ok(diagram.nodes['platform::api'] && diagram.nodes['platform::store'], 'imported nodes are resolved');
  return diagram;
}

/* Hand fixture: every mapping rule outside checkout. Nodes are declared in an
   order different from first use, and z is never used by a step. */
function hand(diagramPatch){
  const diagram = Object.assign({
    nodes: {z:{title:'Unused'}, d:{title:'Dee'}, c:{title:'Cee'}, b:{title:'Bee'}, a:{title:'Ay'}},
    rows: [['a', 'b', 'c'], ['d', 'z']],
    edges: [
      {from:'a', to:'b', kind:'https', label:'Ask'},
      {from:'b', to:'c', kind:'mqtt'},
      {from:'c', to:'b', kind:'mqtt', ret:true, label:'Reply'},
      {from:'c', to:'d', kind:'sqs', label:'Enqueue'},
      {from:'b', to:'a', ret:true, label:'Done'}
    ],
    steps: [
      {id:'fan', edges:['a->b', 'b->c'], text:'Ask and forward'},
      {id:'reply', edge:'c->b', text:'Reply'},
      {id:'lost', edges:['c->d'], failures:{'c->d':'dropped'}, text:'Enqueue lost'},
      {id:'look', nodes:['d', 'a'], text:'Look at Dee'},
      {id:'warn', tone:{a:'warn'}, text:'Ay warns'},
      {id:'done', edge:'b->a', text:'Done'}
    ]
  }, diagramPatch || {});
  const page = C.normalize({page:{title:'Sequence model fixture', sections:[{id:'seq', heading:'Sequence', diagram}]}});
  assert.equal(C.validate(page).errors.length, 0, 'hand fixture is valid: ' + C.validate(page).errors.join('; '));
  return page.sections[0].diagram;
}
const steps = m => m ? m.groups.flatMap(group => group.steps) : [];
const columns = (m, key = 'id') => m ? m.columns.map(c => c[key]) : null;
const entries = m => steps(m).flatMap(step => step.entries.map(entry => Object.assign({number:step.number}, entry)));
const brief = entry => [entry.number, entry.type, entry.from || null, entry.to || null];

/* ---- model ---- */

test('columns follow first use across the shown steps; unused nodes are left out', () => {
  const m = model(hand());
  assert.deepEqual(columns(m), ['a', 'b', 'c', 'd']);
  assert.deepEqual(columns(m, 'title'), ['Ay', 'Bee', 'Cee', 'Dee']);
});

test('a failure-only step adds its failure keys as columns', () => {
  const m = model(hand({steps:[{id:'only', failures:{'c->d':'blocked'}, text:'Not sent'}]}));
  assert.deepEqual(columns(m), ['c', 'd']);
});

test('a multi-edge step gives one entry per edge, in list order, sharing one number', () => {
  const m = model(hand());
  assert.deepEqual(entries(m).slice(0, 2).map(brief), [[1, 'message', 'a', 'b'], [1, 'message', 'b', 'c']]);
  assert.deepEqual(steps(m).map(step => step.number), [1, 2, 3, 4, 5, 6]);
});

test('return, kind and dropped are carried on each entry', () => {
  const all = entries(model(hand()));
  const by = (from, to) => all.find(entry => entry.from === from && entry.to === to);
  assert.deepEqual([by('a', 'b')?.edgeKind, by('a', 'b')?.ret, by('a', 'b')?.failure], ['https', false, null]);
  assert.deepEqual([by('c', 'b')?.ret, by('c', 'b')?.label], [true, 'Reply']);
  assert.deepEqual([by('c', 'd')?.type, by('c', 'd')?.failure], ['message', 'dropped']);
  assert.equal(all.filter(entry => entry.key === 'c->d').length, 1, 'a dropped edge is one entry, not two');
  assert.deepEqual([by('a', 'b')?.fromTitle, by('a', 'b')?.toTitle], ['Ay', 'Bee']);
});

test('arrow labels: the edge label, else "From → To" with node titles', () => {
  const all = entries(model(hand()));
  const by = (from, to) => all.find(entry => entry.from === from && entry.to === to);
  assert.equal(by('a', 'b')?.arrowLabel, 'Ask');
  assert.equal(by('b', 'c')?.arrowLabel, 'Bee → Cee');
  assert.equal(by('b', 'c')?.label, null);
});

test('hidden edges, and edges to a hidden node, are left out as on the diagram', () => {
  const diagram = hand();
  diagram.nodes.e = {title:'Eee', hidden:true};
  diagram.rows[1].push('e');
  diagram.edges.push({from:'a', to:'c', kind:'https', hidden:true}, {from:'b', to:'e', kind:'https'});
  diagram.steps.push({id:'mix', edges:['a->c', 'b->e', 'a->b'], text:'Mixed'});
  const m = model(diagram), last = steps(m).pop();
  assert.deepEqual(last?.entries?.map(entry => entry.key), ['a->b']);
  assert.ok(!(columns(m) || []).includes('e'), 'a hidden node is not a column');
});

test('a step without edges or failures is a note over its nodes, else over its tone keys', () => {
  const notes = entries(model(hand())).filter(entry => entry.type === 'note');
  assert.deepEqual(notes.map(entry => [entry.number, entry.nodes, entry.nodeTitles]), [[4, ['d', 'a'], ['Dee', 'Ay']], [5, ['a'], ['Ay']]]);
});

test('a step with nothing to draw is one empty entry and keeps its number', () => {
  const diagram = hand();
  diagram.steps.splice(1, 0, {id:'pause', text:'Wait'});
  const m = model(diagram);
  assert.deepEqual(steps(m)[1]?.entries?.map(entry => entry.type), ['empty']);
  assert.deepEqual(steps(m).map(step => step.number), [1, 2, 3, 4, 5, 6, 7]);
});

test('checkout: imported nodes are columns in first-use order', () => {
  const m = model(checkout());
  assert.deepEqual(columns(m), ['client', 'platform::api', 'platform::store']);
  assert.deepEqual(columns(m, 'title'), ['Checkout client', 'API', 'Store']);
});

test('checkout: one group per path, titled with its label; the shared step is in each', () => {
  const m = model(checkout());
  assert.deepEqual(m?.groups?.map(g => [g.pathId, g.label]), [['success', 'Success'], ['failure', 'Storage failure']]);
  const rows = group => group ? group.steps.flatMap(step => step.entries.map(entry => brief(Object.assign({number:step.number}, entry)))) : null;
  assert.deepEqual(rows(m?.groups?.[0]), [[1, 'message', 'client', 'platform::api'], [2, 'message', 'platform::api', 'platform::store']]);
  assert.deepEqual(rows(m?.groups?.[1]), [[1, 'message', 'client', 'platform::api'], [2, 'blocked', 'platform::api', 'platform::store']]);
  assert.deepEqual(m?.groups?.map(g => g.steps[0].sourceIndex), [0, 0], 'request is source step 0 in both paths');
});

test('checkout: the imported edge is carried the same as the local edge and flagged imported', () => {
  const [local, imported] = model(checkout())?.groups?.[0]?.steps?.map(step => step.entries[0]) || [];
  assert.deepEqual([local?.imported, imported?.imported], [false, true]);
  assert.equal(imported?.label, 'Persist', 'the provider edge label is used');
  assert.deepEqual([imported?.type, imported?.edgeKind, imported?.ret, imported?.failure], [local?.type, local?.edgeKind, local?.ret, local?.failure]);
});

test('a step shared by paths is numbered by its position in each path', () => {
  const m = model(hand({paths:[
    {id:'long', label:'Long', steps:['fan', 'reply', 'done']},
    {id:'short', label:'Short', steps:['reply']}
  ]}));
  assert.deepEqual(m?.groups?.map(g => g.steps.find(step => step.sourceIndex === 1).number), [2, 1]);
});

test('pathId shows only that path, and columns come from its steps only', () => {
  const diagram = hand({paths:[
    {id:'long', label:'Long', steps:['fan', 'reply', 'done']},
    {id:'short', label:'Short', steps:['look']}
  ]});
  const m = model(diagram, {pathId:'short'});
  assert.deepEqual(m?.groups?.map(g => g.pathId), ['short']);
  assert.deepEqual(columns(m), ['d', 'a']);
});

/* #1480: each path's sequence diagram draws only the nodes that path uses. */
test('each group has its own columns: only that path\'s nodes, in first-use order within the path', () => {
  const m = model(hand({paths:[
    {id:'long', label:'Long', steps:['fan', 'reply', 'done']},
    {id:'short', label:'Short', steps:['look']},
    {id:'lost', label:'Lost', steps:['lost', 'warn']}
  ]}));
  assert.deepEqual(m?.groups?.map(g => Array.isArray(g.columns) ? g.columns.map(c => c.id) : null),
    [['a', 'b', 'c'], ['d', 'a'], ['c', 'd', 'a']]);
  assert.deepEqual(m?.groups?.[1]?.columns?.map(c => c.title), ['Dee', 'Ay']);
  assert.deepEqual(columns(m), ['a', 'b', 'c', 'd'], 'the top-level columns stay the union of all shown paths');
});

test('checkout: each path\'s columns hold only the nodes that path uses', () => {
  const m = model(checkout());
  assert.deepEqual(m?.groups?.map(g => Array.isArray(g.columns) ? g.columns.map(c => c.id) : null),
    [['client', 'platform::api', 'platform::store'], ['client', 'platform::api', 'platform::store']]);
});

test('a diagram without paths has one group', () => {
  const m = model(hand());
  assert.equal(m?.groups?.length, 1);
  assert.equal(m?.groups?.[0]?.steps?.length, 6);
});

test('step text and story time: reuses storyTimeSequence and storyTimeLabel, null when off', () => {
  const off = model(hand());
  assert.deepEqual(steps(off).map(step => step.text), ['Ask and forward', 'Reply', 'Enqueue lost', 'Look at Dee', 'Ay warns', 'Done']);
  assert.ok(steps(off).every(step => step.time === null));
  const diagram = hand({storyTime:{start:'2026-09-24T09:00:00', clock:'24h'}});
  diagram.steps[0].time = '+1s';
  diagram.steps[2].time = '+2m';
  const on = model(diagram);
  const story = C.storyTimeSequence(C.diagramForPath(diagram, 'happy'));
  assert.deepEqual(steps(on).map(step => step.time), diagram.steps.map((st, i) => ({
    step: st.time || null, label: C.storyTimeLabel(story.times[i], story.config)
  })));
});

test('the diagram is not changed', () => {
  const diagram = checkout(), before = JSON.stringify(diagram);
  // The model and the Markdown are built from this very diagram, then it is compared.
  assert.deepEqual(columns(model(diagram)), ['client', 'platform::api', 'platform::store']);
  assert.deepEqual(model(diagram, {pathId:'failure'})?.groups?.map(g => g.pathId), ['failure']);
  assert.equal(typeof markdown(diagram), 'string');
  assert.equal(JSON.stringify(diagram), before);
});

/* ---- code references and step link ---- */

const REPO = 'https://github.com/example/doorbell';
const SHA = '1111111111111111111111111111111111111111';
const ANCHOR = {start:'// press:start', end:'// press:end'};

test('code refs are listed: label fallback, codeUrl link, and a ref without a codeUrl is kept with url null', () => {
  const diagram = hand();
  diagram.steps[0].codeRefs = [
    {id:'doorbell.press', label:'Press handler', repository:REPO, path:'src/button.c', revision:SHA, anchor:ANCHOR, startLine:40, endLine:58, purpose:'Press is debounced'},
    {id:'chime.play', repository:REPO, path:'src/chime.c', revision:SHA, anchor:ANCHOR},
    {id:'no.revision', repository:REPO, path:'src/x.c', anchor:ANCHOR, startLine:7, purpose:'Not pinned'}
  ];
  const refs = steps(model(diagram))[0]?.codeRefs;
  assert.deepEqual(refs?.map(ref => [ref.label, ref.path, ref.startLine, ref.endLine, ref.purpose]), [
    ['Press handler', 'src/button.c', 40, 58, 'Press is debounced'],
    ['chime.play', 'src/chime.c', null, null, null],
    ['no.revision', 'src/x.c', 7, null, 'Not pinned']
  ]);
  assert.deepEqual(refs.map(ref => ref.url), [
    C.FlowCanon.codeUrl(diagram.steps[0].codeRefs[0]), C.FlowCanon.codeUrl(diagram.steps[0].codeRefs[1]), null
  ]);
  assert.match(refs[0].url, /^https:\/\/github\.com\/example\/doorbell\/blob\/1{40}\/src\/button\.c#L40-L58$/);
  assert.deepEqual(steps(model(diagram))[1]?.codeRefs, [], 'a step without codeRefs has none');
});

test('step link: an https link has a url; any other value is kept as plain text with url null', () => {
  const diagram = hand();
  diagram.steps[0].link = 'https://example.com/hld/doorbell#press';
  diagram.steps[1].link = 'javascript:alert(1)';
  diagram.steps[2].link = 'ftp://example.com/x';
  const m = model(diagram);
  assert.deepEqual(steps(m).slice(0, 4).map(step => step.link), [
    {text:'https://example.com/hld/doorbell#press', url:'https://example.com/hld/doorbell#press'},
    {text:'javascript:alert(1)', url:null},
    {text:'ftp://example.com/x', url:null},
    null
  ]);
});

/* ---- Markdown ("Copy as text") ---- */

test('Markdown: checkout with all paths, one heading per path', () => {
  assert.equal(markdown(checkout()), [
    '### Success',
    '1. Checkout client → API (HTTPS)',
    '   Submit checkout',
    '2. API → Store: Persist (HTTPS, imported)',
    '   Persist the order',
    '### Storage failure',
    '1. Checkout client → API (HTTPS)',
    '   Submit checkout',
    '2. API → Store: Persist (HTTPS, imported, blocked: not sent)',
    '   Storage unavailable',
    ''
  ].join('\n'));
});

test('Markdown: one path shown has no heading', () => {
  assert.equal(markdown(checkout(), {pathId:'failure'}), [
    '1. Checkout client → API (HTTPS)',
    '   Submit checkout',
    '2. API → Store: Persist (HTTPS, imported, blocked: not sent)',
    '   Storage unavailable',
    ''
  ].join('\n'));
});

test('Markdown: connections, time, text as written, code and source lines, tags, notes and empty steps', () => {
  const diagram = hand({storyTime:{start:'2026-09-24T09:00:00', clock:'24h'}});
  diagram.steps[0].time = '+1s';
  diagram.steps[0].text = 'Ask and forward\n- debounced\n- logged\n\n```js\nsend()\n```';
  diagram.steps[0].codeRefs = [
    {id:'doorbell.press', label:'Press handler', repository:REPO, path:'src/button.c', revision:SHA, anchor:ANCHOR, startLine:40, endLine:58, purpose:'Press is debounced'},
    {id:'chime.play', repository:REPO, path:'src/chime.c', revision:SHA, anchor:ANCHOR},
    {id:'no.revision', repository:REPO, path:'src/x.c', anchor:ANCHOR, startLine:7, purpose:'Not pinned'}
  ];
  diagram.steps[0].link = 'https://example.com/hld/doorbell#press';
  diagram.steps[1].link = 'javascript:alert(1)';
  diagram.steps.push({id:'pause', text:'Wait'});
  const story = C.storyTimeSequence(C.diagramForPath(diagram, 'happy'));
  const at = i => C.storyTimeLabel(story.times[i], story.config);
  const press = C.FlowCanon.codeUrl(diagram.steps[0].codeRefs[0]), chime = C.FlowCanon.codeUrl(diagram.steps[0].codeRefs[1]);
  assert.equal(markdown(diagram), [
    '1. Ay → Bee: Ask (HTTPS)',
    '   Bee → Cee (MQTT)',
    '   Time: +1s · ' + at(0),
    '   Ask and forward',
    '   - debounced',
    '   - logged',
    '',
    '   ```js',
    '   send()',
    '   ```',
    '   Code: [Press handler · src/button.c L40–58](' + press + ') — Press is debounced',
    '   Code: [chime.play · src/chime.c](' + chime + ')',
    '   Code: no.revision · src/x.c L7 — Not pinned',
    '   Source: https://example.com/hld/doorbell#press',
    '2. Cee → Bee: Reply (MQTT, response)',
    '   Time: ' + at(1),
    '   Reply',
    '   Source: javascript:alert(1)',
    '3. Cee → Dee: Enqueue (SQS, dropped: sent, never arrived)',
    '   Time: ' + at(2),
    '   Enqueue lost',
    '4. Note on Dee, Ay',
    '   Time: ' + at(3),
    '   Look at Dee',
    '5. Note on Ay',
    '   Time: ' + at(4),
    '   Ay warns',
    '6. Bee → Ay: Done (service call, response)',
    '   Time: ' + at(5),
    '   Done',
    '7. No connection or node',
    '   Time: ' + at(6),
    '   Wait',
    ''
  ].join('\n'));
});

/* ---- #1487 Show detail text: each path's step number and text ---- */

/* sequenceStepDetails(model) -> [{pathId, label, items: [{number, sourceIndex, text}]}]: one list
   per shown path in the model's order, one item per step of that path, the text read from the
   model's step (the source the Steps view and the Markdown use), '' for a step without text. */
function details(diagram, options){
  return typeof C.sequenceModel === 'function' && typeof C.sequenceStepDetails === 'function'
    ? plain(C.sequenceStepDetails(C.sequenceModel(diagram, options || {}))) : null;
}
const BRANCHED = [
  {id:'long', label:'Long', steps:['fan', 'reply', 'done']},
  {id:'warned', label:'Warned', steps:['fan', 'reply', 'warn']}
];

test('detail text: one list per shown path with each step\'s number and text; a step that differs by path gives each path its own text', () => {
  assert.deepEqual(details(hand({paths:BRANCHED})), [
    {pathId:'long', label:'Long', items:[{number:1, sourceIndex:0, text:'Ask and forward'}, {number:2, sourceIndex:1, text:'Reply'}, {number:3, sourceIndex:5, text:'Done'}]},
    {pathId:'warned', label:'Warned', items:[{number:1, sourceIndex:0, text:'Ask and forward'}, {number:2, sourceIndex:1, text:'Reply'}, {number:3, sourceIndex:4, text:'Ay warns'}]}
  ]);
});

test('detail text: the path filter gives only that path, and a step without text is kept with empty text', () => {
  const diagram = hand({paths:BRANCHED});
  delete diagram.steps[4].text;
  assert.deepEqual(details(diagram, {pathId:'warned'}), [
    {pathId:'warned', label:'Warned', items:[{number:1, sourceIndex:0, text:'Ask and forward'}, {number:2, sourceIndex:1, text:'Reply'}, {number:3, sourceIndex:4, text:''}]}
  ]);
});

test('detail text: the text is the model\'s step text, the same text the Markdown carries', () => {
  const diagram = hand({paths:BRANCHED}), m = C.sequenceModel ? C.sequenceModel(diagram, {}) : null;
  const fromModel = m ? m.groups.map(g => g.steps.map(step => [step.number, step.text])) : null;
  assert.deepEqual(details(diagram)?.map(list => list.items.map(item => [item.number, item.text])), fromModel);
  const text = markdown(diagram) || '';
  for (const list of details(diagram) || []) for (const item of list.items) assert.ok(text.includes('   ' + item.text), item.text + ' is in the Markdown');
});

test('detail text: on the doorbell example, step 3 differs between Connected and Offline retry', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../examples/live-status/live-status.spec.json'), 'utf8'));
  const page = C.normalize(raw);
  const lists = details(page.sections[0].diagram);
  assert.deepEqual(lists?.map(list => list.label), ['Connected', 'Offline retry']);
  const third = lists?.map(list => list.items.find(item => item.number === 3)?.text);
  assert.deepEqual(third, ['Firmware publishes a press event to the cloud.', 'Offline: the controller stores the event and retries when the link returns.']);
  assert.deepEqual(lists?.map(list => list.items.length), [6, 6]);
});
