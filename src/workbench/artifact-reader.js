/* #1456 Artifact Workbench read-only view. Every viewer opens the artifact on the saved diagram
   (flowspec.json) rendered by the shared viewer, with History; the editor stays hidden. Edit
   appears only when use('artifact') has publish and user.canEdit() resolves true, the rule
   status boards use (src/viewer/board-edit.js); anyone else never sees it. Edit hands over to
   the editor (opts.edit), which owns drafts and Save.

   #1458: a Version picker (every viewer) and History's "View this version" open a stored
   version (versions/<n>.spec.json) on its own. While one is shown, a high-contrast banner under
   the bar, inside the same sticky top, says it is not the latest and offers Back to latest;
   Edit is not offered. A missing or invalid version file is reported and the latest stays.
   Latest is flowspec.json; the newest stored copy is listed separately only when it differs.

   #1465: editors also get Work with an agent, which copies a handoff naming this artifact's own
   claude.ai link (artifactOwnLink, workbench/artifact-link.js) and its agent guide. The button
   shows "Checking link…", disabled, until that link is checked, so a click always copies at once
   (the clipboard accepts writes only inside the click). Without a
   confirmed link the text carries a paste placeholder and the page says so; when the clipboard
   refuses, the text is shown selected in a read-only box.

   #1511: claude.ai comment pins use a published Flowview page's code (wireArtifactComments,
   src/viewer/artifact-comments.js), registered once per page load; it follows each render (the
   latest or a stored version) and is destroyed with this view, so the editor reports no pins.

   opts: {document, window, text (flowspec.json), skin(page), history, edit()}.
   section.dataset.access: pending until the runtime answers, then read or edit. */
