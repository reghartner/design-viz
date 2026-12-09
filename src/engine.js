/* engine.js — board renderer, stepper and page renderer.
   Consumes document, navigation, path, layout, state and geometry helpers
   from the validator bundle. Render functions need a DOM and are
   only called from the boot files. */

var SVGNS = 'http://www.w3.org/2000/svg';
var RM = (typeof window !== 'undefined' && window.matchMedia)
  ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;

function diagramHasDelta(d){
  d = d || {};
  return Object.keys(d.nodes || {}).some(function(id){
    return d.nodes[id] && d.nodes[id].delta === true;
  }) || (d.edges || []).some(function(e){ return e && e.delta === true; }) ||
    (d.steps || []).some(function(st){ return st && st.delta === true; });
}

/* ---------------- host-driven skin interface ---------------- */
function resolveSkin(cookieText, specSkin){
  var cookieSkin = null;
  if (typeof cookieText === 'string'){
    cookieText.split(';').some(function(part){
      var eq = part.indexOf('=');
      if (eq < 0 || part.slice(0, eq).trim() !== 'dv_skin') return false;
      var candidate = part.slice(eq + 1).trim();
      try { candidate = decodeURIComponent(candidate); }
      catch (ex) { /* malformed escapes stay raw and fail normal token validation */ }
      if (SKIN_NAMES.indexOf(candidate) < 0) return false;
      cookieSkin = candidate;
      return true;
    });
  }
  if (cookieSkin) return cookieSkin;
  return SKIN_NAMES.indexOf(specSkin) >= 0 ? specSkin : DEFAULT_SKIN;
}

function skinBase(name){
  return name === 'daylight' ? 'daylight' : 'aurora';
}

function skinClasses(name){
  var base = skinBase(name);
  return base === name ? ['sk-' + base] : ['sk-' + base].concat(['rose','lavender','lilac'].indexOf(name)>=0?['sk-pastel']:[]).concat(['sk-' + name]);
}

function applySkinClasses(body, view, name){
  if (SKIN_NAMES.indexOf(name) < 0) return false;
  var changed = false, wanted = skinClasses(name);
  [body, view].forEach(function(el){
    if (!el || !el.classList) return;
    if (el.classList.contains && SKIN_NAMES.every(function(n){
      return el.classList.contains('sk-' + n) === (wanted.indexOf('sk-' + n) >= 0);
    })) return;
    changed = true;
    SKIN_NAMES.forEach(function(n){ el.classList.remove('sk-' + n); });
    wanted.forEach(function(cls){ el.classList.add(cls); });
  });
  if (view && view.querySelector){
    view.dispatchEvent(new CustomEvent('reader-skin-change',{detail:{skin:name}}));
  }
  var scope = body && body.querySelectorAll ? body : view;
  if (changed && scope && scope.querySelectorAll) scope.querySelectorAll('.boardcanvas>svg').forEach(refreshLaneTitles);
  return true;
}

function protocolColorStyle(protos, kind){
  return '--dv-aurora:' + kindColor(protos, kind, 'aurora') +
         ';--dv-daylight:' + kindColor(protos, kind, 'daylight');
}

/* ---------------- derived cross-page backlinks ---------------- */
function safeBacklinkHref(href){
  return typeof href === 'string' &&
    /^(?:[A-Za-z0-9._-]+\.html|\.\.\/[a-z0-9-]+\/[A-Za-z0-9._-]+\.html)$/.test(href);
}

function parseBacklinks(raw){
  if (typeof raw === 'string'){
    try { raw = JSON.parse(raw); }
    catch (ex) { return Object.create(null); }
  }
  var services = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.services : null;
  var out = Object.create(null);
  if (!services || typeof services !== 'object' || Array.isArray(services)) return out;
  Object.keys(services).forEach(function(title){
    var records = services[title];
    if (!Array.isArray(records)) return;
    var seen = Object.create(null), clean = [];
    records.forEach(function(record){
      if (!record || typeof record !== 'object' || Array.isArray(record) ||
          typeof record.title !== 'string' || !safeBacklinkHref(record.href) ||
          seen[record.href]) return;
      seen[record.href] = true;
      clean.push({href:record.href, title:record.title});
    });
    if (clean.length) out[title] = clean;
  });
  return out;
}

function wireNodeBacklinks(host, svg, diagram, prefix, backlinks){
  if (!host || !svg || !backlinks) return null;
  var triggers = svg.querySelectorAll('.nbackref');
  if (!triggers.length) return null;
  var pop = document.createElement('div');
  pop.className = 'nbackpop';
  pop.id = prefix + '-backlinks';
  pop.setAttribute('role', 'dialog');
  pop.hidden = true;
  host.appendChild(pop);
  var active = null, pinned = false, closeTimer = null, suppressFocusOpen = null;
  var listeners = [], destroyed = false;

  function listen(target, type, fn){
    target.addEventListener(type, fn);
    listeners.push({target:target, type:type, fn:fn});
  }
  function cancelClose(){
    if (closeTimer !== null){ clearTimeout(closeTimer); closeTimer = null; }
  }
  function setExpanded(trigger, expanded){
    if (trigger) trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }
  function containsTarget(target){
    if (!target) return false;
    return !!((active && active.contains && active.contains(target)) ||
              (pop.contains && pop.contains(target)));
  }
  function close(returnFocus){
    cancelClose();
    var trigger = active;
    setExpanded(active, false);
    active = null;
    pinned = false;
    pop.hidden = true;
    if (returnFocus && trigger && trigger.focus){
      /* A focus listener normally opens the popover.  Escape should instead
         return focus to its trigger while leaving the popover closed. */
      suppressFocusOpen = trigger;
      trigger.focus();
      suppressFocusOpen = null;
    }
  }
  function scheduleClose(){
    if (destroyed) return;
    cancelClose();
    if (!pinned && !containsTarget(document.activeElement)){
      closeTimer = setTimeout(close, 140);
    }
  }
  function closeOnFocusOutside(ev){
    if (containsTarget(ev.relatedTarget)) cancelClose();
    else close();
  }
  function position(trigger){
    var tr = trigger.getBoundingClientRect();
    var width = pop.offsetWidth || 260;
    var height = pop.offsetHeight || 40;
    var viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    var viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    var maxLeft = Math.max(8, viewportWidth - width - 8);
    var left = tr.left + tr.width / 2 - width / 2;
    var top = tr.bottom + 6;
    if (top + height > viewportHeight - 8) top = Math.max(8, tr.top - height - 6);
    pop.style.left = Math.max(8, Math.min(maxLeft, left)) + 'px';
    pop.style.top = top + 'px';
  }
  function show(trigger, pin){
    if (destroyed) return;
    cancelClose();
    if (active !== trigger){
      setExpanded(active, false);
      active = trigger;
      var id = trigger.getAttribute('data-dv-node-id');
      var node = (diagram.nodes || {})[id] || {};
      var title = node.title;
      var records = typeof title === 'string' &&
        Object.prototype.hasOwnProperty.call(backlinks, title) ? backlinks[title] : [];
      pop.innerHTML = '';
      var label = document.createElement('span');
      label.className = 'nbacklabel';
      label.textContent = 'also in:';
      pop.appendChild(label);
      records.forEach(function(record){
        var link = document.createElement('a');
        link.className = 'nbacklink';
        link.href = record.href;
        link.textContent = record.title + ' \u2197';
        pop.appendChild(link);
      });
      pop.setAttribute('aria-label', 'Other pages containing ' + (title || 'this service'));
    }
    if (pin) pinned = true;
    pop.hidden = false;
    setExpanded(trigger, true);
    position(trigger);
  }

  for (var i = 0; i < triggers.length; i++){
    (function(trigger){
      trigger.setAttribute('aria-controls', pop.id);
      listen(trigger, 'mouseenter', function(){ show(trigger, false); });
      listen(trigger, 'mouseleave', scheduleClose);
      listen(trigger, 'focus', function(){
        if (suppressFocusOpen === trigger) return;
        show(trigger, false);
      });
      listen(trigger, 'focusout', closeOnFocusOutside);
      listen(trigger, 'click', function(ev){
        ev.stopPropagation();
        if (active === trigger && pinned) close();
        else show(trigger, true);
      });
      listen(trigger, 'keydown', function(ev){
        if (ev.key === 'Enter' || ev.key === ' '){
          ev.preventDefault();
          if (active === trigger && pinned) close();
          else show(trigger, true);
        } else if (ev.key === 'Escape'){
          ev.preventDefault();
          close(true);
        }
      });
    })(triggers[i]);
  }
  listen(pop, 'mouseenter', cancelClose);
  listen(pop, 'mouseleave', scheduleClose);
  listen(pop, 'focusin', cancelClose);
  listen(pop, 'focusout', closeOnFocusOutside);
  listen(pop, 'keydown', function(ev){
    if (ev.key === 'Escape'){
      ev.preventDefault();
      close(true);
    }
  });
  listen(document, 'click', function(ev){
    if (!pop.hidden && !containsTarget(ev.target)) close();
  });
  var scrollHost = host.parentNode;
  if (scrollHost && scrollHost.addEventListener) listen(scrollHost, 'scroll', close);
  return {destroy:function(){
    if (destroyed) return;
    destroyed = true;
    close(false);
    listeners.forEach(function(listener){ listener.target.removeEventListener(listener.type, listener.fn); });
    listeners = [];
    for (var i = 0; i < triggers.length; i++){
      setExpanded(triggers[i], false);
      if (triggers[i].getAttribute('aria-controls') === pop.id) triggers[i].removeAttribute('aria-controls');
    }
    pop.remove();
  }};
}

/* Node references are authored evidence. Related step code is labeled as such,
   never presented as proof that an endpoint owns the referenced implementation. */
function nodeReferenceLinks(diagram,id,options){
  if(typeof FlowCanon==='undefined')return [];
  var node=(diagram.nodes || {})[id];if(!node)return [];
  var out=[],seen=Object.create(null),binding=node.binding || {};
  function label(value,fallback){return typeof value==='string' && value ? value : fallback;}
  function add(group,name,url,ariaLabel){url=FlowCanon.http(url);if(!url || seen[url])return;seen[url]=true;out.push(Object.assign({group:group,label:name,url:url},ariaLabel?{ariaLabel:ariaLabel}:{}));}
  function code(refs,group,suffix){
    (Array.isArray(refs)?refs:[]).forEach(function(ref){
      if(!ref || typeof ref!=='object' || Array.isArray(ref))return;
      add(group,'Code · '+label(ref.label,label(ref.id,'source'))+(suffix?' · '+suffix:''),FlowCanon.codeUrl(ref));
    });
  }
  sourceDiagramReferences(diagram,id).forEach(function(ref){documentDestinations(ref,options && options.resolveDiagramLink).forEach(function(item){add('Source diagrams',ref.spec+' · '+(item.kind==='site'?'Internal site':item.kind==='claude'?'Claude':'Source'),item.url,'Open source diagram · '+ref.spec+' · '+item.label);});});
  if(node.handoff || node.detail)documentDestinations(node.handoff?diagramHandoffReference(node.handoff):node.detail,options && options.resolveDiagramLink).forEach(function(item){add('Diagram destinations',item.label,item.url);});
  var tracking=trackingRefs(node);
  tracking.tickets.forEach(function(key){var url=liveStatusTicketURL(options && options.tracking,key,null,trackingTicketURL(node,key));if(url)add('Tickets',key,url);else out.push({group:'Tickets',label:key,url:null});});
  tracking.prs.forEach(function(url){add('Tickets',url,url);});
  add('Node links','Source',node.link);
  add('Node links','Backstage · '+label(binding.label,label(binding.entityRef,id)),binding.catalogUrl);
  var api=binding.api || {};
  add('Node links','API definition · '+label(api.operationId,label(api.title,label(api.entityRef,'API'))),api.definitionUrl);
  Object.keys(api.endpoints || {}).forEach(function(env){add('Node links','Endpoint · '+env,api.endpoints[env]);});
  code(node.codeRefs,'Node links');
  (Array.isArray(diagram.steps)?diagram.steps:[]).forEach(function(step,index){
    if(!step || !Array.isArray(step.codeRefs))return;
    var keys=stepKeys(step).concat(Object.keys(stepFailures(step)));
    var involved=(Array.isArray(step.nodes) && step.nodes.indexOf(id)>=0) ||
      [].concat(step.traceMatch || []).some(function(m){return m && m.nodeId===id;}) ||
      (step.tone && Object.prototype.hasOwnProperty.call(step.tone,id)) ||
      (Array.isArray(step.conditions) && step.conditions.some(function(c){return c && c.nodeId===id;})) ||
      (diagram.edges || []).some(function(e){return (e.from===id || e.to===id) && keys.indexOf(edgeKey(e))>=0;});
    if(involved)code(step.codeRefs,'Related step code',label(step.title,label(step.id,'Step '+(index+1))));
  });
  return out;
}
function wireNodeReferences(host,svg,diagram,prefix,options){
  if(!svg || typeof svg.querySelectorAll!=='function')return null;
  var triggers=svg.querySelectorAll('.nrefs-trigger');if(!triggers.length)return null;
  var pop=document.createElement('div');pop.className='nbackpop node-link-menu';pop.id=prefix+'-node-links';
  /* contextmenu can fire before pointerup. Auto popovers treat that release
     outside the new menu as light-dismiss; our listeners own dismissal. */
  pop.setAttribute('role','dialog');pop.setAttribute('popover','manual');pop.hidden=true;host.appendChild(pop);
  var active=null,open=false,destroyed=false,scrollAtOpen=[];
  function inside(target){return pop.contains(target) || !!(active && active.contains(target));}
  function close(focus){
    if(!open)return;open=false;scrollAtOpen=[];
    var trigger=active;active=null;if(trigger)trigger.setAttribute('aria-expanded','false');
    document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focusOutside,true);
    document.removeEventListener('keydown',escape,true);document.removeEventListener('scroll',scroll,true);
    window.removeEventListener('resize',resize);
    if(pop.hidePopover && pop.matches(':popover-open'))pop.hidePopover();pop.hidden=true;
    if(focus && trigger && trigger.isConnected)trigger.focus();
  }
  function outside(ev){if(!inside(ev.target))close(false);}
  function focusOutside(ev){if(!inside(ev.target))close(false);}
  function escape(ev){if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close(true);}}
  function scroll(ev){
    var target=ev.target===document || (ev.target && ev.target.nodeType===9)?(document.scrollingElement || document.documentElement):ev.target;
    /* Scrolling a narrow board to reach the trigger can queue an event that
       arrives after opening. Dismiss only for movement since the menu opened. */
    if(scrollAtOpen.some(function(s){return s.el===target && (s.x!==target.scrollLeft || s.y!==target.scrollTop);}))close(false);
  }
  function resize(){close(false);}
  function show(trigger,point){
    if(destroyed)return;
    var id=trigger.getAttribute('data-dv-node-id'),node=(diagram.nodes || {})[id] || {},links=nodeReferenceLinks(diagram,id,options);
    if(!links.length)return;close(false);active=trigger;open=true;pop.replaceChildren();
    var title=document.createElement('strong');title.className='node-link-title';title.textContent=node.title || id;pop.appendChild(title);
    pop.setAttribute('aria-label','Links for '+(node.title || id));
    var dismiss=document.createElement('button');dismiss.type='button';dismiss.className='node-link-close';dismiss.textContent='×';dismiss.setAttribute('aria-label','Close node links');dismiss.addEventListener('click',function(){close(true);});pop.appendChild(dismiss);
    var group;
    links.forEach(function(item){
      if(group!==item.group){var heading=document.createElement('span');heading.className='nbacklabel';heading.textContent=item.group;pop.appendChild(heading);group=item.group;}
      var destination=item.group==='Source diagrams' || item.group==='Diagram destinations',row=pop;
      if(destination){row=document.createElement('div');row.className='node-destination-row';pop.appendChild(row);}
      var a=document.createElement(item.url?'a':'span');a.className='nbacklink node-reference-link';if(item.url){a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';}a.textContent=item.label+(item.url?' ↗':'');if(item.ariaLabel)a.setAttribute('aria-label',item.ariaLabel+' ↗');row.appendChild(a);
      if(destination){var copy=document.createElement('button');copy.type='button';copy.className='nbacklink node-reference-copy';copy.textContent='Copy';copy.setAttribute('aria-label','Copy '+(item.ariaLabel || item.label));row.appendChild(copy);bindCopyControl(window,copy,function(){return item.url;});}
    });
    trigger.setAttribute('aria-expanded','true');pop.hidden=false;if(pop.showPopover)pop.showPopover();
    var rect=trigger.getBoundingClientRect(),vw=window.innerWidth || document.documentElement.clientWidth,vh=window.innerHeight || document.documentElement.clientHeight;
    var left=point?point.x:rect.left,top=point?point.y:rect.bottom+6;
    pop.style.left=Math.max(8,Math.min(vw-pop.offsetWidth-8,left))+'px';pop.style.top=Math.max(8,Math.min(vh-pop.offsetHeight-8,top))+'px';
    (pop.querySelector('a') || dismiss).focus({preventScroll:true});
    /* Native mounts include scroll containers beyond their shadow boundary. */
    for(var ancestor=trigger;ancestor;ancestor=ancestor.parentElement || (ancestor.getRootNode && ancestor.getRootNode().host))
      scrollAtOpen.push({el:ancestor,x:ancestor.scrollLeft,y:ancestor.scrollTop});
    document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focusOutside,true);
    document.addEventListener('keydown',escape,true);document.addEventListener('scroll',scroll,true);window.addEventListener('resize',resize);
  }
  function triggerFrom(ev){var node=ev.target.closest && ev.target.closest('.node[data-dv-node]');return node && node.querySelector('.nrefs-trigger');}
  svg.addEventListener('contextmenu',function(ev){
    var trigger=triggerFrom(ev);if(!trigger)return;
    ev.preventDefault();ev.stopPropagation();show(trigger,ev.clientX||ev.clientY?{x:ev.clientX,y:ev.clientY}:null);
  });
  triggers.forEach(function(trigger){
    trigger.setAttribute('aria-controls',pop.id);
    trigger.addEventListener('mousedown',function(ev){ev.stopPropagation();});
    trigger.addEventListener('click',function(ev){ev.preventDefault();ev.stopPropagation();if(open && active===trigger)close(false);else show(trigger);});
    trigger.addEventListener('keydown',function(ev){
      if(ev.key==='Enter'||ev.key===' '||ev.key==='ContextMenu'||(ev.shiftKey&&ev.key==='F10')){ev.preventDefault();ev.stopPropagation();show(trigger);}
    });
  });
  pop.addEventListener('click',function(ev){ev.stopPropagation();});
  pop.addEventListener('keydown',function(ev){
    ev.stopPropagation();var links=Array.prototype.slice.call(pop.querySelectorAll('a')),index=links.indexOf(document.activeElement);
    if(!links.length || ['ArrowDown','ArrowUp','Home','End'].indexOf(ev.key)<0)return;ev.preventDefault();
    var next=ev.key==='Home'?0:ev.key==='End'?links.length-1:ev.key==='ArrowDown'?(index+1)%links.length:(index-1+links.length)%links.length;
    links[next].focus();
  });
  pop.addEventListener('toggle',function(ev){if(ev.newState==='closed')close(false);});
  return {destroy:function(){close(false);destroyed=true;pop.remove();}};
}

/* Fragment reveal state is deliberately a pure function of the target step.
   Invalid indices are ignored (the validator warns), and ambient mode always
   shows the complete section. */
function validRevealIndex(v){
  return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0;
}
function fragmentVisible(fragment, stepIdx, stepMode){
  if (!stepMode) return true;
  fragment = fragment || {};
  if (validRevealIndex(fragment.revealAt) && stepIdx < fragment.revealAt) return false;
  if (validRevealIndex(fragment.hideAt) && stepIdx >= fragment.hideAt) return false;
  return true;
}
function fragmentAttrs(fragment){
  fragment = fragment || {};
  var attrs = fragment.hidden===true?' data-dv-hidden="true"':'';
  if (validRevealIndex(fragment.revealAt) || validRevealIndex(fragment.hideAt)){
    attrs += ' data-dv-fragment=""';
    if (validRevealIndex(fragment.revealAt)) attrs += ' data-dv-reveal-at="' + fragment.revealAt + '"';
    if (validRevealIndex(fragment.hideAt)) attrs += ' data-dv-hide-at="' + fragment.hideAt + '"';
  }
  return attrs;
}
function markFragmentElement(el, fragment){
  if(el && fragment && fragment.hidden===true)el.setAttribute('data-dv-hidden','true');
  if (!el || (!validRevealIndex(fragment && fragment.revealAt) &&
              !validRevealIndex(fragment && fragment.hideAt))) return;
  el.setAttribute('data-dv-fragment', '');
  if (validRevealIndex(fragment.revealAt)) el.setAttribute('data-dv-reveal-at', fragment.revealAt);
  if (validRevealIndex(fragment.hideAt)) el.setAttribute('data-dv-hide-at', fragment.hideAt);
}
function setFragmentStep(scope, stepIdx, stepMode){
  if (!scope || !scope.querySelectorAll) return;
  var els = scope.querySelectorAll('[data-dv-fragment]');
  for (var i = 0; i < els.length; i++){
    var el = els[i];
    var r = el.getAttribute('data-dv-reveal-at');
    var h = el.getAttribute('data-dv-hide-at');
    var meta = {revealAt:r == null ? null : Number(r), hideAt:h == null ? null : Number(h)};
    var shown = fragmentVisible(meta, stepIdx, stepMode);
    if (shown){
      el.classList.remove('dv-fragment-hidden');
      el.removeAttribute('aria-hidden');
    } else {
      el.classList.add('dv-fragment-hidden');
      el.setAttribute('aria-hidden', 'true');
    }
  }
}

/* A story tween is presentation-only and exists between any two
   already-painted step states, whatever their distance — arrows, step
   chips, and step picks all animate alike. Callers explicitly suppress
   the narrative path for deep links/restores, mode entry, and the
   autoplay wrap back to step 0; reduced motion is a hard gate. */
function shouldTweenStep(fromIndex, toIndex, reducedMotion, narrativePath){
  return narrativePath !== false && !reducedMotion &&
    validRevealIndex(fromIndex) && validRevealIndex(toIndex) &&
    toIndex !== fromIndex;
}

/* Node-tone state is absolute (foldNodeTones), while its pulse is transient
   presentation metadata. Only an adjacent forward narrative move may pulse;
   backward moves, jumps, first paint, and reduced motion are settled. */
function nodeTonesAt(states, stepIndex, stepMode){
  if (!stepMode || !Array.isArray(states) || !validRevealIndex(stepIndex)) return {};
  var state = states[stepIndex];
  return state && typeof state === 'object' ? state : {};
}

function tonePulseNodes(states, fromIndex, toIndex, reducedMotion, narrativePath){
  if (reducedMotion || narrativePath === false ||
      !validRevealIndex(fromIndex) || !validRevealIndex(toIndex) ||
      toIndex !== fromIndex + 1) return [];
  var before = nodeTonesAt(states, fromIndex, true);
  var after = nodeTonesAt(states, toIndex, true);
  var ids = {};
  Object.keys(before).forEach(function(id){ ids[id] = true; });
  Object.keys(after).forEach(function(id){ ids[id] = true; });
  return Object.keys(ids).filter(function(id){ return before[id] !== after[id]; });
}

function applyNodeTones(nodeEls, tones, pulseIds){
  nodeEls = nodeEls || {};
  tones = tones || {};
  var pulse = {};
  (pulseIds || []).forEach(function(id){ pulse[id] = true; });
  Object.keys(nodeEls).forEach(function(id){
    var node = nodeEls[id];
    if (!node || !node.classList) return;
    var tone = tones[id];
    var wanted = (TONE_SET.indexOf(tone) >= 0 && tone !== 'base') ? 'tone-' + tone : null;
    TONE_SET.forEach(function(tone){
      var name = 'tone-' + tone;
      if (tone !== 'base' && name !== wanted && node.classList.contains(name)){
        node.classList.remove(name);
      }
    });
    if (wanted && !node.classList.contains(wanted)) node.classList.add(wanted);
    if (node.classList.contains('tone-pulse')) node.classList.remove('tone-pulse');
  });
  Object.keys(pulse).forEach(function(id){
    var node = nodeEls[id];
    if (!node || !node.classList) return;
    /* Flush the class removal so consecutive changed beats on the same node
       restart the one-shot instead of inheriting a still-running animation. */
    if (node.getBoundingClientRect){ try { node.getBoundingClientRect(); } catch (ex) {} }
    node.classList.add('tone-pulse');
  });
}

/* Step focus and semantic tone deliberately travel through separate paths.
   Failed communications focus their source; delivered hops focus both ends. */
function applyStepNodeFocus(nodeEls, step, edgeIds){
  nodeEls = nodeEls || {};
  step = step || {};
  edgeIds = edgeIds || {};
  var focused = {};
  (step.keys || []).forEach(function(key){
    var info = edgeIds[key];
    if (!info || !info.e) return;
    focused[info.e.from] = true;
    focused[info.e.to] = true;
  });
  Object.keys(step.failures || {}).forEach(function(key){
    var info = edgeIds[key];
    if (info && info.e) focused[info.e.from] = true;
  });
  (step.nodes || []).forEach(function(id){ focused[id] = true; });
  Object.keys(focused).forEach(function(id){
    var node = nodeEls[id];
    if (node && node.classList && !node.classList.contains('lit')) node.classList.add('lit');
  });
}

/* Failed communications are local to one beat, never carried like state. */
function communicationFailureText(diagram,failures){
  return Object.keys(failures || {}).map(function(key){
    var edge = (diagram.edges || []).find(function(e){return edgeKey(e) === key;});
    if (!edge) return '';
    var nodes = diagram.nodes || {};
    return (failures[key] === 'blocked' ? 'Not sent: ' : 'Dropped: ') +
      ((nodes[edge.from] || {}).title || edge.from) + ' → ' + ((nodes[edge.to] || {}).title || edge.to);
  }).filter(Boolean).join(' · ');
}
function communicationBreak(length){
  var stop = length * .5;
  var gap = Math.min(10,stop * .65,(length - stop) * .65);
  return {stop:stop, before:stop - gap, after:stop + gap};
}
function communicationSegment(path,from,to){
  var parts = [], count = Math.max(1,Math.ceil((to - from) / 6));
  for (var i = 0; i <= count; i++){
    var p = path.getPointAtLength(from + (to - from) * i / count);
    parts.push((i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2));
  }
  return parts.join(' ');
}
function clearCommunicationFailures(board){
  (board.failureEffects || []).forEach(function(effect){
    effect.hidden.forEach(function(el){el.classList.remove('comm-hidden');});
    if (effect.label) effect.label.classList.remove('comm-label');
    if (effect.group.parentNode) effect.group.parentNode.removeChild(effect.group);
  });
  board.failureEffects = [];
}
function settleCommunicationFailures(board){
  (board.failureEffects || []).forEach(function(effect){
    if (effect.packet && effect.packet.parentNode) effect.packet.parentNode.removeChild(effect.packet);
  });
}
function showCommunicationFailures(board,failures,animate,options){
  options=options || {};
  Object.keys(failures || {}).forEach(function(key){
    var info = board.edgeIds[key], path = info && info.pathEl;
    if (!path || info.e.hidden===true || (!options.live && path.classList.contains('dv-fragment-hidden'))) return;
    var length = pathLength(path);
    if (!Number.isFinite(length) || length <= 0) return;
    var mode = failures[key], split = communicationBreak(length), point = pathPointAt(path, split.stop);
    function svgEl(tag,attrs,parent){
      var el = document.createElementNS(SVGNS,tag);
      Object.keys(attrs).forEach(function(k){el.setAttribute(k,attrs[k]);});
      if (parent) parent.appendChild(el);
      return el;
    }
    var label = (mode === 'blocked' ? 'Not sent: ' : 'Dropped in transit: ') + info.e.from + ' → ' + info.e.to;
    if(options.labels && options.labels[key])label+=' · '+options.labels[key];
    var group = svgEl('g',{'class':'comm-failure comm-' + mode+(options.live?' dv-live-comm-failure':path.classList.contains('dv-live-blocked')?' dv-live-comm-suppressed':''),'data-dv-edge':info.idx,'role':'img','aria-label':label},board.svg);
    if(options.live){markFragmentElement(group,info.e);if(path.classList.contains('dv-fragment-hidden'))group.classList.add('dv-fragment-hidden');}
    svgEl('title',{},group).textContent = label;
    svgEl('path',{'class':'comm-segment comm-before',d:communicationSegment(path,0,split.before)},group);
    svgEl('path',{'class':'comm-segment comm-after',d:communicationSegment(path,split.after,length)},group);
    var marker = svgEl('g',{'class':'comm-break',transform:'translate(' + point.x + ' ' + point.y + ')'},group);
    if (mode === 'blocked'){
      svgEl('circle',{r:8},marker);
      svgEl('path',{d:'M-5 0H5'},marker);
    } else svgEl('path',{d:'M-6 -6L6 6M-6 6L6 -6'},marker);
    if(options.live)svgEl('text',{'class':'dv-live-break-label',x:point.x+12,y:point.y-12},group).textContent=label;
    var hidden = [path,info.haloEl].concat(info.coinEls || [info.coinEl], info.coinBaseEls || []).filter(Boolean);
    hidden.forEach(function(el){el.classList.add(options.live?'dv-live-comm-hidden':'comm-hidden');});
    if (info.labelEl && !options.live) info.labelEl.classList.add('comm-label');
    var effect = {group:group,hidden:hidden,label:info.labelEl,packet:null};
    (board.failureEffects || (board.failureEffects = [])).push(effect);
    if (mode !== 'dropped' || !animate) return;
    var packet = svgEl('circle',{'class':'pkt comm-packet',r:4.5},group);
    var motion = svgEl('animateMotion',{dur:'1.35s',begin:'indefinite',fill:'freeze',calcMode:'linear',
      keyPoints:'0;' + (split.stop / length) + ';' + (split.stop / length),keyTimes:'0;0.7;1'},packet);
    svgEl('mpath',{href:'#' + info.domId},motion);
    var fade = svgEl('animate',{attributeName:'opacity',values:'1;1;0',keyTimes:'0;0.8;1',dur:'1.35s',begin:'indefinite',fill:'freeze'},packet);
    effect.packet = packet;
    try { motion.beginElement(); fade.beginElement(); } catch (ex){
      /* The static break remains useful when SMIL is unavailable. */
      group.removeChild(packet); effect.packet = null;
    }
  });
  if(board.refreshFrame)board.refreshFrame();
}

/* Board popovers own their listeners outside the board's DOM too. */
function destroyBoardLinks(el){
  ['_nodeBacklinks', '_nodeLinks', '_deltaDetails', '_frameWatch', '_titleWatch'].forEach(function(key){
    var controller = el[key];
    el[key] = null;
    if (controller) controller.destroy();
  });
}
/* Coin slots for n steps that share one edge.

   One coin sits on the midpoint. Several prefer a row along the path,
   COIN_STEP apart in step order (lowest number nearest the source), centred
   on the midpoint and kept COIN_END clear of both ends so they stay off the
   cards and the arrowhead.

   When that row does not fit, bends so tightly that neighbours touch, or
   covers a card, the coins form a block in reading order (left to right, then
   top to bottom). Candidate blocks are:
   - on the edge: columns along the straight run through the midpoint (bounded
     by COIN_END), rows centred on the edge or stacked out to either side;
   - displaced: a roughly square block (or the on-edge width) moved one or
     more rows off the edge on either side, so a card over the midpoint, or a
     narrow gap between the endpoint cards, can be cleared.
   Of the blocks that cover no card in `avoid`, the most compact (smallest
   distance from the midpoint to its farthest coin) wins; if none is clear,
   the one covering least. The board grows to fit whatever is chosen. */
var COIN_STEP = 30, COIN_CLEAR = 26, COIN_END = 22, COIN_R = 10, COIN_CELL = 64, COIN_MAX_SHIFT = 16, COIN_PAD = 3;
/* true when no two points are closer than clear (grid bucketing: near-linear) */
function coinsApart(pts, clear){
  var cells = {};
  for (var i = 0; i < pts.length; i++){
    var cx = Math.floor(pts[i].x / clear), cy = Math.floor(pts[i].y / clear);
    for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++){
      var bucket = cells[gx + ',' + gy];
      if (bucket) for (var j = 0; j < bucket.length; j++){
        if (Math.hypot(pts[i].x - bucket[j].x, pts[i].y - bucket[j].y) < clear) return false;
      }
    }
    (cells[cx + ',' + cy] || (cells[cx + ',' + cy] = [])).push(pts[i]);
  }
  return true;
}
/* Spatial index of rectangles to keep coins off. Each rectangle is filed in
   every COIN_CELL cell it touches; a huge one goes on a list checked always. */
function coinObstacleIndex(rects){
  var cells = {}, big = [];
  (rects || []).forEach(function(r, i){
    var x0 = Math.floor(r.x / COIN_CELL), x1 = Math.floor((r.x + r.w) / COIN_CELL),
        y0 = Math.floor(r.y / COIN_CELL), y1 = Math.floor((r.y + r.h) / COIN_CELL);
    var item = {x: r.x, y: r.y, w: r.w, h: r.h, id: i};
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 1024){ big.push(item); return; }
    for (var gx = x0; gx <= x1; gx++) for (var gy = y0; gy <= y1; gy++)
      (cells[gx + ',' + gy] || (cells[gx + ',' + gy] = [])).push(item);
  });
  return {cells: cells, big: big, size: (rects || []).length};
}
/* Area of the coins' boxes that falls on indexed rectangles. Stops early once
   it exceeds `limit` (when given), since the caller only needs to beat it. */
function coinCover(pts, avoid, limit, marked){
  var index = avoid && avoid.cells ? avoid : coinObstacleIndex(avoid);
  if (!index.size) return 0;
  var total = 0, h = COIN_R + 1;
  function box(x, y, radius, r){
    var w = Math.min(x + radius, r.x + r.w) - Math.max(x - radius, r.x),
        t = Math.min(y + radius, r.y + r.h) - Math.max(y - radius, r.y);
    if (w > 0 && t > 0) total += w * t;
  }
  function add(pt, r){
    box(pt.x, pt.y, h, r);
    if (marked) box(pt.x + 13, pt.y - 13, 12, r);
  }
  for (var i = 0; i < pts.length; i++){
    var pt = pts[i], seen = {};
    var x0 = Math.floor((pt.x - h) / COIN_CELL), x1 = Math.floor((pt.x + (marked ? 25 : h)) / COIN_CELL),
        y0 = Math.floor((pt.y - (marked ? 25 : h)) / COIN_CELL), y1 = Math.floor((pt.y + h) / COIN_CELL);
    for (var gx = x0; gx <= x1; gx++) for (var gy = y0; gy <= y1; gy++){
      var bucket = index.cells[gx + ',' + gy];
      if (bucket) for (var j = 0; j < bucket.length; j++){
        if (seen[bucket[j].id]) continue;
        seen[bucket[j].id] = true; add(pt, bucket[j]);
      }
    }
    for (var k = 0; k < index.big.length; k++) add(pt, index.big[k]);
    if (limit != null && total > limit) return total;
  }
  return total;
}
/* is pt inside an indexed card itself (its rectangle less the COIN_PAD margin)? */
function coinPointOnCard(pt, index){
  var key = Math.floor(pt.x / COIN_CELL) + ',' + Math.floor(pt.y / COIN_CELL);
  return (index.cells[key] || []).concat(index.big).some(function(r){
    return pt.x > r.x + COIN_PAD && pt.x < r.x + r.w - COIN_PAD && pt.y > r.y + COIN_PAD && pt.y < r.y + r.h - COIN_PAD;
  });
}
/* Optional path-geometry cache. Path lengths and points depend only on the
   path's d attribute, so renders that draw the same edges (the two panes of a
   compare view) can share them. Off (null) unless a caller opens a scope with
   withPathGeometryCache; then results are plain {x, y} copies. */
