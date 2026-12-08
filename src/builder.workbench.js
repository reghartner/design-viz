/* Workbench composition, outline/diff and interaction/preview coordination.
   Session, inspector, commands and I/O owners are assembled before this file. */
function panelAuthoringCatalog(){
  return PanelRegistry.types().filter(function(type){return !!panelAuthoring(type).picker;}).map(function(type){
    return Object.assign({type:type},panelAuthoring(type).picker);
  }).sort(function(a,b){return (a.order || 0)-(b.order || 0) || a.type.localeCompare(b.type);});
}

function starterCountLine(spec){
  var nodes = 0, steps = 0, panels = 0;
  specSectionPaths(spec).forEach(function(rec){
    var d = specValueAt(spec, rec.diagram);
    if (!d) return;
    nodes += Object.keys(d.nodes || {}).length;
    steps += (d.steps || []).length;
    panels += (d.panels || []).length;
  });
  return nodes + (nodes === 1 ? ' node · ' : ' nodes · ') +
    steps + (steps === 1 ? ' step · ' : ' steps · ') + panels + (panels === 1 ? ' panel' : ' panels');
}
/* Search the source tree, including nodes omitted from layout and hidden
   tabs. Keep raw paths and rendered section ordinals together. */
function builderOutline(raw, query){
  var entries = [], terms = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  specSectionPaths(raw).forEach(function(rec, section){
    var sec = specValueAt(raw, rec.section) || {}, d = specValueAt(raw, rec.diagram) || {};
    var ti = rec.section.indexOf('tabs');
    var tab = ti >= 0 ? {block: rec.section[ti - 1], tab: rec.section[ti + 1]} : null;
    var parent = ti >= 0 ? specValueAt(raw, rec.section.slice(0, ti + 2)) : null;
    var context = (parent ? (parent.label || 'Tab ' + (tab.tab + 1)) + ' / ' : '') + (sec.heading || 'Untitled section') + ' · Section ' + (section + 1);
    function add(kind, label, extra, detail){
      var target = Object.assign({section: section, kind: kind}, extra || {});
      var path = builderTargetPath(raw, target);
      detail = kind + (detail ? ' · ' + detail : '');
      var haystack = (kind + ' ' + label + ' ' + detail + ' ' + context + ' ' + builderPathString(path)).toLowerCase();
      if (terms.every(function(term){ return haystack.indexOf(term) >= 0; }))
        entries.push({label: label, detail: detail, context: context, target: target, path: path, tab: tab});
    }
    add('section', sec.heading || 'Section ' + (section + 1));
    function bulletEntries(items,ancestry){
      (Array.isArray(items)?items:[]).forEach(function(item,i){
        var address=ancestry.concat([i]),label=typeof item==='string'?item:item && item.text;
        if(item==null)return;
        add('bullet',label || 'Untitled point',{index:address[0],bulletPath:address},address.map(function(n){return n+1;}).join('.'));
        if(item && Array.isArray(item.sub))bulletEntries(item.sub,address);
      });
    }
    bulletEntries(sec.bullets,[]);
    sectionContracts(sec).forEach(function(rec){
      add('contract',rec.value.title || 'On the wire',{card:rec.key},(rec.key === 'legacy' ? 'legacy card' : 'card ' + (Number(rec.key)+1)) + (rec.value.id ? ' · ' + rec.value.id : ''));
    });
    Object.keys(d.nodes || {}).forEach(function(id){ add('node', (d.nodes[id] || {}).title || (d.nodes[id] || {}).text || id, {id: id}, id); });
    Object.keys(d.groups || {}).forEach(function(id){ add('group', (d.groups[id] || {}).title || id, {id: id}, id); });
    (Array.isArray(d.edges) ? d.edges : []).forEach(function(e, index){
      if (e) add('edge', e.label || e.from + ' → ' + e.to, {index: index}, (index + 1) + ' · ' + e.from + ' → ' + e.to);
    });
    (Array.isArray(d.panels) ? d.panels : []).forEach(function(p, index){
      if (p) add('panel', p.title || p.id || 'Untitled panel', {index: index}, p.type + ' · ' + p.id);
    });
    (Array.isArray(d.steps) ? d.steps : []).forEach(function(s, index){
      if (s) add('step', s.text || s.id || 'Untitled step', {index: index}, (index + 1) + (s.id ? ' · ' + s.id : ''));
    });
  });
  return entries;
}
function builderInsertTargetText(raw, sectionIdx){
  /* the descriptive part of the insert-target label: "section N · heading",
     prefixed with the tab name when the target section lives inside a tabs
     block. A blank/whitespace tab label falls back to "tab N". Returns null
     when the section ordinal has no section. */
  var rec = specSectionPaths(raw || {})[sectionIdx];
  if (!rec) return null;
  var sec = specValueAt(raw, rec.section);
  var name = sec && typeof sec.heading === 'string' && sec.heading ? ' · ' + sec.heading : '';
  var tabName = '';
  var path = rec.section;
  var ti = path.indexOf('tabs');
  if (ti >= 0 && typeof path[ti + 1] === 'number'){
    var tabsArr = specValueAt(raw, path.slice(0, ti + 1));
    var tab = Array.isArray(tabsArr) ? tabsArr[path[ti + 1]] : null;
    var raw2 = tab && typeof tab.label === 'string' ? tab.label.trim() : '';
    var label = raw2 || ('tab ' + (path[ti + 1] + 1));
    tabName = 'tab “' + label + '” › ';
  }
  return 'into ' + tabName + 'section ' + (sectionIdx + 1) + name;
}

/* ---------------- hosted starter manifest ----------------
   A hosted workbench can ship a starters.json BESIDE the page and grow
   it over time without rebuilding: a top-level array (or
   {"starters": [...]}) of {name, spec} entries, desc optional. Invalid
   entries are skipped and counted so one typo never hides the rest. */

function parseStarterManifest(text){
  var data;
  try { data = JSON.parse(text); }
  catch (ex){ return {error: 'starters.json is not valid JSON (' + ex.message + ')'}; }
  var list = Array.isArray(data) ? data :
             (data && Array.isArray(data.starters) ? data.starters : null);
  if (!list) return {error: 'starters.json must be an array of {name, spec} entries (or {"starters": [...]})'};
  var entries = [], skipped = 0;
  list.forEach(function(e){
    var ok = e && typeof e.name === 'string' && e.name.trim() &&
             e.spec && typeof e.spec === 'object' && !Array.isArray(e.spec);
    if (ok) entries.push({name: e.name.trim(),
                          desc: typeof e.desc === 'string' ? e.desc : 'from starters.json',
                          spec: e.spec});
    else skipped++;
  });
  return {entries: entries, skipped: skipped};
}

/* ---------------- clickable validation findings ----------------
   Validator and lint messages open with a field path relative to the
   normalized PAGE object ("blocks[0].tabs[1].sections[0].diagram.
   edges[3].kind: ..."). These helpers turn that prefix back into a
   character range of the RAW editor text so a click on the message
   selects the offending JSON — falling back to the nearest existing
   parent when the exact leaf is not in the text. */

function parseValidationPath(message){
  /* leading "ERROR " / "warn " labels are tolerated; returns the path
     segment array or null when the message carries no field path */
  var input = (message || '').replace(/^(?:ERROR\s+|warn\s+)/, '');
  if (/^\(whole document\)\s*:/.test(input)) return [];
  var out = [], i = 0;
  while (i < input.length){
    var m;
    if (input[i] === '"'){
      var end = jsonSkipString(input, i);
      try { out.push(JSON.parse(input.slice(i, end))); } catch (ex){ return null; }
      i = end;
    } else {
      m = /^[A-Za-z0-9_$-]+/.exec(input.slice(i));
      if (!m || (!out.length && !/^[A-Za-z_]/.test(m[0]))) return null;
      out.push(m[0]); i += m[0].length;
    }
    while ((m = /^\[(\d+)\]/.exec(input.slice(i)))){
      out.push(parseInt(m[1], 10)); i += m[0].length;
    }
    if (/^\s*:/.test(input.slice(i))) return out;
    if (input[i] !== '.') return null;
    i++;
  }
  return null;
}
function findingLocation(text, raw, message, rawPath){
  /* character range for a validation message. The validator addresses
     the normalized PAGE object; a leading "page" token names that same
     object. Remaining tokens are resolved GREEDILY against the parsed
     raw JSON — at each object level the longest dot-join of remaining
     string tokens that names a real member wins, so author ids that
     contain dots still resolve. Unresolvable tails retreat to the
     nearest existing parent (exact: false). rawPath supplies an explicit
     editor path for diff findings, using the same locator and fallback. */
  var tokens = rawPath || parseValidationPath(message);
  if (!tokens) return null;
  if (!rawPath && tokens[0] === 'page') tokens = tokens.slice(1);
  var base, node;
  if (rawPath){ base = []; node = raw; }
  else if (raw && raw.page){ base = ['page']; node = raw.page; }
  else if (raw && (raw.blocks || raw.sections)){ base = []; node = raw; }
  else if (raw && raw.nodes && raw.rows){
    /* normalize() wrapped the bare diagram as sections[0].diagram */
    if (tokens.length >= 2 && tokens[0] === 'sections' && tokens[1] === 0){
      tokens = tokens.slice(2);
      if (tokens[0] === 'diagram') tokens = tokens.slice(1);
    } else if (tokens.length){
      return null; /* the message names page furniture a bare diagram lacks */
    }
    base = []; node = raw;
  } else return null;
  var path = base.slice();
  var i = 0;
  while (i < tokens.length && node != null && typeof node === 'object'){
    if (Array.isArray(node)){
      if (typeof tokens[i] !== 'number') break;
      path.push(tokens[i]);
      node = node[tokens[i]];
      i++;
    } else {
      var key = null, j;
      for (j = rawPath ? i + 1 : tokens.length; j > i; j--){
        var joined = tokens.slice(i, j).map(String).join('.');
        if (Object.prototype.hasOwnProperty.call(node, joined)){ key = joined; break; }
      }
      if (key == null) break;
      path.push(key);
      node = node[key];
      i = j;
    }
  }
  var exact = i === tokens.length;
  var loc = jsonLocate(text, path);
  while (!loc && path.length){ path.pop(); loc = jsonLocate(text, path); exact = false; }
  if (!loc) loc = jsonLocate(text, []);
  if (!loc) return null;
  return {start: loc.start, end: loc.end, exact: exact};
}

/* ---------------- draft vs baseline ---------------- */

function diffSpecs(oldObj, newObj){
  var findings = [], ranks = new Map(), ends = new Map(), ordinal = 0;
  function object(v){ return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function list(v){ return Array.isArray(v) ? v : []; }
  function index(v, path){
    ranks.set(JSON.stringify(path), ordinal++);
    if (v && typeof v === 'object') Object.keys(v).forEach(function(k){
      index(v[k], path.concat([Array.isArray(v) ? Number(k) : k]));
    });
    ends.set(JSON.stringify(path), ordinal);
  }
  index(newObj, []);
  function existing(path){
    path = path.slice();
    while (path.length && !ranks.has(JSON.stringify(path))) path.pop();
    return path;
  }
  function add(path, kind, text, order){
    var target = existing(path), key = JSON.stringify(target);
    findings.push({path: builderPathString(target), kind: kind, text: text,
      order: order == null ? (kind === 'removed' ? ends.get(key) - 0.5 : ranks.get(key)) : order,
      seq: findings.length});
  }
  function fields(a, b, keys, path, label){
    a = object(a); b = object(b);
    keys.forEach(function(k){
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k]))
        add(path.concat([k]), 'changed', label + ' ' + k + ' changed');
    });
  }
  /* compare EVERY key present on either side (minus the identity keys the
     pairing used) — a whitelist here silently hides material edits like a
     node link, a panel initial, or a contract row's hot flag */
  function allFields(a, b, path, label, except){
    a = object(a); b = object(b);
    var seen = {};
    Object.keys(a).concat(Object.keys(b)).forEach(function(k){
      if (seen[k] || (except && except.indexOf(k) >= 0)) return;
      seen[k] = true;
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k]))
        add(path.concat([k]), 'changed', label + ' ' + k + ' changed');
    });
  }
  /* Match full identity first; optional similarity disambiguates repeated
     headings. A unique endpoint residual allows an edge kind edit. */
  function pairs(a, b, same, score){
    var matches = new Map(), used = new Set(), candidates = [];
    a.forEach(function(x, i){ b.forEach(function(y, j){
      if (same(x, y)) candidates.push({i: i, j: j, score: score ? score(x, y) : 0});
    }); });
    candidates.sort(function(x, y){
      return y.score - x.score || Math.abs(x.i - x.j) - Math.abs(y.i - y.j) || x.i - y.i || x.j - y.j;
    });
    candidates.forEach(function(c){
      if (!used.has(c.i) && !matches.has(c.j)){ used.add(c.i); matches.set(c.j, c.i); }
    });
    return {matches: matches, used: used};
  }
  function compareList(a, b, path, key, label, except, endpoints){
    a = list(a); b = list(b);
    var match = pairs(a, b, function(x, y){
      return key(object(x)) === key(object(y)) && (!endpoints || endpoints(x) === endpoints(y));
    });
    if (endpoints) a.forEach(function(x, i){
      if (match.used.has(i)) return;
      var oldLeft = a.filter(function(v, k){ return !match.used.has(k) && endpoints(v) === endpoints(x); });
      var newLeft = b.map(function(v, j){ return j; }).filter(function(j){
        return !match.matches.has(j) && endpoints(b[j]) === endpoints(x);
      });
      if (oldLeft.length === 1 && newLeft.length === 1){ match.used.add(i); match.matches.set(newLeft[0], i); }
    });
    b.forEach(function(v, j){
      var itemPath = path.concat([j]), name = label + ' ' + key(object(v));
      if (!match.matches.has(j)) add(itemPath, 'added', name + ' added');
      else allFields(a[match.matches.get(j)], v, itemPath, name, except);
    });
    a.forEach(function(v, i){
      if (!match.used.has(i)) add(path, 'removed', label + ' ' + key(object(v)) + ' removed');
    });
  }
  function page(raw){ return object(object(raw).page || raw); }
  function sections(raw){
    var p = page(raw), base = object(raw).page ? ['page'] : [];
    var key = Array.isArray(p.blocks) ? 'blocks' : 'sections', result = [], tabs = [];
    if (p.nodes && p.rows) return {refs: [{value: {diagram: p}, path: [], diagram: []}], tabs: [], base: base};
    list(p[key]).forEach(function(b, i){
      var path = base.concat([key, i]);
      if (Array.isArray(object(b).tabs)) b.tabs.forEach(function(t, j){
        var tabPath = path.concat(['tabs', j]);
        tabs.push({value: object(t), path: tabPath});
        list(object(t).sections).forEach(function(sec, k){
          var sp = tabPath.concat(['sections', k]);
          result.push({value: object(sec), path: sp, diagram: sp.concat(['diagram'])});
        });
      });
      else result.push({value: object(b), path: path, diagram: path.concat(['diagram'])});
    });
    return {refs: result, tabs: tabs, base: base.concat([key])};
  }
  function heading(ref){ return typeof ref.value.heading === 'string' ? ref.value.heading : ''; }
  function similarity(a, b){
    var an = Object.keys(object(object(a.value.diagram).nodes));
    var bn = object(object(b.value.diagram).nodes);
    var af = list(object(a.value.contract).fields), bf = list(object(b.value.contract).fields);
    var shared = an.filter(function(k){ return Object.prototype.hasOwnProperty.call(bn, k); }).length;
    af.forEach(function(f){ if (bf.some(function(g){ return object(f).k === object(g).k; })) shared++; });
    return shared + (object(a.value.contract).title === object(b.value.contract).title ? 0.25 : 0);
  }
  var old = sections(oldObj), next = sections(newObj);
  var tabs = pairs(old.tabs, next.tabs, function(a, b){ return a.value.label === b.value.label; });
  function container(path){
    var target = null, key = JSON.stringify(path);
    tabs.matches.forEach(function(oi, ni){
      var ot = old.tabs[oi], nt = next.tabs[ni];
      if (JSON.stringify(ot.path.concat(['sections'])) === key) target = nt.path.concat(['sections']);
      if (!target && JSON.stringify(ot.path.slice(0, -1)) === key) target = nt.path.slice(0, -1);
    });
    if (!target){
      target = next.base.concat(path.slice(old.base.length));
      if (!Array.isArray(specValueAt(newObj, target))) target = next.base;
    }
    return existing(target);
  }
  fields(page(oldObj), page(newObj), ['title', 'skin'], object(newObj).page ? ['page'] : [], 'page');
  var match = pairs(old.refs, next.refs, function(a, b){ return heading(a) === heading(b); }, similarity);
  next.refs.forEach(function(ref, j){
    var label = heading(ref) || 'section ' + (j + 1), path = ref.path;
    if (!match.matches.has(j)){ add(path, 'added', 'section ' + label + ' added'); return; }
    var prev = old.refs[match.matches.get(j)];
    var a = object(prev.value.diagram), b = object(ref.value.diagram), dp = ref.diagram;
    var an = object(a.nodes), bn = object(b.nodes);
    Object.keys(bn).forEach(function(id){
      var np = dp.concat(['nodes', id]);
      if (!Object.prototype.hasOwnProperty.call(an, id)) add(np, 'added', label + ': node ' + id + ' added');
      else allFields(an[id], bn[id], np, label + ': node ' + id);
    });
    Object.keys(an).forEach(function(id){
      if (!Object.prototype.hasOwnProperty.call(bn, id)) add(dp.concat(['nodes']), 'removed', label + ': node ' + id + ' removed');
    });
    function endpoints(e){ e = object(e); return JSON.stringify([e.from, e.to]); }
    compareList(a.edges, b.edges, dp.concat(['edges']), function(e){
      return e.from + '->' + e.to + (edgeHasId(e) ? '#' + e.id : '') + (e.kind ? '(' + e.kind + ')' : '');
    }, label + ': edge', ['from', 'to'], endpoints);
    var as = list(a.steps), bs = list(b.steps);
    if (as.length !== bs.length) add(dp.concat(['steps']), 'changed', label + ': step count changed (' + as.length + ' → ' + bs.length + ')');
    bs.forEach(function(step, i){
      if (i < as.length) allFields(as[i], step, dp.concat(['steps', i]), label + ': step ' + (i + 1));
    });
    compareList(a.panels, b.panels, dp.concat(['panels']), function(p){ return p.id; }, label + ': panel', ['id']);
    compareList(prev.value.contracts,ref.value.contracts,path.concat(['contracts']),function(c){return c.id || c.title || 'Contract';},label+': contract block',['id']);
    compareList(object(prev.value.contract).fields, object(ref.value.contract).fields,
      path.concat(['contract', 'fields']), function(f){ return f.k; }, label + ': contract field', ['k']);
  });
  old.refs.forEach(function(ref, i){
    if (match.used.has(i)) return;
    var parent = ref.path.slice(0, -1), target = container(parent), order;
    /* Place a removed section before its next surviving old neighbour. */
    for (var k = i + 1; k < old.refs.length; k++){
      if (JSON.stringify(old.refs[k].path.slice(0, -1)) !== JSON.stringify(parent)) continue;
      var found = -1;
      match.matches.forEach(function(oi, ni){ if (oi === k) found = ni; });
      if (found >= 0){
        if (JSON.stringify(next.refs[found].path.slice(0, -1)) !== JSON.stringify(target)) continue;
        order = ranks.get(JSON.stringify(next.refs[found].path)) - 0.5;
        break;
      }
    }
    add(target, 'removed', 'section ' + (heading(ref) || 'section ' + (i + 1)) + ' removed', order);
  });
  next.tabs.forEach(function(t, i){
    if (!tabs.matches.has(i)) add(t.path.concat(['label']), 'added', 'tab ' + t.value.label + ' added');
  });
  old.tabs.forEach(function(t, i){
    if (!tabs.used.has(i)) add(container(t.path.slice(0, -1)), 'removed', 'tab ' + t.value.label + ' removed');
  });
  findings.sort(function(a, b){ return a.order - b.order || a.seq - b.seq; });
  return findings.map(function(f){ return {path: f.path, kind: f.kind, text: f.text}; });
}

