/* validator.js — shared constants, validation rules and advisory lint.
   Browser-pure fragment: build.py wraps it (with engine.js + a boot file) in one
   IIFE. Contains no DOM access, so tests load it under Node via vm. */

var ICON_SET = FlowIcons.ids.slice();
var TINT_SET = ['cmd','auth','data','mqtt','dev'];
var NODE_STYLE_SET = ["slate", "rose", "ember", "amber", "moss", "teal", "sky", "indigo", "violet", "magenta", "sand", "ink"];
/* Per-step node state is semantic narrative state, never an authored color.
   `base` is the explicit clearing token; null clears too. */
var TONE_SET = ['alert','warn','ok','dim','base'];
var VIEW_SET = ['ambient','step','ambient-only'];

var SKIN_NAMES = ['aurora','daylight','editorial','terminal','pastel','blueprint','rose','lavender','lilac'];
/* Accepted source/host values include legacy skins; pickers offer this catalog. */
var SELECTABLE_SKINS = ['aurora','pastel','blueprint','terminal','rose','lavender','lilac'];
function skinLabel(name){return name==='lilac'?'Opus Lilac':name.charAt(0).toUpperCase()+name.slice(1);}
var DEFAULT_SKIN = 'pastel';
var SKINS = {
  aurora:   {bg:'#0B1220', grid:'#16233C', halos:true,  glow:true,  retNeutral:'#93A7C9'},
  daylight: {bg:'#FBFAF6', grid:'',        halos:false, glow:false, retNeutral:'#6B6F7A'},
  /* The four showcase skins are CSS overlays authored on the Aurora palette. */
  editorial:{bg:'#0B1220', grid:'#16233C', halos:true,  glow:true,  retNeutral:'#93A7C9'},
  terminal: {bg:'#0B1220', grid:'#16233C', halos:true,  glow:true,  retNeutral:'#93A7C9'},
  pastel:   {bg:'#0B1220', grid:'#16233C', halos:true,  glow:true,  retNeutral:'#93A7C9'},
  blueprint:{bg:'#0B1220', grid:'#16233C', halos:true,  glow:true,  retNeutral:'#93A7C9'}
};
/* ONE kind->style table: edges, packets, arrowheads, and the legend all read it. */
var BUILTIN_PROTOCOLS = {
  https:  {label:'HTTPS',        color:{aurora:'#38E1FF', daylight:'#4956C9'}},
  int:    {label:'service call', color:{aurora:'#A78BFA', daylight:'#7C5CC4'}},
  mqtt:   {label:'MQTT',         color:{aurora:'#F471B5', daylight:'#C2417E'}},
  sqs:    {label:'SQS',          color:{aurora:'#FFB454', daylight:'#B45309'}},
  rmq:    {label:'RabbitMQ',     color:{aurora:'#FF8A65', daylight:'#C0392B'}},
  pulsar: {label:'Pulsar',       color:{aurora:'#2DD4BF', daylight:'#0F766E'}},
  tls:    {label:'TLS',          color:{aurora:'#FACC15', daylight:'#A16207'}},
  ws:     {label:'WebSocket',    color:{aurora:'#60A5FA', daylight:'#2563EB'}}
};
var ACCENTS = {green:'#4ADE80', blue:'#38BDF8', violet:'#A78BFA', amber:'#FFB454',
               pink:'#F471B5', cyan:'#38E1FF', red:'#F87171', slate:'#94A3B8'};
var ACCENT_CYCLE = ['green','blue','violet','amber'];
var DASH_MAIN = '9 7', DASH_RET = '4 6';
var LANE_FALLBACK = '#94A3B8';
var CONTRACT_VERSION = '1';

function clamp(v, lo, hi){ return Math.max(lo, Math.min(hi, v)); }
/* finite-only numeric check: a JSON overflow literal (1e400) parses to
   Infinity, which is typeof 'number' but poisons percentage math into NaN */
function isFiniteNum(v){ return typeof v === 'number' && isFinite(v); }
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function isHex(s){ return typeof s === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(s); }
function deltaLinkUrl(value){
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    var url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch (ex){ return null; }
}
function deltaDetails(value){
  value = value || {};
  var text = typeof value.deltaText === 'string' ? value.deltaText.trim() : '';
  var links = (Array.isArray(value.deltaLinks) ? value.deltaLinks : []).filter(function(link){
    return link && typeof link === 'object' && !Array.isArray(link) && deltaLinkUrl(link.url);
  }).map(function(link){
    var url = deltaLinkUrl(link.url);
    return {url:url, label:typeof link.label === 'string' && link.label.trim() ? link.label.trim() : url};
  });
  return {text:text, links:links, interactive:value.delta === true && !!(text || links.length)};
}
function deltaWarnings(value, path, warnings){
  if (!value) return;
  if (value.deltaText != null && typeof value.deltaText !== 'string')
    warnings.push(path + '.deltaText: expected text — ignored');
  if (value.deltaLinks != null){
    if (!Array.isArray(value.deltaLinks)) warnings.push(path + '.deltaLinks: expected an array of {label?, url} — ignored');
    else value.deltaLinks.forEach(function(link, index){
      var at = path + '.deltaLinks[' + index + ']';
      if (!link || typeof link !== 'object' || Array.isArray(link) || !deltaLinkUrl(link.url))
        warnings.push(at + '.url: expected an absolute HTTP(S) URL — link ignored');
      else if (link.label != null && typeof link.label !== 'string')
        warnings.push(at + '.label: expected text — using the URL');
    });
  }
}
// #1215: each tab gets its own panel. A panel declared on two or more tabs with the same
// type and content is repeated, usually a shared reference table that belongs in the ledger.
// Content is the declaration (key order ignored; the id is identity, not content) plus the
// patches the tab's steps make to that panel: a panel each tab's steps fill differently
// shows different content and is not repeated. Warning only.
function tabPanelRepeatWarnings(page, warnings){
  function stable(value){
    if(Array.isArray(value))return '['+value.map(stable).join(',')+']';
    if(value && typeof value==='object')return '{'+Object.keys(value).sort().map(function(k){return JSON.stringify(k)+':'+stable(value[k]);}).join(',')+'}';
    return JSON.stringify(value);
  }
  var groups=new Map();
  sectionRecords(page).forEach(function(record){
    var d=record.section && record.section.diagram;
    if(record.tabBlock==null || !specObject(d) || !Array.isArray(d.panels))return;
    d.panels.forEach(function(panel,index){
      if(!specObject(panel) || typeof panel.type!=='string')return;
      var content={};Object.keys(panel).forEach(function(k){if(k!=='id')content[k]=panel[k];});
      // The engine's own reader (panels, or the legacy patch alias). The patches are compared as a list,
      // independent of which step applies them.
      var patches=typeof panel.id!=='string'?[]:(Array.isArray(d.steps)?d.steps:[]).map(function(st){var patch=stepPanelPatch(st);return patch && Object.prototype.hasOwnProperty.call(patch,panel.id)?patch[panel.id]:null;}).filter(function(v){return v!==null;});
      var key=stable({declaration:content,patches:patches}),group=groups.get(key);
      if(!group)groups.set(key,group={panel:panel,path:record.path+'.diagram.panels['+index+']',tabs:[],labels:[],paths:[]});
      var tab=record.tabBlock+'/'+record.tab;
      if(group.tabs.indexOf(tab)<0){group.tabs.push(tab);group.labels.push(typeof record.tabLabel==='string' && record.tabLabel?record.tabLabel:'Tab '+(record.tab+1));group.paths.push(record.path.replace(/\.sections\[\d+\]$/,''));}
    });
  });
  groups.forEach(function(group){
    if(group.tabs.length<2)return;
    var name=typeof group.panel.title==='string' && group.panel.title?group.panel.title:typeof group.panel.id==='string'?group.panel.id:'';
    // Tabs in different tab blocks can share a label; then each names its tab path too.
    var tabs=group.labels.map(function(l,i){return JSON.stringify(l)+(group.labels.indexOf(l)!==group.labels.lastIndexOf(l)?' ('+group.paths[i]+')':'');});
    warnings.push(group.path+': the same '+group.panel.type+' panel'+(name?' "'+name+'"':'')+' is declared on more than one tab ('+tabs.join(', ')+'); give each tab its own panel and keep a shared reference table in the ledger, folding the row a tab needs into that tab\'s panel');
  });
}
// Matching reads traceMatch only from steps (#1096). Imported carriers are
// skipped: the provider's own build reports them once.
function carrierTraceMatchWarning(value, d, kind, id, path, warnings){
  if(!value || typeof value!=='object' || !Object.prototype.hasOwnProperty.call(value,'traceMatch'))return;
  var imports=(d.topologyProvenance && Array.isArray(d.topologyProvenance.imports))?d.topologyProvenance.imports:[];
  if(imports.some(function(imp){return imp && Array.isArray(imp[kind+'s']) && imp[kind+'s'].indexOf(id)>=0;}))return;
  warnings.push(path+'.traceMatch: traceMatch is read only from steps; this value on '+kind+' '+id+' is ignored. Put it on the step that lights this '+kind+', or declare it under trace.spans.');
}
function trackingWarnings(value, path, warnings){
  trackingMissingWork(value,function(index){warnings.push(path+'.missingWork'+(index===null?'':'['+index+']')+': use a boolean or unique items with a stable id and nonempty title — invalid entry ignored');});
  if(value && Object.prototype.hasOwnProperty.call(value,'existsWhen')){
    if(value.existsWhen!=='tickets-done')warnings.push(path+'.existsWhen: expected "tickets-done" — ignored');
    else if(isTextBoxNode(value))warnings.push(path+'.existsWhen: text boxes do not support availability — ignored');
    else if(!trackingRefs(value).tickets.length)warnings.push(path+'.existsWhen: requires at least one valid Jira ticket — ignored');
  }
  trackingRefs(value, function(field, index){
    var at = path + '.' + field;
    if (index === null)
      warnings.push(at + ': must be an array of ' + (field === 'tickets' ? 'Jira keys or browse URLs' : 'URLs') + ' — ignored');
    else warnings.push(at + '[' + index + ']: ' + (field === 'tickets'
      ? 'use a Jira key like HW-123 or an absolute http(s) Jira browse URL' : 'must be an absolute http(s) URL') + ' — entry ignored');
  });
}
/* #1103 step ticketFilter. The lit set includes same-page detail sections, so
   this runs per page. Tickets churn (board Edit mode adds and removes them), so
   a key no lit carrier has warns and is ignored; it never stops a spec from
   validating or resolving. Malformed filters are errors. */