var PATH_GEOMETRY_CACHE = null;
function pathGeometryEntry(path){
  var d = path.getAttribute && path.getAttribute('d');
  if (!d) return null;
  var e = PATH_GEOMETRY_CACHE.get(d);
  if (!e){ e = {length:path.getTotalLength(), points:new Map()}; PATH_GEOMETRY_CACHE.set(d, e); }
  return e;
}
function pathLength(path){
  var e = PATH_GEOMETRY_CACHE && pathGeometryEntry(path);
  return e ? e.length : path.getTotalLength();
}
function pathPointAt(path, at){
  var e = PATH_GEOMETRY_CACHE && pathGeometryEntry(path);
  if (!e) return path.getPointAtLength(at);
  var p = e.points.get(at);
  if (!p){ var q = path.getPointAtLength(at); p = {x:q.x, y:q.y}; e.points.set(at, p); }
  return p;
}
function withPathGeometryCache(cache, fn){
  var previous = PATH_GEOMETRY_CACHE; PATH_GEOMETRY_CACHE = cache;
  try{ return fn(); }finally{ PATH_GEOMETRY_CACHE = previous; }
}
function coinSlots(path, len, mid, n, avoid, marked){
  if (n < 1) return [];
  var index = avoid && avoid.cells ? avoid : coinObstacleIndex(avoid);
  /* a lone coin sits on the midpoint, exactly as before shared rows, unless
     the midpoint itself lies on a card (e.g. a view leaves one coin on an edge
     that runs under a float); a coin merely grazing a card stays put. Live control
     reservations set strict so even a grazing hit-area overlap moves the coin. */
  if (n === 1 && (marked || index.strict ? coinCover([mid], index, 0, marked) === 0 : !coinPointOnCard(mid, index))) return [{x: mid.x, y: mid.y}];
  // The badge projects toward the next coin on an ascending diagonal. Reserve
  // its hit area as well as the number, including in the fallback grid.
  var spacing = marked ? 44 : COIN_STEP, clearance = marked ? 42 : COIN_CLEAR, end = marked ? 36 : COIN_END;
  var span = (n - 1) * spacing, lo = end + span / 2, hi = len - end - span / 2, row = null;
  if (lo <= hi){
    var centre = Math.min(hi, Math.max(lo, len / 2));
    row = [];
    for (var i = 0; i < n; i++){
      var p = pathPointAt(path, centre + (i - (n - 1) / 2) * spacing);
      row.push({x: p.x, y: p.y});
    }
    if (!coinsApart(row, clearance)) row = null;
    else if (coinCover(row, index, 0, marked) === 0) return row;
  }
  /* block axes in reading order: along runs left to right (top to bottom when
     vertical), across runs top to bottom (left to right when vertical) */
  var p0 = pathPointAt(path, Math.max(0, len / 2 - 2)), p1 = pathPointAt(path, Math.min(len, len / 2 + 2));
  var dx = p1.x - p0.x, dy = p1.y - p0.y, dl = Math.hypot(dx, dy);
  if (!(dl > 0)){ dx = 1; dy = 0; dl = 1; }
  dx /= dl; dy /= dl;
  if (dx < -1e-6 || (Math.abs(dx) <= 1e-6 && dy < 0)){ dx = -dx; dy = -dy; }
  var nx = -dy, ny = dx;
  if (ny < -1e-6 || (Math.abs(ny) <= 1e-6 && nx < 0)){ nx = -nx; ny = -ny; }
  /* how far the path runs straight through the midpoint (never within
     COIN_END of an end, and never further than the widest block needs) */
  var need = span / 2 + 2, reach = Infinity;
  [-1, 1].forEach(function(dir){
    var run = 0, limit = Math.min(len / 2 - end, need);
    while (run + 2 <= limit){
      var q = pathPointAt(path, len / 2 + dir * (run + 2));
      if (Math.abs((q.x - mid.x) * dy - (q.y - mid.y) * dx) > 1.5) break;
      run += 2;
    }
    reach = Math.min(reach, run);
  });
  var maxCols = Math.max(1, Math.min(n, Math.floor(2 * reach / spacing) + 1));
  function block(cols, near, side){
    var rows = Math.ceil(n / cols), out = [];
    for (var r = 0; r < rows; r++){
      /* side 0: rows centred on the edge; +1 / -1: rows from `near` outward */
      var across = side === 0 ? r - (rows - 1) / 2 : side > 0 ? near + r : -(near + rows - 1 - r);
      var inRow = Math.min(cols, n - r * cols);
      for (var c = 0; c < inRow; c++){
        var along = (c - (inRow - 1) / 2) * spacing;
        out.push({x: mid.x + dx * along + nx * across * spacing, y: mid.y + dy * along + ny * across * spacing});
      }
    }
    return out;
  }
  /* on-edge widths halve from the widest the edge allows down to one column */
  var cands = [], widths = [];
  for (var w = maxCols; ; w = Math.ceil(w / 2)){
    if (widths.indexOf(w) < 0) widths.push(w);
    if (w === 1) break;
  }
  widths.forEach(function(cols){
    cands.push(block(cols, 0, 0));
    if (Math.ceil(n / cols) > 1){ cands.push(block(cols, 0, 1)); cands.push(block(cols, 0, -1)); }
  });
  var square = Math.ceil(Math.sqrt(n)), offFrom = cands.length;
  [square, maxCols].filter(function(w, k, all){ return all.indexOf(w) === k; }).forEach(function(w){
    for (var near = 1; near <= COIN_MAX_SHIFT; near++){ cands.push(block(w, near, 1)); cands.push(block(w, near, -1)); }
  });
  function reachOf(pts){
    var far = 0;
    pts.forEach(function(pt){ far = Math.max(far, Math.hypot(pt.x - mid.x, pt.y - mid.y)); });
    return far;
  }
  var offTo = cands.length;
  if (row) cands.push(row);
  /* most compact first (to the pixel), then blocks touching the edge before
     displaced ones, then the squarer block, then list order */
  function lopsided(pts){
    var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    pts.forEach(function(pt){ x1 = Math.min(x1, pt.x); y1 = Math.min(y1, pt.y); x2 = Math.max(x2, pt.x); y2 = Math.max(y2, pt.y); });
    return Math.round(Math.abs((x2 - x1) - (y2 - y1)));
  }
  var order = cands.map(function(pts, k){
    return {pts: pts, k: k, far: Math.round(reachOf(pts)), off: k >= offFrom && k < offTo ? 1 : 0, odd: lopsided(pts)};
  });
  order.sort(function(a, b){ return a.far - b.far || a.off - b.off || a.odd - b.odd || a.k - b.k; });
  var best = null, bestCover = Infinity;
  for (var ci = 0; ci < order.length; ci++){
    var cover = coinCover(order[ci].pts, index, bestCover, marked);
    if (cover === 0) return order[ci].pts;
    if (cover < bestCover){ best = order[ci].pts; bestCover = cover; }
  }
  return best;
}
/* Place the visible coins of one shared edge; hidden coins keep no slot.
   An author-placed coin (group.fixed[i] = {dx, dy}) stays at its offset and
   takes no slot, so re-packing moves only the automatic coins around it.
   Each coin's backing disc (which masks the edge line under a dimmed coin)
   follows its coin's slot and visibility. Returns the visible coins' points,
   each with its coin index `ci`. */
function layoutCoinGroup(group){
  var shown = [], placed = [];
  group.coins.forEach(function(g, i){
    var hide = g.classList.contains('view-step-hidden'), base = group.bases && group.bases[i];
    if (base) base.classList.toggle('view-step-hidden', hide);
    if (hide) return;
    var fixed = group.fixed && group.fixed[i];
    if (fixed) placed.push({x: group.mid.x + fixed.dx, y: group.mid.y + fixed.dy, ci: i});
    else shown.push(i);
  });
  var marked = shown.some(function(i){ return group.deltas && group.deltas[i]; });
  var pts = coinSlots(group.path, group.len, group.mid, shown.length, group.avoid, marked);
  shown.forEach(function(ci, i){ placed.push({x: pts[i].x, y: pts[i].y, ci: ci}); });
  placed.sort(function(a, b){ return a.ci - b.ci; });
  placed.forEach(function(pt){
    var dx = pt.x - group.mid.x, dy = pt.y - group.mid.y;
    [group.coins[pt.ci], group.bases && group.bases[pt.ci]].forEach(function(el){
      if (!el) return;
      if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) el.removeAttribute('transform');
      else el.setAttribute('transform', 'translate(' + dx.toFixed(2) + ' ' + dy.toFixed(2) + ')');
    });
  });
  return placed;
}
/* Cards reserve two title lines without changing row heights. Measure the
   active skin's font, including the space occupied by links and drill-down. */
/* Cache only plain fitted output, never DOM owners. Position-only edits replace
   the SVG, so the cache belongs to its document and has a fixed entry bound. */
var laneTitleCaches = new WeakMap();
function laneTitleCache(doc){
  var state = laneTitleCaches.get(doc);
  if (!state){ state = {entries:new Map(),faceIds:new WeakMap(),nextFaceId:0,faces:[]}; laneTitleCaches.set(doc,state); }
  /* Snapshot the actual faces, including already-loaded faces added by native
     hosts. Unrelated UI font loads must not invalidate every board title. */
  state.faces = []; state.fontsIdentifiable = true;
  if (doc.fonts && doc.fonts.forEach) doc.fonts.forEach(function(face){
    if (!state.faceIds.has(face)) state.faceIds.set(face,++state.nextFaceId);
    // Non-layout hosts may expose only FontFace.load(). Unknown families
    // conservatively affect every title and disable reuse until identifiable.
    if (typeof face.family !== 'string') state.fontsIdentifiable = false;
    state.faces.push({family:typeof face.family === 'string' ? face.family.trim().replace(/^["']|["']$/g,'').toLowerCase() : null,
      identity:[state.faceIds.get(face),face.status,face.style,face.weight,face.stretch,face.unicodeRange,face.featureSettings,face.variationSettings,face.sizeAdjust,face.ascentOverride,face.descentOverride,face.lineGapOverride]});
  });
  return state;
}
function laneTitleFontIdentity(state,family){
  var families=(family.match(/"[^"]*"|'[^']*'|[^,]+/g)||[]).map(function(name){return name.trim().replace(/^["']|["']$/g,'').toLowerCase();});
  return state.faces.filter(function(face){return face.family === null || families.indexOf(face.family)>=0;}).map(function(face){return face.identity;});
}
function laneTitleTypography(text,state){
  var win = text.ownerDocument && text.ownerDocument.defaultView;
  if (!win || !win.getComputedStyle) return null;
  var style = win.getComputedStyle(text), values = [];
  /* The browser's supported standard property names are stable within this
     document. Cache only that name list; values still come from each label's
     own computed style, including inherited host and skin typography. Custom
     properties cannot match this list; their resolved font values still do. */
  if (!state.typographyProperties){
    state.typographyProperties = [];
    for (var i = 0; i < style.length; i++){
      var property = style[i];
      if (property.indexOf('font') === 0 || /^(letter-spacing|word-spacing|text-transform|text-rendering|white-space(?:-.+)?|text-wrap(?:-.+)?|text-spacing-trim|text-autospace|tab-size|unicode-bidi|direction|writing-mode|text-orientation|text-indent|text-anchor|zoom)$/.test(property)){
        state.typographyProperties.push(property);
      }
    }
  }
  state.typographyProperties.forEach(function(property){values.push(property,style.getPropertyValue(property));});
  var language = text.closest('[lang]');
  values.push(language ? language.getAttribute('lang') : '',laneTitleFontIdentity(state,style.fontFamily));
  return values;
}
function refreshLaneTitles(svg){
  if (svg._fitLaneTitles) svg._fitLaneTitles();
}
/* A board owns its font listener and visibility observer. No resolved
   fonts.ready callback is scheduled on every render or same-skin update. */
function watchLaneTitles(svg){
  var retired = false, shown = false, observer = null;
  var fonts = svg.ownerDocument && svg.ownerDocument.fonts;
  function loaded(){
    if (retired || !svg.isConnected) return;
    refreshLaneTitles(svg);
  }
  if (fonts && fonts.addEventListener){
    fonts.addEventListener('loadingdone',loaded);
    fonts.addEventListener('loadingerror',loaded);
  }
  if (typeof ResizeObserver === 'function'){
    observer = new ResizeObserver(function(entries){
      if (!svg.isConnected){ observer.disconnect(); return; }
      if (retired) return;
      var wasShown = shown;
      shown = entries[entries.length - 1].contentRect.width > 0;
      if (shown && !wasShown && svg._titlesPending) refreshLaneTitles(svg);
    });
    observer.observe(svg);
  }
  return {destroy:function(){
    retired = true;
    svg._fitLaneTitles = null;
    if (observer) observer.disconnect();
    if (fonts && fonts.removeEventListener){
      fonts.removeEventListener('loadingdone',loaded);
      fonts.removeEventListener('loadingerror',loaded);
    }
  }};
}
function fitLaneNodeTitle(node, title, width, subtitle, measurement){
  var text = node.querySelector('.t1'), sub = node.querySelector('.t2'), card = node.querySelector('.card');
  if (!text || !card) return true; /* handoff cards own their presentation */
  var x = Number(text.getAttribute('x')), right = width - 12, firstRight = right, secondRight = right;
  /* Keep the rendered baselines; refits start from them, not from tspans. */
  if (!text.hasAttribute('data-dv-y')) text.setAttribute('data-dv-y', text.getAttribute('y'));
  if (sub && !sub.hasAttribute('data-dv-y')) sub.setAttribute('data-dv-y', sub.getAttribute('y'));
  var titleY = Number(text.getAttribute('data-dv-y')), subY = sub ? Number(sub.getAttribute('data-dv-y')) : 0;
  /* Controls left of the title (above the icon) need no room beside it. */
  node.querySelectorAll('.nlink circle,.nbackref circle').forEach(function(circle){
    var cx = Number(circle.getAttribute('cx'));
    if (cx > x) firstRight = Math.min(firstRight, cx - Number(circle.getAttribute('r')) - 4);
  });
  var hasSub = sub && subtitle;
  if (hasSub) secondRight = Math.min(secondRight, firstRight);
  var subRight = right, detail = node.querySelector('.detail-trigger rect');
  if (detail){
    /* The drill-down button's top reaches the first title line's box. */
    firstRight = Math.min(firstRight, Number(detail.getAttribute('x')) - 4);
    secondRight = Math.min(secondRight, Number(detail.getAttribute('x')) - 4);
    subRight = Math.min(subRight, Number(detail.getAttribute('x')) - 4);
  }
  /* Layout reserves 58px for floats with subtitles. Keep the fallback for
     older/custom short card geometry supplied directly to the fitter. */
  var twoLines = Number(node.getAttribute('data-dv-body-height') || card.getAttribute('height')) >= 54 || !hasSub;
  if (!twoLines){ titleY = 27; subY = 43; }
  var cache = measurement && measurement.cache, key = null, needsTip = false;
  if (cache && measurement.typography){
    key = JSON.stringify([title,subtitle,x,titleY,subY,firstRight,secondRight,subRight,!!hasSub,twoLines,measurement.typography]);
    var hit = cache.get(key);
    if (hit){
      cache.delete(key); cache.set(key,hit);
      if (node._laneTitleFit === hit) return true;
      text.innerHTML = hit.titleHTML;
      text.setAttribute('aria-label',title);
      text.setAttribute('y',hit.titleY);
      var oldTip = node.querySelector('title[data-dv-fit-title]');
      if (oldTip) oldTip.remove();
      if (hit.tip) exposeTitle();
      if (sub){
        sub.innerHTML = hit.subHTML;
        sub.setAttribute('y',hit.subY);
        if (hit.subLabel) sub.setAttribute('aria-label',subtitle);
        else sub.removeAttribute('aria-label');
      }
      node._laneTitleFit = hit;
      return true;
    }
  }
  function remember(){
    if (key !== null){
      var result = {titleHTML:text.innerHTML,titleY:text.getAttribute('y'),
        subHTML:sub ? sub.innerHTML : '',subY:sub ? sub.getAttribute('y') : '',
        subLabel:!!(sub && sub.hasAttribute('aria-label')),tip:needsTip};
      cache.set(key,result);
      if (cache.size > 512) cache.delete(cache.keys().next().value);
      node._laneTitleFit = result;
    }
    return true;
  }
  node._laneTitleFit = null;
  var target = text;
  function fits(value, available){
    target.textContent = value;
    return target.getComputedTextLength() <= available;
  }
  function take(value, available, ellipsis, suffix){
    var chars = Array.from(value), low = 0, high = chars.length;
    while (low < high){
      var mid = Math.ceil((low + high) / 2);
      if (fits(chars.slice(0,mid).join('') + (ellipsis ? '…' : '') + (suffix || ''), available)) low = mid;
      else high = mid - 1;
    }
    return chars.slice(0,low).join('');
  }
  text.setAttribute('aria-label', title);
  text.setAttribute('y', titleY);
  var fitTitle = node.querySelector('title[data-dv-fit-title]');
  if (fitTitle) fitTitle.remove();
  if (sub){
    sub.setAttribute('y', subY);
    sub.removeAttribute('aria-label');
    sub.textContent = subtitle || '';
  }
  /* Non-layout DOMs such as Forge's jsdom harness lack SVG measurement.
     Preserve the authored name when there is no geometry to fit against. */
  text.textContent = title;
  if (typeof text.getComputedTextLength !== 'function') return true;
  /* Hidden boards (display:none) have no boxes and measure zero: keep the
     authored text until the board is shown. Checking boxes first also lays
     the text out before it is measured. */
  if (measurement ? !measurement.visible : !text.getClientRects().length) return false;
  if (hasSub){
    target = sub;
    if (!fits(subtitle, subRight - x)){
      var shortSub = take(subtitle, subRight - x, true).trimEnd() + '…';
      sub.textContent = shortSub;
      sub.setAttribute('aria-label', subtitle);
      var tip = document.createElementNS(SVGNS,'title');
      tip.textContent = subtitle;
      sub.appendChild(tip);
    }
    target = text;
  }
  if (fits(title, firstRight - x)){
    /* Font ascenders/descenders need not match the default baseline gap.
       Keep a real gap above the subtitle even when Fit enlarges the card;
       screen-pixel overlap tolerances must not decide label placement. */
    if (hasSub && typeof text.getBBox === 'function' && typeof sub.getBBox === 'function'){
      var titleBox = text.getBBox(), subBox = sub.getBBox();
      var rise = Math.min(Math.max(0,titleBox.y + titleBox.height + 2 - subBox.y),Math.max(0,titleBox.y - 2));
      if (rise > 0) text.setAttribute('y',titleY - rise);
    }
    return remember();
  }
  /* A title cut with … shows its full text on hover; lane and image cards
     already render one. */
  function exposeTitle(){
    needsTip = true;
    if (Array.prototype.some.call(node.children, function(child){ return child.tagName.toLowerCase() === 'title'; })) return;
    var full = document.createElementNS(SVGNS,'title');
    full.setAttribute('data-dv-fit-title','');
    full.textContent = title;
    node.insertBefore(full, node.firstChild);
  }
  if (!twoLines){
    text.textContent = take(title, firstRight - x, true).trimEnd() + '…';
    exposeTitle();
    return remember();
  }
  var first = take(title, firstRight - x, false), split = first.lastIndexOf(' ');
  if (split > 0) first = first.slice(0,split);
  var rest = title.slice(first.length).trimStart();
  /* Keep the separator in textContent, but on the second line: a trailing
     SVG space expands the first tspan's bounds without painting a glyph. */
  var second = (title.charAt(first.length) === ' ' ? ' ' : '') + rest;
  if (!fits(second, secondRight - x)){
    second = take(second, secondRight - x, true).trimEnd() + '…';
    exposeTitle();
  }
  var y = hasSub ? titleY - 8 : titleY;
  text.textContent = '';
  [first, second].forEach(function(line, index){
    var span = document.createElementNS(SVGNS,'tspan');
    span.setAttribute('x',x);span.setAttribute('y',y + index * 14);span.textContent = line;text.appendChild(span);
  });
  if (hasSub) sub.setAttribute('y', subY + 7);
  return remember();
}
/* #1242: framing and control boxes measure a metrics card's content, never the
   Workbench resize handles' hit areas, tooltips or drag readout around it. */
function boardInkBBox(el){
  if(!el.classList || !el.classList.contains('dv-metrics-card') || !el.querySelector('.dv-metrics-resize'))return el.getBBox();
  var x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  Array.prototype.forEach.call(el.children,function(child){
    if(child.matches('.dv-metrics-resize,.dv-metrics-resize-readout,.dv-metrics-resize-clip,title') || typeof child.getBBox!=='function')return;
    var b=child.getBBox();if(!b.width && !b.height)return;
    x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.width);y1=Math.max(y1,b.y+b.height);
  });
  return x0===Infinity?{x:0,y:0,width:0,height:0}:{x:x0,y:y0,width:x1-x0,height:y1-y0};
}
/* Measure complete graph ink in SVG coordinates, including transformed node
   groups, paths, labels and coins. Hidden story fragments retain their bounds.
   Headless DOMs without SVG measurement use the saved/pure geometry fallback. */
function boardContentBounds(svg){
  if(!svg || typeof svg.getCTM!=='function')return null;
  var root=svg.getCTM();if(!root || typeof root.inverse!=='function')return null;
  var inverse=root.inverse(),boxes=[];
  Array.prototype.forEach.call(svg.children,function(child){
    // Packet dots follow already included paths. Their transient SMIL position
    // must not change saved framing; the 24-unit gutter covers their <=4.5 radius.
    // Metrics packet streams (#939) ride the same paths and are skipped likewise.
    // #1294: an Outline card is hidden until hovered or focused and never reserves frame space.
    if(child.tagName.toLowerCase()==='defs' || child.matches('.dv-board-ground,.dv-board-grid,.pkt,.dv-metrics-stream,[data-metrics-style="outline"]') || typeof child.getBBox!=='function')return;
    try{
      var box=boardInkBBox(child),matrix=child.getCTM();if(!matrix || !box.width && !box.height)return;
      matrix=inverse.multiply(matrix);
      var corners=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(function(xy){return {x:matrix.a*xy[0]+matrix.c*xy[1]+matrix.e,y:matrix.b*xy[0]+matrix.d*xy[1]+matrix.f};});
      var x=Math.min.apply(null,corners.map(function(p){return p.x;})),y=Math.min.apply(null,corners.map(function(p){return p.y;}));
      boxes.push({x:x,y:y,w:Math.max.apply(null,corners.map(function(p){return p.x;}))-x,h:Math.max.apply(null,corners.map(function(p){return p.y;}))-y});
    }catch(ignored){}
  });
  return unionGraphFrame(null,boxes,24);
}
/* Measured control bounds in the board coordinate space. Include transparent
   hit rectangles, but never reserve controls hidden by path/step filtering. */
function boardBoxesOverlap(a,b,pad){
  pad=pad || 0;return a.x+a.w+pad>b.x && a.x-pad<b.x+b.w && a.y+a.h+pad>b.y && a.y-pad<b.y+b.h;
}
function boardControlBox(el,svg){
  if(!el || typeof el.getCTM!=='function' || typeof svg.getCTM!=='function')return null;
  var style=el.ownerDocument.defaultView.getComputedStyle(el);
  if(style.display==='none' || style.visibility==='hidden' || el.closest('.dv-fragment-hidden,.view-step-hidden,.comm-hidden,.dv-live-comm-suppressed'))return null;
  var root=svg.getCTM(),matrix=el.getCTM();if(!root || !matrix)return null;
  var box=boardInkBBox(el);if(!box.width && !box.height)return null;
  matrix=root.inverse().multiply(matrix);
  var points=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(function(p){return {x:matrix.a*p[0]+matrix.c*p[1]+matrix.e,y:matrix.b*p[0]+matrix.d*p[1]+matrix.f};});
  var x=Math.min.apply(null,points.map(function(p){return p.x;})),y=Math.min.apply(null,points.map(function(p){return p.y;}));
  return {x:x,y:y,w:Math.max.apply(null,points.map(function(p){return p.x;}))-x,h:Math.max.apply(null,points.map(function(p){return p.y;}))-y};
}
/* One packet's travel along an edge path, by the path's DOM id: a repeating
   loop (staggered by a negative begin) or a single frozen run fired by the
   stepper. The ordinary loop and step packets use it, and so do the Metrics
   packet streams (#939, src/viewer/telemetry.js). */