function diffSpecTexts(baselineText, currentText){
  var oldObj, newObj;
  try { oldObj = JSON.parse(baselineText); }
  catch (ex){ return {error: 'baseline JSON is unparseable'}; }
  try { newObj = JSON.parse(currentText); }
  catch (ex){ return {error: 'current JSON is unparseable'}; }
  return {findings: diffSpecs(oldObj, newObj)};
}

/* parse the persisted open/closed state of the editor sections (insert /
   JSON source). Anything unreadable falls back to open — a corrupt store
   never hides controls. The inspector section is content-driven (it opens
   whenever something is selected) and is deliberately not persisted. */
function builderSectionPrefs(rawText){
  var prefs = {insert: true, source: true};
  if (typeof rawText !== 'string' || !rawText) return prefs;
  var v = null;
  try { v = JSON.parse(rawText); } catch (ex){ return prefs; }
  if (v && typeof v === 'object'){
    if (typeof v.insert === 'boolean') prefs.insert = v.insert;
    if (typeof v.source === 'boolean') prefs.source = v.source;
  }
  return prefs;
}

/* assigned by initWorkbenchBuilder; boot's message list calls it when a
   finding is clicked (boot renders messages before the builder starts,
   so the indirection is checked at click time) */
var BUILDER_JUMP_TO_FINDING = null;

/* ---------------- DOM wiring (workbench only) ---------------- */

