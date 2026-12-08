'use strict';
/* #1507 (epic #1501) guard: imports and Canon with parallel connections are purely additive.
   Every stored Canon snapshot (each directory of specs with a page.canon.id, and the JS import
   fixtures) resolves exactly as it did on origin/main before phase 4: the same resolved specs
   (compared by digest), the same validation errors, warnings and notes on each resolved spec,
   the same compatibility features, or the same resolver error. The stored list was generated
   from main; see tests/helpers/import-topology-findings.cjs. A group whose files have changed
   since is skipped (its stored result no longer applies). The list is upstream's, so the guard
   is skipped in a checkout with a company/ overlay.

   Contract matrix:
   | rule                                                                           | test |
   |--------------------------------------------------------------------------------|------|
   | every stored snapshot: same resolved specs, findings and features (or error)   | 1    |
   | the guard still covers the stored snapshots, including examples/canon/topology | 2    | */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers/import-topology-findings.cjs');
const S = require('./helpers/spec-findings.cjs');

const stored = JSON.parse(fs.readFileSync(H.BASELINE, 'utf8'));
const overlay = S.companyOverlay() && 'a company/ overlay changes panel types; the stored list is upstream\'s';
function current(){
  if (overlay) return [];
  const C = H.context(), groups = new Map(H.groups().map(group => [group.group, group])), out = [];
  for (const entry of stored){
    const group = groups.get(entry.group);
    if (!group || JSON.stringify(group.files) !== JSON.stringify(entry.files)) continue;
    out.push({entry, now: H.findings(C, group)});
  }
  return out;
}
const compared = current();

test('1 every stored Canon snapshot resolves, validates and declares exactly as on main', {skip: overlay}, () => {
  for (const {entry, now} of compared) assert.deepEqual(now, entry, entry.group + ' changed');
});

test('2 the guard still compares the stored snapshots', {skip: overlay}, () => {
  assert.ok(stored.length >= 6, 'the stored list holds every snapshot on main (' + stored.length + ')');
  assert.ok(stored.some(entry => entry.group === 'examples/canon/topology' && entry.files.length >= 9), 'the topology examples are stored');
  assert.ok(compared.length >= stored.length * 0.75,
    'only ' + compared.length + ' of ' + stored.length + ' stored snapshots are unchanged; regenerate the list from main');
});