function packetMotion(domId, dur, begin, freeze, id){
  var am = document.createElementNS(SVGNS, 'animateMotion');
  am.setAttribute('dur', dur.toFixed(2) + 's');
  am.setAttribute('begin', begin);
  if (freeze){ am.setAttribute('fill', 'freeze'); }
  else { am.setAttribute('repeatCount', 'indefinite'); }
  if (id) am.setAttribute('id', id);
  var mp = document.createElementNS(SVGNS, 'mpath');
  mp.setAttribute('href', '#' + domId);
  mp.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#' + domId);
  am.appendChild(mp);
  return am;
}
function renderBoard(el, d, prefix, skin, protos, backlinks, options){
  destroyBoardLinks(el);
  // Visibility is presentation only: retain identities, layout and story data.
  // Work on a private projection so hidden endpoints also hide edge decorations.
  d=Object.assign({},d,{edges:(d.edges || []).map(function(edge){return (d.nodes[edge.from] || {}).hidden===true || (d.nodes[edge.to] || {}).hidden===true?Object.assign({},edge,{hidden:true}):edge;})});
  var SK = SKINS[skinBase(skin)];
  var L = layout(d);
  var ADJ = L.routing === 'lanes' ? laneRoutes(d,L) : edgeAutoAdjust(d.edges || [], L);
  if (L.routing !== 'lanes') resolveEdgeAvoidance(d.edges || [], L, ADJ);
  expandPlacedEdgeBounds(d.edges || [],L,ADJ);
  var kindsUsed = {}, anyRet = false;
  (d.edges || []).forEach(function(e){
    kindsUsed[protos[e.kind] ? e.kind : 'int'] = true;
    if (e.ret) anyRet = true;
  });

  var vb = L.vb || {x:0, y:0, w:W, h:L.H};
  var diagramRole=Object.values(d.nodes || {}).some(function(n){return n && n.handoff;})?'group':'img';
  var s = '<svg viewBox="' + vb.x + ' ' + vb.y + ' ' + vb.w + ' ' + vb.h + '" role="' + diagramRole + '" aria-label="' + esc(d.title || 'flow diagram') + '" xmlns="' + SVGNS + '">';
  s += '<defs>';
  Object.keys(kindsUsed).forEach(function(k){
    s += '<marker id="' + prefix + '-m-' + k + '" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">' +
         '<path class="dv-protocol-fill" style="' + protocolColorStyle(protos, k) + '" d="M0 0L10 5L0 10z" fill="' + kindColor(protos, k, skinBase(skin)) + '"/></marker>';
  });
  s += '<pattern id="' + prefix + '-g" width="26" height="26" patternUnits="userSpaceOnUse">' +
       '<circle cx="1.3" cy="1.3" r="1.3" fill="#16233C"/></pattern>';
  var groundXY = (vb.x ? ' x="' + vb.x + '"' : '') + (vb.y ? ' y="' + vb.y + '"' : '');
  s += '</defs><rect class="dv-board-ground"' + groundXY + ' width="' + vb.w + '" height="' + vb.h + '" fill="' + SK.bg + '"/>' +
       '<rect class="dv-board-grid"' + groundXY + ' width="' + vb.w + '" height="' + vb.h + '" fill="url(#' + prefix + '-g)"/>';

  /* containment groups: dashed boundary + title, behind everything */
  var groupDefs = (d.groups && typeof d.groups === 'object') ? d.groups : {};
  Object.keys(L.groups).sort(function(a, b){ return L.groups[a].nestLevel - L.groups[b].nestLevel; }).forEach(function(g){
    var b = L.groups[g];
    var meta = groupDefs[g] || {};
    var groupIcon = typeof meta.icon === 'string' ? (ICON_SET.indexOf(meta.icon) >= 0 ? meta.icon : 'gear') : null;
    s += '<g class="grp" data-dv-group="' + esc(g) + '"><rect class="grpbox" x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="14"/>' +
         (groupIcon == null ? '' : '<use href="#i-' + esc(groupIcon) + '" class="grpicon" x="' + (b.x + 12) + '" y="' + (b.y + 5) + '" width="14" height="14" aria-hidden="true"/>') +
         '<text class="grptitle" x="' + (b.x + (groupIcon == null ? 14 : 32)) + '" y="' + (b.y + 16) + '">' + esc(meta.title || g) + '</text></g>';
  });

  var edgeIds = {};
  s += '<g>';
  (d.edges || []).forEach(function(e, i){
    var k = protos[e.kind] ? e.kind : 'int';
    s += '<path class="halo dv-protocol-stroke' + (e.delta === true ? ' dvd' : '') + (reviewEdgeBaseline(d,e) ? ' review-baseline' : '') + '" data-dv-edge="' + i + '"' + fragmentAttrs(e) +
         ' style="' + protocolColorStyle(protos, k) + '" stroke="' +
         kindColor(protos, k, skinBase(skin)) + '" d="' + edgePath(e, L, ADJ[i]) + '"/>';
  });
  (d.edges || []).forEach(function(e, i){
    var id = prefix + '-e' + i;
    var k = protos[e.kind] ? e.kind : 'int';
    edgeIds[edgeKey(e)] = {domId:id, e:e, kind:k, idx:i}; /* #1502: from->to, or from->to#id for a parallel connection */
    if (L.routing === 'lanes') s += '<path class="lane-bridge" data-dv-edge="'+i+'"'+fragmentAttrs(e)+' stroke="'+SK.bg+'" d="'+edgePath(e,L,ADJ[i])+'"/>';
    s += '<path id="' + id + '" class="edge dv-protocol-stroke ' + (e.ret ? 'retm' : 'main') + (e.delta === true ? ' dvd' : '') + (reviewEdgeBaseline(d,e) ? ' review-baseline' : '') + '"' +
         ' data-dv-edge="' + i + '"' +
         fragmentAttrs(e) + ' style="' + protocolColorStyle(protos, k) +
         '" stroke="' + kindColor(protos, k, skinBase(skin)) +
         '" stroke-dasharray="' + (e.ret ? DASH_RET : DASH_MAIN) + '" d="' + edgePath(e, L, ADJ[i]) +
         '" marker-end="url(#' + prefix + '-m-' + k + ')"/>';
  });
  s += '</g>';

  Object.keys(d.nodes).forEach(function(id){
    var n = d.nodes[id] || {}, p = L.pos[id];
    if (!p) return;
    var small = p.float === true,bodyH=p.h-nodeAvailabilitySpace(n);
    var icon = ICON_SET.indexOf(n.icon) >= 0 ? n.icon : 'gear';
    var tint = TINT_SET.indexOf(n.tint) >= 0 ? n.tint : 'cmd';
    var nodeStyle = NODE_STYLE_SET.indexOf(n.style) >= 0 ? n.style : null;
    var x = p.cx - p.w/2, y = p.cy - p.h/2;
    var nodeTitle = n.title || id,hiddenAttrs=n.hidden===true?' data-dv-hidden="true"':'';
    if(isTextBoxNode(n)){
      var ts=textBoxStyle(n),tx=ts.align==='center'?p.w/2:ts.align==='right'?p.w-8:8;
      s+='<g class="node node-text'+(reviewBaseline(n)?' review-baseline':'')+'" id="'+prefix+'-n-'+esc(id)+'" data-dv-node="'+esc(id)+'"'+hiddenAttrs+' data-dv-text-box="true" tabindex="0" role="group" aria-label="Text box: '+esc(textBoxDisplayText(n) || 'Empty text')+'" transform="translate('+x+' '+y+')">'+
        nodeReviewBadge(n,p.w)+'<rect class="text-box-hit" width="'+p.w+'" height="'+p.h+'" fill="transparent" pointer-events="all"/>'+
        '<text xml:space="preserve" font-family="'+esc(ts.fontFamily)+'" font-size="'+ts.fontSize+'" font-weight="'+(ts.bold?'700':'400')+'" font-style="'+(ts.italic?'italic':'normal')+'" text-decoration="'+(ts.underline?'underline':'none')+'" fill="'+(ts.color || 'var(--dtext)')+'" text-anchor="'+({left:'start',center:'middle',right:'end'}[ts.align])+'">'+
        textBoxLines(n).map(function(line,i){return '<tspan x="'+tx+'" y="'+(8+ts.fontSize+i*ts.fontSize*1.25)+'">'+esc(line)+'</tspan>';}).join('')+'</text></g>';
      return;
    }
    var nodeImage = !n.handoff && embeddedImageKind(n.image) ? n.image : null;
    var siblingPages = typeof n.title === 'string' &&
      Object.prototype.hasOwnProperty.call(backlinks || {}, n.title) ? backlinks[n.title] : [];
    var nodeLink = n.link || (typeof FlowCanon!=='undefined' && n.binding && FlowCanon.http(n.binding.catalogUrl));
    var hasNodeLink = nodeLink && typeof nodeLink === 'string';
    var hasReferences=nodeReferenceLinks(d,id,options).length>0;
    /* Card controls sit in a row above the icon so the title keeps the full
       width beside it; handoff cards keep them at the top-right corner. */
    var controlCount=(hasNodeLink?1:0)+(hasReferences?1:0)+(siblingPages.length?1:0),slot=0;
    /* Cards: an 18-wide hit area per control from the top edge down to the
       icon, which keeps one position on every card of a size. */
    /* Floats reserve the control row, then center the full-size icon in the
       remaining height. Subtitled floats have more room than title-only ones. */
    var hitH=small?12:14,iconY=small?hitH+(bodyH-hitH-26)/2:14,controlY=n.handoff?14:hitH/2;
    function controlX(cornerX){return n.handoff?cornerX:18+18*slot++;}
    var linkX=hasNodeLink?controlX(p.w-15):0;
    var referenceX=hasReferences?controlX(p.w-(hasNodeLink?38:15)):0;
    var backlinkX=siblingPages.length?controlX(p.w-15-(hasNodeLink?23:0)-(hasReferences?23:0)):0;
    var textX=Math.max(nodeImage?52:46,controlCount?9+18*controlCount+1:0);
    var imageY=controlCount?hitH+1:7;
    function controlHit(cx,cornerR){
      return n.handoff ? '<circle cx="' + cx + '" cy="14" r="' + cornerR + '" fill="transparent"/>' :
        '<rect class="nhit" x="' + (cx-9) + '" y="0" width="18" height="' + hitH + '" rx="4" fill="transparent"/>';
    }
    s += '<g class="node tint-' + tint + (nodeStyle ? ' node-styled ns-' + nodeStyle : '') + (n.handoff ? ' node-handoff' : '') + (nodeImage ? ' node-image-backed' : '') + (n.delta === true ? ' dvd' : '') + (reviewBaseline(n) ? ' review-baseline' : '') + '" id="' + prefix + '-n-' + esc(id) + '" data-dv-node="' + esc(id) + '" data-dv-body-height="' + bodyH + '"' + hiddenAttrs +
         (nodeStyle ? ' data-dv-style="' + nodeStyle + '"' : '') +
         (nodeImage ? ' data-dv-node-image="true" aria-label="' + esc(nodeTitle + '. ' + n.alt) + '"' : '') + ' transform="translate(' + x + ' ' + y + ')">' +
         (L.routing === 'lanes' || nodeImage ? '<title>'+esc(nodeImage ? nodeTitle + ' — ' + n.alt : nodeTitle)+'</title>' : '') +
         (n.handoff ? handoffNodeContent(n,p,id,prefix,options) :
         '<rect class="card" width="' + p.w + '" height="' + p.h + '" rx="12"/>' +
         (nodeImage ?
           '<image class="node-image" href="' + esc(nodeImage) + '" x="7" y="' + imageY + '" width="38" height="' + (bodyH-imageY-7) + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true"/>' +
           '<text class="t1" x="' + textX + '" y="' + (small?25:23) + '">' + esc(nodeTitle) + '</text>' +
           '<text class="t2" x="' + textX + '" y="' + (small?41:40) + '">' + esc(n.sub || 'Embedded image') + '</text>' :
           '<rect class="icbg" x="12" y="' + iconY + '" width="26" height="26" rx="8"/>' +
           '<use href="#i-' + icon + '" x="17" y="' + (iconY+5) + '" width="16" height="16"/>' +
           '<text class="t1" x="' + textX + '" y="' + (small?27:25) + '">' + esc(nodeTitle) + '</text>' +
           '<text class="t2" x="' + textX + '" y="' + (small?43:41) + '">' + esc(n.sub || '') + '</text>')) + nodeReviewBadge(n,p.w) +
         (hasNodeLink ?
           '<a class="nlink" href="' + esc(nodeLink) + '" target="_blank" rel="noopener" aria-label="Source for ' + esc(nodeTitle) + '">' +
           controlHit(linkX,9) +
           '<text x="' + linkX + '" y="' + (controlY+4) + '" text-anchor="middle">&#8599;</text></a>' : '') +
         (hasReferences ?
           '<g class="nlink nrefs-trigger" role="button" tabindex="0" aria-haspopup="dialog" aria-expanded="false" data-dv-node-id="' + esc(id) + '" aria-label="Links for ' + esc(nodeTitle) + '">' +
           '<title>Links · right-click this node or open here</title>' + controlHit(referenceX,10) +
           '<text x="' + referenceX + '" y="' + (controlY+4) + '" text-anchor="middle">&#8943;</text></g>' : '') +
         (siblingPages.length ?
           '<g class="nbackref" role="button" tabindex="0" aria-haspopup="dialog" aria-expanded="false" data-dv-node-id="' + esc(id) + '" aria-label="Other pages containing ' + esc(nodeTitle) + '">' +
           controlHit(backlinkX,9) +
           '<text x="' + backlinkX + '" y="' + (controlY+4) + '" text-anchor="middle">&#8599;</text></g>' : '') +
         (n.detail ? '<g class="detail-trigger" role="button" tabindex="0" data-dv-detail="' + esc(id) + '" aria-label="Explore ' + esc(nodeTitle) + '"><title>' + 'Explore ' + esc(nodeTitle) + '</title><rect x="' + (p.w-30) + '" y="' + (bodyH-25) + '" width="26" height="22" rx="6"/><text x="' + (p.w-17) + '" y="' + (bodyH-9) + '" text-anchor="middle">⊞</text></g>' : '') +
         '</g>';
  });
  s += '</svg>';
  // The board canvas also hosts Explore panels and controls. Replace only
  // this renderer's graph; clearing the host discards those live objects.
  el.insertAdjacentHTML('afterbegin', s);
  var svg = el.firstChild;
  if (el._boardSVG){
    el._boardSVG.remove();
  }
  el._boardSVG = svg;
  /* The editor and its read-only previews can share SVG IDs. Keep
     geometry and playback references inside this board. */
  var nodeEls = {};
  Object.keys(d.nodes).forEach(function(id){
    var node = svg.getElementById(prefix + '-n-' + id);
    if (node){
      nodeEls[id] = node;
      /* Cards with controls above the icon carry the marker at the other corner. */
      if (d.nodes[id].delta === true) appendDeltaMarker(node, d.nodes[id], d.nodes[id].title || id, !reviewStatus(d.nodes[id]) && !d.nodes[id].handoff && node.querySelector && node.querySelector('.nlink,.nbackref') ? L.pos[id].w - 4 : 4, -6);
    }
  });
  /* Fit this board's own cards: another board may reuse the same prefix. */
  var fitEls = {};
  Array.prototype.forEach.call(svg.children || [], function(child){
    var id = child.getAttribute && child.getAttribute('data-dv-node');
    if (id != null && Object.prototype.hasOwnProperty.call(nodeEls, id)) fitEls[id] = child;
  });
  svg._fitLaneTitles = function(){
    svg._titlesPending = false;
    var state = svg.ownerDocument ? laneTitleCache(svg.ownerDocument) : null;
    var cache = state && state.fontsIdentifiable ? state.entries : null;
    /* Read styles and visibility for all cards before any fitting writes.
       Hidden cards must not populate the cache with zero-width measurements. */
    var measurements = {};
    Object.keys(fitEls).forEach(function(id){
      var node = fitEls[id], text = node.querySelector('.t1'), sub = node.querySelector('.t2');
      if (!text) return;
      var visible = typeof text.getClientRects !== 'function' || !!text.getClientRects().length;
      measurements[id] = {visible:visible,cache:visible ? cache : null,
        typography:visible ? [laneTitleTypography(text,state),sub ? laneTitleTypography(sub,state) : null] : null};
    });
    Object.keys(fitEls).forEach(function(id){
      var n = d.nodes[id];
      if (n.handoff || isTextBoxNode(n)) return;
      if (!fitLaneNodeTitle(fitEls[id], n.title || id, L.pos[id].w, n.sub || (embeddedImageKind(n.image) ? 'Embedded image' : ''), measurements[id])) svg._titlesPending = true;
    });
  };
  el._titleWatch = watchLaneTitles(svg);
  refreshLaneTitles(svg);
  el._nodeBacklinks=wireNodeBacklinks(el, svg, d, prefix, backlinks);
  el._nodeLinks=wireNodeReferences(el,svg,d,prefix,options);

  /* measured pass: labels, coins, ambient loop dots, manual step dots */
  /* every edge-bearing step owns one coin on its first delivered edge; steps
     that share a first edge share that edge's coin row (see coinSlots) */
  var stepsByEdge = {};
  (d.steps || []).forEach(function(st, i){
    var keys = stepDeliveredKeys(st);
    if (keys.length && edgeIds[keys[0]]) (stepsByEdge[keys[0]] || (stepsByEdge[keys[0]] = [])).push(i + 1);
  });

  /* #1519: connections a step renames get a label element even without a label of their own,
     so the stepper can show the step's name on it (empty outside that step) */
  var stepNamed = Object.create(null);
  (d.steps || []).forEach(function(st){ Object.keys(stepEdgeLabels(st)).forEach(function(k){ stepNamed[k] = true; }); });

  var coinRects = [], deltaRects = [], labelEls = [], pendingLabelBadges = [], coinGroups = [];
  /* every card (row nodes and floats, padded) is off limits for coins */
  var coinCardRects = Object.keys(L.pos).map(function(id){
    var p = L.pos[id];
    return {x: p.cx - p.w / 2 - COIN_PAD, y: p.cy - p.h / 2 - COIN_PAD, w: p.w + 2 * COIN_PAD, h: p.h + 2 * COIN_PAD};
  });
  var coinAvoid = coinObstacleIndex(coinCardRects);
  function deltaBadge(parent, x, y, value, label, unrecorded){
    var badge = appendDeltaMarker(parent, value, label, x, y);
    if (!unrecorded) deltaRects.push({x:x - 12, y:y - 12, w:24, h:24});
    return badge;
  }
  (d.edges || []).forEach(function(e){
    var info = edgeIds[edgeKey(e)];
    var path = svg.getElementById(info.domId);
    info.pathEl = path;
    info.haloEl = svg.querySelector('path.halo[data-dv-edge=\"' + info.idx + '\"]');
    var len = pathLength(path);
    var mid = pathPointAt(path, len * 0.5);
    var edgeSteps = stepsByEdge[edgeKey(e)] || [];
    var stepN = edgeSteps.length ? edgeSteps[0] : 0;
    var coinLeft = mid.x, coinLeftY = mid.y;

    if (edgeSteps.length && !info.coinEls){ /* a duplicate from->to declaration shares the first one's coins */
      var group = {path: path, len: len, mid: mid, coins: [], bases: [], deltas: [], fixed: [], avoid: coinAvoid};
      info.coinEls = group.coins; info.coinBaseEls = group.bases;
      edgeSteps.forEach(function(n){
        /* each coin is drawn at the midpoint and moved to its slot by a
           transform, so a path/view filter can re-pack the visible coins */
        var base = document.createElementNS(SVGNS, 'circle');
        base.setAttribute('class', 'coin-base'); base.setAttribute('aria-hidden', 'true');
        base.setAttribute('cx', mid.x); base.setAttribute('cy', mid.y); base.setAttribute('r', COIN_R + 1);
        markFragmentElement(base, e);
        svg.appendChild(base);
        var g = document.createElementNS(SVGNS, 'g');
        var stepDelta = d.steps[n - 1].delta === true;
        g.setAttribute('class', 'coin' + (stepDelta ? ' dvd' : ''));
        applyStepCircleColor(g,d.steps[n-1]);
        g.setAttribute('id', prefix + '-coin-' + n);
        g.setAttribute('data-dv-step', String(d._sourceIndices ? d._sourceIndices[n - 1] : n - 1));
        g.setAttribute('data-dv-coin-edge', String(info.idx));
        g.setAttribute('data-dv-coin-key', edgeKey(e));
        markFragmentElement(g, e);
        var c = document.createElementNS(SVGNS, 'circle');
        c.setAttribute('cx', mid.x); c.setAttribute('cy', mid.y); c.setAttribute('r', COIN_R);
        var t = document.createElementNS(SVGNS, 'text');
        t.setAttribute('x', mid.x); t.setAttribute('y', mid.y + 3.5); t.setAttribute('text-anchor', 'middle');
        t.textContent = n;
        g.appendChild(c); g.appendChild(t); svg.appendChild(g);
        if (stepDelta) deltaBadge(g, mid.x + 13, mid.y - 13, d.steps[n - 1], d.steps[n - 1].title || d.steps[n - 1].id || 'step ' + n, true);
        var fixed = stepCoinOffset(d.steps[n - 1], edgeKey(e));
        if (fixed) g.classList.add('coin-placed');
        group.coins.push(g); group.bases.push(base); group.deltas.push(stepDelta); group.fixed.push(fixed);
      });
      info.coinEl = group.coins[0];
      coinGroups.push(group);
      layoutCoinGroup(group).forEach(function(pt){
        coinRects.push({x: pt.x - 11, y: pt.y - 11, w: 22, h: 22});
        /* coin badges travel with their coin: record them at the final slot */
        if (group.deltas[pt.ci]) deltaRects.push({x: pt.x + 1, y: pt.y - 25, w: 24, h: 24});
        if (pt.x < coinLeft){ coinLeft = pt.x; coinLeftY = pt.y; }
      });
    }
    var status=reviewStatus(e),edgeLabel=(status?DESIGN_STATUS[status].symbol+' '+DESIGN_STATUS[status].label+(e.label?' · ':''):'')+(e.label || '');
    if (edgeLabel || stepNamed[edgeKey(e)]){
      var lx = mid.x + (e.labelDx || 0), ly = mid.y - (stepN ? 16 : 9) + (e.labelDy || 0);
      var anchor = 'middle';
      var lt = document.createElementNS(SVGNS, 'text');
      lt.setAttribute('class', 'lbl' + (e.delta === true ? ' dvd' : '') + (reviewEdgeBaseline(d,e)?' review-baseline':'') + (status?' review-edge-status':'')); lt.setAttribute('x', lx); lt.setAttribute('y', ly);
      lt.setAttribute('text-anchor', anchor);
      lt.setAttribute('data-dv-edge', String(info.idx));
      lt.textContent = edgeLabel;
      markFragmentElement(lt, e);
      svg.appendChild(lt);
      labelEls.push({el: lt, fixed: !!(e.labelDx || e.labelDy), badge: e.delta === true, coined: edgeSteps.length > 1});
      info.labelEl = lt; /* stepper lights the label together with its edge */
      info.labelText = edgeLabel; /* #1519: what stepEdgeNames restores */
      info.labelStatus = status ? DESIGN_STATUS[status].symbol + ' ' + DESIGN_STATUS[status].label : '';
    }
    if (e.delta === true){
      if (edgeLabel){
        /* labeled edges wear the badge at the label's top-right; created
           after the collision pass so it sits on the label's FINAL position
           (author labelDx/labelDy nudges included — a committed label drag
           re-renders the board, which re-places the badge) */
        pendingLabelBadges.push({e: e, lbl: lt});
      } else {
        /* no label: left of the coin, near the midpoint */
        var badge = stepN ? deltaBadge(svg, coinLeft - 26, coinLeftY, e, e.from + ' → ' + e.to) :
          deltaBadge(svg, mid.x, mid.y - 14, e, e.from + ' → ' + e.to);
        markFragmentElement(badge, e);
      }
    }
  });

  /* B1: measured label collision pass — nudge labels off nodes, coins, paths,
     and each other. Author-nudged labels are fixed obstacles. */
  (function(){
    if (!labelEls.length) return;
    var obstacles = [];
    Object.keys(d.nodes).forEach(function(id){
      var p = L.pos[id];
      if (p) obstacles.push({x: p.cx - p.w/2 - 2, y: p.cy - p.h/2 - 2, w: p.w + 4, h: p.h + 4});
      if(p && reviewStatus(d.nodes[id]))obstacles.push({x:p.cx+p.w/2-82,y:p.cy-p.h/2-12,w:84,h:21});
      if (p && d.nodes[id] && d.nodes[id].delta === true)
        obstacles.push({x:p.cx - p.w/2 - 8, y:p.cy - p.h/2 - 18, w:24, h:24});
    });
    coinRects.forEach(function(r){ obstacles.push({x: r.x, y: r.y, w: r.w, h: r.h, hard: true}); });
    deltaRects.forEach(function(r){ obstacles.push(r); });
    (d.edges || []).forEach(function(e){
      var info = edgeIds[edgeKey(e)];
      var path = svg.getElementById(info.domId);
      var len = pathLength(path);
      for (var t = 18; t < len - 8; t += 36){
        var pt = pathPointAt(path, t);
        obstacles.push({x: pt.x - 3, y: pt.y - 3, w: 6, h: 6});
      }
    });
    var rects = labelEls.map(function(le){
      var b;
      try { b = le.el.getBBox(); } catch (ex) { b = null; }
      if (!b || !b.width) return {x: 0, y: 0, w: 0, h: 0, fixed: true};
      var r = {x: b.x, y: b.y, w: b.width, h: b.height, fixed: le.fixed};
      /* a delta-marked label carries a badge at its top-right — reserve
         that room so neighboring labels dodge the badge too */
      if (le.badge){ r.y -= 15; r.h += 15; r.w += 27; }
      return r;
    });
    var nudges = resolveLabelCollisions(rects, obstacles);
    labelEls.forEach(function(le, i){
      var n = nudges[i];
      if (!n.dx && !n.dy) return;
      le.el.setAttribute('x', parseFloat(le.el.getAttribute('x')) + n.dx);
      le.el.setAttribute('y', parseFloat(le.el.getAttribute('y')) + n.dy);
    });
  })();

  /* badges for labeled delta edges — after the collision pass, at each
     label's settled top-right corner */
  pendingLabelBadges.forEach(function(pb){
    var b;
    try { b = pb.lbl.getBBox(); } catch (ex){ b = null; }
    var badge = (b && b.width) ?
      deltaBadge(svg, b.x + b.width + 14, b.y - 3, pb.e, pb.e.label) :
      /* hidden-context fallback (a section inside an inactive tab measures
         as zero): sit just above-right of the label's anchor point */
      deltaBadge(svg, parseFloat(pb.lbl.getAttribute('x')) + 14,
                 parseFloat(pb.lbl.getAttribute('y')) - 18, pb.e, pb.e.label);
    markFragmentElement(badge, pb.e);
  });

  el._deltaDetails = wireDeltaDetails(el, prefix, svg);

  /* a compact coin grid on a short edge can reach past the layout's canvas;
     grow the viewBox (and its ground) so no coin, badge, or the label of a
     shared-coin edge is clipped */
  (function(){
    Object.keys(d.nodes).forEach(function(id){
      var p = L.pos[id];
      if(p && reviewStatus(d.nodes[id]))deltaRects.push({x:p.cx+p.w/2-80,y:p.cy-p.h/2-10,w:80,h:17});
      if (p && d.nodes[id].delta === true) deltaRects.push({x:p.cx - p.w/2 - 8, y:p.cy - p.h/2 - 18, w:24, h:24});
    });
    if (!coinRects.length && !deltaRects.length) return;
    var x1 = vb.x, y1 = vb.y, x2 = vb.x + vb.w, y2 = vb.y + vb.h, extra = [];
    labelEls.forEach(function(le){
      if (!le.coined) return;
      var bb;
      try { bb = le.el.getBBox(); } catch (ex){ bb = null; }
      if (bb && bb.width) extra.push({x: bb.x, y: bb.y, w: bb.width, h: bb.height});
    });
    coinRects.concat(deltaRects, extra).forEach(function(r){
      x1 = Math.min(x1, r.x - 4); y1 = Math.min(y1, r.y - 4);
      x2 = Math.max(x2, r.x + r.w + 4); y2 = Math.max(y2, r.y + r.h + 4);
    });
    if (x1 === vb.x && y1 === vb.y && x2 === vb.x + vb.w && y2 === vb.y + vb.h) return;
    vb = {x: x1, y: y1, w: x2 - x1, h: y2 - y1};
    svg.setAttribute('viewBox', vb.x + ' ' + vb.y + ' ' + vb.w + ' ' + vb.h);
    svg.querySelectorAll('rect.dv-board-ground, rect.dv-board-grid').forEach(function(r){
      r.setAttribute('x', vb.x); r.setAttribute('y', vb.y); r.setAttribute('width', vb.w); r.setAttribute('height', vb.h);
    });
  })();

  function extendFrame(ink){
    if(ink){
      vb=unionGraphFrame(vb,[ink],0);
      // First-visible/font/coin measurements can report the same frame after
      // an explicit path selection has started Follow. Do not publish a fake
      // geometry change that cancels that camera's in-flight animation.
      var frame=vb.x+' '+vb.y+' '+vb.w+' '+vb.h;
      if(svg.getAttribute('viewBox')!==frame)svg.setAttribute('viewBox',frame);
      svg.querySelectorAll('rect.dv-board-ground,rect.dv-board-grid').forEach(function(r){
        r.setAttribute('x',vb.x);r.setAttribute('y',vb.y);r.setAttribute('width',vb.w);r.setAttribute('height',vb.h);
      });
    }
  }
  function refreshFrame(){
    if(validGraphFrame(d.graphFrame))extendFrame(boardContentBounds(svg));
  }
  // The overlay calls this after creating physical break glyphs and before
  // placing its ticket cues. Reuse the same coin algorithm and filter state.
  svg._layoutStatusCoins=function(){
    var broken=Array.from(svg.querySelectorAll('.dv-live-comm-failure .comm-break')).some(function(el){return !!boardControlBox(el,svg);});
    var reserved=[];
    if(broken || svg.querySelector('.dv-metrics-card:not([data-metrics-style="outline"])'))svg.querySelectorAll('.dv-metrics-card-box,.comm-break,text.lbl,.dvdelta,.node-review-badge,.nlink,.nbackref,.detail-trigger,.handoff-link,[data-dv-handoff]').forEach(function(el){
      if(el.closest('.coin'))return;
      var box=boardControlBox(el,svg);if(box)reserved.push({x:box.x-4,y:box.y-4,w:box.w+8,h:box.h+8});
    });
    var avoid=reserved.length?coinObstacleIndex(coinCardRects.concat(reserved)):coinAvoid;avoid.strict=reserved.length>0;
    coinGroups.forEach(function(group){group.avoid=avoid;layoutCoinGroup(group);});
  };
  svg._refreshStatusFrame=function(){
    // Status repaint must not reframe ordinary authored/editor ink: its fitted
    // frame is already intentional. Grow only for the overlay's own controls
    // and coins displaced by a live break, and only if they extend past it.
    var boxes=[],liveBreak=Array.from(svg.querySelectorAll('.dv-live-comm-failure .comm-break')).some(function(el){return !!boardControlBox(el,svg);});
    svg.querySelectorAll('.dv-metrics-card,.dv-metrics-leader,.dv-jira-cue,.dv-trace-overlay,.dv-live-comm-failure .comm-break'+(liveBreak || svg.querySelector('.dv-metrics-card:not([data-metrics-style="outline"])')?',.coin':'')).forEach(function(el){
      var box=boardControlBox(el,svg);if(box)boxes.push(box);
    });
    if(boxes.length)extendFrame(unionGraphFrame(null,boxes,4));
    // Metrics can add cards and move coins without resizing the board itself.
    // Notify its screen camera only after the complete overlay geometry settles.
    // #1255: Workbench Preview metrics layout (svg._dvGrowFrame) asks a fixed-height board to grow to fit.
    if(svg.dispatchEvent && typeof CustomEvent!=='undefined')svg.dispatchEvent(new CustomEvent('dv:boardcontentchange',{bubbles:true,detail:{grow:!!svg._dvGrowFrame}}));
  };
  refreshFrame();
  /* Ink measured before webfonts settle, or skipped while an inactive tab
     hid the board, is stale. Re-measure once fonts are ready and each time the
     board is shown again, so a later refresh (a Step/Ambient switch) cannot
     grow the viewBox and move the Explore drawing. */
  var frameRetired=false,frameShown=false,frameObserver=typeof ResizeObserver!=='undefined'?new ResizeObserver(function(entries){
    var rect=entries[entries.length-1].contentRect,shown=rect.width>0 && rect.height>0;
    if(shown && !frameShown && !frameRetired)refreshFrame();
    frameShown=shown;
  }):null;
  if(frameObserver)frameObserver.observe(svg);
  var frameFonts=svg.ownerDocument && svg.ownerDocument.fonts;
  if(frameFonts && frameFonts.ready && typeof frameFonts.ready.then==='function')frameFonts.ready.then(function(){if(!frameRetired && svg.isConnected)refreshFrame();});
  el._frameWatch={destroy:function(){frameRetired=true;if(frameObserver)frameObserver.disconnect();}};

  function makeDot(info, cls){
    var col = kindColor(protos, info.kind, skinBase(skin));
    var dot = document.createElementNS(SVGNS, 'circle');
    dot.setAttribute('class', cls + ' dv-protocol-fill' + (info.e.delta === true ? ' dvd' : '') + (reviewEdgeBaseline(d,info.e)?' review-baseline':''));
    dot.setAttribute('r', SK.glow ? 4 : 3.4);
    dot.setAttribute('fill', col);
    dot.setAttribute('style', protocolColorStyle(protos, info.kind));
    markFragmentElement(dot, info.e);
    return dot;
  }
  var motion = packetMotion;

  /* ambient loop dots: every edge of every step, staggered */
  (d.steps || []).forEach(function(st, i){
    stepDeliveredKeys(st).forEach(function(k, j){
      var info = edgeIds[k];
      if (!info) return;
      var path = svg.getElementById(info.domId);
      var dur = Math.max(1.6, pathLength(path) / 260);
      var dot = makeDot(info, 'pkt loopdot');
      dot.appendChild(motion(info.domId, dur, (-(i * 0.7 + j * 0.35)).toFixed(2) + 's', false));
      svg.appendChild(dot);
    });
  });

  /* manual step dots: one per unique step edge, fired by the stepper */
  var manualDone = {};
  (d.steps || []).forEach(function(st){
    stepDeliveredKeys(st).forEach(function(k){
      var info = edgeIds[k];
      if (!info || manualDone[k]) return;
      manualDone[k] = true;
      var path = svg.getElementById(info.domId);
      var dur = clamp(pathLength(path) / 450, 0.8, 1.6);
      var dot = makeDot(info, 'pkt cpkt');
      dot.appendChild(motion(info.domId, dur, 'indefinite', true, prefix + '-am-' + info.idx));
      svg.appendChild(dot);
    });
  });

  return {kindsUsed: Object.keys(kindsUsed), anyRet: anyRet, edgeIds: edgeIds,
    nodeEls: nodeEls, svg: svg, deltaDetails: el._deltaDetails, refreshFrame:refreshFrame,
    /* re-pack each shared-edge coin row around the coins still visible */
    layoutCoins: function(){ coinGroups.forEach(layoutCoinGroup);refreshFrame(); }};
}

function legendHTML(kinds, anyRet, skin, protos){
  var h = '';
  kinds.forEach(function(k){
    var col = kindColor(protos, k, skinBase(skin));
    var style = protocolColorStyle(protos, k);
    h += '<span class="li"><svg viewBox="0 0 40 10" aria-hidden="true">' +
         '<line class="dv-protocol-stroke" style="' + style + '" x1="1" y1="5" x2="31" y2="5" stroke="' + col + '" stroke-width="2.2" stroke-dasharray="' + DASH_MAIN + '" stroke-linecap="round"/>' +
         '<path class="dv-protocol-fill" style="' + style + '" d="M31 1.5 39 5 31 8.5z" fill="' + col + '"/></svg>' + esc((protos[k] || {}).label || k) + '</span>';
  });
  if (anyRet){
    var nc = SKINS[skinBase(skin)].retNeutral;
    var neutralStyle = '--dv-aurora:' + SKINS.aurora.retNeutral + ';--dv-daylight:' + SKINS.daylight.retNeutral;
    h += '<span class="li"><svg viewBox="0 0 40 10" aria-hidden="true">' +
         '<line class="dv-protocol-stroke" style="' + neutralStyle + '" x1="1" y1="5" x2="31" y2="5" stroke="' + nc + '" stroke-width="1.9" stroke-dasharray="' + DASH_RET + '" stroke-linecap="round"/>' +
         '<path class="dv-protocol-fill" style="' + neutralStyle + '" d="M31 1.5 39 5 31 8.5z" fill="' + nc + '"/></svg>response / ack (fine dash, protocol color)</span>';
  }
  return h;
}

