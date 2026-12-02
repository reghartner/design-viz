/* #1464 Artifact agent loop (epic #1462). An agent writes a proposal document to the artifact's
   db (ARTIFACT_AGENT_DB, workbench/artifact-agent-contract.js): {summary, spec (the full spec
   text), base (the version it was made on), from, at}. For editors the read-only view watches
   it, validates it with the page's own validator and answers in the decision document:
   {decision: accepted|rejected|invalid, text, findings, version (accepted), for (the proposal's
   at), at}. Accept is a normal Save of the proposal (planArtifactSave, note "Agent: <summary>"),
   then the proposal is cleared; Reject sends the editor's feedback and keeps it; an invalid
   proposal is answered with its findings once and is not reviewable.

   Review (#1466): Accept saves only the exact proposal the editor previewed (its at and spec),
   re-read just before saving. A proposal is deleted only while it is still the accepted one,
   and one whose at already has an answer counts as answered. After the Save the editor always
   sees "Saved as version N"; if the answer to the agent fails, Retry writes it again without
   publishing twice. The accepted proposal's at is recorded in its history.json entry, so after a
   reload a saved proposal is never offered for Accept again, only "Tell the agent". A proposal
   that cannot be cleared after the answer is shown, with a Retry that only deletes.
   Accept is offered only after history.json was read, and re-reads it just before saving: a
   proposal it records as saved is never published again. On load, a proposal that already has
   an accepted answer is cleared the same conditional way. */
var ARTIFACT_AGENT_READ_ONLY=['not_writer','not_granted','capability_disabled','capability_removed','not_declared','consent_required'];

/* A short, deterministic digest of a proposal's summary and spec (FNV-1a, 32 bits). An invalid
   proposal without at is answered with it (decision.proposal) so it is answered only once. */
function artifactAgentDigest(data){
  var text=(data && typeof data.summary==='string'?data.summary:'')+'\n'+(data && typeof data.spec==='string'?data.spec:''),hash=0x811c9dc5;
  for(var i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,0x01000193)>>>0;}
  return ('0000000'+hash.toString(16)).slice(-8);
}
// Findings for a proposal document; an empty list means it can be reviewed.
function artifactAgentFindings(data){
  if(!data || typeof data!=='object')return ['The proposal is not a document with summary, spec, base, from and at.'];
  var findings=[];
  if(typeof data.summary!=='string' || !data.summary.trim())findings.push('summary: a short description of the change is required.');
  // at identifies the proposal in its decision and in the saved version's history entry.
  if(typeof data.at!=='string' || !data.at.trim())findings.push('at: the time the proposal was made (an ISO date string) is required.');
  if(typeof data.spec!=='string' || !data.spec.trim()){findings.push('spec: the full spec text is required.');return findings;}
  var raw;
  try{raw=JSON.parse(data.spec);}catch(ex){findings.push('spec: JSON parse: '+ex.message);return findings;}
  try{findings=findings.concat(validate(normalize(raw)).errors);}catch(ex){findings.push('spec: '+(ex && ex.message || ex));}
  return findings;
}

/* opts: {document, window, history (the History controller), reader: {host (the notices row of
   the read-only view's sticky top), latestText(), replaceLatest(text)}}. Editors only: the
   read-only view starts it after canEdit() resolved true. */
