/* #1449 Artifact Workbench Save. Edits stay a browser draft until Save; each Save stores a
   version with ONE artifact.publish(files) call (plan: workbench/artifact-versions.js).

   The files publish carries no ifMatch, so the whole call is compare-and-set against the version
   this view loaded (runtime contract 0.2.99): if anyone published since, it rejects `conflict` and
   the shell reloads this view to the winner. The draft is written to browser storage before every
   publish; the reloaded page opens the newer flowspec.json and offers the draft back (offerDraft).
   After a successful files publish this view keeps running and relative URLs still serve the
   version it loaded, so the saved history stays in page state for later Saves. */
var ARTIFACT_SAVE_READ_ONLY=['not_writer','not_granted','capability_disabled','capability_removed','not_declared','consent_required'];

function artifactChangeCounts(before,after){
  if(typeof before!=='string')return null;
  try{
    var side=function(text){return {authored:normalize(JSON.parse(text)),resolved:normalize(JSON.parse(text)),ledger:null};};
    var counts={added:0,removed:0,modified:0};
    compareDocuments(side(before),side(after)).forEach(function(entry){if(counts[entry.status]!=null)counts[entry.status]++;});
    return counts;
  }catch(ex){return null;}
}

/* opts: {document, window, builder, published (the flowspec.json text this view loaded)}.
   builder: the Workbench builder; its artifactDocument accessors read and mark the session. */
