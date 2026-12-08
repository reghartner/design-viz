'use strict';
/* #1505 (epic #1501): parallel connections, phase 2, Workbench and board editing. Phase 1
   (#1502) lets a pair of nodes carry a second connection: the first stays `from->to` with no
   id, a later one has an `id` and is referenced as `from->to#id`. Rulings (Chuck, 2026-12-07
   and 2026-12-08):
   - Connect from A to B when A->B already exists creates the new connection directly, with an
     automatic id: from its label (reduced to the characters an id allows), else "2", "3", …,
     unique among the connections between those two nodes. The author can edit it. The first
     connection stays untagged. Connect's placeholder label ("describe the hop") is not a label.
   - draw.io import and Mermaid flowchart import accept parallel connections: the first is
     plain, later ones get an id by the same rule. Catalog sync keeps one connection per pair.
   Decisions made here (reported in the PR): an automatic id follows the label while it is
   still the id the label rule gives; an id the author typed stays. Re-pointing a tagged
   connection to a pair without an untagged connection makes it that pair's plain connection;
   to a pair that has one, it keeps its id (or gets an automatic one if the id is taken). An
   untagged connection re-pointed onto a pair that already has ids gets an automatic id; onto a
   pair without ids it stays a plain duplicate, as today.

   Contract matrix:
   | rule                                                                          | test |
   |-------------------------------------------------------------------------------|------|
   | builderEdgeKey is from->to without an id and from->to#id with one              | 1    |
   | Connect on an existing pair adds a tagged connection "2", then "3"             | 2    |
   | Connect on a pair whose connections all have ids adds the plain connection     | 2    |
   | guard: Connect on a new pair, self-loops and unknown nodes behave as today     | 3    |
   | an automatic id follows the label (reduced, unique, number without a label)    | 4    |
   | step edge/edges/failures/contracts/coinOffsets follow an id change             | 4, 5 |
   | an id the author typed stays when the label changes                            | 4    |
   | Inspect id edit: set, rename, refuse malformed / taken / second untagged       | 5    |
   | re-point: to an empty pair drops the id; to an occupied pair keeps or picks one | 6    |
   | guard: re-pointing a plain connection onto a plain pair keeps today's duplicate | 6    |
   | rename a node keeps ids; every step reference follows                          | 7    |
   | delete the tagged one removes only its references; the plain one keeps its own | 8    |
   | delete a node removes both connections and their references                    | 8    |
   | step hop toggle and delivery outcome address the tagged connection             | 9    |
   | pair meaning: Add edge prefers a pair with no connection at all                | 10   |
   | pair meaning: catalog sync keeps one connection per pair                       | 10   |
   | draw.io import: later parallel connections get an id from the label            | 11   |
   | Mermaid flowchart import: later parallel connections get an id                 | 12   |
   | change summary names a tagged connection from->to#id                           | 13   |
   | board edit identity tells a tagged connection from its plain twin (guard: same) | 14   |
   | edit history names a tagged connection [from, to, id]; board-sync applies it   | 14   |
   | board-sync: a tagged connection relabeled locally (both of its pair) merges    | 14b  |
   | guard: plans on a spec without ids give exactly today's results                | 15   | */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readSource, composeSources, entrypoint} = require('../tools/source-loader.cjs');
const commandContext = require('./workbench-command-context.cjs');

const B = commandContext(['graph', 'narrative']);
const plain = value => JSON.parse(JSON.stringify(value));
/* A planner that does not exist yet fails its own assertion, not the whole file. */
const call = (name, ...args) => typeof B[name] === 'function' ? B[name](...args) : {error: name + ' is not defined'};

