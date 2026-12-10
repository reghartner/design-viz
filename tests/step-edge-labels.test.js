'use strict';
/* #1519 Step-level connection labels: a step renames a connection it lights, for that step
   only. Rulings (Chuck, 2026-12-09, in the issue): the step's name shows in the Sequence view,
   the Steps list and Copy as text, and on the diagram while that step plays; only connections
   the step lights (edge / edges, and a failure it marks) can be renamed. A key the step does
   not light is a validator warning and is ignored; an empty or non-string value is a warning
   and is ignored. Imported connections use the same keys the consumer's steps use.

   Contract matrix:
   | rule                                                                      | test |
   |---------------------------------------------------------------------------|------|
   | sequence model: the renaming step's entry uses the name (label/arrowLabel) | 1    |
   | sequence model: another step on the same connection keeps its label        | 1    |
   | Copy as text uses the step's name on that step only                        | 1    |
   | an unlabeled connection renamed: the name replaces "From → To"             | 2    |
   | a tagged parallel key from->to#id renames only that connection             | 3    |
   | an imported connection's key works like a local one                        | 4    |
   | a failure the step marks can be renamed                                    | 5    |
   | a key the step does not light warns and is ignored                         | 6    |
   | bad values (empty, blank, non-string, non-object field) warn, are ignored  | 7    |
   | stepEdgeLabels(step): only lit keys with non-empty strings                 | 8    |
   | compatibility: flow.step-edge-labels only with edgeLabels; older viewers   | 9    |
   | text view: the steps layout shows the step's name on its connection line   | 10   |
   | guard: the text view ledger lists each name (edgeLabels.<key> <name>)     | 10   |
   | Workbench: planStepEdgeLabel sets, replaces and clears (field removed)     | 11   |
   | Workbench: planStepEdgeLabel refuses a key the step does not light         | 11   |
   | Workbench: renaming a node / re-pointing rewrites edgeLabels keys          | 12   |
   | Workbench: deleting a connection or removing the hop drops its key         | 13   |
   | Specs without edgeLabels: see tests/step-edge-labels-no-change.test.js     | —    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers/spec-findings.cjs');
const commandContext = require('./workbench-command-context.cjs');

const C = H.context();
const B = commandContext(['graph', 'narrative']);
const plain = value => JSON.parse(JSON.stringify(value));
/* A function that does not exist yet fails its own assertion, not the whole file. */
const call = (ctx, name, ...args) => typeof ctx[name] === 'function' ? ctx[name](...args) : {error: name + ' is not defined'};
const TOPOLOGY = path.join(__dirname, '../examples/canon/topology');
const read = name => JSON.parse(fs.readFileSync(path.join(TOPOLOGY, name), 'utf8'));

function diagram(){
  return {
    nodes: {cam: {title: 'Camera'}, cloud: {title: 'Cloud'}, app: {title: 'App'}},
    rows: [['cam', 'cloud', 'app']],
    edges: [
      {from: 'cam', to: 'cloud', label: 'publish'},
      {from: 'cam', to: 'cloud', id: 'clip', label: 'upload'},
      {from: 'cloud', to: 'app'}
    ],
    steps: [
      {id: 'motion', edge: 'cam->cloud', edgeLabels: {'cam->cloud': 'motion event'}, text: 'Motion'},
      {id: 'again', edge: 'cam->cloud', text: 'Another event'},
      {id: 'clip', edges: ['cam->cloud#clip', 'cloud->app'], edgeLabels: {'cam->cloud#clip': 'clip upload', 'cloud->app': 'push'}, text: 'Clip'}
    ]
  };
}
const doc = d => ({page: {title: 'Step labels', sections: [{id: 's', heading: 'S', diagram: d}]}});
const page = d => C.normalize(doc(d));
const steps = d => {
  if (typeof C.sequenceModel !== 'function') return null;
  return plain(C.sequenceModel(page(d).sections[0].diagram, {})).groups[0].steps;
};
const entry = (d, stepIndex, key) => steps(d)[stepIndex].entries.find(e => e.key === key);
const markdown = d => {
  const p = page(d), m = C.sequenceModel(p.sections[0].diagram, {});
  return C.sequenceStepsMarkdown(m, C.resolveProtocols(p));
};
const warnings = d => plain(C.validate(page(d)).warnings);
const errors = d => plain(C.validate(page(d)).errors);

