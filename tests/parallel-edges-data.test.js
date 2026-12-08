'use strict';
/* #1506 (epic #1501): parallel connections, phase 3: data on connections. Rulings (Chuck,
   2026-12-07): the first connection on a pair stays `from->to` everywhere; later ones carry an
   `id` and are `from->to#id`. Tickets, live status, metrics, wire contracts, trace spans, the
   compare highlight and board-sync key each connection with edgeKey (src/core/paths.js), so the
   two connections on one pair each carry their own data and a pair without ids keys exactly as
   before. Trace import keeps one connection per service pair (Chuck, 2026-12-08): a trace names
   a call only by its two services.

   Fixture: door -> cloud twice. The plain connection "publish event" (PE-1, Done) and the tagged
   one "fetch config" (id fetch, PE-2, Blocked), each with its own telemetry binding, JSON wire
   contract and send span. Steps: publish (door->cloud) and fetch (door->cloud#fetch).

   Contract matrix:
   | rule                                                                              | test |
   |-----------------------------------------------------------------------------------|------|
   | tracking: each step's direct carrier is its own connection, with its own tickets  | 1    |
   | tracking: a ticketFilter on the tagged step names the tagged connection's ticket  | 1    |
   | tracking: an untagged duplicate pair still yields both carriers (guard)           | 1    |
   | live status: the tagged step's state is its connection's; waiting is per key      | 2    |
   | wire contract: a section contract wire on the tagged connection binds to its step | 3    |
   | edge JSON contract: the plain connection of a tagged pair shows its payload       | 4    |
   | edge JSON contract: the tagged connection shows its own; step override by #id     | 4    |
   | edge JSON contract: an untagged duplicate pair still shows none (guard)           | 4    |
   | trace spans: each connection's declarations key by its own key; each step         | 5    |
   |   inherits its own connection's send span                                         |      |
   | validator: traceMatch nodeId on a tagged step names the receiving node 'cloud'    | 6    |
   | validator: traceScope skip on the tagged connection finds its declared span       | 6    |
   | validator: traceMatch on a tagged connection is named from->to#id                 | 6    |
   | canon: span errors and warnings name the tagged connection edges.from->to#id      | 7    |
   | telemetry: card preview, bindings, trace model and per-step metrics per key       | 8    |
   | compare highlight: a changed tagged connection highlights its own arrow           | 9    |
   | Workbench metrics editor: element keys, step carriers, target and remove          | 10   |
   | Workbench trace editor: the tagged connection's span is inherited by its step     | 11   |
   | trace import: two calls between one service pair stay one connection (ruling)     | 12   |
   | board-sync: a board edit on a tagged connection reaches it after a local relabel  | 13   | */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {entrypoint} = require('../tools/source-loader.cjs');

const S = {URL, console, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  document: {hidden: false, addEventListener(){}, removeEventListener(){}}};
vm.runInNewContext(entrypoint('standalone').body, S);
const W = {console, URL};
vm.runInNewContext(entrypoint('workbench').body, W);
const plain = value => JSON.parse(JSON.stringify(value));

const CALL = query => ({kind: 'call', signals: {rate: {grafana: query, unit: 'req/s'}}});
function edges(){
  return [
    {from: 'door', to: 'cloud', label: 'publish event', tickets: ['PE-1'], telemetry: CALL('sum(rate(publish_total[5m]))'),
      contract: {title: 'Publish payload', json: {event: 'press'}},
      trace: {spans: {publish: {serviceName: 'door', operation: 'publish', role: 'send'}}}},
    {from: 'door', to: 'cloud', id: 'fetch', label: 'fetch config', tickets: ['PE-2'], telemetry: CALL('sum(rate(fetch_total[5m]))'),
      contract: {title: 'Fetch payload', json: {config: 'v2'}},
      trace: {spans: {fetch: {serviceName: 'door', operation: 'fetch', role: 'send'}}}}
  ];
}
function diagram(patch){
  return Object.assign({nodes: {door: {title: 'Door'}, cloud: {title: 'Cloud'}}, rows: [['door', 'cloud']], edges: edges(),
    steps: [{id: 'publish', edge: 'door->cloud', text: 'The door publishes the press.'},
      {id: 'fetch', edge: 'door->cloud#fetch', text: 'The door fetches its config.'}]}, patch || {});
}
function spec(d, section){
  return {page: {title: 'Parallel connections data', tracking: {jira: {site: 'https://jira.test'}, telemetry: {grafana: {prometheus: 'prom-main'}, window: '24h'}},
    sections: [Object.assign({id: 'par', heading: 'Parallel connections', diagram: d || diagram()}, section || {})]}};
}
const MAP = {'PE-1': {state: 'done', title: 'Publish the event'}, 'PE-2': {state: 'blocked', title: 'Fetch the config'}};
const SAMPLES = {'door->cloud': {signals: {rate: {value: 10}}}, 'door->cloud#fetch': {signals: {rate: {value: 99}}}};
const page = raw => S.normalize(raw);
const section = p => S.sectionRecords(p)[0].section;
const ids = list => plain(list.map(c => c.id));

