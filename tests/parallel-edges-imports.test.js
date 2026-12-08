'use strict';
/* #1507 (epic #1501) parallel connections, phase 4: imports and Canon. Rulings (Chuck,
   2026-12-07): the first connection on a pair is `from->to`, a later one carries an `id` and is
   `from->to#id`; a plain `from->to` always names the connection without an id, across an
   import too. An importer can hide, override or add tracking to anything a provider exports,
   for every kind, so each imported parallel connection is handled on its own. Imported
   connections get the same treatment as local ones. Existing imports are unchanged (guard:
   tests/parallel-edges-imports-no-change.test.js). Workbench editing is desktop-only; these
   are headless command tests. Values made inside the vm context are compared as plain JSON.

   Contract matrix:
   | rule                                                                                  | test |
   |---------------------------------------------------------------------------------------|------|
   | a provider exports two connections on one pair; the importer gets both, each its own  | 1    |
   | the importer hides one (edges selection) and overrides/tracks the other               | 2    |
   | the importer overrides the label of one and adds tracking to each, on its own key     | 3    |
   | an overlay for a hidden or unknown tagged connection is refused like a plain one      | 4    |
   | a plain from->to across the import names the connection without an id                 | 5    |
   | a nested (namespaced) import keeps the #id on the right part of the key              | 6    |
   | a provider binding dropped on a tagged connection is reported on that connection      | 7    |
   | Workbench: tracking and a label override on a tagged imported connection use its key  | 8    |
   | Workbench: Connect beside an imported connection adds a local tagged connection       | 9    |
   | a local tagged connection beside an imported one resolves; a clashing id is refused   | 10   |
   | export a pair from a selection, import it, extract it to a detail and back            | 11   |
   | Canon entity index follows a step on a tagged connection                              | 12   |
   | a label edit's automatic id on a local connection skips ids imported ones use         | 13   |
   | re-pointing a local connection onto an imported pair keeps its id clear of theirs     | 13   |
   | the Connection id field refuses an imported connection's id, or dropping the id       | 14   |
   Tests 13 and 14 were added after the GREEN head (lead's request, review of #1510), so they
   have no red run of their own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const loader = require('../tools/source-loader.cjs');

function harness(){
  const c = {URL, TextEncoder};
  vm.createContext(c);
  vm.runInContext(loader.composeSources(['canon.js', 'validator.js', 'compatibility.js', 'workbench/source-edit.js',
    'workbench/targets.js', 'workbench/commands/common.js', 'workbench/commands/graph.js', 'workbench/commands/layout.js',
    'workbench/commands/topology.js', 'workbench/commands/document.js', 'workbench/commands/detail-mapping.js',
    'workbench/commands/extraction.js', 'workbench/io-model.js', 'workbench/session.js']), c);
  return c;
}
const c = harness();
const plain = value => JSON.parse(JSON.stringify(value));
const spec = (id, diagram) => ({page: {title: id, canon: {version: 1, id, kind: 'canonical', owner: 'group:default/test'}, sections: [{id: 'main', diagram}]}});
const d = raw => raw.page.sections[0].diagram;
const key = e => e.from + '->' + e.to + (e.id ? '#' + e.id : '');
const PAIR = 'shared::api->shared::store', TAGGED = PAIR + '#audit';

/* Provider: api -> store twice (the plain "Persist" and the tagged "audit"), plus a cache
   node with no connection, exported together as core. */
function provider(edges){
  return spec('provider', {nodes: {api: {title: 'API'}, store: {title: 'Store'}, cache: {title: 'Cache'}}, rows: [['api', 'store', 'cache']],
    edges: edges || [{from: 'api', to: 'store', label: 'Persist'}, {from: 'api', to: 'store', id: 'audit', label: 'Audit'}],
    topologyExports: {core: {nodes: ['api', 'store', 'cache'], edges: ['api->store', 'api->store#audit']}}});
}
function consumer(imp, steps){
  return spec('consumer', {nodes: {local: {title: 'Local'}}, rows: [['local']], edges: [{from: 'local', to: 'shared::api', label: 'Request'}],
    topologyImports: [Object.assign({spec: 'provider', export: 'core', as: 'shared'}, imp || {})],
    steps: steps || [{id: 'persist', edge: PAIR, text: 'Persist'}, {id: 'audit', edge: TAGGED, text: 'Audit'}], autoplay: false});
}
const context = (...specs) => ({version: 1, id: 'consumer', specs});
/* Resolve the consumer; a resolver error is the contract failing, so it is returned, not thrown. */
function resolve(cons, prov){
  try { return {raw: c.FlowTopology.resolveSource(cons, context(prov || provider(), cons))}; }
  catch (error) { return {error: error.message}; }
}
function resolved(cons, prov){
  const r = resolve(cons, prov);
  assert.equal(r.error, undefined, 'the consumer resolves: ' + r.error);
  return r.raw;
}
const imported = raw => plain(d(raw).edges).filter(e => e.from.startsWith('shared::') && e.to.startsWith('shared::'));
const findings = raw => plain(c.validate(c.normalize(raw)));

