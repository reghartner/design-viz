/* Side-by-side compare view (#848). Shared by the agent-update preview and the
   local Git Compare tool: no Workbench dependency.

   mountCompareView(host, {before, after, entries, skin, mode, ids, onSelect})
     mode          'focused' (default) or 'full'; Focused shows step and panel changes as each
                   side's step controls plus only the panels that differ; a diagram-only step edit
                   or a path edit shows the step controls above both full panes at the affected
                   step, #893 (other changes show the
                   full panes; a coverage-ledger or page-field change shows its changed lines as
                   text, #892); Full shows both full renders
     before/after  normalized pages to render (already topology-resolved), or null
     entries       compareDocuments() output (src/core/compare.js)
     ids           optional element ids for the pane scroll/view nodes
     onSelect      optional callback(entry, index, result) after each selection
     onRenderError optional callback({side, message}) when a pane cannot be rendered
     titles        optional {before, after} pane headings
     emptyText     optional {before, after} text for a side without the document
   returns {select(i), next(), previous(), selected(), setMode(m), mode(), setSkin(name), destroy()}

   Selecting a change frames BOTH panes on it. Manual navigation, including document scrolling, is
   linked in both directions, in Standard and Explore views. */
var COMPARE_KIND_LABEL = {document:'Document', section:'Section', node:'Node', edge:'Connection', panel:'Panel', step:'Step',
  path:'Path', layout:'Layout', view:'View', tab:'Tab', import:'Import', ledger:'Coverage ledger'};
/* Render and canvas owners created by compare views whose own destroy() has not
   run yet; reported by FlowviewCompare.liveOwners(). */
var compareViewLiveOwners = 0;
/* Rendered width a selected node is zoomed up to (never past 100%). */
var COMPARE_LEGIBLE_NODE_PX = 120;
function compareViewTrack(owner){
  if (!owner || typeof owner.destroy !== 'function') return owner;
  var destroy = owner.destroy, done = false;
  compareViewLiveOwners++;
  owner.destroy = function(){ if (!done){ done = true; compareViewLiveOwners--; } return destroy.apply(this, arguments); };
  return owner;
}
var COMPARE_KIND_ATTR = {node:'data-dv-node', edge:'data-dv-edge', panel:'data-dv-panel', step:'data-step-source'};
function compareViewAt(page, path){
  if (!page || path == null) return undefined;
  path = String(path).replace(/^resolved:/, '');
  if (path === '') return page;
  var v = page, re = /(?:^|\.)([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\]/g, m;
  while ((m = re.exec(path)) && v != null) v = v[m[1] != null ? m[1] : m[2] != null ? Number(m[2]) : JSON.parse(m[3])];
  return v;
}
function compareViewLastIndex(path){ var m = /\[(\d+)\]$/.exec(path || ''); return m ? Number(m[1]) : null; }
/* #1493 Scroll a Sequence or Steps item into view in every scrolling box from the item up to
   its pane's scroll (limit): a wide diagram's .seq-scroll sideways, the pane (or Explore's page)
   down. Centred, or the item's start when it is larger than the box; nearest: only when it is not
   already inside. Nothing outside the pane scrolls. */
function compareRevealItem(item, limit, nearest){
  var win = item && item.ownerDocument && item.ownerDocument.defaultView;
  if (!win || !item.getClientRects().length) return;
  function move(start, end, boxStart, boxEnd){
    if (nearest && start >= boxStart && end <= boxEnd) return 0;
    return end - start > boxEnd - boxStart - 16 ? start - boxStart - 8 : (start + end - boxStart - boxEnd) / 2;
  }
  for (var a = item.parentElement; a; a = a.parentElement){
    var cs = win.getComputedStyle(a), r = item.getBoundingClientRect(), b = a.getBoundingClientRect();
    if (/(auto|scroll)/.test(cs.overflowX) && a.scrollWidth > a.clientWidth) a.scrollLeft += move(r.left, r.right, b.left, b.left + a.clientWidth);
    r = item.getBoundingClientRect();
    if (/(auto|scroll)/.test(cs.overflowY) && a.scrollHeight > a.clientHeight) a.scrollTop += move(r.top, r.bottom, b.top, b.top + a.clientHeight);
    if (a === limit) break;
  }
}
/* #1493 The items that stand for a change in a section's Sequence or Steps view (empty while it
   shows Diagram, or for a change with no place there: a panel, section text, layout or View):
   a step's rows or items; a connection's arrows, or the steps that use it; a node's columns, or
   the first step that involves it; a path's diagram or group. t is the entry's target on this side. */
function compareAltItems(rec, t, entry, page, side){
  var sv = rec && rec.showViews;
  if (!t || !sv || !sv.active() || typeof sv.state !== 'function') return [];
  var seq = sv.state().mode === 'sequence', root = rec.sectionEl;
  var all = function(sel){ return Array.prototype.slice.call(root.querySelectorAll(sel)); };
  var q = function(v){ return '"' + String(v).replace(/["\\]/g, '\\$&') + '"'; };
  var step = function(n){ return n.closest('li.steps-step'); };
  if (t.kind === 'step' && t.key != null) return all((seq ? 'g.seq-entry' : 'li.steps-step') + '[data-seq-step=' + q(t.key) + ']');
  if (t.kind === 'path' && t.id) return all((seq ? '.seq-diagram' : '.steps-group') + '[data-seq-path=' + q(t.id) + ']');
  if (t.kind === 'node' && t.key != null){
    if (seq) return all('g.seq-column[data-seq-node=' + q(t.key) + ']');
    var first = all('.steps-view [data-seq-node=' + q(t.key) + ']').map(step).filter(Boolean)[0];
    return first ? [first] : [];
  }
  if (t.kind === 'edge' && t.key != null){
    var key = null;
    if (entry.cause === 'provider') key = String(t.key);
    else {
      var path = side === 'before' ? entry.beforePath : entry.afterPath;
      var d = compareViewAt(page, String(path || '').replace(/\.edges\[\d+\]$/, '')), e = d && Array.isArray(d.edges) ? d.edges[t.key] : null;
      key = e && e.from != null && e.to != null ? e.from + '->' + e.to : null;
    }
    if (!key) return [];
    if (seq) return all('g.seq-entry[data-seq-key=' + q(key) + ']');
    return all('.steps-view .steps-connection[data-seq-key=' + q(key) + ']').map(step).filter(function(n, i, list){ return n && list.indexOf(n) === i; });
  }
  return [];
}
function compareEntryName(entry, record){
  var k = entry.kind, key = entry.key ? (entry.key.after != null ? entry.key.after : entry.key.before) : null;
  if (k === 'document' || k === 'ledger') return '';
  if (k === 'node') return record && record.title ? String(record.title) : String(key);
  if (k === 'edge') return record && record.from != null ? String(record.from) + ' → ' + String(record.to) : String(key);
  if (k === 'step') return record && typeof record.id === 'string' && record.id ? record.id : 'step ' + (Number(key) + 1);
  if (k === 'section') return record && (record.heading || record.id) ? String(record.heading || record.id) : 'Section';
  if (k === 'import') return record && record.as != null ? String(record.as) : String(key);
  if (k === 'tab') return record && record.label ? String(record.label) : 'Tab ' + (Number(key) + 1);
  if (record && (record.name || record.label || record.title)) return String(record.name || record.label || record.title);
  return key == null ? '' : String(key);
}
/* "Status · Kind name · fields" with fields relative to the entry's record. */
function compareEntryLabel(entry, pages){
  var status = entry.status.charAt(0).toUpperCase() + entry.status.slice(1);
  var record = entry.afterPath != null ? compareViewAt(pages.after, entry.afterPath) : compareViewAt(pages.before, entry.beforePath);
  if (entry.cause === 'provider'){
    var key = entry.key ? (entry.key.after != null ? entry.key.after : entry.key.before) : '';
    record = null;
    var name = 'Imported ' + (entry.kind === 'edge' ? 'connection ' : 'node ') + key;
    return [status, name, compareEntryFields(entry)].filter(Boolean).join(' · ');
  }
  var title = (COMPARE_KIND_LABEL[entry.kind] || entry.kind) + (compareEntryName(entry, record) ? ' ' + compareEntryName(entry, record) : '');
  return [status, title, compareEntryFields(entry), compareAffectedText(entry, pages)].filter(Boolean).join(' · ');
}
/* ---------- Diagram-only step edits and path edits (#893) ----------
   These change what the diagram shows at some steps but no caption or panel, so Focused mode keeps
   both diagram panes at the affected step under each side's step strip, and the rail names the steps. */
function compareDiagramEntry(entry){
  if (entry.status !== 'modified') return false;
  if (entry.kind === 'path') return true;
  if (entry.kind !== 'step') return false;
  var names = compareStepFieldNames(entry);
  return names.length > 0 && !names.some(function(f){ return COMPARE_FOCUS_STEP_FIELD.test(f); });
}
/* The steps such an entry affects, per side, as {src, pos} on one path (pos is 0-based on that
   path). A step edit: the edited step and every step the engine's reader effects name on its path.
   A path edit: the positions where the path's step lists differ (a label-only edit affects none;
   the engine's path effects also hold unrelated reader changes on the same path). */
function compareAffected(entry, pages){
  if (!compareDiagramEntry(entry)) return null;
  var sec = entry.section || {}, out = {pathId:null, before:[], after:[]};
  if (entry.kind === 'path'){
    var rec = compareViewAt(pages.after, entry.afterPath) || compareViewAt(pages.before, entry.beforePath);
    out.pathId = rec && typeof rec.id === 'string' ? rec.id : null;
  } else if ((entry.effects || [])[0]) out.pathId = entry.effects[0].pathId;
  ['before', 'after'].forEach(function(side){
    var r = sec[side] != null && pages[side] ? sectionRecords(pages[side])[sec[side]] : null, d = r && r.section && r.section.diagram;
    if (!d || !Array.isArray(d.steps) || !d.steps.length) return;
    var own = entry.kind === 'step' && entry.step ? entry.step[side] : null, srcs = own != null ? [own] : [];
    if (entry.kind === 'path'){
      var pb = compareViewAt(pages.before, entry.beforePath), pa = compareViewAt(pages.after, entry.afterPath);
      var sb = pb && Array.isArray(pb.steps) ? pb.steps : [], sa = pa && Array.isArray(pa.steps) ? pa.steps : [], mine = side === 'after' ? sa : sb;
      var ids = new Map(); d.steps.forEach(function(st, i){ if (st && typeof st.id === 'string') ids.set(st.id, i); });
      mine.forEach(function(id, k){ if (sb[k] !== sa[k] && ids.has(id)) srcs.push(ids.get(id)); });
    }
    else (entry.effects || []).forEach(function(e){
      if (out.pathId != null && e.pathId !== out.pathId) return;
      (e.changes || []).forEach(function(c){ var v = side === 'after' ? c.afterStep : c.beforeStep; if (typeof v === 'number' && srcs.indexOf(v) < 0) srcs.push(v); });
    });
    var paths = diagramPathList(d);
    var path = paths.find(function(x){ return x.id === out.pathId; }) || (own != null ? paths.find(function(x){ return x.indices.indexOf(own) >= 0; }) : null) || paths[0];
    out[side] = srcs.map(function(src){ return {src:src, pos:path.indices.indexOf(src)}; })
      .filter(function(x){ return x.pos >= 0; }).sort(function(x, y){ return x.pos - y.pos; });
  });
  return out;
}
/* "affects step 3", "affects steps 3-4", "affects steps 2, 5-6" (After positions, else Before). */
function compareAffectedText(entry, pages){
  var aff = compareAffected(entry, pages);
  if (!aff) return '';
  var list = (aff.after.length ? aff.after : aff.before).map(function(x){ return x.pos + 1; });
  if (!list.length) return '';
  var parts = [], start = list[0], prev = list[0];
  list.slice(1).concat([null]).forEach(function(n){
    if (n === prev + 1){ prev = n; return; }
    parts.push(start === prev ? String(start) : start + '-' + prev); start = prev = n;
  });
  return 'affects ' + (list.length === 1 ? 'step ' : 'steps ') + parts.join(', ');
}
function compareEntryFields(entry){
  if (entry.kind === 'ledger') return '';
  var base = entry.afterPath != null ? entry.afterPath : entry.beforePath, out = [];
  (entry.fields || []).forEach(function(f){
    var p = f.afterPath != null ? f.afterPath : f.beforePath;
    if (p == null) return;
    var rel = p.replace(/^resolved:/, '');
    if (entry.cause !== 'provider' && base && rel.indexOf(base) === 0) rel = rel.slice(base.length).replace(/^\./, '');
    else if (entry.cause === 'provider') rel = rel.replace(/^.*?\.(nodes|edges)(\[[^\]]*\]|\.[A-Za-z_$][\w$]*)\.?/, '');
    if (rel && out.indexOf(rel) < 0) out.push(rel);
  });
  return out.join(', ');
}
/* Rail groups: one per section (keyed by side + section index, so two sections
   with the same heading stay separate), named by the section heading; entries
   stay in the engine's document order. */
/* A copy of a plain document holding only section `index`, or null when the
   document has tabs, page-level Views or a single section (those render in
   full at once). */
function comparePartialPage(page, index){
  if (!page || page.views) return null;
  var key = Array.isArray(page.blocks) ? 'blocks' : Array.isArray(page.sections) ? 'sections' : null, list = key && page[key];
  if (!list || list.length < 2 || !(index >= 0 && index < list.length)) return null;
  if (list.some(function(block){ return block && Array.isArray(block.tabs); })) return null;
  var copy = Object.assign({}, page); copy[key] = [list[index]]; return copy;
}
/* Section index on `side` for an entry, also when the engine recorded only the other side (an
   added or removed object): another entry that pairs the same section on both sides wins (an
   id-less section whose heading changed has a new reference), else a section with the same
   reference. Returns -1 when this side has no such section. */
function compareSectionOnSide(entries, pages, entry, side){
  var sec = entry.section || {}, other = side === 'before' ? 'after' : 'before';
  if (sec[side] != null) return sec[side];
  if (sec[other] == null) return -1;
  for (var i = 0; i < (entries || []).length; i++){
    var s = entries[i].section || {};
    if (s[other] === sec[other] && s[side] != null) return s[side];
  }
  var from = pages[other] ? sectionRecords(pages[other])[sec[other]] : null;
  return from && pages[side] ? sectionRecords(pages[side]).findIndex(function(r){ return r.reference === from.reference; }) : -1;
}
function compareEntryGroup(entry, pages, entries){
  var sec = entry.section || {};
  if (sec.after == null && sec.before == null){ var name = entry.kind === 'tab' || entry.kind === 'view' ? 'Tabs' : 'Document'; return {key:name, name:name}; }
  /* One group per paired section: key on the After section when the section exists there (a
     removed object's section is found through its pairing), else on the Before section. */
  var after = compareSectionOnSide(entries || [entry], pages, entry, 'after'), side = after >= 0 ? 'after' : 'before', index = after >= 0 ? after : sec.before;
  var rec = sectionRecords(pages[side])[index], s = rec && rec.section || {};
  return {key:side + ':' + index, name:String(s.heading || s.id || 'Section ' + (index + 1))};
}
function compareRailGroups(entries, pages){
  var groups = [], last = null;
  (entries || []).forEach(function(entry, index){
    var g = compareEntryGroup(entry, pages, entries);
    if (!last || last.key !== g.key){ last = {key:g.key, name:g.name, items:[]}; groups.push(last); }
    last.items.push(index);
  });
  return groups;
}
/* ---------- Focused mode text helpers (#848 PR 2) ---------- */
function compareChipValue(v){ return typeof v === 'string' ? v : String(v); }
function compareChipEntries(n){ return n + (n === 1 ? ' entry' : ' entries'); }
/* One label per changed top-level state field: after-state keys first, then removed keys. */
function compareValueChips(before, after){
  var a = comparePlain(before) ? before : {}, b = comparePlain(after) ? after : {}, out = [];
  var keys = Object.keys(b).concat(Object.keys(a).filter(function(k){ return !Object.prototype.hasOwnProperty.call(b, k); }));
  keys.forEach(function(k){
    var hasA = Object.prototype.hasOwnProperty.call(a, k), hasB = Object.prototype.hasOwnProperty.call(b, k), va = a[k], vb = b[k];
    if (hasA && hasB && compareSame(va, vb)) return;
    var objA = va !== null && typeof va === 'object', objB = vb !== null && typeof vb === 'object';
    if (Array.isArray(va) && Array.isArray(vb)){
      var d = vb.length - va.length;
      out.push(k + (d > 0 ? ' +' + compareChipEntries(d) : d < 0 ? ' −' + compareChipEntries(-d) : ' changed'));
    }
    else if (!hasA && !objB) out.push(k + ' → ' + compareChipValue(vb));
    else if (!hasB && !objA) out.push(k + ' ' + compareChipValue(va) + ' → (none)');
    else if (hasA && hasB && !objA && !objB) out.push(k + ' ' + compareChipValue(va) + ' → ' + compareChipValue(vb));
    else out.push(k + ' changed');
  });
  return out;
}
/* Word-level diff (longest common subsequence of whitespace-separated words) as runs. */
/* Largest middle stretch (words x words) compared word by word; longer changed stretches
   show as one removed run and one added run so a long caption cannot stall the preview. */
var COMPARE_WORD_DIFF_CELLS = 250000;
function compareWordDiff(before, after){
  var a = String(before || '').split(/\s+/).filter(Boolean), b = String(after || '').split(/\s+/).filter(Boolean);
  var runs = [];
  function push(op, word){ var last = runs[runs.length - 1]; if (last && last.op === op) last.text += ' ' + word; else runs.push({op:op, text:word}); }
  /* Common prefix and suffix first; only the changed middle is compared word by word. */
  var start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]){ endA--; endB--; }
  var i, j;
  for (i = 0; i < start; i++) push('same', a[i]);
  var ma = a.slice(start, endA), mb = b.slice(start, endB), n = ma.length, m = mb.length;
  if ((n + 1) * (m + 1) > COMPARE_WORD_DIFF_CELLS){
    ma.forEach(function(w){ push('del', w); }); mb.forEach(function(w){ push('ins', w); });
  } else {
    var L = [];
    for (i = 0; i <= n; i++) L.push(new Int32Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = ma[i] === mb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    i = 0; j = 0;
    while (i < n || j < m){
      if (i < n && j < m && ma[i] === mb[j]){ push('same', ma[i]); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] > L[i + 1][j])){ push('ins', mb[j]); j++; }
      else if (i < n){ push('del', ma[i]); i++; }
    }
  }
  for (i = endA; i < a.length; i++) push('same', a[i]);
  /* Within a changed stretch, list removed words before added words. */
  for (var k = 0; k + 1 < runs.length; k++) if (runs[k].op === 'ins' && runs[k + 1].op === 'del'){ var t = runs[k]; runs[k] = runs[k + 1]; runs[k + 1] = t; }
  return runs;
}
/* Step fields the Focused view shows (caption, panel state and visibility, story time); other step
   fields (the highlighted node or edge, tone) show only in the full diagram. */
