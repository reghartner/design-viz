/* Instance-owned form DOM, panel editor cache and deferred refresh. Commands and
   read models remain shared leaves; source/history publication belongs to session. */
function createBuilderInspector(opts){
  var document=opts.document,guide=opts.guide,session=opts.session,modes=opts.modes;
  var panelEditors=Object.create(null),inspectorScrollKey=null,invalidateEffectiveState=null,invalidateExtraction=null,invalidateTopologyExport=null,invalidateAlignment=null,invalidateEdgeEndpoints=null;
  var OPEN_VOCABULARY=new Set(),OPEN_INITIAL_EDITORS=new Map(),OPEN_PATCH_EDITORS=new Set(),CUSTOM_PANEL_FOLDS=new Map(),TRACE_MATCH_DRAFTS=new Map(),TRACE_SPAN_DRAFTS=new Map(),TRACE_SCOPE_VIEW=new Map(),REVEAL_TRACE_SPANS=null,TRACE_MATCH_REVEALED=new Set(),traceMatchCache=null,OPEN_EFFECTIVE_STATE=false,OPEN_EFFECTIVE_PANELS=new Set(),OPEN_STORY_TIME=false,OPEN_DOCUMENT_ADVANCED=false,BOARD_READY_TEXT=null,FORM_NOTICE=null;
  // #1255: unsaved Metrics editor New … fields for the current selection.
  var METRICS_DRAFTS=new Map();
  var disposed=false,refreshTimer=null,refreshVersion=0,formLife=createWorkbenchLifetime();
  var proseDraft={key:null,fields:Object.create(null)};
  // #1233: uncommitted New log search text in Status board settings; cleared when the selection changes.
  var LOG_SEARCH_DRAFTS=new Map();
  // #1239: uncommitted new allowed attribute text in Status board settings → Traces; cleared when the selection changes.
  var TRACE_CONNECTION_DRAFTS=new Map();
  // #1237: uncommitted New dependency text and the focus target after a dependency edit; cleared when the selection changes.
  var JIRA_DRAFTS=new Map();
  function listen(target,type,fn,options){return formLife.listen(target,type,fn,options);}
  function retireForm(){formLife.destroy();formLife=createWorkbenchLifetime();invalidateExtraction=null;invalidateTopologyExport=null;invalidateAlignment=null;invalidateEdgeEndpoints=null;}
  var prefix='dv-inspector-'+Math.random().toString(36).slice(2);
  var accentListId=prefix+'-accents',groupListId=prefix+'-groups';
  function parseEditor(){return session.snapshot();}
  /* #1254 item 27: in a document that imports nodes, session.accept refuses a source whose combined
     document is invalid. Its default editError replaces the whole Inspector; an Inspector edit passes
     its own, so the form, the typed text and the Undo history stay and the message is shown in the form.
     accept resolves once; nothing here resolves again. */
  function inFormEditError(message){formError('This edit was not applied: '+message);}
  function applyPlan(plan,options,snapshot){
    return !disposed && opts.apply(plan,Object.assign({},options || {},{editError:inFormEditError}),snapshot);
  }
  function selectRange(range,force){if(!disposed)return opts.selection.range(range,force);}
  function selectTarget(target,focus,keepTool){if(!disposed)return opts.selection.select(target,focus,keepTool);}
  function rehighlight(){if(!disposed)return opts.selection.rehighlight();}
  function stepperFor(section){return disposed?null:opts.preview.stepper(section);}
  function findTargetEl(target){return opts.preview.targetElement(target);}
  function revealInspector(){opts.surface.reveal();}
  function hideDiff(){opts.surface.hideDiff();}
  function clipboard(){return disposed?null:opts.clipboard.current();}
  function clipboardToolbar(){return !!(opts.clipboard.toolbar && opts.clipboard.toolbar());}
  var TRACE_SPAN_DRAFT_OWNER=null;
  // The carrier a selection names in this project, independent of how it was published: a connection by its from->to key.
  function traceSpanDraftOwner(){
    var t=session.target;if(!t)return null;var project=session.snapshot().project;
    if(t.kind!=='edge')return JSON.stringify([project,t.kind,t.section,t.id,t.kind==='node'?null:t.index]);
    var key=null;
    try{var snap=session.snapshot(),raw=snap.error?null:session.resolve?session.resolve(snap.raw):snap.raw,rec=raw && specSectionPaths(raw)[t.section],d=rec && specValueAt(raw,rec.diagram),e=d && Array.isArray(d.edges)?d.edges[t.index]:null;if(e)key=builderEdgeKey(e);}catch(ex){key=null;}
    return JSON.stringify([project,'edge',t.section,key || t.index]);
  }
  function targetIdentity(){
    var t=session.target;
    return t?JSON.stringify([session.snapshot().project,t.kind,t.section,t.id,t.index,t.bulletPath,t.card,t.block,t.tab,t.pathId,t.layoutId]):null;
  }
  function multiIdentity(targets){
    return JSON.stringify([session.snapshot().project,targets.map(function(t){
      return JSON.stringify([t.kind,t.section,t.id,t.index,t.key,t.bulletPath,t.card,t.block,t.tab,t.pathId]);
    }).sort()]);
  }
  function beginForm(identity){
    var same=identity===inspectorScrollKey;
    var previous={focus:same?captureFocus():null,scroll:same?guide.scrollTop:0,sizes:same?captureTextareaSizes():null,disclosures:same?captureDisclosures():null};
    // A Links "Edit in Inspect" request is for the very next render of that carrier (#1290 PR 8):
    // rendering anything else first drops it, so a later ordinary click opens nothing.
    if(REVEAL_TRACE_SPANS && REVEAL_TRACE_SPANS!==revealKey(session.target))REVEAL_TRACE_SPANS=null;
    if(!same){
      OPEN_VOCABULARY.clear();OPEN_INITIAL_EDITORS.clear();OPEN_PATCH_EDITORS.clear();CUSTOM_PANEL_FOLDS.clear();TRACE_MATCH_DRAFTS.clear();TRACE_SCOPE_VIEW.clear();TRACE_MATCH_REVEALED.clear();
      OPEN_EFFECTIVE_STATE=false;OPEN_EFFECTIVE_PANELS.clear();OPEN_STORY_TIME=false;OPEN_DOCUMENT_ADVANCED=false;BOARD_READY_TEXT=null;FORM_NOTICE=null;
      LOG_SEARCH_DRAFTS.clear();TRACE_CONNECTION_DRAFTS.clear();JIRA_DRAFTS.clear();
    }
    if(!same)METRICS_DRAFTS.clear();
    /* #1413 (local run 142af956): a rebuild for the same node or connection keeps unsaved Trace spans text
       (New span, New attribute), also when the selection is re-published in another form (an edge by index,
       then with its key) or after the Inspector was retired and rebuilt. Only another carrier clears it. */
    var spanOwner=traceSpanDraftOwner();
    if(spanOwner!==TRACE_SPAN_DRAFT_OWNER){TRACE_SPAN_DRAFTS.clear();TRACE_SPAN_DRAFT_OWNER=spanOwner;}
    retireForm();
    inspectorScrollKey=identity;invalidateEffectiveState=null;
    revealInspector();guide.hidden=false;guide.innerHTML='';
    return previous;
  }
  function finishForm(previous){
    /* Defaults apply to a new authored selection. Same-selection refreshes
       restore the live DOM choice, including custom panel disclosures. */
    disclosureNodes().forEach(function(fold){
      var key=fold.getAttribute('data-inspector-disclosure');
      if(fold.hasAttribute('data-inspector-reveal'))fold.open=true;
      else if(previous.disclosures && Object.prototype.hasOwnProperty.call(previous.disclosures,key))fold.open=previous.disclosures[key];
      else if(!previous.disclosures)fold.open=fold.hasAttribute('data-inspector-open');
    });
    assignControlKeys();restoreTextareaSizes(previous.sizes);restoreFocus(previous.focus);guide.scrollTop=previous.scroll;
    if(REVEAL_TRACE_SPANS && REVEAL_TRACE_SPANS===revealKey(session.target))REVEAL_TRACE_SPANS=null;
  }
  // The carrier a Links "Edit in Inspect" asked for (#1290 PR 8); another selection's render leaves the request.
  function revealKey(t){return t?JSON.stringify([t.kind,t.section,t.kind==='node'?t.id:t.index]):'';}
  function disclosureNodes(){
    /* Omit changing patch summaries and collection counts from the identity. */
    var counts=Object.create(null),folds=Array.from(guide.querySelectorAll('details'));
    folds.forEach(function(fold){
      var parent=fold.parentNode && fold.parentNode.closest('details'),row=fold.closest('.frow'),label=row && row.querySelector('.flab');
      var summary=fold.querySelector('summary'),title=summary?summary.textContent.split(' · ')[0].replace(/\s+\(\d+\)$/,''):'';
      var name=JSON.stringify([parent && parent.getAttribute('data-inspector-disclosure'),fold.className,fold.getAttribute('data-panel-id'),label?label.textContent:'',title]);
      var index=counts[name] || 0;counts[name]=index+1;fold.setAttribute('data-inspector-disclosure',name+':'+index);
    });return folds;
  }
  function captureDisclosures(){
    var state=Object.create(null);disclosureNodes().forEach(function(fold){state[fold.getAttribute('data-inspector-disclosure')]=fold.open;});return state;
  }
  function captureTextareaSizes(){
    var sizes=Object.create(null);
    Array.prototype.forEach.call(guide.querySelectorAll('textarea'),function(control){
      var key=control.getAttribute('data-inspector-control');
      // Native resizing writes inline dimensions. Leave CSS-sized controls fluid.
      if(key && (control.style.height || control.style.width))sizes[key]={height:control.style.height,width:control.style.width};
    });
    return sizes;
  }
  function restoreTextareaSizes(sizes){
    if(!sizes)return;
    Array.prototype.forEach.call(guide.querySelectorAll('textarea'),function(control){
      var size=sizes[control.getAttribute('data-inspector-control')];
      if(size){control.style.height=size.height;control.style.width=size.width;}
    });
  }
  function cancelRefresh(){
    refreshVersion++;
    if(refreshTimer!=null)opts.cancel(refreshTimer);
    refreshTimer=null;
  }
  function assignControlKeys(){
    var counts=Object.create(null);
    Array.prototype.forEach.call(guide.querySelectorAll('input,textarea,select,button'),function(control){
      var row=control.closest('.frow'),label=row && row.querySelector('.flab');
      // #1254 item 18: buttons keep focus across a refresh; their text names them.
      var name=control.tagName==='BUTTON'?JSON.stringify([label?label.textContent:'',control.getAttribute('aria-label'),control.textContent,'BUTTON']):
        JSON.stringify([label?label.textContent:'',control.getAttribute('aria-label'),
        control.getAttribute('placeholder'),control.tagName,control.type || '']);
      var index=counts[name] || 0;counts[name]=index+1;
      control.setAttribute('data-inspector-control',name+':'+index);
    });
  }
  function focusControls(){return Array.prototype.slice.call(guide.querySelectorAll('[data-inspector-control]'));}
  function controlKey(control){return control.getAttribute('data-inspector-control');}
  function shownControl(control){
    if(control.disabled)return false;
    for(var at=control.parentNode;at && at!==guide;at=at.parentNode)if(at.tagName==='DETAILS' && !at.open)return false;
    return true;
  }
  function captureFocus(){
    var active=document.activeElement;
    if(!active || !guide.contains(active) || !active.getAttribute)return null;
    var key=active.getAttribute('data-inspector-control');
    if(!key)return null;
    var controls=focusControls();
    return {key:key,start:active.selectionStart,end:active.selectionEnd,direction:active.selectionDirection,
      scrollTop:active.scrollTop,scrollLeft:active.scrollLeft,index:controls.indexOf(active),keys:controls.map(controlKey),
      adding:active.tagName==='BUTTON' && /^(\+ )?add\b/i.test(String(active.textContent).trim())};
  }
  /* After an Add button, the first control of a container that is entirely new (a new signal, template or
     environment); otherwise the first new control. Its folds open so it can take focus. */
  function addedControl(saved,controls){
    var known=new Set(saved.keys),fresh=controls.filter(function(control){return !known.has(controlKey(control)) && !control.disabled;});
    var whole=fresh.find(function(control){
      var box=control.closest('fieldset,details');
      return box && box!==guide && Array.prototype.every.call(box.querySelectorAll('[data-inspector-control]'),function(item){return !known.has(controlKey(item));});
    });
    var found=whole || fresh[0] || null;
    for(var at=found && found.parentNode;at && at!==guide;at=at.parentNode)if(at.tagName==='DETAILS')at.open=true;
    return found;
  }
  function restoreFocus(saved){
    if(!saved)return;
    var controls=focusControls(),found=saved.adding?addedControl(saved,controls):null;
    if(!found)found=controls.find(function(control){return controlKey(control)===saved.key;}) || null;
    // A removed row: the control now in its place, or the nearest shown one after it, then before it.
    if(!found && saved.index>=0){
      for(var i=Math.min(saved.index,controls.length-1);i<controls.length && !found;i++)if(i>=0 && shownControl(controls[i]))found=controls[i];
      for(var j=Math.min(saved.index,controls.length)-1;j>=0 && !found;j--)if(shownControl(controls[j]))found=controls[j];
    }
    if(!found)return;
    found.focus({preventScroll:true});
    if(typeof saved.start==='number' && found.setSelectionRange){
      try{found.setSelectionRange(saved.start,saved.end,saved.direction);}catch(ex){/* select/number controls have no text caret */}
    }
    found.scrollTop=saved.scrollTop;found.scrollLeft=saved.scrollLeft;
  }
  function retire(){cancelRefresh();retireForm();invalidateEffectiveState=null;inspectorScrollKey=null;opts.surface.retire();}

function flashPositionLine(){
    /* one background pulse on the "step 2 of 3" line — the visible proof
       that a move happened when the form fields themselves look the same */
    var pos = guide && guide.querySelector('.gpos');
    if (!pos) return;
    pos.classList.remove('gposflash');
    void pos.offsetWidth; /* restart the animation */
    pos.classList.add('gposflash');
  }

/* ================= inspector: forms that write the JSON ================= */

  function inspectorMessage(text, keepTool, keepDisclosure){
    if(disposed)return;
    cancelRefresh();retireForm();
    if (!guide) return;
    opts.surface.show(keepTool);
    if(!keepDisclosure)revealInspector();
    guide.hidden = false;
    guide.innerHTML = '';
    var n = document.createElement('div');
    n.className = 'gerr'; n.textContent = text;
    guide.appendChild(n);
  }

/* #1254 item 16: the control whose commit is running, so a refusal or note is shown beside it. */
  var activeControl=null;
  function withControl(control,fn){var previous=activeControl;activeControl=control;try{return fn();}finally{activeControl=previous;}}
  function messageControl(){
    if(activeControl && guide.contains(activeControl))return activeControl;
    var active=document.activeElement;
    return active && active!==guide && guide.contains(active) && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(active.tagName)?active:null;
  }
  function clearFieldMessages(){
    Array.prototype.forEach.call(guide.querySelectorAll('.field-message'),function(node){node.remove();});
    Array.prototype.forEach.call(guide.querySelectorAll('[data-field-message-for]'),function(control){
      control.removeAttribute('aria-invalid');
      var before=control.getAttribute('data-field-message-for');
      if(before)control.setAttribute('aria-describedby',before);else control.removeAttribute('aria-describedby');
      control.removeAttribute('data-field-message-for');
    });
  }
  function fieldMessage(text,kind){
    if(!guide)return;
    clearFieldMessages();
    var control=text && messageControl();if(!control)return;
    var host=control.closest('.frow') || control.parentNode;if(!host)return;
    var note=document.createElement('span');note.className='field-message field-message-'+kind;note.id=prefix+'-field-message';
    note.setAttribute('role',kind==='error'?'alert':'status');note.textContent=text;
    // A <label> row names its control from its text, so the message goes right after the row, not inside it.
    if(host.tagName==='LABEL' && host.insertAdjacentElement)host.insertAdjacentElement('afterend',note);
    else if(host.tagName==='LABEL' && host.parentNode)host.parentNode.appendChild(note);
    else host.appendChild(note);
    control.setAttribute('data-field-message-for',control.getAttribute('aria-describedby') || '');
    control.setAttribute('aria-describedby',((control.getAttribute('aria-describedby') || '')+' '+note.id).trim());
    if(kind==='error')control.setAttribute('aria-invalid','true');
    if(note.scrollIntoView)note.scrollIntoView({block:'nearest'});
  }
  /* #1254 item 25: a short note beside the field, not an error. */
  function formNote(text,clear){
    formError('');var control=messageControl();
    if(clear && control && control.tagName==='INPUT')control.value='';
    fieldMessage(text,'note');
  }

function formError(text){
    if(disposed)return;
    var slot = guide && guide.querySelector('.ierr');
    if (!slot){ if (text) inspectorMessage(text); return; }
    fieldMessage(text,'error');
    slot.textContent = text || '';
    slot.hidden = !text;
  }

function commitSimple(key, valueTextOrNull){
    if(disposed)return false;
    var parsed = parseEditor();
    if (parsed.error){ formError(parsed.error); return false; }
    var path = builderTargetPath(parsed.raw, session.target);
    if (!path){ formError('element not found — click Render, then reselect'); return false; }
    return applyPlan((session.target.kind==='panel'?planPanelColumnField:planSetField)(parsed.text, parsed.raw, path, key, valueTextOrNull),null,parsed);
  }

/* #1507: the resolved source (imported connections included) for plans that keep a local
   connection's id clear of imported ones; null when it does not resolve. */
function inspectorResolved(raw){
    try{ return session.resolve ? session.resolve(raw) : null; }catch(ex){ return null; }
  }
function commitCascade(planFor, opt){
    if(disposed)return false;
    var parsed = parseEditor();
    if (parsed.error){ formError(parsed.error); return false; }
    return applyPlan(planFor(parsed.raw), opt, parsed);
  }

function clearCustomEdgesAction(scope,after){
    var snapshot=parseEditor(),draft=snapshot.error?{error:snapshot.error}:planClearCustomEdges(snapshot.text,snapshot.raw,scope,session.topologyContext());
    var button=actionButton('Clear Custom Edges',function(){
      return commitCascade(function(raw){var plan=planClearCustomEdges(session.text(),raw,scope,session.topologyContext());return plan.noop?{error:'No authored custom edge geometry is in scope.'}:plan;},after?{after:after}:undefined);
    });
    var reason=draft.error || (draft.noop?'No authored custom edge geometry is in scope.':'');
    button.disabled=!!reason;
    button.title=reason || 'Restore automatic entry, exit, and curve routing while keeping connection meaning and label placement.';
    return button;
  }

function commitValue(valueText){
    /* replace the selected element's WHOLE value (bullet string, paragraph) */
    var parsed = parseEditor();
    if (parsed.error){ formError(parsed.error); return false; }
    var path = builderTargetPath(parsed.raw, session.target);
    if (!path){ formError('element not found — click Render, then reselect'); return false; }
    return applyPlan(planReplaceValue(session.text(), parsed.raw, path, valueText));
  }

/* ---- form controls ---- */
  function frow(labelText, control){
    var row = document.createElement('label');
    row.className = 'frow';
    var lab = document.createElement('span');
    lab.className = 'flab'; lab.textContent = labelText;
    row.appendChild(lab); row.appendChild(control);
    return row;
  }

function commitOnChange(input,getCommitValue,commit,commitUnchanged){
    return wireBuilderCommit(input,function(){return withControl(input,function(){return commit(getCommitValue?getCommitValue(input.value):input.value);});},
      {commitUnchanged:commitUnchanged,listen:listen});
  }
  function textControl(value, commit, opts){
    var input = document.createElement(opts && opts.textarea ? 'textarea' : 'input');
    if (!opts || !opts.textarea) input.type = 'text';
    input.className = 'fctl';
    if (opts && opts.placeholder) input.placeholder = opts.placeholder;
    if (opts && opts.list) input.setAttribute('list', opts.list);
    input.value = value == null ? '' : String(value);
    /* empty commits as removal unless the field is required */
    commitOnChange(input, null, function(v){
      var trimmed = v.trim();
      if (!trimmed && opts && opts.required){ formError(opts.required); return false; }
      return commit(trimmed === '' ? null : trimmed);
    }, opts && opts.commitUnchanged);
    return input;
  }

function numberControl(value, commit){
    var input = document.createElement('input');
    input.type = 'text'; input.className = 'fctl fnum';
    input.value = value == null ? '' : String(value);
    commitOnChange(input, null, function(v){
      var trimmed = v.trim();
      if (trimmed === '') return commit(null);
      var num = Number(trimmed);
      if (!isFinite(num)){ formError('"' + trimmed + '" is not a number'); return false; }
      return commit(num);
    });
    return input;
  }

function selectControl(options, current, commit, allowEmpty, commitUnchanged){
    var sel = document.createElement('select');
    sel.className = 'fctl';
    if (allowEmpty){
      var none = document.createElement('option');
      none.value = ''; none.textContent = '(none)';
      sel.appendChild(none);
    }
    var seen = false;
    options.forEach(function(o){
      var op = document.createElement('option');
      op.value = o; op.textContent = o;
      if (o === current) seen = true;
      sel.appendChild(op);
    });
    if (current != null && current !== '' && !seen){
      var extra = document.createElement('option');
      extra.value = current; extra.textContent = current + ' (unknown)';
      sel.appendChild(extra);
    }
    sel.value = current == null ? '' : String(current);
    commitOnChange(sel, null, function(v){ return commit(v === '' ? null : v); },commitUnchanged);
    return sel;
  }

function iconPickerControl(select){
    return createFlowIconPicker({document:document,select:select,listen:listen,onRetire:function(fn){formLife.own(fn);}});
  }
function nodeColorControl(value,commit,emptyLabel){
    var current=value == null ? '' : value;
    var wrap=document.createElement('div');wrap.className='node-color-control sk-daylight';
    var target=session.target && session.target.el,skin=target && target.closest && target.closest('.sk-aurora,.sk-daylight');
    if(skin && skin.classList.contains('sk-aurora'))wrap.className='node-color-control sk-aurora';
    var swatch=document.createElement('span');swatch.className='node-color-swatch';swatch.setAttribute('aria-hidden','true');
    function show(token){swatch.className='node-color-swatch'+(TINT_SET.indexOf(token)>=0?' tint-'+token:'');}
    var select=selectControl(TINT_SET,current,function(next){
      var token=next || 'cmd',accepted=commit(next);
      if(accepted!==false)show(token);
      return accepted;
    },true);
    var labels={cmd:'Command · blue',auth:'Identity & access · amber',data:'Data · violet',mqtt:'Messaging · pink',dev:'Device · green'};
    Array.prototype.forEach.call(select.options,function(option){
      option.textContent=option.value===''?(emptyLabel || 'Default · Command'):labels[option.value] || option.textContent;
    });
    select.setAttribute('aria-label','Icon color');show(current || 'cmd');
    wrap.appendChild(swatch);wrap.appendChild(select);return wrap;
  }
/* The Icon row holds the icon picker and, beside it, the icon's color (#610).
   Two controls cannot share one <label>, so this row is a group: the caption
   names the group and each control carries its own accessible name. */
function iconRow(iconPicker,colorControl){
    var row=document.createElement('div');row.className='frow';row.setAttribute('role','group');row.setAttribute('aria-label','Icon');
    var lab=document.createElement('span');lab.className='flab';lab.textContent='Icon';lab.setAttribute('aria-hidden','true');
    var wrap=document.createElement('div');wrap.className='icon-row-controls';
    wrap.appendChild(iconPicker);wrap.appendChild(colorControl);
    row.appendChild(lab);row.appendChild(wrap);return row;
  }
/* Node style: a hidden select carries the token and the commit; the visible
   button opens a modal of rendered samples (#610). */
function nodeStyleControl(value,commit,emptyLabel){
    var select=selectControl(NODE_STYLE_SET,value==null?'':value,function(next){return commit(next);},true,!!emptyLabel);
    Array.prototype.forEach.call(select.options,function(option){
      if(option.value==='')option.textContent=emptyLabel || 'Default · skin card';
      else if(NODE_STYLE_SET.indexOf(option.value)>=0)option.textContent=nodeStyleLabel(option.value);
    });
    select.setAttribute('aria-label','Node style');
    return createFlowNodeStylePicker({document:document,select:select,listen:listen,onRetire:function(fn){formLife.own(fn);},
      skinClasses:function(){var view=typeof document.getElementById==='function'?document.getElementById('docview'):null;return view && view.classList?Array.from(view.classList):[];}});
  }
function brandControl(val,ctx){
    var target=Object.assign({},session.target),source=session.text();
    return createFlowBrandControl({document:document,global:FlowBrand.global(),shared:ctx.diagram.brand,local:val.brand,
      controls:{row:frow,action:actionButton,text:textControl,select:selectControl},iconPicker:iconPickerControl,
      source:function(){return session.text();},listen:listen,onRetire:function(fn){formLife.own(fn);},error:formError,
      change:function(shared,value){return commitCascade(function(raw){
        if(session.text()!==source)return {error:'The source changed. Reselect the panel before editing its brand.'};
        var rec=specSectionPaths(raw)[target.section],path=shared?rec && rec.diagram:builderTargetPath(raw,target);
        if(!path)return {error:'Panel not found.'};
        return planSetField(session.text(),raw,path,'brand',value==null?null:JSON.stringify(value));
      },{after:refreshFormSoon});}
    });
  }
function checkboxControl(checked, commit){
    var wrap = document.createElement('span');
    wrap.className = 'fctl fchk';
    var input = document.createElement('input');
    input.type = 'checkbox'; input.checked = !!checked;
    formLife.listen(input,'change', function(){
      if (withControl(input,function(){return commit(input.checked);}) === false) input.checked = !input.checked;
    });
    wrap.appendChild(input);
    return wrap;
  }

function actionButton(label, onClick, cls){
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'bbtn ' + (cls || '');
    b.textContent = label;
    formLife.listen(b,'click', function(ev){var self=this;if(!disposed)return withControl(b,function(){return onClick.call(self,ev);});});
    return b;
  }

function actionGroup(label,cls){
    var group=document.createElement('div');group.className='iacts '+(cls || 'igroup-actions');
    group.setAttribute('role','group');group.setAttribute('aria-label',label);return group;
  }

function ensureAccentDatalist(){
    if (guide.querySelector('#'+accentListId)) return;
    var dl = document.createElement('datalist');
    dl.id = accentListId;
    Object.keys(ACCENTS).forEach(function(name){
      var op = document.createElement('option');
      op.value = name; dl.appendChild(op);
    });
    guide.appendChild(dl);
  }

function ensureGroupDatalist(diagrams){
    var dl = guide.querySelector('#'+groupListId);
    if (!dl){
      dl = document.createElement('datalist'); dl.id = groupListId;
      guide.appendChild(dl);
    }
    dl.innerHTML = '';
    var seen = Object.create(null);
    diagrams.forEach(function(d){
      Object.keys((d && d.groups) || {}).forEach(function(key){
        if (seen[key]) return;
        seen[key] = true;
        var op = document.createElement('option');
        op.value = key; dl.appendChild(op);
      });
    });
  }

function commitGroup(planFor, opt){
    if (modes.adding()){
      formError('finish ADD TO STEP first (DONE or Esc) — this control is paused while the mode is armed');
      return false;
    }
    return commitCascade(planFor, opt);
  }

function groupControl(value, commit, opts){
    var input = textControl(value, commit, Object.assign({list: groupListId}, opts || {}));
    input.classList.add('groupctl');
    return input;
  }

function groupForm(val, ctx){
    var t = session.target;
    var members = Object.keys((ctx.diagram && ctx.diagram.nodes) || {}).filter(function(id){
      return ctx.diagram.nodes[id] && ctx.diagram.nodes[id].group === t.id;
    });
    var memberRow = chipRow('members', members.map(function(id){ return {key: id, label: id}; }),
      'no members — select nodes and set their group', function(id){
        return commitGroup(function(raw){ return planSetNodeGroup(session.text(), raw, t.section, id, null); },
          {after: function(){ renderInspector(); }});
      }, null, 'group');
    memberRow.classList.add('groupctl');
    var parentOptions = builderGroupParentOptions(ctx.diagram && ctx.diagram.groups, t.id);
    var parentControl = selectControl(parentOptions, parentOptions.indexOf(val.parent) >= 0 ? val.parent : '', function(v){
      return commitGroup(function(raw){ return planSetGroupParent(session.text(), raw, t.section, t.id, v); },
        {after: function(){ renderInspector(); }});
    }, true);
    parentControl.firstChild.textContent = 'top-level';
    return [
      frow('key', groupControl(t.id, function(v){
        return commitGroup(function(raw){ return planRenameGroup(session.text(), raw, t.section, t.id, v); },
          {after: function(){ t.id = v.trim(); renderInspector(); }});
      }, {required: 'a group needs a key'})),
      frow('title', groupControl(val.title, function(v){
        return commitGroup(function(raw){ return planSetGroupTitle(session.text(), raw, t.section, t.id, v); },
          {after: function(){ renderInspector(); }});
      }, {list: null})),
      frow('icon', iconPickerControl(selectControl(ICON_SET, val.icon || '', function(v){
        return commitGroup(function(raw){ return planSetGroupIcon(session.text(), raw, t.section, t.id, v); },
          {after: function(){ renderInspector(); }});
      }, true))),
      frow('parent (nesting)', parentControl),
      memberRow
    ];
  }

function vocabularyControl(kind,page,value,target){
    var raw=parseEditor().raw,path=builderTargetPath(raw,target),expected=JSON.stringify(path && specValueAt(raw,path));
    return createVocabularyControl({document:document,kind:kind,value:value,open:OPEN_VOCABULARY,listen:listen,
      definitions:kind==='protocols'?resolveProtocols(page || {}):resolveLanes(page || {}),
      controls:{select:selectControl,text:textControl,row:frow,action:actionButton},
      select:function(next){var ok=commitSimple(kind==='protocols'?'kind':'lane',next==null?null:JSON.stringify(next));if(ok)refreshFormSoon();return ok;},
      update:function(id,changes,create){return commitCascade(function(raw){return planVocabulary(session.text(),raw,target,kind,id,changes,create,expected);},{after:refreshFormSoon});}
    });
  }

/* ---- per-kind form builders; each returns an array of DOM rows ---- */
  function catalogControls(val){
    var registry=opts.catalog && opts.catalog();
    var rows=[];
    if (registry && typeof FlowCanon!=='undefined'){
      var bound=val.binding || {}, service=registry.services.find(function(s){return s.entityRef===bound.entityRef;});
      function set(ref,api,operation){
        try { return commitSimple('binding',ref ? JSON.stringify(FlowCanon.binding(registry,ref,api,operation)) : null); }
        catch(ex){formError(ex.message);return false;}
      }
      var picker=selectControl(registry.services.map(function(s){return s.entityRef;}),bound.entityRef,function(ref){
        try {
          var binding=ref ? FlowCanon.binding(registry,ref) : null, t=session.target;
          var ok=commitCascade(function(raw){return planBindNodeService(session.text(),raw,t.section,t.id,binding);});
          if(ok) refreshFormSoon(); return ok;
        }catch(ex){formError(ex.message);return false;}
      },true);
      Array.prototype.forEach.call(picker.options,function(option){var s=registry.services.find(function(s){return s.entityRef===option.value;});if(s) option.textContent=s.title+' · '+s.entityRef;});
      rows.push(frow(/*@company:name*/'Company service',picker));
      if(service){
        rows.push(frow('Service API',selectControl((service.apis || []).map(function(a){return a.entityRef;}),bound.api && bound.api.entityRef,function(api){var ok=set(service.entityRef,api);if(ok)refreshFormSoon();return ok;},true)));
        var api=(service.apis || []).find(function(a){return bound.api && a.entityRef===bound.api.entityRef;});
        if(api) rows.push(frow('API operation',selectControl((api.operations || []).map(function(o){return o.operationId;}),bound.api.operationId,function(op){return set(service.entityRef,api.entityRef,op);},true)));
      }
    }
    if(val.binding || !registry) rows.push(frow('Service binding JSON',jsonFieldControl('binding',val.binding,'json')));
    return rows;
  }

function deltaControls(val){
    var fold = document.createElement('details'), summary = document.createElement('summary');
    fold.className = 'delta-details-editor'; fold.open = val.delta === true;
    summary.textContent = 'Change details (optional)'; fold.appendChild(summary);
    var hint = document.createElement('p'); hint.className = 'fnote';
    hint.textContent = 'With the change marker enabled, clicking its triangle opens this note and any links. Clearing the marker keeps these details for later.';
    fold.appendChild(hint);
    fold.appendChild(frowBlock('Delta note', proseControl(val.deltaText, function(v){
      return commitSimple('deltaText', v == null ? null : JSON.stringify(v));
    }, {key:'deltaText',label:'Delta note',placeholder:'What changed, and why?'})));
    function updateLinks(edit){
      var parsed = parseEditor();
      if (parsed.error){ formError(parsed.error); return false; }
      var path = builderTargetPath(parsed.raw, session.target), current = path && specValueAt(parsed.raw, path);
      if (!current) return false;
      var links = edit(Array.isArray(current.deltaLinks) ? current.deltaLinks.slice() : []);
      var ok = commitSimple('deltaLinks', links.length ? JSON.stringify(links) : null);
      if (ok) refreshFormSoon();
      return ok;
    }
    (Array.isArray(val.deltaLinks) ? val.deltaLinks : []).forEach(function(link, index){
      var box = document.createElement('fieldset'), legend = document.createElement('legend');
      box.className = 'delta-link-editor'; legend.textContent = 'Delta link ' + (index + 1); box.appendChild(legend);
      ['label', 'url'].forEach(function(key){
        box.appendChild(frow(key === 'label' ? 'Link label' : 'Link URL', textControl(link && link[key], function(v){
          if (key === 'url' && !deltaLinkUrl(v)){ formError('Use a full https:// or http:// link.'); return false; }
          return updateLinks(function(links){
            links[index] = Object.assign({}, links[index]);
            if (v == null) delete links[index][key]; else links[index][key] = v;
            return links;
          });
        }, {placeholder:key === 'url' ? 'https://…' : 'Read the design decision'})));
      });
      box.appendChild(actionButton('Remove link ' + (index + 1), function(){
        return updateLinks(function(links){ links.splice(index, 1); return links; });
      }));
      fold.appendChild(box);
    });
    fold.appendChild(frow('Add delta link', textControl('', function(v){
      if (v == null) return true;
      if (!deltaLinkUrl(v)){ formError('Use a full https:// or http:// link.'); return false; }
      return updateLinks(function(links){ links.push({url:v}); return links; });
    }, {placeholder:'Paste a URL, then press Enter'})));
    return fold;
  }

/* One page tracking edit (planPageTracking), one Undo step. */
function commitPageTracking(edit){
    var snapshot=parseEditor();if(snapshot.error){formError(snapshot.error);return false;}
    var plan=planPageTracking(snapshot.text,snapshot.raw,edit);
    // Nothing to change (for example the stored site already ends in "/"): no history entry.
    if(!plan.error && plan.text===snapshot.text){formError('');refreshFormSoon();return true;}
    return applyPlan(plan,{after:refreshFormSoon},snapshot);
  }
/* #1236: the page Jira and GitHub controls, rendered into Status board settings → Jira. */
function pageTrackingControls(val,box){
    var update=commitPageTracking;
    var jira=val.tracking && val.tracking.jira || {};
    box.appendChild(frow('Jira site',textControl(jira.site,function(value){
      var url=value==null?null:deltaLinkUrl(value);
      if(value!=null && !url){formError('Use an absolute http(s) URL.');return false;}
      return update(function(jira){if(url)jira.site=url;else delete jira.site;});
    },{placeholder:'https://acme.atlassian.net'})));
    trackingEpics(val).forEach(function(key,index){
      var row=document.createElement('div'),label=document.createElement('span');label.textContent=key;row.appendChild(label);
      row.appendChild(actionButton('Remove parent '+(index+1),function(){return update(function(jira,page){
        var keys=trackingEpics(page).filter(function(value){return value!==key;});if(keys.length)jira.epic=keys;else delete jira.epic;
      });}));box.appendChild(row);
    });
    box.appendChild(frow('Parent',textControl('',function(value){
      if(value==null){formError('');return true;}var key=value.trim();
      if(!trackingKeyPattern.test(key)){formError('Use a Jira key like DOOR-100.');return false;}
      var current=parseEditor();if(current.error){formError(current.error);return false;}
      var doc=builderDocumentPage(current.raw);if(doc && trackingEpics(doc.page).indexOf(key)>=0){formNote(key+' is already a parent.',true);return false;}
      return update(function(jira,page){jira.epic=trackingEpics(page).concat([key]);});
    },{placeholder:'DOOR-100'})));
    var excluded=document.createElement('p');excluded.className='fnote';excluded.textContent='Excluded stories do not count from parents. Manually attached tickets and dependencies displayed on the board still count.';box.appendChild(excluded);
    trackingExclusions(val).forEach(function(key,index){
      var row=document.createElement('div'),label=document.createElement('span');label.textContent=key;row.appendChild(label);
      row.appendChild(actionButton('Remove excluded story '+(index+1),function(){return update(function(jira,page){
        var keys=trackingExclusions(page).filter(function(value){return value!==key;});if(keys.length)jira.exclude=keys;else delete jira.exclude;
      });}));box.appendChild(row);
    });
    box.appendChild(frow('Exclude story',textControl('',function(value){
      if(value==null){formError('');return true;}var key=value.trim();
      if(!trackingKeyPattern.test(key)){formError('Use a Jira key like DOOR-100.');return false;}
      var current=parseEditor();if(current.error){formError(current.error);return false;}
      var doc=builderDocumentPage(current.raw);if(doc && trackingExclusions(doc.page).indexOf(key)>=0){formNote(key+' is already excluded.',true);return false;}
      return update(function(jira,page){jira.exclude=trackingExclusions(page).concat([key]);});
    },{placeholder:'DOOR-101'})));
    var scope=trackingGithubScope(val),scopeText=scope.repos.join(', ')+(scope.org?(scope.repos.length?', ':'')+'org:'+scope.org:'');
    box.appendChild(frow('GitHub scope',textControl(scopeText,function(value){
      var github={},bad=false,parts=value==null?[]:value.split(/[\s,]+/).filter(Boolean);
      parts.forEach(function(part){
        if(part.indexOf('org:')===0){var org=part.slice(4);if(!trackingGithubOrgPattern.test(org) || github.org)bad=true;else github.org=org;}
        else if(trackingGithubRepoPattern.test(part)){if(!github.repos)github.repos=[];if(github.repos.indexOf(part)<0)github.repos.push(part);}
        else bad=true;
      });
      if(bad){formError('Use owner/repo names separated by commas, or org:name.');return false;}
      return update(function(jira,page,tracking){if(parts.length)tracking.github=github;else delete tracking.github;});
    },{placeholder:'acme/firmware, acme/backend or org:acme'})));
    return box;
  }

/* #1237: Status board settings → Jira: dependencies, "waits on" link names and no-activity days.
   Each edit is one commitPageTracking call, so one Undo step. Edits read the current source, and
   authored entries the form cannot read are kept as written. Validator warnings for these paths are
   also shown next to the field they name. */
function jiraDependencyControls(page,box,warnings){
    var tracking=specObject(page.tracking)?page.tracking:{},jira=specObject(tracking.jira)?tracking.jira:{},serial=0;
    var intent=JIRA_DRAFTS.get('focus');JIRA_DRAFTS.delete('focus');
    function el(tag,cls,text){var node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node;}
    function note(parent,text,cls){var p=el('p','fnote'+(cls?' '+cls:''),text);parent.appendChild(p);return p;}
    function named(control,name,title){control.setAttribute('aria-label',name);if(title)control.title=title;return control;}
    function group(cls,legend){var set=el('fieldset','board-jira-group '+cls);set.appendChild(el('legend',null,legend));box.appendChild(set);return set;}
    function matching(pattern){return (warnings || []).filter(function(text){return pattern.test(text);});}
    // The validator text without its path, next to the controls it names.
    function warn(parent,controls,texts){
      if(!texts.length)return null;
      var p=note(parent,texts.map(function(text){var m=text.slice(text.indexOf(': ')+2);return m.charAt(0).toUpperCase()+m.slice(1)+(/[.!?]$/.test(m)?'':'.');}).join(' '),'board-field-warning');
      p.id=prefix+'-jira-warning-'+(serial++);p.setAttribute('role','note');
      controls.forEach(function(control){control.setAttribute('aria-invalid','true');control.setAttribute('aria-describedby',((control.getAttribute('aria-describedby') || '')+' '+p.id).trim());});
      return p;
    }
    function currentTracking(){var snap=parseEditor();if(snap.error){formError(snap.error);return null;}var doc=builderDocumentPage(snap.raw);return doc && specObject(doc.page.tracking)?doc.page.tracking:{};}
    function jiraKey(value){return value==null?'':value.trim().toUpperCase();}

    /* Dependencies: tracking.dependencies [{ticket, on, reason?}]. */
    var deps=group('board-dependencies','Dependencies');
    note(deps,'A ticket waits on another ticket until that one is Done, and the board shows it as waiting. Jira issue links are read as well, so list only the pairs Jira does not link.');
    function currentDeps(){
      var t=currentTracking();if(!t)return null;
      if(t.dependencies!=null && !Array.isArray(t.dependencies)){formError('Dependencies in the JSON is not a list. Fix tracking.dependencies in JSON first; nothing was changed.');return null;}
      return Array.isArray(t.dependencies)?t.dependencies.slice():[];
    }
    function writeDeps(list){return commitPageTracking(function(jira,page,tracking){if(list.length)tracking.dependencies=list;else delete tracking.dependencies;});}
    function pairProblem(list,index,ticket,on){
      if(!trackingKeyPattern.test(ticket) || !trackingKeyPattern.test(on))return 'Use Jira keys like DOOR-100.';
      if(ticket===on)return 'A ticket cannot wait on itself.';
      if(list.some(function(entry,i){return i!==index && specObject(entry) && entry.ticket===ticket && entry.on===on;}))return ticket+' already waits on '+on+'.';
      return '';
    }
    var authored=tracking.dependencies;
    if(authored!=null && !Array.isArray(authored)){
      warn(deps,[],matching(/^tracking\.dependencies:/));
      note(deps,'Dependencies in the JSON is not a list. Fix tracking.dependencies in JSON first.');
    }else{
      var rows=Array.isArray(authored)?authored:[];
      rows.forEach(function(entry,index){
        var value=specObject(entry)?entry:{},n=index+1,item=el('div','board-dependency');
        item.setAttribute('role','group');item.setAttribute('aria-label','Dependency '+n);item.setAttribute('data-board-dependency',String(index));deps.appendChild(item);
        function edit(field,v){
          var list=currentDeps();if(!list)return false;
          if(index>=list.length){formError('The dependencies changed. Reopen Status board settings.');return false;}
          var next=specObject(list[index])?builderClone(list[index]):{};
          if(field==='reason'){if(v==null)delete next.reason;else next.reason=v;}
          else {
            var key=jiraKey(v);
            if(!key){formError('A dependency needs both tickets. Use Remove dependency '+n+' to delete it.');return false;}
            next[field]=key;
            var problem=typeof next.ticket==='string' && typeof next.on==='string'?pairProblem(list,index,next.ticket,next.on):trackingKeyPattern.test(key)?'':'Use Jira keys like DOOR-100.';
            if(problem){formError(problem);return false;}
          }
          list[index]=next;return writeDeps(list);
        }
        function field(label,name,current,key,placeholder,title){
          var control=named(textControl(typeof current==='string'?current:'',function(v){return edit(key,v);},{placeholder:placeholder}),'Dependency '+n+' '+name,title);
          item.appendChild(frow(label,control));return control;
        }
        var ticket=field('Ticket','ticket',value.ticket,'ticket','DOOR-101','The ticket that waits');
        var on=field('Waits on','waits on',value.on,'on','DOOR-102','The ticket it waits on');
        field('Reason','reason',value.reason,'reason','Optional','Optional. Shown with the dependency in the ticket list.');
        if(!specObject(entry))note(item,'Written in the JSON as '+JSON.stringify(entry)+'. Typing a ticket here replaces it.');
        warn(item,[ticket,on],matching(new RegExp('^tracking\\.dependencies\\['+index+'\\]')));
        var actions=actionGroup('Dependency '+n+' actions','board-dependency-actions');item.appendChild(actions);
        function move(offset){
          var list=currentDeps();if(!list)return false;var to=index+offset;
          if(index>=list.length || to<0 || to>=list.length)return false;
          var moved=list.splice(index,1)[0];list.splice(to,0,moved);
          var ok=writeDeps(list);if(ok)JIRA_DRAFTS.set('focus',(offset<0?'Move up':'Move down')+' dependency '+(to+1));return ok;
        }
        var up=named(actionButton('Move up',function(){return move(-1);}),'Move up dependency '+n),down=named(actionButton('Move down',function(){return move(1);}),'Move down dependency '+n);
        up.disabled=index===0;down.disabled=index===rows.length-1;
        up.title=up.disabled?'Already the first dependency':'Move this dependency one place up';down.title=down.disabled?'Already the last dependency':'Move this dependency one place down';
        actions.appendChild(up);actions.appendChild(down);
        actions.appendChild(named(actionButton('Remove',function(){
          var list=currentDeps();if(!list)return false;if(index>=list.length)return false;
          list.splice(index,1);var ok=writeDeps(list);
          if(ok)JIRA_DRAFTS.set('focus',list.length>index?'Dependency '+n+' ticket':list.length?'Dependency '+list.length+' ticket':'New dependency ticket');return ok;
        },'bdanger'),'Remove dependency '+n,'Remove this dependency. Undo brings it back.'));
      });
      var add=el('div','board-dependency board-dependency-new');add.setAttribute('role','group');add.setAttribute('aria-label','New dependency');deps.appendChild(add);
      function drafted(label,name,key,placeholder,title){
        var input=el('input','fctl');input.type='text';input.placeholder=placeholder;named(input,'New dependency '+name,title);
        var k='new:'+key;if(JIRA_DRAFTS.has(k))input.value=JIRA_DRAFTS.get(k);
        function keep(){if(input.value)JIRA_DRAFTS.set(k,input.value);else JIRA_DRAFTS.delete(k);}
        listen(input,'input',keep);listen(input,'change',keep);
        // The form refresh waits while a focused field holds a draft.
        input._flowviewHasDraft=function(){return JIRA_DRAFTS.has(k);};
        listen(input,'keydown',function(ev){if(ev.key==='Enter' && !ev.isComposing){ev.preventDefault();submit();}});
        add.appendChild(frow(label,input));return input;
      }
      var newTicket=drafted('Ticket','ticket','ticket','DOOR-101','The ticket that waits'),newOn=drafted('Waits on','waits on','on','DOOR-102','The ticket it waits on'),
        newReason=drafted('Reason','reason','reason','Optional','Optional. Shown with the dependency in the ticket list.');
      function submit(){
        var list=currentDeps();if(!list)return false;
        var ticket=jiraKey(newTicket.value),on=jiraKey(newOn.value),reason=newReason.value.trim();
        if(!ticket || !on){formError('Type the ticket and the ticket it waits on.');return false;}
        var problem=pairProblem(list,-1,ticket,on);if(problem){formError(problem);return false;}
        var entry={ticket:ticket,on:on};if(reason)entry.reason=reason;
        var ok=writeDeps(list.concat([entry]));
        if(ok){['ticket','on','reason'].forEach(function(k){JIRA_DRAFTS.delete('new:'+k);});newTicket.value='';newOn.value='';newReason.value='';JIRA_DRAFTS.set('focus','New dependency ticket');}
        return ok;
      }
      var addActs=actionGroup('New dependency actions','board-dependency-actions');add.appendChild(addActs);
      addActs.appendChild(named(actionButton('Add dependency',submit),'Add dependency','Save this dependency as one Undo step. Enter in any of the three fields does the same.'));
    }

    /* "Waits on" link names: tracking.jira.dependencyLinks; the defaults apply while it is unset. */
    var links=group('board-link-names','“Waits on” link names');
    note(links,'Jira issue links whose name, as shown on the waiting ticket, means “waits on”. The board reads these links as dependencies. Case does not matter.');
    var linkValue=jira.dependencyLinks,linkSet=Object.prototype.hasOwnProperty.call(jira,'dependencyLinks'),defaults=TRACKING_DEFAULT_DEPENDENCY_LINKS;
    function currentLinks(){
      var t=currentTracking();if(!t)return null;var j=specObject(t.jira)?t.jira:{};
      if(!Object.prototype.hasOwnProperty.call(j,'dependencyLinks'))return defaults.slice();
      if(!Array.isArray(j.dependencyLinks)){formError('Link names in the JSON are not a list. Use default link names to reset them.');return null;}
      return j.dependencyLinks.slice();
    }
    function writeLinks(list){return commitPageTracking(function(jira){if(list && list.length)jira.dependencyLinks=list;else delete jira.dependencyLinks;});}
    function linkText(value){return typeof value==='string'?value.trim().toLowerCase():'';}
    var linkWarnings=matching(/^tracking\.jira\.dependencyLinks/);
    if(linkSet && !Array.isArray(linkValue))note(links,'Link names in the JSON are not a list; the board uses the defaults.');
    else (linkSet?linkValue:defaults).forEach(function(name,index){
      var row=el('div','board-link-name'),label=el('span',null,typeof name==='string'?name+(linkSet?'':' (default)'):JSON.stringify(name));row.appendChild(label);
      row.appendChild(named(actionButton('Remove',function(){
        var list=currentLinks();if(!list || index>=list.length)return false;
        list.splice(index,1);return writeLinks(list);
      },'bdanger'),'Remove link name '+(index+1),linkSet?'Stop reading this link as “waits on”. Removing the last name returns to the defaults.':'Stop reading this default link as “waits on”; the other names are saved.'));
      links.appendChild(row);
    });
    var addLink=named(textControl('',function(v){
      if(v==null){formError('');return true;}
      var name=linkText(v),list=currentLinks();if(!list)return false;
      if(list.some(function(item){return linkText(item)===name;})){formNote('“'+name+'” is already listed.',true);return false;}
      return writeLinks(list.concat([name]));
    },{placeholder:'is blocked by'}),'Add link name','Type a Jira link name and press Enter. The defaults stay unless you remove them.');
    warn(links,[],linkWarnings);
    links.appendChild(frow('Add link name',addLink));
    if(linkSet){
      var reset=actionGroup('Link name actions','board-dependency-actions');links.appendChild(reset);
      reset.appendChild(named(actionButton('Use default link names',function(){return writeLinks(null);}),'Use default link names','Remove the saved list so the board uses “is blocked by” and “depends on”.'));
    }else note(links,'Using the defaults. Adding or removing a name saves the list.');

    /* No activity after (days): tracking.staleDays, default 7. */
    var stale=group('board-stale-days','No activity');
    var days=named(numberControl(Object.prototype.hasOwnProperty.call(tracking,'staleDays')?tracking.staleDays:null,function(v){
      return commitPageTracking(function(jira,page,tracking){if(v==null)delete tracking.staleDays;else tracking.staleDays=v;});
    }),'No activity after (days)','Days without a Jira update before an in-progress ticket is marked “no activity”. Empty uses 7.');
    days.placeholder='7';days.inputMode='decimal';
    stale.appendChild(frow('No activity after (days)',days));
    note(stale,'An in-progress ticket with no Jira update for this many days is marked “no activity” on the board. Empty uses 7.');
    warn(stale,[days],matching(/^tracking\.staleDays:/));

    if(intent && intent!=='')opts.schedule(function(){
      if(disposed)return;
      var target=guide.querySelector('[aria-label="'+intent+'"]');
      if(target && target.disabled){var item=target.closest('.board-dependency');target=item && Array.prototype.find.call(item.querySelectorAll('button'),function(b){return !b.disabled;});}
      if(target && target.focus)target.focus();
    },0);
    return box;
  }

function trackingControls(val,overlay){
    var box=document.createElement('fieldset'),legend=document.createElement('legend');
    box.className='tracking-editor';legend.textContent='Tracking';box.appendChild(legend);
    function update(field,ref,remove){
      if(overlay)return overlay.update(field,ref,remove);
      var parsed=parseEditor();
      if(parsed.error){formError(parsed.error);return false;}
      var path=builderTargetPath(parsed.raw,session.target),current=path && specValueAt(parsed.raw,path);
      if(!current)return false;
      /* #1254 item 7: edit the authored list in place, so entries the form does not list (typos,
         duplicates) are kept. A value that is not a list is left for the author to fix in JSON. */
      var authored=current[field];
      if(authored!=null && !Array.isArray(authored)){formError((field==='tickets'?'Tickets':'Pull requests')+' in the JSON is not a list (“'+field+'”). Fix it in JSON first; nothing was changed.');return false;}
      var identity=field==='tickets'?trackingTicket(ref).key:ref,list=Array.isArray(authored)?authored.slice():[];
      function same(entry){return field==='tickets'?(trackingTicket(entry) || {}).key===identity:deltaLinkUrl(entry)===identity;}
      if(remove){if(!list.some(same))return true;list=list.filter(function(entry){return !same(entry);});}
      else {
        if(list.some(same)){formNote(identity+' is already attached.',true);return false;}
        list.push(ref);
      }
      var value=list.length?JSON.stringify(list):null;
      // #1103: a removed ticket also leaves the step filters that named it, in the same Undo step.
      var ok=remove && field==='tickets'?commitCascade(function(raw){
        var target=builderTargetPath(raw,session.target);if(!target)return {error:'element not found — click Render, then reselect'};
        return builderPruneTicketFilters(planSetField(session.text(),raw,target,field,value),session.target.section,[identity],session.resolve);
      }):commitSimple(field,value);
      if(ok)refreshFormSoon();
      return ok;
    }
    var refs=trackingRefs(val),textBox=overlay?overlay.textBox:isTextBoxNode(val);
    if(session.target && (session.target.kind==='node' || session.target.kind==='edge') && !textBox){
      var effectiveMissing=overlay && !Object.prototype.hasOwnProperty.call(val,'missingWork')?overlay.inherited:val,missingItems=trackingMissingWork(effectiveMissing);
      var missingControl=checkboxControl(missingItems.length>0,function(checked){return overlay?overlay.update('missingWork',true,!checked):commitSimple('missingWork',checked?'true':null);});
      box.appendChild(frow('Missing work',missingControl));
      missingItems.forEach(function(item){if(item.id){var row=document.createElement('p');row.className='fnote';row.textContent=item.id+' — '+item.title;box.appendChild(row);}});
      var missingHelp=document.createElement('p');missingHelp.className='fnote';missingHelp.textContent='Additional work has no linked ticket. Adding a ticket asks which item it covers. Imported work can be cleared in this consumer without changing its provider.';box.appendChild(missingHelp);
    }
    if(!textBox){
      var inheritedRule=overlay && overlay.inherited.existsWhen==='tickets-done';
      var existence=checkboxControl(inheritedRule || val.existsWhen==='tickets-done',function(checked){
        var ok=overlay?overlay.update('existsWhen','tickets-done',!checked):commitSimple('existsWhen',checked?JSON.stringify('tickets-done'):null);
        if(ok)refreshFormSoon();return ok;
      });
      existence.querySelector('input').disabled=!!inheritedRule;
      box.appendChild(frow('Exists when tickets are complete',existence));
      var existenceHelp=document.createElement('p');existenceHelp.className='fnote';
      existenceHelp.textContent=(inheritedRule?'Inherited from the provider. ':'')+'In Live status, show this node or connection as not built until every attached Jira ticket is Done. Requires at least one valid ticket. Pull requests do not count.';
      box.appendChild(existenceHelp);
    }
    if(overlay){
      var inherited=document.createElement('p');inherited.className='fnote';
      inherited.textContent='Inherited tracking (read only): '+(overlay.inherited.tickets.concat(overlay.inherited.prs).join(', ') || 'None')+'. Additional references are saved only in this consumer.';
      box.appendChild(inherited);
    }
    [['tickets','Tickets','ticket'],['prs','Pull requests','PR']].forEach(function(field){
      if(!refs[field[0]].length)return;
      var title=document.createElement('p'),list=document.createElement('ul');
      title.className='fnote';title.textContent=field[1];box.appendChild(title);
      list.setAttribute('aria-label',field[1]);
      refs[field[0]].forEach(function(ref,index){
        var row=document.createElement('li'),text=document.createElement('span');
        text.textContent=ref;row.appendChild(text);
        row.appendChild(actionButton('Remove '+field[2]+' '+(index+1),function(){return update(field[0],ref,true);}));
        list.appendChild(row);
      });
      box.appendChild(list);
    });
    // #1254 item 7: hand-written entries the form cannot list stay in the JSON; name them.
    var unrecognised=[];
    ['tickets','prs'].forEach(function(field){
      if(Array.isArray(val[field]))val[field].forEach(function(entry){
        if((field==='tickets'?trackingTicket(entry):deltaLinkUrl(entry))==null)unrecognised.push(typeof entry==='string'?entry:JSON.stringify(entry));
      });
      else if(val[field]!=null)unrecognised.push(field+' is not a list');
    });
    if(unrecognised.length){
      var kept=document.createElement('p');kept.className='fnote tracking-unrecognised';
      kept.textContent='Not recognised, kept as written (fix in JSON): '+unrecognised.join(', ')+'.';box.appendChild(kept);
    }
    [['tickets','Add ticket','HW-123 or https://…/browse/HW-123','Jira key or browse URL, then Enter'],
      ['prs','Add PR','https://github.com/org/repo/pull/1','Absolute http(s) URL, then Enter']].forEach(function(field){
      var input=textControl('',function(value){
        if(value==null){formError('');return true;}
        var ticket=field[0]==='tickets'?trackingTicket(value.trim()):null;
        var ref=field[0]==='tickets'?(ticket && (ticket.url || ticket.key)):deltaLinkUrl(value);
        if(ref===null){formError(field[0]==='tickets'?'Use a Jira key like HW-123 or an absolute http(s) Jira browse URL.':'Use an absolute http(s) URL.');return false;}
        // #1254 item 25: a reference already attached here or inherited from the provider says so and clears the field.
        var identity=field[0]==='tickets'?ticket.key:ref;
        if(refs[field[0]].indexOf(identity)>=0 || overlay && overlay.inherited[field[0]].indexOf(identity)>=0){
          formNote(identity+' is already attached'+(refs[field[0]].indexOf(identity)<0?' (inherited from the provider)':'')+'.',true);return false;
        }
        return update(field[0],ref,false);
      },{placeholder:field[2]});
      var help=document.createElement('p');help.className='fnote';help.id=prefix+'-'+field[0]+'-help';help.textContent=field[3];
      input.setAttribute('aria-describedby',help.id);box.appendChild(frow(field[1],input));box.appendChild(help);
    });
    if(session.target && (session.target.kind==='node' || session.target.kind==='edge') && !textBox){
      var metrics=metricsControls();if(metrics)box.appendChild(metrics);
      var spans=traceSpansControls();if(spans)box.appendChild(spans);
    }
    return box;
  }

/* Metrics (#941): telemetry bindings on the selected carrier and the page
   block. Desktop-only authoring; one accepted edit is one Undo step and an
   edit that leaves the source unchanged records no history. */
function metricsControlKit(){return {row:frow,text:textControl,select:selectControl,number:numberControl,checkbox:checkboxControl,action:actionButton};}
function commitTelemetry(planFor){
    if(disposed)return false;
    var parsed=parseEditor();
    if(parsed.error){formError(parsed.error);return false;}
    var plan=planFor(parsed.text,parsed.raw);
    if(plan.error){formError(plan.error);return false;}
    if(plan.text===parsed.text){formError('');return true;}
    return applyPlan(plan,{after:refreshFormSoon},parsed);
  }
function metricsControls(){
    var snapshot=parseEditor();if(snapshot.error)return null;
    var target=Object.assign({},session.target),state;
    try{state=telemetryCarrierState(snapshot.raw,target,session.topologyContext());}catch(ex){state={error:ex.message};}
    if(state.error)return null;
    // Pin the connection's identity so a later commit cannot land on a different edge at the same index.
    if(target.kind==='edge')target.key=state.id;
    return createFlowMetricsEditor({document:document,state:state,controls:metricsControlKit(),listen:listen,drafts:METRICS_DRAFTS,commit:function(edit){
      return commitTelemetry(function(text,raw){return planCarrierTelemetry(text,raw,target,edit,session.topologyContext());});
    }});
  }
/* #1290 PR 6: Inspect → Tracking → Trace spans on a node or connection, local or imported (desktop
   only). Each accepted edit is one planCarrierTraceSpans source change, so one Undo step; a refused
   edit changes nothing and its plain message sits beside the field. Imported carriers store only
   their changes in the consumer overlay; each inherited span names its provider. */
function traceSpansControls(){
    var snapshot=parseEditor();if(snapshot.error)return null;
    var target=Object.assign({},session.target),context=session.topologyContext(),state;
    try{state=traceSpansState(snapshot.raw,target,context);}catch(ex){state={error:ex.message};}
    if(state.error)return null;
    if(target.kind==='edge')target.key=state.id;
    var fold=document.createElement('details');fold.className='trace-spans-editor';
    // Links "Edit in Inspect" (#1290 PR 8): open this fold, and any fold around it, for this selection only.
    if(REVEAL_TRACE_SPANS && REVEAL_TRACE_SPANS===revealKey(session.target)){fold.setAttribute('data-inspector-reveal','');
      opts.schedule(function(){if(!fold.isConnected && fold.isConnected!==undefined)return;for(var f=fold;f;f=f.parentNode && f.parentNode.closest?f.parentNode.closest('details'):null)f.open=true;var s=fold.querySelector('summary');if(s && s.focus)s.focus();if(fold.scrollIntoView)fold.scrollIntoView({block:'nearest'});},0);}
    var keys=Object.keys(state.spans),summary=document.createElement('summary');summary.textContent='Trace spans'+(keys.length?' · '+keys.length:'');fold.appendChild(summary);
    var serial=0,where=state.kind==='edge'?'connection':'node';
    function el(tag,cls,text,parent){var x=document.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=text;(parent || fold).appendChild(x);return x;}
    el('p','fnote',state.imported?'This '+where+' is imported from '+state.providerTitle+'. Changes here are stored in this document; everything else keeps following '+state.providerTitle+'.':
      'The spans that belong to this '+where+' in a loaded trace. Steps that light it inherit them.');
    // A note slot right after a control: validator messages and refusals, read by its aria-describedby.
    function slot(parent,control){
      // role=status: a refusal is announced when its text appears. Text is set only by a refusal or a
      // validator message, never cleared and rewritten on a plain re-render.
      // The slot stays in the page, empty and collapsed by CSS, so assistive tech tracks it.
      var p=el('p','fnote trace-span-note','',parent);p.id=prefix+'-trace-span-'+(serial++);p.setAttribute('role','status');
      control._spanNote=function(text){p.textContent=text || '';if(text){control.setAttribute('aria-describedby',p.id);if(/^(INPUT|SELECT|TEXTAREA)$/i.test(control.tagName))control.setAttribute('aria-invalid','true');}};
      // A refusal clears the note, then sets it a moment later: a repeated identical refusal is a change too.
      control._spanRefuse=function(text){p.textContent='';control.setAttribute('aria-describedby',p.id);opts.schedule(function(){control._spanNote(text);},0);};
      return p;
    }
    function named(control,name,title){control.setAttribute('aria-label',name);if(title)control.title=title;return control;}
    function row(parent,label,control){var r=frow(label,control);parent.appendChild(r);slot(parent,control);return control;}
    function commit(edit,controls){
      var parsed=parseEditor();if(parsed.error){formError(parsed.error);return false;}
      var plan=planCarrierTraceSpans(parsed.text,parsed.raw,target,edit,context);
      if(plan.error){var c=controls && (controls[plan.field] || controls.value || controls.any);if(c && c._spanRefuse)c._spanRefuse(plan.error);else formError(plan.error);return false;}
      if(plan.text===parsed.text)return true;
      formError('');return applyPlan(plan,{after:refreshFormSoon},parsed);
    }
    function select(options,value,label){
      var sel=document.createElement('select');sel.className='fctl';
      options.forEach(function(o){var x=document.createElement('option');x.value=o[0];x.textContent=o[1];sel.appendChild(x);});sel.value=value;return named(sel,label);
    }
    var modes=Object.keys(TRACE_SPAN_MODES).map(function(k){return [k,TRACE_SPAN_MODES[k]];}),roleOptions=state.roles.map(function(r){return [r,r];});
    keys.forEach(function(key){
      var span=state.spans[key],group=el('fieldset','trace-span');el('legend','','Span '+key,group);
      var inherited=state.imported && Object.prototype.hasOwnProperty.call(state.inherited,key),changed=inherited && state.overlay && state.overlay.spans && state.overlay.spans[key]!=null;
      el('p','fnote trace-span-origin',!state.imported?'Declared here':inherited?'Inherited from '+state.providerTitle+(changed?', changed here':''):'Added here',group);
      var nameInput;
      if(inherited){
        nameInput=named(document.createElement('input'),key+' name','Inherited span names come from '+state.providerTitle+'. To rename one, hide it and add a new span.');
        nameInput.type='text';nameInput.className='fctl';nameInput.value=key;nameInput.readOnly=true;
      }else nameInput=named(textControl(key,function(v){return commit({op:'rename',name:key,to:v==null?'':v},{name:nameInput});},{placeholder:key}),key+' name','Rename this span. Its fields are kept, and trace scope skips on this board that name it follow.');
      if(!inherited)nameInput.readOnly=false;
      row(group,'Name',nameInput);
      var service=row(group,'Service',named(textControl(span.serviceName,function(v){return commit({op:'set',name:key,field:'serviceName',value:v},{serviceName:service});},{placeholder:'order-worker'}),key+' service','The span service.name, exactly as the trace shows it.'));
      var mode=traceSpanMode(span),match=row(group,'Match',select(modes,mode,key+' match'));
      var value=row(group,'Value',named(textControl(span.operation!=null?span.operation:span.operationPrefix,function(v){return commit({op:'set',name:key,field:'match',mode:match.value,value:v},{value:value});},{placeholder:mode==='operationPrefix'?'find ':'process orders'}),key+' value',
        'The exact operation, or the start of it for Prefix. Attributes only matches every span of the service with the attributes below.'));
      value.disabled=mode==='attributes';
      listen(match,'change',function(){
        // From attributes only to an operation or prefix: there is no value yet, so ask for it first.
        if(match.value!=='attributes' && !String(value.value || '').trim()){value.disabled=false;value._spanRefuse('Enter the '+(match.value==='operationPrefix'?'prefix':'operation')+', then press Enter.');value.focus();return;}
        if(commit({op:'set',name:key,field:'match',mode:match.value,value:match.value==='attributes'?null:value.value},{match:match,value:value})===false)match.value=mode;
      });
      row(group,'Namespace',named(textControl(span.namespace,function(v){return commit({op:'set',name:key,field:'namespace',value:v},{any:null});},{placeholder:'any'}),key+' namespace','Matches the span service.namespace attribute. Empty matches any namespace.'));
      var role=row(group,'Role',select(roleOptions,span.role,key+' role'));role.title='What the span is. It is a label, not a matcher: process and send time the node or connection.';
      listen(role,'change',function(){if(commit({op:'set',name:key,field:'role',value:role.value},{role:role})===false)role.value=span.role;});
      // Attributes: one row per key and an add row.
      var attrs=span.attributes && typeof span.attributes==='object'?span.attributes:{},box=document.createElement('div');box.className='rowsedit trace-span-attributes';
      box.setAttribute('role','group');box.setAttribute('aria-label',key+' attributes');
      // #1413: the type select also offers the operators (Starts with, Ends with, Contains, Is one of).
      var TYPES=TRACE_ATTRIBUTE_KINDS;
      Object.keys(attrs).forEach(function(a){
        var line=el('div','rowline','',box),label=el('span','fnote',traceAttributeLabel(a,attrs[a]),line);label.setAttribute('aria-hidden','true');
        var type=traceAttributeKind(attrs[a]),types=select(TYPES,type,key+' attribute '+a+' match');types.title='How the value matches: exactly (text, number or true/false), or Starts with, Ends with, Contains or Is one of (values separated by commas). Honeycomb table cells are text.';line.appendChild(types);
        listen(types,'change',function(){if(commit({op:'attribute',name:key,key:a,attrName:a,value:traceAttributeText(attrs[a]),type:types.value},{any:types})===false)types.value=type;});
        var x=named(actionButton('\u00d7',function(){return commit({op:'attribute',name:key,key:a,attrName:null},{any:addName});},'rowx'),'Remove attribute '+a+' from '+key,'Remove attribute '+a);line.appendChild(x);
        slot(box,types);
      });
      var addLine=el('div','rowline trace-attr-add','',box),draftKey='attr:'+key+':';
      var addName=named(document.createElement('input'),key+' new attribute name','A supported span attribute, such as db.system.');addName.type='text';addName.className='fctl';addName.placeholder='attribute';
      var addValue=named(document.createElement('input'),key+' new attribute value');addValue.type='text';addValue.className='fctl';addValue.placeholder='value';
      [addName,addValue].forEach(function(input,i){var k=draftKey+i;if(TRACE_SPAN_DRAFTS.has(k))input.value=TRACE_SPAN_DRAFTS.get(k);listen(input,'input',function(){TRACE_SPAN_DRAFTS.set(k,input.value);});input._flowviewHasDraft=function(){return input.value!=='';};addLine.appendChild(input);});
      if(state.allowed && state.allowed.length){var listId=prefix+'-span-attrs';if(!guide.querySelector('#'+listId) && !fold.querySelector('#'+listId)){var dl=el('datalist','',null);dl.id=listId;state.allowed.forEach(function(n){var o=document.createElement('option');o.value=n;dl.appendChild(o);});}addName.setAttribute('list',listId);}
      var addType=select(TYPES,'string',key+' new attribute match');addType.title='How the value matches: exactly (text, number or true/false), or Starts with, Ends with, Contains or Is one of (values separated by commas). Honeycomb table cells are text.';addLine.appendChild(addType);
      function addAttribute(){if(commit({op:'attribute',name:key,key:null,attrName:addName.value,value:addValue.value,type:addType.value},{any:addName,attribute:addName})!==false){TRACE_SPAN_DRAFTS.delete(draftKey+0);TRACE_SPAN_DRAFTS.delete(draftKey+1);}}
      [addName,addValue].forEach(function(input){listen(input,'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();addAttribute();}});});
      addLine.appendChild(named(actionButton('Add attribute',addAttribute,'rowadd'),'Add attribute to '+key,'Add the attribute typed to the left (Enter also adds it).'));
      group.appendChild(frowBlock('Attributes',box));slot(group,addName);
      // Validator messages for this span, beside the field they concern.
      (state.messages[key] || []).forEach(function(text){
        var target=/declares no span/.test(text)?service:/role/.test(text)?role:/operation|prefix|needs operation/i.test(text)?value:/attribute/.test(text)?addName:service;
        if(target._spanNote)target._spanNote(text);
      });
      var acts=actionGroup('Span '+key+' actions','trace-span-actions');
      if(inherited){
        var hide=checkboxControl(false,function(on){return commit({op:'hide',name:key,value:on},{any:null});});named(hide.firstChild,key+' hidden for this document','Hide this inherited span in this document only. '+state.providerTitle+' keeps it.'+(changed?' Hiding drops your changes to this span; Undo brings them back.':''));
        var cap=document.createElement('span');cap.className='fnote';cap.textContent=' Hidden for this document';hide.appendChild(cap);acts.appendChild(hide);
        if(changed)acts.appendChild(named(actionButton('Revert '+key+' to inherited',function(){return commit({op:'revert',name:key},{any:null});}),'Revert '+key+' to inherited','Remove your changes to this span; it follows '+state.providerTitle+' again.'));
      }else acts.appendChild(named(actionButton('Remove span '+key,function(){return commit({op:'remove',name:key},{any:null});}),'Remove span '+key));
      group.appendChild(acts);
    });
    if(state.imported && state.hidden && state.hidden.length){
      var hiddenBox=el('fieldset','trace-span-hidden');el('legend','','Hidden inherited spans',hiddenBox);
      state.hidden.forEach(function(key){
        var c=checkboxControl(true,function(on){return commit({op:'hide',name:key,value:on},{any:null});});named(c.firstChild,key+' hidden for this document','Clear to show '+key+' from '+state.providerTitle+' again.');
        var cap=document.createElement('span');cap.className='fnote';cap.textContent=' '+key;c.appendChild(cap);hiddenBox.appendChild(frow(key,c));
      });
    }
    var askReceive=null;
    if(state.kind==='edge' && state.receiver && !state.receiver.declared && !state.receiver.process.length){
      // No process span on the receiver: the hand-off cannot end anywhere until a receive span is declared.
      el('p','fnote trace-span-receiver','The receiving node '+state.receiver.title+' declares no process span, so this connection reads send only. Declare a receive span here to time the hand-off.');
      askReceive=actionButton('Declare receive span here',function(){newName.value='receive';newRole.value='receive';TRACE_SPAN_DRAFTS.set('add:name','receive');TRACE_SPAN_DRAFTS.set('add:role','receive');newService.focus();return true;});
      askReceive.title='Starts a receive span in Add span below: enter its service and operation.';el('div','iacts').appendChild(askReceive);
    }
    if(state.kind==='edge' && state.receiver && !state.receiver.declared && state.receiver.process.length){
      var procs=state.receiver.process;
      el('p','fnote trace-span-receiver','Receive side: '+state.receiver.title+'\'s process span'+(procs.length>1?'s':'')+' ('+procs.map(function(p){return p.key+': '+p.span.serviceName+' '+(p.span.operation || p.span.operationPrefix || '');}).join(', ')+'). Declare a receive span here only when the receiving span is a different one.');
      var first=procs[0].span,receiveMode=first.operation!=null?'operation':first.operationPrefix!=null?'operationPrefix':'attributes';
      var declare=actionButton('Declare receive span here',function(){
        var value=receiveMode==='attributes'?null:first[receiveMode];
        // #1413: attributes (also operator objects) are copied as they are.
        return commit({op:'add',name:keys.indexOf('receive')<0?'receive':'receive2',serviceName:first.serviceName,mode:receiveMode,value:value,attributes:receiveMode==='attributes'?first.attributes:undefined,role:'receive'},{any:null});
      });declare.title='Adds a receive span on this connection, starting from the receiving node\'s process span; edit it after.';el('div','iacts').appendChild(declare);
    }
    // Add span.
    var add=el('fieldset','trace-span-add');el('legend','','Add span',add);
    function draftInput(label,placeholder,key,title){
      var input=named(document.createElement('input'),label,title);input.type='text';input.className='fctl';input.placeholder=placeholder;
      if(TRACE_SPAN_DRAFTS.has('add:'+key))input.value=TRACE_SPAN_DRAFTS.get('add:'+key);
      listen(input,'input',function(){TRACE_SPAN_DRAFTS.set('add:'+key,input.value);});input._flowviewHasDraft=function(){return input.value!=='';};return input;
    }
    var newName=row(add,'Name',draftInput('New span name','process','name','A short name, such as process, find or send. Letters, digits, - and _.'));
    var newService=row(add,'Service',draftInput('New span service','order-worker','service','The span service.name, exactly as the trace shows it.'));
    var newMatch=row(add,'Match',select(modes,'operation','New span match'));
    var newValue=row(add,'Value',draftInput('New span value','process orders','value','The operation, its start for Prefix, or name=value for Attributes only.'));
    // The chosen role is a draft too, so a re-render before Add span keeps it.
    var roleDraft=TRACE_SPAN_DRAFTS.get('add:role'),newRole=row(add,'Role',select(roleOptions,state.roles.indexOf(roleDraft)>=0?roleDraft:state.roles[0],'New span role'));
    listen(newRole,'change',function(){TRACE_SPAN_DRAFTS.set('add:role',newRole.value);});
    function addSpan(){
      var ok=commit({op:'add',name:newName.value,serviceName:newService.value,mode:newMatch.value,value:newValue.value,role:newRole.value},{name:newName,serviceName:newService,value:newValue,role:newRole});
      if(ok!==false)['name','service','value','role'].forEach(function(k){TRACE_SPAN_DRAFTS.delete('add:'+k);});
      return ok;
    }
    [newName,newService,newValue].forEach(function(input){listen(input,'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();addSpan();}});});
    var addActs=actionGroup('Add span actions','trace-span-actions');addActs.appendChild(actionButton('Add span',addSpan));add.appendChild(addActs);
    if(state.imported && state.overlay){
      var all=actionGroup('Trace spans actions','trace-span-actions');
      all.appendChild(named(actionButton('Revert all trace spans',function(){return commit({op:'revertAll'},{any:null});}),'Revert all trace spans','Remove every change this document makes to these spans in one step.'));
      fold.appendChild(all);
    }
    return fold;
  }
/* #1233: Status board settings → Log searches (tracking.telemetry.lookups). */
function logSearchesControls(warnings){
    var snapshot=parseEditor();if(snapshot.error)return null;
    var state=telemetryLookupState(snapshot.raw);state.warnings=warnings || [];
    return createFlowLogSearches({document:document,state:state,controls:metricsControlKit(),listen:listen,drafts:LOG_SEARCH_DRAFTS,idPrefix:prefix+'-log-search',
      later:function(fn){opts.schedule(function(){if(!disposed)fn();},0);},commit:function(edit){
      return commitTelemetry(function(text,raw){return planPageTelemetry(text,raw,edit);});
    }});
  }
/* #1239: Status board settings → Traces (tracking.telemetry.traceConnections). */
function companyTraceProfiles(){return typeof TELEMETRY_COMPANY_TRACE_CONNECTIONS!=='undefined' && specObject(TELEMETRY_COMPANY_TRACE_CONNECTIONS)?TELEMETRY_COMPANY_TRACE_CONNECTIONS:{};}
function traceConnectionsControls(warnings){
    var snapshot=parseEditor();if(snapshot.error)return null;
    var company=companyTraceProfiles(),state=telemetryTraceConnectionState(snapshot.raw,company),doc=builderDocumentPage(snapshot.raw);state.warnings=warnings || [];
    var t=doc && specObject(doc.page.tracking) && specObject(doc.page.tracking.telemetry)?doc.page.tracking.telemetry:{};
    state.company=company;
    return createFlowTraceConnections({document:document,state:state,company:company,authored:t.traceConnections,controls:metricsControlKit(),listen:listen,drafts:TRACE_CONNECTION_DRAFTS,idPrefix:prefix+'-trace-connections',commit:function(edit){
      return commitTelemetry(function(text,raw){return planPageTelemetry(text,raw,edit);});
    }});
  }
/* #1404: Status board settings → Metrics → End-to-end metrics applied (page tracking.endToEndMetrics).
   Checked writes true; unchecked removes the key. One Undo step either way. */
function endToEndControl(box,tracking,warnings,inactive){
    var control=checkboxControl(tracking.endToEndMetrics===true,function(on){
      return commitPageTracking(function(jira,page,next){if(on)next.endToEndMetrics=true;else delete next.endToEndMetrics;});
    }),input=control.querySelector('input'),id=prefix+'-e2e-metrics-note';
    input.setAttribute('aria-label','End-to-end metrics applied');
    input.title='Proof rolls up from metric limits and traffic only, not Jira. Check this once the metrics and their limits cover the whole path.';
    box.appendChild(frow('End-to-end metrics applied',control));
    var note=document.createElement('p');note.className='fnote';note.id=id;
    note.textContent='When checked, Proof reads "End to end proven" only when every carrier with a limit is proven; Jira state is not used. Check it after the metrics and limits on this board cover the whole path and were agreed.';
    box.appendChild(note);
    var describedBy=[id];
    // An inactive setting says so beside the box: Allow metrics is off, or the board has no metrics at all.
    if(inactive){var idle=document.createElement('p');idle.className='fnote board-e2e-inactive';idle.id=id+'-inactive';idle.textContent=inactive;box.appendChild(idle);describedBy.push(idle.id);}
    var own=(warnings || []).filter(function(text){return /^tracking\.endToEndMetrics:/.test(text);});
    if(own.length){
      var warn=document.createElement('p');warn.className='fnote board-field-warning';warn.id=id+'-warning';
      warn.textContent=own.map(function(text){var m=text.slice(text.indexOf(': ')+2);return m.charAt(0).toUpperCase()+m.slice(1)+'.';}).join(' ');
      box.appendChild(warn);input.setAttribute('aria-invalid','true');describedBy.push(warn.id);
    }
    input.setAttribute('aria-describedby',describedBy.join(' '));
  }
function metricsSettingsControls(environments,warnings,environmentWarnings){
    var snapshot=parseEditor();if(snapshot.error)return null;
    var state=telemetryPageState(snapshot.raw);if(warnings)state.warnings=warnings;
    return createFlowMetricsSettings({document:document,state:state,controls:metricsControlKit(),listen:listen,environments:environments,environmentWarnings:environmentWarnings,idPrefix:prefix+'-metrics',drafts:METRICS_DRAFTS,commit:function(edit){
      return commitTelemetry(function(text,raw){return planPageTelemetry(text,raw,edit);});
    }});
  }

function nodeForm(val, ctx){
    if(isTextBoxNode(val))return textBoxForm(val);
    var t = session.target;
    ensureGroupDatalist([ctx.diagram]);
    var floatSide = '',floatEntry=null;
    ((ctx.diagram && ctx.diagram.floats) || []).forEach(function(f){
      if (f && f.id === t.id){floatEntry=f;floatSide=positionedFloat(f)?'free':f.side === 'below' ? 'below' : 'above';}
    });
    var floatControl = selectControl(['free','above', 'below'], floatSide, function(v){
      return commitCascade(function(raw){ return planSetNodeFloat(session.text(), raw, t.section, t.id, v); },
        {after: function(){ renderInspector(); }});
    }, true);
    floatControl.firstChild.textContent = 'in rows';
    Array.from(floatControl.children).forEach(function(option){
      if(option.value)option.textContent={free:'Free placement',above:'Auto above',below:'Auto below'}[option.value];
    });
    var geometryRows=[];
    if(floatEntry){
      var position=layout(ctx.diagram).pos[t.id];
      [['x','Float X','cx'],['y','Float Y','cy']].forEach(function(field){
        geometryRows.push(frow(field[1],numberControl(position[field[2]],function(value){
          return commitCascade(function(raw){
            var got=builderDiagram(session.text(),raw,t.section);if(got.error)return got;
            var p=layout(got.d).pos[t.id];
            return planPlaceFloat(session.text(),raw,t.section,t.id,field[0]==='x'?value:p.cx,field[0]==='y'?value:p.cy);
          },{after:function(){renderInspector();}});
        })));
      });
      var hint=document.createElement('p');hint.className='fnote';
      hint.textContent='Drag anywhere to pin this node. X/Y locate its center in diagram units, independent of zoom. Choose Auto above/below to release the pin, or in rows to restore row placement.';
      geometryRows.push(hint);
    }
    var advanced=document.createElement('details');advanced.className='node-advanced';
    var advancedSummary=document.createElement('summary');advancedSummary.textContent='Advanced';advanced.appendChild(advancedSummary);
    advanced.appendChild(frow('Stable identifier', textControl(t.id, function(v){
        if (v == null){ formError('a node needs an id'); return false; }
        if (v === t.id){ formError(''); return true; }
        return commitCascade(function(raw){ return planRenameNode(session.text(), raw, t.section, t.id, v); },
          {after: function(){
            t.id = v;
            /* Renaming keeps the same selected card, so carry its live form state
               forward under the new stable identity before rebuilding the form. */
            inspectorScrollKey = targetIdentity();
            renderInspector();
          }});
      }, {required: 'a node needs an id'})));
    if(ctx.sourcePath){ctx.sourcePath.classList.add('node-source-path');advanced.appendChild(ctx.sourcePath);}
    geometryRows.forEach(function(row){advanced.appendChild(row);});
    catalogControls(val).forEach(function(row){advanced.appendChild(row);});
    advanced.appendChild(frow('Code references JSON',jsonFieldControl('codeRefs',val.codeRefs,'jsonArr')));
    return [
      frow('Name', textControl(val.title, function(v){ return commitSimple('title', v == null ? null : JSON.stringify(v)); })),
      frow('Subtitle', textControl(val.sub, function(v){ return commitSimple('sub', v == null ? null : JSON.stringify(v)); })),
      iconRow(iconPickerControl(selectControl(ICON_SET, val.icon || 'gear', function(v){ return commitSimple('icon', JSON.stringify(v || 'gear')); })),
        nodeColorControl(val.tint,function(v){return commitSimple('tint',v==null?null:JSON.stringify(v));})),
      frow('Node style', nodeStyleControl(val.style,function(v){return commitSimple('style',v==null?null:JSON.stringify(v));})),
      frow('Placement', floatControl),
      frow('Review status',selectControl(Object.keys(DESIGN_STATUS),val.status || '',function(v){return commitSimple('status',v?JSON.stringify(v):null);},true)),
      frow('Baseline context',checkboxControl(reviewBaseline(val),function(on){return commitSimple('presentation',on?JSON.stringify('baseline'):null);})),
      frow('Group', groupControl(val.group, function(v){
        return commitGroup(function(raw){ return planSetNodeGroup(session.text(), raw, t.section, t.id, v); },
          {after: function(){ ensureGroupDatalist([builderDiagram(session.text(), JSON.parse(session.text()), t.section).d]); }});
      })),
      frow('Keep position fixed', checkboxControl(val.locked === true, function(on){
        return commitCascade(function(raw){return planSetNodeLocked(session.text(),raw,t.section,t.id,on);},{after:function(){renderInspector();}});
      }))
    ].concat(val.image ? [
      frow('Image description', textControl(val.alt, function(v){ return commitSimple('alt', v == null ? null : JSON.stringify(v)); }, {required:'Describe the image for readers who cannot see it.'}))
    ] : [],[
      frow('Link', textControl(val.link, function(v){ return commitSimple('link', v == null ? null : JSON.stringify(v)); }, {placeholder: 'permalink URL'})),
      frow('Show change marker', checkboxControl(val.delta === true, function(on){ return commitSimple('delta', on ? 'true' : null); })),
      deltaControls(val),
      trackingControls(val)
    ],[handoffControls(val),detailControls(val,ctx),advanced]);
  }

function textBoxForm(val){
    var t=session.target,style=textBoxStyle(val);
    function edit(changes){return commitCascade(function(raw){return planEditTextBox(session.text(),raw,t.section,t.id,changes);});}
    function format(key,value){
      var parsed=parseEditor();if(parsed.error)return false;
      var got=builderDiagram(session.text(),parsed.raw,t.section);if(got.error)return false;
      var accepted=edit({textStyle:Object.assign({},got.d.nodes[t.id].textStyle || {},{[key]:value})});
      if(accepted && key==='color')refreshFormSoon();
      return accepted;
    }
    var area=document.createElement('textarea');area.className='fctl';area.rows=5;area.value=val.text;
    commitOnChange(area,null,function(value){return edit({text:value});});
    var rows=[frow('Text',area),frow('Position lock',checkboxControl(val.locked===true,function(on){
        return commitCascade(function(raw){return planSetNodeLocked(session.text(),raw,t.section,t.id,on);},{after:function(){renderInspector();}});
      })),frow('Font',selectControl(TEXT_BOX_FONTS,style.fontFamily,function(v){return format('fontFamily',v);})),
      frow('Font size',numberControl(style.fontSize,function(v){return format('fontSize',v);})),
      frow('Bold',checkboxControl(style.bold,function(v){return format('bold',v);})),
      frow('Italic',checkboxControl(style.italic,function(v){return format('italic',v);})),
      frow('Underline',checkboxControl(style.underline,function(v){return format('underline',v);})),
      frow('Alignment',selectControl(['left','center','right'],style.align,function(v){return format('align',v);})),
      frow('Width',numberControl(style.width,function(v){return format('width',v);})),
      frow('Minimum height',numberControl(style.height,function(v){return format('height',v);})),
      frow('Color',textControl(style.color,function(v){return format('color',v);},{placeholder:'#336699 (blank uses theme)'}))];
    var color=document.createElement('input');color.type='color';color.className='fctl';color.value=style.color || '#334155';
    commitOnChange(color,null,function(v){return format('color',v);});rows.push(frow('Choose color',color));
    var hint=document.createElement('p');hint.className='fnote';hint.textContent='Double-click text on the canvas (or focus it and press Enter) to type. Enter adds a line; Ctrl/⌘+Enter saves; Escape cancels. Drag the corner to resize. Height grows to fit all text.';rows.push(hint);
    rows.forEach(function(row){var label=row.querySelector('.flab'),control=row.querySelector('input,select,textarea');if(label && control)control.setAttribute('aria-label',label.textContent);});
    return rows;
  }

function handoffControls(val){
    var target=Object.assign({},session.target),detailSnapshot=session.text(),detailContext=session.topologyContext(),detailContextKey=JSON.stringify(detailContext),fold=document.createElement('details'),summary=document.createElement('summary');
    function freshDetail(){if(session.text()!==detailSnapshot || JSON.stringify(session.topologyContext())!==detailContextKey){formError('The source or provider context changed. Render and reselect.');return false;}return true;}
    fold.className='node-handoff-editor';summary.textContent='Diagram handoff';fold.appendChild(summary);
    var note=document.createElement('p');note.className='fnote';
    note.textContent='Continue to another diagram in this spec or a separate document. This spec switches to the destination’s tab and offers a return breadcrumb. Apply saves the destination.';
    fold.appendChild(note);
    if(val.detail!=null){
      var conflict=document.createElement('p');conflict.className='fnote';
      conflict.textContent='Remove the existing domain detail before applying a diagram handoff.';fold.appendChild(conflict);
    }
    var actions=actionGroup('Diagram handoff actions');fold.appendChild(actions);
    var draft=val.handoff || {},fields={},local=draft.localSection!=null;
    var kind=selectControl(['This spec','Separate document'],local?'This spec':'Separate document',function(){return true;},false);
    kind.setAttribute('aria-label','Handoff destination');fold.appendChild(frow('Handoff destination',kind));
    var localFields=document.createElement('div'),externalFields=document.createElement('div');
    var records=sectionRecords(normalize(parseEditor().raw)).filter(function(record){return record.section.diagram && !record.section.detailOnly && record.number!==target.section+1;});
    var destination=selectControl(records.map(function(record){return record.reference;}),draft.localSection,function(){return true;},true);
    Array.prototype.forEach.call(destination.options || [],function(option){
      var record=records.find(function(rec){return rec.reference===option.value;});
      if(record)option.textContent=(record.tabLabel?record.tabLabel+' → ':'')+(record.section.heading || record.reference);
    });
    destination.setAttribute('aria-label','Destination section');localFields.appendChild(frow('Destination section',destination));fold.appendChild(localFields);fold.appendChild(externalFields);
    function showDestination(){local=kind.value==='This spec';localFields.hidden=!local;externalFields.hidden=local;}
    listen(kind,'change',showDestination);showDestination();
    [['spec','Spec ID','stable-spec-id'],['siteBaseUrl','Internal site base URL','https://…/view.html'],['claudeUrl','Claude artifact URL','https://claude.ai/artifact/…'],['claudeArtifactId','Claude artifact ID (optional)','Must match the artifact URL'],
      ['revision','Revision (optional)','pinned revision; requires a spec ID'],['section','Section (optional)','section ID; requires a spec ID'],['view','View (optional)','view ID'],['path','Path (optional)','path ID'],['step','Step (optional)','step ID']].forEach(function(field){
      var control=document.createElement('input');control.type='text';control.className='fctl';
      control.value=draft[field[0]]==null?'':String(draft[field[0]]);control.placeholder=field[2];fields[field[0]]=control;
      externalFields.appendChild(frow(field[1],control));
    });
    actions.appendChild(actionButton('Apply handoff',function(){
      var handoff=Object.assign({},draft);
      ['localSection','url','spec','revision','section','view','path','step','siteBaseUrl','claudeUrl','claudeArtifactId'].forEach(function(key){delete handoff[key];});
      if(local)handoff.localSection=destination.value;
      else Object.keys(fields).forEach(function(key){var value=fields[key].value.trim();if(value)handoff[key]=value;});
      var ok=commitCascade(function(raw){return planSetNodeHandoff(session.text(),raw,target.section,target.id,handoff);});
      if(ok)refreshFormSoon();
    },'igroup-apply'));
    if(val.handoff!=null)actions.appendChild(actionButton('Remove handoff',function(){
      var ok=commitCascade(function(raw){return planSetNodeHandoff(session.text(),raw,target.section,target.id,null);});
      if(ok)refreshFormSoon();
    },'bdanger'));
    return fold;
  }

function detailControls(val,ctx){
    var target=Object.assign({},session.target),detailSnapshot=session.text(),detailContext=session.topologyContext(),detailContextKey=JSON.stringify(detailContext),fold=document.createElement('details'),summary=document.createElement('summary');
    function freshDetail(){if(session.text()!==detailSnapshot || JSON.stringify(session.topologyContext())!==detailContextKey){formError('The source or provider context changed. Render and reselect.');return false;}return true;}
    fold.className='node-detail-editor';summary.textContent='Domain detail';fold.appendChild(summary);
    var note=document.createElement('p');note.className='fnote';
    note.textContent='Open an ordinary section as this node’s inner flow, or link to an approved spec. Apply saves these fields together. Changing the child section or target type resets its entry position, mappings and boundary ports.';
    fold.appendChild(note);
    if(val.handoff!=null){
      var conflict=document.createElement('p');conflict.className='fnote';
      conflict.textContent='Remove the existing diagram handoff before applying a domain detail.';fold.appendChild(conflict);
    }
    var actions=actionGroup('Domain detail actions');fold.appendChild(actions);
    var body=document.createElement('div');fold.appendChild(body);
    var draft=val.detail?builderClone(val.detail):{mode:'focus'};
    var type=draft.spec?'Approved spec':draft.url && !draft.section?'URL':'Local section';
    var collect=function(){return draft;},pending=false;
    function resetChildBindings(){['path','step','stepMap','ports'].forEach(function(key){delete draft[key];});}
    function input(value,placeholder,area){
      var control=document.createElement(area?'textarea':'input');control.className='fctl';
      if(!area)control.type='text';control.value=value==null?'':String(value);
      if(placeholder)control.placeholder=placeholder;
      return control;
    }
    function picker(options,value,empty){return selectControl(options,value,function(){return true;},empty);}
    function draw(){
      body.innerHTML='';
      actions.innerHTML='';
      var kind=picker(['Local section','Approved spec','URL'],type,false);
      body.appendChild(frow('Detail target',kind));
      listen(kind,'change',function(){
        try{draft=collect();}catch(ex){kind.value=type;formError('Step mapping must be valid JSON before changing target type.');return;}
        if(type!==kind.value)resetChildBindings();
        pending=true;type=kind.value;draw();assignControlKeys();
      });
      var section,path,step,map,spec,revision,url;
      if(type==='Local section'){
        var records=builderDetailRecords(parseEditor().raw).filter(function(record){return record.section && record.section.diagram;});
        var current=records.find(function(record){return record.reference===String(draft.section);}) ||
          records.find(function(record){return record.aliases.indexOf(String(draft.section))>=0 || String(record.number)===String(draft.section);});
        section=picker(records.map(function(record){return record.reference;}),current?current.reference:draft.section,true);
        Array.prototype.forEach.call(section.options || [],function(option){
          var record=records.find(function(rec){return rec.reference===option.value;});
          if(record)option.textContent=(record.section.heading || 'Section '+record.number)+' · '+record.reference+(record.section.detailOnly?' (detail only)':'');
        });
        section.setAttribute('aria-label','Local section');body.appendChild(frow('Local section',section));
        listen(section,'change',function(){if(!current || current.reference!==section.value)resetChildBindings();draft=Object.assign({},draft,{section:section.value,mode:'focus'});pending=true;draw();assignControlKeys();});
        var help=document.createElement('p');help.className='fnote';
        help.textContent='Opens a focused drilldown with an overview map and a return trail.';
        body.appendChild(help);
        var chosen=records.find(function(record){return record.reference===section.value;}),d=chosen && chosen.section.diagram || {};
        path=picker((d.paths || []).map(function(p){return p.id;}),draft.path,true);
        step=picker((d.steps || []).filter(function(s){return typeof s.id==='string' && s.id;}).map(function(s){return s.id;}),draft.step,true);
        path.setAttribute('aria-label','Initial child path');step.setAttribute('aria-label','Initial child step');
        body.appendChild(frow('Initial child path',path));body.appendChild(frow('Initial child step',step));
        listen(path,'change',function(){pending=true;});listen(step,'change',function(){pending=true;});
        if(val.detail && chosen && String(val.detail.section)===String(draft.section)){
          var expected=JSON.stringify(val.detail);
          function ready(){if(!freshDetail())return false;if(pending){formError('Apply the detail settings before editing or previewing mappings.');return false;}return true;}
          body.appendChild(createDetailMappingControl({document:document,detail:val.detail,parent:ctx.diagram,child:d,listen:listen,
            controls:{row:frow,action:actionButton},error:formError,
            change:function(edit){if(!ready())return false;return commitCascade(function(raw){
              return planDetailMapping(session.text(),raw,target,edit,expected,detailContext);
            },{after:refreshFormSoon});},
            preview:function(parentId){if(!ready())return;var result=opts.preview.detail && opts.preview.detail(target,parentId);if(result && result.error)formError(result.error);}}));
        }else{
          var mappingHelp=document.createElement('p');mappingHelp.className='fnote';
          mappingHelp.textContent='Apply this local detail first to map parent and child events.';body.appendChild(mappingHelp);
        }
      }else{
        if(type==='Approved spec'){
          spec=input(draft.spec,'approved-spec-id');revision=input(draft.revision,'optional pinned revision');section=input(draft.section,'child-section-id');
          body.appendChild(frow('Approved spec ID',spec));body.appendChild(frow('Revision (optional)',revision));body.appendChild(frow('External section',section));
        }
        url=input(draft.url,'https://…');body.appendChild(frow(type==='Approved spec'?'Fallback URL (optional)':'Detail URL',url));
        var externalHelp=document.createElement('p');externalHelp.className='fnote';
        externalHelp.textContent='External details use link mode. The host resolves approved spec IDs; the URL is the fallback when available.';
        body.appendChild(externalHelp);
      }
      collect=function(){
        var detail=builderClone(draft);detail.mode=type==='Local section'?'focus':'link';
        ['section','path','step','spec','revision','url'].forEach(function(key){delete detail[key];});
        function put(key,control){if(control && control.value.trim())detail[key]=control.value.trim();}
        put('section',section);
        if(type==='Local section'){
          put('path',path);put('step',step);

        }else {put('spec',spec);put('revision',revision);put('url',url);}
        return detail;
      };
      actions.appendChild(actionButton('Apply detail',function(){
        if(!freshDetail())return false;
        var detail;
        try{detail=collect();}catch(ex){formError('Step mapping must be valid JSON.');return;}
        var ok=commitCascade(function(raw){return planSetNodeDetail(session.text(),raw,target.section,target.id,detail,detailContext);});
        if(ok){detailSnapshot=session.text();refreshFormSoon();}
      },'igroup-apply'));
      if(val.detail)actions.appendChild(actionButton('Remove detail',function(){
        if(!freshDetail())return false;
        var ok=commitCascade(function(raw){return planSetNodeDetail(session.text(),raw,target.section,target.id,null,detailContext);});
        if(ok)refreshFormSoon();
      },'bdanger'));
    }
    draw();return fold;
  }

function visibilityControl(val,ctx){
    var target=Object.assign({},session.target),expected=JSON.stringify(val);
    return createVisibilityControl({document:document,value:val,diagram:ctx.diagram,
      controls:{select:selectControl,row:frow,action:actionButton},error:formError,
      current:function(){var s=stepperFor(target.section);return s?Object.assign({},s.current(),{path:s.path(),mode:s.mode()}):null;},
      change:function(key,value){return commitCascade(function(raw){
        return planFragmentVisibility(session.text(),raw,target,key,value,expected);
      },{after:refreshFormSoon});}});
  }

function edgeJsonContractControl(value,key,inherited){
    var target=Object.assign({},session.target),box=document.createElement('div');
    function save(next){return commitCascade(function(raw){return planEdgeJsonContract(session.text(),raw,target,key,next);},{after:refreshFormSoon});}
    var hint=document.createElement('p');hint.className='fnote';
    hint.textContent=key?(value===undefined?'Inherited from connection':value===null?'Hidden on this step':'Override for this step'):'Default payload for this connection';box.appendChild(hint);
    var resolved=value===undefined?inherited:value;
    var input=textControl(validJsonContract(resolved)?JSON.stringify(resolved.json,null,2):'',function(source){
      if(source==null)return save(undefined);
      var parsed;try{parsed=JSON.parse(source);}catch(error){formError('Contract JSON: '+error.message);return false;}
      var next={json:parsed};if(resolved && typeof resolved.title==='string')next.title=resolved.title;
      return save(next);
    },{textarea:true,placeholder:'Enter JSON (including null)'});
    input.setAttribute('aria-label',key?'Contract JSON for '+key:'Contract JSON');box.appendChild(input);
    box.appendChild(actionButton(key?'Inherit connection contract':'Remove contract',function(){return save(undefined);}));
    if(key && value===undefined && validJsonContract(inherited))box.appendChild(actionButton('Override connection contract',function(){return save(builderClone(inherited));}));
    if(key)box.appendChild(actionButton('Hide contract on this step',function(){return save(null);}));
    return box;
  }

/* #1519: while the preview is on a step that lights connection `key`, that step's own name for
   it ("Label in this step"): typing sets step.edgeLabels[key], clearing removes the key. No
   rows when the preview is not in step mode or its step does not light the connection. */
function stepEdgeLabelRows(section,key){
    var s=stepperFor(section),parsed=parseEditor();
    if(!s || s.mode()!=='step' || typeof s.sourceIndex!=='function' || parsed.error || typeof key!=='string')return [];
    var index=s.sourceIndex(),got=builderStepAt(parsed.raw,section,index);
    if(!got || builderStepHops(got.st).indexOf(key)<0)return [];
    var names=got.st.edgeLabels && typeof got.st.edgeLabels==='object' && !Array.isArray(got.st.edgeLabels)?got.st.edgeLabels:{};
    var current=typeof names[key]==='string' && names[key].trim()?names[key].trim():null;
    var row=frow('Label in this step',textControl(current,function(v){
      if(v===current){formError('');return true;}
      return commitCascade(function(raw){return planStepEdgeLabel(session.text(),raw,section,index,key,v);},{after:refreshFormSoon});
    },{placeholder:'Uses the connection label'}));
    var note=document.createElement('p');note.className='fnote';
    note.textContent='Step '+(typeof got.st.id==='string' && got.st.id?got.st.id:index+1)+' only: the Sequence and Steps views and the diagram show this name while it plays. Clear it to use the connection label.';
    return [row,note];
  }

function edgeForm(val, ctx){
    var t = session.target, expected = session.snapshot(), staleSource = false;
    invalidateEdgeEndpoints=function(){staleSource=true;};
    var ids = Object.keys((ctx.diagram && ctx.diagram.nodes) || {});
    function endpoint(field){
      return selectControl(ids, val[field], function(v){
        if (v == null) return true; /* endpoint kept — nothing to commit */
        return commitCascade(function(raw){
          var current=session.snapshot();
          /* Successful Inspector edits retain this form. Direct JSON input
             invalidates its callbacks even if that replacement is rendered. */
          if(staleSource || current.project!==expected.project || current.renderedText!=null && current.renderedText!==current.text)
            return {error:'Source changed. Render and reselect this connection.'};
          return planSetEdgeEndpoint(current.text, raw, t.section, t.index, field, v, session.resolve ? session.resolve(raw) : null);
        });
      });
    }
    function portRows(field,label){
      var current=validEdgePort(val[field])?val[field]:null;
      function update(side,offset){
        return commitCascade(function(raw){
          var got=builderDiagram(session.text(),raw,t.section);if(got.error)return got;
          var edge=got.d.edges[t.index],port=edge[field],next=null;
          if(side){next={side:side,offset:validEdgePort(port) && port.offset!=null?port.offset:.5};}
          else if(offset!=null && validEdgePort(port))next={side:port.side,offset:offset};
          return planSetField(session.text(),raw,got.path.concat(['edges',t.index]),field,next?JSON.stringify(next):null);
        },side!==undefined?{after:function(){renderInspector();}}:undefined);
      }
      var control=selectControl(EDGE_PORT_SIDES,current && current.side,function(side){return update(side || '',null);},true);
      control.firstChild.textContent='Auto';
      var rows=[frow(label+' side',control)];
      if(current){
        var position=numberControl((current.offset==null ? .5 : current.offset)*100,function(value){
          if(!Number.isFinite(value) || value<0 || value>100){formError('Port position must be between 0 and 100%.');return false;}
          return update(undefined,value/100);
        });
        rows.push(frow(label+' position (%)',position));
      }
      return rows;
    }
    var portHint=document.createElement('p');portHint.className='fnote';
    portHint.textContent='Entry/exit positions run from 0% at the left or top to 100% at the right or bottom. Pinned ports use a curve; Auto restores automatic routing.';
    var curveControls=document.createElement('div'),curveHint=document.createElement('p');curveHint.className='fnote';
    curveHint.textContent='Drag the arrow or its round handles to shape a smooth curve. Drag another part to add a point. Double-click a point to remove it. Focus a point to use arrow keys or Delete.';
    curveControls.appendChild(curveHint);
    if(hasEdgeCurve(val) || val.bend!=null){
      curveControls.appendChild(actionButton('Reset curve',function(){
        return commitCascade(function(raw){return planEdgeCurve(session.text(),raw,t.section,t.index,[],false,session.topologyContext());});
      }));
    }
    /* #1505: a later connection between the same two nodes has an id, named in steps as
       from->to#id. The field shows only where it matters: on a tagged connection, or on a
       pair that carries more than one. */
    var pairCount=((ctx.diagram && ctx.diagram.edges) || []).filter(function(o){return o && o.from===val.from && o.to===val.to;}).length;
    var idRows=edgeHasId(val) || pairCount>1?[frow('Connection id',textControl(edgeHasId(val)?val.id:'',function(v){
      var current=edgeHasId(val)?val.id:null,next=v==null || v===''?null:v;
      if(next===current){formError('');return true;}
      return commitCascade(function(raw){return planSetEdgeId(session.text(),raw,t.section,t.index,v,inspectorResolved(raw));},{after:function(){renderInspector();}});
    }))]:[];
    return [
      frow('from', endpoint('from')),
      frow('to', endpoint('to'))
    ].concat(idRows,portRows('fromPort','Exit'),portRows('toPort','Entry'),[portHint,
      frowBlock('Connection type',vocabularyControl('protocols',ctx.page,val.kind || 'int',t)),
      frow('Review status',selectControl(Object.keys(DESIGN_STATUS),val.status || '',function(v){return commitSimple('status',v?JSON.stringify(v):null);},true)),
      frow('Baseline context',checkboxControl(reviewBaseline(val),function(on){return commitSimple('presentation',on?JSON.stringify('baseline'):null);})),
      frow('ret (response)', checkboxControl(val.ret, function(on){ return commitSimple('ret', on ? 'true' : null); })),
      frow('delta (change marker)', checkboxControl(val.delta === true, function(on){ return commitSimple('delta', on ? 'true' : null); })),
      deltaControls(val),
      trackingControls(val),
      frow('label', textControl(val.label, function(v){
        // #1505: an automatic id follows the label (planSetEdgeLabel); refresh the id field then.
        return commitCascade(function(raw){ return planSetEdgeLabel(session.text(), raw, t.section, t.index, v, inspectorResolved(raw)); },edgeHasId(val)?{after:function(){renderInspector();}}:undefined);
      }))
    ],stepEdgeLabelRows(t.section,builderEdgeKey(val)),[
      frowBlock('Contract JSON',edgeJsonContractControl(val.contract)),
      frowBlock('Curve',curveControls),
      frow('labelDx', numberControl(val.labelDx, function(v){ return commitSimple('labelDx', v == null ? null : String(v)); })),
      frow('labelDy', numberControl(val.labelDy, function(v){ return commitSimple('labelDy', v == null ? null : String(v)); })),
      visibilityControl(val,ctx)
    ]);
  }

function chipRow(labelText, items, emptyText, onRemove, onBody, ownerKind){
    var box = document.createElement('span');
    box.className = 'fctl mchips';
    if (!items.length){
      var none = document.createElement('span');
      none.className = 'fnote';
      none.textContent = emptyText;
      box.appendChild(none);
    }
    items.forEach(function(it){
      var chip = document.createElement('span');
      chip.className = 'mchip' + (it.open ? ' open' : '');
      var lab = document.createElement('button');
      lab.type = 'button'; lab.className = 'mlab';
      lab.textContent = it.label;
      if (onBody) formLife.listen(lab,'click', function(){ onBody(it.key); });
      else lab.tabIndex = -1;
      var x = document.createElement('button');
      x.type = 'button'; x.className = 'mx';
      x.textContent = '\u00d7'; x.title = 'remove from this ' + (ownerKind || 'step');
      x.setAttribute('aria-label', 'remove ' + it.label + ' from this ' + (ownerKind || 'step'));
      formLife.listen(x,'click', function(){ onRemove(it.key); });
      chip.appendChild(lab); chip.appendChild(x);
      box.appendChild(chip);
    });
    return frow(labelText, box);
  }

/* #1103: the tickets on the nodes and edges this step lights (with same-page
   detail sections), as a checklist. Every lit ticket checked means no filter. A
   filter key the step no longer lights (ignored, with a warning) stays listed,
   so it can be unchecked. */
function stepTicketFilterControl(val, ctx, t){
    var lit=trackingStepLitTickets(ctx.diagram,val,ctx.resolvedPage),shown=trackingStepTicketFilter(ctx.diagram,val,ctx.resolvedPage),chosen=trackingStepFilter(val) || [];
    var keys=lit.concat(chosen.filter(function(key){return lit.indexOf(key)<0;}));
    if(!keys.length)return null;
    var box=document.createElement('fieldset'),legend=document.createElement('legend'),entries=[];
    box.className='step-ticket-filter';legend.textContent='Tickets on this step';box.appendChild(legend);
    var help=document.createElement('p');help.className='fnote';
    help.textContent='Uncheck tickets this step should not show. Its circle, caption and ticket list use the checked tickets; the nodes and edges keep all of theirs.';
    box.appendChild(help);
    var missingItems=[];trackingStepCarriers(ctx.diagram,val,true).forEach(function(carrier){missingItems=missingItems.concat(trackingCarrierStepWork(ctx.resolvedPage,carrier.value));});
    keys.forEach(function(key){
      var placeholder=missingItems.find(function(item){return item.id===key;});
      var control=checkboxControl(lit.indexOf(key)<0 || !shown || shown.indexOf(key)>=0,function(){
        var next=entries.filter(function(entry){return entry.input.checked;}).map(function(entry){return entry.key;});
        if(lit.length && !next.some(function(k){return lit.indexOf(k)>=0;})){formError('Keep at least one ticket on this step. Check every ticket to show them all.');return false;}
        // Every lit ticket checked, or nothing left when the step lights no tickets: no filter.
        var all=lit.length?lit.every(function(k){return next.indexOf(k)>=0;}):!next.length;
        return commitCascade(function(raw){
          var path=builderTargetPath(raw,t);if(!path)return {error:'Step not found. Reselect it and try again.'};
          return planSetField(session.text(),raw,path,'ticketFilter',all?null:JSON.stringify(next));
        },{after:refreshFormSoon});
      });
      entries.push({key:key,input:control.firstChild});
      box.appendChild(frow(lit.indexOf(key)<0?key+' (not on a lit node or edge)':placeholder?placeholder.title+' ('+key+', missing work)':key,control));
    });
    return box;
  }
/* #1238: the step's traceMatch as a form (planStepTraceMatch; one Undo step
   per edit). One alternative is the object form, two or more the array form.
   Keys the form does not show stay in each alternative's Advanced JSON box.
   The validator's messages for this step's traceMatch (those that go away
   without it) sit next to the field they name. */
function traceMatchMessages(val){
    if(val.traceMatch===undefined || !session.validate)return [];
    var parsed=parseEditor();if(parsed.error)return [];
    var path=builderTargetPath(parsed.raw,session.target);if(!path)return [];
    // Two validations per source change: re-renders of the same text and selection reuse them.
    var key=JSON.stringify([parsed.text,parsed.topologyRevision,path]);
    if(traceMatchCache && traceMatchCache.key===key)return traceMatchCache.messages.slice();
    var messages=traceMatchMessagesFor(parsed,path);traceMatchCache={key:key,messages:messages};return messages.slice();
  }
function traceMatchMessagesFor(parsed,path){
    var without=JSON.parse(JSON.stringify(parsed.raw)),st=specValueAt(without,path);
    if(!st || typeof st!=='object')return [];
    delete st.traceMatch;
    var withIt=session.validate(parsed.raw),base=session.validate(without),rest=Object.create(null);
    base.errors.concat(base.warnings).forEach(function(m){rest[m]=(rest[m] || 0)+1;});
    return withIt.errors.concat(withIt.warnings).filter(function(m){if(rest[m]){rest[m]--;return false;}return /traceMatch/.test(m);});
  }
function traceMatchPlaced(messages,many){
    var placed={general:[]};
    messages.forEach(function(text){
      var rel=text.slice(text.indexOf('traceMatch')),m=/^traceMatch(?:\[(\d+)\])?(?:\.([A-Za-z]+))?/.exec(rel);
      var alt=m && m[1]!=null?Number(m[1]):many?null:0,field=m && m[2];
      if(!field)field=/nodeId/.test(rel)?'nodeId':/serviceName and operation/.test(rel)?'serviceName':/occurrence and repeat/.test(rel)?'occurrence':/parentStepId|optional/.test(rel)?'advanced':null;
      if(field && TRACE_MATCH_FORM_KEYS.indexOf(field)<0)field='advanced';
      if(alt==null || !field){placed.general.push(rel);return;}
      var at=placed[alt]=placed[alt] || {};(at[field]=at[field] || []).push(rel);
    });
    return placed;
  }
/* #1290 PR 7: how a loaded trace maps this step. Own span (traceMatch, the #1238 form) or the
   spans declared on the nodes and connections it lights (traceScope). The radios change only the
   view; a write is a labelled button or a field, one Undo step each. */
function traceScopeMessages(val){
    if(val.traceScope===undefined || !session.validate)return [];
    var parsed=parseEditor();if(parsed.error)return [];
    var path=builderTargetPath(parsed.raw,session.target);if(!path)return [];
    var without=JSON.parse(JSON.stringify(parsed.raw)),st=specValueAt(without,path);if(!st || typeof st!=='object')return [];
    delete st.traceScope;
    // A document that imports reports its materialized spec's faults in one message: split it.
    function parts(r){return [].concat.apply([],r.errors.concat(r.warnings).map(function(m){var at=m.indexOf('invalid materialized spec: ');return at>=0?m.slice(at+27).split('; '):[m];}));}
    var withIt=parts(session.validate(parsed.raw)),base=parts(session.validate(without)),rest=Object.create(null);
    base.forEach(function(m){rest[m]=(rest[m] || 0)+1;});
    return withIt.filter(function(m){if(rest[m]){rest[m]--;return false;}return /traceScope/.test(m);}).map(function(m){return m.slice(m.indexOf('traceScope'));})
      .filter(function(m,i,all){return all.indexOf(m)===i;});
  }
function traceMappingEditor(val,ctx,t,stepIdInput){
    var d=ctx.diagram || {},resolvedStep=(d.steps || [])[t.index] || val,carriers=traceScopeCarriers(d,resolvedStep);
    var declared=carriers.filter(function(c){return c.spans.length;});
    var hasMatch=val.traceMatch!==undefined && val.traceMatch!==null,hasScope=val.traceScope!==undefined;
    // Keyed by step ID (position for a step without one), so a reorder never carries it to another step.
    var viewKey=JSON.stringify([session.snapshot().project,t.section,typeof val.id==='string' && val.id?'id:'+val.id:'index:'+t.index]);
    var view=TRACE_SCOPE_VIEW.get(viewKey) || (hasMatch?'own':hasScope?'scope':declared.length?'scope':'own');
    var box=document.createElement('div');box.className='trace-mapping';
    var modes=document.createElement('div');modes.className='trace-mapping-modes';modes.setAttribute('role','radiogroup');modes.setAttribute('aria-label','How a loaded trace maps this step');
    [['own','Own span (trace match)'],['scope','From its nodes and connections (trace scope)']].forEach(function(m){
      var lab=document.createElement('label');lab.className='trace-mapping-mode';
      var r=document.createElement('input');r.type='radio';r.name=prefix+'-trace-mapping';r.value=m[0];r.checked=view===m[0];r.setAttribute('aria-label',m[1]);
      listen(r,'change',function(){if(!r.checked)return;TRACE_SCOPE_VIEW.set(viewKey,m[0]);refreshFormSoon();});
      var txt=document.createElement('span');txt.textContent=m[1];lab.appendChild(r);lab.appendChild(txt);modes.appendChild(lab);
    });
    box.appendChild(modes);
    var inner=view==='own'?traceMatchEditor(val,ctx,t):traceScopeEditor(val,ctx,t,carriers,hasMatch,stepIdInput);
    box.appendChild(inner);box.setAttribute('data-warning-count',inner.getAttribute('data-warning-count') || '0');
    return box;
  }
function traceScopeEditor(val,ctx,t,carriers,hasMatch,stepIdInput){
    var box=document.createElement('fieldset');box.className='trace-scope-editor';
    var legend=document.createElement('legend');legend.textContent='Trace scope';box.appendChild(legend);
    var serial=0,scope=val.traceScope && typeof val.traceScope==='object' && !Array.isArray(val.traceScope)?val.traceScope:null;
    var allowed=typeof FlowCanon!=='undefined' && FlowCanon.traceAttributeNames?FlowCanon.traceAttributeNames(ctx.resolvedPage):[];
    function el(tag,cls,text,parent){var x=document.createElement(tag);if(cls)x.className=cls;if(text!=null)x.textContent=text;(parent || box).appendChild(x);return x;}
    function named(control,name,title){control.setAttribute('aria-label',name);if(title)control.title=title;return control;}
    // A note after a control: validator messages and refusals (role=status, kept in the page).
    function slot(parent,control){
      var p=el('p','fnote trace-scope-note','',parent);p.id=prefix+'-trace-scope-'+(serial++);p.setAttribute('role','status');
      control._scopeNote=function(text){p.textContent=text || '';if(text){control.setAttribute('aria-describedby',p.id);if(/^(INPUT|SELECT|TEXTAREA)$/i.test(control.tagName))control.setAttribute('aria-invalid','true');}};
      control._scopeRefuse=function(text){p.textContent='';control.setAttribute('aria-describedby',p.id);opts.schedule(function(){control._scopeNote(text);},0);};
      return p;
    }
    function commit(edit,controls){
      var parsed=parseEditor();if(parsed.error){formError(parsed.error);return false;}
      var plan=planStepTraceScope(parsed.text,parsed.raw,t.section,t.index,edit,{allowed:allowed});
      if(plan.noop){refreshFormSoon();return true;}
      if(plan.error){var c=controls && (controls[plan.field] || controls.any);if(c && c._scopeRefuse)c._scopeRefuse(plan.error);else formError(plan.error);return false;}
      formError('');return applyPlan(plan,{after:refreshFormSoon},parsed);
    }
    var draftKey=function(k){return 'scope:'+k;};
    function draft(input,k){
      if(TRACE_MATCH_DRAFTS.has(draftKey(k)))input.value=TRACE_MATCH_DRAFTS.get(draftKey(k));
      listen(input,'input',function(){if(input.value)TRACE_MATCH_DRAFTS.set(draftKey(k),input.value);else TRACE_MATCH_DRAFTS.delete(draftKey(k));});
      input._flowviewHasDraft=function(){return input.value!=='';};return input;
    }
    function textInput(name,value,title,placeholder){var i=named(document.createElement('input'),name,title);i.type='text';i.className='fctl';i.value=value==null?'':String(value);if(placeholder)i.placeholder=placeholder;return i;}
    var acts;
    if(hasMatch){
      el('p','fnote','This step has its own trace match. Using its nodes and connections removes it; Undo brings it back.');
      acts=actionGroup('Trace scope actions','trace-scope-actions');
      var use=actionButton('Use its nodes and connections (removes this step’s trace match)'.replace('’','\''),function(){return commit({op:'create'},{create:use});});
      acts.appendChild(use);box.appendChild(acts);slot(box,use);
      box.setAttribute('data-warning-count','0');return box;
    }
    // What the step inherits: by title, naming a shared node or connection and the other step.
    // Sharing is per path, as the core D9 rule counts it (FlowTraceMatch.effectiveSelector over
    // that path's steps); the form names a path only when paths disagree.
    var d=ctx.diagram || {},steps=Array.isArray(d.steps)?d.steps:[],routes=typeof diagramPathList==='function'?diagramPathList(d).filter(function(r){return r.indices.indexOf(t.index)>=0;}):[];
    if(!routes.length)routes=[{label:'',indices:steps.map(function(s,i){return i;})}];
    var self=steps[t.index] || val;
    function others(c,route){return route.indices.filter(function(i){if(i===t.index || !steps[i])return false;return traceScopeCarriers(d,steps[i]).some(function(x){return x.kind===c.kind && x.id===c.id;});}).map(function(i){return steps[i];});}
    function inheritsOn(route){
      var pathSteps=route.indices.map(function(i){return steps[i];}).filter(Boolean);
      var eff=typeof FlowTraceMatch!=='undefined' && FlowTraceMatch.effectiveSelector?FlowTraceMatch.effectiveSelector(d,self,pathSteps):null;
      return eff && Array.isArray(eff.inherits)?eff.inherits:null;
    }
    function stepTitle(s){return '“'+String(s && s.text || s && s.id || '').replace(/\s+/g,' ').trim()+'”';}
    function stepList(list){return (list.length>1?'steps ':'step ')+list.map(stepTitle).join(', ');}
    var skip=scope && scope.skip && typeof scope.skip==='object' && !Array.isArray(scope.skip)?scope.skip:{};
    function skipped(c,x){var list=Array.isArray(skip[c.id])?skip[c.id]:[];return list.indexOf(x.key)>=0 || list.indexOf('role:'+x.role)>=0;}
    function plural(n){return n+(n===1?' span':' spans');}
    var lit=carriers,owning=carriers.filter(function(c){return c.owned.length;}),status;
    if(!lit.length)status='This step lights no nodes or connections, so it inherits no spans.';
    else if(!carriers.some(function(c){return c.spans.length;}))status='Its nodes and connections declare no trace spans, so a loaded trace leaves this step unmapped. Declare spans in Inspect on a node or connection, or use a trace match.';
    else if(!scope){
      var per=routes.map(function(route){
        var inherits=inheritsOn(route);
        var used=owning.filter(function(c){return inherits?inherits.indexOf(c.id)>=0:!others(c,route).length;}),shared=owning.filter(function(c){return used.indexOf(c)<0;});
        var clauses=shared.map(function(c){return c.title+' is also lit by '+stepList(others(c,route));}).join('; ');
        var whole,brief;
        if(!used.length){
          whole=shared.length?'Inherits nothing: '+clauses+'; add a trace scope to choose '+(shared.length>1?'their':'its')+' spans.':'Inherits nothing: its nodes and connections declare no spans this step can own.';
          brief=shared.length?'inherits nothing ('+clauses+')':'inherits nothing';
        }else{
          var from=used.map(function(c){return c.title+' ('+plural(c.owned.length)+')';}).join(' and ');
          whole='Inherits from '+from+'.'+(shared.length?' '+clauses+'; add a trace scope to inherit '+(shared.length>1?'their':'its')+' spans.':'');
          brief='inherits from '+from+(shared.length?' ('+clauses+')':'');
        }
        return {label:route.label,whole:whole,brief:brief,shared:shared};
      });
      if(per.every(function(x){return x.whole===per[0].whole;}))status=per[0].whole;
      else{
        // Paths that agree are named together; the advice comes once, at the end.
        var groups=[];per.forEach(function(x){var g=groups.find(function(y){return y.brief===x.brief;});if(g)g.labels.push(x.label);else groups.push({brief:x.brief,labels:[x.label]});});
        var names=function(list){return list.length>1?list.slice(0,-1).join(', ')+' and '+list[list.length-1]:list[0];};
        var sharedAll=[];per.forEach(function(x){x.shared.forEach(function(c){if(sharedAll.indexOf(c)<0)sharedAll.push(c);});});
        status=groups.map(function(g){return 'On '+names(g.labels)+': '+g.brief+'.';}).join(' ')+(sharedAll.length?' Add a trace scope to choose '+(sharedAll.length>1?'their':'its')+' spans.':'');
      }
    }else{
      var counted=owning.map(function(c){return {c:c,n:c.owned.filter(function(x){return !skipped(c,x);}).length};}).filter(function(x){return x.n;});
      status=counted.length?'Inherits from '+counted.map(function(x){return x.c.title+' ('+x.n+' of '+plural(x.c.owned.length)+')';}).join(' and ')+'.':owning.length?'Inherits nothing: every declared span is skipped.':'Inherits nothing: its nodes and connections declare no spans this step can own.';
    }
    el('p','fnote trace-scope-status',status);
    // Each carrier's spans: checkboxes with a scope (checked counts), a read-only list without.
    carriers.forEach(function(c){
      var group=el('fieldset','trace-scope-carrier');el('legend','',c.title+(c.kind==='edge'?' (connection)':''),group);
      if(!c.spans.length){el('p','fnote',c.title+' declares no trace spans.',group);return;}
      var roles=[];
      c.owned.forEach(function(x){
        var row=el('div','trace-scope-span-row',null,group);
        if(scope){
          var role=typeof x.role==='string' && Array.isArray(skip[c.id]) && skip[c.id].indexOf('role:'+x.role)>=0;
          var box_=checkboxControl(!skipped(c,x),function(on){return commit({op:'skip',carrier:c.id,entry:x.key,counts:on},{any:box_.firstChild});});
          named(box_.firstChild,x.key+' on '+c.title+' counts for this step','Checked: this span counts for this step. Clear to skip it.');
          if(role){box_.firstChild.checked=false;box_.firstChild.disabled=true;}
          row.appendChild(box_);el('span','trace-scope-span',traceScopeSpanText(x),row);slot(group,box_.firstChild);
          if(role)box_.firstChild._scopeNote('Not counted: every '+x.role+' span on '+c.title+' is skipped.');
        }else el('span','trace-scope-span',traceScopeSpanText(x),row);
        if(typeof x.role==='string' && roles.indexOf(x.role)<0)roles.push(x.role);
      });
      c.handoff.forEach(function(x){el('p','fnote trace-scope-handoff',traceScopeSpanText(x)+' times the hand-off; it is not this step\'s span.',group);});
      if(scope && c.kind==='node')roles.forEach(function(r){
        var row=el('div','trace-scope-span-row trace-scope-role-row',null,group),on=!(Array.isArray(skip[c.id]) && skip[c.id].indexOf('role:'+r)>=0);
        var rb=checkboxControl(on,function(v){return commit({op:'skip',carrier:c.id,entry:'role:'+r,counts:v},{any:rb.firstChild});});
        named(rb.firstChild,r+' spans on '+c.title+' count for this step','Clear to skip every '+r+' span on '+c.title+'.');
        row.appendChild(rb);el('span','trace-scope-role','All '+r+' spans',row);slot(group,rb.firstChild);
      });
      if(c.kind==='edge' && !c.owned.length && c.handoff.length)el('p','fnote trace-scope-hint','This connection declares only a receive span; declare a send span on it for this step to have spans of its own.',group);
      if(!scope && c.owned.length){
        // Who else lights it, per path; a path is named only when not every path agrees.
        var by=[];routes.forEach(function(route){others(c,route).forEach(function(s){var hit=by.find(function(x){return x.s===s;});if(!hit)by.push(hit={s:s,routes:[]});hit.routes.push(route.label);});});
        if(by.length){
          var everywhere=by.every(function(x){return x.routes.length===routes.length;});
          el('p','fnote trace-scope-also','Also lit by '+(everywhere?stepList(by.map(function(x){return x.s;})):by.map(function(x){return 'step '+stepTitle(x.s)+(x.routes.length===routes.length?'':' on '+(x.routes.length>1?x.routes.slice(0,-1).join(', ')+' and '+x.routes[x.routes.length-1]:x.routes[0]));}).join(', '))+'.',group);
        }
      }
    });
    var placed={root:[],parent:[],attributes:[],optional:[],maxDurationMs:[],maxQueueDepth:[],general:[]},messages=traceScopeMessages(val);
    messages.forEach(function(m){
      var key=/^traceScope\.root/.test(m)?'root':/parentStepId/.test(m)?'parent':/^traceScope\.attributes/.test(m)?'attributes':/^traceScope\.optional/.test(m)?'optional':
        /^traceScope\.maxDurationMs/.test(m)?'maxDurationMs':/^traceScope\.maxQueueDepth/.test(m)?'maxQueueDepth':/^traceScope\.skip/.test(m)?null:'general';
      if(key)placed[key].push(m);
    });
    box.setAttribute('data-warning-count',String(messages.length));
    if(!scope){
      acts=actionGroup('Trace scope actions','trace-scope-actions');
      var add=actionButton('Add trace scope',function(){return commit({op:'create'},{create:add});});
      add.title='Inherit from every node and connection this step lights, even shared ones, and choose spans, a root, a parent step and budgets.';
      acts.appendChild(add);
      if(typeof val.id!=='string' || !val.id.trim()){
        var go=actionButton('Go to Step ID',function(){if(stepIdInput && stepIdInput.focus)stepIdInput.focus();return true;});
        go.title='A trace scope needs a stable step ID.';acts.appendChild(go);
      }
      box.appendChild(acts);slot(box,add);
      return box;
    }
    // Skips that no longer apply: their reason and Remove.
    Object.keys(skip).forEach(function(id){
      var c=carriers.find(function(x){return x.id===id;}),name=c?c.title:id;
      (Array.isArray(skip[id])?skip[id]:[]).forEach(function(entry){
        if(typeof entry!=='string')return;
        var why=!c?'this step does not light '+id+'.':entry.indexOf('role:')===0?(c.spans.some(function(x){return 'role:'+x.role===entry;})?null:name+' declares no span with role '+entry.slice(5)+'.'):(c.spans.some(function(x){return x.key===entry;})?null:name+' declares no span '+entry+'.');
        if(!why)return;
        var line=el('div','trace-scope-stale-row');el('p','fnote trace-scope-stale','Skip '+entry+' on '+name+': '+why,line);
        line.appendChild(actionButton('Remove skip '+entry+' from '+name,function(){return commit({op:'skip',carrier:id,entry:entry,counts:true},{any:null});},'rowx'));
      });
    });
    // Trace root: a service and an operation, written together.
    var root=scope.root && typeof scope.root==='object'?scope.root:null;
    var rootService=draft(textInput('Trace root service',root?root.serviceName:'','The service of the trace’s first span. In a trace that starts elsewhere this step reads “not this flow”.','web'),'root-service');
    var rootOperation=draft(textInput('Trace root operation',root?root.operation:'','The operation of the trace’s first span.','POST /checkout'),'root-operation');
    var rootControls={serviceName:rootService,operation:rootOperation};
    function setRoot(field){var ok=commit({op:'root',serviceName:rootService.value,operation:rootOperation.value,field:field},rootControls);if(ok!==false){TRACE_MATCH_DRAFTS.delete(draftKey('root-service'));TRACE_MATCH_DRAFTS.delete(draftKey('root-operation'));}return ok;}
    if(root){commitOnChange(rootService,null,function(){return setRoot('serviceName');});commitOnChange(rootOperation,null,function(){return setRoot('operation');});}
    else [rootService,rootOperation].forEach(function(i){listen(i,'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();setRoot(null);}});});
    box.appendChild(frow('Trace root service',rootService));slot(box,rootService);
    box.appendChild(frow('Trace root operation',rootOperation));slot(box,rootOperation);
    var rootActs=actionGroup('Trace root actions','trace-scope-actions');
    if(!root){var setB=actionButton('Set trace root',function(){return setRoot(null);});setB.title='Write the trace root from both fields (Enter in either also sets it).';rootActs.appendChild(setB);}
    else rootActs.appendChild(actionButton('Clear trace root',function(){return commit({op:'root',clear:true},{any:null});}));
    box.appendChild(rootActs);
    placed.root.forEach(function(m){rootService._scopeNote(m);});
    // Parent step.
    var parent=document.createElement('select');parent.className='fctl';named(parent,'Parent step','Spans this step inherits must descend from that step’s spans. Spans whose ancestry is not in the trace are kept and marked.');
    var none=document.createElement('option');none.value='';none.textContent='None';parent.appendChild(none);
    // Only a step on a path with this one can be its parent: elsewhere it always reads missing.
    function sharesPath(i){return routes.some(function(route){return route.indices.indexOf(i)>=0;});}
    steps.forEach(function(s,i){if(i===t.index || !s || typeof s.id!=='string' || !s.id || !sharesPath(i))return;var o=document.createElement('option');o.value=s.id;o.textContent=stepTitle(s)+' ('+s.id+')';parent.appendChild(o);});
    var current=typeof scope.parentStepId==='string'?scope.parentStepId:'';
    if(current && !steps.some(function(s,i){return i!==t.index && s && s.id===current && sharesPath(i);})){var known=steps.some(function(s,i){return i!==t.index && s && s.id===current;}),u=document.createElement('option');u.value=current;u.textContent=current+(known?' (not on this step’s path)':' (unknown)');parent.appendChild(u);}
    parent.value=current;
    listen(parent,'change',function(){if(commit({op:'parent',value:parent.value},{parent:parent,any:parent})===false)parent.value=current;});
    box.appendChild(frow('Parent step',parent));slot(box,parent);placed.parent.forEach(function(m){parent._scopeNote(m);});
    // Attributes every inherited span must have.
    var attrs=scope.attributes && typeof scope.attributes==='object' && !Array.isArray(scope.attributes)?scope.attributes:{};
    var TYPES=TRACE_ATTRIBUTE_KINDS;
    function typeSelect(value,label){var s=document.createElement('select');s.className='fctl';TYPES.forEach(function(x){var o=document.createElement('option');o.value=x[0];o.textContent=x[1];s.appendChild(o);});s.value=value;return named(s,label,'How the value matches: exactly (text, number or true/false), or Starts with, Ends with, Contains or Is one of (values separated by commas). Honeycomb table cells are text.');}
    var attrBox=el('div','trace-scope-attributes');
    Object.keys(attrs).forEach(function(a){
      var line=el('div','rowline','',attrBox),label=el('span','fnote',traceAttributeLabel(a,attrs[a]),line);label.setAttribute('aria-hidden','true');
      var type=traceAttributeKind(attrs[a]),types=typeSelect(type,'scope attribute '+a+' match');line.appendChild(types);
      listen(types,'change',function(){if(commit({op:'attribute',key:a,attrName:a,value:traceAttributeText(attrs[a]),type:types.value},{any:types})===false)types.value=type;});
      line.appendChild(named(actionButton('×',function(){return commit({op:'attribute',key:a,attrName:null},{any:null});},'rowx'),'Remove scope attribute '+a));
      slot(attrBox,types);
    });
    var addLine=el('div','rowline trace-attr-add','',attrBox);
    var addName=draft(textInput('new scope attribute name','','A supported trace attribute, such as deployment.environment.name.','attribute'),'attr-name'),addValue=draft(textInput('new scope attribute value','','The value every inherited span must have; the type to the right says how it matches.','value'),'attr-value');
    if(allowed.length){var listId=prefix+'-scope-attrs',dl=el('datalist','',null,attrBox);dl.id=listId;allowed.forEach(function(n){var o=document.createElement('option');o.value=n;dl.appendChild(o);});addName.setAttribute('list',listId);}
    var addType=typeSelect('string','new scope attribute match');
    addLine.appendChild(addName);addLine.appendChild(addValue);addLine.appendChild(addType);
    function addAttribute(){var ok=commit({op:'attribute',key:null,attrName:addName.value,value:addValue.value,type:addType.value},{attribute:addName,any:addName});if(ok!==false){TRACE_MATCH_DRAFTS.delete(draftKey('attr-name'));TRACE_MATCH_DRAFTS.delete(draftKey('attr-value'));}return ok;}
    [addName,addValue].forEach(function(i){listen(i,'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();addAttribute();}});});
    var addB=actionButton('Add scope attribute',addAttribute,'rowadd');addB.title='Add the attribute typed to the left (Enter also adds it).';addLine.appendChild(addB);
    box.appendChild(frowBlock('Attributes',attrBox));slot(attrBox,addName);placed.attributes.forEach(function(m){addName._scopeNote(m);});
    // Optional, Time budget, Max queue depth.
    var optional=checkboxControl(scope.optional===true,function(on){return commit({op:'optional',value:on},{any:optional.firstChild});});
    named(optional.firstChild,'Optional','A trace without these spans reads neutral instead of missing.');
    box.appendChild(frow('Optional',optional));slot(box,optional.firstChild);placed.optional.forEach(function(m){optional.firstChild._scopeNote(m);});
    [['maxDurationMs','Time budget (ms)','The step is slow above this many milliseconds (its spans’ time, or the hand-off on a connection).'],['maxQueueDepth','Max queue depth','The step is backed up above this queue depth.']].forEach(function(f){
      var input=textInput(f[1],scope[f[0]],f[2],'');input.className='fctl fnum';
      commitOnChange(input,null,function(v){return commit({op:'number',field:f[0],value:v},{maxDurationMs:input,maxQueueDepth:input,any:input});});
      box.appendChild(frow(f[1],input));slot(box,input);placed[f[0]].forEach(function(m){input._scopeNote(m);});
    });
    if(placed.general.length){var gen=el('ul','metrics-warnings trace-scope-warnings');gen.setAttribute('aria-label','Trace scope warnings');placed.general.forEach(function(m){var li=document.createElement('li');li.textContent=m;gen.appendChild(li);});}
    acts=actionGroup('Trace scope actions','trace-scope-actions');
    var removeB=actionButton('Remove trace scope',function(){return commit({op:'remove'},{any:null});});removeB.title='Back to the default: inherit only from nodes and connections no other step lights.';
    acts.appendChild(removeB);box.appendChild(acts);
    return box;
  }
function traceMatchEditor(val,ctx,t){
    var box=document.createElement('fieldset');box.className='trace-match-editor';
    var legend=document.createElement('legend');legend.textContent='Trace match';box.appendChild(legend);
    var list=traceMatchFormAlternatives(val.traceMatch);
    function note(parent,text,cls){var p=document.createElement('p');p.className='fnote'+(cls?' '+cls:'');p.textContent=text;parent.appendChild(p);return p;}
    if(!list){
      note(box,'This trace match is not a selector object or a list of them, so it is edited as JSON.');
      box.appendChild(frow('Trace match JSON',jsonFieldControl('traceMatch',val.traceMatch,'jsonObjArr',refreshFormSoon)));
      return box;
    }
    note(box,'A loaded trace maps a span to this step when its service name and operation match exactly. Add an alternative when another span can stand for this step; the first that matches wins.');
    var messages=traceMatchMessages(val),many=list.length>1,placed=traceMatchPlaced(messages,many),serial=0;
    box.setAttribute('data-warning-count',String(messages.length));
    function commit(edit){
      var parsed=parseEditor();if(parsed.error){formError(parsed.error);return false;}
      var plan=planStepTraceMatch(parsed.text,parsed.raw,t.section,t.index,edit);
      if(plan.noop){refreshFormSoon();return true;}
      if(plan.error){formError(plan.error);return false;}
      /* A document that imports nodes refuses a source whose resolved spec is invalid; applyPlan routes
         that refusal into this form (inFormEditError), so the form and the typed text stay and say why. */
      formError('');
      var ok=applyPlan(plan,{after:refreshFormSoon},parsed);
      // Add-row drafts are kept per alternative position; removing one shifts the positions.
      if(ok && edit.op==='remove-alternative')dropDrafts('attr:');
      return ok;
    }
    function warn(parent,control,texts){
      if(!texts || !texts.length)return;
      var p=document.createElement('p');p.className='fnote trace-match-warning';p.id=prefix+'-trace-warning-'+(serial++);
      p.setAttribute('role','note');p.textContent=texts.join(' ');parent.appendChild(p);
      if(control){if(/^(INPUT|SELECT|TEXTAREA)$/i.test(control.tagName))control.setAttribute('aria-invalid','true');control.setAttribute('aria-describedby',p.id);}
    }
    function general(){
      if(!placed.general.length)return;
      var gen=document.createElement('ul');gen.className='metrics-warnings trace-match-warnings';gen.setAttribute('aria-label','Trace match warnings');
      placed.general.forEach(function(text){var li=document.createElement('li');li.textContent=text;gen.appendChild(li);});box.appendChild(gen);
    }
    function named(control,name,title){control.setAttribute('aria-label',name);if(title)control.title=title;return control;}
    /* Uncommitted add-row text survives a re-render of the same selection. */
    function draft(input,key){
      if(TRACE_MATCH_DRAFTS.has(key))input.value=TRACE_MATCH_DRAFTS.get(key);
      listen(input,'input',function(){if(input.value)TRACE_MATCH_DRAFTS.set(key,input.value);else TRACE_MATCH_DRAFTS.delete(key);});
      listen(input,'change',function(){if(input.value)TRACE_MATCH_DRAFTS.set(key,input.value);else TRACE_MATCH_DRAFTS.delete(key);});
      input._flowviewHasDraft=function(){return input.value!=='';};
      return input;
    }
    function dropDrafts(prefixKey){Array.from(TRACE_MATCH_DRAFTS.keys()).forEach(function(k){if(k.indexOf(prefixKey)===0)TRACE_MATCH_DRAFTS.delete(k);});}
    var nodeIds=Object.keys((ctx.diagram && ctx.diagram.nodes) || {}).filter(function(id){return !isTextBoxNode(ctx.diagram.nodes[id]);});
    var attributeNames=typeof FlowCanon!=='undefined' && FlowCanon.traceAttributeNames?FlowCanon.traceAttributeNames(ctx.resolvedPage):[];
    var attrListId=prefix+'-trace-attributes';
    if(attributeNames.length){
      var dl=document.createElement('datalist');dl.id=attrListId;
      attributeNames.forEach(function(n){var o=document.createElement('option');o.value=n;dl.appendChild(o);});box.appendChild(dl);
    }
    if(!list.length){
      /* A selector needs both strings, so a new trace match starts from both in one edit. */
      note(box,'No trace match: a loaded trace leaves this step unmapped.');
      var drafts={};
      [['Service name','serviceName','checkout-api','The span service.name, exactly as the trace shows it.'],['Operation','operation','POST /orders','The span name, exactly as the trace shows it.']].forEach(function(f){
        var input=named(document.createElement('input'),'new trace match '+f[0].toLowerCase(),f[3]);input.type='text';input.className='fctl';input.placeholder=f[2];
        drafts[f[1]]=draft(input,'create:'+f[1]);box.appendChild(frow(f[0],input));
      });
      function create(){var ok=commit({op:'create',serviceName:drafts.serviceName.value,operation:drafts.operation.value});if(ok!==false)dropDrafts('create:');return ok;}
      Object.keys(drafts).forEach(function(k){listen(drafts[k],'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();create();}});});
      var scoped=val.traceScope && typeof val.traceScope==='object' && !Array.isArray(val.traceScope);
      var createActs=actionGroup('Trace match actions','trace-match-actions'),createButton=actionButton(scoped?'Add trace match (replaces this step\'s trace scope)':'Add trace match',create);
      createButton.title='Write this step’s trace match from the service name and operation (Enter in either field also adds it).';
      createActs.appendChild(createButton);box.appendChild(createActs);general();
      return box;
    }
    list.forEach(function(m,i){
      var group=box,lead=many?'Alternative '+(i+1)+' ':'',fieldWarnings=placed[i] || {};
      if(many){
        group=document.createElement('fieldset');group.className='trace-match-alternative';
        var gl=document.createElement('legend');gl.textContent='Alternative '+(i+1)+(i===0?' (tried first)':'');group.appendChild(gl);box.appendChild(group);
      }
      function textRow(label,field,placeholder,title){
        var input=named(textControl(m[field],function(v){return commit({op:'set',alternative:i,field:field,value:v});},{placeholder:placeholder}),lead+label.toLowerCase(),title);
        group.appendChild(frow(label,input));warn(group,input,fieldWarnings[field]);
      }
      textRow('Service name','serviceName','checkout-api','The span service.name, exactly as the trace shows it.');
      textRow('Operation','operation','POST /orders','The span name, exactly as the trace shows it.');
      var nodeOptions=nodeIds.slice();
      var nodeSelect=named(selectControl(nodeOptions,m.nodeId==null?'':m.nodeId,function(v){return commit({op:'set',alternative:i,field:'nodeId',value:v});},true),lead+'node','The node that shows this span’s conditions and timing. Imported nodes are listed by their namespaced id.');
      Array.prototype.forEach.call(nodeSelect.options,function(option){
        var node=option.value && ctx.diagram && ctx.diagram.nodes[option.value];
        if(option.value==='')option.textContent='(none)';
        else if(node)option.textContent=(node.title?node.title+' · ':'')+option.value;
      });
      group.appendChild(frow('Node',nodeSelect));warn(group,nodeSelect,fieldWarnings.nodeId);
      textRow('Namespace','namespace','orders','Matches the span service.namespace attribute. Empty matches any namespace.');
      /* Each control is disabled only while the other is set and it is not, so a
         source holding both (a validator error) stays fixable from either one. */
      var hasRepeat=m.repeat!=null,hasOccurrence=m.occurrence!=null;
      var occurrence=named(textControl(m.occurrence,function(v){return commit({op:'set',alternative:i,field:'occurrence',value:v});},{placeholder:'any',commitUnchanged:true}),lead+'occurrence',
        hasRepeat && !hasOccurrence?'Turn off Retry attempts to pick one call by order.':'Pick the Nth serial call of this service and operation (1 is the first). Empty matches a single span.');
      occurrence.className+=' fnum';occurrence.disabled=hasRepeat && !hasOccurrence;
      group.appendChild(frow('Occurrence',occurrence));warn(group,occurrence,fieldWarnings.occurrence);
      var repeat=checkboxControl(m.repeat==='attempts',function(on){return commit({op:'set',alternative:i,field:'repeat',value:on});}),repeatBox=repeat.firstChild;
      named(repeatBox,lead+'retry attempts',hasOccurrence && !hasRepeat?'Clear Occurrence to count retry attempts.':'Treat recorded retry attempts (retry.attempt 0, 1, …) under one parent as this one step.');
      repeatBox.disabled=hasOccurrence && !hasRepeat;
      var repeatCaption=document.createElement('span');repeatCaption.className='fnote';repeatCaption.textContent=' Retries are one step';repeat.appendChild(repeatCaption);
      group.appendChild(frow('Retry attempts',repeat));warn(group,repeatBox,fieldWarnings.repeat);
      /* Attributes: one row per key (name, value, type, remove) and an add row. */
      var attrs=traceMatchFormObject(m.attributes)?m.attributes:{},attrBox=document.createElement('div');attrBox.className='rowsedit trace-match-attributes';
      attrBox.setAttribute('role','group');attrBox.setAttribute('aria-label',lead+'attributes');
      var TYPES=TRACE_ATTRIBUTE_KINDS;
      function typeSelect(current,label){
        var sel=document.createElement('select');sel.className='fctl trace-match-attr-type';
        TYPES.forEach(function(pair){var o=document.createElement('option');o.value=pair[0];o.textContent=pair[1];sel.appendChild(o);});
        sel.value=current;return named(sel,label,'How the value matches: exactly (text, number or true/false), or Starts with, Ends with, Contains or Is one of (values separated by commas). Honeycomb table cells are text.');
      }
      function booleanSelect(current,label){
        var sel=document.createElement('select');sel.className='fctl';
        ['true','false'].forEach(function(v){var o=document.createElement('option');o.value=v;o.textContent=v;sel.appendChild(o);});
        sel.value=current?'true':'false';return named(sel,label);
      }
      Object.keys(attrs).forEach(function(key,n){
        var line=document.createElement('div');line.className='rowline trace-match-attr';
        var type=traceAttributeKind(attrs[key]),rowLead=lead+'attribute '+(n+1)+' ';
        var name=named(textControl(key,function(v){
          if(v==null){formError('An attribute needs a name. To delete '+key+', use its × button.');return false;}
          return commit({op:'attribute',alternative:i,key:key,name:v,value:traceAttributeText(attrs[key]),type:type});
        },{placeholder:'attribute name',list:attrListId}),rowLead+'name');
        var value;
        if(type==='boolean'){
          value=booleanSelect(attrs[key],rowLead+'value');
          listen(value,'change',function(){if(commit({op:'attribute',alternative:i,key:key,name:key,value:value.value,type:type})===false)value.value=String(attrs[key]);});
        }else value=named(textControl(traceAttributeText(attrs[key]),function(v){return commit({op:'attribute',alternative:i,key:key,name:key,value:v==null?'':v,type:type});},{placeholder:type==='in'?'a, b':'value'}),rowLead+'value');
        var types=typeSelect(type,rowLead+'match');
        listen(types,'change',function(){
          var text=traceAttributeText(attrs[key]);
          if(types.value==='boolean' && text!=='true' && text!=='false'){formError('Value \''+text+'\' is not true or false; change the value first.');types.value=type;return;}
          if(commit({op:'attribute',alternative:i,key:key,name:key,value:text,type:types.value})===false)types.value=type;
        });
        var remove=actionButton('×',function(){return commit({op:'attribute',alternative:i,key:key,name:null});},'rowx');
        named(remove,'Remove '+lead.toLowerCase()+'attribute '+key,'Remove attribute '+key);
        line.appendChild(name);line.appendChild(value);line.appendChild(types);line.appendChild(remove);attrBox.appendChild(line);
      });
      var addLine=document.createElement('div');addLine.className='rowline trace-match-attr-add trace-attr-add';
      var draftKey='attr:'+i+':';
      var newName=named(document.createElement('input'),lead+'new attribute name','A supported span attribute, such as deployment.environment.name.');
      newName.type='text';newName.className='fctl';newName.placeholder='new attribute';if(attributeNames.length)newName.setAttribute('list',attrListId);draft(newName,draftKey+'name');
      var newValue=named(document.createElement('input'),lead+'new attribute value');newValue.type='text';newValue.className='fctl';newValue.placeholder='value';draft(newValue,draftKey+'value');
      var newBool=booleanSelect(true,lead+'new attribute true/false value');newBool.classList.add('trace-attr-full');
      var newType=typeSelect(TRACE_MATCH_DRAFTS.get(draftKey+'type') || 'string',lead+'new attribute match');
      // A true/false value is chosen from a list; the text box shows for text and numbers.
      function showValue(){var bool=newType.value==='boolean';newValue.hidden=bool;newBool.hidden=!bool;}
      listen(newType,'change',function(){TRACE_MATCH_DRAFTS.set(draftKey+'type',newType.value);showValue();});showValue();
      function addAttribute(){
        var ok=commit({op:'attribute',alternative:i,key:null,name:newName.value,value:newType.value==='boolean'?newBool.value:newValue.value,type:newType.value});
        if(ok!==false){newName.value='';newValue.value='';dropDrafts(draftKey);}
      }
      [newName,newValue].forEach(function(input){listen(input,'keydown',function(ev){if(ev.key==='Enter'){ev.preventDefault();addAttribute();}});});
      var add=actionButton('Add attribute',addAttribute,'rowadd');named(add,'Add '+lead.toLowerCase()+'attribute','Add the attribute typed to the left (Enter also adds it).');
      addLine.appendChild(newName);addLine.appendChild(newValue);addLine.appendChild(newBool);addLine.appendChild(newType);addLine.appendChild(add);attrBox.appendChild(addLine);
      group.appendChild(frowBlock('Attributes',attrBox));warn(group,attrBox,fieldWarnings.attributes);
      /* Advanced JSON: the alternative's other keys, replaced as one object. */
      var advanced=document.createElement('details');advanced.className='rawjson trace-match-advanced';
      var sum=document.createElement('summary');sum.textContent='Advanced (JSON)';advanced.appendChild(sum);
      var extra=traceMatchFormAdvanced(m);
      note(advanced,'Limits and selector options: maxDurationMs, maxQueueDepth, parentStepId, optional, role, panelId. The fields above are not edited here; step conditions are in Runtime conditions JSON.');
      var area=named(textControl(Object.keys(extra).length?JSON.stringify(extra,null,2):'',function(v){
        var parsedExtra=null;
        if(v!=null){try{parsedExtra=JSON.parse(v);}catch(ex){formError('Advanced JSON: not valid JSON ('+ex.message+')');return false;}}
        return commit({op:'advanced',alternative:i,value:parsedExtra});
      },{textarea:true,placeholder:'{"maxDurationMs": 500}'}),lead+'advanced JSON');
      advanced.appendChild(area);warn(advanced,area,fieldWarnings.advanced);
      // Open once for each new message; after that the author's open or closed choice holds.
      var revealKey=fieldWarnings.advanced?JSON.stringify([i,fieldWarnings.advanced]):null;
      if(revealKey && !TRACE_MATCH_REVEALED.has(revealKey)){TRACE_MATCH_REVEALED.add(revealKey);advanced.setAttribute('data-inspector-reveal','');}
      group.appendChild(advanced);
      if(many){
        var removeAlt=actionButton('Remove alternative '+(i+1),function(){return commit({op:'remove-alternative',alternative:i});});
        removeAlt.title=list.length===2?'The other alternative becomes the single trace match.':'Remove this alternative.';
        var acts=actionGroup('Alternative '+(i+1)+' actions','trace-match-actions');acts.appendChild(removeAlt);group.appendChild(acts);
      }
    });
    general();
    var actions=actionGroup('Trace match actions','trace-match-actions');
    var addAlt=actionButton('Add alternative',function(){return commit({op:'add-alternative'});});
    addAlt.title='Adds a copy of the last alternative to edit.';actions.appendChild(addAlt);
    var clear=actionButton('Remove trace match',function(){return commit({op:'clear'});});clear.title='Remove every selector; the step is then unmapped.';actions.appendChild(clear);
    box.appendChild(actions);
    return box;
  }
function stepForm(val, ctx){
    var t = session.target, panelRows=[];
    function toggled(planFn){
      return function(key){
        commitCascade(function(raw){ return planFn(session.text(), session.resolve?session.resolve(raw):raw, t.section, t.index, key); },
          {after: function(){ renderInspector(); }});
      };
    }
    var stepIdInput;
    var rows = [
      frow('Step ID',stepIdInput=textControl(val.id,function(v){
        if(v==null){formError('Use a stable step ID to support paths and detail mappings.');return false;}
        return commitCascade(function(raw){return planRenameStep(session.text(),raw,t.section,t.index,v);});
      },{placeholder:'optional stable-step-id'})),
      frowBlock('text', proseControl(val.text, function(v){ return commitSimple('text', v == null ? null : JSON.stringify(v)); }, {key:'text',label:'text'}))
    ].concat(stepTimeRows(val,ctx,t));
    rows.push(frow('Review verdict',selectControl(Object.keys(STEP_VERDICTS),val.verdict || '',function(v){return commitSimple('verdict',v?JSON.stringify(v):null);},true)));
    rows.push(frow('Decision reference',textControl(val.ref,function(v){return commitSimple('ref',v==null?null:JSON.stringify(v));},{placeholder:'decision 4'})));
    var colorBox=document.createElement('div');colorBox.className='step-color-control';
    function commitColor(value){
      if(value!=null && !stepCircleColor({color:value})){formError('Use a color like #38bdf8 or #abc.');return false;}
      return commitSimple('color',value==null?null:JSON.stringify(value));
    }
    var colorPicker=document.createElement('input');colorPicker.type='color';colorPicker.className='fctl';
    colorPicker.value=stepCircleColor(val) || '#6875ca';colorPicker.setAttribute('aria-label','Choose step circle color');
    formLife.listen(colorPicker,'change',function(){commitColor(colorPicker.value);});
    var colorText=textControl(val.color,commitColor,{placeholder:'Default'});colorText.setAttribute('aria-label','Step circle color');
    colorBox.appendChild(colorPicker);colorBox.appendChild(colorText);
    var resetColor=actionButton('Use default',function(){return commitColor(null);});
    resetColor.setAttribute('aria-label','Use default circle color');colorBox.appendChild(resetColor);
    var colorRow=document.createElement('div');colorRow.className='frow';
    var colorLabel=document.createElement('span');colorLabel.className='flab';colorLabel.textContent='Circle color';
    colorRow.appendChild(colorLabel);colorRow.appendChild(colorBox);rows.push(colorRow);
    var colorHelp=document.createElement('p');colorHelp.className='step-color-help';
    colorHelp.textContent='This step only. Repeat the color on adjacent steps to mark a phase; no alternate path is needed.';rows.push(colorHelp);
    var coinPlaced=!!(val.coinOffsets && typeof val.coinOffsets==='object' && !Array.isArray(val.coinOffsets) && Object.keys(val.coinOffsets).length);
    var coinBox=document.createElement('div');coinBox.className='step-coin-position';
    var coinState=document.createElement('span');coinState.className='fnote';
    coinState.textContent=coinPlaced?'Placed manually.':'Automatic. Drag the circle on the board to place it.';coinBox.appendChild(coinState);
    var resetCoin=actionButton('Reset to automatic',function(){
      return commitCascade(function(raw){return planStepCoinOffset(session.text(),raw,t.section,t.index,null,null);},{after:function(){renderInspector();}});
    });
    resetCoin.disabled=!coinPlaced;resetCoin.setAttribute('aria-label','Reset step circle to automatic position');coinBox.appendChild(resetCoin);
    rows.push(frow('Circle position',coinBox));
    var evidence=document.createElement('details');
    var evidenceTitle=document.createElement('summary'),matchCount=(traceMatchFormAlternatives(val.traceMatch) || [val.traceMatch]).length;
    evidence.appendChild(evidenceTitle);
    evidence.appendChild(frow('Code references JSON',jsonFieldControl('codeRefs',val.codeRefs,'jsonArr')));
    var matchEditor=traceMappingEditor(val,ctx,t,stepIdInput),matchWarnings=Number(matchEditor.getAttribute('data-warning-count')) || 0;
    var scopeSet=val.traceMatch==null && val.traceScope!==undefined;
    // The summary says whether a trace match is set and flags its warnings; the disclosure identity ignores text after ' · '.
    evidenceTitle.textContent='Code and trace evidence'+(scopeSet?' · trace scope set':matchCount>1?' · trace match, '+matchCount+' alternatives':matchCount?' · trace match set':'')+
      (matchWarnings?' · '+matchWarnings+(matchWarnings===1?' warning':' warnings'):'');
    evidence.appendChild(matchEditor);
    evidence.appendChild(frow('Runtime conditions JSON',jsonFieldControl('conditions',val.conditions,'jsonArr')));
    rows.push(evidence);
    ((ctx.diagram && ctx.diagram.panels) || []).forEach(function(p){
      var editor=p && panelEditor(p.type);
      if(editor && editor.stepControl){
        var fold=document.createElement('details'),key=JSON.stringify([session.snapshot().project,t.section,p.type,p.id]);
        fold.className='patchedit panel-step-group';fold.open=CUSTOM_PANEL_FOLDS.get(key)===true;fold.setAttribute('data-panel-id',p.id);
        var summary=document.createElement('summary');summary.textContent=(p.title || p.id)+' · '+p.type;fold.appendChild(summary);
        fold.appendChild(editor.stepControl(ctx.diagram,p,t));
        formLife.listen(fold,'toggle',function(ev){if(ev.target===fold && guide.contains(fold))CUSTOM_PANEL_FOLDS.set(key,fold.open);});
        panelRows.push(fold);
      }
    });
    rows.push(frowBlock('Story lane',vocabularyControl('lanes',ctx.page,val.lane,t)));
    rows.push(frow('link', textControl(val.link, function(v){ return commitSimple('link', v == null ? null : JSON.stringify(v)); }, {placeholder: 'permalink URL'})));
    rows.push(frow('delta (change marker)', checkboxControl(val.delta === true, function(on){ return commitSimple('delta', on ? 'true' : null); })));
    rows.push(deltaControls(val));

    /* ---- the step's contract: hops, lit nodes, panel patches ---- */
    rows.push(chipRow('hops',
      builderStepHops(val).map(function(k){ return {key: k, label: k}; }),
      'none — edgeless step', toggled(planStepToggleHop)));
    var failures = stepFailures(val);
    function outcomeSelect(key){
      var input = document.createElement('select'); input.className = 'fctl';
      [['delivered','Delivered'],['dropped','Dropped in transit'],['blocked','Not sent']].forEach(function(pair){
        var option = document.createElement('option'); option.value = pair[0]; option.textContent = pair[1]; input.appendChild(option);
      });
      input.value = failures[key] || 'delivered';
      formLife.listen(input,'change',function(){
        commitCascade(function(raw){return planStepCommunication(session.text(),session.resolve?session.resolve(raw):raw,t.section,t.index,key,input.value);},
          {after:function(){renderInspector();}});
      });
      return input;
    }
    builderStepHops(val).forEach(function(key){
      rows.push(frow('Delivery · ' + key,outcomeSelect(key)));
      var edge=(ctx.diagram.edges || []).find(function(e){return builderEdgeKey(e)===key;});
      var value=val.contracts && Object.prototype.hasOwnProperty.call(val.contracts,key)?val.contracts[key]:undefined;
      rows.push(frowBlock('Contract JSON · '+key,edgeJsonContractControl(value,key,edge && edge.contract)));
    });
    var addFailure = document.createElement('select'); addFailure.className = 'fctl';
    var placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose an edge…'; addFailure.appendChild(placeholder);
    (ctx.diagram.edges || []).forEach(function(edge){
      var key = builderEdgeKey(edge); if (builderStepHops(val).indexOf(key) >= 0) return;
      var option = document.createElement('option'); option.value = key; option.textContent = key; addFailure.appendChild(option);
    });
    addFailure.disabled = addFailure.children.length < 2;
    formLife.listen(addFailure,'change',function(){
      if (!addFailure.value) return;
      commitCascade(function(raw){return planStepCommunication(session.text(),session.resolve?session.resolve(raw):raw,t.section,t.index,addFailure.value,'dropped');},
        {after:function(){renderInspector();}});
    });
    rows.push(frow('Add failed communication',addFailure));
    rows.push(chipRow('nodes',
      (Array.isArray(val.nodes) ? val.nodes : []).map(function(n){ return {key: n, label: n}; }),
      'none', toggled(planStepToggleNode)));
    var ticketFilter = stepTicketFilterControl(val, ctx, t);
    if (ticketFilter) rows.push(ticketFilter);

    /* ---- per-node tone patches: this step's node-color claims ---- */
    var toneMap = (val.tone && typeof val.tone === 'object' && !Array.isArray(val.tone)) ? val.tone : {};
    function toneSelect(id){
      var input = document.createElement('select'); input.className = 'fctl';
      [['', '(no patch)'],
       ['alert', 'alert — failed / danger (red)'],
       ['warn', 'warn — at risk / degraded (amber)'],
       ['ok', 'ok — healthy / recovered (green)'],
       ['dim', 'dim — inactive / de-emphasized'],
       ['base', 'base — clear an inherited tone']].forEach(function(pair){
        var option = document.createElement('option');
        option.value = pair[0]; option.textContent = pair[1];
        input.appendChild(option);
      });
      var cur = toneMap[id];
      if (cur === null) input.value = 'base'; /* JSON null clears like base */
      else if (typeof cur === 'string' && STEP_TONE_TOKENS.indexOf(cur) >= 0) input.value = cur;
      else if (typeof cur === 'string'){
        var extra = document.createElement('option');
        extra.value = cur; extra.textContent = cur + ' (unknown)';
        input.appendChild(extra); input.value = cur;
      } else input.value = '';
      formLife.listen(input,'change', function(){
        commitCascade(function(raw){
          return planStepTone(session.text(), session.resolve?session.resolve(raw):raw, t.section, t.index, id, input.value === '' ? null : input.value);
        }, {after: function(){ renderInspector(); }});
      });
      return input;
    }
    Object.keys(toneMap).forEach(function(id){ rows.push(frow('tone · ' + id, toneSelect(id))); });
    var addTone = document.createElement('select'); addTone.className = 'fctl';
    var tonePh = document.createElement('option'); tonePh.value = ''; tonePh.textContent = 'Choose a node…';
    addTone.appendChild(tonePh);
    Object.keys((ctx.diagram && ctx.diagram.nodes) || {}).forEach(function(id){
      if (Object.prototype.hasOwnProperty.call(toneMap, id)) return;
      var option = document.createElement('option'); option.value = id; option.textContent = id;
      addTone.appendChild(option);
    });
    addTone.disabled = addTone.children.length < 2;
    formLife.listen(addTone,'change', function(){
      if (!addTone.value) return;
      commitCascade(function(raw){
        return planStepTone(session.text(), session.resolve?session.resolve(raw):raw, t.section, t.index, addTone.value, 'alert');
      }, {after: function(){ renderInspector(); }});
    });
    rows.push(frow('Add node tone', addTone));
    var pids = Object.keys(val.panels || {});
    panelRows.push(chipRow('panels',
      pids.map(function(pid){ return {key: pid, label: pid}; }),
      'none', toggled(planStepTogglePanel)));
    var declarations = (ctx.diagram && ctx.diagram.panels) || [];
    if(declarations.length){
      var visibilityKey=JSON.stringify([session.snapshot().project,t.section,'panel-visibility']);
      var visibilityGroup=createPanelVisibilityControl({
        document:document,controls:{row:frow,select:selectControl},diagram:ctx.diagram,step:val,index:t.index,
        path:stepperFor(t.section) && stepperFor(t.section).path(),
        commit:function(pid,value){return commitCascade(function(raw){
          return planStepPanelVisibility(session.text(),raw,t,pid,value,JSON.stringify(val));
        },{after:refreshFormSoon});}
      });
      visibilityGroup.open=CUSTOM_PANEL_FOLDS.get(visibilityKey)===true;
      formLife.listen(visibilityGroup,'toggle',function(ev){
        if(ev.target===visibilityGroup && guide.contains(visibilityGroup))CUSTOM_PANEL_FOLDS.set(visibilityKey,visibilityGroup.open);
      });
      panelRows.unshift(visibilityGroup);
    }
    pids.forEach(function(pid){
      var decl = Array.isArray(declarations) ? declarations.filter(function(p){ return p && p.id === pid; })[0] : null;
      if (decl && panelEditor(decl.type).stepControl) return;
      panelRows.push(panelPatchControl(pid, val.panels[pid], decl, t));
    });
    if (declarations.length) rows.push(effectiveStateControl(t));
    var columns=document.createElement('div');columns.className='step-form-columns';
    var story=document.createElement('div');story.className='step-form-story';
    rows.forEach(function(row){story.appendChild(row);});columns.appendChild(story);
    var panels=document.createElement('div');panels.className='step-form-panels';
    var heading=document.createElement('h3');heading.textContent='Panel changes';panels.appendChild(heading);
    panelRows.forEach(function(row){panels.appendChild(row);});columns.appendChild(panels);
    return [columns];
  }

function effectiveStateControl(target){
    var outer=document.createElement('details'); outer.className='effective-state'; outer.open=OPEN_EFFECTIVE_STATE;
    var summary=document.createElement('summary'); summary.textContent='Effective state · all panels'; outer.appendChild(summary);
    var note=document.createElement('p'); note.className='effective-note'; outer.appendChild(note);
    var refresh=document.createElement('button'); refresh.type='button'; refresh.className='bbtn'; refresh.textContent='Refresh effective state'; outer.appendChild(refresh);
    var body=document.createElement('div'); body.className='effective-body'; outer.appendChild(body);
    var indexedText=null, populated=false;
    function stale(){
      indexedText=null; populated=false; body.textContent='';
      note.textContent='Source changed. Refresh to inspect the current JSON at this step; Render updates the board.';
    }
    invalidateEffectiveState=stale;
    function sourceButton(source,base){
      var button=document.createElement('button'); button.type='button'; button.className='bbtn effective-source';
      button.textContent=source.label; button.title=builderPathString(base.concat(source.path));
      formLife.listen(button,'click',function(){
        if (session.text()!==indexedText){ stale(); return; }
        var loc=jsonLocate(session.text(),base.concat(source.path));
        if (loc) selectRange(loc,true);
      });
      return button;
    }
    function populate(){
      var parsed=parseEditor(), refs=parsed.error?[]:specSectionPaths(parsed.raw), rec=refs[target.section];
      body.textContent=''; indexedText=session.text(); populated=true;
      if (parsed.error || !rec){ note.textContent='Fix the JSON source before inspecting effective state.'; return; }
      var d=specValueAt(parsed.raw,rec.diagram), model=builderEffectivePanelStates(d,target.index,stepperFor(target.section) && stepperFor(target.section).path());
      if (model.error){ note.textContent=model.error; return; }
      var st=d.steps[target.index], sp=stepperFor(target.section), route=diagramPathList(d).find(function(p){return sp && p.id===sp.path();}) || diagramPathList(d)[0];
      note.textContent='Step '+(route.indices.indexOf(target.index)+1)+(st && st.id?' · '+st.id:'')+': folded state sent to each widget, including panels without a patch here. Widget-specific defaults may still apply. Values are read-only; source buttons select the authored JSON. Computed fields list input history, including superseded or ignored inputs.';
      model.panels.forEach(function(p){
        var box=document.createElement('details'); box.className='effective-panel'; box.open=OPEN_EFFECTIVE_PANELS.has(p.id);
        formLife.listen(box,'toggle',function(ev){
          if (ev.target!==box || !guide.contains(box)) return;
          if (box.open) OPEN_EFFECTIVE_PANELS.add(p.id); else OPEN_EFFECTIVE_PANELS.delete(p.id);
        });
        var decl=(Array.isArray(d.panels)?d.panels:[]).find(function(item){return item && item.id===p.id;}) || {id:p.id,type:p.type};
        var editor=panelEditor(p.type);
        var label=document.createElement('summary');
        label.appendChild(document.createTextNode((typeof decl.title==='string' && decl.title.trim()?decl.title.trim():p.id)+' · '+p.fields.length+(p.fields.length===1?' field ':' fields ')));
        var panelKey=document.createElement('code'); panelKey.className='effective-key'; panelKey.textContent=p.id+' · '+p.type; label.appendChild(panelKey);
        box.appendChild(label);
        p.fields.forEach(function(field){
          var row=document.createElement('div'); row.className='effective-field'; row.setAttribute('data-effective-field',field.key);
          var heading=document.createElement('div'); heading.className='effective-heading';
          var custom=editor.patchLabel && editor.patchLabel(field.key);
          var plain=document.createElement('span'); plain.className='effective-label'; plain.textContent=custom && custom!==field.key?custom:panelFieldLabel(decl,field.key,'step'); heading.appendChild(plain);
          var name=document.createElement('code'); name.textContent=field.key; heading.appendChild(name);
          var origin=document.createElement('span'); origin.className='effective-origin'; origin.setAttribute('data-origin',field.origin.kind); origin.textContent=field.origin.label; heading.appendChild(origin); row.appendChild(heading);
          var value=document.createElement('pre'); value.textContent=JSON.stringify(field.value,null,2); row.appendChild(value);
          var history=field.origin.inputs;
          if (history.length>12){ var count=document.createElement('small'); count.textContent='Showing the latest 12 of '+history.length+' input locations.'; row.appendChild(count); }
          history.slice(-12).forEach(function(source){ row.appendChild(sourceButton(source,rec.diagram)); });
          box.appendChild(row);
        });
        var raw=document.createElement('details'); raw.className='effective-json';
        var rawLabel=document.createElement('summary'); rawLabel.textContent='Folded JSON'; raw.appendChild(rawLabel);
        var area=document.createElement('textarea'); area.className='fctl'; area.readOnly=true; area.rows=6; area.value=JSON.stringify(p.state,null,2); area.setAttribute('aria-label','Effective JSON for '+p.id); raw.appendChild(area);
        var select=document.createElement('button'); select.type='button'; select.className='bbtn'; select.textContent='Select JSON';
        formLife.listen(select,'click',function(){ if (session.text()!==indexedText){ stale(); return; } area.focus(); area.select(); }); raw.appendChild(select);
        box.appendChild(raw); body.appendChild(box);
      });
    }
    formLife.listen(refresh,'click',populate);
    formLife.listen(outer,'toggle',function(ev){
      if (ev.target!==outer || !guide.contains(outer)) return;
      OPEN_EFFECTIVE_STATE=outer.open;
      if (outer.open && (!populated || indexedText!==session.text())) populate();
    });
    if (outer.open) populate();
    return outer;
  }

function panelPatchControl(pid, patch, decl, target, options){
    options=options || {};
    var initial=!!options.initial;
    var editor=panelEditor(decl && decl.type);
    var det = document.createElement('details');
    det.className = initial ? 'initialedit patchedit' : 'patchedit';
    det.setAttribute('data-panel-state',initial?'initial':'step');
    det.setAttribute('data-panel-id',pid);
    det.open = initial ? OPEN_INITIAL_EDITORS.get(pid)===true : OPEN_PATCH_EDITORS.has(pid);
    formLife.listen(det,'toggle', function(ev){
      if (ev.target !== det || !guide.contains(det)) return;
      if(initial){OPEN_INITIAL_EDITORS.set(pid,det.open);return;}
      if (det.open) OPEN_PATCH_EDITORS.add(pid);
      else OPEN_PATCH_EDITORS.delete(pid);
    });
    var summary = document.createElement('summary');
    summary.textContent = initial ? 'Starting state' : pid + ' · ' + patchSummaryLine(patch, decl, function(key){
      var custom=editor.patchLabel && editor.patchLabel(key);
      return custom && custom!==key?custom:null;
    });
    det.appendChild(summary);
    var body = document.createElement('div');
    body.className = 'rowsedit';
    det.appendChild(body);

    function commitPatch(key, value, whole, shape, storage){
      if (modes.adding()){
        formError('finish ADD TO STEP first (DONE or Esc) — this control is paused while the mode is armed');
        return false;
      }
      var ok = commitCascade(function(raw){
        var next=value,path,panel,got,current;
        if(initial){
          path=builderTargetPath(raw,target);panel=path && specValueAt(raw,path);
          if(!panel || panel.id!==pid || panel.type!==decl.type)return {error:'Select the panel again.'};
          current=panel.initial;
        }else{
          got=builderStepAt(raw,target.section,target.index);
          if(!got || !got.st.panels || !Object.prototype.hasOwnProperty.call(got.st.panels,pid))
            return {error:'panel "'+pid+'" is not in this step'};
          current=got.st.panels[pid];
        }
        if(!whole){
          if(!initial && (panelAuthoring(decl.type).transientFields || []).indexOf(key)>=0){
            var currentOnce=panelObject(current) && panelObject(current.enterOnce) && Object.prototype.hasOwnProperty.call(current.enterOnce,key);
            if(!panelObject(current) || (storage==='once')!==!!currentOnce)
              return {error:'This field’s duration changed in JSON. Click Render, then select the step again.'};
          }
          next=Object.assign(Object.create(null),panelObject(current)?current:{});
          if(storage==='once' && Object.prototype.hasOwnProperty.call(next,'enterOnce') && !panelObject(next.enterOnce))return {error:'Repair enterOnce in raw JSON before editing a temporary field.'};
          var values=storage==='once'?Object.assign(Object.create(null),next.enterOnce || {}):next;
          if(typeof value==='function')value=value(values[key]);
          if(shape){
            var nested=Object.assign(Object.create(null),panelObject(values[key])?values[key]:{});
            shape.forEach(function(field){delete nested[field[0]];});
            Object.assign(nested,value || {});
            value=Object.keys(nested).length?nested:undefined;
          }
          if(value===undefined)delete values[key];else values[key]=panelColumnStoredValue(decl,key,value,values[key]===undefined?effectiveFields[key] && effectiveFields[key].value:values[key]);
          if(storage==='once'){if(Object.keys(values).length)next.enterOnce=values;else delete next.enterOnce;}
        }
        return initial ? planSetField(session.text(),raw,path,'initial',Object.keys(next || {}).length?JSON.stringify(next):null) :
          planStepSetPanelPatch(session.text(),raw,target.section,target.index,pid,JSON.stringify(next));
      });
      if (ok) refreshFormSoon();
      return ok;
    }
    var effectiveFields=Object.create(null);
    if(!initial){
      var parsedEffective=parseEditor(), recEffective=!parsedEffective.error && specSectionPaths(parsedEffective.raw)[target.section];
      if(recEffective){
        var diagramEffective=specValueAt(parsedEffective.raw,recEffective.diagram), stepperEffective=stepperFor(target.section);
        var modelEffective=builderEffectivePanelStates(diagramEffective,target.index,stepperEffective && stepperEffective.path());
        var panelEffective=!modelEffective.error && modelEffective.panels.find(function(item){return item.id===pid;});
        (panelEffective && panelEffective.fields || []).forEach(function(item){effectiveFields[item.key]=item;});
      }
    }
    function stateLabel(key,meta){
      var custom=editor.patchLabel && editor.patchLabel(key);
      return custom && custom!==key?custom:meta.label;
    }
    function shortStateValue(value){
      var text=JSON.stringify(value);if(text===undefined)return 'none';
      return text.length>90?text.slice(0,87)+'…':text;
    }
    function stateNote(meta,key,assigned){
      var bits=[];if(meta.help)bits.push(meta.help);
      var effective=effectiveFields[key];
      if(effective)bits.push((assigned?'Effective':'Inherited')+' '+shortStateValue(effective.value)+' · '+effective.origin.label+'.');
      else if(!assigned)bits.push(initial?'No starting value is authored; the panel default applies.':'No earlier authored value; the panel default applies.');
      if(!bits.length)return null;
      var note=document.createElement('p');note.className='fnote panel-state-note';note.textContent=bits.join(' ');return note;
    }
    function fieldInput(f, value, meta){
      var input;
      if (f[1] === 'enum' || f[1] === 'bool'){
        var boolOpts = f[2] && f[2].trueOnly ? ['true'] : ['true', 'false'];
        input = colInput({k: f[0], kind: 'enum', options: f[1] === 'bool' ? boolOpts : f[2]},
          value == null ? null : String(value));
        input.options[0].textContent = '(unset)';
      } else if (['json', 'jsonArr', 'jsonAny'].indexOf(f[1]) >= 0){
        input = document.createElement('textarea');
        input.className = 'fctl';
        input.value = value === undefined ? '' : JSON.stringify(value);
      } else {
        input = colInput({k: f[0], kind: f[1]}, value);
        if (f[1] === 'num') input.className += ' fnum';
      }
      input.setAttribute('aria-label', meta ? stateLabel(f[0],meta) : f[0]);
      if (editor.patchField) editor.patchField(f,input,options);
      if(input.tagName==='SELECT' && input.options.length && input.options[0].value==='')input.options[0].textContent='Choose value…';
      return input;
    }
    function rawControl(){
      return textControl(JSON.stringify(patch), function(v){
        if (v == null){if(initial)return commitPatch(null,{},true);formError('a patch is a JSON object — remove the panel chip instead');return false;}
        var out = patchFieldsCollect([['patch', 'json']], {patch: v});
        if (out.error){ formError(out.error); return false; }
        return commitPatch(null, out.item.patch, true);
      }, {textarea: true});
    }
    var fields = panelPatchFields(decl);
    if(initial){
      var note=document.createElement('p');note.className='home-note';
      note.textContent='These values start every path. Step changes stay separate; unset fields use the panel defaults.';body.appendChild(note);
    }else if (editor.patchIntro) editor.patchIntro(body,decl);
    if (fields === null){
      body.appendChild(frow('patch ' + pid, rawControl()));
      return det;
    }
    if(!initial && (panelAuthoring(decl.type).transientFields || []).length){
      var durationNote=document.createElement('p');durationNote.className='fnote';
      durationNote.textContent='Set a value, then choose Carry forward or This step only. Inherit removes this step’s assignment. One-step values resume the carried state at the next stop.';
      body.appendChild(durationNote);
    }
    var stateFields=fields.map(function(f,index){return {field:f,index:index,meta:panelFieldPresentation(decl,f,initial?'initial':'step')};})
      .filter(function(item){return !item.meta.hidden;})
      .sort(function(a,b){return Number(a.meta.advanced)-Number(b.meta.advanced) || a.index-b.index;});
    var lastGroup=null;
    stateFields.forEach(function(entry){
      var f=entry.field,meta=entry.meta,key=f[0],has=panelObject(patch) && Object.prototype.hasOwnProperty.call(patch,key),cur=has?patch[key]:undefined;
      var groupName=meta.advanced?'Advanced':meta.group;
      if(groupName && groupName!==lastGroup){
        var groupHeading=document.createElement('h4');groupHeading.className='panel-state-group';groupHeading.textContent=groupName;body.appendChild(groupHeading);
      }
      lastGroup=groupName || lastGroup;
      var temporary=!initial && (panelAuthoring(decl.type).transientFields || []).indexOf(key)>=0;
      var once=temporary && patch && panelObject(patch.enterOnce)?patch.enterOnce:null;
      var hasOnce=once && Object.prototype.hasOwnProperty.call(once,key),hasCarry=patch && Object.prototype.hasOwnProperty.call(patch,key);
      var storage=hasOnce?'once':'carry';if(hasOnce){cur=once[key];has=true;}
      if(temporary){
        var state=hasOnce?(hasCarry?'both':'once'):(hasCarry?'carry':'inherit');
        var duration=selectControl(['inherit','carry','once'].concat(state==='both'?['both']:[]),state,function(value){
          if(value==='both')return true;
          return commitCascade(function(raw){return planPanelFieldDuration(session.text(),raw,target,pid,key,value,JSON.stringify(patch));},{after:refreshFormSoon});
        });
        var labels={inherit:'Inherit previous state',carry:'Carry forward',once:'This step only',both:'This step + carried value (advanced)'};
        Array.from(duration.options).forEach(function(o){o.textContent=labels[o.value];});duration.setAttribute('aria-label',key+' duration');
        duration.disabled=state==='inherit';body.appendChild(frow(stateLabel(key,meta)+' duration',duration));
        var hint=document.createElement('p');hint.className='fnote';
        hint.textContent=state==='both'?'Editing the current temporary value; a separate carried value resumes afterwards. Choosing a duration keeps the current value and replaces those two assignments.':state==='inherit'?'Enter a value below, then choose its duration.':state==='once'?'This value applies only at this stop. Later steps resume the carried state. Choose Inherit to remove this override.':'Later steps keep this value. Choose Inherit to remove this step’s assignment.';
        if(key==='audio')hint.textContent+=' Audio is one complete snapshot; its individual fields do not inherit separately.';
        if(state==='both')hint.textContent+=' Saved for later: '+JSON.stringify(patch[key]).slice(0,180);
        duration.title=hint.textContent;
        if(state==='both')body.appendChild(hint);
        else if(key==='audio'){hint.textContent='Audio replaces the whole snapshot; individual fields do not inherit separately.';body.appendChild(hint);}
      }
      if(panelAuthoring(decl.type).notifications){
        if(key==='notify'){
          body.appendChild(frowBlock('Notifications',createNotificationComposer({
            document:document,value:cur,initial:initial,app:decl.appName || decl.brand && decl.brand.app,
            controls:{row:frow,block:frowBlock,text:textControl,prose:proseControl,action:actionButton},listen:listen,
            proseKey:JSON.stringify([pid,initial,'notify']),
            resetDrafts:function(){
              // Array positions change on move/remove. Retire their unsaved
              // formatting state so another card cannot inherit a draft URL.
              var prefix=JSON.stringify([pid,initial,'notify'])+':';
              Object.keys(proseDraft.fields).forEach(function(key){if(key.indexOf(prefix)===0)delete proseDraft.fields[key];});
            },
            commit:function(value){return commitPatch('notify',value);}
          })));return;
        }
        if(key==='clear'){
          if(!initial)body.appendChild(frow('Clear earlier notifications',checkboxControl(cur===true,function(value){return commitPatch('clear',value?true:undefined);})));return;
        }
      }
      function setValueDisabled(control,disabled,remember){
        var targets=[];
        if(control.matches && control.matches('input,select,textarea,button'))targets.push(control);
        targets=targets.concat(Array.from(control.querySelectorAll?control.querySelectorAll('input,select,textarea,button'):[]));
        targets.forEach(function(child){
          if(remember===false && child._flowviewIntrinsicDisabled===undefined)
            child._flowviewIntrinsicDisabled=!!child.disabled;
          if(remember!==false){
            if(disabled)child.setAttribute('data-panel-state-value-disabled','true');
            else child.removeAttribute('data-panel-state-value-disabled');
          }
          child.disabled=disabled || (remember===false && child._flowviewIntrinsicDisabled===true);
        });
        control.classList.toggle('panel-state-value-disabled',disabled);
      }
      function assignmentMode(valueControl,onSet,settings){
        settings=settings || {};
        var assignmentHas=settings.has===undefined?has:settings.has;
        var assignmentValue=settings.value===undefined?cur:settings.value;
        var assignmentMeta=settings.meta || meta;
        var assignmentLabel=settings.label || stateLabel(key,meta);
        var assignmentCommit=settings.commit || function(value){return commitPatch(key,value,false,null,storage);};
        var current=!assignmentHas?'omit':assignmentValue===null?'null':'set';
        var choices=['omit','set'];if(assignmentMeta.nullLabel || current==='null')choices.push('null');
        var control=selectControl(choices,current,function(value){
          if(value==='omit')return assignmentCommit(undefined);
          if(value==='null')return assignmentCommit(null);
          setValueDisabled(valueControl,false,settings.rememberDisabled);
          if(onSet){var result=onSet(current);if(result!==undefined)return result;}
          var focus=valueControl.matches && valueControl.matches('input,select,textarea')?valueControl:valueControl.querySelector && valueControl.querySelector('input,select,textarea');
          if(focus)focus.focus({preventScroll:true});return true;
        });
        var labels={omit:assignmentMeta.unsetLabel,set:'Set value',null:assignmentMeta.nullLabel || 'Keep explicit null (advanced)'};
        Array.from(control.options).forEach(function(option){option.textContent=labels[option.value];});
        control.classList.add('panel-state-mode');control.setAttribute('aria-label',assignmentLabel+' assignment');
        /* Omitted values stay directly editable: typing or selecting is the
           fastest way to create an assignment. The mode control is still
           needed to author an empty string, remove a value, or choose null. */
        setValueDisabled(valueControl,current==='null',settings.rememberDisabled);return control;
      }
      var customControl=editor.patchControl && editor.patchControl(f,{initial:initial,panel:decl,value:cur,assigned:has,
        effective:effectiveFields[key] || null, effectiveFields:effectiveFields,
        commit:function(value){return commitPatch(key,value,false,null,storage);}});
      if(customControl){
        var customWrap=document.createElement('div');customWrap.className='panel-state-assignment panel-state-object';
        if(meta.assignment!==false)customWrap.appendChild(assignmentMode(customControl,null,{rememberDisabled:false}));customWrap.appendChild(customControl);
        var customNote=stateNote(meta,key,has);if(customNote)customWrap.appendChild(customNote);
        body.appendChild(frowBlock(stateLabel(key,meta),customWrap));
      } else if (f[1] === 'objf'){
        var group = document.createElement('div');
        group.className = 'rowsedit';
        var invalidObject=has && cur!==null && !panelObject(cur);
        f[2].forEach(function(col){
          var colMeta=panelFieldPresentation(decl,col,initial?'initial':'step');
          var nested=panelObject(cur)?cur:null,nestedHas=!!nested && Object.prototype.hasOwnProperty.call(nested,col[0]);
          var input=fieldInput(col,nestedHas?nested[col[0]]:undefined,colMeta);
          if(col[0]==='icon' && col[1]==='enum')input.setAttribute('data-icon-default-label',initial?'Use declared icon':'Inherit previous icon');
          wireCommit(input,function(){
            if(col[0]==='icon' && input.value==='')return commitPatch(key,{},false,[col],storage);
            var out=panelFieldAssignment(col,input.value,'set');
            if(out.error){formError(key+': '+out.error);return false;}
            var invalid=editor.validateSubfield && editor.validateSubfield(key,col,out.value);
            if(invalid){formError(key+': '+invalid);return false;}
            var values=Object.create(null);values[col[0]]=out.value;
            return commitPatch(key,values,false,[col],storage);
          });
          var shown=col[0]==='icon' && col[1]==='enum'?iconPickerControl(input):input;
          var nestedWrap=document.createElement('div');nestedWrap.className='panel-state-assignment panel-state-subfield';
          if(colMeta.assignment!==false)nestedWrap.appendChild(assignmentMode(shown,function(previous){
              if(previous!=='set' && col[1]==='text'){
                var item=Object.create(null);item[col[0]]='';return commitPatch(key,item,false,[col],storage);
              }
            },{has:nestedHas,value:nestedHas?nested[col[0]]:undefined,meta:colMeta,label:stateLabel(col[0],colMeta),commit:function(value){
              var item=Object.create(null);if(value!==undefined)item[col[0]]=value;
              return commitPatch(key,item,false,[col],storage);
            }}));
          nestedWrap.appendChild(shown);
          group.appendChild(frowBlock(stateLabel(col[0],colMeta),nestedWrap));
          /* Optional per-panel actions beside one sub-field (device-app report time). */
          var extra=editor.patchSubfield && editor.patchSubfield(key,col,input,{initial:initial,value:cur && cur[col[0]],commit:function(value){
            var item=Object.create(null);if(value!==undefined)item[col[0]]=value;
            return commitPatch(key,item,false,[col],storage);
          }});
          if(extra)group.appendChild(extra);
        });
        if(invalidObject){setValueDisabled(group,true);var invalidNote=document.createElement('p');invalidNote.className='fnote';invalidNote.textContent='This value has an unsupported shape. Repair it in Advanced JSON before using these fields.';group.appendChild(invalidNote);}
        var objectWrap=document.createElement('div');objectWrap.className='panel-state-assignment panel-state-object';objectWrap.appendChild(assignmentMode(group,null,{rememberDisabled:false}));objectWrap.appendChild(group);
        var objectNote=stateNote(meta,key,has);if(objectNote)objectWrap.appendChild(objectNote);
        body.appendChild(frowBlock(stateLabel(key,meta),objectWrap));
      } else {
        var input = fieldInput(f,cur,meta);
        if(key==='icon' && f[1]==='enum')input.setAttribute('data-icon-default-label',initial?'Use declared icon':'Inherit previous icon');
        wireCommit(input, function(){
          if(key==='icon' && input.value==='')return commitPatch(key,undefined,false,null,storage);
          var out=panelFieldAssignment(f,input.value,'set');
          if(out.error){formError(out.error);return false;}
          return commitPatch(key,out.value,false,null,storage);
        });
        var shown=key==='icon' && f[1]==='enum'?iconPickerControl(input):input;
        var wrap=document.createElement('div');wrap.className='panel-state-assignment';
        wrap.appendChild(assignmentMode(shown,function(previous){
          if(previous!=='set' && f[1]==='text')return commitPatch(key,'',false,null,storage);
        }));wrap.appendChild(shown);
        var note=stateNote(meta,key,has);if(note)wrap.appendChild(note);
        body.appendChild(frowBlock(stateLabel(key,meta),wrap));
      }
    });
    var rawFold = document.createElement('details');
    rawFold.className = 'rawjson';
    var rawSummary = document.createElement('summary');
    rawSummary.textContent = 'Advanced JSON';
    rawFold.appendChild(rawSummary);
    rawFold.appendChild(rawControl());
    body.appendChild(rawFold);
    return det;
  }

function jsonFieldControl(key, value, kind, after){
    /* kind: 'json' (object) | 'jsonArr' (array) | 'jsonObjArr' (object or
       array — traceMatch alternatives) | 'jsonAny' (any JSON —
       radar rings takes a count OR a radii array). `after` runs on a
       successful commit — the typed editors pass a form refresh so the
       two views of one field can never go stale against each other. */
    return textControl(value === undefined ? '' : JSON.stringify(value), function(v){
      var ok;
      if (v == null) ok = commitSimple(key, null);
      else {
        var parsed;
        try { parsed = JSON.parse(v); }
        catch (ex){ formError(key + ': not valid JSON (' + ex.message + ')'); return false; }
        if (kind === 'jsonArr' && !Array.isArray(parsed)){
          formError(key + ' is a JSON array — [ ... ]'); return false;
        }
        if (kind === 'json' && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))){
          formError(key + ' is a JSON object — { ... }'); return false;
        }
        if (kind === 'jsonObjArr' && (parsed === null || typeof parsed !== 'object')){
          formError(key + ' is a JSON object or array — { ... } or [ ... ]'); return false;
        }
        ok = commitSimple(key, JSON.stringify(parsed));
      }
      if (ok && after) after();
      return ok;
    }, {textarea: true});
  }

/* frow wraps in a <label>, which is wrong for controls holding MANY
     inputs — this is the same row look on a plain div */
  function frowBlock(labelText, control){
    var row = document.createElement('div');
    row.className = 'frow';
    var lab = document.createElement('span');
    lab.className = 'flab'; lab.textContent = labelText;
    row.appendChild(lab); row.appendChild(control);
    return row;
  }

/* after any successful commit from a typed editor OR its raw fallback,
     rebuild the form from the fresh JSON — the two views of one field must
     never go stale against each other. Deferred a tick so the change event
     finishes on a still-attached input. */
  function refreshFormSoon(){
    if(disposed)return;
    cancelRefresh();
    var identity=targetIdentity(),version=refreshVersion;
    refreshTimer=opts.schedule(function(){
      if(disposed || version!==refreshVersion || identity!==targetIdentity())return;
      refreshTimer=null;
      // A preceding field's change can schedule this while the next field is
      // already being typed. Let that field commit before replacing its DOM.
      var active=document.activeElement;
      if(active && guide.contains(active) && active._flowviewHasDraft && active._flowviewHasDraft()){
        // A draft can be reverted without committing; still refresh on exit.
        formLife.listen(active,'blur',function(){if(!active._flowviewHasDraft())refreshFormSoon();},{once:true});return;
      }
      if(session.target && !guide.hidden)renderInspector();
    },0);
  }
  function rawJsonFallback(key, cur, jsonKind){
    var det = document.createElement('details');
    det.className = 'rawjson';
    var sum = document.createElement('summary');
    sum.textContent = 'raw JSON';
    det.appendChild(sum);
    det.appendChild(jsonFieldControl(key, cur, jsonKind, refreshFormSoon));
    return det;
  }

/* Columns name themselves in plain words; the spec key is only a fallback. */
function rowColumnLabel(col){return col.label || builderFieldLabel(col.k);}

function colInput(col, value){
    var input;
    var options = col.kind === 'icon' ? ICON_SET : (col.options || []);
    if (col.kind === 'enum' || col.kind === 'icon'){
      input = document.createElement('select');
      input.className = 'fctl';
      var none = document.createElement('option');
      none.value = ''; none.textContent = col.unsetLabel || '(' + rowColumnLabel(col) + ')';
      input.appendChild(none);
      options.forEach(function(o){
        var op = document.createElement('option');
        op.value = o; op.textContent = col.optionLabels && col.optionLabels[o] || o;
        input.appendChild(op);
      });
      /* an unknown existing value keeps a selectable option (same pattern
         as selectControl) — coercing it to '' would delete it on the next
         sibling-column commit */
      if (typeof value === 'string' && value !== '' && options.indexOf(value) < 0){
        var extra = document.createElement('option');
        extra.value = value; extra.textContent = value + ' (unknown)';
        input.appendChild(extra);
      }
      input.value = (typeof value === 'string') ? value : '';
    } else {
      input = document.createElement('input');
      input.type = 'text'; input.className = 'fctl';
      input.placeholder = rowColumnLabel(col) + (col.req ? ' *' : '') + (col.kind === 'clock' ? ' (5m, 2h…)' : '');
      input.value = value == null ? '' : String(value);
    }
    input.setAttribute('aria-label',rowColumnLabel(col));
    return input;
  }

function wireCommit(input,fire){return wireBuilderCommit(input,fire,{blur:true,listen:listen});}
  function rowsFieldControl(key, cur, shape, options){
    options=options || {};
    var wrap = document.createElement('div');
    wrap.className = 'rowsedit';
    var rowRefs = [];
    function commitRows(refsOverride){
      var refs = refsOverride || rowRefs;
      var rows = refs.map(function(r){
        var values = {};
        Object.keys(r.inputs).forEach(function(k){ values[k] = r.inputs[k].value; });
        return {base: r.base, values: values};
      });
      var out = rowsEditorCollect(shape, rows);
      if (out.error){ formError(key + ': ' + out.error); return false; }
      formError('');
      var value=out.items.length?out.items:undefined;
      if(options.collect){
        var collected=options.collect(value || []);
        if(collected && collected.error){formError(key+': '+collected.error);return false;}
        value=collected && Object.prototype.hasOwnProperty.call(collected,'value')?collected.value:collected;
      }
      var ok = options.commitValue ? options.commitValue(value) : commitSimple(key, value===undefined?null:JSON.stringify(value));
      if (ok){
        if (options.committed) options.committed(refs.filter(function(r){return !rowIsBlank(r);}));
        refreshFormSoon(); /* resync typed rows, raw fallback, stale bases */
      }
      return ok;
    }
    var addBtn = document.createElement('button');wrap.appendChild(addBtn);
    function rowIsBlank(ref){
      return !ref.base && Object.keys(ref.inputs).every(function(k){
        return ref.inputs[k].value.trim() === '';
      });
    }
    function moveRow(ref, delta){
      /* commit-first like removal: the reordered list is committed and the
         success-path form refresh redraws the order; a blank uncommitted
         line has no JSON to reorder, so moving it is a no-op */
      if (rowIsBlank(ref)) return;
      var i = rowRefs.indexOf(ref), to = i + delta;
      if (i < 0 || to < 0 || to >= rowRefs.length) return;
      var reordered = rowRefs.slice();
      reordered.splice(i, 1);
      reordered.splice(to, 0, ref);
      commitRows(reordered);
    }
    function smallButton(text, title, onClick){
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'bbtn rowx'; b.textContent = text;
      b.title = title;
      formLife.listen(b,'click', function(ev){var self=this;if(!disposed)return withControl(b,function(){return onClick.call(self,ev);});});
      return b;
    }
    function buildRow(base){
      /* 5+ columns cannot share one flex line — the inputs shrink into
         unreadable slivers. Wide shapes render each item as a card of
         LABELED inputs in a wrapping grid instead. */
      var wide = shape.wide || (shape.cols || []).length > 4;
      var line = document.createElement('div');
      line.className = wide ? 'rowline rowcard' : 'rowline';
      var ref = {base: base, inputs: {}};
      (shape.cols || []).forEach(function(col){
        var input = colInput(col, base ? base[col.k] : null);
        wireCommit(input, commitRows);
        ref.inputs[col.k] = input;
        /* Every input keeps a visible caption: a placeholder alone disappears
           once a value is typed. */
        var cell = document.createElement('label');
        cell.className = wide ? 'rowcell' : 'rowcell rowcell-compact';
        var cap = document.createElement('span');
        cap.className = 'rowk';
        cap.textContent = rowColumnLabel(col) + (col.req ? ' *' : '');
        cell.appendChild(cap);
        if (!wide || !options.cell || !options.cell({column:col,input:input,cell:cell,ref:ref,base:base})) cell.appendChild(col.kind==='icon'?iconPickerControl(input):input);
        line.appendChild(cell);
      });

      var acts = line;
      if (wide){
        acts = document.createElement('div');
        acts.className = 'rowcardacts';
        line.appendChild(acts);
      }
      if(options.actions) options.actions({line:line,actions:acts,base:base,index:rowRefs.length,ref:ref,button:smallButton});

      acts.appendChild(smallButton('↑', 'move this item up', function(){ moveRow(ref, -1); }));
      acts.appendChild(smallButton('↓', 'move this item down', function(){ moveRow(ref, 1); }));
      /* commit first; only a SUCCESSFUL commit removes the line (via the
         form refresh) — a failed one must leave form and JSON agreeing */
      acts.appendChild(smallButton('✕', 'remove this item', function(){
        commitRows(rowRefs.filter(function(r){ return r !== ref; }));
      }));
      var index = rowRefs.length;
      rowRefs.push(ref);
      return options.wrapRow ? options.wrapRow({line:line,ref:ref,base:base,index:index,refs:rowRefs}) : line;
    }
    (Array.isArray(cur) ? cur : []).forEach(function(it){
      wrap.appendChild(buildRow(it && typeof it === 'object' ? it : {}));
    });
    addBtn.type = 'button'; addBtn.className = 'bbtn rowadd'; addBtn.textContent = '+ item';
    formLife.listen(addBtn,'click', function(){
      if (shape.max && rowRefs.length >= shape.max){
        formError(key + ': at most ' + shape.max + ' items'); return;
      }
      var line = buildRow(null);
      wrap.insertBefore(line, raw);
      var first = line.querySelector('input, select');
      if (first) first.focus();
    });
    var raw=options.raw!==false?rawJsonFallback(key, cur, 'jsonArr'):null;if(raw)wrap.appendChild(raw);
    return wrap;
  }

function mapFieldControl(key, cur, opts){
    var wrap = document.createElement('div');
    wrap.className = 'rowsedit';
    var pairRefs = [];
    function commitPairs(refsOverride){
      var out = mapEditorCollect((refsOverride || pairRefs).map(function(p){
        return {key: p.keyInput.value, value: p.valInput.value};
      }));
      if (out.error){ formError(key + ': ' + out.error); return false; }
      formError('');
      var ok = commitSimple(key, out.obj ? JSON.stringify(out.obj) : null);
      if (ok) refreshFormSoon();
      return ok;
    }
    var addBtn = document.createElement('button');wrap.appendChild(addBtn);
    function buildPair(k, v){
      var line = document.createElement('div');
      line.className = 'rowline';
      var keyInput = document.createElement('input');
      keyInput.type = 'text'; keyInput.className = 'fctl';
      keyInput.placeholder = 'key'; keyInput.value = k == null ? '' : String(k);
      var valInput = document.createElement('input');
      valInput.type = 'text'; valInput.className = 'fctl';
      valInput.placeholder = (opts && opts.valPlaceholder) || 'value';
      valInput.value = v == null ? '' : String(v);
      var ref = {keyInput: keyInput, valInput: valInput};
      wireCommit(keyInput, commitPairs); wireCommit(valInput, commitPairs);
      var x = document.createElement('button');
      x.type = 'button'; x.className = 'bbtn rowx'; x.textContent = '✕';
      x.title = 'remove this pair';
      formLife.listen(x,'click', function(){
        commitPairs(pairRefs.filter(function(p){ return p !== ref; }));
      });
      line.appendChild(keyInput); line.appendChild(valInput); line.appendChild(x);
      pairRefs.push(ref);
      return line;
    }
    var obj = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? cur : {};
    Object.keys(obj).forEach(function(k){ wrap.appendChild(buildPair(k, obj[k])); });
    addBtn.type = 'button'; addBtn.className = 'bbtn rowadd'; addBtn.textContent = '+ pair';
    formLife.listen(addBtn,'click', function(){
      var line = buildPair(null, null);
      wrap.insertBefore(line, raw);
      line.querySelector('input').focus();
    });
    var raw=rawJsonFallback(key, cur, 'json');wrap.appendChild(raw);
    return wrap;
  }

function objFieldsControl(key, cur, shape){
    var wrap = document.createElement('div');
    wrap.className = 'rowsedit';
    var line = document.createElement('div');
    line.className = 'rowline obj-fields';
    var base = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? cur : {};
    var inputs = {};
    function commitObj(){
      var values = {};
      Object.keys(inputs).forEach(function(k){ values[k] = inputs[k].value; });
      var out = objFieldsCollect(shape, base, values);
      if (out.error){ formError(key + ': ' + out.error); return false; }
      formError('');
      var ok = commitSimple(key, out.obj ? JSON.stringify(out.obj) : null);
      if (ok) refreshFormSoon();
      return ok;
    }
    (shape.cols || []).forEach(function(col){
      var input = colInput(col, base[col.k]);
      if (col.kind === 'num') input.inputMode = 'decimal';
      wireCommit(input, commitObj);
      inputs[col.k] = input;
      var field=document.createElement('label'); field.className='obj-field'; field.textContent=rowColumnLabel(col);
      field.appendChild(input); line.appendChild(field);
    });
    wrap.appendChild(line);
    if (shape.hint){
      var hint=document.createElement('p'); hint.className='fnote'; hint.textContent=shape.hint; wrap.appendChild(hint);
    }
    wrap.appendChild(rawJsonFallback(key, cur, 'json'));
    return wrap;
  }

/* The extension boundary exposes live reads and existing controls/commands.
     Plugins cannot replace history, selection restoration, or JSON mutation. */
  function panelEditor(type){
    if (disposed || !type) return {};
    var factory=panelAuthoring(type).editor, cached=panelEditors[type];
    if(cached && cached.factory===factory) return cached.value;
    var context={
      document:document,
      source:function(){return session.text();}, target:function(){return session.target;},
      editingBlocked:function(){return !!modes.adding();}, parse:parseEditor,
      commit:commitSimple, transact:commitCascade, error:formError,
      refresh:refreshFormSoon, inspect:renderInspector, select:selectTarget,
      rehighlight:rehighlight, stepper:stepperFor,
      clipboard:function(){return clipboard();}, selectClipboard:function(target){if(!disposed)opts.clipboard.selectHome(target);},
      listen:function(target,type,fn,options){if(!disposed)return listen(target,type,fn,options);},
      onFormRetire:function(cleanup){if(disposed)cleanup();else formLife.own(cleanup);},
      clearClipboard:function(){if(!disposed)opts.clipboard.clearHome();},
      controls:{row:frow,block:frowBlock,action:actionButton,groupActions:actionGroup,text:textControl,
        number:numberControl,select:selectControl,rows:rowsFieldControl,iconPicker:iconPickerControl}
    };
    var value=factory ? factory(context) : {};
    panelEditors[type]={factory:factory,value:value};return value;
  }

function panelEditorForTarget(target){
    if(disposed)return {};
    if(!target || ['panel','home'].indexOf(target.kind)<0) return {};
    var parsed=parseEditor();if(parsed.error)return {};
    var path=builderTargetPath(parsed.raw,{kind:'panel',section:target.section,index:target.index});
    var panel=path && specValueAt(parsed.raw,path);return panelEditor(panel && panel.type);
  }

function panelEditorForCard(card){
    if(disposed)return {};
    var section=card && card.closest('.doc-sec[data-dv-section]');
    return section ? panelEditorForTarget({kind:'panel',section:Number(section.getAttribute('data-dv-section')),index:Number(card.getAttribute('data-dv-panel'))}) : {};
  }

var ignoredNoteSerial=0;
function panelSetupRows(val){
    var fields = PANEL_SETUP_FIELDS[val.type] || [['initial', 'json']];
    var entries=fields.map(function(f,index){return {field:f,index:index,meta:panelFieldPresentation(val,f,'setup')};})
      .filter(function(entry){return !entry.meta.hidden;})
      .sort(function(a,b){return setupRank(a)-setupRank(b) || a.index-b.index;});
    /* Grouped fields, then the Advanced section, then Starting state last. */
    function setupRank(entry){return entry.field[0]==='initial'?2:entry.meta.advanced?1:0;}
    var out=[],lastGroup=null,advancedFold=null;
    function annotated(row,meta){
      var reason=typeof meta.ignoredWhen==='function'?meta.ignoredWhen(val):null;
      if(!meta.help && !reason)return row;
      var wrap=document.createElement('div');wrap.className='panel-setup-field';wrap.appendChild(row);
      [reason,meta.help].forEach(function(text){
        if(!text)return;
        var note=document.createElement('p');note.className='fnote panel-setup-note';note.textContent=text;wrap.appendChild(note);
        if(text!==reason)return;
        /* The renderer ignores this field in the current setup: show it read-only, described by the reason. */
        note.id='panel-setup-ignored-'+(++ignoredNoteSerial);note.classList.add('panel-setup-reason');
        Array.prototype.forEach.call(row.querySelectorAll('input,select,textarea,button'),function(control){
          control.disabled=true;control.setAttribute('aria-describedby',note.id);
        });
        row.classList.add('panel-setup-ignored');
      });
      return wrap;
    }
    entries.forEach(function(entry){
      var f=entry.field,meta=entry.meta,key = f[0], kind = f[1], cur = panelColumnEditorValue(val,key,val[key]), editor=panelEditor(val.type),row;
      /* Rarely used fields share one collapsed Advanced section, like the node form's. */
      var rows=out;
      if(meta.advanced){
        if(!advancedFold){
          advancedFold=document.createElement('details');advancedFold.className='panel-setup-advanced';
          var foldSummary=document.createElement('summary');foldSummary.textContent='Advanced';advancedFold.appendChild(foldSummary);
          out.push(advancedFold);
        }
        rows={push:function(row){advancedFold.appendChild(row);}};
      }else{
        /* Starting state is named once: its own disclosure summary, or a heading above a raw JSON row. */
        var groupName=key==='initial'?(!panelAuthoring(val.type).initialFields && (lastGroup || advancedFold)?'Starting state':''):meta.group;
        if(groupName && groupName!==lastGroup){var heading=document.createElement('h4');heading.className='panel-state-group panel-setup-group';heading.textContent=groupName;rows.push(heading);}
        lastGroup=groupName || lastGroup;
      }
      if(key==='initial' && panelAuthoring(val.type).initialFields){rows.push(panelPatchControl(val.id,val.initial===undefined?{}:val.initial,val,Object.assign({},session.target),{initial:true}));return;}
      var custom=editor.setupField && editor.setupField(f,val);
      if(custom){rows.push(annotated(custom,meta));return;}

      if (kind === 'text')
        row=frow(meta.label, textControl(cur, function(v){ return commitSimple(key, v == null ? null : JSON.stringify(v)); }));
      if (kind === 'num')
        row=frow(meta.label, numberControl(cur, function(v){ return commitSimple(key, v == null ? null : String(v)); }));

      if (kind === 'clock')
        row=frow(meta.label, textControl(cur, function(v){
          if (v != null && builderClockInvalid(v)){
            formError(key + ': "' + v + '" is not ' + BUILDER_CLOCK_HINT); return false;
          }
          return commitSimple(key, v == null ? null : JSON.stringify(v));
        }, {placeholder: '90s, 5m, 2h30m'}));
      if (kind === 'rows'){
        row=frowBlock(meta.label, rowsFieldControl(key, cur, f[2] || {cols: []}));
      }
      if (kind === 'map')row=frowBlock(meta.label, mapFieldControl(key, cur, f[2] || {}));
      if (kind === 'objf')row=frowBlock(meta.label, objFieldsControl(key, cur, f[2] || {cols: []}));
      if (kind === 'csv'){
        /* comma-separated entry is lossy for labels that CONTAIN commas —
           such lists fall back to JSON editing instead of being rewritten */
        var hasComma = Array.isArray(cur) && cur.some(function(s){
          return typeof s === 'string' && s.indexOf(',') >= 0;
        });
        if (hasComma)row=frow(meta.label, jsonFieldControl(key, cur, 'jsonArr'));
        else row=frow(meta.label, textControl(Array.isArray(cur) ? cur.join(', ') : cur, function(v){
            if (v == null) return commitSimple(key, null);
            var list = v.split(',').map(function(s){ return s.trim(); }).filter(Boolean);
            return commitSimple(key, list.length ? JSON.stringify(list) : null);
          }, {placeholder: 'A, B, C'}));
      }
      if(!row)row=frow(meta.label, jsonFieldControl(key, cur, kind));
      rows.push(annotated(row,meta));
    });
    return out;
  }

function panelForm(val, ctx){
    var t = session.target;
    var rows = [
      frow('Stable ID', textControl(val.id, function(v){
        if (v == null){ formError('a panel needs an id'); return false; }
        if (v === val.id){ formError(''); return true; }
        return commitCascade(function(raw){ return planRenamePanel(session.text(), raw, t.section, t.index, v); },
          {after: function(){ renderInspector(); }});
      }, {required: 'a panel needs an id'})),
      frow('Panel type',Object.assign(document.createElement('span'),{textContent:val.type})),
      frow('Title', textControl(val.title, function(v){ return commitSimple('title', v == null ? null : JSON.stringify(v)); }))
    ];
    var editor=panelEditor(val.type);
    var visibility=selectControl(['show','hide'],val.visible===false?'hide':'show',function(value){
      return commitSimple('visible',value==='hide'?'false':null);
    });
    visibility.setAttribute('aria-label','Starting panel visibility');
    Array.from(visibility.options).forEach(function(o){o.textContent=o.value==='hide'?'Hidden until a step shows it':'Shown';});
    rows.push(frow('Starting visibility',visibility));
    if(panelAuthoring(val.type).branding)rows.push(brandControl(val,ctx));
    if(editor.setupRows) editor.setupRows(val,ctx.diagram,t,rows);
    if(val.type==='live-status')rows.push(boardSettingsLink());
    return rows.concat(panelSetupRows(val));
  }

function panelTypeAction(target){
    var saved=Object.assign({},target),button=actionButton('Change panel type…',function(){if(opts.replacePanelType)opts.replacePanelType(saved);});
    button.disabled=!opts.replacePanelType;return button;
  }

function selectContract(section,card,kind,index){
    var t={section:section,kind:kind || 'contract',card:card,index:index};
    selectTarget(Object.assign(t,{el:findTargetEl(t)}),false);
  }
function addContract(section,copy,options){
    return commitCascade(function(raw){return planAddContract(session.text(),raw,section,copy,options);},
      {after:function(plan){selectContract(section,plan.card);}});
  }
function contractManager(section,val){
    var list=document.createElement('div');list.className='contract-manager';
    list.appendChild(actionButton('+ Add contract block',function(){addContract(section);}));
    list.appendChild(actionButton('+ Add grid table',function(){addContract(section,null,{grid:true});}));
    sectionContracts(val).forEach(function(rec){
      var width={4:'⅓',6:'½',8:'⅔',12:'full'}[contractColumnSpan(rec.value.span)];
      list.appendChild(actionButton((rec.value.title || 'On the wire')+' · '+width+' width',function(){selectContract(section,rec.key);}));
    });
    return list;
  }
function contractWireControl(val,ctx){
    var t=Object.assign({},session.target),box=document.createElement('div'),diagram=ctx.diagram || {},choices=[];
    function edit(wire,index){return commitCascade(function(raw){return planContractWire(session.text(),raw,t,wire,index);},{after:refreshFormSoon});}
    (Array.isArray(val.wires)?val.wires:[]).forEach(function(wire,index){
      var row=document.createElement('div'),label=document.createElement('span');
      label.textContent=wire && typeof wire==='object'?(wire.step || '?')+' · '+(wire.edge || '?')+(wire.path?' · '+wire.path:' · All paths'):'Invalid binding';row.appendChild(label);
      var remove=actionButton('Remove wire binding',function(){edit(null,index);});remove.setAttribute('aria-label','Remove wire binding '+(index+1));row.appendChild(remove);box.appendChild(row);
    });
    (diagram.steps || []).forEach(function(step){
      stepKeys(step).forEach(function(edge){
        var wire={step:step.id,edge:edge};
        if(contractWireProblem(diagram,wire))return;
        choices.push({wire:wire,label:step.id+' · '+edge+' · All paths'});
        (diagram.paths || []).forEach(function(path){
          var scoped={step:step.id,edge:edge,path:path.id};
          if(!contractWireProblem(diagram,scoped))choices.push({wire:scoped,label:step.id+' · '+edge+' · '+path.id});
        });
      });
    });
    if(choices.length){
      var selected=choices[0],select=selectControl(choices.map(function(c){return c.label;}),selected.label,function(label){selected=choices.find(function(c){return c.label===label;});});
      select.setAttribute('aria-label','Step wire binding');box.appendChild(select);
      box.appendChild(actionButton('Bind to step wire',function(){edit(selected.wire);}));
    }else{var hint=document.createElement('p');hint.textContent='Give a step a stable ID and an active edge to bind this contract.';box.appendChild(hint);}
    return box;
  }
/* #1304: a one-line result shown at the top of the form after an edit that changed more than the field
   (for example a removed column and its cells), until the source changes again. */
function formNotice(){
    if(!FORM_NOTICE || FORM_NOTICE.text!==session.text())return [];
    var p=document.createElement('p');p.className='fnote form-notice';p.setAttribute('role','status');p.textContent=FORM_NOTICE.message;return [p];
  }
function commitGrid(edit,target){
    target=target || Object.assign({},session.target);
    return commitCascade(function(raw){return planContractGrid(session.text(),raw,target,edit);},{after:function(plan){
      FORM_NOTICE=plan && plan.message?{text:session.text(),message:plan.message+' Undo restores them.'}:null;refreshFormSoon();
    }});
  }
/* Grid contract blocks (#1304): First column name, then Columns and Rows editors that share the data-contract
   panel's column projection and cell collect (core/contracts.js). */
function contractGridRows(val){
    var out=[],fieldLabel=contractGridFieldLabel(val.fieldLabel,'Field');
    out.push(frow('First column name',textControl(val.fieldLabel,function(v){return commitGrid({op:'fieldLabel',value:v});},{placeholder:'Field'})));
    var original=val.columns,cols=contractGridColumns(val);
    if(original.some(function(col){return !specObject(col) || typeof col.id!=='string' || !col.id;})){
      var broken=document.createElement('p');broken.className='fnote';broken.textContent='Some columns are not {id, label?, width?} objects; fix them in JSON to edit columns here.';out.push(broken);return out;
    }
    // raw:false — these rows are projections (_sourceIndex, cell0..N), not source; a raw JSON box would write them back.
    var columns=rowsFieldControl('columns',contractGridColumnRows(original),{cols:[{k:'label',label:'Column name',req:true},{k:'width',label:'Width (px)',kind:'num'}],wide:true,max:CONTRACT_GRID_MAX_COLUMNS},{
      raw:false,
      collect:function(items){return contractGridCollectColumns(original,items);},
      commitValue:function(items){return commitGrid({op:'columns',columns:items || []});}
    });
    columns.querySelector('.rowadd').textContent='+ Add column';columns.setAttribute('data-contract-editor','columns');
    var colsHelp=document.createElement('p');colsHelp.className='fnote';colsHelp.textContent='Up to '+CONTRACT_GRID_MAX_COLUMNS+' columns. Blank widths use 160 px; a wide grid scrolls inside its block. Removing a column removes its cells.';
    out=out.concat(formNotice());
    out.push(frowBlock('Columns',columns),colsHelp);
    var fields=Array.isArray(val.fields)?val.fields:[];
    if(fields.some(function(f){return !specObject(f) || (f.cells!=null && !specObject(f.cells));})){
      var rowsBroken=document.createElement('p');rowsBroken.className='fnote';rowsBroken.textContent='Some rows are malformed; fix them in JSON to edit all rows here. Select a row to edit its cells.';out.push(rowsBroken);return out;
    }
    var rows=rowsFieldControl('fields',contractGridRowItems(fields,cols),{cols:[{k:'k',label:fieldLabel,req:true}].concat(cols.map(function(col,i){return {k:'cell'+i,label:col.label || col.id};})),wide:true,max:64},{
      raw:false,
      collect:function(items){return contractGridCollectRows(fields,cols,items);},
      commitValue:function(items){return commitGrid({op:'rows',rows:items || []});}
    });
    rows.querySelector('.rowadd').textContent='+ Add row';rows.setAttribute('data-contract-editor','rows');
    out.push(frowBlock('Rows',rows));
    return out;
  }
function contractForm(val,ctx){
    var t=session.target,widths={'Full width':12,'Half width':6,'Third width':4,'Two-thirds width':8};
    var selected=Object.keys(widths).find(function(label){return widths[label]===contractColumnSpan(val.span);});
    var widthControl=selectControl(Object.keys(widths),selected,function(v){return commitSimple('span',String(widths[v]));});
    widthControl.setAttribute('aria-label','Contract block width');
    var grid=Array.isArray(val.columns),gridRows=grid?contractGridRows(val):[];
    if(!grid && val.columns==null){
      var convert=actionButton('Use columns (grid)',function(){return commitGrid({op:'convert'});});
      convert.title='Turn this block into a grid table: v becomes a Value column and g a Notes column. Undo restores it.';
      gridRows=[frowBlock('Grid',convert)];
    }
    return [].concat([
      frow('title',textControl(val.title,function(v){return commitSimple('title',v==null?null:JSON.stringify(v));})),
      frow('Width',widthControl),
      frowBlock('Step wires',contractWireControl(val,ctx))
    ],gridRows,[
      frow('source',textControl(val.source,function(v){return commitSimple('source',v==null?null:JSON.stringify(v));},{placeholder:'permalink URL'})),
      frowBlock('note',proseControl(val.note,function(v){return commitSimple('note',v==null?null:JSON.stringify(v));}))
    ],grid?[]:[
      // A grid adds rows in its Rows editor (+ Add row).
      frowBlock('Fields',actionButton('+ Add field',function(){
        commitCascade(function(raw){return planAddContractField(session.text(),raw,t);},
          {after:function(plan){selectContract(t.section,t.card,'crow',plan.index);}});
      }))
    ],[
      frowBlock('Section',actionButton('All contract blocks',function(){selectTarget({kind:'section',section:t.section,el:findTargetEl({kind:'section',section:t.section})},false);}))
    ]);
  }
/* Diagram-level story time and device constants (docs/step-time.md). Each
   control rewrites one declaration object, so partial edits never leave
   stray keys behind. */
function storyTimeGroup(diagram,target){
    var box=document.createElement('details');box.className='patchedit story-time-group';box.open=OPEN_STORY_TIME;
    formLife.listen(box,'toggle',function(ev){if(ev.target===box && guide.contains(box))OPEN_STORY_TIME=box.open;});
    var summary=document.createElement('summary');summary.textContent='Story time and device defaults';box.appendChild(summary);
    var story=specObject(diagram.storyTime)?diagram.storyTime:{},config=storyTimeConfig(diagram);
    function commitDiagram(key,update){
      return commitCascade(function(raw){
        var got=builderDiagram(session.text(),raw,target.section);if(got.error)return got;
        var next=update(specObject(got.d[key])?JSON.parse(JSON.stringify(got.d[key])):{});
        return planSetField(session.text(),raw,got.path,key,next==null?null:JSON.stringify(next));
      },{after:refreshFormSoon});
    }
    function setStory(key,value){
      return commitDiagram('storyTime',function(next){
        if(value==null)delete next[key];else next[key]=value;
        return key==='start' && value==null?null:(Object.keys(next).length?next:null);
      });
    }
    var start=textControl(story.start,function(v){
      if(v!=null && storyTimeAbsolute(v)==null){formError('Use a start such as 2026-09-24T22:30.');return false;}
      return setStory('start',v);
    },{placeholder:'2026-09-24T22:30'});
    start.setAttribute('aria-label','Story start');box.appendChild(frow('Start',start));
    var end=textControl(story.end,function(v){
      if(v!=null && storyTimeAbsolute(v)==null){formError('Use an end such as 2026-09-25T07:00.');return false;}
      if(v!=null && config && storyTimeAbsolute(v)<=config.start){formError('The end must be after the start.');return false;}
      return setStory('end',v);
    },{placeholder:'Optional · 2026-09-25T07:00'});
    end.setAttribute('aria-label','Story end');end.disabled=!config;box.appendChild(frow('End',end));
    var clock=selectControl(STORY_CLOCK_FORMATS,config?config.clock:'12h',function(v){return setStory('clock',v==='12h'?null:v);});
    Array.from(clock.options).forEach(function(o){o.textContent=o.value==='24h'?'24-hour · 22:30':'12-hour · 10:30';});
    clock.setAttribute('aria-label','Clock format');clock.disabled=!config;box.appendChild(frow('Clock',clock));
    var date=selectControl(STORY_DATE_FORMATS,config?config.date:'short',function(v){return setStory('date',v==='short'?null:v);});
    Array.from(date.options).forEach(function(o){o.textContent={short:'Short · Thu, Sep 24',long:'Long · Thursday, September 24',iso:'ISO · 2026-09-24',none:'No date'}[o.value];});
    date.setAttribute('aria-label','Date format');date.disabled=!config;box.appendChild(frow('Date',date));
    var help=document.createElement('p');help.className='fnote';
    help.textContent=config?'Steps set their time in the step inspector (+15m, 23:10 or a date-time); phone, device app and app screen clocks follow it, and batteries drain with elapsed time. Clear Start to turn story time off.':
      'Set a start to give the story a clock. Steps then move time forward; phone, device app and app screen clocks follow it and batteries drain with elapsed time.';
    box.appendChild(help);
    var battery=specObject(diagram.deviceDefaults) && specObject(diagram.deviceDefaults.battery)?diagram.deviceDefaults.battery:{};
    var rateHeading=document.createElement('p');rateHeading.className='fnote';rateHeading.textContent='Battery defaults for this diagram (percent per hour):';
    box.appendChild(rateHeading);
    [['drainPerHour','Battery drain % per hour','Drain'],['chargePerHour','Battery charge % per hour','Charge']].forEach(function(pair){
      var input=numberControl(battery[pair[0]],function(v){
        if(v!=null && v<0){formError(pair[1]+' must be 0 or more.');return false;}
        return commitDiagram('deviceDefaults',function(next){
          var rates=specObject(next.battery)?next.battery:{};
          if(v==null)delete rates[pair[0]];else rates[pair[0]]=v;
          if(Object.keys(rates).length)next.battery=rates;else delete next.battery;
          return Object.keys(next).length?next:null;
        });
      });
      input.classList.remove('fnum');input.placeholder='Built-in default · '+STORY_BATTERY_DEFAULTS[pair[0]]+' %/h (placeholder)';input.setAttribute('aria-label',pair[1]);
      box.appendChild(frow(pair[2]+' %/h',input));
    });
    var rateHelp=document.createElement('p');rateHelp.className='fnote';
    rateHelp.textContent='Take rates from the device source or its owner. The built-in values are placeholders, not device facts: if you keep them, label the battery as an illustrative estimate on the page. Battery panels use their own rates first, then these, then the built-in placeholders. New battery panels start with these diagram rates.';
    box.appendChild(rateHelp);
    return box;
  }

/* The step's story time plus its resolved value on the selected path. */
function stepTimeRows(val,ctx,t){
    var input=textControl(val.time,function(v){
      if(v!=null && !storyTimeParsable(v)){formError('Use +15m, 23:10 or 2026-09-24T23:10 (years 100–9999).');return false;}
      var ok=commitSimple('time',v==null?null:JSON.stringify(v));
      if(ok)refreshFormSoon();
      return ok;
    },{placeholder:'Keep previous · +15m, 23:10, 2026-09-24T23:10'});
    input.setAttribute('aria-label','Step time');
    var note=document.createElement('p');note.className='fnote step-time-note';
    var config=storyTimeConfig(ctx.diagram);
    if(!config){
      note.textContent='Set a story start in the section inspector to give steps a time.';input.disabled=val.time==null;
    }else{
      var sp=stepperFor(t.section),paths=diagramPathList(ctx.diagram);
      var route=paths.find(function(p){return sp && p.id===sp.path() && p.indices.indexOf(t.index)>=0;}) ||
        paths.find(function(p){return p.indices.indexOf(t.index)>=0;});
      if(!route)note.textContent='This step is not on a path, so it has no story time.';
      else{
        var story=storyTimeSequence(diagramForPath(ctx.diagram,route.id),config),at=route.indices.indexOf(t.index);
        note.textContent='Shows '+storyTimeLabel(story.times[at],config)+(paths.length>1?' on '+route.label:'')+
          (story.times[at]===story.previous[at]?' · unchanged from the previous step':'')+'.';
      }
    }
    return [frow('Story time',input),note];
  }

/* #1236 Status board settings: the board-level live status settings in one place. */
function boardSettingsLink(){
    var line=document.createElement('p');line.className='fnote board-settings-link';
    var button=actionButton('Open Status board settings',function(){selectTarget({kind:'board'},false);return true;});
    button.title='Jira, Metrics, Traces, Environments and Log searches for this board';
    line.appendChild(button);line.appendChild(document.createTextNode(' Jira, Metrics, Traces, Environments and Log searches.'));
    return line;
  }
function boardForm(){
    var parsed=parseEditor(),raw=parsed.raw,doc=builderDocumentPage(raw),rows=[],missing=statusBoardMissing(raw);
    function note(parent,text){var p=document.createElement('p');p.className='fnote';p.textContent=text;parent.appendChild(p);return p;}
    function warningList(parent,list,label){
      if(!list.length)return;
      var ul=document.createElement('ul');ul.className='metrics-warnings board-warnings';ul.setAttribute('aria-label',label);
      list.forEach(function(text){var li=document.createElement('li');li.textContent=text;ul.appendChild(li);});parent.appendChild(ul);
    }
    var top={appendChild:function(node){rows.push(node);return node;}};
    // One status line after Make this a status board, until the source changes again.
    if(BOARD_READY_TEXT!=null && BOARD_READY_TEXT===session.text()){
      var ready=note(top,'Status board ready. Undo removes it.');ready.className+=' board-ready';ready.setAttribute('role','status');
    }
    if(missing.page || missing.tracking || missing.panel){
      var parts=[];if(missing.page)parts.push('a page wrapper');if(missing.tracking)parts.push('an empty tracking block');if(missing.panel)parts.push('a Live status panel');
      var blocked=missing.panel && !missing.hasDiagram?'Add a diagram first; the Live status panel sits beside a diagram.':'';
      note(top,(missing.page?'This bare diagram is not a status board yet. ':'This document is not a complete status board yet. ')+'Make this a status board adds '+
        (parts.length>1?parts.slice(0,-1).join(', ')+' and '+parts[parts.length-1]:parts[0])+' as one Undo step.'+(blocked?'':' The diagram stays intact.'));
      var make=actionButton('Make this a status board',function(){
        return commitCascade(function(next){return planMakeStatusBoard(session.text(),next);},{after:function(){
          BOARD_READY_TEXT=session.text();renderInspector();
          var jiraSection=Array.prototype.find.call(guide.querySelectorAll('details.board-section'),function(box){return box.getAttribute('data-board-section')==='jira';});
          var heading=jiraSection && jiraSection.querySelector('summary');if(heading)heading.focus();
        }});
      },'board-make');
      make.title='Adds what a status board needs; Undo removes it in one step.';rows.push(make);
      if(blocked){make.disabled=true;make.title=blocked;make.setAttribute('aria-describedby',prefix+'-board-blocked');var reason=note(top,blocked);reason.id=prefix+'-board-blocked';reason.className+=' board-blocked';}
    }
    if(!doc)return rows;
    note(top,'Saved in the page tracking block. Per-node tickets and metrics: Inspect → Tracking.');
    var warnings=statusBoardWarnings(raw,session.validate),telemetry=specObject(doc.page.tracking) && specObject(doc.page.tracking.telemetry)?doc.page.tracking.telemetry:{};
    warningList(top,warnings.board,'Status board warnings');
    function count(list){return list.length?list.length+(list.length===1?' warning':' warnings'):'';}
    /* Sections start closed so all five headers fit in a desktop Inspector without scrolling; a section
       with warnings starts open, and Metrics also starts open when the page has a telemetry block.
       Closed headers carry a short status. */
    function section(id,title,suffix,open){
      var box=document.createElement('details');box.className='board-section';box.setAttribute('data-board-section',id);
      var summary=document.createElement('summary');summary.textContent=title+(suffix?' · '+suffix:'');box.appendChild(summary);
      if(open){box.open=true;box.setAttribute('data-inspector-open','');}
      rows.push(box);return box;
    }
    var environmentIds=specObject(telemetry.environments)?Object.keys(telemetry.environments):[];
    var tracking=specObject(doc.page.tracking)?doc.page.tracking:{},jiraBlock=specObject(tracking.jira)?tracking.jira:{},jiraStatus=[];
    if(typeof jiraBlock.site==='string'){try{jiraStatus.push(new URL(jiraBlock.site).host);}catch(ex){}}
    jiraStatus=jiraStatus.concat(trackingEpics(doc.page));
    var scope=trackingGithubScope(doc.page),excluded=trackingExclusions(doc.page).length;
    if(scope.repos.length || scope.org)jiraStatus.push('GitHub scope');
    if(excluded)jiraStatus.push(excluded+' excluded');
    var dependencyCount=trackingDependencies(doc.page).length;
    if(dependencyCount)jiraStatus.push(dependencyCount+(dependencyCount===1?' dependency':' dependencies'));
    var hasTelemetry=Object.prototype.hasOwnProperty.call(tracking,'telemetry');
    var jira=section('jira','Jira',count(warnings.jira) || jiraStatus.join(' · ') || 'Not set',warnings.jira.length>0);
    var metrics=section('metrics','Metrics',count(warnings.metrics) || (!hasTelemetry?(statusBoardHasBindings(raw)?'No page settings':'Not set'):telemetry.enabled===false?'Off':''),hasTelemetry || warnings.metrics.length>0);
    // #1239: the header names how many connections readers can choose, or that the board inherits them.
    var traceState=telemetryTraceConnectionState(raw,companyTraceProfiles()),traceCount=Object.keys(traceState.resolved).length;
    // It names what readers get: the resolver's answer, never the number of company profiles.
    var traceStatus=!traceState.enabled && (traceState.present || traceState.companyIds.length)?'Off':
      traceState.present?(traceCount?traceCount+(traceCount===1?' connection':' connections'):'None'):
      traceCount?'Inherits '+traceCount+(traceCount===1?' company profile':' company profiles'):
      traceState.companyIds.length?(traceState.usesTraces?'None':'Not used (no traces)'):'Not set';
    var traces=section('traces','Traces',count(warnings.traces) || traceStatus,warnings.traces.length>0);
    var environments=section('environments','Environments',count(warnings.environments) || environmentIds.join(', '),warnings.environments.length>0);
    var lookupSet=specObject(telemetry.lookups)?Object.keys(telemetry.lookups).length:0;
    var lookups=section('lookups','Log searches',count(warnings.lookups) || (!Object.prototype.hasOwnProperty.call(telemetry,'lookups')?'Not set':lookupSet?lookupSet+(lookupSet===1?' search':' searches'):'Typed query only'),warnings.lookups.length>0);
    pageTrackingControls(doc.page,jira);
    jiraDependencyControls(doc.page,jira,warnings.jira);
    warningList(jira,warnings.jira,'Jira warnings');
    endToEndControl(metrics,tracking,warnings.metrics,telemetry.enabled===false?'No effect until metrics are on: Allow metrics is off.':
      !hasTelemetry && !statusBoardHasBindings(raw)?'No effect until metrics are on: no node or connection on this board has metrics yet.':'');
    // The end-to-end warning sits next to its checkbox, not again in the section list.
    var metricsForm=metricsSettingsControls(environments,warnings.metrics.filter(function(text){return !/^tracking\.endToEndMetrics:/.test(text);}),warnings.environments);if(metricsForm)metrics.appendChild(metricsForm);
    warningList(environments,warnings.environments,'Environments warnings');
    var tracesForm=traceConnectionsControls(warnings.traces);if(tracesForm)traces.appendChild(tracesForm);
    warningList(traces,warnings.traces,'Traces warnings');
    var lookupsForm=logSearchesControls(warnings.lookups);if(lookupsForm)lookups.appendChild(lookupsForm);
    return rows;
  }

function documentForm(){
    var parsed=parseEditor(),doc=builderDocumentPage(parsed.raw),rows=[];
    function note(text){var p=document.createElement('p');p.className='fnote';p.textContent=text;return p;}
    if(!doc){
      rows.push(note('This is a bare diagram. Add a page wrapper to give it a title, saved appearance and source document. The diagram stays intact.'));
      rows.push(boardSettingsLink());
      return rows;
    }
    function setting(key,value){return commitCascade(function(raw){return planDocumentSetting(session.text(),raw,key,value);},{after:refreshFormSoon});}
    function source(key,value){return commitCascade(function(raw){return planDocumentSource(session.text(),raw,key,value);},{after:refreshFormSoon});}
    var val=doc.page;
    var links=val.documentLinks || {};
    function linkSetting(key,value){
      var next=Object.assign({},links);if(value==null)delete next[key];else next[key]=value;
      if(key==='claudeUrl'){var artifact=claudeArtifact(value);if(artifact)next.claudeArtifactId=artifact.id;else delete next.claudeArtifactId;}
      return setting('documentLinks',Object.keys(next).length?next:null);
    }
    var identity=textControl(val.canon && val.canon.id || links.id,function(v){return linkSetting('id',v);},{placeholder:'existing_diagram_id'});
    identity.disabled=!!(val.canon && val.canon.id);rows.push(frow('Diagram ID',identity));
    rows.push(frow('Claude artifact share URL',textControl(links.claudeUrl,function(v){return linkSetting('claudeUrl',v);},{placeholder:'https://claude.ai/artifact/…'})));
    rows.push(note('Use the existing diagram ID. This does not add the document to Canon. Paste the Claude artifact share URL once; the URL and artifact ID are saved with the document.'));

    rows.push(boardSettingsLink());
    rows.push(frow('Document title',textControl(val.title,function(v){return setting('title',v);},{placeholder:'Untitled story'})));
    rows.push(frow('Description',textControl(val.description,function(v){return setting('description',v);},{placeholder:'One line shown on library cards'})));
    var tagText=Array.isArray(val.tags)?val.tags.join(', '):val.tags;
    rows.push(frow('Tags',textControl(tagText,function(v){
      // Comma-separated in the form; stored as a lowercase list.
      var tags=v==null?[]:v.split(',').map(function(tag){return tag.trim().toLowerCase();}).filter(Boolean);
      return setting('tags',tags.length?tags:null);
    },{placeholder:'payments, onboarding'})));
    rows.push(note('Description and tags appear on published library cards and are matched by Search diagrams. Tags are comma-separated: lowercase letters, numbers and hyphens.'));
    var skin=selectControl(SELECTABLE_SKINS.concat(val.skin && SELECTABLE_SKINS.indexOf(val.skin)<0?[val.skin]:[]),val.skin || '',function(v){return setting('skin',v);},true);
    Array.from(skin.options).forEach(function(option){if(option.value)option.textContent=skinLabel(option.value);});
    skin.options[0].textContent='Default ('+DEFAULT_SKIN+')';skin.setAttribute('aria-label','Saved default skin');
    rows.push(frow('Saved default skin',skin));
    rows.push(note('Saved in JSON and used when readers open the document. Canvas appearance only changes your preview; “Use document default” previews this saved choice. A hosting site may choose its own skin.'));
    var heading=document.createElement('b');heading.className='document-source-heading';heading.textContent='Source document (optional)';rows.push(heading);
    var provenance=specObject(val.generatedFrom)?val.generatedFrom:{};
    rows.push(frow('Source URL',textControl(provenance.url,function(v){return source('url',v);},{placeholder:'https://…'})));
    [['label','Source description','Design document'],['version','Source version','Optional revision'],['at','Source date','Optional date or timestamp']].forEach(function(field){
      var input=textControl(provenance[field[0]],function(v){return source(field[0],v);},{placeholder:field[2]});
      input.disabled=typeof provenance.url!=='string';rows.push(frow(field[1],input));
    });
    rows.push(note('Shown beneath the title as “Generated from”. Add the URL first; clearing it removes the source line. Each edit can be undone.'));
    var advanced=document.createElement('details');advanced.className='document-advanced';advanced.open=OPEN_DOCUMENT_ADVANCED;
    listen(advanced,'toggle',function(ev){if(ev.target===advanced && guide.contains(advanced))OPEN_DOCUMENT_ADVANCED=advanced.open;});
    var summary=document.createElement('summary');summary.textContent='Advanced: reader tour and compatibility';advanced.appendChild(summary);
    var tour=textControl(val.tour==null?'':JSON.stringify(val.tour,null,2),function(v){
      var value=null;
      if(v!=null){try{value=JSON.parse(v);}catch(ex){formError('Reader tour: not valid JSON ('+ex.message+')');return false;}}
      return setting('tour',value);
    },{textarea:true,placeholder:'Leave empty to use the built-in reader tour'});
    tour.rows=6;tour.setAttribute('aria-label','Reader tour JSON');advanced.appendChild(frowBlock('Reader tour JSON',tour));
    advanced.appendChild(note('A custom tour replaces the built-in tour for readers; it does not run in the editing workspace. Invalid configurations stay here for correction. Clear the field to restore the built-in tour.'));
    var docs=document.createElement('a');docs.href=/*@company:repository*/'https://github.com/reghartner/design-viz/blob/main/docs/tour.md';docs.target='_blank';docs.rel='noopener noreferrer';docs.textContent='Reader tour authoring guide ↗';advanced.appendChild(docs);
    if(typeof FlowviewCompatibility!=='undefined'){
      var compatibility=FlowviewCompatibility.check(parsed.raw),metadata=specObject(val.flowview)?val.flowview:{};
      advanced.appendChild(note('Compatibility: '+compatibility.status+' · Runtime '+compatibility.runtimeVersion+' (contract '+FlowviewCompatibility.contract+'). Document contract: '+(val.contract==null?'default':String(val.contract))+'.'));
      advanced.appendChild(note('Required runtime: '+(compatibility.minVersion || 'not declared')+' · Authored with: '+(metadata.authoredWith || 'not stamped')+'.'));
      var required=FlowviewCompatibility.detect(parsed.raw).concat(Array.isArray(metadata.features)?metadata.features:[]).filter(function(value,index,list){return list.indexOf(value)===index;});
      advanced.appendChild(note('Required features: '+(required.join(', ') || 'none')+'.'));
      compatibility.messages.forEach(function(message){advanced.appendChild(note(message));});
      advanced.appendChild(note('Compatibility metadata is managed by Save and Export. Declared requirements are preserved.'));
    }
    rows.push(advanced);
    return rows;
  }

function sectionForm(val, ctx){
    ensureAccentDatalist();
    var target=session.target;
    function identity(key,value){return commitCascade(function(raw){return planSetSectionIdentity(session.text(),raw,target.section,key,value);});}
    var routingRows=[];
    if(ctx.diagram){
      /* #1216 (Chuck, option B): lane routing is no longer offered. A diagram that has it shows it, only to
         switch it off (routing is removed); there is no control otherwise. */
      if(ctx.diagram.routing==='lanes'){
        var routing=selectControl(['lanes','curves'],'lanes',function(value){
          return commitCascade(function(raw){
            var got=builderDiagram(session.text(),raw,target.section);
            return got.error?got:planSetField(session.text(),raw,got.path,'routing',value==='lanes'?JSON.stringify('lanes'):null);
          },{after:refreshFormSoon});
        });
        routing.setAttribute('aria-label','Edge routing');
        Array.prototype.forEach.call(routing.options,function(option){
          if(option.value==='curves')option.textContent='Curves';
          if(option.value==='lanes')option.textContent='Lanes (no longer offered)';
        });
        var help=document.createElement('p');help.className='fnote';
        help.textContent='This diagram still draws lane routes. Lanes are no longer offered: switch to Curves; it cannot be turned back on here.';
        routingRows.push(frow('Edge routing',routing),help);
      }
      routingRows.push(storyTimeGroup(ctx.diagram,target));
    }
    if(builderTargetPath(parseEditor().raw,target).length===0)return routingRows;
    return [
      frow('heading', textControl(val.heading, function(v){ return identity('heading',v); })),
      frow('Initially collapse prose',checkboxControl(val.collapsed,function(on){return commitSimple('collapsed',on?'true':null);})),
    ].concat(sectionProseActions(val,target),routingRows,[
      frowBlock('Contract blocks',contractManager(target.section,val)),
      frow('Stable section ID',textControl(val.id,function(v){return identity('id',v);},{placeholder:'optional stable-section-id'})),
      frow('Detail only',checkboxControl(val.detailOnly,function(on){return commitSimple('detailOnly',on?'true':null);})),
      frow('accent', textControl(val.accent, function(v){ return commitSimple('accent', v == null ? null : JSON.stringify(v)); },
        {list: accentListId, placeholder: 'token or #hex'})),
      frow('source', textControl(val.source, function(v){ return commitSimple('source', v == null ? null : JSON.stringify(v)); }, {placeholder: 'permalink URL'}))
    ]);
  }

function focusProse(){
    if(disposed || !session.target || (session.target.kind!=='para' && session.target.kind!=='bullet'))return;
    if(opts.preview.editProse){opts.preview.editProse(session.target);return;}
    var input=guide.querySelector('.prose-editor textarea');
    if(input){input.focus({preventScroll:true});input.select();}
  }
function sectionProseActions(val,target){
    var actions=document.createElement('div');actions.className='prose-toolbar';
    [['Add an introduction','para',!val.text || Array.isArray(val.text) && !val.text.length],
      ['Add first point','bullet',!val.bullets || !val.bullets.length]].forEach(function(entry){
      if(!entry[2])return;
      actions.appendChild(actionButton(entry[0],function(){
        return commitCascade(function(raw){return planAddProse(session.text(),raw,target.section,entry[1]);},
          {after:function(plan){
            var next={kind:plan.kind,section:target.section,index:plan.index};
            selectTarget(Object.assign({},next,{el:findTargetEl(next)}),false,true);
            if(opts.preview.revealProse)opts.preview.revealProse(next);
            focusProse();
          }});
      }));
    });
    return actions.children.length?[frowBlock('Section prose',actions)]:[];
  }
function sectionNotesForm(val,ctx){
    var help=document.createElement('p');help.className='fnote';
    help.textContent='Double-click a paragraph or bullet to type directly with live Markdown, or select it to edit in Inspect. Delete Section notes removes only the text and bullets; the section, diagram and layouts stay in place. Use × on the notes window to hide it temporarily.';
    return exploreTextSizeRows('prose',ctx.diagram).concat([help],sectionProseActions(val,session.target));
  }
function proseControl(value,commit,options){
    options=options || {};
    var key=targetIdentity();if(proseDraft.key!==key)proseDraft={key:key,fields:Object.create(null)};
    var fieldKey=options.key || 'prose';
    var draft=proseDraft.fields[fieldKey] || (proseDraft.fields[fieldKey]={url:''});
    var wrap=document.createElement('div');wrap.className='prose-editor';
    var input=textControl(value,function(v){var ok=commit(v);if(ok)refreshFormSoon();return ok;},{textarea:true,placeholder:options.placeholder});
    if(draft.text===input.value && Number.isInteger(draft.start))input.setSelectionRange(draft.start,draft.end);
    function remember(){draft.text=input.value;draft.start=input.selectionStart;draft.end=input.selectionEnd;}
    ['select','keyup','mouseup','blur'].forEach(function(event){listen(input,event,remember);});
    input.setAttribute('aria-label',options.label || 'Prose text');
    var toolbar=document.createElement('div');toolbar.className='prose-toolbar';toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Text formatting');
    function insert(kind,url){
      var edit=proseFormatEdit(input.value,input.selectionStart,input.selectionEnd,kind,url);
      if(edit.error){formError(edit.error);return;}
      input.value=edit.text;input.focus({preventScroll:true});input.setSelectionRange(edit.start,edit.end);
      remember();
      input.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function button(label,kind,url){
      var b=actionButton(label,function(){insert(kind,url && url.value.trim());});
      listen(b,'mousedown',function(event){event.preventDefault();});return b;
    }
    [['Bold','bold'],['Italic','italic'],['Code','code'],['Code block','block']].forEach(function(pair){toolbar.appendChild(button(pair[0],pair[1]));});
    wrap.appendChild(toolbar);wrap.appendChild(input);
    var link=document.createElement('div');link.className='prose-link';
    var url=document.createElement('input');url.type='url';url.className='fctl';url.placeholder='https://…';url.setAttribute('aria-label','Formatting link URL');
    url.value=draft.url;listen(url,'input',function(){draft.url=url.value;});
    link.appendChild(url);link.appendChild(button('Insert link','link',url));wrap.appendChild(link);
    var hint=document.createElement('p');hint.className='fnote';
    hint.textContent='Markdown: **bold**, *italic*, `code`, fenced code blocks, bullet lists (-, *, + at line start), and [links](https://…).';
    wrap.appendChild(hint);
    return wrap;
  }

function bulletForm(val, ctx){
    var isObj = val != null && typeof val === 'object';
    var target=Object.assign({},session.target),snapshot=parseEditor(),rec=specSectionPaths(snapshot.raw)[target.section];
    var tree=specValueAt(snapshot.raw,rec.section.concat(['bullets'])),expected=JSON.stringify(tree);
    var rows = [
      frowBlock('text', proseControl(isObj ? val.text : val, function(v){
        var s = JSON.stringify(v == null ? '' : v);
        return isObj ? commitSimple('text', s) : commitValue(s);
      }))
    ];
    var actions=actionGroup('Point structure','prose-toolbar');
    var indices=builderBulletIndices(target),path=builderTargetPath(snapshot.raw,target),siblings=specValueAt(snapshot.raw,path.slice(0,-1)),index=indices[indices.length-1];
    [['Add sibling','sibling'],['Add subpoint','child'],['Indent','indent'],['Outdent','outdent'],['Move point up','up'],['Move point down','down']].forEach(function(pair){
      var button=actionButton(pair[0],function(){
        return commitCascade(function(raw){return planBulletStructure(session.text(),raw,target,pair[1],expected);},
          {after:function(plan){selectTarget(Object.assign({},plan.target,{el:findTargetEl(plan.target)}),false,true);if(pair[1]==='sibling' || pair[1]==='child')focusProse();}});
      });
      button.disabled=(pair[1]==='indent' || pair[1]==='up') && index===0 || pair[1]==='outdent' && indices.length===1 || pair[1]==='down' && index===siblings.length-1;
      actions.appendChild(button);
    });rows.unshift(actions);
    rows.push(visibilityControl(val,ctx));
    return rows;
  }

function paraForm(val, ctx){
    var target=Object.assign({},session.target),snapshot=parseEditor(),rec=specSectionPaths(snapshot.raw)[target.section];
    var value=specValueAt(snapshot.raw,rec.section.concat(['text'])),expected=JSON.stringify(value);
    var count=typeof value==='string'?1:value.length,actions=document.createElement('div');
    actions.className='prose-toolbar';actions.setAttribute('role','group');actions.setAttribute('aria-label','Paragraph actions');
    [['Add paragraph before','before'],['Add paragraph after','after'],['Move paragraph up','up'],['Move paragraph down','down']].forEach(function(pair){
      var button=actionButton(pair[0],function(){
        return commitCascade(function(raw){return planParagraphStructure(session.text(),raw,target,pair[1],expected);},
          {after:function(plan){selectTarget(Object.assign({},plan.target,{el:findTargetEl(plan.target)}),false,true);if(pair[1]==='before' || pair[1]==='after')focusProse();}});
      });
      button.disabled=pair[1]==='up' && target.index===0 || pair[1]==='down' && target.index===count-1;
      actions.appendChild(button);
    });
    return [actions,
      frowBlock('text', proseControl(val, function(v){
        return commitValue(JSON.stringify(v == null ? '' : v));
      }))
    ];
  }

/* A grid row (#1304) edits one cell per column instead of v and g. A cell that was a number stays a
   number when the new text is numeric; other cells are text. An emptied cell is removed. */
function contractGridCellRows(val){
    var t=Object.assign({},session.target),snapshot=parseEditor(),blockPath=snapshot.error?null:builderTargetPath(snapshot.raw,{kind:'contract',section:t.section,card:t.card});
    var block=blockPath && specValueAt(snapshot.raw,blockPath);
    if(!specObject(block) || !Array.isArray(block.columns))return null;
    var cells=specObject(val.cells)?val.cells:{};
    return contractGridColumns(block).map(function(col){
      var had=Object.prototype.hasOwnProperty.call(cells,col.id),prior=had?cells[col.id]:undefined;
      var input=textControl(had?contractGridCellText(prior):'',function(v){
        var value=v==null?null:typeof prior==='number' && isFinite(Number(v))?Number(v):v;
        return commitGrid({op:'cell',column:col.id,value:value},t);
      },{placeholder:'—'});
      input.setAttribute('aria-label',col.label || col.id);
      return frow(col.label || col.id,input);
    });
  }
function crowForm(val, ctx){
    var cellRows=contractGridCellRows(val);
    return [
      frow('k', textControl(val.k, function(v){
        if (v == null){ formError('a contract row needs k — the field name'); return false; }
        return commitSimple('k', JSON.stringify(v));
      }, {required: 'a contract row needs k — the field name'}))
    ].concat(cellRows || [
      frow('v', textControl(val.v, function(v){ return commitSimple('v', v == null ? null : JSON.stringify(v)); })),
      frowBlock('g', proseControl(val.g, function(v){ return commitSimple('g', v == null ? null : JSON.stringify(v)); }))
    ],[
      frow('hot', checkboxControl(val.hot, function(on){ return commitSimple('hot', on ? 'true' : null); })),
      frow('delta', selectControl(['added', 'removed', 'changed'], val.delta, function(v){
        return commitSimple('delta', v == null ? null : JSON.stringify(v));
      }, true)),
      frow('link', textControl(val.link, function(v){ return commitSimple('link', v == null ? null : JSON.stringify(v)); }, {placeholder: 'permalink URL'})),
      visibilityControl(val,ctx)
    ]);
  }

function tabForm(val, ctx){
    var t = session.target;
    return [
      frow('label', textControl(val.label, function(v){
        if (v == null){ formError('a tab needs a label'); return false; }
        /* capture BEFORE the commit whether this tab is the shown one —
           only then may the rename re-activate it (the engine restores
           the active tab by LABEL slug, so renaming the shown tab makes
           the re-render fall back to the first tab; a tab that was not
           shown must stay not shown) */
        var before = findTargetEl(t);
        var wasActive = !!(before && before.getAttribute('aria-selected') === 'true');
        var ok = commitSimple('label', JSON.stringify(v));
        if (ok && wasActive){
          var btn = findTargetEl(t);
          if (btn && btn.getAttribute('aria-selected') !== 'true') btn.click();
        }
        return ok;
      }, {required: 'a tab needs a label'})),
      frow('highlight', textControl(val.highlight === true ? 'true' : val.highlight, function(v){
        if (v == null) return commitSimple('highlight', null);
        return commitSimple('highlight', v === 'true' ? 'true' : JSON.stringify(v));
      }, {list: accentListId, placeholder: 'true, token, or #hex'}))
    ];
  }

function renderExtractionPreview(multiSel){
    var snapshot=parseEditor();
    if(snapshot.error){formError(snapshot.error);return;}
    var selected=multiSel.map(function(t){return {kind:t.kind,section:t.section,id:t.id};});
    var extractionContext=session.topologyContext(),extractionContextKey=JSON.stringify(extractionContext);
    var identity=multiIdentity(selected),previous=beginForm('extraction:'+identity),lifetime=formLife;
    var draft=null,draftKey=null,downloadedKey=null,downloadReleases=[],stale=false;
    var panel=document.createElement('div');panel.className='extraction-preview';guide.appendChild(panel);
    // #1318: a class on the Workbench canvas while the preview is mounted, instead of :has(.extraction-preview) on <body>.
    var extractionCanvas=guide.closest && guide.closest('.workspace-canvas');
    if(extractionCanvas && extractionCanvas.classList){extractionCanvas.classList.add('workspace-extraction-preview');formLife.own(function(){extractionCanvas.classList.remove('workspace-extraction-preview');});}
    var heading=document.createElement('h3');heading.textContent='Create an independent domain';panel.appendChild(heading);
    function paragraph(text,cls){var p=document.createElement('p');p.className=cls || '';p.textContent=text;panel.appendChild(p);return p;}
    paragraph('Move '+selected.length+' selected nodes into their own diagram. The child starts with no steps; author its sequence independently.','extraction-intro');
    var actions=actionGroup('Extraction actions','igroup-actions extraction-actions');panel.appendChild(actions);
    var form=document.createElement('div');form.className='iform';panel.appendChild(form);
    function field(label,value,placeholder,container){
      var input=document.createElement('input');input.type='text';input.className='fctl';input.value=value || '';
      if(placeholder)input.placeholder=placeholder;
      (container || form).appendChild(frow(label,input));listen(input,'input',updatePreview);listen(input,'change',updatePreview);return input;
    }
    var title=field('Domain title','New domain');
    var mode=document.createElement('select');mode.className='fctl';
    // #1448: a claude.ai artifact cannot download the separate destination, so it offers Local zoom only.
    var separate=!(typeof workbenchArtifactHost==='function' && workbenchArtifactHost(document));
    [['local','Local zoom']].concat(separate?[['external','Separate document']]:[]).forEach(function(choice){
      var option=document.createElement('option');option.value=choice[0];option.textContent=choice[1];mode.appendChild(option);
    });
    mode.value='local';form.appendChild(frow('Destination',mode));listen(mode,'change',updatePreview);
    var destination=document.createElement('div');destination.className='extraction-destination';form.appendChild(destination);
    var siteBaseUrl=field('Internal site base URL','','https://example.com/view.html',destination);
    var claudeUrl=field('Claude artifact URL','','https://claude.ai/artifact/…',destination);
    var spec=field('Spec ID','','Required approved diagram ID',destination);
    var revision=field('Revision','','Optional with a spec ID',destination);
    var section=field('Section ID','','With a spec ID; leave empty to generate',destination);
    var destinationHelp=document.createElement('p');destinationHelp.className='extraction-help';
    destinationHelp.textContent='Provide an approved spec ID and any known site base or Claude artifact URL. The current host opens its own destination; unavailable targets offer explicit alternatives. Download this JSON, then save or publish it at that destination. Apply adds the parent handoff; it does not publish the child.';
    destination.appendChild(destinationHelp);
    var localHelp=paragraph('Local zoom adds a focused detail section in this document. Parent playback does not drive the child.','extraction-help');
    var error=document.createElement('div');error.className='gerr ierr';error.hidden=true;error.setAttribute('role','alert');panel.appendChild(error);
    var report=document.createElement('section');report.className='extraction-report';report.setAttribute('aria-label','Extraction preview');panel.appendChild(report);
    var status=paragraph('','extraction-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    var download=actionButton('Download destination JSON',function(){
      if(!ready())return;
      if(!opts.download){showError('Download is unavailable in this editor. The source is unchanged.');return;}
      try{
        var release=opts.download(specFileName(draft.plan.childSpec),draft.childText,'application/json');
        if(typeof release!=='function')throw new Error('The download could not be started.');
        downloadReleases.push(release);downloadedKey=draftKey;apply.disabled=false;
        status.textContent='Download requested. Save or publish this destination separately, then apply the parent handoff.';
      }catch(ex){showError('Download failed: '+(ex.message || String(ex)));}
    });
    actions.appendChild(download);
    var apply=actionButton('Apply extraction',function(){
      if(!ready())return;
      if(mode.value==='external' && downloadedKey!==draftKey){showError('Download the current destination JSON before applying its handoff.');return;}
      applyPlan(draft.plan,{after:function(plan){
        if(opts.selection.clear)opts.selection.clear();
        session.target={kind:'node',section:plan.section,id:plan.id};session.insertSection=plan.section;
        rehighlight();renderInspector();
      }},snapshot);
    },'extraction-apply');
    actions.appendChild(apply);
    function cancel(){
      var current=opts.selection.current?opts.selection.current():selected;
      if(current && current.length>1)renderMultiInspector(current);
      else if(session.target)renderInspector();else retire();
    }
    actions.appendChild(actionButton('Cancel',cancel));
    listen(panel,'keydown',function(ev){if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();cancel();}});
    function releaseDownloads(){downloadReleases.splice(0).forEach(function(release){release();});}
    lifetime.own(releaseDownloads);
    function showError(message){error.textContent=message || '';error.hidden=!message;}
    function options(){
      var out={title:title.value.trim(),mode:mode.value};
      if(out.mode==='external'){
        out.handoff={};[['siteBaseUrl',siteBaseUrl],['claudeUrl',claudeUrl],['spec',spec],['revision',revision],['section',section]].forEach(function(pair){
          var value=pair[1].value.trim();if(value)out.handoff[pair[0]]=value;
        });
      }
      return out;
    }
    function current(){
      var now=parseEditor(),targets=opts.selection.current?opts.selection.current():multiSel;
      return !stale && lifetime.alive() && now.project===snapshot.project && now.text===snapshot.text && JSON.stringify(session.topologyContext())===extractionContextKey && multiIdentity(targets || [])===identity;
    }
    function invalidate(){
      stale=true;draft=null;downloadedKey=null;releaseDownloads();apply.disabled=true;download.disabled=true;
      showError('Source or selection changed. Cancel this preview and select the nodes again.');status.textContent='';
    }
    invalidateExtraction=invalidate;
    function ready(){
      if(!current()){invalidate();return false;}
      if(JSON.stringify(options())!==draftKey){updatePreview();showError('Settings changed. Review the updated preview before continuing.');return false;}
      if(draft)showError('');return !!draft;
    }
    function reportList(label,items){
      if(!items || !items.length)return;
      var heading=document.createElement('h4');heading.textContent=label+' ('+items.length+')';report.appendChild(heading);
      var list=document.createElement('ul');items.forEach(function(item){var li=document.createElement('li');li.textContent=item;list.appendChild(li);});report.appendChild(list);
    }
    function updatePreview(){
      if(!current()){invalidate();return;}
      var config=options(),key=JSON.stringify(config),external=config.mode==='external';
      destination.hidden=!external;localHelp.hidden=external;download.hidden=!external;
      if(key===draftKey)return;
      releaseDownloads();downloadedKey=null;draftKey=key;draft=null;apply.disabled=true;download.disabled=true;status.textContent='';report.innerHTML='';
      if(!config.title){showError('Give the domain a title.');return;}
      var plan=planExtractIndependentDiagram(snapshot.text,snapshot.raw,selected[0].section,selected.map(function(t){return t.id;}),config,session.validate,extractionContext);
      if(plan.error){showError(plan.error);return;}
      showError('');draft={plan:plan,childText:JSON.stringify(plan.childSpec,null,2)+'\n'};
      var summary=document.createElement('p');summary.className='extraction-summary';
      summary.textContent=plan.report.movedNodes+' nodes · '+plan.report.internalEdges+' internal '+(plan.report.internalEdges===1?'edge':'edges')+' · 0 child steps';report.appendChild(summary);
      var location=document.createElement('p');location.className='extraction-help';location.textContent='Destination section: '+plan.sectionId;report.appendChild(location);
      reportList('Affected parent steps',plan.report.affectedSteps);
      reportList('Boundary links',plan.report.boundaryEdges);
      reportList('References',plan.report.references);
      reportList('Changes to review',plan.report.notes);
      download.disabled=false;apply.disabled=external;
      status.textContent=external?'Download the destination before replacing the selected nodes with a handoff.':'Ready to apply. This creates one Undo action.';
    }
    updatePreview();finishForm(previous);title.focus({preventScroll:true});
  }

  function topologyExportForm(multiSel){
    var snapshot=parseEditor(),context=session.topologyContext(),identity=multiIdentity(multiSel),lifetime=formLife;
    var targets=multiSel.map(function(t){return {kind:t.kind,section:t.section,id:t.id,index:t.index,key:t.key};});
    var box=document.createElement('fieldset');box.className='topology-export-form';
    var legend=document.createElement('legend');legend.textContent='Shared topology export';box.appendChild(legend);
    var summary=document.createElement('p');summary.className='fnote';box.appendChild(summary);
    var selected=snapshot.error?{error:snapshot.error}:topologyExportSelection(snapshot.text,snapshot.raw,targets,context);
    summary.textContent='Nodes: '+targets.filter(function(t){return t.kind==='node';}).map(function(t){return t.id;}).join(', ')+
      ' · Connections: '+(targets.filter(function(t){return t.kind==='edge';}).map(function(t){return t.key || 'connection '+(t.index+1);}).join(', ') || 'none');
    var status=document.createElement('p');status.className='fnote';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    if(selected.error){status.textContent=selected.error;box.appendChild(status);return box;}
    var choose=document.createElement('select');choose.className='fctl';choose.setAttribute('aria-label','Topology export');
    var fresh=document.createElement('option');fresh.value='';fresh.textContent='Create new export';choose.appendChild(fresh);
    var declarations=selected.diagram.topologyExports || {};
    Object.keys(declarations).forEach(function(key){var option=document.createElement('option');option.value=key;option.textContent=key;choose.appendChild(option);});
    var name=document.createElement('input');name.className='fctl';name.type='text';name.setAttribute('aria-label','Export name');name.placeholder='e.g. notification-channels';name.autocomplete='off';
    var existing=document.createElement('p');existing.className='fnote';
    box.appendChild(frow('Export',choose));box.appendChild(frow('Name',name));box.appendChild(existing);
    var actions=actionGroup('Topology export actions','inspector-actions');
    var save=actionButton('Create export',function(){commit(false);});
    var remove=actionButton('Remove export',function(){commit(true);},'bdanger');
    actions.appendChild(save);actions.appendChild(remove);box.appendChild(actions);box.appendChild(status);
    function current(){
      var now=parseEditor(),live=opts.selection.current?opts.selection.current():multiSel;
      return lifetime.alive() && now.text===snapshot.text && now.project===snapshot.project &&
        multiIdentity(live)===identity && JSON.stringify(session.topologyContext())===JSON.stringify(context);
    }
    function plan(removing){
      if(!current())return {error:'Source, project, or selection changed. Reselect the topology.'};
      if(snapshot.renderedText!=null && snapshot.renderedText!==snapshot.text)return {error:'Render the current source before exporting selected topology.'};
      return planTopologyExport(snapshot.text,snapshot.raw,targets,{action:removing?'remove':choose.value?'update':'create',existingName:choose.value,name:name.value},context);
    }
    function refresh(){
      var draft=plan(false);save.disabled=!!draft.error;remove.disabled=!choose.value || !!plan(true).error;
      status.textContent=draft.error || (choose.value?'Update replaces this export’s membership with the selection; changing the name renames it.':'Creates a reusable declaration from this selection.');
    }
    function commit(removing){var draft=plan(removing);if(draft.error){status.textContent=draft.error;refresh();return;}applyPlan(draft,null,snapshot);}
    listen(name,'input',refresh);
    listen(choose,'change',function(){
      name.value=choose.value;save.textContent=choose.value?'Update export':'Create export';remove.hidden=!choose.value;
      var exp=declarations[choose.value];existing.textContent=exp?'Existing membership — Nodes: '+exp.nodes.join(', ')+' · Connections: '+(exp.edges.join(', ') || 'none')+'. Removing deletes only this declaration.':'';refresh();
    });
    // The source input invalidates held controls immediately, even before render.
    invalidateTopologyExport=refresh;
    remove.hidden=true;refresh();return box;
  }

function renderMultiInspector(multiSel){
    if(disposed)return;
    cancelRefresh();
    function applyBulkField(key,value){return applyPlan(planBulkSetField(session.text(),multiSel,key,value));}
    if (!guide || multiSel.length < 2) return;
    var previous=beginForm(multiIdentity(multiSel));
    var homogeneous=multiSel.every(function(t){return t.kind===multiSel[0].kind;}),kind=homogeneous?multiSel[0].kind:multiSel.every(function(t){return t.kind==='node' || t.kind==='panel';})?'object':'topology item';
    var head = document.createElement('b');
    head.textContent = multiSel.length + ' ' + kind + 's selected';
    guide.appendChild(head);
    var p = document.createElement('span');
    p.className = 'gpath';
    p.textContent = 'shift-click adds/removes · Esc clears';
    guide.appendChild(p);
    var err = document.createElement('div');
    err.className = 'gerr ierr'; err.hidden = true;
    guide.appendChild(err);
    if(opts.spatialActions)opts.spatialActions(guide,formLife);
    var exportForm=multiSel.every(function(t){return t.kind==='node' || t.kind==='edge';})?topologyExportForm(multiSel):null;
    if(!homogeneous){
      if(exportForm)guide.appendChild(exportForm);else{var summary=document.createElement('p');summary.textContent=multiSel.map(function(t){return t.kind+': '+(t.id || t.index);}).join(' · ');guide.appendChild(summary);}
      if(multiSel.every(function(t){return t.kind==='node' || t.kind==='edge';})){
        var mixedActions=actionGroup('Selected topology item actions','inspector-actions');
        mixedActions.appendChild(clearCustomEdgesAction({targets:multiSel},function(){renderMultiInspector(multiSel);}));guide.appendChild(mixedActions);
      }
      finishForm(previous);return;
    }
    var form = document.createElement('div');
    form.className = 'iform';
    var multiTopologyContext=session.topologyContext(),multiTopologyKey=JSON.stringify(multiTopologyContext),includesImported=false;
    if(kind==='node'){
      var ownershipSnapshot=parseEditor(),ownership=!ownershipSnapshot.error && builderNodeArrangementTargets(ownershipSnapshot.text,ownershipSnapshot.raw,multiSel,multiTopologyContext);
      var ownershipDiagram=!ownershipSnapshot.error && builderDiagram(ownershipSnapshot.text,ownershipSnapshot.raw,multiSel[0].section);
      includesImported=!!(ownership && !ownership.error && ownership.records.some(function(record){return !record.local;})) ||
        !!(ownershipDiagram && !ownershipDiagram.error && multiSel.some(function(t){return !Object.prototype.hasOwnProperty.call(ownershipDiagram.d.nodes || {},t.id);}));
      if(includesImported){var importedNote=document.createElement('p');importedNote.className='fnote';importedNote.textContent='Imported node structure stays provider-owned. Alignment saves only this consumer’s node arrangement.';form.appendChild(importedNote);}
    }
    /* every control writes the SAME value to every selected element;
       an empty value removes the field from all of them */
    if (kind === 'node' && !includesImported){
      var parsed = parseEditor();
      var values = [], diagrams = [], nodeIcons = [];
      if (!parsed.error) multiSel.forEach(function(t){
        var got = builderDiagram(session.text(), parsed.raw, t.section);
        if (!got.error){
          diagrams.push(got.d);
          values.push(((got.d.nodes || {})[t.id] || {}).group || '');
          nodeIcons.push(((got.d.nodes || {})[t.id] || {}).icon || '');
        }
      });
      ensureGroupDatalist(diagrams);
      var mixed = values.some(function(v){ return v !== values[0]; });
      form.appendChild(frow('Group', groupControl(mixed ? null : values[0], function(v){
        return commitGroup(function(raw){ return planBulkSetGroup(session.text(), raw, multiSel, v); });
      }, {placeholder: mixed ? 'mixed — empty removes' : 'group key — empty removes', commitUnchanged: mixed})));
      var mixedIcons=nodeIcons.some(function(icon){return icon!==nodeIcons[0];});
      var bulkIcon=selectControl(
        ICON_SET, mixedIcons?'':nodeIcons[0], function(v){
        return applyBulkField('icon', v == null ? null : JSON.stringify(v));
      }, true,true);
      bulkIcon.setAttribute('data-icon-default-label','Use default icons');
      if(mixedIcons)bulkIcon.setAttribute('data-icon-current-label','Mixed icons');
      form.appendChild(iconRow(iconPickerControl(bulkIcon),nodeColorControl(null,function(v){
        return applyBulkField('tint', v == null ? null : JSON.stringify(v));
      },'Choose a color')));
      form.appendChild(frow('Node style', nodeStyleControl(null,function(v){
        return applyBulkField('style', v == null ? null : JSON.stringify(v));
      },'Choose a style')));
    }
    if (kind === 'edge'){
      form.appendChild(frow('kind', textControl(null, function(v){
        return applyBulkField('kind', v == null ? null : JSON.stringify(v));
      }, {placeholder: 'https | int | mqtt | declared protocol'})));
      form.appendChild(frow('ret', checkboxControl(false, function(on){
        return applyBulkField('ret', on ? 'true' : null);
      })));
    }
    if (kind === 'step'){
      form.appendChild(frow('lane', textControl(null, function(v){
        return applyBulkField('lane', v == null ? null : JSON.stringify(v));
      }, {placeholder: 'lane id from page.lanes — empty removes'})));
    }
    var acts = actionGroup('Selected '+kind+' actions','inspector-actions');
    if(kind==='node' || kind==='edge')acts.appendChild(clearCustomEdgesAction({targets:multiSel},function(){renderMultiInspector(multiSel);}));
    if(kind==='node')acts.appendChild(actionButton('Create domain from selected nodes',function(){
      if(multiSel.some(function(t){return t.section!==multiSel[0].section;})){
        formError('Choose nodes from a single section to create a domain.');return;
      }
      renderExtractionPreview(multiSel);
    }));
    if(!clipboardToolbar() && clipboard() && (kind === 'panel' || kind === 'node' && !includesImported)){
      acts.appendChild(actionButton('Copy selected',function(){clipboard().copy(multiSel);}));
      acts.appendChild(actionButton('Duplicate selected',function(){clipboard().duplicate(multiSel);}));
    }
    if (kind === 'edge' || kind === 'step' || kind === 'node' && !includesImported){
      acts.appendChild(actionButton('mark delta', function(){ return applyBulkField('delta', 'true'); }));
      acts.appendChild(actionButton('clear delta', function(){ return applyBulkField('delta', null); }));
    }
    if (kind === 'node'){
      var alignmentButtons=[],alignmentHelp=document.createElement('p');alignmentHelp.className='fnote';alignmentHelp.setAttribute('role','status');
      ['horizontal','vertical'].forEach(function(direction){
        var button=actionButton('Align '+direction,function(){
          var snapshot=parseEditor();
          if(snapshot.error){formError(snapshot.error);return;}
          if(JSON.stringify(session.topologyContext())!==multiTopologyKey){formError('The source or provider context changed. Render and reselect before aligning.');return;}
          if(snapshot.renderedText!=null && snapshot.renderedText!==snapshot.text){
            formError('The JSON changed since the preview. Render it before aligning nodes.');return;
          }
          var plan=planTransformFloats(snapshot.text,snapshot.raw,multiSel,{type:direction},multiTopologyContext);return plan.noop?false:applyPlan(plan,null,snapshot);
        });
        button.title='Set the same '+(direction==='horizontal'?'Y':'X')+' center as the first selected node';
        alignmentButtons.push({button:button,title:button.title});acts.appendChild(button);
      });
      invalidateAlignment=function(){
        var snap=parseEditor(),reason=snap.error || (JSON.stringify(session.topologyContext())!==multiTopologyKey?'The source or provider context changed. Render and reselect before aligning.':snap.renderedText!=null && snap.renderedText!==snap.text?'The JSON changed since the preview. Render it before aligning nodes.':builderSelectedFloats(snap.text,snap.raw,multiSel,multiTopologyContext).error);
        alignmentButtons.forEach(function(item){item.button.disabled=!!reason;item.button.title=reason || item.title;});
        alignmentHelp.textContent=reason || '';alignmentHelp.hidden=!reason;
      };
      invalidateAlignment();acts.appendChild(alignmentHelp);
      if(!includesImported)acts.appendChild(actionButton('stack together', function(){
        var secs = {};
        multiSel.forEach(function(t){ secs[t.section] = true; });
        if (Object.keys(secs).length !== 1){
          formError('stacking needs nodes from a single section');
          return;
        }
        var sec = multiSel[0].section;
        var ids = multiSel.map(function(t){ return t.id; });
        commitGroup(function(raw){ return planStackNodes(session.text(), raw, sec, ids); });
      }));
    }
    if(!(kind==='node' && includesImported))acts.appendChild(actionButton('delete ' + multiSel.length + ' ' + kind + 's',
      opts.selection.removeMany, 'bdanger'));
    guide.appendChild(acts);
    if (form.childNodes.length) guide.appendChild(form);
    if(exportForm)guide.appendChild(exportForm);
    finishForm(previous);
  }

  function exploreTextSizeRows(surface,diagram){
    var target=Object.assign({},session.target),el=findTargetEl(target),section=el && el.closest('.doc-sec');
    var activeExplore=section && section.querySelector('.section-viewport.explore-text-sizing');
    var id=section && section.getAttribute('data-view-id') || target.layoutId;
    var view=sectionLayoutDefinition(diagram || {},id) || (activeExplore?{id:id}:null);
    if(!view || (section?!activeExplore:view.presentation!=='explore'))return [];
    var current=sectionExploreTextScale(view.exploreLayout && view.exploreLayout.textScale && view.exploreLayout.textScale[surface]);
    function edit(value){return commitCascade(function(raw){
      return planSectionExploreTextScale(session.text(),raw,target.section,view.id,surface,value,!!activeExplore);
    },{after:refreshFormSoon});}
    var input=numberControl(Math.round(current*10000)/100,function(value){return edit(value===null?null:value/100);});
    input.setAttribute('aria-label',surface==='prose'?'Section notes text size':'Step controls text size');input.setAttribute('inputmode','numeric');
    var reset=actionButton('Reset text size',function(){return edit(null);});reset.disabled=current===1;
    var note=document.createElement('p');note.className='fnote';note.textContent='75–175%, independent of the frame. Empty restores 100%. On-canvas text follows diagram zoom.';
    return [frow('Text size (%)',input),reset,note];
  }
  function stepControlsForm(val,ctx){
    var target=Object.assign({},session.target),layout=val.exploreLayout && typeof val.exploreLayout==='object' && !Array.isArray(val.exploreLayout)?val.exploreLayout:{};
    var targetEl=findTargetEl(target),section=targetEl && targetEl.closest('.doc-sec'),viewport=section && section.querySelector('.section-viewport');
    var explorePlacement=viewport?viewport.classList.contains('explore-text-sizing'):val.presentation==='explore';
    var playback=selectControl(['auto','above','beside'],sectionPlaybackPosition(val.playbackPosition),function(value){
      return commitCascade(function(raw){return planSectionPlaybackPosition(session.text(),raw,target.section,target.layoutId,value);},{after:refreshFormSoon});
    });
    playback.setAttribute('aria-label','Play buttons');
    Array.prototype.forEach.call(playback.options,function(option){option.textContent={auto:'Auto',above:'Above steps',beside:'Beside steps'}[option.value];});
    var playbackRow=frow('Play buttons',playback);
    var width=numberControl(sectionPathLabelWidth(val.pathLabelWidth),function(value){
      return commitCascade(function(raw){return planSectionPathLabelWidth(session.text(),raw,target.section,target.layoutId,value);},{after:refreshFormSoon});
    });
    width.setAttribute('aria-label','Path label width');width.setAttribute('inputmode','numeric');
    var widthRow=frow('Path label width (px)',width);
    var widthNote=document.createElement('p');widthNote.className='fnote';widthNote.textContent='160–360 px for this section arrangement. Empty restores 230 px. Labels wrap to two lines; hover for the full name.';
    var placement=selectControl(['default','floating','canvas'],layout.controlsPlacement || 'default',function(value){
      return commitCascade(function(raw){
        var rec=specSectionPaths(raw)[target.section],diagram=rec && specValueAt(raw,rec.diagram);
        var view=diagram && Array.isArray(diagram.layouts) && diagram.layouts.find(function(item){return item && item.id===target.layoutId;});
        if(!view)view=sectionLayoutDefinition(diagram || {},target.layoutId);
        if(!view)return {error:'Reselect the step controls.'};
        var next=JSON.parse(JSON.stringify(view.exploreLayout || {}));if(value==='default')delete next.controlsPlacement;else next.controlsPlacement=value;
        return planSectionExploreLayout(session.text(),raw,target.section,target.layoutId,next,true);
      },{exploreLayout:{section:target.section,id:target.layoutId},after:refreshFormSoon});
    });
    placement.setAttribute('aria-label','Step controls placement');
    Array.prototype.forEach.call(placement.options,function(option){option.textContent=option.value==='default'?'View default':option.value==='canvas'?'On canvas':'Floating';});
    var current=layout.steps && layout.steps.textPosition || 'below';
    var position=selectControl(['below','above','left','right'],current,function(value){
      return commitCascade(function(raw){
        var rec=specSectionPaths(raw)[target.section],diagram=rec && specValueAt(raw,rec.diagram);
        var view=diagram && Array.isArray(diagram.layouts) && diagram.layouts.find(function(item){return item && item.id===target.layoutId;});
        if(!view)view=sectionLayoutDefinition(diagram || {},target.layoutId);
        if(!view)return {error:'Reselect the step controls.'};
        var next=view.exploreLayout && typeof view.exploreLayout==='object' && !Array.isArray(view.exploreLayout)?JSON.parse(JSON.stringify(view.exploreLayout)):{};
        if(value==='below')delete next.steps;else next.steps={textPosition:value};
        return planSectionExploreLayout(session.text(),raw,target.section,target.layoutId,next,true);
      },{exploreLayout:{section:target.section,id:target.layoutId},after:refreshFormSoon});
    });
    position.setAttribute('aria-label','Caption position');
    Array.prototype.forEach.call(position.options,function(option){option.textContent=option.value.charAt(0).toUpperCase()+option.value.slice(1)+' steps';});
    var note=document.createElement('p');note.className='fnote';note.textContent='Use Panels → Step controls to size all control content. In Explore, resize the controls to give side captions more room. Path tracks keep scrolling when their content exceeds the window.';
    return [playbackRow,widthRow,widthNote].concat(explorePlacement?[frow('Placement',placement)]:[],[frow('Caption position',position),note]);
  }

function renderInspector(){
    if(disposed)return;
    cancelRefresh();
    invalidateEffectiveState=null;
    hideDiff();
    if (!guide || !session.target) return;
    var t = session.target;
    /* Same authored selection retains the form view; a new context starts fresh. */
    var previous=beginForm(targetIdentity());
    var g = BUILDER_GUIDES[t.kind] || {title: t.kind, how: '', fields: []};

    var head = document.createElement('b');
    head.className = 'inspector-title';
    head.textContent = g.title;
    guide.appendChild(head);

    if(opts.spatialActions)opts.spatialActions(guide,formLife);
    var parsed = parseEditor();
    var path = parsed.error ? null : builderTargetPath(parsed.raw, t);
    var loc = path ? jsonLocate(session.text(), path) : null;
    var resolved=parsed.raw;
    try{if(!parsed.error && session.resolve)resolved=session.resolve(parsed.raw);}catch(ex){}
    var resolvedPath=!parsed.error?builderTargetPath(resolved,t):null;
    var resolvedValue=resolvedPath?specValueAt(resolved,resolvedPath):null;
    if(t.kind==='node' && isTextBoxNode(resolvedValue))head.textContent='Text box';
    else if(t.kind==='node')head.textContent='Node · '+((resolvedValue && resolvedValue.title) || t.id);
    var resolvedRec=!parsed.error?specSectionPaths(resolved)[t.section]:null;
    var resolvedDiagram=resolvedRec?specValueAt(resolved,resolvedRec.diagram):null;
    var imported=typeof FlowTopology!=='undefined' && FlowTopology.origin(resolvedDiagram,
      t.kind==='node'?'nodes':t.kind==='edge'?'edges':t.kind==='group'?'groups':'',
      t.kind==='edge' && resolvedValue?builderEdgeKey(resolvedValue):t.id);
    if(imported){
      var authoredRecord=specSectionPaths(parsed.raw)[t.section],authoredDiagram=authoredRecord && specValueAt(parsed.raw,authoredRecord.diagram);
      var hasAuthoredImport=(authoredDiagram && authoredDiagram.topologyImports || []).some(function(imp){return imp.as===imported.as;});
      var note=document.createElement('p');note.className='fnote';
      note.textContent='Read-only topology structure from '+imported.spec+' / '+imported.export+' (namespace '+imported.as+'). '+(hasAuthoredImport?'Drag a node to rearrange it here, or drag the reference’s ⋯ handle to move the whole block. Only this consumer’s presentation, arrangement, additional code references, tracking, and connection layout are saved; structure stays provider-owned.':'Edit this snapshot’s Tracking here; changes belong to this consumer document. Its imported structure stays fixed. Open the authored consumer with its providers to rearrange nodes.')+' Edit this consumer’s steps, paths, failures, and panels here.';
      guide.appendChild(note);
      documentDestinations(imported.destination || {spec:imported.spec},null,(normalize(parsed.raw).documentLinks || {}).siteBaseUrl).forEach(function(item){var link=document.createElement('a');link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open source diagram · '+item.label;guide.appendChild(link);});
      if(t.kind==='node'){
        var connectImported=actionButton('Connect from this node',function(){modes.connectFrom(t);});
        connectImported.className+=' node-connect-button';
        connectImported.title='Alt/Option-click a node, then click its destination. Escape cancels.';
        guide.appendChild(connectImported);
      }
      var importedError=document.createElement('div');importedError.className='gerr ierr';importedError.hidden=true;guide.appendChild(importedError);
      if(t.kind==='node' || t.kind==='edge'){
        var importedActions=actionGroup('Imported topology actions','inspector-actions');
        importedActions.appendChild(clearCustomEdgesAction({targets:[t]},renderInspector));guide.appendChild(importedActions);
      }
      if(hasAuthoredImport && (t.kind==='node' || t.kind==='edge')){
        var trackingContext=session.topologyContext(),trackingContextKey=JSON.stringify(trackingContext);
        var trackingId=t.kind==='node'?t.id:builderEdgeKey(resolvedValue);
        var trackingTarget=topologyTrackingTarget(parsed.text,parsed.raw,t.section,t.kind,trackingId,trackingContext,t.index);
        if(!trackingTarget.error)guide.appendChild(trackingControls(trackingTarget.local,{inherited:trackingTarget.inherited,textBox:isTextBoxNode(resolvedValue),update:function(field,ref,remove){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==trackingContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var plan=planTopologyTracking(parsed.text,parsed.raw,t.section,t.kind,trackingId,field,ref,remove,trackingContext,t.index);
          if(remove && field==='tickets')plan=builderPruneTicketFilters(plan,t.section,[trackingTicket(ref).key],function(raw){return FlowTopology.resolveSource(raw,trackingContext);});
          if(!plan.error && plan.text===parsed.text){formError('');return true;}
          var ok=applyPlan(plan,null,parsed);if(ok)refreshFormSoon();return ok;
        }}));
      }else if(t.kind==='node' || t.kind==='edge'){
        guide.appendChild(trackingControls(resolvedValue));
      }
      if(hasAuthoredImport && t.kind==='node' && !isTextBoxNode(resolvedValue)){
        guide.appendChild(detailControls(resolvedValue,{diagram:resolvedDiagram}));
        var detailOwner=builderNodeDetailOwner(parsed.text,parsed.raw,t.section,t.id,session.topologyContext());
        var inheritedNote=document.createElement('p');inheritedNote.className='fnote';
        inheritedNote.textContent=Object.prototype.hasOwnProperty.call(detailOwner.import.nodeDetails || {},detailOwner.relative)?'This consumer overrides the source detail. Remove detail hides it here; Restore source detail removes the override.':'Source detail is inherited. Apply or create saves a consumer-owned detail; Remove detail hides an inherited detail here.';
        guide.appendChild(inheritedNote);
        var detailContext=session.topologyContext(),detailKey=JSON.stringify(detailContext);
        function importedDetailAction(create){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==detailKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var plan=create?planCreateNodeDetail(parsed.text,parsed.raw,t.section,t.id,detailContext):planSetNodeDetail(parsed.text,parsed.raw,t.section,t.id,null,detailContext,true);
          var ok=applyPlan(plan,null,parsed);if(ok)refreshFormSoon();return ok;
        }
        if(!resolvedValue.detail && resolvedValue.handoff==null)guide.appendChild(actionButton('Create detail flow',function(){return importedDetailAction(true);}));
        if(Object.prototype.hasOwnProperty.call(detailOwner.import.nodeDetails || {},detailOwner.relative))guide.appendChild(actionButton('Restore source detail',function(){return importedDetailAction(false);}));
      }
      if(hasAuthoredImport && t.kind==='node'){
        var localImport=authoredDiagram.topologyImports.find(function(imp){return imp.as===imported.as;}),relativeNode=t.id.slice(imported.as.length+2);
        var presentationContext=session.topologyContext(),presentationContextKey=JSON.stringify(presentationContext);
        function commitPresentation(patch){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==presentationContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var ok=applyPlan(planTopologyNodeOverride(parsed.text,parsed.raw,t.section,t.id,patch,presentationContext),null,parsed);
          if(ok)refreshFormSoon();return ok;
        }
        guide.appendChild(frow('Display name',textControl(resolvedValue.title,function(value){return commitPresentation({title:value});})));
        guide.appendChild(frow('Display subtitle',textControl(resolvedValue.sub,function(value){return commitPresentation({sub:value});})));
        guide.appendChild(frow('Node style',nodeStyleControl(resolvedValue.style,function(value){return commitPresentation({style:value});})));
        guide.appendChild(frow('Node tint',nodeColorControl(resolvedValue.tint,function(value){return commitPresentation({tint:value});})));
        guide.appendChild(frow('Hidden from readers',checkboxControl(resolvedValue.hidden===true,function(value){return commitPresentation({hidden:value});})));
        var resetPresentation=actionButton('Reset node presentation',function(){return commitPresentation(null);});
        resetPresentation.disabled=!Object.prototype.hasOwnProperty.call(localImport.nodeOverrides || {},relativeNode);guide.appendChild(resetPresentation);
        var presentationNote=document.createElement('p');presentationNote.className='fnote';presentationNote.textContent='Display changes apply only here. Hidden nodes remain faintly visible in the editor so you can restore them; readers also hide their incident connections. Reset restores provider presentation.';guide.appendChild(presentationNote);
        var additions=(localImport.nodeCodeRefs || {})[relativeNode] || [],inherited=(resolvedValue.codeRefs || []).slice(0,(resolvedValue.codeRefs || []).length-additions.length);
        var inheritedControl=document.createElement('textarea');inheritedControl.readOnly=true;inheritedControl.className='fctl';inheritedControl.value=JSON.stringify(inherited,null,2);
        var inheritedRow=frow('Inherited code references (read only)',inheritedControl);inheritedRow.classList.add('topology-code-refs');guide.appendChild(inheritedRow);
        var refsContext=session.topologyContext(),refsContextKey=JSON.stringify(refsContext);
        var additionalRow=frow('Additional code references JSON',textControl(JSON.stringify(additions,null,2),function(value){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==refsContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var refs;try{refs=value==null?[]:JSON.parse(value);}catch(ex){formError('Additional code references must be valid JSON.');return false;}
          var ok=applyPlan(planTopologyNodeCodeRefs(parsed.text,parsed.raw,t.section,t.id,refs,refsContext),null,parsed);
          if(ok)refreshFormSoon();return ok;
        },{textarea:true}));additionalRow.classList.add('topology-code-refs');guide.appendChild(additionalRow);
        var refsNote=document.createElement('p');refsNote.className='fnote';refsNote.textContent='These references are appended after inherited references for this flow only. Remove an entry here to remove a local addition; inherited references stay in the provider.';guide.appendChild(refsNote);
      }
      if(hasAuthoredImport && t.kind==='edge'){
        var edgeContext=session.topologyContext(),edgeContextKey=JSON.stringify(edgeContext),edgeKey=builderEdgeKey(resolvedValue);
        guide.appendChild(frow('Display label',textControl(resolvedValue.label,function(value){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==edgeContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var ok=applyPlan(planEdgeLayout(parsed.text,parsed.raw,t.section,t.index,edgeKey,{label:value},edgeContext),null,parsed);
          if(ok)refreshFormSoon();return ok;
        })));
        var resetLabel=actionButton('Reset imported display label',function(){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==edgeContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var ok=applyPlan(planResetTopologyEdgeLabel(parsed.text,parsed.raw,t.section,t.index,edgeKey,edgeContext),null,parsed);
          if(ok)refreshFormSoon();return ok;
        });guide.appendChild(resetLabel);
        var edgeNote=document.createElement('p');edgeNote.className='fnote';edgeNote.textContent='Drag the label, arrow curve, or endpoint handles to customize this flow. Layout reset restores provider label position and routing geometry, keeping the display label.';guide.appendChild(edgeNote);
        var resetConnection=actionButton('Reset imported connection layout',function(){
          if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==edgeContextKey){formError('The source or provider context changed. Render and reselect.');return false;}
          var ok=applyPlan(planResetTopologyEdgeLayout(parsed.text,parsed.raw,t.section,t.index,edgeKey,edgeContext),null,parsed);
          if(ok)refreshFormSoon();return ok;
        });
        var edgeImport=authoredDiagram.topologyImports.find(function(imp){return imp.as===imported.as;}),relativeEdge=edgeKey.split('->').map(function(id){return id.slice(imported.as.length+2);}).join('->');
        var edgeOverlay=(edgeImport.edgeOverrides || {})[relativeEdge] || {};
        resetLabel.disabled=!Object.prototype.hasOwnProperty.call(edgeOverlay,'label');
        resetConnection.disabled=!Object.keys(edgeOverlay).some(function(key){return key!=='label';});
        guide.appendChild(resetConnection);
      }
      if(t.kind==='edge' && resolvedValue)stepEdgeLabelRows(t.section,builderEdgeKey(resolvedValue)).forEach(function(row){guide.appendChild(row);});
      var arrangementContextKey=JSON.stringify(session.topologyContext());
      var resetArrangement=actionButton('Reset node arrangement',function(){
        if(session.text()!==parsed.text || JSON.stringify(session.topologyContext())!==arrangementContextKey){formError('The source or provider context changed. Render and reselect before resetting.');return false;}
        return applyPlan(planResetTopologyArrangement(parsed.text,parsed.raw,t.section,imported.as),null,parsed);
      });
      var resetPlan=planResetTopologyArrangement(parsed.text,parsed.raw,t.section,imported.as);
      resetArrangement.disabled=!!resetPlan.error;if(resetPlan.error)resetArrangement.title=resetPlan.error;
      guide.appendChild(resetArrangement);
      var removeImport=actionButton('Remove referenced topology',function(){
        var namespace=imported.as,section=t.section;
        return commitCascade(function(raw){return planRemoveTopologyImport(session.text(),raw,section,namespace,session.topologyContext());},{after:function(){
          opts.selection.clear();selectTarget({kind:'section',section:section,el:findTargetEl({kind:'section',section:section})},false,true);
        }});
      },'danger');
      removeImport.setAttribute('aria-label','Remove referenced topology '+imported.as);
      // #1228: imported forms restore scroll, focus, control keys and folds like every other form.
      guide.appendChild(removeImport);finishForm(previous);return;
    }

    var p = document.createElement(loc ? 'button' : 'span');
    p.className = 'gpath';
    p.textContent = path ? builderPathString(path) + (loc ? ' ↗ JSON' : '') : '';
    if (loc){
      var sourceAtSelection = session.text();
      p.type = 'button'; p.setAttribute('aria-label', 'Show selected element in JSON');
      formLife.listen(p,'click', function(){
        if (session.text() !== sourceAtSelection){ formError('Source changed. Click Render and reselect this element.'); return; }
        selectRange(loc, true);
      });
    }
    var commonNode=t.kind==='node' && !isTextBoxNode(resolvedValue);
    if(!commonNode)guide.appendChild(p);

    var posText = parsed.error ? null : builderPositionLine(parsed.raw, t);
    if (posText){
      var pos = document.createElement('span');
      pos.className = 'gpos';
      pos.textContent = posText;
      guide.appendChild(pos);
    }

    var err = document.createElement('div');
    err.className = 'gerr ierr'; err.hidden = true;
    guide.appendChild(err);

    if (parsed.error){
      formError(parsed.error + ' — fix it to edit this element');
    } else if (!loc && !(t.kind === 'group' && !builderDiagram(session.text(), parsed.raw, t.section).error)){
      formError('definition not found in the editor text — the render and the editor may be out of sync (click Render)');
    } else {
      var val = path ? specValueAt(parsed.raw, path) : {};
      if (val == null) val = {};
      var rec = specSectionPaths(parsed.raw)[t.section];
      var ctx = {
        page: normalize(parsed.raw) || {},
        resolvedPage: normalize(resolved) || {},
        diagram: resolvedDiagram,
        sourcePath: commonNode ? p : null
      };
      if (t.kind === 'step' && ctx.diagram && ctx.diagram.paths){
        var sharing = diagramPathList(ctx.diagram).filter(function(route){return route.indices.indexOf(t.index) >= 0;});
        if (sharing.length > 1){
          var sharedNote = document.createElement('p'); sharedNote.className = 'fnote shared-step-note';
          sharedNote.textContent = 'Shared step — edits apply to: ' + sharing.map(function(route){return route.label;}).join(', ') + '.';
          guide.appendChild(sharedNote);
          var independent = actionButton('Make independent here', function(){ modes.editPathStep('independent'); });
          independent.disabled = !!modes.adding() || !!modes.connecting();
        }
      }
      var form = document.createElement('div');
      form.className = 'iform';
      if (t.kind === 'tab') ensureAccentDatalist();
      var rows =
        t.kind === 'document' ? documentForm() :
        t.kind === 'board' ? boardForm() :
        t.kind === 'group' ? groupForm(val, ctx) :
        t.kind === 'node' ? nodeForm(val, ctx) :
        t.kind === 'edge' ? edgeForm(val, ctx) :
        t.kind === 'step' ? stepForm(val, ctx) :
        t.kind === 'step-controls' ? stepControlsForm(val, ctx) :
        t.kind === 'panel' ? panelForm(val, ctx) :
        t.kind === 'bullet' ? bulletForm(val, ctx) :
        t.kind === 'para' ? paraForm(val, ctx) :
        t.kind === 'prose' ? sectionNotesForm(val,ctx) :
        t.kind === 'crow' ? crowForm(val, ctx) :
        t.kind === 'contract' ? contractForm(val,ctx) :
        t.kind === 'tab' ? tabForm(val, ctx) : sectionForm(val, ctx);
      rows.forEach(function(r){ form.appendChild(r); });
      var acts = actionGroup(g.title+' actions','inspector-actions');
      if(t.kind==='edge' || t.kind==='node')acts.appendChild(clearCustomEdgesAction({targets:[t]},renderInspector));
      if(t.kind==='section')acts.appendChild(clearCustomEdgesAction({all:true,section:t.section},renderInspector));
      if(t.kind==='document' && !builderDocumentPage(parsed.raw))acts.appendChild(actionButton('Add document settings',function(){
        return commitCascade(function(raw){return planWrapDocument(session.text(),raw);},{after:refreshFormSoon});
      }));
      if(clipboard() && (!clipboardToolbar() || t.kind==='panel') && ['node','section','panel'].indexOf(t.kind)>=0){
        acts.appendChild(actionButton('Copy '+t.kind,function(){clipboard().copy([t]);}));
        acts.appendChild(actionButton('Paste…',function(){opts.clipboard.clearHome();clipboard().open();}));
        if(t.kind === 'panel')acts.appendChild(actionButton('Duplicate panel',function(){clipboard().duplicate([t]);}));
      }
      if (t.kind === 'node'){
        if(!clipboardToolbar())acts.appendChild(actionButton('duplicate', function(){
          commitCascade(function(raw){ return planDuplicateNode(session.text(), raw, t.section, t.id); },
            {after: function(plan){
              session.target = {section: t.section, kind: 'node', id: plan.id};
              renderInspector();
            }});
        }));
        var connectButton=actionButton('Connect from this node',function(){modes.connectFrom(t);});
        connectButton.className+=' node-connect-button';
        connectButton.title='Alt/Option-click a node, then click its destination. Escape cancels.';
        acts.appendChild(connectButton);
        if(!isTextBoxNode(val) && !val.detail && val.handoff==null)acts.appendChild(actionButton('Create detail flow',function(){
          commitCascade(function(raw){return planCreateNodeDetail(session.text(),raw,t.section,t.id);},
            {after:function(plan){
              session.target={section:plan.index,kind:'section'};session.insertSection=plan.index;
              rehighlight();renderInspector();
            }});
        }));
      }
      if(t.kind==='panel')acts.appendChild(panelTypeAction(t));
      if(t.kind==='crow')acts.appendChild(actionButton('Edit contract block',function(){selectContract(t.section,t.card);}));
      if(t.kind==='contract'){
        acts.appendChild(actionButton('Duplicate block',function(){addContract(t.section,val);}));
        var contracts=sectionContracts(specValueAt(parsed.raw,rec.section)),ci=contracts.findIndex(function(c){return c.key===(t.card==null?'legacy':String(t.card));});
        [-1,1].forEach(function(delta){
          var move=actionButton(delta<0?'↑ Move earlier':'↓ Move later',function(){
            commitCascade(function(raw){return planMoveContract(session.text(),raw,t,delta);},
              {after:function(plan){selectContract(t.section,plan.card);}});
          });
          move.disabled=ci+delta<0 || ci+delta>=contracts.length;acts.appendChild(move);
        });
      }
      if (t.kind === 'section'){
        if(!clipboardToolbar())acts.appendChild(actionButton('duplicate', function(){
          commitCascade(function(raw){ return planDuplicateSection(session.text(), raw, t.section); },
            {after: function(plan){
              session.target = {section: plan.index, kind: 'section'};
              session.insertSection = plan.index;
              renderInspector();
            }});
        }));
        /* the plan hands back the section's new LIST slot; the flat ordinal
           is recomputed because moving over a tabs container hops all of
           its sections at once */
        var moveSection = function(delta){
          commitCascade(function(raw){ return planMoveSection(session.text(), raw, t.section, delta); },
            {after: function(plan){
              var parsed = parseEditor();
              if (!parsed.error){
                var key = JSON.stringify(plan.newPath);
                specSectionPaths(parsed.raw).forEach(function(rec, i){
                  if (JSON.stringify(rec.section) === key) t.section = i;
                });
              }
              session.target = {section: t.section, kind: 'section'};
              session.insertSection = t.section;
              rehighlight();
              renderInspector();
              flashPositionLine();
            }});
        };
        acts.appendChild(actionButton('↑ move up', function(){ moveSection(-1); }));
        acts.appendChild(actionButton('↓ move down', function(){ moveSection(1); }));
      }
      if (t.kind === 'tab'){
        acts.appendChild(actionButton('+ tab', function(){
          commitCascade(function(raw){ return planAddTab(session.text(), raw, t.block, t.tab); },
            {after: function(plan){
              session.target = {kind: 'tab', block: plan.block, tab: plan.index};
              renderInspector();
            }});
        }));
        acts.appendChild(actionButton('← move left', function(){
          commitCascade(function(raw){ return planMoveTab(session.text(), raw, t.block, t.tab, -1); },
            {after: function(plan){ t.tab = plan.index; renderInspector(); flashPositionLine(); }});
        }));
        acts.appendChild(actionButton('→ move right', function(){
          commitCascade(function(raw){ return planMoveTab(session.text(), raw, t.block, t.tab, 1); },
            {after: function(plan){ t.tab = plan.index; renderInspector(); flashPositionLine(); }});
        }));
      }
      var armedHere = !!(modes.adding() && t.kind === 'step' &&
                         modes.adding().section === t.section && modes.adding().step === t.index);
      if (t.kind === 'step'){
        acts.setAttribute('role', 'group');
        acts.setAttribute('aria-label', 'Step actions');
        acts.appendChild(actionButton(armedHere ? '✕ DONE adding (Esc)' : 'ADD TO STEP', function(){
          modes.toggleAdding(t);
        }, armedHere ? 'bexit-inline' : ''));
        if (independent) acts.appendChild(independent);
      }
      if (t.kind === 'step' && !armedHere){
        if (ctx.diagram && ctx.diagram.paths){
          var removeHere = actionButton('Remove from this path', function(){ modes.editPathStep('remove'); });
          var selectedPath = diagramPathList(ctx.diagram).find(function(p){ return p.id === (stepperFor(t.section) && stepperFor(t.section).path()); });
          removeHere.disabled = !!modes.connecting() || !selectedPath || selectedPath.indices.length <= 1;
          acts.appendChild(removeHere);
        }
        if(!clipboardToolbar())acts.appendChild(actionButton('duplicate step', function(){
          commitCascade(function(raw){ return planDuplicateStep(session.text(), raw, t.section, t.index, stepperFor(t.section) && stepperFor(t.section).path()); },
            {after:function(plan){ t.index = plan.index; renderInspector(); flashPositionLine(); }});
        }));
        acts.appendChild(actionButton('↑ move up', function(){
          commitCascade(function(raw){ return planMoveStep(session.text(), raw, t.section, t.index, -1, stepperFor(t.section) && stepperFor(t.section).path()); },
            {after: function(plan){ t.index = plan.index; renderInspector(); flashPositionLine(); }});
        }));
        acts.appendChild(actionButton('↓ move down', function(){
          commitCascade(function(raw){ return planMoveStep(session.text(), raw, t.section, t.index, 1, stepperFor(t.section) && stepperFor(t.section).path()); },
            {after: function(plan){ t.index = plan.index; renderInspector(); flashPositionLine(); }});
        }));
      }
      if (!armedHere && t.kind !== 'document' && t.kind !== 'board' && t.kind !== 'step-controls')
        acts.appendChild(actionButton(t.kind === 'step' && ctx.diagram && ctx.diagram.paths ? 'Delete from all paths' : t.kind==='contract'?'Delete block':t.kind==='crow'?'Delete field':t.kind==='bullet'?'Delete point':t.kind==='para'?'Delete paragraph':t.kind==='prose'?'Delete Section notes':'delete ' + t.kind, opts.selection.remove, 'bdanger' + (t.kind === 'group' ? ' groupctl' : '')));
      if(acts.children.length)guide.appendChild(acts);
      guide.appendChild(form);
    }

    /* the pass-1 field guidance, tucked under a details fold */
    var help = document.createElement('details');
    help.className = 'ihelp';
    var sum = document.createElement('summary');
    sum.textContent = 'field help';
    help.appendChild(sum);
    var how = document.createElement('div');
    how.textContent = g.how;
    help.appendChild(how);
    var ul = document.createElement('ul');
    g.fields.forEach(function(f){
      var li = document.createElement('li');
      var c = document.createElement('code');
      c.textContent = f[0];
      li.appendChild(c);
      li.appendChild(document.createTextNode(' — ' + f[1]));
      ul.appendChild(li);
    });
    help.appendChild(ul);
    if (g.tokens){
      var tok = document.createElement('div');
      tok.className = 'gtokens'; tok.textContent = g.tokens;
      help.appendChild(tok);
    }
    guide.appendChild(help);
    finishForm(previous);
  }


  function refreshCatalog(){
    if(disposed || !session.target || session.target.kind!=='node')return;
    var active=document.activeElement;
    if(active && guide && guide.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))
      formLife.listen(active,'blur',refreshFormSoon,{once:true});
    else refreshFormSoon();
  }

  return {
    render:renderInspector,renderMulti:renderMultiInspector,refresh:refreshFormSoon,refreshCatalog:refreshCatalog,retire:function(){if(!disposed)retire();},
    sourceChanged:function(){if(disposed)return;cancelRefresh();if(invalidateEffectiveState)invalidateEffectiveState();if(invalidateExtraction)invalidateExtraction();if(invalidateTopologyExport)invalidateTopologyExport();if(invalidateAlignment)invalidateAlignment();if(invalidateEdgeEndpoints)invalidateEdgeEndpoints();},
    message:inspectorMessage,error:formError,commit:commitSimple,transact:commitCascade,focusProse:focusProse,
    revealTraceSpans:function(t){REVEAL_TRACE_SPANS=revealKey(t || session.target);},
    panel:panelEditor,panelForTarget:panelEditorForTarget,panelForCard:panelEditorForCard,
    busy:function(view){return !disposed && Object.keys(panelEditors).some(function(type){var editor=panelEditors[type].value;return editor.busy && editor.busy(view,guide);});},
    destroy:function(){if(disposed)return;disposed=true;try{retire();}finally{formLife.destroy();panelEditors=Object.create(null);if(guide)guide.innerHTML='';}}
  };
}