function validateStepTicketFilters(page, errors, warnings){
  var ids=Object.create(null),tickets=Object.create(null);
  sectionRecords(page).forEach(function(record){var d=record.section.diagram || {};Object.values(d.nodes || {}).concat(d.edges || []).forEach(function(value){
    trackingRefs(value).tickets.forEach(function(key){tickets[key]=true;});trackingMissingWork(value).forEach(function(item){if(item.id!==null)ids[item.id]=(ids[item.id] || 0)+1;});
  });});
  Object.keys(ids).forEach(function(id){if(ids[id]>1 || tickets[id])warnings.push('missingWork: '+id+' must be unique across the document and distinct from Jira keys; rename it before replacing it with a ticket');});

  sectionRecords(page).forEach(function(record){
    var d = record.section.diagram;
    (d && Array.isArray(d.steps) ? d.steps : []).forEach(function(st, ti){
      if (!st || !Object.prototype.hasOwnProperty.call(st, 'ticketFilter')) return;
      var TF = record.path + '.diagram.steps[' + ti + '].ticketFilter', lit = trackingStepLitTickets(d, st, page);
      trackingStepFilter(st, function(index){
        errors.push(index === null ? TF + ': expected a nonempty array of Jira keys or missing-work IDs from the nodes and edges this step lights; remove it to show every ticket' : TF + '[' + index + ']: use a Jira key or missing-work ID');
      });
      if (Array.isArray(st.ticketFilter)) st.ticketFilter.forEach(function(key, index){
        if (typeof key === 'string' && trackingWorkIdPattern.test(key) && lit.indexOf(key) < 0) warnings.push(TF + '[' + index + ']: "' + key + '" is not on a node or edge this step lights — ignored');
      });
      if (trackingStepFilter(st) && !trackingStepTicketFilter(d, st, page)) warnings.push(TF + ': no key is on a node or edge this step lights — the step shows every ticket');
    });
  });
}
function resolveProtocols(page){
  var out = Object.create(null);
  Object.keys(BUILTIN_PROTOCOLS).forEach(function(k){ out[k] = BUILTIN_PROTOCOLS[k]; });
  var extra = page.protocols || {};
  Object.keys(extra).forEach(function(k){
    var p = extra[k] || {};
    out[k] = {label: p.label || k, color: p.color || '#9AA4B2'};
  });
  return out;
}
function kindColor(protos, kind, skin){
  var p = protos[kind] || protos['int'];
  var c = p.color;
  if (typeof c === 'string') return c;
  return c[skin] || c.aurora || '#9AA4B2';
}
function resolveLanes(page){
  var out = {};
  var raw = page.lanes || {};
  Object.keys(raw).forEach(function(k){
    var l = raw[k] || {};
    out[k] = {label: l.label || k, color: isHex(l.color) ? l.color : LANE_FALLBACK};
  });
  return out;
}

/* Fragment-level reveal fields are shared by section bullet objects,
   contract-card rows, and diagram edges. Indices are zero-based. Invalid
   values are ignored by the renderer, but every bad authoring shape gets a
   precise warning here. */
function revealFieldWarnings(obj, path, stepCount, warnings){
  if (!obj || typeof obj !== 'object') return;
  var valid = {};
  ['revealAt', 'hideAt'].forEach(function(k){
    if (!Object.prototype.hasOwnProperty.call(obj, k)) return;
    if (!stepCount)
      warnings.push(path + '.' + k + ': reveal fields require diagram.steps in this section — ambient rendering stays visible');
    if (!(typeof obj[k] === 'number' && isFinite(obj[k]) &&
          Math.floor(obj[k]) === obj[k] && obj[k] >= 0)){
      warnings.push(path + '.' + k + ': must be a non-negative integer step index — ignored');
    } else {
      valid[k] = true;
    }
  });
  if (valid.revealAt && stepCount && obj.revealAt >= stepCount)
    warnings.push(path + '.revealAt: step index ' + obj.revealAt +
      ' is beyond every full path (' + stepCount + ' positions at most) — fragment never reveals');
  if (valid.revealAt && valid.hideAt && obj.hideAt <= obj.revealAt)
    warnings.push(path + '.hideAt: must be greater than revealAt (' + obj.revealAt + ') — fragment has no visible step');
}

function bulletRevealWarnings(items, path, stepCount, warnings){
  if (!Array.isArray(items)) return;
  items.forEach(function(item, i){
    if (!item || typeof item !== 'object' || Array.isArray(item)) return;
    revealFieldWarnings(item, path + '[' + i + ']', stepCount, warnings);
    bulletRevealWarnings(item.sub, path + '[' + i + '].sub', stepCount, warnings);
  });
}

function validatePaths(d, path, errors){
  if (d.paths == null) return;
  if (!Array.isArray(d.paths) || !d.paths.length){ errors.push(path + '.paths: expected a nonempty array of paths'); return; }
  var ids = new Map(), pathIds = new Set();
  (Array.isArray(d.steps) ? d.steps : []).forEach(function(s){
    if (s && typeof s.id === 'string' && s.id) ids.set(s.id,(ids.get(s.id) || 0) + 1);
  });
  d.paths.forEach(function(p,i){
    var at = path + '.paths[' + i + ']';
    if (!p || typeof p !== 'object' || Array.isArray(p)){ errors.push(at + ': expected a path object'); return; }
    if (typeof p.id !== 'string' || !p.id.trim() || pathIds.has(p.id)) errors.push(at + '.id: required unique nonempty string');
    pathIds.add(p.id);
    if (p.label != null && (typeof p.label !== 'string' || !p.label.trim())) errors.push(at + '.label: expected a nonempty string');
    if (p.color != null && !isHex(p.color)) errors.push(at + '.color: expected a hex color');
    if (!Array.isArray(p.steps) || !p.steps.length){ errors.push(at + '.steps: expected one or more step IDs'); return; }
    var seen = new Set();
    p.steps.forEach(function(id,j){
      if (typeof id !== 'string' || ids.get(id) !== 1) errors.push(at + '.steps[' + j + ']: must reference a unique existing step ID');
      if (seen.has(id)) errors.push(at + '.steps[' + j + ']: repeated step ID; create a distinct step for a repeated operation');
      seen.add(id);
    });
  });
  d.paths.forEach(function(p,i){
    if(!p || typeof p!=='object' || Array.isArray(p) || p.basedOn===undefined)return;
    var at=path+'.paths['+i+'].basedOn';
    if(typeof p.basedOn!=='string' || !pathIds.has(p.basedOn)){errors.push(at+': must reference an existing path ID');return;}
    var seen=new Set([p.id]),next=p;
    while(next && next.basedOn!==undefined){
      if(seen.has(next.basedOn)){errors.push(at+': comparison paths cannot form a cycle');break;}
      seen.add(next.basedOn);next=d.paths.find(function(candidate){return candidate && candidate.id===next.basedOn;});
    }
  });
}

function sectionLayoutProfileWarnings(d, v, path, warnings){
  if(v == null)return;
  if(typeof v!=='object'||Array.isArray(v)){warnings.push(path+'.sectionLayout: expected default/backstage/confluence grid layouts');return;}
  var columns=sectionLayoutColumns(v);
  if(v.columns!==undefined && v.columns!==12 && v.columns!==24)warnings.push(path+'.sectionLayout.columns: use 12 (legacy) or 24');
  Object.keys(v).forEach(function(target){
    if(target==='columns')return;
    if(['default','backstage','confluence'].indexOf(target)<0){warnings.push(path+'.sectionLayout: unknown target '+target);return;}
    var list=v[target],used=Object.create(null),tiles=sectionLayoutTiles(d);
    if(!Array.isArray(list)){warnings.push(path+'.sectionLayout.'+target+': expected an array of tiles');return;}
    list.forEach(function(it,i){
      var p=path+'.sectionLayout.'+target+'['+i+']',key=sectionLayoutKey(it);
      if(!it||typeof it!=='object'||Array.isArray(it)||!['x','y','w','h'].every(function(k){return Number.isInteger(it[k]);})||it.x<0||it.y<0||it.w<1||it.h<3||it.x+it.w>columns||it.y>500||it.h>40)
        warnings.push(p+': use integer x/y/w/h; '+columns+' columns, y 0–500, h 3–40');
      if(it && it.hidden!=null && (typeof it.hidden!=='boolean' || it.controls!=null))warnings.push(p+': hidden must be a boolean on a diagram or panel tile; step controls stay available');
      if(it && it.controls!=null && (it.controls!=='steps'||it.panel!=null))warnings.push(p+': controls must be "steps", without a panel ID');
      if(it && it.attachTo!=null && (it.controls!=='steps' || !(it.attachTo==='diagram' || tiles.some(function(t){return t.key===it.attachTo && panelCapability(t.type,'attachControls',false);}))))warnings.push(p+'.attachTo: attach step controls to "diagram" or "panel:<homemap ID>"');
      if(used[key]||(key!=='steps'&&!tiles.some(function(t){return t.key===key;})))warnings.push(p+': duplicate or unknown diagram/panel tile');
      used[key]=true;
    });
  });
}
function sectionLayoutWarnings(d, path, warnings){
  sectionLayoutProfileWarnings(d,d.sectionLayout,path,warnings);
  if(d.layouts!=null){
    if(!Array.isArray(d.layouts)||!d.layouts.length)warnings.push(path+'.layouts: expected a nonempty array of named layouts');
    else{
      var used=Object.create(null);
      d.layouts.forEach(function(v,i){
        var p=path+'.layouts['+i+']';
        if(!v || typeof v!=='object' || Array.isArray(v)){warnings.push(p+': expected a named layout');return;}
        if(typeof v.id!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(v.id) || used[v.id])warnings.push(p+'.id: use a unique ID starting with a letter, followed by letters, digits, _ or - (up to 64 characters)');
        if(typeof v.id==='string')used[v.id]=true;
        if(typeof v.name!=='string' || !v.name.trim() || v.name.trim().length>40)warnings.push(p+'.name: use a nonempty name of up to 40 characters');
        if(v.presentation!==undefined && v.presentation!=='standard' && v.presentation!=='explore')warnings.push(p+'.presentation: use "standard" or "explore"; omit for standard');
        if(!v.sectionLayout || !['default','backstage','confluence'].some(function(k){return Array.isArray(v.sectionLayout[k]);}))warnings.push(p+'.sectionLayout: declare at least one host profile');
        sectionLayoutProfileWarnings(d,v.sectionLayout,p,warnings);
        sectionExploreLayout(d,v.exploreLayout,warnings,p+'.exploreLayout');
        sectionPathLabelWidth(v.pathLabelWidth,warnings,p+'.pathLabelWidth');
        sectionPlaybackPosition(v.playbackPosition,warnings,p+'.playbackPosition');
        var pathIds=Array.isArray(d.paths)?diagramPathList(d).map(function(path){return path.id;}):[],validPaths=true;
        if(v.paths!=null){
          validPaths=Array.isArray(v.paths) && v.paths.length && !v.paths.some(function(id,j){return typeof id!=='string' || pathIds.indexOf(id)<0 || v.paths.indexOf(id)!==j;});
          if(!validPaths)warnings.push(p+'.paths: use a nonempty list of unique existing path IDs; omit for all paths');
        }
        if(v.steps!=null){
          var ids=(d.steps || []).map(function(st){return st && st.id;});
          if(!Array.isArray(v.steps) || !v.steps.length || v.steps.some(function(id,i){return typeof id!=='string' || ids.filter(function(s){return s===id;}).length!==1 || v.steps.indexOf(id)!==i;}))warnings.push(p+'.steps: use a nonempty list of unique existing step IDs; omit for all steps');
          else if(validPaths && !sectionViewStepsReachable(d,v.steps,v.paths))warnings.push(p+'.steps: select at least one step used by a path shown in this view');
        }
      });
    }
  }
  if(d.defaultLayout!=null && !(Array.isArray(d.layouts) && diagramLayoutViews(d).some(function(v){return !v.legacy && v.id===d.defaultLayout;})))
    warnings.push(path+'.defaultLayout: name an existing layout ID');
}
/* Establish only the containers used by dependent traversal. Never repair or
   replace authored values: the editor must retain the exact failing source.
   Optional null diagram fields still mean absent; panel-specific shapes and
   recoverable presentation fields keep their existing warning semantics. */
