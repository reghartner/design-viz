/* #1458 / #1514 Viewing one stored version on its own, shared by the artifact Workbench read-only
   view (workbench/artifact-reader.js) and the hosted Workbench's library reader
   (library.workbench.js). A Version picker lists Latest and the stored versions, newest first;
   History's "View this version" (history.setViewer) and the picker open a version. While one is
   shown, a high-contrast banner says which version it is and that it is not the latest, and offers
   Back to latest. A missing or invalid version file is reported and the latest stays.

   When the newest stored copy is the latest diagram (opts.sameAsLatest), that version is listed
   once, as Latest, and viewing it shows the latest: the not-latest banner never shows over the
   latest diagram. Otherwise the newest stored version is listed on its own, and Latest is
   labelled opts.unlistedLatest.

   opts: {document, history (initWorkbenchArtifactHistory), pickerHost, bannerHost,
   bannerBefore (optional: the banner and the error go before this child of bannerHost),
   render(page) (show a stored version), renderLatest() (show the latest again),
   errors(page) (the validator's errors for a normalized stored copy), sameAsLatest(text),
   unlistedLatest (the Latest label otherwise), onState(old) (an older version is shown, or not)}.
   The picker is appended to pickerHost; the banner and the error go into bannerHost. */
function initArtifactVersionView(opts){
  var doc=opts.document,history=opts.history,versions=[],profiles={},shown='latest',token=0,closed=false,newestIsLatest=false;
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  var picker=el('select',{id:'artifact-version-picker',className:'artifact-version-picker',hidden:true},opts.pickerHost);
  picker.setAttribute('aria-label','Version');picker.dataset.latest='true';
  var banner=el('div',{id:'artifact-version-banner',className:'artifact-version-banner',hidden:true});banner.setAttribute('role','status');
  var bannerText=el('span',{},banner),back=el('button',{type:'button',className:'artifact-version-back',textContent:'Back to latest'},banner);
  var error=el('p',{id:'artifact-version-error',className:'artifact-version-error',hidden:true});error.setAttribute('role','alert');
  [banner,error].forEach(function(node){opts.bannerHost.insertBefore(node,opts.bannerBefore || null);});

  function newest(){return versions.length?versions[versions.length-1].n:null;}
  function state(){
    var old=shown!=='latest';
    picker.value=old?String(shown):'latest';picker.dataset.latest=String(!old);
    banner.hidden=!old;if(opts.onState)opts.onState(old);
  }
  function showLatest(){
    token++;if(shown!=='latest'){shown='latest';opts.renderLatest();}
    state();
  }
  function showVersion(n){
    var entry=versions.filter(function(item){return item.n===n;})[0],run=++token;
    if(!entry){showLatest();return;}
    if(newestIsLatest && n===newest()){error.hidden=true;showLatest();return;}
    error.hidden=true;
    history.copy(n).then(function(text){
      if(text==null)throw Error('the file is missing');
      var raw;try{raw=JSON.parse(text);}catch(ex){throw Error('it is not valid JSON');}
      var page=normalize(raw),errors=opts.errors(page);
      if(errors.length)throw Error(errors[0]);
      return page;
    }).then(function(page){
      if(run!==token || closed)return;
      shown=n;opts.render(page);
      var described=history.describe(entry,profiles),named=entry.by || typeof entry.author==='string' && entry.author;
      bannerText.textContent='You are viewing version '+n+' of '+newest()+', saved '+described.when+
        (named?' by '+described.who+'.':'. '+ARTIFACT_OUTSIDE_NOTE+'.')+' This is not the latest version.';
      state();
    }).catch(function(ex){
      if(run!==token || closed)return;
      error.textContent='Version '+n+' could not be opened: '+(ex && ex.message || ex)+'. The latest version is shown.';error.hidden=false;
      showLatest();
    });
  }
  picker.addEventListener('change',function(){if(picker.value==='latest'){error.hidden=true;showLatest();}else showVersion(Number(picker.value));});
  back.addEventListener('click',function(){showLatest();picker.focus();});
  history.setViewer(function(n){showVersion(n);});
  function label(entry){
    var described=history.describe(entry,profiles);
    return ['Version '+entry.n,described.when,described.who].concat(entry.note && entry.note!==described.who?[entry.note]:[]).filter(Boolean).join(' · ');
  }
  function rebuild(){
   return history.versions().then(function(found){
    if(closed || !found.versions.length)return;
    versions=found.versions;profiles=found.profiles;
    return history.copy(newest()).catch(function(){return null;}).then(function(text){
      if(closed)return;
      var same=newestIsLatest=text!=null && opts.sameAsLatest(text)===true,listed=same?versions.slice(0,-1):versions;
      picker.replaceChildren();
      if(!listed.length){picker.hidden=true;return;}
      el('option',{value:'latest',textContent:same?'Latest · '+label(versions[versions.length-1]):opts.unlistedLatest},picker);
      listed.slice().reverse().forEach(function(entry){el('option',{value:String(entry.n),textContent:label(entry)},picker);});
      picker.hidden=false;state();
    });
   }).catch(function(){});
  }
  rebuild();
  return {
    // Whether an older version is shown.
    old:function(){return shown!=='latest';},
    // Apply the current state again (the artifact view calls it after adding Edit).
    refresh:state,
    /* The latest diagram changed under this view (#1464: an accepted agent proposal): show it as
       Latest and list the versions again. The caller renders the new latest. */
    reset:function(){error.hidden=true;token++;shown='latest';state();rebuild();},
    destroy:function(){
      if(closed)return;closed=true;token++;history.setViewer(null);
      picker.remove();banner.remove();error.remove();
    }
  };
}
