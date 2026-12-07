/* Sequence and Steps views of a section's steps (#1477). A per-section switch
   "Show: Diagram | Sequence | Steps" replaces the section's whole view (diagram, step
   controls, caption and panels; in Explore also the canvas, floating windows and Zoom/Fit)
   with a static sequence diagram or a numbered steps list. Both are drawn from
   sequenceModel (core/sequence.js) and never edit the document. The Show and path choices
   are kept in memory only, per rendered view and section, so a Workbench preview rerender or
   an artifact version change keeps them; nothing reaches the spec, the address bar or storage.

   Reuses: nodeReferenceLinks / wireNodeReferences (node-links menu), kindColor /
   protocolColorStyle / DASH_MAIN / DASH_RET and the comm-failure classes (edge style),
   proseMarkup (step text), fallbackCopy (copy route, as the Text view).

   #1479 status boards: the views read the board's live status and metrics from the page's
   live-status controller (viewStatus: the same map, appearances and telemetry view the diagram
   paints with, no provider call) and redraw when it changes (its onChange: the status refresh,
   a telemetry refresh, the Live and Metrics switches). The dv-live-<state> classes and
   --dv-live-* colours are the diagram's; liveStatusInk picks the ink once the view is attached.
   Without status (a Jira-free board, Metrics off) nothing below adds anything.

   #1499 Sequence: a carrier's tickets sit behind the diagram's Jira cue (g.seq-jira-cue, after an
   arrow's label and at a column header's bottom-left corner), which opens the diagram's own ticket
   popover (the live-status controller's openTickets). A note shows its node titles and the start of
   its step's text, with an (i) button for the note pop-up (step text and, on a status board, the
   nodes' tickets as the popover's rows: ticketList). */

var sequenceViewHosts = typeof WeakMap === 'function' ? new WeakMap() : null;
/* [mode, label, icon]. #1491: the icon is decorative (aria-hidden), so each button's accessible
   name stays its label. */
var SEQUENCE_VIEW_CHOICES = [['diagram', 'Diagram', '\u25C7'], ['sequence', 'Sequence', '\u21C5'], ['steps', 'Steps', '\u2630']];

/* Choices for one section reference in one host view (the renderPage view). Keyed by
   nothing the author edits, such as the title, so a Workbench preview rerender after any
   edit keeps them. A path choice no longer in the diagram falls back to All paths. */
function sequenceViewMemory(host, reference){
  if (!host || !sequenceViewHosts) return {};
  var memory = sequenceViewHosts.get(host);
  if (!memory){ memory = Object.create(null); sequenceViewHosts.set(host, memory); }
  return memory[reference] || (memory[reference] = {});
}

/* #1479: a carrier's live state on a view element, the classes the diagram's carriers wear. */
function sequenceLiveMark(el, state){
  if (!el || !state) return el;
  el.classList.add('dv-live-' + state); el.setAttribute('data-live-appearance', state);
  return el;
}
/* Ink for marked elements once attached (as liveStatusClass does on the diagram). */
function sequenceLiveInk(root){
  if (!root || typeof liveStatusInk !== 'function') return;
  Array.prototype.forEach.call(root.querySelectorAll('[data-live-appearance]'), function(n){ liveStatusInk(n, n.getAttribute('data-live-appearance')); });
}
/* The mark beside a metric value or verdict: the diagram's seals as text. */
var SEQUENCE_SEAL_GLYPHS = {proven:'✓', degraded:'!', unproven:'⁄', 'live-early':'~'};
function sequenceMetricTitle(m){
  return m.verdictLabel + ' — ' + m.rows.map(function(r){ return r.label + ' ' + r.text; }).join(' · ');
}
/* A note's state: its node's, or the diagram's rollup over several nodes. */
function sequenceNoteState(entry, status){
  var states = (entry.nodes || []).map(function(id){ return status.nodes[id] && status.nodes[id].state; }).filter(Boolean);
  if (states.length < 2) return states[0] || null;
  return typeof liveStatusPresentationRollup === 'function' ? liveStatusPresentationRollup(states) : null;
}

function sequenceSvg(tag, attrs, parent, text){
  var el = document.createElementNS(SVGNS, tag);
  Object.keys(attrs || {}).forEach(function(k){ if (attrs[k] != null) el.setAttribute(k, attrs[k]); });
  if (text != null) el.textContent = text;
  if (parent) parent.appendChild(el);
  return el;
}

/* The static sequence diagrams: one per shown path (#1480), each with only the nodes that
   path uses as its columns, under the path's title when more than one path is shown. Each
   SVG sits in its own .seq-scroll box, which scrolls sideways when the diagram is wider than
   the view; the zoom (applySequenceZoom) sets its drawn size.
   #1487 detail: each path's step numbers and texts (sequenceStepDetails, the Steps view's text)
   in a .seq-detail column after its .seq-scroll; applySequenceZoom places it beside the diagram,
   each item level with its step row, or under the diagram when the view is too narrow. */
function createSequenceDiagram(model, diagram, protos, skin, linkOptions, status, detail){
  var wrap = document.createElement('div'); wrap.className = 'sequence-view' + (detail ? ' seq-with-detail' : '');
  var multi = model.groups.length > 1, details = detail ? sequenceStepDetails(model) : null;
  model.groups.forEach(function(group, gi){
    var box = document.createElement('div'); box.className = 'seq-diagram'; box.setAttribute('data-seq-path', group.pathId == null ? '' : group.pathId);
    if (multi){
      var title = document.createElement('div'); title.className = 'seq-group'; title.setAttribute('data-seq-group', group.pathId);
      var text = document.createElement('span'); text.className = 'seq-group-title'; text.textContent = group.label;
      if (group.color) text.style.color = group.color;
      title.appendChild(text); box.appendChild(title);
    }
    var scroll = document.createElement('div'); scroll.className = 'seq-scroll';
    scroll.appendChild(sequenceGroupSvg(group, diagram, protos, skin, linkOptions, status));
    box.appendChild(scroll);
    if (details) box.appendChild(sequenceDetailColumn(details[gi], multi));
    wrap.appendChild(box);
  });
  sequenceWirePopups(wrap, diagram, status && status.live ? status : null);
  /* The cues sit after their labels, measured in the label font: measured again once the web fonts arrive. */
  if (typeof document !== 'undefined' && document.fonts && document.fonts.status === 'loading' && document.fonts.ready)
    document.fonts.ready.then(function(){ sequencePlaceCues(wrap); });
  return wrap;
}

/* #1499 the Jira cues and the notes' (i) buttons: a click, or Enter or Space, opens a pop-up.
   A cue opens the diagram's own ticket popover through the page's live-status controller
   (openTickets); an (i) opens the note pop-up (sequenceOpenNote). */
function sequenceWirePopups(wrap, diagram, live){
  function target(ev){
    var t = ev.target && ev.target.closest ? ev.target.closest('.seq-jira-cue,.seq-note-info') : null;
    return t && wrap.contains(t) ? t : null;
  }
  function open(t){
    if (t.classList.contains('seq-note-info')){ sequenceOpenNote(t, wrap, diagram, live); return; }
    var api = typeof liveStatusControllerFor === 'function' ? liveStatusControllerFor(wrap) : null, cue = t._seqCue;
    if (api && typeof api.openTickets === 'function' && cue)
      api.openTickets(t, {element:wrap, diagram:diagram, kind:cue.kind, id:cue.id, label:cue.label});
  }
  wrap.addEventListener('click', function(ev){
    var t = target(ev); if (!t || ev.button > 0) return;
    ev.preventDefault(); ev.stopPropagation(); open(t);
  });
  wrap.addEventListener('keydown', function(ev){
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    var t = target(ev); if (!t || t !== ev.target) return;
    ev.preventDefault(); ev.stopPropagation(); open(t);
  });
}

