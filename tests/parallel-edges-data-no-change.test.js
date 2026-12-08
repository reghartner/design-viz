'use strict';
/* #1506 (epic #1501) guard: data on connections is purely additive. Every example and fixture
   spec produces exactly the keys and states it did on origin/main before phase 3: tracking
   carriers and tickets, live status step states, connection appearances and waiting, edge JSON
   and wire contracts, telemetry card and binding keys, and trace span carrier keys (compared by
   digest; see tests/helpers/edge-data-findings.cjs). Validation findings, the text view and the
   Sequence/Steps model are guarded by tests/parallel-edges-no-change.test.js. A spec whose file
   has changed since is skipped (its stored result no longer applies), and a spec added later is
   not in the list. The list is upstream's, so the guard is skipped in a checkout with a
   company/ overlay.

   Contract matrix:
   | rule                                                                     | test |
   |--------------------------------------------------------------------------|------|
   | every stored spec: same tracking, live, contract, telemetry, trace keys  | 1    |
   | the guard still covers most of the stored specs                          | 2    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers/spec-findings.cjs');
const D = require('./helpers/edge-data-findings.cjs');

const stored = JSON.parse(fs.readFileSync(D.BASELINE, 'utf8'));
const overlay = H.companyOverlay() && 'a company/ overlay changes panel types; the stored list is upstream\'s';
function current(){
  if (overlay) return [];
  const S = D.context(), out = [];
  for (const entry of stored){
    const file = path.join(H.ROOT, entry.file);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (H.sha(text) !== entry.sha256) continue;
    out.push({entry, now: Object.assign({file: entry.file, sha256: entry.sha256}, D.findings(S, JSON.parse(text)))});
  }
  return out;
}
const compared = current();

test('1 every example and fixture spec keys its data on connections exactly as on main', {skip: overlay}, () => {
  for (const {entry, now} of compared) assert.deepEqual(now, entry, entry.file + ' changed');
});

test('2 the guard still compares most of the stored specs', {skip: overlay}, () => {
  assert.ok(stored.length >= 100, 'the stored list holds every spec on main (' + stored.length + ')');
  assert.ok(compared.length >= stored.length * 0.75,
    'only ' + compared.length + ' of ' + stored.length + ' stored specs are unchanged; regenerate the list from main');
});