function initWorkbenchArtifactSave(opts){
  var doc=opts.document,win=opts.window,builder=opts.builder,source=builder.artifactDocument;
  var state={published:opts.published,history:undefined,newest:undefined},artifact=null,user=null,busy=false,closed=false;
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  var bar=el('div',{className:'artifact-save'});
  var host=doc.querySelector('.workspace-save');if(host)host.insertBefore(bar,host.firstChild);else doc.body.appendChild(bar);
  var status=el('span',{id:'artifact-save-status',className:'artifact-save-status'},bar);status.setAttribute('role','status');
  // The note form and the draft offer open below the toolbar, stacked.
  var pop=el('div',{className:'artifact-save-pop'},bar);
  var button=null,form=null,note=null,submit=null,editor=doc.getElementById('src');
  // Hand edits in the JSON source change what is unsaved before they render.
  if(editor)editor.addEventListener('input',function(){refresh();});

  function unsaved(){return source.text()!==source.baseline();}
  function refresh(){if(button)button.disabled=busy || !unsaved();if(submit)submit.disabled=busy;}
  function say(text,kind){status.textContent=text || '';status.dataset.kind=kind || 'info';}
  function readOnly(){
    closed=true;if(button){button.remove();button=null;}if(form){form.remove();form=null;}
    var text=el('span',{id:'artifact-readonly',className:'artifact-save-readonly',textContent:'View only. Saving is not available to you here; your edits stay in this browser.'});
    text.setAttribute('role','note');bar.insertBefore(text,status);
  }
  function offer(){
    button=el('button',{type:'button',id:'artifact-save',className:'bbtn artifact-save-button',textContent:'Save…',title:'Save this diagram as a new version'});
    button.setAttribute('aria-haspopup','true');button.setAttribute('aria-expanded','false');bar.insertBefore(button,status);
    form=el('form',{id:'artifact-save-form',className:'artifact-save-form',hidden:true},pop);form.setAttribute('aria-label','Save a version');
    el('label',{htmlFor:'artifact-save-note',textContent:'Note (optional)'},form);
    note=el('input',{id:'artifact-save-note',type:'text',maxLength:500,autocomplete:'off',placeholder:'What changed?'},form);
    var actions=el('div',{className:'artifact-save-actions'},form);
    submit=el('button',{type:'submit',className:'rbtn',textContent:'Save version'},actions);
    var cancel=el('button',{type:'button',className:'bbtn',textContent:'Cancel'},actions);
    function show(open){form.hidden=!open;button.setAttribute('aria-expanded',String(open));if(open){note.focus();note.select();}}
    button.addEventListener('click',function(){show(form.hidden);});
    cancel.addEventListener('click',function(){show(false);button.focus();});
    form.addEventListener('keydown',function(event){if(event.key==='Escape'){event.preventDefault();show(false);button.focus();}});
    form.addEventListener('submit',function(event){event.preventDefault();save(function(){show(false);});});
    refresh();
  }
  function fetchText(path){
    return win.fetch(path,{cache:'no-store'}).then(function(response){
      if(response.status===404)return null;
      if(!response.ok)throw Error(path+' could not be read (HTTP '+response.status+')');
      return response.text();
    });
  }
  // The history this view loaded; read once, then kept in page state.
  function loadHistory(){
    if(state.history!==undefined)return Promise.resolve();
    return fetchText('history.json').then(function(text){
      var history=null;
      if(text!=null){try{history=JSON.parse(text);}catch(ex){throw Error('history.json is not valid JSON');}}
      var versions=artifactHistoryVersions(history);
      if(!versions)throw Error('history.json is not a version history this editor can extend');
      if(!versions.length)return {history:history,newest:null};
      return fetchText(artifactVersionPath(versions[versions.length-1].n)).catch(function(){return null;}).then(function(newest){return {history:history,newest:newest};});
    }).then(function(loaded){state.history=loaded.history;state.newest=loaded.newest;});
  }
  function save(done){
    if(busy || closed || !artifact || !unsaved())return;
    var text=source.text();
    try{var findings=validate(normalize(JSON.parse(text)));if(findings.errors.length)throw Error(findings.errors[0]);}
    catch(ex){say('Not saved: fix the diagram first. '+ex.message,'error');return;}
    busy=true;refresh();say('Saving…');
    // A conflict reloads this view: the draft must already be in browser storage.
    source.keepDraft();
    var noteText=note?note.value:'';
    loadHistory().then(function(){
      return Promise.resolve(user && typeof user.id==='function'?user.id():null).catch(function(){return null;});
    }).then(function(by){
      var plan=planArtifactSave({history:state.history,published:state.published,newest:state.newest,text:text,note:noteText,
        by:typeof by==='string' && by?by:null,at:new Date().toISOString(),
        changes:{outside:artifactChangeCounts(state.newest,state.published),edit:artifactChangeCounts(state.published,text)}});
      if(plan.error)throw {code:'plan',message:plan.error};
      return Promise.resolve(artifact.publish(plan.files)).then(function(){return plan;});
    }).then(function(plan){
      busy=false;state.history=plan.history;state.newest=text;state.published=text;
      if(note)note.value='';
      if(source.text()===text)source.markSaved();
      say('Saved version '+plan.number+'.','saved');refresh();if(done)done();
    },function(error){
      busy=false;var code=error && error.code;
      if(code==='conflict'){say('Someone saved a newer version first. Loading it; your changes stay in this browser.','warn');refresh();return;}
      if(ARTIFACT_SAVE_READ_ONLY.indexOf(code)>=0){say('');readOnly();return;}
      var message=code==='too_large'?'this diagram is too large to save here':String(error && error.message || code || 'unknown error').replace(/\.$/,'');
      say('Not saved: '+message+'. Your changes are still here.','error');refresh();
    });
  }
  /* A browser draft made on an earlier version of this diagram (a conflict, or Claude
     republished it): offered back, never applied without the viewer's choice. */
  function offerDraft(text){
    var box=el('div',{id:'artifact-draft-offer',className:'artifact-draft-offer'},pop);box.setAttribute('role','status');
    el('span',{textContent:'This diagram changed since your unsaved edits. They are kept in this browser.'},box);
    var restore=el('button',{type:'button',className:'bbtn',textContent:'Restore my changes'},box);
    var dismiss=el('button',{type:'button',className:'bbtn',textContent:'Dismiss'},box);
    restore.addEventListener('click',function(){
      if(builder.restoreEarlierDraft({text:text,baseline:state.published}))box.remove();
      refresh();
    });
    dismiss.addEventListener('click',function(){box.remove();});
  }

  var claude=null;try{claude=win.claude;}catch(ex){claude=null;}
  if(claude && typeof claude.use==='function'){
    // use() never rejects by contract; guard anyway. null: no Save control.
    Promise.all([
      Promise.resolve().then(function(){return claude.use('artifact');}).catch(function(){return null;}),
      Promise.resolve().then(function(){return claude.use('user');}).catch(function(){return null;})
    ]).then(function(found){
      artifact=found[0] && typeof found[0].publish==='function'?found[0]:null;user=found[1] || null;
      if(!artifact)return null;
      return user && typeof user.canEdit==='function'?Promise.resolve(user.canEdit()).catch(function(){return null;}):null;
    }).then(function(canEdit){
      if(!artifact)return;
      if(canEdit===false)readOnly();else offer();
    });
  }
  return {refresh:refresh,offerDraft:offerDraft};
}