/* #1499 a cue right after its label: x from the label's start and its width in the label font. */
var sequenceMeasureContext = null;
var SEQUENCE_LABEL_FONT = "500 11.5px 'IBM Plex Sans', sans-serif", SEQUENCE_CUE_GAP = 5;
function sequenceTextWidth(text){
  try {
    if (!sequenceMeasureContext) sequenceMeasureContext = document.createElement('canvas').getContext('2d');
    if (sequenceMeasureContext){ sequenceMeasureContext.font = SEQUENCE_LABEL_FONT; return sequenceMeasureContext.measureText(text).width; }
  } catch (ex) {}
  return text.length * 6.4;
}
function sequencePlaceCue(cue){
  var at = cue._seqFollow; if (!at) return;
  var width = sequenceTextWidth(at.text.textContent), start = at.centred ? at.x - (width + SEQUENCE_CUE_GAP + at.cueW) / 2 : at.x;
  at.text.setAttribute('x', String(start));
  cue.setAttribute('transform', 'translate(' + (start + width + SEQUENCE_CUE_GAP) + ' ' + at.y + ')');
}
function sequencePlaceCues(root){ Array.prototype.forEach.call(root.querySelectorAll('g.seq-jira-cue'), sequencePlaceCue); }

/* #1499 the note pop-up: "Step n · <node titles>", the step's full text and, on a status board,
   the notes' nodes' ticket rows (the diagram popover's rows, api.ticketList). One at a time; a
   second click on its (i) closes it; Escape or a click outside closes it and focuses the (i). It
   is placed in the window like the diagram's popover, inside the Sequence/Steps view area
   (.section-alt-view) and never clipped by the diagram's sideways scroll (.seq-scroll). */
var sequenceNoteOpen = null;
function sequenceCloseNote(focus){
  var open = sequenceNoteOpen; if (!open) return;
  sequenceNoteOpen = null; open.off();
  open.trigger.setAttribute('aria-expanded', 'false');
  try { if (open.pop.hidePopover && open.pop.matches(':popover-open')) open.pop.hidePopover(); } catch (ex) {}
  open.pop.remove();
  if (focus && open.trigger.isConnected){ try { open.trigger.focus({preventScroll:true}); } catch (ex) { open.trigger.focus(); } }
}
function sequencePopupFrame(trigger){
  var frame = {left:0, top:0, right:window.innerWidth, bottom:window.innerHeight};
  for (var el = trigger.closest('.section-alt-view'); el && el !== document.body && el !== document.documentElement; el = el.parentElement || (el.parentNode && el.parentNode.host) || null){
    var style = getComputedStyle(el);
    if (el.classList.contains('section-alt-view') || style.overflowX !== 'visible' || style.overflowY !== 'visible'){
      var b = el.getBoundingClientRect();
      frame = {left:Math.max(frame.left, b.left), top:Math.max(frame.top, b.top), right:Math.min(frame.right, b.right), bottom:Math.min(frame.bottom, b.bottom)};
    }
  }
  return frame.right - frame.left >= 80 && frame.bottom - frame.top >= 80 ? frame : {left:0, top:0, right:window.innerWidth, bottom:window.innerHeight};
}
function sequencePlaceNote(pop, trigger){
  var rect = trigger.getBoundingClientRect(), frame = sequencePopupFrame(trigger), gap = 6, m = 8;
  var inner = {left:frame.left + m, top:frame.top + m, right:frame.right - m, bottom:frame.bottom - m};
  pop.style.maxWidth = ''; pop.style.maxHeight = '';
  if (pop.offsetWidth > inner.right - inner.left) pop.style.maxWidth = Math.floor(inner.right - inner.left) + 'px';
  if (pop.offsetHeight > inner.bottom - inner.top) pop.style.maxHeight = Math.floor(inner.bottom - inner.top) + 'px';
  var w = pop.offsetWidth, h = pop.offsetHeight;
  var top = rect.bottom + gap + h <= inner.bottom ? rect.bottom + gap : rect.top - gap - h >= inner.top ? rect.top - gap - h : inner.bottom - h;
  var left = rect.right - w;
  pop.style.left = Math.round(Math.max(inner.left, Math.min(inner.right - w, left))) + 'px';
  pop.style.top = Math.round(Math.max(inner.top, Math.min(inner.bottom - h, top))) + 'px';
}
function sequenceOpenNote(trigger, wrap, diagram, live){
  var again = sequenceNoteOpen && sequenceNoteOpen.trigger === trigger;
  sequenceCloseNote(again);
  if (again || !trigger._seqNote) return;
  var note = trigger._seqNote, doc = trigger.ownerDocument || document;
  function el(tag, cls, text, parent){ var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; if (parent) parent.appendChild(n); return n; }
  var heading = 'Step ' + note.number + ' · ' + note.titles.join(', ');
  var pop = el('div', 'nbackpop dv-live-popover seq-note-popover');
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', heading); pop.setAttribute('popover', 'manual');
  el('strong', 'node-link-title', heading, pop);
  var dismiss = el('button', 'node-link-close', '×', pop); dismiss.type = 'button'; dismiss.setAttribute('aria-label', 'Close step text');
  dismiss.addEventListener('click', function(){ sequenceCloseNote(true); });
  if (note.text){ var text = el('div', 'seq-note-popover-text', null, pop); text.innerHTML = proseMarkup(note.text); }
  var api = live && typeof liveStatusControllerFor === 'function' ? liveStatusControllerFor(wrap) : null;
  if (api && typeof api.ticketList === 'function'){
    var tickets = (note.nodes || []).reduce(function(all, id){ var n = diagram && diagram.nodes && diagram.nodes[id]; return all.concat(n && Array.isArray(n.tickets) ? n.tickets : []); }, []);
    var list = el('div', 'seq-note-popover-tickets', null, pop); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Tickets');
    if (!api.ticketList(list, wrap, {tickets:tickets})) list.remove();
  }
  wrap.appendChild(pop);
  try { if (pop.showPopover) pop.showPopover(); } catch (ex) {}
  trigger.setAttribute('aria-expanded', 'true');
  sequencePlaceNote(pop, trigger);
  function within(ev, node){ var path = ev.composedPath ? ev.composedPath() : []; return path.indexOf(node) >= 0 || node.contains(ev.target); }
  function outside(ev){ if (!within(ev, pop) && !within(ev, trigger)) sequenceCloseNote(true); }
  function escape(ev){ if (ev.key === 'Escape'){ ev.preventDefault(); ev.stopPropagation(); sequenceCloseNote(true); } }
  function resized(){ if (pop.isConnected && trigger.isConnected) sequencePlaceNote(pop, trigger); else sequenceCloseNote(false); }
  /* A redraw (a live status change, a Show or path switch) or the views' destroy drops the (i):
     the pop-up then closes at once, its listeners with it. */
  var gone = typeof MutationObserver === 'function' ? new MutationObserver(function(){ if (!trigger.isConnected) sequenceCloseNote(false); }) : null;
  if (gone) gone.observe(trigger.getRootNode(), {childList:true, subtree:true});
  doc.addEventListener('click', outside, true); doc.addEventListener('keydown', escape, true); window.addEventListener('resize', resized);
  sequenceNoteOpen = {pop:pop, trigger:trigger, off:function(){ if (gone) gone.disconnect(); doc.removeEventListener('click', outside, true); doc.removeEventListener('keydown', escape, true); window.removeEventListener('resize', resized); }};
  dismiss.focus({preventScroll:true});
}
/* #1487 one path's detail column: an item per step, its number and its text (proseMarkup, as
   the Steps view). Placed by layoutSequenceDetail. */