function diagram(){
  return {
    nodes: {a: {title: 'A'}, b: {title: 'B'}, c: {title: 'C'}},
    rows: [['a', 'b', 'c']],
    edges: [
      {from: 'a', to: 'b', label: 'publish'},
      {from: 'a', to: 'b', id: 'fetch', label: 'fetch config'},
      {from: 'c', to: 'b', label: 'reply'}
    ],
    steps: [
      {id: 'one', edge: 'a->b', text: 'Publish'},
      {id: 'two', edges: ['a->b#fetch', 'c->b'], failures: {'a->b#fetch': 'dropped'},
       contracts: {'a->b#fetch': {json: {n: 1}}}, coinOffsets: {'a->b#fetch': {dx: 4, dy: 6}}, text: 'Fetch'},
      {id: 'three', edge: 'c->b', text: 'Reply'}
    ]
  };
}
const doc = d => ({page: {title: 'Parallel', sections: [{id: 's', heading: 'S', diagram: d}]}});
const state = d => {const raw = doc(d); return {raw, text: JSON.stringify(raw, null, 2)};};
const of = raw => raw.page.sections[0].diagram;
function apply(plan){
  assert.ok(plan && !plan.error, plan && plan.error);
  const raw = JSON.parse(plan.text);
  return {raw, text: plan.text, d: of(raw)};
}
const errors = raw => plain(B.validate(B.normalize(raw)).errors);
const valid = raw => assert.deepEqual(errors(raw), []);
/* Every key a step uses for one connection, wherever it appears. */
const refs = st => [].concat(st.edge || [], st.edges || [], Object.keys(st.failures || {}), Object.keys(st.contracts || {}), Object.keys(st.coinOffsets || {}));

test('1 builderEdgeKey is from->to without an id and from->to#id with one', () => {
  assert.equal(B.builderEdgeKey({from: 'a', to: 'b'}), 'a->b');
  assert.equal(B.builderEdgeKey({from: 'a', to: 'b', id: 'fetch'}), 'a->b#fetch');
  assert.equal(B.builderEdgeKey({from: 'ns::a', to: 'b', id: 'x-2_y'}), 'ns::a->b#x-2_y');
  assert.equal(B.builderEdgeKey({from: 'a', to: 'b', id: ''}), 'a->b', 'an empty id is no id');
});

test('2 Connect on an existing pair adds a tagged connection; on an all-tagged pair, the plain one', () => {
  let s = state(diagram());
  let r = B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'b');
  let out = apply(r);
  assert.equal(out.d.edges.length, 4);
  assert.deepEqual(out.d.edges.slice(0, 3), diagram().edges, 'existing connections are untouched');
  assert.deepEqual(out.d.edges[3], {from: 'a', to: 'b', id: '2', kind: 'int', label: 'describe the hop'});
  assert.equal(r.index, 3);
  valid(out.raw);
  r = B.planAddEdgeBetween(out.text, out.raw, 0, 'a', 'b');out = apply(r);
  assert.equal(out.d.edges[4].id, '3', 'the next free number');
  valid(out.raw);
  // c->b has one plain connection: the new one is "2".
  out = apply(B.planAddEdgeBetween(s.text, s.raw, 0, 'c', 'b'));
  assert.equal(out.d.edges[3].id, '2');
  // A pair whose connections all have ids gets its plain connection first.
  const d = diagram();d.edges.splice(0, 1);d.steps[0] = {id: 'one', nodes: ['a'], text: 'Publish'};
  s = state(d);valid(s.raw);
  out = apply(B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'b'));
  assert.deepEqual(out.d.edges[3], {from: 'a', to: 'b', kind: 'int', label: 'describe the hop'});
  valid(out.raw);
});

test('3 guard: Connect on a new pair, self-loops and unknown nodes behave as today', () => {
  const d = diagram();d.edges = d.edges.map(({id, ...e}) => e).slice(0, 1);d.steps = [{edge: 'a->b', text: 'One'}];
  const s = state(d);
  const r = B.planAddEdgeBetween(s.text, s.raw, 0, 'b', 'c');
  assert.deepEqual(apply(r).d.edges, [{from: 'a', to: 'b', label: 'publish'}, {from: 'b', to: 'c', kind: 'int', label: 'describe the hop'}]);
  assert.equal(r.index, 1);
  assert.match(B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'a').error, /same node/);
  assert.match(B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'zz').error, /unknown node/);
});

