'use strict';
/* #1507 (epic #1501): what every stored Canon snapshot resolves to, for the phase-4 "no change"
   guard (tests/parallel-edges-imports-no-change.test.js).

   groups() collects every JSON spec with a page.canon.id under examples/, src/starters/,
   tests/fixtures/ and tools/browser-tests/fixtures/, one group per directory (a directory is
   one snapshot, as examples/canon/topology is), plus the JS import fixtures listed in
   FIXTURES. findings(C, group) resolves the group with FlowTopology.materialize and keeps a
   digest of the resolved specs, each resolved spec's validation findings (errors, warnings,
   notes) and its compatibility features; a group that does not resolve keeps the error.

   The stored baseline (tests/fixtures/parallel-edges/import-baseline.json) was generated from
   origin/main 570e76c6 before any phase-4 product change:
     node -e "require('./tests/helpers/import-topology-findings.cjs').write()"
   Each group keeps its files' SHA-256, so a group whose files change later on main is
   skipped by the guard instead of failing it. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {composeSources} = require('../../tools/source-loader.cjs');

const ROOT = path.join(__dirname, '../..');
const DIRS = ['examples', 'src/starters', 'tests/fixtures', 'tools/browser-tests/fixtures'];
const FIXTURES = ['tests/fixtures/design-review-imports.cjs'];
const BASELINE = path.join(ROOT, 'tests/fixtures/parallel-edges/import-baseline.json');

function context(){
  const C = {URL, TextEncoder};
  vm.createContext(C);
  vm.runInContext(composeSources(['canon.js', 'validator.js', 'compatibility.js']), C);
  return C;
}
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
function walk(dir, out){
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)){
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.json')) out.push(full);
  }
  return out;
}
function groups(){
  const byDir = new Map();
  for (const dir of DIRS) for (const file of walk(path.join(ROOT, dir), [])){
    const text = fs.readFileSync(file, 'utf8');
    let raw;
    try { raw = JSON.parse(text); } catch { continue; }
    if (!isObject(raw) || !isObject(raw.page) || !isObject(raw.page.canon) || typeof raw.page.canon.id !== 'string') continue;
    const rel = path.relative(ROOT, file).split(path.sep).join('/'), group = path.posix.dirname(rel);
    if (!byDir.has(group)) byDir.set(group, {group, files: [], specs: []});
    byDir.get(group).files.push({file: rel, sha256: sha(text)});
    byDir.get(group).specs.push(raw);
  }
  const out = Array.from(byDir.values());
  for (const rel of FIXTURES){
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    out.push({group: rel, files: [{file: rel, sha256: sha(fs.readFileSync(file, 'utf8'))}], specs: require(file)()});
  }
  return out;
}
function findings(C, group){
  const out = {group: group.group, files: group.files};
  let resolved;
  try { resolved = C.FlowTopology.materialize(group.specs); }
  catch (error) { out.error = String(error && error.message); return out; }
  out.digest = sha(JSON.stringify(resolved));
  out.specs = resolved.map(spec => {
    const v = plain(C.validate(C.normalize(spec)));
    return {id: spec.page.canon.id, errors: v.errors || [], warnings: v.warnings || [], notes: v.notes || [],
      features: plain(C.FlowviewCompatibility.detect(spec))};
  });
  return out;
}
function write(){
  const C = context(), list = groups().map(group => findings(C, group));
  fs.mkdirSync(path.dirname(BASELINE), {recursive: true});
  fs.writeFileSync(BASELINE, JSON.stringify(list, null, 1) + '\n');
  return list.length;
}
module.exports = {ROOT, BASELINE, context, groups, findings, write, sha};