test('1 tracking: each step lights its own connection, with its own tickets; untagged duplicates as before', () => {
  const p = page(spec()), d = section(p).diagram, [publish, fetch] = d.steps;
  const direct = S.trackingStepCarriers(d, fetch, true);
  assert.deepEqual(ids(direct), ['door->cloud#fetch'], 'the tagged step lights the tagged connection');
  assert.equal(direct[0].value, d.edges[1], 'and its carrier is the tagged connection itself');
  assert.deepEqual(ids(S.trackingStepCarriers(d, publish, true)), ['door->cloud'], 'the plain step lights the plain connection only');
  assert.equal(S.trackingStepCarriers(d, publish, true)[0].value, d.edges[0]);
  assert.deepEqual(plain(S.trackingStepLitTickets(d, fetch, p)), ['PE-2']);
  assert.deepEqual(plain(S.trackingStepLitTickets(d, publish, p)), ['PE-1']);
  const filtered = Object.assign({}, fetch, {ticketFilter: ['PE-2']});
  assert.deepEqual(plain(S.trackingStepTicketFilter(d, filtered, p)), ['PE-2'], 'a filter on the tagged step names a ticket it lights');
  // Guard: a pair without ids keeps today's behaviour, both declarations carried under from->to.
  const twin = page(spec(diagram({edges: [{from: 'door', to: 'cloud', tickets: ['PE-1']}, {from: 'door', to: 'cloud', tickets: ['PE-2']}],
    steps: [{id: 'publish', edge: 'door->cloud'}]})));
  const td = section(twin).diagram;
  assert.deepEqual(ids(S.trackingStepCarriers(td, td.steps[0], true)), ['door->cloud', 'door->cloud']);
  assert.deepEqual(plain(S.trackingStepLitTickets(td, td.steps[0], twin)), ['PE-1', 'PE-2']);
});

test('2 live status: the tagged step reads its connection\'s state; waiting is keyed per connection', () => {
  const p = page(spec()), d = section(p).diagram, [publish, fetch] = d.steps;
  assert.equal(S.liveStatusStep(d, publish, MAP), 'done');
  assert.equal(S.liveStatusStep(d, fetch, MAP), 'blocked', 'the tagged step is its connection\'s Blocked');
  const waiting = S.liveStatusCarrierWaiting(d, MAP, {'PE-2': {tone: 'red', on: [{key: 'UP-9'}]}});
  assert.deepEqual(plain(waiting), {'door->cloud#fetch': {tone: 'red', keys: ['UP-9']}}, 'only the tagged connection waits, under its own key');
});

test('3 wire contract: a section contract wire on the tagged connection binds to its step', () => {
  const contract = {title: 'Fetch wire', fields: [{k: 'config', v: 'v2'}], wires: [{step: 'fetch', edge: 'door->cloud#fetch'}]};
  const p = page(spec(diagram(), {contracts: [contract]})), sec = section(p), [publish, fetch] = sec.diagram.steps;
  assert.equal(S.contractWireProblem(sec.diagram, {step: 'publish', edge: 'door->cloud'}), null, 'guard: the plain wire binds');
  assert.equal(S.contractWireProblem(sec.diagram, {step: 'fetch', edge: 'door->cloud#fetch'}), null, 'the tagged wire binds');
  assert.equal(S.contractWireProblem(sec.diagram, {step: 'fetch', edge: 'door->cloud'}), 'edge must be a declared edge used by this step');
  assert.deepEqual(plain(S.stepWireContracts(sec, fetch).map(w => w.edge)), ['door->cloud#fetch']);
  assert.deepEqual(plain(S.stepWireContracts(sec, publish).map(w => w.edge)), []);
});