test('4 an automatic id follows the label; an id the author typed stays', () => {
  let s = state(diagram());
  let out = apply(B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'b'));
  out = apply(B.planStepToggleHop(out.text, out.raw, 0, 2, 'a->b#2'));
  assert.deepEqual(refs(out.d.steps[2]).sort(), ['a->b#2', 'c->b']);
  out = apply(call('planSetEdgeLabel', out.text, out.raw, 0, 3, 'Fetch config, v2!'));
  assert.equal(out.d.edges[3].label, 'Fetch config, v2!');
  assert.equal(out.d.edges[3].id, 'Fetch-config-v2', 'reduced to letters, digits, _ and -');
  assert.deepEqual(refs(out.d.steps[2]).sort(), ['a->b#Fetch-config-v2', 'c->b']);
  assert.deepEqual(refs(out.d.steps[1]).sort(), ['a->b#fetch', 'a->b#fetch', 'a->b#fetch', 'a->b#fetch', 'c->b'], 'the other tagged connection is untouched');
  valid(out.raw);
  // Unique among the pair's connections: "fetch" is taken.
  out = apply(call('planSetEdgeLabel', out.text, out.raw, 0, 3, 'fetch'));
  assert.equal(out.d.edges[3].id, 'fetch-2');assert.ok(refs(out.d.steps[2]).includes('a->b#fetch-2'));
  // No usable label: a number.
  out = apply(call('planSetEdgeLabel', out.text, out.raw, 0, 3, null));
  assert.equal(out.d.edges[3].label, undefined);assert.equal(out.d.edges[3].id, '2');
  out = apply(call('planSetEdgeLabel', out.text, out.raw, 0, 3, '!!!'));
  assert.equal(out.d.edges[3].id, '2');assert.ok(refs(out.d.steps[2]).includes('a->b#2'));
  valid(out.raw);
  // "fetch" is not what "fetch config" gives, so it was typed: it stays.
  s = state(diagram());
  out = apply(call('planSetEdgeLabel', s.text, s.raw, 0, 1, 'load the config'));
  assert.equal(out.d.edges[1].id, 'fetch');assert.equal(out.d.edges[1].label, 'load the config');
  assert.deepEqual(out.d.steps, diagram().steps);
  // The plain connection never gains an id from its label.
  out = apply(call('planSetEdgeLabel', s.text, s.raw, 0, 0, 'publish v2'));
  assert.equal(out.d.edges[0].id, undefined);assert.equal(out.d.edges[0].label, 'publish v2');
  assert.deepEqual(out.d.steps, diagram().steps);
});

test('5 Inspect id edit sets and renames the id; step references follow; bad ids are refused', () => {
  const s = state(diagram());
  let out = apply(call('planSetEdgeId', s.text, s.raw, 0, 1, 'cfg'));
  assert.equal(out.d.edges[1].id, 'cfg');
  assert.deepEqual(out.d.steps[1], {id: 'two', edges: ['a->b#cfg', 'c->b'], failures: {'a->b#cfg': 'dropped'},
    contracts: {'a->b#cfg': {json: {n: 1}}}, coinOffsets: {'a->b#cfg': {dx: 4, dy: 6}}, text: 'Fetch'});
  assert.deepEqual(out.d.steps[0], diagram().steps[0]);
  valid(out.raw);
  // A label change no longer renames it.
  out = apply(call('planSetEdgeLabel', out.text, out.raw, 0, 1, 'cfg two'));
  assert.equal(out.d.edges[1].id, 'cfg');
  assert.match(call('planSetEdgeId', s.text, s.raw, 0, 1, 'bad id!').error || '', /letters, digits/);
  assert.match(call('planSetEdgeId', s.text, s.raw, 0, 1, 'a#b').error || '', /letters, digits/);
  const two = apply(B.planAddEdgeBetween(s.text, s.raw, 0, 'a', 'b'));
  assert.match(call('planSetEdgeId', two.text, two.raw, 0, 3, 'fetch').error || '', /already/);
  assert.match(call('planSetEdgeId', s.text, s.raw, 0, 1, null).error || '', /without an id/);
  // The only connection on its pair can take an id and give it back.
  out = apply(call('planSetEdgeId', s.text, s.raw, 0, 2, 'r1'));
  assert.equal(out.d.edges[2].id, 'r1');assert.equal(out.d.steps[2].edge, 'c->b#r1');assert.deepEqual(out.d.steps[1].edges, ['a->b#fetch', 'c->b#r1']);
  out = apply(call('planSetEdgeId', out.text, out.raw, 0, 2, null));
  assert.deepEqual(out.d, diagram());
});

