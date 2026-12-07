'use strict';
/* #1502 (epic #1501): the validation results of every spec in the repository, for the
   parallel-connections "no change" guard (tests/parallel-edges-no-change.test.js).

   specFiles() lists every JSON file under examples/, src/starters/, tests/fixtures/ and
   tools/browser-tests/fixtures/ that parses and has a spec's shape. findings(raw) is what
   tools/validate.js reports for it (errors, warnings, notes, and lint when there are no
   errors), the compatibility features it declares, and digests of its text view and its
   Sequence/Steps model ("Copy as text"), all read from source.

   The stored baseline (tests/fixtures/parallel-edges/validation-baseline.json) was
   generated from origin/main before any phase-1 product change:
     node -e "require('./tests/helpers/spec-findings.cjs').write()"
   Each entry keeps the file's SHA-256, so a spec that changes later on main is skipped
   by the guard instead of failing it. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {composeSources} = require('../../tools/source-loader.cjs');

const ROOT = path.join(__dirname, '../..');
const DIRS = ['examples', 'src/starters', 'tests/fixtures', 'tools/browser-tests/fixtures'];
const BASELINE = path.join(ROOT, 'tests/fixtures/parallel-edges/validation-baseline.json');

function context(){
  const C = {URL, TextEncoder};
  vm.createContext(C);
  vm.runInContext(composeSources(['compatibility.js', 'canon.js', 'validator.js', 'core/text-view.js', 'core/sequence.js']), C);
  return C;
}
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
function specShaped(raw){
  if (!isObject(raw)) return false;
  if (isObject(raw.page)) return true;
  return Array.isArray(raw.sections) || Array.isArray(raw.blocks) || (isObject(raw.nodes) && Array.isArray(raw.rows));
}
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
function specFiles(){
  const out = [];
  for (const dir of DIRS) for (const file of walk(path.join(ROOT, dir), [])){
    const text = fs.readFileSync(file, 'utf8');
    let raw;
    try { raw = JSON.parse(text); } catch { continue; }
    if (specShaped(raw)) out.push({file: path.relative(ROOT, file).split(path.sep).join('/'), text, raw});
  }
  return out;
}
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));
/* A digest of what the text view and the Sequence/Steps model make of the spec, so a
   change there shows without storing either output. */
function digest(fn){
  try { return sha(JSON.stringify(fn())); } catch (error) { return 'throws: ' + (error && error.message); }
}
function findings(C, raw){
  const page = C.normalize(raw);
  const v = plain(C.validate(page));
  const errors = v.errors || [];
  return {errors, warnings: v.warnings || [], notes: v.notes || [],
    lint: errors.length ? [] : plain(C.lintPage(page)), features: plain(C.FlowviewCompatibility.detect(raw)),
    textView: digest(() => C.textViewFlat(C.textViewModel(page))),
    sequence: digest(() => C.sectionRecords(page).filter(r => isObject(r.section) && isObject(r.section.diagram))
      .map(r => { const model = C.sequenceModel(r.section.diagram, {}); return [model, C.sequenceStepsMarkdown(model, C.resolveProtocols(page))]; }))};
}
/* A fork's company/ overlay adds panel types, which changes the findings (an unknown panel
   type becomes known). The stored list is upstream's, so the guard runs only without one. */
function companyOverlay(){
  const dir = path.join(ROOT, 'company');
  return fs.existsSync(dir) && fs.readdirSync(dir).some(name => name !== 'README.md');
}
function generate(){
  const C = context();
  return specFiles().map(({file, text, raw}) => Object.assign({file, sha256: sha(text)}, findings(C, raw)));
}
function write(){
  fs.mkdirSync(path.dirname(BASELINE), {recursive: true});
  const all = generate();
  fs.writeFileSync(BASELINE, JSON.stringify(all, null, 1) + '\n');
  return all.length;
}
module.exports = {ROOT, BASELINE, context, specFiles, findings, generate, write, sha, companyOverlay};