test('4 edge JSON contracts: each connection of a tagged pair shows its own payload; untagged duplicates none', () => {
  const p = page(spec()), d = section(p).diagram, [publish, fetch] = d.steps;
  const shown = step => plain(S.edgeJsonContracts(d, step).map(c => [c.edge, c.jsonContract.title, c.overridden]));
  assert.deepEqual(shown(publish), [['door->cloud', 'Publish payload', false]], 'the plain connection of a tagged pair is no longer skipped');
  assert.deepEqual(shown(fetch), [['door->cloud#fetch', 'Fetch payload', false]]);
  const override = Object.assign({}, fetch, {contracts: {'door->cloud#fetch': {title: 'Fetch override', json: {config: 'v3'}}}});
  assert.deepEqual(shown(override), [['door->cloud#fetch', 'Fetch override', true]], 'a step override names the tagged connection');
  // Guard: two connections on a pair without ids have ambiguous ownership, as before.
  const twin = page(spec(diagram({edges: [{from: 'door', to: 'cloud', contract: {json: 1}}, {from: 'door', to: 'cloud', contract: {json: 2}}],
    steps: [{id: 'publish', edge: 'door->cloud'}]})));
  const td = section(twin).diagram;
  assert.deepEqual(plain(S.edgeJsonContracts(td, td.steps[0])), []);
});

const TRACE = {spans: [
  {id: 'p', parentId: null, serviceName: 'door', operation: 'publish', startMs: 0, durationMs: 5, attributes: {}, links: []},
  {id: 'f', parentId: null, serviceName: 'door', operation: 'fetch', startMs: 10, durationMs: 7, attributes: {}, links: []}]};

test('5 trace spans: each connection keys its declarations by its own key; each step inherits its own send span', () => {
  const d = section(page(spec())).diagram;
  const carriers = S.FlowTraceMatch.carrierSpans(d, TRACE);
  assert.deepEqual(plain(Object.keys(carriers.edges).sort()), ['door->cloud', 'door->cloud#fetch']);
  assert.deepEqual(plain(carriers.edges['door->cloud'].map(x => x.key)), ['publish']);
  assert.deepEqual(plain(carriers.edges['door->cloud#fetch'].map(x => x.key)), ['fetch']);
  const mapped = S.FlowTraceMatch.mapTrace(d, TRACE).steps;
  const byStep = Object.fromEntries(mapped.map(m => [m.stepId, [m.status, m.spans.map(s => s.id)]]));
  assert.deepEqual(plain(byStep), {publish: ['matched', ['p']], fetch: ['matched', ['f']]});
  const selector = S.FlowTraceMatch.effectiveSelector(d, d.steps[1], d.steps);
  assert.deepEqual(plain(selector.carriers), [{edge: 'door->cloud#fetch', spans: {fetch: {serviceName: 'door', operation: 'fetch', role: 'send'}}, receiver: {}}]);
  assert.deepEqual(plain(selector.inherits), ['door->cloud#fetch']);
});

const findings = raw => plain(S.validate(S.normalize(raw)));
const at = (list, prefix) => list.filter(w => w.startsWith(prefix));

test('6 validator: the tagged step and connection are read by their own key', () => {
  // traceMatch.nodeId 'cloud' is the receiving end of door->cloud#fetch: no warning.
  const receive = diagram();receive.steps[1].traceMatch = {serviceName: 'cloud', operation: 'receive', nodeId: 'cloud'};
  const v1 = findings(spec(receive));
  assert.deepEqual(v1.errors, []);
  assert.deepEqual(at(v1.warnings, 'sections[0].diagram.steps[1].traceMatch'), [], 'cloud is the receiving node of the tagged connection');
  // The sending end is named, and the receiving node is cloud.
  const send = diagram();send.steps[1].traceMatch = {serviceName: 'door', operation: 'fetch', nodeId: 'door'};
  assert.deepEqual(at(findings(spec(send)).warnings, 'sections[0].diagram.steps[1].traceMatch'),
    ["sections[0].diagram.steps[1].traceMatch.nodeId: 'door' is the sending end of edge door->cloud#fetch; connection times use the receiving node 'cloud'"]);
  // A traceScope skip on the tagged connection finds the span it declares.
  const scoped = diagram();scoped.steps[1].traceScope = {skip: {'door->cloud#fetch': ['fetch']}};
  const v3 = findings(spec(scoped));
  assert.deepEqual(at(v3.warnings, 'sections[0].diagram.steps[1].traceScope'), [], 'the tagged connection declares fetch');
  // traceMatch on the tagged connection itself is named by its own key.
  const carrier = diagram();carrier.edges[1].traceMatch = {serviceName: 'door', operation: 'fetch'};
  assert.deepEqual(at(findings(spec(carrier)).warnings, 'sections[0].diagram.edges[1].traceMatch'),
    ['sections[0].diagram.edges[1].traceMatch: traceMatch is read only from steps; this value on edge door->cloud#fetch is ignored. Put it on the step that lights this edge, or declare it under trace.spans.']);
});

