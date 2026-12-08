'use strict';
/* #1502 (epic #1501): parallel connections, phase 1. More than one connection between the
   same two nodes in the same direction. Rulings (Chuck, 2026-12-07): the first connection on
   a pair stays `from->to` everywhere; later ones carry an optional `id` ([A-Za-z0-9_-]+,
   unique within the pair) and are referenced as `from->to#id`. A plain `from->to` names the
   pair's connection without an id. Pairs where no connection has an id behave exactly as
   before, including the "duplicate edge" warning (tests/parallel-edges-no-change.test.js
   guards every stored spec).

   One shared key function in src/core/paths.js: edgeKey(edge) -> 'from->to' or
   'from->to#id', and edgeIndexByKey(edges, key) -> the index of the connection a reference
   names, or -1.

   Contract matrix:
   | rule                                                                    | test |
   |-------------------------------------------------------------------------|------|
   | edgeKey: from->to without an id, from->to#id with one                   | 1    |
   | resolver: plain names the untagged connection, #id the tagged one       | 2    |
   | steps naming each connection resolve to different indexes               | 2    |
   | a plain connection and an #id connection on one pair are valid          | 3    |
   | edge, edges, failures, coinOffsets, contracts, packets accept #id       | 4    |
   | error: two connections without an id on a pair that has ids            | 5    |
   | error: two connections with the same id on one pair                     | 6    |
   | error: a reference names an id that does not exist (every field)        | 7    |
   | error: a malformed id                                                   | 8    |
   | a plain reference to a pair whose connections all have ids still warns  | 9    |
   | pairs without ids: today's duplicate warning text, no error (guard)     | 10   |
   | compatibility: flow.edge-ids detected only with an id; older viewers    | 11   |
   | Sequence model: each connection its own arrow with its own label        | 12   |
   | Steps / Copy as text name the right label                               | 12   |
   | Sequence: untagged duplicates keep today's first-declared label (guard) | 13   |
   | text view: a tagged connection is named by its id, touched by its step  | 14   |
   | text view: #2 ordinals stay for pairs without ids (guard)               | 15   | */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {composeSources} = require('../tools/source-loader.cjs');

const C = (() => {
  const c = {URL, TextEncoder};
  vm.createContext(c);
  vm.runInContext(composeSources(['compatibility.js', 'canon.js', 'validator.js', 'core/text-view.js', 'core/sequence.js']), c);
  return c;
})();
const plain = value => JSON.parse(JSON.stringify(value));
/* Null while the shared key functions do not exist, so each test fails on its own assertion. */
const edgeKey = edge => typeof C.edgeKey === 'function' ? C.edgeKey(edge) : null;
const edgeIndexByKey = (edges, key) => typeof C.edgeIndexByKey === 'function' ? C.edgeIndexByKey(edges, key) : null;

const DP = 'sections[0].diagram';
function diagram(patch){
  return Object.assign({
    nodes: {door: {title: 'Door'}, cloud: {title: 'Cloud'}, app: {title: 'App'}},
    rows: [['door', 'cloud', 'app']],
    edges: [
      {from: 'door', to: 'cloud', label: 'publish event'},
      {from: 'door', to: 'cloud', id: 'fetch', label: 'fetch config'},
      {from: 'cloud', to: 'app', label: 'notify'}
    ],
    steps: [
      {id: 'publish', edge: 'door->cloud', text: 'Publish the event.'},
      {id: 'fetch', edge: 'door->cloud#fetch', text: 'Fetch the config.'},
      {id: 'notify', edge: 'cloud->app', text: 'Notify the app.'}
    ]
  }, patch || {});
}
const spec = d => ({page: {title: 'Parallel connections', sections: [{id: 'par', heading: 'Parallel', diagram: d}]}});
const validate = d => plain(C.validate(C.normalize(spec(d))));
const withEdges = extra => diagram({edges: diagram().edges.concat(extra)});
const withSteps = steps => diagram({steps});

test('1 edgeKey is from->to without an id and from->to#id with one', () => {
  assert.equal(edgeKey({from: 'door', to: 'cloud'}), 'door->cloud');
  assert.equal(edgeKey({from: 'door', to: 'cloud', id: 'fetch'}), 'door->cloud#fetch');
  assert.equal(edgeKey({from: 'platform::api', to: 'client', id: 'order-2_b'}), 'platform::api->client#order-2_b');
});