test('6 re-pointing a connection keeps step references on it and keeps its pair valid', () => {
  const s = state(diagram());
  // a->b#fetch to a->c: no connection there, so it becomes a->c.
  let out = apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 1, 'to', 'c'));
  assert.deepEqual(out.d.edges[1], {from: 'a', to: 'c', label: 'fetch config'});
  assert.deepEqual(refs(out.d.steps[1]).sort(), ['a->c', 'a->c', 'a->c', 'a->c', 'c->b']);
  assert.equal(out.d.steps[0].edge, 'a->b');valid(out.raw);
  // a->b#fetch to c->b: c->b has its plain connection, so the id stays.
  out = apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 1, 'from', 'c'));
  assert.deepEqual(out.d.edges[1], {from: 'c', to: 'b', id: 'fetch', label: 'fetch config'});
  assert.deepEqual(out.d.steps[1].edges, ['c->b#fetch', 'c->b']);assert.deepEqual(Object.keys(out.d.steps[1].failures), ['c->b#fetch']);
  valid(out.raw);
  // The id is taken on the new pair: an automatic one from the label.
  const taken = diagram();taken.edges.push({from: 'c', to: 'b', id: 'fetch', label: 'other'});
  const t = state(taken);
  out = apply(B.planSetEdgeEndpoint(t.text, t.raw, 0, 1, 'from', 'c'));
  assert.equal(out.d.edges[1].id, 'fetch-config');assert.deepEqual(out.d.steps[1].edges, ['c->b#fetch-config', 'c->b']);valid(out.raw);
  // A plain connection moved onto a pair that has ids gets an automatic id.
  out = apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 2, 'from', 'a'));
  assert.deepEqual(out.d.edges[2], {from: 'a', to: 'b', id: 'reply', label: 'reply'});
  assert.equal(out.d.steps[2].edge, 'a->b#reply');assert.deepEqual(out.d.steps[1].edges, ['a->b#fetch', 'a->b#reply']);
  assert.equal(out.d.steps[0].edge, 'a->b');valid(out.raw);
});

test('6 guard: a plain connection re-pointed onto a plain pair is today\'s duplicate', () => {
  const d = {nodes: {a: {}, b: {}, c: {}}, rows: [['a', 'b', 'c']], edges: [{from: 'a', to: 'b'}, {from: 'c', to: 'b'}],
    steps: [{edge: 'a->b'}, {edge: 'c->b'}]};
  const s = state(d);
  const out = apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 1, 'from', 'a'));
  assert.deepEqual(out.d.edges, [{from: 'a', to: 'b'}, {from: 'a', to: 'b'}]);
  assert.deepEqual(out.d.steps, [{edge: 'a->b'}, {edge: 'a->b'}]);
});

test('7 renaming a node keeps ids and every step reference follows', () => {
  const s = state(diagram());
  const out = apply(B.planRenameNode(s.text, s.raw, 0, 'b', 'bee'));
  assert.deepEqual(out.d.edges.map(e => B.builderEdgeKey(e)), ['a->bee', 'a->bee#fetch', 'c->bee']);
  assert.equal(out.d.steps[0].edge, 'a->bee');
  assert.deepEqual(out.d.steps[1], {id: 'two', edges: ['a->bee#fetch', 'c->bee'], failures: {'a->bee#fetch': 'dropped'},
    contracts: {'a->bee#fetch': {json: {n: 1}}}, coinOffsets: {'a->bee#fetch': {dx: 4, dy: 6}}, text: 'Fetch'});
  assert.equal(out.d.steps[2].edge, 'c->bee');
  valid(out.raw);
});

test('8 deleting one of two connections removes only its own step references', () => {
  const s = state(diagram());
  let out = apply(B.planDeleteEdge(s.text, s.raw, 0, 1));
  assert.deepEqual(out.d.edges, [diagram().edges[0], diagram().edges[2]]);
  assert.equal(out.d.steps[0].edge, 'a->b');
  assert.deepEqual(refs(out.d.steps[1]), ['c->b']);
  valid(out.raw);
  out = apply(B.planDeleteEdge(s.text, s.raw, 0, 0));
  assert.equal(out.d.steps[0].edge, undefined, 'the plain connection\'s reference goes with it');
  assert.deepEqual(out.d.steps[1], diagram().steps[1], 'the tagged connection keeps its references');
  valid(out.raw);
  out = apply(B.planDeleteNode(s.text, s.raw, 0, 'a'));
  assert.deepEqual(out.d.edges, [diagram().edges[2]]);
  assert.equal(out.d.steps[0].edge, undefined);assert.deepEqual(refs(out.d.steps[1]), ['c->b']);
  valid(out.raw);
});