function sequenceDetailColumn(list, multi){
  var col = document.createElement('ol'); col.className = 'seq-detail';
  col.setAttribute('aria-label', 'Detail text' + (multi ? ': ' + list.label : ''));
  list.items.forEach(function(item){
    var li = document.createElement('li'); li.className = 'seq-detail-item';
    li.setAttribute('data-seq-number', String(item.number)); li.setAttribute('data-seq-step', String(item.sourceIndex));
    var number = document.createElement('span'); number.className = 'seq-detail-number'; number.textContent = String(item.number);
    var text = document.createElement('div'); text.className = 'seq-detail-text';
    if (item.text) text.innerHTML = proseMarkup(item.text);
    li.appendChild(number); li.appendChild(text); col.appendChild(li);
  });
  return col;
}

/* One path's sequence diagram: one lifeline per column of that path, one row per entry. */
function sequenceGroupSvg(group, diagram, protos, skin, linkOptions, status){
  var model = {columns:group.columns || [], groups:[group]};
  var live = status && status.live ? status : null, metrics = status && status.metrics ? status.metrics.carriers : null;
  var colW = 176, numW = 46, headH = 58, pad = 16, base = skinBase(skin);
  var index = Object.create(null); model.columns.forEach(function(c, i){ index[c.id] = i; });
  var cx = function(id){ return numW + pad + index[id] * colW + colW / 2; };
  var LOOP = 40, LOOP_LABEL = colW - LOOP - 24, CHAR = 6.4, NOTE_W = 430;
  var width = numW + pad * 2 + Math.max(1, model.columns.length) * colW;
  /* A self-connection's loop and label sit right of its lifeline: widen for the last column. */
  var last = model.columns.length ? model.columns[model.columns.length - 1].id : null;
  if (model.groups.some(function(g){ return g.steps.some(function(st){ return st.entries.some(function(e){ return e.from && e.from === e.to && e.from === last; }); }); }))
    width += LOOP + LOOP_LABEL + 8 - colW / 2 + pad;
  /* Text longer than its room is cut with an ellipsis; the full text stays in a <title>. */
  function fit(text, px){
    var max = Math.max(6, Math.floor(px / CHAR));
    return text.length > max ? text.slice(0, max - 1) + '…' : text;
  }
  function label(parent, cls, text, px, attrs){
    var shown = fit(text, px), t = sequenceSvg('text', Object.assign({'class':cls}, attrs), parent, shown);
    if (shown !== text) sequenceSvg('title', {}, parent, text);
    return t;
  }
  var svg = sequenceSvg('svg', {'class':'sequence-svg', role:'img', 'aria-label':'Sequence diagram'});
  var rows = sequenceSvg('g', {'class':'seq-rows'});
  var y = headH + 18;
  function kindOf(entry){ return entry.edgeKind && protos[entry.edgeKind] ? entry.edgeKind : 'int'; }
  /* d: the arrow's path; head: [tipX, tipY, direction] or null (a dropped arrow has none). */
  function arrow(g, entry, d, head){
    var k = kindOf(entry), col = kindColor(protos, k, base), style = protocolColorStyle(protos, k);
    sequenceSvg('path', {'class':'seq-arrow dv-protocol-stroke', d:d, stroke:col, style:style,
      'stroke-width':'2', 'stroke-dasharray':entry.ret ? DASH_RET : DASH_MAIN, 'stroke-linecap':'round', 'stroke-linejoin':'round', fill:'none'}, g);
    if (head){
      var tx = head[0], ty = head[1], dir = head[2];
      sequenceSvg('path', {'class':'seq-head dv-protocol-fill', fill:col, style:style,
        d:'M' + (tx - dir * 10) + ' ' + (ty - 4.5) + 'L' + tx + ' ' + ty + 'L' + (tx - dir * 10) + ' ' + (ty + 4.5) + 'Z'}, g);
    }
  }
  function failure(g, mode, entry, d, at){
    var group = sequenceSvg('g', {'class':'comm-failure comm-' + mode, role:'img',
      'aria-label':(mode === 'blocked' ? 'Not sent: ' : 'Dropped in transit: ') + entry.fromTitle + ' → ' + entry.toTitle}, g);
    sequenceSvg('path', {'class':'comm-segment ' + (mode === 'blocked' ? 'comm-before' : 'comm-after'), d:d}, group);
    var mark = sequenceSvg('g', {'class':'comm-break', transform:'translate(' + at[0] + ' ' + at[1] + ')'}, group);
    if (mode === 'blocked'){ sequenceSvg('circle', {r:8}, mark); sequenceSvg('path', {d:'M-5 0H5'}, mark); }
    else sequenceSvg('path', {d:'M-6 -6L6 6M-6 6L6 -6'}, mark);
  }
  /* #1499 (replaces #1479's key text): a carrier's tickets behind the diagram's Jira cue, the
     Jira icon in a small bordered box with the count when there are 2 or more. A focusable button;
     sequenceWirePopups opens the diagram's ticket popover from it. Only with live status. */
  var CUE_H = 18;
  function cueWidth(n){ return n > 1 ? 32 : 20; }
  function ticketsOf(kind, id){ var own = live && id && (kind === 'node' ? live.nodes[id] : live.edges[id]); return own && own.tickets.length ? own.tickets : null; }
  function cue(parent, kind, id, name, tickets, x, cy){
    var n = tickets.length, w = cueWidth(n);
    var g = sequenceSvg('g', {'class':'seq-jira-cue', role:'button', tabindex:'0', 'aria-haspopup':'dialog', 'aria-expanded':'false',
      'aria-label':'Tickets for ' + name + ': ' + tickets.join(', '), 'data-seq-cue':kind, 'data-seq-carrier':id, 'data-ticket-count':String(n),
      transform:'translate(' + x + ' ' + (cy - CUE_H / 2) + ')'}, parent);
    sequenceSvg('title', {}, g, 'Jira · ' + tickets.join(', '));
    sequenceSvg('rect', {'class':'seq-jira-box', x:0, y:0, width:w, height:CUE_H, rx:4}, g);
    sequenceSvg('use', {'class':'seq-jira-icon', href:'#i-jira', x:4, y:3, width:12, height:12}, g);
    if (n > 1) sequenceSvg('text', {'class':'seq-jira-count', x:w - 4, y:13, 'text-anchor':'end'}, g, String(n));
    g._seqCue = {kind:kind, id:id, label:name};
    return g;
  }
  /* An arrow's label, and its cue right after it: the pair centred on x (centred) or starting at x. */
  function arrowLabel(g, entry, px, x, y, centred){
    var tickets = ticketsOf('edge', entry.key);
    if (!tickets) return label(g, 'seq-label', entry.arrowLabel, px, {x:x, y:y, 'text-anchor':centred ? 'middle' : 'start'});
    var w = cueWidth(tickets.length), t = label(g, 'seq-label', entry.arrowLabel, px - w - SEQUENCE_CUE_GAP, {x:x, y:y, 'text-anchor':'start'});
    var c = cue(g, 'edge', entry.key, entry.arrowLabel, tickets, x, y - 4);
    c._seqFollow = {text:t, x:x, y:y - 4 - CUE_H / 2, centred:centred, cueW:w};
    sequencePlaceCue(c);
    return t;
  }
  /* #1479: the connection's primary metric value with its verdict mark (Metrics on). */
  function metric(g, entry, x, y, anchor, px){
    var m = metrics && entry.key && metrics[entry.key];
    if (!m) return;
    var glyph = SEQUENCE_SEAL_GLYPHS[m.seal], t = sequenceSvg('text', {'class':'seq-metric', 'data-verdict':m.verdict || 'none', 'data-proof-bucket':m.bucket,
      x:x, y:y, 'text-anchor':anchor}, g, (glyph ? glyph + ' ' : '') + fit(m.headline, px));
    sequenceSvg('title', {}, t, sequenceMetricTitle(m));
  }
  model.groups.forEach(function(group){
    group.steps.forEach(function(step){
      step.entries.forEach(function(entry, i){
        var g = sequenceSvg('g', {'class':'seq-entry', 'data-seq-path':group.pathId, 'data-seq-number':String(step.number),
          'data-seq-step':String(step.sourceIndex), 'data-seq-type':entry.type, 'data-seq-key':entry.key}, rows);
        if (live) sequenceLiveMark(g, entry.type === 'note' ? sequenceNoteState(entry, live) : entry.key && live.edges[entry.key] ? live.edges[entry.key].state : null);
        var rowY = y + 22;
        sequenceSvg('text', {'class':'seq-number' + (i ? ' seq-number-repeat' : ''), x:numW - 8, y:rowY + 4, 'text-anchor':'end'}, g, String(step.number));
        if ((entry.type === 'message' || entry.type === 'blocked') && entry.from === entry.to){
          /* A self-connection: a loop that leaves the lifeline to the right, goes down and
             returns to it, the label right of the loop. */
          var lx = cx(entry.from), back = rowY + 18, loop = 'M' + lx + ' ' + rowY + 'H' + (lx + LOOP) + 'V' + back + 'H' + lx;
          arrowLabel(g, entry, LOOP_LABEL, lx + LOOP + 8, rowY + 13, false);
          metric(g, entry, lx + LOOP + 8, rowY + 28, 'start', LOOP_LABEL);
          if (entry.type === 'blocked') failure(g, 'blocked', entry, loop, [lx + 14, rowY]);
          else if (entry.failure === 'dropped'){
            var mid = rowY + 9;
            arrow(g, entry, 'M' + lx + ' ' + rowY + 'H' + (lx + LOOP) + 'V' + mid, null);
            failure(g, 'dropped', entry, 'M' + (lx + LOOP) + ' ' + mid + 'V' + back + 'H' + lx, [lx + LOOP, mid]);
          } else arrow(g, entry, 'M' + lx + ' ' + rowY + 'H' + (lx + LOOP) + 'V' + back + 'H' + (lx + 9), [lx, back, -1]);
          y += 56;
        } else if (entry.type === 'message' || entry.type === 'blocked'){
          var x1 = cx(entry.from), x2 = cx(entry.to), dir = x2 >= x1 ? 1 : -1, line = 'M' + x1 + ' ' + rowY + 'H' + x2;
          arrowLabel(g, entry, Math.abs(x2 - x1) - 8, (x1 + x2) / 2, rowY - 7, true);
          metric(g, entry, (x1 + x2) / 2, rowY + 15, 'middle', Math.abs(x2 - x1) - 8);
          if (entry.type === 'blocked') failure(g, 'blocked', entry, line, [x1 + dir * 14, rowY]);
          else if (entry.failure === 'dropped'){
            var breakX = x1 + (x2 - x1) * .6;
            arrow(g, entry, 'M' + x1 + ' ' + rowY + 'H' + breakX, null);
            failure(g, 'dropped', entry, 'M' + breakX + ' ' + rowY + 'H' + x2, [breakX, rowY]);
          } else arrow(g, entry, 'M' + x1 + ' ' + rowY + 'H' + (x2 - dir * 9), [x2, rowY, dir]);
          y += 46;
        } else if (entry.type === 'note'){
          /* #1499 a note shows what it says: the node titles in bold, then the start of the step's
             text (the Text view's: the model's step.text), cut with "…"; the full text is its tooltip.
             With text it widens across the empty columns of its row to NOTE_W, inside the diagram.
             The (i) button opens the note pop-up (sequenceOpenNote). */
          var xs = entry.nodes.map(cx), left = Math.min.apply(null, xs) - colW * .46, right = Math.max.apply(null, xs) + colW * .46;
          var titles = entry.nodeTitles.join(', '), full = typeof step.text === 'string' ? step.text.trim() : '', said = full.replace(/\s+/g, ' ');
          var noteTickets = live ? entry.nodes.some(function(id){ return !!ticketsOf('node', id); }) : false, info = !!said || noteTickets;
          if (said && right - left < NOTE_W){
            var grow = NOTE_W - (right - left), minX = numW + 4, maxX = width - 8;
            left -= grow / 2; right += grow / 2;
            if (right > maxX){ left -= right - maxX; right = maxX; }
            if (left < minX){ right = Math.min(maxX, right + minX - left); left = minX; }
          }
          var noteBox = sequenceSvg('g', {'class':'seq-note-box'}, g), room = right - left - 24 - (info ? 22 : 0);
          sequenceSvg('title', {}, noteBox, full || titles);
          sequenceSvg('rect', {'class':'seq-note', x:left, y:rowY - (said ? 19 : 13), width:right - left, height:said ? 40 : 24, rx:5}, noteBox);
          sequenceSvg('text', {'class':'seq-note-text seq-note-title', x:left + 12, y:said ? rowY - 3 : rowY + 4}, noteBox, fit(titles, room));
          if (said) sequenceSvg('text', {'class':'seq-note-text seq-note-preview', x:left + 12, y:rowY + 13}, noteBox, fit(said, room));
          if (info){
            var name = 'Step ' + step.number + ' · ' + titles;
            var button = sequenceSvg('g', {'class':'seq-note-info', role:'button', tabindex:'0', 'aria-haspopup':'dialog', 'aria-expanded':'false',
              'aria-label':name, transform:'translate(' + (right - 16) + ' ' + (rowY + 1) + ')'}, g);
            sequenceSvg('title', {}, button, name);
            sequenceSvg('circle', {'class':'seq-info-ring', r:10.5}, button);
            sequenceSvg('circle', {'class':'seq-info-dot', r:8}, button);
            sequenceSvg('text', {'class':'seq-info-glyph', y:4, 'text-anchor':'middle'}, button, 'i');
            button._seqNote = {number:step.number, text:full, nodes:entry.nodes.slice(), titles:entry.nodeTitles.slice()};
          }
          y += said ? 56 : 40;
        } else {
          sequenceSvg('rect', {'class':'seq-empty', x:numW + 4, y:rowY - 13, width:width - numW - 12, height:24, rx:5}, g);
          sequenceSvg('text', {'class':'seq-empty-text', x:(numW + width) / 2, y:rowY + 4, 'text-anchor':'middle'}, g, 'No connection or node');
          y += 40;
        }
      });
    });
    y += 8;
  });
  var height = y + 12;
  var lanes = sequenceSvg('g', {'class':'seq-lifelines', 'aria-hidden':'true'}, svg);
  var heads = sequenceSvg('g', {'class':'seq-columns'}, svg);
  model.columns.forEach(function(c){
    var x = cx(c.id);
    sequenceSvg('line', {'class':'seq-lifeline', x1:x, x2:x, y1:headH, y2:height - 6}, lanes);
    var head = sequenceSvg('g', {'class':'seq-column', 'data-seq-node':c.id}, heads);
    sequenceSvg('rect', {'class':'seq-column-box', x:x - colW / 2 + 8, y:10, width:colW - 16, height:headH - 18, rx:8}, head);
    /* #1479: the node's live state (as the diagram node). #1499: its tickets behind a Jira cue at
       the header box's bottom-left corner; the title centred vertically. */
    var own = live && live.nodes[c.id], colTickets = ticketsOf('node', c.id);
    if (own) sequenceLiveMark(head, own.state);
    label(head, 'seq-column-title', c.title, colW - 16 - 44, {x:x, y:10 + (headH - 18) / 2 + 4, 'text-anchor':'middle'});
    /* #1479: a small verdict mark for the node's own signals (Metrics on). */
    var nm = metrics && metrics[c.id];
    if (nm){
      var seal = sequenceSvg('g', {'class':'seq-verdict-mark', 'data-verdict':nm.verdict || 'none', 'data-proof-bucket':nm.bucket,
        transform:'translate(' + (x - colW / 2 + 19) + ' 21)'}, head);
      sequenceSvg('title', {}, seal, sequenceMetricTitle(nm));
      sequenceSvg('circle', {r:6.5}, seal);
      sequenceSvg('text', {y:3.5, 'text-anchor':'middle'}, seal, SEQUENCE_SEAL_GLYPHS[nm.seal] || '·');
    }
    if (nodeReferenceLinks(diagram, c.id, linkOptions).length){
      var trigger = sequenceSvg('g', {'class':'nlink nrefs-trigger', role:'button', tabindex:'0', 'aria-haspopup':'dialog',
        'aria-expanded':'false', 'data-dv-node-id':c.id, 'aria-label':'Links for ' + c.title}, head);
      sequenceSvg('title', {}, trigger, 'Links for ' + c.title);
      sequenceSvg('rect', {'class':'seq-trigger-hit', x:x + colW / 2 - 30, y:12, width:20, height:16, rx:4}, trigger);
      sequenceSvg('text', {x:x + colW / 2 - 20, y:24, 'text-anchor':'middle'}, trigger, '⋯');
    }
    if (colTickets) cue(head, 'node', c.id, c.title, colTickets, x - colW / 2 + 16, headH - 8);
  });
  svg.appendChild(rows);
  svg.setAttribute('width', width); svg.setAttribute('height', height); svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  return svg;
}

