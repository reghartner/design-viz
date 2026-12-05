'use strict';
/* #1479: live ticket status and metrics in the Sequence and Steps views (src/core/sequence.js).
   The live-status controller reads the board (viewStatus) and hands the views one plain status
   object; these pure helpers turn it into what a step shows and what "Copy as text" copies.

   status (null on a board with no tracking data, or while Live is off):
     {labels, nodes: {id: {state, tickets}}, edges: {'from->to': {state, tickets}},
      steps: {sourceIndex: [ticket key, ...]}, tickets: {key: {state, label, title, url}},
      metrics: null (Metrics overlay off) | {window, carriers: {id: {headline, rows: [{label, text}],
               verdict, verdictLabel, bucket, seal}}}}

   Contract matrix (issue #1479):
   | rule                                                                    | test |
   |-------------------------------------------------------------------------|------|
   | no status: no step status; Markdown exactly as #1477                     | 1    |
   | a step's tickets: in the order the controller gives, each once, details  | 2    |
   | a ticket with no entry reads "No status", no title, no link              | 2    |
   | Metrics off: no metric groups                                            | 3    |
   | Metrics on: connection groups first, then end nodes / note nodes, each   | 4    |
   |   carrier once; only carriers with metrics; edge named by its label, else |      |
   |   "From → To"; node by its title                                         |      |
   | Markdown: Tickets line (key linked when it has a URL, title, status)     | 5    |
   | Markdown: Metrics line only while Metrics is on (rows, verdict label)    | 5, 6 |
   | the helpers never edit the model or the status                           | 7    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {composeSources} = require('../tools/source-loader.cjs');

const plain = value => JSON.parse(JSON.stringify(value));
const C = (() => {
  const c = {URL, TextEncoder};
  vm.createContext(c);
  vm.runInContext(composeSources(['canon.js', 'validator.js']), c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/core/sequence.js'), 'utf8'), c);
  return c;
})();
/* Safe wrappers: null while a helper does not exist, so each test fails at RED on its own
   assertion (an expected/actual diff), not on a TypeError. */
function stepStatus(step, status){
  return typeof C.sequenceStepStatus === 'function' ? plain(C.sequenceStepStatus(step, status)) : undefined;
}
function markdown(diagram, status){
  return C.sequenceStepsMarkdown(C.sequenceModel(diagram, {}), C.resolveProtocols({}), status);
}

function diagram(){
  const page = C.normalize({page:{title:'Status fixture', sections:[{id:'s', heading:'S', diagram:{
    nodes:{a:{title:'Ay'}, b:{title:'Bee'}, c:{title:'Cee'}},
    rows:[['a', 'b', 'c']],
    edges:[{from:'a', to:'b', kind:'https', label:'Ask'}, {from:'b', to:'c', kind:'mqtt'}],
    steps:[{id:'s1', edge:'a->b', text:'Ask'}, {id:'s2', nodes:['c'], text:'Look'}, {id:'s3', edge:'b->c', text:'Forward'}]
  }}]}});
  assert.equal(C.validate(page).errors.length, 0, 'fixture is valid');
  return page.sections[0].diagram;
}
const LABELS = {todo:'To do', active:'In progress', testing:'Testing', done:'Done', blocked:'Blocked', missing:'Missing'};
function status(metrics){
  return {
    labels:LABELS,
    nodes:{a:{state:'done', tickets:['A-1']}, b:{state:'active', tickets:['B-1', 'A-1']}, c:{state:null, tickets:[]}},
    edges:{'a->b':{state:'done', tickets:['E-1']}, 'b->c':{state:null, tickets:[]}},
    steps:{0:['E-1', 'A-1', 'B-1'], 1:[], 2:['B-1', 'X-9']},
    tickets:{
      'E-1':{state:'done', label:'Done', title:'Edge work', url:'https://jira.test/browse/E-1'},
      'A-1':{state:'done', label:'Done', title:'Ay work', url:'https://jira.test/browse/A-1'},
      'B-1':{state:'active', label:'In progress', title:'', url:null}
    },
    metrics:metrics ? {window:'24h', carriers:{
      'a->b':{headline:'484 req/h', rows:[{label:'rate', text:'484 req/h'}], verdict:'proven', verdictLabel:'PROVEN', bucket:'proven', seal:'proven'},
      b:{headline:'12 req/h', rows:[{label:'rate', text:'12 req/h'}, {label:'errors', text:'1 req/h'}], verdict:'done-degraded', verdictLabel:'DONE · DEGRADED', bucket:'degraded', seal:'degraded'},
      c:{headline:'unobserved', rows:[{label:'rate', text:'unobserved'}], verdict:null, verdictLabel:'NO DATA', bucket:'neutral', seal:null}
    }} : null
  };
}
const modelSteps = d => C.sequenceModel(d, {}).groups.flatMap(group => group.steps);
const BASE = '1. Ay → Bee: Ask (HTTPS)\n   Ask\n2. Note on Cee\n   Look\n3. Bee → Cee (MQTT)\n   Forward\n';