function initWorkbenchArtifactAgent(opts){
  var doc=opts.document,win=opts.window,history=opts.history,reader=opts.reader,closed=false,unsubscribes=[];
  var proposalRef=null,decisionRef=null,artifact=null,user=null,busy=false;
  var current=null,decision=null,proposalLoaded=false,decisionLoaded=false;
  var previewed=null,previewedAny=false,accepted=new Set(),answeredInvalid=new Set(),message='',saved=new Map(),loadRun=0;
  var historyState='pending',historyError='',clearing=new Set();
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  var box=el('div',{id:'artifact-agent',className:'artifact-agent',hidden:true},reader.host);box.setAttribute('role','status');
  var outcome=el('div',{id:'artifact-agent-outcome',className:'artifact-agent-outcome',hidden:true},reader.host);outcome.setAttribute('role','status');
  function now(){return new Date().toISOString();}
  // A proposal is its at and its spec: what the editor previewed must be what is saved.
  function keyOf(data){return (data && typeof data.at==='string'?data.at:'')+'\n'+(data && typeof data.spec==='string'?data.spec:'');}
  /* Which proposal an answer is for, the one key for the in-page and the stored "already
     answered" checks: its at (with its spec), or without an at the digest stored in
     decision.proposal. */
  // at counts only as a string with non-blank text; anything else (missing, blank, a number, an
  // object, null) is keyed and answered by its digest, with for: null.
  function hasAt(data){return !!data && typeof data.at==='string' && !!data.at.trim();}
  function answerKey(data){return hasAt(data)?keyOf(data):'digest:'+artifactAgentDigest(data);}
  // The answer already given to this proposal (by at), if any.
  function answerFor(data){
    if(accepted.has(keyOf(data)))return 'accepted';
    if(!decision || !data)return null;
    if(hasAt(data))return typeof decision.for==='string' && decision.for===data.at?decision.decision:null;
    // No at: only an invalid answer naming this proposal's digest counts.
    return decision.decision==='invalid' && decision.for==null && decision.proposal===artifactAgentDigest(data)?'invalid':null;
  }
  function answer(proposal,fields){
    return decisionRef.set(Object.assign({decision:'',text:'',findings:[],for:hasAt(proposal)?proposal.at:null,at:now()},fields));
  }
  // Proposals already saved as versions (their at in history.json), with the version number.
  function savedVersion(data){return hasAt(data) && saved.has(data.at)?saved.get(data.at):null;}
  function remember(stored){
    (artifactHistoryVersions(stored) || []).forEach(function(entry){if(typeof entry.proposal==='string' && entry.proposal.trim())saved.set(entry.proposal,entry.n);});
  }
  // Accept is offered only once history.json was read: it is what says a proposal was saved.
  function update(){
    if(!proposalLoaded || !decisionLoaded || closed)return;
    var run=++loadRun;
    history.load().then(function(stored){historyState='ok';historyError='';remember(stored);},
      function(ex){historyState='failed';historyError=failure(ex);}).then(function(){if(run===loadRun && !closed)proceed();});
  }
  function proceed(){
    if(current){
      var findings=artifactAgentFindings(current),key=keyOf(current),answered=answerKey(current);
      // Answer an invalid proposal once: not again for a repeated snapshot or after a reload.
      if(findings.length && !answeredInvalid.has(answered) && answerFor(current)!=='invalid'){
        var fields={decision:'invalid',text:'The proposal is not a valid diagram.',findings:findings};
        if(!hasAt(current))fields.proposal=artifactAgentDigest(current);
        answeredInvalid.add(answered);answer(current,fields).catch(function(){answeredInvalid.delete(answered);});
      }
      // Answered accepted earlier but still here (its delete failed or was interrupted): clear it
      // once, conditionally, as after an Accept. Never publishes.
      if(hasAt(current) && answerFor(current)==='accepted' && !accepted.has(key) && !clearing.has(key)){
        clearing.add(key);clear({key:key,proposal:current,fields:{version:decision.version}},true);
      }
    }
    render();
  }
  function render(){
    box.replaceChildren();
    var answered=current?answerFor(current):null;
    if(!current || answered==='accepted'){box.hidden=true;return;}
    box.hidden=false;
    var findings=artifactAgentFindings(current);
    if(findings.length){
      el('strong',{textContent:'An agent proposal is not a valid diagram. Its findings were sent to the agent.'},box);
      var list=el('ul',{className:'artifact-agent-findings'},box);
      findings.slice(0,5).forEach(function(finding){el('li',{textContent:finding},list);});
      return;
    }
    var version=savedVersion(current);
    if(version!=null){
      // Saved earlier, but the agent was not told: never Accept again, only answer.
      var savedProposal=current;
      el('strong',{textContent:'Agent proposal “'+current.summary.trim()+'” was saved as version '+version+', but the agent has not been told.'},box);
      var tell=el('button',{type:'button',className:'rbtn',textContent:'Tell the agent',disabled:!!pending},box);
      tell.addEventListener('click',function(){
        tell.disabled=true;pending={key:keyOf(savedProposal),proposal:savedProposal,fields:{decision:'accepted',version:version}};tellAgent();
      });
      return;
    }
    if(historyState!=='ok'){
      el('strong',{textContent:'Agent proposal: '+current.summary.trim()},box);
      if(historyState==='failed'){
        el('span',{textContent:' Could not read the version history ('+historyError+'), so this proposal cannot be accepted yet.'},box);
        var again=el('button',{type:'button',className:'bbtn',textContent:'Retry'},box);
        again.addEventListener('click',function(){again.disabled=true;historyState='pending';render();update();});
      }else el('span',{textContent:' Reading the version history…'},box);
      return;
    }
    el('strong',{textContent:'Agent proposal ready: '+current.summary.trim()},box);
    if(answered==='rejected'){el('span',{textContent:' Rejected. Your feedback was sent to the agent.'},box);return;}
    var proposal=current,key=keyOf(proposal);
    var warning=el('p',{className:'artifact-agent-warning',hidden:true},box);
    history.load().then(function(stored){
      var all=artifactHistoryVersions(stored) || [],latest=all.length?all[all.length-1].n:null;
      // base is the newest history.json version the agent saw, or 0 when there was no history.json
      // (agent kit #1463). Warn only when a stored newest version exists and base is older.
      if(Number.isInteger(proposal.base) && latest!=null && proposal.base<latest){
        warning.textContent=(proposal.base===0?'This proposal was made before any saved version':'This proposal was made on version '+proposal.base)+'; the latest is version '+latest+'.';warning.hidden=false;
      }
    },function(){});
    if(previewedAny && previewed!==key)el('p',{className:'artifact-agent-changed',textContent:'The proposal changed since your preview. Preview it again before accepting.'},box);
    var actions=el('div',{className:'artifact-agent-actions'},box);
    var preview=el('button',{type:'button',className:'bbtn',textContent:'Preview changes'},actions);
    var accept=el('button',{type:'button',className:'rbtn',textContent:'Accept',disabled:busy || previewed!==key},actions);
    if(previewed!==key)accept.title='Preview the changes first';
    var reject=el('button',{type:'button',className:'bbtn',textContent:'Reject…',disabled:busy},actions);
    var form=el('form',{className:'artifact-agent-reject',hidden:true},box);
    el('label',{htmlFor:'artifact-agent-feedback',textContent:'Feedback for the agent'},form);
    var feedback=el('textarea',{id:'artifact-agent-feedback',rows:3},form);
    el('button',{type:'submit',className:'bbtn',textContent:'Send feedback'},form);
    el('span',{className:'artifact-agent-status',textContent:message},box);
    preview.addEventListener('click',function(){
      previewed=key;previewedAny=true;message='';
      history.preview(reader.latestText(),proposal.spec,{before:'Latest',after:'Agent proposal'});render();
    });
    reject.addEventListener('click',function(){form.hidden=!form.hidden;if(!form.hidden)feedback.focus();});
    form.addEventListener('submit',function(event){
      event.preventDefault();if(busy || keyOf(current)!==key)return;
      busy=true;
      answer(proposal,{decision:'rejected',text:feedback.value.trim()}).then(function(){busy=false;message='';render();},
        function(ex){busy=false;message='The feedback could not be sent: '+(ex && ex.message || ex)+'.';render();});
    });
    accept.addEventListener('click',function(){if(!busy && previewed===key && keyOf(current)===key)acceptProposal(proposal);});
  }
  // retry: what Retry runs (tellAgent, or only the conditional delete); never a publish.
  function showOutcome(version,text,retry){
    outcome.replaceChildren();outcome.hidden=false;
    el('span',{textContent:'Saved as version '+version+'.'+(text?' '+text:'')},outcome);
    if(retry){var button=el('button',{type:'button',className:'bbtn',textContent:'Retry'},outcome);button.addEventListener('click',function(){button.disabled=true;retry();});}
  }
  function failure(ex){return String(ex && ex.message || ex && ex.code || ex).replace(/\.$/,'');}
  // The accepted decision for the saved version, kept so Retry writes the same answer again.
  var pending=null;
  function tellAgent(){
    var sent=pending;
    if(!sent || !hasAt(sent.proposal))return; // only a proposal with an at was saved and can be answered accepted
    answer(sent.proposal,sent.fields).then(function(){
      if(pending===sent)pending=null;
      accepted.add(sent.key);render();
      showOutcome(sent.fields.version,'The agent was told.');clear(sent);
    },function(ex){showOutcome(sent.fields.version,'The agent could not be told: '+failure(ex)+'.',tellAgent);});
  }
  // Delete the proposal only while it is still the accepted one; a newer one stays.
  // quiet: on load nothing new happened, so only a failure is shown.
  function clear(sent,quiet){
    if(!sent || !hasAt(sent.proposal))return; // never clears a proposal without an at
    proposalRef.get().then(function(snap){
      var data=snap && snap.exists?snap.data():null;
      if(hasAt(data) && keyOf(data)===sent.key)return proposalRef.delete();
    }).then(function(){if(!quiet || !outcome.hidden)showOutcome(sent.fields.version,'The agent was told.');},function(ex){
      showOutcome(sent.fields.version,'The agent was told. The accepted proposal could not be cleared: '+failure(ex)+'.',function(){clear(sent);});
    });
  }
  /* Accept is a normal Save of the previewed proposal text: one files publish planned by
     planArtifactSave, so history, pruning and the whole-version conflict check are unchanged. */
  function acceptProposal(proposal){
    if(!hasAt(proposal))return; // invalid without an at; never offered, never saved
    var key=keyOf(proposal),published=reader.latestText(),text=proposal.spec,loaded=null;
    busy=true;message='Saving…';render();
    // Re-read the proposal: Accept saves nothing if it changed since the editor's Preview.
    proposalRef.get().then(function(snap){
      if(!snap || !snap.exists || keyOf(snap.data())!==key)throw {code:'changed'};
      // Re-read history.json now, and check this view's own history too: a proposal already
      // recorded as saved is never published again.
      return Promise.all([history.load(),history.fresh().catch(function(ex){throw {code:'history',message:failure(ex)};})]);
    }).then(function(read){
      remember(read[0]);remember(read[1]);
      if(savedVersion(proposal)!=null)throw {code:'saved'};
      var stored=read[0],all=artifactHistoryVersions(stored) || [];
      loaded={history:stored};
      return all.length?history.copy(all[all.length-1].n).catch(function(){return null;}):null;
    }).then(function(newest){
      loaded.newest=newest;
      return Promise.resolve(user && typeof user.id==='function'?user.id():null).catch(function(){return null;});
    }).then(function(by){
      var plan=planArtifactSave({history:loaded.history,published:published,newest:loaded.newest,text:text,note:'Agent: '+proposal.summary.trim(),
        proposal:hasAt(proposal)?proposal.at:null,
        by:typeof by==='string' && by?by:null,at:now(),
        changes:{outside:artifactChangeCounts(loaded.newest,published),edit:artifactChangeCounts(published,text)}});
      if(plan.error)throw {code:'plan',message:plan.error};
      return Promise.resolve(artifact.publish(plan.files)).then(function(){return plan;});
    }).then(function(plan){
      var copies={};plan.added.forEach(function(n){copies[n]=n===plan.number?text:published;});
      accepted.add(key);busy=false;message='';
      history.stored(plan.history,copies);history.saved(plan.history);reader.replaceLatest(text);
      render();
      pending={key:key,proposal:proposal,fields:{decision:'accepted',version:plan.number}};
      showOutcome(plan.number,'');tellAgent();
    },function(error){
      busy=false;var code=error && error.code;
      if(code==='saved')message='';
      else if(code==='history'){historyState='failed';historyError=error.message;message='';}
      else if(code==='changed'){previewed=null;message='The proposal changed since your preview. Preview it again before accepting.';}
      else if(code==='conflict')message='Someone saved a newer version first. Loading it; the proposal stays.';
      else if(ARTIFACT_AGENT_READ_ONLY.indexOf(code)>=0)message='Saving is not available to you here; the proposal stays.';
      else message='Not saved: '+String(error && error.message || code || 'unknown error').replace(/\.$/,'')+'. The proposal stays.';
      render();
    });
  }

  var claude=null;try{claude=win.claude;}catch(ex){claude=null;}
  if(claude && typeof claude.use==='function'){
    Promise.all(['db','artifact','user'].map(function(name){
      return Promise.resolve().then(function(){return claude.use(name);}).catch(function(){return null;});
    })).then(function(found){
      var db=found[0];artifact=found[1];user=found[2];
      if(closed || !db || typeof db.doc!=='function' || !artifact || typeof artifact.publish!=='function')return;
      proposalRef=db.doc(ARTIFACT_AGENT_DB.collection+'/'+ARTIFACT_AGENT_DB.proposal);
      decisionRef=db.doc(ARTIFACT_AGENT_DB.collection+'/'+ARTIFACT_AGENT_DB.decision);
      unsubscribes.push(decisionRef.onSnapshot(function(snap){
        decision=snap && snap.exists?snap.data() || null:null;decisionLoaded=true;update();
      },function(){decisionLoaded=true;update();}));
      unsubscribes.push(proposalRef.onSnapshot(function(snap){
        var data=snap && snap.exists?snap.data():null;current=data && typeof data==='object'?data:null;proposalLoaded=true;update();
      },function(){}));
    });
  }
  return {destroy:function(){closed=true;unsubscribes.forEach(function(stop){stop();});box.remove();outcome.remove();}};
}