/* #1480 Zoom for the sequence diagrams of one view: one scale for all of them. zoom null is
   Fit: the view's width over the widest diagram, kept between 50% and 100%. The size is set
   in pixels on each SVG (its viewBox scales the drawing), never with CSS zoom. Returns the
   scale used, or null while the view has no width (hidden).
   #1487 with the detail column (.seq-with-detail): first beside the diagrams, Fit using the
   room the column leaves, every path's column starting at one x (the room the widest drawn path
   needs: --seq-detail-track). The items are then placed and measured: if any item cannot sit
   level with its step row (it would be pushed down more than SEQUENCE_DETAIL_PUSH_MAX px), the
   column goes under the diagrams (.seq-detail-under) and Fit uses the whole width. The column's
   text keeps its size at every zoom. */
var SEQUENCE_ZOOM_LEVELS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
var SEQUENCE_DETAIL_GAP = 20, SEQUENCE_DETAIL_ITEM_GAP = 4, SEQUENCE_DETAIL_PUSH_MAX = 4;
function sequenceFitScale(room, widest){ return Math.min(1, Math.max(0.5, room / Math.max(1, widest))); }
function sequenceDetailWidth(room){ return Math.round(Math.min(380, Math.max(260, room * 0.3))); }
function applySequenceZoom(view, zoom){
  var room = view ? view.clientWidth : 0;
  if (!room) return null;
  var svgs = Array.prototype.slice.call(view.querySelectorAll('svg.sequence-svg'));
  var natural = function(svg){ return svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : {width:Number(svg.getAttribute('width')) || 0, height:Number(svg.getAttribute('height')) || 0}; };
  var widest = svgs.reduce(function(max, svg){ return Math.max(max, natural(svg).width); }, 0);
  var fixed = typeof zoom === 'number' && zoom > 0;
  function size(scale){ svgs.forEach(function(svg){ var n = natural(svg); svg.style.width = (n.width * scale) + 'px'; svg.style.height = (n.height * scale) + 'px'; }); return scale; }
  if (!view.classList.contains('seq-with-detail')) return size(fixed ? zoom : sequenceFitScale(room, widest));
  var track = room - sequenceDetailWidth(room) - SEQUENCE_DETAIL_GAP - 1;
  if (track > 0){
    view.classList.remove('seq-detail-under');
    var beside = size(fixed ? zoom : sequenceFitScale(track, widest));
    view.style.setProperty('--seq-detail-track', Math.ceil(Math.min(widest * beside, track)) + 'px');
    if (layoutSequenceDetail(view, true) <= SEQUENCE_DETAIL_PUSH_MAX) return beside;
  }
  view.classList.add('seq-detail-under'); view.style.removeProperty('--seq-detail-track');
  var under = size(fixed ? zoom : sequenceFitScale(room, widest));
  layoutSequenceDetail(view, false);
  return under;
}
/* #1487 Beside: each item's top level with its step row (the step's first number in that path's
   diagram); an item that would overlap the one above starts just under it instead. Heights are
   read before any item moves. Returns the most any item was pushed down (px). Under: the items
   flow in order. */