function initWorkbenchArtifactReader(opts){
  var doc=opts.document,win=opts.window,latestText=opts.text,latest=normalize(JSON.parse(latestText)),closed=false,agent=null;
  var linkTimer=null; // the Work with an agent link check's 10 s limit; cleared when the view goes
  var history=opts.history,versions=[],profiles={},shown='latest',token=0,editButton=null;
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  var workspace=doc.getElementById('workbench-workspace');
  var section=el('section',{id:'artifact-reader',className:'artifact-reader'});
  section.setAttribute('aria-label','Diagram, read only');section.dataset.access='pending';
  // The bar, the not-latest banner and version errors share one sticky top: none scrolls away.
  var top=el('div',{className:'artifact-reader-top'},section);
  var bar=el('div',{className:'artifact-reader-bar'},top);
  var title=el('h1',{className:'artifact-reader-title',textContent:latest.title || 'Diagram'},bar);
  el('span',{className:'canon-library-badge',textContent:'Read only'},bar);
  var actions=el('div',{className:'artifact-reader-actions'},bar);
  var picker=el('select',{id:'artifact-version-picker',className:'artifact-version-picker',hidden:true},actions);
  picker.setAttribute('aria-label','Version');picker.dataset.latest='true';
  var banner=el('div',{id:'artifact-version-banner',className:'artifact-version-banner',hidden:true},top);banner.setAttribute('role','status');
  var bannerText=el('span',{},banner),back=el('button',{type:'button',className:'artifact-version-back',textContent:'Back to latest'},banner);
  var error=el('p',{id:'artifact-version-error',className:'artifact-version-error',hidden:true},top);error.setAttribute('role','alert');
  // History's "since you last looked" offer: its own row in the sticky top, below the banner.
  var notices=el('div',{className:'artifact-reader-notices'},top);
  var view=el('div',{id:'artifact-reader-view',className:'docview'},section);
  var header=doc.querySelector('.workbench-header');
  if(header)header.after(section);else doc.body.appendChild(section);
  workspace.hidden=true;doc.body.classList.add('artifact-reading');
  history.mount(actions,notices);
  var ctl=null,canvas=null,comments=null;
  function render(page){
    if(canvas)canvas.destroy();if(ctl)ctl.destroy();canvas=ctl=null;view.replaceChildren();
    var skin=opts.skin(page);applySkinClasses(doc.body,view,skin);title.textContent=page.title || 'Diagram';
    ctl=renderPage(view,page,skin,null,{autoplay:false});canvas=initViewerExploreCanvas(ctl,view,{});
    if(comments)comments.follow(ctl);
    barSize();
  }
  // The viewer's fixed document navigation and full-window canvas start below the sticky top, as
  // the Canon library reader places them below its header (library.workbench.js).
  function barSize(){
    var height=Math.ceil(top.getBoundingClientRect().height),nav=view.querySelector('.explore-navigation');
    view.style.setProperty('--flowview-navigation-top',height+'px');
    if(nav)view.style.setProperty('--flowview-navigation-bottom',Math.ceil(height+nav.getBoundingClientRect().height+8)+'px');
  }
  try{render(latest);}
  catch(ex){if(ctl)ctl.destroy();section.remove();doc.body.classList.remove('artifact-reading');throw ex;}
  var topObserver=new ResizeObserver(barSize);topObserver.observe(top);
  // Inert without window.claude or the declared comments capability.
  if(typeof wireArtifactComments==='function')comments=wireArtifactComments(ctl,view,win);

  function newest(){return versions.length?versions[versions.length-1].n:null;}
  function state(){
    var old=shown!=='latest';
    picker.value=old?String(shown):'latest';picker.dataset.latest=String(!old);
    banner.hidden=!old;if(editButton)editButton.hidden=old;
  }
  function showLatest(){
    token++;if(shown!=='latest'){shown='latest';render(latest);}
    state();
  }
  function showVersion(n){
    var entry=versions.filter(function(item){return item.n===n;})[0],run=++token;
    if(!entry){showLatest();return;}
    error.hidden=true;
    history.copy(n).then(function(text){
      if(text==null)throw Error('the file is missing');
      var raw;try{raw=JSON.parse(text);}catch(ex){throw Error('it is not valid JSON');}
      var page=normalize(raw),errors=artifactSpecErrors(page);
      if(errors.length)throw Error(errors[0]);
      return page;
    }).then(function(page){
      if(run!==token || closed)return;
      shown=n;render(page);
      var described=history.describe(entry,profiles);
      bannerText.textContent='You are viewing version '+n+' of '+newest()+', saved '+described.when+
        (entry.by?' by '+described.who+'.':'. '+ARTIFACT_OUTSIDE_NOTE+'.')+' This is not the latest version.';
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
  /* Latest is flowspec.json. When it is the newest stored copy, that version is listed once, as
     Latest, so the not-latest banner can never show over the latest diagram. When Claude
     republished it without a Save, it is not yet a version and the newest stored version is
     listed (and marked not latest) on its own. */
  function buildPicker(){
   return history.versions().then(function(found){
    if(closed || !found.versions.length)return;
    versions=found.versions;profiles=found.profiles;
    return history.copy(newest()).catch(function(){return null;}).then(function(text){
      if(closed)return;
      var same=text===latestText,listed=same?versions.slice(0,-1):versions;
      picker.replaceChildren();
      if(!listed.length){picker.hidden=true;return;}
      el('option',{value:'latest',textContent:same?'Latest · '+label(versions[versions.length-1]):'Latest · not yet saved as a version'},picker);
      listed.slice().reverse().forEach(function(entry){el('option',{value:String(entry.n),textContent:label(entry)},picker);});
      picker.hidden=false;state();
    });
   }).catch(function(){});
  }
  buildPicker();
  /* #1464: an accepted agent proposal is the new latest version; this view keeps running after
     its own files publish, so it shows it and rebuilds the picker from the saved history. */
  function replaceLatest(text){
    latestText=text;latest=normalize(JSON.parse(text));error.hidden=true;
    token++;shown='latest';render(latest);state();buildPicker();
  }

  function destroy(){
    if(closed)return;closed=true;token++;history.setViewer(null);
    if(linkTimer!=null){win.clearTimeout(linkTimer);linkTimer=null;}
    if(agent)agent.destroy();
    if(comments)comments.destroy();
    topObserver.disconnect();canvas.destroy();ctl.destroy();section.remove();doc.body.classList.remove('artifact-reading');
  }
  function offerEdit(){
    editButton=el('button',{type:'button',id:'artifact-edit',className:'rbtn',textContent:'Edit',title:'Edit this diagram; Save stores a new version'},actions);
    editButton.addEventListener('click',function(){destroy();opts.edit(latestText);});
    state();
  }
  function offerHandoff(artifact){
    /* The clipboard accepts a write only inside the viewer's click, so the click must copy at
       once: the button stays disabled until the link check has settled (a confirmed link, or
       null for the placeholder), and the click then writes that text synchronously. */
    var settled=false,link=null,run=0;
    var button=el('button',{type:'button',id:'artifact-agent-handoff',className:'bbtn',textContent:'Checking link…',disabled:true,
      title:'Copy a request for a Claude session to change this diagram; you review its proposal here'},actions);
    var panel=el('div',{id:'artifact-agent-handoff-panel',className:'artifact-handoff',hidden:true},notices);
    function settle(found){
      if(closed)return;
      // A confirmed link may still arrive after the time limit; it then replaces the placeholder.
      if(found)link=found;
      if(settled)return;
      settled=true;button.disabled=false;button.textContent='Work with an agent';
    }
    artifactOwnLink(win,artifact).then(settle);
    // A check that never answers must not keep the button disabled: after 10 s it offers the placeholder.
    linkTimer=win.setTimeout(function(){linkTimer=null;settle(null);},10000);
    function show(message,text){
      panel.replaceChildren();
      var status=el('p',{id:'artifact-agent-handoff-status',className:'artifact-handoff-status',textContent:message},panel);status.setAttribute('role','status');
      if(text!=null){
        var box=el('textarea',{id:'artifact-agent-handoff-text',className:'artifact-handoff-text',readOnly:true,rows:3,value:text},panel);
        box.setAttribute('aria-label','Handoff for a Claude session');
        panel.hidden=false;box.focus();box.select();
      }
      var close=el('button',{type:'button',className:'bbtn',textContent:'Close'},panel);
      close.addEventListener('click',function(){panel.hidden=true;panel.replaceChildren();button.focus();});
      panel.hidden=false;
    }
    button.addEventListener('click',function(){
      if(!settled)return;
      var mine=++run,text=artifactHandoffText(link),note=link?'':' This page could not confirm its own link: replace '+
        ARTIFACT_LINK_PLACEHOLDER+' with this artifact\'s link before you send it.';
      var clipboard=null,written;
      try{clipboard=win.navigator.clipboard;}catch(ex){clipboard=null;}
      // Called here, in the click handler itself; only its answer is awaited.
      try{
        if(!clipboard || typeof clipboard.writeText!=='function')throw Error('no clipboard');
        written=Promise.resolve(clipboard.writeText(text));
      }catch(ex){written=Promise.reject(ex);}
      written.then(function(){
        if(mine===run && !closed)show('Copied. Paste it into a Claude session.'+note,null);
      },function(){
        if(mine===run && !closed)show('Copy this text into a Claude session.'+note,text);
      });
    });
  }
  var claude=null,runtimeArtifact=null;try{claude=win.claude;}catch(ex){claude=null;}
  if(!claude || typeof claude.use!=='function')section.dataset.access='read';
  else{
    // use() never rejects by contract; guard anyway. Only a true canEdit() offers Edit.
    Promise.all([
      Promise.resolve().then(function(){return claude.use('artifact');}).catch(function(){return null;}),
      Promise.resolve().then(function(){return claude.use('user');}).catch(function(){return null;})
    ]).then(function(found){
      var artifact=found[0],user=found[1];runtimeArtifact=artifact;
      if(!artifact || typeof artifact.publish!=='function' || !user || typeof user.canEdit!=='function')return false;
      return Promise.resolve(user.canEdit()).catch(function(){return false;});
    }).then(function(canEdit){
      if(closed)return;
      section.dataset.access=canEdit===true?'edit':'read';
      if(canEdit===true){
        offerEdit();offerHandoff(runtimeArtifact);
        // #1464: agent proposals are reviewed by editors only.
        if(opts.agent)agent=opts.agent({host:notices,latestText:function(){return latestText;},replaceLatest:replaceLatest});
      }
    });
  }
  return {destroy:destroy};
}