test('1 the renaming step uses its name; another step on the same connection keeps the label; Copy as text follows', () => {
  const d = diagram();
  assert.deepEqual(errors(d), []);
  const renamed = entry(d, 0, 'cam->cloud'), kept = entry(d, 1, 'cam->cloud');
  assert.equal(renamed.label, 'motion event');
  assert.equal(renamed.arrowLabel, 'motion event');
  assert.equal(kept.label, 'publish', 'a step that does not rename keeps the connection label');
  assert.equal(kept.arrowLabel, 'publish');
  const md = markdown(d).split('\n');
  assert.equal(md[0], '1. Camera → Cloud: motion event (service call)');
  assert.equal(md.find(line => line.startsWith('2. ')), '2. Camera → Cloud: publish (service call)');
});

test('2 an unlabeled connection takes the step name instead of "From → To"', () => {
  const d = diagram();
  const pushed = entry(d, 2, 'cloud->app');
  assert.equal(pushed.label, 'push');
  assert.equal(pushed.arrowLabel, 'push');
  const other = diagram();delete other.steps[2].edgeLabels['cloud->app'];
  assert.equal(entry(other, 2, 'cloud->app').arrowLabel, 'Cloud → App', 'guard: without a name the fallback stays');
});

test('3 a tagged parallel key renames only that connection', () => {
  const d = diagram();
  d.steps[2].edges = ['cam->cloud', 'cam->cloud#clip'];
  const both = steps(d)[2].entries;
  assert.equal(both.find(e => e.key === 'cam->cloud#clip').label, 'clip upload');
  assert.equal(both.find(e => e.key === 'cam->cloud').label, 'publish', 'the plain twin keeps its own label');
});

test('4 an imported connection is renamed with the key the consumer step uses', () => {
  const checkout = read('checkout.json');
  const persist = checkout.page.sections[0].diagram.steps.find(st => st.id === 'persist');
  persist.edgeLabels = {'platform::api->platform::store': 'write order'};
  const resolved = C.normalize(C.FlowTopology.materialize([checkout, read('platform.json')])[0]);
  assert.deepEqual(plain(C.validate(resolved).errors), []);
  assert.ok(!plain(C.validate(resolved).warnings).some(w => /edgeLabels/.test(w)), 'a lit imported key does not warn');
  assert.equal(typeof C.sequenceModel, 'function');
  const model = plain(C.sequenceModel(resolved.sections[0].diagram, {pathId: 'success'}));
  const imported = model.groups[0].steps.find(st => st.id === 'persist').entries[0];
  assert.equal(imported.imported, true);
  assert.equal(imported.label, 'write order');
  assert.equal(imported.arrowLabel, 'write order');
  const other = plain(C.sequenceModel(resolved.sections[0].diagram, {pathId: 'failure'}));
  assert.equal(other.groups[0].steps.find(st => st.id === 'unavailable').entries[0].label, 'Persist', 'another step keeps the provider label');
});

test('5 a failure the step marks can be renamed', () => {
  const d = diagram();
  d.steps[1] = {id: 'lost', failures: {'cam->cloud': 'dropped'}, edgeLabels: {'cam->cloud': 'lost event'}, text: 'Lost'};
  assert.ok(!warnings(d).some(w => /edgeLabels/.test(w)), 'a failure key is lit by the step');
  const lost = entry(d, 1, 'cam->cloud');
  assert.equal(lost.failure, 'dropped');
  assert.equal(lost.label, 'lost event');
});