test('2 a reference resolves to its own connection: plain to the untagged one, #id to the tagged one', () => {
  const d = diagram();
  assert.equal(edgeIndexByKey(d.edges, 'door->cloud'), 0);
  assert.equal(edgeIndexByKey(d.edges, 'door->cloud#fetch'), 1);
  assert.equal(edgeIndexByKey(d.edges, 'cloud->app'), 2);
  assert.equal(edgeIndexByKey(d.edges, 'door->cloud#nope'), -1);
  assert.equal(edgeIndexByKey(d.edges, 'cloud->door'), -1);
  /* stepKeys returns the vm context's Array; plain() compares values, not realms. */
  const resolved = d.steps.map(st => plain(C.stepKeys(st)).map(key => edgeIndexByKey(d.edges, key)));
  assert.deepEqual(resolved, [[0], [1], [2]], 'each step names a different connection');
});

test('3 a plain connection and an #id connection on the same pair are valid', () => {
  assert.deepEqual(validate(diagram()), {errors: [], warnings: []});
});

test('4 every step field that names a connection accepts from->to#id', () => {
  const v = validate(withSteps([
    {id: 'publish', edge: 'door->cloud'},
    {id: 'both', edges: ['door->cloud', 'door->cloud#fetch'],
      coinOffsets: {'door->cloud#fetch': {dx: 20, dy: -10}},
      contracts: {'door->cloud#fetch': {json: {config: 'v2'}}},
      packets: [{edge: 'door->cloud#fetch'}]},
    {id: 'lost', failures: {'door->cloud#fetch': 'dropped'}}
  ]));
  assert.deepEqual(v, {errors: [], warnings: []});
});

test('5 error: two connections without an id on a pair that has ids', () => {
  const v = validate(withEdges([{from: 'door', to: 'cloud', label: 'again'}]));
  assert.ok(v.errors.some(e => e.startsWith(DP + '.edges[3]: ') && e.includes('"door->cloud"') && e.includes('without an id')),
    'names the second untagged connection: ' + JSON.stringify(v.errors));
  assert.ok(!v.warnings.some(w => w.includes('duplicate edge')), 'the legacy warning is replaced by the error');
});

test('6 error: two connections with the same id on one pair', () => {
  const v = validate(withEdges([{from: 'door', to: 'cloud', id: 'fetch', label: 'fetch again'}]));
  assert.ok(v.errors.some(e => e.startsWith(DP + '.edges[3].id: ') && e.includes('duplicate id "fetch"') && e.includes('door->cloud')),
    'names the repeated id: ' + JSON.stringify(v.errors));
});

test('7 error: a reference names an id that does not exist, in every field that names a connection', () => {
  const bad = 'door->cloud#nope';
  const v = validate(withSteps([
    {id: 'one', edge: bad},
    {id: 'many', edges: ['door->cloud', bad], coinOffsets: {[bad]: {dx: 1, dy: 1}}, contracts: {[bad]: {json: {}}}, packets: [{edge: bad}]},
    {id: 'lost', failures: {[bad]: 'blocked'}}
  ]));
  const named = at => v.errors.some(e => e.startsWith(at) && e.includes('"' + bad + '" names no connection'));
  for (const at of [DP + '.steps[0]', DP + '.steps[1]', DP + '.steps[1].coinOffsets', DP + '.steps[1].contracts',
    DP + '.steps[1].packets[0]', DP + '.steps[2].failures'])
    assert.ok(named(at), at + ' reports the unknown id: ' + JSON.stringify(v.errors));
  assert.ok(v.errors.some(e => e.includes('"' + bad + '" names no connection') && e.includes('fetch')), 'the message lists the pair\'s ids');
});

test('8 error: a malformed id', () => {
  for (const id of ['has space', 'a#b', '', 5]){
    const v = validate(diagram({edges: [{from: 'door', to: 'cloud'}, {from: 'door', to: 'cloud', id}]}));
    assert.ok(v.errors.some(e => e.startsWith(DP + '.edges[1].id: ')), JSON.stringify(id) + ' is rejected: ' + JSON.stringify(v.errors));
  }
});

test('9 a plain reference to a pair whose connections all have ids names no connection and warns', () => {
  const v = validate(diagram({edges: [{from: 'door', to: 'cloud', id: 'publish'}, {from: 'door', to: 'cloud', id: 'fetch'}],
    steps: [{id: 'publish', edge: 'door->cloud'}, {id: 'fetch', edge: 'door->cloud#fetch'}]}));
  assert.deepEqual(v.errors, []);
  assert.ok(v.warnings.some(w => w.startsWith(DP + '.steps[0]: "door->cloud" matches no edge')), JSON.stringify(v.warnings));
});

