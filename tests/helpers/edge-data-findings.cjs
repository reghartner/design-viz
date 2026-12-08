'use strict';
/* #1506 (epic #1501): what the data on connections makes of every spec in the repository, for
   the phase-3 "no change" guard (tests/parallel-edges-data-no-change.test.js). Phase 1's guard
   (tests/helpers/spec-findings.cjs) already covers validation, the text view and the
   Sequence/Steps model; this one covers the keys and states the data on connections produces.

   findings(S, raw), per section diagram, as digests (a change shows without storing the output):
   - tracking: each step's direct and broad carrier ids, lit tickets and ticket filter;
   - live: each step's live state and each connection's appearance with a fixed Jira map (every
     ticket of the spec, in key order, takes todo, active, testing, done, blocked in turn), and
     the carrier waiting map with every second ticket waiting;
   - contracts: each step's edge JSON contracts and section wire contracts, and the static ones;
   - telemetry: the card preview keys and the page's telemetry binding ids;
   - trace: the node and connection keys of the declared trace spans.

   The stored baseline (tests/fixtures/parallel-edges/data-baseline.json) was generated from
   origin/main (f7302f43) before any phase-3 product change:
     node -e "require('./tests/helpers/edge-data-findings.cjs').write()"
   Each entry keeps the file's SHA-256, so a spec that changes later on main is skipped by the
   guard instead of failing it. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {entrypoint} = require('../../tools/source-loader.cjs');
const H = require('./spec-findings.cjs');

const BASELINE = path.join(H.ROOT, 'tests/fixtures/parallel-edges/data-baseline.json');
const STATES = ['todo', 'active', 'testing', 'done', 'blocked'];

function context(){
  const S = {URL, console, AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    document: {hidden: false, addEventListener(){}, removeEventListener(){}}};
  vm.runInNewContext(entrypoint('standalone').body, S);
  return S;
}
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
function digest(fn){
  try { return H.sha(JSON.stringify(fn())); } catch (error) { return 'throws: ' + (error && error.message); }
}
function tickets(S, p){
  const keys = new Set();
  S.sectionRecords(p).forEach(r => {
    const d = isObject(r.section.diagram) ? r.section.diagram : null;if (!d) return;
    Object.keys(isObject(d.nodes) ? d.nodes : {}).forEach(id => S.trackingRefs(d.nodes[id]).tickets.forEach(k => keys.add(k)));
    (Array.isArray(d.edges) ? d.edges : []).forEach(e => S.trackingRefs(e).tickets.forEach(k => keys.add(k)));
  });
  return [...keys].sort();
}
function findings(S, raw){
  const p = S.normalize(raw), keys = tickets(S, p), map = {}, waiting = {};
  keys.forEach((key, i) => {
    map[key] = {state: STATES[i % STATES.length]};
    if (i % 2) waiting[key] = {tone: i % 4 === 1 ? 'red' : 'grey', on: [{key: 'UP-' + i}]};
  });
  const templates = S.trackingTelemetry(p).templates;
  const sections = S.sectionRecords(p).filter(r => isObject(r.section.diagram)).map(r => {
    const d = r.section.diagram, steps = Array.isArray(d.steps) ? d.steps : [], each = fn => steps.map(st => isObject(st) ? fn(st) : null);
    const ids = list => list.map(c => c.id);
    return {
      tracking: digest(() => each(st => [ids(S.trackingStepCarriers(d, st, true)), ids(S.trackingStepCarriers(d, st, false)),
        S.trackingStepLitTickets(d, st, p), S.trackingStepTicketFilter(d, st, p)])),
      live: digest(() => [each(st => S.liveStatusStep(d, st, map)), (Array.isArray(d.edges) ? d.edges : []).map(e => isObject(e) ? S.liveStatusEdgePresentation(e, map, true) : null),
        S.liveStatusCarrierWaiting(d, map, waiting)]),
      contracts: digest(() => [each(st => [S.edgeJsonContracts(d, st).map(c => [c.edge, c.overridden]), S.stepWireContracts(r.section, st, null).map(w => w.edge)]),
        S.edgeJsonContracts(d).map(c => c.edge)]),
      telemetry: digest(() => Object.keys(S.telemetryCardPreview(d, templates).map)),
      trace: digest(() => { const c = S.FlowTraceMatch.carrierSpans(d, {spans: []}); return [Object.keys(c.nodes), Object.keys(c.edges)]; })
    };
  });
  // Plain data: the guard compares with deepStrictEqual, which also compares prototypes, and the
  // section list is built from arrays of the vm context.
  return JSON.parse(JSON.stringify({sections, bindings: digest(() => S.telemetryHoneycombBindings(p).map(b => b.id))}));
}
function generate(){
  const S = context();
  return H.specFiles().map(({file, text, raw}) => Object.assign({file, sha256: H.sha(text)}, findings(S, raw)));
}
function write(){
  fs.mkdirSync(path.dirname(BASELINE), {recursive: true});
  const all = generate();
  fs.writeFileSync(BASELINE, JSON.stringify(all, null, 1) + '\n');
  return all.length;
}
module.exports = {BASELINE, context, findings, generate, write};