test('6 a key the step does not light warns and is ignored', () => {
  const d = diagram();
  d.steps[1].edgeLabels = {'cloud->app': 'not mine'};
  const found = warnings(d).filter(w => /steps\[1\]\.edgeLabels/.test(w));
  assert.equal(found.length, 1, 'one warning: ' + JSON.stringify(warnings(d)));
  assert.match(found[0], /cloud->app/);
  assert.match(found[0], /ignored/);
  assert.deepEqual(errors(d), [], 'a warning, not an error');
  assert.equal(entry(d, 1, 'cam->cloud').label, 'publish');
  assert.equal(steps(d)[1].entries.length, 1, 'the ignored key adds no entry');
});

test('7 empty, blank and non-string names and a non-object field warn and are ignored', () => {
  const d = diagram();
  d.steps[2].edgeLabels = {'cam->cloud#clip': '', 'cloud->app': 42};
  d.steps[1].edgeLabels = {'cam->cloud': '   '};
  let found = warnings(d).filter(w => /edgeLabels/.test(w));
  assert.equal(found.length, 3, JSON.stringify(found));
  assert.ok(found.every(w => /ignored/.test(w)));
  assert.equal(entry(d, 2, 'cam->cloud#clip').label, 'upload');
  assert.equal(entry(d, 2, 'cloud->app').arrowLabel, 'Cloud → App');
  assert.equal(entry(d, 1, 'cam->cloud').label, 'publish');
  const list = diagram();list.steps[0].edgeLabels = ['motion event'];
  found = warnings(list).filter(w => /steps\[0\]\.edgeLabels/.test(w));
  assert.equal(found.length, 1, JSON.stringify(warnings(list)));
  assert.deepEqual(errors(list), []);
  assert.equal(entry(list, 0, 'cam->cloud').label, 'publish');
});

test('8 stepEdgeLabels keeps only lit keys with a non-empty string', () => {
  const st = {edges: ['a->b', 'b->c#x'], failures: {'c->d': 'blocked'},
    edgeLabels: {'a->b': 'one', 'b->c#x': 'two', 'c->d': 'three', 'x->y': 'unlit', 'b->c': 'wrong id', 'a->c': ''}};
  assert.deepEqual(plain(call(C, 'stepEdgeLabels', st)), {'a->b': 'one', 'b->c#x': 'two', 'c->d': 'three'});
  assert.deepEqual(plain(call(C, 'stepEdgeLabels', {edge: 'a->b'})), {});
  assert.deepEqual(plain(call(C, 'stepEdgeLabels', {edge: 'a->b', edgeLabels: 'nope'})), {});
});

test('9 compatibility: flow.step-edge-labels only with edgeLabels; older viewers report it', () => {
  const F = C.FlowviewCompatibility;
  assert.ok(F.features['flow.step-edge-labels'], 'the feature is registered');
  assert.ok(plain(F.detect(doc(diagram()))).includes('flow.step-edge-labels'));
  const none = diagram();none.steps.forEach(st => delete st.edgeLabels);
  assert.ok(!plain(F.detect(doc(none))).includes('flow.step-edge-labels'));
  const empty = diagram();empty.steps.forEach(st => { st.edgeLabels = {}; });
  assert.ok(!plain(F.detect(doc(empty))).includes('flow.step-edge-labels'), 'an empty map uses nothing');
  const older = Object.assign({}, F.features);delete older['flow.step-edge-labels'];
  const result = F.check(F.stamp(doc(diagram())), {version: F.version, contract: '1', features: older});
  assert.ok(plain(result.missingFeatures).includes('flow.step-edge-labels'));
});