function initWorkbenchBuilder(opts){
  var life=createWorkbenchLifetime(),outlineLife=createWorkbenchLifetime(),diffLife=createWorkbenchLifetime();
  life.own(function(){outlineLife.destroy();});life.own(function(){diffLife.destroy();});
  var view = opts.view, src = opts.src;
  var motion=createWorkbenchMotionLifetime({document:document,window:window,view:view,active:opts.isActive,
    activityTarget:document.getElementById('workbench-workspace')});
  life.own(function(){motion.destroy();});
  life.listen(view,'dv:pathrender',motion.refresh);
  function render(request){ hideDiff();var result=opts.render(request || {origin:'navigation'});refreshClipboardActions();return result; }
  var guide = document.getElementById('guide');
  var diffbox = document.getElementById('diffbox');
  var diffBtn = document.getElementById('spec-diff');
  var targetLabel = document.getElementById('btarget');
  var addModeExit = document.getElementById('addmode-exit');
  var undoBtn = document.getElementById('undo-builder');
  var redoBtn = document.getElementById('redo-builder');
  var historyStatus = null;
  if(undoBtn && undoBtn.parentNode){
    historyStatus=document.createElement('span');historyStatus.id='builder-history-status';
    historyStatus.className='workspace-history-feedback';historyStatus.hidden=true;
    historyStatus.setAttribute('role','status');historyStatus.setAttribute('aria-live','polite');historyStatus.setAttribute('aria-atomic','true');
    undoBtn.parentNode.appendChild(historyStatus);life.own(function(){historyStatus.remove();});
  }
  var secInsert = document.getElementById('sec-insert');
  var secInspect = document.getElementById('sec-inspect');
  var secSource = document.getElementById('sec-source');

  /* ---- collapsible editor sections: restore + persist open state ---- */
  var SECS_KEY = 'dv-workbench-secs';
  function persistSections(){
    try {
      localStorage.setItem(SECS_KEY, JSON.stringify({
        insert: !secInsert || secInsert.open,
        source: !secSource || secSource.open
      }));
    } catch (ex){ /* storage unavailable: state just resets per load */ }
  }
  (function restoreSections(){
    var stored = null;
    try { stored = localStorage.getItem(SECS_KEY); } catch (ex){}
    var prefs = builderSectionPrefs(stored);
    if (secInsert) secInsert.open = opts.workspace && !stored ? false : prefs.insert;
    if (secSource && !opts.workspace) secSource.open = prefs.source;
  })();
  if (secInsert) life.listen(secInsert,'toggle', persistSections);
  if (secSource) life.listen(secSource,'toggle', persistSections);
  function sourceVisible(){
    return (!secSource || secSource.open) &&
      (!opts.workspace || opts.workspace.tool() === 'json');
  }
  function openSource(){
    if (opts.workspace) opts.workspace.showTool('json', {closeUtilities:true});
    if (secSource && !secSource.open) secSource.open = true; /* toggle listener persists */
  }
  /* Inspector content can refresh while a different workspace stays active. */
  function revealInspector(){
    if (!secInspect) return;
    secInspect.hidden = false;
    if (!secInspect.open) secInspect.open = true;
  }
  function retireInspector(){inspector.retire();}
  var interactions=null;

  var cloudPersistence=null;
  var workingFile=null,workingView=null,workingOperation=0,workingHeartbeat=null,workingBrowser=createBuilderBrowserIO(document,window);
  var localRepository=null,localGrantSerial=0,localRefreshOperation=0,localRefreshing=false,localRefreshMessage='',localCapabilityRevision=-1,localCapabilityContext=null;
  var localSourceButton=document.getElementById('local-sources-select'),localRefreshButton=document.getElementById('local-sources-refresh'),localRefreshStatus=document.getElementById('local-sources-status');
  var localSiteButton=document.getElementById('local-sources-site');
  function bindLocalRepository(value){
    localRefreshOperation++;localRefreshing=false;localRefreshMessage='';
    localRepository=value?{handle:value.handle,path:value.path,selectionId:value.selectionId || (session.topologyContext() || {}).localSource?.selectionId || null,grant:++localGrantSerial}:null;
    refreshLocalSourcesStatus();
  }
  function localContextMetadata(){
    var revision=session.snapshot().topologyRevision;
    if(revision!==localCapabilityRevision){
      var frozen=session.topologyContext(),source=frozen && frozen.localSource;
      localCapabilityContext=frozen?{id:frozen.id,local:frozen.local,unresolved:isUnresolvedLocalTopology(frozen),localSource:source?{selectionId:source.selectionId,path:source.path,rootLabel:source.rootLabel,capturedAt:source.capturedAt,sha256:source.sha256,providerCount:Array.isArray(source.providers)?source.providers.length:null}:null}:null;
      localCapabilityRevision=revision;
    }
    return localCapabilityContext;
  }
  function selectedLocalBinding(context){
    var selected=context && context.localSource && context.localSource.selectionId;
    return localRepository && (localRepository.selectionId || null)===(selected || null)?localRepository:null;
  }
  function refreshLocalSourcesStatus(){
    if(!session)return;
    var context=localContextMetadata(),source=context && context.localSource,binding=selectedLocalBinding(context),cloud=!!(cloudPersistence && cloudPersistence.attachment());
    if(localSourceButton)localSourceButton.disabled=cloud || localRefreshing;
    if(localSiteButton)localSiteButton.disabled=cloud || localRefreshing || !(context && context.local);
    if(localRefreshButton){localRefreshButton.disabled=cloud || localRefreshing;localRefreshButton.textContent=localRefreshing?'Refreshing local sources…':(!binding || !binding.handle) && context && context.local?'Reconnect local sources…':'Refresh local sources';}
    if(localRefreshStatus){
      var label=source && source.rootLabel || 'No local provider repository selected';
      localRefreshStatus.textContent=cloud?'This cloud project uses its saved cloud provider snapshot. Local source refresh is unavailable for cloud projects.':
        (context && context.unresolved?'Imports unresolved; last valid preview retained. ':'')+(source?'Local preview: '+label+(source.path?' · '+source.path:'')+'. Viewed snapshot: '+new Date(source.capturedAt).toLocaleString()+(source.sha256?' · SHA-256 '+source.sha256.slice(0,12)+' · '+source.providerCount+' providers':'')+'. ':'')+
        (localRefreshMessage || (binding && binding.handle?'Saved providers update only when you refresh.':source?'The saved snapshot works offline. Select a repository or use the consumer helper with --source-repo to reconnect.':'Select a separate local source repository to resolve imports. The consumer need not be in Canon.'))+
        ' Local preview does not publish providers. Provider changes must deploy with the consumer or first; a folder label does not identify a worktree.';
      localRefreshStatus.dataset.state=localRefreshing?'refreshing':localRefreshMessage.indexOf('Refresh failed:')===0?'failed':'ready';
    }
  }
  function localRefreshBlocked(){return !!(interactions && interactions.busy() || inspector && inspector.busy(view) || document.querySelector('dialog[open]') || agentChat && agentChat.localRefreshBlocked && agentChat.localRefreshBlocked());}
  function localSourcesCapability(){
    var context=localContextMetadata(),source=context && context.localSource,binding=selectedLocalBinding(context),code='ready',message='Refresh the selected local provider repository.';
    if(cloudPersistence && cloudPersistence.attachment()){code='cloud_project';message='Cloud projects use their saved cloud provider snapshot; disk refresh is unavailable.';}
    else if(!binding){code='reconnect_required';message='Run the consumer helper refresh-sources --source-repo <repository>, or use desktop File → Use local source repository.';}
    else if(!binding.handle)message='Ready for the consumer helper to refresh its selected source repository. Desktop File refresh requires a separate browser directory grant.';
    function bounded(value,max){return typeof value==='string' && new TextEncoder().encode(value).length<=max?value:null;}
    // local tells the helper this consumer's providers come from a local repository (#883 F3).
    return {available:code==='ready',acceptsSnapshot:code!=='cloud_project',local:!!(context && context.local),mode:binding?(binding.handle?'browser-grant':'agent-snapshot'):'unbound',needsSnapshot:!!(binding && !binding.handle),code:code,message:message,
      snapshotSha256:bounded(source && source.sha256,64),capturedAt:bounded(source && source.capturedAt,32),providerCount:source && source.providerCount!=null?source.providerCount:null,consumerId:bounded(context && context.id,512),
      sourceSelectionId:source && source.selectionId || null,sourcePath:bounded(source && source.path,2048),rootLabel:bounded(source && source.rootLabel,512)};
  }
  async function refreshLocalSources(request){
    request=request || {};
    function rejected(code,message,status){return {status:status || 'rejected',code:code,message:message,localSources:localSourcesCapability()};}
    function failure(code,message){var error=Error(message);error.refreshCode=code;return error;}
    if(localRefreshing)return rejected('busy','A local refresh is already running. Retry after it finishes.','busy');
    var capability=localSourcesCapability();
    if(!capability.available && !(capability.acceptsSnapshot && (request.manual || request.sources)))return rejected(capability.code,capability.message);
    var context=session.topologyContext(),expected=session.snapshot(),binding=request.select?null:selectedLocalBinding(context),originalBinding=localRepository,token=++localRefreshOperation,workingToken=workingOperation;
    function check(){
      if(request.check)request.check();
      if(!life.alive() || token!==localRefreshOperation || workingToken!==workingOperation || opts.isActive && !opts.isActive())throw new DOMException('Local refresh cancelled.','AbortError');
      var current=session.snapshot();
      if(current.project!==expected.project || current.text!==expected.text || current.topologyRevision!==expected.topologyRevision || localRepository!==originalBinding)throw failure('stale','The document or repository changed during refresh. Retry with its current revision.');
      if(cloudPersistence && cloudPersistence.attachment())throw failure('cloud_project','This cloud project uses its saved cloud provider snapshot. Local source refresh is unavailable for cloud projects.');
      if(localRefreshBlocked())throw failure('busy','Finish the current canvas or inspector action and close the proposal review before refreshing local sources.');
    }
    try{
      check();if(expected.error)throw failure('invalid_consumer','Repair the consumer JSON before refreshing local sources. '+expected.error);
      localRefreshing=true;localRefreshMessage='Reading and validating saved providers…';refreshLocalSourcesStatus();
      if(!request.sources && (!binding || !binding.handle)){
        // Only the direct desktop click may request a new filesystem grant.
        if(!request.manual || !workingBrowser.pickDirectory)throw failure('reconnect_required','Use desktop File → Reconnect local sources to grant repository access.');
        var directory=await workingBrowser.pickDirectory({mode:'read',id:'flowview-local-sources'});check();
        binding={handle:directory,path:null,selectionId:crypto.randomUUID(),grant:++localGrantSerial};
      }
      var candidate;
      if(request.sources){candidate=await readSuppliedLocalTopology(expected.text,request.sources,check);binding={handle:null,path:null,selectionId:request.sources.selectionId,grant:++localGrantSerial};}
      else candidate=await readLocalRepositoryTopology(binding.handle,expected.text,binding.path,check,binding.selectionId);check();
      if(request.guard)await request.guard();check();
      var result=session.refreshLocalTopology(candidate,expected);
      if(result===false)throw failure('stale','The document changed during refresh. Refresh again.');
      localRepository=binding;
      localRefreshMessage=result==='unchanged'?'No provider changes. Last valid snapshot retained.':'Local sources refreshed. Undo restores the previous snapshot.';
      refreshProvenance();return {status:result==='unchanged'?'unchanged':'applied',code:'ok',message:localRefreshMessage,localSources:localSourcesCapability()};
    }catch(error){
      var permission=error.name==='NotAllowedError' || error.name==='SecurityError';
      if(life.alive() && token===localRefreshOperation && permission)localRepository=null;
      if(life.alive() && token===localRefreshOperation)localRefreshMessage=error.name==='AbortError'?'Refresh cancelled. Last valid snapshot retained.':'Refresh failed: '+error.message+' Last valid snapshot retained.';
      var code=permission?'reconnect_required':error.refreshCode || (error.name==='AbortError'?'cancelled':'invalid_sources');
      return rejected(code,error.message+(permission?' Use desktop File → Reconnect local sources, then retry.':''),code==='busy'?'busy':'rejected');
    }finally{if(life.alive() && token===localRefreshOperation){localRefreshing=false;refreshLocalSourcesStatus();}}
  }
  if(localSourceButton)life.listen(localSourceButton,'click',function(){refreshLocalSources({manual:true,select:true});});
  /* Use site library (#833): replace the local provider snapshot with this
     site's published library. A provider the site lacks refuses the switch. */
  async function useSiteLibrary(){
    var context=session.topologyContext(),expected=session.snapshot(),token=++localRefreshOperation;
    if(localRefreshing || !context || !context.local || cloudPersistence && cloudPersistence.attachment())return;
    if(expected.error){localRefreshMessage='Repair the consumer JSON before using the site library. '+expected.error;refreshLocalSourcesStatus();return;}
    if(localRefreshBlocked()){localRefreshMessage='Finish the current canvas or inspector action before using the site library.';refreshLocalSourcesStatus();return;}
    localRefreshing=true;localRefreshMessage='Loading the site library…';refreshLocalSourcesStatus();
    try{
      var next=await prepareAuthoredTopology(expected.raw,null);
      if(!life.alive() || token!==localRefreshOperation)return;
      var result=session.useSiteTopology(next,expected);
      if(result===false)throw Error('The document changed while the site library loaded. Try again.');
      localRepository=null;localRefreshMessage='Using the site library. Undo returns to the local source snapshot.';refreshProvenance();
    }catch(error){
      if(life.alive() && token===localRefreshOperation)localRefreshMessage='Could not use the site library: '+error.message+' The local source snapshot is still in use.';
    }finally{if(life.alive() && token===localRefreshOperation){localRefreshing=false;refreshLocalSourcesStatus();}}
  }
  if(localSiteButton)life.listen(localSiteButton,'click',useSiteLibrary);
  if(localRefreshButton)life.listen(localRefreshButton,'click',function(){refreshLocalSources({manual:true});});
  var persistence=createBuilderPersistence({storage:function(){return opts.practice?opts.practice.storage:localStorage;},
    schedule:function(fn,ms){return life.delay(fn,ms);},
    cancel:function(timer){life.cancelDelay(timer);},now:function(){return Date.now();},
    archiveFailure:function(error){document.dispatchEvent(new CustomEvent('dv:draftarchiveerror',{detail:{message:error.message}}));},
    status:function(state){
      var status=document.getElementById('workbench-recovery-status');if(!status)return;
      status.textContent={saved:'Draft saved in this browser',pending:'Saving browser recovery…',unavailable:'Browser recovery unavailable. Use Export → Export project to keep your changes. For unfinished JSON, copy the text from the JSON workspace to a repair file.'}[state];
      status.dataset.state=state;
      /* A full browser offers the one-click cleanup right beside the failure (#406). */
      var cleanup=document.getElementById('workbench-recovery-cleanup');if(cleanup)cleanup.hidden=state!=='unavailable';
    }});
  var session=createBuilderSession({
    source:{read:function(){return src.value;},write:function(text){src.value=text;}},
    persistence:persistence,
    saveWorking:function(){if(workingFile)workingFile.save();if(cloudPersistence)cloudPersistence.save();},pendingWorking:function(){if(workingFile)workingFile.pending();if(cloudPersistence)cloudPersistence.changed();},
    deferInitialSave:opts.deferInitialSave,render:render,renderedText:opts.renderedText,
    editError:function(message){inspectorMessage(message);},
    historyChanged:function(undo,redo){
      if(undoBtn)undoBtn.disabled=!undo;
      if(redoBtn)redoBtn.disabled=!redo;
      if(historyStatus){historyStatus.textContent='';historyStatus.hidden=true;historyStatus.removeAttribute('title');}
    },
    topologyChanged:function(){localRefreshMessage='Viewed local source snapshot restored. Undo/Redo uses saved snapshots.';refreshProvenance();},
    afterHistory:function(message){
      sourceOrigin=null;refreshProvenance();
      setSelected(null);clearMultiSelect();clearStepMarkers();
      if(historyStatus){historyStatus.textContent=message.indexOf('undid')===0?'Undo complete':'Redo complete';historyStatus.setAttribute('title',message);historyStatus.hidden=false;}
      /* Refresh the now-unselected Inspector without navigating to it. The
         toolbar status keeps the same feedback visible when Inspect is closed. */
      inspectorMessage(message,true,true);
    },
    artifacts:function(){return typeof agentLedger==='string'?{ledger:agentLedger}:null;},
    restoreArtifacts:function(entry){agentLedger=entry && typeof entry.ledger==='string'?entry.ledger:null;agentLedgerProject=session.snapshot().project;},
    invalidateProject:function(policy){if(cloudPersistence && (!policy || !policy.preserveHistory))cloudPersistence.detach();workingOperation++;localRefreshOperation++;localRefreshing=false;localRefreshMessage='';if(!policy || !policy.preserveHistory)localRepository=null;if(workingFile && (!policy || !policy.preserveHistory || workingFile.attached() && workingFile.attached().external))workingFile.clear();retireProjectUI();if(!policy || !policy.preserveHistory){agentLedger=null;agentLedgerEpoch++;}agentLedgerProject=session.snapshot().project;}
  });
  /* File choices authorize a working destination; import/paste remain copies. */
  function refreshWorkingHeader(){
    var el=document.getElementById('workspace-provenance');if(!el || !workingView)return;
    var value=workingView,label={browser:cloudPersistence && cloudPersistence.attachment()?'No local file':'Browser only',pending:'File pending',saving:'Saving file',saved:'File saved',paused:'File save paused',failed:'File save failed'}[value.state];
    el.textContent=label+(value.name?' · '+value.name:'');el.dataset.state=value.state;
    var status=document.getElementById('workbench-working-status');if(status)el.title=status.textContent+' Browser recovery is reported separately in File.';
    refreshLocalSourcesStatus();
  }
  function workingStatus(value){
    if(!value.connected && workingHeartbeat!==null){life.cancelDelay(workingHeartbeat);workingHeartbeat=null;}
    workingView=value;
    var el=document.getElementById('workbench-working-status'),retry=document.getElementById('working-file-retry');
    if(!el)return;
    var label=value.name || '',suffix=value.paired?' + coverage ledger':'';
    el.textContent={browser:(cloudPersistence && cloudPersistence.attachment()?'No local file connected. Online saving is reported in Online projects. ':'Browser-only editing. ')+(value.detail || (workingBrowser.pickFile?'Choose a working file or folder to save changes on your computer.':'Writable file access is unavailable here. Use desktop Chrome or Edge over HTTPS, or Export project to download a copy.')),
      pending:'Changes waiting to save to '+label+suffix+'.',saving:'Saving '+label+suffix+'…',
      saved:'Saved to '+label+suffix+'.'+(value.detail?' '+value.detail:''),
      paused:'File save paused: '+label+'. '+value.detail+' Unfinished text stays in browser recovery.',
      failed:'File save failed: '+label+'. '+value.detail+' Disk is not up to date. Retry or reopen the destination.'}[value.state];
    el.dataset.state=value.state;refreshWorkingHeader();
    if(retry)retry.hidden=value.state!=='failed';
  }
  workingFile=createBuilderWorkingFile({owner:document,snapshot:function(){return Object.assign(session.snapshot(),{ledger:agentLedger});},
    validate:function(text){return session.validate(JSON.parse(text)).errors.join('\n');},changed:workingStatus});
  workingStatus({state:'browser',detail:workingBrowser.pickFile?'':'Writable file access is unavailable here. Use desktop Chrome or Edge over HTTPS, or Export project to download a copy.'});
  life.own(function(){workingOperation++;workingFile.destroy();});
  async function releaseWorking(){
    var drained=workingFile.clear();
    if(agentChat && agentChat.releaseWorking)await agentChat.releaseWorking();
    await drained;
  }
  async function chooseWorkingFile(current,onError){
    if(!workingBrowser.pickFile)return false;
    var token=++workingOperation;
    function active(){return life.alive() && token===workingOperation && (!current || current());}
    var opening=beginFileOpen(active,false);
    try{
      var handles=await workingBrowser.pickFile({multiple:false,types:[{description:'Flowview JSON',accept:{'application/json':['.json']}}]});
      if(!opening.current() || !handles.length)return false;
      var handle=handles[0],denied=null;
      try{if(handle.requestPermission && await handle.requestPermission({mode:'readwrite'})!=='granted')denied='Write permission was not granted.';}
      catch(ex){denied=ex.message;}
      if(!opening.current())return false;
      var text=await(await handle.getFile()).text(),context=await opening.stage(text);
      if(context===false)return false;
      await releaseWorking();if(!opening.current())return false;
      if(await(await handle.getFile()).text()!==text)throw Error('The selected file changed while opening. Choose it again to review those changes.');
      if(!opening.current())return false;
      if(!opening.publish(text,context))return false;
      var association={name:handle.name,handle:handle,expected:text};workingFile.attach(association);
      if(denied){association.failed=denied;workingFile.report(association,'failed',denied);}
      return true;
    }catch(ex){if(active() && ex.name!=='AbortError')(onError || inspectorMessage)('Could not open the working file. '+ex.message);return false;}
  }
  function chooseWorkingName(names){
    return new Promise(function(resolve){
      var dialog=document.createElement('dialog'),label=document.createElement('label'),select=document.createElement('select');
      label.textContent='Choose the working diagram ';label.appendChild(select);dialog.appendChild(label);
      names.forEach(function(name){var option=document.createElement('option');option.value=option.textContent=name;select.appendChild(option);});
      var open=document.createElement('button'),cancel=document.createElement('button');open.textContent='Open';cancel.textContent='Cancel';dialog.append(open,cancel);document.body.appendChild(dialog);
      var done=false;function finish(value){if(done)return;done=true;dialog.remove();resolve(value);}
      open.addEventListener('click',function(){finish(select.value);});cancel.addEventListener('click',function(){finish(null);});dialog.addEventListener('cancel',function(){finish(null);});
      life.own(function(){finish(null);});dialog.showModal();select.focus();
    });
  }
  /* #1265: an agent's <board>.snapshot.json beside the opened board is offered in the preview, never turned on.
     Read only; a folder without one, or one the preview cannot read, changes nothing. */
  async function offerLiveSnapshot(directory,spec,binding){
    if(!opts.offerLiveSnapshot || typeof spec!=='string')return;
    try{
      var parts=spec.split('/').filter(Boolean),folder=directory;
      for(var i=0;i<parts.length-1;i++)folder=await folder.getDirectoryHandle(parts[i]);
      var name=parts[parts.length-1].replace(/\.spec\.json$|\.json$/i,'')+'.snapshot.json',file=await(await folder.getFileHandle(name)).getFile();
      if(file.size>8*1024*1024)return;
      var text=await file.text();
      if(life.alive() && workingFile.attached()===binding)opts.offerLiveSnapshot(text,name);
    }catch(ex){}
  }
  async function chooseWorkingFolder(){
    if(!workingBrowser.pickDirectory){inspectorMessage('Writable folder access requires desktop Chrome or Edge over HTTPS. Browser recovery remains available.');return;}
    var token=++workingOperation,expected=session.snapshot(),client=null,binding=null,startup=null,unlock=null;
    function check(){if(!life.alive() || token!==workingOperation || opts.isActive && !opts.isActive())throw new DOMException('Folder opening cancelled.','AbortError');var now=session.snapshot();if(now.project!==expected.project || now.text!==expected.text || now.topologyRevision!==expected.topologyRevision)throw Error('The document changed while choosing its folder. Choose it again.');}
    try{
      var directory=await workingBrowser.pickDirectory({mode:'readwrite',id:'flowview-working'});check();
      await releaseWorking();check();
      if(navigator.locks)unlock=await new Promise(function(resolve,reject){navigator.locks.request('flowview-diagram-folder-setup',function(){return new Promise(function(release){resolve(release);});}).catch(reject);});
      check();
      var found=await openFolderAgentProject(directory);check();
      if(found.selectionRequired){var name=await chooseWorkingName(found.specs);check();if(!name)return;found=await openFolderAgentProject(directory,name);check();}
      directory=found.directory || directory;
      var previousLedger=agentLedger,source=found.source===null?expected.text:found.source,context=await prepareLocalFolderTopology(source,found,session.topologyContext());check();
      var findings=session.validate(JSON.parse(source),context);if(!isUnresolvedLocalTopology(context) && findings.errors.length)throw Error(findings.errors.join('\n'));
      var project=await found.initialize(check);check();
      if((project.source===null?expected.text:project.source)!==source)throw Error('The saved source changed. Choose the folder again.');
      if(!(cloudPersistence && cloudPersistence.attachment() && source===expected.text?session.openFolder(context,expected):replaceProject(source,undefined,context)))return;
      agentOptions.setLedger(project.hasLedger?project.ledger:found.source===null?previousLedger || '':'',true);
      var documentId=session.snapshot().project;
      binding={name:directory.name+'/'+found.spec,paired:true,handle:directory,artifacts:project.files.artifacts,
        // Startup establishes this client's epoch. Saves queued while it is
        // opening must capture that epoch only after its own startup finishes.
        flush:async function(){await startup;return client.flush();},close:function(){var closing=client.disconnect();client.destroy();return closing;}};
      // Home retires UI operations but keeps this same document association.
      // Replacement synchronously clears it before another source is published.
      client=createFolderAgentClient({files:project.files,requireLedger:true,workflow:'external',topologyContext:agentOptions.topologyContext,
        snapshot:function(){var snap=agentOptions.snapshot();return Object.assign({},snap,{project:documentId,open:workingFile.attached()===binding,source:session.text()});},
        busy:function(){return true;},apply:function(){return {ok:false,error:'Connect an agent to review proposals.'};},validate:agentOptions.validate,
        artifactStatus:function(state,detail){workingFile.report(binding,state,detail);},
        changed:function(update){if(update.connected===false){binding.reconnectOnly=true;workingFile.report(binding,'failed',update.status || 'The folder is disconnected. Reopen it to resume file saving.');}}});
      workingFile.attach(binding);bindLocalRepository(found.repository?{handle:found.repository,path:found.topologyContext.localSource.path}:null);workingFile.report(binding,'saving');
      try{startup=client.start(found.hasSession);await startup;}catch(ex){binding.reconnectOnly=true;throw ex;}
      if(workingFile.attached()!==binding)return;
      workingFile.report(binding,'saved');
      workingHeartbeat=life.delay(function(){renewWorkingFolder(binding);},1000);
      offerLiveSnapshot(directory,found.spec,binding);
    }catch(ex){if(binding && workingFile.attached()===binding)workingFile.report(binding,'failed',ex.message);
      else if(life.alive() && ex.name!=='AbortError')inspectorMessage('Could not open the working folder. '+ex.message);
    }finally{if(unlock)unlock();}
  }
  var workingOpen=document.getElementById('working-file-open'),workingFolder=document.getElementById('working-folder-open'),workingRetry=document.getElementById('working-file-retry');
  if(workingOpen)life.listen(workingOpen,'click',function(){if(workingBrowser.pickFile)chooseWorkingFile();else document.getElementById('file-input').click();});
  if(workingFolder)life.listen(workingFolder,'click',chooseWorkingFolder);
  if(workingRetry)life.listen(workingRetry,'click',function(){workingFile.retry();});
  function renewWorkingFolder(binding){
    if(!life.alive() || workingFile.attached()!==binding)return;
    workingHeartbeat=null;
    if(!binding.failed)workingFile.save();
    workingHeartbeat=life.delay(function(){renewWorkingFolder(binding);},1000);
  }
  if(opts.workspace && opts.workspace.setHistory){
    opts.workspace.setHistory(life.guard(session.rememberView));
    life.own(function(){opts.workspace.setHistory(null);});
  }
  function revealProseTarget(target){
    var el=findTargetEl(target),floating=el && el.closest('.explore-prose-window');
    if(floating && floating.hidden){
      var ctl=opts.ctl && opts.ctl(),records=ctl?(ctl.sections || []).concat(ctl.details && ctl.details.activeSections?ctl.details.activeSections():[]):[];
      var section=el.closest('.doc-sec'),rec=records.find(function(r){return r.sectionEl===section;});
      if(rec && rec.viewport && rec.viewport.revealProse)rec.viewport.revealProse();
    }
    if(el)el.scrollIntoView({block:'nearest'});
  }
  var inspector=createBuilderInspector({
    document:document,guide:guide,session:session,apply:applyPlan,catalog:opts.catalog,
    replacePanelType:function(target){changePanelType(target);},
    spatialActions:function(host,lifetime){if(interactions)interactions.spatialActions(host,lifetime);},
    download:function(name,text,mime){return io && io.download(name,text,mime);},
    schedule:function(fn,ms){return life.delay(fn,ms);},cancel:function(timer){life.cancelDelay(timer);},
    surface:{reveal:revealInspector,hideDiff:hideDiff,
      show:function(keepTool){if(opts.workspace && !keepTool)opts.workspace.showTool('inspect');},
      retire:function(){if(secInspect)secInspect.hidden=true;}},
    selection:{select:selectTarget,clear:clearMultiSelect,range:selectRange,rehighlight:rehighlight,
      current:function(){return interactions?interactions.selection():[];},
      remove:deleteCurrent,removeMany:bulkDeleteSelected},
    preview:{editProse:function(target){if(interactions)interactions.editInlineText(findTargetEl(target),false,true);},stepper:stepperFor,targetElement:findTargetEl,revealProse:revealProseTarget,detail:function(target,parentId){
      var parsed=session.snapshot();if(parsed.error)return {error:parsed.error};
      if(opts.renderedText && opts.renderedText()!==parsed.text)return {error:'Render the latest valid source before previewing this mapping.'};
      var rec=specSectionPaths(parsed.raw)[target.section],d=rec && specValueAt(parsed.raw,rec.diagram);
      var index=d && (d.steps || []).findIndex(function(s){return s.id===parentId;}),sp=stepperFor(target.section);
      if(!sp || index<0 || !sp.jumpSource(index))return {error:'The parent event is not on an available story path.'};
      var node=findTargetEl(target),trigger=node && node.querySelector('[data-dv-detail]');
      if(!trigger)return {error:'The detail node is not visible in this view.'};
      trigger.dispatchEvent(new MouseEvent('click',{bubbles:true}));return {};
    }},
    clipboard:{current:function(){return objectClipboard;},toolbar:function(){return !!objectClipboard && !!document.getElementById('object-duplicate');},selectHome:homeClipboardSelect,
      clearHome:function(){if(interactions)interactions.clearHome();}},
    modes:{adding:function(){return interactions.adding();},connecting:function(){return interactions.connecting();},
      connectFrom:function(t){interactions.startConnect(t.section,t.id);},
      editPathStep:function(action){if(stepList)stepList.editPathStep(action);},
      toggleAdding:function(t){interactions.toggleAdding(t);}}
  });

  interactions=createBuilderInteractions({document:document,window:window,view:view,src:src,session:session,
    inspector:inspector,guide:guide,targetLabel:targetLabel,addModeExit:addModeExit,
    renameView:function(section,id,value){return sectionLayoutEditor && sectionLayoutEditor.renameView(section,id,value);},
    apply:applyPlan,selectRange:selectRange,ctl:opts.ctl,workspace:opts.workspace,isActive:opts.isActive,renderedText:opts.renderedText,
    openAdd:function(at){return addMenu && addMenu.openInline(at);},
    selectionChanged:function(){refreshClipboardActions();},
    refreshInsertion:function(){if(opts.workspace && opts.workspace.canvas)opts.workspace.canvas.select(session.insertSection);if(panelPicker)panelPicker.refresh();if(addMenu)addMenu.refresh();if(diagramImport)diagramImport.refresh();refreshClipboardActions();},
    syncStory:function(){if(stepList)stepList.sync();},refreshLayout:function(){if(sectionLayoutEditor)sectionLayoutEditor.refresh();},
    dismissOverlay:function(){
      if(diffbox && !diffbox.hidden){hideDiff();diffBtn.focus();return true;}
      return false;
    }
  });
  var workflowShortcuts=typeof createBuilderWorkflowShortcuts==='function'?createBuilderWorkflowShortcuts({
    document:document,window:window,view:view,isActive:opts.isActive,
    selectAll:function(){return interactions.selectAllNodes();},
    fitDiagram:function(){var button=document.getElementById('workspace-fit');if(!button || button.disabled)return false;button.click();return true;},
    fitSelection:function(){var button=document.getElementById('workspace-fit-selection');if(!button || button.disabled)return false;button.click();return true;},
    inspect:function(){return interactions.inspectSelection(true);}
  }):null;
  if(workflowShortcuts)life.own(function(){workflowShortcuts.destroy();});
  function setSelected(){if(interactions)return interactions.setSelected.apply(null,arguments); }
  function updateTargetLabel(){if(interactions)return interactions.updateTargetLabel.apply(null,arguments); }
  function markInsertTarget(){if(interactions)return interactions.markInsertTarget.apply(null,arguments); }
  function findTargetEl(){if(interactions)return interactions.findTargetEl.apply(null,arguments); }
  function rehighlight(){if(interactions)return interactions.rehighlight.apply(null,arguments); }
  function clearStepMarkers(){if(interactions)return interactions.clearStepMarkers.apply(null,arguments); }
  function stepperFor(){if(interactions)return interactions.stepperFor.apply(null,arguments); }
  function pausePreview(){if(interactions)return interactions.pausePreview.apply(null,arguments); }
  function syncBoardToSelectedStep(){if(interactions)return interactions.syncBoardToSelectedStep.apply(null,arguments); }
  function applyStepMarkers(){if(interactions)return interactions.applyStepMarkers.apply(null,arguments); }
  function clipboardSelection(){if(interactions)return interactions.clipboardSelection.apply(null,arguments); }
  function homeClipboardSelect(){if(interactions)return interactions.homeClipboardSelect.apply(null,arguments); }
  function clipboardDestination(){if(interactions)return interactions.clipboardDestination.apply(null,arguments); }
  function deleteCurrent(){if(interactions)return interactions.deleteCurrent.apply(null,arguments); }
  function clearMultiSelect(){if(interactions)return interactions.clearMultiSelect.apply(null,arguments); }
  function reapplyMultiSel(){if(interactions)return interactions.reapplyMultiSel.apply(null,arguments); }
  function bulkDeleteSelected(){if(interactions)return interactions.bulkDeleteSelected.apply(null,arguments); }
  function selectTarget(){if(interactions)return interactions.selectTarget.apply(null,arguments); }
  function cancelAddToStep(){if(interactions)return interactions.cancelAddToStep.apply(null,arguments); }
  function cancelConnect(){if(interactions)return interactions.cancelConnect.apply(null,arguments); }
  function startConnect(){if(interactions)return interactions.startConnect.apply(null,arguments); }
  function applyRowGrabs(){if(interactions)return interactions.applyRowGrabs.apply(null,arguments); }
  function renderInspector(){return inspector.render();}
  function refreshFormSoon(){return inspector.refresh();}
  function inspectorMessage(text,keepTool,keepDisclosure){return inspector.message(text,keepTool,keepDisclosure);}
  function formError(text){return inspector.error(text);}
  function commitCascade(planFor,opt){return inspector.transact(planFor,opt);}
  function panelEditorForTarget(target){return inspector.panelForTarget(target);}
  function parseEditor(){return session.snapshot();}
  function openDocumentSettings(){
    if(interactions.busy()){inspectorMessage('Finish the current canvas action before opening document settings.');return;}
    clearMultiSelect();selectTarget({kind:'document'},false);
  }
  ['document-settings','outline-document-settings'].forEach(function(id){
    var button=document.getElementById(id);if(button)life.listen(button,'click',openDocumentSettings);
  });
  /* #1236: board-level Jira, Metrics, Traces, Environments and Log searches. */
  function openStatusBoardSettings(){
    if(interactions.busy()){inspectorMessage('Finish the current canvas action before opening status board settings.');return;}
    clearMultiSelect();selectTarget({kind:'board'},false);
  }
  ['status-board-settings','outline-status-board-settings'].forEach(function(id){
    var button=document.getElementById(id);if(button)life.listen(button,'click',openStatusBoardSettings);
  });
  function scrollTextareaTo(start){
    /* newline counting under-measures because long JSON lines soft-wrap
       in the textarea; mirror the text up to the selection in an
       offscreen block with the textarea's metrics and measure real
       pixels */
    var cs = getComputedStyle(src);
    var mirror = document.createElement('div');
    mirror.style.position = 'absolute';
    mirror.style.visibility = 'hidden';
    mirror.style.left = '-9999px';
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.overflowWrap = 'break-word';
    mirror.style.boxSizing = 'border-box';
    mirror.style.width = src.clientWidth + 'px'; /* content+padding, no scrollbar */
    mirror.style.font = cs.font;
    mirror.style.letterSpacing = cs.letterSpacing;
    mirror.style.tabSize = cs.tabSize;
    mirror.style.padding = cs.padding;
    mirror.style.border = '0';
    /* a marker span's offsetTop is the selection line's TOP edge in the
       textarea's scroll space (offsetHeight would add the marker line's
       own height and the bottom padding) */
    mirror.appendChild(document.createTextNode(session.text().slice(0, start)));
    var marker = document.createElement('span');
    marker.textContent = '​';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    var y = marker.offsetTop;
    mirror.remove();
    src.scrollTop = Math.max(0, y - src.clientHeight * 0.35);
  }
  function selectRange(loc, forceSource){
    /* selection highlights only matter while the JSON source is showing.
       A collapsed source section stays collapsed for ordinary selections
       (that is the point of collapsing it); only an explicit ask to see
       the JSON — a validation-finding click — reopens it. */
    if (!sourceVisible()){
      if (!forceSource) return;
      openSource();
    }
    try { src.focus({preventScroll: true}); } catch (ex){ src.focus(); }
    src.setSelectionRange(loc.start, loc.end);
    scrollTextareaTo(loc.start);
  }
  /* Session owns history and persistence; controls retain DOM/focus policy. */
  function doUndo(){return session.undo();}
  function doRedo(){return session.redo();}
  if (undoBtn) life.listen(undoBtn,'click', doUndo);
  if (redoBtn) life.listen(redoBtn,'click', doRedo);
  life.listen(src,'input', function(){
    session.noteInput();
    inspector.sourceChanged();
    hideDiff();
    acquireTypedTopology();
  });
  /* A reference typed into the JSON source acquires its provider from this
     site's index and re-renders. The text is never changed by acquisition; a
     reference that cannot be resolved keeps the ordinary render error. */
  var typedTopology=null;
  function acquireTypedTopology(){
    var snap=session.snapshot();if(snap.error || !snap.raw || typeof prepareAuthoredTopology!=='function')return;
    var context=session.topologyContext(),missing;
    try{missing=authoredTopologyDependencies(snap.raw).filter(function(id){return !context || !context.specs.some(function(spec){return spec.page.canon.id===id;});});}
    catch(ex){return;}
    if(!missing.length)return;
    var key=JSON.stringify([snap.project,snap.topologyRevision,missing]);if(typedTopology===key)return;typedTopology=key;
    var stale=false;
    prepareAuthoredTopology(snap.raw,context).then(function(next){
      if(!life.alive() || typedTopology!==key)return;
      var now=session.snapshot();
      if(now.text!==snap.text || now.project!==snap.project || now.topologyRevision!==snap.topologyRevision){stale=true;return;}
      if(next && session.connectTopology(next,now))render({origin:'edit'});
    }).catch(function(){}).then(function(){
      if(typedTopology===key)typedTopology=null;
      if(stale && life.alive())acquireTypedTopology();
    });
  }
  (function offerDraft(){
    var bar = document.getElementById('draftbar');
    var draft = session.draft(); /* captured once — later autosaves cannot swap it */
    if (!bar || !draft || draft.text === session.text()) return;
    bar.innerHTML = '';
    var label = document.createElement('span');
    label.textContent = 'unsaved draft from ' + new Date(draft.at || 0).toLocaleString() + ' —';
    var restore = document.createElement('button');
    restore.type = 'button'; restore.className = 'bbtn'; restore.textContent = 'restore';
    life.listen(restore,'click', function(){
      try{restoreDraft();}catch(ex){inspectorMessage(ex.message);}
    });
    var discard = document.createElement('button');
    discard.type = 'button'; discard.className = 'bbtn'; discard.textContent = 'discard';
    life.listen(discard,'click', function(){
      session.discardDraft();
      bar.hidden = true;
    });
    bar.appendChild(label); bar.appendChild(restore); bar.appendChild(discard);
    bar.hidden = false;
  })();
  session.saveInitial();

  function closeInsertMenu(){if(addMenu)addMenu.close(false);}
  function beforeImported(kind){
    if(cloudPersistence)cloudPersistence.detach();
    workingOperation++;workingFile.clear();if(agentChat && agentChat.releaseWorking)agentChat.releaseWorking();
    setSelected(null);session.target=null;session.insertSection=0;
    if(interactions.connecting())cancelConnect(null);
    if(kind==='mermaid')closeInsertMenu();else clearMultiSelect();
    clearStepMarkers();if(guide)guide.hidden=true;
    if(kind==='trace')retireInspector();
  }
  function afterImported(spec){updateTargetLabel(spec);}
  var io=createBuilderIO({
    document:document,sourceElement:src,session:session,browser:createBuilderBrowserIO(document,window),
    exportLedger:function(project){return agentLedgerProject===project?agentLedger:null;},
    prepareDirectoryExport:function(directory,files,source,ledger,active){
      var binding=workingFile.attached();
      return prepareBuilderWorkingExport({binding:binding,directory:directory,files:files,source:source,ledger:ledger,
        current:function(){return active() && life.alive() && workingFile.attached()===binding && session.text()===source && (agentLedgerProject===session.snapshot().project?agentLedger:null)===ledger;},
        flush:function(){return binding.external?binding.flush():workingFile.save();},readText:createFolderAgentFiles(directory).readText});
    },
    replaceProject:replaceProject,beginFileOpen:beginFileOpen,beginFileImport:beginFileImport,message:inspectorMessage,saved:hideDiff,closeInsertMenu:closeInsertMenu,
    svgExport:function(){
      var snapshot=session.snapshot(),preview=opts.ctl && opts.ctl(),page=opts.page && opts.page();
      if(snapshot.renderedText==null || !preview || !page)return {error:'SVG export is unavailable because there is no usable diagram preview.'};
      // #1265: the SVG is copied from the preview, so it would carry a snapshot's real ticket states and metric values.
      if(preview.liveSnapshot)return {error:'SVG export is off while the preview shows a snapshot of real Jira and metrics data. Uncheck “Snapshot from …” beside Preview, then export.'};
      var invalid=!!snapshot.error;
      if(!invalid && snapshot.raw){try{invalid=session.validate(snapshot.raw).errors.length>0;}catch(ex){invalid=true;}}
      if(snapshot.renderedText!==snapshot.text && !invalid)return {error:'SVG export stopped because the rendered preview is stale. Render the current source, then try again.'};
      var built=captureWorkbenchSvgExport({controller:preview,page:page,activeSection:session.insertSection});if(built.error)return built;
      var expected={project:snapshot.project,text:snapshot.text,rendered:snapshot.renderedText,controller:preview};
      built.current=function(){var now=session.snapshot();return now.project===expected.project && now.text===expected.text && now.renderedText===expected.rendered && opts.ctl && opts.ctl()===expected.controller;};
      if(snapshot.renderedText!==snapshot.text)built.note='Current source is invalid; this is the last usable preview.';
      return built;
    },
    isActive:opts.isActive,canUndoImport:function(){return !interactions.adding();},
    beforeImport:beforeImported,afterImport:afterImported
  });

  /* ---- structural diff; reuse the finding jump and source locator ---- */
  function hideDiff(){
    if (diffbox) diffbox.hidden = true;
    if (diffBtn) diffBtn.setAttribute('aria-expanded', 'false');
  }
  if (diffBtn && diffbox) life.listen(diffBtn,'click', function(){
    if (interactions.adding()) return;
    if (!diffbox.hidden){ hideDiff(); return; }
    closeInsertMenu();
    if (guide) guide.hidden = true;
    diffLife.destroy();diffLife=createWorkbenchLifetime();
    diffbox.innerHTML = '';
    var result = diffSpecTexts(session.baseline(), session.text());
    if (result.error || !result.findings.length){
      var line = document.createElement('div');
      line.textContent = result.error || 'no changes';
      diffbox.appendChild(line);
    } else result.findings.forEach(function(f){
      var button = document.createElement('button');
      button.type = 'button'; button.className = 'bbtn diffline';
      button.textContent = f.text;
      button.title = f.path;
      button.setAttribute('data-kind', f.kind);
      diffLife.listen(button,'click', function(){
        BUILDER_JUMP_TO_FINDING(f.text, parseValidationPath(f.path + ':'));
      });
      diffbox.appendChild(button);
    });
    diffbox.hidden = false;
    diffBtn.setAttribute('aria-expanded', 'true');
  });
  var renderBtn = document.getElementById('go');
  if (renderBtn) life.listen(renderBtn,'click', hideDiff);

  /* apply a plan produced by a pure planner; keeps form focus (no textarea
     focus steal), re-renders, re-applies the board highlight */
  function applyPlan(plan, opt, snapshot){
    if (!plan || plan.error){ formError(plan ? plan.error : 'edit failed'); return false; }
    formError('');
    if(!(opt && opt.coverageAnswered)){
      var snap=snapshot || session.snapshot(),ctx=session.topologyContext(),questions=[];
      try{if(!snap.error)questions=linksMissingWorkAdditions(snap.raw,JSON.parse(plan.text),ctx);}catch(ex){formError(ex.message);return false;}
      if(questions.length){
        var targetKey=JSON.stringify(session.target && {kind:session.target.kind,section:session.target.section,id:session.target.id,index:session.target.index}),contextKey=JSON.stringify(ctx);
        function valid(){var now=session.snapshot();return !now.error && now.text===snap.text && now.project===snap.project && JSON.stringify(session.topologyContext())===contextKey && JSON.stringify(session.target && {kind:session.target.kind,section:session.target.section,id:session.target.id,index:session.target.index})===targetKey;}
        function ask(index){
          if(!valid())return;
          if(index===questions.length){applyPlan(plan,Object.assign({},opt || {},{coverageAnswered:true}),snap);return;}
          var q=questions[index],effective=linksCarrierValue(JSON.parse(plan.text),q.link,ctx),remaining=trackingMissingWork(effective);
          if(!remaining.length){ask(index+1);return;}
          trackingMissingWorkPrompt(remaining,q.ticket,function(item){
            var covered=linksCoverPlan(plan,q.link,item,q.ticket,ctx);if(covered.error){formError(covered.error);return;}plan=covered;ask(index+1);
          },{document:document,valid:valid,own:function(retire){life.own(retire);}});
        }
        ask(0);return true;
      }
    }
    return session.accept(plan,{
      snapshot:snapshot,editError:opt && opt.editError,
      retention:{multi:true,addMode:!!interactions.adding(),exploreLayout:opt && opt.exploreLayout},
      afterRender:function(){
        if (opt && opt.after) opt.after(plan);
        rehighlight();syncBoardToSelectedStep();applyStepMarkers();
        var parsed = parseEditor();
        if (!parsed.error) updateTargetLabel(parsed.raw);
        if (stepList) stepList.sync();
        if (plan.start != null) scrollTextareaTo(plan.start);
      }
    });
  }
  function applyClipboardPlan(plan){
    return applyPlan(plan,{after:function(){
      clearMultiSelect();interactions.clearHome();
      var t=plan.target;
      if(t.kind === 'home'){
        var editor=panelEditorForTarget(t);if(editor.revealElement)editor.revealElement(t);
        selectTarget({kind:'panel',section:t.section,index:t.index},false);homeClipboardSelect(t);
      } else selectTarget(t,false);
    }});
  }
  var clipboardRefresh=null;
  function refreshClipboardActions(){
    if(!objectClipboard)return;
    if(clipboardRefresh!=null)life.cancelDelay(clipboardRefresh);
    clipboardRefresh=life.delay(function(){clipboardRefresh=null;if(objectClipboard)objectClipboard.refresh();},0);
  }
  life.listen(src,'input',refreshClipboardActions);
  var objectClipboard = typeof initBuilderClipboard === 'function' ? initBuilderClipboard(document,{
    isActive:opts.isActive,localOnly:!!opts.practice,
    text:function(){return session.text();},selection:clipboardSelection,destination:clipboardDestination,
    blocked:function(){return !!(interactions.busy() || inspector.busy(view));},
    destinationLabel:function(dest){
      var parsed=parseEditor(),panel;
      if(!parsed.error){var got=builderDiagram(session.text(),parsed.raw,dest.section);if(!got.error)panel=(got.d.panels || [])[dest.index];}
      return 'Destination: section '+(dest.section+1)+(panel ? ' · '+(panel.title || panel.id) : '')+'. Select a Home panel first to paste a room, device, or subject.';
    },apply:applyClipboardPlan,validateSource:session.validate,
    canDuplicate:function(targets){return targets.length===1 && ['node','section','step'].indexOf(targets[0].kind)>=0;},
    duplicate:function(targets){
      if(targets.length !== 1 || ['node','section','step'].indexOf(targets[0].kind)<0)return null;
      var t=targets[0];return commitCascade(function(raw){
        var plan=t.kind === 'node' ? planDuplicateNode(session.text(),raw,t.section,t.id) :
          t.kind === 'section' ? planDuplicateSection(session.text(),raw,t.section) : planDuplicateStep(session.text(),raw,t.section,t.index,stepperFor(t.section) && stepperFor(t.section).path());
        return plan;
      },{after:function(plan){clearMultiSelect();selectTarget({kind:t.kind,section:t.kind === 'section' ? plan.index : t.section,id:plan.id,index:plan.index},false);}});
    }
  }) : null;
  function imageNodeSurface(section){
    var sec=view.querySelector('.doc-sec[data-dv-section="'+section+'"]');if(!sec)return null;
    var boards=Array.from(sec.querySelectorAll('.section-viewport .board')).filter(function(board){return board.querySelector('.boardcanvas>svg');});
    return boards.find(function(board){return board.isConnected && (!board.getClientRects || board.getClientRects().length);}) || null;
  }
  var imageNodes=typeof initBuilderImageNodes==='function'?initBuilderImageNodes(document,{
    view:view,isActive:opts.isActive,currentSection:function(){return session.insertSection;},surface:imageNodeSurface,
    snapshot:function(){return session.snapshot();},blocked:function(){return !!(interactions.busy() || inspector.busy(view));},message:inspectorMessage,
    apply:function(plan,snapshot,section){return applyPlan(plan,{after:function(){
      clearMultiSelect();var target={kind:'node',section:section,id:plan.id};selectTarget(Object.assign(target,{el:findTargetEl(target)}),false);
    }},snapshot);}
  }):null;
  if(imageNodes)life.own(function(){imageNodes.destroy();});
  var diagramImport=typeof initBuilderDiagramImport==='function'?initBuilderDiagramImport(document,{
    view:view,isActive:opts.isActive,currentSection:function(){return session.insertSection;},surface:imageNodeSurface,
    snapshot:function(){return session.snapshot();},blocked:function(){return !!(interactions.busy() || inspector.busy(view));},message:inspectorMessage,
    validateSource:session.validate,apply:function(plan,snapshot){return applyPlan(plan,{after:function(){
      clearMultiSelect();interactions.selectSpatial(plan.targets.map(function(target){return Object.assign({},target,{el:findTargetEl(target)});}).filter(function(target){return target.el;}));
    }},snapshot);}
  }):null;
  if(diagramImport)life.own(function(){diagramImport.destroy();});

  /* ---- searchable document outline ---- */
  var outline = document.getElementById('sec-outline');
  var outlineSearch = document.getElementById('outline-search');
  var outlineResults = document.getElementById('outline-results');
  var outlineStatus = document.getElementById('outline-status');
  var outlineInspect=document.getElementById('outline-inspect');
  if(outlineInspect)life.listen(outlineInspect,'click',function(){if(opts.workspace)opts.workspace.showTool('inspect',{focus:true});});
  function refreshOutline(){
    outlineLife.destroy();outlineLife=createWorkbenchLifetime();
    if (!outlineResults) return;
    outlineResults.innerHTML = '';
    var indexedText = session.text();
    var entries;
    try { entries = builderOutline(JSON.parse(session.text()), outlineSearch.value); }
    catch (ex){ outlineStatus.textContent = 'Fix the JSON source to find objects.'; return; }
    outlineStatus.textContent = entries.length ? Math.min(entries.length, 200) + ' of ' + entries.length + ' items' : 'No matching items';
    var group, groupSection;
    entries.slice(0, 200).forEach(function(entry){
      if (groupSection !== entry.target.section){
        groupSection = entry.target.section;
        group = document.createElement('section'); group.className = 'outline-group';
        var heading = document.createElement('h3');
        heading.id = 'outline-section-' + groupSection; heading.textContent = entry.context;
        group.setAttribute('aria-labelledby', heading.id); group.appendChild(heading);
        outlineResults.appendChild(group);
      }
      var button = document.createElement('button');
      button.type = 'button'; button.className = 'outline-item';
      var title = document.createElement('span'); title.textContent = entry.label;
      var sub = document.createElement('small'); sub.textContent = entry.detail;
      button.appendChild(title); button.appendChild(sub);
      button.title = builderPathString(entry.path);
      outlineLife.listen(button,'click', function(){
        if (interactions.adding()) return;
        if (session.text() !== indexedText){
          refreshOutline();
          outlineStatus.textContent = 'Source changed; outline refreshed. Select the item again.';
          return;
        }
        /* Never map fresh JSON onto stale rendered section ordinals. */
        if (opts.renderedText && opts.renderedText() !== session.text()){
          render();
          if (opts.renderedText() !== session.text()){ inspectorMessage('Fix validation errors before navigating the preview.'); return; }
        }
        if (interactions.connecting()) cancelConnect(null);
        clearMultiSelect();
        if (entry.tab){
          var tabButton = document.getElementById('tab-' + entry.tab.block + '-' + entry.tab.tab);
          if (tabButton) tabButton.click();
        }
        var el = findTargetEl(entry.target);
        selectTarget(Object.assign({}, entry.target, {el: el}), false, true);
        var loc = jsonLocate(session.text(), entry.path);
        if (loc && sourceVisible()){
          src.setSelectionRange(loc.start, loc.end);
          scrollTextareaTo(loc.start);
        }
        if (el) el.scrollIntoView({block: 'nearest', behavior: 'auto'});
      });
      group.appendChild(button);
    });
  }
  if (outlineSearch){
    life.listen(outlineSearch,'input', refreshOutline);
    life.listen(outlineSearch,'keydown', function(ev){
      var firstResult = outlineResults.querySelector('.outline-item');
      if ((ev.key === 'ArrowDown' || ev.key === 'Enter') && firstResult){
        ev.preventDefault(); firstResult.focus();
      }
    });
    var outlineTimer;
    life.listen(src,'input', function(){ life.cancelDelay(outlineTimer); outlineTimer = life.delay(refreshOutline, 200); });
    life.listen(document,'keydown', function(ev){
      if (opts.isActive && !opts.isActive()) return;
      if (!(ev.metaKey || ev.ctrlKey) || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== 'k' || interactions.adding()) return;
      ev.preventDefault();
      if(opts.workspace)opts.workspace.showTool('outline');
      outline.open = true; outlineSearch.focus(); outlineSearch.select();
    });
    refreshOutline();
  }

  /* #1241: a Tickets row of the preview's Live status panel (demo or snapshot) dropped on a node or
     connection. ref is the viewer's drop target {section, kind:'node', id} or {section, kind:'edge', index};
     the write is the Links window's (planLinksTicket), so imported carriers get a consumer overlay and the
     edit is one Undo step. The carrier is selected afterwards, so Inspect → Tracking shows the new ticket. */
  // A refused drop returns {error}; the Live status panel shows it next to the Tickets list.
  function dropTicket(ref,key){
    var snap=session.snapshot();if(snap.error){formError(snap.error);return {error:snap.error};}
    var plan=planTicketDrop(snap.text,snap.raw,ref,key,session.topologyContext());
    if(!plan || plan.error){var why=plan?plan.error:'The ticket was not attached.';formError(why);return {error:key+' was not attached: '+why};}
    var target=ref.kind==='node'?{kind:'node',section:ref.section,id:ref.id}:{kind:'edge',section:ref.section,index:ref.index};
    function show(){selectTarget(Object.assign({},target,{el:findTargetEl(target)}),true);}
    // Already there: select it, so Inspect → Tracking shows the ticket; no history entry.
    if(plan.text===snap.text){show();return true;}
    var refused=null,ok=applyPlan(plan,{after:show,editError:function(message){refused=message;formError('This edit was not applied: '+message);}},snap);
    return ok?true:{error:key+' was not attached: '+(refused || 'the edit was refused.')};
  }
  /* #1243: the Links window reads the same session and writes through applyPlan (one Undo step per edit). */
  var linksView=typeof initWorkbenchLinksView==='function'?initWorkbenchLinksView({document:document,window:window,view:view,session:session,apply:applyPlan,
    inspectStep:function(t){selectTarget(Object.assign({},t,{el:findTargetEl(t)}),true);},
    // #1290 PR 8: Edit in Inspect on a declared span opens that carrier's Trace spans fold.
    inspectCarrier:function(t){if(inspector.revealTraceSpans)inspector.revealTraceSpans(t);selectTarget(Object.assign({},t,{el:findTargetEl(t)}),true);},
    inspectTarget:function(t){selectTarget(Object.assign({},t,{el:findTargetEl(t)}),true);}}):null;
  if(linksView)life.own(linksView.destroy);
  /* The step list shares this builder's selection, render and undo pipeline. */
  var stepList = typeof initWorkbenchStepList === 'function' ? initWorkbenchStepList({
    view:view, src:src, renderedText:opts.renderedText,
    configure:function(plan, section){
      /* A previous inspector selection must not pull settings back to another section. */
      if (session.target && session.target.section !== section){
        session.target=null; setSelected(null); clearMultiSelect(); if (guide) guide.hidden=true;
      }
      return applyPlan(plan);
    },
    pause:pausePreview,
    inspect:function(){ if (opts.workspace) opts.workspace.showTool('inspect', {focus:true}); },
    selection:function(){ return session.target; },
    locked:function(){ return !!interactions.adding() || !!interactions.connecting(); },
    path:function(section){var sp=stepperFor(section);return sp && sp.path();},
    selectPath:function(section,id){
      session.target=null; clearMultiSelect(); if(guide) guide.hidden=true;
      var parsed=parseEditor(),story=!parsed.error && builderStorySections(parsed.raw).find(function(entry){return entry.section===section;});
      var route=story && diagramPathList(story.diagram).find(function(path){return path.id===id;});
      var sp=stepperFor(section);
      if(sp && route && route.indices.length)sp.jumpSource(route.indices[0],id);
      applyRowGrabs(); clearStepMarkers();
    },
    navigate:function(entry){
      clearMultiSelect();
      if (entry.tab){
        var tabButton = document.getElementById('tab-' + entry.tab.block + '-' + entry.tab.tab);
        if (tabButton) tabButton.click();
      }
      if(entry.pathId){var sp=stepperFor(entry.target.section);if(sp) sp.jumpSource(entry.index,entry.pathId);}
      var el = findTargetEl(entry.target);
      selectTarget(Object.assign({}, entry.target, {el:el}), false, true);
      var loc = jsonLocate(session.text(), entry.path);
      if (loc && sourceVisible()){
        src.setSelectionRange(loc.start, loc.end); scrollTextareaTo(loc.start);
      }
      if (el) el.scrollIntoView({block:'nearest', behavior:'auto'});
    },
    apply:function(plan, section){
      clearMultiSelect();
      return applyPlan(plan, {after:function(){
        var story = builderStorySections(JSON.parse(session.text())).find(function(entry){ return entry.section === section; });
        if (story && story.tab){
          var tabButton = document.getElementById('tab-' + story.tab.block + '-' + story.tab.tab);
          if (tabButton) tabButton.click();
        }
        session.target = {kind:'step', section:section, index:plan.index};
        if(plan.pathId){session.target.pathId=plan.pathId;var sp=stepperFor(section);if(sp) sp.jumpSource(plan.index,plan.pathId);}
        session.insertSection = section;
        renderInspector();
      }});
    }
  }) : null;

  life.listen(view,'workbench-view-section',function(ev){
    var parsed=session.snapshot();if(parsed.error || !specSectionPaths(parsed.raw)[ev.detail])return;
    session.insertSection=ev.detail;updateTargetLabel(parsed.raw);if(addMenu)addMenu.refresh();
    if(diagramImport)diagramImport.refresh();
  });
  // The shared viewer controls request a source transaction only in Workbench.
  // Capture the source/project before the gesture; a stale finish cannot edit a
  // replacement document. Inspector transactions supply history and rendering.
  life.listen(view,'panel-column-resize-start',function(ev){
    var request=ev.detail,host=ev.target,card=host.closest('[data-dv-panel]'),section=host.closest('.doc-sec[data-dv-section]');
    request.cancelled=true;
    if(!card || !section || host.closest('[data-dv-detail-preview]') || interactions.adding() || interactions.connecting())return;
    pausePreview();
    var snapshot=session.snapshot();
    if(snapshot.error || snapshot.renderedText!=null && snapshot.renderedText!==snapshot.text)return;
    var target={kind:'panel',section:Number(section.getAttribute('data-dv-section')),index:Number(card.getAttribute('data-dv-panel'))};
    var path=builderTargetPath(snapshot.raw,target),panel=path && specValueAt(snapshot.raw,path);
    if(!panel || !host._columnPanel || panel.id!==host._columnPanel.id)return;
    request.cancelled=false;
    request.commit=function(values){
      var now=session.snapshot();
      if(!host.isConnected || now.project!==snapshot.project || now.text!==snapshot.text || now.renderedText!=null && now.renderedText!==now.text)return false;
      var widths=Object.assign(Object.create(null),panelObject(panel.columnWidths)?panel.columnWidths:{},values);
      return commitCascade(function(raw){return planSetField(session.text(),raw,path,'columnWidths',JSON.stringify(widths));});
    };
  });
  var sectionLayoutEditor=typeof initSectionLayoutEditor === 'function' ? initSectionLayoutEditor({
    view:view,src:src,ctl:opts.ctl,previewSkin:opts.previewSkin,render:function(){return render({origin:'arrangement-preview'});},renderedText:opts.renderedText,pause:pausePreview,
    locked:function(){return !!interactions.adding() || !!interactions.connecting();},
    editView:function(section,id,action,value){var nextId,ok=commitCascade(function(raw){var plan=planTabViewEdit(session.text(),raw,section,id,action,value,session.validate);nextId=plan.viewId;return plan;});return ok?nextId:null;},
    commit:function(section,target,items,id){
      return commitCascade(function(raw){return planSectionLayout(session.text(),raw,section,target,items,id);});
    },
    rename:function(section,name,id){
      return commitCascade(function(raw){return planSectionLayoutName(session.text(),raw,section,name,id);});
    },
    setExploreLayout:function(section,id,value){
      return commitCascade(function(raw){return planSectionExploreLayout(session.text(),raw,section,id,value,true);},{exploreLayout:{section:section,id:id}});
    },
    setDiagramVisibility:function(section,id,value){
      var nextId,ok=commitCascade(function(raw){var plan=planSectionDiagramVisibility(session.text(),raw,section,id,value);nextId=plan.layoutId;return plan;});return ok?nextId:null;
    },
    setPresentation:function(section,id,value){
      var nextId,ok=commitCascade(function(raw){var plan=planSectionViewPresentation(session.text(),raw,section,id,value);nextId=plan.layoutId;return plan;});return ok?nextId:null;
    },
    steps:function(section,id,indices){
      var prior=session.target;session.target=null;
      var ok=commitCascade(function(raw){return planSectionViewSteps(session.text(),raw,section,id,indices);});
      if(!ok)session.target=prior;else{clearMultiSelect();clearStepMarkers();if(guide)guide.hidden=true;}
      return ok;
    },
    paths:function(section,id,pathIds){
      var prior=session.target;session.target=null;
      var ok=commitCascade(function(raw){return planSectionViewPaths(session.text(),raw,section,id,pathIds);});
      if(!ok)session.target=prior;else{clearMultiSelect();clearStepMarkers();if(guide)guide.hidden=true;}
      return ok;
    },
    duplicate:function(section,id){
      var nextId,ok=commitCascade(function(raw){var plan=planDuplicateSectionLayout(session.text(),raw,section,id);nextId=plan.layoutId;return plan;});return ok?nextId:null;
    },
    remove:function(section,id){return commitCascade(function(raw){return planDeleteSectionLayout(session.text(),raw,section,id);});},
    makeDefault:function(section,id){var nextId,ok=commitCascade(function(raw){var plan=planDefaultSectionLayout(session.text(),raw,section,id);nextId=plan.layoutId || id;return plan;});return ok?nextId:null;}

  }) : null;
  /* Controlled preview replacement is explicit; rejected source leaves the board intact. */
  function beforePreviewReplace(request){
    if(panelPicker)panelPicker.invalidate();
    if(addMenu)addMenu.invalidate();
    if(catalogPicker)catalogPicker.invalidate();
    if(topologyPicker)topologyPicker.invalidate();
    interactions.beforeReplace(request);
    if(sectionLayoutEditor && sectionLayoutEditor.beforeReplace)sectionLayoutEditor.beforeReplace(request);
    hideDiff();
  }
  function previewRendered(outcome){
    motion.refresh();
    hideDiff();
    interactions.refreshInlineText();
    if(outcome.ok && outcome.retained==='explore'){
      // Retain the live canvas, but renew source-bound View action callbacks.
      if(sectionLayoutEditor)sectionLayoutEditor.refreshViewSettings();
      if(linksView)linksView.refresh();
      return;
    }
    if(addMenu)addMenu.refresh();
    if(outlineSearch)refreshOutline();
    if(!outcome.ok){
      if(outcome.replaced){clearMultiSelect();clearStepMarkers();if(interactions.adding())cancelAddToStep(null);}
      if(stepList)stepList.refresh();
      if(linksView)linksView.refresh();
      return;
    }
    rehighlight();syncBoardToSelectedStep();applyStepMarkers();reapplyMultiSel();
    applyRowGrabs();markInsertTarget();
    if(stepList)stepList.refresh();
    if(linksView)linksView.refresh();
  }

  /* ================= insert buttons ================= */

  function confirmAddition(run,pageStructure){if(addMenu)return addMenu.confirm(run,pageStructure);run();}

  function currentAddition(at){
    var current=additionContext();
    return !current.error && (!opts.isActive || opts.isActive()) && at.shell.isConnected && current.text===at.text && current.project===at.project && current.section===at.section && current.chapter===at.chapter && current.view===at.view;
  }
  function runInsert(kind, planFn, destination){
    if(destination && !currentAddition(destination))return;
    var parsed = parseEditor();
    if (parsed.error){ inspectorMessage(parsed.error + ' — fix it before inserting'); return; }
    if (kind !== 'section' && !specSectionPaths(parsed.raw).length){
      inspectorMessage('no sections found in the editor text'); return;
    }
    var ctl=opts.ctl(),active=ctl && ctl.sections.find(function(rec){return rec.number===session.insertSection+1;}),activeView=active && ctl.views && ctl.views.current(active);
    var plan = kind === 'section' ? planAddSection(session.text(), parsed.raw,session.insertSection,activeView && activeView.id)
                                  : planFn(session.text(), parsed.raw, session.insertSection, kind === 'step' && stepperFor(session.insertSection) ? stepperFor(session.insertSection).path() : undefined);
    if (plan.error){ inspectorMessage(plan.error); return; }
    if(!session.accept(plan,{snapshot:parsed,beforePublish:clearMultiSelect}))return;
    if (plan.kind === 'section') session.insertSection = plan.index;
    var identity = {section: plan.kind === 'section' ? plan.index : session.insertSection,
                    kind: plan.kind, id: plan.id, index: plan.index, card:plan.card};
    var el = findTargetEl(identity);
    selectTarget({section: identity.section, kind: identity.kind, id: identity.id,
                  index: identity.index, card:identity.card, el: el}, false,!!destination);
    if(kind==='para' || kind==='bullet')revealProseTarget(identity);
    selectRange(plan);
    if(kind==='para' || kind==='bullet')interactions.editInlineText(el,false,true);
    return el;
  }
  var addButtons = {
    'add-step': ['step', planAddStep],
    'add-paragraph': ['para',planAddParagraph],
    'add-bullet': ['bullet',planAddBullet],
    'add-section': ['section', planAddSection],
    'add-contract': ['contract',planAddContract],
    'add-grid-table': ['contract',function(text,raw,section){return planAddContract(text,raw,section,null,{grid:true});}]
  };
  Object.keys(addButtons).forEach(function(id){
    var btn = document.getElementById(id);
    if (btn) life.listen(btn,'click', function(){
      confirmAddition(function(){runInsert(addButtons[id][0], addButtons[id][1]);},id==='add-paragraph' || id==='add-bullet'?'prose':id==='add-section' || id==='add-contract' || id==='add-grid-table');
    });
  });
  /* + edge draws by clicking source then target (Esc cancels) */
  var edgeBtn = document.getElementById('add-edge');
  if (edgeBtn) life.listen(edgeBtn,'click', function(){confirmAddition(function(){startConnect(session.insertSection);});});
  /* + tabs appends a whole tabs container and lands on its first tab —
     tab targets address by block/tab, so runInsert's section identity
     does not fit */
  var tabsBtn = document.getElementById('add-tabs');
  if (tabsBtn) life.listen(tabsBtn,'click', function(){
    confirmAddition(function(){
    var parsed = parseEditor();
    if (parsed.error){ inspectorMessage(parsed.error + ' — fix it before inserting'); return; }
    var plan = planAddTabs(session.text(), parsed.raw);
    if (plan.error){ inspectorMessage(plan.error); return; }
    if(!session.accept(plan,{snapshot:parsed,beforePublish:clearMultiSelect}))return;
    session.insertSection = plan.index; /* inserts now land in the first new tab's section */
    var el = findTargetEl({kind: 'tab', block: plan.block, tab: 0});
    selectTarget({kind: 'tab', block: plan.block, tab: 0, el: el}, false);
    selectRange(plan);
    },true);
  });

  /* Text fields keep native Undo; canvas/tools use this project's action history. */
  life.listen(document,'keydown', function(ev){
    if (ev.defaultPrevented || opts.isActive && !opts.isActive()) return;
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    /* Redo is Shift+Z only; Ctrl+Y is not a Redo alias. */
    var redo=ev.shiftKey;
    if (ev.key.toLowerCase()!=='z' || interactions.adding()) return;
    var ae = document.activeElement;
    if(ae && ae.closest('dialog[open]'))return;
    if(ae && (ae.tagName==='INPUT' || ae.tagName==='TEXTAREA' || ae.isContentEditable))return;
    ev.preventDefault();
    if(redo)doRedo();else doUndo();
  });

  /* Node presets and the panel library share the persistent Add entry point. */
  var panelPicker = typeof initPanelPicker === 'function' ? initPanelPicker({
    src:src, pause:pausePreview, error:inspectorMessage,
    context:function(){
      if (interactions.adding() || interactions.connecting()) return {error:'Finish ' + (interactions.adding() ? 'ADD TO STEP' : 'connecting nodes') + ' first (Done or Esc).'};
      var parsed = parseEditor();
      if (parsed.error) return {error:parsed.error + ' — fix it before inserting'};
      var findings = session.validate(parsed.raw);
      if (findings.errors.length) return {error:'Fix the diagram’s validation errors before adding a panel.'};
      var rec = specSectionPaths(parsed.raw)[session.insertSection];
      if (!rec || !specValueAt(parsed.raw,rec.diagram)) return {error:'Choose a section with a diagram before adding a panel.'};
      return {text:session.text(),project:parsed.project,section:session.insertSection,label:builderInsertTargetText(parsed.raw,session.insertSection).replace(/^into /,'')};
    },
    insert:function(type){runInsert('panel',function(text,raw,si){return planAddPanel(text,raw,si,type);});}
  }) : null;
  function changePanelType(target){
    if(!panelPicker)return;
    var section=target.section,index=target.index;
    panelPicker.open({
      context:function(){
        var parsed=parseEditor(),selected=session.target;
        if(parsed.error)return {error:'Fix the JSON before replacing a panel.'};
        if(interactions.adding() || interactions.connecting())return {error:'Finish adding to the step or connecting nodes first.'};
        if(!selected || selected.kind!=='panel' || selected.section!==section || selected.index!==index)return {error:'Select this panel again before replacing its type.'};
        var path=builderTargetPath(parsed.raw,{kind:'panel',section:section,index:index}),panel=path && specValueAt(parsed.raw,path);
        if(!panel)return {error:'The panel no longer exists.'};
        if(session.validate(parsed.raw).errors.length)return {error:'Fix the diagram’s validation errors before replacing a panel.'};
        return Object.assign({},parsed,{section:section,targetKey:JSON.stringify([section,index,panel.id]),panelType:panel.type,label:panel.title || panel.id});
      },
      review:function(type,snapshot){return planReplacePanel(snapshot.text,snapshot.raw,section,index,type,session.validate);},
      apply:function(plan,snapshot){return applyPlan(plan,{after:function(){
        clearMultiSelect();var next={kind:'panel',section:section,index:index};
        selectTarget(Object.assign({},next,{el:findTargetEl(next)}),false);
      }},snapshot);}
    });
  }
  var panelBtn = document.getElementById('add-panel');
  if (panelBtn) life.listen(panelBtn,'click',function(){confirmAddition(function(){if(panelPicker)panelPicker.open();});});
  function additionContext(){
      var parsed=parseEditor(),locked=!!interactions.adding() || !!interactions.connecting();
      var ctl=opts.ctl && opts.ctl(),detail=ctl && ctl.details && ctl.details.snapshot();
      var error=locked ? 'Finish adding to the step or connecting nodes first (Done or Esc).' : parsed.error;
      if(!error && detail && detail.frames && detail.frames.length)error='Return to the source diagram using its breadcrumb before adding. Detail previews are read-only insertion contexts.';
      if(!error){var findings=session.validate(parsed.raw);if(findings.errors.length)error='Fix the diagram’s validation errors before adding.';}
      var sections=parsed.error ? [] : specSectionPaths(parsed.raw).map(function(rec,index){
        var ti=rec.section.indexOf('tabs'),tab=ti>=0?specValueAt(parsed.raw,rec.section.slice(0,ti+2)):null;
        return {section:index,group:tab?'Tab · '+(tab.label || 'Untitled'):'Document',label:builderInsertTargetText(parsed.raw,index).replace(/^into /,'')};
      });
      var rec=parsed.error ? null : specSectionPaths(parsed.raw)[session.insertSection];
      var selected=ctl && ctl.sections.find(function(section){return section.number===session.insertSection+1;});
      return {text:session.text(),raw:parsed.raw,project:parsed.project,section:session.insertSection,chapter:selected && selected.viewport && (selected.viewport.viewDefinition() || {}).id,view:selected && ctl.views && (ctl.views.current(selected) || {}).id,sections:sections,
        label:rec ? builderInsertTargetText(parsed.raw,session.insertSection).replace(/^into /,'') : '',
        diagram:rec && specValueAt(parsed.raw,rec.diagram),prose:!!(rec && rec.section.length),error:error,locked:locked};
  }
  var catalogPicker=initCatalogGraphPicker({document:document,src:src,pause:pausePreview,error:inspectorMessage,
    catalog:opts.catalog,importCatalog:opts.importCatalog,context:additionContext,
    create:function(raw){return loadText(JSON.stringify(raw,null,2));},
    insert:function(catalog,refs,connect){
      var parsed=parseEditor();if(parsed.error)return false;
      var plan=planCatalogGraph(session.text(),parsed.raw,session.insertSection,catalog,refs,connect);
      return applyPlan(plan,{after:function(){clearMultiSelect();selectTarget({kind:'section',section:session.insertSection},false);}},parsed);
    }
  });
  var catalogBtn=document.getElementById('add-catalog');
  if(catalogBtn)life.listen(catalogBtn,'click',function(){confirmAddition(function(){if(catalogPicker)catalogPicker.open();});});
  var topologyPicker=initTopologyPicker({document:document,src:src,pause:pausePreview,
    context:function(){return Object.assign(additionContext(),{topologyContext:session.topologyContext()});},
    connect:function(raw){return connectTopologyRepository(raw);},
    refresh:function(context){return refreshTopologyRepository(context);},
    connected:function(context,snapshot){return session.connectTopology(context,snapshot);},
    insert:function(plan,snapshot,context){
      if(!session.accept(plan,{snapshot:snapshot,topologyContext:context,beforePublish:clearMultiSelect}))return false;
      session.insertSection=plan.section;
      var record=specSectionPaths(JSON.parse(plan.text))[plan.section],ti=record.section.indexOf('tabs');
      if(ti>=0){var tab=document.getElementById('tab-'+record.section[ti-1]+'-'+record.section[ti+1]);if(tab)tab.click();}
      if(opts.workspace && opts.workspace.canvas)opts.workspace.canvas.select(plan.section);
      var target={kind:'node',section:plan.section,id:plan.id};
      var node=findTargetEl(target);selectTarget(Object.assign(target,{el:node}),false);
      if(node)node.scrollIntoView({block:'nearest',inline:'nearest'});
      refreshProvenance();return true;
    }
  });
  var topologyBtn=document.getElementById('add-topology');
  if(topologyBtn)life.listen(topologyBtn,'click',function(){confirmAddition(function(){if(topologyPicker)topologyPicker.open();});});
  var diagramImportBtn=document.getElementById('add-diagram-import');
  if(diagramImportBtn)life.listen(diagramImportBtn,'click',function(){confirmAddition(function(){if(diagramImport)diagramImport.open();});});
  var addMenu=initDiagramAddMenu({document:document,src:src,pause:pausePreview,context:additionContext,
    addText:function(at){
      var el=runInsert('node',function(text,raw,si){return planAddTextBox(text,raw,si,at && at.point,session.topologyContext());},at);
      if(at){if(el)interactions.editText(el);return;}
      var board=el && el.closest('.board');if(!board)return;
      var fit=board.classList.contains('explore-board')?document.getElementById('workspace-fit-selection'):board.querySelector('[aria-label="Fit diagram"]');
      if(fit && !fit.disabled)fit.click();
    },
    addNode:function(preset,at){var el=runInsert('node',function(text,raw,si){return planAddNode(text,raw,si,preset,at && at.point,session.topologyContext());},at);if(el)interactions.editInlineText(el,true,true);},
    addPanel:function(at){
      if(!panelPicker || !currentAddition(at))return;
      panelPicker.open(null,{
        context:function(){return currentAddition(at)?additionContext():{error:'The source or destination changed. Open Add again.'};},
        insert:function(type){runInsert('panel',function(text,raw,si){return planAddPanel(text,raw,si,type,at);},at);}
      });
    },
    addEdge:function(at){if(currentAddition(at))startConnect(at.section);},
    addStep:function(at){runInsert('step',planAddStep,at);},
    chooseSection:function(index,inline){
      var parsed=parseEditor();if(parsed.error || interactions.adding() || interactions.connecting())return;
      var rec=specSectionPaths(parsed.raw)[index];if(!rec)return;
      if(inline){clearMultiSelect();session.insertSection=index;updateTargetLabel(parsed.raw);markInsertTarget();return;}
      var tool=opts.workspace && opts.workspace.tool(),ti=rec.section.indexOf('tabs');
      if(ti>=0){var tab=document.getElementById('tab-'+rec.section[ti-1]+'-'+rec.section[ti+1]);if(tab)tab.click();}
      clearMultiSelect();selectTarget({kind:'section',section:index,el:findTargetEl({kind:'section',section:index})},false,true);
      if(tool)opts.workspace.showTool(tool);
    }
  });

  ['dv:pathchange','diagram-view-change','tab-view-change'].forEach(function(type){life.listen(view,type,function(){if(addMenu)addMenu.invalidate();if(panelPicker)panelPicker.invalidate();});});

  var autoArrange=createAutoArrangeController({document:document,src:src,view:view,button:document.getElementById('auto-arrange'),
    pause:pausePreview,message:inspectorMessage,run:startAutoArrangeWorker,
    context:function(){
      var snapshot=session.snapshot();if(snapshot.error)return snapshot;
      if(opts.isActive && !opts.isActive())return {error:'Open an editable project before arranging.'};
      if(interactions.adding() || interactions.connecting())return {error:'Finish adding or connecting nodes before arranging.'};
      if(snapshot.renderedText!=null && snapshot.renderedText!==snapshot.text)return {error:'Render the current source before arranging.'};
      var context=session.topologyContext(),got=builderArrangementSource(snapshot.text,snapshot.raw,session.insertSection,context);if(got.error)return got;
      return Object.assign(snapshot,{topologyContext:context,section:session.insertSection,diagram:got.effective,label:builderInsertTargetText(snapshot.raw,session.insertSection).replace(/^into /,'')});
    },
    commit:function(plan,snapshot){return applyPlan(plan,{after:function(){
      clearMultiSelect();setSelected(null);
      life.delay(function(){var current=session.snapshot();
        if(current.text===plan.text && current.project===snapshot.project && session.insertSection===snapshot.section && opts.workspace && opts.workspace.canvas)opts.workspace.canvas.fit();
      },0);
    }},snapshot);}
  });
  life.own(function(){autoArrange.destroy();});

  var jumpToFinding = life.guard(function(message, rawPath){
    var parsed = parseEditor();
    if (parsed.error) return;
    var loc = findingLocation(session.text(), parsed.raw, message, rawPath);
    if (!loc) return;
    selectRange(loc, true);
    if (!loc.exact) inspectorMessage('the exact field is not in the editor text — selected its nearest parent', true);
  });
  BUILDER_JUMP_TO_FINDING=jumpToFinding;

  var initial = parseEditor();
  updateTargetLabel(initial.error ? null : initial.raw);
  applyRowGrabs(); /* the boot render happened before this wiring ran */
  function prepareWelcome(){if(session.isProjectOpen())session.save();session.invalidateProject({preserveHistory:true});}
  function retireProjectUI(){
    if(autoArrange)autoArrange.cancel();
    io.retireProject();
    if (objectClipboard && objectClipboard.cancelPending) objectClipboard.cancelPending();
    pausePreview();
    interactions.retire();
    if(catalogPicker)catalogPicker.close(false);
    if(topologyPicker)topologyPicker.close(false);
    if(addMenu)addMenu.close(false); if (panelPicker) panelPicker.close(); hideDiff(); clearMultiSelect(); clearStepMarkers();
    setSelected(null); retireInspector();
  }
  function projectHooks(){return {
    beforeRender:opts.beforeProjectLoad,
    afterRender:function(){
      var parsed=parseEditor();updateTargetLabel(parsed.error?null:parsed.raw);
      if(guide)guide.hidden=true;
      var bar=document.getElementById('draftbar');if(bar)bar.hidden=true;
    },
    afterSave:function(){if(stepList)stepList.sync();}
  };}
  function replaceProject(text, baseline,topologyContext){var ok=session.replaceProject(text,baseline,Object.assign(projectHooks(),{topologyContext:topologyContext}));if(ok){sourceOrigin=null;refreshProvenance();}return ok;}
  function loadText(text,topologyContext){
    if(!life.alive())return false;
    var raw;
    try { raw = JSON.parse(text); }
    catch (ex){ throw new Error('JSON parse: ' + ex.message); }
    var findings = validate(normalize(session.resolve(raw,topologyContext || null)));
    if (findings.errors.length) throw new Error(findings.errors.join('\n'));
    return replaceProject(text,undefined,topologyContext);
  }
  function beginFileOpen(current,repairable){
    return createBuilderFileOpening({session:session,alive:function(){return life.alive() && src.isConnected;},
      prepare:async function(text){
        var raw;
        try{raw=JSON.parse(text);}catch(ex){if(repairable)return null;throw new Error('JSON parse: '+ex.message);}
        var context=await prepareOpenedTopology(raw,session.topologyContext());
        if(!isUnresolvedLocalTopology(context) && (!repairable || authoredTopologyDependencies(raw).length)){
          var findings=session.validate(raw,context);if(findings.errors.length)throw new Error(findings.errors.join('\n'));
        }
        return context;
      },
      publish:function(text,context){return replaceProject(text,undefined,context);}
    },current);
  }
  function beginFileImport(current){
    return createBuilderFileOpening({session:session,alive:function(){return life.alive() && src.isConnected;},
      prepare:async function(text){
        var raw=JSON.parse(text),context=await prepareAuthoredTopology(raw,session.topologyContext());
        var nextContext=context || session.topologyContext(),findings=session.validate(raw,nextContext);
        if(findings.errors.length)throw Error(findings.errors.join('\n'));
        return {raw:raw,topologyContext:nextContext};
      },
      publish:function(text,prepared){
        return session.accept({text:text},{topologyContext:prepared.topologyContext,lockGuard:'same-document',
          beforePublish:function(){beforeImported('file');},afterRender:function(){afterImported(prepared.raw);}});
      }
    },current);
  }
  /* Browser recovery housekeeping: frees only Flowview's own recovery keys and
     reports the bytes freed. The current draft goes only with the explicit
     choice, which the UI confirms in the page first (#406). */
  var recovery={
    footprint:function(){return persistence.footprint();},
    cleanup:function(choice){
      var result=persistence.cleanup(choice);
      if(choice && choice.draft)session.forgetDraft();
      if(session.isProjectOpen())session.save(); // writes the open project again, which also retries a failed save
      return result;
    },
    removeEarlierDraft:function(entry){return persistence.removeArchived(entry);},
    exportEarlierDraft:function(entry){var name=recoveryExportName(entry);io.download(name,entry.text,'application/json');return name;}
  };
  var recoveryCleanupBtn=document.getElementById('workbench-recovery-cleanup');
  if(recoveryCleanupBtn)life.listen(recoveryCleanupBtn,'click',function(){
    var status=document.getElementById('workbench-recovery-status');
    try{var freed=recovery.cleanup();if(status)status.textContent+=' · Freed about '+recoveryBytesLabel(freed.freed)+' of Flowview recovery data.';}
    catch(ex){if(status)status.textContent='Browser storage could not be freed: '+(ex.message || ex);}
  });
  function restoreDraft(){
    var restored=session.restoreDraft(projectHooks());
    if(!restored)return false;
    sourceOrigin=null;refreshProvenance();
    if(restored.missingBaseline)inspectorMessage('original baseline unavailable — diff starts from the recovered draft');
    return true;
  }
  life.own(function(){if(BUILDER_JUMP_TO_FINDING===jumpToFinding)BUILDER_JUMP_TO_FINDING=null;});
  life.own(function(){session.destroy();});
  life.own(function(){inspector.destroy();});
  life.own(function(){io.destroy();});
  life.own(function(){if(objectClipboard)objectClipboard.destroy();});
  life.own(function(){if(stepList)stepList.destroy();});
  life.own(function(){if(sectionLayoutEditor)sectionLayoutEditor.destroy();});
  life.own(function(){if(panelPicker)panelPicker.destroy();});
  life.own(function(){if(addMenu)addMenu.destroy();});
  life.own(function(){if(catalogPicker)catalogPicker.destroy();});
  life.own(function(){if(topologyPicker)topologyPicker.destroy();});
  life.own(function(){interactions.destroy();});
  life.own(function(){hideDiff();if(guide)guide.hidden=true;});
  var agentChanges=new Map(),sourceOrigin=null;
  var changeDialog=document.createElement('dialog');changeDialog.className='workspace-change-dialog';
  document.body.appendChild(changeDialog);life.own(function(){changeDialog.remove();});
  function showAgentChanges(receipt){
    changeDialog.replaceChildren();
    var heading=document.createElement('h2');heading.textContent=receipt.summary || 'Agent change';changeDialog.appendChild(heading);
    var entry=agentChanges.get(receipt.id),lines=entry?diffSpecTexts(entry.before,entry.after):null;
    var messages=lines && !lines.error?lines.findings.map(function(f){return f.text;}):
      [receipt.message || 'This receipt is from an earlier session. Exact before/after source is not retained in this browser.'];
    if(receipt.description && receipt.description.changedSections)messages.push('Sections: '+receipt.description.changedSections.join(', '));
    messages.slice(0,100).forEach(function(message){var p=document.createElement('p');p.textContent=message;changeDialog.appendChild(p);});
    var close=document.createElement('button');close.type='button';close.className='bbtn';close.textContent='Close';close.onclick=function(){changeDialog.close();};changeDialog.appendChild(close);changeDialog.showModal();
    return {ok:true};
  }
  function provenance(){
    var snap=session.snapshot(),page=snap.raw && (snap.raw.page || snap.raw),canon=page && page.canon;
    return {publication:'local-draft',title:sourceOrigin && sourceOrigin.title || canon && canon.id || null,
      source:sourceOrigin,canon:canon || null,changes:agentChat && agentChat.recoveryInfo?agentChat.recoveryInfo().changes || []:[]};
  }
  function refreshProvenance(){
    var value=provenance(),el=document.getElementById('workspace-provenance');
    if(el){el.textContent='Local draft'+(value.title?' · '+value.title:'');el.title='Local draft'+(value.title?' based on '+value.title:'')+'. Export → Export project saves JSON, HTML, ledger and README; Brief can download a review package. Neither publishes to your company.';}
    refreshWorkingHeader();
    var raw=session.snapshot().raw,imports=[];
    try{raw=session.resolve(raw);}catch(ex){}
    (typeof FlowCanon!=='undefined'?FlowCanon.sections(raw):[]).forEach(function(sec){imports.push.apply(imports,(sec.diagram.topologyProvenance || {}).imports || []);});
    if(el && localContextMetadata() && localContextMetadata().unresolved){el.textContent+=' · Imports unresolved';el.title+=' Select a local source repository in File or run the connected consumer helper with --source-repo.';}
    if(el && imports.length){var topology=session.topologyContext(),local=topology && topology.local;el.textContent+=' · Referenced topology ('+(local?'local snapshot':'frozen session')+')';el.title+=' Authored imports are preserved. Provider structure belongs in '+imports.map(function(imp){return imp.spec+' / '+imp.export;}).join(', ')+(local?'. Use File → Refresh local sources for saved provider changes.':'. Reopen the source repository to load later provider changes; this session never refreshes automatically.');}
    refreshLocalSourcesStatus();
  }
  var agentLedger=null,agentLedgerProject=null,agentLedgerEpoch=0;
  var agentOptions={document:document,practice:opts.practice,resolve:session.resolve,previewSkin:opts.previewSkin,
    refreshSources:refreshLocalSources,
    // #878: the frozen provider context the folder session copies to providers.json.
    topologyContext:function(){return session.topologyContext();},
    releaseWorking:function(){return workingFile.clear();},
    workingDestination:function(binding){workingFile.attach(binding);if(binding.localRepository)bindLocalRepository(binding.localRepository);},
    workingStatus:function(binding,state,detail){if(state==='disconnected'){if(workingFile.attached()===binding)workingFile.clear('Folder disconnected. Reopen its folder to resume autosave.');}else workingFile.report(binding,state,detail);},
    setLedger:function(text,persist){agentLedger=text || '';agentLedgerProject=session.snapshot().project;if(persist && session.isProjectOpen())session.save();},
    snapshot:function(){
      var snap=session.snapshot(),open=session.isProjectOpen() && (!opts.isActive || opts.isActive());
      var previewCurrent=snap.renderedText===snap.text;
      var ctl=opts.ctl && opts.ctl();
      return {project:snap.project,topologyRevision:snap.topologyRevision,localSources:localSourcesCapability(),open:!!open,source:open?snap.text:'',ledger:agentLedgerProject===snap.project?agentLedger:null,parseError:open?snap.error || null:null,
        previewCurrent:previewCurrent,selection:open && previewCurrent?clipboardSelection().map(function(target){
          var clean={};['kind','section','id','index','block','tab','card','pathId','field','item'].forEach(function(key){
            if(typeof target[key]==='string' || typeof target[key]==='number')clean[key]=target[key];
          });if(Array.isArray(target.bulletPath))clean.bulletPath=target.bulletPath.slice();
          var path=builderTargetPath(snap.raw,target),value=path?specValueAt(snap.raw,path):null;
          var label=typeof value==='string'?value:value && (value.title || value.heading || value.text || value.label || value.id);
          clean.label=String(label || target.id || (target.kind+' '+(typeof target.index==='number'?target.index+1:target.section+1))).slice(0,180);
          clean.sectionLabel=(builderInsertTargetText(snap.raw,target.section) || '').replace(/^into /,'');return clean;
        }):[],
        views:open && previewCurrent?((ctl && ctl.sections) || []).map(function(rec){
          var result={section:rec.number-1,view:rec.presentation && rec.presentation.viewId?rec.presentation.viewId():null,
            mode:rec.stepper && rec.stepper.mode?rec.stepper.mode():null,
            path:rec.stepper && rec.stepper.path?rec.stepper.path():null,
            sourceStep:rec.stepper && rec.stepper.sourceIndex?rec.stepper.sourceIndex():null};
          var record=specSectionPaths(snap.raw)[rec.number-1],diagram=record?specValueAt(snap.raw,record.diagram):null;
          if(diagram){
            var layout=(diagram.layouts || []).find(function(item){return item.id===result.view;}),route=(diagram.paths || []).find(function(item){return item.id===result.path;});
            if(layout)result.viewLabel=layout.name || layout.id;if(route)result.pathLabel=route.label || route.id;
          }
          return result;
        }):[]};
    },
    busy:function(){
      var active=document.activeElement;
      return interactions.busy() || inspector.busy(view) || !!document.querySelector('dialog[open]') ||
        !!(active && !(active.closest && active.closest('#editor-agent')) && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)));
    },
    normalize:normalizeWorkbenchAgentPlacement,
    prepare:function(text,proposal){
      // #883: a local consumer's new import loads from its own source: the helper's
      // snapshot for this consumer's selected repository, else the repository grant.
      var context=session.topologyContext(),local=null;
      if(context && context.local){
        var selected=context.localSource && context.localSource.selectionId || null,binding=selectedLocalBinding(context);
        if(proposal && proposal.sources && proposal.sources.selectionId===selected)local={sources:proposal.sources};
        else if(binding && binding.handle)local={directory:binding.handle,path:binding.path,selectionId:binding.selectionId};
      }
      return prepareTopologyProposal(JSON.parse(text),context,local);
    },
    prepareFolder:function(text,found){return prepareLocalFolderTopology(text,found,session.topologyContext());},
    validate:function(text,context){var findings=arguments.length>1?session.validate(JSON.parse(text),context):session.validate(JSON.parse(text));return findings.errors.join('\n');},
    apply:function(text,expected,proposal,context){
      var snapshot=session.snapshot();
      if(snapshot.text!==expected.source || snapshot.project!==expected.project || snapshot.topologyRevision!==expected.topologyRevision)return {ok:false,error:'Document changed.'};
      var raw;try{raw=JSON.parse(text);}catch(ex){return {ok:false,error:'Proposal is not valid JSON: '+ex.message};}
      var findings=context?session.validate(raw,context):session.validate(raw);
      if(findings.errors.length)return {ok:false,error:findings.errors.join('\n')};
      var ledgerEpoch=agentLedgerEpoch,outcome,paired=proposal && typeof proposal.ledger==='string',history;
      if(paired){
        history={kind:'source',capture:function(){return {source:session.text(),ledger:agentLedger || ''};},before:{source:snapshot.text,ledger:agentLedgerProject===snapshot.project?agentLedger:''},after:{source:text,ledger:proposal.ledger},restore:function(value){
          if(agentLedgerEpoch!==ledgerEpoch)return 'expired';
          agentOptions.setLedger(value.ledger);clearMultiSelect();session.target=null;clearStepMarkers();inspector.retire();
          var restored=session.restoreHistoryText(value.source);rehighlight();if(stepList)stepList.sync();if(storyBrief)storyBrief.refresh();return restored;
        }};
      }
      var accepted=session.accept({text:text},{snapshot:snapshot,history:history,topologyContext:context,exactSource:true,beforePublish:function(){
        if(paired)agentOptions.setLedger(proposal.ledger);
        clearMultiSelect();session.target=null;clearStepMarkers();inspector.retire();if(guide)guide.hidden=true;
      },afterRender:function(plan,result){
        outcome=result;
        rehighlight();if(stepList)stepList.sync();
      }});
      if(accepted && proposal && proposal.id){
        agentChanges.set(proposal.id,{before:snapshot.text,after:text,project:snapshot.project,historyVersion:session.historyVersion()});
        while(agentChanges.size>12)agentChanges.delete(agentChanges.keys().next().value);
      }
      if(accepted && storyBrief)storyBrief.refresh();refreshProvenance();
      return {ok:accepted,rendered:!!(outcome && outcome.ok)};
    },
    openEmptyFolder:function(expected,context){
      var current=session.snapshot();
      if(current.project!==expected.project || current.text!==expected.source || current.topologyRevision!==expected.topologyRevision)return {ok:false,error:'Your draft changed while opening the folder.'};
      var ok=session.openFolder(context,current);if(ok){agentLedgerEpoch++;refreshProvenance();}return {ok:ok,project:current.project};
    },
    restoreSavedStory:function(source,expected,context){
      var current=agentOptions.snapshot();
      if(expected && (current.project!==expected.project || current.source!==expected.source || current.topologyRevision!==expected.topologyRevision))return {ok:false,error:'Your draft changed while opening the folder. Choose the diagram folder again.'};
      var ok=cloudPersistence && cloudPersistence.attachment() && source===current.source?session.openFolder(context,session.snapshot()):isUnresolvedLocalTopology(context)?replaceProject(source,undefined,context):loadText(source,context);return {ok:ok,project:session.snapshot().project};
    },
    showChanges:showAgentChanges,
    undoChange:function(receipt){
      var change=agentChanges.get(receipt.id),snapshot=session.snapshot();
      if(!change || change.project!==snapshot.project || change.after!==snapshot.text || change.historyVersion!==session.historyVersion() || !session.canUndo())return {ok:false,error:'Later edits or a reload prevent safe Undo of this receipt. Use history or compare the changes first.'};
      var ok=session.undo();if(ok)agentChanges.delete(receipt.id);return {ok:ok};
    }
  };
  var agentSession=typeof initWorkbenchAgentSession==='function'?initWorkbenchAgentSession(agentOptions):null;
  agentOptions.show=function(){if(opts.workspace)opts.workspace.showTool('agent');};
  agentOptions.hide=function(){if(opts.workspace && opts.workspace.isOpen('agent'))opts.workspace.hideTool('agent');};
  agentOptions.newProject=function(mode){document.dispatchEvent(new CustomEvent('dv:agentnew',{detail:{workflow:mode}}));};
  var agentChat=typeof initWorkbenchAgentChat==='function'?initWorkbenchAgentChat(agentOptions):null;
  var handoffRequests=new Set();life.own(function(){handoffRequests.forEach(function(request){request.abort();});});
  async function handoffHtml(source){
    var findings=session.validate(JSON.parse(source));if(findings.errors.length)throw Error('Repair the story before preparing a viewable handoff: '+findings.errors.join('\n'));
    var snapshot=prepareExportSnapshot(source.replace(/</g,'\\u003c'),session.resolve);if(snapshot.error)throw Error(snapshot.error);
    var request=new AbortController();handoffRequests.add(request);
    try{
      var paths=['../template/flowview.html','template/flowview.html','flowview.html'];
      for(var i=0;i<paths.length;i++){
        if(!life.alive())throw Error('Workbench closed.');
        try{
          var response=await fetch(paths[i],{cache:'no-store',signal:request.signal});if(!response.ok)continue;
          var template=await response.text();if(exportTemplateOpeners(template)!==1)continue;
          var built=buildExportHtml(template,snapshot.text);if(built.error)throw Error(built.error);return built.html;
        }catch(error){if(request.signal.aborted)throw error;}
      }
      throw Error('The viewer template is unavailable. Open the hosted workbench, or serve it alongside template/flowview.html, then prepare review again.');
    }finally{handoffRequests.delete(request);}
  }
  var storyBrief=typeof initWorkbenchStoryBrief==='function'?initWorkbenchStoryBrief({document:document,snapshot:agentOptions.snapshot,
    readLedger:async function(){var live=agentChat?await agentChat.readLedger():null,snap=agentOptions.snapshot();return live || (snap.ledger?{text:snap.ledger,sourceMatches:null,verified:false}:null);},provenance:provenance,renderHtml:handoffHtml,
    addEvidence:function(evidence,expected){
      var snapshot=agentOptions.snapshot();if(snapshot.source!==expected.source || snapshot.project!==expected.project)return {ok:false,error:'The story changed. Choose its current story moment again.'};
      var raw;try{raw=JSON.parse(snapshot.source);}catch(error){return {ok:false,error:'Repair the JSON first.'};}
      if(raw.storyBrief!=null && (!raw.storyBrief || typeof raw.storyBrief!=='object' || Array.isArray(raw.storyBrief)))return {ok:false,error:'Repair storyBrief in JSON first.'};
      var brief=raw.storyBrief || {},entries=brief.evidence || [];
      if(!Array.isArray(entries) || entries.length>=500)return {ok:false,error:'Evidence must be a list of fewer than 500 references.'};
      if(!evidence || typeof evidence.reference!=='string' || evidence.reference.length>4000 || typeof evidence.note!=='string' || evidence.note.length>8000 || !['supports','conflicts','unverified'].includes(evidence.relationship))return {ok:false,error:'Enter a bounded reference, note, and relationship.'};
      if(!evidence.reference.trim() || !evidence.note.trim() || !storyBriefTargets(raw).some(function(target){return JSON.stringify(target.value)===JSON.stringify(evidence.storyTarget);}))return {ok:false,error:'Choose a current story moment and enter a reference and note.'};
      entries.push(JSON.parse(JSON.stringify(evidence)));brief.evidence=entries;raw.storyBrief=brief;
      return agentOptions.apply(JSON.stringify(raw,null,2),snapshot);
    }}):null;
  if(storyBrief){life.own(storyBrief.destroy);life.listen(document,'workbench-tool-visibility',function(event){if(event.detail.name==='brief' && event.detail.open)storyBrief.refresh();});}
  refreshProvenance();
  if(agentSession)life.own(function(){agentSession.destroy();});
  if(agentChat)life.own(function(){agentChat.destroy();});
  function navigateWorkspace(target,navigationOptions){
    var parsed=session.snapshot();if(parsed.error)return;
    var rec=applyWorkspaceTarget(opts.ctl(),normalize(parsed.raw),target,navigationOptions);if(!rec)return;
    session.insertSection=rec.number-1;updateTargetLabel(parsed.raw);
    if(opts.workspace && opts.workspace.canvas)opts.workspace.canvas.select(session.insertSection);
    if(stepList)stepList.sync();
  }
  life.listen(view,'detail-edit-section',function(event){navigateWorkspace({d:event.detail.reference},{editDetail:true});});
  function destroy(){life.destroy();}
  return {
    cloud:{
      own:function(dispose){life.own(dispose);},
      refreshDestination:function(){if(workingView)workingStatus(workingView);},
      connect:function(controller){cloudPersistence=controller;life.own(function(){controller.destroy();});},
      snapshot:function(){return {source:session.text(),ledger:agentLedgerProject===session.snapshot().project?agentLedger:null,topologyContext:session.topologyContext()};},
      archive:session.preserveDraft,
      replace:function(value){
        // Cloud saves preserve repairable raw text; rendering may report invalid
        // JSON without refusing to open the authored draft.
        var hooks=Object.assign(projectHooks(),{topologyContext:value.topologyContext,beforeRender:function(){
          agentLedger=value.ledger;agentLedgerProject=session.snapshot().project;if(opts.beforeProjectLoad)opts.beforeProjectLoad();
        }});
        var ok=session.replaceProject(value.source,value.source,hooks);if(ok){sourceOrigin=null;refreshProvenance();}return ok;
      }
    },
    resolve:session.resolve,
    loadSpec:function(raw,origin,topologyContext){var ok=life.alive() && loadText(JSON.stringify(raw,null,2),topologyContext);if(ok){sourceOrigin=origin || null;refreshProvenance();}return ok;},
    setSkin:function(name){if(agentChat && agentChat.setSkin)agentChat.setSkin(name);},
    startAgent:function(mode,options){if(agentChat)agentChat.openSetup(mode || 'external',options);},
    practice:opts.practice?{select:function(target,extend){
      target=Object.assign({},target,{el:findTargetEl(target)});
      if(extend)interactions.toggleMultiSelect(target);
      else{clearMultiSelect();selectTarget(target,false);}
    },selected:function(){return session.target?Object.assign({},session.target):null;},
    edit:function(raw){return agentOptions.apply(JSON.stringify(raw,null,2),agentOptions.snapshot());},agent:agentChat.practice}:null,
    preserveDraft:life.guard(session.preserveDraft),
    downloadRecoveryDraft:life.guard(function(){
      var draft=session.isProjectOpen()?session.text():session.draft();
      return io.download('flowview-draft-recovery.spec.json',typeof draft==='string'?draft:draft?draft.text:session.text(),'application/json');
    }),
    earlierDrafts:session.earlierDrafts,
    recovery:{footprint:recovery.footprint,cleanup:life.guard(recovery.cleanup),removeEarlierDraft:life.guard(recovery.removeEarlierDraft),exportEarlierDraft:life.guard(recovery.exportEarlierDraft)},
    restoreEarlierDraft:life.guard(function(entry){var ok=session.restoreEarlierDraft(entry,projectHooks());if(ok){sourceOrigin=null;refreshProvenance();}return ok;}),
    navigate:navigateWorkspace,
    destroy:destroy,
    refreshCatalog:function(){inspector.refreshCatalog();if(catalogPicker)catalogPicker.refresh();},
    openCatalog:life.guard(function(options){if(catalogPicker)catalogPicker.open(options);}),
    supportsWorkingFile:function(){return !!workingBrowser.pickFile;},chooseWorkingFile:chooseWorkingFile,
    loadText:loadText,beginFileOpen:beginFileOpen, restoreDraft:life.guard(restoreDraft), prepareWelcome:life.guard(prepareWelcome),
    arrangementSection:function(request,next,previous){return sectionLayoutEditor?sectionLayoutEditor.arrangementSection(request,next,previous):null;},
    beforePreviewReplace:life.guard(beforePreviewReplace),previewRendered:life.guard(previewRendered),
    dropTicket:life.guard(dropTicket),
    isProjectOpen:session.isProjectOpen,
    draft:session.draft,draftBaseline:session.draftBaseline,
    // #1449 artifact Save: the live source, its saved baseline, and browser-draft writes.
    artifactDocument:{text:session.text,baseline:session.baseline,
      keepDraft:function(){if(session.isProjectOpen())session.save();},
      markSaved:function(){session.markSaved();if(session.isProjectOpen())session.save();}},
    draftInfo:function(){
      var initialDraft=session.draft();
      if (!initialDraft) return null;
      var title = 'Unfinished diagram';
      try { var raw = JSON.parse(initialDraft.text); title = (raw.page || raw).title || 'Untitled diagram'; } catch (ex){}
      return {title:title, savedAt:initialDraft.at};
    }
  };
}