test('1 a provider exports two connections between the same nodes and the importer gets each one', () => {
  const out = resolved(consumer());
  assert.deepEqual(imported(out).map(key), [PAIR, TAGGED]);
  assert.deepEqual(imported(out).map(e => e.label), ['Persist', 'Audit']);
  assert.deepEqual(plain(d(out).topologyProvenance.imports[0].edges), [PAIR, TAGGED]);
  assert.deepEqual(findings(out).errors, [], 'the resolved consumer, whose steps name each connection, validates');
  assert.deepEqual(plain(c.FlowTopology.origin(d(out), 'edges', TAGGED)).as, 'shared');
  assert.equal(c.FlowTopology.origin(d(out), 'edges', 'local->shared::api'), undefined);
});

test('2 the importer hides one connection of the pair and overrides and tracks the other', () => {
  // Hide the plain one: only the tagged connection arrives, with its own override and tracking.
  let out = resolved(consumer({edges: ['api->store#audit'], edgeOverrides: {'api->store#audit': {label: 'Audit trail'}},
    edgeTracking: {'api->store#audit': {tickets: ['AUD-1']}}}, [{id: 'audit', edge: TAGGED, text: 'Audit'}]));
  assert.deepEqual(imported(out).map(key), [TAGGED]);
  assert.equal(imported(out)[0].label, 'Audit trail');
  assert.deepEqual(plain(imported(out)[0].tickets), ['AUD-1']);
  assert.deepEqual(plain(d(out).topologyProvenance.imports[0].edges), [TAGGED]);
  assert.deepEqual(findings(out).errors, []);
  // Hide the tagged one: only the plain connection arrives.
  out = resolved(consumer({edges: ['api->store'], edgeOverrides: {'api->store': {label: 'Save'}}, edgeTracking: {'api->store': {tickets: ['ORD-1']}}},
    [{id: 'persist', edge: PAIR, text: 'Persist'}]));
  assert.deepEqual(imported(out).map(key), [PAIR]);
  assert.equal(imported(out)[0].label, 'Save');
  assert.deepEqual(plain(imported(out)[0].tickets), ['ORD-1']);
  assert.deepEqual(findings(out).errors, []);
});

test('3 the importer overrides the label of one connection and adds tracking to each, on its own key', () => {
  const out = resolved(consumer({edgeOverrides: {'api->store#audit': {label: 'Audit trail'}, 'api->store': {labelDx: 12}},
    edgeTracking: {'api->store': {tickets: ['ORD-1']}, 'api->store#audit': {tickets: ['AUD-1'], prs: ['https://github.com/example/service/pull/7']}}}));
  const [first, second] = imported(out);
  assert.equal(key(first), PAIR);assert.equal(key(second), TAGGED);
  assert.equal(first.label, 'Persist', 'the plain connection keeps its provider label');
  assert.equal(first.labelDx, 12);assert.equal(second.labelDx, undefined, 'a plain key overrides only the plain connection');
  assert.equal(second.label, 'Audit trail');
  assert.deepEqual(plain(first.tickets), ['ORD-1']);assert.equal(first.prs, undefined);
  assert.deepEqual(plain(second.tickets), ['AUD-1']);assert.deepEqual(plain(second.prs), ['https://github.com/example/service/pull/7']);
  assert.deepEqual(findings(out).errors, []);
});