test('9 step hop toggle and delivery outcome address the tagged connection on its own', () => {
  const s = state(diagram());
  let out = apply(B.planStepToggleHop(s.text, s.raw, 0, 0, 'a->b#fetch'));
  assert.deepEqual(out.d.steps[0].edges, ['a->b', 'a->b#fetch']);
  out = apply(B.planStepToggleHop(out.text, out.raw, 0, 0, 'a->b'));
  assert.equal(out.d.steps[0].edge, 'a->b#fetch');assert.equal(out.d.steps[0].edges, undefined);
  out = apply(B.planStepToggleHop(s.text, s.raw, 0, 1, 'a->b#fetch'));
  assert.deepEqual(out.d.steps[1].edges || [out.d.steps[1].edge], ['c->b']);
  assert.equal(out.d.steps[1].failures, undefined);assert.equal(out.d.steps[1].contracts, undefined);assert.equal(out.d.steps[1].coinOffsets, undefined);
  out = apply(B.planStepCommunication(s.text, s.raw, 0, 1, 'a->b#fetch', 'delivered'));
  assert.equal(out.d.steps[1].failures, undefined);
  out = apply(B.planStepCommunication(s.text, s.raw, 0, 0, 'a->b#fetch', 'blocked'));
  assert.deepEqual(out.d.steps[0].failures, {'a->b#fetch': 'blocked'});
});

test('10 pair meaning: Add edge prefers an empty pair; catalog sync keeps one connection per pair', () => {
  const s = state({nodes: {a: {}, b: {}}, rows: [['a', 'b']], edges: [{from: 'a', to: 'b'}, {from: 'a', to: 'b', id: 'x'}]});
  const out = apply(B.planAddEdge(s.text, s.raw, 0));
  assert.deepEqual([out.d.edges[2].from, out.d.edges[2].to], ['b', 'a']);
  const W = {URL};vm.runInNewContext(entrypoint('workbench').body, W);
  const ref = name => 'component:default/' + name;
  const catalog = {version: 1, services: [
    {entityRef: ref('camera'), title: 'Camera', dependsOn: [ref('recording')], apis: []},
    {entityRef: ref('recording'), title: 'Recording', apis: []}]};
  const existing = {nodes: {cam: {title: 'Camera', binding: {entityRef: ref('camera')}}, rec: {title: 'Recording', binding: {entityRef: ref('recording')}}},
    rows: [['cam', 'rec']], edges: [{from: 'cam', to: 'rec', id: 'x', label: 'already'}], steps: []};
  const seed = plain(W.catalogGraphSeed(catalog, [ref('camera'), ref('recording')], true, existing));
  assert.equal(seed.edges, 0, 'the pair already has a connection');
  assert.deepEqual(seed.diagram.edges, existing.edges);
});

const IO = (() => {
  const c = {TextEncoder};vm.createContext(c);
  for (const name of ['validator.js', 'workbench/io-model.js', 'workbench/drawio-import.js']) vm.runInContext(readSource(name), c);
  return c;
})();

test('11 draw.io import accepts parallel connections: the first plain, later ones with an id', () => {
  const node = id => ({id, parent: '1', vertex: '1', label: id, geometry: {x: '10', y: '20', width: '120', height: '60'}});
  const edge = (id, label) => ({id, parent: '1', edge: '1', source: 'a', target: 'b', label});
  const cells = [{id: '0', label: ''}, {id: '1', parent: '0', label: ''}, node('a'), node('b'),
    edge('e1', 'Publish'), edge('e2', 'Fetch config'), edge('e3', 'Fetch config'), edge('e4', '')];
  let spec;
  assert.doesNotThrow(() => {spec = IO.drawioConvertPages([{name: 'Parallel', cells}]);});
  const edges = plain(spec.page.sections[0].diagram.edges);
  assert.deepEqual(edges.map(e => e.id), [undefined, 'Fetch-config', 'Fetch-config-2', '2']);
  assert.deepEqual(edges.map(e => e.label), ['Publish', 'Fetch config', 'Fetch config', '']);
  assert.deepEqual(plain(IO.validate(IO.normalize(spec)).errors), []);
});

