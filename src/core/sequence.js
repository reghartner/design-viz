/* Sequence and Steps views of a section's steps (#1477). Pure and DOM-free: one model
   feeds the sequence diagram, the steps list and its "Copy as text" Markdown. It reads
   the diagram the viewer holds (topology imports already resolved) and never edits it.

   Uses at call time: diagramPathList, diagramForPath, edgeKey, stepKeys, stepFailures, stepNodes,
   stepTonePatch, stepEdgeLabels (core/paths.js); storyTimeSequence, storyTimeLabel (core/story-time.js);
   FlowCanon.codeUrl (canon.js); FlowTopology.origin (canon-topology.js).

   sequenceModel(diagram, {pathId}) -> {columns, groups}
     The views ignore named views: every path and step of the diagram is listed. pathId
     limits the model to that one path (the reader's path filter); null lists them all.
     columns: [{id, title, icon}] nodes in order of first use in the shown steps (all paths).
     groups:  [{pathId, label, color, columns, steps}] one per shown path, in authored order.
       columns: that path's own nodes, in order of first use in its steps (#1480): each path's
               sequence diagram draws only these.
     steps:   [{sourceIndex, number, id, text, time, codeRefs, link, entries}]
       number: the step's position in that path, 1-based (a shared step is in each path).
       time:   null without story time, else {step: the authored step.time or null, label}.
       codeRefs: [{label, path, startLine, endLine, purpose, url}], every authored ref; url is
               null when FlowCanon.codeUrl gives none.
       link:   null, or {text, url}: url only for an https link.
     entries: [{type, key, from, to, fromTitle, toTitle, label, arrowLabel, edgeKind, ret,
                failure, imported, nodes, nodeTitles}]
       type 'message' (one per connection; failure null or 'dropped'), 'blocked', 'note'
       (a step without connections: over its nodes, else its tone keys) or 'empty'.
       Hidden edges, and edges to or from a hidden node, are left out as on the diagram.
       label: the step's own name for the connection (#1519 step.edgeLabels), else the edge's.

   #1479 live status. On a status board the live-status controller (viewStatus in
   viewer/live-status.js) hands the views one plain status object, read from the same map,
   rollups and telemetry view the diagram paints with; null on a board with no ticket
   references or missing-work markers while Metrics is off, and the views are then exactly as
   above. live is false (no legend, tickets or status) without either, or while Live is off.
     status: {live, labels: {state: label}, nodes: {id: {state, tickets}}, edges: {edgeKey: {state, tickets}},
              steps: {sourceIndex: [ticket key, ...]}, tickets: {key: {state, label, title, url}},
              metrics: null (Metrics overlay off) | {window, carriers: {id: {headline,
                       rows: [{label, text}], verdict, verdictLabel, bucket, seal}}}}
   sequenceStepStatus(step, status) -> null | {tickets: [{key, state, label, title, url}],
                                               metrics: [{id, name, headline, rows, verdict, verdictLabel, bucket, seal}]}
     tickets: the step's keys in the controller's order (connections, then end nodes), each once.
     metrics: the connections that carry metrics, then their end nodes (or a note's nodes), each
              carrier once; an edge is named by its label, else "From → To", a node by its title. */

