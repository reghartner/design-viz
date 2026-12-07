/* Authored placement, runtime evidence. No ticket status is folded into the spec. */
// #1371: the panel mount, shared with the Status controls panel (panels/types/status-controls.js).
var liveStatusPanelMount=null,liveStatusPanelVisibility=null;
(function(){
  var LIVE_SAMPLE=[["BE-67", "Build the notification service", "Riley"], ["BE-68", "Accept firmware events over HTTPS", "Riley"], ["FW-45", "Deliver firmware events", "Sam"], ["FW-46", "Integrate hardware interrupts", "Sam"], ["HW-123", "Debounce the doorbell button", "Alex"], ["HW-124", "Stabilize the hardware event signal", "Alex"], ["UX-89", "Show resident notifications", "Morgan"], ["UX-90", "Alert sound setting", "Morgan"]];
  var states=['todo','active','testing','done','blocked','missing'];
  var logValueLists=0;
  var ticketStateOrder=['blocked','missing','active','testing','todo','done'];
  var ticketCollator=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
  function ticketText(value){return String(value == null?'':value).trim();}
  function ticketCompareText(a,b){
    var left=ticketText(a),right=ticketText(b);
    return left && right?ticketCollator.compare(left,right):left? -1:right?1:0;
  }
  function sortedTickets(tickets,sort){
    if(!sort)return tickets;
    return tickets.slice().sort(function(a,b){
      var diff=0,field=sort.field;
      if(field==='state'){
        var left=ticketStateOrder.indexOf(a.state),right=ticketStateOrder.indexOf(b.state);
        diff=(left<0?ticketStateOrder.length:left)-(right<0?ticketStateOrder.length:right);
        if(left<0 || right<0){if(left<0 && right<0)diff=0;else return diff;}
      }else{
        var leftText=field==='title' && a.title==='—'?'':field==='owner' && a.owner==='Unassigned'?'':a[field];
        var rightText=field==='title' && b.title==='—'?'':field==='owner' && b.owner==='Unassigned'?'':b[field];
        diff=ticketCompareText(leftText,rightText);
        if(!ticketText(leftText) || !ticketText(rightText))return diff || ticketCompareText(a.key,b.key);
      }
      return (sort.direction==='descending'?-diff:diff) || ticketCompareText(a.key,b.key) || (a.key<b.key?-1:a.key>b.key?1:0);
    });
  }
  function empty(){return {};}
  function sampleHTML(sample){
    return '<div class="dv-live-head"><span class="dv-live-note">Day 12 — delivery complete</span></div>'+
      '<div class="dv-live-panel-body"><div class="dv-live-epic"><div class="dv-live-completion">11/11 carriers done</div><div class="dv-live-epic-main"><span class="dv-live-epic-key">DOOR-100</span> <span class="dv-live-epic-title">Connected doorbell delivery</span> <span class="dv-live-state-pill dv-live-epic-state">done</span><div class="dv-live-epic-progress">8 of 8 stories done · 7 of 8 epic stories on diagram</div><div class="dv-live-epic-counts">Ready to demo</div></div></div>'+
      '<h3>Tickets</h3><div class="dv-live-tickets-tools"><button type="button" class="tbtn dv-live-not-on-diagram-first" aria-pressed="false">Not on diagram first (1)</button></div><div class="dv-live-tickets-scroll"><table class="dv-live-tickets"><thead><tr><th>Key</th><th>Title</th><th>State</th><th>Owner</th><th>Depends on</th><th>PRs</th></tr></thead><tbody>'+
      sample.map(function(row){return '<tr class="dv-live-ticket-row"><td class="dv-live-ticket-key">'+esc(row.key)+(row.key==='UX-90'?'<div class="dv-live-coverage"><span class="dv-live-coverage-tag">NOT ON DIAGRAM</span></div>':'')+'</td><td class="dv-live-ticket-title">'+esc(row.title)+'</td><td>done</td><td class="dv-live-ticket-owner">'+esc(row.owner)+'</td><td class="dv-live-ticket-depends">'+(row.key==='FW-46'?'<span class="dv-live-dep dv-live-dep-done" data-tone="done"><span class="dv-live-dep-icon" data-icon="check"></span><span class="dv-live-dep-key">HW-124</span> <span class="dv-live-state-pill">done</span></span>':'')+'</td><td class="dv-live-ticket-prs">1 merged</td></tr>';}).join('')+'</tbody></table></div><h3>Blockers and dependency chains</h3><p>None</p><h3>Activity</h3></div>';
  }
  /* #1371: `role` 'controls' mounts the Status controls panel: the shared header's view controls (mode, Env, Metrics,
     Refresh now, Live | Over time and the day row) and the connection lines. The Status panel (role 'status') leaves
     those out while a Status controls panel of the same controller is shown (controlsElsewhere); Edit stays here. */
  var controlPanels=[],statusPanels=[];
  // Shown: in the page, with no hidden ancestor (across shadow roots) and, where layout exists, a box on screen.
  // A step or "visible": false hides a Standard panel with .panel-step-hidden (visibility:hidden, an inert body); Explore and
  // Views use the hidden attribute or display:none.
  function panelShown(node){
    if(!node || node.isConnected===false)return false;
    for(var at=node;at;at=at.parentNode || at.host || null){
      if(at.hidden || at.inert || at.classList && typeof at.classList.contains==='function' && at.classList.contains('panel-step-hidden'))return false;
    }
    var view=node.ownerDocument && node.ownerDocument.defaultView,style=view && typeof view.getComputedStyle==='function' && typeof node.getClientRects==='function'?view.getComputedStyle(node):null;
    if(style && style.visibility==='hidden')return false;
    return typeof node.getClientRects!=='function' || node.getClientRects().length>0;
  }
  // The control a reader is on, by what it does (its controller method and argument), else its class.
  function controlKey(node){return node && node._liveMethod?node._liveMethod+'|'+JSON.stringify(node._liveArgument):node && node.className || '';}
  function focusedIn(entries){
    var at=null;entries.some(function(p){var root=p.host.getRootNode && p.host.getRootNode(),doc=p.host.ownerDocument || (typeof document!=='undefined'?document:null);at=root && root.activeElement!==undefined && root!==p.host?root.activeElement:doc && doc.activeElement;return !!at;});
    return at && entries.some(function(p){return p.host.contains(at);})?at:null;
  }
  /* Repaint the Status panels of `api`. #1371 review: when the controls move between panels while the reader is on one,
     focus goes to the same control in its new place. */
  function repaintStatus(api,leaving){
    var mine=controlPanels.concat(statusPanels).filter(function(p){return p.api()===api;}),focused=focusedIn(mine.concat(leaving || [])),key=focused && controlKey(focused);
    statusPanels.forEach(function(p){if(p.api()===api)p.repaint();});
    if(!key || panelShown(focused) && focused.isConnected!==false && mine.some(function(p){return p.host.contains(focused);}))return;
    mine.some(function(p){var match=Array.prototype.slice.call(p.host.querySelectorAll('button,input,select')).filter(function(n){return controlKey(n)===key && !n.disabled && panelShown(n);})[0];if(match && match.focus)match.focus({preventScroll:true});return !!match;});
  }
  // #1371 review: the step path (panels/shared.js setStep) calls this after it shows or hides panels.
  liveStatusPanelVisibility=function(){controlPanels.forEach(function(p){p.check();});};
  function mount(host,role){
    if(host._panelMotionCleanup)host._panelMotionCleanup();
    role=role==='controls'?'controls':'status';
    var doc=host.ownerDocument || document,live=true,offChange=null,offDestroy=null,offReady=null,api=null,epoch=0,away=false;
    // The shared renderer may have replaced its shell since our previous mount.
    if(!host._liveChildren || !host.querySelector('.dv-status-header')){host.replaceChildren();host._liveChildren=Object.create(null);}
    function controlsElsewhere(){return role==='status' && !!api && controlPanels.some(function(p){return p.api()===api && panelShown(p.host);});}
    function el(parent,tag,key,cls,text){
      var children=parent._liveChildren || (parent._liveChildren=Object.create(null)),node=children[key];
      if(node && node.tagName.toLowerCase()!==tag){node.remove();node=null;}
      if(!node){node=children[key]=['svg','circle','polyline','line','title','path'].indexOf(tag)>=0?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag);parent.appendChild(node);}
      if(parent._liveOrderEpoch!==epoch){parent._liveOrderEpoch=epoch;parent._livePosition=0;}
      var position=parent._livePosition++;
      if(parent.children[position]!==node)parent.insertBefore(node,parent.children[position] || null);
      node._liveEpoch=epoch;
      if(['svg','circle','polyline','line','title','path'].indexOf(tag)>=0)node.setAttribute('class',cls || '');else node.className=cls || '';
      if(text!=null && node.textContent!==String(text))node.textContent=String(text);
      return node;
    }
    function sweep(parent){Object.keys(parent._liveChildren || {}).forEach(function(key){var node=parent._liveChildren[key];if(node._liveEpoch!==epoch){node.remove();delete parent._liveChildren[key];}else sweep(node);});}
    // Header buttons wear `tbtn`, the reader's per-theme button look shared with the section's Play and Present buttons (#863).
    function button(parent,key,cls,text,method){
      var node=el(parent,'button',key,cls+' tbtn',text);node.type='button';node._liveMethod=method;
      if(!node._liveClick){node._liveClick=function(){var owner=host._livePanelApi;if(owner && !node.disabled && node.getAttribute('aria-disabled')!=='true')owner[node._liveMethod](node._liveArgument);};node.addEventListener('click',node._liveClick);}
      return node;
    }
    function inert(node,on){if(on)node.setAttribute('aria-disabled','true');else node.removeAttribute('aria-disabled');}
    // The focused element where this panel lives: the viewer renders inside a shadow root, whose document reports only its host.
    function activeElement(){var root=host.getRootNode && host.getRootNode();return root && root!==host && root.activeElement!==undefined?root.activeElement:doc.activeElement;}
    function shown(node){for(var at=node;at && at!==host;at=at.parentNode)if(at.hidden)return false;return !!node && node.isConnected!==false && !node.disabled;}
    /* #1253: keyboard focus after a control hides itself. A history load started from Over time ends on the day
       slider; an edit control hands focus to the first shown control the controller names (takeFocus). */
    function settleFocus(value){
      var over=value && value.overTime,loading=!!(over && over.loading),controls=host._liveFocusControls || {};
      if(host._liveOverLoading && !loading && over && over.active){var slider=host.querySelector('input.dv-live-over-time-slider');if(slider && activeElement()===controls.overTime)slider.focus({preventScroll:true});}
      host._liveOverLoading=loading;
      if(role==='controls')return;
      // A panel not in the page yet (a re-render still building) leaves the hand-off to the next paint. Focus moves
      // only while it is still on the pressed control (or another edit control) or nowhere (the body, or a removed
      // element after a re-render); a reader who moved on keeps their place. The edit notice is the last resort,
      // so a read-only answer is read out instead of leaving focus on the body.
      var names=api && typeof api.takeFocus==='function' && host.isConnected!==false?api.takeFocus():null;
      if(!names)return;
      var now=activeElement(),idle=!now || now===doc.body || now===doc.documentElement || now.isConnected===false || ['edit','save','discard','done'].some(function(name){return controls[name]===now;});
      var next=idle && names.concat(['notice']).map(function(name){return controls[name];}).filter(shown)[0];
      if(next)next.focus({preventScroll:true});
    }
    // One keyed icon per URL: GitHub evidence (#756) and a plain authored link share the node, so a URL that gains evidence keeps its identity.
    function prLink(parent,pr){return liveStatusPRDecorate(el(parent,'a',typeof pr==='string'?pr:pr.url,'nbacklink dv-live-pr-link',null),pr);}
    // One bounded control per upstream (#765): icon (hand while unfinished, alarm when blocked or missing,
    // green check when done), key, state pill. No source line; an authored reason rides the tooltip.
    // Click focuses the upstream row.
    function depButton(parent,key,dep){
      var node=el(parent,'button',key,'dv-live-dep'+(dep.tone==='red'?' dv-live-dep-red':dep.tone==='done'?' dv-live-dep-done':''));node.type='button';node.setAttribute('data-live-dep-for',dep.key);node.setAttribute('data-tone',dep.tone);
      if(dep.reason)node.setAttribute('title',dep.reason);else node.removeAttribute('title');
      node.setAttribute('aria-label',dep.key+' · '+dep.state+(dep.tone==='red'?' · blocked upstream':dep.tone==='grey'?' · upstream not done':dep.tone==='done'?' · upstream done':'')+(dep.reason?' · '+dep.reason:''));
      var icon=dep.tone==='red'?'alarm':dep.tone==='grey'?'hand':dep.tone==='done'?'check':null;
      var glyph=el(node,'span','icon','dv-live-dep-icon');if(icon){if(glyph.getAttribute('data-icon')!==icon){glyph.innerHTML=FlowIcons.render(icon,{className:'dv-live-dep-glyph',monochrome:true});glyph.setAttribute('data-icon',icon);}}else{glyph.innerHTML='';glyph.removeAttribute('data-icon');}glyph.hidden=!icon;
      el(node,'span','key','dv-live-dep-key',dep.key);el(node,'span','state','dv-live-state-pill'+(states.indexOf(dep.state)>=0?' dv-live-'+dep.state:''),dep.state);
      if(!node._liveClick){node._liveClick=function(){var table=host.querySelector('table.dv-live-tickets'),row=table && table.querySelector('tr[data-live-ticket="'+node.getAttribute('data-live-dep-for')+'"]'),keyCell=row && row.querySelector('.dv-live-ticket-key'),target=keyCell && (keyCell.querySelector('a') || keyCell);if(target && target.focus){target.focus({preventScroll:true});if(row.scrollIntoView)row.scrollIntoView({block:'nearest',inline:'nearest'});if(target.scrollIntoView)target.scrollIntoView({block:'nearest',inline:'nearest'});}};node.addEventListener('click',node._liveClick);}
      return node;
    }
    function link(parent,key,label,url){var node=el(parent,url?'a':'span',key,'nbacklink',label);
      if(url){node.setAttribute('href',url);node.setAttribute('target','_blank');node.setAttribute('rel','noopener noreferrer');}else node.removeAttribute('href');return node;}
    var proofLabels={proven:'proven',degraded:'degraded',error:'error',unproven:'unproven',liveEarly:'live early',neutral:'unclassified',unbound:'unbound'};
    // #1404 tracking.endToEndMetrics: counted carriers only; no live early, and the neutral rest split in two.
    var endToEndLabels={proven:'proven',degraded:'degraded',error:'error',unproven:'unproven',unmeasured:'not measured',uncounted:'not counted (no limit)',unbound:'unbound'};
    function proofBox(body,proof){
      var box=el(body,'div','proof','dv-live-proof'),ring=el(box,'div','ring','dv-live-completion');
      box.setAttribute('data-proof-bound',proof.counts.bound);box.setAttribute('data-proof-unbound',proof.counts.unbound);
      var svg=el(ring,'svg','svg','');svg.setAttribute('viewBox','0 0 44 44');svg.setAttribute('aria-hidden','true');
      [{key:'track'}].concat(proof.arcs).forEach(function(arc){
        var circle=el(svg,'circle',arc.key,arc.key==='track'?'dv-live-ring-track':'dv-live-proof-arc');
        circle.setAttribute('cx','22');circle.setAttribute('cy','22');circle.setAttribute('r','18');circle.setAttribute('pathLength','100');
        if(arc.key!=='track'){circle.setAttribute('data-proof-bucket',arc.key);if(proof.states && proof.states[arc.key])circle.setAttribute('data-metric-state',proof.states[arc.key]);circle.setAttribute('stroke-dasharray',arc.size+' 100');circle.setAttribute('stroke-dashoffset',-arc.offset);}
      });
      el(ring,'strong','count','dv-live-proof-ratio',proof.endToEnd?proof.counts.proven+'/'+proof.counts.counted+' proven':proof.counts.proven+'/'+proof.counts.bound+' bound proven');
      var main=el(box,'div','main','dv-live-epic-main');el(main,'h3','heading','','Proof');
      if(proof.endToEnd)el(main,'p','headline','dv-live-proof-headline',proof.endToEnd.headline || 'Nothing claimed').setAttribute('data-complete',String(proof.endToEnd.complete));
      var labels=proof.endToEnd?endToEndLabels:proofLabels;
      var pills=el(main,'div','pills','dv-live-proof-pills');Object.keys(labels).forEach(function(key){
        // #1201: the error chip shows only when an error signal is outside its limit.
        if(key==='error' && !proof.counts.error)return;
        var pill=el(pills,'span',key,'dv-live-state-pill dv-live-proof-pill',proof.counts[key]+' '+labels[key]);pill.setAttribute('data-proof-bucket',key);
        // #1199: a chip wears the metric-card state of the verdicts it counts (shared CSS in style.core.css).
        if(proof.states && proof.states[key])pill.setAttribute('data-metric-state',proof.states[key]);else pill.removeAttribute('data-metric-state');
      });
      el(main,'p','sentence','dv-live-proof-sentence',proof.sentence);el(main,'p','predicate','dv-live-proof-predicate',proof.predicate);
    }
    function proofTable(body,proof){
      el(body,'h3','proof-heading','','Proof table');
      var scroll=el(body,'div','proof-scroll','dv-live-tickets-scroll'),table=el(scroll,'table','proof-table','dv-live-tickets dv-live-proof-table');table.setAttribute('aria-label','Proof');
      var headings=el(el(table,'thead','head',''),'tr','row','');
      // #1404: end-to-end metrics Proof has no ticket input, so no Jira or Since Done column.
      var e2e=!!proof.endToEnd;
      (e2e?['Carrier',proof.window+' window','Signals','Verdict','Link']:['Carrier','Jira',proof.window+' window','Signals','Since Done','Verdict','Link']).forEach(function(label,i){el(headings,'th',String(i),'',label).setAttribute('scope','col');});
      var rows=el(table,'tbody','rows','');proof.rows.forEach(function(item){
        var row=el(rows,'tr',item.id,'dv-live-proof-row');row.setAttribute('data-loading',item.initialLoading?'true':'false');row.setAttribute('data-proof-carrier',item.id);row.setAttribute('data-verdict',item.verdict || 'unobserved');row.setAttribute('data-telemetry',item.telemetry);
        var carrier=el(row,'td','carrier','');el(carrier,'strong','title','',item.title);el(carrier,'div','identity','dv-live-proof-detail',item.id+' · '+item.kind);
        if(!e2e)el(row,'td','jira','',item.tickets.length?item.tickets.join(', ')+' · '+item.jira:'No tickets');
        var chart=el(row,'td','chart','dv-live-proof-chart');
        if(item.chart.points.length || item.chart.markers.length){
          var svg=el(chart,'svg','svg','dv-live-proof-sparkline');svg.setAttribute('viewBox','0 0 100 32');svg.setAttribute('role','img');svg.setAttribute('aria-label',proof.window+' window: '+item.chart.points.length+' observed points');
          if(item.chart.line){var line=el(svg,'polyline','series','dv-live-proof-series');line.setAttribute('points',item.chart.line);}
          item.chart.points.forEach(function(point,i){var dot=el(svg,'circle','point-'+i,'dv-live-proof-point');dot.setAttribute('cx',point.x);dot.setAttribute('cy',point.y);dot.setAttribute('r','1.8');});
          item.chart.markers.forEach(function(marker,i){var tick=el(svg,'line','marker-'+i,'dv-live-proof-marker');tick.setAttribute('x1',marker.x);tick.setAttribute('x2',marker.x);tick.setAttribute('y1','2');tick.setAttribute('y2','30');tick.setAttribute('data-kind',marker.kind);el(tick,'title','title','',marker.label);});
        }else el(chart,'span','empty','',item.chart.pending?'Loading…':'unobserved');
        var metrics=el(row,'td','signals','dv-live-proof-kpi');
        item.kpis.forEach(function(kpi){var metric=el(metrics,'div',kpi.name,'dv-live-proof-detail');el(metric,'span','value','',kpi.label+': '+kpi.text);if(kpi.url){var source=link(metric,'query',null,kpi.url);source.className='dv-live-metric-link';source.setAttribute('aria-label','Open '+kpi.label+' source query in a new tab');source.innerHTML=FlowIcons.render('external-link',{className:'dv-live-pr-icon',monochrome:true});}});
        if(!e2e)el(row,'td','since','dv-live-proof-since',item.since);
        var verdict=el(row,'td','verdict','');var pill=el(verdict,'span','pill','dv-live-state-pill dv-live-proof-pill',item.label);var bucket=TELEMETRY_SEALS[item.verdict]==='live-early'?'liveEarly':TELEMETRY_SEALS[item.verdict] || 'neutral';if(item.error)bucket='error';pill.setAttribute('data-proof-bucket',bucket);
        // #1199 review: the row pill wears the same metric state as its count chip and card.
        if(proof.states && proof.states[bucket])pill.setAttribute('data-metric-state',proof.states[bucket]);else pill.removeAttribute('data-metric-state');
        el(verdict,'div','evidence','dv-live-proof-detail',(item.initialLoading?'Loading…':item.telemetry)+(item.failing.length?' · failing: '+item.failing.join(', '):''));el(verdict,'div','predicate','dv-live-proof-predicate',item.predicate);
        var action=el(row,'td','link','');if(item.url){var anchor=link(action,'link',null,item.url);anchor.className='nbacklink dv-live-proof-link';anchor.setAttribute('aria-label','Open telemetry for '+item.title);anchor.setAttribute('title','Open telemetry for '+item.title);if(!anchor._proofIcon){anchor.innerHTML=FlowIcons.render('external-link',{className:'dv-live-pr-icon',monochrome:true});anchor._proofIcon=true;}}
      });
    }
    function logDetails(body,items){
      if(!items.length)return;
      var group=el(body,'section','log-details','dv-live-log-details');el(group,'h3','heading','','Log details');
      items.forEach(function(item){
        var config=item.config,data=item.details,box=el(group,'details',item.key,'dv-live-log-group');
        box.setAttribute('data-log-carrier',item.id);box.setAttribute('data-log-signal',item.signal);
        el(box,'summary','summary','',(config.title || 'Groups')+' · '+item.title+' · '+item.signal);
        el(box,'p','identity','dv-live-proof-detail',item.id+' · '+item.signal+(item.scope?' · '+item.scope:''));
        el(box,'p','total','dv-live-log-total','Total: '+item.total);
        if(!data || data.status==='error'){
          el(box,'p','status','dv-live-log-status',data?'Log details unavailable: '+data.error:'Log details unobserved; waiting for a successful scalar and grouped query.').setAttribute('role','status');return;
        }
        el(box,'p','range','dv-live-proof-detail',data.range.from+' → '+data.range.to);
        el(box,'p','limit','dv-live-log-status','Showing '+data.rows.length+' of '+data.returnedRows+' returned rows (display limit '+data.limit+'). These rows may not include every group; use the total above for the overall count.'+(data.textTruncated?' Long text shortened to 500 characters.':''));
        if(!data.rows.length){el(box,'p','empty','dv-live-log-empty','Query complete: no grouped rows returned.');return;}
        var scroll=el(box,'div','scroll','dv-live-log-scroll');scroll.setAttribute('tabindex','0');scroll.setAttribute('role','region');scroll.setAttribute('aria-label',(config.title || 'Log details')+' rows for '+item.id+' '+item.signal);
        var table=el(scroll,'table','table','dv-live-tickets dv-live-log-table');table.setAttribute('aria-label',item.id+' '+item.signal+' log details');table.setAttribute('data-column-table',JSON.stringify([item.id,item.signal]));table.setAttribute('data-column-keys',JSON.stringify(liveStatusLogColumnKeys(config)));table.style.minWidth=(2+(config.columns || []).length)*90+'px';
        var head=el(el(table,'thead','head',''),'tr','row','');
        [config.labelTitle || config.labelField,config.valueTitle || config.valueField].concat((config.columns || []).map(function(c){return c.label;})).forEach(function(label,i){el(head,'th',String(i),'',label).setAttribute('scope','col');});
        var rows=el(table,'tbody','rows','');data.rows.forEach(function(item,i){
          var row=el(rows,'tr',String(i),'');el(row,'td','label','',item.label);el(row,'td','value','',item.value);
          (config.columns || []).forEach(function(column,n){el(row,'td','cell-'+n,'',item.cells[n]===undefined?'(missing)':item.cells[n]);});
        });
      });
    }
    function excludedStories(body,items){
      if(!items.length)return;
      el(body,'h3','excluded-heading','','Excluded stories');
      el(body,'p','excluded-help','dv-live-suggest','Parent exclusions apply before manual tickets and displayed dependencies are added.');
      var exclusions=el(body,'ul','excluded','dv-live-excluded');exclusions.setAttribute('aria-label','Excluded stories');
      items.forEach(function(item){var row=el(exclusions,'li',item.key,'dv-live-excluded-story');row.setAttribute('data-live-excluded',item.key);
        link(row,'key',item.key,item.url);el(row,'span','title','',item.title);el(row,'span','state','dv-live-state-pill'+(states.indexOf(item.state)>=0?' dv-live-'+item.state:''),item.state);el(row,'span','reason','dv-live-excluded-reason',item.reason);
      });
    }
    host._liveSortHandler=function(field){
      var current=host._liveTicketSort;
      host._liveTicketSort={field:field,direction:current && current.field===field && current.direction==='ascending'?'descending':'ascending'};
      if(api)paint(api.snapshot());
    };
    // #1497: "Not on diagram first" is reader state beside the column sort; nothing is written to the spec.
    host._liveFirstHandler=function(){host._liveNotOnDiagramFirst=!host._liveNotOnDiagramFirst;if(api)paint(api.snapshot());};
    // #1099: find a trace from a Loki log line. A chosen line loads through the
    // form above it (connection, environment, lookback) and focuses its span.
    // #1349: one Log search dropdown lists the authored searches in order, then Type a LogQL query; only the
    // selected search's value (or the LogQL box) and Find show. Without authored searches only the LogQL box shows.
    // The results, and a load error (#1230), sit under the search that ran.
    function logLookupBody(config,box,logs,direct,atRow){
      var section=el(config,'section','logs','dv-trace-logs');section.setAttribute('aria-label','Find a trace from a log line');
      el(section,'h4','title','dv-trace-logs-title','Find a trace from a log line');
      if(!logs.available)el(section,'p','unavailable','dv-trace-logs-status',logs.note).setAttribute('role','status');
      // #1252: after adding the connector in claude.ai, Check again looks for it without a reload.
      if(logs.recheck){var again=button(section,'recheck','reader-button dv-trace-log-recheck',logs.recheck==='busy'?'Checking…':'Check again','recheckLogConnector');again.title='Look for the Grafana connector again';
        if(logs.recheck==='busy'){again.setAttribute('aria-busy','true');again.setAttribute('aria-disabled','true');}else{again.removeAttribute('aria-busy');again.removeAttribute('aria-disabled');}
        if(logs.checked)el(section,'p','checked','dv-trace-logs-status',logs.checked).setAttribute('role','status');}
      var r=logs.result,reportItem=null,findable=logs.available && !logs.busy;
      // tag 'checkbox': a checkbox followed by its label text; it sends node.checked. `search` names the box a value belongs to.
      function control(parent,key,label,tag,search){
        var check=tag==='checkbox',wrap=el(parent,'label',key+'-label',check?'dv-trace-check-label':'dv-trace-input-label');if(!check)el(wrap,'span','label','dv-trace-log-label',label);
        var node=el(wrap,check?'input':tag,key,check?'dv-trace-log-'+key:'dv-trace-input');if(check){node.type='checkbox';el(wrap,'span','label','',label);}
        node.setAttribute('aria-label',label);node.disabled=!logs.available;node._logSearch=search;
        if(!node._logChange){node._logChange=function(){var owner=host._livePanelApi;if(owner)owner.setLogLookupField({field:key,value:check?node.checked:node.value,lookup:node._logSearch});};node.addEventListener(tag==='select' || check?'change':'input',node._logChange);}
        return node;
      }
      // Enter in a value box runs its Find; in the multi-line query box it is Ctrl+Enter or Cmd+Enter.
      function onEnter(node,search,modifier){
        node._logSearch=search;node._logEnterModifier=modifier;node._logFindable=findable;
        if(!node._logEnter){node._logEnter=function(ev){
          if(ev.key!=='Enter' || ev.isComposing || node._logEnterModifier && !(ev.ctrlKey || ev.metaKey))return;
          var owner=host._livePanelApi;if(ev.preventDefault)ev.preventDefault();if(owner && node._logFindable)owner.findLogLines(node._logSearch);
        };node.addEventListener('keydown',node._logEnter);}
      }
      // The running Find stays enabled (aria-disabled, presses ignored) so it keeps keyboard focus; the others are disabled.
      function find(parent,search,name){
        var running=!!(logs.busy && r && r.lookup===search),go=button(parent,'find','reader-button dv-trace-log-find',running?'Finding…':'Find log lines','findLogLines');
        go._liveArgument=search;go.setAttribute('aria-label',(running?'Finding log lines for ':'Find log lines for ')+name);go.disabled=!findable && !running;
        if(running){go.setAttribute('aria-busy','true');go.setAttribute('aria-disabled','true');}else{go.removeAttribute('aria-busy');go.removeAttribute('aria-disabled');}
        return go;
      }
      // #1158: checked by default; Find then lists only lines with a trace ID. #1415: it shows the shown search's own state.
      var traced=control(section,'traced','Only lines with a trace ID','checkbox');if(traced.checked!==logs.form.traced)traced.checked=logs.form.traced;
      // #1141: in Over time Find searches the selected day; name it.
      if(logs.search)el(section,'p','window','dv-trace-logs-window',logs.search);
      var shown=logs.form.lookup,typedShown=shown===logs.typed || !logs.lookups.length;
      if(logs.lookups.length){
        // Choosing a search makes no call, so the dropdown stays usable while the connector is missing.
        var pick=control(section,'lookup','Log search','select');pick.disabled=false;
        logs.lookups.concat([{id:logs.typed,label:'Type a LogQL query'}]).forEach(function(o,i){var option=el(pick,'option',String(i),'',o.label);option.value=o.id;});
        if(pick.value!==shown)pick.value=shown;
      }
      logs.lookups.forEach(function(lookup){
        if(typedShown || lookup.id!==shown)return;
        var group=el(section,'div','search-'+lookup.id,'dv-trace-log-search');group.setAttribute('role','group');group.setAttribute('aria-label',lookup.label+' log search');group.setAttribute('data-log-search',lookup.id);
        var line=el(group,'div','controls','dv-trace-log-search-controls');
        if(lookup.slot){
          var value=control(line,'value',lookup.label,'input',lookup.id),typedValue=Object.prototype.hasOwnProperty.call(logs.form.values,lookup.id)?logs.form.values[lookup.id]:'';value.type='text';value.maxLength=200;value.autocomplete='off';value.spellcheck=false;value.placeholder=lookup.values.length?'Type or pick a value':'Type a value';
          if(lookup.values.length){var ids=host._logValuesIds || (host._logValuesIds=Object.create(null)),list=el(line,'datalist','values','');list.id=ids[lookup.id] || (ids[lookup.id]='dv-trace-log-values-'+(++logValueLists));lookup.values.forEach(function(v,i){el(list,'option',String(i),'').value=v;});value.setAttribute('list',list.id);}
          else value.removeAttribute('list');
          if(value.value!==typedValue)value.value=typedValue;onEnter(value,lookup.id,false);
        }
        find(line,lookup.id,lookup.label);
        results(group,lookup.id);
      });
      if(typedShown){
        var typed=el(section,'div','typed','dv-trace-log-search dv-trace-log-typed');typed.setAttribute('role','group');typed.setAttribute('aria-label','LogQL query log search');typed.setAttribute('data-log-search',logs.typed);
        var area=control(typed,'logql','LogQL log query','textarea',logs.typed);area.maxLength=2000;area.rows=3;area.spellcheck=false;area.placeholder='{env="prod"} |= "message" | field="value"';area.title='Ctrl+Enter or Cmd+Enter runs Find';
        if(area.value!==logs.form.logql)area.value=logs.form.logql;onEnter(area,logs.typed,true);
        find(el(typed,'div','actions','dv-live-controls'),logs.typed,'LogQL query');
        results(typed,logs.typed);
      }
      return reportItem;
      function results(parent,search){
        if(!r || r.lookup!==search)return;
        var text=r.error || (logs.busy?'Finding log lines…':r.note || '');
        if(text)el(parent,'p','status','dv-trace-logs-status',text).setAttribute('role','status');
        if(r.chosenNote)el(parent,'p','log-note','dv-trace-direct-status',r.chosenNote).setAttribute('role','status');
        if(!r.rows.length)return;
        // #1145 (D5): loading a line's trace moves the view to the trace's day.
        if(direct.movesDay)el(parent,'p','moves','dv-trace-logs-moves','Loading a trace moves the view to its date.');
        var rows=el(parent,'ol','results','dv-trace-log-results');rows.setAttribute('aria-label','Matching log lines');
        r.rows.forEach(function(row,i){
          var item=el(rows,'li',String(i),'dv-trace-log-row');item.setAttribute('data-chosen',String(r.chosen===i));if(atRow && r.chosen===i){reportItem=el(rows,'li','report','dv-trace-log-report');reportItem.setAttribute('role','none');}
          // #1252: local time like the trace card it loads; the UTC time is in the title.
          var stamp=el(item,'time','time','dv-trace-log-time',row.time?liveStatusReadableTime(row.time,true):'time unavailable');
          if(row.time){stamp.setAttribute('datetime',row.time);stamp.setAttribute('title',row.time.replace('T',' ').replace(/(?:\.\d+)?Z$/,' UTC'));}else{stamp.removeAttribute('datetime');stamp.removeAttribute('title');}
          el(item,'span','value','dv-trace-log-value',row.line).title=row.title;
          if(!row.traceId){el(item,'span','missing','dv-trace-log-missing',row.missing);return;}
          el(item,'code','trace','dv-trace-log-id',row.traceId);
          var load=el(item,'button','load','reader-button dv-trace-log-load tbtn','Load');load.type='button';load.setAttribute('aria-label','Load trace '+row.traceId);load._logIndex=i;load.disabled=!direct.available || direct.busy;
          if(!load._logClick){load._logClick=function(){
            var owner=host._livePanelApi;if(!owner || load.disabled)return;var request=host._directRevealRequest=(host._directRevealRequest || 0)+1;
            Promise.resolve(owner.loadLogTrace(load._logIndex)).then(function(result){
              if(!live || !result || host._livePanelApi!==owner || host._directRevealRequest!==request)return;
              // #1280 review c8: the line's span was focused and revealed by this Load; scrolling back up to the request
              // line would push it off screen. Only without a focused span does the Load reveal its request line.
              var focused=host.querySelector('.dv-trace-selected .dv-trace-span[aria-pressed="true"]'),item=focused && focused.closest('.dv-trace-span-item');
              if(item && item.getClientRects().length)revealInView(item,false,focusBox(item));else revealLoadedTrace();
            });
          };load.addEventListener('click',load._logClick);}
        });
      }
    }
    // #1173: a section's open state while a trace is shown. It lives on the panel host, keyed by the shown trace
    // ([key, traceId]), so a repaint, a re-poll or a Jira <-> Trace switch keeps what the reader opened; another trace resets it.
    // One slot for the shown trace: another trace resets it; the gap while a Load or Verify runs (no token) leaves it alone,
    // so the same trace coming back keeps the reader's choice. The search's open state is separate (#1230).
    function traceSection(details,name,token){
      var slot=host._traceOpen;if(token && (!slot || slot.token!==token))slot=host._traceOpen={token:token,request:false};
      details._traceOpenName=name;var key=token || '';
      if(details._traceOpenFor!==key){details.open=token?slot[name]:name==='config';details._traceOpenFor=key;}
      if(!details._traceToggle){details._traceToggle=function(){var st=host._traceOpen;if(st && details._traceOpenFor && st.token===details._traceOpenFor)st[details._traceOpenName]=details.open;};details.addEventListener('toggle',details._traceToggle);}
    }
    // #1173: `shown` names the trace on screen (loaded or picked). #1230: the trace goes in the reserved space above
    // (traceBody), so the search stays open; a reader's collapse holds until no trace is shown.
    function directTraceBody(body,direct,shown){
      if(!direct || !direct.profiles.length)return;
      var box=el(body,'section','direct','dv-trace-direct'),r=direct.report,loaded=!!shown;
      var profile=direct.profiles.find(function(p){return p.id===direct.form.connection;}),environment=profile && profile.environments.find(function(e){return e.id===direct.form.environment;});
      var config=el(box,'details','config','dv-trace-config'),token=shown || null,focusConfig=config.contains(doc.activeElement);
      var searchGen=host._traceSearchGen || 0;if(config._traceSearchGen!==searchGen){config._traceSearchGen=searchGen;config.open=host._traceSearchOpen!==false;}
      if(!config._traceSearchToggle){config._traceSearchToggle=function(){host._traceSearchOpen=config.open;};config.addEventListener('toggle',config._traceSearchToggle);}
      var summary=el(config,'summary','summary','');summary.setAttribute('aria-label',loaded?'Change or load another trace':'Load trace options');
      summary.setAttribute('title','Load one exact request. This session only; diagram mappings use authored traceMatch steps.');
      var names=[profile && profile.label,environment && environment.label].filter(Boolean).join(' · ');
      el(summary,'strong','title','',loaded?names:'Load trace');
      el(summary,'span','change','dv-trace-config-action',loaded?'· Change trace':names?'· '+names:'').hidden=!loaded && !names;
      if(loaded && !config.open && focusConfig)summary.focus({preventScroll:true});
      function field(parent,key,label,options,placeholder){
        var wrap=el(parent,'label',key+'-label','dv-trace-input-label');el(wrap,'span','label','',label);
        var control=el(wrap,options?'select':'input',key,'dv-trace-input');control.setAttribute('aria-label',label);
        if(options){el(control,'option','empty','','Choose…').value='';options.forEach(function(o){el(control,'option',o.id,'',o.label).value=o.id;});}
        else {control.type='text';control.maxLength=4096;control.autocomplete='off';control.spellcheck=false;control.placeholder=placeholder || '';}
        if(control.value!==direct.form[key])control.value=direct.form[key];
        if(!control._directChange){control._directChange=function(){var owner=host._livePanelApi;if(owner)owner.setDirectTraceField({field:key,value:control.value});};control.addEventListener(options?'change':'input',control._directChange);}
        // #1252: Enter in a text field runs Load trace when the button is enabled.
        if(!options && !control._directEnter){control._directEnter=function(ev){if(ev.key!=='Enter' || ev.isComposing)return;var go=host._directLoadButton;if(ev.preventDefault)ev.preventDefault();if(ev.repeat || !go || go.disabled || go._directBusy || !go._directLoadAction)return;go._directLoadAction();};control.addEventListener('keydown',control._directEnter);}
        return control;
      }
      // #1173: a select with one choice is not drawn; its value still applies and the summary names it.
      if(direct.profiles.length>1)field(config,'connection','Trace connection',direct.profiles);
      if(!profile || profile.environments.length>1)field(config,'environment','Connection environment',profile?profile.environments:[]);
      if(direct.sections.length>1)field(config,'section','Mapping diagram',direct.sections);
      field(config,'input','Trace ID or link',null,'Paste a trace ID or supported Honeycomb link');
      var start=direct.form.start,relative=/^-([1-9][0-9]{0,3}[smhdw])$/.exec(start),bounds=direct.bounds,back=bounds?bounds.lookback:direct.form.end?null:start?relative && relative[1]:profile && profile.lookback;
      // #1142: with no Trace start or end, Over time searches the selected day.
      var day=!start && !direct.form.end && direct.day,dayText=day && 'Searches '+(day.lookback?day.label+' · looks back '+day.lookback+' (this connection cannot stop at a past time)':day.range);
      if(start || profile)el(config,'p','lookback','dv-trace-lookback-note',bounds && bounds.linkTime?(bounds.linkUsable?'Uses the time range in the pasted link.':'This link\'s time range cannot be used with this connection; paste the trace ID alone.'):dayText || (back?'Looks back '+back+'; change under Lookback.':'Uses the time set under Lookback.'));
      var time=el(config,'details','time','dv-trace-time');el(time,'summary','summary','','Lookback (optional)');
      // Open once per not-found report; the section may be rebuilt when Trace mode is re-entered.
      // A log-line trace that was not kept opens Lookback only when the line is outside it (#1124).
      if(r && r.code==='trace_not_found' && (!r.logLine || r.lookbackHint) && host._directNotFoundReport!==r.serial){time.open=true;host._directNotFoundReport=r.serial;}
      el(time,'p','help','','Leave blank to use link bounds or '+(direct.day?'the selected day.':'the connection lookback.'));
      field(time,'start','Trace start',null,'-2h or UTC ISO timestamp');field(time,'end','Trace end',null,'UTC ISO timestamp (absolute start only)');
      var controls=el(config,'div','actions','dv-live-controls');
      var load=host._directLoadButton=el(controls,'button','load','reader-button dv-trace-load tbtn','Load trace');load.type='button';load.disabled=!direct.available || !direct.form.input.trim();load._directBusy=!!direct.busy;
      // Reveal only the successful gesture's own panel, after its render. A
      // routine repaint, Verify, cancellation or remount must not move the view.
      load._directLoadAction=function(){
        var owner=host._livePanelApi;if(!owner || load.disabled)return;
        var request=host._directRevealRequest=(host._directRevealRequest || 0)+1;
        Promise.resolve(owner.loadDirectTrace(false)).then(function(result){
          if(!live || !result || host._livePanelApi!==owner || host._directRevealRequest!==request)return;
          var value=owner.snapshot(),selected=value.trace && value.trace.selected;
          if(value.mode!=='trace' || !selected || !selected.manual || selected.exemplar.selectionToken!==result.selectionToken)return;
          revealLoadedTrace();
        });
      };
      if(!load._directLoadClick){load._directLoadClick=function(){load._directLoadAction();};load.addEventListener('click',load._directLoadClick);}
      var verify=button(controls,'verify','reader-button dv-trace-verify','Verify trace connection','loadDirectTrace');verify._liveArgument=true;verify.disabled=load.disabled;
      // #1230 (Chuck): an error sits stacked by what was clicked: a log line's right under its row, any other right under these controls.
      // A Verify report stays after the search; a loading or loaded report sits at the end of the search, with Clear.
      var lines=direct.logs && direct.logs.result,atRow=!!(r && r.error && r.logLine && lines && lines.rows[lines.chosen]);
      if(r && r.error && !atRow)connectionReport(config);
      var reportRow=direct.logs?logLookupBody(config,box,direct.logs,direct,atRow):null;if(atRow)connectionReport(reportRow || config);
      // #1145: why a loaded trace left, or why the view did not move to its day.
      if(direct.dayNote)el(box,'p','day-note','dv-trace-day-note',direct.dayNote).setAttribute('role','status');
      if(!direct.available)el(box,'p','unavailable','dv-trace-direct-status','Direct trace retrieval is unavailable in this host or view.').setAttribute('role','status');
      if(r && !r.error)connectionReport(r.mode==='verify'?box:config);
      if(direct.busy || direct.exemplar || r)button(el(config,'div','clear','dv-live-controls'),'clear','reader-button',direct.busy?'Cancel request':'Clear loaded trace','clearDirectTrace');
      function connectionReport(parent){var report=el(parent,'section','report','dv-trace-direct-report'+(loaded?' dv-trace-report-compact':''));report.setAttribute('aria-label','Trace connection report');
        el(report,'p','stage','dv-trace-direct-status',r.error || (r.stage==='complete'?'Loaded · ID matched · '+r.spanCount+' spans · '+r.completeness+' completeness':r.stage==='schema'?'Checking runtime tool schema…':'Loading exact trace…')).setAttribute('role','status');
        if(r.error)el(report,'p','error-stage','','Stage: '+r.stage);
        // #1124: the provider may not have kept a log line's trace; offer the next line with a trace ID.
        if(r.code==='trace_not_found' && r.logLine && direct.logs && direct.logs.result && direct.logs.result.next>=0){var nextLine=button(el(report,'div','next-line','dv-live-controls'),'next','reader-button dv-trace-log-next','Try the next log line','loadNextLogTrace');nextLine.disabled=!direct.available || direct.busy;}
        var diagnostics=el(report,'details','diagnostics','dv-trace-diagnostics');el(diagnostics,'summary','summary','',r.mode==='verify'?'Verification details':'Connection details');
        if(diagnostics._directMode!==r.mode || diagnostics._directBusy!==direct.busy){diagnostics.open=r.mode==='verify';diagnostics._directMode=r.mode;diagnostics._directBusy=direct.busy;}
        el(diagnostics,'p','identity','', [r.connection,r.server,r.tool,r.environment].filter(Boolean).join(' · '));
        el(diagnostics,'p','receipt','', 'Stage: '+r.stage+' · request accepted: '+(r.requestAccepted?'yes':'no')+' · ID matched: '+(r.idMatched?'yes':'no'));
        if(r.arguments){el(diagnostics,'p','argument-note','','Resolved arguments (configured literals and context redacted):');el(diagnostics,'pre','arguments','dv-trace-arguments',JSON.stringify(r.arguments,null,2));}
      }
    }
    // #1078: board Edit mode is reachable from the Trace view too, so a span can be mapped and saved here.
    // Its buttons are in the shared header (#1136); its notice stays in the Trace body.
    function traceEditNotice(body,edit){
      if(!edit || !(edit.editable || edit.active || edit.notice))return;
      var text=edit.notice?edit.notice.text:edit.editable && edit.blocked?edit.blocked:'';
      if(text){var notice=el(body,'p','edit-notice','dv-live-edit-notice',text);notice.setAttribute('role','status');notice.setAttribute('data-kind',edit.notice?edit.notice.kind:'info');}
    }
    function traceBody(value){
      // #1131: Env and the Metrics overlay switch are in the shared header, not here.
      var trace=value.trace,body=el(host,'div','trace-body','dv-live-panel-body dv-live-trace'),controls=el(body,'div','controls','dv-live-controls');
      if(!away)metricsLine(body,value.metrics || {available:false,enabled:false});
      if(value.actionLabel && !away)button(controls,'action','reader-button',value.actionLabel,'runAction');
      controls.hidden=!value.actionLabel || away;
      // Open sections are keyed by the entry key and trace ID. A loaded trace's key carries its load token, so it is 'direct' and a Verify of it keeps them.
      // An example keeps them while its entry key is unchanged; a new selection token expires the selection instead.
      var shownTrace=trace.selected?JSON.stringify([trace.selected.manual?'direct':trace.selected.key,trace.selected.exemplar.traceId]):null;
      // Nothing shown and nothing loading (Clear, a day move, an expired selection): the next trace starts collapsed. A Load or Verify gap keeps them.
      // #1230: the shown trace going away reopens a search the reader collapsed.
      if(!shownTrace && !(trace.direct && trace.direct.busy) && !trace.status.busy){if(host._traceOpen){host._traceSearchOpen=null;host._traceSearchGen=(host._traceSearchGen || 0)+1;}host._traceOpen=null;}
      traceEditNotice(body,value.edit);
      // #1230: with a search, the shown trace goes in a reserved space above it; empty, the space is a one-line hint.
      var slot=trace.direct && trace.direct.profiles.length?el(body,'section','slot','dv-trace-slot'):null;if(slot)slot.setAttribute('aria-label','Shown trace');
      directTraceBody(body,trace.direct,shownTrace);
      var message=trace.direct && trace.direct.profiles.length?(!trace.hasMappings?'Diagram mapping is not configured. Loaded traces still show a waterfall.':''):!trace.hasMappings?'No traceMatch steps on this board':!trace.hasBindings && !trace.entries.length?'No trace bindings on this board':trace.historical?'Traces are unavailable in Over time. Return to Live to inspect a request.':trace.status.busy?'Loading trace evidence…':!trace.available?(trace.entries.length?'Host-provided trace evidence; live retrieval unavailable.':'Trace evidence unavailable. Check page bindings and connector permissions.'):!trace.enabled?(trace.entries.length?'Host-provided trace evidence. Turn on Metrics overlay to refresh explicit bindings.':'Turn on Metrics overlay to retrieve the explicitly bound request samples.'):!trace.entries.length?'No trace evidence returned. Check explicit trace bindings and provider availability.':'';
      var status=el(body,'p','status','dv-trace-mode-status',[message,trace.hasMappings?trace.status.note:'',trace.hasMappings?trace.notice:''].filter(Boolean).join(' '));status.setAttribute('role','status');
      // #1177: the latest span mapping with its Undo, and the step chooser of a drop on a carrier with several steps.
      /* #1290 PR 9: a role select for a declaration on a node or connection, default first, then the button
         that carries the chosen role. Both are placed in call order by el(), never moved afterwards: moving a
         focused control blurs it (#1290 whole-branch review m1). */
      function declareControls(parent,info,key,cls,text,method){
        var sel=el(parent,'select','declare-role','reader-button tbtn dv-trace-declare-role');sel.setAttribute('aria-label','Role for the span declared on '+info.label);
        info.roles.forEach(function(r){el(sel,'option',r,'',r).value=r;});
        if(sel._declareKind!==info.kind || info.roles.indexOf(sel.value)<0){sel.value=info.roles[0];sel._declareKind=info.kind;}
        var go=button(parent,key,cls,text,method);
        sel._declareGo=go;go._liveArgument={role:sel.value};
        // A refused declaration says why beside its button ("Already declared as … on …").
        if(info.error){var why=el(parent,'p','declare-error','dv-trace-declare-error',info.error);why.setAttribute('role','status');why.id=why.id || 'dv-trace-declare-error-'+Math.random().toString(36).slice(2,10);go.setAttribute('aria-describedby',why.id);}
        else go.removeAttribute('aria-describedby');
        // A refusal is about the role it was for: choosing another role clears it.
        if(!sel._declareChange){sel._declareChange=function(){if(sel._declareGo)sel._declareGo._liveArgument={role:sel.value};var owner=host._livePanelApi;if(owner && owner.clearTraceDeclareError)owner.clearTraceDeclareError();};sel.addEventListener('change',sel._declareChange);}
        return go;
      }
      if(trace.mapped && !trace.declared){var note=el(body,'div','map-note','dv-trace-map-note');note.setAttribute('role','status');
        el(note,'span','text','dv-trace-map-note-text','Mapped '+trace.mapped.traceMatch.serviceName+' · '+trace.mapped.traceMatch.operation+' to step '+trace.mapped.label+(trace.mapped.replacedScope?'; its trace scope was replaced':'')+(trace.mapped.unmatched?'; this step\'s parent, attributes, namespace or occurrence do not match this span, so nothing lights.':'.'));
        button(note,'undo','reader-button dv-trace-map-undo','Undo','undoTraceMap');
        // The mapping a drop on a node or connection made can become a declaration on it instead (one pending change).
        if(trace.declareOffer){var instead=declareControls(note,trace.declareOffer,'declare','reader-button dv-trace-declare-instead','Declare on '+trace.declareOffer.label+' instead','declareTraceSpanInstead');
          instead.title='Take this mapping back and declare the span on '+trace.declareOffer.label+' with the role chosen beside it.';}}
      if(trace.declared){var dn=el(body,'div','declare-note','dv-trace-declare-note');dn.setAttribute('role','status');
        el(dn,'span','text','dv-trace-declare-note-text','Declared '+trace.declared.key+' ('+trace.declared.span.serviceName+' · '+trace.declared.span.operation+') on '+trace.declared.label+'.');
        button(dn,'undo','reader-button dv-trace-declare-undo','Undo','undoTraceDeclare');}
      if(trace.mapChooser){
        var mc=trace.mapChooser,chooser=el(body,'div','map-chooser','dv-trace-map-chooser');chooser.setAttribute('role','group');chooser.setAttribute('aria-label','Choose the step for '+mc.label);
        el(chooser,'p','prompt','dv-trace-map-prompt',mc.steps.length?'Map '+mc.span+' to which step of '+mc.label+'?':mc.declare?'No step names '+mc.label+'. Declare '+mc.span+' on it, or drop it on a step.':'No step names '+mc.label+'. Drop '+mc.span+' on a step instead.');
        // Focus goes back to the dragged span row (else the panel) after a pick, Cancel or Esc (#1180).
        var back=function(){var row=host.querySelector('.dv-trace-span[data-span-id="'+mc.spanId+'"]');if(row && row.focus)row.focus({preventScroll:true});else if(host.focus)host.focus({preventScroll:true});};
        mc.steps.forEach(function(step){var choice=button(chooser,'step-'+step.id,'reader-button dv-trace-map-choice',step.label,'chooseTraceMapStep');choice._liveArgument={stepId:step.id};choice.disabled=!!step.disabled;choice._mapBack=back;});
        // #1290 PR 9: or declare the span on the carrier it was dropped on.
        if(mc.declare){var dec=declareControls(chooser,mc.declare,'declare','reader-button dv-trace-map-declare','Declare on '+mc.declare.label,'declareTraceSpan');dec._mapBack=back;
          dec.title='Declare '+mc.span+' on '+mc.declare.label+' with the role chosen beside it, instead of mapping it to a step.';}
        var cancel=button(chooser,'cancel','reader-button dv-trace-map-cancel','Cancel','cancelTraceMapChooser');cancel._mapBack=back;
        chooser._mapBack=back;
        if(!chooser._mapKey){chooser._mapKey=function(ev){if(ev.key!=='Escape')return;ev.preventDefault();ev.stopPropagation();var owner=host._livePanelApi;if(owner)owner.cancelTraceMapChooser();if(chooser._mapBack)chooser._mapBack();};chooser.addEventListener('keydown',chooser._mapKey);}
        chooser.querySelectorAll('button').forEach(function(item){if(!item._mapReturn){item._mapReturn=function(){if(item._mapBack)setTimeout(item._mapBack,0);};item.addEventListener('click',item._mapReturn);}});
        // Each drop moves focus to the chooser, also when it is already open.
        if(chooser._mapDrop!==mc.drop){chooser._mapDrop=mc.drop;var first=chooser.querySelector('button.dv-trace-map-choice:not([disabled])') || chooser.querySelector('button');if(first && first.focus)first.focus({preventScroll:true});}
      }
      function returnedTraces(parent){
        el(parent,'h3','candidates-title','','Returned traces');
        var list;
        var source=el(parent,'select','trace-source','dv-trace-source-select');source.setAttribute('aria-label','Trace source');trace.entries.forEach(function(entry){var option=el(source,'option',entry.key,'',entry.label);option.value=entry.key;});
        var current=trace.entries.find(function(entry){return trace.selected && entry.key===trace.selected.key;}) || trace.entries[0];source.value=current.key;source._traceEntries=trace.entries;
        if(!source._traceChange){source._traceChange=function(){var entry=source._traceEntries.find(function(e){return e.key===source.value;}),owner=host._livePanelApi;if(entry && owner)owner.chooseTrace({key:entry.key,traceId:entry.exemplar.traceId});};source.addEventListener('change',source._traceChange);}
        list=el(parent,'div','candidates','dv-trace-candidates');
        [current].forEach(function(entry){
          var group=el(list,'div',entry.key,'dv-trace-source');
          entry.candidates.forEach(function(candidate){
            var active=trace.selected && trace.selected.key===entry.key && trace.selected.exemplar.traceId===candidate.traceId;
            var choose=button(group,candidate.traceId,'reader-button dv-trace-candidate',candidate.traceId.slice(0,12)+' · '+candidate.status+(candidate.durationMs!=null?' · '+candidate.durationMs+' ms':''),'chooseTrace');
            choose._liveArgument={key:entry.key,traceId:candidate.traceId};choose.disabled=!candidate.available;choose.setAttribute('aria-pressed',String(!!active));choose.setAttribute('data-trace-id',candidate.traceId);choose.title=candidate.traceId+(candidate.time?' · '+candidate.time:'');
          });
        });
      }
      // Focus inside the card when it goes away (a Load's gap; it is swept after this render) returns to the next card's line once.
      if(!trace.selected){var gone=host.querySelector('details.dv-trace-request');if(gone && gone.contains(doc.activeElement))host._traceCardFocus=true;if(slot)el(slot,'p','hint','dv-trace-slot-hint',trace.direct.busy?'Loading trace…':'Load a trace to show it here');if(trace.entries.length)returnedTraces(body);return;}
      var selected=trace.selected,e=selected.exemplar,model=selected.model,detail=el(slot || body,'section','selected','dv-trace-selected');detail.setAttribute('data-trace-id',e.traceId);
      // #1173: the request card (Returned traces and the selected request's details) is one collapsed line while it is shown.
      // #1186: the card shares its line with Show on diagram and Open trace, which sit outside the summary so they never toggle it.
      // The icons come first in DOM and tab order (positioned at the line's right end), so Tab never passes the card's body first.
      var line=el(detail,'div','request-line','dv-trace-request-line'),icons=el(line,'div','icons','dv-trace-request-icons'),card=el(line,'details','request','dv-trace-request'),matchedSteps=model.mapping?model.rows.filter(function(r){return r.status==='matched';}).length:0;
      // #1175: an optional step missing from this trace does not count against coverage. #1193: nor does a step
      // without a traceMatch ("unmapped"). The summary and the coverage line share these counts.
      // #1290: nor does a step of another flow (traceScope.root); telemetryTraceCounts holds the rule.
      var stepTotal=telemetryTraceCounts(model).total;
      // The carried focus is used once, and only while nothing else holds focus (the removed card left it on the body).
      var active=doc.activeElement,carried=!!host._traceCardFocus && (!active || active===doc.body || active.isConnected===false);host._traceCardFocus=false;
      var focusCard=card.contains(active) || carried;traceSection(card,'request',shownTrace);
      var limited=e.warnings.some(function(w){return /200 spans|timeline unavailable/i.test(w);}) || !!model.warning;
      // #1186: flags and #1188's error note come before the date, so a wrapped line never hides them.
      var cardSummary=el(card,'summary','summary','dv-trace-request-summary',[e.traceId.slice(0,12),e.completeness==='partial'?'partial':e.completeness!=='complete'?e.completeness+' completeness':'',limited?'limit reached':'',selected.errorNote,selected.day?selected.day.label+' '+selected.day.time:'',e.spans.length+' spans',model.mapping?matchedSteps+'/'+stepTotal+' steps matched':''].filter(Boolean).join(' · '));
      // Picking a trace from inside the open card collapses it; keep keyboard focus on its line.
      if(focusCard && !card.open && doc.activeElement!==cardSummary)cardSummary.focus({preventScroll:true});
      el(card,'h3','heading','','Selected request');el(card,'code','identity','dv-trace-identity',e.traceId);if(selected.day)el(card,'p','date','dv-trace-date','Started '+selected.day.label+' '+selected.day.time+' local');if(selected.manual && !selected.hasMappings)el(card,'p','mapping-unavailable','','Diagram mapping is not configured for this section.');
      var candidate=e.candidates.find(function(c){return c.traceId===e.traceId;}),time=candidate && candidate.time || e.spans.map(function(s){return s.time;}).sort()[0];
      el(card,'p','completeness','dv-trace-completeness',e.completeness+' completeness · '+e.spans.length+' spans · absence is not an outcome');
      var limit=e.warnings.filter(function(w){return /200 spans|timeline unavailable/i.test(w);});if(model.warning)limit.push(model.warning);if(limit.length)el(card,'p','limit','dv-trace-limit',Array.from(new Set(limit)).join(' '));
      if(model.mapping)el(card,'p','coverage','dv-trace-coverage',telemetryTraceCoverage(model));
      // #1290: steps left without a mapping because their declared carriers are shared, in plain words.
      if(model.mapping && telemetryTraceHints(model).length)el(card,'p','scope-hints','dv-trace-scope-hints',telemetryTraceHints(model).join(' '));
      if(trace.entries.length)returnedTraces(card);
      if(!selected.manual)button(el(card,'div','actions','dv-live-controls'),'pin','reader-button','Pin as evidence','pinSelectedTrace');
      var metadata=el(card,'details','metadata','dv-trace-metadata');el(metadata,'summary','summary','','Source and limitations');
      el(metadata,'p','selection','dv-trace-selection',e.selectionReason);el(metadata,'p','time','dv-trace-age',(time?'Observed '+time:'Trace age unavailable')+' · '+e.range.from+' – '+e.range.to);
      el(metadata,'p','meaning','','Edge labels show operation duration, not network latency. Unobserved operations are not proof of failure or success.');
      var warnings=el(metadata,'div','warnings','dv-trace-warnings');e.warnings.concat(model.warning?[model.warning]:[]).forEach(function(w,i){el(warnings,'p',String(i),'tr-notice',w);});
      var all=el(card,'details','all','dv-trace-all');el(all,'summary','summary','','All operation mappings');var mappings=el(all,'div','mappings','dv-trace-mappings');
      model.rows.forEach(function(item){var row=el(mappings,'div',item.id,'dv-trace-mapping');row.setAttribute('data-tone',item.tone);el(row,'strong','operation','',item.operation);el(row,'span','duration','',item.label+(item.budget!=null?' / '+item.budget+' ms budget':''));el(row,'small','conditions','',[item.detail].concat(item.conditions.map(function(c){return c.label;})).filter(Boolean).join(' · '));});
      var show=button(icons,'show','reader-button dv-trace-icon dv-trace-show',null,'setTraceShow');show._liveArgument=!trace.show;show.setAttribute('aria-pressed',String(trace.show));show.setAttribute('aria-label','Show on diagram');show.setAttribute('title','Show on diagram');traceIcon(show,'show');
      var url=telemetryTraceUrl(e.url,e.provider),urlLabel='Open trace in '+(e.provider==='tempo'?'Grafana':'Honeycomb');
      if(url){var open=el(icons,'a','open','dv-trace-icon dv-trace-open');open.setAttribute('href',url);open.setAttribute('target','_blank');open.setAttribute('rel','noopener noreferrer');open.setAttribute('aria-label',urlLabel);open.setAttribute('title',urlLabel);traceIcon(open,'open');}
      var focus=selected.focus,focusedSpan=focus && e.spans.find(function(s){return s.id===focus.spanId;});
      // #1186: a header row names the list; the focused span's detail opens under its row (spanDetail).
      var head=el(detail,'div','spans-head','dv-trace-spans-head');el(head,'strong','title','','Spans');el(head,'span','hint','',' · '+e.spans.length+' · click a span to focus it on the diagram');
      function spanDetail(item){
        var operation=el(item,'div','detail','dv-trace-span-detail dv-trace-operation-detail'),matched=focus.choice && focus.choice.row;
        el(operation,'strong','name','',focusedSpan.name);var duration=el(operation,'span','duration','dv-trace-duration',telemetryTraceDuration(focusedSpan.ms));duration.setAttribute('role','img');duration.setAttribute('aria-label',focusedSpan.ms+' milliseconds');duration.title=focusedSpan.ms+' ms';if(matched && matched.budget!=null)el(operation,'small','budget','',matched.budget+' ms budget');
        // #1078: the exact strings a step's traceMatch names (serviceName, operation), shown for copying.
        var identity=el(operation,'div','identity','dv-trace-span-identity');
        [['service','Service',focusedSpan.service],['operation','Operation',focusedSpan.name]].forEach(function(item){var field=el(identity,'span',item[0],'dv-trace-span-field');el(field,'span','label','dv-trace-span-label',item[1]);el(field,'code','value','dv-trace-span-'+item[0],item[2]);});
        el(operation,'small','conditions','',matched?matched.conditions.map(function(c){return c.label;}).join(' · '):'');
        el(operation,'small','navigation','dv-trace-focus-status',focus.choice?focus.choice.label+(!focus.choice.row.nodeId && focus.choice.row.edgeIndex==null?' · no authored diagram target':'')+(!focus.navigable?' · open this diagram to navigate':''):focus.choices.length?'Choose the authored step for this span.':'No authored step maps this span. Add a traceMatch to a step to map this span.').setAttribute('role','status');
        if(!focus.choice && !focus.choices.length)link(operation,'map-guide','How to map a span','https://github.com/reghartner/design-viz/blob/main/docs/trace-ready-authoring.md').classList.add('dv-trace-map-guide');
        // #1078: Edit mode only. The chosen step gets traceMatch {serviceName, operation} with this span's exact values.
        // A span without a service or operation name has nothing exact to write.
        // #1177: the dropdown lists steps without a traceMatch, preselects none, and the button names the chosen step.
        var mapSteps=focusedSpan.service && focusedSpan.name && model.mapSteps?model.mapSteps.filter(function(step){return !step.mapped;}):null;
        if(!focus.choice && !focus.choices.length && mapSteps){
          var mapper=el(operation,'div','map','dv-trace-map-step');mapper.setAttribute('role','group');mapper.setAttribute('aria-label','Map this span to a step');
          if(mapSteps.length){
            var pick=el(mapper,'select','step','reader-button tbtn dv-trace-map-select');pick.setAttribute('aria-label','Step to map');
            el(pick,'option','','','Choose a step…').value='';mapSteps.forEach(function(step){el(pick,'option',step.id,'',step.label).value=step.id;});
            if(!mapSteps.some(function(step){return step.id===pick.value;}))pick.value='';
            var apply=button(mapper,'apply','reader-button dv-trace-map-apply','Map to step','mapTraceSpan');pick._mapApply=apply;pick._mapSteps=mapSteps;
            pick._mapShow=function(){var chosen=pick._mapSteps.find(function(step){return step.id===pick.value;});pick._mapApply.textContent=chosen?'Map to step: '+chosen.caption+(chosen.scoped?' (replaces this step\'s trace scope)':''):'Map to step';pick._mapApply.disabled=!chosen;if(pick._mapApply._liveArgument)pick._mapApply._liveArgument.stepId=pick.value;};
            apply._liveArgument={context:selected.context,spanId:focusedSpan.id,stepId:pick.value};pick._mapShow();
            if(!pick._mapChange){pick._mapChange=function(){if(pick._mapShow)pick._mapShow();};pick.addEventListener('change',pick._mapChange);}
          }else el(mapper,'p','none','dv-trace-map-none','Every step of this diagram already has a traceMatch.');
        }
        if(!focus.choice && focus.choices.length){
          var choices=el(operation,'div','choices','dv-trace-step-choices');choices.setAttribute('role','group');choices.setAttribute('aria-label','Choose trace step');
          focus.choices.forEach(function(choice){var pick=button(choices,choice.key,'reader-button dv-trace-step-choice',choice.label,'selectTraceSpan');pick._liveArgument={context:selected.context,spanId:focusedSpan.id,choiceKey:choice.key};});
        }
        var clear=button(el(operation,'div','clear','dv-trace-detail-actions'),'clear','reader-button','Clear trace focus','clearTraceFocus');clear._liveArgument={context:selected.context};
        return operation;
      }
      var waterfall=el(detail,'div','waterfall','dv-trace-waterfall'),focusItem=null;waterfall.setAttribute('aria-label','Selected trace waterfall');
      var extent=Math.max.apply(null,e.spans.map(function(s){return s.startMs+s.ms;}).concat([1]));
      // #1177: in Edit mode a span row drags onto a step, a node or an edge to map it.
      var dragSpans=!!(value.edit && value.edit.active && model.mapSteps);
      // #1411: the list never scrolls itself. The panel body (pageCap) holds it, so in Edit mode too any row can be scrolled
      // next to the diagram it is dropped on; this replaces #1280's Edit-mode list cap.
      e.spans.forEach(function(span){
        var item=el(waterfall,'div',span.id,'dv-trace-span-item'),row=el(item,'button','row','dv-trace-span'+(dragSpans && span.service && span.name?' dv-live-draggable':''));row.type='button';
        if(dragSpans && span.service && span.name)row.setAttribute('draggable','true');else row.removeAttribute('draggable');
        if(!row._spanDrag){row._spanDrag=function(ev){if(row.getAttribute('draggable')!=='true' || !ev.dataTransfer || !row._traceSpan)return;ev.dataTransfer.setData('application/x-flowview-span',JSON.stringify(row._traceSpan));ev.dataTransfer.setData('text/plain',row._traceSpan.spanId);ev.dataTransfer.effectAllowed='copy';};row.addEventListener('dragstart',row._spanDrag);}row.setAttribute('data-error',String(span.error));row.setAttribute('aria-pressed',String(!!focusedSpan && span.id===focusedSpan.id));row._traceSpan={context:selected.context,spanId:span.id};row.setAttribute('data-span-id',span.id);
        if(!row._traceClick){row._traceClick=function(){var owner=host._livePanelApi;if(owner && row.isConnected)owner.selectTraceSpan(row._traceSpan);};row.addEventListener('click',row._traceClick);}
        el(row,'span','name','dv-trace-span-name',span.service+' · '+span.name).title=span.id;
        var track=el(row,'span','track','dv-trace-track'),bar=el(track,'i','bar','dv-trace-bar');bar.style.marginLeft=100*span.startMs/extent+'%';bar.style.width=Math.max(.4,100*span.ms/extent)+'%';
        var duration=el(row,'span','duration','dv-trace-duration',telemetryTraceDuration(span.ms)+(span.error?' · error':''));duration.setAttribute('role','img');duration.setAttribute('aria-label',span.ms+' milliseconds'+(span.error?' · error':''));duration.title=span.ms+' ms';
        if(focusedSpan && span.id===focusedSpan.id){spanDetail(item);focusItem=item;}
      });
      // A newly focused span (a row, a step choice or a log line) is scrolled into view after the sweep has removed the previous
      // span's detail (revealTraceFocus). #1280: the list grows with its spans and a Live status tile grows with the list, so
      // what scrolls is the page (or a fixed-height container that holds the panel). An automatic focus never moves the page.
      // The key notes an automatic focus, so a reader's later focus of the same span still reveals it.
      var focusKey=focusedSpan?focusedSpan.id+(focus.auto?'#auto':''):'';
      if(!focusItem){waterfall._traceFocusShown='';host._traceFocusPending=null;}else if(waterfall._traceFocusShown!==focusKey)host._traceFocusPending={list:waterfall,item:focusItem,key:focusKey,auto:!!focus.auto};
    }
    function stopFocusWatch(){if(host._traceFocusWatch){host._traceFocusWatch.disconnect();host._traceFocusWatch=null;}}
    function revealTraceFocus(){
      var pending=host._traceFocusPending,list=pending && pending.list;
      if(!pending || !pending.item.isConnected || !list.getClientRects){host._traceFocusPending=null;stopFocusWatch();return;}
      // A hidden panel cannot measure; the span is scrolled into view once the list has a size again.
      if(!list.getClientRects().length){
        if(typeof ResizeObserver!=='undefined' && (!host._traceFocusWatch || host._traceFocusWatch._list!==list)){stopFocusWatch();var watch=host._traceFocusWatch=new ResizeObserver(function(){if(live && list.getClientRects().length)revealTraceFocus();});watch._list=list;watch.observe(list);}
        return;
      }
      stopFocusWatch();host._traceFocusPending=null;list._traceFocusShown=pending.key;
      // The row with its opened detail, so a click shows the detail too; the row itself never leaves the window.
      revealInView(pending.item,pending.auto,focusBox(pending.item));
    }
    /* #1280: bring `node` into view by the least scroll. Already fully visible: nothing moves. Below the edge: its bottom
       comes to the edge (8 px margin). Above the edge, or taller than the view less the margins: its top comes to the top
       edge, so the top (the focused row) never leaves the window. A scrolling ancestor below the page (the capped Edit-mode
       list, a fixed-height container holding the panel) moves first. Without one, only a reveal the reader asked for
       (pageOff false) scrolls the page, and only this document's scrolling element, never a frame around the board. */
    function revealDelta(top,bottom,edgeTop,edgeBottom){
      if(top>=edgeTop && bottom<=edgeBottom)return 0;
      return top<edgeTop || bottom-top>edgeBottom-edgeTop-16?top-edgeTop-8:bottom-edgeBottom+8;
    }
    // The page's top edge sits below the reader's navigation bar (fixed in the published reader, sticky in a native mount).
    // It is read live from the view's .explore-navigation, which is right whether the bar is stuck or not; the engine's
    // --flowview-navigation-bottom (its bottom + 8, measured at a nav resize or font load) is only the fallback. No bar: 0.
    function pageTop(view){
      var docview=host.closest && host.closest('.docview'),bar=docview && Array.prototype.find.call(docview.children || [],function(child){return child.classList && child.classList.contains('explore-navigation');});
      if(bar && bar.getClientRects && bar.getClientRects().length)return Math.max(0,bar.getBoundingClientRect().bottom);
      var style=view && view.getComputedStyle?view.getComputedStyle(host):null,value=style && style.getPropertyValue?parseFloat(style.getPropertyValue('--flowview-navigation-bottom')):NaN;
      return isFinite(value)?Math.max(0,value-8):0;
    }
    /* What a span focus shows: from the item's top (its row) to the opened detail's own bottom. The item's trailing space
       (the detail's bottom margin, the item's border) is not content (CI run 42899309527). The detail's rect is used as it is,
       so a last item, whose margin collapses out of it, is right too; it counts only when it lies inside the item's box. */
    function focusBox(item){
      var box=item.getBoundingClientRect(),detail=item.querySelector('.dv-trace-span-detail'),bottom=box.bottom;
      if(detail && detail.getBoundingClientRect){var d=detail.getBoundingClientRect();if(d.height>0 && d.bottom>box.top && d.bottom<=box.bottom+0.5)bottom=d.bottom;}
      return {top:box.top,bottom:bottom};
    }
    // box: the part of `node` to show ({top, bottom} in viewport px); default its whole rect.
    function revealInView(node,pageOff,box){
      var holder=scrollHolder(node),ib=box || node.getBoundingClientRect(),view=doc.defaultView || (typeof window!=='undefined'?window:null),page=doc.scrollingElement,delta;
      // A holder scrolled up under the bar shows rows only below it.
      if(holder){var hb=holder.getBoundingClientRect();delta=revealDelta(ib.top,ib.bottom,Math.max(hb.top,pageTop(view)),hb.bottom);if(delta)holder.scrollTop+=delta;return;}
      if(pageOff)return;
      if(page && view && view.innerHeight){delta=revealDelta(ib.top,ib.bottom,pageTop(view),view.innerHeight);if(delta)page.scrollTop+=delta;}
      else if(node.scrollIntoView)node.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    // A successful Load's reveal of its own trace (#1230): the request line, by the least scroll.
    function revealLoadedTrace(){
      var target=traceRevealTarget();if(target && target.getClientRects && target.getClientRects().length)revealInView(target,false);
    }
    /* #1411 (Chuck 2026-11-12: "stay ON THE PAGE"): in the Trace view the panel body scrolls inside the card, and the card's
       height is capped to the visible page.
       - In a fixed-size Explore window the card fills the window body (dv-live-fill, CSS only).
       - Elsewhere (no section layout, a tile that grows to its content, an automatic Explore window, the Workbench
         previews) the card's max-height runs from its top to the bottom of its bounding scroller: the window, or the
         nearest scrolling ancestor that overflows (the Workbench page preview), kept once chosen so the cap does not flip
         between the two. Lengths are divided by the card's scale (a scaled Explore window). The card is pinned (sticky)
         below the reader's bar only when it is the last card in its column; a card after it would slide under it.
       The cap is re-measured on each paint and, once per frame, after a resize or (for the last card, which is sticky) any
       scroll while the Trace view is shown.
       A hidden card or a hidden bounding scroller keeps the last cap. */
    function boundingScroller(card,view){
      if(card._liveBound && !(card._liveBound.contains && card._liveBound.contains(card)))card._liveBound=null;
      for(var at=card.parentElement || (card.parentNode && card.parentNode.host) || null;at && at!==doc.body && at!==doc.documentElement;at=at.parentElement || (at.parentNode && at.parentNode.host) || null){
        if(at.classList && at.classList.contains('explore-window'))return null;
        if(at===card._liveBound)return at;
        var style=view.getComputedStyle(at);
        if(style && /(auto|scroll)/.test(style.overflowY) && at.scrollHeight>at.clientHeight+1){card._liveBound=at;return at;}
      }
      return null;
    }
    function measurePageCap(card){
      var view=doc.defaultView || (typeof window!=='undefined'?window:null);
      if(!view || !view.getComputedStyle || !card.getBoundingClientRect || !card.style || !card.style.setProperty)return;
      var win=card.closest && card.closest('.explore-window'),fill=!!(win && !win.classList.contains('explore-window-automatic'));
      card.classList.toggle('dv-live-fill',fill);card.classList.toggle('dv-live-on-page',!fill);if(fill)return;
      // A hidden card (the Status panel hidden at a step) has no box: keep the last cap until it shows again.
      if(card.getClientRects && !card.getClientRects().length)return;
      // Sticky only as the last card of its column: a card after it (a log panel, Status controls) would slide under it.
      var follows=false;for(var next=card.nextElementSibling;next;next=next.nextElementSibling)if(next.classList && next.classList.contains('pwidget') && next.getClientRects && next.getClientRects().length){follows=true;break;}
      card.classList.toggle('dv-live-sticky',!follows);
      var scroller=boundingScroller(card,view);
      // A bounding scroller that is hidden (a closed Workbench page preview) has no box: keep the last cap until it shows.
      if(scroller && scroller.getClientRects && !scroller.getClientRects().length)return;
      var rect=card.getBoundingClientRect(),scale=card.offsetHeight?rect.height/card.offsetHeight || 1:1,bar=pageTop(view);
      var box=scroller?scroller.getBoundingClientRect():null,edge=box?Math.max(box.top,bar):bar,bottom=box?Math.min(box.bottom,view.innerHeight):view.innerHeight;
      var max=Math.max(160,Math.floor((bottom-Math.max(rect.top,edge)-8)/scale))+'px',sticky=Math.round(Math.max(0,edge-(box?box.top:0))/scale)+'px';
      if(card._livePageMax!==max){card._livePageMax=max;card.style.setProperty('--dv-live-card-max',max);}
      if(card._livePageSticky!==sticky){card._livePageSticky=sticky;card.style.setProperty('--dv-live-sticky-top',sticky);}
    }
    function pageCap(on){
      var card=host.parentElement,view=doc.defaultView,watch=host._livePageWatch;
      if(card && !(card.classList && card.classList.contains('pwidget')))card=null;
      if(!on || !card){
        if(host.classList)host.classList.remove('dv-live-on-page-body');
        if(card && card.classList && (card.classList.contains('dv-live-on-page') || card.classList.contains('dv-live-fill'))){
          card.classList.remove('dv-live-on-page');card.classList.remove('dv-live-fill');card.classList.remove('dv-live-sticky');card.style.removeProperty('--dv-live-card-max');card.style.removeProperty('--dv-live-sticky-top');
          card._livePageMax=card._livePageSticky=card._liveBound=null;
        }
        if(watch){host._livePageWatch=null;watch._view.removeEventListener('resize',watch);watch._view.removeEventListener('scroll',watch,true);}
        return;
      }
      host.classList.add('dv-live-on-page-body');measurePageCap(card);
      if(watch || !view || !view.addEventListener)return;
      var frame=view.requestAnimationFrame?function(f){view.requestAnimationFrame(f);}:function(f){view.setTimeout(f,16);},queued=false;
      watch=host._livePageWatch=function(ev){
        // A card with a card after it is measured again on a resize, not on a scroll: growing as the page scrolls would push
        // the next card down out of reach.
        var c=host.parentElement;if(ev && ev.type==='scroll' && c && c.classList && !c.classList.contains('dv-live-sticky'))return;
        if(queued)return;queued=true;
        frame(function(){queued=false;var c=host.parentElement;if(live && host._livePageWatch===watch && c && c.isConnected && c.classList.contains('pwidget'))measurePageCap(c);});
      };
      watch._view=view;view.addEventListener('resize',watch);view.addEventListener('scroll',watch,true);
    }
    // #1280: a successful Load reveals the loaded trace's top line (its request line). The trace itself can be taller than the
    // window now that the Spans list grows, and revealing all of it would align its top to the window's and move the page.
    function traceRevealTarget(){var selected=host.querySelector('.dv-trace-selected');return selected && (selected.querySelector('.dv-trace-request-line') || selected);}
    // The closest element above `node` (crossing a shadow root) whose content scrolls vertically: in the Trace view the panel
    // body (#1411), else the panel's container or none (the page).
    function scrollHolder(node){
      var view=doc.defaultView || (typeof window!=='undefined'?window:null);if(!view || !view.getComputedStyle)return null;
      for(var at=node.parentElement || (node.parentNode && node.parentNode.host) || null;at;at=at.parentElement || (at.parentNode && at.parentNode.host) || null){
        var style=view.getComputedStyle(at);if(style && /(auto|scroll)/.test(style.overflowY) && at.scrollHeight>at.clientHeight+1)return at;
      }
      return null;
    }
    function traceIcon(parent,kind){
      var svg=el(parent,'svg','icon','dv-trace-icon-svg');svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
      var shapes=kind==='show'?[['circle','ring',{cx:8,cy:8,r:5.5}],['circle','dot',{cx:8,cy:8,r:2.2,'class':'dv-trace-icon-fill'}]]:[['polyline','box',{points:'7,3 3,3 3,13 13,13 13,9'}],['polyline','head',{points:'9.5,3 13,3 13,6.5'}],['line','shaft',{x1:13,y1:3,x2:7.5,y2:8.5}]];
      shapes.forEach(function(shape){var node=el(svg,shape[0],shape[1],shape[2]['class'] || '');Object.keys(shape[2]).forEach(function(k){if(k!=='class')node.setAttribute(k,String(shape[2][k]));});});
    }
    // The Metrics overlay's connector line, once per view (#1136), below that view's button rows (#1162): it wraps, so its
    // height follows its text and must not move a button (#986). Same markup and dot tokens as the Jira connector, its own
    // class names so `.dv-live-connection` keeps naming the Jira connector alone.
    function metricsLine(parent,metrics){
      var metricsState=metrics.state==='ok'?(metrics.snapshot?'snapshot':metrics.demo?'demo':'connected'):{loading:'connecting',error:'error',approval:'approval'}[metrics.state] || 'disconnected';
      var metricsLabel={connected:'connected',demo:'demo',connecting:'connecting',error:'did not answer',approval:'needs approval'}[metricsState] || 'not connected';
      var metricsConnection=el(parent,'span','metrics-connection','dv-live-metrics-connection');metricsConnection.setAttribute('data-state',metricsState);metricsConnection.setAttribute('data-busy',String(!!metrics.busy));metricsConnection.setAttribute('role','status');
      el(metricsConnection,'i','dot','dv-live-metrics-dot');
      // A note on a good answer (a failed query beside answered ones) follows the refreshed time.
      var answered=metricsState==='connected' || metricsState==='demo',metricsText;
      if(metrics.source){
        // #943: "Grafana connected · 24h window · refreshed 10:42:13"; an error shows its note, which names the fix.
        var named=metrics.source+' '+metricsLabel;
        metricsText=metricsState==='error'?metrics.note || named:metricsState==='disconnected'?named:
          [named,metrics.window?metrics.window+' window':'',answered?metrics.checkedText:'',answered?metrics.note:''].filter(Boolean).join(' · ');
      }else metricsText=metricsState==='error'?'Metrics: '+metricsLabel+(metrics.note?' · '+metrics.note:''):
        ['Metrics: '+metricsLabel,metrics.checkedText].filter(Boolean).join(', ')+(answered && metrics.note?' · '+metrics.note:'');
      // #1265: an agent's snapshot names its time, so it is never read as live.
      if(metricsState==='snapshot')metricsText='Metrics: '+metrics.snapshot.charAt(0).toLowerCase()+metrics.snapshot.slice(1);
      if(!metrics.available && metrics.note)metricsText=metrics.note;
      // #1293: a refresh over a shown answer keeps the answer and says so.
      if(answered && metrics.busy)metricsText+=' · Refreshing…';
      // #1313: the Refresh now cooldown, as visible text (role=status) and not only in the button's tooltip. While off/on
      // waits after a failed answer, the line says that, and when the next try is, never "connecting".
      var waiting=metrics.refreshNow && metrics.refreshNow.waiting;
      if(waiting){metricsState='error';metricsConnection.setAttribute('data-state','error');metricsText=(metrics.source?metrics.source+' last':'Metrics: last')+' refresh failed at '+metrics.refreshNow.failedAtText+' · next try at '+metrics.refreshNow.nextTryText+(metrics.note?' · '+metrics.note:'');}
      else if(metrics.refreshNow && metrics.refreshNow.state==='cooldown' && metrics.refreshNow.untilText)metricsText+=' · Refresh now available at '+metrics.refreshNow.untilText;
      if(metrics.environment)metricsText+=' · '+metrics.environment;
      el(metricsConnection,'span','text','',metricsText);metricsConnection.title=metricsText;
      metricsConnection.hidden=!metrics.available && !metrics.note;
      return {el:metricsConnection,text:metricsText};
    }
    // #1131 (Chuck D1 D6 D8 D12): one header above the Jira and the Trace view. Top row: Jira | Trace, Env, Edit and the
    // Metrics overlay switch. Then Live | Over time, the Over time error and the day row. The Metrics connector line is not
    // here: each view draws it below its own button rows (metricsLine, #1162).
    // part: 'all', 'controls' (no Edit row; the Status controls panel) or 'edit' (only the Edit row; the Status panel
    // while a Status controls panel is shown, #1371).
    function sharedHeader(value,part){
      var header=el(host,'div','header','dv-status-header'),top=el(header,'div','top','dv-status-top'),trace=!!(value && value.mode==='trace');
      host._liveFocusControls={};
      if(part!=='edit'){
      // #1136: a board without ticket or epic references (snapshot().available false) has no Jira view, so no switch.
      var modes=el(top,'div','modes','dv-status-modes dv-status-segmented');modes.setAttribute('role','group');modes.setAttribute('aria-label','Status view');modes.hidden=!!(value && !value.available && trace);
      ['jira','trace'].forEach(function(mode){var count=value && value.trace?new Set(value.trace.entries.flatMap(function(e){return e.candidates.map(function(c){return c.traceId;});})).size:0;var control=button(modes,mode,'reader-button dv-status-mode',mode==='jira'?'Jira':'Trace'+(count?' · '+count:''),'setStatusMode');control._liveArgument=mode;control.setAttribute('aria-pressed',String((value && value.mode || 'jira')===mode));});
      var metrics=value && value.metrics || {available:false,enabled:false};
      if(metrics.environments && metrics.environments.length){
        var environmentLabel=el(top,'label','environment-label','dv-live-environment');
        el(environmentLabel,'span','caption','','Env');
        var environmentSelect=el(environmentLabel,'select','select','reader-button tbtn');environmentSelect.setAttribute('aria-label','Env');
        metrics.environments.forEach(function(id){var option=el(environmentSelect,'option',id,'',id);option.value=id;});
        environmentSelect.value=metrics.environment;
        if(!environmentSelect._liveChange){environmentSelect._liveChange=function(){var owner=host._livePanelApi;if(owner)owner.setMetricsEnvironment(environmentSelect.value);};environmentSelect.addEventListener('change',environmentSelect._liveChange);}
      }
      }
      if(part!=='controls'){
      // #828 shared-board Edit mode: Edit for editors, then a prominent Save N changes and Discard. On the top row, in both views, with or without tickets (#1136).
      var edit=value && value.edit || null,pending=edit?edit.pending:0,editing=!!(edit && edit.active),editRow=el(top,'div','edit','dv-live-edit-controls');
      var editControl=button(editRow,'edit','reader-button dv-live-edit','Edit','editStart');editControl.hidden=!(edit && edit.editable && !editing);editControl.disabled=!!(edit && (edit.blocked || edit.saving));
      // #1253: while a save runs, Save and Discard are inert but keep keyboard focus (aria-disabled, not disabled).
      var saveControl=button(editRow,'save','reader-button dv-live-save',edit && edit.saving?'Saving…':'Save '+pending+' change'+(pending===1?'':'s'),'editSave');saveControl.hidden=!(editing && pending);inert(saveControl,edit && edit.saving);
      var discardControl=button(editRow,'discard','reader-button dv-live-discard','Discard','editDiscard');discardControl.hidden=!(editing && pending);inert(discardControl,edit && edit.saving);
      var doneControl=button(editRow,'done','reader-button dv-live-edit-done','Done','editDone');doneControl.hidden=!(editing && !pending);
      host._liveFocusControls={edit:editControl,save:saveControl,discard:discardControl,done:doneControl};
      editRow.hidden=editControl.hidden && saveControl.hidden && discardControl.hidden && doneControl.hidden;
      }
      if(part==='edit')return;
      // Metrics (#939): an on/off switch, not a third view (D12). Shown only with a telemetry provider or demo, off by default, never persisted.
      var metricsSwitch=el(top,'button','metrics','dv-live-metrics');metricsSwitch.type='button';metricsSwitch.setAttribute('role','switch');metricsSwitch.setAttribute('aria-checked',String(!!metrics.enabled));metricsSwitch.hidden=!metrics.available;metricsSwitch._liveArgument=!metrics.enabled;
      el(el(metricsSwitch,'span','track','dv-live-switch-track'),'i','thumb','dv-live-switch-thumb').parentNode.setAttribute('aria-hidden','true');el(metricsSwitch,'span','label','','Metrics overlay');
      if(!metricsSwitch._liveClick){metricsSwitch._liveClick=function(){var owner=host._livePanelApi;if(owner)owner.setMetricsEnabled(metricsSwitch._liveArgument);};metricsSwitch.addEventListener('click',metricsSwitch._liveClick);}
      // #1293 Refresh now, beside the switch while Metrics is on in Live: busy while a refresh runs, then a 60 s
      // cooldown named in its tooltip. aria-disabled keeps keyboard focus on it through both.
      var refreshNow=metrics.refreshNow || {state:'off'},pastDay=!!(value && value.overTime && value.overTime.active);
      var refreshControl=el(top,'button','metrics-refresh','dv-live-metrics-refresh');refreshControl.type='button';refreshControl.setAttribute('aria-label','Refresh metrics now');
      var recycle=el(refreshControl,'svg','icon','dv-live-metrics-refresh-icon');recycle.setAttribute('viewBox','0 0 16 16');recycle.setAttribute('aria-hidden','true');recycle.setAttribute('focusable','false');
      el(recycle,'path','arc','').setAttribute('d','M13 8a5 5 0 1 1-1.46-3.54');el(recycle,'polyline','head','').setAttribute('points','12.5 1.5 12.5 4.5 9.5 4.5');
      refreshControl.hidden=!metrics.available || !metrics.enabled || refreshNow.state==='off' || !!metrics.demo || !!metrics.snapshot || pastDay;
      inert(refreshControl,refreshNow.state==='busy' || refreshNow.state==='cooldown');
      if(refreshNow.state==='busy')refreshControl.setAttribute('aria-busy','true');else refreshControl.removeAttribute('aria-busy');
      refreshControl.title=refreshNow.title || 'Refresh now';
      if(!refreshControl._liveClick){refreshControl._liveClick=function(){var owner=host._livePanelApi;if(owner && refreshControl.getAttribute('aria-disabled')!=='true' && typeof owner.refreshMetricsNow==='function')owner.refreshMetricsNow();};refreshControl.addEventListener('click',refreshControl._liveClick);}
      // #1294: how the overlay draws, only while it is on: Cards (default) or Outline.
      var styleGroup=el(top,'div','metrics-style','dv-status-segmented dv-live-metrics-style');styleGroup.setAttribute('role','group');styleGroup.setAttribute('aria-label','Metrics style');
      styleGroup.hidden=!(metrics.available && metrics.enabled && metrics.styleChoice);
      [['cards','Cards','A metric card beside each connection'],['outline','Outline','Outline each carrier in its metric colour. Hover or focus shows its card; click, Enter or Space opens the details']].forEach(function(item){
        var choice=button(styleGroup,item[0],'reader-button dv-live-metrics-style-choice',item[1],'setMetricsStyle');choice._liveArgument=item[0];choice.title=item[2];
        choice.setAttribute('aria-pressed',String((metrics.style || 'cards')===item[0]));
      });
      var available=value && value.available,hasData=available && value.hasData;
      // Live and Over time are the two modes (#929, Chuck 2026-11-04), in a row of their own. The selected one is filled. Live returns from a past day; while selected it still turns colors off (D6).
      var over=value && value.overTime,past=!!(over && over.active);
      // #1138: a board with no Jira references has Live | Over time whenever the controller offers its local day list,
      // and a past day always keeps its way back to Live.
      var timed=hasData || past || !available && !!over;
      var time=el(header,'div','time','dv-live-time dv-status-segmented');time.setAttribute('role','group');time.setAttribute('aria-label','Status time');
      var toggle=button(time,'toggle','reader-button dv-live-toggle','Live',past?'overTimeClose':'setEnabled');toggle.hidden=!timed;time.hidden=!timed;
      // On a board with no Jira references there are no ticket colors, so a click on the selected Live changes nothing.
      toggle._liveArgument=value?!available || !value.enabled:false;toggle.setAttribute('aria-pressed',String(!!(value && value.enabled) && !past));
      // #1253: while history loads the button is inert but keeps keyboard focus; the slider takes it when the day shows.
      var overTime=button(time,'over-time','reader-button dv-live-over-time',over && over.loading?'Loading history'+(over.progress?' '+over.progress:'')+'…':'Over time','overTime');overTime.hidden=!timed || !over || !over.available;overTime.disabled=!!(over && over.disabled && !over.loading);inert(overTime,over && over.loading);overTime.setAttribute('aria-pressed',String(past));
      host._liveFocusControls.overTime=overTime;
      var overStatus=el(header,'p','over-time-status','dv-live-over-time-status',timed && over && over.error?over.error:'');overStatus.setAttribute('role','status');overStatus.hidden=!overStatus.textContent;
      // Day buttons: on the slider row, and on a row of their own for a demo in Live mode, which has no slider. A demo's buttons move its own day.
      // The demo's Live row and the note about other columns belong to the Jira view.
      if(timed && (past || value.demo && !trace)){
        var demoDays=value.demo,row=el(header,'div','day-row','dv-live-day-row'+(past?' dv-live-over-time-row':'')+(demoDays?' dv-live-demo':''));
        // #1082: the selected day, larger than the epic key; a day dated today reads TODAY with its date beside it.
        if(past){var heading=el(row,'div','heading','dv-live-over-time-heading');el(heading,'strong','day','dv-live-over-time-day',over.today?'TODAY':over.label);el(heading,'span','date','dv-live-over-time-date',over.today?over.label:'').hidden=!over.today;}
        var previousDay=button(row,'previous','reader-button dv-live-step','<',demoDays?'prevDemo':'overTimeStep');previousDay._liveArgument=-1;previousDay.setAttribute('aria-label','Previous day');previousDay.disabled=demoDays?demoDays.first:over.index<=0;
        if(past){
          el(row,'span','first','dv-live-over-time-end',over.first);
          var slider=el(row,'input','slider','dv-live-over-time-slider');slider.type='range';slider.min='0';slider.max=String(over.count-1);slider.step='1';slider.setAttribute('aria-label','Day');
          if(slider.value!==String(over.index))slider.value=String(over.index);slider.setAttribute('aria-valuetext',over.label);
          if(!slider._liveInput){slider._liveInput=function(){var owner=host._livePanelApi;if(owner)owner.overTimeDay(Number(slider.value));};slider.addEventListener('input',slider._liveInput);}
          el(row,'span','last','dv-live-over-time-end',over.last);
        }
        var nextDay=button(row,'next','reader-button dv-live-step','>',demoDays?'nextDemo':'overTimeStep');nextDay._liveArgument=1;nextDay.setAttribute('aria-label','Next day');nextDay.disabled=demoDays?demoDays.ended:over.index>=over.count-1;
        if(past && !trace && hasData)el(row,'p','note','dv-live-over-time-note','Status as of '+over.label+' · other columns show today').setAttribute('role','status');
      }
    }
    // The Jira connector line: Demo and Snapshot name themselves here, with the refreshed time (#1371: in the Status
    // controls panel when one is shown).
    function connectionLine(parent,value){
      var conn=value && value.connection || {state:'none'},connLabel={disconnected:'not connected',approval:'needs approval',connecting:'connecting',connected:'connected',error:'error',demo:'demo',snapshot:''}[conn.state];
      var connection=el(parent,'span','connection','dv-live-connection');connection.setAttribute('data-state',conn.state);connection.setAttribute('data-busy',String(!!conn.busy));connection.setAttribute('role','status');
      var connWho=(conn.source || '')+(connLabel && connLabel!==String(conn.source || '').toLowerCase()?' '+connLabel:'');
      el(connection,'i','dot','dv-live-connection-dot');el(connection,'span','text','',[connWho,conn.checkedText].filter(Boolean).join(', '));
      var gh=conn.github || {state:'none'},ghLabel={connecting:'GitHub connecting',connected:'GitHub connected',error:'GitHub did not answer'}[gh.state];
      var github=el(connection,'span','github','dv-live-connection-github',ghLabel || '');github.setAttribute('data-state',gh.state);github.setAttribute('data-busy',String(!!gh.busy));github.hidden=!ghLabel;
      connection.hidden=!(value && value.available) || conn.state==='none';
      return {el:connection,who:connWho,conn:conn,github:ghLabel};
    }
    // #1371: the Status controls panel: the header's view controls, then the connector lines and the provider action.
    function paintControls(value){
      epoch=host._livePaintEpoch=(host._livePaintEpoch || 0)+1;var focused=activeElement();if(!host.contains(focused))focused=null;
      sharedHeader(value,'controls');
      var row=el(host,'div','status','dv-live-status dv-status-controls-status'),text=el(row,'div','text','dv-live-status-text');
      var metrics=value && value.metrics || {available:false,enabled:false},connection=connectionLine(text,value).el,metricsConnection=metricsLine(text,metrics);
      var actionLabel=(value && value.available || metrics.available) && value && value.actionLabel || '';
      var action=button(row,'action','reader-button dv-live-action',actionLabel,'runAction');action.hidden=!actionLabel;
      row.hidden=connection.hidden && metricsConnection.el.hidden && action.hidden;
      sweep(host);if(host._columnPanel)mountPanelColumns(host,host._columnPanel,host._columnState,focused);
      if(focused && host.contains(focused) && activeElement()!==focused && focused.focus)focused.focus({preventScroll:true});
      settleFocus(value);
    }
    function paint(value){
      if(!live)return;
      // Defer the newest evidence repaint until the active resize finishes.
      // Replacing text headers mid-gesture would release pointer capture.
      if(host._panelColumnsBusy && host._panelColumnsBusy()){host._panelColumnsPending=function(){paint(value);};return;}
      if(role==='controls'){paintControls(value);return;}
      if(host._panelColumnsCleanup)host._panelColumnsCleanup();
      epoch=host._livePaintEpoch=(host._livePaintEpoch || 0)+1;var focused=activeElement();if(!host.contains(focused))focused=null;host._liveFocusControls={};
      away=controlsElsewhere();
      sharedHeader(value,away?'edit':'all');
      if(value && value.mode==='trace'){traceBody(value);sweep(host);if(host._columnPanel)mountPanelColumns(host,host._columnPanel,host._columnState,focused);pageCap(true);revealTraceFocus();settleFocus(value);return;}
      pageCap(false);
      var head=el(host,'div','head','dv-live-head');host._liveHead=head;
      // #986/#1162: the first row is the counts, then the provider action, then First blocker in a fixed slot at its top right, so
      // neither changing counts nor a button appearing can move it. The counts wrap onto more lines so every one shows in full;
      // that moves only what is below. Status text has the row below and wraps in full.
      var controls=el(head,'div','controls','dv-live-controls'),countRow=el(controls,'div','counts','dv-live-counts'),statusRow=el(head,'div','status','dv-live-status'),statusLine=el(statusRow,'div','text','dv-live-status-text');
      var available=value && value.available,hasData=available && value.hasData;
      // Without data the strip stays as an empty spacer (no name), so the action keeps its place when data arrives.
      if(hasData){countRow.setAttribute('role','region');countRow.setAttribute('aria-label','Status counts');}else{countRow.removeAttribute('role');countRow.removeAttribute('aria-label');}
      var missingWork=value && value.missingWork || {count:0,painted:false};
      var missingCount=el(countRow,'span','count-missing-work','dv-live-count'+(hasData && missingWork.count && missingWork.painted?' dv-live-missing':''),'Missing work '+missingWork.count);
      missingCount.setAttribute('data-live-count','missing-work');missingCount.setAttribute('title','Unlinked work items on nodes and connections; each occurrence counts.');missingCount.hidden=!hasData || !missingWork.count;
      states.forEach(function(state){var count=el(countRow,'span','count-'+state,'dv-live-count'+(hasData && value && value.enabled && value.counts[state]?' dv-live-'+state:''),state+' '+(value?value.counts[state]:0));count.setAttribute('data-live-count',state);count.hidden=!hasData || !value.counts[state];});
      var metrics=value && value.metrics || {available:false,enabled:false},proof=metrics.proof;
      // #1371: while a Status controls panel is shown, the connector lines are there, not here.
      var line=away?{el:{hidden:true},who:'',conn:{},github:''}:connectionLine(statusLine,value),connection=line.el,connWho=line.who,conn=line.conn,ghLabel=line.github;
      var metricsConnection=away?{el:{hidden:true},text:''}:metricsLine(statusLine,metrics);
      var note=el(statusLine,'span','note','dv-live-note',available?value.note.text:'');note.setAttribute('role','status');note.setAttribute('data-kind',value?value.note.kind:'info');note.hidden=!available || !value.note.text;
      var actionLabel=(available || metrics.available) && value && value.actionLabel || '';
      var action=button(controls,'action','reader-button dv-live-action',actionLabel,'runAction');action.hidden=!actionLabel || away;
      // #828 Edit mode: its buttons are in the shared header (#1136); its reason and notice are in this status row.
      var edit=available && value.edit || null,editing=!!(edit && edit.active);
      // A fixed slot and size, last in the row so a button appearing to its left cannot move it (#986). "No blockers" only when that is true: blockers off the current path, or with colors off, leave "First blocker" greyed out.
      var first=button(controls,'first','reader-button dv-live-first',value && (value.firstBlocker || (value.blockers || []).length)?'First blocker':'No blockers','firstBlocker');first.disabled=!(value && value.firstBlocker) || !hasData;
      // Without data its slot stays reserved but unseen and inert, so nothing moves when data arrives (#1162).
      if(hasData){first.removeAttribute('data-reserved');first.removeAttribute('tabindex');first.removeAttribute('aria-hidden');}
      else{first.setAttribute('data-reserved','true');first.setAttribute('tabindex','-1');first.setAttribute('aria-hidden','true');}
      var reason=el(statusLine,'span','edit-reason','dv-live-edit-reason',edit && edit.editable && edit.blocked?edit.blocked:'');reason.hidden=!reason.textContent;
      var editNotice=el(statusLine,'span','edit-notice','dv-live-edit-notice',edit && edit.notice?edit.notice.text:'');editNotice.setAttribute('role','status');editNotice.setAttribute('data-kind',edit && edit.notice?edit.notice.kind:'info');editNotice.hidden=!editNotice.textContent;
      // #1253: the notice can take focus from script (tabindex -1, not a Tab stop) when an edit control has nothing to hand focus to.
      if(editNotice.textContent)editNotice.setAttribute('tabindex','-1');else editNotice.removeAttribute('tabindex');host._liveFocusControls.notice=editNotice;
      controls.hidden=action.hidden && !hasData;statusRow.hidden=(!available || !(hasData || value.note.text)) && !reason.textContent && !editNotice.textContent && metricsConnection.el.hidden || connection.hidden && metricsConnection.el.hidden && note.hidden && reason.hidden && editNotice.hidden;
      head.hidden=controls.hidden && statusRow.hidden;
      // The tooltip repeats the whole status text.
      var statusText=[connection.hidden?'':[connWho,conn.checkedText].filter(Boolean).concat(ghLabel?[ghLabel]:[]).join(', '),metricsConnection.el.hidden?'':metricsConnection.text,note.textContent,reason.textContent,editNotice.textContent].filter(Boolean).join(' · ');
      if(statusText)statusRow.setAttribute('title',statusText);else statusRow.removeAttribute('title');
      if(!available && !proof)el(host,'p','empty','dv-live-empty','This page has no ticket references.');
      // #1253: without any provider (a plain web host) say what live status needs, and list the authored tickets and PRs without a state.
      if(available && value.noProvider){
        var offline=el(host,'div','offline','dv-live-offline');
        el(offline,'p','note','dv-live-offline-note','Live ticket status needs a host with a Jira connector (claude.ai).').setAttribute('role','note');
        if(!hasData){
          var listed=[];el(offline,'h3','tickets-heading','','Tickets');var authored=el(offline,'ul','tickets','dv-live-offline-tickets');authored.setAttribute('aria-label','Tickets');
          value.tickets.forEach(function(item){var row=el(authored,'li',item.rowId || item.key,'dv-live-offline-ticket');if(item.key)link(row,'key',item.key,item.url);else el(row,'span','missing','',item.title+' · Missing work');item.urls.forEach(function(url){listed.push(url);prLink(row,url);});});
          var otherPRs=value.noProvider.prs.filter(function(url){return listed.indexOf(url)<0;});
          if(otherPRs.length){el(offline,'h3','prs-heading','','Pull requests');var prList=el(offline,'ul','prs','dv-live-offline-tickets');otherPRs.forEach(function(url){prLink(el(prList,'li',url,'dv-live-offline-ticket'),url);});}
        }
      }
      if(hasData || proof || (metrics.logDetails || []).length || value && value.activity.length){
        var body=el(host,'div','body','dv-live-panel-body'),epic=value.epic || {keys:[]};
        if(hasData){
        // Epic header box (#765): the epic is shown large inside the panel, never in the title bar. The old verdict line is gone.
        var box=el(body,'div','epic','dv-live-epic'),completion=el(box,'div','completion','dv-live-completion'),svg=el(completion,'svg','ring','');svg.setAttribute('viewBox','0 0 44 44');svg.setAttribute('aria-hidden','true');
        ['track','done'].forEach(function(kind){var circle=el(svg,'circle',kind,'dv-live-ring-'+kind);circle.setAttribute('cx','22');circle.setAttribute('cy','22');circle.setAttribute('r','18');circle.setAttribute('pathLength','100');if(kind==='done')circle.setAttribute('stroke-dasharray',(value.readiness.total?100*value.readiness.done/value.readiness.total:0)+' 100');});
        el(completion,'strong','count','',value.readiness.done+'/'+value.readiness.total+' carriers done');
        var main=el(box,'div','main','dv-live-epic-main');
        if(epic.keys.length){
          var initiative=epic.initiatives && epic.initiatives.length;
          if(initiative)el(main,'div','scope','dv-live-scope',(initiative>1?'Initiatives':'Initiative')+' · '+epic.epics.length+' '+(epic.epics.length===1?'epic':'epics'));
          var keyRow=el(main,'div','keys','dv-live-epic-keys');link(keyRow,'key',epic.keys[0],epic.url).className='nbacklink dv-live-epic-key';if(epic.keys.length>1)el(keyRow,'span','more','dv-live-epic-more','+'+(epic.keys.length-1)+' more');
          el(main,'div','title','dv-live-epic-title',epic.title || '');
          var pill=el(main,'span','state','dv-live-state-pill dv-live-epic-state'+(value.enabled && epic.state?' dv-live-'+epic.state:''),epic.state || 'No status');pill.hidden=!epic.state;

        }
        var progress=el(main,'div','progress','dv-live-epic-progress',epic.done+' of '+epic.stories+' stories done · '+epic.onDiagram+' of '+epic.stories+' on diagram');
        var countParts=[epic.blocked+' blocked',epic.waiting+' waiting'];if(epic.keys.length)countParts.push(epic.outside+(epic.initiatives && epic.initiatives.length?' outside scope':' outside epic'));if(epic.ready)countParts.unshift(epic.initiatives && epic.initiatives.length?'Diagram ready to demo':'Ready to demo');
        el(main,'div','counts','dv-live-epic-counts',countParts.join(' · '));
        }
        if(proof)proofBox(body,proof);
        if(hasData){
        // Tickets first and tall (#765); lane data stays on step pills, row stripes and Blockers lanes (#767).
        el(body,'h3','tickets-heading','','Tickets');
        // #1241: the desktop Workbench says how a row attaches its ticket, and the keyboard way.
        if(value.ticketDrag)el(body,'p','tickets-drag-hint','dv-live-tickets-hint','Drag a row onto a node or connection to attach its ticket; Undo removes it. Keyboard: select the node or connection, then Inspect → Tracking → Add ticket.');
        // #1497: the NOT ON DIAGRAM tickets can go first, so the work still to place on the diagram is easy to find.
        var notOnDiagram=function(item){return item.tag==='NOT ON DIAGRAM';},offDiagram=value.tickets.filter(notOnDiagram).length,firstOn=!!host._liveNotOnDiagramFirst && offDiagram>0;
        if(offDiagram){var ticketTools=el(body,'div','tickets-tools','dv-live-tickets-tools'),first=el(ticketTools,'button','not-on-diagram-first','tbtn dv-live-not-on-diagram-first','Not on diagram first ('+offDiagram+')');
          first.type='button';first.setAttribute('aria-pressed',firstOn?'true':'false');
          if(!first._liveFirstClick){first._liveFirstClick=function(){if(host._liveFirstHandler)host._liveFirstHandler();};first.addEventListener('click',first._liveFirstClick);}}
        var scroll=el(body,'div','scroll','dv-live-tickets-scroll'),table=el(scroll,'table','table','dv-live-tickets');table.setAttribute('aria-label','Tickets');
        var tr=el(el(table,'thead','thead',''),'tr','tr',''),sort=host._liveTicketSort;
        ['Key','Title','State','Owner','Depends on','PRs'].forEach(function(label){
          var th=el(tr,'th',label,'');th.setAttribute('scope','col');
          var field=label.toLowerCase();
          if(field==='key' || field==='title' || field==='state' || field==='owner'){
            th.setAttribute('aria-sort',sort && sort.field===field?sort.direction:'none');
            var control=el(th,'button','sort','dv-live-sort');control.type='button';control._liveSortKey=field;
            if(!control._liveSortClick){control._liveSortClick=function(){if(host._liveSortHandler)host._liveSortHandler(control._liveSortKey);};control.addEventListener('click',control._liveSortClick);}
            el(control,'span','label','',label);
            var cue=el(control,'span','cue','dv-live-sort-cue',sort && sort.field===field?(sort.direction==='ascending'?'▲':'▼'):'');cue.setAttribute('aria-hidden','true');
          }else th.textContent=label;
        });
        var ordered=sortedTickets(value.tickets,sort);if(firstOn)ordered=ordered.filter(notOnDiagram).concat(ordered.filter(function(item){return !notOnDiagram(item);}));
        var tbody=el(table,'tbody','tbody','');ordered.forEach(function(item){
          var dragging=!!item.key && (editing || !!value.ticketDrag),rowId=item.rowId || item.key;
          var row=el(tbody,'tr',rowId,'dv-live-ticket-row'+(dragging?' dv-live-draggable':''));if(item.key)row.setAttribute('data-live-ticket',item.key);else{row.removeAttribute('data-live-ticket');row.setAttribute('data-missing-work',item.placeholderId || 'unnamed');}
          // Edit mode and the desktop Workbench (#1241): a row drags its key onto a node or an edge (the board adds it there; drag only, #825).
          if(dragging){row.setAttribute('draggable','true');if(value.ticketDrag)row.setAttribute('title','Drag onto a node or connection to attach '+item.key+'. Undo removes it.');else row.removeAttribute('title');}
          else{row.removeAttribute('draggable');row.removeAttribute('title');}
          if(!row._liveDrag){row._liveDrag=function(ev){if(row.getAttribute('draggable')!=='true' || !ev.dataTransfer)return;var key=row.getAttribute('data-live-ticket');ev.dataTransfer.setData('application/x-flowview-ticket',key);ev.dataTransfer.setData('text/plain',key);ev.dataTransfer.effectAllowed='copy';};row.addEventListener('dragstart',row._liveDrag);}if(item.laneColor)row.style.setProperty('--dv-live-lane-color',item.laneColor);else row.style.removeProperty('--dv-live-lane-color');
          // The keyed renderer keeps data rows and controls in order. #1497: an informational tag is a small chip in the
          // Key cell, under the link and the epic line; it never widens the column (see .dv-live-coverage).
          var keyCell=el(row,'td','key','dv-live-ticket-key');keyCell.setAttribute('tabindex','-1');if(item.key)link(keyCell,'link',item.key,item.url);else el(keyCell,'span','blank','','—');if(item.epicLabel)el(keyCell,'div','epic','dv-live-ticket-epic',item.epicLabel);
          if(item.tag)el(el(keyCell,'div','coverage','dv-live-coverage'),'span','tag','dv-live-coverage-tag',item.tag);
          el(row,'td','title','dv-live-ticket-title',item.title);
          el(el(row,'td','state',''),'span','pill','dv-live-state-pill'+(value.enabled && states.indexOf(item.state)>=0?' dv-live-'+item.state:''),item.state);
          var ownerCell=el(row,'td','owner','dv-live-ticket-owner');if(item.ownerUrl)link(ownerCell,'link',item.owner,item.ownerUrl);else el(ownerCell,'span','text','',item.owner);var depends=el(row,'td','depends','dv-live-ticket-depends');(item.dependsOn || []).forEach(function(dep){depButton(depends,dep.key,dep);});
          var prs=el(row,'td','prs','dv-live-ticket-prs'),links=item.prs && item.prs.links || [],covered=links.map(function(pr){return pr.url;});
          links.forEach(function(pr){prLink(prs,pr);});item.urls.forEach(function(url){if(covered.indexOf(url)<0)prLink(prs,url);});
          // Jira's Development count stays informational; it is shown only when it says more than the icons do.
          if(item.prs && item.prs.count>links.length){var summary=el(prs,'span','summary','dv-live-pr-summary',item.prs.count+' '+item.prs.state);summary.setAttribute('title','Jira Development field: '+item.prs.count+' '+item.prs.state+' pull request'+(item.prs.count===1?'':'s')+'. Jira does not expose the link.');}
        });
        }
        if(proof)proofTable(body,proof);
        logDetails(body,metrics.logDetails || []);
        if(hasData){
        excludedStories(body,value.excluded || []);
        // A light hint only: the agent, not the page, writes to Jira.
        var suggestions=value.suggestions || [],suggest=el(body,'p','suggest','dv-live-suggest',suggestions.length?suggestions.length+' authored '+(suggestions.length===1?'dependency':'dependencies')+' ('+suggestions.map(function(item){return item.ticket+' → '+item.on;}).join(', ')+') '+(suggestions.length===1?'has':'have')+' no Jira link. Suggest link in Jira':'');suggest.hidden=!suggestions.length;
        if(!suggestions.length)suggest.remove();
        el(body,'h3','blockers-heading','','Blockers and dependency chains');var blockers=el(body,'ul','blockers','dv-live-blockers');
        value.blockers.forEach(function(item){var row=el(blockers,'li',item.key,'dv-live-blocker');link(row,'key',item.key,item.url);el(row,'span','state','dv-live-state-pill'+(states.indexOf(item.state)>=0?' dv-live-'+item.state:''),item.state);el(row,'span','lanes','dv-live-blocker-lanes',item.lanes);el(row,'span','downstream','dv-live-downstream',item.downstream);if(item.state==='missing')el(row,'span','missing','dv-live-missing-detail','not found in Jira (deleted, renamed, or no permission)');});
        // One row per chain: each hop is the same bounded button, "holds" between hops.
        var chains=el(body,'ul','chains','dv-live-chains'),depOf=function(key){var found=null;value.tickets.some(function(ticket){return (ticket.dependsOn || []).some(function(dep){if(dep.key===key)found=dep;return !!found;});});
          var entry=value.states[key],state=found?found.state:entry && states.indexOf(entry.state)>=0?entry.state:'missing';return {key:key,state:state,tone:found?found.tone:state==='done'?'done':state==='blocked' || state==='missing'?'red':'grey',reason:found?found.reason:''};};
        (value.chains || []).forEach(function(chain){var row=el(chains,'li',chain.join('>'),'dv-live-chain');chain.forEach(function(key,index){if(index)el(row,'span','holds-'+index,'dv-live-chain-holds','holds');
          var dep=depOf(key);if(index===chain.length-1){var last=value.tickets.filter(function(ticket){return ticket.key===key;})[0];dep={key:key,state:last?last.state:dep.state,tone:last && last.waiting?last.waiting:last && last.state==='done'?'done':'none',reason:''};}
          depButton(row,'hop-'+index,dep);});});
        if(!value.blockers.length && !(value.chains || []).length)el(body,'p','none','dv-live-none','None');
      }
        el(body,'h3','activity-heading','','Activity');var activity=el(body,'ol','activity','dv-live-activity');if(!value.activity.length)el(body,'p','activity-none','dv-live-none','None yet');value.activity.forEach(function(item,index){
          var telemetry=item.type==='telemetry',row=el(activity,'li',(telemetry?'telemetry-':'jira-')+index,'dv-live-activity-entry',telemetry?null:item.key+' · '+(item.added?'added to epic · not on diagram':item.old+' → '+item.state)+' · '+item.relative);
          row.setAttribute('data-activity-type',telemetry?'telemetry':'jira');
          if(telemetry){row.setAttribute('data-activity-kind',item.kind);row.setAttribute('data-activity-carrier',item.carrier);}else{row.removeAttribute('data-activity-kind');row.removeAttribute('data-activity-carrier');}
          if(telemetry)el(row,'span','text','',item.title+' · '+item.text+' · '+item.relative);
          if(telemetry && item.url)link(row,'source','Source',item.url);
          if(item.at)row.setAttribute('data-updated-at',item.at);else row.removeAttribute('data-updated-at');
        });
      }
      if(!hasData && value && (value.excluded || []).length)excludedStories(el(host,'div','audit','dv-live-panel-body'),value.excluded);
      // #758: a built page carries an agent guide block; tell editors where it is. Nothing is painted without it.
      if(doc.getElementById('dv-agent-guide'))el(host,'p','agent-guide','dv-live-agent-guide',"Editors: ask your agent to read this page's agent guide (id dv-agent-guide)");
      sweep(host);if(host._columnPanel)mountPanelColumns(host,host._columnPanel,host._columnState,focused);
      if(value && !value.enabled && typeof liveStatusClass==='function')host.querySelectorAll('[data-live-appearance],.dv-live-state-pill,.dv-live-count').forEach(function(node){liveStatusClass(node,null);});
      if(typeof liveStatusClass==='function')states.forEach(function(state){host.querySelectorAll('.dv-live-'+state).forEach(function(node){liveStatusClass(node,state);});});
      if(typeof liveStatusClass==='function')liveStatusClass(missingCount,hasData && missingWork.count && missingWork.painted?'missing':null);
      if(typeof liveStatusInk==='function')host.querySelectorAll('.dv-live-state-pill:not([data-live-appearance])').forEach(function(node){liveStatusInk(node,null);});
      if(focused && host.contains(focused) && activeElement()!==focused && focused.focus)focused.focus({preventScroll:true});
      settleFocus(value);
    }
    /* #1371: each Status panel can be repainted when a Status controls panel appears, goes or is shown or hidden (a
       ResizeObserver on its host sees display changes: the Panels menu, a View or a step hiding it). */
    var entry={host:host,api:function(){return api;},repaint:function(){if(live && api)paint(api.snapshot());}},seen=null,watch=null,ending=false;
    (role==='controls'?controlPanels:statusPanels).push(entry);
    function controlsChanged(){var now=panelShown(host);if(now===seen)return;seen=now;if(api)repaintStatus(api);}
    entry.check=controlsChanged;
    if(role==='controls' && typeof ResizeObserver!=='undefined'){watch=new ResizeObserver(controlsChanged);watch.observe(host);}
    function cleanup(){if(!live)return;live=false;stopFocusWatch();pageCap(false);
      var list=role==='controls'?controlPanels:statusPanels,at=list.indexOf(entry);if(at>=0)list.splice(at,1);if(watch)watch.disconnect();
      var owner=api;host._livePanelApi=null;host._liveSortHandler=null;host._liveFirstHandler=null;if(offChange)offChange();if(offDestroy)offDestroy();if(offReady)offReady();
      if(role==='controls' && owner && !ending)repaintStatus(owner,[entry]);}
    host._panelMotionCleanup=cleanup;
    function connect(controller){if(!live || api)return;api=controller;host._livePanelApi=api;if(offReady)offReady();paint(api.snapshot());offChange=api.onChange(paint);offDestroy=api.onDestroy(function(){var value=api.snapshot();value.metrics=Object.assign({},value.metrics,{proof:null,available:false,enabled:false});value.trace=Object.assign({},value.trace,{entries:[],selected:null,available:false,enabled:false});paint(value);ending=true;cleanup();});
      if(role==='controls'){seen=panelShown(host);repaintStatus(api);}}
    var controller=typeof liveStatusControllerFor==='function'?liveStatusControllerFor(host):null;
    if(controller)connect(controller);else {paint(null);if(typeof liveStatusWhenReady==='function')offReady=liveStatusWhenReady(host,connect);}
  }
  liveStatusPanelMount=mount;
  var LIVE_STYLES=String.raw`
/* #1131: the header shared by the Jira and Trace views. Segments keep the reader's button look (#863); the selected one is filled. */
.dv-status-header{display:flex;flex-direction:column;gap:8px;margin:0 0 12px;padding-bottom:10px;border-bottom:1px solid var(--explore-border)}
.dv-live-edit-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dv-live-metrics-connection>span{min-width:0;overflow-wrap:anywhere}
/* #1162: in the Trace view the Metrics line sits directly under the controls row. */
.dv-live-trace>.dv-live-metrics-connection{display:flex;margin:6px 0;font:11px/1.5 'IBM Plex Mono',monospace}
:is(.pt-live-status,.pt-status-controls) .dv-live-head .tbtn.dv-live-first[data-reserved]{visibility:hidden;}
.dv-status-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.dv-status-segmented{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.dv-live-environment{display:inline-flex;align-items:center;gap:6px;font:11px/1.5 'IBM Plex Mono',monospace;color:var(--dtext)}
.dv-live-metrics{display:inline-flex;align-items:center;gap:8px;margin-left:auto;padding:2px 0;border:0;background:none;color:var(--dink);font:12px/1.4 'IBM Plex Sans',sans-serif;cursor:pointer}
.dv-live-switch-track{position:relative;flex:none;width:30px;height:16px;border-radius:999px;background:var(--dfaint,#9aa3ad);transition:background-color .15s}
.dv-live-switch-thumb{position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:transform .15s}
.dv-live-metrics[aria-checked="true"] .dv-live-switch-track{background:var(--dv-live-active)}
.dv-live-metrics[aria-checked="true"] .dv-live-switch-thumb{transform:translateX(14px)}
.dv-live-metrics:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:3px;border-radius:4px}
.dv-live-metrics-refresh{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;min-width:24px;padding:0;border:1px solid var(--dline,currentColor);border-radius:6px;background:none;color:var(--dink);cursor:pointer}
.dv-live-metrics-refresh[hidden]{display:none}
.dv-live-metrics-refresh[aria-disabled="true"]{opacity:.5;cursor:default}
.dv-live-metrics-refresh:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:2px}
.dv-live-metrics-refresh-icon{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.dv-live-metrics-refresh[aria-busy="true"] .dv-live-metrics-refresh-icon{animation:dv-live-refresh-spin 1s linear infinite}
@keyframes dv-live-refresh-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.dv-live-metrics-refresh-icon{animation:none!important}}
@media(prefers-reduced-motion:reduce){.dv-live-switch-track,.dv-live-switch-thumb{transition:none}}
.dv-status-header>.dv-live-over-time-status{margin:0;font:11px/1.5 'IBM Plex Mono',monospace}
.dv-status-header>.dv-live-day-row{margin-top:0}
:is(.pt-live-status,.pt-status-controls) .dv-live-metrics-style .tbtn[aria-pressed="true"],:is(.pt-live-status,.pt-status-controls) .dv-status-modes .tbtn.dv-status-mode[aria-pressed="true"],:is(.pt-live-status,.pt-status-controls) .dv-live-trace .tbtn.dv-trace-candidate[aria-pressed="true"],:is(.pt-live-status,.pt-status-controls) .dv-live-trace .tbtn.dv-trace-show[aria-pressed="true"]{background:var(--dv-live-active);color:#fff;border-color:var(--dv-live-active)}
.dv-live-trace{font-size:12px}.dv-live-trace p{margin:6px 0;overflow-wrap:anywhere}.dv-trace-mode-status:empty{display:none}
.dv-trace-direct{border:1px solid var(--explore-border);border-radius:6px;padding:10px;margin:10px 0}.dv-trace-input-label{display:grid;gap:4px;margin:8px 0}.dv-trace-check-label{display:flex;align-items:center;gap:6px;margin:8px 0}.dv-trace-input{box-sizing:border-box;width:100%;min-width:0;font:inherit;color:inherit;background:transparent;border:1px solid var(--explore-border);border-radius:4px;padding:6px}.dv-trace-arguments{white-space:pre-wrap;overflow-wrap:anywhere;max-height:200px;overflow:auto;font-size:10px}.dv-trace-direct-report{padding:8px;border:1px solid var(--explore-border);margin-top:8px}
.dv-trace-config>summary,.dv-trace-time>summary,.dv-trace-diagnostics>summary{cursor:pointer;overflow-wrap:anywhere}.dv-trace-config-action{margin-left:.4em;color:var(--dfaint)}.dv-trace-request{margin:6px 0}.dv-trace-request>summary{cursor:pointer;overflow-wrap:anywhere;font-weight:600}.dv-trace-log-search{margin:8px 0;padding:8px;border:1px solid var(--explore-border);border-radius:6px;min-width:0}.dv-trace-log-search-controls{display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px 8px;min-width:0}.dv-trace-log-search-controls>.dv-trace-input-label{flex:1 1 160px;min-width:0;margin:0}.dv-trace-log-label{font-weight:600;overflow-wrap:anywhere}.dv-trace-log-find[aria-busy=true]{cursor:progress}.dv-trace-time{margin:10px 0}.dv-trace-diagnostics{margin:6px 0}.dv-trace-report-compact{border:0;padding:0;margin:6px 0}.dv-trace-direct>.dv-live-controls{margin-top:6px}
.dv-trace-source-select{display:block;width:100%;max-width:100%;margin-bottom:6px;font:inherit;color:inherit;background:transparent;border:1px solid var(--explore-border);padding:6px;border-radius:4px}.dv-trace-metadata,.dv-trace-all{margin-top:10px}.dv-trace-metadata summary,.dv-trace-all summary{cursor:pointer;color:var(--dfaint)}.dv-trace-mappings{max-height:220px;overflow:auto}.dv-trace-candidates{max-height:120px;overflow:auto;border:1px solid var(--explore-border);border-radius:6px;padding:8px}.dv-trace-source{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px}.dv-trace-source-label{width:100%;font-size:11px;color:var(--dfaint);overflow-wrap:anywhere}
.dv-trace-logs{margin:12px 0 4px;padding-top:10px;border-top:1px solid var(--explore-border)}.dv-trace-logs-title{margin:0 0 4px;font-size:12px}.dv-trace-logs-window{margin:4px 0;color:var(--dfaint)}textarea.dv-trace-input{resize:vertical}.dv-trace-log-results{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:4px}.dv-trace-log-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 8px;align-items:center;padding:5px 0;border-bottom:1px solid var(--explore-border);font-size:11px}.dv-trace-log-row:last-child{border-bottom:0}.dv-trace-log-time{color:var(--dfaint);white-space:nowrap}.dv-trace-log-value{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dv-trace-log-id{grid-column:1/3;font-size:10px;overflow-wrap:anywhere}.dv-trace-log-missing{grid-column:1/-1;color:var(--dfaint)}.dv-trace-log-load{grid-column:3;grid-row:1/3}.dv-trace-log-report>.dv-trace-direct-report{margin-top:0}.dv-trace-log-row:has(+.dv-trace-log-report){border-bottom:0}
.dv-trace-selected{min-width:0}.dv-trace-slot{margin:10px 0;min-width:0}.dv-trace-slot-hint{margin:0;padding:10px;border:1px dashed var(--explore-border);border-radius:6px;color:var(--dfaint);font-size:11px}.dv-trace-identity{overflow-wrap:anywhere}.dv-trace-age,.dv-trace-selection{font-size:10px;color:var(--dfaint)}
/* #1411: the Trace view keeps the panel on the page (pageCap). Screen only: print shows the whole list. The card ends at the
   bottom of what the reader sees, and its min-height (a tile that grows to its content) gives way; as the last card of its
   column it is sticky below the reader's bar. In a fixed-size Explore window it fills the window body. Either way the body
   scrolls inside the card. */
@media screen{
.docview .pwidget.pt-live-status.dv-live-on-page,.docview .section-layout-tile>.pwidget.pt-live-status.dv-live-on-page{display:flex;flex-direction:column;box-sizing:border-box;min-height:0;max-height:var(--dv-live-card-max,none)}
.docview .pwidget.pt-live-status.dv-live-on-page.dv-live-sticky{position:sticky;top:var(--dv-live-sticky-top,0px)}
body .docview .section-viewport .explore-window-body>.pwidget.pt-live-status.dv-live-fill{display:flex;flex-direction:column;box-sizing:border-box;height:100%;min-height:0;overflow:hidden}
.docview .pwidget.pt-live-status:is(.dv-live-on-page,.dv-live-fill)>.ptitle{flex:none}.docview .pwidget.pt-live-status:is(.dv-live-on-page,.dv-live-fill)>.pbody.dv-live-on-page-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior-y:contain}
}
.dv-trace-warnings{max-height:90px;overflow:auto}.dv-trace-waterfall{margin:0 0 12px;border:1px solid var(--explore-border);border-top:0;border-radius:0 0 6px 6px;padding:0 8px 8px}
.dv-trace-span{width:100%;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 8px;align-items:center;padding:5px 0;font-size:10px}.dv-trace-span[aria-pressed="true"]{background:color-mix(in srgb,var(--dv-live-active) 10%,transparent)}.dv-trace-span:focus-visible{outline:2px solid var(--dv-live-active)}.dv-trace-operation-detail{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:6px;margin-top:12px;padding:8px;border:1px solid var(--explore-border);border-radius:6px}.dv-trace-operation-detail>*{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}.dv-trace-operation-detail small{grid-column:1/-1}.dv-trace-duration{font:700 13px 'IBM Plex Mono',monospace;font-variant-numeric:tabular-nums}.dv-trace-span .dv-trace-duration{grid-column:2;grid-row:1;white-space:nowrap}.dv-trace-operation-detail .dv-trace-duration{font-size:20px;line-height:1.4}.dv-trace-span-name{grid-column:1;grid-row:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dv-trace-track{grid-column:1/-1;grid-row:2;height:10px;background:color-mix(in srgb,var(--dink) 7%,transparent)}.dv-trace-bar{display:block;box-sizing:border-box;max-width:100%;height:10px;background:var(--dv-live-active)}.dv-trace-span[data-error="true"] .dv-trace-bar{background:var(--dv-live-blocked)}
.dv-trace-mappings{display:grid;gap:5px}.dv-trace-mapping{display:grid;grid-template-columns:1fr auto;gap:2px 8px;border-left:3px solid var(--dfaint);padding:5px 8px}.dv-trace-mapping small{grid-column:1/-1;color:var(--dfaint)}.dv-trace-mapping[data-tone="error"]{border-color:var(--dv-live-blocked)}.dv-trace-mapping[data-tone="warning"]{border-color:#d49620}
[data-trace-tone="error"]{--dv-trace-color:#d64b68}[data-trace-tone="warning"]{--dv-trace-color:#c88b14}[data-trace-tone="observed"]{--dv-trace-color:#368cc9}[data-trace-tone="unknown"]{--dv-trace-color:#87929e}
/* Evidence never replaces status or missing-work borders. Only the selected
   operation escapes step/ambient dimming; whole-trace annotations stay quiet. */
g.node[data-trace-focus="true"]{opacity:1!important}
.dv-trace-focus-overlay .dv-trace-focus-brackets{fill:none;stroke:var(--dv-trace-color,#009fc7);stroke-width:3;stroke-linecap:square;stroke-linejoin:round;stroke-dasharray:none;filter:drop-shadow(0 0 2px var(--dbg,#fff))}
.dv-trace-focus-overlay[data-trace-level="above"][data-trace-tone],.dv-trace-edge-focus[data-trace-level="above"][data-trace-tone]{--dv-trace-color:#8a94a0}
.dv-trace-focus-overlay[data-trace-level="below"] .dv-trace-focus-brackets,.dv-trace-focus-overlay[data-trace-level="above"] .dv-trace-focus-brackets{stroke-width:2.5;stroke-dasharray:0 5;stroke-linecap:round}
.dv-trace-edge-outline{stroke:var(--dv-trace-color,#009fc7)}.dv-trace-edge-focus[data-trace-level="below"] .dv-trace-edge-outline,.dv-trace-edge-focus[data-trace-level="above"] .dv-trace-edge-outline{stroke-dasharray:2.5 5;stroke-linecap:butt}
.dv-trace-label-plate{fill:var(--dv-board-ground,#fff);stroke:none;opacity:1}.dv-trace-overlay[data-trace-level="current"] text{font-size:16px}.dv-trace-overlay[data-trace-level="current"][data-tone="observed"]{fill:#1d5f8c}.dv-trace-overlay[data-trace-level="current"][data-tone="error"]{fill:#a3243f}.dv-trace-overlay[data-trace-level="current"][data-tone="warning"]{fill:#8a5f00}.dv-trace-overlay[data-trace-level="current"][data-tone="unknown"]{fill:#5b6570}
/* Dark skins: the current label ink is lighter than its tone (at least 8.8:1 on Blueprint #031B3A and Terminal #050908). */
body.sk-aurora:not(.sk-editorial):not(.sk-pastel) .dv-trace-overlay[data-trace-level="current"][data-tone="observed"],body.sk-terminal .dv-trace-overlay[data-trace-level="current"][data-tone="observed"],body.sk-blueprint .dv-trace-overlay[data-trace-level="current"][data-tone="observed"]{fill:#8fd0f5}body.sk-aurora:not(.sk-editorial):not(.sk-pastel) .dv-trace-overlay[data-trace-level="current"][data-tone="error"],body.sk-terminal .dv-trace-overlay[data-trace-level="current"][data-tone="error"],body.sk-blueprint .dv-trace-overlay[data-trace-level="current"][data-tone="error"]{fill:#ff9db0}body.sk-aurora:not(.sk-editorial):not(.sk-pastel) .dv-trace-overlay[data-trace-level="current"][data-tone="warning"],body.sk-terminal .dv-trace-overlay[data-trace-level="current"][data-tone="warning"],body.sk-blueprint .dv-trace-overlay[data-trace-level="current"][data-tone="warning"]{fill:#f5c96a}body.sk-aurora:not(.sk-editorial):not(.sk-pastel) .dv-trace-overlay[data-trace-level="current"][data-tone="unknown"],body.sk-terminal .dv-trace-overlay[data-trace-level="current"][data-tone="unknown"],body.sk-blueprint .dv-trace-overlay[data-trace-level="current"][data-tone="unknown"]{fill:#c3cbd3}.dv-trace-overlay[data-trace-level="other"] text{opacity:.55}.dv-trace-overlay[data-trace-level="other"] text{font-size:12px}
.dv-trace-focus-overlay[data-trace-tone="observed"],.dv-trace-edge-focus[data-trace-tone="observed"]{--dv-trace-color:#009fc7}
.dv-trace-focus-overlay rect{fill:color-mix(in srgb,var(--dv-trace-color,#009fc7) 78%,#000);stroke:var(--dbg,#fff);stroke-width:2}
.dv-trace-focus-overlay text{fill:#fff;font:700 10px 'IBM Plex Mono',monospace;letter-spacing:.3px}
/* #1186 Trace view stage 2: icons on the request line, a list header, the focused span's detail under its row, and in a
   section layout tile the span list fills the rest of the panel and scrolls inside it (its own size never grows the tile). */
.dv-trace-request-line{position:relative}.dv-trace-request-line>.dv-trace-request>summary{padding-right:66px}
.dv-trace-request-icons{position:absolute;top:3px;right:0;display:flex;gap:6px}.dv-trace-icon{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:28px;height:24px;min-width:0;padding:0;border:1px solid var(--explore-border);border-radius:6px;color:inherit;background:transparent}a.dv-trace-icon:hover,a.dv-trace-icon:focus-visible{border-color:var(--dv-live-active);color:var(--dv-live-active)}
.dv-trace-icon-svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.dv-trace-icon-svg .dv-trace-icon-fill{fill:currentColor;stroke:none}
.dv-trace-spans-head{display:flex;align-items:baseline;gap:0;margin-top:10px;padding:7px 8px 6px;border:1px solid var(--explore-border);border-bottom-color:color-mix(in srgb,var(--explore-border) 60%,transparent);border-radius:6px 6px 0 0;font-size:11px;color:var(--dfaint)}.dv-trace-spans-head strong{color:var(--dink);font-size:12px}.dv-trace-spans-head span{white-space:pre-wrap}
.dv-trace-span-item{border-bottom:1px solid color-mix(in srgb,var(--explore-border) 50%,transparent)}.dv-trace-span-item:last-child{border-bottom:0}.dv-trace-span-item>.dv-trace-span-detail{margin:2px 0 8px;border-color:color-mix(in srgb,var(--dv-live-active) 40%,var(--explore-border));background:color-mix(in srgb,var(--dv-live-active) 5%,transparent)}.dv-trace-detail-actions{display:flex;flex-wrap:wrap;gap:6px}
.dv-trace-focus-status{color:var(--dtext)}.dv-trace-span-identity{display:grid;gap:3px;min-width:0}.dv-trace-span-field{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px;align-items:baseline;min-width:0;font-size:10px}.dv-trace-span-label{color:var(--dtext)}.dv-trace-span-field code{min-width:0;overflow-wrap:anywhere;user-select:all}.dv-trace-map-guide{justify-self:start;max-width:100%;overflow-wrap:anywhere}.dv-trace-map-step{display:flex;flex-wrap:wrap;gap:7px;min-width:0}.dv-trace-map-select{min-width:0;max-width:100%}.dv-trace-map-apply{min-width:0;max-width:100%;white-space:normal}.dv-trace-map-none{margin:0;color:var(--dtext)}.dv-trace-step-choices{display:flex;flex-wrap:wrap;gap:7px;grid-column:1/-1}.dv-trace-step-choice{min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left}
.dv-trace-span:focus-visible,.dv-trace-step-choice:focus-visible{outline:2px solid #009fc7;outline-offset:3px}

.dv-trace-overlay{fill:#368cc9}.dv-trace-overlay[data-tone="error"]{fill:#d64b68}.dv-trace-overlay[data-tone="warning"]{fill:#c88b14}.dv-trace-overlay[data-tone="unknown"]{fill:#87929e}.dv-trace-overlay text{font:700 14px 'IBM Plex Mono',monospace;paint-order:stroke;stroke:var(--dbg,#fff);stroke-width:3px;stroke-linejoin:round}
.dv-live-toggle{display:flex;gap:4px;align-items:center;}
.dv-live-count{border-radius:4px;padding:2px 4px;color:var(--dv-live-on);}
.dv-live-note{color:var(--dtext);}
/* #1162: status lines wrap in full; the dot stays beside the first line. */
.dv-live-connection,.dv-live-metrics-connection{display:inline-flex;align-items:flex-start;gap:6px;color:var(--dtext);}
.dv-live-connection[hidden],.dv-live-metrics-connection[hidden]{display:none!important;}
.dv-live-connection-dot,.dv-live-metrics-dot{width:8px;height:8px;margin-top:.45em;border-radius:50%;background:var(--dfaint,var(--dv-live-todo));flex:none;}
.dv-live-connection[data-state="connected"] .dv-live-connection-dot,.dv-live-connection[data-state="demo"] .dv-live-connection-dot,.dv-live-metrics-connection[data-state="connected"] .dv-live-metrics-dot,.dv-live-metrics-connection[data-state="demo"] .dv-live-metrics-dot{background:var(--dv-live-done);}
.dv-live-connection[data-state="connecting"] .dv-live-connection-dot,.dv-live-connection[data-state="approval"] .dv-live-connection-dot,.dv-live-metrics-connection[data-state="connecting"] .dv-live-metrics-dot,.dv-live-metrics-connection[data-state="approval"] .dv-live-metrics-dot{background:var(--dv-live-active);}
.dv-live-connection[data-state="snapshot"] .dv-live-connection-dot,.dv-live-metrics-connection[data-state="snapshot"] .dv-live-metrics-dot{background:var(--dv-live-todo);}
.dv-live-connection[data-state="error"] .dv-live-connection-dot,.dv-live-metrics-connection[data-state="error"] .dv-live-metrics-dot{background:var(--dv-live-blocked);}
.dv-live-connection[data-busy="true"] .dv-live-connection-dot,.dv-live-metrics-connection[data-busy="true"] .dv-live-metrics-dot{animation:dv-live-connection-pulse 1.2s ease-in-out infinite;}
.dv-live-connection-github::before{content:'· ';}
.dv-live-connection-github[data-state="error"]{color:var(--dv-live-blocked);}
@keyframes dv-live-connection-pulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.35;transform:scale(.7);}}
@media (prefers-reduced-motion: reduce){.dv-live-connection-dot,.dv-live-metrics-dot{animation:none!important;}}
.dv-live-note[data-kind="warn"],.dv-live-note[data-kind="error"]{color:var(--dv-live-blocked);}
.dv-live-over-time-status{color:var(--dv-live-blocked);}
/* Amber marks "not live": no ticket status uses it. */
:is(.pt-live-status,.pt-status-controls){--dv-live-past:#f5a524;}
:is(.pt-live-status,.pt-status-controls) .dv-live-time .tbtn.dv-live-toggle[aria-pressed="true"],:is(.pt-live-status,.pt-status-controls) .dv-live-time .tbtn.dv-live-toggle[aria-pressed="true"]:hover{background:var(--dv-live-active);border-color:var(--dv-live-active);color:#000;}
:is(.pt-live-status,.pt-status-controls) :is(.dv-live-head,.dv-live-time,.dv-live-edit-controls) .tbtn:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:3px;}
:is(.pt-live-status,.pt-status-controls) .dv-live-time .tbtn.dv-live-over-time[aria-pressed="true"],:is(.pt-live-status,.pt-status-controls) .dv-live-time .tbtn.dv-live-over-time[aria-pressed="true"]:hover{background:var(--dv-live-past);border-color:var(--dv-live-past);color:#2b1a00;}
.dv-live-day-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:10px;font:11px/1.4 'IBM Plex Mono',monospace;color:var(--dtext);font-variant-numeric:tabular-nums;}
.dv-live-over-time-row{padding:8px 12px;border-left:3px solid var(--dv-live-past);border-radius:4px;background:color-mix(in srgb,var(--dv-live-past) 14%,transparent);}
.dv-live-step{min-width:34px;text-align:center;}
.dv-live-over-time-slider{-webkit-appearance:none;appearance:none;flex:1 1 80px;min-width:80px;height:16px;margin:0;background:transparent;cursor:pointer;}
.dv-live-over-time-slider::-webkit-slider-runnable-track{height:3px;border-radius:2px;background:var(--dfaint,var(--explore-border));}
.dv-live-over-time-slider::-moz-range-track{height:3px;border-radius:2px;background:var(--dfaint,var(--explore-border));}
.dv-live-over-time-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:12px;height:12px;margin-top:-4.5px;border:0;border-radius:50%;background:var(--dv-live-past);}
.dv-live-over-time-slider::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:var(--dv-live-past);}
.dv-live-over-time-slider:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:2px;}
.dv-live-over-time-note{flex:0 0 100%;margin:0;color:var(--dtext);}
.dv-live-over-time-heading{flex:0 0 100%;display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;min-width:0;margin-bottom:2px;}
.dv-live-over-time-day{font:700 28px/1.15 'IBM Plex Mono',monospace;letter-spacing:.02em;color:var(--dink);overflow-wrap:anywhere;}
.dv-live-over-time-date{font:600 16px/1.3 'IBM Plex Mono',monospace;color:var(--dtext);}
.dv-live-epic,.dv-live-proof{display:flex;gap:16px;align-items:center;padding:14px 16px;margin-top:12px;border:1px solid var(--explore-border);border-radius:10px;background:color-mix(in srgb,var(--dink) 4%,transparent);}
.dv-live-epic-main{display:flex;flex-direction:column;gap:4px;min-width:0;}
.dv-live-epic-keys{display:flex;align-items:baseline;gap:8px;font:700 20px/1.2 'IBM Plex Mono',monospace;letter-spacing:.02em;}
.dv-live-epic-key{font:inherit;}
.dv-live-epic-more{font:11px/1.4 'IBM Plex Mono',monospace;color:var(--dfaint);}
.dv-live-epic-title{font:600 14px/1.4 'IBM Plex Sans',sans-serif;color:var(--dink);overflow-wrap:anywhere;}
.dv-live-epic-state{align-self:flex-start;}
.dv-live-epic-progress,.dv-live-epic-counts{font:11px/1.5 'IBM Plex Mono',monospace;color:var(--dtext);font-variant-numeric:tabular-nums;}
.dv-live-completion{display:flex;align-items:center;gap:12px;font-variant-numeric:tabular-nums;}
.dv-live-completion svg{width:64px;height:64px;flex:none;transform:rotate(-90deg);}
.dv-live-completion circle{fill:none;stroke-width:4;}

.dv-live-proof{flex-wrap:wrap;}
.dv-live-proof>.dv-live-epic-main{flex:1 1 220px;}
.dv-live-proof h3,.dv-live-proof p{margin:0;}
.dv-live-proof-pills{display:flex;flex-wrap:wrap;gap:4px;}
.dv-live-proof-pill[data-proof-bucket="proven"]{color:var(--dv-live-done);}
.dv-live-proof-pill[data-proof-bucket="degraded"],.dv-live-proof-pill[data-proof-bucket="unproven"]{color:var(--dv-metrics-degraded,var(--dv-live-past));}
.dv-live-proof-pill[data-proof-bucket="liveEarly"]{color:var(--dv-live-active);}
.dv-live-proof-arc[data-proof-bucket="proven"]{stroke:var(--dv-live-done);}
.dv-live-proof-arc[data-proof-bucket="degraded"]{stroke:var(--dv-metrics-degraded,var(--dv-live-past));}
.dv-live-proof-arc[data-proof-bucket="unproven"]{stroke:var(--dfaint);}
.dv-live-proof-arc[data-proof-bucket="error"]{stroke:var(--dv-live-blocked);}
.dv-live-proof-pill[data-proof-bucket="error"]{color:var(--dv-live-blocked);}
.dv-live-proof-arc[data-proof-bucket="liveEarly"]{stroke:var(--dv-live-active);}
.dv-live-proof-sentence{font:11px/1.5 'IBM Plex Mono',monospace;}
.dv-live-proof-headline{font:600 13px/1.4 'IBM Plex Sans',sans-serif;}
.dv-live-proof-headline[data-complete="true"]{color:var(--dv-live-done);}
.dv-live-proof-predicate,.dv-live-proof-detail{font:10px/1.5 'IBM Plex Sans',sans-serif;color:var(--dfaint);overflow-wrap:anywhere;}
.dv-live-log-group{margin:8px 0;border:1px solid var(--explore-border);border-radius:6px;padding:8px;min-width:0}.dv-live-log-group summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere}.dv-live-log-group p{font-size:11px;overflow-wrap:anywhere}.dv-live-log-scroll{max-height:280px;overflow:auto;border:1px solid var(--explore-border)}.dv-live-tickets.dv-live-log-table{width:100%;table-layout:fixed}.dv-live-tickets.dv-live-log-table th:nth-child(n){width:auto;white-space:normal;overflow-wrap:anywhere}.dv-live-log-table td{vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}.dv-live-log-status{color:var(--dfaint)}
.dv-live-tickets.dv-live-proof-table{min-width:960px;}
.dv-live-proof-table td:first-child{min-width:140px;}
.dv-live-proof-table td:nth-child(8){min-width:160px;}
.dv-live-proof-table td{vertical-align:top;}
.dv-live-proof-kpi{white-space:normal;min-width:160px;max-width:240px;}
.dv-live-proof-since{min-width:150px;max-width:180px;overflow-wrap:anywhere;}
.dv-live-proof-sparkline{width:100px;height:32px;overflow:visible;color:var(--dtext);}
.dv-live-proof-series{fill:none;stroke:currentColor;stroke-width:1.5;}
.dv-live-proof-point{fill:currentColor;}
.dv-live-proof-marker{stroke:var(--dfaint);stroke-dasharray:3 2;stroke-width:1;}
.dv-live-proof-link{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;}
.dv-live-proof-link svg{width:18px;height:18px;}

.dv-live-ring-track{stroke:var(--dv-live-todo);opacity:.3;}
.dv-live-ring-done{stroke:var(--dv-live-done);}
.dv-live-blockers,.dv-live-activity{list-style:none;padding:0;margin:0;}
.dv-live-blocker{display:flex;flex-wrap:wrap;gap:4px 8px;padding:10px 0;border-bottom:1px solid var(--explore-border);}
.dv-live-blocker-lanes,.dv-live-downstream,.dv-live-missing-detail{flex-basis:100%;}
.dv-live-activity-entry{padding:5px 0;font-size:12px;}
.dv-live-activity-entry>a{margin-left:6px;}
.dv-live-production{border-top:1px solid var(--explore-border);margin-top:8px;padding-top:8px;}
.dv-live-production h3,.dv-live-production p{margin:4px 0;}
.dv-live-production[data-loading="true"] .dv-live-production-verdict,.dv-live-proof-row[data-loading="true"] .dv-live-proof-pill{color:var(--dv-live-active,#2879d9);}
.dv-live-production-kpis{display:grid;grid-template-columns:1fr;gap:6px;}
.dv-live-metric-link{display:inline-flex;padding:3px;margin-left:4px;vertical-align:middle;}
.dv-live-metric-sparkline{display:block;width:100px;height:32px;margin-top:3px;overflow:visible;color:var(--dtext);}
.dv-live-metric-series{fill:none;stroke:currentColor;stroke-width:1.5;}
.dv-live-metric-point{fill:currentColor;}
.dv-live-metric-line{display:block;opacity:.8;margin-top:3px;}
.dv-live-production-kpi{border:1px solid var(--explore-border);border-radius:5px;padding:6px;overflow-wrap:anywhere;}
.dv-live-production-since{color:var(--dfaint);overflow-wrap:anywhere;}
.dv-live-production-link{display:inline-flex;align-items:center;gap:4px;}
.dv-live-production-link svg{width:16px;height:16px;}
.dv-live-excluded{list-style:none;padding:0;margin:0;}
.dv-live-excluded-story{display:flex;flex-wrap:wrap;gap:4px 8px;padding:8px 0;border-bottom:1px solid var(--explore-border);}
.dv-live-excluded-reason{flex-basis:100%;color:var(--dfaint);font-size:11px;}
.dv-live-tickets-scroll{overflow:auto;max-width:100%;}
.dv-live-tickets{color:var(--dtext);width:100%;min-width:580px;table-layout:auto;border-collapse:collapse;text-align:left;font-size:12px;}
.dv-live-tickets th,.dv-live-tickets td{padding:8px;vertical-align:top;border-bottom:1px solid var(--explore-border);}
.dv-live-tickets th{font-weight:700;}
.dv-live-sort{display:inline-flex;align-items:center;gap:4px;border:0;border-radius:3px;padding:2px 3px;margin:-2px -3px;background:transparent;color:inherit;font:inherit;font-weight:inherit;text-align:left;cursor:pointer;}
.dv-live-sort:hover{background:color-mix(in srgb,var(--dink) 7%,transparent);}
.dv-live-sort:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:2px;}
.dv-live-sort-cue{min-width:9px;font-size:9px;line-height:1;}
.dv-live-tickets th:nth-child(1),.dv-live-tickets th:nth-child(3),.dv-live-tickets th:nth-child(6){width:1%;white-space:nowrap;}
.dv-live-ticket-key{border-left:4px solid var(--dv-live-lane-color,transparent);white-space:nowrap;}
.dv-live-ticket-key:focus,.dv-live-ticket-key a:focus{outline:2px solid var(--dink,currentColor);outline-offset:-2px;}
.dv-live-ticket-title,.dv-live-ticket-owner{overflow-wrap:anywhere;}
.dv-live-ticket-owner .nbacklink{display:inline-block;box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:center;vertical-align:top;}
.dv-live-tickets .dv-live-ticket-prs{white-space:normal;}
/* #1497: the chip line adds nothing to the Key column's width (width 0, then the cell's width plus most of its right
   padding); a chip wider than that wraps at its spaces. */
.dv-live-coverage{width:0;min-width:calc(100% + 6px);margin:3px -6px 0 0;line-height:0;white-space:normal;}
.dv-live-coverage-tag{display:inline-block;box-sizing:border-box;max-width:100%;padding:1px 4px;border-radius:3px;font:700 9px/14px 'IBM Plex Mono',monospace;letter-spacing:.03em;white-space:normal;overflow-wrap:anywhere;vertical-align:top;background:color-mix(in srgb,var(--dv-live-active) 18%,transparent);color:var(--dink);}
.dv-live-tickets-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:2px 0 6px;}
:is(.pt-live-status,.pt-status-controls) .dv-live-tickets-tools .tbtn.dv-live-not-on-diagram-first{padding:3px 9px;font-size:11px;}
:is(.pt-live-status,.pt-status-controls) .dv-live-tickets-tools .tbtn.dv-live-not-on-diagram-first[aria-pressed="true"]{background:var(--dv-live-active);color:#fff;border-color:var(--dv-live-active);}
.dv-live-pr-summary{color:var(--dfaint);margin-left:4px;}
.dv-live-ticket-epic{font:10px/1.4 'IBM Plex Mono',monospace;color:var(--dfaint);letter-spacing:.04em;margin-top:2px;}
.dv-live-ticket-depends:has(.dv-live-dep){min-width:130px;}
.dv-live-dep{display:inline-flex;align-items:center;gap:5px;max-width:100%;margin:0 4px 4px 0;padding:2px 7px 2px 5px;border:1px solid var(--dv-live-todo);border-radius:6px;background:transparent;color:var(--dtext);font:600 11px/1.4 'IBM Plex Mono',monospace;cursor:pointer;white-space:nowrap;}
.dv-live-dep:hover{background:color-mix(in srgb,var(--dink) 6%,transparent);}
.dv-live-dep:focus-visible{outline:2px solid var(--dink,currentColor);outline-offset:2px;}
.dv-live-dep.dv-live-dep-red{border-color:var(--dv-live-blocked);color:var(--dv-live-blocked);}
.dv-live-dep.dv-live-dep-done{border-color:var(--dv-live-done);}
.dv-live-dep.dv-live-dep-done .dv-live-dep-icon{color:var(--dv-live-done);}
.dv-live-dep-icon{display:inline-flex;width:14px;height:14px;flex:none;}
.dv-live-dep-icon[hidden]{display:none!important;}
.dv-live-dep-icon .dv-live-dep-glyph{width:14px;height:14px;}
.dv-live-dep .dv-live-state-pill{font:500 10px/1.4 'IBM Plex Sans',sans-serif;}
.dv-live-chains{list-style:none;padding:0;margin:0;}
.dv-live-chain{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;padding:8px 0;border-bottom:1px solid var(--explore-border);}
.dv-live-chain-holds{font:11px/1.4 'IBM Plex Sans',sans-serif;color:var(--dfaint);}
.dv-live-none{color:var(--dfaint);}
.dv-live-suggest{margin:8px 0 0;font:11px/1.5 'IBM Plex Sans',sans-serif;color:var(--dfaint);}
/* Save keeps its fill over every theme's tbtn rules, hover included. */
:is(.pt-live-status,.pt-status-controls) .dv-live-edit-controls .tbtn.dv-live-save,:is(.pt-live-status,.pt-status-controls) .dv-live-edit-controls .tbtn.dv-live-save:hover{background:var(--dv-live-active);border-color:var(--dv-live-active);color:#fff;font-weight:700;}
:is(.pt-live-status,.pt-status-controls) .dv-live-edit-controls .tbtn.dv-live-save:disabled{opacity:.7;}
/* Fixed slot and size: the width of the longer label, plus the button's padding and border (#986). */
:is(.pt-live-status,.pt-status-controls) .dv-live-head .tbtn.dv-live-first{margin-left:auto;width:calc(13ch + 24px);text-align:center;}
:is(.pt-live-status,.pt-status-controls) :is(.dv-live-head,.dv-live-time,.dv-live-edit-controls,.dv-live-day-row) .tbtn:is(:disabled,[aria-disabled="true"]){opacity:.5;cursor:default;}
:is(.pt-live-status,.pt-status-controls) :is(.dv-live-time,.dv-live-edit-controls) .tbtn[aria-disabled="true"]{cursor:progress;}
/* Paper has no controls: print hides these buttons as it hides the reader's other tbtn controls. */
@media print{:is(.pt-live-status,.pt-status-controls) :is(.dv-live-head,.dv-live-time,.dv-live-edit-controls,.dv-live-day-row) .tbtn,:is(.pt-live-status,.pt-status-controls) :is(.dv-live-metrics,.dv-live-metrics-refresh,.dv-live-environment){display:none;}}
.dv-live-edit-reason,.dv-live-edit-notice{flex-basis:100%;font:12px/1.5 'IBM Plex Sans',sans-serif;color:var(--dtext);}
.dv-live-edit-notice[data-kind="warn"],.dv-live-edit-notice[data-kind="error"]{color:var(--dv-live-blocked);}
.dv-live-draggable{cursor:grab;}
.dv-live-tickets-hint{margin:2px 0 6px;font-size:12px;opacity:.85;}
.dv-live-draggable:active{cursor:grabbing;}
.dv-live-remove{justify-self:end;}
.dv-live-clear{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:6px 0;}
.dv-live-question{flex-basis:100%;margin:0;font-weight:600;color:var(--dtext);}
.dv-live-missing-source{margin:6px 0;}
.dv-live-tickets .dv-live-state-pill{color:var(--dv-live-color,inherit);white-space:nowrap;}

.pwidget:is(.pt-live-status,.pt-status-controls){display:flex;flex-direction:column}
:is(.pt-live-status,.pt-status-controls)>.ptitle{flex:none}
:is(.pt-live-status,.pt-status-controls) .pbody{flex:1;min-width:0;min-height:0;overflow:auto;color:var(--dtext);font:13px/1.5 'IBM Plex Sans',sans-serif}
.dv-live-head{display:flex;flex-direction:column;gap:6px;padding-bottom:10px;border-bottom:1px solid var(--explore-border);font:11px/1.5 'IBM Plex Mono',monospace}
.dv-live-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px;}
.dv-live-head>.dv-live-controls{flex-wrap:nowrap;align-items:flex-start;}
.dv-live-head>.dv-live-controls>.dv-live-counts{flex:1 1 auto;}
.dv-live-head>.dv-live-controls>.tbtn{flex:none;}
.dv-live-status{min-width:0;}
/* #1162: the counts wrap onto more lines so each shows in full; a single line sits level with First blocker. */
.dv-live-counts{display:flex;flex-wrap:wrap;align-items:center;align-content:center;gap:4px 8px;min-width:0;min-height:30px;}
.dv-live-counts>.dv-live-count{flex:none;}
.dv-live-status-text{display:flex;flex-wrap:wrap;align-items:flex-start;gap:2px 8px;min-width:0;}
.dv-live-status-text>*{flex:0 1 auto;min-width:0;overflow-wrap:anywhere;}
.dv-live-connection>span{min-width:0;overflow-wrap:anywhere;}
.dv-live-controls[hidden],.dv-live-status[hidden]{display:none!important;}
:is(.pt-live-status,.pt-status-controls) [hidden]{display:none!important}
.dv-live-panel-body{min-width:0;color:var(--dtext)}
.dv-live-panel-body h3,.dv-live-offline h3{margin:18px 0 8px;font:600 14px/1.4 'IBM Plex Sans',sans-serif;color:var(--dink)}
.dv-live-offline-note{margin:0 0 4px;color:var(--dtext);font:12px/1.5 'IBM Plex Sans',sans-serif}
.dv-live-offline-tickets{list-style:none;padding:0;margin:0}
.dv-live-offline-ticket{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:6px 0;border-bottom:1px solid var(--explore-border)}
.dv-live-empty{color:var(--dfaint)}
.dv-live-agent-guide{margin:12px 0 0;font:11px/1.5 'IBM Plex Sans',sans-serif;color:var(--dfaint)}
.dv-live-ring-done{transition:stroke-dasharray .3s ease}
@media(prefers-reduced-motion:reduce){.dv-live-ring-done{transition:none;animation:none}}
@media print{:is(.pt-live-status,.pt-status-controls) .pbody,.dv-live-tickets-scroll{overflow:visible;max-height:none}.dv-live-ring-done{transition:none;animation:none}}
`;
  PanelRegistry.define('live-status',{
    label:'Live status',since:'0.2.0',
    validateDeclaration:function(panel,path,warnings,errors,diagram){
      if(Object.prototype.hasOwnProperty.call(panel,'initial'))warnings.push(path+'.initial: live status has no authored state');
      // The shared validator reports malformed patches before type dispatch.
      // Still explain that even those patches cannot author this panel's state.
      (diagram && diagram.steps || []).forEach(function(step,index){var patch=stepPanelPatch(step);
        if(patch && Object.prototype.hasOwnProperty.call(patch,panel.id) && !panelObject(patch[panel.id]))
          warnings.push(path.replace(/\.panels\[\d+\]$/,'')+'.steps['+index+'].panels.'+panel.id+': live status has no authored state');
      });
    },
    validatePatch:function(patch,path,panel,warnings){warnings.push(path+': live status has no authored state');},
    fold:function(panel,steps){return foldSanitizedPanelStates(panel,steps,empty).map(empty);},
    presentation:{ambientInitial:true},
    layout:{height:10,fallbackHeight:10,supporting:false,large:true,attachControls:false,
      canvasSizing:{mode:'content-fit',maxHeight:640,resizeAxis:'width'},
      // #864: Standard tiles grow to this panel's content; the authored h is the minimum.
      sectionSizing:{minWidth:480,preferredWidth:880,maxWidth:1200,aspectPolicy:'content',grow:1,height:'content'}},
    render:function(host,panel,state){return state && state.liveSample?{html:sampleHTML(state.liveSample)}:
      {html:'<div class="dv-live-head"></div><p class="dv-live-empty">This page has no ticket references.</p>',mounted:function(){mount(host);}};},
    authoring:{template:{title:'Live status'},setupFields:[],patchFields:[],
      picker:{name:'Live status',category:'Delivery',tagline:'See what is ready and what is blocked',description:'Show live ticket progress, blockers and the stories in your epic beside or below the diagram.'},
      example:function(sample){sample.state.liveSample=LIVE_SAMPLE.map(function(row){return {key:row[0],title:row[1],owner:row[2]};});return sample;}},
    styles:LIVE_STYLES
  });
})();