test('12 Mermaid flowchart import accepts parallel connections with ids', () => {
  let spec;
  assert.doesNotThrow(() => {spec = IO.mermaidToSpec('flowchart LR\nA --> B\nA -->|fetch| B\nA --> B\nB --> A');});
  const edges = plain(spec.page.sections[0].diagram.edges);
  assert.deepEqual(edges.map(e => [e.from, e.to, e.id, e.label]),
    [['A', 'B', undefined, ''], ['A', 'B', 'fetch', 'fetch'], ['A', 'B', '2', ''], ['B', 'A', undefined, '']]);
  assert.deepEqual(plain(IO.validate(IO.normalize(spec)).errors), []);
});

const WB = (() => {const c = {URL};vm.runInNewContext(entrypoint('workbench').body, c);return c;})();

test('13 the change summary names a tagged connection from->to#id', () => {
  const before = {nodes: {a: {}, b: {}}, rows: [['a', 'b']], edges: [{from: 'a', to: 'b', kind: 'int'}]};
  const after = plain(before);after.edges.push({from: 'a', to: 'b', id: 'fetch', kind: 'int'});
  const found = plain(WB.diffSpecs(doc(before), doc(after)));
  assert.ok(found.some(f => f.kind === 'added' && f.text.includes('a->b#fetch')), JSON.stringify(found));
});

const BE = (() => {
  const c = {URL, TextEncoder};vm.createContext(c);
  vm.runInContext(composeSources(['canon.js', 'validator.js', 'workbench/source-edit.js', 'workbench/targets.js',
    'workbench/commands/common.js', 'workbench/commands/topology.js', 'viewer/board-edit.js']), c);
  return c;
})();
let sync = null, syncError = null;
try{sync = require('../tools/board-sync.js');}catch(error){syncError = error;}

test('14 board editing and board-sync tell a tagged connection from its plain twin', () => {
  // guard: the plain identity is today's
  assert.equal(BE.boardEditIdentity('edges', {from: 'a', to: 'b', label: 'sync'}), JSON.stringify(['a', 'b', 'sync']));
  assert.notEqual(BE.boardEditIdentity('edges', {from: 'a', to: 'b', id: 'fetch', label: 'sync'}),
    BE.boardEditIdentity('edges', {from: 'a', to: 'b', label: 'sync'}));
  // The edit history names a tagged connection [from, to, id].
  const history = change => ({page: {title: 'H', editHistory: [{at: '2026-12-08T10:00:00Z', by: {name: 'Bo'}, changes: [change]}],
    sections: [{diagram: {nodes: {a: {}, b: {}}, rows: [['a', 'b']], edges: [{from: 'a', to: 'b'}, {from: 'a', to: 'b', id: 'fetch'}]}}]}});
  const warned = raw => plain(BE.validate(BE.normalize(raw)).warnings).filter(w => /editHistory/.test(w));
  assert.deepEqual(warned(history({op: 'add', ticket: 'EX-1', edge: ['a', 'b', 'fetch']})), []);
  assert.deepEqual(warned(history({op: 'add', ticket: 'EX-1', edge: ['a', 'b']})), [], 'guard: [from, to] as today');
  assert.equal(warned(history({op: 'add', ticket: 'EX-1', edge: ['a', 'b', 'bad id']})).length, 1);
  // board-sync folds a board edit on the tagged connection into it, not into its twin.
  assert.ok(sync, 'tools/board-sync.js loads' + (syncError ? ': ' + syncError.message : ''));
  const local = {page: {title: 'Board', editHistory: [], tracking: {jira: {site: 'https://acme.atlassian.net'}}, sections: [{id: 'main', heading: 'Main', diagram: {
    nodes: {alpha: {title: 'Alpha'}, beta: {title: 'Beta'}}, rows: [['alpha', 'beta']],
    edges: [{from: 'alpha', to: 'beta', label: 'sync', tickets: ['CC-1']}, {from: 'alpha', to: 'beta', id: 'fetch', label: 'sync'}],
    steps: [{edge: 'alpha->beta'}, {edge: 'alpha->beta#fetch'}]}}]}};
  const entry = {at: '2026-12-08T10:00:00.000Z', by: {id: 'u_bo', name: 'Bo'}, changes: [{op: 'add', ticket: 'EX-1',
    path: ['page', 'sections', 0, 'diagram', 'edges', 1], edge: ['alpha', 'beta', 'fetch'], label: 'Alpha → Beta'}]};
  const live = plain(local);live.page.sections[0].diagram.edges[1].tickets = ['EX-1'];live.page.editHistory = [entry];
  const out = sync.pull(JSON.stringify(local, null, 2) + '\n', JSON.stringify(live, null, 2) + '\n');
  assert.equal(out.status, 'merged', JSON.stringify(out.conflicts));
  const edges = JSON.parse(out.text).page.sections[0].diagram.edges;
  assert.deepEqual(edges[1].tickets, ['EX-1']);assert.deepEqual(edges[0].tickets, ['CC-1']);
});

