'use strict';
/* #1519 guard: step-level connection labels are purely additive. Every example and fixture
   spec without `edgeLabels` validates, lints and reads exactly as on main: the same errors,
   warnings, notes, lint and compatibility features, and the same text view and Sequence/Steps
   model ("Copy as text"), compared by digest. The stored list is the one
   tests/helpers/spec-findings.cjs writes; regenerated from main at 8ea72360 before any #1519
   product change, it was byte-identical to the stored file, so it is reused rather than copied.
   A spec whose file has changed since is skipped (its stored result no longer applies). The
   list is upstream's, so the guard is skipped in a checkout with a company/ overlay.

   Contract matrix:
   | rule                                                                  | test |
   |-----------------------------------------------------------------------|------|
   | no stored spec uses edgeLabels or declares flow.step-edge-labels       | 1    |
   | every stored spec: same errors, warnings, notes, lint, features        | 2    |
   | every stored spec: same text view and Sequence/Steps model             | 2    |
   | the guard still covers most of the stored specs                        | 3    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers/spec-findings.cjs');

const stored = JSON.parse(fs.readFileSync(H.BASELINE, 'utf8'));
const overlay = H.companyOverlay() && 'a company/ overlay changes panel types; the stored list is upstream\'s';
const C = H.context();
const compared = overlay ? [] : stored.map(entry => {
  const file = path.join(H.ROOT, entry.file);
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  if (H.sha(text) !== entry.sha256) return null;
  return {entry, text, now: Object.assign({file: entry.file, sha256: entry.sha256}, H.findings(C, JSON.parse(text)))};
}).filter(Boolean);

test('1 no stored spec uses edgeLabels, so none declares flow.step-edge-labels', {skip: overlay}, () => {
  for (const {entry, text, now} of compared){
    assert.ok(!/"edgeLabels"/.test(text), entry.file + ' uses edgeLabels; it does not belong in the no-change list');
    assert.ok(!now.features.includes('flow.step-edge-labels'), entry.file);
  }
});

test('2 every example and fixture spec validates, lints and reads exactly as on main', {skip: overlay}, () => {
  for (const {entry, now} of compared) assert.deepEqual(now, entry, entry.file + ' changed');
});

test('3 the guard still compares most of the stored specs', {skip: overlay}, () => {
  assert.ok(stored.length >= 100, 'the stored list holds every spec on main (' + stored.length + ')');
  assert.ok(compared.length >= stored.length * 0.75,
    'only ' + compared.length + ' of ' + stored.length + ' stored specs are unchanged; regenerate the list from main');
});