function layoutSequenceDetail(view, beside){
  var pushed = 0;
  Array.prototype.forEach.call(view.querySelectorAll('.seq-diagram'), function(box){
    var col = box.querySelector('.seq-detail'), svg = box.querySelector('svg.sequence-svg');
    if (!col) return;
    var items = Array.prototype.slice.call(col.querySelectorAll('.seq-detail-item'));
    if (!beside || !svg){ col.style.height = ''; items.forEach(function(item){ item.style.top = ''; }); return; }
    var origin = col.getBoundingClientRect().top;
    var rows = items.map(function(item){
      var number = svg.querySelector('g.seq-entry[data-seq-number="' + item.getAttribute('data-seq-number') + '"] text.seq-number');
      return {item:item, want:number ? number.getBoundingClientRect().top - origin : null, height:item.offsetHeight};
    });
    var below = 0;
    rows.forEach(function(row){
      var at = Math.max(row.want == null ? below : row.want, below);
      if (row.want != null) pushed = Math.max(pushed, at - row.want);
      row.item.style.top = at + 'px';
      below = at + row.height + SEQUENCE_DETAIL_ITEM_GAP;
    });
    col.style.height = Math.max(svg.getBoundingClientRect().height, below) + 'px';
  });
  return pushed;
}
function sequenceZoomStep(scale, direction){
  var levels = direction > 0 ? SEQUENCE_ZOOM_LEVELS : SEQUENCE_ZOOM_LEVELS.slice().reverse();
  for (var i = 0; i < levels.length; i++) if (direction > 0 ? levels[i] > scale + 0.001 : levels[i] < scale - 0.001) return levels[i];
  return levels[levels.length - 1];
}