test('4 an overlay for a hidden or unknown tagged connection is refused like a plain one', () => {
  const hidden = resolve(consumer({edges: ['api->store'], edgeTracking: {'api->store#audit': {tickets: ['AUD-1']}}}, []));
  assert.match(String(hidden.error), /edgeTracking identity is not selected\/exported: api->store#audit/);
  const unknown = resolve(consumer({edgeOverrides: {'api->store#nope': {label: 'x'}}}, []));
  assert.match(String(unknown.error), /edgeOverrides identity is not selected\/exported: api->store#nope/);
  const missing = provider();d(missing).topologyExports.core.edges = ['api->store', 'api->store#nope'];
  assert.match(String(resolve(consumer({}, []), missing).error), /missing or ambiguous exported edge api->store#nope/);
  // Two connections without an id on one pair stay ambiguous to an export, as before.
  const twice = provider([{from: 'api', to: 'store'}, {from: 'api', to: 'store'}]);d(twice).topologyExports.core.edges = ['api->store'];
  assert.match(String(resolve(consumer({}, []), twice).error), /missing or ambiguous exported edge api->store/);
});

test('5 a plain from->to across the import names the connection without an id', () => {
  // The tagged connection is declared first; the plain key still selects the untagged one.
  const prov = provider([{from: 'api', to: 'store', id: 'audit', label: 'Audit'}, {from: 'api', to: 'store', label: 'Persist'}]);
  d(prov).topologyExports.core.edges = ['api->store'];
  let out = resolved(consumer({}, [{id: 'persist', edge: PAIR, text: 'Persist'}]), prov);
  assert.deepEqual(imported(out).map(e => [key(e), e.label]), [[PAIR, 'Persist']]);
  // An import of an export array takes every connection between its nodes, each one separately.
  out = resolved(consumer({export: ['core']}), prov);
  assert.deepEqual(imported(out).map(key).sort(), [PAIR, TAGGED]);
  assert.deepEqual(findings(out).errors, []);
});

test('6 a nested import keeps the #id on the connection end, after every namespace prefix', () => {
  const middle = spec('middle', {topologyImports: [{spec: 'provider', export: 'core', as: 'base'}],
    topologyExports: {all: {nodes: ['base::api', 'base::store'], edges: ['base::api->base::store', 'base::api->base::store#audit']}}});
  const outer = spec('consumer', {nodes: {local: {title: 'Local'}}, rows: [['local']],
    topologyImports: [{spec: 'middle', export: 'all', as: 'shared', edgeTracking: {'base::api->base::store#audit': {tickets: ['AUD-2']}},
      edgeOverrides: {'base::api->base::store#audit': {label: 'Nested audit'}}}],
    steps: [{id: 'audit', edge: 'shared::base::api->shared::base::store#audit', text: 'Audit'}], autoplay: false});
  let out;
  try { out = c.FlowTopology.resolveSource(outer, {version: 1, id: 'consumer', specs: [provider(), middle, outer]}); }
  catch (error) { assert.fail('the nested consumer resolves: ' + error.message); }
  const edges = plain(d(out).edges).map(key);
  assert.deepEqual(edges, ['shared::base::api->shared::base::store', 'shared::base::api->shared::base::store#audit']);
  const tagged = d(out).edges[1];
  assert.equal(tagged.label, 'Nested audit');assert.deepEqual(plain(tagged.tickets), ['AUD-2']);
  const nested = plain(d(out).topologyProvenance.imports).find(imp => imp.as === 'shared::base');
  assert.ok(nested, 'the nested provenance entry is kept');
  assert.deepEqual(nested.edges, edges);
  assert.deepEqual(findings(out).errors, []);
});

test('7 a provider binding dropped on a tagged connection is reported on that connection', () => {
  const prov = provider([{from: 'api', to: 'store', label: 'Persist'}, {from: 'api', to: 'store', id: 'audit', label: 'Audit', telemetry: {use: 'missing'}}]);
  const out = resolved(consumer(), prov);
  const warning = findings(out).warnings.find(w => /telemetry: provider "provider"/.test(w));
  assert.ok(warning, 'the dropped binding warns');
  const at = Number((/\.edges\[(\d+)\]\.telemetry: provider/.exec(warning) || [])[1]);
  assert.equal(key(plain(d(out).edges)[at] || {}), TAGGED, 'the warning names the tagged connection: ' + warning);
});

test('8 Workbench: tracking and a label override on a tagged imported connection use its provider-relative key', () => {
  const cons = consumer(), ctx = context(provider(), cons), text = JSON.stringify(cons, null, 2);
  const view = resolved(cons), index = d(view).edges.findIndex(e => key(e) === TAGGED);
  assert.equal(index, 2);
  const ticket = c.planTopologyTracking(text, cons, 0, 'edge', TAGGED, 'tickets', 'AUD-9', false, ctx, index);
  assert.equal(ticket.error, undefined, 'tracking a tagged imported connection: ' + ticket.error);
  let raw = JSON.parse(ticket.text);
  assert.deepEqual(d(raw).topologyImports[0].edgeTracking, {'api->store#audit': {tickets: ['AUD-9']}});
  assert.deepEqual(d(raw).edges, d(cons).edges, 'no local connection is written');
  const label = c.planEdgeLayout(ticket.text, raw, 0, index, TAGGED, {label: 'Audit trail'}, context(provider(), raw));
  assert.equal(label.error, undefined, 'a label override on a tagged imported connection: ' + label.error);
  raw = JSON.parse(label.text);
  assert.deepEqual(d(raw).topologyImports[0].edgeOverrides, {'api->store#audit': {label: 'Audit trail'}});
  const out = imported(resolved(raw));
  assert.deepEqual(out.map(e => [key(e), e.label, plain(e.tickets || [])]), [[PAIR, 'Persist', []], [TAGGED, 'Audit trail', ['AUD-9']]]);
  // The plain connection takes its own tracking under the plain key.
  const plainTicket = c.planTopologyTracking(label.text, raw, 0, 'edge', PAIR, 'tickets', 'ORD-9', false, context(provider(), raw), 1);
  assert.equal(plainTicket.error, undefined, plainTicket.error);
  assert.deepEqual(d(JSON.parse(plainTicket.text)).topologyImports[0].edgeTracking, {'api->store#audit': {tickets: ['AUD-9']}, 'api->store': {tickets: ['ORD-9']}});
});

test('9 Workbench: Connect beside an imported connection adds a local tagged connection', () => {
  // A provider with one plain connection: the importer's Connect adds a tagged one beside it.
  const prov = provider([{from: 'api', to: 'store', label: 'Persist'}]);d(prov).topologyExports.core.edges = ['api->store'];
  const cons = consumer({}, []), text = JSON.stringify(cons, null, 2), view = resolved(cons, prov);
  const plan = c.planAddEdgeBetween(text, cons, 0, 'shared::api', 'shared::store', view);
  assert.equal(plan.error, undefined, 'Connect beside an imported connection: ' + plan.error);
  const raw = JSON.parse(plan.text);
  assert.deepEqual(d(raw).edges[1], {from: 'shared::api', to: 'shared::store', id: '2', kind: 'int', label: 'describe the hop'});
  assert.deepEqual(d(raw).topologyImports, d(cons).topologyImports, 'the import is not touched');
  const out = resolved(raw, prov);
  assert.deepEqual(plain(d(out).edges).filter(e => e.from === 'shared::api' && e.to === 'shared::store').map(key).sort(), [PAIR, PAIR + '#2']);
  assert.deepEqual(plain(d(out).topologyProvenance.imports[0].edges), [PAIR], 'the local connection is not provider-owned');
  assert.deepEqual(findings(out).errors, []);
  // Beside an imported pair that already has a tagged connection, the automatic id skips it.
  const both = c.planAddEdgeBetween(text, cons, 0, 'shared::api', 'shared::store', resolved(cons));
  assert.equal(both.error, undefined, both.error);
  assert.equal(d(JSON.parse(both.text)).edges[1].id, '2');
  assert.match(c.planAddEdgeBetween(text, cons, 0, 'shared::api', 'shared::api', view).error, /same node/);
});

test('10 a local tagged connection beside an imported one resolves; an id the import uses is refused', () => {
  const cons = consumer({}, [{id: 'persist', edge: PAIR, text: 'Persist'}, {id: 'retry', edge: PAIR + '#retry', text: 'Retry'}]);
  d(cons).edges.push({from: 'shared::api', to: 'shared::store', id: 'retry', label: 'Retry'});
  const out = resolved(cons);
  assert.deepEqual(plain(d(out).edges).map(key), ['local->shared::api', PAIR + '#retry', PAIR, TAGGED]);
  assert.deepEqual(findings(out).errors, []);
  assert.equal(c.FlowTopology.origin(d(out), 'edges', PAIR + '#retry'), undefined, 'the local connection stays the consumer\'s');
  // The resolved snapshot protects the imported connections, not the local one beside them.
  const edited = plain(out);d(edited).edges[1].label = 'Retry later';
  assert.equal(c.FlowTopology.editError(out, edited), null);
  const provEdit = plain(out);d(provEdit).edges[3].label = 'Changed';
  assert.match(String(c.FlowTopology.editError(out, provEdit)), /read only/);
  // A local connection with the id an imported one has is a collision.
  const clash = consumer({}, []);d(clash).edges.push({from: 'shared::api', to: 'shared::store', id: 'audit'});
  assert.match(String(resolve(clash).error), /edge collision shared::api->shared::store#audit/);
});

test('11 export a pair from a selection, import it, extract it to a detail and back', () => {
  // The provider author exports both connections of the pair from a selection.
  const base = provider();delete d(base).topologyExports;
  const node = id => ({section: 0, kind: 'node', id}), edge = k => ({section: 0, kind: 'edge', key: k});
  const exported = c.planTopologyExport(JSON.stringify(base, null, 2), base,
    [node('api'), node('store'), node('cache'), edge('api->store'), edge('api->store#audit')], {name: 'core'}, null);
  assert.equal(exported.error, undefined, 'exporting both connections of a pair: ' + exported.error);
  const prov = JSON.parse(exported.text);
  assert.deepEqual(d(prov).topologyExports, {core: {nodes: ['api', 'store', 'cache'], edges: ['api->store', 'api->store#audit']}});
  // The importer adds it with tracking and an override on each connection.
  const cons = consumer({edgeTracking: {'api->store': {tickets: ['ORD-1']}, 'api->store#audit': {tickets: ['AUD-1']}},
    edgeOverrides: {'api->store#audit': {label: 'Audit trail'}}}, []);
  const ctx = context(prov, cons);
  assert.deepEqual(imported(resolved(cons, prov)).map(key), [PAIR, TAGGED]);
  // Local zoom on local, api and store: the pair and its overlays move to the detail; cache stays.
  const validate = raw => c.validate(c.normalize(c.FlowTopology.resolveSource(raw, ctx)));
  const plan = c.planExtractIndependentDiagram(JSON.stringify(cons, null, 2), cons, 0, ['local', 'shared::api', 'shared::store'],
    {mode: 'local', title: 'Domain'}, validate, ctx);
  assert.equal(plan.error, undefined, 'extracting the imported pair: ' + plan.error);
  const raw = JSON.parse(plan.text), parent = raw.page.sections[0].diagram, child = raw.page.sections[1].diagram;
  assert.deepEqual(child.topologyImports[0].nodes, ['api', 'store']);
  assert.deepEqual(child.topologyImports[0].edges, ['api->store', 'api->store#audit']);
  assert.deepEqual(child.topologyImports[0].edgeTracking, {'api->store': {tickets: ['ORD-1']}, 'api->store#audit': {tickets: ['AUD-1']}});
  assert.deepEqual(child.topologyImports[0].edgeOverrides, {'api->store#audit': {label: 'Audit trail'}});
  assert.deepEqual(parent.topologyImports[0].nodes, ['cache']);
  assert.deepEqual(parent.topologyImports[0].edges, []);
  assert.equal(parent.topologyImports[0].edgeTracking, undefined);
  // And back: the detail resolves to both connections, each with its own overlay.
  const out = c.FlowTopology.resolveSource(raw, ctx), detail = out.page.sections[1].diagram;
  const pair = plain(detail.edges).filter(e => e.from === 'shared::api' && e.to === 'shared::store');
  assert.deepEqual(pair.map(e => [key(e), e.label, plain(e.tickets)]), [[PAIR, 'Persist', ['ORD-1']], [TAGGED, 'Audit trail', ['AUD-1']]]);
  assert.deepEqual(plain(c.validate(c.normalize(out)).errors), []);
});

test('12 the Canon entity index follows a step on a tagged connection', async () => {
  const {buildEntityDiagramIndex, diagramsForEntity} = await import('../tools/canon/entity-diagrams.mjs');
  const ref = 'component:default/audit-store';
  const raw = spec('flow', {nodes: {api: {title: 'API'}, store: {title: 'Store', binding: {entityRef: ref}}, other: {title: 'Other'}},
    rows: [['api', 'store', 'other']], edges: [{from: 'api', to: 'other', label: 'Call'}, {from: 'other', to: 'store'}, {from: 'other', to: 'store', id: 'audit', label: 'Audit'}],
    steps: [{id: 'call', edge: 'api->other', text: 'Call'}, {id: 'audit', edge: 'other->store#audit', text: 'Audit'}], autoplay: false});
  const index = buildEntityDiagramIndex([raw], {publicBaseUrl: 'https://flows.example.test/view'});
  const found = diagramsForEntity(index, ref).diagrams[0];
  assert.ok(found, 'the bound node is indexed');
  assert.deepEqual(found.sections[0].paths.flatMap(p => p.steps.map(s => s.id)), ['audit'], 'the step on other->store#audit involves the store');
});

/* A consumer with a local tagged connection beside the imported api->store and api->store#audit. */
function besideImported(){
  const cons = consumer({}, [{id: 'local', edge: PAIR + '#2', text: 'Local'}]);
  d(cons).edges.push({from: 'shared::api', to: 'shared::store', id: '2', kind: 'int', label: 'describe the hop'});
  return cons;
}

test('13 a label edit on a local connection beside imported ones gets an automatic id they do not use', () => {
  const cons = besideImported(), text = JSON.stringify(cons, null, 2), view = resolved(cons);
  const plan = c.planSetEdgeLabel(text, cons, 0, 1, 'audit', view);
  assert.equal(plan.error, undefined, plan.error);
  const raw = JSON.parse(plan.text);
  assert.deepEqual(d(raw).edges[1], {from: 'shared::api', to: 'shared::store', id: 'audit-2', kind: 'int', label: 'audit'}, 'the automatic id skips the imported "audit"');
  assert.equal(d(raw).steps[0].edge, PAIR + '#audit-2', 'the step follows the id');
  const out = resolved(raw);
  assert.deepEqual(plain(d(out).edges).filter(e => e.from === 'shared::api' && e.to === 'shared::store').map(key).sort(), [PAIR, TAGGED, PAIR + '#audit-2'].sort());
  assert.deepEqual(findings(out).errors, []);
  // The review's case: label "Audit" beside the imported #audit resolves (ids are case-sensitive).
  const upper = c.planSetEdgeLabel(text, cons, 0, 1, 'Audit', view);
  assert.equal(upper.error, undefined, upper.error);
  assert.deepEqual(findings(resolved(JSON.parse(upper.text))).errors, []);
  // A label no imported connection uses still gives the plain automatic id.
  assert.equal(d(JSON.parse(c.planSetEdgeLabel(text, cons, 0, 1, 'retry', view).text)).edges[1].id, 'retry');
  // Re-pointing a local tagged connection onto the imported pair keeps its id clear of theirs.
  const moving = consumer({}, []);d(moving).nodes.other = {title: 'Other'};d(moving).rows = [['local', 'other']];
  d(moving).edges.push({from: 'other', to: 'shared::store', id: 'audit', label: 'audit'});
  const moved = c.planSetEdgeEndpoint(JSON.stringify(moving, null, 2), moving, 0, 1, 'from', 'shared::api', resolved(moving));
  assert.equal(moved.error, undefined, moved.error);
  const movedEdge = d(JSON.parse(moved.text)).edges[1];
  assert.equal(movedEdge.from, 'shared::api');assert.notEqual(movedEdge.id, 'audit');assert.ok(movedEdge.id, 'it keeps an id');
  assert.deepEqual(findings(resolved(JSON.parse(moved.text))).errors, []);
});

test('14 the Connection id field refuses an id an imported connection on the pair uses', () => {
  const cons = besideImported(), text = JSON.stringify(cons, null, 2), view = resolved(cons);
  assert.match(String(c.planSetEdgeId(text, cons, 0, 1, 'audit', view).error), /id "audit" is already used by an imported shared::api->shared::store connection/);
  assert.match(String(c.planSetEdgeId(text, cons, 0, 1, '', view).error), /already has an imported connection without an id/);
  const ok = c.planSetEdgeId(text, cons, 0, 1, 'retry', view);
  assert.equal(ok.error, undefined, ok.error);
  const raw = JSON.parse(ok.text);
  assert.equal(d(raw).edges[1].id, 'retry');assert.equal(d(raw).steps[0].edge, PAIR + '#retry');
  assert.deepEqual(findings(resolved(raw)).errors, []);
  // Local-only pairs are checked as before (no resolved diagram needed).
  const local = spec('consumer', {nodes: {a: {}, b: {}}, rows: [['a', 'b']], edges: [{from: 'a', to: 'b'}, {from: 'a', to: 'b', id: 'two'}, {from: 'a', to: 'b', id: 'three'}]});
  assert.match(String(c.planSetEdgeId(JSON.stringify(local), local, 0, 2, 'two').error), /already used by another a->b connection/);
});