test('10 the text view shows the step\'s name on the connection it renames', () => {
  const model = C.textViewModel(page(diagram()));
  const lines = C.textViewSteps(model).split('\n');
  const step1 = lines.slice(lines.findIndex(l => /^### 1\./.test(l)), lines.findIndex(l => /^### 2\./.test(l)));
  const step2 = lines.slice(lines.findIndex(l => /^### 2\./.test(l)), lines.findIndex(l => /^### 3\./.test(l)));
  const conn = block => block.find(l => l.startsWith('- edge `cam->cloud`'));
  assert.ok(conn(step1), step1.join('\n'));
  assert.match(conn(step1), /in this step: motion event/);
  assert.doesNotMatch(conn(step2), /in this step/, 'another step keeps the connection label only');
  // Guard (true on main too): the ledger keeps one line per name, as for any step field.
  const flat = String(C.textViewFlat(model)).split('\n');
  assert.ok(flat.includes('step happy/1 edgeLabels.cam->cloud motion event'), flat.filter(l => /happy\/1/.test(l)).join('\n'));
});

/* ---- Workbench planners ---- */
const state = d => {const raw = doc(d); return {raw, text: JSON.stringify(raw, null, 2)};};
const of = raw => raw.page.sections[0].diagram;
function apply(plan){
  assert.ok(plan && !plan.error, plan && plan.error);
  const raw = JSON.parse(plan.text);
  return {raw, text: plan.text, d: of(raw)};
}

test('11 planStepEdgeLabel sets, replaces and clears a lit connection\'s name; an unlit key is refused', () => {
  const s = state(diagram());
  let out = apply(call(B, 'planStepEdgeLabel', s.text, s.raw, 0, 1, 'cam->cloud', 'second event'));
  assert.deepEqual(out.d.steps[1].edgeLabels, {'cam->cloud': 'second event'});
  out = apply(call(B, 'planStepEdgeLabel', out.text, out.raw, 0, 1, 'cam->cloud', 'renamed'));
  assert.deepEqual(out.d.steps[1].edgeLabels, {'cam->cloud': 'renamed'});
  out = apply(call(B, 'planStepEdgeLabel', out.text, out.raw, 0, 1, 'cam->cloud', null));
  assert.equal(Object.prototype.hasOwnProperty.call(out.d.steps[1], 'edgeLabels'), false, 'clearing the last name removes the field');
  out = apply(call(B, 'planStepEdgeLabel', s.text, s.raw, 0, 2, 'cloud->app', ''));
  assert.deepEqual(out.d.steps[2].edgeLabels, {'cam->cloud#clip': 'clip upload'}, 'an empty value clears that key only');
  const refused = call(B, 'planStepEdgeLabel', s.text, s.raw, 0, 1, 'cloud->app', 'not mine');
  assert.ok(refused && refused.error, 'a key the step does not light is refused');
  assert.ok(!/not defined/.test(refused.error), refused.error);
});

test('12 renaming a node or re-pointing a connection rewrites edgeLabels keys', () => {
  const s = state(diagram());
  let out = apply(B.planRenameNode(s.text, s.raw, 0, 'cloud', 'hub'));
  assert.deepEqual(out.d.steps[0].edgeLabels, {'cam->hub': 'motion event'});
  assert.deepEqual(out.d.steps[2].edgeLabels, {'cam->hub#clip': 'clip upload', 'hub->app': 'push'});
  out = apply(B.planSetEdgeEndpoint(s.text, s.raw, 0, 2, 'to', 'cam'));
  assert.deepEqual(out.d.steps[2].edgeLabels, {'cam->cloud#clip': 'clip upload', 'cloud->cam': 'push'});
});

test('13 deleting a connection or removing the hop drops its name', () => {
  const s = state(diagram());
  let out = apply(B.planDeleteEdge(s.text, s.raw, 0, 2));
  assert.deepEqual(out.d.steps[2].edgeLabels, {'cam->cloud#clip': 'clip upload'});
  out = apply(B.planDeleteEdge(s.text, s.raw, 0, 0));
  assert.equal(Object.prototype.hasOwnProperty.call(out.d.steps[0], 'edgeLabels'), false);
  out = apply(B.planStepToggleHop(s.text, s.raw, 0, 2, 'cloud->app'));
  assert.deepEqual(out.d.steps[2].edgeLabels, {'cam->cloud#clip': 'clip upload'});
  out = apply(B.planStepToggleHop(s.text, s.raw, 0, 0, 'cam->cloud'));
  assert.equal(Object.prototype.hasOwnProperty.call(out.d.steps[0], 'edgeLabels'), false);
});