function specStructureErrors(page){
  var errors = [];
  function object(value, path){
    if (specObject(value)) return true;
    errors.push(path + ': must be an object');
    return false;
  }
  function list(value, path, visit){
    if (!Array.isArray(value)){ errors.push(path + ': must be an array'); return; }
    value.forEach(function(item, i){
      var at = path + '[' + i + ']';
      if (object(item, at) && visit) visit(item, at);
    });
  }
  function section(sec, path){
    if (sec.diagram == null) return;
    var d = sec.diagram, at = path + '.diagram';
    if (!object(d, at)) return;
    if (d.nodes != null && object(d.nodes, at + '.nodes'))
      Object.keys(d.nodes).forEach(function(id){ object(d.nodes[id], at + '.nodes.' + id); });
    ['edges', 'floats', 'panels', 'steps'].forEach(function(key){
      if (d[key] != null) list(d[key], at + '.' + key);
    });
  }
  ['blocks', 'sections'].forEach(function(key){
    if (!Object.prototype.hasOwnProperty.call(page, key)) return;
    list(page[key], 'page.' + key, function(block, path){
      // Finding paths within the page retain the existing editor convention.
      path = path.slice(5);
      if (Object.prototype.hasOwnProperty.call(block, 'tabs')){
        list(block.tabs, path + '.tabs', function(tab, at){
          if (Object.prototype.hasOwnProperty.call(tab, 'sections'))
            list(tab.sections, at + '.sections', section);
        });
      } else section(block, path);
    });
  });
  return errors;
}