var COMPARE_FOCUS_STEP_FIELD = /^(text|panels|patch|panelVisibility|time)(\.|\[|$)/;
function compareStepFieldNames(entry){
  var out = [];
  (entry.fields || []).forEach(function(f){
    /* Each field path is relative to the step record on its own side (a moved step has different
       Before and After paths). */
    var after = f.afterPath != null, base = after ? entry.afterPath : entry.beforePath;
    var p = String(after ? f.afterPath : f.beforePath || '').replace(/^resolved:/, ''), b = String(base || '').replace(/^resolved:/, '');
    var rel = b && p.indexOf(b) === 0 ? p.slice(b.length).replace(/^\./, '') : p;
    if (rel && out.indexOf(rel) < 0) out.push(rel);
  });
  return out;
}
function compareStepText(step){ return step && typeof step.text === 'string' ? step.text : ''; }
function compareCarriedText(title, from, to){
  return from === to ? title + ' differs at step ' + from + ' only' : title + ' differs from step ' + from + ' through step ' + to;
}
/* ---------- Line diff for text changes (#892) ----------
   A coverage-ledger change or a page-level field change has no rendered object: Focused mode
   shows it as text blocks, Before lines left and After lines right, only the changed lines. */
function compareLedgerRange(path){
  var m = /^ledger:(\d+)-(\d+)$/.exec(path || '');
  return m ? {from:Number(m[1]), to:Number(m[2])} : null;
}
function compareRangeText(r){
  if (!r) return 'no ledger';
  return r.to < r.from ? 'no lines' : r.from === r.to ? 'line ' + r.from : 'lines ' + r.from + '-' + r.to;
}
function compareValueLines(v){
  if (v === undefined) return null;
  return (typeof v === 'string' ? v : JSON.stringify(v, null, 2)).split('\n');
}
/* Diff of two lines that keeps their exact text: words and whitespace runs are separate tokens, so
   indentation, repeated spaces and whitespace-only edits survive. Runs concatenate back to each line. */
function compareLineDiff(before, after){
  var a = String(before).match(/\s+|\S+/g) || [], b = String(after).match(/\s+|\S+/g) || [], runs = [];
  function push(op, text){ var last = runs[runs.length - 1]; if (last && last.op === op) last.text += text; else runs.push({op:op, text:text}); }
  var start = 0, endA = a.length, endB = b.length, i, j;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]){ endA--; endB--; }
  for (i = 0; i < start; i++) push('same', a[i]);
  var ma = a.slice(start, endA), mb = b.slice(start, endB), n = ma.length, m = mb.length;
  if ((n + 1) * (m + 1) > COMPARE_WORD_DIFF_CELLS){ ma.forEach(function(t){ push('del', t); }); mb.forEach(function(t){ push('ins', t); }); }
  else {
    var L = [];
    for (i = 0; i <= n; i++) L.push(new Int32Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = ma[i] === mb[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    i = 0; j = 0;
    while (i < n || j < m){
      if (i < n && j < m && ma[i] === mb[j]){ push('same', ma[i]); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] > L[i + 1][j])){ push('ins', mb[j]); j++; }
      else if (i < n){ push('del', ma[i]); i++; }
    }
  }
  for (i = endA; i < a.length; i++) push('same', a[i]);
  return runs;
}
/* Blocks for a text entry, or null when the entry is not one: [{title, numbered, before, after}]
   where each side is {lines, from} or null (absent on that side). */