function sequenceOwn(object, key){ return !!object && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key); }
function sequenceNodeHidden(d, id){ return sequenceOwn(d.nodes, id) && !!d.nodes[id] && d.nodes[id].hidden === true; }
function sequenceNodeTitle(d, id){
  var node = sequenceOwn(d.nodes, id) ? d.nodes[id] : null;
  return node && typeof node.title === 'string' && node.title ? node.title : id;
}
function sequenceEdges(d){
  var byKey = Object.create(null);
  (Array.isArray(d.edges) ? d.edges : []).forEach(function(edge){
    if (!edge || typeof edge.from !== 'string' || typeof edge.to !== 'string') return;
    var key = edgeKey(edge); // #1502: a parallel connection is from->to#id, with its own label
    if (!byKey[key]) byKey[key] = edge;
  });
  return byKey;
}
function sequenceEdgeShown(d, edge){
  return !!edge && edge.hidden !== true && sequenceOwn(d.nodes, edge.from) && sequenceOwn(d.nodes, edge.to) &&
    !sequenceNodeHidden(d, edge.from) && !sequenceNodeHidden(d, edge.to);
}
function sequenceImported(d, key){
  return typeof FlowTopology !== 'undefined' && FlowTopology && typeof FlowTopology.origin === 'function' && !!FlowTopology.origin(d, 'edges', key);
}
function sequenceCodeRefs(st){
  return (st && Array.isArray(st.codeRefs) ? st.codeRefs : []).filter(function(ref){
    return ref && typeof ref === 'object' && !Array.isArray(ref);
  }).map(function(ref){
    var text = function(value){ return typeof value === 'string' && value ? value : null; };
    var line = function(value){ return Number.isInteger(value) && value > 0 ? value : null; };
    var url = typeof FlowCanon !== 'undefined' && FlowCanon && typeof FlowCanon.codeUrl === 'function' ? FlowCanon.codeUrl(ref) : null;
    return {label:text(ref.label) || text(ref.id) || 'source', path:text(ref.path), startLine:line(ref.startLine),
      endLine:line(ref.startLine) ? line(ref.endLine) : null, purpose:text(ref.purpose), url:typeof url === 'string' && url ? url : null};
  });
}
function sequenceLink(st){
  if (!st || typeof st.link !== 'string' || !st.link.trim()) return null;
  var text = st.link.trim(), url = null;
  if (/^https:\/\//i.test(text)){
    url = typeof FlowCanon !== 'undefined' && FlowCanon && typeof FlowCanon.http === 'function' ? FlowCanon.http(text) : text;
    if (typeof url !== 'string' || !/^https:\/\//i.test(url)) url = null;
  }
  return {text:text, url:url};
}
function sequenceEntries(d, st, edges){
  var out = [], keys = stepKeys(st).filter(function(key, i, all){ return typeof key === 'string' && all.indexOf(key) === i; });
  var failures = stepFailures(st), names = stepEdgeLabels(st);
  function connection(key){
    var edge = edges[key];
    if (!sequenceEdgeShown(d, edge)) return;
    var failure = Object.prototype.hasOwnProperty.call(failures, key) ? failures[key] : null;
    var label = names[key] || (typeof edge.label === 'string' && edge.label ? edge.label : null);
    var fromTitle = sequenceNodeTitle(d, edge.from), toTitle = sequenceNodeTitle(d, edge.to);
    out.push({type:failure === 'blocked' ? 'blocked' : 'message', key:key, from:edge.from, to:edge.to,
      fromTitle:fromTitle, toTitle:toTitle, label:label, arrowLabel:label || fromTitle + ' → ' + toTitle,
      edgeKind:typeof edge.kind === 'string' && edge.kind ? edge.kind : null, ret:edge.ret === true,
      failure:failure === 'dropped' ? 'dropped' : null, imported:sequenceImported(d, key), nodes:null, nodeTitles:null});
  }
  keys.forEach(connection);
  Object.keys(failures).forEach(function(key){ if (keys.indexOf(key) < 0) connection(key); });
  if (out.length) return out;
  var shown = function(id, i, all){ return typeof id === 'string' && all.indexOf(id) === i && sequenceOwn(d.nodes, id) && !sequenceNodeHidden(d, id); };
  var nodes = stepNodes(st).filter(shown);
  if (!nodes.length) nodes = Object.keys(stepTonePatch(st) || {}).filter(shown);
  var blank = {key:null, from:null, to:null, fromTitle:null, toTitle:null, label:null, arrowLabel:null, edgeKind:null, ret:false, failure:null, imported:false};
  return [Object.assign({type:nodes.length ? 'note' : 'empty'}, blank,
    {nodes:nodes, nodeTitles:nodes.map(function(id){ return sequenceNodeTitle(d, id); })})];
}
function sequenceModel(d, options){
  d = d || {};
  var pathId = options && typeof options.pathId === 'string' ? options.pathId : null;
  var all = Array.isArray(d.steps) && d.steps.length ? diagramPathList(d) : [];
  var shown = pathId ? all.filter(function(path){ return path.id === pathId; }) : all;
  if (!shown.length) shown = all;
  var edges = sequenceEdges(d), columns = [], seen = Object.create(null);
  function column(id){
    var node = sequenceOwn(d.nodes, id) ? d.nodes[id] : {};
    return {id:id, title:sequenceNodeTitle(d, id), icon:node && typeof node.icon === 'string' && node.icon ? node.icon : null};
  }
  var groups = shown.map(function(path){
    var story = storyTimeSequence(diagramForPath(d, path.id)), own = [], ownSeen = Object.create(null);
    function use(id){
      if (typeof id !== 'string') return;
      if (!ownSeen[id]){ ownSeen[id] = true; own.push(column(id)); }
      if (!seen[id]){ seen[id] = true; columns.push(column(id)); }
    }
    return {pathId:path.id, label:path.label, color:path.color, columns:own, steps:path.indices.map(function(index, i){
      var st = d.steps[index] || {}, entries = sequenceEntries(d, st, edges);
      entries.forEach(function(entry){ if (entry.from){ use(entry.from); use(entry.to); } else entry.nodes.forEach(use); });
      return {sourceIndex:index, number:i + 1, id:typeof st.id === 'string' ? st.id : null,
        text:typeof st.text === 'string' ? st.text : '',
        time:story ? {step:typeof st.time === 'string' && st.time ? st.time : null, label:storyTimeLabel(story.times[i], story.config)} : null,
        codeRefs:sequenceCodeRefs(st), link:sequenceLink(st), entries:entries};
    })};
  });
  return {columns:columns, groups:groups};
}

/* One connection, note or empty line, as the Steps view and the Markdown both read it. */
function sequenceProtocolLabel(kind, protocols){
  var k = kind && protocols && protocols[kind] ? kind : 'int', proto = protocols && protocols[k];
  return proto && typeof proto.label === 'string' && proto.label ? proto.label : k;
}
function sequenceEntryTags(entry, protocols){
  if (entry.type !== 'message' && entry.type !== 'blocked') return [];
  var tags = [sequenceProtocolLabel(entry.edgeKind, protocols)];
  if (entry.ret) tags.push('response');
  if (entry.imported) tags.push('imported');
  if (entry.failure === 'dropped') tags.push('dropped: sent, never arrived');
  if (entry.type === 'blocked') tags.push('blocked: not sent');
  return tags;
}
function sequenceEntryText(entry){
  if (entry.type === 'note') return 'Note on ' + entry.nodeTitles.join(', ');
  if (entry.type === 'empty') return 'No connection or node';
  return entry.fromTitle + ' → ' + entry.toTitle + (entry.label ? ': ' + entry.label : '');
}
function sequenceCodeRefText(ref){
  var where = ref.path ? ' · ' + ref.path + (ref.startLine ? ' L' + ref.startLine + (ref.endLine ? '–' + ref.endLine : '') : '') : '';
  return ref.label + where;
}
function sequenceTimeText(time){ return time ? (time.step ? time.step + ' · ' : '') + time.label : ''; }

/* #1479: what one step shows of the board's live status (see the header); null without status. */
function sequenceStepStatus(step, status){
  if (!status || !step) return null;
  var tickets = [], keys = status.steps && status.steps[step.sourceIndex] || [];
  keys.forEach(function(key){
    if (tickets.some(function(t){ return t.key === key; })) return;
    var entry = status.tickets && status.tickets[key] || {};
    tickets.push({key:key, state:entry.state || null, label:entry.label || 'No status', title:entry.title || '', url:entry.url || null});
  });
  var metrics = [], carriers = status.metrics && status.metrics.carriers || null;
  function add(id, name){
    var m = carriers && id && carriers[id];
    if (!m || metrics.some(function(g){ return g.id === id; })) return;
    metrics.push({id:id, name:name, headline:m.headline, rows:m.rows.map(function(r){ return {label:r.label, text:r.text}; }),
      verdict:m.verdict || null, verdictLabel:m.verdictLabel || null, bucket:m.bucket || 'neutral', seal:m.seal || null});
  }
  step.entries.forEach(function(entry){ if (entry.key) add(entry.key, entry.label || entry.fromTitle + ' → ' + entry.toTitle); });
  step.entries.forEach(function(entry){
    if (entry.from){ add(entry.from, entry.fromTitle); add(entry.to, entry.toTitle); }
    else (entry.nodes || []).forEach(function(id, i){ add(id, entry.nodeTitles[i]); });
  });
  return {tickets:tickets, metrics:metrics};
}
/* One carrier's metrics as text: "name: label value · label value (VERDICT)". */
function sequenceMetricText(group){
  return group.name + ': ' + group.rows.map(function(r){ return r.label + ' ' + r.text; }).join(' · ') + (group.verdictLabel ? ' (' + group.verdictLabel + ')' : '');
}

/* #1487 "Show detail text": each shown path's steps as number and text, read from the model's
   steps (the text the Steps view and "Copy as text" show), so a step whose text differs by path
   gives each path its own. One item per step; '' for a step without text.
   -> [{pathId, label, items: [{number, sourceIndex, text}]}] */
function sequenceStepDetails(model){
  return (model && Array.isArray(model.groups) ? model.groups : []).map(function(group){
    return {pathId:group.pathId, label:group.label, items:group.steps.map(function(step){
      return {number:step.number, sourceIndex:step.sourceIndex, text:step.text || ''};
    })};
  });
}

/* "Copy as text": per step the connection lines, Time:, on a status board (#1479) Tickets: and,
   while Metrics is on, Metrics:, then the text as written (indented), Code: lines and Source:.
   A heading per path when more than one path is shown. */
function sequenceStepsMarkdown(model, protocols, status){
  var lines = [], groups = model && Array.isArray(model.groups) ? model.groups : [];
  var bracket = function(text){ return String(text).replace(/([\[\]])/g, '\\$1'); };
  groups.forEach(function(group){
    if (groups.length > 1) lines.push('### ' + group.label);
    group.steps.forEach(function(step){
      step.entries.forEach(function(entry, i){
        var tags = sequenceEntryTags(entry, protocols);
        lines.push((i ? '   ' : step.number + '. ') + sequenceEntryText(entry) + (tags.length ? ' (' + tags.join(', ') + ')' : ''));
      });
      if (step.time) lines.push('   Time: ' + sequenceTimeText(step.time));
      var live = sequenceStepStatus(step, status);
      if (live && live.tickets.length) lines.push('   Tickets: ' + live.tickets.map(function(ticket){
        return (ticket.url ? '[' + ticket.key + '](' + ticket.url + ')' : ticket.key) + (ticket.title ? ' ' + ticket.title : '') + ' (' + ticket.label + ')';
      }).join('; '));
      if (live && live.metrics.length) lines.push('   Metrics: ' + live.metrics.map(sequenceMetricText).join('; '));
      if (step.text) String(step.text).replace(/\r\n?/g, '\n').split('\n').forEach(function(line){ lines.push(line ? '   ' + line : ''); });
      step.codeRefs.forEach(function(ref){
        var purpose = ref.purpose ? ' — ' + ref.purpose : '';
        lines.push('   Code: ' + (ref.url ? '[' + bracket(sequenceCodeRefText(ref)) + '](' + ref.url + ')' : sequenceCodeRefText(ref)) + purpose);
      });
      if (step.link) lines.push('   Source: ' + (step.link.url || step.link.text));
    });
  });
  return lines.join('\n') + '\n';
}