function validateSection(sec, P, protos, lanes, errors, warnings, notes){
  if (!sec || typeof sec !== 'object'){ errors.push(P + ': must be an object'); return; }
  validateSectionTextStyle(sec.textStyle,P,errors);
  var sectionStepCount = sec.diagram && Array.isArray(sec.diagram.steps)
    ? Math.max.apply(null,[0].concat(diagramPathList(sec.diagram).map(function(p){return p.indices.length;}))) : 0;
  bulletRevealWarnings(sec.bullets, P + '.bullets', sectionStepCount, warnings);
  if (sec.accent && !ACCENTS[sec.accent] && !isHex(sec.accent))
    warnings.push(P + '.accent: unknown accent "' + sec.accent + '" — using the default cycle (valid: ' + Object.keys(ACCENTS).join(' ') + ', or "#RRGGBB")');
  if (sec.source && typeof sec.source !== 'string')
    warnings.push(P + '.source: must be a URL string — source chip skipped');
  if (Object.prototype.hasOwnProperty.call(sec, 'collapsed') && typeof sec.collapsed !== 'boolean')
    warnings.push(P + '.collapsed: must be a boolean — using the expanded default');
  function checkContract(ct,CP){
    if (!ct || typeof ct !== 'object' || Array.isArray(ct)){
      warnings.push(CP + ': must be an object {title?, source?, fields:[...], note?} — card skipped');
    } else {
      if(ct.wires!=null){
        if(!Array.isArray(ct.wires))warnings.push(CP+'.wires: must be an array of {step, edge, path?} — markers skipped');
        else ct.wires.forEach(function(wire,index){
          var problem=contractWireProblem(sec.diagram,wire);
          if(problem)warnings.push(CP+'.wires['+index+']: '+problem+' — marker skipped');
        });
      }
      if(ct.span!=null && [4,6,8,12].indexOf(ct.span)<0)warnings.push(CP+'.span: use 4 (third), 6 (half), 8 (two-thirds), or 12 (full) — using full width');
      if(ct.id!=null && (typeof ct.id!=='string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(ct.id) || ct.id==='legacy'))warnings.push(CP+'.id: use a stable ID beginning with a letter; "legacy" is reserved');
      if (ct.source && typeof ct.source !== 'string')
        warnings.push(CP + '.source: must be a URL string — source chip skipped');
      // #1304: a block with `columns` is a grid; rows put their values in `cells`.
      var gridColumns=Array.isArray(ct.columns)?contractGridColumns(ct).map(function(col){return col.id;}):null;
      if(ct.columns!=null && !gridColumns)warnings.push(CP+'.columns: must be an array of {id, label?, width?} — block renders without grid columns');
      if(gridColumns){
        contractGridColumnWarnings(ct,CP,warnings);
        if(ct.fieldLabel!=null && typeof ct.fieldLabel!=='string')warnings.push(CP+'.fieldLabel: expected text — using Field');
      }
      if (!Array.isArray(ct.fields) || !ct.fields.length){
        warnings.push(CP + '.fields: required — array of {k, v?, g?, hot?, link?, delta?, revealAt?, hideAt?}; card renders without rows');
      } else ct.fields.forEach(function(f, fi){
        if (!f || typeof f !== 'object'){
          warnings.push(CP + '.fields[' + fi + ']: must be an object with a "k" — row skipped');
          return;
        }
        if (!f.k) warnings.push(CP + '.fields[' + fi + '].k: required — row skipped');
        if (f.link && typeof f.link !== 'string')
          warnings.push(CP + '.fields[' + fi + '].link: must be a URL string — link ignored');
        if (f.delta != null && ['added','removed','changed'].indexOf(f.delta) < 0)
          warnings.push(CP + '.fields[' + fi + '].delta: unknown token "' + f.delta +
            '" — badge omitted (valid: added removed changed)');
        revealFieldWarnings(f, CP + '.fields[' + fi + ']', sectionStepCount, warnings);
        var FP=CP+'.fields['+fi+']';
        if(!gridColumns){if(f.cells!=null)warnings.push(FP+'.cells: needs block columns — cells ignored');return;}
        ['v','g'].forEach(function(key){if(f[key]!=null)warnings.push(FP+'.'+key+': not shown in a grid block — move it to a cell');});
        if(f.cells==null)return;
        if(!specObject(f.cells)){warnings.push(FP+'.cells: expected an object keyed by column id — cells ignored');return;}
        Object.keys(f.cells).forEach(function(key){
          var value=f.cells[key];
          if(gridColumns.indexOf(key)<0)warnings.push(FP+'.cells.'+key+': not a declared column — cell ignored');
          else if(typeof value!=='string' && !(typeof value==='number' && isFinite(value)))warnings.push(FP+'.cells.'+key+': use text or a number — shown as text');
          else if(typeof value==='string' && value.length>CONTRACT_GRID_CELL_CHARS)warnings.push(FP+'.cells.'+key+': grid cells are for short values ('+CONTRACT_GRID_CELL_CHARS+' characters or fewer) — shown in full; use the block note for longer text');
        });
      });
    }
  }
  if(sec.contract!=null)checkContract(sec.contract,P+'.contract');
  if(sec.contracts!=null){
    if(!Array.isArray(sec.contracts))warnings.push(P+'.contracts: must be an array of contract blocks — blocks skipped');
    else sec.contracts.forEach(function(ct,i){checkContract(ct,P+'.contracts['+i+']');});
  }
  var contractIds=Object.create(null);
  sectionContracts(sec).forEach(function(rec){
    var id=rec.value.id;
    if(typeof id==='string' && id){
      if(contractIds[id])warnings.push(P+'.contracts: duplicate contract id "'+id+'" — links use positions instead');
      contractIds[id]=true;
    }
  });
  if (!sec.diagram && !sec.text && !sec.bullets && !sec.heading && !sectionContracts(sec).length)
    warnings.push(P + ': empty section — add heading, text, bullets, contracts, or diagram');
  var d = sec.diagram;
  if (!d) return;
  var DP = P + '.diagram';
  if(d.graphFrame!==undefined && !validGraphFrame(d.graphFrame))warnings.push(DP+'.graphFrame: expected finite x/y/w/h bounded to 100000, with positive width and height; ignored');
  if(Object.prototype.hasOwnProperty.call(d,'topologyImports') || Object.prototype.hasOwnProperty.call(d,'topologyExports'))
    errors.push(DP+': unresolved topology declarations — resolve the approved authored provider snapshot in memory before rendering or validating this spec');
  validatePaths(d, DP, errors);
  storyTimeWarnings(d, DP, warnings);
  sectionLayoutWarnings(d, DP, warnings);
  if(d.layoutName != null && (typeof d.layoutName!=='string' || !d.layoutName.trim() || d.layoutName.trim().length>40))
    warnings.push(DP+'.layoutName: use a nonempty layout name of up to 40 characters');
  if(d.showStepIds!==undefined && typeof d.showStepIds!=='boolean')errors.push(DP+'.showStepIds: expected true or false');
  if (d.primaryPanel !== undefined) warnings.push(DP + '.primaryPanel: retired; use tools/migrate-panel-views.cjs to preserve the old presentations as explicit arrangements');
  if (d.view && VIEW_SET.indexOf(d.view) < 0)
    warnings.push(DP + '.view: unknown view "' + d.view + '" — using "ambient" (valid: ' + VIEW_SET.join(', ') + ')');
  if (Object.prototype.hasOwnProperty.call(d, 'autoplay') && typeof d.autoplay !== 'boolean')
    warnings.push(DP + '.autoplay: must be true or false — opening paused');
  if (Object.prototype.hasOwnProperty.call(d, 'followActive') && typeof d.followActive !== 'boolean')
    warnings.push(DP + '.followActive: must be true or false — following active steps by default');
  if (!d.nodes || typeof d.nodes !== 'object'){ errors.push(DP + '.nodes: required — map of node id to {title, sub, icon, tint}'); return; }
  if (!Array.isArray(d.rows) || d.rows.length === 0){ errors.push(DP + '.rows: required — array of rows, each an array of node ids (nested array = stack)'); return; }
  if (d.routing != null && d.routing !== 'lanes' && d.routing !== 'curves')
    warnings.push(DP + '.routing: expected "curves" or no routing — using curves');
  if (d.routing === 'lanes'){
    // #1216: lane routing is no longer offered. An existing spec still draws lanes; this is a
    // note, never a warning, so nothing that gates on warnings rejects an older lanes spec.
    notes.push(DP + '.routing: "lanes" is no longer recommended; omit routing to draw curves');
    if ((d.floats || []).some(function(f){return !f || f.noSpread!==true;}) || d.rows.some(function(row){ return !Array.isArray(row) || !row.length || row.length>5 || row.some(Array.isArray); }) ||
        (d.edges || []).some(function(e){ return e.from === e.to; }))
      warnings.push(DP + '.routing: lanes requires 1–5 unstacked cards per row, no automatically spaced floats or self-loops — using curves');
    else if ((d.edges || []).some(function(e){ return e.bend && !validEdgePort(e.fromPort) && !validEdgePort(e.toPort); }))
      warnings.push(DP + '.routing: lanes computes its own routes; authored edge bends are ignored');
  }

  var placed = {};
  d.rows.forEach(function(slots, r){
    if (!Array.isArray(slots)){ errors.push(DP + '.rows[' + r + ']: must be an array of slots'); return; }
    slots.forEach(function(s){
      (Array.isArray(s) ? s : [s]).forEach(function(id){
        if (!d.nodes[id]) errors.push(DP + '.rows[' + r + ']: unknown node id "' + id + '" — define it in nodes or remove it');
        else placed[id] = true;
      });
    });
  });
  (d.floats || []).forEach(function(f, fi){
    if (!f || !d.nodes[f.id]) errors.push(DP + '.floats[' + fi + ']: unknown node id "' + (f && f.id) + '"');
    else placed[f.id] = true;
    if (f && f.side && f.side !== 'above' && f.side !== 'below')
      warnings.push(DP + '.floats[' + fi + '].side: unknown side "' + f.side + '" — using "above" (valid: above, below)');
    if(f && (Object.prototype.hasOwnProperty.call(f,'x') || Object.prototype.hasOwnProperty.call(f,'y')) && !positionedFloat(f))
      errors.push(DP+'.floats['+fi+']: free placement requires both x and y as finite coordinates between -100000 and 100000');
    if(f && Object.prototype.hasOwnProperty.call(f,'noSpread') && f.noSpread!==true)
      warnings.push(DP+'.floats['+fi+'].noSpread: expected true — using ordinary automatic float spacing');
  });
  var groups = (d.groups && typeof d.groups === 'object') ? d.groups : {};
  sanitizedGroupParents(groups, function(key, reason){
    warnings.push(DP + '.groups.' + key + '.parent: ' + reason);
  });
  Object.keys(groups).forEach(function(key){
    var meta = groups[key];
    if (!meta || !Object.prototype.hasOwnProperty.call(meta, 'icon')) return;
    if (typeof meta.icon !== 'string')
      warnings.push(DP + '.groups.' + key + '.icon: must be a string — icon ignored');
    else if (ICON_SET.indexOf(meta.icon) < 0)
      warnings.push(DP + '.groups.' + key + '.icon: unknown icon "' + meta.icon + '" — using "gear" (valid: ' + ICON_SET.join(' ') + ')');
  });
  Object.keys(d.nodes).forEach(function(id){
    if (!placed[id]) warnings.push(DP + '.nodes.' + id + ': defined but not placed in rows or floats — it will not be drawn');
    var n = d.nodes[id] || {};
    reviewMetadataErrors(n, DP+'.nodes.'+id, errors);
    validateTextBox(n, DP+'.nodes.'+id, errors);
    deltaWarnings(n, DP + '.nodes.' + id, warnings);
    trackingWarnings(n, DP + '.nodes.' + id, warnings);
    carrierTraceMatchWarning(n, d, 'node', id, DP + '.nodes.' + id, warnings);
    validateHandoff(n.handoff,n,DP+'.nodes.'+id+'.handoff',errors);
    if (Object.prototype.hasOwnProperty.call(n, 'delta') && typeof n.delta !== 'boolean')
      warnings.push(DP + '.nodes.' + id + '.delta: must be true or false — ignored');
    if (Object.prototype.hasOwnProperty.call(n, 'locked') && typeof n.locked !== 'boolean')
      warnings.push(DP + '.nodes.' + id + '.locked: must be true or false — treating this node as unlocked');
    if (n.icon && ICON_SET.indexOf(n.icon) < 0) warnings.push(DP + '.nodes.' + id + '.icon: unknown icon "' + n.icon + '" — using "gear" (valid: ' + ICON_SET.join(' ') + ')');
    if (n.tint && TINT_SET.indexOf(n.tint) < 0) warnings.push(DP + '.nodes.' + id + '.tint: unknown tint "' + n.tint + '" — using "cmd" (valid: ' + TINT_SET.join(' ') + ')');
    if (n.style != null && NODE_STYLE_SET.indexOf(n.style) < 0)
      warnings.push(DP + '.nodes.' + id + '.style: unknown style "' + (typeof n.style === 'string' ? n.style : JSON.stringify(n.style)) + '" — ignored (valid: ' + NODE_STYLE_SET.join(' ') + ')');
    if (n.image != null && !embeddedImageKind(n.image))
      errors.push(DP + '.nodes.' + id + '.image: use a real embedded PNG, JPEG or WebP data URL up to 512 KiB; remote URLs, SVG, GIF and mislabeled files are not supported');
    if (n.image != null && (typeof n.alt !== 'string' || !n.alt.trim()))
      errors.push(DP + '.nodes.' + id + '.alt: describe the image for readers who cannot see it');
    else if (n.alt != null && typeof n.alt !== 'string') warnings.push(DP + '.nodes.' + id + '.alt: expected text');
    if (n.link && typeof n.link !== 'string') warnings.push(DP + '.nodes.' + id + '.link: must be a URL string — link ignored');
    if (n.group && !groups[n.group]) warnings.push(DP + '.nodes.' + id + '.group: group "' + n.group + '" not declared in diagram.groups — drawing an untitled boundary');
  });
  var edgeKeys = {};
  /* #1502: a pair with at least one connection id follows the parallel-connection rules
     (errors); a pair without ids keeps the duplicate-edge warning exactly as before. */
  var taggedPairs = Object.create(null);
  (d.edges || []).forEach(function(e){ if (edgeHasId(e)) (taggedPairs[e.from + '->' + e.to] || (taggedPairs[e.from + '->' + e.to] = [])).push(e.id); });
  (d.edges || []).forEach(function(e, ei){
    var EP = DP + '.edges[' + ei + ']';
    reviewMetadataErrors(e, EP, errors);
    if(e && e.contract!=null && !validJsonContract(e.contract))warnings.push(EP+'.contract: expected {json: JSON value, title?: string} — skipped');
    deltaWarnings(e, EP, warnings);
    trackingWarnings(e, EP, warnings);
    if(e)carrierTraceMatchWarning(e, d, 'edge', edgeKey(e), EP, warnings);
    if(e && e.curveControls!=null && !validCurveControls(e.curveControls))
      errors.push(EP+'.curveControls: expected 3n-1 endpoint-relative cubic controls (2..95), with t: 0..1 and finite dx/dy between -100000 and 100000');
    if(e && e.curveControls!=null && e.curvePoints!=null)
      errors.push(EP+': use either curveControls or curvePoints, not both');
    if(e && e.curvePoints!=null && !validCurvePoints(e.curvePoints))
      errors.push(EP+'.curvePoints: expected up to 32 {t: 0..1, dx, dy} points with finite offsets between -100000 and 100000');
    ['fromPort','toPort'].forEach(function(key){
      if(e && e[key]!=null && !validEdgePort(e[key]))errors.push(EP+'.'+key+': expected {side: top|right|bottom|left, offset?: 0..1}');
    });
    if (e && Object.prototype.hasOwnProperty.call(e, 'delta') && typeof e.delta !== 'boolean')
      warnings.push(EP + '.delta: must be true or false — ignored');
    if (!e || !placed[e.from]) errors.push(EP + '.from: "' + (e && e.from) + '" is not a placed node');
    if (!e || !placed[e.to]) errors.push(EP + '.to: "' + (e && e.to) + '" is not a placed node');
    if (e && e.kind && !protos[e.kind]) warnings.push(EP + '.kind: unknown kind "' + e.kind + '" — using "int"; declare it in page.protocols to style it');
    revealFieldWarnings(e, EP, sectionStepCount, warnings);
    if (e && e.id != null && (typeof e.id !== 'string' || !EDGE_ID_PATTERN.test(e.id)))
      errors.push(EP + '.id: expected letters, digits, "_" or "-" (a later connection between the same two nodes is referenced as from->to#id)');
    if (e){
      var ek = edgeKey(e), pair = e.from + '->' + e.to;
      if (edgeKeys[ek] && taggedPairs[pair])
        errors.push(edgeHasId(e) ? EP + '.id: duplicate id "' + e.id + '" on ' + pair + ' — each connection between the same two nodes needs its own id' :
          EP + ': a second "' + pair + '" connection without an id — when connections between the same two nodes carry ids, only one may go without; give this one an id');
      else if (edgeKeys[ek])
        warnings.push(EP + ': duplicate edge "' + ek + '" — the engine keys edges by from->to, so the second declaration overrides the first\'s animation and coin anchors; merge them into one edge or make one a return (swap from/to with ret:true)');
      edgeKeys[ek] = true;
    }
  });
  /* #1502: "from->to#id" on a pair that has ids, naming none of them. */
  function unknownEdgeId(key){
    if (typeof key !== 'string' || Object.prototype.hasOwnProperty.call(edgeKeys, key)) return null;
    var pair = Object.keys(taggedPairs).filter(function(p){ return key.indexOf(p + '#') === 0; })[0];
    return pair ? '"' + key + '" names no connection — ' + pair + ' has ids ' + taggedPairs[pair].join(', ') +
      ', and a plain "' + pair + '" names its connection without an id' : null;
  }
  FlowBrand.warnings(d.brand, DP + ".brand", warnings);
  var panelIds = {};
  var panelDeclById = {};
  var panelContexts = Object.create(null);
  (d.panels || []).forEach(function(p, pi){
    var PP = DP + '.panels[' + pi + ']';
    if (!p || typeof p !== 'object'){ errors.push(PP + ': must be an object {id, type, ...}'); return; }
    if (!p.id){ errors.push(PP + '.id: required'); return; }
    if (panelIds[p.id]) errors.push(PP + '.id: duplicate panel id "' + p.id + '"');
    panelIds[p.id] = true;
    panelDeclById[p.id] = p;
    if (p.visible != null && typeof p.visible !== 'boolean')
      warnings.push(PP + '.visible: expected true or false — panel starts visible');
    FlowBrand.warnings(p.brand, PP + ".brand", warnings);
    var descriptor = PanelRegistry.get(p.type);
    if (!descriptor)
      warnings.push(PP + '.type: unknown panel type "' + p.type + '" — rendering a placeholder (valid: ' + PanelRegistry.types().join(' ') + ')');
    panelColumnWarnings(p, PP, warnings);
    if (descriptor && descriptor.validateDeclaration)
      panelContexts[p.id] = descriptor.validateDeclaration(p, PP, warnings, errors, d);
  });
  var stepIds = {};
  (d.steps || []).forEach(function(st, ti){
    deltaWarnings(st, DP + '.steps[' + ti + ']', warnings);
    if(st.verdict!==undefined && (typeof st.verdict!=='string' || !Object.prototype.hasOwnProperty.call(STEP_VERDICTS,st.verdict)))errors.push(DP+'.steps['+ti+'].verdict: use keep, replace, or open');
    if(st.ref!==undefined && typeof st.ref!=='string')errors.push(DP+'.steps['+ti+'].ref: expected text');
    if(st && st.color!=null && !stepCircleColor(st))
      warnings.push(DP+'.steps['+ti+'].color: use #RGB or #RRGGBB for the step circles — using the default');
    if (st && Object.prototype.hasOwnProperty.call(st, 'delta') && typeof st.delta !== 'boolean')
      warnings.push(DP + '.steps[' + ti + '].delta: must be true or false — ignored');
    var keys = stepKeys(st);
    var failures = stepFailures(st);
    // #1196: a connection gets a trace time only when traceMatch.nodeId is the node it ends at.
    var ends = keys.map(function(k){var e = edgeKeyEnds(k);return e && {key:k, from:e.from, to:e.to};}).filter(Boolean); // #1506: from->to#id ends at to
    if (st && ends.length) (Array.isArray(st.traceMatch) ? st.traceMatch : [st.traceMatch]).forEach(function(m, mi){
      if (!m || typeof m !== 'object' || typeof m.nodeId !== 'string' || !m.nodeId || ends.some(function(e){return e.to === m.nodeId;})) return;
      var at = DP + '.steps[' + ti + '].traceMatch' + (Array.isArray(st.traceMatch) ? '[' + mi + ']' : '') + ".nodeId: '" + m.nodeId + "' is ";
      var sent = ends.find(function(e){return e.from === m.nodeId;}), to = (sent || ends[0]).to;
      warnings.push(at + (sent ? 'the sending end of edge ' + sent.key : "not the receiving end of this step's edges (" + ends.map(function(e){return e.key;}).join(', ') + ')') + "; connection times use the receiving node '" + to + "'");
    });
    if(st && st.coinOffsets!=null){
      var OP=DP+'.steps['+ti+'].coinOffsets';
      if(!specObject(st.coinOffsets))warnings.push(OP+': expected an object mapping edge keys to {dx, dy} — using automatic positions');
      else Object.keys(st.coinOffsets).forEach(function(key){
        if(unknownEdgeId(key))errors.push(OP+'.'+key+': '+unknownEdgeId(key));
        else if(!stepCoinOffset(st,key))warnings.push(OP+'.'+key+': expected {dx, dy} with finite numbers — using the automatic position');
        else if(!Object.prototype.hasOwnProperty.call(edgeKeys,key) || keys.indexOf(key)<0)warnings.push(OP+'.'+key+': edge must be declared and used by this step — ignored');
      });
    }
    if(st && st.contracts!=null){
      var CP=DP+'.steps['+ti+'].contracts';
      if(!specObject(st.contracts))warnings.push(CP+': expected an object mapping edge keys to JSON contracts — ignored');
      else Object.keys(st.contracts).forEach(function(key){
        if(unknownEdgeId(key))errors.push(CP+'.'+key+': '+unknownEdgeId(key));
        else if(!Object.prototype.hasOwnProperty.call(edgeKeys,key) || keys.indexOf(key)<0)warnings.push(CP+'.'+key+': edge must be declared and used by this step — skipped');
        if(st.contracts[key]!==null && !validJsonContract(st.contracts[key]))warnings.push(CP+'.'+key+': expected {json: JSON value, title?: string} or null — skipped');
      });
    }
    // #1519: a step's own name for a connection it lights (edge/edges or a failure it marks).
    if(st && st.edgeLabels!=null){
      var LP=DP+'.steps['+ti+'].edgeLabels';
      if(!specObject(st.edgeLabels))warnings.push(LP+': expected an object mapping connection keys this step lights to names — ignored');
      else Object.keys(st.edgeLabels).forEach(function(key){
        if(keys.indexOf(key)<0 && !Object.prototype.hasOwnProperty.call(failures,key))warnings.push(LP+'.'+key+': this step does not light that connection — ignored');
        else if(typeof st.edgeLabels[key]!=='string' || !st.edgeLabels[key].trim())warnings.push(LP+'.'+key+': expected a non-empty name — ignored');
      });
    }
    if (st && st.failures != null){
      var FP = DP + '.steps[' + ti + '].failures';
      if (typeof st.failures !== 'object' || Array.isArray(st.failures)) errors.push(FP + ': expected an object mapping edge keys to dropped or blocked');
      else Object.keys(st.failures).forEach(function(key){
        if (unknownEdgeId(key)) errors.push(FP + ': ' + unknownEdgeId(key));
        else if (!Object.prototype.hasOwnProperty.call(edgeKeys,key)) errors.push(FP + ': unknown edge \"' + key + '\" (format from->to)');
        if (COMM_FAILURE_MODES.indexOf(st.failures[key]) < 0) errors.push(FP + '.' + key + ': expected dropped or blocked');
      });
    }
    var nds = stepNodes(st);
    var patch = stepPanelPatch(st);
    var tonePatch = stepTonePatch(st);
    var visibility = st && st.panelVisibility;
    if (visibility != null){
      var VP = DP + '.steps[' + ti + '].panelVisibility';
      if (!specObject(visibility)) warnings.push(VP + ': expected an object mapping panel IDs to true or false — ignored');
      else Object.keys(visibility).forEach(function(pid){
        if (!Object.prototype.hasOwnProperty.call(panelDeclById, pid)) warnings.push(VP + ': unknown panel id "' + pid + '" — ignored');
        else if (typeof visibility[pid] !== 'boolean') warnings.push(VP + '.' + pid + ': expected true or false — inheriting previous visibility');
      });
    }
    var hasToneField = !!(st && Object.prototype.hasOwnProperty.call(st, 'tone'));
    if (st && st.id != null){
      if (typeof st.id !== 'string')
        warnings.push(DP + '.steps[' + ti + '].id: must be a string — ignored');
      else if (stepIds[st.id])
        warnings.push(DP + '.steps[' + ti + '].id: duplicate step id "' + st.id + '" — deep links resolve to the first');
      else stepIds[st.id] = true;
    }
    if (!keys.length && !Object.keys(failures).length && !nds.length && !patch && !tonePatch && !specObject(visibility) && !(st && st.time != null))
      warnings.push(DP + '.steps[' + ti + ']: no edge/edges, nodes, panels, tone, panelVisibility, or time — give it something to show');
    keys.forEach(function(k){
      if (unknownEdgeId(k)) errors.push(DP + '.steps[' + ti + ']: ' + unknownEdgeId(k));
      else if (!edgeKeys[k]) warnings.push(DP + '.steps[' + ti + ']: "' + k + '" matches no edge (format "from->to") — skipped');
    });
    nds.forEach(function(id){
      if (!placed[id]) warnings.push(DP + '.steps[' + ti + '].nodes: "' + id + '" is not a placed node — skipped');
    });
    if (hasToneField && !tonePatch){
      warnings.push(DP + '.steps[' + ti + '].tone: must be an object mapping node ids to tone tokens — ignored (valid: ' +
        TONE_SET.join(' ') + '; null also clears)');
    } else if (tonePatch){
      Object.keys(tonePatch).forEach(function(id){
        var tone = tonePatch[id];
        if (!d.nodes[id]){
          warnings.push(DP + '.steps[' + ti + '].tone: unknown node id "' + id + '" — tone ignored');
        } else if (tone !== null && TONE_SET.indexOf(tone) < 0){
          warnings.push(DP + '.steps[' + ti + '].tone.' + id + ': unknown tone token "' +
            String(tone) + '" — ignored (valid: ' + TONE_SET.join(' ') + '; null also clears)');
        }
      });
    }
    if (patch) Object.keys(patch).forEach(function(pid){
      if (!panelIds[pid]){
        warnings.push(DP + '.steps[' + ti + '].panels: "' + pid + '" is not a declared panel id — patch ignored');
      } else if (patch[pid] == null || typeof patch[pid] !== 'object' || Array.isArray(patch[pid])){
        // a patch must be an object of widget fields — a bare array/scalar is
        // silently ignored by the engine (classic slip: log lines given as
        // panels.<id>: [...] instead of panels.<id>: {"log": [...]})
        warnings.push(DP + '.steps[' + ti + '].panels.' + pid + ': patch must be an object of widget fields — ' +
          (Array.isArray(patch[pid]) ? 'got an array (log lines go in {"log": [...]})' : 'got ' + typeof patch[pid]) +
          '; the engine ignores this patch');
      } else {
        var panel = panelDeclById[pid], descriptor = PanelRegistry.get(panel.type);
        if (descriptor && descriptor.validatePatch)
          descriptor.validatePatch(patch[pid], DP + '.steps[' + ti + '].panels.' + pid, panel, warnings, panelContexts[pid]);
      }
    });
    if (st && st.lane && !lanes[st.lane])
      warnings.push(DP + '.steps[' + ti + '].lane: lane "' + st.lane + '" not declared in page.lanes — neutral pill');
    if (st && st.link && typeof st.link !== 'string') warnings.push(DP + '.steps[' + ti + '].link: must be a URL string — link ignored');
    if (st && Array.isArray(st.packets)) st.packets.forEach(function(pk, ki){
      if (pk && unknownEdgeId(pk.edge)) errors.push(DP + '.steps[' + ti + '].packets[' + ki + ']: ' + unknownEdgeId(pk.edge));
      else if (!pk || !edgeKeys[pk.edge]) warnings.push(DP + '.steps[' + ti + '].packets[' + ki + ']: "' + (pk && pk.edge) + '" matches no edge — skipped');
    });
  });
}

/* #827: one `page.editHistory` entry per board save. Warning-only like the other
   tracking fields: malformed entries are ignored, a non-array warns once, and only
   the newest 200 entries (by `at`, ties by position) are used, newest first. The
   live-status controller and the edit-history panel read the same filtered list. */
var EDIT_HISTORY_LIMIT = 200;
/* A real ISO-8601 date-time: YYYY-MM-DDThh:mm:ss[.f…](Z|±hh:mm), any number of
   fractional-second digits. Date.parse alone would roll 2026-02-30 into March, so
   the calendar fields are checked as written. */
var EDIT_HISTORY_AT=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;
function editHistoryTimestamp(value){
  var m=typeof value==='string'?EDIT_HISTORY_AT.exec(value):null;if(!m)return false;
  var year=+m[1],month=+m[2],day=+m[3],date=new Date(Date.UTC(year,month-1,day));
  if(month<1 || month>12 || day<1 || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day)return false;
  if(+m[4]>23 || +m[5]>59 || +m[6]>59 || (m[7]!=null && (+m[7]>23 || +m[8]>59)))return false;
  return isFinite(Date.parse(value));
}
var EDIT_HISTORY_SUMMARY_MAX=200;
function editHistorySummary(value){return typeof value==='string' && !!value.trim() && value.length<=EDIT_HISTORY_SUMMARY_MAX && !/[\r\n\u2028\u2029]/.test(value);}
function editHistoryEntryProblem(entry){
  if(!specObject(entry))return 'must be an object';
  if(!editHistoryTimestamp(entry.at))return 'at: must be an ISO-8601 date-time such as 2026-10-30T16:23:15Z';
  if(Object.prototype.hasOwnProperty.call(entry,'by')){
    if(!specObject(entry.by))return 'by: must be an object';
    if(Object.prototype.hasOwnProperty.call(entry.by,'id') && typeof entry.by.id!=='string')return 'by.id: must be a string';
    if(Object.prototype.hasOwnProperty.call(entry.by,'name') && typeof entry.by.name!=='string')return 'by.name: must be a string';
  }
  /* #974: an agent's change is logged with `source: "agent"` and a one-line `summary`
     (each requires the other); its `changes` lists only ticket changes and may be empty. */
  var summarized=Object.prototype.hasOwnProperty.call(entry,'summary');
  if(Object.prototype.hasOwnProperty.call(entry,'source') && entry.source!=='agent')return 'source: must be "agent"';
  if(entry.source==='agent' && !summarized)return 'summary: an agent entry needs a one-line summary';
  if(summarized && entry.source!=='agent')return 'source: an entry with a summary must have "source": "agent"';
  if(summarized && !editHistorySummary(entry.summary))return 'summary: must be one line of 1–'+EDIT_HISTORY_SUMMARY_MAX+' characters';
  if(summarized){if(!Array.isArray(entry.changes))return 'changes: must be an array (it may be empty when the entry has a summary)';}
  else if(!Array.isArray(entry.changes) || !entry.changes.length)return 'changes: must be a non-empty array';
  for(var i=0;i<entry.changes.length;i++){
    var change=entry.changes[i],at='changes['+i+']';
    if(!specObject(change))return at+': must be an object';
    if(change.op!=='add' && change.op!=='remove' && change.op!=='clear-missing-work' && change.op!=='trace-match' && change.op!=='trace-span')return at+'.op: must be "add", "remove", "clear-missing-work", "trace-match" or "trace-span"';
    // #1290 PR 9: a span declared on a node or connection in Edit mode names its carrier and the declaration.
    if(change.op==='trace-span'){
      if(Object.prototype.hasOwnProperty.call(change,'ticket'))return at+'.ticket: a "trace-span" change has no ticket';
      if(Object.prototype.hasOwnProperty.call(change,'step'))return at+': a "trace-span" change names a node or edge, not a step';
      var sp=change.span;
      if(!specObject(sp) || ['key','serviceName','operation','role'].some(function(k){return typeof sp[k]!=='string' || !sp[k];}))return at+'.span: needs "key", "serviceName", "operation" and "role" strings';
    }
    // #1078: a span mapped to a step in Edit mode names the step and the traceMatch written there.
    if(change.op==='trace-match'){
      if(Object.prototype.hasOwnProperty.call(change,'ticket'))return at+'.ticket: a "trace-match" change has no ticket';
      if(typeof change.step!=='string' || !change.step)return at+'.step: must be a step id';
      var match=change.traceMatch;
      if(!specObject(match) || typeof match.serviceName!=='string' || !match.serviceName || typeof match.operation!=='string' || !match.operation)return at+'.traceMatch: needs "serviceName" and "operation" strings';
      if(Object.prototype.hasOwnProperty.call(change,'node') || Object.prototype.hasOwnProperty.call(change,'edge'))return at+': a "trace-match" change names a step, not a node or edge';
      if(Object.prototype.hasOwnProperty.call(change,'path') && !Array.isArray(change.path))return at+'.path: must be an array';
      if(Object.prototype.hasOwnProperty.call(change,'label') && typeof change.label!=='string')return at+'.label: must be a string';
      if(Object.prototype.hasOwnProperty.call(match,'nodeId') && (typeof match.nodeId!=='string' || !match.nodeId))return at+'.traceMatch.nodeId: must be a node id';
      // #1180: a mapping that replaced a traceMatch names it.
      var was=change.replaces;
      if(Object.prototype.hasOwnProperty.call(change,'replaces') && (!specObject(was) || typeof was.serviceName!=='string' || !was.serviceName || typeof was.operation!=='string' || !was.operation))return at+'.replaces: needs "serviceName" and "operation" strings';
      if(specObject(was) && Object.prototype.hasOwnProperty.call(was,'nodeId') && (typeof was.nodeId!=='string' || !was.nodeId))return at+'.replaces.nodeId: must be a node id';
      // #1290: the traceScope a mapping replaced (board Edit removes it).
      if(Object.prototype.hasOwnProperty.call(change,'replacesScope') && !specObject(change.replacesScope))return at+'.replacesScope: must be the traceScope object the mapping replaced';
      continue;
    }
    if(Object.prototype.hasOwnProperty.call(change,'coveredMissingWork') || Object.prototype.hasOwnProperty.call(change,'clearedMissingWork') || Object.prototype.hasOwnProperty.call(change,'restoredMissingWork')){
      var work=change.coveredMissingWork || change.clearedMissingWork || change.restoredMissingWork;
      if(change.coveredMissingWork && change.op!=='add' || change.clearedMissingWork && change.op!=='clear-missing-work' || change.restoredMissingWork && change.op!=='remove')return at+': a missing-work replacement belongs to an add, clear, or reversing remove change';
      if(!specObject(work) || !(work.id===null || typeof work.id==='string' && trackingWorkIdPattern.test(work.id)) || typeof work.title!=='string' || !work.title.trim())return at+': missing work needs an id (null for unnamed) and title';
      if(!Array.isArray(change.filterReplacements) || change.filterReplacements.some(function(replacement){return !specObject(replacement) || !Array.isArray(replacement.chain) || replacement.chain[replacement.chain.length-2]!=='steps' || !Array.isArray(replacement.before) || replacement.after!==null && !Array.isArray(replacement.after);}))return at+'.filterReplacements: expected step filter replacements';
    }
    // #855: clearing a Missing work marker names only its carrier.
    if(change.op==='clear-missing-work' || change.op==='trace-span'){if(change.op==='clear-missing-work' && Object.prototype.hasOwnProperty.call(change,'ticket'))return at+'.ticket: a "clear-missing-work" change has no ticket';}
    else if(typeof change.ticket!=='string' || !trackingKeyPattern.test(change.ticket))return at+'.ticket: must be a Jira key';
    var node=Object.prototype.hasOwnProperty.call(change,'node'),edge=Object.prototype.hasOwnProperty.call(change,'edge');
    var nodeOk=typeof change.node==='string' && change.node.length>0;
    // #1505: a later connection on the same pair is [from, to, id].
    var edgeOk=Array.isArray(change.edge) && (change.edge.length===2 || change.edge.length===3 && EDGE_ID_PATTERN.test(change.edge[2])) && change.edge.every(function(id){return typeof id==='string' && id.length>0;});
    if(node===edge || (node && !nodeOk) || (edge && !edgeOk))return at+': needs a "node" id or an "edge" [from, to]';
    if(Object.prototype.hasOwnProperty.call(change,'path') && !Array.isArray(change.path))return at+'.path: must be an array';
    if(Object.prototype.hasOwnProperty.call(change,'label') && typeof change.label!=='string')return at+'.label: must be a string';
  }
  return null;
}
function editHistoryEntries(page, warn){
  warn=typeof warn==='function'?warn:function(){};
  if(!specObject(page) || !Object.prototype.hasOwnProperty.call(page,'editHistory'))return [];
  var value=page.editHistory;
  if(!Array.isArray(value)){warn('editHistory: must be an array of edit entries — ignored');return [];}
  var kept=[];
  value.forEach(function(entry,index){
    var problem=editHistoryEntryProblem(entry);
    if(problem){warn('editHistory['+index+']: '+problem+' — entry ignored');return;}
    kept.push({entry:entry,index:index,at:Date.parse(entry.at)});
  });
  kept.sort(function(a,b){return b.at-a.at || b.index-a.index;});
  if(kept.length>EDIT_HISTORY_LIMIT){warn('editHistory: '+kept.length+' entries — only the newest '+EDIT_HISTORY_LIMIT+' are used');kept=kept.slice(0,EDIT_HISTORY_LIMIT);}
  return kept.map(function(item){return item.entry;});
}

/* #1290 (D19): on a diagram with an approved reference trace, each declaration the board owns on a
   carrier its reference flow lights is checked against that trace. Local carriers are checked here;
   spans the board's own import overlay adds or overrides are checked when it resolves (at the overlay
   path, src/canon-topology.js). Spans a provider declares are left to the provider's own check. */
function referenceTraceDeclarationWarnings(d,DP,warnings){
  if(typeof FlowCanon==='undefined' || !FlowCanon.referenceSpans)return;
  var spans=FlowCanon.referenceSpans(d);if(!spans)return;
  var lit=FlowCanon.referenceLit(d),imports=specObject(d.topologyProvenance) && Array.isArray(d.topologyProvenance.imports)?d.topologyProvenance.imports:[];
  function imported(kind,id){return imports.some(function(imp){return specObject(imp) && Array.isArray(imp[kind]) && imp[kind].indexOf(id)>=0;});}
  function check(value,at){
    var declared=specObject(value) && specObject(value.trace) && specObject(value.trace.spans)?value.trace.spans:{};
    Object.keys(declared).forEach(function(key){var miss=FlowCanon.traceReferenceMiss(declared[key],spans);if(miss)warnings.push(at+'.trace.spans.'+key+': '+miss);});
  }
  if(specObject(d.nodes))lit.nodes.forEach(function(id){if(specObject(d.nodes[id]) && !imported('nodes',id))check(d.nodes[id],DP+'.nodes.'+id);});
  (Array.isArray(d.edges)?d.edges:[]).forEach(function(e,i){if(specObject(e) && lit.edges.indexOf(edgeKey(e))>=0 && !imported('edges',edgeKey(e)))check(e,DP+'.edges['+i+']');});
}
/* #1290: steps inherit the trace spans declared on the carriers they light. Warn, in plain words,
   when a traceScope skip names a span the carrier does not declare or a carrier the step does
   not light (both ignored, so a provider change never fails the board), and when a step
   inherits nothing because every declared carrier it lights is shared with another step on a
   path and it has no traceScope. */
function traceScopeWarnings(d,DP,warnings){
  var steps=Array.isArray(d.steps)?d.steps:[];
  function declared(kind,id){
    var value=kind==='node'?(specObject(d.nodes) && d.nodes[id]):(Array.isArray(d.edges)?d.edges:[]).find(function(e){return specObject(e) && edgeKey(e)===id;});
    var spans=specObject(value) && specObject(value.trace) && specObject(value.trace.spans)?value.trace.spans:null;
    return spans && Object.keys(spans).filter(function(k){return specObject(spans[k]);}).map(function(k){return {key:k,role:spans[k].role};});
  }
  function lit(st){
    var keys=[],failures=specObject(st.failures)?st.failures:{};
    if(typeof st.edge==='string')keys.push(st.edge);
    if(Array.isArray(st.edges))st.edges.forEach(function(k){if(typeof k==='string' && keys.indexOf(k)<0)keys.push(k);});
    return keys.filter(function(k){return failures[k]!=='dropped' && failures[k]!=='blocked';}).map(function(k){return {kind:'edge',id:k};})
      .concat((Array.isArray(st.nodes)?st.nodes:[]).filter(function(n){return typeof n==='string';}).map(function(n){return {kind:'node',id:n};}));
  }
  var paths=typeof diagramPathList==='function'?diagramPathList(d):[{indices:steps.map(function(s,i){return i;})}],warned=Object.create(null);
  steps.forEach(function(st,i){
    if(!specObject(st) || st.traceMatch!=null)return;
    var at=DP+'.steps['+i+']',carriers=lit(st).filter(function(c){return declared(c.kind,c.id);});
    if(specObject(st.traceScope) && specObject(st.traceScope.skip))Object.keys(st.traceScope.skip).forEach(function(id){
      var list=Array.isArray(st.traceScope.skip[id])?st.traceScope.skip[id]:[],where=at+'.traceScope.skip.'+id;
      var hit=lit(st).find(function(c){return c.id===id;});
      if(!hit){warnings.push(where+': step '+(st.id || i)+' does not light '+id+'; that skip is ignored');return;}
      var spans=declared(hit.kind,id) || [];
      list.forEach(function(entry){
        if(typeof entry!=='string')return;
        if(entry.indexOf('role:')===0){var role=entry.slice(5);if(!spans.some(function(x){return x.role===role;}))warnings.push(where+': '+id+' declares no trace span with role '+role+'; that skip is ignored');
          // #1290: a step on a connection only ever takes its send spans, so skipping anything else does nothing.
          else if(hit.kind==='edge' && role!=='send')warnings.push(where+': a step on a connection takes only its send spans, so skipping role:'+role+' does nothing');}
        else if(!spans.some(function(x){return x.key===entry;}))warnings.push(where+': '+id+' declares no trace span named '+entry+'; that skip is ignored');
        else if(hit.kind==='edge' && !spans.some(function(x){return x.key===entry && x.role==='send';}))warnings.push(where+': a step on a connection takes only its send spans, so skipping '+entry+' does nothing');
      });
    });
    // #1290: a parent step on no path with this step is never found, so the step always reads missing.
    if(specObject(st.traceScope) && typeof st.traceScope.parentStepId==='string' && st.traceScope.parentStepId!==st.id){
      var pj=steps.findIndex(function(x){return specObject(x) && x.id===st.traceScope.parentStepId;});
      if(pj>=0 && !paths.some(function(path){return path.indices.indexOf(i)>=0 && path.indices.indexOf(pj)>=0;}))
        warnings.push(at+'.traceScope.parentStepId: parent step '+st.traceScope.parentStepId+' is on no path with step '+(st.id || i)+', so this step always reads missing');
    }
    // #1290: a budget on a step that lights nothing with declared spans is never checked.
    if(specObject(st.traceScope) && !carriers.length && (st.traceScope.maxDurationMs!=null || st.traceScope.maxQueueDepth!=null))
      warnings.push(at+'.traceScope: step '+(st.id || i)+' lights no node or connection that declares trace spans, so its budget is never checked');
    if(st.traceScope!=null || !carriers.length || warned[i])return;
    // The first path that holds this step where every declared carrier it lights is shared; the
    // warning names that path when the diagram has authored paths.
    var named=Array.isArray(d.paths) && d.paths.length;
    paths.some(function(path){
      if(path.indices.indexOf(i)<0)return false;
      var shared=null,others=null;
      var free=carriers.filter(function(c){
        var with_=path.indices.filter(function(j){return j!==i && specObject(steps[j]) && lit(steps[j]).some(function(o){return o.kind===c.kind && o.id===c.id;});});
        if(with_.length && !shared){shared=c;others=with_.map(function(j){return steps[j].id || String(j);});}
        return !with_.length;
      });
      if(free.length || !shared)return false;
      warned[i]=true;
      warnings.push(at+': '+(named?'on path '+path.label+', ':'')+'step '+(st.id || i)+' inherits no trace spans because '+shared.id+' is also lit by '+(others.length>1?'steps ':'step ')+others.join(', ')+'; add a traceScope to this step to choose its spans (skip the ones another step owns, or both steps claim them)');
      return true;
    });
  });
}
function validate(page){
  var errors = [], warnings = [], notes = [];
  if (!specObject(page)){ errors.push('top level: expected {page:{blocks:[...]}} (or sections), or a bare diagram with nodes+rows'); return {errors:errors, warnings:warnings}; }
  errors = specStructureErrors(page);
  if (errors.length) return {errors:errors, warnings:warnings};
  // #1486: contentsOpen:false opens the reader with its Contents sidebar closed (omitted: open when there are several pages).
  if (Object.prototype.hasOwnProperty.call(page, 'contentsOpen') && typeof page.contentsOpen !== 'boolean')
    warnings.push('contentsOpen: must be true or false — ignored');
  if (Object.prototype.hasOwnProperty.call(page, 'tracking')){
    if (!specObject(page.tracking)) warnings.push('tracking: must be an object — ignored');
    else if (specObject(page.tracking.jira) && Object.prototype.hasOwnProperty.call(page.tracking.jira, 'site') && !deltaLinkUrl(page.tracking.jira.site))
      warnings.push('tracking.jira.site: must be an absolute http(s) URL — ignored');
    if(specObject(page.tracking) && Object.prototype.hasOwnProperty.call(page.tracking,'staleDays') &&
       (typeof page.tracking.staleDays!=='number' || !isFinite(page.tracking.staleDays) || page.tracking.staleDays<=0))
      warnings.push('tracking.staleDays: must be a positive number — using 7 days');
    if(specObject(page.tracking) && Object.prototype.hasOwnProperty.call(page.tracking,'endToEndMetrics') && typeof page.tracking.endToEndMetrics!=='boolean')
      warnings.push('tracking.endToEndMetrics: must be true or false — ignored');
  }
  trackingGithubScope(page,function(field,index){warnings.push('tracking.github'+field+(index===null?'':'['+index+']')+': '+(!field?'must be an object':field==='.repos'?'use an array of owner/repo names':'use an organization name')+' — ignored');});
  trackingEpics(page,function(index){warnings.push('tracking.jira.epic'+(index===null?'':'['+index+']')+': use an Epic or Initiative Jira key or an array of Jira keys — ignored');});
  trackingExclusions(page,function(index){warnings.push('tracking.jira.exclude'+(index===null?'':'['+index+']')+': use an array of Jira story keys — ignored');});
  trackingDependencies(page,function(index){
    if(index===null){warnings.push('tracking.dependencies: must be an array of {"ticket", "on", "reason"?} pairs — ignored');return;}
    var entry=page.tracking.dependencies[index],self=entry && typeof entry==='object' && entry.ticket===entry.on && typeof entry.ticket==='string';
    warnings.push('tracking.dependencies['+index+']: '+(self?'a ticket cannot depend on itself':'use {"ticket": "UX-89", "on": "HW-124", "reason"?: "text"} with Jira keys')+' — entry ignored');
  });
  trackingDependencyLinks(page,function(index){warnings.push('tracking.jira.dependencyLinks'+(index===null?': must be an array of Jira link descriptions such as "is blocked by" — using the defaults':'['+index+']: use a non-empty link description — entry ignored'));});
  // Telemetry bindings (#937): page config, then every carrier and consumer overlay
  // with the page's templates. Warnings only; invalid entries are ignored.
  var telemetry=trackingTelemetry(page,function(path,message){warnings.push('tracking.telemetry'+path+': '+message);}),hasTelemetry=false,narrowWarnings=[];
  sectionRecords(page).forEach(function(record){
    var d=record.section && record.section.diagram,DP=record.path+'.diagram';
    if(!specObject(d))return;
    function bound(carrier,at){
      if(!specObject(carrier) || !Object.prototype.hasOwnProperty.call(carrier,'telemetry'))return;
      hasTelemetry=true;
      var bindingOut=carrierTelemetry(carrier,telemetry.templates,function(path,message){warnings.push(at+'.telemetry'+path+': '+message);});
      // #1348: a signal that cannot be narrowed is not shown. Faults in a fragment as written warned
      // above on any page; the rest (an unmet needsNarrow, an OR query, a dimension conflict) matter
      // only where signals are shown, on pages with a live-status panel, so a canon page still builds.
      if(bindingOut)Object.keys(bindingOut.signals).forEach(function(name){
        var sig=bindingOut.signals[name];
        if(sig.narrowFailure && !sig.narrowWritten)narrowWarnings.push(at+'.telemetry.signals.'+name+': '+sig.error);
      });      // #1357: a ${name} no scope sets, per environment profile, is a signal not shown there.
      if(bindingOut)telemetryUnsetVariableWarnings(carrier,at,bindingOut);
    }
    function telemetryUnsetVariableWarnings(carrier,at,bindingOut){
      var expanded=telemetryExpand(carrier.telemetry,telemetry.templates,null);if(!specObject(expanded) || !specObject(expanded.signals))return;
      var scoped=telemetryScopedVariables(expanded.variables,null,''),profiles=specObject(telemetry.environments)?Object.keys(telemetry.environments):[];
      var ids=profiles.length?profiles:[null],configs=ids.map(function(id){return telemetryEnvironmentConfig(page,id);});
      var imported=/::/.test(at),kind=/\.edges\[/.test(at)?'connection':'node',namespace=imported?(at.split('.nodes.')[1] || '').split('::')[0]:'';
      if(kind==='connection' && imported){var e=(Array.isArray(d.edges)?d.edges:[])[Number((/\.edges\[(\d+)\]/.exec(at) || [])[1])];namespace=e && typeof e.from==='string'?e.from.split('::')[0]:'';}
      Object.keys(bindingOut.signals).forEach(function(name){
        var raw=expanded.signals[name];if(!specObject(raw))return;
        var shown={};Object.keys(raw).forEach(function(k){if(['label','links','window'].indexOf(k)<0)shown[k]=raw[k];});
        var names=[],re=/\$\{([A-Za-z][A-Za-z0-9_]*)\}/g,hit,text=JSON.stringify(shown);
        while((hit=re.exec(text)))if(['env','account'].indexOf(hit[1])<0 && names.indexOf(hit[1])<0 && !Object.prototype.hasOwnProperty.call(scoped,hit[1]))names.push(hit[1]);
        names.forEach(function(v){
          var missing=ids.filter(function(id,i){var vars=configs[i].variables || {};return !Object.prototype.hasOwnProperty.call(vars,v);});
          if(!missing.length)return;
          var where=profiles.length?' in environments '+missing.join(', '):'',there=profiles.length?' there':'';
          narrowWarnings.push(at+'.telemetry.signals.'+name+': ${'+v+'} is not set '+(imported?'for import '+namespace+', this '+kind+', or':'on this '+kind+' or in')+' the board\'s variables'+where+', so the signal is not shown'+there+'. Set it '+(imported?'in the variables of import '+namespace+', on the '+kind+', or':'on the '+kind+' or')+' in tracking.telemetry.variables.');
        });
      });
    }
    if(specObject(d.nodes))Object.keys(d.nodes).forEach(function(id){bound(d.nodes[id],DP+'.nodes.'+id);});
    (Array.isArray(d.edges)?d.edges:[]).forEach(function(e,i){bound(e,DP+'.edges['+i+']');});
    // Provider bindings the resolver dropped because the provider's own templates
    // could not expand them; the carrier is unbound and the provider path is named.
    if(typeof FlowTopology!=='undefined' && FlowTopology.telemetryDrops)FlowTopology.telemetryDrops(d).forEach(function(drop){
      var at=DP+'.nodes.'+drop.id;
      // #1507: drop.id is the connection's key, so a tagged imported connection is named by its #id.
      if(drop.kind==='edges')(Array.isArray(d.edges)?d.edges:[]).some(function(e,i){if(e && edgeKey(e)===drop.id){at=DP+'.edges['+i+']';return true;}return false;});
      warnings.push(at+'.telemetry: provider "'+drop.spec+'" '+drop.path+': '+drop.message);
    });
    // #1290: provider spans dropped for this board warn at the carrier; overlay findings sit at the overlay.
    // #1345: a consumer signal patch that leaves out part of the provider's query warns; a full restatement or a source switch is a note.
    if(typeof FlowTopology!=='undefined' && FlowTopology.telemetryFindings){var metricFindings=FlowTopology.telemetryFindings(d,DP);warnings.push.apply(warnings,metricFindings.warnings);notes.push.apply(notes,metricFindings.notes);}
    if(typeof FlowTopology!=='undefined' && FlowTopology.traceFindings){var spanFindings=FlowTopology.traceFindings(d,DP);errors.push.apply(errors,spanFindings.errors);warnings.push.apply(warnings,spanFindings.warnings);}
    traceScopeWarnings(d,DP,warnings);
    referenceTraceDeclarationWarnings(d,DP,warnings);
    // A resolved snapshot already carries overlay bindings on its imported carriers.
    if(!d.topologyProvenance)(Array.isArray(d.topologyImports)?d.topologyImports:[]).forEach(function(imp,i){
      if(!specObject(imp))return;
      if(Object.prototype.hasOwnProperty.call(imp,'variables'))telemetryScopedVariables(imp.variables,function(path,message){warnings.push(path+': '+message);},DP+'.topologyImports['+i+'].variables');
      ['nodeTracking','edgeTracking'].forEach(function(field){
        if(specObject(imp[field]))Object.keys(imp[field]).forEach(function(key){
          var entry=imp[field][key],at=DP+'.topologyImports['+i+'].'+field+'.'+key;
          // #1266: a merge overlay is a patch; its merged binding is validated on the resolved carrier.
          if(specObject(entry) && telemetryMergeOverlay(entry.telemetry)){hasTelemetry=true;telemetryMergeOverlayWarnings(entry.telemetry,function(path,message){warnings.push(at+'.telemetry'+path+': '+message);});}
          else bound(entry,at);
        });
      });
    });
  });
  editHistoryEntries(page,function(message){warnings.push(message);});
  // #1345 (Chuck 2026-11-11): telemetry never asks for a live-status panel; tickets and ticket
  // tracking do. A tracking block that holds only telemetry settings (a canon page's datasources)
  // does not count; it still counts toward "the panel will be empty".
  var statusPanels=[],hasTracking=Object.prototype.hasOwnProperty.call(page,'tracking'),hasTickets=false;
  var ticketTracking=hasTracking && !(specObject(page.tracking) && Object.keys(page.tracking).length && Object.keys(page.tracking).every(function(k){return k==='telemetry';}));
  sectionRecords(page).forEach(function(record){var d=record.section.diagram || {};
    Object.keys(d.nodes || {}).map(function(id){return d.nodes[id];}).concat(d.edges || []).forEach(function(carrier){if(trackingRefs(carrier).tickets.length)hasTickets=true;});
    (Array.isArray(d.topologyImports)?d.topologyImports:[]).forEach(function(imp){
      if(!specObject(imp))return;
      ['nodeTracking','edgeTracking'].forEach(function(field){
        if(specObject(imp[field]))Object.keys(imp[field]).forEach(function(id){if(trackingRefs(imp[field][id]).tickets.length)hasTickets=true;});
      });
    });
    (d.panels || []).forEach(function(panel,index){if(panel && panel.type==='live-status')statusPanels.push(record.reference+'.diagram.panels['+index+']');});
  });
  tabPanelRepeatWarnings(page,warnings);
  if(statusPanels.length)warnings.push.apply(warnings,narrowWarnings);
  if((ticketTracking || hasTickets) && !statusPanels.length)warnings.push('page.tracking: no live-status panel declared — add {"type": "live-status"} to a section\'s panels so viewers see the rollup');
  if(!hasTracking && !hasTickets && !hasTelemetry)statusPanels.forEach(function(path){warnings.push(path+': this page has no ticket references — the panel will be empty');});
  if (typeof FlowviewCompatibility !== 'undefined') warnings = warnings.concat(FlowviewCompatibility.metadataWarnings(page));
  if (typeof FlowCanon !== 'undefined') errors = errors.concat(FlowCanon.validate(page));
  if (typeof FlowCanon !== 'undefined' && FlowCanon.traceWarnings) warnings = warnings.concat(FlowCanon.traceWarnings(page));
  if (typeof FlowCanon !== 'undefined' && FlowCanon.traceNotes) notes.push.apply(notes, FlowCanon.traceNotes(page));
  validateDocumentLinks(page.documentLinks,page.canon && page.canon.id,'page.documentLinks',errors);
  validateDocumentDescription(page.description,'page.description',errors);
  validateDocumentTags(page.tags,'page.tags',errors);
  var blocks = blocksOf(page);
  if (!blocks.length){
    errors.push('page.blocks: required — provide at least one section or tabs block');
    return {errors:errors, warnings:warnings};
  }
  if (page.skin && SKIN_NAMES.indexOf(page.skin) < 0)
    warnings.push('page.skin: unknown skin "' + page.skin + '" — using "' + DEFAULT_SKIN + '" (valid: ' + SKIN_NAMES.join(', ') + ')');
  FlowBrand.warnings(page.brand, 'page.brand', warnings);
  if (Object.prototype.hasOwnProperty.call(page, 'generatedFrom')){
    var gf = page.generatedFrom;
    if (!gf || typeof gf !== 'object' || Array.isArray(gf)){
      warnings.push('page.generatedFrom: must be an object {url, label?, version?, at?} — provenance line skipped');
    } else {
      ['url', 'label', 'version', 'at'].forEach(function(k){
        if (Object.prototype.hasOwnProperty.call(gf, k) && typeof gf[k] !== 'string')
          warnings.push('page.generatedFrom.' + k + ': must be a string — ' +
            (k === 'url' ? 'provenance line skipped' : 'value ignored'));
      });
      if (!Object.prototype.hasOwnProperty.call(gf, 'url')){
        warnings.push('page.generatedFrom.url: required — provenance line skipped');
      } else if (typeof gf.url === 'string' && !/^https?:\/\//i.test(gf.url)){
        warnings.push('page.generatedFrom.url: only http(s) URLs become links — label rendered as text');
      }
    }
  }
  if (page.contract != null){
    var major = String(page.contract).split('.')[0];
    if (major !== CONTRACT_VERSION)
      warnings.push('page.contract: spec declares contract "' + page.contract +
        '" — this engine implements contract ' + CONTRACT_VERSION +
        '; rendering proceeds but re-check the spec against the current authoring contract');
  }
  validateDetails(page, errors, warnings);
  validateStepTicketFilters(page, errors, warnings);
  validateTabViews(page, errors);
  validateLocalHandoffs(page, errors);
  var protos = resolveProtocols(page);
  var lanes = resolveLanes(page);
  blocks.forEach(function(b){
    if (b.type === 'section'){
      validateSection(b.sec, b.path, protos, lanes, errors, warnings, notes);
    } else {
      if (!b.tabs.length) warnings.push(b.path + '.tabs: empty tabs block');
      b.tabs.forEach(function(t){
        if (!t.sections.length) warnings.push(t.path + '.sections: tab has no sections');
        t.sections.forEach(function(sec, k){
          validateSection(sec, t.path + '.sections[' + k + ']', protos, lanes, errors, warnings, notes);
        });
      });
    }
  });
  var result = {errors:errors, warnings:warnings};
  // Notes are informational (#1216): present only when there is one, and never counted as warnings.
  if (notes.length) result.notes = notes;
  return result;
}

/* ---------------- lint (advisory warnings, never errors) ----------------
   Layout-aware heuristics for spec authors who cannot see the render — an
   authoring agent gets these from tools/validate.js before any browser is
   involved. Uses layout() from core/geometry.js (same logical bundle).
   Defensive: a diagram that fails basic validation is skipped, never thrown
   on. */
var LINT_CHAR_PX = 6.35;      /* mono label width estimate, px per char */
var LINT_CORRIDOR_MAX = 4;    /* cross-row edges per row gap before warning */

function lintDiagram(d, DP, usedKinds, warnings){
  if (!d || !d.nodes || typeof d.nodes !== 'object' ||
      !Array.isArray(d.rows) || !d.rows.length) return;
  (d.edges || []).forEach(function(e){
    if (e && e.kind) usedKinds[e.kind] = true;
  });
  var L;
  try { L = layout(d); } catch (ex){ return; }

  var corridor = {};
  (d.edges || []).forEach(function(e, ei){
    if (!e) return;
    var a = L.pos[e.from], b = L.pos[e.to];
    if (!a || !b) return;
    if (a.row >= 0 && b.row >= 0 && a.row !== b.row){
      var g = Math.min(a.row, b.row);
      corridor[g] = (corridor[g] || 0) + 1;
    }
    if (e.label){
      var chord = Math.sqrt(Math.pow(b.cx - a.cx, 2) + Math.pow(b.cy - a.cy, 2));
      var usable;
      if (a.row === b.row && a.row >= 0) usable = Math.max(30, chord - (a.w + b.w) / 2);
      else usable = chord * 1.25;
      var labelPx = String(e.label).length * LINT_CHAR_PX;
      if (labelPx > usable){
        var shown = String(e.label).length > 28 ? String(e.label).slice(0, 25) + '…' : String(e.label);
        warnings.push(DP + '.edges[' + ei + '].label: "' + shown + '" (~' + Math.round(labelPx) +
          'px) is longer than its edge can carry (~' + Math.round(usable) +
          'px) — shorten it, or the auto-layout will push it far off the line');
      }
    }
  });
  Object.keys(corridor).forEach(function(g){
    if (corridor[g] > LINT_CORRIDOR_MAX)
      warnings.push(DP + ': ' + corridor[g] + ' edges cross the corridor between rows ' +
        (Number(g) + 1) + ' and ' + (Number(g) + 2) +
        ' — expect crowding; consider fewer return edges or a second section');
  });
  /* Steps may share a first edge: the renderer gives each one its own coin
     in a row along that edge, so there is nothing to lint. */
}

function lintPage(page){
  var warnings = [];
  if (!page) return warnings;
  var usedKinds = {};
  blocksOf(page).forEach(function(b){
    if (b.type === 'section'){
      if (b.sec && b.sec.diagram) lintDiagram(b.sec.diagram, b.path + '.diagram', usedKinds, warnings);
    } else {
      b.tabs.forEach(function(t){
        t.sections.forEach(function(sec, k){
          if (sec && sec.diagram) lintDiagram(sec.diagram, t.path + '.sections[' + k + '].diagram', usedKinds, warnings);
        });
      });
    }
  });
  Object.keys(page.protocols || {}).forEach(function(k){
    if (!usedKinds[k])
      warnings.push('page.protocols.' + k + ': declared but no edge uses kind "' + k + '" — remove it or use it');
  });
  /* page.tour is advisory-only: a malformed tour config warns and the viewer
     falls back to the built-in default; it never blocks a render. */
  if (page.tour != null && typeof tourLintConfig === 'function')
    warnings.push.apply(warnings, tourLintConfig(page.tour));
  return warnings;
}