/* The numbered steps list, with "Copy as text". */
function createStepsList(model, diagram, protos, skin, linkOptions, status){
  var base = skinBase(skin), win = window;
  function el(tag, cls, text, parent){ var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; if (parent) parent.appendChild(n); return n; }
  var wrap = el('div', 'steps-view');
  var bar = el('div', 'steps-toolbar', null, wrap);
  var copy = el('button', 'mbtn steps-copy', 'Copy as text', bar); copy.type = 'button';
  var copyStatus = el('span', 'steps-copy-status', '', bar); copyStatus.setAttribute('role', 'status');
  var linked = Object.create(null), live = status && status.live ? status : null;
  function nodeName(id, title, parent){
    /* #1479: a status dot before the name: the node's live state, its keys in the tooltip. */
    var own = live && live.nodes[id];
    if (own){
      var dot = sequenceLiveMark(el('span', 'steps-status-dot', null, parent), own.state); dot.setAttribute('aria-hidden', 'true');
      dot.title = (own.tickets.length ? own.tickets.join(', ') : 'No tickets') + (own.state && live.labels[own.state] ? ' · ' + live.labels[own.state] : '');
    }
    if (linked[id] === undefined) linked[id] = nodeReferenceLinks(diagram, id, linkOptions).length > 0;
    /* #1493 data-seq-node / data-seq-key: what the compare view looks for when a change is chosen. */
    if (!linked[id]){ var plain = el('span', 'steps-node', title, parent); plain.setAttribute('data-seq-node', id); return plain; }
    var b = el('button', 'steps-node nrefs-trigger', title, parent); b.type = 'button'; b.setAttribute('data-seq-node', id);
    b.setAttribute('data-dv-node-id', id); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    b.title = 'Links for ' + title;
    return b;
  }
  model.groups.forEach(function(group){
    var sec = el('section', 'steps-group', null, wrap); sec.setAttribute('data-seq-path', group.pathId);
    if (model.groups.length > 1){ var h = el('h4', 'steps-group-title', group.label, sec); h.style.borderColor = group.color || ''; }
    var ol = el('ol', 'steps-list', null, sec);
    group.steps.forEach(function(step){
      var li = el('li', 'steps-step', null, ol);
      li.setAttribute('data-seq-number', String(step.number)); li.setAttribute('data-seq-step', String(step.sourceIndex));
      /* DOM order is the reading order: number, connections, time, then text, code refs and
         source. The grid places the time in the right-hand column of the first row. */
      el('span', 'steps-number', String(step.number), li);
      var main = el('div', 'steps-connections', null, li);
      if (step.time) el('div', 'steps-time', sequenceTimeText(step.time), li);
      var body = el('div', 'steps-body', null, li);
      step.entries.forEach(function(entry){
        var line = el('div', 'steps-connection', null, main);
        if (entry.type === 'note'){
          line.appendChild(document.createTextNode('Note on '));
          entry.nodes.forEach(function(id, i){ if (i) line.appendChild(document.createTextNode(', ')); nodeName(id, entry.nodeTitles[i], line); });
          return;
        }
        if (entry.type === 'empty'){ line.textContent = 'No connection or node'; return; }
        if (entry.key) line.setAttribute('data-seq-key', entry.key);
        var edgeLive = live && entry.key && live.edges[entry.key];
        if (edgeLive && edgeLive.state){ line.classList.add('steps-connection-live'); sequenceLiveMark(line, edgeLive.state); }
        nodeName(entry.from, entry.fromTitle, line);
        line.appendChild(document.createTextNode(' → '));
        nodeName(entry.to, entry.toTitle, line);
        if (entry.label) line.appendChild(document.createTextNode(': ' + entry.label));
        sequenceEntryTags(entry, protos).forEach(function(tag, i){
          line.appendChild(document.createTextNode(' '));
          var span = el('span', 'steps-tag' + (i ? '' : ' steps-tag-protocol'), tag, line);
          if (!i){ var k = entry.edgeKind && protos[entry.edgeKind] ? entry.edgeKind : 'int'; span.style.color = kindColor(protos, k, base); }
          else if (entry.failure === 'dropped' && tag.indexOf('dropped') === 0 || entry.type === 'blocked' && tag.indexOf('blocked') === 0) span.classList.add('steps-tag-failure');
        });
      });
      /* #1479: the step's tickets (key, title, status) and, while Metrics is on, its carriers' metrics. */
      var stepLive = sequenceStepStatus(step, status);
      if (stepLive && stepLive.tickets.length){
        var tickets = el('div', 'steps-row steps-tickets', null, body); tickets.setAttribute('role', 'group'); tickets.setAttribute('aria-label', 'Tickets');
        el('span', 'steps-row-label', 'Tickets', tickets);
        var ticketItems = el('span', 'steps-row-items', null, tickets);
        stepLive.tickets.forEach(function(ticket){
          var item = el('span', 'steps-ticket', null, ticketItems); item.setAttribute('data-ticket', ticket.key);
          if (ticket.url){ var a = el('a', 'steps-ticket-key', ticket.key, item); a.href = ticket.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
          else el('span', 'steps-ticket-key', ticket.key, item);
          if (ticket.title){ var name = el('span', 'steps-ticket-title', ticket.title, item); name.title = ticket.title; }
          sequenceLiveMark(el('span', 'dv-live-state-pill steps-ticket-state', ticket.label, item), ticket.state);
        });
      }
      if (stepLive && stepLive.metrics.length){
        var metricRow = el('div', 'steps-row steps-metrics', null, body); metricRow.setAttribute('role', 'group'); metricRow.setAttribute('aria-label', 'Metrics');
        el('span', 'steps-row-label', 'Metrics', metricRow);
        var metricItems = el('span', 'steps-row-items', null, metricRow);
        stepLive.metrics.forEach(function(group){
          var item = el('span', 'steps-metric', null, metricItems); item.setAttribute('data-carrier', group.id);
          el('b', 'steps-metric-name', group.name + ':', item);
          el('span', 'steps-metric-values', ' ' + group.rows.map(function(r){ return r.label + ' ' + r.text; }).join(' · ') + ' ', item);
          var chip = el('span', 'seq-verdict', group.verdictLabel, item);
          chip.setAttribute('data-verdict', group.verdict || 'none'); chip.setAttribute('data-proof-bucket', group.bucket);
          if (SEQUENCE_SEAL_GLYPHS[group.seal]) chip.setAttribute('data-glyph', SEQUENCE_SEAL_GLYPHS[group.seal]);
        });
      }
      if (step.text){ var text = el('div', 'steps-text', null, body); text.innerHTML = proseMarkup(step.text); }
      if (step.codeRefs.length){
        var code = el('div', 'steps-code', null, body);
        step.codeRefs.forEach(function(ref){
          var row = el('div', 'steps-code-ref', null, code), label = 'Code · ' + sequenceCodeRefText(ref);
          if (ref.url){ var a = el('a', null, label + ' ↗', row); a.href = ref.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
          else el('span', 'steps-code-plain', label, row);
          if (ref.purpose) el('span', 'steps-code-purpose', ' — ' + ref.purpose, row);
        });
      }
      if (step.link){
        var source = el('div', 'steps-source', null, body);
        if (step.link.url){ var s = el('a', null, 'source ↗', source); s.href = step.link.url; s.target = '_blank'; s.rel = 'noopener noreferrer'; }
        else el('span', 'steps-source-plain', 'Source: ' + step.link.text, source);
      }
      if (!body.childNodes.length) body.remove();
    });
  });
  var gen = 0;
  copy.addEventListener('click', function(){
    var text = sequenceStepsMarkdown(model, protos, status), mine = ++gen;
    function done(){ if (mine === gen) copyStatus.textContent = 'Copied as Markdown.'; }
    function fallback(){ if (mine !== gen) return; if (fallbackCopy(win, text, copy)) done(); else copyStatus.textContent = 'Copy failed. Select the text shown and copy it.'; }
    try {
      if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) win.navigator.clipboard.writeText(text).then(done, fallback);
      else fallback();
    } catch (ex){ fallback(); }
  });
  return wrap;
}

/* The per-section switch and the two views. opts: {diagram, heading, protos, skin, prefix,
   linkOptions, memory, prose, stepper, panels, boardSize, viewport, sectionVisible}. */
function createSectionShowViews(box, opts){
  var d = opts.diagram, memory = opts.memory || {}, destroyed = false;
  var paths = diagramPathList(d), mode = 'diagram', pathId = null, wiring = null;
  if (SEQUENCE_VIEW_CHOICES.some(function(c){ return c[0] === memory.mode; })) mode = memory.mode;
  if (memory.pathId && paths.some(function(p){ return p.id === memory.pathId; })) pathId = memory.pathId;
  function el(tag, cls, text, parent){ var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; if (parent) parent.appendChild(n); return n; }
  var group = el('div', 'section-show-group'); group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Show');
  el('span', 'section-show-caption', 'Show', group);
  var buttons = {};
  SEQUENCE_VIEW_CHOICES.forEach(function(choice){
    var b = el('button', 'mbtn section-show-choice', null, group); b.type = 'button'; buttons[choice[0]] = b;
    b.setAttribute('data-show-view', choice[0]);
    el('span', 'section-show-icon', choice[2], b).setAttribute('aria-hidden', 'true');
    el('span', 'section-show-label', choice[1], b);
    b.addEventListener('click', function(){ setMode(choice[0]); });
  });
  var row = el('div', 'section-show');row.appendChild(group);
  var alt = el('div', 'section-alt'); alt.hidden = true;
  var body = el('div', 'section-alt-body', null, alt);
  /* #1479: the Status legend (and the Metrics note) above the views on a status board. */
  var legendHost = el('div', 'seq-status-host', null, body); legendHost.hidden = true;
  var pathGroup = null, pathButtons = {};
  if (paths.length > 1){
    pathGroup = el('div', 'section-paths', null, body); pathGroup.setAttribute('role', 'group'); pathGroup.setAttribute('aria-label', 'Paths');
    el('span', 'section-show-caption', 'Paths', pathGroup);
    [{id:null, label:'All paths'}].concat(paths).forEach(function(p){
      var b = el('button', 'mbtn', p.label, pathGroup); b.type = 'button'; pathButtons[p.id == null ? '' : p.id] = b;
      b.addEventListener('click', function(){ pathId = p.id; remember(); paintPaths(); render(); });
    });
  }
  /* #1480 Zoom: Zoom out, Fit, 100%, Zoom in and the percentage; Sequence only. */
  var zoomRow = el('div', 'seq-zoom', null, body); zoomRow.setAttribute('role', 'group'); zoomRow.setAttribute('aria-label', 'Zoom'); zoomRow.hidden = true;
  el('span', 'section-show-caption', 'Zoom', zoomRow);
  function zoomButton(text, name, action){
    var b = el('button', 'mbtn', text, zoomRow); b.type = 'button';
    if (name) b.setAttribute('aria-label', name);
    b.addEventListener('click', action); return b;
  }
  var scale = null, lastRoom = 0;
  zoomButton('−', 'Zoom out', function(){ setZoom(sequenceZoomStep(scale || 1, -1)); });
  var fitButton = zoomButton('Fit', null, function(){ setZoom(null); });
  zoomButton('100%', null, function(){ setZoom(1); });
  zoomButton('+', 'Zoom in', function(){ setZoom(sequenceZoomStep(scale || 1, 1)); });
  var zoomValue = el('span', 'seq-zoom-value', '', zoomRow);
  /* #1487 "Show detail text": reader state only (kept in memory with the zoom), off by default. */
  el('span', 'seq-zoom-sep', null, zoomRow).setAttribute('aria-hidden', 'true');
  var detail = memory.detail === true;
  var detailButton = el('button', 'mbtn seq-detail-switch', 'Show detail text', zoomRow); detailButton.type = 'button';
  detailButton.addEventListener('click', function(){ detail = !detail; remember(); paintDetail(); render(); });
  function paintDetail(){ detailButton.setAttribute('aria-pressed', String(detail)); }
  paintDetail();
  var viewHost = el('div', 'section-alt-view', null, body);
  var shell = box.querySelector('.section-viewport');
  if (shell && shell.parentNode){ shell.parentNode.insertBefore(row, shell); shell.parentNode.insertBefore(alt, shell); }
  else { box.appendChild(row); box.appendChild(alt); }
  var float = el('div', 'section-show-float');
  var exploreAlt = el('div', 'explore-alt'); exploreAlt.hidden = true;
  var exploreSwitch = el('div', 'explore-alt-switch', null, exploreAlt);
  el('h3', 'section-alt-heading', opts.heading || '', exploreAlt);
  var notes = el('div', 'section-alt-notes', null, exploreAlt);
  function explore(){ return !!(opts.viewport && opts.viewport.isExplore && opts.viewport.isExplore()); }
  function stage(){ return opts.viewport && opts.viewport.stage ? opts.viewport.stage() : null; }
  function remember(){ memory.mode = mode; memory.pathId = pathId; memory.zoom = zoom; memory.detail = detail; announce(); }
  var zoom = typeof memory.zoom === 'number' ? memory.zoom : null;
  function applyZoom(){
    var view = mode === 'sequence' ? viewHost.querySelector('.sequence-view') : null;
    fitButton.setAttribute('aria-pressed', String(zoom == null));
    var used = applySequenceZoom(view, zoom);
    if (used == null) return;
    scale = used; lastRoom = view.clientWidth;
    zoomValue.textContent = Math.round(used * 100) + '%';
  }
  function setZoom(next){ zoom = next; remember(); applyZoom(); }
  /* Fit follows the view's width (window resize, Explore stage, a hidden view shown). */
  var resize = typeof ResizeObserver === 'function' ? new ResizeObserver(function(){
    var view = mode === 'sequence' ? viewHost.querySelector('.sequence-view') : null;
    if (view && view.clientWidth && view.clientWidth !== lastRoom) applyZoom();
  }) : null;
  if (resize) resize.observe(viewHost);
  function paintPaths(){ Object.keys(pathButtons).forEach(function(id){ pathButtons[id].setAttribute('aria-pressed', String((pathId || '') === id)); }); }
  function paintButtons(){ SEQUENCE_VIEW_CHOICES.forEach(function(c){ buttons[c[0]].setAttribute('aria-pressed', String(mode === c[0])); }); }
  /* #1479: the board's live status from the page's live-status controller, which is built after
     the sections: it connects through liveStatusWhenReady, and each of its changes redraws the
     shown view when what the views show has changed. */
  var liveController = null, offLive = null, statusKey = 'null';
  function liveStatusNow(){
    var api = liveController || (typeof liveStatusControllerFor === 'function' ? liveStatusControllerFor(box) : null);
    return api && typeof api.viewStatus === 'function' ? api.viewStatus(box, d) : null;
  }
  function statusChanged(){ if (!destroyed && mode !== 'diagram' && JSON.stringify(liveStatusNow()) !== statusKey) render(); }
  var offPending = typeof liveStatusWhenReady === 'function' ? liveStatusWhenReady(box, function(api){
    if (destroyed || api === liveController || !api || typeof api.onChange !== 'function') return;
    if (offLive) offLive();
    liveController = api; offLive = api.onChange(statusChanged); statusChanged();
  }) : null;
  /* #1490 the legend row is built off the page and swapped in with one replaceChildren, so the
     legend host is never empty while liveStatusInk's getComputedStyle lays out the page. */
  function paintLegend(status){
    legendHost.hidden = !status;
    if (!status){ legendHost.replaceChildren(); return; }
    var row = el('div', 'seq-status-legend');
    if (status.live){
      row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Status');
      el('span', 'section-show-caption', 'Status', row);
      LIVE_STATUS_STATES.forEach(function(state){ sequenceLiveMark(el('span', 'dv-live-state-pill seq-status-pill', status.labels[state], row), state); });
    }
    if (status.metrics) el('span', 'seq-status-metrics', 'Metrics · ' + status.metrics.window + ' window', row);
    legendHost.replaceChildren(row); sequenceLiveInk(legendHost);
  }
  /* #1490 the reader's scroll (the page in Standard, .explore-alt in Explore) is kept: build()
     makes the new view off the page while the old one (or the diagram) is still shown, and show()
     swaps it in with one replaceChildren and paints the legend after. The views area is never
     empty or hidden-and-empty while the browser lays out the page (liveStatusInk reads computed
     styles), so the page never gets shorter than the scroll position. */
  function build(){
    var status = mode === 'diagram' ? null : liveStatusNow();
    if (mode === 'diagram') return {status:null, view:null};
    var model = sequenceModel(d, {pathId:pathId});
    var view = mode === 'sequence' ? createSequenceDiagram(model, d, opts.protos, opts.skin, opts.linkOptions, status, detail)
      : createStepsList(model, d, opts.protos, opts.skin, opts.linkOptions, status);
    return {status:status, view:view};
  }
  function render(){ show(build()); }
  function show(built){
    if (wiring){ wiring.destroy(); wiring = null; }
    var status = built.status, view = built.view;
    statusKey = JSON.stringify(status);
    if (!view){ viewHost.replaceChildren(); paintLegend(status); return; }
    viewHost.replaceChildren(view); sequenceLiveInk(view); paintLegend(status);
    wiring = wireNodeReferences(viewHost, view, d, opts.prefix + '-' + mode, opts.linkOptions);
    zoomRow.hidden = mode !== 'sequence'; lastRoom = 0;
    if (mode === 'sequence') applyZoom();
    /* #1487 the detail items' heights change when the web fonts arrive: place them again. */
    if (mode === 'sequence' && detail && document.fonts && document.fonts.ready) document.fonts.ready.then(function(){ if (!destroyed && viewHost.contains(view)) applyZoom(); });
  }
  /* Where the switch and the views sit: Standard (a row under the section text, the views
     in place of the section viewport) or Explore (a card on the stage, the views on a page
     covering the stage). Explore content is hidden with visibility, so its camera, windows
     and scroll positions are kept exactly. */
  /* #1490 move a node only when its host changes. Re-appending the Show group removed the
     focused Show button for a moment, and the browser laid out the page right then, with the
     diagram already hidden and the new view not yet in: the page was short and the scroll went
     to the top. When the group must move (Explore card ↔ page switch), place() returns focus to
     the button the reader pressed, without scrolling. */
  function moveTo(node, host){ if (node.parentNode !== host) host.appendChild(node); }
  function place(){
    if (destroyed) return;
    var active = document.activeElement, focused = active && group.contains(active) ? active : null;
    var on = mode !== 'diagram', ex = explore(), st = ex ? stage() : null;
    box.classList.toggle('section-showing-alt', on && !ex);
    if (shell) shell.classList.toggle('explore-showing-alt', on && ex);
    /* The reader's Zoom and Fit (top bar) are hidden while Sequence/Steps cover the Explore stage. */
    var nav = box.closest('.has-document-navigation');
    if (nav) nav.classList.toggle('explore-alt-active', on && ex);
    if (ex && st){
      row.hidden = true; alt.hidden = true;
      if (on){
        moveTo(group, exploreSwitch); moveTo(body, exploreAlt); float.remove();
        notes.replaceChildren(); var prose = opts.prose && opts.prose.proseEl;
        if (prose){ var copy = prose.cloneNode(true); copy.removeAttribute('id'); copy.hidden = false; Array.prototype.forEach.call(copy.querySelectorAll('[id]'), function(n){ n.removeAttribute('id'); }); notes.appendChild(copy); }
        notes.hidden = !prose;
        if (exploreAlt.parentNode !== st) st.appendChild(exploreAlt);
        exploreAlt.hidden = false;
      } else {
        moveTo(group, float);
        /* #1491 Explore keeps its first view (and Fit) below this card. */
        if (float.parentNode !== st){ st.appendChild(float); if (opts.viewport.showCardChanged) opts.viewport.showCardChanged(); }
        exploreAlt.hidden = true; moveTo(body, alt);
      }
    } else {
      row.hidden = false; moveTo(group, row); moveTo(body, alt); float.remove(); exploreAlt.remove(); exploreAlt.hidden = true;
      alt.hidden = !on;
    }
    if (focused && focused.isConnected && document.activeElement !== focused){ try { focused.focus({preventScroll:true}); } catch (ex) {} }
  }
  /* Leaving Diagram, in two parts (#1490): the board's camera is saved while the diagram is
     still shown (suspendBoard), and the step player and panels stop after the new view is in the
     page (quietDiagram), so nothing lays out the page while it is short. */
  function suspendBoard(){ if (!explore() && opts.boardSize && opts.boardSize.suspend) opts.boardSize.suspend(); }
  function quietDiagram(){
    if (opts.stepper){ opts.stepper.pause(); opts.stepper.onHide(); }
    if (opts.panels) opts.panels.setActive(false);
  }
  function leaveDiagram(){ quietDiagram(); suspendBoard(); }
  function enterDiagram(){
    if (!explore() && opts.boardSize && opts.boardSize.resume) opts.boardSize.resume();
    var visible = !opts.sectionVisible || opts.sectionVisible();
    if (visible && opts.stepper) opts.stepper.onShow();
    if (visible && opts.panels) opts.panels.setActive(true);
  }
  function setMode(next){
    if (destroyed || next === mode) return;
    var was = mode; mode = next; remember();
    /* #1490 the view is built while the diagram (or the old view) is still shown, and swapped in
       right after place() hides it, with no layout read in between. */
    var built = build();
    if (was === 'diagram') suspendBoard();
    paintButtons(); place(); show(built);
    if (was === 'diagram') quietDiagram();
    if (next === 'diagram') enterDiagram();
  }
  function changed(){ place(); }
  if (shell) shell.addEventListener('dv:explorechange', changed);
  paintButtons(); paintPaths(); place();
  if (mode !== 'diagram'){ leaveDiagram(); render(); }
  /* #1493 The reader state from outside, for the compare view that keeps its two sides
     together: state() reads it; setState() sets it without announcing it (no copy back). A
     path this diagram lacks gives All paths. Every reader change (remember) is announced
     once, after it is drawn, as a bubbling section-show-change on the section. */
  var quiet = false, announcing = false;
  function state(){ return {mode:mode, pathId:pathId, detail:detail, zoom:zoom}; }
  function announce(){
    if (quiet || announcing || destroyed || typeof CustomEvent !== 'function') return;
    announcing = true;
    Promise.resolve().then(function(){
      announcing = false;
      if (!destroyed) box.dispatchEvent(new CustomEvent('section-show-change', {bubbles:true, detail:state()}));
    });
  }
  function setState(next){
    if (destroyed || !next) return;
    quiet = true;
    try {
      var redraw = false, rezoom = false;
      if ('pathId' in next){
        var id = next.pathId != null && paths.some(function(p){ return p.id === next.pathId; }) ? next.pathId : null;
        if (id !== pathId){ pathId = id; paintPaths(); redraw = true; }
      }
      if ('detail' in next && (next.detail === true) !== detail){ detail = next.detail === true; paintDetail(); redraw = true; }
      if ('zoom' in next){
        var z = typeof next.zoom === 'number' && next.zoom > 0 ? next.zoom : null;
        if (z !== zoom){ zoom = z; rezoom = true; }
      }
      remember();
      var nextMode = SEQUENCE_VIEW_CHOICES.some(function(c){ return c[0] === next.mode; }) ? next.mode : mode;
      if (nextMode !== mode) setMode(nextMode);
      else if (redraw && mode !== 'diagram') render();
      else if (rezoom) applyZoom();
    } finally { quiet = false; }
  }
  return {
    active:function(){ return mode !== 'diagram'; },
    mode:function(){ return mode; },
    state:state,
    setState:setState,
    destroy:function(){
      destroyed = true; if (wiring) wiring.destroy(); if (resize) resize.disconnect();
      if (offPending) offPending(); if (offLive) offLive();
      if (shell) shell.removeEventListener('dv:explorechange', changed);
      row.remove(); alt.remove(); float.remove(); exploreAlt.remove();
      box.classList.remove('section-showing-alt'); if (shell) shell.classList.remove('explore-showing-alt');
      var nav = box.closest('.has-document-navigation'); if (nav && mode !== 'diagram') nav.classList.remove('explore-alt-active');
    }
  };
}
