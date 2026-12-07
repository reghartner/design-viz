'use strict';
/* #1502 (epic #1501) guard: parallel connections are purely additive. Every example and
   fixture spec validates exactly as it did on origin/main before phase 1: the same errors,
   warnings, notes, lint and compatibility features, and the same text view and
   Sequence/Steps model (compared by digest). The stored list was generated from main; see
   tests/helpers/spec-findings.cjs. A spec whose file has changed since is skipped (its
   stored result no longer applies), and a spec added later is not in the list. The list is
   upstream's, so the guard is skipped in a checkout with a company/ overlay
   (tests/company-overlay-fixture.test.js runs the suites in one).

   Contract matrix:
   | rule                                                                  | test |
   |-----------------------------------------------------------------------|------|
   | every stored spec: same errors, warnings, notes, lint, features       | 1    |
   | every stored spec: same text view and Sequence/Steps model            | 1    |
   | the guard still covers most of the stored specs                       | 2    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers/spec-findings.cjs');

const stored = JSON.parse(fs.readFileSync(H.BASELINE, 'utf8'));
const overlay = H.companyOverlay() && 'a company/ overlay changes panel types; the stored list is upstream\'s';
const C = H.context();
function current(){
  if (overlay) return [];
  const out = [];
  for (const entry of stored){
    const file = path.join(H.ROOT, entry.file);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (H.sha(text) !== entry.sha256) continue;
    out.push({entry, now: Object.assign({file: entry.file, sha256: entry.sha256}, H.findings(C, JSON.parse(text)))});
  }
  return out;
}
const compared = current();

test('1 every example and fixture spec validates, lints and reads exactly as on main', {skip: overlay}, () => {
  for (const {entry, now} of compared) assert.deepEqual(now, entry, entry.file + ' changed');
});

test('2 the guard still compares most of the stored specs', {skip: overlay}, () => {
  assert.ok(stored.length >= 100, 'the stored list holds every spec on main (' + stored.length + ')');
  assert.ok(compared.length >= stored.length * 0.75,
    'only ' + compared.length + ' of ' + stored.length + ' stored specs are unchanged; regenerate the list from main');
});