test('1 no status: a step has no status, and the Markdown is exactly the #1477 Markdown', () => {
  const d = diagram(), [first] = modelSteps(d);
  assert.equal(stepStatus(first, null), null);
  assert.equal(markdown(d, null), BASE);
  assert.equal(markdown(d, undefined), BASE);
});

test('2 a step lists its tickets in the given order, each once, with state, label, title and link', () => {
  const d = diagram(), [first, , third] = modelSteps(d);
  assert.deepEqual((stepStatus(first, status(false)) || {}).tickets, [
    {key:'E-1', state:'done', label:'Done', title:'Edge work', url:'https://jira.test/browse/E-1'},
    {key:'A-1', state:'done', label:'Done', title:'Ay work', url:'https://jira.test/browse/A-1'},
    {key:'B-1', state:'active', label:'In progress', title:'', url:null}
  ]);
  // X-9 has no entry: no status, no title, no link.
  assert.deepEqual((stepStatus(third, status(false)) || {}).tickets, [
    {key:'B-1', state:'active', label:'In progress', title:'', url:null},
    {key:'X-9', state:null, label:'No status', title:'', url:null}
  ]);
});

test('3 Metrics off: no metric groups', () => {
  const d = diagram();
  // The outer array is built in the vm realm: plain() compares it by value only.
  assert.deepEqual(plain(modelSteps(d).map(step => (stepStatus(step, status(false)) || {}).metrics)), [[], [], []]);
});

test('4 Metrics on: the connection first, then its end nodes (or the note nodes), each once, only carriers with metrics', () => {
  const d = diagram(), brief = step => ((stepStatus(step, status(true)) || {}).metrics || null);
  const [first, second, third] = modelSteps(d);
  assert.deepEqual(brief(first), [
    {id:'a->b', name:'Ask', headline:'484 req/h', rows:[{label:'rate', text:'484 req/h'}], verdict:'proven', verdictLabel:'PROVEN', bucket:'proven', seal:'proven'},
    {id:'b', name:'Bee', headline:'12 req/h', rows:[{label:'rate', text:'12 req/h'}, {label:'errors', text:'1 req/h'}], verdict:'done-degraded', verdictLabel:'DONE · DEGRADED', bucket:'degraded', seal:'degraded'}
  ]);
  assert.deepEqual((brief(second) || []).map(group => [group.id, group.name]), [['c', 'Cee']]);
  // b->c carries no metrics and has no label: only its end nodes, which are named by title.
  assert.deepEqual((brief(third) || []).map(group => [group.id, group.name]), [['b', 'Bee'], ['c', 'Cee']]);
});

test('5 Markdown with status: a Tickets line under each step that has tickets; no Metrics line while Metrics is off', () => {
  assert.equal(markdown(diagram(), status(false)), [
    '1. Ay → Bee: Ask (HTTPS)',
    '   Tickets: [E-1](https://jira.test/browse/E-1) Edge work (Done); [A-1](https://jira.test/browse/A-1) Ay work (Done); B-1 (In progress)',
    '   Ask',
    '2. Note on Cee',
    '   Look',
    '3. Bee → Cee (MQTT)',
    '   Tickets: B-1 (In progress); X-9 (No status)',
    '   Forward',
    ''
  ].join('\n'));
});

test('6 Markdown with Metrics on: a Metrics line with each carrier\'s values and verdict label', () => {
  assert.equal(markdown(diagram(), status(true)), [
    '1. Ay → Bee: Ask (HTTPS)',
    '   Tickets: [E-1](https://jira.test/browse/E-1) Edge work (Done); [A-1](https://jira.test/browse/A-1) Ay work (Done); B-1 (In progress)',
    '   Metrics: Ask: rate 484 req/h (PROVEN); Bee: rate 12 req/h · errors 1 req/h (DONE · DEGRADED)',
    '   Ask',
    '2. Note on Cee',
    '   Metrics: Cee: rate unobserved (NO DATA)',
    '   Look',
    '3. Bee → Cee (MQTT)',
    '   Tickets: B-1 (In progress); X-9 (No status)',
    '   Metrics: Bee: rate 12 req/h · errors 1 req/h (DONE · DEGRADED); Cee: rate unobserved (NO DATA)',
    '   Forward',
    ''
  ].join('\n'));
});

test('7 the helpers never edit the model or the status', () => {
  const d = diagram(), model = C.sequenceModel(d, {}), value = status(true);
  const before = [JSON.stringify(model), JSON.stringify(value)];
  model.groups.forEach(group => group.steps.forEach(step => stepStatus(step, value)));
  C.sequenceStepsMarkdown(model, C.resolveProtocols({}), value);
  assert.deepEqual([JSON.stringify(model), JSON.stringify(value)], before);
});