test('7 canon: span errors and warnings name the tagged connection by its own key', () => {
  const bad = diagram();bad.edges[1].trace.spans.bad = {serviceName: 'door', operation: 'fetch', role: 'process'};
  const errors = plain(S.FlowCanon.traceCarrierErrors(spec(bad)));
  assert.ok(errors.length >= 1, 'guard: the bad span is reported: ' + JSON.stringify(errors));
  assert.ok(errors.every(e => e.startsWith('edges.door->cloud#fetch.trace.spans.bad: ')), 'the error names door->cloud#fetch: ' + JSON.stringify(errors));
  const op = diagram();op.edges[1].trace.spans.fetch.attributes = {'http.route': {near: '/config'}};
  const warnings = plain(S.FlowCanon.traceWarnings(spec(op)));
  assert.ok(warnings.length >= 1, 'guard: the malformed operator is reported: ' + JSON.stringify(warnings));
  assert.ok(warnings.every(w => w.startsWith('edges.door->cloud#fetch.trace.spans.fetch.attributes.http.route: ')), 'the warning names door->cloud#fetch: ' + JSON.stringify(warnings));
});

test('8 telemetry: cards, bindings, the trace model and per-step metrics read each connection by its own key', () => {
  const p = page(spec()), d = section(p).diagram;
  const preview = S.telemetryCardPreview(d, S.trackingTelemetry(p).templates);
  assert.deepEqual(plain(Object.keys(preview.map).sort()), ['door->cloud', 'door->cloud#fetch'], 'one card preview per connection');
  assert.deepEqual(plain(S.telemetryHoneycombBindings(p).map(b => b.id)), ['door->cloud', 'door->cloud#fetch'], 'one binding per connection');
  const exemplar = {spans: TRACE.spans.map(s => ({id: s.id, parentId: null, service: s.serviceName, name: s.operation, startMs: s.startMs, ms: s.durationMs, error: false, attributes: {}, links: []}))};
  const model = S.telemetryTraceModel(d, undefined, exemplar), row = id => model.rows.find(r => r.id === id);
  assert.equal(row('fetch').status, 'matched', 'the tagged step maps its own span');
  assert.equal(row('fetch').edgeIndex, 1, 'and annotates the tagged connection');
  assert.equal(row('publish').edgeIndex, 0);
  assert.ok(model.edges['door->cloud#fetch'], 'the tagged connection has its trace label row');
  const step = index => S.telemetryStepModel(d, index, undefined, p, {map: SAMPLES}, MAP, true);
  assert.equal(step(1).primary, 'door->cloud#fetch', 'the tagged step\'s primary carrier is its own connection');
  assert.equal(step(0).primary, 'door->cloud');
});

test('9 compare highlight: a changed tagged connection highlights its own Sequence arrow and Steps items', () => {
  const raw = spec(), selectors = [];
  const rec = mode => ({showViews: {active: () => true, state: () => ({mode})}, sectionEl: {querySelectorAll(sel){ selectors.push(sel); return []; }}});
  const entry = {kind: 'edge', cause: 'local', beforePath: 'sections[0].diagram.edges[1]', afterPath: 'sections[0].diagram.edges[1]'};
  S.compareAltItems(rec('sequence'), {kind: 'edge', key: 1}, entry, raw.page, 'after');
  S.compareAltItems(rec('steps'), {kind: 'edge', key: 1}, entry, raw.page, 'after');
  assert.deepEqual(selectors, ['g.seq-entry[data-seq-key="door->cloud#fetch"]', '.steps-view .steps-connection[data-seq-key="door->cloud#fetch"]']);
  selectors.length = 0;
  S.compareAltItems(rec('sequence'), {kind: 'edge', key: 0}, entry, raw.page, 'after');
  assert.deepEqual(selectors, ['g.seq-entry[data-seq-key="door->cloud"]'], 'guard: the plain connection keeps from->to');
});