const LEGACY_DUPLICATE = DP + '.edges[1]: duplicate edge "door->cloud" — the engine keys edges by from->to, so the second declaration ' +
  'overrides the first\'s animation and coin anchors; merge them into one edge or make one a return (swap from/to with ret:true)';
test('10 guard: pairs without ids keep today\'s duplicate warning and results', () => {
  const legacy = {edges: [{from: 'door', to: 'cloud', label: 'publish event'}, {from: 'door', to: 'cloud', label: 'fetch config'}],
    steps: [{id: 'publish', edge: 'door->cloud'}]};
  assert.deepEqual(validate(diagram(legacy)), {errors: [], warnings: [LEGACY_DUPLICATE]});
});

test('11 compatibility: flow.edge-ids is declared only when a connection has an id, and older viewers report it', () => {
  const F = C.FlowviewCompatibility, tagged = spec(diagram());
  assert.ok(F.features['flow.edge-ids'], 'the feature is registered');
  assert.ok(plain(F.detect(tagged)).includes('flow.edge-ids'));
  const untagged = spec(diagram({edges: [{from: 'door', to: 'cloud'}, {from: 'cloud', to: 'app'}], steps: [{edge: 'door->cloud'}]}));
  assert.ok(!plain(F.detect(untagged)).includes('flow.edge-ids'));
  const older = Object.assign({}, F.features);delete older['flow.edge-ids'];
  const result = F.check(F.stamp(tagged), {version: F.version, contract: '1', features: older});
  assert.ok(plain(result.missingFeatures).includes('flow.edge-ids'));
});

const model = d => plain(C.sequenceModel(d, {}));
const entries = m => m.groups.flatMap(group => group.steps.map(step => step.entries.map(e => [e.type, e.key, e.arrowLabel])));
test('12 Sequence and Steps: each connection is its own arrow with its own label', () => {
  const d = diagram();
  assert.deepEqual(entries(model(d)), [
    [['message', 'door->cloud', 'publish event']],
    [['message', 'door->cloud#fetch', 'fetch config']],
    [['message', 'cloud->app', 'notify']]]);
  const md = C.sequenceStepsMarkdown(C.sequenceModel(d, {}), C.resolveProtocols({})).split('\n');
  assert.ok(md.some(line => line.startsWith('1. Door → Cloud: publish event')), md.join('\n'));
  assert.ok(md.some(line => line.startsWith('2. Door → Cloud: fetch config')), md.join('\n'));
});

test('13 guard: untagged duplicates keep the first declared label in Sequence', () => {
  const d = diagram({edges: [{from: 'door', to: 'cloud', label: 'publish event'}, {from: 'door', to: 'cloud', label: 'fetch config'}],
    steps: [{id: 'publish', edge: 'door->cloud'}]});
  assert.deepEqual(entries(model(d)), [[['message', 'door->cloud', 'publish event']]]);
});

const flat = d => C.textViewFlat(C.textViewModel(spec(d))).split('\n');
test('14 text view: a tagged connection is named from->to#id and only its own step touches it', () => {
  const lines = flat(diagram());
  assert.deepEqual(lines.filter(l => l.startsWith('edge door->cloud')), [
    'edge door->cloud label publish event', 'edge door->cloud origin local',
    'edge door->cloud#fetch label fetch config', 'edge door->cloud#fetch origin local']);
  assert.deepEqual(lines.filter(l => / touches edge /.test(l)), [
    'step happy/1 touches edge door->cloud', 'step happy/2 touches edge door->cloud#fetch', 'step happy/3 touches edge cloud->app']);
});

test('15 guard: text view keeps #2 ordinals for pairs without ids', () => {
  const lines = flat(diagram({edges: [{from: 'door', to: 'cloud', label: 'publish event'}, {from: 'door', to: 'cloud', label: 'fetch config'}],
    steps: [{id: 'publish', edge: 'door->cloud'}]}));
  assert.deepEqual(lines.filter(l => l.startsWith('edge door->cloud')), [
    'edge door->cloud label publish event', 'edge door->cloud origin local',
    'edge door->cloud#2 label fetch config', 'edge door->cloud#2 origin local']);
});