test('14b board-sync finds a tagged connection whose pair was relabeled locally (case from EDGEDATA, #1506)', () => {
  assert.ok(sync, 'tools/board-sync.js loads' + (syncError ? ': ' + syncError.message : ''));
  const base = {page: {title: 'Board', editHistory: [], tracking: {jira: {site: 'https://acme.atlassian.net'}}, sections: [{id: 'main', heading: 'Main', diagram: {
    nodes: {door: {title: 'Door'}, cloud: {title: 'Cloud'}}, rows: [['door', 'cloud']],
    edges: [{from: 'door', to: 'cloud', label: 'publish event'}, {from: 'door', to: 'cloud', id: 'fetch', label: 'fetch config'}],
    steps: [{edge: 'door->cloud'}, {edge: 'door->cloud#fetch'}]}}]}};
  const local = plain(base), ld = local.page.sections[0].diagram;
  ld.edges[0].label = 'publish press';ld.edges[1].label = 'fetch settings';
  for (const edge of [['door', 'cloud', 'fetch'], ['door', 'cloud']]){
    const entry = {at: '2026-12-08T10:00:00.000Z', by: {id: 'u_bo', name: 'Bo'}, changes: [{op: 'add', ticket: 'EX-1',
      path: ['page', 'sections', 0, 'diagram', 'edges', 1], edge, label: 'Door → Cloud'}]};
    const live = plain(base);live.page.sections[0].diagram.edges[1].tickets = ['EX-1'];live.page.editHistory = [entry];
    const out = sync.pull(JSON.stringify(local, null, 2) + '\n', JSON.stringify(live, null, 2) + '\n');
    assert.equal(out.status, 'merged', JSON.stringify(edge) + ' ' + JSON.stringify(out.conflicts));
    assert.deepEqual(JSON.parse(out.text).page.sections[0].diagram.edges.map(e => e.tickets), [undefined, ['EX-1']]);
  }
});

test('15 guard: plans on a spec without ids give exactly today\'s results', () => {
  const d = {nodes: {a: {}, b: {}, c: {}}, rows: [['a', 'b', 'c']], edges: [{from: 'a', to: 'b', label: 'one'}, {from: 'b', to: 'c'}],
    steps: [{edge: 'a->b', failures: {'a->b': 'dropped'}}, {edges: ['a->b', 'b->c'], coinOffsets: {'b->c': {dx: 1, dy: 1}}}]};
  const s = state(d);
  assert.deepEqual(apply(B.planRenameNode(s.text, s.raw, 0, 'b', 'x')).d,
    {nodes: {a: {}, x: {}, c: {}}, rows: [['a', 'x', 'c']], edges: [{from: 'a', to: 'x', label: 'one'}, {from: 'x', to: 'c'}],
      steps: [{edge: 'a->x', failures: {'a->x': 'dropped'}}, {edges: ['a->x', 'x->c'], coinOffsets: {'x->c': {dx: 1, dy: 1}}}]});
  assert.deepEqual(apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 1, 'to', 'a')).d.steps[1], {edges: ['a->b', 'b->a'], coinOffsets: {'b->a': {dx: 1, dy: 1}}});
  assert.deepEqual(apply(B.planDeleteEdge(s.text, s.raw, 0, 0)).d.steps, [{}, {edges: ['b->c'], coinOffsets: {'b->c': {dx: 1, dy: 1}}}]);
  assert.deepEqual(apply(B.planStepToggleHop(s.text, s.raw, 0, 0, 'b->c')).d.steps[0], {edge: 'b->c', failures: {'a->b': 'dropped'}});
});