test('10 Workbench metrics editor: each connection is its own element, lit by its own step, edited on its own', () => {
  const raw = spec(), text = JSON.stringify(raw, null, 2);
  const model = W.linksMetricsModel(text, raw);
  assert.equal(model.error, undefined);
  const edgesOf = model.elements.filter(e => e.kind === 'edge');
  assert.deepEqual(plain(edgesOf.map(e => [e.index, e.key])), [[0, 'door->cloud'], [1, 'door->cloud#fetch']]);
  const stepCarriers = index => plain(model.elements.find(e => e.kind === 'step' && e.index === index).carriers.map(c => c.key));
  assert.deepEqual(stepCarriers(1), ['door->cloud#fetch'], 'the tagged step lights the tagged connection');
  assert.deepEqual(stepCarriers(0), ['door->cloud']);
  const state = W.telemetryCarrierState(raw, {kind: 'edge', section: 0, index: 1});
  assert.equal(state.error, undefined);
  assert.equal(state.id, 'door->cloud#fetch');
  const plan = W.planLinksMetricsRemove(text, raw, {kind: 'edge', section: 0, index: 1, key: 'door->cloud#fetch'});
  assert.equal(plan.error, undefined, 'the tagged connection is found by its own key');
  const after = JSON.parse(plan.text).page.sections[0].diagram.edges;
  assert.equal(after[1].telemetry, undefined, 'the tagged connection loses its metrics');
  assert.deepEqual(after[0].telemetry, raw.page.sections[0].diagram.edges[0].telemetry, 'the plain one keeps its own');
});

test('11 Workbench trace editor: the tagged connection\'s declared span is inherited by its own step', () => {
  const raw = spec(), text = JSON.stringify(raw, null, 2);
  const model = W.linksTraceModel(text, raw);
  assert.equal(model.error, undefined);
  const edge = index => model.elements.find(e => e.kind === 'edge' && e.index === index);
  assert.deepEqual(plain(edge(1).declarations.map(x => [x.spanKey, x.inherited.map(i => i.index)])), [['fetch', [1]]]);
  assert.deepEqual(plain(edge(0).declarations.map(x => [x.spanKey, x.inherited.map(i => i.index)])), [['publish', [0]]]);
});

test('12 trace import keeps one connection per service pair (Chuck, 2026-12-08)', () => {
  const event = (id, parent, service, start, duration, name) => ({'trace.trace_id': 't1', 'trace.span_id': id, 'trace.parent_id': parent,
    'service.name': service, name, timestamp: start / 1000, duration_ms: duration});
  const out = W.traceToSpec([event('root', null, 'api', 0, 100, 'GET /order'), event('a', 'root', 'db', 10, 20, 'select order'),
    event('b', 'root', 'db', 40, 20, 'update order')]).spec;
  const d = out.page.blocks[0].diagram;
  assert.deepEqual(plain(d.edges.map(e => [e.from, e.to])), [['svc1', 'svc2']]);
  assert.ok(d.edges.every(e => !Object.prototype.hasOwnProperty.call(e, 'id')), 'the one connection has no id');
  assert.deepEqual(plain(d.steps.filter(s => s.edge).map(s => s.edge)), ['svc1->svc2', 'svc1->svc2']);
  assert.deepEqual(plain(W.validate(W.normalize(out)).errors), []);
});

test('13 board-sync: a board edit on the tagged connection reaches it when the local copy relabeled both', () => {
  const sync = require('../tools/board-sync.js');
  const base = () => { const s = spec(); s.page.editHistory = []; return s; };
  const local = base(), ld = local.page.sections[0].diagram;
  ld.edges[0].label = 'publish press';ld.edges[1].label = 'fetch settings';
  const live = base();live.page.sections[0].diagram.edges[1].tickets = ['PE-2', 'EX-1'];
  live.page.editHistory = [{at: '2026-12-08T09:00:00.000Z', by: {id: 'u_bo', name: 'Bo'},
    changes: [{op: 'add', ticket: 'EX-1', path: ['page', 'sections', 0, 'diagram', 'edges', 1], edge: ['door', 'cloud'], label: 'fetch config'}]}];
  const out = sync.pull(JSON.stringify(local, null, 2) + '\n', JSON.stringify(live, null, 2) + '\n');
  assert.deepEqual(plain(out.conflicts), [], 'the tagged connection is found by its key, not only its ends');
  assert.equal(out.status, 'merged');
  const after = JSON.parse(out.text).page.sections[0].diagram.edges;
  assert.deepEqual(plain(after.map(e => [e.label, e.tickets])), [['publish press', ['PE-1']], ['fetch settings', ['PE-2', 'EX-1']]]);
});
