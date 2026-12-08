/* Owns authored selection and temporary board gestures for one builder. Source
   publication remains a session transaction; renderer lifetime belongs to boot. */
function createBuilderInteractions(opts){
  var life=createWorkbenchLifetime(),document=opts.document,window=opts.window,view=opts.view,src=opts.src,session=opts.session;
  var guide=opts.guide,targetLabel=opts.targetLabel,buildRow=targetLabel?targetLabel.closest('.buildrow'):null,addModeExit=opts.addModeExit;
  var inspector=opts.inspector;
  function parseEditor(){return session.snapshot();}
  function applyPlan(plan,options,snapshot){return opts.apply(plan,options,snapshot);}
  function selectRange(range,force){return opts.selectRange(range,force);}
  function renderInspector(){return inspector.render();}
  function renderMultiInspector(){return inspector.renderMulti(multiSel);}
  function retireInspector(){return inspector.retire();}
  function inspectorMessage(message,keepTool){return inspector.message(message,keepTool);}
  function formError(message){return inspector.error(message);}
  function commitCascade(plan,options){return inspector.transact(plan,options);}
  function panelEditorForCard(card){return inspector.panelForCard(card);}
  function panelEditorForTarget(target){return inspector.panelForTarget(target);}
  function inDetailPreview(el){return !!(el && el.closest && el.closest('[data-dv-detail-preview]'));}
  var selectedEl=null,clipboardHomeTarget=null;
  var curveEditor=createEdgeCurveEditor({view:view,document:document,window:window,src:src,session:session,
    disabled:function(){return !!(addToStep || connect || multiSel && multiSel.length>1 || opts.isActive && !opts.isActive());},
    message:inspectorMessage,pause:pausePreview,
    select:function(el,section,index){clearMultiSelect();selectTarget({el:el,section:section,kind:'edge',index:index},false,true);},
    commit:function(plan,snapshot,section,index){
      if(!session.accept(plan,{snapshot:snapshot,beforePublish:clearMultiSelect}))return;
      session.target={section:section,kind:'edge',index:index};rehighlight();renderInspector();
    }});
  life.own(function(){curveEditor.destroy();});
  var metricsCardEditor=createTelemetryCardLayoutEditor({view:view,window:window,src:src,session:session,
    disabled:function(){return !!(addToStep || connect) || opts.isActive && !opts.isActive();},message:inspectorMessage,pause:pausePreview,
    select:function(card,target,event){
      target=Object.assign({},target,{el:card.ownerSVGElement.querySelector('path.edge[data-dv-edge="'+target.index+'"]')});
      if(event && (event.shiftKey || event.ctrlKey || event.metaKey)){toggleMultiSelect(target);return;}
      clearMultiSelect();selectTarget(target,false,true);
    },
    commit:function(plan,snapshot,target){if(!session.accept(plan,{snapshot:snapshot,beforePublish:clearMultiSelect}))return;session.target=target;rehighlight();renderInspector();}
  });
  life.own(function(){metricsCardEditor.destroy();});
  var textEditor=createTextBoxEditor({view:view,document:document,window:window,src:src,session:session,
    disabled:function(){return !!(addToStep || connect) || opts.isActive && !opts.isActive();},pause:pausePreview,targetFromEvent:targetFromEvent,
    commit:function(plan,snapshot,target,nextTarget){
      if(plan.error){inspectorMessage(plan.error);return;}
      if(!session.accept(plan,{snapshot:snapshot,beforePublish:clearMultiSelect}))return;
      // Resolve the clicked authored identity after publication; its old DOM was retired.
      var nextEl=nextTarget && findTargetEl(nextTarget);
      if(nextEl){selectTarget(Object.assign({},nextTarget,{el:nextEl}),false,true);return;}
      session.target=target;rehighlight();renderInspector();
    }});
  life.own(function(){textEditor.destroy();});

  var inlineEditor=createInlineTextEditor({view:view,document:document,window:window,src:src,session:session,documentTitle:document.getElementById('workbench-editor-title'),
    disabled:function(){return !!(addToStep || connect) || opts.isActive && !opts.isActive();},pause:pausePreview,targetFromEvent:targetFromEvent,findTargetEl:findTargetEl,
    currentStep:function(el){return currentStepTarget(el.closest('.stepline'));},
    tabTarget:function(el){
      var nav=el.closest('.explore-navigation[data-navigation-section]'),ctl=opts.ctl && opts.ctl(),number=nav && Number(nav.getAttribute('data-navigation-section'));
      var rec=ctl && ctl.sections.find(function(r){return r.number===number;}),owner=rec && ctl.views && ctl.views.owner(rec);
      var block=owner && owner.tabBlock && ctl.tabBlocks[owner.tabBlock-1],button=block && block.buttons[owner.tab],match=button && /^tab-(\d+)-(\d+)$/.exec(button.id || '');
      return match?{kind:'tab',block:Number(match[1]),tab:Number(match[2])}:null;
    },
    viewTarget:function(el){
      var nav=el.closest('.explore-navigation[data-navigation-section]'),ctl=opts.ctl && opts.ctl(),number=nav && Number(nav.getAttribute('data-navigation-section'));
      var rec=ctl && ctl.sections.find(function(r){return r.number===number;}),definition=rec && ctl.views && ctl.views.current(rec),id=el.getAttribute('data-tab-view');
      return definition && definition.id===id?{kind:'view',section:number-1,viewId:id}:null;
    },
    commit:function(plan,snapshot,target,nextTarget){
      if(target.kind==='view'){opts.renameView(target.section,target.viewId,plan.inlineValue);return;}
      if(plan.error){inspectorMessage(plan.error);return;}
      // Tab identity in the preview is its label. Preserve the shown tab by
      // position across this rename and its history replay, only when shown.
      function shown(){var el=findTargetEl(target);return !!(el && el.getAttribute('aria-selected')==='true');}
      function reactivate(wasShown){var el=wasShown && findTargetEl(target);if(el && el.getAttribute('aria-selected')!=='true')el.click();}
      var wasShown=target.kind==='tab' && shown(),hooks={snapshot:snapshot,beforePublish:clearMultiSelect};
      if(target.kind==='tab')hooks.history={kind:'source',notifyHistory:true,before:snapshot.text,after:plan.text,capture:function(){return session.text();},restore:function(value){
        var active=shown();if(!session.restoreHistoryText(value))return false;reactivate(active);return true;
      }};
      if(!session.accept(plan,hooks))return;
      reactivate(wasShown);
      if(target.kind==='path'){rehighlight();renderInspector();return;}
      // Resolve the clicked authored identity after publication; its old DOM was retired.
      var nextEl=nextTarget && findTargetEl(nextTarget);
      if(nextEl){selectTarget(Object.assign({},nextTarget,{el:nextEl}),false,true);return;}
      session.target=target;rehighlight();renderInspector();
    }});
  life.own(function(){inlineEditor.destroy();});
  /* Rename opens the connection label editor over its label, or from the arrow
     when it has no label yet. */
  function renameEdge(target){
    var path=findTargetEl({kind:'edge',section:target.section,index:target.index}),svg=path && path.ownerSVGElement;
    if(svg)inlineEditor.open(svg.querySelector('text.lbl[data-dv-edge="'+target.index+'"]') || path,true);
  }
  function selectionChanged(){if(opts.workspace && opts.workspace.selectionChanged)opts.workspace.selectionChanged();if(opts.selectionChanged)opts.selectionChanged();if(spatial)spatial.sync();}
  function setSelected(el){
    if (selectedEl) selectedEl.classList.remove('dv-sel');
    selectedEl = el || null;
    if (selectedEl) selectedEl.classList.add('dv-sel');
    curveEditor.refresh(selectedEl);
    textEditor.refresh(selectedEl);
    selectionChanged();
  }

  function updateTargetLabel(raw){
    opts.refreshInsertion();
    if (!targetLabel) return;
    if (addToStep){ addToStepStatus(); return; } /* armed mode owns the label */
    var desc = builderInsertTargetText(raw || {}, session.insertSection);
    targetLabel.textContent = (desc || 'into section ' + (session.insertSection + 1)) +
      ' — click a section to retarget';
    markInsertTarget();
  }
  function markInsertTarget(){
    /* frame the section inserts land in, on the board */
    var prev = view.querySelectorAll('.doc-sec.dv-inserttarget');
    for (var i = 0; i < prev.length; i++) prev[i].classList.remove('dv-inserttarget');
    var tags = view.querySelectorAll('.dv-inserttarget-tag');
    for (var j = 0; j < tags.length; j++) tags[j].remove();
    var el = view.querySelector('.doc-sec[data-dv-section="' + session.insertSection + '"]');
    if (!el) return;
    el.classList.add('dv-inserttarget');
    /* a real element, so its tooltip can be hovered */
    var tag = document.createElement('span');
    tag.className = 'dv-inserttarget-tag';
    tag.textContent = 'Adding here';
    tag.title = 'New items from Add go into this section. Click another section to add there instead.';
    el.appendChild(tag);
  }


  /* ---- board highlight by stable identity, re-applied after renders ---- */
  function cssQuote(s){
    /* node ids come from the spec and may hold quotes/backslashes */
    if (window.CSS && CSS.escape) return CSS.escape(String(s));
    return String(s).replace(/[^A-Za-z0-9_-]/g, '\\$&');
  }
  function findTargetEl(t){
    if (!t || t.kind === 'document' || t.kind === 'board') return null;
    if (t.kind === 'tab') return document.getElementById('tab-' + t.block + '-' + t.tab);
    var secEl = view.querySelector('.doc-sec[data-dv-section="' + t.section + '"]');
    if (!secEl) return null;
    if(t.kind==='panel' && t.id){var panel=Array.from(secEl.querySelectorAll('.explore-canvas-objects [data-explore-panel]')).find(function(el){return el.getAttribute('data-explore-panel')===t.id;});if(panel)return panel;}
    if (t.kind === 'section') return secEl;
    if (t.kind === 'prose') return secEl.querySelector('[data-explore-content="prose"]') || secEl.querySelector('.sec-prose');
    if (t.kind === 'step-controls') return secEl.querySelector('.explore-player[data-explore-layout="' + cssQuote(t.layoutId) + '"]') || secEl.querySelector('.termbar');
    if (t.kind === 'step'){
      /* prefer the numbered coin; edgeless steps (or steps hidden by
         the current path/view) have no coin — fall back to their chip */
      var coin = secEl.querySelector('[data-dv-step="' + t.index + '"]');
      if (coin) return coin;
      var chipsBox = secEl.querySelector('.schips');
      var sp = stepperFor(t.section), pathId = t.pathId || (sp && sp.path && sp.path());
      return chipsBox && ((pathId && chipsBox.querySelector('[data-step-path="' + cssQuote(pathId) + '"][data-step-source="' + t.index + '"]')) ||
        chipsBox.querySelector('[data-step-source="' + t.index + '"]'));
    }
    var sel = t.kind === 'node' ? '[data-dv-node="' + cssQuote(t.id) + '"]' :
              t.kind === 'group' ? '.grp[data-dv-group="' + cssQuote(t.id) + '"]' :
              t.kind === 'edge' ? 'path.edge[data-dv-edge="' + t.index + '"]' :
              t.kind === 'step' ? '[data-dv-step="' + t.index + '"]' :
              t.kind === 'bullet' ? '[data-dv-bullet-path="' + (builderBulletIndices(t) || []).join('.') + '"]' :
              t.kind === 'para' ? '[data-dv-para="' + t.index + '"]' :
              t.kind === 'contract' ? '[data-dv-contract="'+cssQuote(t.card==null?'legacy':t.card)+'"]' :
              t.kind === 'crow' ? '[data-dv-contract="'+cssQuote(t.card==null?'legacy':t.card)+'"] [data-dv-crow="' + t.index + '"]' :
                                  '[data-dv-panel="' + t.index + '"]';
    try { return secEl.querySelector(sel); } catch (ex){ return null; }
  }
  function rehighlight(){ setSelected(findTargetEl(session.target));inlineEditor.decorate(); }

  /* ---- board markers for the selected step's members ---- */
  function clearStepMarkers(){
    Array.prototype.forEach.call(view.querySelectorAll('.dv-instep'), function(el){
      el.classList.remove('dv-instep');
    });
  }
  function stepperFor(sectionOrdinal){
    var ctl = opts.ctl ? opts.ctl() : null;
    if (!ctl || !ctl.sections) return null;
    var rec = null;
    ctl.sections.forEach(function(s){ if (!rec && s.number === sectionOrdinal + 1) rec = s; });
    return rec ? rec.stepper : null;
  }
  /* The step a caption line is showing: its section's current step chip names
     the source step, in Standard and Explore alike. */
  function currentStepTarget(line){
    var lineSec = line && line.closest('.doc-sec');
    var chipsBox = lineSec && lineSec.querySelector('.schips');
    if (!lineSec || !chipsBox || !lineSec.hasAttribute('data-dv-section')) return null;
    var cur = -1, currentChip = null;
    Array.prototype.forEach.call(chipsBox.querySelectorAll('.schip'), function(c){
      if (cur < 0 && c.getAttribute('aria-current') === 'true'){
        cur = Number(c.getAttribute('data-step-source')); currentChip = c;
      }
    });
    if (cur < 0) return null;
    return {section: parseInt(lineSec.getAttribute('data-dv-section'), 10),
            kind: 'step', index: cur, el: currentChip};
  }
  function pausePreview(){
    var ctl = opts.ctl ? opts.ctl() : null;
    ((ctl && ctl.sections) || []).forEach(function(rec){
      if (rec.stepper && rec.stepper.pause) rec.stepper.pause();
    });
  }
  var pathReorder=createBuilderPathReorder({view:view,document:document,window:window,src:src,session:session,isActive:opts.isActive,
    disabled:function(){return !!(addToStep || connect || drag || rowDrag || nodeDrag || groupDrag || spatial && spatial.busy());},
    pause:pausePreview,message:inspectorMessage,apply:function(plan,options,snapshot){return applyPlan(plan,options,snapshot);}});
  life.own(function(){pathReorder.destroy();});
  life.listen(src,'focusin', pausePreview);
  life.listen(src,'input', pausePreview);
  if (guide) life.listen(guide,'focusin', pausePreview);
  function syncBoardToSelectedStep(){
    /* selecting a step means SEEING that step: put the board in step
       view at that index — and keep it there across the builder's own
       re-renders, which otherwise reopen the diagram's default
       (usually ambient) view */
    var t = session.target;
    if (!t || t.kind !== 'step') return;
    var stepper = stepperFor(t.section);
    if (!stepper) return;
    if (stepper.pause) stepper.pause();
    if (stepper.mode() !== 'step') stepper.enterStep(false);
    if (stepper.jumpSource) stepper.jumpSource(t.index,t.pathId);
    else if (stepper.current().n !== t.index) stepper.jump(t.index);
  }
  function applyStepMarkers(){
    clearStepMarkers();
    var t = session.target;
    if (!t || t.kind !== 'step') return;
    var parsed = parseEditor();
    if (parsed.error) return;
    // Imported edges occupy resolved render indices and need the same outline
    // and halo markers as consumer-owned members of this authored step.
    var resolved;try{resolved=session.resolve?session.resolve(parsed.raw):parsed.raw;}catch(ex){return;}
    var got = builderStepAt(resolved, t.section, t.index);
    var secEl = view.querySelector('.doc-sec[data-dv-section="' + t.section + '"]');
    if (!got || !secEl) return;
    var keyToIdx = Object.create(null);
    (got.d.edges || []).forEach(function(e, i){
      var k = builderEdgeKey(e);
      if (!(k in keyToIdx)) keyToIdx[k] = i;
    });
    builderStepHops(got.st).forEach(function(k){
      if (!(k in keyToIdx)) return;
      /* mark the edge AND its halo twin — the halo carries the glow in
         every skin (terminal strips CSS filters, so a filter-based glow
         cannot be the marker) */
      var el = secEl.querySelector('path.edge[data-dv-edge="' + keyToIdx[k] + '"]');
      if (el) el.classList.add('dv-instep');
      var halo = secEl.querySelector('path.halo[data-dv-edge="' + keyToIdx[k] + '"]');
      if (halo) halo.classList.add('dv-instep');
    });
    (Array.isArray(got.st.nodes) ? got.st.nodes : []).forEach(function(id){
      var el = secEl.querySelector('[data-dv-node="' + cssQuote(id) + '"]');
      if (el) el.classList.add('dv-instep');
    });
    Object.keys(got.st.panels || {}).forEach(function(pid){
      var idx = -1;
      (got.d.panels || []).forEach(function(pn, i){ if (idx < 0 && pn && pn.id === pid) idx = i; });
      if (idx < 0) return;
      var el = secEl.querySelector('[data-dv-panel="' + idx + '"]');
      if (el) el.classList.add('dv-instep');
    });
  }


  function clipboardSelection(){
    if (multiSel.length > 1) return multiSel;
    if (clipboardHomeTarget && clipboardHomeTarget.text === session.text() && session.target &&
        session.target.kind === 'panel' && clipboardHomeTarget.target.section === session.target.section && clipboardHomeTarget.target.index === session.target.index)
      return [clipboardHomeTarget.target];
    return session.target ? [session.target] : [];
  }
  function homeClipboardSelect(target){clipboardHomeTarget={text:session.text(),target:target};selectionChanged();}
  function clipboardDestination(targets){
    var selected=targets && targets[0] || clipboardSelection()[0];
    return {section:selected ? selected.section : session.insertSection,index:selected && ['panel','home'].indexOf(selected.kind)>=0 ? selected.index : undefined};
  }

  function deletePlanFor(t, raw){
    return builderDeletePlan(session.text(), raw, t, session.resolve);
  }

  function deleteCurrent(){
    var t = session.target;
    if (!t) return;
    if (t.kind === 'group' && addToStep){
      formError('finish ADD TO STEP first (DONE or Esc) — delete is paused while the mode is armed');
      return;
    }
    commitCascade(function(raw){ return deletePlanFor(t, raw); },
      {after: function(plan){
        session.target = null; setSelected(null);
        if (t.kind === 'section') session.insertSection = 0;
        inspectorMessage(plan && plan.message ? plan.message + ' Undo restores it.' : t.kind + ' deleted — undo restores it');
      }});
  }

  /* ================= multi-select (shift/ctrl/cmd-click) ================= */
  var multiSel = [];
  function compatibleKinds(a,b){return (['node','panel'].indexOf(a)>=0 && ['node','panel'].indexOf(b)>=0) || a===b || (['node','edge'].indexOf(a)>=0 && ['node','edge'].indexOf(b)>=0);}
  function selectionEdgeKey(t){
    if(t.kind!=='edge')return undefined;
    var snap=parseEditor();if(snap.error || (snap.renderedText!=null && snap.renderedText!==snap.text))return undefined;
    try{var raw=session.resolve(snap.raw),rec=specSectionPaths(raw)[t.section],d=rec && specValueAt(raw,rec.diagram),edge=d && (d.edges || [])[t.index];return edge && builderEdgeKey(edge);}catch(ex){return undefined;}
  }
  function multiIdent(t){
    return t.section + '|' + t.kind + '|' + (t.card==null?'legacy':t.card) + '|' + ((t.kind === 'node' || t.kind==='panel' && t.id) ? t.id : t.kind==='bullet' ? (builderBulletIndices(t) || []).join('.') : t.index);
  }
  function clearMultiSelect(){
    multiSel.forEach(function(t){ if (t.el && t.el.classList) t.el.classList.remove('dv-sel'); });
    multiSel = [];
    selectionChanged();
  }
  function dropMultiUI(){
    if (guide) guide.hidden = true;
    retireInspector();
  }
  /* after a re-render the selected elements are new DOM: re-resolve each
     identity, drop the ones that no longer exist, re-ring the rest */
  function reapplyMultiSel(){
    if (!multiSel.length) return;
    multiSel = multiSel.filter(function(t){
      if(t.kind==='edge' && t.key!==selectionEdgeKey(t))return false;
      var el = findTargetEl(t);
      if (!el) return false;
      t.el = el;
      el.classList.add('dv-sel');
      return true;
    });
    if (!multiSel.length) dropMultiUI();
    else if(multiSel.length===1){
      var only=multiSel[0];clearMultiSelect();selectTarget(only,false,true);
    }
    else renderMultiInspector();
  }
  function toggleMultiSelect(target){
    if (BUILDER_MULTI_KINDS.indexOf(target.kind) < 0){
      inspectorMessage('multi-select supports nodes, edges, steps, panels, bullets, and contract rows');
      return;
    }
    if (multiSel.length && !compatibleKinds(multiSel[0].kind,target.kind)){
      inspectorMessage('multi-select holds ' + multiSel[0].kind + 's — Esc clears it, then start over');
      return;
    }
    /* a mismatched modifier-click against an existing SINGLE selection is
       refused the same way — it must leave that selection standing, never
       silently replace it */
    if (!multiSel.length && session.target && !compatibleKinds(session.target.kind,target.kind)){
      inspectorMessage('multi-select works within one kind — the current selection is a ' +
        session.target.kind + '; plain-click to switch');
      return;
    }
    /* a shift-click after a plain click grows the pair naturally: seed the
       set with the current single selection when the kinds match. The
       single-selection ring is dropped FIRST — the seed then re-rings the
       same element as a multi member. */
    var prev = session.target;
    session.target = null;
    setSelected(null);
    if (!multiSel.length && prev && compatibleKinds(prev.kind,target.kind) &&
        multiIdent(prev) !== multiIdent(target)){
      var seedEl = findTargetEl(prev);
      if (seedEl){
        multiSel.push({section: prev.section, kind: prev.kind,
                       id: prev.id, index: prev.index, key:selectionEdgeKey(prev), card:prev.card, bulletPath:prev.bulletPath, el: seedEl});
        seedEl.classList.add('dv-sel');
      }
    }
    var key = multiIdent(target), existing = -1;
    multiSel.forEach(function(t, i){ if (multiIdent(t) === key) existing = i; });
    if (existing >= 0){
      var gone = multiSel.splice(existing, 1)[0];
      if (gone.el && gone.el.classList) gone.el.classList.remove('dv-sel');
    } else {
      multiSel.push({section: target.section, kind: target.kind,
                     id: target.id, index: target.index, key:selectionEdgeKey(target), card:target.card, bulletPath:target.bulletPath, el: target.el});
      if (target.el && target.el.classList) target.el.classList.add('dv-sel');
    }
    if (!multiSel.length){ dropMultiUI(); return; }
    if (multiSel.length === 1){
      /* one left: collapse back to an ordinary single selection */
      var only = multiSel[0];
      clearMultiSelect();
      selectTarget({section: only.section, kind: only.kind, id: only.id,
                    index: only.index, card:only.card, bulletPath:only.bulletPath, el: only.el}, false, true);
      return;
    }
    selectionChanged();
    renderMultiInspector();
  }
  function bulkDeleteSelected(){
    var n = multiSel.length, kind = multiSel[0].kind;
    var plan = planBulkDelete(session.text(), multiSel, session.resolve);
    if (applyPlan(plan)){
      clearMultiSelect();
      inspectorMessage(n + ' ' + kind + (n > 1 ? 's' : '') + ' deleted — undo restores them');
    }
  }

  function selectSpatial(targets){
    if(targets.length)pausePreview();
    clearMultiSelect();setSelected(null);session.target=null;
    if(!targets.length){dropMultiUI();return;}
    if(targets.length===1){selectTarget(targets[0],false,true);return;}
    multiSel=targets;multiSel.forEach(function(t){t.el.classList.add('dv-sel');});
    session.insertSection=targets[0].section;selectionChanged();renderMultiInspector();
  }
  function inspectSelection(focus){
    if(!multiSel.length && !session.target)return false;
    if(opts.workspace)opts.workspace.showTool('inspect',{closeUtilities:true,focus:!!focus});
    if(multiSel.length)renderMultiInspector();else renderInspector();
    if(focus && guide){
      var field=guide.querySelector('input:not([type="hidden"]):not([disabled]),textarea:not([disabled]),select:not([disabled]),[contenteditable="true"]');
      if(field){field.focus({preventScroll:true});if(field.select && (field.tagName==='INPUT' || field.tagName==='TEXTAREA'))field.select();}
    }
    return true;
  }
  /* Reference actions apply in both Standard and Canvas. Resolve provenance at
     the gesture boundary, before the ordinary Canvas object-menu listener. */
  var referenceMenu=null,referenceMenuLife=null,referenceOpener=null;
  function closeReferenceMenu(focus){
    if(referenceMenuLife)referenceMenuLife.destroy();referenceMenuLife=null;
    if(referenceMenu)referenceMenu.remove();referenceMenu=null;
    var opener=referenceOpener;referenceOpener=null;
    if(focus && opener && opener.isConnected)opener.focus({preventScroll:true});
  }
  function referenceTarget(el){
    if(!el || !el.closest || inDetailPreview(el))return null;
    var sec=el.closest('.doc-sec[data-dv-section]'),s=parseEditor();
    if(!sec || s.error || s.renderedText!=null && s.renderedText!==s.text)return null;
    var section=Number(sec.getAttribute('data-dv-section')),resolved;
    try{resolved=session.resolve(s.raw);}catch(ex){return null;}
    var record=specSectionPaths(resolved)[section],diagram=record && specValueAt(resolved,record.diagram);
    var imports=(((diagram || {}).topologyProvenance || {}).imports || []).slice();
    var boundary=el.closest('.dv-topology-boundary'),member=el.closest('[data-dv-node],[data-dv-edge],[data-dv-group]'),kind,id,target;
    if(member){
      kind=member.hasAttribute('data-dv-node')?'node':member.hasAttribute('data-dv-edge')?'edge':'group';
      id=member.getAttribute('data-dv-'+kind);
      target={kind:kind,section:section,el:member};
      if(kind==='edge'){target.index=Number(id);var edge=(diagram.edges || [])[target.index];id=edge && builderEdgeKey(edge);target.key=id;}else target.id=id;
    }
    imports.sort(function(a,b){return b.as.split('::').length-a.as.split('::').length;});
    var imp=imports.find(function(value){return boundary?value.as===boundary.getAttribute('data-topology-import'):member && (value[kind==='node'?'nodes':kind==='edge'?'edges':'groups'] || []).includes(id);});
    if(!imp)return null;
    if(!target){target={kind:'node',id:imp.nodes[0],section:section};target.el=findTargetEl(target);}
    return {s:s,section:section,imp:imp,target:target,sec:sec,el:boundary && boundary.querySelector('.dv-topology-handle') || member};
  }
  function referenceURL(context,imp){
    try{
      var here=new URL(window.location.href),catalog=context && context.catalog;
      if(!catalog || catalog.version!==3 || new URL(context.catalogURL).href!==new URL('diagrams.json',here).href || !/^https?:$/.test(here.protocol))return null;
      if(!parseCanonLibrary(catalog).some(function(entry){return entry.id===imp.spec;}))return null;
      return canonDiagramURL(here.href,imp.spec);
    }catch(ex){return null;}
  }
  function openReferenceMenu(ev){
    if(opts.isActive && !opts.isActive() || addToStep || connect || nodeDrag || groupDrag || rowDrag || drag || coinDrag || pathReorder && pathReorder.busy())return;
    var ref=referenceTarget(ev.target);if(!ref)return;
    // A selected imported member participates in the ordinary multi-object
    // menu. Leave this event for spatial selection so actions can combine the
    // authored members while the provider-owned member remains read only.
    if(multiSel.length>1 && multiSel.some(function(t){
      return t.kind===ref.target.kind && t.section===ref.target.section &&
        (t.kind==='edge'?t.index===ref.target.index:t.id===ref.target.id);
    }))return;
    ev.preventDefault();ev.stopImmediatePropagation();closeReferenceMenu(false);if(spatial)spatial.clear();pausePreview();
    var context=session.topologyContext(),contextKey=JSON.stringify(context),url=referenceURL(context,ref.imp);
    function current(){var now=parseEditor();return !now.error && now.project===ref.s.project && now.text===ref.s.text && (now.renderedText==null || now.renderedText===now.text) && JSON.stringify(session.topologyContext())===contextKey && ref.el && ref.el.isConnected && (!opts.isActive || opts.isActive());}
    referenceMenu=document.createElement('div');referenceMenu.className='dv-object-menu dv-reference-menu';referenceMenu.setAttribute('popover','manual');referenceMenu.setAttribute('role','menu');referenceMenu.setAttribute('aria-label','Reference actions for '+ref.imp.as);
    referenceMenuLife=createWorkbenchLifetime();referenceOpener=ref.el.hasAttribute('tabindex')?ref.el:ref.sec.querySelector('.dv-topology-boundary[data-topology-import="'+cssQuote(ref.imp.as)+'"] .dv-topology-handle');
    function item(label,action,reason){
      var button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=label;button.tabIndex=-1;
      if(reason){button.setAttribute('aria-disabled','true');button.title=reason;var note=document.createElement('small');note.textContent=reason;button.appendChild(note);}
      referenceMenuLife.listen(button,'click',function(e){e.stopPropagation();if(reason)return;var valid=current();closeReferenceMenu(false);if(valid)action();});referenceMenu.appendChild(button);
    }
    var unavailable='This provider has no verified published link in this repository catalog.';
    item('Go to diagram',function(){window.open(url,'_blank','noopener,noreferrer');},url?null:unavailable);
    item('Inspect imported member',function(){selectSpatial([ref.target]);if(opts.workspace)opts.workspace.showTool('inspect',{closeUtilities:true});});
    // Renaming the invoked imported node edits only this consumer's display name.
    if(ref.target.kind==='node' && ref.el===ref.target.el && ref.el.matches('[data-dv-node]:not([data-dv-text-box])')){
      var renameCheck=planTopologyNodeOverride(ref.s.text,ref.s.raw,ref.section,ref.target.id,{},context);
      item('Rename',function(){selectSpatial([ref.target]);inlineEditor.open(findTargetEl(ref.target));},renameCheck.error);
    }
    if(ref.target.kind==='edge')item('Rename',function(){renameEdge(ref.target);});
    if(ref.target.kind==='group')item('Rename',function(){},'Imported structure belongs to its provider.');
    var routingTarget=Object.assign({},ref.target,ref.target.kind==='edge'?{imported:true}:{});
    var clearPlan=planClearCustomEdges(ref.s.text,ref.s.raw,{targets:[routingTarget]},context);
    item('Clear Custom Edges',function(){applyPlan(clearPlan,null,ref.s);},clearPlan.error || (clearPlan.noop?'No authored custom edge geometry is in scope.':null));
    item('Copy diagram link',function(){window.navigator.clipboard.writeText(url).catch(function(){if(current())inspectorMessage('Could not copy the diagram link.');});},!url?unavailable:!window.navigator.clipboard?'Clipboard access is unavailable in this browser.':null);
    var got=builderDiagram(ref.s.text,ref.s.raw,ref.section),direct=!got.error && (got.d.topologyImports || []).some(function(imp){return imp.as===ref.imp.as;});
    var reset=direct?planResetTopologyArrangement(ref.s.text,ref.s.raw,ref.section,ref.imp.as):{error:ref.imp.as.indexOf('::')>=0?'Reset the containing reference to restore this nested arrangement.':'Open the authored consumer with its providers to reset its arrangement.'};
    item('Reset node arrangement',function(){applyPlan(planResetTopologyArrangement(ref.s.text,ref.s.raw,ref.section,ref.imp.as),null,ref.s);},reset.error);
    var removal=direct?planRemoveTopologyImport(ref.s.text,ref.s.raw,ref.section,ref.imp.as,context):{error:'This nested reference belongs to its containing provider. Remove it in the diagram that imports it.'};
    item('Delete reference',function(){
      var plan=planRemoveTopologyImport(session.text(),parseEditor().raw,ref.section,ref.imp.as,session.topologyContext());
      if(applyPlan(plan,null,ref.s)){selectSpatial([]);inspectorMessage('Reference removed — Undo restores it.');}
    },removal.error);
    (ref.el.closest('.section-viewport') || ref.sec).appendChild(referenceMenu);if(referenceMenu.showPopover)referenceMenu.showPopover();
    var bounds=referenceMenu.getBoundingClientRect(),anchor=ref.el.getBoundingClientRect(),x=ev.clientX || anchor.left,y=ev.clientY || anchor.bottom;
    referenceMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-bounds.width-8))+'px';referenceMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-bounds.height-8))+'px';
    var items=Array.from(referenceMenu.querySelectorAll('button'));items[0].tabIndex=0;items[0].focus({preventScroll:true});
    referenceMenuLife.listen(referenceMenu,'keydown',function(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeReferenceMenu(true);return;}
      if(e.key==='Tab'){closeReferenceMenu(false);return;}
      var index=items.indexOf(document.activeElement),next=index;
      if(e.key==='ArrowDown')next=(index+1)%items.length;else if(e.key==='ArrowUp')next=(index+items.length-1)%items.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=items.length-1;else return;
      e.preventDefault();items.forEach(function(button,i){button.tabIndex=i===next?0:-1;});items[next].focus();
    });
    referenceMenuLife.listen(document,'pointerdown',function(e){if(referenceMenu && !referenceMenu.contains(e.target))closeReferenceMenu(false);},true);
    referenceMenuLife.listen(document,'focusin',function(e){if(referenceMenu && !referenceMenu.contains(e.target))closeReferenceMenu(false);});
    referenceMenuLife.listen(window,'resize',function(){closeReferenceMenu(false);});
    var scrollPositions=[];for(var host=ref.el.parentElement;host;host=host.parentElement)scrollPositions.push({el:host,left:host.scrollLeft,top:host.scrollTop});
    referenceMenuLife.listen(view,'scroll',function(e){var saved=scrollPositions.find(function(p){return p.el===e.target;});if(saved && (saved.el.scrollLeft!==saved.left || saved.el.scrollTop!==saved.top))closeReferenceMenu(false);},true);
  }
  /* A step circle's menu: reset an author-placed circle to its automatic
     slot. Steps are always consumer-authored, so circles on imported
     connections reset like local ones. */
  function openCoinMenu(ev){
    if(opts.isActive && !opts.isActive() || addToStep || connect || nodeDrag || groupDrag || rowDrag || drag || coinDrag || pathReorder && pathReorder.busy())return;
    if(!ev.target || !ev.target.closest || inDetailPreview(ev.target))return;
    var coin=ev.target.closest('g.coin[data-dv-step][data-dv-coin-key]'),sec=coin && coin.closest('.doc-sec[data-dv-section]'),s=coin && sec && parseEditor();
    if(!s || s.error || s.renderedText!=null && s.renderedText!==s.text)return;
    ev.preventDefault();ev.stopImmediatePropagation();closeReferenceMenu(false);if(spatial)spatial.clear();pausePreview();
    var section=Number(sec.getAttribute('data-dv-section')),index=Number(coin.getAttribute('data-dv-step')),key=coin.getAttribute('data-dv-coin-key');
    var contextKey=JSON.stringify(session.topologyContext()),target={section:section,kind:'step',index:index};
    function current(){var now=parseEditor();return !now.error && now.project===s.project && now.text===s.text && (now.renderedText==null || now.renderedText===now.text) && JSON.stringify(session.topologyContext())===contextKey && coin.isConnected && (!opts.isActive || opts.isActive());}
    referenceMenu=document.createElement('div');referenceMenu.className='dv-object-menu dv-coin-menu';referenceMenu.setAttribute('popover','manual');referenceMenu.setAttribute('role','menu');referenceMenu.setAttribute('aria-label','Step circle actions');
    referenceMenuLife=createWorkbenchLifetime();referenceOpener=null;
    function item(label,action,reason){
      var button=document.createElement('button');button.type='button';button.setAttribute('role','menuitem');button.textContent=label;button.tabIndex=-1;
      if(reason){button.setAttribute('aria-disabled','true');button.title=reason;var note=document.createElement('small');note.textContent=reason;button.appendChild(note);}
      referenceMenuLife.listen(button,'click',function(e){e.stopPropagation();if(reason)return;var valid=current();closeReferenceMenu(false);if(valid)action();});referenceMenu.appendChild(button);
    }
    var reset=planStepCoinOffset(s.text,s.raw,section,index,key,null);
    item('Reset to automatic position',function(){
      if(applyPlan(planStepCoinOffset(s.text,s.raw,section,index,key,null),null,s)){session.target=target;session.insertSection=section;rehighlight();renderInspector();}
    },reset.error);
    item('Inspect step',function(){selectTarget(target,false,false);});
    (coin.closest('.section-viewport') || sec).appendChild(referenceMenu);if(referenceMenu.showPopover)referenceMenu.showPopover();
    var bounds=referenceMenu.getBoundingClientRect(),anchor=coin.getBoundingClientRect(),x=ev.clientX || anchor.left,y=ev.clientY || anchor.bottom;
    referenceMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-bounds.width-8))+'px';referenceMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-bounds.height-8))+'px';
    var items=Array.from(referenceMenu.querySelectorAll('button'));items[0].tabIndex=0;items[0].focus({preventScroll:true});
    referenceMenuLife.listen(referenceMenu,'keydown',function(e){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeReferenceMenu(false);return;}
      if(e.key==='Tab'){closeReferenceMenu(false);return;}
      var at=items.indexOf(document.activeElement),next=at;
      if(e.key==='ArrowDown')next=(at+1)%items.length;else if(e.key==='ArrowUp')next=(at+items.length-1)%items.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=items.length-1;else return;
      e.preventDefault();items.forEach(function(button,i){button.tabIndex=i===next?0:-1;});items[next].focus();
    });
    referenceMenuLife.listen(document,'pointerdown',function(e){if(referenceMenu && !referenceMenu.contains(e.target))closeReferenceMenu(false);},true);
    referenceMenuLife.listen(document,'focusin',function(e){if(referenceMenu && !referenceMenu.contains(e.target))closeReferenceMenu(false);});
    referenceMenuLife.listen(window,'resize',function(){closeReferenceMenu(false);});
    // A scrollIntoView used to reach the coin may still have a queued scroll
    // event. Close only for movement that happens after this menu opens.
    var scrollPositions=[];for(var host=coin.parentElement;host;host=host.parentElement)scrollPositions.push({el:host,left:host.scrollLeft,top:host.scrollTop});
    referenceMenuLife.listen(view,'scroll',function(e){var saved=scrollPositions.find(function(p){return p.el===e.target;});if(saved && (saved.el.scrollLeft!==saved.left || saved.el.scrollTop!==saved.top))closeReferenceMenu(false);},true);
  }
  life.listen(view,'contextmenu',openCoinMenu,true);
  life.listen(view,'contextmenu',openReferenceMenu,true);
  life.listen(view,'click',function(ev){if(!suppressClick && ev.target.closest('.dv-topology-handle'))openReferenceMenu(ev);},true);
  life.listen(view,'keydown',function(ev){
    var handle=ev.target.closest('.dv-topology-handle');
    if(handle && (ev.key==='Enter' || ev.key===' ') || (ev.key==='ContextMenu' || ev.key==='F10' && ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey))openReferenceMenu(ev);
  },true);
  life.listen(src,'input',function(){closeReferenceMenu(false);});
  life.listen(view,'dv:pathchange',function(){closeReferenceMenu(false);});
  life.own(function(){closeReferenceMenu(false);});
  var spatial=createBuilderSpatialSelection({document:document,window:window,view:view,src:src,session:session,isActive:opts.isActive,
    targetFromEvent:targetFromEvent,selection:function(){return multiSel.length?multiSel:session.target?[Object.assign({},session.target,{el:findTargetEl(session.target)})]:[];},
    select:selectSpatial,toggle:toggleMultiSelect,find:findTargetEl,apply:applyPlan,busy:function(){return !!(addToStep || connect || nodeDrag || groupDrag || rowDrag || drag || coinDrag || pathReorder && pathReorder.busy());},
    inspect:function(){inspectSelection(false);},openAdd:opts.openAdd,renameEdge:renameEdge,
    rename:function(t){var el=findTargetEl(t);if(el)inlineEditor.open(el);}
  });
  life.own(function(){spatial.destroy();});

  /* ================= selection ================= */

  function targetFromEvent(ev){
    if(inDetailPreview(ev.target))return null;
    // Titles belong to the panel, before a panel-specific body click hook can
    // redirect to a Home map step. Explore shows the same title on its grip.
    var panelTitle=ev.target.closest && ev.target.closest('.pwidget[data-dv-panel] > .ptitle,.explore-window[data-explore-panel] > .explore-window-header > .explore-window-grip');
    if(panelTitle && (!ev.target.closest('a,button,summary,[role="button"],input,select,textarea') || ev.target.closest('.explore-window-grip'))){
      var titleWindow=panelTitle.closest('.explore-window[data-explore-panel]'),titleCard=titleWindow?titleWindow.querySelector('.pwidget[data-dv-panel]'):panelTitle.parentElement;
      var titleSection=titleCard && titleCard.closest('.doc-sec');
      if(titleSection && titleSection.hasAttribute('data-dv-section')){
        if(titleWindow && titleWindow.closest('.explore-canvas-objects')){var titleTarget=spatial.target(titleWindow);if(titleTarget)return titleTarget;}
        return {section:Number(titleSection.getAttribute('data-dv-section')),kind:'panel',index:Number(titleCard.getAttribute('data-dv-panel')),el:titleCard};
      }
    }
    /* Map editing follows the same manual transport/path selection as the
       preview. Play/Pause are excluded so selecting an inspector cannot
       immediately stop a user-started animation. */
    if (!addToStep && !connect){
      var card=ev.target.closest && ev.target.closest('[data-dv-panel]');
      var editor=panelEditorForCard(card), custom=editor.clickTarget && editor.clickTarget(ev.target);
      if(custom) return custom;
    }
    var transport = ev.target.closest && ev.target.closest('.tbtn');
    if (transport && /^(Previous|Next) step$/.test(transport.getAttribute('aria-label') || '') &&
        session.target && session.target.kind === 'step'){
      var activeSection = transport.closest('.doc-sec');
      if (activeSection){
        var ordinal = Number(activeSection.getAttribute('data-dv-section')), player = stepperFor(ordinal);
        if (player) return {section:ordinal, kind:'step', index:player.sourceIndex()};
      }
    }
    /* tab buttons both switch the panel (engine) and select the tab
       here; the copy chip beside a tab is NOT a .tabbtn and still falls
       through to the interactive skip below */
    var tabBtn = ev.target.closest && ev.target.closest('.tabbtn');
    if (tabBtn){
      var m = /^tab-(\d+)-(\d+)$/.exec(tabBtn.id || '');
      if (m) return {kind: 'tab', block: parseInt(m[1], 10), tab: parseInt(m[2], 10), el: tabBtn};
      return null;
    }
    /* step chips in the click-through bar both jump playback (engine)
       and select its shared source entry here, independently of its row */
    var chip = ev.target.closest && ev.target.closest('.schip');
    if (chip){
      var chipSec = chip.closest('.doc-sec');
      if (!chipSec || !chipSec.hasAttribute('data-dv-section')) return null;
      var chipIdx = Number(chip.getAttribute('data-step-source'));
      if (chipIdx < 0) return null;
      return {section: parseInt(chipSec.getAttribute('data-dv-section'), 10),
              kind: 'step', index: chipIdx, el: chip};
    }
    /* The move/resize handles are the keyboard-focusable entry points for the
       Explore controls surface. Let their generated click select the controls
       before the generic interactive-element guard below. */
    var controlsHandle=ev.target.closest && ev.target.closest('.explore-player-grip, .explore-window-resize, .explore-window-edge');
    var controlsPlayer=controlsHandle && controlsHandle.closest('.explore-player[data-explore-layout]');
    if(controlsPlayer){
      var controlsSec=controlsPlayer.closest('.doc-sec');
      if(controlsSec && controlsSec.hasAttribute('data-dv-section'))return {
        section:parseInt(controlsSec.getAttribute('data-dv-section'),10),kind:'step-controls',
        layoutId:controlsPlayer.getAttribute('data-explore-layout'),el:controlsPlayer
      };
    }
    var spatialPanel=ev.target.closest('.explore-canvas-objects [data-explore-panel]');
    if(spatialPanel && (!ev.target.closest('a,button,summary,[role="button"],input,select,textarea,[contenteditable]') || ev.target.closest('.explore-window-grip,.explore-window-resize,.explore-window-edge'))){var panelTarget=spatial.target(spatialPanel);if(panelTarget)return panelTarget;}
    if (ev.target.closest('a, button, summary, [role="button"], input, select, textarea')) return null;
    /* In Explore, the caption is part of the authorable controls surface.
       Standard view keeps the legacy shortcut to the current step. */
    var line = ev.target.closest && ev.target.closest('.stepline');
    if (line){
      var lineSec = line.closest('.doc-sec');
      var explorePlayer=line.closest('.explore-player');
      if(explorePlayer && lineSec && lineSec.hasAttribute('data-dv-section'))return {
        section:parseInt(lineSec.getAttribute('data-dv-section'),10),kind:'step-controls',
        layoutId:explorePlayer.getAttribute('data-explore-layout'),el:explorePlayer
      };
      return currentStepTarget(line);
    }
    var secEl = ev.target.closest('.doc-sec');
    if (!secEl || !secEl.hasAttribute('data-dv-section')) return null;
    var gi = parseInt(secEl.getAttribute('data-dv-section'), 10);
    if (isNaN(gi)) return null;
    var stepControls=ev.target.closest && ev.target.closest('.explore-player[data-explore-layout],.termbar');
    if(stepControls && secEl.contains(stepControls))return {section:gi,kind:'step-controls',layoutId:stepControls.getAttribute('data-explore-layout') || secEl.getAttribute('data-view-id') || 'flow',el:stepControls};
    var el = ev.target.closest('[data-dv-node], [data-dv-edge], [data-dv-step], [data-dv-panel], [data-dv-bullet], [data-dv-bullet-path], [data-dv-para], [data-dv-crow], [data-dv-contract]');
    if (el && secEl.contains(el)){
      if (el.hasAttribute('data-dv-node'))
        return {section: gi, kind: 'node', id: el.getAttribute('data-dv-node'), el: el};
      if (el.hasAttribute('data-dv-step'))
        return {section: gi, kind: 'step', index: parseInt(el.getAttribute('data-dv-step'), 10), el: el};
      if (el.hasAttribute('data-dv-panel'))
        return {section: gi, kind: 'panel', index: parseInt(el.getAttribute('data-dv-panel'), 10), el: el};
      if (el.hasAttribute('data-dv-bullet-path') || el.hasAttribute('data-dv-bullet')){
        var address=(el.getAttribute('data-dv-bullet-path') || el.getAttribute('data-dv-bullet')).split('.').map(Number);
        return {section:gi,kind:'bullet',index:address[0],bulletPath:address,el:el};
      }
      if (el.hasAttribute('data-dv-para'))
        return {section: gi, kind: 'para', index: parseInt(el.getAttribute('data-dv-para'), 10), el: el};
      if (el.hasAttribute('data-dv-crow'))
        return {section: gi, kind: 'crow', card:el.closest('[data-dv-contract]').getAttribute('data-dv-contract'), index: parseInt(el.getAttribute('data-dv-crow'), 10), el: el};
      if(el.hasAttribute('data-dv-contract'))return {section:gi,kind:'contract',card:el.getAttribute('data-dv-contract'),el:el};
      /* halo and label clicks resolve to the same edge — highlight the
         visible edge path (the halo has no selected style of its own) */
      var edgeIdx = parseInt(el.getAttribute('data-dv-edge'), 10);
      var edgeEl = secEl.querySelector('path.edge[data-dv-edge="' + edgeIdx + '"]') || el;
      return {section: gi, kind: 'edge', index: edgeIdx, el: edgeEl};
    }
    var groupEl = ev.target.closest('g.grp[data-dv-group]');
    if (groupEl && secEl.contains(groupEl))
      return {section: gi, kind: 'group', id: groupEl.getAttribute('data-dv-group'), el: groupEl};
    // The floating notes surface is text, including its padding. Selecting it
    // must never turn Delete into removal of the enclosing diagram section.
    var notesEl = ev.target.closest('[data-explore-content="prose"], .sec-prose');
    if (notesEl && secEl.contains(notesEl))
      return {section: gi, kind: 'prose', layoutId:secEl.getAttribute('data-view-id'), el: findTargetEl({section:gi,kind:'prose'})};
    return {section: gi, kind: 'section', el: secEl};
  }

  function selectTarget(target, focusEditor, keepTool, preservePlayerPaint){
    clipboardHomeTarget=null;
    pausePreview();
    if (opts.workspace && !keepTool) opts.workspace.showTool('inspect', {closeUtilities:true});
    else if(opts.workspace && opts.workspace.inspectSelection)opts.workspace.inspectSelection();
    if (target.kind === 'group') clearMultiSelect(); /* this action establishes a single selection */
    setSelected(target.el);
    session.target = {section: target.section, kind: target.kind,
                     id: target.id, index: target.index, card:target.card, bulletPath:target.bulletPath,
                     block: target.block, tab: target.tab, layoutId:target.layoutId};
    /* setSelected paints first; publish the stable authored identity after it
       is assigned so selection mirrors (clipboard context) see it. */
    selectionChanged();
    if (target.kind !== 'tab' && target.kind !== 'document' && target.kind !== 'board') session.insertSection = target.section;
    var parsed = parseEditor();
    if (!parsed.error) updateTargetLabel(parsed.raw);
    /* Viewer navigation has already selected the path/step and painted the
       requested gesture before dv:pathchange reaches the editor. Re-running
       jumpSource() here would replace a path-chip overview with step 1. */
    if (!preservePlayerPaint) syncBoardToSelectedStep();
    if (session.target.kind === 'step'){
      var sp = stepperFor(session.target.section);
      if (sp && sp.path) session.target.pathId = sp.path();
    }
    renderInspector();
    applyStepMarkers();
    opts.syncStory();
    if(!parsed.error){
      var editor=panelEditorForTarget(target);
      if(editor.selected) editor.selected(target,parsed.raw);
    }
    if (focusEditor === false) return;
    var path = parsed.error ? null : builderTargetPath(parsed.raw, session.target);
    var loc = path ? jsonLocate(session.text(), path) : null;
    if (loc) selectRange(loc);
  }


  life.listen(view,'dv:pathrender',applyRowGrabs);
  life.listen(view,'click',function(ev){
    if(inDetailPreview(ev.target))return;
    if(!ev.target.closest('[data-view-layout]') || !session.target || session.target.kind!=='step')return;
    var section=ev.target.closest('.doc-sec'),index=section && Number(section.getAttribute('data-dv-section'));
    var player=section && stepperFor(index);
    if(player && session.target.section===index){session.target={kind:'step',section:index,index:player.sourceIndex(),pathId:player.path()};renderInspector();applyStepMarkers();}
  });
  life.listen(view,'dv:pathchange',function(ev){
    if(inDetailPreview(ev.target))return;
    var previousTarget=session.target,followStep = previousTarget && previousTarget.kind === 'step';
    var followControls=previousTarget && previousTarget.kind==='step-controls';
    session.target=null;clearMultiSelect();if(guide) guide.hidden=true;
    if(addToStep) cancelAddToStep(null);if(connect) cancelConnect(null);
    applyRowGrabs();clearStepMarkers();opts.syncStory();
    var section = ev.target.closest('.doc-sec');
    if (followStep && section){
      var ordinal = Number(section.getAttribute('data-dv-section')), player = stepperFor(ordinal);
      if (player) selectTarget({section:ordinal, kind:'step', index:player.sourceIndex()}, false, true, true);
    }
    else if(followControls && section)selectTarget({section:previousTarget.section,kind:'step-controls',layoutId:previousTarget.layoutId,el:findTargetEl(previousTarget)},false,true);
  });

  /* ---- ADD TO STEP mode: board clicks toggle step membership ---- */
  var addToStep = null; /* {section, step} while active */
  function addToStepStatus(){
    curveEditor.clear();
    opts.refreshInsertion();
    if (targetLabel && addToStep)
      targetLabel.textContent = 'ADD TO STEP ' + (addToStep.step + 1) +
        ': click edges, nodes, panels to toggle';
    if (buildRow) buildRow.classList.toggle('dv-addmode', !!addToStep);
    if (addModeExit) addModeExit.hidden = !addToStep;
  }
  function clearAddModeChrome(){
    if (buildRow) buildRow.classList.remove('dv-addmode');
    if (addModeExit) addModeExit.hidden = true;
  }
  var ADD_MODE_BLOCKED = '.mbtn, .tbtn, .schip, .path-chip, .tabbtn, .skbtn, #go, ' +
    '#undo-builder, #redo-builder, #file-open, #file-save, #file-show-exports, #workspace-export, #spec-diff, #diffbox .diffline, #draftbar .bbtn, ' +
    '#diagram-add, #diagram-add-target, #add-node, #add-edge, #add-step, #add-panel, #add-paragraph, #add-bullet, #add-section, #add-tabs, #add-contract, #add-grid-table, ' +
    '#import-mermaid, #import-mermaid-convert, #import-trace, #trace-convert, .outline-item, .patchedit .fctl, .groupctl';
  function addModeBlocker(ev){
    /* while ADD TO STEP is armed, controls that would change the shown
       step, re-render from outside the mode, or leave the page state
       behind the mode's back are paused — capture phase, so the
       engine's own listeners never fire */
    if (!addToStep || inDetailPreview(ev.target)) return;
    var el = ev.target.closest && ev.target.closest(ADD_MODE_BLOCKED);
    if (!el) return;
    ev.stopPropagation();
    ev.preventDefault();
    formError('finish ADD TO STEP first (DONE or Esc) — this control is paused while the mode is armed');
    addToStepStatus();
  }
  life.listen(document,'click', addModeBlocker, true);
  life.listen(document,'keydown', function(ev){
    if (opts.isActive && !opts.isActive()) return;
    if(document.querySelector('#object-clipboard[open], #panel-picker[open], #diagram-add-menu[open]'))return;
    /* the tab bar switches tabs on Arrow/Home/End — pause that too
       while the mode is armed (capture phase beats the engine's
       tab-bar listener) */
    if (!addToStep) return;
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(ev.key) < 0) return;
    if (!(ev.target.closest && ev.target.closest('.tabbtn'))) return;
    ev.stopPropagation();
    ev.preventDefault();
    formError('finish ADD TO STEP first (DONE or Esc) — tab switching is paused while the mode is armed');
    addToStepStatus();
  }, true);
  function cancelAddToStep(message){
    if (!addToStep) return;
    addToStep = null;
    clearAddModeChrome();
    var parsed = parseEditor();
    updateTargetLabel(parsed.error ? null : parsed.raw);
    if (message) inspectorMessage(message);
    else renderInspector(); /* refresh the button label */
  }
  if (addModeExit) life.listen(addModeExit,'click', function(){ cancelAddToStep(null); });
  function handleAddToStepClick(target){
    /* hints go through the inline error slot so the step form stays on
       screen — inspectorMessage would replace the whole panel */
    if (!target || ['edge', 'node', 'panel'].indexOf(target.kind) < 0){
      formError('add to step: click an edge, node, or panel (Esc or DONE ends)');
      addToStepStatus();
      return;
    }
    if (target.section !== addToStep.section){
      formError('that element is in a different section — still adding to step ' + (addToStep.step + 1));
      addToStepStatus();
      return;
    }
    var parsed = parseEditor();
    if (parsed.error){ cancelAddToStep(parsed.error); return; }
    var mode = addToStep;
    var plan = null;
    if (target.kind === 'node'){
      plan = planStepToggleNode(session.text(), session.resolve?session.resolve(parsed.raw):parsed.raw, mode.section, mode.step, target.id);
    } else if (target.kind === 'edge'){
      var rec = specSectionPaths(parsed.raw)[mode.section];
      var edges = rec ? (specValueAt(session.resolve?session.resolve(parsed.raw):parsed.raw, rec.diagram) || {}).edges : null;
      var e = Array.isArray(edges) ? edges[target.index] : null;
      if (!e){ formError('edge not found — the render and the editor may be out of sync'); return; }
      plan = planStepToggleHop(session.text(), session.resolve?session.resolve(parsed.raw):parsed.raw, mode.section, mode.step, builderEdgeKey(e));
    } else {
      var rec2 = specSectionPaths(parsed.raw)[mode.section];
      var panels = rec2 ? (specValueAt(parsed.raw, rec2.diagram) || {}).panels : null;
      var pn = Array.isArray(panels) ? panels[target.index] : null;
      if (!pn || !pn.id){ formError('panel not found — the render and the editor may be out of sync'); return; }
      plan = planStepTogglePanel(session.text(), parsed.raw, mode.section, mode.step, pn.id);
    }
    var ok = applyPlan(plan, {after: function(){ renderInspector(); }});
    if (!ok) return;
    addToStepStatus(); /* applyPlan resets the target label */
  }

  /* ---- connect mode: draw an edge by clicking its two nodes ---- */
  var connect = null; /* null | {stage:1} | {stage:2, section, fromId} */
  var connectLife=null,connectChrome=null;
  function clearConnectChrome(){
    if(connectLife){connectLife.destroy();connectLife=null;}
    if(connectChrome){
      connectChrome.layer.remove();connectChrome.hint.remove();
      connectChrome.replaced.forEach(function(el){el.classList.remove('dv-connect-replaced');});
      connectChrome.nodes.forEach(function(node){node.classList.remove('dv-connect-source','dv-connect-candidate','dv-connect-target');});
      connectChrome=null;
    }
  }
  function connectSnapshot(){
    var parsed=parseEditor();
    if(parsed.error)return {error:parsed.error};
    if(parsed.renderedText!=null && parsed.renderedText!==parsed.text)return {error:'The JSON changed since the preview. Render it before connecting nodes.'};
    if(connect && connect.snapshot && (parsed.text!==connect.snapshot.text || parsed.project!==connect.snapshot.project))
      return {error:'Connection cancelled — the source changed. Start again after rendering.'};
    return parsed;
  }
  function showConnectChrome(target,diagram){
    clearConnectChrome();
    var svg=target.el && target.el.ownerSVGElement;
    if(!svg || !svg.createSVGPoint)return;
    var board=svg.closest('.board'),viewport=svg.closest('.section-viewport');
    // The Explore edge-key popup also uses .lg, but connection feedback belongs
    // to the board legend (or its Explore tools host), never a closed disclosure.
    var legend=(viewport || board) && (viewport || board).querySelector('.lg:not(.explore-edge-legend)');if(!legend)return;
    var canvas=viewport && viewport.classList.contains('workbench-diagram-canvas');
    var L=layout(diagram),source=L.pos[target.id];if(!source)return;
    var layer=document.createElementNS(SVG_NS,'g'),line=document.createElementNS(SVG_NS,'path'),arrow=document.createElementNS(SVG_NS,'path');
    layer.setAttribute('class','dv-connect-preview');layer.setAttribute('aria-hidden','true');
    line.setAttribute('class','dv-connect-line');arrow.setAttribute('class','dv-connect-arrow');
    layer.appendChild(line);layer.appendChild(arrow);svg.appendChild(layer);
    var hint=document.createElement('div'),label=document.createElement('span'),cancel=document.createElement('button');
    hint.className='dv-connect-hint'+(canvas?' dv-connect-canvas-hint':'');label.setAttribute('role','status');
    label.textContent='Connect from '+(diagram.nodes[target.id].title || target.id)+' → click a highlighted node';
    cancel.type='button';cancel.textContent='Cancel · Esc';cancel.setAttribute('aria-label','Cancel connection');
    hint.appendChild(label);hint.appendChild(cancel);
    var replaced=canvas?[]:Array.from(legend.querySelectorAll('.li'));
    if(!canvas && !replaced.length){var sizing=legend.querySelector('.board-size');if(sizing)replaced.push(sizing);}
    replaced.forEach(function(el){el.classList.add('dv-connect-replaced');});(canvas?viewport:legend).appendChild(hint);
    var nodes=Array.from(svg.querySelectorAll('g.node[data-dv-node]')),valid=Object.create(null);
    nodes.forEach(function(node){
      var id=node.getAttribute('data-dv-node');
      if(id===target.id)node.classList.add('dv-connect-source');
      // #1505: a node already connected is a target too (Connect adds a parallel connection),
      // unless that connection is imported (phase 4 of #1501).
      else if(!(diagram.edges || []).some(function(e){return builderEdgePairKey(e)===target.id+'->'+id && builderEdgeImported(diagram,e);})){
        valid[id]=true;node.classList.add('dv-connect-candidate');
      }
    });
    connectChrome={layer:layer,hint:hint,nodes:nodes,replaced:replaced};connectLife=createWorkbenchLifetime();
    connectLife.listen(cancel,'click',function(ev){ev.stopPropagation();cancelConnect('Connection cancelled');});
    connectLife.listen(view,'mousemove',function(ev){
      if(session.text()!==connect.snapshot.text){cancelConnect('Connection cancelled — the source changed.');return;}
      var hovered=ev.target.closest && ev.target.closest('g.node[data-dv-node]');
      var id=hovered && hovered.ownerSVGElement===svg && !inDetailPreview(hovered) && hovered.getAttribute('data-dv-node');
      nodes.forEach(function(node){node.classList.toggle('dv-connect-target',node===hovered && !!valid[id]);});
      var matrix=svg.getScreenCTM();if(!matrix)return;
      var point=svg.createSVGPoint();point.x=ev.clientX;point.y=ev.clientY;point=point.matrixTransform(matrix.inverse());
      var positions=Object.create(null);positions.source=source;positions.target=valid[id]?L.pos[id]:{cx:point.x,cy:point.y,w:1,h:1};
      var p=placedEdgePoints({from:'source',to:'target'},{pos:positions},{});
      if(!valid[id])p[3]={x:point.x,y:point.y};
      line.setAttribute('d','M '+p[0].x+' '+p[0].y+' C '+p[1].x+' '+p[1].y+' '+p[2].x+' '+p[2].y+' '+p[3].x+' '+p[3].y);
      var angle=Math.atan2(p[3].y-p[2].y,p[3].x-p[2].x),dx=Math.cos(angle)*10,dy=Math.sin(angle)*10;
      arrow.setAttribute('d','M '+p[3].x+' '+p[3].y+' L '+(p[3].x-dx-dy*.45)+' '+(p[3].y-dy+dx*.45)+' L '+(p[3].x-dx+dy*.45)+' '+(p[3].y-dy-dx*.45)+' Z');
    });
  }
  function connectStatus(text){
    if (targetLabel) targetLabel.textContent = text;
    if (buildRow) buildRow.classList.add('dv-connectmode');
    opts.refreshInsertion();
  }
  function cancelConnect(message){
    clearConnectChrome();
    connect = null;
    if (buildRow) buildRow.classList.remove('dv-connectmode');
    var parsed = parseEditor();
    updateTargetLabel(parsed.error ? null : parsed.raw);
    rehighlight();
    if (message){
      if(document.activeElement===src)inspectorMessage(message,true);
      else formError(message);
    }
  }
  function startConnect(section,fromId){
    curveEditor.clear();
    if (addToStep) cancelAddToStep(null);
    if (connect){ cancelConnect('connect cancelled');if(fromId==null)return; }
    var parsed = connectSnapshot();
    if (parsed.error){ inspectorMessage(parsed.error + ' — fix it before inserting'); return; }
    if (!specSectionPaths(parsed.raw).length){ inspectorMessage('no sections found in the editor text'); return; }
    cancelGestures();pausePreview();if(multiSel.length){clearMultiSelect();dropMultiUI();}
    connect = {stage: 1,section:typeof section==='number'?section:undefined,snapshot:parsed,quick:fromId!=null};
    connectStatus('connect: click the SOURCE node (Esc cancels)');
    if(fromId!=null)handleConnectClick({section:section,kind:'node',id:fromId,el:findTargetEl({section:section,kind:'node',id:fromId})});
  }
  function handleConnectClick(target){
    var parsed=connectSnapshot();if(parsed.error){cancelConnect(parsed.error);return;}
    if (!target || target.kind !== 'node'){
      cancelConnect('connect cancelled — that was not a node');
      return;
    }
    if (connect.stage === 1){
      if(typeof connect.section==='number' && target.section!==connect.section){
        connectStatus('connect: choose a SOURCE node in section '+(connect.section+1)+' (Esc cancels)');return;
      }
      var got=builderDiagram(session.text(),session.resolve?session.resolve(parsed.raw):parsed.raw,target.section);
      if(got.error || !got.d.nodes || !Object.prototype.hasOwnProperty.call(got.d.nodes,target.id)){cancelConnect('Source node no longer exists');return;}
      connect.stage=2;connect.section=target.section;connect.fromId=target.id;
      setSelected(target.el);
      showConnectChrome(target,got.d);
      connectStatus('connect: ' + target.id + ' → click the TARGET node');
      return;
    }
    if (target.section !== connect.section){
      cancelConnect('connect cancelled — the two nodes are in different sections');
      return;
    }
    var fromId = connect.fromId,quick=connect.quick;
    session.insertSection = target.section;
    var plan = planAddEdgeBetween(session.text(), parsed.raw, target.section, fromId, target.id,session.resolve?session.resolve(parsed.raw):null);
    if (plan.error){ cancelConnect(plan.error); return; }
    if(!session.accept(plan,{snapshot:parsed,beforePublish:clearMultiSelect}))return;
    cancelConnect(null);
    var el = findTargetEl({section: target.section, kind: 'edge', index: plan.index});
    selectTarget({section: target.section, kind: 'edge', index: plan.index, el: el}, false);
    if(!quick)selectRange(plan);
  }

  /* ---- drag an edge label to set its labelDx/labelDy nudges;
          drag a node onto another to swap, or into a row/slot gap ---- */
  var drag = null, nodeDrag = null, groupDrag = null, coinDrag = null, suppressClick = false;
  /* one cancellation path for the node drag: Escape, and every controlled
     replacement (which detaches the dragged elements), both land here */
  function cancelNodeDrag(){
    if (!nodeDrag) return;
    var nd = nodeDrag;
    nodeDrag = null;
    if (nd.el && nd.el.classList) nd.el.classList.remove('dv-dragsrc');
    if (nd.target && nd.target.classList) nd.target.classList.remove('dv-droptgt');
    dropNodeDragGhosts(nd);
    (nd.members || []).forEach(function(member){
      if(member.el)member.el.classList.remove('dv-dragsrc');
      if(member.ghost)member.ghost.remove();
    });
    (nd.edgeGhosts || []).forEach(function(pair){pair.source.classList.remove('dv-free-edge-source');pair.ghost.remove();});
    (nd.topologyBoundaries || []).forEach(function(boundary){boundary.removeAttribute('transform');boundary.classList.remove('dv-topology-boundary-drag');});
    if (nd.line && nd.line.parentNode) nd.line.parentNode.removeChild(nd.line);
    (nd.lockFeedback || []).forEach(function(el){el.classList.remove('dv-position-lock-feedback');});
    if(nd.lockFeedback && spatial)spatial.clearAssistiveAnnouncement();
  }
  function showPositionLockFeedback(nd){
    if(nd.lockFeedback)return;
    var locked=(nd.members || []).filter(function(member){return member.locked && member.el;}).map(function(member){return member.el;});
    if(!locked.length && nd.lockBlocked && nd.el)locked=[nd.el];
    if(!locked.length)return;
    nd.lockFeedback=locked;locked.forEach(function(el){el.classList.add('dv-position-lock-feedback');});
    var shell=nd.el && nd.el.closest('.section-viewport');
    if(shell && spatial)spatial.announceAssistive(locked.length===1?'Position locked; this object stayed fixed.':locked.length+' selected positions are locked and stayed fixed.',shell);
  }
  function cancelGroupDrag(){
    if (!groupDrag) return;
    var gd = groupDrag;
    groupDrag = null;
    for (var i = 0; i < gd.memberEls.length; i++)
      gd.memberEls[i].classList.remove('dv-dragsrc');
    gd.el.classList.remove('dv-grabbing');
    if (gd.line && gd.line.parentNode) gd.line.parentNode.removeChild(gd.line);
  }
  function nodeTranslateXY(el){
    var m = /translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/.exec(el.getAttribute('transform') || '');
    return m ? {x: parseFloat(m[1]), y: parseFloat(m[2])} : null;
  }
  function nodeGhostClone(el){
    /* a see-through copy riding the same SVG coordinate space; ids are
       stripped so the document never holds duplicates */
    var c = el.cloneNode(true);
    c.removeAttribute('id');
    c.removeAttribute('data-dv-node');
    c.setAttribute('aria-hidden', 'true'); /* pure visual feedback */
    var withId = c.querySelectorAll('[id]');
    for (var i = 0; i < withId.length; i++) withId[i].removeAttribute('id');
    /* pointer-events:none stops the mouse, not the keyboard — strip
       focusable descendants (node links, backref chips) too */
    var focusable = c.querySelectorAll('[tabindex], a[href]');
    for (var j = 0; j < focusable.length; j++){
      focusable[j].removeAttribute('tabindex');
      focusable[j].removeAttribute('href');
    }
    c.classList.remove('dv-sel', 'dv-instep', 'dv-dragsrc', 'dv-droptgt');
    c.classList.add('dv-ghost');
    return c;
  }
  function dropNodeDragGhosts(nd){
    if (nd.ghost && nd.ghost.parentNode) nd.ghost.parentNode.removeChild(nd.ghost);
    if (nd.ghostBack && nd.ghostBack.parentNode) nd.ghostBack.parentNode.removeChild(nd.ghostBack);
    nd.ghost = null; nd.ghostBack = null;
  }
  /* put a dragged step circle (and its backing disc) back in its slot */
  function cancelCoinDrag(){
    var cd = coinDrag;
    coinDrag = null;
    if (!cd) return;
    [cd.el, cd.base].forEach(function(el){
      if (!el) return;
      if (cd.transform == null) el.removeAttribute('transform'); else el.setAttribute('transform', cd.transform);
    });
    cd.el.classList.remove('dv-dragsrc');
  }
  function svgPointAt(svg, inv, clientX, clientY){
    var pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    return pt.matrixTransform(inv);
  }
  function updateSelectedFloatGhosts(ev){
    var nd=nodeDrag,ctm=nd.svg.getScreenCTM();if(!ctm)return;
    var inv;try{inv=ctm.inverse();}catch(ex){return;}
    var here=svgPointAt(nd.svg,inv,ev.clientX,ev.clientY),start=svgPointAt(nd.svg,inv,nd.x0,nd.y0);
    var dx=here.x-start.x,dy=here.y-start.y;if(!Number.isFinite(dx) || !Number.isFinite(dy))return;
    nd.delta={dx:dx,dy:dy};
    showPositionLockFeedback(nd);
    (nd.topologyBoundaries || []).forEach(function(boundary){boundary.setAttribute('transform','translate('+dx+' '+dy+')');boundary.classList.add('dv-topology-boundary-drag');});
    var draft=builderClone(nd.diagram);builderFreezeLockedPositions(draft,layout(nd.diagram).pos);
    var ids=nd.members.filter(function(member){return !member.locked;}).map(function(member){return member.id;});
    nd.members.forEach(function(member){
      if(member.locked)return;
      member.el.classList.add('dv-dragsrc');
      if(!member.ghost){member.ghost=nodeGhostClone(member.el);member.el.parentNode.appendChild(member.ghost);}
      member.ghost.setAttribute('transform','translate('+(member.xy.x+dx)+' '+(member.xy.y+dy)+')');
      var f=draft.floats.find(function(item){return item.id===member.id;});
      f.x=member.origin.cx+dx;f.y=member.origin.cy+dy;
    });
    var L=layout(draft);
    if(!nd.edgeGhosts){
      nd.edgeGhosts=[];
      nd.svg.querySelectorAll('path.edge[data-dv-edge]').forEach(function(source){
        var index=Number(source.getAttribute('data-dv-edge')),edge=draft.edges[index];
        if(!edge || ids.indexOf(edge.from)<0 && ids.indexOf(edge.to)<0)return;
        var ghost=source.cloneNode(false);ghost.removeAttribute('id');ghost.removeAttribute('data-dv-edge');
        ghost.classList.add('dv-free-edge-preview');ghost.setAttribute('aria-hidden','true');
        source.classList.add('dv-free-edge-source');source.parentNode.appendChild(ghost);
        nd.edgeGhosts.push({source:source,ghost:ghost,index:index});
      });
    }
    nd.edgeGhosts.forEach(function(pair){pair.ghost.setAttribute('d',edgePath(draft.edges[pair.index],L));});
  }
  function updateNodeDragGhost(ev){
    var nd = nodeDrag;
    if (!nd || !nd.moved) return;
    var svg = nd.el.ownerSVGElement;
    if (!svg || !svg.getScreenCTM) return;
    if (!nd.srcXY) nd.srcXY = nodeTranslateXY(nd.el);
    if (!nd.srcXY) return; /* unexpected markup: the drag still works, minus the ghost */
    if (!nd.ghost){
      nd.ghost = nodeGhostClone(nd.el);
      nd.el.parentNode.appendChild(nd.ghost);
    }
    /* the back ghost is a copy of ONE specific target — a target change
       throws it away so the preview never shows a stale card */
    if (nd.ghostBack && nd.ghostBackFor !== nd.target){
      if (nd.ghostBack.parentNode) nd.ghostBack.parentNode.removeChild(nd.ghostBack);
      nd.ghostBack = null;
    }
    if (nd.target){
      var tgtXY = nodeTranslateXY(nd.target);
      if (tgtXY){
        /* landing preview: the dragged card snaps into the target's slot,
           and a fainter copy of the target sits in the vacated slot — the
           swap exactly as it will land on release */
        nd.ghost.setAttribute('transform', 'translate(' + tgtXY.x + ' ' + tgtXY.y + ')');
        if (!nd.ghostBack){
          nd.ghostBack = nodeGhostClone(nd.target);
          nd.ghostBack.classList.add('dv-ghostback');
          nd.ghostBackFor = nd.target;
          nd.el.parentNode.appendChild(nd.ghostBack);
        }
        nd.ghostBack.setAttribute('transform', 'translate(' + nd.srcXY.x + ' ' + nd.srcXY.y + ')');
        return;
      }
    }
    var ctm = svg.getScreenCTM();
    if (!ctm) return;
    var inv;
    try { inv = ctm.inverse(); } catch (ex){ return; }
    var here = svgPointAt(svg, inv, ev.clientX, ev.clientY);
    var start = svgPointAt(svg, inv, nd.x0, nd.y0);
    if (!isFinite(here.x) || !isFinite(here.y) || !isFinite(start.x) || !isFinite(start.y)) return;
    nd.ghost.setAttribute('transform', 'translate(' + (nd.srcXY.x + (here.x - start.x)) +
                          ' ' + (nd.srcXY.y + (here.y - start.y)) + ')');
    if(nd.floating){
      nd.position={x:nd.origin.cx+here.x-start.x,y:nd.origin.cy+here.y-start.y};
      var draft=builderClone(nd.diagram),f=draft.floats.find(function(item){return item.id===nd.id;});
      f.x=nd.position.x;f.y=nd.position.y;
      var L=layout(draft);
      if(!nd.edgeGhosts){
        nd.edgeGhosts=[];
        nd.svg.querySelectorAll('path.edge[data-dv-edge]').forEach(function(source){
          var index=Number(source.getAttribute('data-dv-edge')),edge=draft.edges[index];
          if(!edge || edge.from!==nd.id && edge.to!==nd.id)return;
          var ghost=source.cloneNode(false);ghost.removeAttribute('id');ghost.removeAttribute('data-dv-edge');
          ghost.classList.add('dv-free-edge-preview');ghost.setAttribute('aria-hidden','true');
          source.classList.add('dv-free-edge-source');source.parentNode.appendChild(ghost);
          nd.edgeGhosts.push({source:source,ghost:ghost,index:index});
        });
      }
      nd.edgeGhosts.forEach(function(pair){pair.ghost.setAttribute('d',edgePath(draft.edges[pair.index],L));});
    }
  }
  /* ---- drag a row grab-handle to move a whole layout row ---- */
  var rowDrag = null;
  /* rows snapshot per section at handle-injection time — handle indices
     and board geometry belong to the LAST RENDER, while the textarea can
     drift without one; a drag against drifted rows would move the wrong
     row, so it is refused instead (see updateRowDrag / mouseup) */
  var rowGrabRows = {};
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function cancelRowDrag(){
    if (!rowDrag) return;
    var rd = rowDrag;
    rowDrag = null;
    for (var i = 0; i < (rd.memberEls || []).length; i++)
      rd.memberEls[i].classList.remove('dv-dragsrc');
    if (rd.line && rd.line.parentNode) rd.line.parentNode.removeChild(rd.line);
    if (rd.grabEl && rd.grabEl.classList) rd.grabEl.classList.remove('dv-grabbing');
  }
  function sectionRowBoxes(secEl, rows){
    /* per layout row: the union box (svg coords) of its drawn member
       nodes, or null when none of them are drawn */
    var boxes = [];
    for (var i = 0; i < rows.length; i++){
      var ids = builderFlatRowIds([rows[i]]);
      var x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, seen = 0;
      for (var j = 0; j < ids.length; j++){
        var el = secEl.querySelector('g.node[data-dv-node="' + cssQuote(ids[j]) + '"]');
        if (!el) continue;
        var xy = nodeTranslateXY(el);
        var card = el.querySelector('.card');
        if (!xy || !card) continue;
        var w = parseFloat(card.getAttribute('width') || card.getAttribute('data-node-width')) || 0;
        var h = parseFloat(card.getAttribute('height') || card.getAttribute('data-node-height')) || 0;
        if (x1 > xy.x) x1 = xy.x;
        if (y1 > xy.y) y1 = xy.y;
        if (x2 < xy.x + w) x2 = xy.x + w;
        if (y2 < xy.y + h) y2 = xy.y + h;
        seen++;
      }
      boxes.push(seen ? {x1: x1, y1: y1, x2: x2, y2: y2} : null);
    }
    return boxes;
  }
  function sectionRowsFor(gi){
    var parsed = parseEditor();
    if (parsed.error) return null;
    var rec = specSectionPaths(parsed.raw)[gi];
    if (!rec) return null;
    var d = specValueAt(parsed.raw, rec.diagram);
    return (d && Array.isArray(d.rows)) ? d.rows : null;
  }
  function applyPanelEditorControls(){
    Array.prototype.forEach.call(view.querySelectorAll('[data-dv-panel]'),function(card){
      if(inDetailPreview(card))return;
      var editor=panelEditorForCard(card);
      if(editor.decoratePreview) editor.decoratePreview(card);
    });
  }
  function applyTopologyBoundaries(){
    closeReferenceMenu(false);
    Array.prototype.forEach.call(view.querySelectorAll('.dv-topology-boundary'),function(boundary){boundary.remove();});
    var parsed=parseEditor(),resolved;
    if(parsed.error || !session.resolve)return;
    try{resolved=session.resolve(parsed.raw);}catch(ex){return;}
    specSectionPaths(resolved).forEach(function(record,section){
      var diagram=specValueAt(resolved,record.diagram),imports=((diagram || {}).topologyProvenance || {}).imports || [];
      var secEl=view.querySelector('.doc-sec[data-dv-section="'+section+'"]');if(!secEl || inDetailPreview(secEl))return;
      imports.forEach(function(imp){
        var members=(imp.nodes || []).map(function(id){return secEl.querySelector('g.node[data-dv-node="'+cssQuote(id)+'"]');}).filter(Boolean);
        if(!members.length)return;
        var svg=members[0].ownerSVGElement,x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
        members.forEach(function(member){
          if(member.ownerSVGElement!==svg)return;
          var xy=nodeTranslateXY(member),card=member.querySelector('.card');if(!xy || !card)return;
          var w=parseFloat(card.getAttribute('width') || card.getAttribute('data-node-width')) || 0;
          var h=parseFloat(card.getAttribute('height') || card.getAttribute('data-node-height')) || 0;
          x1=Math.min(x1,xy.x);y1=Math.min(y1,xy.y);x2=Math.max(x2,xy.x+w);y2=Math.max(y2,xy.y+h);
        });
        if(!Number.isFinite(x1) || !Number.isFinite(y1))return;
        var depth=String(imp.as).split('::').length-1,topPad=30+depth*16;
        var g=document.createElementNS(SVG_NS,'g');g.setAttribute('class','dv-topology-boundary');g.setAttribute('data-topology-import',imp.as);
        g.setAttribute('role','group');g.setAttribute('aria-label','Referenced topology '+imp.as+' from '+imp.spec+', export '+imp.export);
        if(String(imp.as).indexOf('::')>=0)g.classList.add('dv-topology-boundary-nested');
        var rect=document.createElementNS(SVG_NS,'rect');rect.setAttribute('x',String(x1-16-depth*8));rect.setAttribute('y',String(y1-topPad));
        rect.setAttribute('width',String(x2-x1+32+depth*16));rect.setAttribute('height',String(y2-y1+topPad+16));rect.setAttribute('rx','12');g.appendChild(rect);
        var label=document.createElementNS(SVG_NS,'text');label.setAttribute('x',String(x1+24-depth*8));label.setAttribute('y',String(y1-10-depth*16));
        label.textContent='Referenced · '+imp.spec+' / '+imp.export+' · '+imp.as;g.appendChild(label);
        var title=document.createElementNS(SVG_NS,'title');title.textContent='Referenced topology from '+imp.spec+' / '+imp.export+' (namespace '+imp.as+')';g.appendChild(title);
        var handle=document.createElementNS(SVG_NS,'g');handle.setAttribute('class','dv-topology-handle');
        handle.setAttribute('transform','translate('+(x1-10-depth*8)+' '+(y1-28-depth*16)+')');
        handle.setAttribute('role','button');handle.setAttribute('tabindex','0');handle.setAttribute('aria-haspopup','menu');
        handle.setAttribute('aria-label','Reference actions for '+imp.as);handle.setAttribute('aria-keyshortcuts','Enter Space Shift+F10');
        var handleTip=document.createElementNS(SVG_NS,'title');handleTip.textContent=depth?'Drag to move the containing reference; click for reference actions.':'Drag to move the whole reference; click for reference actions.';handle.appendChild(handleTip);
        var handleRect=document.createElementNS(SVG_NS,'rect');handleRect.setAttribute('width','26');handleRect.setAttribute('height','24');handleRect.setAttribute('rx','5');handle.appendChild(handleRect);
        var dots=document.createElementNS(SVG_NS,'text');dots.setAttribute('x','13');dots.setAttribute('y','16');dots.setAttribute('text-anchor','middle');dots.setAttribute('aria-hidden','true');dots.textContent='⋯';handle.appendChild(dots);g.appendChild(handle);
        svg.appendChild(g);
      });
    });
  }
  function applyPositionLocks(){
    Array.prototype.forEach.call(view.querySelectorAll('g.node.dv-position-locked'),function(node){
      node.classList.remove('dv-position-locked');node.removeAttribute('data-dv-position-locked');
    });
    Array.prototype.forEach.call(view.querySelectorAll('.dv-position-lock-badge'),function(badge){badge.remove();});
    var parsed=parseEditor();if(parsed.error)return;
    specSectionPaths(parsed.raw).forEach(function(record,section){
      var d=specValueAt(parsed.raw,record.diagram),sec=view.querySelector('.doc-sec[data-dv-section="'+section+'"]');if(!d || !sec || inDetailPreview(sec))return;
      Object.keys(d.nodes || {}).forEach(function(id){
        if(!builderNodePositionLocked(d,id))return;
        var node=sec.querySelector('g.node[data-dv-node="'+cssQuote(id)+'"]');if(!node)return;
        var card=node.querySelector('.card'),box=card && {width:parseFloat(card.getAttribute('width') || card.getAttribute('data-node-width')),height:parseFloat(card.getAttribute('height') || card.getAttribute('data-node-height'))};
        if(!box || !Number.isFinite(box.width) || !Number.isFinite(box.height)){try{box=node.getBBox();}catch(_){return;}}
        node.classList.add('dv-position-locked');node.setAttribute('data-dv-position-locked','true');
        var badge=document.createElementNS(SVG_NS,'g');badge.setAttribute('class','dv-position-lock-badge');badge.setAttribute('role','img');badge.setAttribute('aria-label','Position locked');badge.setAttribute('transform','translate(6 '+Math.max(4,box.height-16)+')');
        var rect=document.createElementNS(SVG_NS,'rect');rect.setAttribute('width','14');rect.setAttribute('height','12');rect.setAttribute('rx','3');badge.appendChild(rect);
        var path=document.createElementNS(SVG_NS,'path');path.setAttribute('d','M3.5 5V4a3.5 3.5 0 0 1 7 0v1M7 8v2');badge.appendChild(path);node.appendChild(badge);
      });
    });
  }
  function applyRowGrabs(){
    opts.refreshLayout();
    pathReorder.refresh();
    applyPanelEditorControls();
    applyTopologyBoundaries();
    applyPositionLocks();
    spatial.refresh();
    /* inject one grab handle per layout row, left of the row band —
       workbench-only chrome (this file never runs on published pages).
       Handles are skipped when any row has no drawn nodes: without a
       box for every row there is no reliable drop geometry. */
    rowGrabRows = {};
    var secList = view.querySelectorAll('.doc-sec[data-dv-section]');
    for (var s = 0; s < secList.length; s++){
      var secEl = secList[s];
      if(inDetailPreview(secEl))continue;
      var old = secEl.querySelectorAll('g.dv-rowgrab');
      for (var o = 0; o < old.length; o++) old[o].parentNode.removeChild(old[o]);
      var anyNode = secEl.querySelector('g.node[data-dv-node]');
      if (!anyNode) continue;
      var secGi = parseInt(secEl.getAttribute('data-dv-section'), 10);
      var rows = sectionRowsFor(secGi);
      if (!rows) continue;
      rowGrabRows[secGi] = JSON.stringify(rows); /* also guard single-row group drags */
      if (rows.length < 2) continue;
      var boxes = sectionRowBoxes(secEl, rows);
      var complete = true;
      for (var b = 0; b < boxes.length; b++) if (!boxes[b]) complete = false;
      if (!complete) continue;
      var svg = anyNode.ownerSVGElement;
      for (var r = 0; r < boxes.length; r++){
        var box = boxes[r];
        var g = document.createElementNS(SVG_NS, 'g');
        g.setAttribute('class', 'dv-rowgrab');
        g.setAttribute('data-dv-row', String(r));
        var hx = Math.max(2, box.x1 - 30), hy = (box.y1 + box.y2) / 2 - 11;
        g.setAttribute('transform', 'translate(' + hx + ' ' + hy + ')');
        var bg = document.createElementNS(SVG_NS, 'rect');
        bg.setAttribute('class', 'dv-rowgrabbg');
        bg.setAttribute('width', '18'); bg.setAttribute('height', '22');
        bg.setAttribute('rx', '5');
        g.appendChild(bg);
        for (var dy = 0; dy < 3; dy++) for (var dx = 0; dx < 2; dx++){
          var dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('class', 'dv-rowgrabdot');
          dot.setAttribute('cx', String(6.5 + dx * 5));
          dot.setAttribute('cy', String(6 + dy * 5));
          dot.setAttribute('r', '1.4');
          g.appendChild(dot);
        }
        var tip = document.createElementNS(SVG_NS, 'title');
        tip.textContent = 'drag to move this row';
        g.appendChild(tip);
        svg.appendChild(g);
      }
    }
  }
  function updateRowDrag(ev){
    var rd = rowDrag;
    if (!rd || !rd.moved) return;
    if (!rd.boxes){
      var rows = sectionRowsFor(rd.gi);
      if (!rows || !rows[rd.row]){ cancelRowDrag(); return; }
      if (JSON.stringify(rows) !== rowGrabRows[rd.gi]){
        cancelRowDrag();
        inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
        return;
      }
      var boxes = sectionRowBoxes(rd.secEl, rows);
      for (var b = 0; b < boxes.length; b++) if (!boxes[b]){ cancelRowDrag(); return; }
      rd.boxes = boxes;
      rd.memberEls = [];
      var ids = builderFlatRowIds([rows[rd.row]]);
      for (var i = 0; i < ids.length; i++){
        var el = rd.secEl.querySelector('g.node[data-dv-node="' + cssQuote(ids[i]) + '"]');
        if (el && !el.classList.contains('dv-position-locked')){ el.classList.add('dv-dragsrc'); rd.memberEls.push(el); }
      }
      if (rd.grabEl) rd.grabEl.classList.add('dv-grabbing');
    }
    var ctm = rd.svg.getScreenCTM();
    if (!ctm) return;
    var inv;
    try { inv = ctm.inverse(); } catch (ex){ return; }
    var pt = svgPointAt(rd.svg, inv, ev.clientX, ev.clientY);
    if (!isFinite(pt.y)) return;
    /* insertion gaps: above row 0, between each adjacent pair, below the
       last — pick the one nearest the cursor */
    var boxes2 = rd.boxes, gapYs = [boxes2[0].y1 - 8];
    for (var k = 1; k < boxes2.length; k++)
      gapYs.push((boxes2[k - 1].y2 + boxes2[k].y1) / 2);
    gapYs.push(boxes2[boxes2.length - 1].y2 + 8);
    var gap = 0;
    for (var gI = 1; gI < gapYs.length; gI++)
      if (Math.abs(pt.y - gapYs[gI]) < Math.abs(pt.y - gapYs[gap])) gap = gI;
    if (gap === rd.row || gap === rd.row + 1){
      /* landing here changes nothing — show no line */
      rd.gap = null;
      if (rd.line) rd.line.setAttribute('visibility', 'hidden');
      return;
    }
    rd.gap = gap;
    var lx1 = Infinity, lx2 = -Infinity;
    for (var m = 0; m < boxes2.length; m++){
      if (lx1 > boxes2[m].x1) lx1 = boxes2[m].x1;
      if (lx2 < boxes2[m].x2) lx2 = boxes2[m].x2;
    }
    if (!rd.line){
      rd.line = document.createElementNS(SVG_NS, 'line');
      rd.line.setAttribute('class', 'dv-rowline');
      rd.svg.appendChild(rd.line);
    }
    rd.line.setAttribute('visibility', 'visible');
    rd.line.setAttribute('x1', String(lx1));
    rd.line.setAttribute('x2', String(lx2));
    rd.line.setAttribute('y1', String(gapYs[gap]));
    rd.line.setAttribute('y2', String(gapYs[gap]));
  }
  function updateGroupDrag(ev){
    var gd = groupDrag;
    if (!gd || !gd.moved) return;
    gd.pick = null;
    if (gd.line) gd.line.setAttribute('visibility', 'hidden');
    if (!gd.rows){
      var parsed = parseEditor();
      if (parsed.error){ cancelGroupDrag(); inspectorMessage(parsed.error); return; }
      var got = builderDiagram(session.text(), parsed.raw, gd.gi);
      if (got.error){ cancelGroupDrag(); inspectorMessage(got.error); return; }
      if (JSON.stringify(got.d.rows) !== gd.rowsJSON || gd.rowsJSON !== gd.renderRowsJSON){
        cancelGroupDrag();
        inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
        return;
      }
      gd.rows = got.d.rows;
      gd.raw = parsed.raw;
      gd.text = session.text();
      gd.members = Object.create(null);
      Object.keys(got.d.nodes || {}).forEach(function(id){
        if (got.d.nodes[id] && got.d.nodes[id].group === gd.key){
          var el = gd.secEl.querySelector('g.node[data-dv-node="' + cssQuote(id) + '"]');
          if (el && !el.classList.contains('dv-position-locked')){gd.members[id] = true;el.classList.add('dv-dragsrc');gd.memberEls.push(el);}
        }
      });
      gd.el.classList.add('dv-grabbing');
    }
    updateGapDrag(gd, ev, function(pick){
      return planMoveGroup(gd.text, gd.raw, gd.gi, gd.key, pick);
    }, cancelGroupDrag);
  }
  function updateNodeGapDrag(ev){
    var nd = nodeDrag;
    nd.pick = null;
    if (nd.line) nd.line.setAttribute('visibility', 'hidden');
    if (nd.target) return;
    var parsed = parseEditor();
    if (parsed.error){ cancelNodeDrag(); inspectorMessage(parsed.error); return; }
    var got = builderDiagram(session.text(), parsed.raw, nd.gi);
    if (got.error){ cancelNodeDrag(); inspectorMessage(got.error); return; }
    if (JSON.stringify(got.d.rows) !== nd.rowsJSON || nd.rowsJSON !== nd.renderRowsJSON){
      cancelNodeDrag();
      inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
      return;
    }
    nd.rows = got.d.rows;
    if (!nd.svg || !nd.svg.getScreenCTM) return;
    updateGapDrag(nd, ev, function(pick){
      return planMoveNode(session.text(), parsed.raw, nd.gi, nd.id, pick);
    }, cancelNodeDrag);
  }
  function updateGapDrag(gd, ev, planFor, cancel){
    var boxes = sectionRowBoxes(gd.secEl, gd.rows);
    if (!boxes.length){ cancel(); return; }
    for (var b = 0; b < boxes.length; b++) if (!boxes[b]){ cancel(); return; }
    var ctm = gd.svg.getScreenCTM();
    if (!ctm) return;
    var inv;
    try { inv = ctm.inverse(); } catch (ex){ return; }
    var pt = svgPointAt(gd.svg, inv, ev.clientX, ev.clientY);
    if (!isFinite(pt.x) || !isFinite(pt.y)) return;
    var row = -1;
    for (var r = 0; r < boxes.length; r++){
      if (pt.y >= boxes[r].y1 - 6 && pt.y <= boxes[r].y2 + 6){ row = r; break; }
    }
    var pick, x1, x2, y1, y2;
    if (row >= 0){
      /* Treat each slot as a little row to union every card in a stack. */
      var slots = gd.rows[row];
      var slotBoxes = sectionRowBoxes(gd.secEl, slots.map(function(slot){ return [slot]; }));
      for (var s = 0; s < slotBoxes.length; s++) if (!slotBoxes[s]){ cancel(); return; }
      var gapXs = builderSlotGapXs(slotBoxes);
      var slot = 0;
      for (var j = 1; j < gapXs.length; j++)
        if (Math.abs(pt.x - gapXs[j]) < Math.abs(pt.x - gapXs[slot])) slot = j;
      pick = {row: row, slot: slot};
      x1 = x2 = gapXs[slot]; y1 = boxes[row].y1 - 6; y2 = boxes[row].y2 + 6;
    } else {
      var gapYs = [boxes[0].y1 - 8];
      for (var k = 1; k < boxes.length; k++) gapYs.push((boxes[k - 1].y2 + boxes[k].y1) / 2);
      gapYs.push(boxes[boxes.length - 1].y2 + 8);
      var gap = 0;
      for (var g = 1; g < gapYs.length; g++)
        if (Math.abs(pt.y - gapYs[g]) < Math.abs(pt.y - gapYs[gap])) gap = g;
      pick = {gap: gap};
      x1 = Infinity; x2 = -Infinity;
      boxes.forEach(function(box){ x1 = Math.min(x1, box.x1); x2 = Math.max(x2, box.x2); });
      y1 = y2 = gapYs[gap];
    }
    /* The planner is also the no-op oracle, including whole-row removals
       and non-contiguous groups. Only a real destination gets a line. */
    var previewPlan=planFor(pick);if (previewPlan.error || previewPlan.noop) return;
    gd.pick = pick;
    if (!gd.line){
      gd.line = document.createElementNS(SVG_NS, 'line');
      gd.svg.appendChild(gd.line);
    }
    gd.line.setAttribute('class', row >= 0 ? 'dv-slotline' : 'dv-rowline');
    gd.line.setAttribute('visibility', 'visible');
    gd.line.setAttribute('x1', String(x1)); gd.line.setAttribute('x2', String(x2));
    gd.line.setAttribute('y1', String(y1)); gd.line.setAttribute('y2', String(y2));
  }
  life.listen(view,'mousedown', function(ev){
    if(inDetailPreview(ev.target))return;
    if (ev.button !== 0 || connect || ev.altKey) return;
    if (!ev.target.closest) return;
    if (targetFromEvent(ev)) pausePreview();
    var grabEl = ev.target.closest('g.dv-rowgrab');
    if (grabEl && !addToStep){
      var grabSec = grabEl.closest('.doc-sec');
      var grabNode = grabSec && grabSec.querySelector('g.node[data-dv-node]');
      if (grabSec && grabSec.hasAttribute('data-dv-section') && grabNode){
        rowDrag = {secEl: grabSec, svg: grabNode.ownerSVGElement, grabEl: grabEl,
                   gi: parseInt(grabSec.getAttribute('data-dv-section'), 10),
                   row: parseInt(grabEl.getAttribute('data-dv-row'), 10),
                   x0: ev.clientX, y0: ev.clientY,
                   moved: false, gap: null, boxes: null, line: null, memberEls: []};
        ev.preventDefault(); /* no text selection while dragging */
      }
      return;
    }
    var blockHandle=ev.target.closest('.dv-topology-handle'),blockReference=blockHandle && referenceTarget(blockHandle);
    var nodeEl = blockReference?findTargetEl(blockReference.target):ev.target.closest('g.node[data-dv-node]');
    if (nodeEl && !addToStep && !ev.target.closest('.nbackref, .nlink, a, button, [data-dv-handoff]')){
      var ndSec = nodeEl.closest('.doc-sec');
      if (ndSec && ndSec.hasAttribute('data-dv-section')){
        var ndGi = parseInt(ndSec.getAttribute('data-dv-section'), 10);
        nodeDrag = {el: nodeEl, secEl: ndSec, svg: nodeEl.ownerSVGElement, id: nodeEl.getAttribute('data-dv-node'),
                    gi: ndGi, rowsJSON: JSON.stringify(sectionRowsFor(ndGi)), renderRowsJSON: rowGrabRows[ndGi],
                    x0: ev.clientX, y0: ev.clientY, moved: false, target: null, pick: null, line: null};
        var startSnapshot=parseEditor(),startRecord=!startSnapshot.error && specSectionPaths(startSnapshot.raw)[ndGi];
        var startDiagram=startRecord && specValueAt(startSnapshot.raw,startRecord.diagram);
        var selectedGroup=!blockHandle && multiSel.length>1 && multiSel.some(function(t){return t.kind==='node' && t.section===ndGi && t.id===nodeDrag.id;});
        var topologyContext=session.topologyContext?session.topologyContext():null;
        if(startDiagram && session.resolve && typeof FlowTopology!=='undefined'){
          var resolvedDiagram;
          try{resolvedDiagram=specValueAt(session.resolve(startSnapshot.raw),startRecord.diagram);}catch(ex){cancelNodeDrag();inspectorMessage(ex.message);return;}
          var imported=FlowTopology.origin(resolvedDiagram,'nodes',nodeDrag.id);
          if(imported){
            if(!imported.position || !Array.isArray(startDiagram.topologyImports) || !startDiagram.topologyImports.some(function(imp){return imp.as===imported.as;})){
              cancelNodeDrag();inspectorMessage('Open the authored consumer from Canon to move its imported block.');return;
            }
            startDiagram=resolvedDiagram;nodeDrag.topologyImport=imported;nodeDrag.wholeImport=!!blockHandle;
            nodeDrag.contextKey=JSON.stringify(topologyContext);
            nodeDrag.topologyBoundaries=Array.from(ndSec.querySelectorAll('.dv-topology-boundary')).filter(function(boundary){
              var name=boundary.getAttribute('data-topology-import');return nodeDrag.wholeImport && (name===imported.as || name.indexOf(imported.as+'::')===0);
            });
            if(!selectedGroup){
              var importPositions=layout(startDiagram).pos;
              nodeDrag.members=(nodeDrag.wholeImport?imported.nodes:[nodeDrag.id]).map(function(id){
                var el=findTargetEl({kind:'node',section:ndGi,id:id});return {id:id,el:el,xy:el && nodeTranslateXY(el),origin:importPositions[id]};
              });
              if(nodeDrag.members.some(function(member){return !member.el || !member.xy || !member.origin;}))nodeDrag.selectionError='Render all imported nodes before moving the block.';
            }
          }
        }
        if(selectedGroup){
          var selected=startSnapshot.error?{error:startSnapshot.error}:builderSelectedFloats(startSnapshot.text,startSnapshot.raw,multiSel,topologyContext);
          nodeDrag.selectionError=selected.error;nodeDrag.lockBlocked=!!selected.noop;
          if(!selected.error){
            nodeDrag.selection=multiSel.map(function(t){return {kind:'node',section:t.section,id:t.id};});
            nodeDrag.diagram=selected.effective;
            if(selected.records.some(function(record){return !record.local;}))nodeDrag.contextKey=JSON.stringify(topologyContext);
            nodeDrag.members=selected.records.map(function(record){
              var target=multiSel.find(function(t){return t.kind==='node' && t.section===ndGi && t.id===record.id;}),el=target && findTargetEl(target);
              return {id:record.id,el:el,xy:el && nodeTranslateXY(el),origin:record.position,locked:record.local && builderNodePositionLocked(selected.d,record.id)};
            });
            if(nodeDrag.members.some(function(member){return !member.el || !member.xy || !member.origin;}))
              nodeDrag.selectionError='Render all selected nodes before moving them together.';
          }
        }
        if(!nodeDrag.topologyImport && !nodeDrag.selection && startDiagram && builderNodePositionLocked(startDiagram,nodeDrag.id))nodeDrag.lockBlocked=true;
        if(!nodeDrag.selectionError && startDiagram && (nodeDrag.selection || (startDiagram.floats || []).some(function(f){return f && f.id===nodeDrag.id;}))){
          if(startSnapshot.renderedText!=null && startSnapshot.renderedText!==startSnapshot.text){
            cancelNodeDrag();inspectorMessage('The JSON changed since the preview. Render it before moving a float.');return;
          }
          nodeDrag.floating=true;nodeDrag.snapshot=startSnapshot;nodeDrag.diagram=nodeDrag.diagram || startDiagram;
          nodeDrag.origin=layout(nodeDrag.diagram).pos[nodeDrag.id];
        }
        ev.preventDefault(); /* no text selection while dragging */
      }
      return;
    }
    var groupEl = ev.target.closest('g.grp[data-dv-group]');
    if (groupEl && !nodeEl && !addToStep){
      var gdSec = groupEl.closest('.doc-sec');
      var gdSvg = groupEl.ownerSVGElement;
      if (gdSec && gdSec.hasAttribute('data-dv-section') && gdSvg && gdSvg.getScreenCTM){
        var gdGi = parseInt(gdSec.getAttribute('data-dv-section'), 10);
        groupDrag = {el: groupEl, secEl: gdSec, svg: gdSvg, gi: gdGi,
                     key: groupEl.getAttribute('data-dv-group'),
                     rowsJSON: JSON.stringify(sectionRowsFor(gdGi)), renderRowsJSON: rowGrabRows[gdGi],
                     x0: ev.clientX, y0: ev.clientY, moved: false, pick: null, line: null, memberEls: []};
        ev.preventDefault();
      }
      return;
    }
    var coinEl = ev.target.closest('g.coin[data-dv-step][data-dv-coin-key]');
    if (coinEl){
      if (addToStep) return;
      var coinSvg = coinEl.ownerSVGElement, coinCtm = coinSvg && coinSvg.getScreenCTM && coinSvg.getScreenCTM();
      if (!coinCtm) return;
      var coinInv, coinStart;
      try {
        coinInv = coinCtm.inverse();
        coinStart = svgPointAt(coinSvg, coinInv, ev.clientX, ev.clientY);
      } catch (ex){ return; } /* non-invertible CTM: no drag, plain click still selects the step */
      if (!isFinite(coinStart.x) || !isFinite(coinStart.y)) return;
      var coinBase = coinEl.previousElementSibling, slot = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(coinEl.getAttribute('transform') || '');
      coinDrag = {snapshot:parseEditor(), contextKey:JSON.stringify(session.topologyContext()), el:coinEl,
                  base:coinBase && coinBase.classList.contains('coin-base') ? coinBase : null, svg:coinSvg, inv:coinInv,
                  x0:coinStart.x, y0:coinStart.y, cx0:ev.clientX, cy0:ev.clientY,
                  slot:{x:slot ? Number(slot[1]) : 0, y:slot ? Number(slot[2]) : 0},
                  transform:coinEl.getAttribute('transform'), dx:0, dy:0, moved:false};
      ev.preventDefault(); /* no text selection while dragging */
      return;
    }
    var lbl = ev.target.closest('text.lbl[data-dv-edge]');
    if (!lbl) return;
    var svg = lbl.ownerSVGElement;
    if (!svg || !svg.getScreenCTM) return;
    var ctm = svg.getScreenCTM();
    if (!ctm) return;
    var inv, start;
    try {
      inv = ctm.inverse();
      start = svgPointAt(svg, inv, ev.clientX, ev.clientY);
    } catch (ex){ return; } /* non-invertible CTM: no drag, plain click still works */
    if (!isFinite(start.x) || !isFinite(start.y)) return;
    drag = {snapshot:parseEditor(),context:session.topologyContext(),contextKey:JSON.stringify(session.topologyContext()),lbl: lbl, svg: svg, inv: inv, x0: start.x, y0: start.y, dx: 0, dy: 0, moved: false};
    ev.preventDefault(); /* no text selection while dragging */
  });
  life.listen(window,'mousemove', function(ev){
    if (rowDrag){
      var rdx = ev.clientX - rowDrag.x0, rdy = ev.clientY - rowDrag.y0;
      if (rdx * rdx + rdy * rdy > 25) rowDrag.moved = true; /* > 5px straight-line */
      if (rowDrag.moved) updateRowDrag(ev);
      return;
    }
    if (nodeDrag){
      var ddx = ev.clientX - nodeDrag.x0, ddy = ev.clientY - nodeDrag.y0;
      if (ddx * ddx + ddy * ddy > 25) nodeDrag.moved = true; /* > 5px straight-line */
      if (!nodeDrag.moved) return;
      if(nodeDrag.selectionError){var message=nodeDrag.selectionError;cancelNodeDrag();inspectorMessage(message);return;}
      if(nodeDrag.lockBlocked){showPositionLockFeedback(nodeDrag);return;}
      if(nodeDrag.floating){
        if(session.text()!==nodeDrag.snapshot.text || nodeDrag.contextKey!==undefined && JSON.stringify(session.topologyContext?session.topologyContext():null)!==nodeDrag.contextKey){cancelNodeDrag();inspectorMessage('The source changed during the drag. Move cancelled.');return;}
        if(nodeDrag.members){updateSelectedFloatGhosts(ev);return;}
        nodeDrag.el.classList.add('dv-dragsrc');updateNodeDragGhost(ev);return;
      }
      nodeDrag.el.classList.add('dv-dragsrc');
      var over = document.elementFromPoint(ev.clientX, ev.clientY);
      var tgt = over && over.closest ? over.closest('g.node[data-dv-node]') : null;
      if (tgt && (tgt === nodeDrag.el || !nodeDrag.secEl.contains(tgt) || tgt.classList.contains('dv-position-locked'))) tgt = null;
      if (nodeDrag.target && nodeDrag.target !== tgt) nodeDrag.target.classList.remove('dv-droptgt');
      if (tgt) tgt.classList.add('dv-droptgt');
      nodeDrag.target = tgt;
      updateNodeDragGhost(ev);
      updateNodeGapDrag(ev);
      return;
    }
    if (groupDrag){
      var gdx = ev.clientX - groupDrag.x0, gdy = ev.clientY - groupDrag.y0;
      if (gdx * gdx + gdy * gdy > 25) groupDrag.moved = true;
      if (groupDrag.moved) updateGroupDrag(ev);
      return;
    }
    if (coinDrag){
      var cdx = ev.clientX - coinDrag.cx0, cdy = ev.clientY - coinDrag.cy0;
      if (cdx * cdx + cdy * cdy > 25) coinDrag.moved = true; /* > 5px straight-line */
      if (!coinDrag.moved) return;
      var cpt = svgPointAt(coinDrag.svg, coinDrag.inv, ev.clientX, ev.clientY);
      coinDrag.dx = cpt.x - coinDrag.x0; coinDrag.dy = cpt.y - coinDrag.y0;
      var move = 'translate(' + (coinDrag.slot.x + coinDrag.dx) + ' ' + (coinDrag.slot.y + coinDrag.dy) + ')';
      coinDrag.el.setAttribute('transform', move);
      if (coinDrag.base) coinDrag.base.setAttribute('transform', move);
      coinDrag.el.classList.add('dv-dragsrc');
      return;
    }
    if (!drag) return;
    var pt = svgPointAt(drag.svg, drag.inv, ev.clientX, ev.clientY);
    drag.dx = pt.x - drag.x0;
    drag.dy = pt.y - drag.y0;
    if (drag.dx * drag.dx + drag.dy * drag.dy > 9) drag.moved = true; /* > 3 viewBox units, straight-line */
    if (drag.moved) drag.lbl.setAttribute('transform', 'translate(' + drag.dx + ' ' + drag.dy + ')');
  });
  life.listen(window,'mouseup', function(){
    if (rowDrag){
      var rd = rowDrag;
      var rdGap = rd.gap, rdMoved = rd.moved;
      cancelRowDrag(); /* classes + line off before any re-render */
      if (!rdMoved) return;
      suppressClick = true;
      life.delay(function(){ suppressClick = false; }, 0);
      if (rdGap == null) return; /* released on a no-move gap */
      var to = rdGap <= rd.row ? rdGap : rdGap - 1;
      if (to === rd.row) return;
      var rdParsed = parseEditor();
      if (rdParsed.error){ inspectorMessage(rdParsed.error); return; }
      var rdRec = specSectionPaths(rdParsed.raw)[rd.gi];
      var rdD = rdRec ? specValueAt(rdParsed.raw, rdRec.diagram) : null;
      if (!rdD || JSON.stringify(rdD.rows) !== rowGrabRows[rd.gi]){
        inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
        return;
      }
      var rdPlan = planMoveRow(session.text(), rdParsed.raw, rd.gi, rd.row, to);
      if (rdPlan.error){ inspectorMessage(rdPlan.error); return; }
      if(!session.accept(rdPlan,{snapshot:rdParsed,beforePublish:clearMultiSelect}))return;
      rehighlight();
      return;
    }
    if (nodeDrag){
      var nd = nodeDrag;
      cancelNodeDrag();
      if (!nd.moved) return; /* a plain click: selection proceeds normally */
      suppressClick = true;
      life.delay(function(){ suppressClick = false; }, 0);
      if (!nd.target && !nd.pick && !nd.position && !nd.delta) return; /* released without a destination */
      var ndParsed = parseEditor();
      if (ndParsed.error){ inspectorMessage(ndParsed.error); return; }
      var ndPlan;
      if(nd.floating){
        if(ndParsed.text!==nd.snapshot.text || ndParsed.project!==nd.snapshot.project || !nd.el.isConnected || ndParsed.renderedText!=null && ndParsed.renderedText!==ndParsed.text || nd.contextKey!==undefined && JSON.stringify(session.topologyContext?session.topologyContext():null)!==nd.contextKey){inspectorMessage('The source changed during the drag. Move cancelled.');return;}
        if(nd.selection){
          ndPlan=planTransformFloats(session.text(),ndParsed.raw,nd.selection,{type:'move',dx:nd.delta.dx,dy:nd.delta.dy},session.topologyContext?session.topologyContext():null);
          applyPlan(ndPlan,null,ndParsed);return;
        }else if(nd.topologyImport){
          ndPlan=nd.wholeImport?planPlaceTopologyImport(session.text(),ndParsed.raw,nd.gi,nd.topologyImport.as,
            nd.topologyImport.position.x+nd.delta.dx,nd.topologyImport.position.y+nd.delta.dy):
            planPlaceTopologyNode(session.text(),ndParsed.raw,nd.gi,nd.topologyImport.as,nd.id,
              nd.origin.cx+nd.delta.dx,nd.origin.cy+nd.delta.dy,session.topologyContext());
        }else ndPlan=planPlaceFloat(session.text(),ndParsed.raw,nd.gi,nd.id,nd.position.x,nd.position.y);
      }else if (nd.target){
        ndPlan = planSwapNodes(session.text(), ndParsed.raw, nd.gi, nd.id,
                                 nd.target.getAttribute('data-dv-node'));
      } else {
        var ndGot = builderDiagram(session.text(), ndParsed.raw, nd.gi);
        if (ndGot.error){ inspectorMessage(ndGot.error); return; }
        if (JSON.stringify(ndGot.d.rows) !== nd.rowsJSON || nd.rowsJSON !== nd.renderRowsJSON){
          inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
          return;
        }
        ndPlan = planMoveNode(session.text(), ndParsed.raw, nd.gi, nd.id, nd.pick);
        if (ndPlan.error === 'already there') return;
      }
      if (ndPlan.error){ inspectorMessage(ndPlan.error); return; }
      if(!session.accept(ndPlan,{snapshot:ndParsed,beforePublish:clearMultiSelect}))return;
      session.target = {section: nd.gi, kind: 'node', id: nd.id};
      session.insertSection = nd.gi;
      rehighlight();
      renderInspector();
      return;
    }
    if (groupDrag){
      var gd = groupDrag;
      cancelGroupDrag();
      if (!gd.moved) return;
      suppressClick = true;
      life.delay(function(){ suppressClick = false; }, 0);
      var gdParsed = parseEditor();
      if (gdParsed.error){ inspectorMessage(gdParsed.error); return; }
      var gdRec = specSectionPaths(gdParsed.raw)[gd.gi];
      var gdD = gdRec ? specValueAt(gdParsed.raw, gdRec.diagram) : null;
      if (!gdD || JSON.stringify(gdD.rows) !== gd.rowsJSON){
        inspectorMessage('the JSON rows changed since the last render — click Render, then drag');
        return;
      }
      if (!gd.pick) return;
      var gdPlan = planMoveGroup(session.text(), gdParsed.raw, gd.gi, gd.key, gd.pick);
      if (gdPlan.error){
        if (gdPlan.error !== 'already there') inspectorMessage(gdPlan.error);
        return;
      }
      if(!session.accept(gdPlan,{snapshot:gdParsed,beforePublish:clearMultiSelect}))return;
      session.target = {section: gd.gi, kind: 'group', id: gd.key};
      session.insertSection = gd.gi;
      rehighlight();
      renderInspector();
      return;
    }
    if (coinDrag){
      var cd = coinDrag;
      cancelCoinDrag();
      if (!cd.moved) return; /* a plain click: selects the step as before */
      suppressClick = true;
      life.delay(function(){ suppressClick = false; }, 0);
      var cdSec = cd.el.closest('.doc-sec');
      var cdGi = cdSec ? parseInt(cdSec.getAttribute('data-dv-section'), 10) : NaN, cdIdx = parseInt(cd.el.getAttribute('data-dv-step'), 10);
      if (isNaN(cdGi) || isNaN(cdIdx)) return;
      var cdParsed = parseEditor();
      if (cdParsed.error){ inspectorMessage(cdParsed.error); return; }
      if(cdParsed.text!==cd.snapshot.text || cdParsed.project!==cd.snapshot.project || !cd.el.isConnected || cdParsed.renderedText!=null && cdParsed.renderedText!==cdParsed.text || JSON.stringify(session.topologyContext())!==cd.contextKey){inspectorMessage('The source changed. Step circle move cancelled.');return;}
      var cdPlan = planStepCoinOffset(cdParsed.text, cdParsed.raw, cdGi, cdIdx, cd.el.getAttribute('data-dv-coin-key'), {dx:cd.slot.x + cd.dx, dy:cd.slot.y + cd.dy});
      if (cdPlan.error){ inspectorMessage(cdPlan.error); return; }
      if(!session.accept(cdPlan,{snapshot:cdParsed,beforePublish:clearMultiSelect}))return;
      session.target = {section: cdGi, kind: 'step', index: cdIdx};
      session.insertSection = cdGi;
      rehighlight();
      renderInspector();
      return;
    }
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!d.moved){ d.lbl.removeAttribute('transform'); return; }
    suppressClick = true; /* the click after a real drag is not a selection */
    /* that click fires (if at all) before timeouts run — self-clear so a
       drag released off-target cannot swallow the NEXT genuine click */
    life.delay(function(){ suppressClick = false; }, 0);
    d.lbl.removeAttribute('transform');
    var secEl = d.lbl.closest('.doc-sec');
    var gi = secEl ? parseInt(secEl.getAttribute('data-dv-section'), 10) : NaN;
    var idx = parseInt(d.lbl.getAttribute('data-dv-edge'), 10);
    if (isNaN(gi) || isNaN(idx)) return;
    var parsed = parseEditor();
    if (parsed.error){ inspectorMessage(parsed.error); return; }
    var target = {section: gi, kind: 'edge', index: idx};
    if(parsed.text!==d.snapshot.text || parsed.project!==d.snapshot.project || !d.lbl.isConnected || parsed.renderedText!=null && parsed.renderedText!==parsed.text || JSON.stringify(session.topologyContext())!==d.contextKey){inspectorMessage('The source changed. Label move cancelled.');return;}
    var edgeTarget=builderEdgeLayoutTarget(parsed.text,parsed.raw,gi,idx,null,d.context);
    if(edgeTarget.error){inspectorMessage(edgeTarget.error);return;}
    var e=edgeTarget.edge;
    var newDx=Math.round((typeof e.labelDx==='number'?e.labelDx:0)+d.dx),newDy=Math.round((typeof e.labelDy==='number'?e.labelDy:0)+d.dy);
    var plan=planEdgeLayout(parsed.text,parsed.raw,gi,idx,edgeTarget.key,{labelDx:newDx===0 && !edgeTarget.owner?null:newDx,labelDy:newDy===0 && !edgeTarget.owner?null:newDy},d.context);
    if (plan.error){ inspectorMessage(plan.error); return; }
    if(!session.accept(plan,{snapshot:parsed,beforePublish:clearMultiSelect}))return;
    session.target = target;
    session.insertSection = gi;
    rehighlight();
    renderInspector();
  });

  life.listen(view,'click', function(ev){
    if(inDetailPreview(ev.target))return;
    if (suppressClick){ suppressClick = false; return; }
    var target = targetFromEvent(ev);
    if (target) pausePreview();
    if (addToStep){
      handleAddToStepClick(target);
      return;
    }
    if (connect){
      handleConnectClick(target);
      return;
    }
    if (!target) return;
    if(ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && target.kind==='node'){
      ev.preventDefault();startConnect(target.section,target.id);return;
    }
    if (ev.shiftKey || ev.metaKey || ev.ctrlKey){
      toggleMultiSelect(target);
      focusPointerSelection(ev,target);
      return;
    }
    if (multiSel.length) clearMultiSelect(); /* a plain click is single-select again */
    selectTarget(target, false, true);
    focusPointerSelection(ev,target);
  });

  function focusPointerSelection(ev,target){
    if(!spatial || ev.detail===0 || ['node','panel'].indexOf(target.kind)<0)return;
    if(ev.target.closest('a,button,summary,[role="button"],input,select,textarea,[contenteditable],.dv-text-editor,.explore-window-grip,.explore-window-resize,.explore-window-edge'))return;
    spatial.focusSelection(target);
  }


  /* ---- keyboard: Esc clears/cancels, Delete removes the selection ---- */
  life.listen(document,'keydown', function(ev){
    if(inDetailPreview(ev.target) || inDetailPreview(document.activeElement))return;
    if (opts.isActive && !opts.isActive()) return;
    if(document.querySelector('#object-clipboard[open], #panel-picker[open], #diagram-add-menu[open]'))return;
    if (ev.key === 'Escape'){
      if(ev.defaultPrevented)return; /* an owned importer consumed Escape */
      if (drag){drag.lbl.removeAttribute('transform');drag=null;ev.preventDefault();return;}
      /* A cancel consumes this Esc (#1243: later listeners such as the Links highlight skip it). */
      if (rowDrag){ cancelRowDrag(); ev.preventDefault(); return; }
      if (nodeDrag){ cancelNodeDrag(); ev.preventDefault(); return; }
      if (groupDrag){ cancelGroupDrag(); ev.preventDefault(); return; }
      if(opts.dismissOverlay()){ev.preventDefault();return;}
      if (addToStep){ cancelAddToStep('add-to-step ended'); ev.preventDefault(); return; }
      if (connect){ cancelConnect('connect cancelled'); ev.preventDefault(); return; }
      if (multiSel.length){ clearMultiSelect(); dropMultiUI(); return; }
      if (session.target){
        session.target = null;
        setSelected(null);
        if (guide) guide.hidden = true;
        retireInspector();
      }
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace'){
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' ||
                 ae.tagName === 'BUTTON' || ae.isContentEditable)) return;
      if (multiSel.length){
        ev.preventDefault();
        if (addToStep){
          formError('finish ADD TO STEP first (DONE or Esc) — delete is paused while the mode is armed');
          return;
        }
        bulkDeleteSelected();
        return;
      }
      // Document and Status board settings are not deletable objects.
      if (!session.target || session.target.kind === 'document' || session.target.kind === 'board') return;
      ev.preventDefault();
      if (addToStep){
        formError('finish ADD TO STEP first (DONE or Esc) — delete is paused while the mode is armed');
        return;
      }
      deleteCurrent();
    }
  });


  function cancelGestures(){
    closeReferenceMenu(false);
    if(spatial)spatial.clear();
    curveEditor.cancel();metricsCardEditor.cancel();
    cancelNodeDrag();cancelGroupDrag();cancelRowDrag();cancelCoinDrag();
    if(drag){drag.lbl.removeAttribute('transform');drag=null;}
  }
  life.listen(window,'keydown',function(ev){
    if(ev.key!=='Escape')return;
    if(drag){drag.lbl.removeAttribute('transform');drag=null;ev.preventDefault();ev.stopImmediatePropagation();}
    else if(coinDrag){cancelCoinDrag();ev.preventDefault();ev.stopImmediatePropagation();}
  },true);
  life.listen(window,'blur',cancelGestures);
  life.listen(window,'pointercancel',cancelGestures);
  life.listen(src,'input',function(){if(drag){drag.lbl.removeAttribute('transform');drag=null;}cancelCoinDrag();if(connect)cancelConnect('Connection cancelled — the source changed.');});
  life.listen(window,'blur',function(){if(connect)cancelConnect('Connection cancelled');});
  function beforeReplace(request){
    textEditor.clear();
    inlineEditor.clear();
    var retention=request && request.retention || {};
    pathReorder.beforeReplace();
    cancelGestures();
    if(!retention.multi && multiSel.length){clearMultiSelect();dropMultiUI();}
    if(connect)cancelConnect('connect cancelled — the page re-rendered');
    if(addToStep && !retention.addMode)cancelAddToStep('add-to-step ended — the page re-rendered');
    setSelected(null);
  }
  function retire(){
    textEditor.clear();
    inlineEditor.clear();
    curveEditor.clear();
    pathReorder.retire();
    cancelGestures();clearConnectChrome();addToStep=null;connect=null;clipboardHomeTarget=null;suppressClick=false;
    if(buildRow)buildRow.classList.remove('dv-connectmode');
    clearAddModeChrome();clearMultiSelect();clearStepMarkers();setSelected(null);rowGrabRows={};
  }
  return {
    refreshInlineText:life.guard(function(){inlineEditor.refresh();}),
    editInlineText:life.guard(function(el,creation,selectAll){inlineEditor.open(el,creation,selectAll);}),
    editText:life.guard(function(el){textEditor.open(el);}),
    setSelected:life.guard(setSelected),
    updateTargetLabel:life.guard(updateTargetLabel),
    markInsertTarget:life.guard(markInsertTarget),
    findTargetEl:life.guard(findTargetEl),
    rehighlight:life.guard(rehighlight),
    clearStepMarkers:life.guard(clearStepMarkers),
    stepperFor:life.guard(stepperFor),
    pausePreview:life.guard(pausePreview),
    syncBoardToSelectedStep:life.guard(syncBoardToSelectedStep),
    applyStepMarkers:life.guard(applyStepMarkers),
    clipboardSelection:life.guard(clipboardSelection),
    homeClipboardSelect:life.guard(homeClipboardSelect),
    clipboardDestination:life.guard(clipboardDestination),
    deleteCurrent:life.guard(deleteCurrent),
    clearMultiSelect:life.guard(clearMultiSelect),
    reapplyMultiSel:life.guard(reapplyMultiSel),
    bulkDeleteSelected:life.guard(bulkDeleteSelected),
    selectTarget:life.guard(selectTarget),
    selectSpatial:life.guard(selectSpatial),
    toggleMultiSelect:life.guard(toggleMultiSelect),
    cancelAddToStep:life.guard(cancelAddToStep),
    cancelConnect:life.guard(cancelConnect),
    startConnect:life.guard(startConnect),
    applyRowGrabs:life.guard(applyRowGrabs),
    clearHome:life.guard(function(){clipboardHomeTarget=null;}),
    adding:function(){return life.alive()?addToStep:null;},connecting:function(){return life.alive()?connect:null;},
    selection:function(){return life.alive()?multiSel:[];},
    selectAllNodes:function(){return life.alive() && spatial.selectAllNodes();},
    inspectSelection:life.guard(inspectSelection),
    spatialActions:function(host,lifetime){return spatial.actions(host,lifetime);},
    busy:function(){return life.alive() && !!(addToStep || connect || drag || rowDrag || nodeDrag || groupDrag || coinDrag || pathReorder.busy() || curveEditor.busy() || metricsCardEditor.busy());},
    toggleAdding:life.guard(function(t){if(addToStep){cancelAddToStep(null);return;}if(connect)cancelConnect(null);addToStep={section:t.section,step:t.index};addToStepStatus();renderInspector();}),
    beforeReplace:life.guard(beforeReplace),retire:life.guard(retire),
    destroy:function(){if(!life.alive())return;life.destroy();retire();
      Array.prototype.forEach.call(view.querySelectorAll('.dv-rowgrab,.dv-topology-boundary,.home-layout-button,.dv-inserttarget-tag'),function(el){el.remove();});
      Array.prototype.forEach.call(view.querySelectorAll('.dv-inserttarget'),function(el){el.classList.remove('dv-inserttarget');});
    }
  };
}