PanelRegistry.extend('live-status', {dataColumns:function(panel,state,table) {
    if (!table.matches('.dv-live-tickets')) return null;
  var keys, name;
  if (table.matches('.dv-live-log-table')) {
    name = 'log:' + table.getAttribute('data-column-table');
    try { keys = JSON.parse(table.getAttribute('data-column-keys')); } catch (_) { return null; }
    if (!Array.isArray(keys)) return null;
  } else if (table.matches('.dv-live-proof-table')) {
    name = 'proof'; keys = table.querySelectorAll('thead th').length === 5 ? ['carrier','window','signals','verdict','link'] : ['carrier','jira','window','signals','sinceDone','verdict','link'];
  } else { name = 'tickets'; keys = ['key','title','state','owner','depends','prs']; }
  return {key:name, columns:keys.map(function(key,i) { return {key:String(key),label:table.querySelectorAll('thead th')[i].textContent || String(key)}; })};
}});

function liveStatusLogColumnKeys(config){
  var occurrences=Object.create(null);
  return [JSON.stringify(['label',config.labelField]),JSON.stringify(['value',config.valueField])].concat((config.columns || []).map(function(column){
    var field=column.field,index=occurrences[field] || 0;occurrences[field]=index+1;
    return JSON.stringify(['extra',field,index]);
  }));
}