/* ---------------- pure widget models (node-testable, no DOM) ---------------- */
function pointInPoly(x, y, points){
  var inside = false;
  for (var i = 0, j = points.length - 1; i < points.length; j = i++){
    var xi = points[i][0], yi = points[i][1], xj = points[j][0], yj = points[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

/* Page-level document provenance. Kept as a pure string builder so the URL
   safety and separator rules stay independently testable without a DOM. */
function generatedFromHTML(source){
  if (!source || typeof source !== 'object' || Array.isArray(source) ||
      typeof source.url !== 'string') return '';
  var label = typeof source.label === 'string' ? source.label : 'source document';
  var shown = esc(label);
  if (/^https?:\/\//i.test(source.url)){
    shown = '<a href="' + esc(source.url) + '" target="_blank" rel="noopener">' + shown + '</a>';
  }
  var parts = [shown];
  if (typeof source.version === 'string') parts.push(esc(source.version));
  if (typeof source.at === 'string') parts.push(esc(source.at));
  return '<p class="generated-from">Generated from ' + parts.join(' · ') + '</p>';
}

/* bullets, with optional nesting. Each item is a string, or an object
   {text, sub:[...items], revealAt?, hideAt?} whose sub-list renders as an indented child <ul>.
   Recursive so the source doc's nested bullet structure carries over. Pure
   string builder (no DOM) so node tests cover it. */
function bulletsHTML(items, markTop, ancestry){
  /* Authoring addresses follow the complete bullet subtree. */
  ancestry=ancestry || [];
  if (!Array.isArray(items) || !items.length) return '';
  var h = '<ul class="sec-bullets">';
  items.forEach(function(b, i){
    var path=ancestry.concat([i]);
    var mark = markTop ? (!ancestry.length?' data-dv-bullet="'+i+'"':'')+' data-dv-bullet-path="'+path.join('.')+'"' : '';
    if (b && typeof b === 'object' && !Array.isArray(b)){
      h += '<li' + mark + fragmentAttrs(b) + '>' + proseMarkup(b.text != null ? String(b.text) : '');
      if (Array.isArray(b.sub) && b.sub.length) h += bulletsHTML(b.sub,markTop,path);
      h += '</li>';
    } else {
      h += '<li' + mark + '>' + proseMarkup(String(b)) + '</li>';
    }
  });
  return h + '</ul>';
}

/* message-contract card: an "on the wire" field table for a section.
   Pure string builder (no DOM) so node tests cover it. Malformed input
   renders as little as possible; the validator carries the warnings. */
/* Copy-link controls are icon-only: a tiny chain-link glyph, swapped for a
   check or a cross as transient click feedback. Strokes follow currentColor
   so each skin's chip color applies unchanged. */
var COPY_ICON = '<svg class="copyglyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6.6 9.4l2.8-2.8"/><path d="M8.3 4.6l1.4-1.4a2.55 2.55 0 0 1 3.6 3.6l-1.4 1.4"/><path d="M7.7 11.4l-1.4 1.4a2.55 2.55 0 0 1-3.6-3.6l1.4-1.4"/></svg>';
var COPY_OK_ICON = '<svg class="copyglyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.6l3.1 3.1 6.5-7.4"/></svg>';
var COPY_FAIL_ICON = '<svg class="copyglyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
/* embed-link chip: a small frame glyph — copies the #embed= URL that
   shows just this section's diagram (for iframes / direct links) */
var EMBED_ICON = '<svg class="copyglyph" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="10" rx="1.6"/><path d="M5.4 8h5.2M8.6 6l2 2-2 2"/></svg>';



/* ---------------- software state panels ---------------- */
/* ---------------- inspector panel widgets ----------------
   Each widget renders ABSOLUTE state (from foldPanelStates) — no deltas, so
   any step jump is consistent. renderPanelBody rebuilds the widget's DOM.
   `states`/`stepIdx` (optional) are the panel's FULL folded per-step state
   array and the current index — the thermo sparkline plots the whole series
   and reveals it up to the current step. */
/* Runtime evidence is transient per-step state. Labels remain readable when
   animation is reduced or the service board is hidden behind a Home view. */
function renderRuntimeConditions(board, host, conditions){
  conditions = Array.isArray(conditions) ? conditions : [];
  Object.keys(board.nodeEls || {}).forEach(function(id){
    var node=board.nodeEls[id];
    if(node.querySelectorAll)node.querySelectorAll('.runtime-node-badge').forEach(function(e){e.remove();});
  });
  if(host){host.textContent='';host.hidden=!conditions.length;}
  var symbols={'service-error':'!','delivery-failed':'×','slow':'◷','database-slow':'◷','queue-buildup':'▤','backpressure':'⇤','retry':'↻','unknown':'?','ambiguous':'?'};
  var grouped=Object.create(null);
  conditions.forEach(function(c){
    if(host){var chip=document.createElement('span');chip.className='runtime-chip runtime-'+c.kind;chip.textContent=(symbols[c.kind] || '!')+' '+c.label;host.appendChild(chip);}
    if(c.nodeId && Object.prototype.hasOwnProperty.call(board.nodeEls,c.nodeId)){if(!grouped[c.nodeId])grouped[c.nodeId]=[];grouped[c.nodeId].push(c);}
  });
  Object.keys(grouped).forEach(function(id){
    var node=board.nodeEls[id],items=grouped[id],c=items[0],card=node.querySelector('.card');
    var badge=document.createElementNS(SVGNS,'g');badge.setAttribute('class','runtime-node-badge runtime-'+c.kind);
    badge.setAttribute('transform','translate('+(Number(card.getAttribute('width') || card.getAttribute('data-node-width'))-12)+' '+(Number(card.getAttribute('height') || card.getAttribute('data-node-height'))-10)+')');
    var title=document.createElementNS(SVGNS,'title');title.textContent=items.map(function(v){return v.label;}).join('; ');badge.appendChild(title);
    var circle=document.createElementNS(SVGNS,'circle');circle.setAttribute('r','11');badge.appendChild(circle);
    var text=document.createElementNS(SVGNS,'text');text.setAttribute('text-anchor','middle');text.setAttribute('y','4');text.textContent=symbols[c.kind] || '!';badge.appendChild(text);node.appendChild(badge);
  });
  if(board.refreshFrame)board.refreshFrame();
}

/* Explicit marker paint wins over skin/path palettes; all navigation semantics
   and shared-step opacity remain with the player. */
function applyStepCircleColor(element,step){
  var color=stepCircleColor(step);
  if(!color)return;
  element.classList.add('step-colored');
  element.style.setProperty('--step-color',color);
  element.style.setProperty('--step-ink',stepCircleInk(color));
}

/* ---------------- stepper (click-through) ---------------- */
function attachStepper(secBox, boardDiv, termbar, d, prefix, board, lanes, panelCtl, onChange, options){
  var autoplay = d.autoplay === true && (!options || options.autoplay !== false);
  var destroyed = false;
  var hidden = false, resumeOnShow = false;
  var source = d, paths = diagramPathList(source), selectedPath = paths[0];
  var visiblePathIds=null,visibleStepIds=null,editingPathId=null,editingStep=null;
  function filteredPaths(includeEditing){
    var shown=!visiblePathIds?paths:paths.filter(function(path){return visiblePathIds.indexOf(path.id)>=0;});
    if(includeEditing && editingPathId && !shown.some(function(path){return path.id===editingPathId;})){
      var editing=paths.find(function(path){return path.id===editingPathId;});if(editing)shown=shown.concat([editing]);
    }
    return shown.length?shown:paths;
  }
  function sharing(){return pathStepSharing(filteredPaths(true));}
  function viewPath(path){
    return Object.assign({},path,{indices:path.indices.filter(function(index){return index===editingStep || !visibleStepIds || visibleStepIds.indexOf(source.steps[index].id)>=0;})});
  }
  function stops(path){
    path=path || selectedPath;
    return path.indices.map(function(index,i){return index===editingStep || !visibleStepIds || visibleStepIds.indexOf(source.steps[index].id)>=0?i:-1;}).filter(function(i){return i>=0;});
  }
  var explicitPaths = Array.isArray(source.paths) && source.paths.length > 0;
  d = diagramForPath(source, selectedPath.id);
  var toneStates = foldNodeTones(d);
  function playbackSteps(diagram){ return (diagram.steps || []).map(function(st){
    return {keys: stepDeliveredKeys(st).filter(function(k){ return board.edgeIds[k]; }),
            failures: stepFailures(st),
            nodes: stepNodes(st),
            delta: !!(st && st.delta === true),
            id: (st && typeof st.id === 'string') ? st.id : null,
            lane: (st && typeof st.lane === 'string') ? st.lane : null,
            packets: (st && Array.isArray(st.packets)) ? st.packets : null,
            edgeLabels: stepEdgeLabels(st),
            text: (st && st.text) || '',
            link: (st && typeof st.link === 'string') ? st.link : null,
            verdict:st && st.verdict,ref:st && st.ref,codeRefs:st && st.codeRefs,conditions:st && st.conditions};
  }); }
  var steps = playbackSteps(d);
  var N = steps.length;
  var cur = 0, paintedStep = null, timer = null, mode = 'ambient',activeOverview=null;
  var pending = [], wireContracts = null, beforeAdvance = [];
  var svg = board.svg;
  function clearWireContracts(){if(wireContracts)wireContracts.destroy();wireContracts=null;}
  function paintWireContracts(){
    clearWireContracts();
    if(!hidden){
      var step=mode==='step'?d.steps[cur]:null;
      var entries=mode==='step' && !step?[]:edgeJsonContracts(d,step);
      if(step && options && options.section)entries=entries.concat(stepWireContracts(options.section,step,selectedPath.id));
      wireContracts=wireStepContracts(secBox,board,entries,prefix,cur,stopAuto);
    }
  }

  var btnAmb = termbar.btnAmb, btnStep = termbar.btnStep;
  var bar = termbar.bar, chipsBox = termbar.chips, stepN = termbar.stepN,
      stepText = termbar.stepText, btnPlay = termbar.btnPlay;
  var pathLabelWidth=230;
  var captionLine = stepN.parentNode, captionGhost = null, captionTimer = null;

  /* Sticky path labels sit above the horizontal scrollport. Native focus
     scrolling only knows about the scrollport, so keep a focused or selected
     circle clear of the visible label rail as well. */
  function revealPathStep(button){
    if(destroyed || !button || !chipsBox.clientWidth || !button.getBoundingClientRect)return;
    var frame=chipsBox.getBoundingClientRect(),rect=button.getBoundingClientRect(),labelRight=frame.left;
    var rail=chipsBox.querySelector('.path-timeline-labels');
    if(rail)labelRight=Math.max(labelRight,rail.getBoundingClientRect().right);
    Array.from(chipsBox.querySelectorAll('.path-chip')).forEach(function(label){labelRight=Math.max(labelRight,label.getBoundingClientRect().right);});
    var left=Math.min(frame.right-34,labelRight+8),right=frame.right-6;
    var scale=frame.width/chipsBox.clientWidth || 1;
    if(rect.left<left)chipsBox.scrollLeft-=(left-rect.left)/scale;
    else if(rect.right>right)chipsBox.scrollLeft+=(rect.right-right)/scale;
  }
  function revealFocusedPathStep(event){
    var button=event.target;
    if(button && button.classList && button.classList.contains('schip'))revealPathStep(button);
  }
  if(chipsBox.addEventListener)chipsBox.addEventListener('focusin',revealFocusedPathStep);

  var chipButtons = [], pathButtons = [], pathTimeline = null, chipDeltas = null;
  function paintStepCoins(){
    if (board.deltaDetails) board.deltaDetails.close();
    if (stepCoins) stepCoins.hide(); // numbers may change under an open card
    var visible=stops();
    svg.querySelectorAll('.coin[data-dv-step]').forEach(function(coin){
      var index=selectedPath.indices.indexOf(Number(coin.getAttribute('data-dv-step'))),position=visible.indexOf(index);
      coin.classList.toggle('view-step-hidden',position<0);
      var text=coin.querySelector('text');if(text && position>=0)text.textContent=String(position+1);
      if(coinsNavigate && position>=0){
        var st=steps[index];
        coin.setAttribute('tabindex','0');coin.setAttribute('role','button');
        coin.setAttribute('aria-label','Go to step '+(position+1)+(st && st.text?': '+String(st.text).replace(/`+|\*\*/g,''):''));
      }else{coin.removeAttribute('tabindex');coin.removeAttribute('role');coin.removeAttribute('aria-label');}
    });
    if (board && board.layoutCoins) board.layoutCoins();
  }
  /* A reader's coin goes to its step exactly like the matching step button;
     the editor preview leaves clicks to its own step selection (#836). */
  var coinsNavigate=!(options && options.authoring);
  function coinIndex(coin){return selectedPath.indices.indexOf(Number(coin.getAttribute('data-dv-step')));}
  function describeCoin(coin){
    var index=coinIndex(coin),position=stops().indexOf(index),st=steps[index];
    if(position<0 || !st)return null;
    var edge=null,edgeIdx=Number(coin.getAttribute('data-dv-coin-edge'));
    Object.keys(board.edgeIds).some(function(k){var info=board.edgeIds[k];if(info.idx===edgeIdx){edge=info.e;return true;}return false;});
    function title(id){var node=(d.nodes || {})[id];return node && node.title || id;}
    return {number:position+1,lane:st.lane,route:edge?title(edge.from)+' → '+title(edge.to):'',text:st.text,
      hint:coinsNavigate?'Click to go to this step':''};
  }
  function goToCoin(coin){
    var index=coinIndex(coin);
    if(destroyed || stops().indexOf(index)<0)return;
    stopAuto();clearEditingPreview();setStep(index);
  }
  var stepCoins=wireStepCoins(boardDiv,prefix,describeCoin,coinsNavigate?goToCoin:null);
  function sharedPeers(shared,path){
    return shared.occurrences.filter(function(o){return o.path.id!==path.id;}).map(function(o){
      var at=viewPath(o.path).indices.indexOf(shared.sourceIndex);
      return o.path.label+(at>=0?' (step '+(at+1)+')':' (hidden in this view)');
    }).join(', ');
  }
  function paintChips(){
    if (chipDeltas){ chipDeltas.destroy(); chipDeltas = null; }
    paintChipContent();
    decorateDeltaChips(chipsBox, source);
    chipDeltas = wireDeltaDetails(chipsBox, prefix + '-chips');
    if(mode==='ambient')clearPathControls();
  }
  function paintChipContent(){
    paintStepCoins();
    chipsBox.style.setProperty('--path-label-width',pathLabelWidth+'px');
    if(pathTimeline){pathTimeline.destroy();pathTimeline=null;}
    while (chipsBox.firstChild) chipsBox.removeChild(chipsBox.firstChild);
    chipButtons = []; pathButtons = [];
    var shownPathList=filteredPaths(true),sharingByStep=sharing();
    if(bar.classList)bar.classList.toggle('has-paths',shownPathList.length>1);
    function appendStep(parent,path,idx,rowNumber,sharedWith,sharing){
      var step = source.steps[path.indices[idx]], b = document.createElement('button');
      var fullPath=paths.find(function(p){return p.id===path.id;}),fullIndex=fullPath.indices.indexOf(path.indices[idx]);
      var downstream=sharing && sharing.downstream;
      b.type = 'button'; b.className = 'schip' + (step && step.delta === true ? ' dvd' : '') + (sharedWith ? ' shared-step-shadow' : '') + (downstream ? ' shared-downstream-step' : '');
      applyStepCircleColor(b,step);
      b.textContent = idx + 1;
      b.setAttribute('data-step-source',path.indices[idx]);
      b.setAttribute('aria-label','Go to step ' + (idx + 1) + (shownPathList.length > 1 ? ' on ' + path.label : '') +
        (downstream ? ', shared step; also in '+sharedPeers(sharing,path) : sharedWith ? ', shared with ' + sharedWith.label : ''));
      if (sharedWith){
        b.title = 'Shared with ' + sharedWith.label;
        b.style.setProperty('--path-color',sharedWith.color);
      }
      if(downstream){
        b.title='Shared step — also in '+sharedPeers(sharing,path);
        var link=document.createElement('span');link.className='shared-step-link';link.setAttribute('aria-hidden','true');
        link.innerHTML=COPY_ICON;b.appendChild(link);
      }
      if (shownPathList.length > 1){
        b.setAttribute('data-step-path',path.id);
        b.style.gridColumn = idx + 2; b.style.gridRow = rowNumber + 1;
      }
      b.addEventListener('click',function(){
        stopAuto();clearEditingPreview();
        if (path.id !== selectedPath.id){
          selectPath(path.id,fullIndex);
          secBox.dispatchEvent(new CustomEvent('dv:pathchange',{bubbles:true}));
        } else setStep(fullIndex);
      });
      parent.appendChild(b);
      chipButtons.push({button:b, path:path, index:fullIndex});
    }
    if (shownPathList.length < 2){
      var only=viewPath(selectedPath);only.indices.forEach(function(unused,idx){appendStep(chipsBox,only,idx,0);});
      return;
    }
    var shownPaths=shownPathList.map(viewPath),timelineGraph=pathTimelineGraph(shownPathList,shownPaths);
    if(timelineGraph.hasShared){
      pathTimeline=createPathTimeline(chipsBox,source,shownPathList,shownPaths,timelineGraph,function(pathId,index,restart){
        if(destroyed)return;
        clearEditingPreview();
        var changedPath=pathId!==selectedPath.id;
        stopAuto();
        if(restart){selectPath(pathId,0);paintPathOverview();}
        else if(pathId!==selectedPath.id)selectPath(pathId,index);
        else setStep(index);
        if(restart || changedPath)secBox.dispatchEvent(new CustomEvent('dv:pathchange',{bubbles:true}));
      },pathLabelWidth);
      pathTimeline.sync(selectedPath.id,cur);
      return;
    }
    var matrix = document.createElement('div'); matrix.className = 'path-matrix';
    matrix.setAttribute('role','group'); matrix.setAttribute('aria-label','Execution paths');
    matrix.style.setProperty('--path-step-count',Math.max(1,Math.max.apply(null,shownPaths.map(function(p){return p.indices.length;}))));
    pathStepRows(shownPaths).forEach(function(row,rowNumber){
      var path = row.path, line = document.createElement('div'); line.className = 'path-row';
      line.setAttribute('role','group');
      line.setAttribute('aria-label',path.label + ', steps 1 through ' + (row.end + 1) +
        (row.start > row.end ? ', all steps shared' : row.start ? ', shared steps before fork at ' + (row.start + 1) : ''));
      line.setAttribute('data-path-row',path.id); line.style.setProperty('--path-color',path.color);
      var choice = document.createElement('button'); choice.type = 'button'; choice.className = 'path-chip';
      var label=document.createElement('span');label.className='path-chip-label';label.textContent=path.label;choice.appendChild(label); choice.setAttribute('data-dv-path',path.id);
      choice.title=path.label;
      choice.disabled=!path.indices.length;
      if(choice.disabled)choice.title=path.label+' — No steps from this path are shown in this view.';
      choice.style.gridColumn = 1; choice.style.gridRow = rowNumber + 1;
      choice.addEventListener('click',function(ev){
        ev.stopPropagation();clearEditingPreview();chipsBox.scrollLeft=0;selectPath(path.id,0);paintPathOverview();
        secBox.dispatchEvent(new CustomEvent('dv:pathchange',{bubbles:true}));
      });
      line.appendChild(choice); pathButtons.push({button:choice,path:path,row:line});
      for (var i = 0; i <= row.end; i++){
        var sharing=sharingByStep.get(path.indices[i]);
        var sharedWith=sharing && sharing.owner.id!==path.id ? sharing.owner : null;
        appendStep(line,path,i,rowNumber,sharedWith,sharing);
      }
      matrix.appendChild(line);
    });
    chipsBox.appendChild(matrix);
    if(shownPaths.some(function(p){return p.indices.some(function(i){return sharingByStep.get(i).downstream;});})){
      var key=document.createElement('div');key.className='path-sharing-key';
      key.innerHTML=COPY_ICON;
      var label=document.createElement('span');label.textContent='Linked circles share downstream processing';key.appendChild(label);chipsBox.appendChild(key);
    }
  }
  function syncPathControls(){
    if(pathTimeline){pathTimeline.sync(selectedPath.id,cur);revealPathStep(chipsBox.querySelector && chipsBox.querySelector('.schip[aria-current="true"]'));return;}
    pathButtons.forEach(function(choice){
      var active = choice.path.id === selectedPath.id;
      choice.button.setAttribute('aria-pressed',String(active));
      choice.row.setAttribute('data-selected',String(active));
    });
    var active = chipButtons.find(function(chip){return chip.path.id === selectedPath.id && chip.index === cur;});
    chipButtons.forEach(function(chip){chip.button.setAttribute('aria-current',String(chip === active));});
    if(active)revealPathStep(active.button);
  }
  function clearPathControls(){
    if(pathTimeline){pathTimeline.clearSelection();return;}
    pathButtons.forEach(function(choice){choice.button.setAttribute('aria-pressed','false');choice.row.setAttribute('data-selected','false');});
    chipButtons.forEach(function(chip){chip.button.setAttribute('aria-current','false');});
  }
  paintChips();

  var tracePackets=[],tracePending=[];
  function clearTraceTiming(){
    tracePending.forEach(clearTimeout);tracePending=[];
    tracePackets.forEach(function(dot){dot.remove();});tracePackets=[];
  }
  function playTraceTiming(packets){
    if(destroyed || mode!=='step' || hidden)return false;
    stopAuto();clearLit();
    if(RM || typeof window.matchMedia==='function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)return false;
    packets.forEach(function(packet){
      var info=board.edgeIds[packet.edge],original=info && svg.getElementById(prefix+'-am-'+info.idx);
      if(!original || steps[cur].keys.indexOf(packet.edge)<0 || !Number.isFinite(packet.startMs) || packet.startMs<0 || !Number.isFinite(packet.ms) || packet.ms<0)return;
      var dot=original.parentNode.cloneNode(false);dot.classList.add('dv-trace-packet');dot.style.visibility='hidden';
      var motion=packetMotion(info.domId,packet.ms/1000,'indefinite',true);
      // Preserve sub-millisecond evidence and true zero; packetMotion's normal
      // authored presentation rounds seconds to two decimals.
      motion.setAttribute('dur',String(packet.ms)+'ms');
      dot.appendChild(motion);svg.appendChild(dot);tracePackets.push(dot);
      fireDot(packet.edge,packet.startMs,motion,packet.ms);
    });
    return !!tracePackets.length;
  }
  function clearLit(){
    clearTraceTiming();
    clearCommunicationFailures(board);
    pending.forEach(function(t){ clearTimeout(t); });
    pending = [];
    var lit = svg.querySelectorAll('.lit'), j;
    for (j = 0; j < lit.length; j++) lit[j].classList.remove('lit');
    var dots = svg.querySelectorAll('.cpkt');
    for (j = 0; j < dots.length; j++) dots[j].style.visibility = 'hidden';
  }
  function lightEdgeKeys(keys){
    keys.forEach(function(key){
      var info = board.edgeIds[key];
      if (!info) return;
      var pe = svg.getElementById(info.domId);
      if (pe) pe.classList.add('lit');
      if (info.labelEl) info.labelEl.classList.add('lit');
    });
  }
  /* #1519: the active step's own names for connections it lights (null: none). Every other
     label shows its connection's text again; placement (labelDx/labelDy) is the element's. */
  function stepEdgeNames(names){
    Object.keys(board.edgeIds || {}).forEach(function(key){
      var info = board.edgeIds[key], el = info && info.labelEl;
      if (!el || typeof info.labelText !== 'string') return;
      var name = names && names[key], text = name ? (info.labelStatus ? info.labelStatus + ' · ' : '') + name : info.labelText;
      if (el.textContent !== text) el.textContent = text;
      if (name) el.setAttribute('data-dv-step-label', 'true'); else el.removeAttribute('data-dv-step-label');
    });
  }
  /* A path chip is an overview gesture: broaden delivered edge and endpoint
     focus while the selected step continues to own captions, tones, failures
     and panels. Explicit node-only step focus stays step-scoped. */
  function paintPathOverview(){
    var keys = [], seen = Object.create(null);
    steps.forEach(function(step){
      step.keys.forEach(function(key){
        if (!seen[key]){ seen[key] = true; keys.push(key); }
      });
    });
    Object.keys(board.nodeEls || {}).forEach(function(id){
      var node = board.nodeEls[id];
      if (node && node.classList) node.classList.remove('lit');
    });
    lightEdgeKeys(keys);
    applyStepNodeFocus(board.nodeEls, {keys:keys}, board.edgeIds);
    activeOverview={keys:keys,failures:steps[cur] && steps[cur].failures};
    if(options && options.activeChanged)options.activeChanged();
  }
  function fireDot(key, delayMs, traceMotion, durationMs){
    var info = board.edgeIds[key];
    if (!info || RM) return;
    var am = traceMotion || svg.getElementById(prefix + '-am-' + info.idx);
    if (!am) return;
    var go = function(){
      if (destroyed) return;
      am.parentNode.style.visibility = 'visible';
      if(traceMotion && durationMs===0){
        var path=svg.getElementById(info.domId),point=path.getPointAtLength(path.getTotalLength());
        am.parentNode.setAttribute('transform','translate('+point.x+' '+point.y+')');
      }else try { am.beginElement(); } catch (ex) {}
    };
    if (delayMs > 0) (traceMotion?tracePending:pending).push(setTimeout(go, delayMs));
    else go();
  }
  function clearCaptionTween(){
    if (captionTimer){ clearTimeout(captionTimer); captionTimer = null; }
    if (captionGhost && captionGhost.parentNode) captionGhost.parentNode.removeChild(captionGhost);
    captionGhost = null;
    if (captionLine && captionLine.classList) captionLine.classList.remove('dv-caption-new');
  }
  function updateCaption(s, tween){
    clearCaptionTween();
    if (tween && captionLine && captionLine.cloneNode){
      captionGhost = captionLine.cloneNode(true);
      captionGhost.classList.add('dv-caption-old');
      captionGhost.setAttribute('aria-hidden', 'true');
      captionGhost.removeAttribute('data-comment-target'); captionGhost.setAttribute('data-uncommentable', '');
      // The live line is a direct child of this positioned bar. Offset metrics
      // stay in the bar's local CSS coordinate space through zoom/transforms;
      // viewport rectangles do not. Clear its grid placement so these offsets
      // remain relative to the whole bar instead of the caption grid area.
      captionGhost.style.gridArea = 'auto';
      captionGhost.style.left = captionLine.offsetLeft + 'px';
      captionGhost.style.top = captionLine.offsetTop + 'px';
      captionGhost.style.width = captionLine.offsetWidth + 'px';
      captionGhost.style.height = captionLine.offsetHeight + 'px';
      bar.appendChild(captionGhost);
    }
    var visible=stops();stepN.textContent = 'STEP ' + (visible.indexOf(cur) + 1) + '/' + visible.length;
    termbar.lanePill.hidden = !s.lane;
    // Clear the label too: hidden text still reaches the caption's comment anchor.
    if (!s.lane) termbar.lanePill.textContent = '';
    if (s.lane){
      var lm = lanes[s.lane] || {label: s.lane, color: LANE_FALLBACK};
      termbar.lanePill.textContent = lm.label;
      termbar.lanePill.style.color = lm.color;
      termbar.lanePill.style.borderColor = lm.color;
    }
    stepText.innerHTML = proseMarkup(s.text);
    if(termbar.reviewVerdict)termbar.reviewVerdict.innerHTML=reviewBadgeHTML(s,true)+(typeof s.ref==='string'?'<span class="review-ref">'+esc(s.ref)+'</span>':'');
    renderPathReview(termbar.reviewComparison,source,selectedPath.id,cur);
    if(termbar.sharedStatus){
      var sharing=pathStepSharing(filteredPaths(true)).get(selectedPath.indices[cur]);
      termbar.sharedStatus.hidden=!(sharing && sharing.downstream);
      termbar.sharedStatus.textContent=sharing && sharing.downstream?'Shared step · also in '+sharedPeers(sharing,selectedPath):'';
    }
    if(termbar.evidenceLinks && typeof FlowCanon!=='undefined'){
      var stepLinks=FlowCanon.links(s);termbar.evidenceLinks.innerHTML='';
      appendCanonLinks(termbar.evidenceLinks,stepLinks);termbar.evidenceLinks.hidden=!stepLinks.length;
    }
    if (termbar.failureStatus){
      var failures = communicationFailureText(source,s.failures);
      termbar.failureStatus.textContent = failures; termbar.failureStatus.hidden = !failures;
    }
    if (termbar.stepIdEl){
      termbar.stepIdEl.textContent = s.id || '';
      termbar.stepIdEl.hidden = !s.id || source.showStepIds===false;
    }
    if (s.link){ termbar.srcA.href = s.link; termbar.srcA.hidden = false; }
    else { termbar.srcA.hidden = true; }
    if (captionGhost){
      captionLine.classList.add('dv-caption-new');
      captionTimer = setTimeout(clearCaptionTween, 420);
    }
  }
  function setStep(i, claimAddressBar, narrativePath){
    if (destroyed || !N) return;
    if(mode!=='step')claimStepMode();
    var visible=stops();if(!visible.length)return;
    var first=visible[0],last=visible[visible.length-1];
    var target=i;
    if(!visibleStepIds && !explicitPaths)target=((i%N)+N)%N;
    else if(i>last)target=explicitPaths || narrativePath===false?last:first;
    else if(i<first)target=explicitPaths || narrativePath===false?first:last;
    else if(visible.indexOf(i)<0)target=i<cur?visible.filter(function(n){return n<i;}).pop():visible.find(function(n){return n>i;});
    var tween = shouldTweenStep(paintedStep, target, RM, narrativePath);
    var tonePulses = tonePulseNodes(toneStates, paintedStep, target, RM, narrativePath);
    if (tween) boardDiv.classList.add('dv-step-tween');
    else boardDiv.classList.remove('dv-step-tween');
    cur = target;
    clearLit();
    applyNodeTones(board.nodeEls, nodeTonesAt(toneStates, cur, true), tonePulses);
    setFragmentStep(secBox, cur, true);
    var s = steps[cur];
    renderRuntimeConditions(board,termbar.runtimeStatus,s.conditions);
    lightEdgeKeys(s.keys);
    stepEdgeNames(s.edgeLabels);
    paintWireContracts();
    applyStepNodeFocus(board.nodeEls, s, board.edgeIds);
    showCommunicationFailures(board,s.failures,!RM);
    /* ordered packet chain: explicit packets list, else edges in step order */
    if (s.packets){
      s.packets.forEach(function(pk){
        if (!Object.prototype.hasOwnProperty.call(s.failures,pk.edge)) fireDot(pk.edge, Math.max(0, (pk.delay || 0) * 1000));
      });
    } else {
      s.keys.forEach(function(key, j){ fireDot(key, j * 450); });
    }
    var coin = svg.getElementById(prefix + '-coin-' + (cur + 1));
    if (coin) coin.classList.add('lit');
    syncPathControls();
    updateCaption(s, tween);
    if (panelCtl) panelCtl.setStep(cur, tween);
    if (explicitPaths){
      termbar.btnPrev.disabled = cur === first; termbar.btnNext.disabled = cur === last;
      if (cur === last) stopAuto();
    }
    syncPlayback();
    paintedStep = cur;activeOverview=null;
    if(options && options.activeChanged)options.activeChanged();
    if (onChange) onChange(claimAddressBar !== false);
    if(secBox.dispatchEvent)secBox.dispatchEvent(new CustomEvent('dv:stepchange',{bubbles:true}));
  }
  function allowAutoAdvance(){
    return beforeAdvance.slice().every(function(fn){return fn(selectedPath.indices[cur])!==false;});
  }
  function startAuto(){
    clearEditingPreview();
    if(filteredPaths().indexOf(selectedPath)<0 || !stops().length)selectPath(filteredPaths().find(function(p){return stops(p).length;}).id);
    var visible=stops(),last=visible[visible.length-1];
    if (destroyed || timer || visible.length < 2 || mode !== 'step' || hidden || document.hidden) return;
    if (explicitPaths && cur === last) setStep(visible[0], false, false);
    if(!allowAutoAdvance()){stopAuto();return;}
    /* the modulo wrap back to step 0 is a jump, not a narrative move */
    var id = window.setInterval(function(){
      if (timer === id){
        setStep(cur < last ? cur + 1 : explicitPaths ? last : visible[0], false, cur < last ? undefined : false);
        if(!allowAutoAdvance())stopAuto();
      }
    }, 3000);
    timer = id;
    syncPlayback();
  }
  function stopAuto(){
    if (timer){ window.clearInterval(timer); timer = null; }
    resumeOnShow = false;
    syncPlayback();
  }
  function syncPlayback(){
    var visible=stops(),count=visible.length;
    var ended = explicitPaths && count > 1 && cur === visible[count-1];
    var state = mode === 'ambient' ? 'ambient' : timer ? 'playing' : ended ? 'finished' : 'paused';
    var action = timer ? 'Pause' : mode === 'ambient' ? 'Play' : ended ? 'Replay' : 'Play';
    btnPlay.innerHTML = '<span aria-hidden="true">' + (timer ? '&#10074;&#10074;' : '&#9654;') + '</span> ' + action;
    btnPlay.setAttribute('aria-label', action);
    btnPlay.disabled = count < 2;
    btnPlay.title = count < 2 ? 'This view shows only one step on this path.' : timer ? 'Pause automatic step advancement' :
      ended ? 'Play this path again from step 1' : 'Advance one step every 3 seconds';
    bar.setAttribute('data-playback', state);
    var label = mode === 'ambient' ? 'Ambient · choose a step or use playback' : timer ? 'Playing · 3s / step' : count < 2 ? 'Single step' : RM ? 'Paused · reduced motion' : ended ? 'Finished' : 'Paused';
    if(editingPathId!==null && editingStep!==null)label+=' · Previewing a hidden path and step';
    else if(editingPathId!==null)label+=' · Previewing a hidden path';
    else if(editingStep!==null)label+=' · Previewing a hidden step';
    if (termbar.playbackStatus && termbar.playbackStatus.textContent !== label) termbar.playbackStatus.textContent = label;
  }
  function visibilityChanged(){
    if (document.hidden && !destroyed){ stopAuto(); if (mode === 'step') settleCurrentStep(); }
  }
  function selectPath(id, at){
    if (destroyed) return false;
    var next = paths.find(function(p){ return p.id === id; });
    if (!next || filteredPaths(true).indexOf(next)<0 || !stops(next).length) return false;
    if (next === selectedPath){
      if (mode !== 'step') enterStep(false);
      stopAuto(); setStep(at == null || at===0 ? stops(next)[0] : at,true,false);
      return true;
    }
    stopAuto(); clearLit(); clearCaptionTween(); clearWireContracts();
    selectedPath = next; d = diagramForPath(source,id);
    steps = playbackSteps(d); N = steps.length; toneStates = foldNodeTones(d); paintedStep = null;
    if (options && options.renderPath){ board = options.renderPath(d); svg = board.svg; }
    paintStepCoins();
    if (panelCtl && panelCtl.setDiagram) panelCtl.setDiagram(d);
    claimStepMode();
    setStep(at == null || at===0 ? stops(next)[0] : at, true, false);
    if (secBox.dispatchEvent) secBox.dispatchEvent(new CustomEvent('dv:pathrender',{bubbles:true}));
    return true;
  }
  function settleCurrentStep(){
    clearTraceTiming();
    settleCommunicationFailures(board);
    pending.forEach(function(t){ clearTimeout(t); });
    pending = [];
    var dots = svg.querySelectorAll('.cpkt');
    for (var i = 0; i < dots.length; i++) dots[i].style.visibility = 'hidden';
    boardDiv.classList.remove('dv-step-tween');
    clearCaptionTween();
    applyNodeTones(board.nodeEls, nodeTonesAt(toneStates, cur, true), []);
    if (panelCtl) panelCtl.setStep(mode === 'ambient' ? 0 : cur, false, mode === 'ambient');
  }
  function syncToggle(){
    btnAmb.setAttribute('aria-pressed', mode === 'ambient' ? 'true' : 'false');
    btnStep.setAttribute('aria-pressed', mode === 'step' ? 'true' : 'false');
    bar.setAttribute('data-mode',mode);
  }
  function claimStepMode(){
    mode = 'step';
    boardDiv.classList.add('stepmode');
    bar.hidden = false;
    captionLine.hidden = false;
    syncToggle();
  }
  function enterStep(auto){
    if (destroyed) return;
    clearEditingPreview();
    stopAuto();
    claimStepMode();
    paintedStep = null;
    setStep(stops()[0], undefined, false);
    /* reduced motion blocks only the automatic start; Play still plays */
    if (auto && autoplay && !RM) startAuto();
    syncToggle();
  }
  function enterAmbient(){
    if (destroyed) return;
    if(termbar.reviewComparison)termbar.reviewComparison.hidden=true;
    mode = 'ambient';
    clearWireContracts();
    stopAuto();
    clearLit();
    stepEdgeNames(null);
    clearCaptionTween();
    paintedStep = null;
    boardDiv.classList.remove('dv-step-tween');
    boardDiv.classList.remove('stepmode');
    applyNodeTones(board.nodeEls, nodeTonesAt(toneStates, 0, false), []);
    renderRuntimeConditions(board,termbar.runtimeStatus,[]);
    bar.hidden = false;
    captionLine.hidden = true;
    clearPathControls();
    setFragmentStep(secBox, 0, false);
    paintWireContracts();
    syncToggle();
    if (panelCtl) panelCtl.setStep(0, false, true);
    if(options && options.activeChanged)options.activeChanged();
    if (onChange) onChange();
    if(secBox.dispatchEvent)secBox.dispatchEvent(new CustomEvent('dv:stepchange',{bubbles:true}));
  }

  btnAmb.addEventListener('click', enterAmbient);
  btnStep.addEventListener('click', function(){ enterStep(true); });
  btnPlay.addEventListener('click', function(){
    if (timer) stopAuto(); else { if(mode!=='step')enterStep(false); startAuto(); }
    if (onChange) onChange(true);
  });
  function clearEditingPreview(){
    if(editingStep===null && editingPathId===null)return;
    var hiddenPath=editingPathId!==null;editingStep=null;editingPathId=null;
    if(hiddenPath && filteredPaths().indexOf(selectedPath)<0){
      var replacement=filteredPaths().find(function(path){return stops(path).length;});
      if(replacement)selectPath(replacement.id,stops(replacement)[0]);
    }
    paintChips();
  }
  function advanceTo(n){stopAuto();clearEditingPreview();if(filteredPaths().indexOf(selectedPath)<0 || !stops().length)selectPath(filteredPaths().find(function(p){return stops(p).length;}).id);else setStep(n);}
  termbar.btnPrev.addEventListener('click', function(){advanceTo(cur-1);});
  termbar.btnNext.addEventListener('click', function(){advanceTo(cur+1);});
  secBox.addEventListener('click',function(event){
    var button=event.target.closest && event.target.closest('button[data-dv-trace-step]');
    if (!button || !secBox.contains(button)) return;
    var traceCard=button.closest('.pt-trace');
    var index=Number(button.getAttribute('data-dv-trace-step'));
    if (!Number.isInteger(index) || index<0 || index>=N) return;
    event.stopPropagation(); stopAuto();
    if (mode!=='step') enterStep(false);
    setStep(index,false);
    var replacement=(traceCard||secBox).querySelector('button[data-dv-trace-step="'+index+'"]');
    if (replacement) replacement.focus({preventScroll:true});
  });
  secBox.addEventListener('change',function(event){
    if (!event.target.matches || !event.target.matches('select[data-dv-trace-service]')) return;
    var traceCard=event.target.closest('.pt-trace');
    var index=Number(event.target.value);
    if (!Number.isInteger(index) || index<0 || index>=N) return;
    event.stopPropagation(); stopAuto();
    if (mode!=='step') enterStep(false);
    setStep(index,false);
    var replacement=(traceCard||secBox).querySelector('select[data-dv-trace-service]');
    if (replacement) replacement.focus({preventScroll:true});
  });

  if (document.addEventListener) document.addEventListener('visibilitychange', visibilityChanged);
  captionLine.hidden=true;clearPathControls();syncToggle(); syncPlayback();
  return {
    playTraceTiming:playTraceTiming,
    clearTraceTiming:clearTraceTiming,
    sectionEl: secBox,
    scrollTargetEl: boardDiv,
    enterStep: enterStep,
    enterAmbient: enterAmbient,
    mode: function(){ return mode; },
    path: function(){ return selectedPath.id; },
    paths: function(){ return filteredPaths(); },
    selectPath: selectPath,
    setPlaybackPosition:function(value){termbar.bar.setAttribute('data-playback-position',sectionPlaybackPosition(value));},
    setPathLabelWidth:function(value){
      var next=sectionPathLabelWidth(value);if(next===pathLabelWidth)return;
      pathLabelWidth=next;paintChips();if(mode==='step')syncPathControls();
    },
    setViewFilter:function(pathIds,stepIds){
      clearTraceTiming();
      var filter=sectionViewFilter(source,pathIds,stepIds),nextPaths=filter.paths,nextSteps=filter.steps;
      if(JSON.stringify(nextPaths)===JSON.stringify(visiblePathIds) && JSON.stringify(nextSteps)===JSON.stringify(visibleStepIds) && editingStep===null && editingPathId===null)return;
      var playing=!!timer,wasMode=mode;stopAuto();visiblePathIds=nextPaths;visibleStepIds=nextSteps;editingStep=null;editingPathId=null;
      var available=filteredPaths(),visible=available.indexOf(selectedPath)>=0?stops():[];
      if(!visible.length){selectPath(available.find(function(p){return stops(p).length;}).id);visible=stops();}
      paintChips();
      if(mode==='step'){
        if(visible.indexOf(cur)<0)setStep(visible.find(function(n){return n>=cur;}) ?? visible[visible.length-1],false,false);
        else{syncPathControls();updateCaption(steps[cur],false);termbar.btnPrev.disabled=explicitPaths && cur===visible[0];termbar.btnNext.disabled=explicitPaths && cur===visible[visible.length-1];}
      }
      syncPlayback();if(playing && (!explicitPaths || cur!==stops().slice(-1)[0]))startAuto();
      if(wasMode==='ambient' && mode!=='ambient')enterAmbient();
      if(options && options.viewSteps)options.viewSteps(visibleStepIds,visiblePathIds);
    },
    setVisibleSteps:function(ids){
      this.setViewFilter(visiblePathIds,ids);
    },
    setVisiblePaths:function(ids){
      this.setViewFilter(ids,visibleStepIds);
    },
    sourceIndex: function(n){ return selectedPath.indices[n == null ? cur : n]; },
    jumpSource: function(index, pathId){
      var path = paths.find(function(p){ return p.id === (pathId || selectedPath.id) && p.indices.indexOf(index) >= 0; }) ||
        paths.find(function(p){ return p.indices.indexOf(index) >= 0; });
      if (!path) return false;
      if(mode!=='step')enterStep(false);
      editingPathId=filteredPaths().indexOf(path)<0?path.id:null;
      var preview=visibleStepIds && visibleStepIds.indexOf(source.steps[index].id)<0?index:null;
      if(preview!==editingStep || editingPathId!==null){editingStep=preview;paintChips();}
      if (path.id !== selectedPath.id) selectPath(path.id, path.indices.indexOf(index));
      /* a step pick is a narrative move — it tweens like the arrows */
      else { stopAuto(); setStep(path.indices.indexOf(index),true); }
      return true;
    },
    activeFocus:function(){return mode==='step'?{board:board,step:activeOverview || steps[cur]}:null;},
    current: function(){ return {n: cur, id: steps[cur] ? steps[cur].id : null}; },
    ids: function(){ return steps.map(function(s){ return s.id; }); },
    stepIndexOf: function(sref){ return stepIndexOf(steps.map(function(s){ return s.id; }), sref); },
    jump: function(n){ stopAuto(); setStep(n, undefined, false); },
    advance: advanceTo,
    toggleAuto: function(){ if (timer) stopAuto(); else startAuto(); },
    playing: function(){ return !!timer; },
    autoplays: function(){ return autoplay && !RM; },
    /* Pausing must not replace panel contents: an editor may have focus there. */
    pause: stopAuto,
    onBeforeAdvance:function(fn){beforeAdvance.push(fn);return function(){var index=beforeAdvance.indexOf(fn);if(index>=0)beforeAdvance.splice(index,1);};},
    destroy: function(){
      destroyed = true; beforeAdvance=[];stopAuto(); clearLit(); clearCaptionTween(); clearWireContracts();
      if(pathTimeline)pathTimeline.destroy();
      if(chipDeltas)chipDeltas.destroy();
      stepCoins.destroy();
      if(chipsBox.removeEventListener)chipsBox.removeEventListener('focusin',revealFocusedPathStep);
      if (document.removeEventListener) document.removeEventListener('visibilitychange', visibilityChanged);
    },
    onHide: function(){ if (!destroyed && !hidden){
      if (board.deltaDetails) board.deltaDetails.close();
      if (chipDeltas) chipDeltas.close();
      var wasPlaying = !!timer; hidden = true; stopAuto(); clearWireContracts();
      resumeOnShow = wasPlaying && (!options || options.autoplay !== false); settleCurrentStep();
    } },
    onShow: function(){ if (!destroyed){
      hidden = false; settleCurrentStep(); paintWireContracts();
      var resume = resumeOnShow; resumeOnShow = false;
      if (resume) startAuto();
    } }
  };
}

/* ---------------- section + page renderers ---------------- */
function createBoardGrid(sectionEl, hasPanels){
  var grid=document.createElement('div');grid.className='boardgrid'+(hasPanels?' haspanels':'');sectionEl.appendChild(grid);
  if(!hasPanels)return {grid:grid,diagramHost:grid,controlsHost:sectionEl,diagramCol:null};
  var diagramCol=document.createElement('div');diagramCol.className='diagramcol';grid.appendChild(diagramCol);
  return {grid:grid,diagramHost:diagramCol,controlsHost:diagramCol,diagramCol:diagramCol};
}

/* Saved section composition moves the existing live widgets, never their state.
   Named arrangements select a composition; default geometry belongs to Data flow. */
function sectionLayoutWithoutFlow(items,controlsRows){
  var diagram=items.find(function(it){return sectionLayoutKey(it)==='diagram';});
  var kept=items.filter(function(it){return it!==diagram || controlsRows>0;}).map(function(it){
    var copy=Object.assign({},it);if(it===diagram)copy.h=Math.min(it.h,Math.max(3,controlsRows));return copy;
  });
  if(!diagram)return kept;
  /* Remove only rows vacated by the diagram. Side-by-side panels retain their
     sizes/columns, and intentional spacing elsewhere stays authored. */
  var empty=[];
  for(var row=diagram.y;row<diagram.y+diagram.h;row++){
    if(!kept.some(function(it){return row>=it.y && row<it.y+it.h;}))empty.push(row);
  }
  kept.forEach(function(it){it.y-=empty.filter(function(row){return row<it.y;}).length;});
  return kept;
}
/* #864 A panel type whose sectionSizing declares height:'content' grows its
   Standard tile to the whole rows that hold its card, never below the authored
   h. This is a runtime copy of the shown tiles: grown tiles push the tiles below
   them through the ordinary packing rule, and saved geometry never changes. */
function sectionLayoutContentSized(type){
  var sizing=panelCapability(type,'sectionSizing',null);
  return !!(sizing && sizing.height==='content');
}
function sectionLayoutWithContentRows(items,rows){
  if(!items.some(function(it){return rows[sectionLayoutKey(it)]>it.h;}))return items;
  /* Every item here is a shown tile (docked controls are already excluded). */
  return sectionLayoutPack(items.map(function(it){
    var copy=Object.assign({},it);delete copy.hidden;delete copy.attachTo;
    copy.h=Math.max(it.h,rows[sectionLayoutKey(it)] || 0);return copy;
  }).sort(function(a,b){return a.y-b.y || a.x-b.x;}));
}
/* Rows of 32px plus an 8px gap, in the card's unzoomed CSS pixels. The card may
   be stretched to its tile; its children keep their content height. */
function sectionContentRows(card){
  var rect=card.getBoundingClientRect(),style=getComputedStyle(card),bottom=0;
  var zoom=card.currentCSSZoom || (card.offsetHeight?rect.height/card.offsetHeight:1);
  Array.prototype.forEach.call(card.children,function(child){
    if(!child.getClientRects().length)return;
    bottom=Math.max(bottom,(child.getBoundingClientRect().bottom-rect.top)/zoom+(parseFloat(getComputedStyle(child).marginBottom) || 0));
  });
  var height=bottom+(parseFloat(style.paddingBottom) || 0)+(parseFloat(style.borderBottomWidth) || 0);
  /* Half a pixel of rounding is not a row. */
  return Math.ceil((height+8-.5)/40);
}
function setExploreIndicator(control,visible,description){
  var badge=control && control.querySelector(':scope > .explore-indicator-badge');
  if(!visible){
    if(badge)badge.remove();
    control.classList.remove('has-explore-indicator');control.removeAttribute('data-explore-view');
    control.removeAttribute('aria-description');control.removeAttribute('title');return;
  }
  if(!badge){badge=document.createElement('span');badge.className='explore-indicator-badge';badge.setAttribute('aria-hidden','true');badge.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" focusable="false"><rect x="1.5" y="2" width="13" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 11v3m-3 0h6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';control.appendChild(badge);}
  control.classList.add('has-explore-indicator');control.setAttribute('data-explore-view','true');
  control.setAttribute('aria-description',description);control.title=description;
}
/* Explore keeps the document's real tab and chapter controls in reach. Move
   them instead of cloning them so selection, keyboard behavior, routes and
   authored labels keep one owner. Anchors put every control back when the
   reader returns to the page or a workbench preview is replaced. */
function syncNavigationPopover(details){
  var body=details.querySelector(':scope > .section-view-options-body,:scope > .explore-panel-body,:scope > .explore-edge-legend,:scope > #workspace-appearance-body,:scope > .workspace-help-body,:scope > .workspace-canvas-tools-body');
  if(!body || !body.isConnected || !body.showPopover)return;
  body.setAttribute('popover','manual');
  if(!details.open){if(body.matches(':popover-open'))body.hidePopover();return;}
  if(!body.matches(':popover-open'))body.showPopover();
  var summary=details.querySelector('summary'),r=summary.getBoundingClientRect(),root=details.getRootNode(),host=root.host && root.host.getBoundingClientRect();
  var left=host?Math.max(0,host.left):0,right=host?Math.min(window.innerWidth,host.right):window.innerWidth,bottom=host?Math.min(window.innerHeight,host.bottom):window.innerHeight;
  var margin=12,gap=6,width=Math.min(body.offsetWidth || 330,right-left-margin*2);
  var below=Math.max(0,bottom-r.bottom-gap-margin),above=Math.max(0,r.top-(host?host.top:0)-gap-margin);
  var natural=Math.max(80,Math.min(body.scrollHeight || 330,Math.max(below,above))),openAbove=below<Math.min(natural,180) && above>below;
  var available=openAbove?above:below,height=Math.min(natural,Math.max(80,available));
  body.style.position='fixed';body.style.margin='0';body.style.inset='auto';body.style.width=width+'px';body.style.left=Math.max(left+margin,Math.min(right-width-margin,r.right-width))+'px';body.style.maxHeight=Math.max(80,available)+'px';body.style.top=(openAbove?Math.max((host?host.top:0)+margin,r.top-gap-height):r.bottom+gap)+'px';
  if(body.classList.contains('workspace-canvas-tools-body')){body.style.maxHeight=Math.max(80,r.top-24)+'px';body.style.top=Math.max(12,r.top-body.scrollHeight-6)+'px';}
}
function createExploreNavigation(ctl,options){
  options=options || {};
  var doc=ctl.view.ownerDocument,nav=doc.createElement('nav'),tabs=doc.createElement('div'),diagrams=doc.createElement('div'),chapters=doc.createElement('div'),actions=doc.createElement('div');
  nav.className='explore-navigation';nav.setAttribute('aria-label','Document navigation');
  var spacer=doc.createElement('div');spacer.className='document-navigation-space';spacer.setAttribute('aria-hidden','true');
  tabs.className='explore-navigation-group explore-navigation-tabs';
  diagrams.className='explore-navigation-group explore-navigation-diagrams';
  chapters.className='explore-navigation-group explore-navigation-chapters';
  actions.className='explore-navigation-actions';
  var tourButton=doc.createElement('button');tourButton.type='button';tourButton.className='mbtn explore-tour-button';tourButton.textContent='TOUR';tourButton.setAttribute('aria-label','Start the guided tour');actions.appendChild(tourButton);
  function title(text){var label=doc.createElement('span');label.className='explore-navigation-label';label.textContent=text;return label;}
  tabs.appendChild(title('Tabs'));diagrams.appendChild(title('Sections'));chapters.appendChild(title('Views'));
  function picker(label,host){var select=doc.createElement('select');select.className='navigation-picker';select.setAttribute('aria-label',label);host.appendChild(select);return select;}
  var tabPicker=picker('Choose Tab',tabs),viewPicker=picker('Choose View',chapters),tabChoices=[],viewButtons=[];
  tabPicker.addEventListener('change',function(){var button=tabChoices[Number(tabPicker.value)];if(button)button.click();});
  viewPicker.addEventListener('change',function(){var button=viewButtons[Number(viewPicker.value)];if(button)button.click();});
  var sectionStrip=doc.createElement('div'),sectionChoices=doc.createElement('div');
  sectionStrip.className='explore-section-strip';sectionChoices.className='explore-section-choices';sectionStrip.appendChild(sectionChoices);
  function sectionArrow(label,direction){var button=doc.createElement('button');button.type='button';button.className='mbtn explore-section-arrow';button.setAttribute('aria-label',label);button.textContent=direction<0?'‹':'›';button.addEventListener('click',function(){sectionStrip.scrollBy({left:direction*Math.max(120,sectionStrip.clientWidth*.75),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});});return button;}
  var previousSections=sectionArrow('Scroll sections left',-1),nextSections=sectionArrow('Scroll sections right',1);
  diagrams.appendChild(previousSections);diagrams.appendChild(sectionStrip);diagrams.appendChild(nextSections);
  function updateSectionArrows(){
    var label=diagrams.querySelector('.explore-navigation-label'),available=diagrams.clientWidth-label.offsetWidth-6;
    var overflowing=!diagrams.hidden && sectionChoices.offsetWidth>available+1;
    diagrams.classList.toggle('sections-overflowing',overflowing);
    previousSections.disabled=sectionStrip.scrollLeft<=1;nextSections.disabled=sectionStrip.scrollLeft>=sectionStrip.scrollWidth-sectionStrip.clientWidth-1;
  }
  sectionStrip.addEventListener('scroll',updateSectionArrows);
  function revealSection(button){if(!button || !sectionStrip.contains(button))return;var item=button.getBoundingClientRect(),bounds=sectionStrip.getBoundingClientRect();if(item.left<bounds.left)sectionStrip.scrollLeft+=item.left-bounds.left;else if(item.right>bounds.right)sectionStrip.scrollLeft+=item.right-bounds.right;updateSectionArrows();}
  sectionStrip.addEventListener('focusin',function(ev){revealSection(ev.target.closest('.explore-diagram-button'));});
  function fillPicker(select,buttons,selected){select.replaceChildren();buttons.forEach(function(button,index){var option=doc.createElement('option');option.value=String(index);option.textContent=button.textContent.trim();option.selected=button===selected;select.appendChild(option);});select.title=selected?selected.textContent.trim():'';}
  var laneLayoutKey='',lanesCompact=false,hasSectionChoices=false;
  function refreshNavigationLanes(){
    if(options.contents)return;
    var width=nav.clientWidth,narrow=width<=640;
    // Measure the widest presentation state, including its Tab badge and panel
    // count. A separate normal-layout probe also includes Tab copy buttons that
    // are positioned outside the flow in compact mode.
    var key=JSON.stringify([width,tabPicker.value,tabChoices.map(function(button){return button.textContent;}),viewButtons.map(function(button){return button.textContent;}),hasSectionChoices]);
    if(key!==laneLayoutKey){
      laneLayoutKey=key;
      var owner=ctl.views && ctl.views.owner(current),panelCount=0;
      if(owner)owner.records.forEach(function(record){var diagram=record.section.diagram;panelCount=Math.max(panelCount,(diagram && Array.isArray(diagram.panels)?diagram.panels.length:0)+(record.runtime.prose?1:0));});
      var probe=nav.cloneNode(true);probe.classList.remove('navigation-compact','navigation-narrow');probe.setAttribute('aria-hidden','true');probe.inert=true;
      probe.style.cssText+=';position:absolute;visibility:hidden;pointer-events:none;width:max-content;max-width:none;';
      var selected=probe.querySelector('.tabbar [aria-selected="true"]');if(selected)setExploreIndicator(selected,true,'');
      probe.querySelectorAll('.diagram-view-choice button').forEach(function(button){button.style.fontWeight='600';});
      var summary=probe.querySelector('.explore-panel-menu>summary');if(summary)summary.textContent='Panels · '+panelCount;
      ctl.view.appendChild(probe);
      var tabWidth=probe.querySelector('.explore-navigation-tabs').getBoundingClientRect().width,viewWidth=probe.querySelector('.explore-navigation-chapters').getBoundingClientRect().width,actionWidth=probe.querySelector('.explore-navigation-actions').getBoundingClientRect().width;
      var sectionWidth=hasSectionChoices?96+probe.querySelector('.explore-navigation-diagrams>.explore-navigation-label').getBoundingClientRect().width+2*parseFloat(getComputedStyle(previousSections).width)+18:0;
      probe.remove();
      var required=tabWidth+viewWidth+actionWidth+36+sectionWidth;
      lanesCompact=required>width-24;
    }
    var compact=lanesCompact,changed=nav.classList.contains('navigation-compact')!==compact,focused=activeElement();
    nav.classList.toggle('navigation-compact',compact);nav.classList.toggle('navigation-narrow',narrow);nav.classList.toggle('navigation-has-sections',hasSectionChoices);
    if(changed){var nextFocus=tabs.contains(focused)?(compact?tabPicker:tabChoices[Number(tabPicker.value)]):chapters.contains(focused)?(compact?viewPicker:viewButtons[Number(viewPicker.value)]):null;if(nextFocus)nextFocus.focus({preventScroll:true});}
    updateSectionArrows();
  }
  nav.appendChild(tabs);nav.appendChild(chapters);nav.appendChild(diagrams);nav.appendChild(actions);
  var contents=options.contents?createReaderContents(ctl,nav,actions,options):null;
  nav.addEventListener('keydown',function(ev){if(ev.key==='Escape'){var popover=ev.target.closest('details[open]');if(popover){ev.preventDefault();ev.stopPropagation();popover.open=false;popover.querySelector('summary').focus();}else if(current && current.viewport && current.viewport.navigationKeydown)current.viewport.navigationKeydown(ev);return;}if(ev.target.closest('input,textarea,select,summary,button') && !((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase()==='z'))ev.stopPropagation();});
  nav.addEventListener('toggle',function(ev){if(ev.target.tagName!=='DETAILS')return;if(ev.target.open)nav.querySelectorAll('details[open]').forEach(function(other){if(other!==ev.target && !other.contains(ev.target) && !ev.target.contains(other))other.open=false;});syncNavigationPopover(ev.target);},true);
  function refreshNavigationGeometry(){if(!nav.isConnected)return;refreshNavigationLanes();var bounds=nav.getBoundingClientRect();ctl.view.style.setProperty('--flowview-navigation-height',Math.ceil(bounds.height)+'px');ctl.view.style.setProperty('--flowview-navigation-bottom',Math.ceil(bounds.bottom+8)+'px');nav.querySelectorAll('details[open]').forEach(syncNavigationPopover);if(contents)contents.geometry();}
  var navigationSize=new ResizeObserver(function(){refreshNavigationGeometry();revealSection(sectionChoices.querySelector('[aria-pressed="true"]'));});
  var navigationFonts=doc.fonts;function navigationFontsLoaded(){laneLayoutKey='';refreshNavigationGeometry();if(nav.isConnected)revealSection(sectionChoices.querySelector('[aria-pressed="true"]'));}
  if(navigationFonts && navigationFonts.addEventListener)navigationFonts.addEventListener('loadingdone',navigationFontsLoaded);
  if(navigationFonts && navigationFonts.ready)navigationFonts.ready.then(navigationFontsLoaded);
  var moved=[],current=null,revealFrame=0;
  function rememberNavigationCamera(){if(current && current.boardSize && current.boardSize.snapshot)current.boardSize.snapshot();if(current && current.viewport){current.viewport.snapshotCanvasState();current.viewport.snapshotReaderState();}}
  nav.addEventListener('click',rememberNavigationCamera,true);nav.addEventListener('keydown',rememberNavigationCamera,true);
  function activeElement(){var focused=doc.activeElement;while(focused && focused.shadowRoot && focused.shadowRoot.activeElement)focused=focused.shadowRoot.activeElement;return focused;}
  function containsFocus(node,focused){return !!(node && focused && (node===focused || node.contains && node.contains(focused)));}
  function move(node,host,persistent){
    if(!node)return false;
    var anchor=null;if(node.parentNode){anchor=doc.createComment('explore navigation position');node.parentNode.insertBefore(anchor,node);}
    moved.push({node:node,anchor:anchor,persistent:!!persistent});host.appendChild(node);return true;
  }
  function restore(refocus,keepDocument){
    var focused=activeElement(),owned=nav.contains(focused) || moved.some(function(entry){return containsFocus(entry.node,focused);});
    nav.querySelectorAll('details[open]').forEach(function(details){details.open=false;syncNavigationPopover(details);});
    // Dynamic controls may already have been retired or reparented by their owner.
    // Restore only nodes that this navigation still owns.
    moved.slice().reverse().filter(function(entry){return !keepDocument || !entry.persistent;}).forEach(function(entry){if(nav.contains(entry.node)){if(entry.anchor && entry.anchor.parentNode)entry.anchor.parentNode.insertBefore(entry.node,entry.anchor);else entry.node.remove();}if(entry.anchor)entry.anchor.remove();});
    moved=keepDocument?moved.filter(function(entry){return entry.persistent;}):[];current=null;cancelAnimationFrame(revealFrame);revealFrame=0;
    if(!keepDocument){navigationSize.disconnect();nav.remove();spacer.remove();ctl.view.classList.remove('has-document-navigation');ctl.view.style.removeProperty('--flowview-navigation-height');ctl.view.style.removeProperty('--flowview-navigation-bottom');}
    tabs.hidden=diagrams.hidden=chapters.hidden=false;
    if(refocus!==false && owned && focused.isConnected)focused.focus({preventScroll:true});
  }
  function diagramRecords(){
    var embedded=ctl.sections.find(function(rec){return rec.sectionEl.classList.contains('dv-embed-target');});
    return ctl.sections.filter(function(rec){return !rec.detailOnly && (!embedded || rec===embedded);});
  }
  var navigable=diagramRecords();
  var sectionButtons=navigable.map(function(rec){
    var button=doc.createElement('button');button.type='button';button.className='tabbtn explore-diagram-button';
    button.textContent=rec.sectionEl.querySelector('.sec-h')?.textContent.trim() || rec.reference || 'Diagram '+rec.number;
    button.addEventListener('click',function(){if(options.selectSection)options.selectSection(rec);});
    button.title=button.textContent;sectionChoices.appendChild(button);return {rec:rec,button:button};
  });
  function mount(rec){
    if(current===rec && rec && nav.isConnected && !ctl.views){var pending=rec.sectionEl.querySelector('.section-viewport>.diagram-views>.section-view-settings');if(pending)move(pending,actions);refreshNavigationGeometry();return true;}
    if(contents)contents.release();
    var focused=activeElement(),focusView=focused && focused.getAttribute && focused.getAttribute('data-tab-view'),owned=nav.contains(focused) || moved.some(function(entry){return containsFocus(entry.node,focused);});restore(false,true);
    var host=rec && rec.sectionEl.querySelector('.section-viewport>.diagram-views'),choices=host && host.querySelector(':scope > .diagram-view-choice');
    if(!host && rec)host=rec.sectionEl.querySelector('.diagram-views');
    if(!choices && host)choices=host.querySelector(':scope > .diagram-view-choice');
    if(!nav.isConnected){ctl.view.prepend(spacer);ctl.view.prepend(nav);ctl.view.classList.add('has-document-navigation');navigationSize.observe(nav);navigationSize.observe(sectionStrip);}
    current=rec;nav.setAttribute('data-navigation-section',rec?String(rec.number):'');
    var movedTabs=false,embedded=ctl.view.querySelector('.dv-embed-target');
    if(!embedded)ctl.tabBlocks.forEach(function(tabBlock){movedTabs=(tabBlock.bar.parentNode===tabs || move(tabBlock.bar,tabs,true)) || movedTabs;});
    tabs.hidden=!movedTabs;
    tabChoices=[];var selectedTab=null;ctl.tabBlocks.forEach(function(block,index){Array.from(block.bar.querySelectorAll('[role="tab"]')).forEach(function(button){tabChoices.push(button);if(button.getAttribute('aria-selected')==='true' && (!selectedTab || rec && rec.tabBlock===index+1))selectedTab=button;});});fillPicker(tabPicker,tabChoices,selectedTab);
    var selected=rec || ctl.activeTarget || {},detail=ctl.details && ctl.details.snapshot && ctl.details.snapshot();
    if(detail && detail.section)selected=ctl.sections.find(function(candidate){return candidate.reference===detail.section;}) || selected;
    var members=ctl.views && ctl.views.owner(selected)?ctl.views.owner(selected).records.filter(function(r){return !r.domainOnly;}).map(function(r){return r.runtime;}):null;
    var peers=sectionButtons.filter(function(entry){return members?members.indexOf(entry.rec)>=0:entry.rec.tabBlock===selected.tabBlock && entry.rec.tab===selected.tab;});
    diagrams.querySelector('.explore-navigation-label').textContent='Sections';
    sectionButtons.forEach(function(entry){entry.button.hidden=peers.indexOf(entry)<0;entry.button.setAttribute('aria-pressed',String(entry.rec===selected));});
    diagrams.hidden=peers.length<2;
    var owner=ctl.views && ctl.views.owner(selected);hasSectionChoices=owner?owner.records.filter(function(r){return !r.domainOnly;}).length>1:peers.length>1;
    if(ctl.views){
      var currentView=ctl.views.current(selected);
      chapters.querySelectorAll('.tab-view-choices').forEach(function(el){el.remove();});
      var viewChoices=doc.createElement('div');viewChoices.className='diagram-view-choice tab-view-choices';viewChoices.setAttribute('role','group');viewChoices.setAttribute('aria-label','Views');
      (owner?owner.views.filter(function(v){return v.members[0].record.runtime===selected;}):[]).forEach(function(definition){var button=doc.createElement('button');button.type='button';button.className='mbtn';button.textContent=definition.name;button.setAttribute('data-tab-view',definition.id);button.setAttribute('aria-pressed',String(definition===currentView));setExploreIndicator(button,definition.presentation==='explore','Explore View: its canvas can be panned and zoomed.');button.addEventListener('click',function(){ctl.views.select(selected,definition.id);});viewChoices.appendChild(button);});
      chapters.appendChild(viewChoices);chapters.hidden=!owner;
    }else chapters.hidden=!move(choices,chapters);
    viewButtons=Array.from(chapters.querySelectorAll('.diagram-view-choice button'));fillPicker(viewPicker,viewButtons,viewButtons.find(function(button){return button.getAttribute('aria-pressed')==='true';}));
    [].concat(options.action || []).forEach(function(action){if(action.parentNode!==actions)move(action,actions,true);});
    /* The chapter heading sits behind the full-window Explore surface. Keep
       its real (already wired) embed-link control in the unified navigation,
       alongside the other chapter actions, and restore it with the rest. */
    if(!options.singleShareAction || options.allowEmbedShare)move(rec && rec.sectionEl.querySelector('.sec-heading-row .embedcopy'),actions);
    move(host && host.querySelector('.section-view-settings'),actions);
    move(host && host.querySelector('.viewport-actions'),actions);
    actions.appendChild(tourButton);
    actions.hidden=false;
    // Prepare top-layer bodies before a click opens their details element. A
    // deferred toggle otherwise paints one frame at the old section anchor.
    nav.querySelectorAll('details').forEach(syncNavigationPopover);
    // Selection can unhide its section only after the navigation is mounted.
    // Reveal the selected chips after that layout, while retaining their real DOM.
    revealFrame=requestAnimationFrame(function(){
      revealFrame=0;if(!nav.isConnected)return;
      revealSection(sectionChoices.querySelector('[aria-pressed="true"]'));
    });
    if(owned && focusView && !focused.isConnected)focused=Array.from(chapters.querySelectorAll('[data-tab-view]')).find(function(button){return button.getAttribute('data-tab-view')===focusView;}) || focused;
    if((owned || moved.some(function(entry){return containsFocus(entry.node,focused);})) && focused.isConnected)focused.focus({preventScroll:true});
    if(contents)contents.refresh(selected,rec);
    refreshNavigationGeometry();
    ctl.view.dispatchEvent(new CustomEvent('navigation-mounted'));
    return true;
  }
  // Track document scrolling without activating another section's canvas or
  // rewriting its URL. Ignore nested boards, menus and horizontal tab lanes.
  var scrollFrame=0;
  function scrolled(ev){
    if(!nav.isConnected || options.isCanvas && options.isCanvas())return;
    if(ev && ev.target && ev.target.nodeType===1 && ctl.view.contains(ev.target))return;
    if(scrollFrame)return;
    scrollFrame=requestAnimationFrame(function(){
      scrollFrame=0;if(!nav.isConnected || options.isCanvas && options.isCanvas() || contents && contents.retainScroll())return;
      var edge=nav.getBoundingClientRect().bottom+24,visible=diagramRecords().filter(function(rec){return rec.sectionEl.getClientRects().length && !rec.sectionEl.hidden;});
      var next=visible[0];
      visible.forEach(function(rec){if(rec.sectionEl.getBoundingClientRect().top<=edge)next=rec;});
      var last=visible[visible.length-1],bottom=window.innerHeight;
      for(var host=ctl.view.parentElement;host && host!==doc.body;host=host.parentElement){if(/auto|scroll/.test(getComputedStyle(host).overflowY)){bottom=Math.min(bottom,host.getBoundingClientRect().bottom);break;}}
      if(last && last.sectionEl.getBoundingClientRect().bottom<=bottom+1)next=last;
      if(next && next!==current){mount(next);if(options.onScrollSection)options.onScrollSection(next);}
      refreshNavigationGeometry();
    });
  }
  window.addEventListener('scroll',scrolled,true);
  function viewChanged(){var rec=ctl.sections.find(function(r){return r.number===ctl.activeTarget.section;});mount(rec || current);}
  ctl.view.addEventListener('tab-view-change',viewChanged);
  return {element:nav,mount:mount,restore:restore,contents:contents,current:function(){return current;},destroy:function(){if(contents)contents.destroy();if(navigationFonts && navigationFonts.removeEventListener)navigationFonts.removeEventListener('loadingdone',navigationFontsLoaded);ctl.view.removeEventListener('tab-view-change',viewChanged);window.removeEventListener('scroll',scrolled,true);cancelAnimationFrame(scrollFrame);restore();}};
}
function createSectionComposition(box, layout, d, board, bar, target, changed, stepper, boardSize, prose){
  var definition=sectionLayoutDefinition(d), views=diagramLayoutViews(d), layoutId=definition && definition.id;
  var items=sectionLayoutItems(d,target || 'default',layoutId);
  if(!items)return null;
  var dock=sectionLayoutDock(items),separateSteps=items.some(function(it){return sectionLayoutKey(it)==='steps';}) && dock!=='diagram';
  var named=definition && !definition.legacy;
  var defaultView=named?layoutId:'flow';
  var group=layout.viewChoicesHost;
  if(!group){
    var toolbar=document.createElement('div');toolbar.className='diagram-views';
    group=document.createElement('div');group.className='diagram-view-choice';
    toolbar.appendChild(group);box.insertBefore(toolbar,layout.grid);
  }
  group.setAttribute('role','group');group.setAttribute('aria-label','Views');
  var buttons=Object.create(null);
  views.forEach(function(v){
    var button=document.createElement('button');button.type='button';button.className='mbtn';button.textContent=v.name;
    button.setAttribute('data-view-layout','');button.setAttribute('data-layout-id',v.id);
    setExploreIndicator(button,v.presentation==='explore','Explore viewing mode: opens a canvas you can pan and zoom.');
    button.addEventListener('click',function(){setLayout(v.id);});buttons[v.id]=button;group.appendChild(button);
  });
  /* Keep authored arrangements in their declared order. */
  Object.keys(buttons).reverse().forEach(function(id){group.insertBefore(buttons[id],group.firstChild);});
  var grid=document.createElement('div');grid.className='section-layout-grid';grid.hidden=true;
  grid.id=box.id+'-layout';
  grid.setAttribute('data-layout-target',target || 'default');box.insertBefore(grid,layout.grid);
  var viewport=createSectionViewport(box,group.parentNode,grid,board,bar,d,boardSize,prose);
  /* A Standard arrangement has a stable 1000px design canvas. CSS zoom scales
     its contents AND its flow size, so neither a transformed overflow area nor
     a synthetic height spacer is needed. Observe the unscaled shell, including
     host/split changes that do not resize the browser window. */
  var layoutWidth=0;
  var layoutSizeObserver=typeof ResizeObserver!=='undefined'?new ResizeObserver(function(entries){
    var width=entries[0].contentRect.width;
    // Explore borrows the board while this Standard grid is hidden. Its wider
    // canvas must not replace the grid scale used to restore Standard scroll.
    if(grid.hidden || width<=0 || width===layoutWidth)return;
    layoutWidth=width;
    grid.style.setProperty('--section-layout-scale',Math.min(1,width/1000));
    grid.style.setProperty('--section-layout-width',width<1000?'1000px':'auto');
  }):null;
  if(layoutSizeObserver)layoutSizeObserver.observe(grid.parentNode);
  var active=false, saved=[], oldHidden,showDiagram=!items.some(function(it){return sectionLayoutKey(it)==='diagram' && it.hidden;}),boardHidden=board.hidden;
  /* #864 Content-height tiles. The observer only schedules: one measurement and
     at most one repaint per animation frame. A height-only change keeps content
     width, so measuring cannot start a resize loop. Workbench tile drags mark the
     grid layout-dragging and show authored heights; growth returns afterwards. */
  var contentCards=Object.create(null),contentRows=Object.create(null),contentFrame=0,contentDragging=false;
  var contentObserver=typeof ResizeObserver!=='undefined'?new ResizeObserver(scheduleContent):null;
  function scheduleContent(){if(!contentFrame)contentFrame=requestAnimationFrame(measureContent);}
  function measureContent(){
    contentFrame=0;
    if(!active || grid.hidden || grid.classList.contains('layout-dragging'))return;
    var changed=false;
    Object.keys(contentCards).forEach(function(key){
      var card=contentCards[key],tile=card.parentNode;
      var rows=tile && tile.parentNode===grid && !tile.hidden && card.getClientRects().length?sectionContentRows(card):0;
      if(rows!==(contentRows[key] || 0)){contentRows[key]=rows;changed=true;}
    });
    if(changed)paintFlow();
  }
  function watchContent(key,tile,card){
    tile.classList.add('layout-content-height');contentCards[key]=card;
    if(contentObserver){contentObserver.observe(card);Array.prototype.forEach.call(card.children,function(child){contentObserver.observe(child);});}
  }
  function stopContent(){
    if(contentObserver)contentObserver.disconnect();
    if(contentFrame)cancelAnimationFrame(contentFrame);
    contentFrame=0;contentCards=Object.create(null);contentRows=Object.create(null);
  }
  var dragObserver=typeof MutationObserver!=='undefined'?new MutationObserver(function(){
    var dragging=grid.classList.contains('layout-dragging');
    if(dragging===contentDragging)return;
    contentDragging=dragging;
    if(active && Object.keys(contentCards).length){paintFlow();if(!dragging)scheduleContent();}
  }):null;
  if(dragObserver)dragObserver.observe(grid,{attributes:true,attributeFilter:['class']});
  function paintFlow(){
    viewport.setBoardHidden(active && !showDiagram ? true : boardHidden);
    if(!active)return;
    var controlsRows=bar && !bar.hidden && !separateSteps ? sectionLayoutControlsRows(d,items) : 0;
    var visible=items.filter(function(it){return !(dock && it.controls==='steps') && (!it.hidden || sectionLayoutKey(it)==='diagram');});
    if(!showDiagram)visible=sectionLayoutWithoutFlow(visible,controlsRows);
    if(!grid.classList.contains('layout-dragging'))visible=sectionLayoutWithContentRows(visible,contentRows);
    grid.querySelectorAll('.section-layout-tile').forEach(function(tile){
      var key=tile.getAttribute('data-layout-key'),it=visible.find(function(v){return sectionLayoutKey(v)===key;});
      tile.hidden=!it;tile.classList.toggle('layout-controls-only',key==='diagram' && !showDiagram && !!it);
      if(it){tile.style.setProperty('--tile-y',it.y+1);tile.style.setProperty('--tile-h',it.h);}
    });
  }
  var visibilityObserver=bar && typeof MutationObserver!=='undefined' ? new MutationObserver(function(){if(active && !showDiagram)paintFlow();}) : null;
  if(visibilityObserver)visibilityObserver.observe(bar,{attributes:true,attributeFilter:['hidden']});
  function move(node,host){
    if(!node)return;
    if(node===bar){var rail=box.querySelector('.playback-mode-rail');if(rail && rail.parentNode!==host)move(rail,host);}
    var anchor=document.createComment('layout position');node.parentNode.insertBefore(anchor,node);
    saved.push({node:node,anchor:anchor});host.appendChild(node);
  }
  function restore(quiet){
    if(!active)return;
    viewport.suspend();stopContent();
    saved.forEach(function(rec){rec.node.classList.remove('layout-docked-card');if(rec.anchor.parentNode){rec.anchor.parentNode.replaceChild(rec.node,rec.anchor);}});
    saved=[];grid.replaceChildren();grid.hidden=true;layout.grid.hidden=oldHidden;
    active=false;Object.keys(buttons).forEach(function(id){buttons[id].setAttribute('aria-pressed','false');});
    paintFlow();
    if(!quiet)viewport.setView({id:'flow',presentation:'standard'},[],layout.grid);
    if(changed && !quiet)changed(layout.diagramCol || board);
  }
  function activate(){
    if(active)return;
    oldHidden=layout.grid.hidden;
    var cards=Array.prototype.slice.call(box.querySelectorAll('.pwidget[data-dv-panel]'));
    items.slice().sort(function(a,b){return a.y-b.y || a.x-b.x;}).forEach(function(it){
      if(dock && it.controls==='steps')return;
      var tile=document.createElement('div');tile.className='section-layout-tile';
      var key=sectionLayoutKey(it),panel=(d.panels || []).find(function(p){return p.id===it.panel;});
      tile.setAttribute('data-layout-key',key);tile.setAttribute('data-layout-label',key==='steps' ? 'Step controls' : panel ? panel.title || panel.id : 'Data flow');
      tile.style.setProperty('--tile-x',it.x+1);tile.style.setProperty('--tile-y',it.y+1);
      tile.style.setProperty('--tile-w',it.w);tile.style.setProperty('--tile-h',it.h);
      if(bar && (dock===key || key==='diagram' && !separateSteps)){
        tile.classList.add('layout-has-attached-controls');
        tile.style.setProperty('--attached-controls-height',(sectionLayoutControlsRows(d,items)*40-8)+'px');
      }
      grid.appendChild(tile);
      if(key==='steps'){
        move(bar,tile);
      }else if(it.panel != null){
        var index=(d.panels || []).indexOf(panel),card=cards.find(function(c){return Number(c.getAttribute('data-dv-panel'))===index;});
        move(card,tile);
        if(dock===key && bar && card){card.classList.add('layout-docked-card');move(bar,card);}
        if(card && panel && sectionLayoutContentSized(panel.type))watchContent(key,tile,card);
      }else if(layout.diagramCol){
        move(layout.diagramCol,tile);
        if(!separateSteps && bar && !layout.diagramCol.contains(bar))move(bar,layout.diagramCol);
      }else{
        var col=document.createElement('div');col.className='diagramcol';tile.appendChild(col);
        move(board,col);if(!separateSteps && bar)move(bar,col);
      }
    });
    /* Keep Ambient/Step reachable while the diagram tile is hidden. */
    var boardModes=board.querySelector('.mtoggle');if(boardModes)move(boardModes,group.parentNode);
    layout.grid.hidden=true;
    grid.hidden=false;active=true;grid.setAttribute('data-layout-id',layoutId);
    if(stepper){var activeDefinition=sectionLayoutDefinition(d,layoutId);stepper.setPlaybackPosition(activeDefinition.playbackPosition);stepper.setPathLabelWidth(activeDefinition.pathLabelWidth);stepper.setViewFilter(activeDefinition.paths,activeDefinition.steps);}
    Object.keys(buttons).forEach(function(id){buttons[id].setAttribute('aria-pressed',String(id===layoutId));});
    paintFlow();
    viewport.setView(sectionLayoutDefinition(d,layoutId),items);
    if(changed)changed(viewport.scrollTarget());
  }
  function setMode(){activate();}
  function setLayout(id){
    if(!views.some(function(v){return v.id===id;}))return;
    if(id!==layoutId){
      restore(true);layoutId=id;items=sectionLayoutItems(d,target || 'default',id);
      dock=sectionLayoutDock(items);separateSteps=items.some(function(it){return sectionLayoutKey(it)==='steps';}) && dock!=='diagram';
      showDiagram=!items.some(function(it){return sectionLayoutKey(it)==='diagram' && it.hidden;});
    }
    if(active && stepper){var activeDefinition=sectionLayoutDefinition(d,id);stepper.setPlaybackPosition(activeDefinition.playbackPosition);stepper.setPathLabelWidth(activeDefinition.pathLabelWidth);stepper.setViewFilter(activeDefinition.paths,activeDefinition.steps);}
    activate();
  }
  activate();
  return {mode:function(){return 'layout';},setMode:setMode,
    layoutId:function(){return layoutId;},setLayout:setLayout,
    setLayoutTarget:function(value){
      value=value || 'default';if(value===(target || 'default'))return;
      var wasActive=active;restore(true);target=value;items=sectionLayoutItems(d,target,layoutId);
      dock=sectionLayoutDock(items);separateSteps=items.some(function(it){return sectionLayoutKey(it)==='steps';}) && dock!=='diagram';
      showDiagram=!items.some(function(it){return sectionLayoutKey(it)==='diagram' && it.hidden;});
      grid.setAttribute('data-layout-target',target);if(wasActive)activate();
    },
    views:function(){return views.map(function(v){return {id:v.legacy?'layout':v.id,presentation:v.presentation};});},
    snapshotReaderState:function(){return {viewport:viewport.snapshotReaderState()};},
    restoreReaderState:function(saved){if(saved)viewport.restoreReaderState(saved.viewport);},
    viewId:function(){return named?layoutId:'flow';},
    defaultView:function(){return defaultView;},
    setView:function(id){
      if(named){if(!views.some(function(v){return v.id===id;}))return false;setLayout(id);return true;}
      if(id==='layout' || id==='default'){setMode('layout');return true;}
      if(id==='flow'){setMode('flow');return true;}
      return false;
    },
    diagramVisible:function(){return active?showDiagram:true;},viewport:viewport,
    setArranging:viewport.setArranging,refreshViewport:viewport.refresh,setExploreAuthor:viewport.setAuthor,adoptExploreLayout:viewport.adoptLayout,resetExplore:viewport.reset,
    destroy:function(){if(layoutSizeObserver)layoutSizeObserver.disconnect();stopContent();if(dragObserver)dragObserver.disconnect();viewport.destroy();if(visibilityObserver)visibilityObserver.disconnect();}};
}

function sectionHasProse(sec){
  if (!sec || typeof sec !== 'object') return false;
  var hasText = typeof sec.text === 'string' ? sec.text.length > 0 :
                (Array.isArray(sec.text) && sec.text.length > 0);
  return hasText || (Array.isArray(sec.bullets) && sec.bullets.length > 0);
}
function proseToggleHTML(sectionReference, sectionLabel, collapsed){
  var action = collapsed ? 'Show' : 'Hide';
  return '<button type="button" class="prosetoggle" aria-controls="section-' +
    esc(sectionReference) + '-prose" aria-expanded="' + (collapsed ? 'false' : 'true') +
    '" aria-label="' + action + ' prose for ' + esc(sectionLabel) + '" title="' +
    action + ' section prose"><svg class="prosechev" viewBox="0 0 16 16" aria-hidden="true">' +
    '<path d="M4 6l4 4 4-4"/></svg></button>';
}
function sectionIntroHTML(sec, gi, sectionReference){
  sec = sec || {};
  var hasProse = sectionHasProse(sec);
  var defaultCollapsed = sec.collapsed === true;
  var sectionLabel = sec.heading || ('section ' + (gi + 1));
  var srcChip = (sec.source && typeof sec.source === 'string') ?
    ' <a class="srcchip" href="' + esc(sec.source) + '" target="_blank" rel="noopener">source &#8599;</a>' : '';
  var embedChip = sec.diagram ?
    ' <button type="button" class="copychip embedcopy" title="Copy embed link (this diagram only, no page chrome)"' +
    ' aria-label="Copy embed link for ' + esc(sectionLabel) + ' — the diagram alone, without the page">' +
    EMBED_ICON + '</button>' : '';
  var toggle = hasProse ? proseToggleHTML(sectionReference, sectionLabel, defaultCollapsed) : '';
  var h = '';
  if (sec.heading){
    h += '<p class="sec-eyebrow">section ' + (gi + 1) + '</p>';
    h += '<div class="sec-heading-row"><h3 class="sec-h">' + esc(sec.heading) + srcChip + embedChip +
      '</h3>' + toggle + '</div>';
  } else {
    h += '<div class="sec-heading-row sec-heading-row-eyebrow"><p class="sec-eyebrow">section ' +
      (gi + 1) + srcChip + embedChip + '</p>' + toggle + '</div>';
  }
  if (hasProse){
    var proseStyle=sectionTextStyleCSS(sec);
    h += '<div class="sec-prose" id="section-' + esc(sectionReference) + '-prose"' +
      (proseStyle?' style="'+esc(proseStyle)+'"':'')+(defaultCollapsed ? ' hidden' : '') + '>';
    var texts = typeof sec.text === 'string' ? [sec.text] :
                (Array.isArray(sec.text) ? sec.text : []);
    // Section text alone also takes headings, numbered lists and rules (#1469).
    texts.forEach(function(t, ti){ h += '<div class="sec-text" data-dv-para="' + ti + '">' + proseMarkup(t, {blocks:true}) + '</div>'; });
    if (Array.isArray(sec.bullets) && sec.bullets.length) h += bulletsHTML(sec.bullets, true);
    h += '</div>';
    /* collapsed sections show one clamped line of the prose instead of
       nothing: the first paragraph, else the first bullet. The teaser is
       a mouse/touch convenience (click expands); the prosetoggle button
       stays the accessible control, so this row is aria-hidden. */
    var teaserSource = '';
    for (var tt = 0; tt < texts.length && !teaserSource; tt++){
      if (typeof texts[tt] === 'string' && texts[tt]) teaserSource = proseTeaserText(texts[tt]);
    }
    if (!teaserSource && Array.isArray(sec.bullets)){
      for (var bb = 0; bb < sec.bullets.length && !teaserSource; bb++){
        var bl = sec.bullets[bb];
        if (typeof bl === 'string' && bl) teaserSource = bl;
        else if (bl && typeof bl.text === 'string' && bl.text) teaserSource = bl.text;
      }
    }
    h += '<div class="sec-teaser"' + (defaultCollapsed ? '' : ' hidden') +
      ' aria-hidden="true" title="Show section prose"><span class="teasertext">' +
      esc(teaserSource) + '</span><span class="teasermore">&#8230; (expand for more)</span></div>';
  }
  return {html:h, hasProse:hasProse, defaultCollapsed:defaultCollapsed,
          sectionLabel:sectionLabel};
}
function setProseCollapsed(control, collapsed, animate, win){
  if (!control || !control.proseEl || !control.toggleButton) return false;
  collapsed = !!collapsed;
  var changed = control.collapsed !== collapsed;
  control.collapsed = collapsed;
  control.toggleButton.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  control.toggleButton.setAttribute('aria-label', (collapsed ? 'Show' : 'Hide') +
    ' prose for ' + control.sectionLabel);
  control.toggleButton.setAttribute('title', (collapsed ? 'Show' : 'Hide') + ' section prose');

  control._animationGeneration = (control._animationGeneration || 0) + 1;
  var generation = control._animationGeneration;
  if (control.animation && typeof control.animation.cancel === 'function') control.animation.cancel();
  control.animation = null;
  if (control.proseEl.style) control.proseEl.style.overflow = '';
  // Explore moves this same live prose into a window. Its visibility is owned
  // by that window; the page's collapse choice resumes when the prose returns.
  control.toggleButton.hidden=!!control.floating;
  if(control.floating){control.proseEl.hidden=false;if(control.teaserEl)control.teaserEl.hidden=true;return changed;}
  var reduced = win && typeof win.matchMedia === 'function' &&
                win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduced || typeof control.proseEl.animate !== 'function'){
    control.proseEl.hidden = collapsed;
    if (control.teaserEl) control.teaserEl.hidden = !collapsed;
    return changed;
  }

  /* expanding: the teaser leaves immediately; collapsing: it appears when
     the shrink animation lands (onfinish below), so the two never stack */
  if (control.teaserEl && !collapsed) control.teaserEl.hidden = true;
  control.proseEl.hidden = false;
  var height = control.proseEl.scrollHeight || 0;
  if (control.proseEl.style) control.proseEl.style.overflow = 'hidden';
  var frames = collapsed ?
    [{height:height + 'px', opacity:1}, {height:'0px', opacity:0}] :
    [{height:'0px', opacity:0}, {height:height + 'px', opacity:1}];
  var animation = control.proseEl.animate(frames, {duration:180, easing:'ease-out'});
  control.animation = animation;
  animation.onfinish = function(){
    if (control._animationGeneration !== generation) return;
    control.proseEl.hidden = control.collapsed;
    if (control.teaserEl) control.teaserEl.hidden = !control.collapsed;
    if (control.proseEl.style) control.proseEl.style.overflow = '';
    control.animation = null;
  };
  return changed;
}
function createProseController(proseEl, toggleButton, defaultCollapsed, onChange, win, sectionLabel, teaserEl){
  if (!proseEl || !toggleButton) return null;
  var control = {proseEl:proseEl, toggleButton:toggleButton, teaserEl:teaserEl || null,
                 defaultCollapsed:!!defaultCollapsed, collapsed:!defaultCollapsed,
                 sectionLabel:sectionLabel || 'this section', animation:null};
  control.setFloating=function(value){control.floating=!!value;setProseCollapsed(control,control.collapsed,false,win);};
  setProseCollapsed(control, control.defaultCollapsed, false, win);
  toggleButton.addEventListener('click', function(){
    if (setProseCollapsed(control, !control.collapsed, true, win) && onChange) onChange();
  });
  if (teaserEl && typeof teaserEl.addEventListener === 'function')
    teaserEl.addEventListener('click', function(){
      if (setProseCollapsed(control, false, true, win) && onChange) onChange();
    });
  return control;
}

/* The regular reader keeps navigation inside its board. Explore owns its own
   camera; these styles and gestures are inactive while it borrows the board. */
function createBoardNavigation(board, group, legend, changed){
  var canvas=board.querySelector('.boardcanvas');if(!canvas)return null;
  var retired=false,gesture=null,suppressClick=false,paused=null,followFrame=false,fitFrame=null,publishedScale=null;
  var fitting=false,autoFit=false,fitRequest=null,fitGeometry='',fittedZoom=null;
  // #1255: the viewport height before Preview metrics layout grew it (null when not grown).
  var grownFrom=null;
  var motion=createCameraMotion();
  function stopFit(){autoFit=false;if(fitRequest!==null)cancelAnimationFrame(fitRequest);fitRequest=null;}
  function manual(){stopFit();motion.cancel();board.dispatchEvent(new CustomEvent('dv:cameramanual'));}
  var controls=document.createElement('div');controls.className='board-zoom';
  controls.setAttribute('role','group');controls.setAttribute('aria-label','Diagram zoom');
  function button(text,label,action){var b=document.createElement('button');b.type='button';b.className='mbtn';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',action);controls.appendChild(b);return b;}
  var scope=document.createElement('span');scope.textContent='Diagram zoom';controls.appendChild(scope);
  var out=button('−','Diagram zoom out',function(){scale(.8);});
  var value=document.createElement('span');value.className='board-zoom-value';controls.appendChild(value);
  var into=button('+','Diagram zoom in',function(){scale(1.25);});
  button('Fit diagram','Fit diagram',function(){
    manual();requestFit();
  });
  controls.title='Drag the diagram background to pan. Ctrl/⌘ + wheel or pinch to zoom.';
  group.appendChild(controls);
  function enabled(){return !retired && !board.classList.contains('explore-board');}
  function graph(){return canvas.querySelector('svg');}
  function displayScale(){var grid=board.closest('.section-layout-grid') || board;return grid.offsetWidth?grid.getBoundingClientRect().width/grid.offsetWidth:1;}
  function ratio(){var svg=graph();return svg?svg.getBoundingClientRect().width/displayScale()/svg.viewBox.baseVal.width:1;}
  function refresh(){if(!enabled())return;scheduleFit();var r=ratio();value.textContent=Math.round(r*100)+'%';out.disabled=r<=.1501;into.disabled=r>=3.999;if(r!==publishedScale){publishedScale=r;board.dispatchEvent(new CustomEvent('board-scale-change'));}}
  function geometry(){return [board.clientWidth,board.clientHeight,legend.offsetHeight].join(':');}
  function scheduleFit(){
    if(!autoFit || fitting || fitRequest!==null || !enabled() || paused || !board.clientWidth || geometry()===fitGeometry)return;
    // Layout composition and its legend controls are completed after the board
    // is built. Hidden chapters wait for their first measurable ResizeObserver.
    fitRequest=requestAnimationFrame(function(){fitRequest=null;fit();});
  }
  function requestFit(){autoFit=true;fitGeometry='';scheduleFit();}
  function fit(){
    var svg=graph();if(!autoFit || !enabled() || paused || !svg || !board.clientWidth)return;
    var box=svg.viewBox.baseVal,ink=boardContentBounds(svg);
    if(!ink || !ink.w || !ink.h || !box.width)return;
    fitting=true;followFrame=false;fitFrame={x:ink.x+ink.w/2,y:ink.y+ink.h/2};
    grownFrom=null;board.style.setProperty('--board-viewport-height',board.getBoundingClientRect().height/displayScale()+'px');
    board.classList.add('board-zoomed');
    // Framing can remove the Scroll row and a scrollbar, changing both usable
    // axes. Remeasure after each update rather than fitting to stale controls.
    for(var pass=0;pass<4;pass++){
      var before=geometry(),available=Math.max(1,board.clientHeight-legend.offsetHeight);
      var scale=Math.min(Math.max(1,board.clientWidth-1)/ink.w,Math.max(1,available-1)/ink.h);
      board.style.setProperty('--board-zoom-width',box.width*scale+'px');
      changed();
      if(before===geometry())break;
    }
    board.scrollLeft=board.scrollTop=0;fittedZoom=scale;
    fitGeometry=geometry();fitting=false;refresh();
  }
  function zoom(next,external){
    var svg=graph();if(!enabled() || !svg || !board.clientWidth)return;
    var frame=board.getBoundingClientRect(),before=svg.getBoundingClientRect(),display=displayScale();
    var x=frame.left+(board.clientLeft+board.clientWidth/2)*display,y=frame.top+(board.clientTop+legend.offsetHeight+(board.clientHeight-legend.offsetHeight)/2)*display;
    var cx=(x-before.left)/before.width,cy=(y-before.top)/before.height;
    grownFrom=null;board.style.setProperty('--board-viewport-height',frame.height/display+'px');
    board.style.setProperty('--board-zoom-width',(svg.viewBox.baseVal.width*Math.max(external ? .001 : .15,Math.min(4,next)))+'px');
    board.classList.add('board-zoomed');
    // Updating overflow controls before measuring accounts for their height.
    changed();
    var after=svg.getBoundingClientRect();
    board.scrollLeft+=(after.left+cx*after.width-x)/display;
    board.scrollTop+=(after.top+cy*after.height-y)/display;
    refresh();
  }
  function scale(factor){manual();zoom(ratio()*factor);}
  var FRAMED=['--board-canvas-width','--board-canvas-height','--board-offset-x','--board-offset-y'];
  function unframe(){board.classList.remove('board-content-framed');FRAMED.forEach(function(name){board.style.removeProperty(name);});}
  /* A zoomed board scrolls over the drawn graph and its gutter, not the empty
     viewBox frame around it. Each axis keeps its unframed position (centered
     across, top-aligned down) unless that would push drawn content out of view.
     A borrowed (Explore) or unmeasurable board keeps its last framing, so a
     suspended camera restores into the geometry it was saved in. */
  function frame(){
    var svg=graph();if(!svg || !board.classList.contains('board-zoomed'))return unframe();
    if(!enabled() || !board.clientWidth)return;
    var box=svg.viewBox.baseVal,ink=boardContentBounds(svg),display=displayScale(),scale=box.width?svg.getBoundingClientRect().width/display/box.width:0;
    if(!ink || !scale)return unframe();
    var previousFollow=followFrame;
    if(followFrame)followFrame={x:Math.min(followFrame.x,ink.x),y:Math.min(followFrame.y,ink.y),
      right:Math.max(followFrame.right,ink.x+ink.w),bottom:Math.max(followFrame.bottom,ink.y+ink.h)};
    function axis(start,size,full,length,available,legacy,center,followStart,followEnd){
      var from=Math.max(start,full),to=Math.min(start+size,full+length);if(to<=from){from=full;to=full+length;}
      // client sizes and legend.offsetHeight round independently. Filling that
      // rounded space can overflow the real viewport under CSS zoom, toggling
      // both native scrollbars and the Scroll row on every ResizeObserver turn.
      // Leave a pixel in the empty viewport runway; round real ink up so its
      // last pixel remains reachable when the graph actually needs scrolling.
      var lead=(from-full)*scale,extent=(to-from)*scale,room=Math.ceil(Math.max(available-1,extent));
      // Keep existing runway when path ink disappears, and extend both ends
      // for new ink. The scroll compensation below keeps the paused camera
      // fixed when left/top growth moves the canvas coordinate origin.
      if(followFrame)return {room:Math.ceil((Math.max(to,followEnd)-followStart)*scale+available),offset:available/2-(followStart-full)*scale};
      // Keep the graph center chosen by Fit, rather than recentering each
      // time an author moves an outer node or coin. Other objects stay put.
      var offset=fitFrame?available/2-(center-full)*scale:legacy(room);
      return {room:room,offset:Math.max(-lead,Math.min(room-lead-extent,offset))};
    }
    var across=axis(ink.x,ink.w,box.x,box.width,board.clientWidth,function(room){return (room-box.width*scale)/2;},fitFrame && fitFrame.x,followFrame && followFrame.x,followFrame && followFrame.right),
        down=axis(ink.y,ink.h,box.y,box.height,Math.max(1,board.clientHeight-legend.offsetHeight),function(){return 0;},fitFrame && fitFrame.y,followFrame && followFrame.y,followFrame && followFrame.bottom);
    board.style.setProperty('--board-canvas-width',across.room+'px');board.style.setProperty('--board-canvas-height',down.room+'px');
    board.style.setProperty('--board-offset-x',across.offset+'px');board.style.setProperty('--board-offset-y',down.offset+'px');
    board.classList.add('board-content-framed');
    if(previousFollow){
      board.scrollLeft+=(previousFollow.x-followFrame.x)*scale;
      board.scrollTop+=(previousFollow.y-followFrame.y)*scale;
    }
  }
  function reset(){
    stopFit();motion.cancel();cancel();followFrame=false;fitFrame=null;board.classList.remove('board-zoomed');unframe();
    grownFrom=null;board.style.removeProperty('--board-zoom-width');board.style.removeProperty('--board-viewport-height');
    if(paused){paused.width='';paused.height='';paused.pendingFit=false;}
  }
  function down(ev){
    suppressClick=false;
    if(!enabled() || ev.button!==0 || gesture || !ev.target.closest('.boardcanvas'))return;
    // Object selection and dragging are deliberate camera use, too.
    stopFit();
    if(ev.target.closest('a,button,input,select,textarea,[role="button"],[data-dv-node],[data-dv-step],[data-dv-edge],[data-dv-group],[data-dv-row]'))return;
    manual();
    // Desktop touchscreens pan natively. Relinquish Follow before returning,
    // without preventing scrolling or capturing the pointer for a mouse drag.
    if(ev.pointerType==='touch')return;
    ev.preventDefault();board.focus({preventScroll:true});
    gesture={id:ev.pointerId,x:ev.clientX,y:ev.clientY,left:board.scrollLeft,top:board.scrollTop};
    board.setPointerCapture(ev.pointerId);board.classList.add('board-dragging');
  }
  function move(ev){
    if(!gesture || ev.pointerId!==gesture.id)return;
    var dx=ev.clientX-gesture.x,dy=ev.clientY-gesture.y;
    if(Math.abs(dx)+Math.abs(dy)>3)suppressClick=true;
    var display=displayScale();board.scrollLeft=gesture.left-dx/display;board.scrollTop=gesture.top-dy/display;
  }
  function finish(ev,cancelled){
    if(!gesture || ev && ev.pointerId!==gesture.id)return;
    var g=gesture;gesture=null;
    if(cancelled){board.scrollLeft=g.left;board.scrollTop=g.top;}
    board.classList.remove('board-dragging');
    if(board.hasPointerCapture(g.id))board.releasePointerCapture(g.id);
  }
  function up(ev){finish(ev,false);}
  function cancel(ev){finish(ev && ev.pointerId!==undefined?ev:null,true);}
  function lost(ev){finish(ev,(ev.buttons&1)!==0);}
  function key(ev){if(ev.target===board && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].indexOf(ev.key)>=0)Promise.resolve().then(function(){if(!ev.defaultPrevented)manual();});if(ev.key==='Escape' && gesture){ev.preventDefault();ev.stopPropagation();cancel();}}
  function click(ev){if(suppressClick){suppressClick=false;ev.preventDefault();ev.stopPropagation();}}
  function scrollableY(el){
    if(!el || el===document.body || el===document.documentElement)return false;
    var overflow=getComputedStyle(el).overflowY;
    return /^(auto|scroll|overlay)$/.test(overflow) && el.scrollHeight>el.clientHeight+1;
  }
  function parentElement(el){
    if(el.parentElement)return el.parentElement;
    var root=el.getRootNode && el.getRootNode();return root && root.host || null;
  }
  function roomY(el,delta){
    return delta<0?el.scrollTop>1:el.scrollTop+el.clientHeight<el.scrollHeight-1;
  }
  function containsY(el){return /^(contain|none)$/.test(getComputedStyle(el).overscrollBehaviorY);}
  function innerRoomY(target,delta){
    var el=target && target.nodeType===1?target:target && target.parentElement;
    while(el && el!==board){if(scrollableY(el) && (roomY(el,delta) || containsY(el)))return true;el=parentElement(el);}
    return roomY(board,delta);
  }
  function outerScrollerY(delta){
    var el=parentElement(board);
    while(el){if(scrollableY(el)){if(roomY(el,delta))return el;if(containsY(el))return null;}el=parentElement(el);}
    el=document.scrollingElement;
    return el && roomY(el,delta)?el:null;
  }
  function wheel(ev){
    if(!enabled())return;manual();
    var unit=ev.deltaMode===1?16:ev.deltaMode===2?board.clientHeight:1;
    var delta=ev.deltaY*unit;
    if(ev.ctrlKey || ev.metaKey){ev.preventDefault();scale(Math.exp(-delta*.006));return;}
    // Chromium can latch a diagonal trackpad gesture to this horizontal
    // scroller even when its vertical axis is already at a boundary. Route
    // only the dominant vertical component so horizontal overscroll remains
    // contained and native scrolling still owns every in-board movement.
    if(!board.classList.contains('board-zoomed') || !delta || Math.abs(delta)<=Math.abs(ev.deltaX*unit) || innerRoomY(ev.target,delta))return;
    var scroller=outerScrollerY(delta);if(!scroller || !ev.cancelable)return;
    ev.preventDefault();scroller.scrollTop+=delta;
  }
  // Only this board's own SVG can grow it; the event bubbles out of boards nested in its canvas.
  function contentChanged(ev){if(!enabled())return;if(autoFit)requestFit();else if(ev && ev.detail && ev.detail.grow && ev.target===graph())growToContent();else changed();}
  /* #1255: a board kept at a fixed viewport height (a restored or manual camera) grows, at its
     current zoom, until the content fits vertically. It never shrinks and never changes zoom. */
  function growToContent(){
    var svg=graph();changed();
    if(!svg || !board.clientWidth || !board.classList.contains('board-zoomed'))return;
    var ink=boardContentBounds(svg),scale=ratio();if(!ink || !scale)return;
    var need=Math.ceil(legend.offsetHeight+ink.h*scale+2);
    if(need>board.clientHeight){
      if(grownFrom===null)grownFrom=board.style.getPropertyValue('--board-viewport-height');
      board.style.setProperty('--board-viewport-height',need+(board.offsetHeight-board.clientHeight)+'px');changed();
    }
  }
  board.addEventListener('dv:boardcontentchange',contentChanged);
  var listeners={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,lostpointercapture:lost,keydown:key};
  Object.keys(listeners).forEach(function(type){board.addEventListener(type,listeners[type]);});
  board.addEventListener('click',click,true);board.addEventListener('wheel',wheel,{passive:false});window.addEventListener('blur',cancel);
  function snapshot(){var tolerance=1/displayScale();return paused || {followFrame:followFrame,fitFrame:fitFrame,pendingFit:autoFit && !fitGeometry,width:board.style.getPropertyValue('--board-zoom-width'),height:grownFrom!==null?grownFrom:board.style.getPropertyValue('--board-viewport-height'),x:board.scrollLeft,y:board.scrollTop,endX:board.scrollLeft>0 && board.scrollLeft+board.clientWidth>=board.scrollWidth-tolerance,endY:board.scrollTop>0 && board.scrollTop+board.clientHeight>=board.scrollHeight-tolerance};}
  function restore(state){
    if(!state || retired)return;
    stopFit();fitFrame=state.fitFrame || null;grownFrom=null;
    if(paused)paused=state;followFrame=state.followFrame || false;
    if(state.width){board.style.setProperty('--board-zoom-width',state.width);board.style.setProperty('--board-viewport-height',state.height);board.classList.add('board-zoomed');}
    if(enabled()){changed();
      // CSS zoom rounds scroll metrics differently from scroll assignments.
      // Overshoot saved endpoints so the browser restores the exact boundary.
      var r=ratio(),shiftX=state.followFrame && followFrame?(state.followFrame.x-followFrame.x)*r:0,
          shiftY=state.followFrame && followFrame?(state.followFrame.y-followFrame.y)*r:0;
      board.scrollLeft=state.endX?board.scrollWidth:state.x+shiftX;board.scrollTop=state.endY?board.scrollHeight:state.y+shiftY;
    }
    // Composition can borrow and return a board before its first layout. Only
    // that still-pending fit resumes; a saved manual camera always wins.
    if(state.pendingFit)requestFit();
    // #1255: a restored camera keeps its zoom and scroll, but still grows to fit preview cards.
    else if(enabled()){var svg=graph();if(svg && svg._dvGrowFrame)growToContent();}
  }
  function camera(value){
    var svg=graph();if(!enabled() || !svg || !board.clientWidth)return null;
    if(value){
      manual();
      // A compare host may need blank canvas beyond this side's smaller graph
      // to display exactly the same coordinates as its counterpart.
      if(value.unbounded){
        var ink=boardContentBounds(svg),prior=followFrame || ink && {x:ink.x,y:ink.y,right:ink.x+ink.w,bottom:ink.y+ink.h};
        if(prior)followFrame={x:Math.min(prior.x,value.x),y:Math.min(prior.y,value.y),right:Math.max(prior.right,value.x),bottom:Math.max(prior.bottom,value.y)};
      }
      zoom(value.zoom,!!value.unbounded);
    }
    var vb=svg.viewBox.baseVal,r=ratio(),display=displayScale(),rect=svg.getBoundingClientRect(),b=board.getBoundingClientRect();
    var x=vb.x+(board.clientWidth/2-(rect.left-b.left)/display)/r;
    var y=vb.y+((board.clientHeight+legend.offsetHeight)/2-(rect.top-b.top)/display)/r;
    if(value){board.scrollLeft+=(value.x-x)*r;board.scrollTop+=(value.y-y)*r;return camera();}
    return {x:x,y:y,zoom:r};
  }
  function fitSelection(extent,insets,minContentHeight){
    manual();if(!enabled() || !graph() || !extent)return;
    insets=insets || {left:24,right:24,top:24,bottom:24};
    // A host revealing a detail can reserve readable space below sticky controls
    // when the initial whole-diagram fit left only a shallow board.
    if(minContentHeight){grownFrom=null;board.classList.add('board-zoomed');board.style.setProperty('--board-viewport-height',Math.max(board.clientHeight,legend.offsetHeight+minContentHeight)+'px');changed();}
    var width=Math.max(1,board.clientWidth-insets.left-insets.right),height=Math.max(1,board.clientHeight-legend.offsetHeight-insets.top-insets.bottom);
    zoom(Math.min(width/extent.w,height/extent.h,1.5));
    var svg=graph(),rect=svg.getBoundingClientRect(),frame=board.getBoundingClientRect(),display=displayScale(),scale=ratio(),origin=svg.viewBox.baseVal;
    board.scrollLeft+=(rect.left-frame.left)/display+(extent.x-origin.x+extent.w/2)*scale-(insets.left+width/2);
    board.scrollTop+=(rect.top-frame.top)/display+(extent.y-origin.y+extent.h/2)*scale-(legend.offsetHeight+insets.top+height/2);
    refresh();
  }
  function followActive(extent){
    if(!enabled() || !graph() || !board.clientWidth)return;
    stopFit();
    // Compact embedded boards can have less room than the camera padding.
    // Keep their overview usable instead of reducing the drawing to zero.
    if(board.clientWidth<=72 || board.clientHeight-legend.offsetHeight<=72)return;
    var saved=snapshot();
    var svg=graph(),origin=svg.viewBox.baseVal,display=displayScale(),rect=svg.getBoundingClientRect(),b=board.getBoundingClientRect(),r=ratio();
    // Establish the scroll gutter before measuring the available height: its
    // controls can add a legend row. Keep the drawn graph in its actual place.
    var ink=boardContentBounds(svg) || {x:origin.x,y:origin.y,w:origin.width,h:origin.height},toolbar=legend.offsetHeight;
    followFrame={x:ink.x,y:ink.y,right:ink.x+ink.w,bottom:ink.y+ink.h};
    grownFrom=null;board.style.setProperty('--board-viewport-height',b.height/display+'px');
    board.style.setProperty('--board-zoom-width',origin.width*r+'px');board.classList.add('board-zoomed');changed();
    if(board.clientHeight-legend.offsetHeight<=72){reset();restore(saved);return;}
    // #1172: the graph keeps its place below the toolbar. When the Scroll row appears the toolbar grows, and
    // keeping the graph's old screen position would put its top under the new row.
    var framed=svg.getBoundingClientRect();board.scrollLeft+=(framed.left-rect.left)/display;board.scrollTop+=(framed.top-rect.top)/display-(legend.offsetHeight-toolbar);
    rect=svg.getBoundingClientRect();b=board.getBoundingClientRect();
    var cx=board.clientWidth/2,cy=legend.offsetHeight+(board.clientHeight-legend.offsetHeight)/2;
    var from={x:origin.x+(cx-(rect.left-b.left)/display)/r,y:origin.y+(cy-(rect.top-b.top)/display)/r,zoom:r};
    var target={x:extent.x+extent.w/2,y:extent.y+extent.h/2,zoom:Math.max(.001,Math.min((board.clientWidth-72)/extent.w,(board.clientHeight-legend.offsetHeight-72)/extent.h,1.35))};
    // A short board can leave the 72px camera padding almost no room (a 164px board with its 90px
    // toolbar leaves 2px), and the zoom above then goes to nearly zero. Only then, Follow keeps the
    // board's fit zoom (the last Auto/Fit, else the whole drawing in the board), or the current zoom
    // when the reader zoomed out further. Boards with room frame the step as before.
    if(Math.min(board.clientWidth,board.clientHeight-legend.offsetHeight)-72<48){
      var fitZoom=fittedZoom || Math.min(Math.max(1,board.clientWidth-1)/ink.w,Math.max(1,board.clientHeight-toolbar-1)/ink.h);
      target.zoom=Math.max(target.zoom,Math.min(fitZoom,r));
    }
    motion.move(from,target,function(c){
      // Follow may fit a very large graph below the manual zoom floor.
      board.style.setProperty('--board-viewport-height',b.height/display+'px');
      board.style.setProperty('--board-zoom-width',origin.width*c.zoom+'px');board.classList.add('board-zoomed');changed();
      var next=svg.getBoundingClientRect();
      board.scrollLeft+=(next.left-b.left)/display+(c.x-origin.x)*c.zoom-cx;
      board.scrollTop+=(next.top-b.top)/display+(c.y-origin.y)*c.zoom-(legend.offsetHeight+(board.clientHeight-legend.offsetHeight)/2);refresh();
    },function(){return enabled() && !document.hidden && svg===graph() && board.isConnected && !!board.clientWidth;});
  }
  if(document.fonts && document.fonts.ready)document.fonts.ready.then(function(){if(autoFit && !retired)requestFit();});
  return {camera:camera,refresh:refresh,requestFit:requestFit,cancelFit:function(){if(fitFrame)stopFit();},reset:reset,frame:frame,fitSelection:fitSelection,followActive:followActive,cancelFollow:motion.cancel,manual:manual,
    snapshot:snapshot,restore:restore,
    suspend:function(){if(retired || paused)return;motion.cancel();cancel();paused=snapshot();},
    resume:function(){if(!paused || retired)return;var state=paused;paused=null;restore(state);},
    destroy:function(){stopFit();motion.cancel();cancel();retired=true;Object.keys(listeners).forEach(function(type){board.removeEventListener(type,listeners[type]);});board.removeEventListener('click',click,true);board.removeEventListener('wheel',wheel);board.removeEventListener('dv:boardcontentchange',contentChanged);window.removeEventListener('blur',cancel);}};
}

/* CSS handles the explicit size modes, including hidden tabs and editor resizes.
   Center a newly scrollable view so centered entry nodes start in sight.
   These controls are viewport state only; they never patch the diagram. */
function createBoardSizeControl(board, legend, label){
  var group = document.createElement('div'); group.className = 'board-size';
  group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Diagram size');
  var caption = document.createElement('span'); caption.textContent = 'View'; group.appendChild(caption);
  var choices = [['auto', 'Auto', 'Scale smoothly with the available width'],
    ['fit', 'Fit width', 'Show the whole diagram at the available width'],
    ['readable', 'Readable', 'Keep labels at their designed size; scroll sideways to explore']];
  var buttons = {}, mode = 'auto', wasScrollable = null, destroyed = false, navigation=null;
  var pan = document.createElement('div'); pan.className = 'board-pan'; pan.hidden = true;
  pan.setAttribute('role', 'group'); pan.setAttribute('aria-label', 'Horizontal diagram scroll');
  var panLabel = document.createElement('span'); panLabel.textContent = 'Scroll'; pan.appendChild(panLabel);
  function panButton(direction, text){
    var button = document.createElement('button'); button.className = 'mbtn board-pan-button'; button.type = 'button';
    button.textContent = text; button.title = 'Scroll diagram ' + (direction < 0 ? 'left' : 'right');
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', function(){ panTo(board.scrollLeft + direction * board.clientWidth * .75); });
    return button;
  }
  var left = panButton(-1, '←'), right = panButton(1, '→');
  var position = document.createElement('input'); position.type = 'range'; position.className = 'board-pan-position';
  position.min = '0'; position.max = '100'; position.step = '.1'; position.value = '0';
  position.setAttribute('aria-label', 'Horizontal diagram position'); position.title = 'Drag to scroll horizontally';
  pan.appendChild(left); pan.appendChild(position); pan.appendChild(right);
  function maxScroll(){ return Math.max(0, board.scrollWidth - board.clientWidth); }
  function syncPan(){
    if (destroyed) return;
    var max = maxScroll(), offset = Math.max(0, Math.min(max, board.scrollLeft));
    // Scroll metrics round to layout pixels, but a zoomed board scrolls in
    // visible pixels. Keep edge detection within one visible pixel.
    var scale = board.offsetWidth ? board.getBoundingClientRect().width / board.offsetWidth : 1;
    var tolerance = 1 / (scale || 1), atStart = offset <= tolerance, atEnd = offset >= max - tolerance;
    var percent = max > 1 ? (atStart ? 0 : atEnd ? 100 : offset / max * 100) : 0;
    position.value = String(percent);
    position.setAttribute('aria-valuetext', Math.round(percent) + '% from left');
    left.disabled = atStart; right.disabled = atEnd;
  }
  function panTo(offset){
    if (destroyed || !Number.isFinite(offset)) return;
    // The integer estimate may fall one visible pixel short under CSS zoom.
    // Overshoot endpoint requests so the browser clamps to its real limit.
    if(navigation)navigation.manual();
    board.scrollLeft = offset >= maxScroll() ? board.scrollWidth : Math.max(0, offset); syncPan();
  }
  position.addEventListener('input', function(){ panTo(Number(position.value) / 100 * maxScroll()); });
  board.addEventListener('scroll', syncPan, {passive:true});
  function syncOverflow(){
    if (destroyed || !board.clientWidth) return;
    if (navigation) navigation.frame();
    var scrollable = board.scrollWidth > board.clientWidth + 1;
    if (scrollable && !wasScrollable && !board.classList.contains('explore-board')) board.scrollLeft = (board.scrollWidth - board.clientWidth) / 2;
    board.classList.toggle('board-overflow', scrollable);
    // The Scroll row changes the legend height, which zoom framing measures.
    var panChanged = pan.hidden === scrollable;
    pan.hidden = !scrollable;
    if (panChanged && navigation) navigation.frame();
    syncPan();
    wasScrollable = scrollable;
    if(navigation)navigation.refresh();
  }
  function setMode(value){
    if (destroyed || ['auto', 'fit', 'readable'].indexOf(value) < 0) return;
    mode = value;
    if(navigation)navigation.reset();
    choices.forEach(function(choice){
      board.classList.toggle('board-size-' + choice[0], mode === choice[0]);
      buttons[choice[0]].setAttribute('aria-pressed', String(mode === choice[0]));
    });
    syncOverflow();
  }
  choices.forEach(function(choice){
    var button = document.createElement('button'); button.className = 'mbtn'; button.type = 'button';
    button.textContent = choice[1]; button.title = choice[2]; buttons[choice[0]] = button;
    button.addEventListener('click', function(){ if(!destroyed && navigation)navigation.manual();setMode(choice[0]); }); group.appendChild(button);
  });
  navigation=createBoardNavigation(board,group,legend,syncOverflow);
  group.appendChild(pan);
  legend.appendChild(group);
  board.tabIndex = 0; board.setAttribute('role', 'region');
  board.setAttribute('aria-label', (label || 'Flow') + ' diagram; drag background to pan, or use zoom and scroll controls');
  setMode('auto');
  if(navigation)navigation.requestFit();
  var observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncOverflow) : null;
  if (observer){observer.observe(board);observer.observe(legend);}
  return {mode:function(){ return mode; }, setMode:setMode,refresh:syncOverflow,
    camera:function(value){return navigation && navigation.camera(value);},
    cancelFit:function(){if(navigation)navigation.cancelFit();},
    followActive:function(extent){if(navigation)navigation.followActive(extent);},cancelFollow:function(){if(navigation)navigation.cancelFollow();},
    fitSelection:function(extent,insets,minContentHeight){if(navigation)navigation.fitSelection(extent,insets,minContentHeight);},
    snapshot:function(){return navigation && navigation.snapshot();},restore:function(state){if(navigation)navigation.restore(state);},
    suspend:function(){if(navigation)navigation.suspend();},resume:function(){if(navigation)navigation.resume();},
    destroy:function(){ destroyed = true; if(navigation)navigation.destroy();board.removeEventListener('scroll', syncPan); if (observer) observer.disconnect(); }};
}

function appendCanonLinks(host,links){
  links.forEach(function(link){var a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener';a.textContent=link.label+' ↗';host.appendChild(a);});
}
function buildSection(container, sec, gi, sectionReference, protos, skin, lanes, backlinks, onChange, onProseChange, options){
  var accRaw = sec.accent;
  var acc = isHex(accRaw) ? accRaw : (ACCENTS[accRaw] || ACCENTS[ACCENT_CYCLE[gi % ACCENT_CYCLE.length]]);
  var box = document.createElement('section');
  box.className = 'doc-sec';
  box.id = 'section-' + sectionReference;
  box.setAttribute('data-dv-section', String(gi));
  box.style.setProperty('--acc', acc);
  var intro = sectionIntroHTML(sec, gi, sectionReference);
  var inner = intro.html;
  inner += contractBlocksHTML(sec, sectionReference);
  box.innerHTML = inner;
  container.appendChild(box);
  var prose = intro.hasProse ? createProseController(
    box.querySelector('.sec-prose'), box.querySelector('.prosetoggle'),
    intro.defaultCollapsed, onProseChange,
    typeof window !== 'undefined' ? window : null, intro.sectionLabel,
    box.querySelector('.sec-teaser')) : null;
  var result = {sectionEl:box, stepper:null, boardSize:null,
                prose:prose,
                contractCards:Array.prototype.slice.call(box.querySelectorAll('.ctcard')),
                contractCard:box.querySelector('.ctcard'),
                contractRows:Array.prototype.slice.call(box.querySelectorAll('.ctrow'))};
  var sectionVisible = options && options.deferPanels ? null : true;
  /* #1477 While Sequence or Steps replaces the view, the diagram stays paused and its panels inactive. */
  function showingAlt(){ return !!(result.showViews && result.showViews.active()); }
  result.setVisible = function (visible, activatePanels) {
    var wasVisible = sectionVisible;
    sectionVisible = visible;
    if(result.follow)result.follow.setVisible(visible);
    if (result.stepper && wasVisible !== visible) {
      if (!visible) {
        /* Pause first: returning to a chapter restores its place, not autoplay.
           onHide settles the current step before any panel is unmounted. */
        var settle = function(){result.stepper.pause();result.stepper.onHide();};
        if (panelCtl) panelCtl.setActive(false, settle);
        else settle();
      } else if (wasVisible === false && !showingAlt()) result.stepper.onShow();
    }
    if (panelCtl) panelCtl.setActive(visible && activatePanels !== false && !showingAlt());
  };
  if (!sec.diagram) return result;

  if (typeof FlowCanon!=='undefined'){
    var catalogLinks=[];
    Object.keys(sec.diagram.nodes || {}).forEach(function(id){
      FlowCanon.links(sec.diagram.nodes[id]).forEach(function(link){catalogLinks.push({label:id+' · '+link.label,url:link.url});});
    });
    if(catalogLinks.length){
      var evidence=document.createElement('details');evidence.className='canon-evidence';
      var evidenceSummary=document.createElement('summary');evidenceSummary.textContent='Services, APIs and source code';evidence.appendChild(evidenceSummary);
      appendCanonLinks(evidence,catalogLinks);box.appendChild(evidence);
    }
  }

  var d = sec.diagram;
  if(d.referenceTrace || (Array.isArray(d.incidents) && d.incidents.length)){
    var traceDetails=document.createElement('details');traceDetails.className='canon-evidence';
    var traceSummary=document.createElement('summary');traceSummary.textContent='Trace evidence and comparison limits';traceDetails.appendChild(traceSummary);
    function traceNote(text){var p=document.createElement('p');p.textContent=text;traceDetails.appendChild(p);}
    if(d.referenceTrace && d.referenceTrace.trace){
      traceNote('Approved reference: '+d.referenceTrace.trace.traceId+' · '+(d.referenceTrace.approval && d.referenceTrace.approval.reason || ''));
      if(typeof FlowCanon!=='undefined' && FlowCanon.http(d.referenceTrace.trace.sourceUrl))appendCanonLinks(traceDetails,[{label:'Reference trace',url:FlowCanon.http(d.referenceTrace.trace.sourceUrl)}]);
    }
    (Array.isArray(d.incidents)?d.incidents:[]).forEach(function(incident){
      if(!incident || typeof incident!=='object')return;
      traceNote(incident.traceId+' · first difference: '+incident.firstDivergence);
      traceNote(incident.note || 'Trace evidence is observational; missing spans do not establish an outage.');
      (Array.isArray(incident.warnings)?incident.warnings:[]).forEach(traceNote);
      if(Array.isArray(incident.unmatched) && incident.unmatched.length)traceNote('Unmatched spans: '+incident.unmatched.map(function(s){return s.serviceName+' / '+s.operation;}).join(', '));
      if(typeof FlowCanon!=='undefined' && FlowCanon.http(incident.sourceUrl))appendCanonLinks(traceDetails,[{label:'Incident trace',url:FlowCanon.http(incident.sourceUrl)}]);
    });box.appendChild(traceDetails);
  }
  var activeDiagram = diagramForPath(d);
  var prefix = 'fs' + gi;
  var hasPanels = Array.isArray(d.panels) && d.panels.length > 0;

  var boardLayout = createBoardGrid(box, hasPanels);
  var grid = boardLayout.grid;

  var boardDiv = document.createElement('div');
  boardDiv.className = 'board';
  var lg = document.createElement('div'); lg.className = 'lg';
  var bwrap = document.createElement('div');
  bwrap.className = 'boardcanvas';
  var standardViewport=null,staticWireContracts=null;
  result.destroy=function(){if(result.showViews)result.showViews.destroy();if(result.follow)result.follow.destroy();if(staticWireContracts)staticWireContracts.destroy();if(standardViewport)standardViewport.destroy();if(panelCtl)panelCtl.destroy();destroyBoardLinks(bwrap);};
  boardDiv.appendChild(lg); boardDiv.appendChild(bwrap);
  boardLayout.diagramHost.appendChild(boardDiv);

  var panelCtl = null;
  if (hasPanels){
    var aside = document.createElement('div');
    aside.className = 'panelcol';
    grid.appendChild(aside);
    panelCtl = buildPanels(aside, activeDiagram, skin, {active: !(options && options.deferPanels)});
    result.panels = panelCtl;
  }

  var board = renderBoard(bwrap, activeDiagram, prefix, skin, protos, backlinks, options);
  lg.innerHTML = legendHTML(board.kindsUsed, board.anyRet, skin, protos) + reviewLegendHTML(d);
  result.boardSize = createBoardSizeControl(boardDiv, lg, d.title || sec.heading);

  var view = VIEW_SET.indexOf(d.view) >= 0 ? d.view : 'ambient';
  var hasSteps = (d.steps || []).length > 0;
  var hasDelta = diagramHasDelta(d);
  var btnDelta = null, bar = null;
  function addComposition(){
    var ready=false;
    function presentationChanged(host){
      if(result.stepper)result.stepper.scrollTargetEl=host;
      if(!ready)return;
      if(standardViewport)standardViewport.setView({id:result.presentation.viewId(),presentation:'standard'});
      box.setAttribute('data-view-id',result.presentation.viewId());
      if(onChange)onChange();
    }
    var composition=createSectionComposition(box,boardLayout,d,boardDiv,bar,options && options.layoutTarget,presentationChanged,result.stepper,result.boardSize,prose);
    if(composition){result.presentation=composition;result.viewport=composition.viewport;}
    else {
      /* Expansion also belongs to ordinary diagrams without authored views. */
      var surface=document.createElement('div');surface.className='standard-view-surface';
      box.insertBefore(surface,boardLayout.grid);surface.appendChild(boardLayout.grid);
      if(bar && bar.parentNode===box)surface.appendChild(bar);
      var toolbar=boardLayout.viewChoicesHost && boardLayout.viewChoicesHost.parentNode;
      if(!toolbar){toolbar=document.createElement('div');toolbar.className='diagram-views';box.insertBefore(toolbar,surface);}
      standardViewport=createSectionViewport(box,toolbar,surface,boardDiv,bar,d,result.boardSize,prose);
      result.viewport=standardViewport;
      if(result.presentation)standardViewport.setView({id:result.presentation.viewId(),presentation:'standard'});
    }
    ready=true;
    box.setAttribute('data-view-id',result.presentation?result.presentation.viewId():'flow');
  }
  if (hasDelta){
    btnDelta = document.createElement('button');
    btnDelta.className = 'mbtn dbtn'; btnDelta.textContent = 'Δ only';
    btnDelta.setAttribute('aria-pressed', 'false');
    btnDelta.addEventListener('click', function(){
      var on = btnDelta.getAttribute('aria-pressed') !== 'true';
      boardDiv.classList.toggle('dv-deltaonly', on);
      if (bar) bar.classList.toggle('dv-deltaonly', on);
      btnDelta.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  /* #1477 Show: Diagram | Sequence | Steps (src/viewer/sequence-view.js), for every diagram
     with steps. An ambient-only diagram has no stepper: leaving Diagram only parks its panels. */
  function addShowViews(sectionStepper){
    /* A detail preview is an inline expansion inside another section's view: no switch of its own. */
    if (options && options.detailPreview) return;
    result.showViews=createSectionShowViews(box,{diagram:d,heading:sec.heading || '',protos:protos,skin:skin,prefix:prefix,linkOptions:options,
      memory:sequenceViewMemory(options && options.showViewsHost,sectionReference),
      prose:prose,stepper:sectionStepper,panels:panelCtl,boardSize:result.boardSize,viewport:result.viewport,
      sectionVisible:function(){return sectionVisible!==false;}});
  }
  if (!hasSteps || view === 'ambient-only'){
    if (btnDelta){
      var deltaTog = document.createElement('span'); deltaTog.className = 'mtoggle';
      deltaTog.appendChild(btnDelta); (boardLayout.modesHost || lg).appendChild(deltaTog);
    }
    addComposition();
    staticWireContracts=wireStepContracts(box,board,edgeJsonContracts(activeDiagram),prefix,0);
    if (hasSteps) addShowViews(null);
    return result;
  }

  /* mode toggle in the legend bar */
  var tog = document.createElement('span'); tog.className = 'mtoggle';
  var btnAmb = document.createElement('button'); btnAmb.className = 'mbtn'; btnAmb.textContent = 'Ambient';
  var btnStep = document.createElement('button'); btnStep.className = 'mbtn'; btnStep.textContent = 'Step';
  btnAmb.setAttribute('aria-pressed', 'true'); btnStep.setAttribute('aria-pressed', 'false');
  tog.appendChild(btnAmb); tog.appendChild(btnStep); (boardLayout.modesHost || lg).appendChild(tog);
  if (btnDelta) tog.appendChild(btnDelta);

  /* termbar */
  bar = document.createElement('div');
  bar.className = 'termbar'; bar.hidden = false;
  var btnPrev = document.createElement('button'); btnPrev.className = 'tbtn'; btnPrev.innerHTML = '&#8249;'; btnPrev.setAttribute('aria-label', 'Previous step');
  var btnPlay = document.createElement('button'); btnPlay.className = 'tbtn playback-button';
  var btnNext = document.createElement('button'); btnNext.className = 'tbtn'; btnNext.innerHTML = '&#8250;'; btnNext.setAttribute('aria-label', 'Next step');
  var chips = document.createElement('div'); chips.className = 'schips';
  if (diagramPathList(d).length > 1) bar.classList.add('has-paths');
  /* claude.ai artifact comments anchor a click anywhere in the caption to the
     whole line, so a comment records "STEP n/N", lane and text. The line keeps
     no per-step id: the host hides a comment while the anchored element's text
     differs and shows it again on that step, but places a comment whose
     anchor id is missing at its saved position on every step. */
  var line = document.createElement('div'); line.className = 'stepline'; line.setAttribute('data-comment-target', '');
  var stepN = document.createElement('b'); var stepText = document.createElement('div');stepText.className='step-text';
  var sharedStatus=document.createElement('span');sharedStatus.className='step-shared-note';sharedStatus.hidden=true;
  var failureStatus = document.createElement('span'); failureStatus.className = 'comm-status'; failureStatus.hidden = true;
  failureStatus.setAttribute('aria-label','Communication failures');
  var lanePill = document.createElement('span');
  lanePill.className = 'lanepill'; lanePill.hidden = true;
  var stepIdEl = document.createElement('span');
  stepIdEl.className = 'stepid'; stepIdEl.hidden = true;
  var srcA = document.createElement('a');
  srcA.className = 'steplink'; srcA.target = '_blank'; srcA.rel = 'noopener';
  srcA.textContent = 'source ↗'; srcA.hidden = true;
  var evidenceLinks=document.createElement('span');evidenceLinks.className='canon-step-links';evidenceLinks.hidden=true;
  var copyStep = document.createElement('button');
  copyStep.type = 'button'; copyStep.className = 'copychip stepcopy';
  copyStep.innerHTML = COPY_ICON; copyStep.title = 'Copy link';
  copyStep.setAttribute('aria-label', 'Copy link to this diagram step');
  line.appendChild(stepN); line.appendChild(lanePill); line.appendChild(stepText);
  var reviewVerdict=document.createElement('span');reviewVerdict.className='step-review';line.appendChild(reviewVerdict);
  line.appendChild(failureStatus);line.appendChild(sharedStatus);
  line.appendChild(stepIdEl); line.appendChild(srcA); line.appendChild(copyStep);
  line.appendChild(evidenceLinks);
  var runtimeStatus=document.createElement('span');runtimeStatus.className='runtime-status';runtimeStatus.hidden=true;runtimeStatus.setAttribute('aria-label','Runtime evidence');line.appendChild(runtimeStatus);
  var transport = document.createElement('div'); transport.className = 'step-transport';
  transport.setAttribute('role','group'); transport.setAttribute('aria-label','Step playback');
  transport.appendChild(btnPrev); transport.appendChild(btnPlay); transport.appendChild(btnNext);
  var playbackStatus = document.createElement('span'); playbackStatus.className = 'playback-status';
  playbackStatus.setAttribute('role','status'); playbackStatus.setAttribute('aria-live','polite');
  playbackStatus.title = 'Shows whether the steps advance automatically. Animations within the current step can continue while paused.';
  transport.appendChild(playbackStatus); bar.appendChild(transport);
  bar.appendChild(chips); bar.appendChild(line);
  var reviewComparison=document.createElement('details');reviewComparison.className='path-review';reviewComparison.hidden=true;box.appendChild(reviewComparison);
  boardLayout.controlsHost.appendChild(bar);

  /* print-only numbered caption list (C4) */
  var ol = document.createElement('ol');
  ol.className = 'printsteps';
  var printDiagram=activeDiagram,printFilter=null;
  function printSteps(diagram){
    printDiagram=diagram;
    ol.innerHTML = '';
    (diagram.steps || []).forEach(function(st){
      if(printFilter && printFilter.indexOf(st.id)<0)return;
      var li = document.createElement('li');
      li.innerHTML = reviewBadgeHTML(st,true)+(typeof st.ref==='string'?'<span class="review-ref">'+esc(st.ref)+'</span>':'')+esc(st && st.lane ? '[' + st.lane + '] ' : '') + proseMarkup(st && st.text) +
        esc(Object.keys(stepFailures(st)).length ? ' [' + communicationFailureText(diagram,stepFailures(st)) + ']' : '');
      ol.appendChild(li);
    });
  }
  printSteps(activeDiagram);
  box.appendChild(ol);

  var stepper = attachStepper(box, boardDiv, {
    bar:bar, chips:chips, reviewVerdict:reviewVerdict,reviewComparison:reviewComparison,stepN:stepN, stepText:stepText, sharedStatus:sharedStatus, failureStatus:failureStatus, srcA:srcA, lanePill:lanePill, stepIdEl:stepIdEl,evidenceLinks:evidenceLinks,runtimeStatus:runtimeStatus,
    btnPrev:btnPrev, btnPlay:btnPlay, btnNext:btnNext, btnAmb:btnAmb, btnStep:btnStep, playbackStatus:playbackStatus
  }, d, prefix, board, lanes, panelCtl, onChange, Object.assign({}, options, {section:sec,activeChanged:function(){if(result.follow){
    // Playback owns the camera after a step/path choice. Stop an established
    // opening fit even when Follow is disabled; hidden first fits still wait.
    if(result.boardSize)result.boardSize.cancelFit();
    result.follow.update();
  }},viewSteps:function(ids,pathIds){
    var pathSteps=null;
    if(Array.isArray(pathIds)){
      pathSteps=[];diagramPathList(d).forEach(function(path){if(pathIds.indexOf(path.id)>=0)path.indices.forEach(function(index){var step=d.steps[index];if(step && pathSteps.indexOf(step.id)<0)pathSteps.push(step.id);});});
    }
    printFilter=Array.isArray(ids)?ids.slice():pathSteps;
    if(printFilter && pathSteps)printFilter=printFilter.filter(function(id){return pathSteps.indexOf(id)>=0;});
    printSteps(printDiagram);
  },renderPath:function(next){
    printSteps(next);
    return renderBoard(bwrap, next, prefix, skin, protos, backlinks, options);
  }}));
  stepper.copyButton = copyStep;
  if (view === 'step') stepper.enterStep(true); /* host may disable automatic playback */
  result.stepper = stepper;
  var modeRail=document.createElement('div');modeRail.className='playback-mode-rail';modeRail.appendChild(tog);
  bar.parentNode.insertBefore(modeRail,bar);
  result.modeRail=modeRail;
  addComposition();
  result.follow=createActiveFollow(box,boardDiv,tog,stepper,function(){return result.viewport && result.viewport.isExplore()?result.viewport:result.boardSize;},d.followActive);
  addShowViews(stepper);
  return result;
}

function renderPage(view, page, skin, backlinks, options){
  options=Object.assign({},options,{localHandoffTarget:function(value){return localHandoffTarget(page,value);}});
  options.tracking=page.tracking;
  options.handoffHost=diagramHandoffHost(options.handoffHost,typeof window==='undefined'?null:window,(page.documentLinks || {}).siteBaseUrl || options.siteBaseUrl || FLOWVIEW_SITE_BASE_URL);
  var hostResolver=options.resolveDiagramLink;
  options.resolveDiagramLink=function(ref){
    if(hostResolver)return hostResolver(ref);
    if(ref.url && !ref.siteBaseUrl)return null;
    return documentSiteURL(ref.siteBaseUrl || (page.documentLinks || {}).siteBaseUrl || options.siteBaseUrl || FLOWVIEW_SITE_BASE_URL,ref);
  };
  skin = resolveSkin('', skin == null ? page.skin : skin);
  var protos = resolveProtocols(page);
  var lanes = resolveLanes(page);
  backlinks = backlinks || Object.create(null);
  var renderSkin = skinBase(skin);
  view.className = 'docview ' + skinClasses(skin).join(' ');
  view.innerHTML = '';
  if (typeof FlowviewCompatibility !== 'undefined' && !(options && options.compatibilityNotice === false)){
    var compatibility = FlowviewCompatibility.check(page);
    if (compatibility.messages.length){
      var notice = document.createElement('aside');
      notice.className = 'flowview-compatibility'; notice.setAttribute('role','alert');
      notice.textContent = compatibility.messages.join(' ');
      view.appendChild(notice);
    }
  }
  if (page.title){
    var heading = document.createElement('div');
    heading.className = 'doc-heading';
    var h = document.createElement('h2');
    h.className = 'doc-title'; h.textContent = page.title;
    heading.appendChild(h);
    var headerBrand = FlowBrand.resolve(FlowBrand.global(), page.brand);
    var headerBrandHTML = FlowBrand.render(headerBrand, {className:'doc-company-brand-lockup'});
    if (headerBrandHTML){
      var brand = document.createElement('div');
      brand.className = 'doc-company-brand' + (page.brand != null && page.brand !== false ? ' doc-company-brand-authored' : '');
      brand.innerHTML = headerBrandHTML;
      heading.appendChild(brand);
    }
    view.appendChild(heading);
  }
  var provenance = generatedFromHTML(page.generatedFrom);
  if (provenance) view.insertAdjacentHTML('beforeend', provenance);
  var gi = 0;
  var pageBlocks = blocksOf(page);
  var records = sectionRecords(page);
  var deferredPanelSections = new Set();
  tabViewOwners(page).forEach(function(owner){
    var selectable = owner.tabBlock !== null || owner.source.views || tabViewDefinitions(owner).length > 1;
    owner.records.forEach(function(record){if(selectable || record.domainOnly)deferredPanelSections.add(record.number);});
  });
  var deferredHides = [];
  var ctl = {page:page,documentDestinations:documentDestinations(documentReference(page),hostResolver,options.siteBaseUrl),view:view, tabBlock:null, tabBlocks:[], sections:[], steppers:[],
             onChange:null, activeTarget:{kind:'page'}, rendering:true};
  var panelActivationDepth = 0;
  /* Tab and View membership meet here. Neither navigation path may activate
     a section that the other path still excludes. Shells remain measurable
     during construction; panel bodies activate only after both are applied. */
  ctl.syncSectionVisibility = function(rec){
    if (ctl.rendering || ctl.destroyed) return;
    var tab = rec.sectionEl.closest('.tabpanel');
    rec.setVisible(!rec.sectionEl.hidden && !(tab && tab.hidden), panelActivationDepth === 0);
  };
  /* Synchronous navigation probes (such as tour planning) inspect the shells
     without mounting every chapter they temporarily select. */
  ctl.withPanelActivationSuspended = function(callback){
    panelActivationDepth++;
    try{return callback();}
    finally{panelActivationDepth--;if(!panelActivationDepth)ctl.sections.forEach(ctl.syncSectionVisibility);}
  };
  function beforePrint(){
    ctl.sections.forEach(function(rec){
      if(rec.stepper)rec.stepper.pause();
      if(rec.panels)rec.panels.setPrinting(true);
    });
  }
  function afterPrint(){ctl.sections.forEach(function(rec){if(rec.panels)rec.panels.setPrinting(false);});}
  var printWindow = view.ownerDocument && view.ownerDocument.defaultView;
  if(printWindow){printWindow.addEventListener('beforeprint',beforePrint);printWindow.addEventListener('afterprint',afterPrint);}
  ctl.destroy = function(){
    ctl.destroyed = true;
    if(printWindow){printWindow.removeEventListener('beforeprint',beforePrint);printWindow.removeEventListener('afterprint',afterPrint);}
    view.removeEventListener('diagram-view-change',paintTabExploreIndicators);
    view.removeEventListener('tab-view-change',paintTabExploreIndicators);
    view.removeEventListener('navigation-mounted',paintTabExploreIndicators);
    if(ctl.readerActionsSize)ctl.readerActionsSize.disconnect();
    if(ctl.handoffs)ctl.handoffs.destroy();
    if(ctl.externalHandoffs)ctl.externalHandoffs.destroy();
    if(ctl.liveStatus)ctl.liveStatus.destroy();
    if(ctl.details)ctl.details.destroy();
    if(ctl.views)ctl.views.destroy();
    ctl.steppers.forEach(function(rec){ rec.stepper.destroy(); });
    ctl.sections.forEach(function(rec){
      if (rec.boardSize) rec.boardSize.destroy();
      if (rec.presentation) rec.presentation.destroy();
      if (rec.destroy) rec.destroy();
    });
    ctl.onChange = null;
  };
  function changed(target){
    if (ctl.rendering || ctl.destroyed) return;
    ctl.activeTarget = target;
    if (ctl.onChange) ctl.onChange();
  }
  function paintTabExploreIndicators(){
    ctl.tabBlocks.forEach(function(tb){
      tb.buttons.forEach(function(button,index){
        var primary=ctl.views?ctl.views.primary(tb.index,index):ctl.sections.find(function(rec){return !rec.detailOnly && rec.hasDiagram && rec.viewport && rec.tabBlock===tb.index && rec.tab===index;});
        var definition=primary && (ctl.views?ctl.views.current(primary):primary.viewport.viewDefinition());
        setExploreIndicator(button,!!(definition && definition.presentation==='explore'),'This tab’s selected View uses Explore viewing mode: its canvas can be panned and zoomed.');
      });
    });
  }
  function addSection(container){
    var record = records[gi], sec = record.section;
    var number = record.number, reference = record.reference;
    var built = buildSection(container, sec, gi++, reference, protos, renderSkin, lanes, backlinks,
      function(claimAddressBar){
        if (claimAddressBar !== false) changed({kind:'diagram', section:number});
        else if (ctl.activeTarget.kind === 'diagram' && ctl.activeTarget.section === number &&
                 ctl.onChange) ctl.onChange();
        else if (ctl.activeTarget.kind === 'tab'){
          var primary = ctl.sections.find(function(candidate){
            return candidate.stepper && candidate.tabBlock === ctl.activeTarget.tabBlock &&
                   candidate.tab === ctl.activeTarget.tab;
          });
          if (primary && primary.number === number) changed({kind:'diagram', section:number});
        }
      }, function(){ if (ctl.onChange) ctl.onChange(); }, Object.assign({},options,{deferPanels:deferredPanelSections.has(number),
        /* #1477 Show and path choices are remembered per rendered view and section. */
        showViewsHost:view}));
    var rec = {number:number, reference:reference, aliases:record.aliases, hasDiagram:!!sec.diagram, detailOnly:!!sec.detailOnly, tabBlock:record.tabBlock, tab:record.tab,
               sectionEl:built.sectionEl, stepper:built.stepper, boardSize:built.boardSize, follow:built.follow, prose:built.prose,
               presentation:built.presentation, viewport:built.viewport, panels:built.panels, setVisible:built.setVisible,
               contractCards:built.contractCards, contractCard:built.contractCard, contractRows:built.contractRows, destroy:built.destroy,
               /* #1493 the section's Show switch (createSectionShowViews), when it has one. */
               showViews:built.showViews || null};
    ctl.sections.push(rec);
    if (built.stepper) ctl.steppers.push(rec);
    return built;
  }
  pageBlocks.forEach(function(block, bi){
    if (block.type === 'section'){
      addSection(view);
      return;
    }
    /* tabs block */
    var tabBlockIndex = ctl.tabBlocks.length + 1;
    var bar = document.createElement('div');
    bar.className = 'tabbar';
    bar.setAttribute('role', 'tablist');bar.setAttribute('aria-label','Document tabs'+(tabBlockIndex>1?' '+tabBlockIndex:''));
    view.appendChild(bar);
    var panels = [], buttons = [], copyButtons = [], slugs = [];
    var activeIdx = 0;
    block.tabs.forEach(function(t, ti){
      var unit = document.createElement('span');
      unit.className = 'tabunit'; unit.setAttribute('role', 'presentation');
      var btn = document.createElement('button');
      btn.className = 'tabbtn';
      /* optional per-tab highlight: true uses the default accent; a hex or a
         named accent token sets a custom highlight color via --hl. */
      if (t.highlight){
        btn.classList.add('hl');
        var hlc = isHex(t.highlight) ? t.highlight : ACCENTS[t.highlight];
        if (hlc) btn.style.setProperty('--hl', hlc);
      }
      btn.textContent = t.label;
      btn.setAttribute('role', 'tab');
      btn.id = 'tab-' + bi + '-' + ti;
      var copy = document.createElement('button');
      copy.type = 'button'; copy.className = 'copychip tabcopy';
      copy.innerHTML = COPY_ICON; copy.title = 'Copy link';
      copy.setAttribute('aria-label', 'Copy link to tab ' + t.label);
      unit.appendChild(btn); unit.appendChild(copy); bar.appendChild(unit);
      var panel = document.createElement('div');
      panel.className = 'tabpanel';
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', btn.id);
      view.appendChild(panel);
      t.sections.forEach(function(){ addSection(panel); });
      panels.push(panel); buttons.push(btn); copyButtons.push(copy); slugs.push(slugify(t.label));
    });
    var tabCtl = null;
    function select(idx, focus, activate){
      if(ctl.details)ctl.details.pause();
      activeIdx = idx;
      buttons.forEach(function(b, i){
        b.setAttribute('aria-selected', i === idx ? 'true' : 'false');
        b.setAttribute('tabindex', i === idx ? '0' : '-1');
      });
      panels.forEach(function(p, i){
        p.hidden = i !== idx;
      });
      /* Release departed resources before activating the destination, even
         when navigating backwards through the tab order. */
      ctl.sections.filter(function(rec){return rec.tabBlock===tabBlockIndex;}).sort(function(a,b){return (a.tab===idx)-(b.tab===idx);}).forEach(ctl.syncSectionVisibility);
      if (activate !== false){
        changed({kind:'tab', tabBlock:tabBlockIndex, tab:idx});
        if(ctl.views){var primary=ctl.views.primary(tabBlockIndex,idx);if(primary)ctl.views.ensure(primary,undefined,true);}
        view.dispatchEvent(new CustomEvent('diagram-tab-change',{detail:{tabBlock:tabBlockIndex,tab:idx}}));
      }
      /* Explore temporarily reparents the tablist into the active panel. Focus
         only after navigation has made the destination panel and bar visible. */
      if (focus) buttons[idx].focus({preventScroll:true});
    }
    buttons.forEach(function(b, i){
      b.addEventListener('click', function(){ select(i, false); });
    });
    bar.addEventListener('keydown', function(ev){
      if (buttons.indexOf(ev.target) < 0) return;
      var cur = buttons.findIndex(function(b){ return b.getAttribute('aria-selected') === 'true'; });
      if (ev.key === 'ArrowRight'){ select((cur + 1) % buttons.length, true); ev.preventDefault(); }
      else if (ev.key === 'ArrowLeft'){ select((cur - 1 + buttons.length) % buttons.length, true); ev.preventDefault(); }
      else if (ev.key === 'Home'){ select(0, true); ev.preventDefault(); }
      else if (ev.key === 'End'){ select(buttons.length - 1, true); ev.preventDefault(); }
    });
    tabCtl = {index:tabBlockIndex, bar:bar, buttons:buttons, copyButtons:copyButtons,
              slugs:slugs, select:select, count:buttons.length,
              active:function(){ return activeIdx; }};
    ctl.tabBlocks.push(tabCtl);
    if (!ctl.tabBlock) ctl.tabBlock = tabCtl; /* compatibility for presenter integrations */
    /* defer hiding so all boards are measured while displayed */
    deferredHides.push(function(){ select(0, false, false); });
  });
  deferredHides.forEach(function(f){ f(); });
  view.addEventListener('diagram-view-change',paintTabExploreIndicators);
  view.addEventListener('tab-view-change',paintTabExploreIndicators);
  // URL and preview restoration select silently, then mount their navigation.
  view.addEventListener('navigation-mounted',paintTabExploreIndicators);
  ctl.manifest = {
    tabBlocks:ctl.tabBlocks.map(function(tb){
      return {index:tb.index, count:tb.count, slugs:tb.slugs.slice()};
    }),
    sections:ctl.sections.map(function(sec){
      return {number:sec.number, reference:sec.reference, aliases:sec.aliases, hasSection:true, hasDiagram:sec.hasDiagram, tabBlock:sec.tabBlock, tab:sec.tab,
              stepIds:sec.stepper ? sec.stepper.ids() : null,
              hasCard:!!sec.contractCard, rowCount:sec.contractCard?sec.contractCard.querySelectorAll('.ctrow').length:0,
              cards:sec.contractCards.map(function(card){return {reference:card.getAttribute('data-contract-ref'),rowCount:card.querySelectorAll('.ctrow').length};})};
    })
  };
  if (ctl.tabBlocks.length){
    ctl.activeTarget = {kind:'tab', tabBlock:1, tab:ctl.tabBlocks[0].active()};
    var initial = ctl.sections.find(function(sec){
      return sec.tabBlock === 1 && sec.tab === ctl.tabBlocks[0].active() && sec.stepper;
    });
    if (initial && initial.stepper.mode() === 'step')
      ctl.activeTarget = {kind:'diagram', section:initial.number};
  } else {
    var initialDirect = ctl.sections.find(function(sec){ return sec.stepper; });
    if (initialDirect && initialDirect.stepper.mode() === 'step')
      ctl.activeTarget = {kind:'diagram', section:initialDirect.number};
  }
  ctl.views=createTabViewController(ctl,page);
  ctl.rendering = false;
  ctl.sections.forEach(ctl.syncSectionVisibility);
  paintTabExploreIndicators();
  var viewInitial=ctl.views.primary(ctl.tabBlocks.length?1:null,ctl.tabBlocks.length?0:null);
  if(viewInitial)ctl.activeTarget={kind:'diagram',section:viewInitial.number};
  /* the exact authored text this page booted from (standalone boot passes
     it; hosts that render a parsed spec leave it undefined), #826 */
  ctl.sourceText=function(){return options.sourceText;};
  /* {reason, detail} when the standalone boot fell back to the inline copy
     because flowspec.json did not load; null otherwise (#828 disables Save) */
  ctl.sourceFallback=function(){return options.sourceFallback || null;};
  // Also attaches ctl.telemetry from options.telemetry (#939, src/viewer/telemetry.js).
  ctl.liveStatus=createLiveStatus(ctl,page,options.liveStatus,options);
  if(records.some(function(r){return r.section.detailOnly || Object.values(r.section.diagram && r.section.diagram.nodes || {}).some(function(n){return n.detail;});}))
    ctl.details=wireDetailFlows(ctl,page,skin,backlinks,options);
  if(records.some(function(r){return Object.values(r.section.diagram && r.section.diagram.nodes || {}).some(function(n){return n.handoff && n.handoff.localSection!=null;});}))
    ctl.handoffs=wireLocalHandoffs(ctl,page);
  ctl.externalHandoffs=wireExternalHandoffs(ctl,options);
  // Initial View filtering settles playback, but the opening camera belongs
  // to the authored layout or host. Follow starts with subsequent navigation.
  ctl.sections.forEach(function(rec){if(rec.follow)rec.follow.cancel();});
  return ctl;
}

/* A re-render (workbench Render click, skin switch) rebuilds the DOM and so
   resets every tabs block to its first tab. These helpers carry the reader's
   place across renderPage calls: capture the active tab's label slug plus
   its position per tabs block, then re-select that label in the new render.
   Tab identity is the LABEL — the position only disambiguates duplicate
   labels — so a label that no longer exists keeps the render default
   (first tab), never a positional stand-in. Blocks are matched by
   position. */
function activeTabReferences(ctl){
  if (!ctl || !ctl.tabBlocks || !ctl.tabBlocks.length) return null;
  return ctl.tabBlocks.map(function(tb){
    var idx = tb.active();
    return {slug: tb.slugs[idx], index: idx};
  });
}
function restoreActiveTabs(ctl, saved){
  if (!ctl || !ctl.tabBlocks || !saved) return;
  ctl.tabBlocks.forEach(function(tb, i){
    var rec = i < saved.length ? saved[i] : null;
    if (!rec || rec.slug == null) return;
    var idx = tb.slugs[rec.index] === rec.slug ? rec.index : tb.slugs.indexOf(rec.slug);
    if (idx > 0) tb.select(idx, false);
  });
}

/* ---------------- URL embed mode ----------------
   #embed=<section-ref>[&sk=<skin>] on a published page shows ONLY that
   section's diagram + panels + step controls — for hosting a single
   diagram in an iframe (Confluence). The ref is a unique heading slug
   or the 1-based rendered section number, same vocabulary as the d=
   deep-link selector. Parsing is pure (tested); boot.flowview.js
   applies it. Unknown hash keys are ignored by parseHash, so embed
   composes with the existing deep-link fields (m=, s=, d=, ...). */
function embedRequestFromHash(hashText){
  var out = null, skin = null;
  String(hashText || '').replace(/^#/, '').split('&').forEach(function(part){
    var i = part.indexOf('=');
    if (i <= 0) return;
    var k = part.slice(0, i), v;
    try { v = decodeURIComponent(part.slice(i + 1)); }
    catch (ex){ return; }
    if (k === 'embed' && v) out = v;
    else if (k === 'sk' && v) skin = v;
  });
  return out ? {section: out, skin: skin} : null;
}
function embedTargetSection(ctl, ref){
  var target = null;
  ((ctl && ctl.sections) || []).forEach(function(rec){
    if (!target && (rec.reference === ref || String(rec.number) === ref)) target = rec;
  });
  return target;
}

/* ---------------- deep links: hash <-> complete viewer state -------------
   Legacy: numeric d/c section selectors and #t=<tab>&m/s for the first
   stepper in that tab. Canonical d/c selectors use unique heading slugs (or
   the rendered index for a heading-less section). Tab, diagram state, and a
   contract card/row are independent fields and may be restored together.
   x/e carry only prose-collapse deviations from each authored default. */
function removeManualCopyField(button){
  var field = button && button._dvCopyField;
  if (field && field.parentNode) field.parentNode.removeChild(field);
  if (button) button._dvCopyField = null;
}
function showManualCopyField(win, button, text){
  removeManualCopyField(button);
  var field = win.document.createElement('input');
  field.type = 'text';
  field.className = 'copyfallback';
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-label', 'Copy this link manually');
  field.setAttribute('title', 'Automatic copying was denied; copy this selected URL manually.');
  if (button && button.parentNode){
    button.parentNode.insertBefore(field, button.nextSibling);
    button._dvCopyField = field;
  } else win.document.body.appendChild(field);
  field.focus();
  field.select();
  return field;
}
function fallbackCopy(win, text, button){
  var area = win.document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed'; area.style.left = '-9999px'; area.style.top = '0';
  win.document.body.appendChild(area); area.focus(); area.select();
  var copied = false;
  try { copied = win.document.execCommand('copy') === true; } catch (ex) { copied = false; }
  if (area.parentNode) area.parentNode.removeChild(area);
  if (!copied) showManualCopyField(win, button, text);
  return copied;
}
/* Click handler for one copy-link icon button. Module-level (not a
   wireDeepLinks closure) so node tests can drive clicks with a fake window.
   urlFn is called at click time so the copied URL reflects current state. */
function bindCopyControl(win, button, urlFn){
  if (!button) return;
  /* restore the button's OWN glyph after feedback — chips carry
     different icons (link, embed frame) */
  var restIcon = button.innerHTML;
  button.addEventListener('click', function(){
    var text = urlFn();
    removeManualCopyField(button);
    /* a slow clipboard promise from an earlier click must not overwrite
       the feedback of a later one */
    var gen = (button._dvCopyGen || 0) + 1;
    button._dvCopyGen = gen;
    function announce(message){
      /* the glyphs are aria-hidden, so feedback also goes to a visually
         hidden role=status region beside the button */
      var region = button._dvStatus;
      if (!region || !region.parentNode){
        if (!win.document || !win.document.createElement || !button.parentNode) return;
        region = win.document.createElement('span');
        region.className = 'copystatus';
        region.setAttribute('role', 'status');
        button.parentNode.insertBefore(region, button.nextSibling);
        button._dvStatus = region;
      }
      region.textContent = message;
    }
    function show(icon, cls, ms, message){
      button.innerHTML = icon;
      button.classList.remove('ok', 'err');
      if (cls) button.classList.add(cls);
      announce(message || '');
      if (button._dvFeedback) win.clearTimeout(button._dvFeedback);
      button._dvFeedback = ms ?
        win.setTimeout(function(){ show(restIcon, null, 0); }, ms) : null;
    }
    function done(){ if (button._dvCopyGen === gen) show(COPY_OK_ICON, 'ok', 1200, 'Link copied'); }
    function failed(){ if (button._dvCopyGen === gen) show(COPY_FAIL_ICON, 'err', 2400, 'Copy failed'); }
    function tryFallback(){
      if (button._dvCopyGen !== gen) return;
      fallbackCopy(win, text, button) ? done() : failed();
    }
    try {
      if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText){
        win.navigator.clipboard.writeText(text).then(done, tryFallback);
      } else tryFallback();
    } catch (ex) { tryFallback(); }
  });
}

/* Several renderers may share one host window (the authoring preview remains
   alive behind the read-only preview). Route the legacy same-origin setter to
   the newest live channel without making teardown order part of correctness. */
var deepLinkBaseSetters=new WeakMap();
function registerDeepLinkBaseSetter(win,setter){
  var owner=deepLinkBaseSetters.get(win);
  if(!owner){
    var hadOwn=Object.prototype.hasOwnProperty.call(win,'dvSetLinkBase'),prior=win.dvSetLinkBase,setters=[];
    var dispatch=function(base){return setters.length?setters[setters.length-1](base):typeof prior==='function'?prior(base):false;};
    owner={hadOwn:hadOwn,prior:prior,setters:setters,dispatch:dispatch};deepLinkBaseSetters.set(win,owner);win.dvSetLinkBase=dispatch;
  }
  owner.setters.push(setter);var released=false;
  return function(){
    if(released)return;released=true;
    var index=owner.setters.indexOf(setter);if(index>=0)owner.setters.splice(index,1);
    if(owner.setters.length)return;
    deepLinkBaseSetters.delete(win);
    if(win.dvSetLinkBase!==owner.dispatch)return;
    if(owner.hadOwn)win.dvSetLinkBase=owner.prior;else delete win.dvSetLinkBase;
  };
}

function fixedDeepLinkBase(base,win){
  var canonical=canonicalLinkBase(base);
  if(canonical!==null)return canonical;
  /* Fixed bases come from our own host integrations, unlike message/direct
     setters. Keep downloaded Workbench builds usable without widening the
     externally supplied link-base protocols beyond HTTP(S). */
  if(typeof base!=='string' || /[\s"]/.test(base) || !win.location || win.location.protocol!=='file:')return null;
  try{
    var parsed=new URL(base);
    return parsed.protocol==='file:' && !/[\s"]/.test(parsed.href)?parsed.href:null;
  }catch(ex){return null;}
}

function wireDeepLinks(ctl, win, preservedHash, options){
  /* preservedHash (optional): raw "k=v&k=v" text kept at the FRONT of
     every hash this channel writes and of every copied link — the embed
     mode passes "embed=<ref>[&sk=<skin>]" so reloads and links keep the
     embedded view. parseHash ignores the keys, so state handling is
     unaffected. */
  options=options || {};
  var manageHistory=options.history!==false;
  var suppress = false;
  var linkBase = options.linkBase==null?null:fixedDeepLinkBase(options.linkBase,win);
  if(options.linkBase!=null && linkBase===null)throw new Error('Invalid deep-link base.');
  var linkBasePath = linkBase===null?null:'fixed';
  var mirrorSource = null;
  var mirrorOrigin = null;
  var fragmentState = {tabBlock:null, tab:null, diagramSection:null,
                       cardSection:null, row:null};
  function receiveLinkBaseMessage(event){
    if (!event || !event.data || event.data.type !== 'dv_linkbase') return false;
    /* Only the actual iframe parent may open this channel. The first accepted
       message pins both its WindowProxy and origin; navigation updates from
       that pair are allowed, while every other sender/origin is ignored. */
    if (event.source !== win.parent) return false;
    if (linkBasePath === 'direct' || linkBasePath === 'fixed') return false;
    if (linkBasePath === 'message' &&
        (event.source !== mirrorSource || event.origin !== mirrorOrigin)) return false;
    if (typeof event.origin !== 'string' || !event.origin || event.origin === '*')
      return false;
    var canonical = canonicalLinkBase(event.data.base);
    if (canonical === null) return false;
    if (linkBasePath === null){
      linkBasePath = 'message';
      mirrorSource = event.source;
      mirrorOrigin = event.origin;
    }
    linkBase = canonical;
    return true;
  }
  function setLinkBase(base){
    if(linkBasePath==='fixed')return false;
    var canonical = canonicalLinkBase(base);
    if (canonical === null) return false;
    /* Direct calls are same-origin privileged and take precedence: they may
       replace a message registration, then lock out all later messages.
       Repeated direct calls may still update the base. */
    linkBasePath = 'direct';
    linkBase = canonical;
    mirrorSource = win.parent;
    mirrorOrigin = win.location.origin;
    return true;
  }
  var releaseSetLinkBase=linkBasePath==='fixed'?function(){}:registerDeepLinkBaseSetter(win,setLinkBase);
  function section(number){
    for (var i = 0; i < ctl.sections.length; i++)
      if (ctl.sections[i].number === number) return ctl.sections[i];
    return null;
  }
  function sectionByReference(ref){
    if (ref == null) return null;
    var key = String(ref), i;
    for (i = 0; i < ctl.sections.length; i++)
      if (String(ctl.sections[i].reference) === key) return ctl.sections[i];
    for(i=0;i<ctl.sections.length;i++)if(ctl.sections[i].aliases && ctl.sections[i].aliases.indexOf(key)>=0)return ctl.sections[i];
    var index = oneBasedIndex(key, ctl.sections.length);
    if (index < 0) return null;
    return section(index + 1);
  }
  function listedSectionRefs(value){
    if (value == null) return [];
    return String(value).split(',').filter(function(ref){ return ref.length > 0; });
  }
  function tabBlock(number){
    for (var i = 0; i < ctl.tabBlocks.length; i++)
      if (ctl.tabBlocks[i].index === number) return ctl.tabBlocks[i];
    return null;
  }
  function selectRoute(target){
    if (target.tabBlock != null){
      var tb = tabBlock(target.tabBlock);
      if (tb && target.tab != null) tb.select(target.tab, false, false);
    }
  }
  function activeStepper(){
    if(ctl.details && ctl.details.activeStepper())return ctl.details.activeStepper();
    var active = fragmentState.diagramSection != null ? section(fragmentState.diagramSection) :
                 (ctl.activeTarget && ctl.activeTarget.section ? section(ctl.activeTarget.section) : null);
    if (active && active.stepper) return active.stepper;
    if (!ctl.tabBlocks.length) return ctl.steppers.length ? ctl.steppers[0].stepper : null;
    var tb = ctl.activeTarget && ctl.activeTarget.tabBlock ? tabBlock(ctl.activeTarget.tabBlock) : ctl.tabBlocks[0];
    var at = tb.active();
    for (var i = 0; i < ctl.steppers.length; i++)
      if (ctl.steppers[i].tabBlock === tb.index && ctl.steppers[i].tab === at)
        return ctl.steppers[i].stepper;
    return null;
  }
  function addCollapseDeviations(st){
    var collapsed = [], expanded = [];
    ctl.sections.forEach(function(sec){
      var prose = sec.prose;
      if (!prose || prose.collapsed === prose.defaultCollapsed) return;
      (prose.collapsed ? collapsed : expanded).push(String(sec.reference));
    });
    if (collapsed.length) st.x = collapsed.join(',');
    if (expanded.length) st.e = expanded.join(',');
    return st;
  }
  function applyCollapseState(st){
    ctl.sections.forEach(function(sec){
      if (sec.prose) setProseCollapsed(sec.prose, sec.prose.defaultCollapsed, false, win);
    });
    /* Expansion is applied last so a contradictory hand-written fragment has
       a deterministic result. Emitted fragments never contain both states. */
    listedSectionRefs(st.x).forEach(function(ref){
      var sec = sectionByReference(ref);
      if (sec && sec.prose) setProseCollapsed(sec.prose, true, false, win);
    });
    listedSectionRefs(st.e).forEach(function(ref){
      var sec = sectionByReference(ref);
      if (sec && sec.prose) setProseCollapsed(sec.prose, false, false, win);
    });
  }
  function tabHash(tb, index){
    return buildHash(addCollapseDeviations({b:tb.index > 1 ? String(tb.index) : null,
                                            t:tabReference(tb.slugs, index)}));
  }
  function cloneState(state){
    return {tabBlock:state.tabBlock, tab:state.tab,
            diagramSection:state.diagramSection,
            cardSection:state.cardSection, cardIndex:state.cardIndex, row:state.row};
  }
  function linkedView(sec){
    var selected=sec && ctl.views && ctl.views.current(sec);
    return selected && (!selected.legacy || !selected.legacyLayout) ? selected.id : sec && sec.presentation && sec.presentation.viewId ? sec.presentation.viewId() : sec && sec.hasDiagram ? 'flow' : selected && selected.id;
  }
  function stateHash(state){
    var st = {};
    if (state.tabBlock != null && state.tab != null){
      var tb = tabBlock(state.tabBlock);
      if (tb){
        st.b = tb.index > 1 ? String(tb.index) : null;
        st.t = tabReference(tb.slugs, state.tab);
      }
    }
    if (state.diagramSection != null){
      var diagramSec = section(state.diagramSection);
      if(diagramSec)st.d=String(diagramSec.reference);
      if(diagramSec)st.v=linkedView(diagramSec);
      if (diagramSec && diagramSec.stepper){
        st.m = diagramSec.stepper.mode();
        if (diagramSec.stepper.paths && diagramSec.stepper.paths().length > 1) st.p = diagramSec.stepper.path();
        if (st.m === 'step'){
          var cur = diagramSec.stepper.current();
          st.s = stepReference(diagramSec.stepper.ids(), cur.n);
        }
      }
    }
    if (state.cardSection != null){
      var cardSec = section(state.cardSection);
      if (cardSec && cardSec.contractCard){
        st.c = String(cardSec.reference);
        var card=cardSec.contractCards && cardSec.contractCards[state.cardIndex || 0];
        if(card && card.getAttribute('data-contract-ref')!=='legacy')st.ct=card.getAttribute('data-contract-ref');
        if (state.row != null) st.r = String(state.row + 1);
      }
    }
    if(ctl.details && ctl.details.snapshot())st.q=JSON.stringify(ctl.details.snapshot());
    return buildHash(addCollapseDeviations(st));
  }
  function currentHash(){ return stateHash(fragmentState); }
  function syncChangedTarget(){
    var target = ctl.activeTarget || {kind:'page'};
    if (target.kind === 'diagram'){
      if(ctl.handoffHistoryPush)fragmentState={tabBlock:null,tab:null,diagramSection:null,cardSection:null,row:null};
      fragmentState.diagramSection = target.section;
      var targetSection=section(target.section);
      if(targetSection){fragmentState.tabBlock=targetSection.tabBlock;fragmentState.tab=targetSection.tab;}
    } else if (target.kind === 'tab'){
      fragmentState = {tabBlock:target.tabBlock, tab:target.tab,
                       diagramSection:null, cardSection:null, row:null};
    } else if ((target.kind==='card' || target.kind==='row') && Object.prototype.hasOwnProperty.call(target,'diagramSection')){
      // A contract route may also carry a diagram View/step. Restoring that
      // route after transient tour probes must restore both destinations.
      fragmentState.diagramSection=target.diagramSection;
    }
  }
  function withPreserved(h){
    if (!preservedHash) return h;
    var rest = String(h || '').replace(/^#/, '');
    return '#' + preservedHash + (rest ? '&' + rest : '');
  }
  function write(){
    /* ctl.suppressFragmentWrites: the guided tour drives steppers for its
       demos and spotlights; those moves must never clobber a shared link's
       fragment. The tour restores the pre-tour state before clearing it. */
    /* Host-owned channels never mutate the address bar, so they may keep
       their copy state current even while normal fragment writes are muted. */
    if (suppress || ctl.views && ctl.views.updating() || (manageHistory && ctl.suppressFragmentWrites)) return;
    syncChangedTarget();
    if (fragmentState.row == null) clearRowTarget();
    var h = currentHash();
    if(!manageHistory)return h;
    try {
      var historyState=ctl.handoffs?Object.assign({},win.history.state,{dvHandoff:ctl.handoffs.historyState()}):null;
      win.history[ctl.detailHistoryPush || ctl.handoffHistoryPush || ctl.viewHistoryPush ? 'pushState' : 'replaceState'](historyState, '',
        withPreserved(h) || win.location.pathname + win.location.search);
      /* Fragments may contain heading slugs derived from a company document.
         Do not disclose them to an arbitrary embedder: mirroring stays off
         until a valid link-base handshake identifies the host, then targets
         only that origin. A same-origin dvSetLinkBase call is trusted by the
         browser's same-origin policy and uses this page's own origin. */
      if (mirrorSource && typeof mirrorSource.postMessage === 'function')
        mirrorSource.postMessage({type:'dv_fragment', fragment:h.replace(/^#/, '')}, mirrorOrigin);
    } catch (ex) { /* sandboxed viewers may refuse; deep links just stay off */ }
    ctl.viewHistoryPush=false;
    ctl.detailHistoryPush=false;
    ctl.handoffHistoryPush=false;
  }
  function clearRowTarget(){
    var rows = ctl.view.querySelectorAll('.ctrow.dv-hash-target');
    for (var i = 0; i < rows.length; i++){
      rows[i].classList.remove('dv-hash-target');
      if (win.document.activeElement === rows[i] && typeof rows[i].blur === 'function') rows[i].blur();
    }
  }
  function apply(){
    var st = parseHash(win.location.hash);
    var target = resolveHashTarget(st, ctl.manifest);
    suppress = true;
    if(ctl.details)ctl.details.close(true);
    clearRowTarget();
    /* Collapse affects document height, so restore it before routing and,
       critically, before the resolved target is scrolled into view. */
    applyCollapseState(st);
    selectRoute(target);
    var targetEl = null;
    var diagramTarget = target.diagram;
    if (diagramTarget){
      var diagramSec = section(diagramTarget.section), sp = diagramSec && diagramSec.stepper;
      if(ctl.handoffs && diagramSec && ctl.view.querySelector('.dv-embed-target'))
        ctl.sections.forEach(function(rec){rec.sectionEl.classList.toggle('dv-embed-target',rec===diagramSec);});
      var owner=ctl.views && ctl.views.owner(diagramSec),presentation=diagramSec && diagramSec.presentation;
      var record=owner && owner.records.find(function(r){return r.runtime===diagramSec;}),openingView=record && sectionViewDefault(owner,record,owner.views);var opening=openingView && openingView.id;
      var eligible=!ctl.views || ctl.views.ensure(diagramSec,st.v || opening,true);
      if(!eligible && ctl.views)eligible=ctl.views.ensure(diagramSec,opening,true) || ctl.views.ensure(diagramSec,undefined,true);
      if(ctl.details && diagramSec && eligible)ctl.details.showSection(diagramSec.reference);
      // Restore the view before its path/step: selecting a view installs its
      // visible-stop filter. Stale IDs (and old links without v) use the default.
      if(!ctl.views && presentation && presentation.setView){
        if(st.v == null || !presentation.setView(st.v))presentation.setView(presentation.defaultView());
      }
      if (sp && sp.selectPath) sp.selectPath(st.p || sp.paths()[0].id);
      if (sp && diagramTarget.mode === 'step'){
        sp.enterStep(false);
        var pathStep = sp.stepIndexOf(st.s);
        if (pathStep >= 0) sp.jump(pathStep);
      } else if (sp && diagramTarget.mode === 'ambient') sp.enterAmbient();
      targetEl = sp ? (sp.scrollTargetEl || sp.sectionEl) : diagramSec && diagramSec.sectionEl;
    }
    var cardTarget = target.card;
    if (cardTarget){
      var cardSec = section(cardTarget.section);
      if(!diagramTarget && cardSec && ctl.views)ctl.views.ensure(cardSec,undefined,true);
      var selectedCard=cardSec && (cardSec.contractCards ? cardSec.contractCards[cardTarget.cardIndex || 0] : cardSec.contractCard);
      var selectedRows=selectedCard?Array.prototype.slice.call(selectedCard.querySelectorAll('.ctrow')):[];
      targetEl = selectedCard;
      if (cardTarget.kind === 'row' && selectedRows[cardTarget.row]){
        var row = selectedRows[cardTarget.row];
        row.classList.add('dv-hash-target');
        targetEl = row;
        if (typeof row.focus === 'function'){
          try { row.focus({preventScroll:true}); } catch (ex) { row.focus(); }
        }
      }
    } else if (!diagramTarget && target.kind === 'tab'){
      var targetTabs = tabBlock(target.tabBlock);
      targetEl = targetTabs && targetTabs.buttons[target.tab];
    }
    fragmentState = {
      tabBlock:target.explicitTab ? target.explicitTab.tabBlock : null,
      tab:target.explicitTab ? target.explicitTab.tab : null,
      diagramSection:diagramTarget ? diagramTarget.section : null,
      cardSection:cardTarget ? cardTarget.section : null,
      cardIndex:cardTarget ? cardTarget.cardIndex : null,
      row:cardTarget && cardTarget.kind === 'row' ? cardTarget.row : null
    };
    if (cardTarget)
      ctl.activeTarget = {kind:cardTarget.kind, section:cardTarget.section, row:cardTarget.row, diagramSection:diagramTarget ? diagramTarget.section : null};
    else if (diagramTarget)
      ctl.activeTarget = {kind:'diagram', section:diagramTarget.section};
    else if (target.kind === 'tab')
      ctl.activeTarget = {kind:'tab', tabBlock:target.tabBlock, tab:target.tab};
    else ctl.activeTarget = {kind:'page'};
    if(ctl.details && st.q){try{ctl.details.restore(JSON.parse(st.q));}catch(_) {/* stale drill target leaves its valid ancestor visible */}}
    if(ctl.handoffs)ctl.handoffs.restoreHistory(win.history.state && win.history.state.dvHandoff,diagramTarget && section(diagramTarget.section));
    ctl.viewHistoryPush=false;
    ctl.detailHistoryPush=false;
    if (targetEl && typeof targetEl.scrollIntoView === 'function'){
      targetEl.scrollIntoView({block: 'start', behavior: 'instant'});
    }
    suppress = false;
    write();
  }
  function fullURL(hash){
    if (linkBase !== null) return composeLinkURL(linkBase, hash);
    var href = String(win.location.href || '');
    var base = href ? href.split('#')[0] : (win.location.pathname + win.location.search);
    return base + withPreserved(hash);
  }
  function bindCopy(button, hashFn){
    bindCopyControl(win, button, function(){ return fullURL(hashFn()); });
  }
  /* Standalone embed chips keep the raw page address because #embed works on
     that page, not a wrapping shell. Hosted renderers instead expose the
     chapter as a normal, restorable chain link on their canonical base. */
  ctl.sections.forEach(function(sec){
    var embedBtn = sec.sectionEl && sec.sectionEl.querySelector ?
      sec.sectionEl.querySelector('.embedcopy') : null;
    if (embedBtn){
      if(!manageHistory){
        bindCopy(embedBtn,function(){
          var state=cloneState(fragmentState);state.diagramSection=sec.number;
          return '#embed='+encodeURIComponent(String(sec.reference))+'&'+stateHash(state).replace(/^#/,'');
        });
      }else bindCopyControl(win, embedBtn, function(){
        var view=linkedView(sec);
        return win.location.href.split('#')[0] + '#embed=' + encodeURIComponent(String(sec.reference))+
          (view?'&v='+encodeURIComponent(view):'');
      });
    }
  });
  var initial = ctl.activeTarget || {kind:'page'};
  if (initial.kind === 'diagram') fragmentState.diagramSection = initial.section;
  else if (initial.kind === 'tab'){
    fragmentState.tabBlock = initial.tabBlock;
    fragmentState.tab = initial.tab;
  }
  ctl.sections.forEach(function(sec){
    if (sec.stepper) bindCopy(sec.stepper.copyButton, function(){
      var state = cloneState(fragmentState);
      state.diagramSection = sec.number;
      return stateHash(state);
    });
    (sec.contractCards || (sec.contractCard?[sec.contractCard]:[])).forEach(function(card,index){bindCopy(card.querySelector('.contractcopy'),
      function(){
        var state = cloneState(fragmentState);
        state.cardSection = sec.number;
        state.cardIndex = index;
        state.row = null;
        return stateHash(state);
      });});
  });
  ctl.tabBlocks.forEach(function(tb){
    tb.copyButtons.forEach(function(button, i){
      bindCopy(button, function(){ return tabHash(tb, i); });
    });
  });
  ctl.bindDetailCopy=function(button){bindCopy(button,currentHash);};
  var priorChange=ctl.onChange,priorActiveStepper=ctl.activeStepper;
  function linkedChange(){write();if(priorChange)priorChange.apply(ctl,arguments);}
  ctl.onChange = linkedChange;
  ctl.activeStepper = activeStepper;
  if(manageHistory)win.addEventListener('hashchange', apply);
  var initialState=parseHash(win.location.hash),hasInitialTarget=Object.keys(initialState).some(function(key){return initialState[key]!=null;});
  // An explicit route owns its initial scroll. Otherwise browser reload
  // restoration can overwrite the routed card position after apply() and
  // switch the passive navigation context to an unrelated section.
  var previousScrollRestoration=null;
  if(manageHistory && hasInitialTarget && win.history && 'scrollRestoration' in win.history){previousScrollRestoration=win.history.scrollRestoration;win.history.scrollRestoration='manual';}
  ctl.viewHistoryPush=false;
  if(win.location.hash && (manageHistory || options.restoreHash!==false && hasInitialTarget))apply();else write();
  ctl.sections.forEach(function(rec){if(rec.follow)rec.follow.cancel();});
  return {receiveLinkBaseMessage:receiveLinkBaseMessage,currentURL:function(){return fullURL(currentHash());},destroy:function(){
    if(previousScrollRestoration!==null && win.history.scrollRestoration==='manual')win.history.scrollRestoration=previousScrollRestoration;
    if(manageHistory)win.removeEventListener('hashchange',apply);
    if(ctl.onChange===linkedChange)ctl.onChange=priorChange;
    ctl.activeStepper=priorActiveStepper;
    releaseSetLinkBase();
  }};
}

/* Reader utilities stay after the navigation spacer, never over its fixed bar. */
function readerPageActions(view,ctl){
  var actions=view.querySelector(':scope > .reader-page-actions');
  if(actions)return actions;
  actions=view.ownerDocument.createElement('div');actions.className='reader-page-actions';
  var spacer=view.querySelector(':scope > .document-navigation-space');
  view.insertBefore(actions,spacer?spacer.nextSibling:view.firstChild);
  if(ctl && typeof ResizeObserver!=='undefined'){
    ctl.readerActionsSize=new ResizeObserver(function(){
      if(ctl.destroyed)return;
      ctl.sections.forEach(function(rec){if(rec.viewport && rec.viewport.refreshChrome)rec.viewport.refreshChrome();});
    });
    ctl.readerActionsSize.observe(actions);
  }
  return actions;
}

/* ---------------- presenter mode (C1): fullscreen + keyboard ---------------- */
function wirePresenter(ctl, view, win){
  var doc = win.document;
  var btn = doc.createElement('button');
  btn.className = 'tbtn presentbtn';
  readerPageActions(view,ctl).appendChild(btn);
  function label(on){
    btn.textContent = on ? 'Exit' : 'Present';
    btn.title = on ? 'Exit full screen' : 'Present full screen';
    btn.setAttribute('aria-label', btn.title);
  }
  label(false);
  function presenting(){ return doc.body.classList.contains('presenting'); }
  function enter(){
    doc.body.classList.add('presenting');
    label(true);
    var root = doc.documentElement;
    if (root.requestFullscreen) root.requestFullscreen().catch(function(){});
  }
  function exit(){
    doc.body.classList.remove('presenting');
    label(false);
    if (doc.fullscreenElement && doc.exitFullscreen) doc.exitFullscreen().catch(function(){});
  }
  btn.addEventListener('click', function(){ presenting() ? exit() : enter(); });
  function fullscreenChange(){
    if (!doc.fullscreenElement && presenting()){
      doc.body.classList.remove('presenting');
      label(false);
    }
  }
  doc.addEventListener('fullscreenchange', fullscreenChange);
  function stepKey(sp, ev){
    if (!sp) return;
    if (sp.mode() !== 'step') sp.enterStep(false);
    if (ev.key === ' ') sp.toggleAuto();
    else sp.advance(sp.current().n + (ev.key === 'ArrowRight' ? 1 : -1));
    ev.preventDefault();
  }
  /* Outside Present, step keys belong to a focused diagram section. Controls
     with their own keys and pannable boards (Explore or overflowing)
     keep native behaviour; elsewhere the page scrolls as usual. */
  function focusedStepper(ev){
    var target = ev.target;
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !target || !target.closest) return null;
    if (target.closest('input,textarea,select,button,a[href],summary,[contenteditable]:not([contenteditable="false"]),[role="tab"],[role="slider"],[role="button"],[role="menuitem"],[role="menuitemradio"],[role="option"],.prose-code')) return null;
    var board = target.closest('.board');
    // Fresh content fitting also uses board-zoomed for its screen geometry;
    // that alone does not make an overview pannable.
    if (board && (board.classList.contains('explore-board') || board.scrollHeight > board.clientHeight + 1 ||
                  board.scrollWidth > board.clientWidth + 1)) return null;
    var section = target.closest('.doc-sec');
    var rec = section && ctl.sections.find(function(r){ return r.sectionEl === section; });
    return rec && rec.stepper && !section.hidden ? rec.stepper : null;
  }
  function keydown(ev){
    var stepping = ev.key === 'ArrowRight' || ev.key === 'ArrowLeft' || ev.key === ' ';
    if (!presenting()){
      if (stepping) stepKey(focusedStepper(ev), ev);
      return;
    }
    if (ev.key !== 'Escape' && ev.target && ev.target.closest && ev.target.closest('.prose-code')) return;
    var sp = ctl.activeStepper ? ctl.activeStepper() : null;
    if (stepping){
      stepKey(sp, ev);
    } else if (/^[1-9]$/.test(ev.key) && ctl.tabBlock){
      var ti = parseInt(ev.key, 10) - 1;
      if (ti < ctl.tabBlock.count){ ctl.tabBlock.select(ti, false); ev.preventDefault(); }
    } else if (ev.key === 'Escape'){
      exit();
    }
  }
  doc.addEventListener('keydown', keydown);
  /* A board edit re-renders the page and wires a new presenter (#828). */
  return {destroy: function(){
    doc.removeEventListener('keydown', keydown);doc.removeEventListener('fullscreenchange', fullscreenChange);
    if (btn.parentNode) btn.parentNode.removeChild(btn);
  }};
}