function compareTextBlocks(entry){
  if (entry.kind === 'ledger') return (entry.fields || []).map(function(f){
    var rb = compareLedgerRange(f.beforePath), ra = compareLedgerRange(f.afterPath);
    var part = function(r, text){ if (!r || typeof text !== 'string') return null; return {from:r.from, lines:r.to < r.from ? [] : text.split('\n')}; };
    return {title:'Before ' + compareRangeText(rb) + ' · After ' + compareRangeText(ra), numbered:true, missing:'No coverage ledger',
      before:part(rb, f.before), after:part(ra, f.after)};
  });
  if (entry.kind === 'document' && entry.status === 'modified' && (entry.fields || []).length) return entry.fields.map(function(f){
    var b = f.beforePath == null ? null : compareValueLines(f.before), a = f.afterPath == null ? null : compareValueLines(f.after);
    return {title:String(f.afterPath != null ? f.afterPath : f.beforePath), numbered:false, missing:'Not set',
      before:b && {from:1, lines:b}, after:a && {from:1, lines:a}};
  });
  return null;
}
function mountCompareView(host, opts){
  opts = opts || {};
  var doc = host.ownerDocument || document, entries = opts.entries || [], pages = {before:opts.before || null, after:opts.after || null};
  var ids = opts.ids || {}, panes = {}, selected = -1, destroyed = false, skin = opts.skin, lastAfterView = null, renderErrors = [];
  var mode = opts.mode === 'full' ? 'full' : 'focused', focusCtx = null, displayOnlyCache = new Map(), ambientOnly = false;
  /* Node and connection crop (#848 PR 3): the selection's crop, its zoom-out level (-1 = whole section). */
  var cropCtx = null, cropLevel = 0, cropSelection = false;
  var win = doc.defaultView, cameraRevision = 0, cameraFrames = new Set(), manualSide = null, syncFrame = 0, completion = 0, completionIdle = 0;
  function cancelCamera(){
    cameraRevision++;cameraFrames.forEach(function(id){win.cancelAnimationFrame(id);});cameraFrames.clear();
    if(syncFrame)win.cancelAnimationFrame(syncFrame);syncFrame=0;
    Object.keys(panes).forEach(function(side){panes[side].navigationRecord=null;});
  }
  function afterLayout(action){
    var revision=cameraRevision,id=win.requestAnimationFrame(function(){cameraFrames.delete(id);if(!destroyed && revision===cameraRevision)action();});cameraFrames.add(id);
  }
  function manualCamera(side){cancelCamera();cancelCompletion();manualSide=side;}
  function pairedRecord(side,rec){
    var from=panes[side],to=panes[side==='before'?'after':'before'];
    if(!rec || !to.ctl)return null;
    var index=from.partial!=null?from.partial:rec.number-1;
    var section={};section[side]=index;
    var other=compareSectionOnSide(entries,pages,{section:section},side==='before'?'after':'before');
    if(to.partial!=null && to.partial!==other)completeBefore(true);
    return recordFor(to,other);
  }
  function visibleRecord(p){
    if(!p.ctl)return null;
    if(p.scroll.classList.contains('viewer-exploring'))return p.canvas.current();
    var box=p.scroll.getBoundingClientRect(),best=null,distance=Infinity;
    (p.ctl.sections || []).forEach(function(rec){
      var anchor=sectionAnchor(rec),r=anchor.getBoundingClientRect();
      if(!r.width || !r.height)return;
      var d=Math.max(r.top-box.top,box.top-r.bottom,0);
      if(d<distance){best=rec;distance=d;}
    });
    return best || p.canvas.current();
  }
  /* A section's board, or the section itself while its board is not drawn (#1493: Sequence or
     Steps chosen in its Show switch replace the board). */
  function sectionAnchor(rec){
    var board=rec.sectionEl.querySelector('.board');
    return board && board.getClientRects().length?board:rec.sectionEl;
  }
  function graphPosition(p,rec){
    var svg=rec && rec.sectionEl.querySelector('.boardcanvas>svg');
    if(!svg || !svg.getClientRects().length)return null;
    var r=svg.getBoundingClientRect(),box=p.scroll.getBoundingClientRect(),vb=svg.viewBox.baseVal,scale=r.width/vb.width;
    return scale>0?{x:r.left-box.left-vb.x*scale,y:r.top-box.top-vb.y*scale,scale:scale,display:r.width/parseFloat(win.getComputedStyle(svg).width)}:null;
  }
  // Pane offsets are anchored to the corresponding section, not a percentage
  // of unrelated document lengths. Reserve blank scroll room when a shorter
  // side would otherwise clamp the shared position at its beginning or end.
  function alignScroll(from,to,rec,paired){
    if(from.scroll.classList.contains('viewer-exploring'))return;
    var a=sectionAnchor(rec),b=sectionAnchor(paired);
    if(a===rec.sectionEl || b===paired.sectionEl){a=rec.sectionEl;b=paired.sectionEl;}
    var source=a.getBoundingClientRect(),dest=b.getBoundingClientRect(),fb=from.scroll.getBoundingClientRect(),tb=to.scroll.getBoundingClientRect();
    var y=to.scroll.scrollTop+(dest.top-tb.top)-(source.top-fb.top);
    if(y<0){var pad=parseFloat(to.view.style.paddingTop)||0;to.view.style.paddingTop=(pad-y)+'px';y=0;}
    var max=to.scroll.scrollHeight-to.scroll.clientHeight;
    if(y>max){var bottom=parseFloat(to.view.style.paddingBottom)||0;to.view.style.paddingBottom=(bottom+y-max+1)+'px';}
    to.scroll.scrollTop=y;
    to.scroll.scrollLeft=from.scroll.scrollLeft;
  }
  function mirrorNavigation(side,sourceRecord){
    var from=panes[side],to=panes[side==='before'?'after':'before'];
    if(!from.canvas || !to.canvas)return;
    var rec=sourceRecord || visibleRecord(from),paired=pairedRecord(side,rec);
    if(!paired)return; // A section present on just one side has no counterpart.
    if(!rec.sectionEl.getBoundingClientRect().width)return;
    // #1493 Sequence or Steps on: no diagram camera to copy, only the scroll lines up.
    if(rec.showViews && rec.showViews.active()){
      alignScroll(from,to,rec,paired);
      // A chosen change's item stays in view on the side that follows.
      if(!manualSide && to.altTarget && to.altTarget.isConnected && paired.sectionEl.contains(to.altTarget))compareRevealItem(to.altTarget,to.scroll,true);
      return;
    }
    var view=from.ctl.views && from.ctl.views.current(rec);
    if(!to.canvas.select(paired,view && view.id,view && view.legacyLayout))return;
    var c=from.canvas.camera(null,rec);if(!c)return;
    var sourceGraph=graphPosition(from,rec);
    if(c.diagram){
      c.diagram.unbounded=true;
      if(sourceGraph)c.diagram.zoom=sourceGraph.scale/sourceGraph.display;
    }
    to.canvas.camera(c,paired);
    alignScroll(from,to,rec,paired);
    // Equal center coordinates do not imply equal visible locations: board
    // heights, legends, headings and SVG viewBoxes can differ between sides.
    var a=graphPosition(from,rec),b=graphPosition(to,paired),actual=to.canvas.camera(null,paired);
    if(a && b && actual && actual.diagram){
      actual.diagram.x+=(b.x-a.x)/b.scale;actual.diagram.y+=(b.y-a.y)/b.scale;
      actual.diagram.zoom=a.scale/b.display;
      actual.diagram.unbounded=true;to.canvas.camera(actual,paired);
      // Native scroll metrics round under CSS page zoom. Correct the rendered
      // remainder in display pixels after the camera has reserved its runway.
      var final=graphPosition(to,paired),board=paired.sectionEl.querySelector('.board'),display=final && final.display;
      if(final && board && display){board.scrollLeft+=(final.x-a.x)/display;board.scrollTop+=(final.y-a.y)/display;}
    }
  }
  /* #1493 A reader's Show, Paths, detail text or Zoom choice in one section is set in the
     paired section on the other side (setState does not announce it, so nothing is copied
     back), then the two scrolls line up at that section. A section on one side only has no
     counterpart. Reader state only: neither document changes. */
  function mirrorShow(side,rec){
    if(destroyed || !rec || !rec.showViews)return;
    var paired=pairedRecord(side,rec);
    if(!paired || !paired.showViews)return;
    paired.showViews.setState(rec.showViews.state());
    afterLayout(function(){
      if(rec.sectionEl.isConnected && paired.sectionEl.isConnected)mirrorNavigation(side,rec);
    });
  }
  function linkCamera(side,record){
    if(destroyed || manualSide!==side)return;
    if(record!==undefined)panes[side].navigationRecord=record;
    if(syncFrame)return;
    syncFrame=win.requestAnimationFrame(function(){
      syncFrame=0;if(destroyed || manualSide!==side)return;
      var p=panes[side],rec=p.navigationRecord;p.navigationRecord=null;
      if(p.completeNavigation && !p.navigationPointer && panes.before.partial!=null){
        var index=rec && (p.partial!=null?p.partial:rec.number-1);
        p.completeNavigation=false;completeBefore(true);
        rec=index!=null?recordFor(p,index):null;
      }
      mirrorNavigation(side,rec);
    });
  }
  /* Text blocks of the selected ledger or page-field change (#892), else null. */
  var textCtx = null;
  function el(tag, cls, text){ var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  host.replaceChildren();
  var root = el('div', 'compare-view'), rail = el('nav', 'compare-rail'), columns = el('div', 'compare-columns');
  var main = el('div', 'compare-main'), bar = el('div', 'compare-mode'), stage = el('div', 'compare-stage'), focus = el('section', 'compare-focus');
  var modeButtons = {focused:el('button', 'compare-mode-button', 'Focused'), full:el('button', 'compare-mode-button', 'Full diagram')};
  var modeNote = el('p', 'compare-mode-note', 'This change shows in the full diagram.');
  var cropButtons = {out:el('button', 'compare-mode-button compare-crop-out', 'Zoom out'), whole:el('button', 'compare-mode-button compare-crop-whole', 'Whole section')};
  rail.setAttribute('aria-label', 'Changes');
  bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Compare mode');
  ['focused', 'full'].forEach(function(m){ var b = modeButtons[m]; b.type = 'button'; b.addEventListener('click', function(){ setMode(m); }); bar.appendChild(b); });
  cropButtons.out.type = cropButtons.whole.type = 'button';
  cropButtons.out.addEventListener('click', function(){ cancelCamera(); manualSide=null; cropLevel = Math.max(0, cropLevel) + 1; applyCrop(); });
  cropButtons.whole.addEventListener('click', function(){ cancelCamera(); manualSide=null; cropLevel = -1; applyCrop(); });
  bar.appendChild(cropButtons.out); bar.appendChild(cropButtons.whole);
  bar.appendChild(modeNote); focus.setAttribute('aria-label', 'Focused comparison'); focus.hidden = true;
  stage.appendChild(columns); stage.appendChild(focus); main.appendChild(bar); main.appendChild(stage);
  root.appendChild(rail); root.appendChild(main); host.appendChild(root);
  /* Rail: groups in first-appearance order (entries are in document order). */
  var groups = compareRailGroups(entries, pages);
  /* The view opens on the first change with a rendered object; a ledger or page-field change (a
     line diff only) is opened first only when every change is one. */
  var opening = Math.max(0, entries.findIndex(function(e){ return !compareTextBlocks(e); }));
  // An insertion's row bookkeeping often precedes its actual node change.
  // Start at that object while keeping the rail in document order.
  if(entries[opening] && entries[opening].kind==='section' && compareEntryFields(entries[opening]).split(', ').every(function(f){return /^diagram\.rows(?:$|[.\[])/.test(f);})){
    var objectOpening=entries.findIndex(function(e){return (e.kind==='node' || e.kind==='edge') && compareEntryGroup(e,pages,entries).key===compareEntryGroup(entries[opening],pages,entries).key;});
    if(objectOpening>=0)opening=objectOpening;
  }
  var buttons = [];
  groups.forEach(function(g){
    var box = el('section', 'compare-rail-group'), list = el('ol', 'compare-rail-list');
    box.appendChild(el('h3', 'compare-rail-heading', g.name));
    g.items.forEach(function(index){
      var li = el('li'), b = el('button', 'compare-rail-item', compareEntryLabel(entries[index], pages));
      b.type = 'button'; b.setAttribute('data-change-index', String(index)); b.setAttribute('data-change-status', entries[index].status);
      b.addEventListener('click', function(){ select(index); });
      buttons[index] = b; li.appendChild(b); list.appendChild(li);
    });
    box.appendChild(list); rail.appendChild(box);
  });
  if (!entries.length) rail.appendChild(el('p', 'compare-rail-empty', 'No changes.'));
  /* Both panes draw mostly the same edges: share path measurements while mounting. */
  var geometry = new Map();
  withPathGeometryCache(geometry, function(){ ['before', 'after'].forEach(function(side){
    var pane = el('section', 'compare-pane'), head = el('header', 'compare-pane-head'), scroll = el('div', 'compare-pane-scroll'), view = el('div', 'compare-pane-view');
    pane.setAttribute('data-side', side);
    head.appendChild(el('h2', 'compare-pane-title', side === 'before' ? 'Before · current document' : 'After · agent proposal'));
    if (opts.titles && opts.titles[side]) head.querySelector('.compare-pane-title').textContent = opts.titles[side];
    if (ids[side]){ if (ids[side].scroll) scroll.id = ids[side].scroll; if (ids[side].view) view.id = ids[side].view; }
    scroll.tabIndex = 0; scroll.appendChild(view); pane.appendChild(head); pane.appendChild(scroll); columns.appendChild(pane);
    panes[side] = {pane:pane, scroll:scroll, view:view, ctl:null, canvas:null, page:pages[side]};
    if (!pages[side]){ view.appendChild(el('p', 'compare-pane-empty', opts.emptyText && opts.emptyText[side] || (side === 'before' ? 'Not in the current document.' : 'Not in the proposal.'))); return; }
    var p=panes[side],first=side==='before' && entries.length?(entries[opening].section || {}).before:null,partial=first!=null?comparePartialPage(pages.before,first):null;
    if(partial){p.partial=first;renderPane(p,partial);}else renderPane(p,pages[side]);
    var intent=function(ev){
      if(ev.type==='keydown' && !/^(Arrow|Page|Home|End|Enter| |[+-])/.test(ev.key))return;
      if(ev.type==='pointerdown')p.navigationPointer=true;
      if(ev.type==='pointerup' || ev.type==='pointercancel')p.navigationPointer=false;
      p.completeNavigation=true;manualCamera(side);linkCamera(side);
    };
    var changed=function(ev){
      if(!p.ctl)return;
      // Initial framing can finish after its first paint (Explore's deferred
      // Fit scroll). Keep following that source until a manual gesture owns it.
      var entry=entries[selected],selectionSide=entry && entry.section && entry.section.after!=null?'after':'before';
      if(!manualSide && entry && side===selectionSide){alignSelection();return;}
      var rec=ev.target===scroll?null:(p.ctl.sections || []).find(function(r){return r.sectionEl.contains(ev.target);});
      linkCamera(side,rec);
    };
    var showChanged=function(ev){
      if(!p.ctl)return;
      mirrorShow(side,(p.ctl.sections || []).find(function(r){return r.sectionEl===ev.target || r.sectionEl.contains(ev.target);}));
      decorate(); // the views were redrawn: mark their change items again
    };
    ['pointerdown','pointerup','pointercancel','wheel','keydown','click','change'].forEach(function(type){scroll.addEventListener(type,intent,true);});
    ['reader-zoom-change','board-scale-change','scroll','diagram-view-change','tab-view-change','detail-navigation'].forEach(function(type){scroll.addEventListener(type,changed,true);});
    scroll.addEventListener('section-show-change',showChanged,true);
    panes[side].unlisten=function(){
      ['pointerdown','pointerup','pointercancel','wheel','keydown','click','change'].forEach(function(type){scroll.removeEventListener(type,intent,true);});
      ['reader-zoom-change','board-scale-change','scroll','diagram-view-change','tab-view-change','detail-navigation'].forEach(function(type){scroll.removeEventListener(type,changed,true);});
      scroll.removeEventListener('section-show-change',showChanged,true);
    };
  }); });
  decorate();
  // Finish untouched previews after their first paint. A manual gesture keeps
  // its mounted Before pane until navigation or acceptance needs the rest.
  if(panes.before.partial!=null)completion=win.setTimeout(function(){
    completion=0;
    if(win.requestIdleCallback)completionIdle=win.requestIdleCallback(function(){completeBefore(true);},{timeout:1000});
    else completeBefore(true);
  },250);
  function renderPane(p, page){
    try{
      p.ctl = compareViewTrack(renderPage(p.view, page, typeof skin === 'function' ? skin(page) : skin || page.skin, null, {autoplay:false}));
      if (typeof initViewerExploreCanvas === 'function') p.canvas = compareViewTrack(initViewerExploreCanvas(p.ctl, p.view, {container:p.scroll, initialContentsOpen:false,
        presentation:{panelsHiddenWhenGraphVisible:false, overlayScale:.5}, externalCamera:true, refitOnResize:false, fitInsets:{left:24, right:24, top:20, bottom:24}}));
      // CSS page zoom and board reflow can move the SVG without a scroll or
      // scale event. Observe the actual surfaces, and retire them on remount.
      if(p.navigationObserver)p.navigationObserver.disconnect();
      p.navigationObserver=new ResizeObserver(function(){
        if(destroyed)return;
        var side=p.pane.getAttribute('data-side');
        if(manualSide===side)linkCamera(side);else if(!manualSide)alignSelection();
      });
      p.navigationObserver.observe(p.scroll);
      p.view.querySelectorAll('.board,.board > .lg').forEach(function(n){p.navigationObserver.observe(n);});
    }catch(ex){
      p.view.textContent = 'Could not render this side: ' + ex.message;
      var failure = {side:p.pane.getAttribute('data-side'), message:String(ex && ex.message || ex)};
      renderErrors.push(failure);
      if (typeof opts.onRenderError === 'function') opts.onRenderError(failure);
    }
  }
  function cancelCompletion(){
    if(completion)win.clearTimeout(completion);
    if(completionIdle && win.cancelIdleCallback)win.cancelIdleCallback(completionIdle);
    completion=completionIdle=0;
  }
  function completeBefore(preserve){
    var p=panes.before;cancelCompletion();if(destroyed || p.partial==null)return;
    var focused=doc.activeElement,focusLabel=p.view.contains(focused) && focused.getAttribute('aria-label');
    var section=p.partial,old=recordFor(p,section),saved=preserve && old?{
      camera:p.canvas && p.canvas.camera(),board:old.boardSize && old.boardSize.snapshot(),
      top:old.sectionEl.getBoundingClientRect().top,x:p.scroll.scrollLeft,
      view:p.ctl.views && p.ctl.views.current(old)
    }:null;
    cancelCamera();
    if(p.navigationObserver)p.navigationObserver.disconnect();
    if(p.canvas)p.canvas.destroy();if(p.ctl)p.ctl.destroy();
    p.canvas=p.ctl=null;p.partial=null;p.view.replaceChildren();
    withPathGeometryCache(geometry || new Map(),function(){renderPane(p,pages.before);});geometry=null;decorate();
    if(!saved || selected<0 || !p.ctl)return;
    navigate('before',entries[selected],saved.view?{id:saved.view.id,layout:saved.view.legacyLayout || saved.view.members && saved.view.members[0] && saved.view.members[0].layout}:null);
    syncPaneSteps('before');if(ambientOnly)ambientPanes(entries[selected],'before');
    // Retire navigation's framing pass and restore the previously painted
    // camera in this same task. Completion never re-frames the After pane.
    cancelCamera();
    var rec=recordFor(p,section);
    if(rec && saved.board && rec.boardSize)rec.boardSize.restore(saved.board);
    if(p.canvas && saved.camera)p.canvas.camera(saved.camera);
    p.scroll.scrollLeft=saved.x;
    if(rec)p.scroll.scrollTop+=rec.sectionEl.getBoundingClientRect().top-saved.top;
    if(focusLabel){
      var replacement=Array.from(p.view.querySelectorAll('[aria-label]')).find(function(n){return n.tagName===focused.tagName && n.getAttribute('aria-label')===focusLabel;});
      if(replacement)replacement.focus({preventScroll:true});
    }
  }
  /* Rendered record of a section index on one pane. */
  function recordFor(p, index){
    if (!p.ctl) return null;
    if(p.partial!=null)return index===p.partial?(p.ctl.sections || [])[0] || null:null;
    return (p.ctl.sections || []).find(function(r){ return r.number === index + 1; }) || null;
  }
  function decorate(){
    ['before', 'after'].forEach(function(side){
      var p = panes[side]; if (!p.ctl) return;
      Array.prototype.forEach.call(p.view.querySelectorAll('[data-agent-change]'), function(n){ n.removeAttribute('data-agent-change'); });
      function mark(entry, altOnly){
        var t = target(entry, side); if (!t) return;
        var rec = recordFor(p, t.section);
        if (!rec || !rec.sectionEl) return;
        if (t.attr && !altOnly) Array.prototype.forEach.call(rec.sectionEl.querySelectorAll('[' + t.attr + ']'), function(n){
          if (n.getAttribute(t.attr) === String(t.key)) n.setAttribute('data-agent-change', entry.status);
        });
        /* #1493 the same mark on the change's items in Sequence and Steps. */
        compareAltItems(rec, t, entry, pages[side], side).forEach(function(n){ n.setAttribute('data-agent-change', entry.status); });
      }
      entries.forEach(function(entry){ mark(entry, false); });
      /* The chosen change's own status wins on items it shares with other changes. */
      if (entries[selected]) mark(entries[selected], true);
    });
  }
  /* Rendered target of an entry on one side, or null when that side lacks it. */
  function target(entry, side){
    var path = side === 'before' ? entry.beforePath : entry.afterPath, sec = entry.section || {};
    /* Added or removed object: this side lacks it, so show its section here. The engine
       records only the side that holds the object; match the section by reference. */
    if (path == null){
      var index = compareSectionOnSide(entries, pages, entry, side);
      return index >= 0 ? {section:index, kind:'section', attr:null, key:null} : null;
    }
    if (sec[side] == null) return null;
    var t = {section:sec[side], kind:entry.kind, attr:COMPARE_KIND_ATTR[entry.kind], key:null};
    if (entry.cause === 'provider'){ t.attr = entry.kind === 'edge' ? 'data-dv-edge' : 'data-dv-node'; t.key = entry.key ? entry.key[side] : null; return t; }
    if (entry.kind === 'node') t.key = entry.key ? entry.key[side] : null;
    else if (entry.kind === 'step') t.key = entry.step ? entry.step[side] : compareViewLastIndex(path);
    else if (entry.kind === 'edge' || entry.kind === 'panel') t.key = compareViewLastIndex(path);
    else if (entry.kind === 'path' || entry.kind === 'layout' || entry.kind === 'view'){ var rec = compareViewAt(pages[side], path); t.id = rec && rec.id; }
    return t;
  }
  /* Center a changed object; in Explore, first zoom a changed node up to a
     legible size (narrow panes fit whole sections small). Runs after navigation and once after layout; new selections and manual camera
     gestures cancel the pending pass. */
  function frame(p, object, t){
    var token = cameraRevision, ctl=p.ctl;
    function apply(){
      if (destroyed || token !== cameraRevision || !object.isConnected) return;
      /* The Explore viewport that holds the object (a section's shown View can be another record). */
      var vp = null;
      (ctl.sections || []).forEach(function(r){ if (r.viewport && r.viewport.canvasZoom && r.sectionEl && r.sectionEl.contains(object) && r.viewport.isExplore()) vp = r.viewport; });
      var rec=recordFor(p,t.section);
      if(rec && rec.boardSize)rec.boardSize.cancelFit();
      if (t.attr === 'data-dv-node' && vp){
        var width = object.getBoundingClientRect().width, zoom = vp.canvasZoom();
        if (width > 0 && width < COMPARE_LEGIBLE_NODE_PX - 1 && zoom > 0) vp.canvasZoom(Math.min(1, zoom * COMPARE_LEGIBLE_NODE_PX / width));
      }
      if(!vp && (t.attr==='data-dv-node' || t.attr==='data-dv-edge') && rec && rec.boardSize && rec.boardSize.camera){
        var c=rec.boardSize.camera(),w=object.getBoundingClientRect().width,b=cropBounds([object]),board=object.closest('.board');
        if(c && b && board){
          var z=t.attr==='data-dv-node' && w>0?Math.max(c.zoom,Math.min(1,c.zoom*COMPARE_LEGIBLE_NODE_PX/w)):Math.min(c.zoom,(board.clientWidth-48)/b.w);
          var extentW=board.clientWidth/z;
          rec.boardSize.fitSelection({x:b.x+b.w/2-extentW/2,y:b.y+b.h/2-.5,w:extentW,h:1},{left:0,right:0,top:0,bottom:0},Math.min(b.h*z,280)+40);
        }
      }
      cropCentre(p, [object]);
    }
    apply();
    afterLayout(apply);
  }
  function navigate(side, entry, viewId){
    var p = panes[side], t = target(entry, side);
    if(p.partial!=null && (!t || t.section!==p.partial))completeBefore(false);
    if (!p.ctl || !t) return {side:side, shown:false};
    var rec = recordFor(p, t.section), visible = true;
    if (!rec) return {side:side, shown:false};
    if (rec.tabBlock && p.ctl.tabBlocks && p.ctl.tabBlocks[rec.tabBlock - 1]) p.ctl.tabBlocks[rec.tabBlock - 1].select(rec.tab, false);
    if (p.ctl.details) p.ctl.details.close(true);
    if (t.kind === 'view' && p.ctl.views){ var owner = p.ctl.views.owner(rec); visible = !!(t.id && p.ctl.views.select(rec, t.id, undefined, true)); if (visible && owner && owner.selected) rec = owner.selected; }
    else if (p.ctl.views){
      /* One-way sync: open the View the After pane shows, when this side has it. */
      /* View ids can differ between documents (legacy section Views carry the section's place), so fall back to the layout. */
      visible = !!(viewId && (viewId.id && p.ctl.views.ensure(rec, viewId.id, true) || viewId.layout && p.ctl.views.ensure(rec, viewId.layout, true))) || p.ctl.views.ensure(rec, undefined, true);
    }
    if (!visible) return {side:side, shown:false, reason:'view'};
    if (t.kind === 'layout' && t.id && rec.presentation){ if (!(p.ctl.views && p.ctl.views.ensure(rec, t.id, true))) rec.presentation.setView(t.id); }
    if (t.kind === 'step' && rec.stepper && t.key != null) visible = rec.stepper.jumpSource(Number(t.key)) && visible;
    if (t.kind === 'path' && rec.stepper && t.id){
      var d = compareViewAt(pages[side], (entry[side + 'Path'] || '').replace(/\.paths\[\d+\]$/, '')), route = d && diagramPathList(d).find(function(x){ return x.id === t.id; });
      visible = !!(route && rec.stepper.jumpSource(route.indices[0], route.id)) && visible;
    }
    p.ctl.activeTarget = {kind:'diagram', section:rec.number}; if (p.ctl.onChange) p.ctl.onChange();
    var object = null, bestArea = 0;
    /* The largest rendered match: the board copy, not a thumbnail or overview copy. */
    if (t.attr && t.key != null) Array.prototype.forEach.call(rec.sectionEl.querySelectorAll('[' + t.attr + ']'), function(n){
      if (n.getAttribute(t.attr) !== String(t.key) || !n.getClientRects().length) return;
      var r = n.getBoundingClientRect(), area = r.width * r.height;
      if (!object || area > bestArea){ object = n; bestArea = area; }
    });
    /* #1493 Sequence or Steps shown: go to the change's item there. A change on a path this side
       is not showing first switches its Paths choice to All paths. */
    var alt = rec.showViews && rec.showViews.active(), item = null;
    if (alt){
      var items = compareAltItems(rec, t, entry, pages[side], side);
      if (!items.length && /^(step|edge|node|path)$/.test(t.kind) && rec.showViews.state().pathId != null){
        rec.showViews.setState({pathId:null}); items = compareAltItems(rec, t, entry, pages[side], side);
      }
      item = items[0] || null; p.altTarget = item;
    }
    if (alt){
      /* Again after layout: a section shown by this navigation (another reader page) has no
         size until then. */
      if (item){ compareRevealItem(item, p.scroll); afterLayout(function(){ if (item.isConnected) compareRevealItem(item, p.scroll, true); }); }
      else if (rec.sectionEl && rec.sectionEl.scrollIntoView) rec.sectionEl.scrollIntoView({block:'start'});
    }
    else if (object && !cropSelection) frame(p, object, t);
    else if(!cropSelection && rec.viewport && rec.viewport.isExplore())rec.viewport.fitCanvas({left:24,right:24,top:20,bottom:24},null,null,false,true);
    else if (rec.sectionEl && rec.sectionEl.scrollIntoView && (!rec.viewport || !rec.viewport.isExplore())) rec.sectionEl.scrollIntoView({block:'start'});
    var shownView = p.ctl.views && p.ctl.views.current ? p.ctl.views.current(rec) : null;
    var shownLayout = shownView && (shownView.legacyLayout || shownView.members && shownView.members[0] && shownView.members[0].layout);
    return {side:side, shown:true, object:!!(object || item), visible:visible, view:shownView ? {id:shownView.id, layout:shownLayout || null} : null};
  }
  /* ---------- Focused mode (#848 PR 2) ----------
     Step and panel changes show each side's step controls at the change's step, a caption word
     diff, and only the panels whose folded state differs there. Other changes show the full
     panes (node and edge cropping is PR 3). The panes stay rendered and navigated underneath,
     so switching to Full diagram is immediate. */
  function sideSkin(side){
    var name = typeof skin === 'function' ? skin(pages[side]) : skin || pages[side] && pages[side].skin;
    return SKIN_NAMES.indexOf(name) >= 0 ? name : DEFAULT_SKIN;
  }
  function focusSide(entry, side, pathId, src){
    var index = compareSectionOnSide(entries, pages, entry, side), rec = index >= 0 && pages[side] ? sectionRecords(pages[side])[index] : null;
    var d = rec && rec.section && rec.section.diagram;
    if (!d) return null;
    /* A side without steps (the first step added, the only step removed) has no step controls. */
    var steps = Array.isArray(d.steps) ? d.steps : [], paths = steps.length ? diagramPathList(d) : [];
    /* The change's path; for an edited step, a path that contains that step (a caption edit on an
       alternate path has no reader effect to name the path). */
    var path = paths.find(function(x){ return x.id === pathId && (src == null || x.indices.indexOf(src) >= 0); }) ||
      (src != null ? paths.find(function(x){ return x.indices.indexOf(src) >= 0; }) : null) ||
      paths.find(function(x){ return x.id === pathId; }) || paths[0];
    var fold = path ? compareFoldsFor(d, path.id) : null;
    return {side:side, section:index, d:d, steps:steps, pathId:path ? path.id : null, fold:fold, indices:fold ? fold.indices : [], pos:-1, skin:sideSkin(side)};
  }
  /* force: {before, after, pathBefore, pathAfter} opens the given source steps on paths that hold
     them (a step click whose paired step is on another path). */
  function buildFocus(entry, force){
    /* A diagram-only step edit or a path edit (#893) keeps both panes under the step strips. */
    var diagramMode = compareDiagramEntry(entry), aff = diagramMode ? compareAffected(entry, pages) : null;
    if (entry.kind !== 'step' && entry.kind !== 'panel' && !diagramMode) return null;
    var stepFields = entry.kind === 'step' && entry.status === 'modified' ? compareStepFieldNames(entry) : [];
    /* A panel change that affects no numbered step (only the Ambient view before step 1) shows in
       the full diagram, which keeps its Ambient state. */
    if (entry.kind === 'panel' && entry.status === 'modified' && !force){
      var numeric = function(v){ return typeof v === 'number'; };
      var stepped = (entry.effects || []).some(function(e){ return (e.changes || []).some(function(c){ return numeric(c.afterStep) || numeric(c.beforeStep); }); }) ||
        (entry.scopeAfter || []).some(numeric) || (entry.scopeBefore || []).some(numeric);
      if (!stepped){ ambientOnly = true; return null; }
    }
    /* The path of the first effect that changes a numbered step (an earlier path may differ only in Ambient). */
    var isNum = function(v){ return typeof v === 'number'; };
    var effect = (entry.effects || []).find(function(e){ return (e.changes || []).some(function(c){ return isNum(c.afterStep) || isNum(c.beforeStep); }); }) || (entry.effects || [])[0],
        pathId = effect ? effect.pathId : null;
    if (aff && aff.pathId) pathId = aff.pathId;
    /* The step to open: the edited step; for a panel settings change, the first step where the
       panel is visible (the engine's scope), so it does not open where the panel is hidden. */
    var firstStep = function(list){ return (list || []).find(function(v){ return typeof v === 'number'; }); };
    var st = entry.kind === 'step' && entry.step ? entry.step :
      entry.effect === 'declaration' ? (firstStep(entry.scopeAfter) != null ? {before:null, after:firstStep(entry.scopeAfter)} : {before:firstStep(entry.scopeBefore), after:null}) : {};
    /* A settings change: pair the steps first (pairing does not depend on the path) and open on
       the first visible step of its scope that has a pair, so the path chosen below holds a step
       that exists on both sides. */
    if (force) st = {before:force.before, after:force.after};
    if (entry.effect === 'declaration' && !force){
      var section = function(side){ var i = compareSectionOnSide(entries, pages, entry, side), r = i >= 0 && pages[side] ? sectionRecords(pages[side])[i] : null; return r && r.section && r.section.diagram; };
      var dA = section('before'), dB = section('after');
      if (dA && dB){
        var b2a = new Map();
        comparePairs(Array.isArray(dA.steps) ? dA.steps : [], Array.isArray(dB.steps) ? dB.steps : [], [COMPARE_CAPTION_KEY], true).pairs.forEach(function(p){ b2a.set(p[1], p[0]); });
        var vB = (entry.scopeAfter || []).find(function(v){ return typeof v === 'number' && b2a.has(v); });
        if (vB != null) st = {before:b2a.get(vB), after:vB};
      }
    }
    /* The side that holds the step picks the path; the other side follows it. */
    var A, B;
    if (force){ A = focusSide(entry, 'before', force.pathBefore, st.before); B = focusSide(entry, 'after', force.pathAfter, st.after); }
    else if (st.after == null && st.before != null){ A = focusSide(entry, 'before', pathId, st.before); B = focusSide(entry, 'after', A && A.pathId || pathId, st.after); }
    else { B = focusSide(entry, 'after', pathId, st.after); A = focusSide(entry, 'before', B && B.pathId || pathId, st.before); }
    if (!A || !B || !A.indices.length && !B.indices.length) return null;
    var aToB = new Map(), bToA = new Map();
    comparePairs(A.steps, B.steps, [COMPARE_CAPTION_KEY], true).pairs.forEach(function(p){ aToB.set(p[0], p[1]); bToA.set(p[1], p[0]); });
    var ctx = {entry:entry, before:A, after:B, aToB:aToB, bToA:bToA, diagram:diagramMode,
      /* Steps marked "edited": a path edit's changed positions; for a step edit only the step itself
         (steps it carries into are marked "carried" from the folded reader state below). */
      affected:{before:new Set(aff ? aff.before.filter(function(x){ return entry.kind === 'path' || entry.step && x.src === entry.step.before; }).map(function(x){ return x.src; }) : []),
        after:new Set(aff ? aff.after.filter(function(x){ return entry.kind === 'path' || entry.step && x.src === entry.step.after; }).map(function(x){ return x.src; }) : [])},
      diagramOnly:diagramMode ? [] : stepFields.filter(function(f){ return !COMPARE_FOCUS_STEP_FIELD.test(f); })};
    var panelIds = [];
    [B, A].forEach(function(S){ (S.d.panels || []).forEach(function(p){ if (p && p.id && panelIds.indexOf(p.id) < 0) panelIds.push(p.id); }); });
    var nodeIds = Array.from(new Set(Object.keys(A.d.nodes || {}).concat(Object.keys(B.d.nodes || {}))));
    ctx.panelIds = panelIds;
    /* Per-panel declaration difference and per-node tone arrays, computed once. */
    var tonesA = {}, tonesB = {};
    if (A.fold && B.fold) nodeIds.forEach(function(id){ tonesA[id] = A.fold.tone(id); tonesB[id] = B.fold.tone(id); });
    var posA = new Map(); A.indices.forEach(function(src, j){ posA.set(src, j); });
    ctx.posA = posA; ctx.posB = new Map(); B.indices.forEach(function(src, k){ ctx.posB.set(src, k); });
    /* A changed panel setting is display-only when applying it alone to the Before section leaves
       the panel's folded state unchanged (a title, a unit); it then differs at every step where the
       panel is visible. Settings the type's fold reads (a battery's drain rate) show through the
       folded state, which is compared per step. */
    ctx.declDiffers = {};
    panelIds.forEach(function(id){
      var pa = A.fold && A.fold.panels[id], pb = B.fold && B.fold.panels[id];
      ctx.declDiffers[id] = false;
      if (!pa || !pb) return;
      var keys = Object.keys(pa).concat(Object.keys(pb)).filter(function(k, i, all){
        return all.indexOf(k) === i && k !== 'initial' && k !== 'visible' && !compareSame(pa[k], pb[k]);
      });
      if (!keys.length) return;
      /* Computed once per section pair, path and panel while the view is mounted; each trial folds
         only this panel (a panel's fold reads its own declaration and the diagram, not other panels). */
      var cacheKey = JSON.stringify([A.section, B.section, A.pathId, id]);
      if (displayOnlyCache.has(cacheKey)){ ctx.declDiffers[id] = displayOnlyCache.get(cacheKey); return; }
      var own = (A.d.panels || []).find(function(p){ return p && p.id === id; }) || pa;
      var foldOne = function(decl){ return compareFoldsFor(Object.assign({}, A.d, {panels:[decl]}), A.pathId).state(id) || []; };
      var base = foldOne(own);
      var result = keys.some(function(k){
        var q = Object.assign({}, own);
        if (Object.prototype.hasOwnProperty.call(pb, k)) q[k] = pb[k]; else delete q[k];
        var trial = foldOne(q);
        return trial.length === base.length && base.every(function(v, i){ return v === trial[i] || compareSame(v, trial[i]); });
      });
      displayOnlyCache.set(cacheKey, result);
      ctx.declDiffers[id] = result;
    });
    /* Panels that differ at each After position (null = the step has no pair in Before). */
    ctx.diffAt = B.indices.map(function(src, k){
      var srcA = bToA.has(src) ? bToA.get(src) : null, j = srcA == null || !posA.has(srcA) ? -1 : posA.get(srcA);
      if (j < 0) return null;
      var out = panelIds.filter(function(id){ return panelDiffers(ctx, id, j, k); });
      out.tone = nodeIds.some(function(id){ var x = tonesA[id][j], y = tonesB[id][k]; return x !== y && !compareSame(x, y); });
      return out;
    });
    /* Starting step: the edited step, else the first step the change affects, else the first step. */
    var srcA = null, srcB = null;
    if (st.before != null || st.after != null){ srcA = st.before == null ? null : st.before; srcB = st.after == null ? null : st.after; }
    else if (aff && entry.kind === 'path'){
      /* A path edit opens each side on its own first affected step of that path. */
      srcA = aff.before.length ? aff.before[0].src : null; srcB = aff.after.length ? aff.after[0].src : null;
    }
    else {
      /* The first affected step present on both sides, else the first affected step on either side. */
      var changes = [];
      (entry.effects || []).forEach(function(e){ if (e.pathId === B.pathId || e.pathId === A.pathId) changes.push.apply(changes, e.changes || []); });
      var both = changes.find(function(c){ return typeof c.afterStep === 'number' && typeof c.beforeStep === 'number'; }),
          one = changes.find(function(c){ return typeof c.afterStep === 'number' || typeof c.beforeStep === 'number'; }), pick = both || one;
      if (pick){ if (typeof pick.afterStep === 'number') srcB = pick.afterStep; else srcA = pick.beforeStep; }
    }
    /* A settings change opens on the first step of its scope that exists on both sides. */
    if (entry.effect === 'declaration' && !force){
      var pairedB = (entry.scopeAfter || []).find(function(v){ return typeof v === 'number' && ctx.posB.has(v) && bToA.has(v) && posA.has(bToA.get(v)); }),
          pairedA = (entry.scopeBefore || []).find(function(v){ return typeof v === 'number' && posA.has(v) && aToB.has(v) && ctx.posB.has(aToB.get(v)); });
      if (pairedB != null){ srcB = pairedB; srcA = null; }
      else if (pairedA != null){ srcA = pairedA; srcB = null; }
    }
    if (srcA == null && srcB == null) srcB = B.indices[0];
    if (srcA == null && srcB != null && bToA.has(srcB) && entry.kind !== 'step') srcA = bToA.get(srcB);
    if (srcB == null && srcA != null && aToB.has(srcA) && entry.kind !== 'step') srcB = aToB.get(srcA);
    A.pos = srcA == null ? -1 : A.indices.indexOf(srcA); B.pos = srcB == null ? -1 : B.indices.indexOf(srcB);
    if (A.pos < 0 && B.pos < 0){ if (B.indices.length) B.pos = 0; else A.pos = 0; }
    return ctx;
  }
  function panelCell(S, id, pos){
    if (!S.fold || pos < 0) return {missing:'step'};
    var p = S.fold.panels[id];
    if (!p) return {missing:'panel'};
    var states = S.fold.state(id) || [], visibility = S.fold.visibility(id) || [];
    return {panel:p, state:states[pos], states:states, pos:pos, visible:visibility[pos] !== false};
  }
  function panelDiffers(ctx, id, posA, posB){
    var a = panelCell(ctx.before, id, posA), b = panelCell(ctx.after, id, posB);
    if (!a.panel || !b.panel) return !!a.panel !== !!b.panel;
    /* `initial` and `visible` reach the reader through the folded state and visibility compared
       above; other declaration fields (title, unit, ...) show at every step. */
    /* A settings difference shows only where the panel is visible (the engine's scope for it). */
    return a.visible !== b.visible || ctx.declDiffers[id] && (a.visible || b.visible) || a.state !== b.state && !compareSame(a.state, b.state);
  }
  /* Move both sides to position `pos` of `side`'s path; the other side follows the step pairing. */
  function focusStep(side, pos){
    var ctx = focusCtx; if (!ctx || destroyed) return;
    var S = ctx[side], O = ctx[side === 'before' ? 'after' : 'before'], map = side === 'before' ? ctx.aToB : ctx.bToA;
    var src = S.indices[pos], other = map.has(src) ? map.get(src) : null;
    if (other != null && O.indices.indexOf(other) < 0){
      /* The paired step is on another path of the other side: rebuild both sides on paths that hold
         the pair (this side keeps its path). */
      var f = side === 'before' ? {before:src, after:other, pathBefore:S.pathId, pathAfter:O.pathId} : {before:other, after:src, pathBefore:O.pathId, pathAfter:S.pathId};
      var next = null;
      try{ next = buildFocus(ctx.entry, f); }catch(ex){ next = null; }
      if (next){ focusCtx = next; syncPaneSteps(); renderFocus(); return; }
    }
    S.pos = pos; O.pos = other == null ? -1 : O.indices.indexOf(other);
    syncPaneSteps();
    renderFocus();
  }
  /* Keep the full panes under the Focused view on the Focused step and path, so switching to
     Full diagram shows the same step (a side without the step keeps its pane where it is). */
  /* A panel change seen only in Ambient mode: put both full panes in Ambient mode on its section. */
  function ambientPanes(entry, onlySide){
    (onlySide?[onlySide]:['before', 'after']).forEach(function(side){
      var p = panes[side], index = compareSectionOnSide(entries, pages, entry, side);
      if (!p || index < 0) return;
      if(p.partial!=null && p.partial!==index)completeBefore(false);
      if (!p.ctl) return;
      var rec = recordFor(p, index);
      if (rec && rec.stepper && rec.stepper.enterAmbient) try{ rec.stepper.enterAmbient(); }catch(ex){}
    });
  }
  function syncPaneSteps(onlySide){
    var ctx = focusCtx; if (!ctx || destroyed) return;
    (onlySide?[onlySide]:['before', 'after']).forEach(function(side){
      var S = ctx[side], p = panes[side];
      if (!S || S.pos < 0 || !p) return;
      if(p.partial!=null && p.partial!==S.section)completeBefore(false);
      if (!p.ctl) return;
      var rec = recordFor(p, S.section);
      if (rec && rec.stepper && rec.stepper.jumpSource) try{ rec.stepper.jumpSource(S.indices[S.pos], S.pathId); }catch(ex){}
    });
  }
  function stepMarks(ctx, S){
    var edited = new Set();
    entries.forEach(function(e){
      if (e.kind !== 'step' || !e.step || e.step[S.side] == null) return;
      if (compareSectionOnSide(entries, pages, e, S.side) === S.section) edited.add(e.step[S.side]);
    });
    return S.indices.map(function(src, k){
      if (edited.has(src) || ctx.diagram && ctx.affected[S.side].has(src)) return 'edited';
      var kb = S.side === 'after' ? k : ctx.aToB.has(src) && ctx.posB.has(ctx.aToB.get(src)) ? ctx.posB.get(ctx.aToB.get(src)) : -1;
      var d = kb >= 0 ? ctx.diffAt[kb] : null;
      return d && (d.length || d.tone) ? 'carried' : '';
    });
  }
  function cleanFocus(){
    Array.prototype.forEach.call(focus.querySelectorAll('.pbody'), function(body){ try{ if (typeof cancelPanelMotion === 'function') cancelPanelMotion(body); }catch(ex){} });
    focus.replaceChildren();
  }
  function addSkin(node, name){ if (typeof skinClasses === 'function') skinClasses(name).forEach(function(c){ node.classList.add(c); }); }
  function renderText(){
    var box = el('div', 'compare-text');
    textCtx.forEach(function(block){
      var node = el('section', 'compare-text-block'), cols = el('div', 'compare-text-cols');
      node.appendChild(el('h3', 'compare-text-title', block.title));
      var bl = block.before ? block.before.lines : [], al = block.after ? block.after.lines : [];
      ['before', 'after'].forEach(function(side){
        var part = block[side], col = el('div', 'compare-text-side');
        col.setAttribute('data-side', side);
        if (!part){ col.appendChild(el('p', 'compare-text-missing', block.missing)); cols.appendChild(col); return; }
        part.lines.forEach(function(line, i){
          var row = el('div', 'compare-text-line'), body = el('span', 'compare-text-body'), other = side === 'before' ? al[i] : bl[i];
          if (block.numbered) row.appendChild(el('span', 'compare-text-num', String(part.from + i)));
          /* A line with a counterpart at the same position marks its changed words; a line
             without one is wholly removed or added. */
          var mark = side === 'before' ? 'del' : 'ins';
          if (other == null){ if (line !== '') body.appendChild(el(mark, null, line)); }
          else compareLineDiff(side === 'before' ? line : other, side === 'before' ? other : line).forEach(function(run){
            if (run.op !== 'same' && run.op !== mark) return;
            body.appendChild(run.op === 'same' ? doc.createTextNode(run.text) : el(mark, null, run.text));
          });
          row.appendChild(body); col.appendChild(row);
        });
        cols.appendChild(col);
      });
      node.appendChild(cols); box.appendChild(node);
    });
    focus.appendChild(box);
  }
  function renderFocus(){
    cleanFocus();
    if (textCtx){ renderText(); return; }
    var ctx = focusCtx; if (!ctx) return;
    var head = el('div', 'compare-focus-head');
    ['before', 'after'].forEach(function(side){
      var S = ctx[side], box = el('div', 'compare-focus-side'), strip = el('div', 'compare-focus-steps'), marks = stepMarks(ctx, S);
      box.setAttribute('data-side', side); addSkin(box, S.skin);
      box.appendChild(el('h3', 'compare-focus-title', opts.titles && opts.titles[side] || (side === 'before' ? 'Before · current document' : 'After · agent proposal')));
      strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', (side === 'before' ? 'Before' : 'After') + ' steps');
      S.indices.forEach(function(src, k){
        var b = el('button', 'compare-focus-step', String(k + 1));
        b.type = 'button';
        if (k === S.pos) b.setAttribute('aria-current', 'true');
        if (marks[k]) b.setAttribute('data-step-mark', marks[k]);
        b.addEventListener('click', function(){ focusStep(side, k); });
        strip.appendChild(b);
      });
      box.appendChild(strip);
      if (S.pos < 0) box.appendChild(el('p', 'compare-focus-missing', side === 'before' ? 'Step not in the current document' : 'Step not in the proposal'));
      else box.appendChild(el('p', 'compare-focus-caption', compareStepText(S.fold.d.steps[S.pos])));
      if (!S.indices.length) strip.hidden = true;
      head.appendChild(box);
    });
    focus.appendChild(head);
    /* Diagram mode: the panes below show the change; no caption diff or panel rows. */
    if (ctx.diagram) return;
    if (ctx.diagramOnly && ctx.diagramOnly.length)
      focus.appendChild(el('p', 'compare-focus-other', 'Also changed in the diagram: ' + ctx.diagramOnly.join(', ') + '. Use Full diagram to see it.'));
    var A = ctx.before, B = ctx.after;
    if (A.pos >= 0 && B.pos >= 0){
      var ta = compareStepText(A.fold.d.steps[A.pos]), tb = compareStepText(B.fold.d.steps[B.pos]);
      if (ta !== tb){
        var diff = el('p', 'compare-word-diff');
        compareWordDiff(ta, tb).forEach(function(run, i){
          if (i) diff.appendChild(doc.createTextNode(' '));
          diff.appendChild(run.op === 'same' ? doc.createTextNode(run.text) : el(run.op, null, run.text));
        });
        focus.appendChild(diff);
      }
    }
    if (A.pos < 0 || B.pos < 0){
      focus.appendChild(el('p', 'compare-focus-empty', 'No panel comparison: this step is only in ' + (A.pos < 0 ? 'the proposal.' : 'the current document.')));
      return;
    }
    var changed = ctx.diffAt[B.pos] || [];
    if (!changed.length){ focus.appendChild(el('p', 'compare-focus-empty', 'No panel differences at step ' + (B.pos + 1) + '.')); return; }
    changed.forEach(function(id){
      var row = el('div', 'compare-focus-row'), a = panelCell(A, id, A.pos), b = panelCell(B, id, B.pos), mid = el('div', 'compare-focus-change');
      row.setAttribute('data-panel-id', id);
      row.appendChild(focusCell(A, a, 'before'));
      var chips = !a.panel ? ['panel added'] : !b.panel ? ['panel removed'] :
        a.visible !== b.visible ? [(a.visible ? 'shown' : 'hidden') + ' → ' + (b.visible ? 'shown' : 'hidden')].concat(compareValueChips(a.state, b.state)) :
        compareValueChips(a.state, b.state);
      if (!chips.length) chips = ['panel settings changed'];
      var list = el('ul', 'compare-focus-chips');
      chips.forEach(function(text){ var li = el('li'); li.appendChild(el('span', 'compare-focus-chip', text)); list.appendChild(li); });
      mid.appendChild(list);
      /* The run of After steps around this one where the panel differs. */
      var from = B.pos, to = B.pos;
      while (from > 0 && ctx.diffAt[from - 1] && ctx.diffAt[from - 1].indexOf(id) >= 0) from--;
      while (to + 1 < ctx.diffAt.length && ctx.diffAt[to + 1] && ctx.diffAt[to + 1].indexOf(id) >= 0) to++;
      var decl = b.panel || a.panel;
      mid.appendChild(el('p', 'compare-focus-note', compareCarriedText(String(decl.title || decl.id), from + 1, to + 1)));
      row.appendChild(mid);
      row.appendChild(focusCell(B, b, 'after'));
      focus.appendChild(row);
    });
  }
  function focusCell(S, c, side){
    var cell = el('div', 'compare-focus-cell');
    cell.setAttribute('data-side', side); addSkin(cell, S.skin);
    if (!c.panel){ cell.appendChild(el('p', 'compare-focus-missing', side === 'before' ? 'Not in the current document' : 'Not in the proposal')); return cell; }
    if (!c.visible){ cell.appendChild(el('p', 'compare-focus-missing', 'Hidden at this step')); return cell; }
    var p = c.panel, card = el('div', 'pwidget pt-' + (PANEL_TYPES.indexOf(p.type) >= 0 ? p.type : 'unknown'));
    if (p.title) card.appendChild(el('div', 'ptitle', String(p.title)));
    var body = el('div', 'pbody'); card.appendChild(body); cell.appendChild(card);
    try{
      var decl = typeof FlowBrand !== 'undefined' ? Object.assign({}, p, {brand:FlowBrand.effective(S.d.brand, p.brand)}) : p;
      renderPanelBody(body, decl, c.state, S.skin, c.states, c.pos, false);
    }catch(ex){ body.textContent = 'Could not render this panel: ' + ex.message; }
    return cell;
  }
  /* ---------- Node and connection crop (#848 PR 3) ----------
     In Focused mode a node or connection change frames both full panes on the changed node (with
     its direct neighbours) or the connection's endpoints, local or imported. Zoom out widens both
     frames by the same factor; Whole section fits the section. */
  var CROP_ZOOM_OUT = 1.6;
  function cropSideDiagram(entry, side){
    var index = compareSectionOnSide(entries, pages, entry, side), rec = index >= 0 && pages[side] ? sectionRecords(pages[side])[index] : null;
    return {section:index, d:rec && rec.section && rec.section.diagram || null};
  }
  function cropEdgeIndex(entry, side){
    var path = side === 'before' ? entry.beforePath : entry.afterPath;
    if (path == null) return null;
    return entry.cause === 'provider' ? (entry.key ? entry.key[side] : null) : compareViewLastIndex(path);
  }
  /* The nodes to frame on one side: the changed node with its direct neighbours, or a connection's
     endpoints with theirs, from that side's own diagram; null when the side lacks the object. */
  function cropIds(entry, side, d){
    var nodes = d.nodes || {}, edges = Array.isArray(d.edges) ? d.edges : [], ids = [];
    function add(id){ if (id != null && Object.prototype.hasOwnProperty.call(nodes, id) && ids.indexOf(String(id)) < 0) ids.push(String(id)); }
    function neighbours(key){ edges.forEach(function(e){ if (!e) return; if (e.from === key) add(e.to); else if (e.to === key) add(e.from); }); }
    if ((side === 'before' ? entry.beforePath : entry.afterPath) == null) return null;
    if (entry.kind === 'node'){
      var key = entry.key ? entry.key[side] : null;
      if (key == null || !Object.prototype.hasOwnProperty.call(nodes, key)) return null;
      add(key); neighbours(key);
    } else {
      var edge = edges[cropEdgeIndex(entry, side)];
      if (!edge) return null;
      add(edge.from); add(edge.to); neighbours(edge.from); neighbours(edge.to);
    }
    return ids;
  }
  function buildCrop(entry){
    if (entry.kind !== 'node' && entry.kind !== 'edge') return null;
    var S = {before:cropSideDiagram(entry, 'before'), after:cropSideDiagram(entry, 'after')}, own = {}, any = null;
    ['before', 'after'].forEach(function(side){ own[side] = S[side].d ? cropIds(entry, side, S[side].d) : null; if (own[side] && own[side].length && !any) any = own[side]; });
    if (!any) return null;
    var out = {entry:entry, sides:{}};
    var holder = own.after ? 'after' : 'before', holderEdge = entry.kind === 'edge' && S[holder].d ? (S[holder].d.edges || [])[cropEdgeIndex(entry, holder)] : null;
    ['before', 'after'].forEach(function(side){
      var d = S[side].d, other = own[side === 'before' ? 'after' : 'before'], ids = own[side];
      if (!ids && d){
        var has = function(id){ return Object.prototype.hasOwnProperty.call(d.nodes || {}, id); };
        if (holderEdge){
          /* A side without the connection frames its endpoints with their neighbours in this side's diagram. */
          ids = [];
          var add = function(id){ if (id != null && has(id) && ids.indexOf(String(id)) < 0) ids.push(String(id)); };
          [holderEdge.from, holderEdge.to].forEach(function(end){
            add(end);
            (d.edges || []).forEach(function(e){ if (!e) return; if (e.from === end) add(e.to); else if (e.to === end) add(e.from); });
          });
        }
        /* A side without the node frames the node's neighbours that it has (its former neighbours). */
        else ids = other ? other.filter(has) : [];
      }
      ids = ids || [];
      out.sides[side] = {section:S[side].section, ids:ids, edge:entry.kind === 'edge' && own[side] ? cropEdgeIndex(entry, side) : null};
    });
    return out;
  }
  /* The largest rendered copy of each element inside the section, and the Explore viewport that holds them. */
  function cropElements(p, side){
    var c = cropCtx.sides[side], rec = recordFor(p, c.section), found = [];
    if (!rec || !rec.sectionEl) return null;
    function largest(attr, key){
      var best = null, area = 0;
      Array.prototype.forEach.call(rec.sectionEl.querySelectorAll('[' + attr + ']'), function(n){
        if (n.getAttribute(attr) !== String(key) || !n.getClientRects().length) return;
        var r = n.getBoundingClientRect();
        if (!best || r.width * r.height > area){ best = n; area = r.width * r.height; }
      });
      return best;
    }
    c.ids.forEach(function(id){ var n = largest('data-dv-node', id); if (n) found.push(n); });
    if (c.edge != null){ var e = largest('data-dv-edge', c.edge); if (e) found.push(e); }
    var vp = null;
    (p.ctl.sections || []).forEach(function(r){ if (r.viewport && r.viewport.isExplore && r.viewport.isExplore() && r.sectionEl && found[0] && r.sectionEl.contains(found[0])) vp = r.viewport; });
    if (!vp && rec.viewport && rec.viewport.isExplore && rec.viewport.isExplore()) vp = rec.viewport;
    return {elements:found, viewport:vp, rec:rec};
  }
  /* Bounds of the elements in the flow diagram's SVG coordinates (the viewport's fit space). */
  function cropBounds(elements){
    var boxes = [];
    elements.forEach(function(el){
      var svg = el.closest && el.closest('svg[aria-label="flow diagram"]') || el.ownerSVGElement, root = svg && svg.getCTM && svg.getCTM(), ctm = el.getCTM && el.getCTM();
      if (!root || !ctm || !el.getBBox) return;
      var b = el.getBBox(); if (!b.width && !b.height) return;
      var m = root.inverse().multiply(ctm);
      var pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(function(q){ return {x:m.a * q[0] + m.c * q[1] + m.e, y:m.b * q[0] + m.d * q[1] + m.f}; });
      var xs = pts.map(function(q){ return q.x; }), ys = pts.map(function(q){ return q.y; });
      boxes.push({x:Math.min.apply(null, xs), y:Math.min.apply(null, ys), w:Math.max.apply(null, xs) - Math.min.apply(null, xs), h:Math.max.apply(null, ys) - Math.min.apply(null, ys)});
    });
    if (!boxes.length) return null;
    var x = Math.min.apply(null, boxes.map(function(b){ return b.x; })), y = Math.min.apply(null, boxes.map(function(b){ return b.y; }));
    var r = Math.max.apply(null, boxes.map(function(b){ return b.x + b.w; })), bt = Math.max.apply(null, boxes.map(function(b){ return b.y + b.h; }));
    var pad = 16;
    return {x:x - pad, y:y - pad, w:r - x + 2 * pad, h:bt - y + 2 * pad};
  }
  /* The viewport's fit scrolls its own board; in a compare pane the scrolling element can be an
     ancestor (the pane), so centre the cropped elements in every scrolling container between them
     and the pane, innermost first. */
  function cropCentre(p, elements){
    if (!elements.length) return;
    function union(){
      var r = null;
      elements.forEach(function(el){ var b = el.getBoundingClientRect(); if (!b.width && !b.height) return;
        r = r ? {left:Math.min(r.left, b.left), top:Math.min(r.top, b.top), right:Math.max(r.right, b.right), bottom:Math.max(r.bottom, b.bottom)} : {left:b.left, top:b.top, right:b.right, bottom:b.bottom}; });
      return r;
    }
    var view = p.scroll.getBoundingClientRect();
    for (var node = elements[0].parentElement; node; node = node.parentElement){
      if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1){
        var u = union(); if (!u) return;
        var c = node.getBoundingClientRect();
        var left = Math.max(c.left, view.left), right = Math.min(c.right, view.right), top = Math.max(c.top, view.top), bottom = Math.min(c.bottom, view.bottom);
        var controls=node.classList.contains('board') && node.querySelector(':scope > .lg');
        if(controls)top=Math.max(top,controls.getBoundingClientRect().bottom);
        if (right > left) node.scrollLeft += (u.left + u.right) / 2 - (left + right) / 2;
        if (bottom > top) node.scrollTop += (u.top + u.bottom) / 2 - (top + bottom) / 2;
      }
      if (node === p.scroll) break;
    }
  }
  function applyCrop(){
    if (!cropCtx || mode !== 'focused' || destroyed) return;
    var token = cameraRevision, level = cropLevel;
    function apply(){
      if (destroyed || token !== cameraRevision || level !== cropLevel || mode !== 'focused' || !cropCtx) return;
      ['before', 'after'].forEach(function(side){
        var p = panes[side], c = cropCtx.sides[side];
        if (!p || c.section < 0) return;
        if(p.partial!=null && p.partial!==c.section)completeBefore(false);
        if (!p.ctl) return;
        var got = cropElements(p, side);
        if (!got) return;
        var insets = {left:24, right:24, top:20, bottom:24};
        var svg = got.elements[0] && (got.elements[0].closest && got.elements[0].closest('svg[aria-label="flow diagram"]') || got.elements[0].ownerSVGElement) ||
          got.rec.sectionEl.querySelector('svg[aria-label="flow diagram"]');
        /* Explore panes fit with the canvas viewport; a section drawn inline in the document page fits
           with its own board (Diagram zoom). Both take an extent in the diagram's SVG coordinates. */
        var canvas = svg && svg.closest && svg.closest('.boardcanvas'), board = canvas && canvas.parentElement, fit = null, frameW = 0;
        if (got.viewport){ fit = function(ext){ if (ext) got.viewport.fitCanvas(insets, ext); else got.viewport.fitCanvas(insets); }; frameW = p.scroll.clientWidth; }
        else if (got.rec.boardSize && got.rec.boardSize.fitSelection && svg && board){
          /* The inline board keeps its height while zoomed, so it is fitted by width only: the extent's
             height collapses to its centre line. */
          fit = function(ext){
            var vb = svg.viewBox.baseVal, e = ext || {x:vb.x, y:vb.y, w:vb.width, h:vb.height};
            got.rec.boardSize.fitSelection({x:e.x, y:e.y + e.h / 2 - .5, w:e.w, h:1}, {left:insets.left, right:insets.right, top:0, bottom:0}, Math.min(e.h,280)+40);
          };
          frameW = board.clientWidth;
        }
        if (!fit){ if (got.elements[0] && got.elements[0].scrollIntoView) got.elements[0].scrollIntoView({block:'center', inline:'center'}); return; }
        /* Whole section: fit the section's whole diagram and centre it. */
        if (level < 0 || !got.elements.length){ fit(null); if (svg) cropCentre(p, [svg]); return; }
        var b = cropBounds(got.elements);
        if (!b){ fit(null); if (svg) cropCentre(p, [svg]); return; }
        /* Never magnify past about 100%: the crop is at least the frame's width (graph units are pixels
           at 100%), centred on the change. Height is not padded: panels and step controls cover part
           of the pane, and a full-height crop would shrink the change to fit. */
        var minW = Math.max(1, frameW - insets.left - insets.right);
        if (b.w < minW){ b.x -= (minW - b.w) / 2; b.w = minW; }
        if (level > 0){
          var f = Math.pow(CROP_ZOOM_OUT, level), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
          b = {x:cx - b.w * f / 2, y:cy - b.h * f / 2, w:b.w * f, h:b.h * f};
        }
        fit(b);
        cropCentre(p, got.elements);
      });
    }
    apply();
    afterLayout(apply);
    alignSelection();
  }
  function uncrop(){
    if (!cropCtx) return;
    ['before', 'after'].forEach(function(side){
      var p = panes[side], c = cropCtx.sides[side];
      if (!p || !p.ctl || c.section < 0) return;
      var rec = recordFor(p, c.section); if (!rec) return;
      var vp = null;
      (p.ctl.sections || []).forEach(function(r){ if (r.viewport && r.viewport.isExplore && r.viewport.isExplore() && r.sectionEl && rec.sectionEl && r.sectionEl.contains(rec.sectionEl.querySelector('[data-dv-node]'))) vp = r.viewport; });
      try{
        if (vp) vp.fitCanvas({left:24, right:24, top:20, bottom:24});
        else if (rec.boardSize && rec.boardSize.setMode && rec.boardSize.mode) rec.boardSize.setMode(rec.boardSize.mode());
      }catch(ex){}
    });
  }
  function applyMode(){
    var entry = entries[selected], focused = mode === 'focused' && !!(focusCtx || textCtx), steps = focused && !!(focusCtx && focusCtx.diagram);
    focus.hidden = !focused;
    stage.classList.toggle('compare-stage-steps', steps);
    columns.style.visibility = focused && !steps ? 'hidden' : '';
    modeNote.hidden = !(mode === 'focused' && entry && !focusCtx && !cropCtx && !textCtx);
    cropButtons.out.hidden = cropButtons.whole.hidden = !(mode === 'focused' && cropCtx);
    modeButtons.focused.setAttribute('aria-pressed', String(mode === 'focused'));
    modeButtons.full.setAttribute('aria-pressed', String(mode === 'full'));
  }
  function alignSelection(){
    var entry=entries[selected];if(!entry)return;
    var side=entry.section && entry.section.after!=null?'after':'before';
    var index=compareSectionOnSide(entries,pages,entry,side);
    if(index<0)return;
    afterLayout(function(){mirrorNavigation(side,recordFor(panes[side],index));});
  }
  function setMode(m){
    if (destroyed || (m !== 'focused' && m !== 'full')) return mode;
    cancelCamera(); manualSide=null;
    var was = mode; mode = m; applyMode();
    if (m === 'focused' && was !== 'focused') applyCrop();
    /* Leaving a crop: undo the crop's camera (Explore fits the whole diagram, an inline board returns
       to its view mode), then frame the change the Full way (legible node, both panes). */
    else if (m === 'full' && was === 'focused' && cropCtx && selected >= 0){ uncrop(); select(selected); }
    return mode;
  }
  function select(index, initial){
    if (destroyed || !entries.length) return null;
    cancelCamera(); manualSide=null;
    Object.keys(panes).forEach(function(side){panes[side].view.style.paddingTop=panes[side].view.style.paddingBottom='';panes[side].altTarget=null;});
    selected = ((index % entries.length) + entries.length) % entries.length;
    buttons.forEach(function(b, i){ if (b) b.setAttribute('aria-current', String(i === selected)); });
    if (buttons[selected] && buttons[selected].scrollIntoView) buttons[selected].scrollIntoView({block:'nearest'});
    var entry = entries[selected];
    cropLevel = 0; cropSelection = mode === 'focused' && (entry.kind === 'node' || entry.kind === 'edge');
    /* A change that will not be cropped starts from an uncropped camera (the previous crop's zoom is undone). */
    if (cropCtx && !cropSelection) uncrop();
    cropCtx = null;
    var after = navigate('after', entry), before = navigate('before', entry, lastAfterView = after.view);
    var result = {before:before, after:after, label:compareEntryLabel(entry, pages), initial:!!initial};
    decorate();
    ambientOnly = false;
    textCtx = compareTextBlocks(entry);
    try{ focusCtx = textCtx ? null : buildFocus(entry); }catch(ex){ focusCtx = null; }
    syncPaneSteps();
    if (ambientOnly) ambientPanes(entry);
    try{ cropCtx = focusCtx || textCtx ? null : buildCrop(entry); }catch(ex){ cropCtx = null; }
    if (!cropCtx) cropSelection = false;
    renderFocus(); applyMode(); applyCrop();
    if(!cropCtx || mode!=='focused')alignSelection();
    result.focused = mode === 'focused' && !!focusCtx;
    /* A ledger or page-field change shown as a line diff (Focused mode only). */
    result.text = mode === 'focused' && !!textCtx;
    result.cropped = mode === 'focused' && !!cropCtx;
    if (opts.onSelect) opts.onSelect(entry, selected, result);
    return result;
  }
  function onKey(event){
    if (destroyed || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    var t = event.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t && t.isContentEditable) return;
    if (event.key === 'j' || event.key === 'J'){ event.preventDefault(); select(selected + 1); }
    else if (event.key === 'k' || event.key === 'K'){ event.preventDefault(); select(selected - 1); }
  }
  doc.addEventListener('keydown', onKey);
  applyMode();
  if (entries.length) withPathGeometryCache(geometry || new Map(), function(){ select(opening, true); });
  if(panes.before.partial==null)geometry = null;
  return {
    select:select,
    next:function(){ return select(selected + 1); },
    previous:function(){ return select(selected - 1); },
    selected:function(){ return selected; },
    count:function(){ return entries.length; },
    setMode:setMode,
    mode:function(){ return mode; },
    label:function(i){ return entries[i] ? compareEntryLabel(entries[i], pages) : ''; },
    views:function(){ return {before:panes.before.view, after:panes.after.view}; },
    /* Sides that could not be rendered: [{side, message}]. */
    errors:function(){ return renderErrors.slice(); },
    /* Acceptance validates any Before sections deferred during navigation. */
    finish:function(){ completeBefore(true);return renderErrors.slice(); },
    setSkin:function(name){
      skin = name; var ok = false;
      ['before', 'after'].forEach(function(side){ if (panes[side].ctl && typeof applySkinClasses === 'function') ok = applySkinClasses(doc.body, panes[side].view, name) || ok; });
      /* The Focused view draws its panels with the side's skin: redraw them with the new one. */
      if (focusCtx && !destroyed){ focusCtx.before.skin = sideSkin('before'); focusCtx.after.skin = sideSkin('after'); renderFocus(); }
      return ok;
    },
    destroy:function(){
      if (destroyed) return; destroyed = true;
      cancelCamera();cancelCompletion();
      cleanFocus();
      doc.removeEventListener('keydown', onKey);
      ['before', 'after'].forEach(function(side){
        var p = panes[side]; if (!p) return;
        if(p.unlisten)p.unlisten();
        if(p.navigationObserver)p.navigationObserver.disconnect();
        try{ if (p.canvas) p.canvas.destroy(); }catch(ex){}
        try{ if (p.ctl) p.ctl.destroy(); }catch(ex){}
      });
      host.replaceChildren();
    }
  };
}

/* Public page entry point: the viewer and Workbench bundles keep their
   functions private, so pages that host a compare view (the local Git Compare
   tool, #849) reach it here. */
if (typeof window !== 'undefined') window.FlowviewCompare = {
  version:1,
  normalize:function(raw){ return normalize(raw); },
  compare:function(before, after){ return compareDocuments(before, after); },
  mount:function(host, opts){ return mountCompareView(host, opts); },
  resolve:typeof FlowTopology !== 'undefined' ? function(raw, context){ return FlowTopology.resolveSource(raw, context); } : null,
  liveOwners:function(){ return compareViewLiveOwners; }
};
