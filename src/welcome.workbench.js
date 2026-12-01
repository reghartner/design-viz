/* Local project entry and agent handoff. Project writes belong to the builder. */
function welcomeBlankSpec(title){
  return {page:{title:title || 'Untitled project',skin:'pastel',blocks:[{heading:'Your diagram',diagram:{nodes:{},rows:[[]],edges:[],steps:[]}}]}};
}

function welcomeRepository(raw, revision){
  var url;
  try { url = new URL(String(raw).trim()); } catch (ex){ return {error:'Enter a full GitHub repository URL, starting with https://.'}; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    return {error:'Use an HTTPS repository URL without credentials, a query, or a fragment.'};
  var path = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '');
  if (path.split('/').filter(Boolean).length !== 2)
    return {error:/*@company:example-repository*/'Use the repository root, such as https://github.com/your-team/design-viz.'};
  revision = String(revision || '').trim();
  if (!revision || /[\s?#]/.test(revision)) return {error:'Enter a branch, tag, or commit without spaces, ? or #.'};
  var repository = url.origin + path;
  return {repository:repository, revision:revision,
    skill:repository + '/blob/' + encodeURIComponent(revision) + '/.claude/skills/hld-to-page/SKILL.md'};
}

var WELCOME_TECHNICAL_LEVELS = {
  business:'Technical level: story. Tell it in plain language: people, places, devices, app screens and outcomes, with the backend as a few plainly named boxes. Do not ask me technical questions; decide those from the evidence and list them in the ledger under “Decisions I made”.',
  mixed:'Technical level: mixed. Tell the story and name the main services, with plain captions. Ask me technical questions only if the answer changes what the audience sees. Use the Backstage catalog and code you can find, and list gaps and your other technical decisions in the ledger under “Decisions I made”.',
  engineering:'Technical level: engineering. Show every service hop, API, failure mode and code reference. If you need my Backstage catalog or code and I have not provided them, ask where they are.'
};

function welcomeAgentPrompt(kind, brief, audience, repository, level){
  var task = {
    design:'Create a Flowview diagram from the design, documentation, or system description I provide.',
    code:'Create a Flowview diagram explaining a specific flow in my codebase. Find and cite the implementation that supports each important step.',
    improve:'Improve the Flowview spec I provide using its source material. Preserve existing supported behavior and paths while making the explanation clearer.'
  }[kind] || 'Create a Flowview diagram from my source material.';
  return [task, '', 'First read and follow the Flowview authoring skill:', repository.skill,
    'Toolkit repository: ' + repository.repository + ' (revision: ' + repository.revision + ').',
    'Use an available checkout of that revision, or obtain one if needed. Resolve the skill’s referenced files in that checkout.', '',
    'Audience: ' + audience + '.',
    WELCOME_TECHNICAL_LEVELS[level] || 'Technical level: not chosen. Ask me first whether this is a story, mixed, or engineering diagram.',
    brief.trim() ? 'My brief: ' + brief.trim() : 'Start by locating the source material I provide and identifying the question this diagram should answer.', '',
    'For a new diagram or a changed story, ask me your questions in one short batch in this conversation before you plan, and wait for my answers. Cover what my brief and sources leave open: audience and takeaway, the moments the viewer must see, the time span and start time, which outcomes to show, and the starting state. Do not ask again about what I already stated. For a small, fully specified edit, ask only about what blocks it.',
    'Fill the skill’s storyboard worksheet before writing JSON: the story for this audience, what each panel shows, a time table that sets the story time span and each step’s time (panels take their clock and date from the step, so do not set per-panel clocks) and battery drain and charge rates from the sources, every edge each step uses, every panel on every step, and icons that follow state. Ground actors, steps, state changes, failures, and numbers in the sources. Label illustrative values and hypothetical behavior.',
    'Bind services to my Backstage catalog and attach code references with full commit SHAs. Use only identities and code I provide or you can verify, and list any gaps.',
    'Use the pastel skin and target a readable desktop experience. Keep shared events on one timeline when showing multiple perspectives.', '',
    'Deliver an authored .spec.json file and a .ledger.md coverage ledger in my project. For maintained Canon or reference-backed diagrams, follow the skill’s complete Canon validation/publication path and open the reviewed source in Workbench with its approved provider closure. Preserve authored topology references; do not run tools/page_build.py on these maintained diagrams. For ordinary local specs, validate with tools/validate.js. Run the applicable self-audit and inspect the result as the skill directs. Keep the toolkit itself unchanged.',
    'Use tools/page_build.py only when I explicitly request a standalone-output workflow. Workbench File export can produce a read-only HTML snapshot alongside the authored JSON; the HTML is not an editable provider source.',
    'Tell me which .spec.json or Canon entry to open in Flowview Workbench. If you cannot access the skill or run a check, say so clearly rather than claiming it passed.'
  ].join('\n');
}

/* Stable public links identify a document, independent of its source filename. */
function canonDiagramURL(href,id){
  var url=new URL(href);url.search='';url.hash='';url.searchParams.set('diagram',id);return url.href;
}

/* Browse filter links: ?browse&q=&team=&service=&topic=&folder=a/b. `browse`
   marks the Browse fields as ours; without it q/team/... belong to the host. */
var BROWSE_TEXT_FIELDS=['q','team','service','topic'];
function cleanBrowseFilters(value){
  if(!value || typeof value!=='object' || Array.isArray(value))return null;
  var out={};
  BROWSE_TEXT_FIELDS.forEach(function(name){if(typeof value[name]==='string' && value[name] && value[name].length<=300)out[name]=value[name];});
  if(Array.isArray(value.folder)){
    var parts=value.folder.filter(function(part){return typeof part==='string' && part && part.length<=300 && part.indexOf('/')<0;});
    if(parts.length)out.folder=parts;
  }
  return out;
}
function browseFiltersFromQuery(params){
  var raw={};
  BROWSE_TEXT_FIELDS.forEach(function(name){if(params.has(name))raw[name]=params.get(name);});
  if(params.has('folder'))raw.folder=params.get('folder').split('/');
  return cleanBrowseFilters(raw);
}
function browseQueryFields(filters){
  var fields=['browse'];filters=cleanBrowseFilters(filters) || {};
  BROWSE_TEXT_FIELDS.forEach(function(name){if(filters[name])fields.push(name+'='+encodeURIComponent(filters[name]));});
  if(filters.folder)fields.push('folder='+filters.folder.map(encodeURIComponent).join('/'));
  return fields;
}

/* Screens are history entries, not project snapshots. The small visit marker
   only retires an old Canon attachment; authored text stays in the draft owner.
   libraryAvailable=false (a --no-library build) ignores Browse links. */
function createWelcomeNavigation(win, initial, changed, libraryAvailable){
  var key='flowviewWorkbenchEntry', retiredPrefix='dv-workbench-retired-entry-';
  var names=['home','paste','new','build','agent','editor','library','reader'];
  function read(state){
    var value=state && state[key];
    return value && value.v===1 && names.indexOf(value.screen)>=0 &&
      typeof value.visit==='string' && value.visit.length>0 && value.visit.length<100 &&
      Number.isSafeInteger(value.depth) && value.depth>=0 ? value : null;
  }
  var current=read(win.history.state), retiredVisits=new Set();
  if(!current)current={v:1,screen:initial,visit:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),depth:0,canon:!!new URL(win.location.href).searchParams.get('canon')};
  var linked=new URL(win.location.href).searchParams;
  var handoff=readWorkspaceHandoff(win.location.hash);
  if(linked.has('diagram') || handoff){
    current=Object.assign({},current,{screen:'reader',diagram:handoff ? handoff.id : linked.get('diagram'),shareable:true,canon:false});
  }else if(linked.has('browse') && libraryAvailable!==false){
    current=Object.assign({},current,{screen:'library',browse:browseFiltersFromQuery(linked)});
  }
  function wasRetired(route){
    var retired=!!route.retired || retiredVisits.has(route.visit);
    try{retired=retired || win.sessionStorage.getItem(retiredPrefix+route.visit)==='1';}catch(ex){}
    if(retired)retiredVisits.add(route.visit);
    return retired;
  }
  var retired=wasRetired(current);
  function stateWith(route){
    var previous=win.history.state, next;
    if(previous && typeof previous==='object' && !Array.isArray(previous)){
      next={};Object.keys(previous).forEach(function(name){Object.defineProperty(next,name,{value:previous[name],writable:true,enumerable:true,configurable:true});});
    }else next=previous==null?{}:{flowviewPreviousState:previous};
    next[key]=route;return next;
  }
  function cleanCanon(){
    if(!retired || !current.canon)return;
    var url=new URL(win.location.href);
    if(!url.searchParams.has('canon') && !url.searchParams.has('review'))return;
    /* Keep unrelated query bytes (including encoding) and the fragment intact. */
    var fields=url.search.slice(1).split('&').filter(function(field){
      var params=new URLSearchParams(field);return !params.has('canon') && !params.has('review');
    });
    win.history.replaceState(win.history.state,'',url.pathname+(fields.length?'?'+fields.join('&'):'')+url.hash);
  }
  function cleanReaderTarget(target){
    if(!target || typeof target!=='object' || Array.isArray(target) || typeof target.d!=='string' || !target.d || target.d.length>300)return null;
    var out={d:target.d};
    ['v','p','s'].forEach(function(name){if(typeof target[name]==='string' && target[name].length<=300)out[name]=target[name];});
    if(target.m==='step' || target.m==='ambient')out.m=target.m;
    return out;
  }
  function write(screen,replace,diagram,shareable,browse){
    var selected=diagram===undefined?current.diagram:diagram;
    var published=shareable===undefined?current.shareable!==false:shareable;
    var readerTarget=selected===current.diagram?cleanReaderTarget(current.readerTarget):null;
    var filters=screen!=='library'?null:cleanBrowseFilters(browse===undefined && current.screen==='library'?current.browse:browse);
    current={v:1,screen:screen,visit:current.visit,depth:current.depth+(replace?0:1),canon:!!current.canon,retired:retired};
    if(screen==='reader' && typeof selected==='string'){
      current.diagram=selected;current.shareable=published;
      if(readerTarget)current.readerTarget=readerTarget;
    }
    if(filters)current.browse=filters;
    var url=new URL(win.location.href),ownsBrowse=url.searchParams.has('browse');
    var fields=url.search.slice(1).split('&').filter(function(field){
      var params=new URLSearchParams(field);
      if(ownsBrowse && (params.has('browse') || params.has('folder') || BROWSE_TEXT_FIELDS.some(function(name){return params.has(name);})))return false;
      if(handoff && (params.has('canon') || params.has('review')))
        return screen==='reader' && handoff.id===selected && params.has('canon');
      return field && !params.has('diagram') && (screen!=='reader' || !params.has('canon') && !params.has('review'));
    });
    if(handoff && screen!=='reader'){
      var fragment=new URLSearchParams(url.hash.slice(1));fragment.delete('fv');url.hash=fragment.toString();
    }
    if(screen==='reader' && published && typeof selected==='string')fields.push('diagram='+encodeURIComponent(selected));
    if(screen==='library')fields=fields.concat(browseQueryFields(filters));
    win.history[replace?'replaceState':'pushState'](stateWith(current),'',url.pathname+(fields.length?'?'+fields.join('&'):'')+url.hash);
    cleanCanon();
  }
  function move(screen,replace,focus,diagram,shareable){
    if(names.indexOf(screen)<0)return;
    if(screen!==current.screen || replace || diagram!==undefined && diagram!==current.diagram)write(screen,!!replace,diagram,shareable);
    changed(screen,focus);
  }
  function pop(){
    var next=read(win.history.state);
    if(next){current=next;retired=wasRetired(next);}
    else current={v:1,screen:'home',visit:current.visit,depth:0,canon:!!current.canon,retired:retired};
    /* A visited old entry also carries retirement if session storage is blocked. */
    if(retired && !current.retired)write(current.screen,true);else cleanCanon();
    changed(current.screen,true);
  }
  write(current.screen,true); // Claim this entry, without adding an initial Back stop.
  win.addEventListener('popstate',pop);
  return {
    screen:function(){return current.screen;},
    diagram:function(){return current.diagram;},
    shareable:function(){return current.shareable!==false;},
    readerTarget:function(value){
      if(!arguments.length)return cleanReaderTarget(current.readerTarget);
      if(current.screen!=='reader')return;
      var target=cleanReaderTarget(value),next=Object.assign({},current);
      if(target)next.readerTarget=target;else delete next.readerTarget;
      current=next;
      win.history.replaceState(stateWith(current),'',win.location.pathname+win.location.search+win.location.hash);
    },
    /* The current Browse entry's filters; setting them rewrites only the
       Browse query fields of this entry (no new Back stop). */
    browse:function(value){
      if(!arguments.length)return current.screen==='library' && current.browse?cleanBrowseFilters(current.browse):null;
      if(current.screen==='library')write('library',true,undefined,undefined,value || {});
    },
    retired:function(){return retired;},
    go:function(screen,diagram,shareable){move(screen,false,true,diagram,shareable);},
    replace:function(screen,focus){move(screen,true,focus);},
    back:function(){if(current.depth>0)win.history.back();else move('home',false,true);},
    localProject:function(){
      if(!current.canon)return;
      retired=true;retiredVisits.add(current.visit);
      try{win.sessionStorage.setItem(retiredPrefix+current.visit,'1');}catch(ex){}
      write(current.screen,true);
    }
  };
}

function initWorkbenchWelcome(opts){
  var root = document.getElementById('workbench-welcome');
  var editor = document.getElementById('workbench-workspace');
  if (!root || !editor) return {show:function(){}, enterEditor:function(){}, openWorkspace:function(){},localProjectOpened:function(){},canonicalLoaded:function(){}};
  var builder = opts.builder, templates = opts.templates || [];
  var screens = {home:'welcome-home', paste:'welcome-paste-screen', new:'welcome-new-screen', agent:'welcome-agent-screen', library:'welcome-library-screen', reader:'welcome-reader-screen'};
  var screen = 'home', operation = 0, manifestStarted = false, activeReader=null, navigation, library;
  function retireRead(){
    operation++;
    if(activeReader && activeReader.readyState===1){try{activeReader.abort();}catch(ex){}}
    activeReader=null;
  }
  var resume = document.getElementById('welcome-resume');
  var headerResume = document.getElementById('welcome-header-resume');
  var file = document.getElementById('welcome-file');
  var json = document.getElementById('welcome-json');
  var templateGrid = document.getElementById('welcome-templates');
  var filter = 'all';
  var categories = {all:'All examples', engineering:'Engineering', business:'Business & teams', devices:'Connected devices', delivery:'Delivery status'};
  var blank = {name:'Blank diagram', category:'blank', desc:'A clean canvas for your own nodes, connections, and story.',
    spec:welcomeBlankSpec()};
  function el(id){ return document.getElementById(id); }
  function error(id, message){ var target = el(id); target.textContent = message || ''; target.hidden = !message; }
  var recovery=el('workbench-draft-recovery');
  function recoveryError(ex){
    el('workbench-draft-recovery-message').textContent=ex && ex.message || String(ex);
    el('workbench-draft-recovery-result').hidden=true;
    recovery.hidden=false;
    recovery.scrollIntoView({block:'nearest'});
  }
  document.addEventListener('dv:draftarchiveerror',function(event){recoveryError(event.detail.message);});
  el('workbench-draft-recovery-download').addEventListener('click',function(){
    try{builder.downloadRecoveryDraft();}
    catch(ex){recoveryError('The draft could not be downloaded: '+(ex.message || ex));}
  });
  /* Storage housekeeping (#406): the cleanup frees only Flowview's earlier drafts
     and says how much it freed; the current draft goes only after the in-page
     confirmation below. No browser dialogs. */
  function plural(count,noun){return count+' '+noun+(count===1?'':'s');}
  function freedMessage(result){
    return result.archive?'Freed about '+recoveryBytesLabel(result.freed)+' by removing '+plural(result.archive,'earlier draft')+'.':'No earlier drafts were stored, so nothing was freed.';
  }
  el('workbench-draft-recovery-cleanup').addEventListener('click',function(){
    var out=el('workbench-draft-recovery-result');
    try{
      var result=builder.recovery.cleanup();
      out.textContent=freedMessage(result)+(result.archive?' Try the action again.':' Download the current draft to keep it.');out.hidden=false;
      updateResume();
    }catch(ex){recoveryError('Browser storage could not be freed: '+(ex.message || ex));}
  });
  function recoveryResult(message){var out=el('welcome-recovery-result');out.textContent=message;out.hidden=false;}
  function hideRecoveryConfirm(){el('welcome-recovery-confirm').hidden=true;}
  el('welcome-recovery-cleanup').addEventListener('click',function(){
    try{var result=builder.recovery.cleanup();recoveryResult(freedMessage(result)+(result.archive?' The current draft was kept.':''));updateResume();}
    catch(ex){recoveryError('Browser storage could not be freed: '+(ex.message || ex));}
  });
  el('welcome-recovery-draft').addEventListener('click',function(){
    var info=builder.draftInfo();
    el('welcome-recovery-confirm-text').textContent='Remove the current browser draft “'+(info?info.title:'Unfinished diagram')+'”? It is saved nowhere else. Download it first to keep a copy.';
    el('welcome-recovery-confirm').hidden=false;el('welcome-recovery-confirm-remove').focus();
  });
  el('welcome-recovery-confirm-download').addEventListener('click',function(){
    try{builder.downloadRecoveryDraft();}
    catch(ex){recoveryError('The draft could not be downloaded: '+(ex.message || ex));}
  });
  el('welcome-recovery-confirm-keep').addEventListener('click',function(){hideRecoveryConfirm();el('welcome-recovery-draft').focus();});
  el('welcome-recovery-confirm-remove').addEventListener('click',function(){
    try{
      var result=builder.recovery.cleanup({draft:true});hideRecoveryConfirm();
      recoveryResult('Removed the current browser draft and freed about '+recoveryBytesLabel(result.freed)+'.');updateResume();
    }catch(ex){recoveryError('The draft could not be removed: '+(ex.message || ex));}
  });
  function textButton(label,description){
    var button=document.createElement('button');button.type='button';button.className='welcome-text-button';
    button.textContent=label;button.setAttribute('aria-label',label+' '+description);return button;
  }
  function projectTitle(){
    try { var raw = JSON.parse(opts.src.value); return (raw.page || raw).title || 'Untitled project'; }
    catch (ex){ return 'Unfinished diagram'; }
  }
  function updateResume(){
    var current = builder.isProjectOpen(), draft = builder.draftInfo();
    resume.hidden = !current && !draft;
    headerResume.hidden = !current || root.hidden;
    el('welcome-resume-title').textContent = current ? 'Continue ' + projectTitle() : 'Resume ' + (draft ? draft.title : 'your draft');
    var date = draft && new Date(draft.savedAt);
    el('welcome-resume-detail').textContent = current ? 'Your current project is still here, including its undo history.' :
      'Saved in this browser' + (date && Number.isFinite(date.getTime()) ? ' · ' + date.toLocaleString() : '') + '.';
    var earlier=el('welcome-earlier-drafts'),list=el('welcome-earlier-list'),drafts=builder.earlierDrafts(),usage=builder.recovery.footprint();
    earlier.hidden=!drafts.length && !usage.total && el('welcome-recovery-result').hidden;list.replaceChildren();
    drafts.forEach(function(entry){
      var name='Unfinished diagram';try{var raw=JSON.parse(entry.text);name=(raw.page || raw).title || name;}catch(ex){}
      var row=document.createElement('div');row.className='welcome-earlier-entry';
      var button=document.createElement('button');button.type='button';button.className='welcome-button';
      button.textContent=name+' · '+new Date(entry.at).toLocaleString();
      button.addEventListener('click',function(){try{if(builder.restoreEarlierDraft(entry))enterEditor();}catch(ex){recoveryError(ex);}});
      var exportButton=textButton('Export',name),deleteButton=textButton('Delete',name);exportButton.classList.add('welcome-earlier-export');
      exportButton.addEventListener('click',function(){
        try{builder.recovery.exportEarlierDraft(entry);}
        catch(ex){recoveryError('The earlier draft could not be exported: '+(ex.message || ex));}
      });
      deleteButton.addEventListener('click',function(){
        try{var result=builder.recovery.removeEarlierDraft(entry);recoveryResult('Removed “'+name+'” and freed about '+recoveryBytesLabel(result.freed)+'.');updateResume();}
        catch(ex){recoveryError('The earlier draft could not be removed: '+(ex.message || ex));}
      });
      row.appendChild(button);row.appendChild(exportButton);row.appendChild(deleteButton);
      list.appendChild(row);
    });
    var parts=[];
    if(usage.count)parts.push(plural(usage.count,'earlier draft')+' ('+recoveryBytesLabel(usage.archive)+')');
    if(usage.draft)parts.push('current draft ('+recoveryBytesLabel(usage.draft+usage.baseline)+')');
    el('welcome-recovery-storage').textContent=usage.unavailable?'Browser storage is unavailable, so nothing is saved in this browser.':
      'Flowview recovery data in this browser: about '+recoveryBytesLabel(usage.total)+(parts.length?' · '+parts.join(' · '):'')+'. Other site data is never touched.';
    el('welcome-recovery-cleanup').disabled=!usage.archive;
    el('welcome-recovery-draft').hidden=!(draft && !current && usage.draft);
    if(el('welcome-recovery-draft').hidden)hideRecoveryConfirm();
  }
  function selectScreen(name, focus){
    retireRead();
    if(welcomeImport)welcomeImport.retire();
    screen = name;
    Object.keys(screens).forEach(function(key){ el(screens[key]).hidden = key !== name; });
    error('welcome-file-error', '');error('welcome-link-error', '');
    recovery.hidden=true;el('welcome-recovery-result').hidden=true;hideRecoveryConfirm();
    updateResume();
    if (name === 'new') loadManifest();
    if(library && (name==='library' || name==='reader'))library.show(name,navigation.diagram());
    if (focus !== false){
      window.scrollTo(0, 0);
      var target = el(screens[name]).querySelector('h1');
      if (target) target.focus({preventScroll:true});
    }
  }
  function displayEditor(focus){
    retireRead();if(welcomeImport)welcomeImport.retire();screen='editor';
    recovery.hidden=true;
    root.hidden = true; editor.hidden = false; headerResume.hidden = true;
    document.body.classList.remove('welcome-active');
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new CustomEvent('workbench-editor-visible'));
    if(focus!==false){window.scrollTo(0, 0);el('workspace-home').focus({preventScroll:true});}
  }
  function displayWelcome(name,focus){
    if (builder.prepareWelcome) builder.prepareWelcome();
    /* Focus mode hides the header and source reference. Exit through its own control. */
    if (document.body.classList.contains('workspace-focus')) el('workspace-focus').click();
    editor.hidden = true; root.hidden = false;
    document.body.classList.add('welcome-active');
    selectScreen(name,focus);
  }
  function display(screen,focus){
    if(library)library.hide();
    if(screen==='build'){buildWithAgent('external',false,true);return;}
    if(screen==='editor'){
      if(builder.isProjectOpen() || (opts.skipWelcome && !navigation.retired()))displayEditor(focus);
      else{
        try{
          if(builder.restoreDraft()){navigation.localProject();displayEditor(focus);}
          else navigation.replace('home',focus);
        }catch(ex){navigation.replace('home',focus);recoveryError(ex);}
      }
    }else displayWelcome(screen,focus);
  }
  function enterEditor(){navigation.go('editor');}
  function show(){navigation.go('home');}
  function resumeProject(){
    try{
      if (builder.isProjectOpen() || builder.restoreDraft()) enterEditor();
      else { updateResume(); recoveryError('This draft is no longer available. Open a file or start a new project.'); }
    }catch(ex){recoveryError(ex);}
  }
  /* demo: a built-in template's demoLiveStatus metadata (#865). It turns on the
     preview's Demo live status exactly as the checkbox does; the document never holds it. */
  function openSpec(spec, failureId, demo){
    try {
      var opened = builder.loadSpec(JSON.parse(JSON.stringify(spec))); error(failureId, ''); enterEditor();
      if (opened && demo === true && opts.demoLiveStatus) opts.demoLiveStatus(true);
    }
    catch (ex){
      if(ex && ex.code==='DRAFT_ARCHIVE_FAILED'){error(failureId, '');return;}
      error(failureId, ex.message || 'This project could not be opened.');el(failureId).scrollIntoView({block:'nearest'});
    }
  }
  var homeLink=el('workbench-home');
  /* Keep a real, rename-safe navigation target for open-in-new-tab and for
     the no-script fallback. Ordinary clicks retain the in-app history. */
  homeLink.href=window.location.pathname;
  homeLink.addEventListener('click', function(ev){
    if(ev.button!==0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey)return;
    ev.preventDefault();show();
  });
  el('workspace-home').addEventListener('click', show);
  headerResume.addEventListener('click', resumeProject);
  resume.addEventListener('click', resumeProject);
  el('welcome-paste').addEventListener('click', function(){ navigation.go('paste'); json.focus(); });
  el('welcome-library').addEventListener('click',function(){navigation.go('library');});
  el('welcome-new').addEventListener('click', function(){ navigation.go('new'); });
  ['welcome-catalog','welcome-new-catalog'].forEach(function(id){
    el(id).addEventListener('click',function(){builder.openCatalog({newProject:true,onCreated:enterEditor});});
  });
  ['welcome-agent-prompt','welcome-new-prompt'].forEach(function(id){el(id).addEventListener('click',function(){navigation.go('agent');});});
  function buildWithAgent(mode,fresh,replace){
    try{
      if(fresh===undefined)fresh=false;
      if(fresh || !builder.isProjectOpen() && !builder.restoreDraft()){
        if(!builder.loadSpec(welcomeBlankSpec('My story')))throw Error('Could not start a new story. Your draft has not changed.');
      }
      if(replace)navigation.replace('editor',false);else enterEditor();
      builder.startAgent(mode,{newProject:fresh});
    }catch(ex){recoveryError(ex);}
  }
  document.addEventListener('dv:agentnew',function(event){buildWithAgent(event.detail && event.detail.workflow==='embedded'?'embedded':'external',true);});
  ['welcome-agent','welcome-new-agent','welcome-agent-live'].forEach(function(id){el(id).addEventListener('click',function(){
    buildWithAgent('external',id==='welcome-new-agent' || !builder.isProjectOpen() && !builder.draftInfo());
  });});
  el('welcome-agent-paste').addEventListener('click', function(){ navigation.go('paste'); json.focus(); });
  root.querySelectorAll('[data-welcome-back]').forEach(function(button){ button.addEventListener('click', function(){ navigation.back(); }); });
  var welcomeImport=createStagedFileImport({document:document,browser:createBuilderBrowserIO(document,window),surface:root,
    active:function(){return !root.hidden;},begin:function(current){return builder.beginFileOpen(current,false);},
    restoreFocusOnConfirm:false,message:function(message){error('welcome-file-error',message);},confirmed:function(){error('welcome-file-error','');enterEditor();}});
  ['welcome-open', 'welcome-paste-file'].forEach(function(id){ el(id).addEventListener('click', async function(){
    retireRead();var token=operation;
    if(builder.supportsWorkingFile && builder.supportsWorkingFile()){
      if(await builder.chooseWorkingFile(function(){return token===operation && root.isConnected;},function(message){error('welcome-file-error',message);}) && token===operation)enterEditor();
    }else{file.value='';file.click();}
  }); });
  /* Paste takes the same staged path as opening a file, so a consumer that
     references topology acquires its providers from this site's index. */
  el('welcome-paste-form').addEventListener('submit', function(ev){
    ev.preventDefault();
    retireRead();var token=operation;
    function current(){return token===operation && root.isConnected;}
    var opening=builder.beginFileOpen(current,false);
    error('welcome-paste-error', '');
    opening.open(json.value).then(function(ok){
      if(ok && current()){json.removeAttribute('aria-invalid');enterEditor();}
    },function(ex){
      if(!opening.current())return;
      error('welcome-paste-error', ex.message || 'This JSON could not be opened.'); json.setAttribute('aria-invalid', 'true'); json.focus();
    });
  });
  json.addEventListener('input', function(){ error('welcome-paste-error', ''); json.removeAttribute('aria-invalid'); });
  /* The established Open action remains an immediate Flowview JSON open.
     Staging belongs to the new drop surface; changing picker semantics breaks
     existing file-open and provider-context workflows. */
  file.addEventListener('change', function(){
    var selected = file.files && file.files[0];
    if (!selected) return;
    retireRead();
    var token = operation, reader = new FileReader();activeReader=reader;
    function current(){return token===operation && root.isConnected && file.isConnected;}
    var opening=builder.beginFileOpen(current,false);
    error('welcome-file-error', '');
    reader.onload = async function(){
      if (!opening.current()) return;
      activeReader=null;
      try { if(await opening.open(String(reader.result)) && current())enterEditor(); }
      catch (ex){ if(opening.current()){error('welcome-file-error', 'Could not open “' + selected.name + '”. ' + (ex.message || 'Check the JSON and try again.')); el('welcome-file-error').scrollIntoView({block:'nearest'});} }
    };
    reader.onerror = function(){
      if (!opening.current()) return;
      activeReader=null;
      error('welcome-file-error', 'Could not read “' + selected.name + '”. Choose the file again.');
      el('welcome-file-error').scrollIntoView({block:'nearest'});
    };
    try{reader.readAsText(selected);}catch(ex){reader.onerror();}
  });
  function artwork(entry){
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 300 117'); svg.setAttribute('aria-hidden', 'true');
    var mode = entry.art || 'flow';
    /* Schematic thumbnails, never HTML from a template or hosted manifest. */
    var drawings = {
      home:'<path d="m84 43 64-30 66 30v54H84Z" fill="#fcfffd" stroke="#afc6bb"/><path d="M148 16v79M86 57h127" stroke="#c5d7cc"/><rect x="126" y="65" width="23" height="32" rx="3" fill="#e0ebe4" stroke="#adbfaf"/><circle cx="193" cy="73" r="12" fill="#eadcf0"/><circle cx="104" cy="38" r="7" fill="#b4cabb"/><path d="M58 79h59" stroke="#abaccc" stroke-width="2" stroke-dasharray="4 4"/><circle cx="54" cy="79" r="8" fill="#c6bedf"/>',
      trace:'<rect x="52" y="26" width="192" height="64" rx="7" fill="#fff" stroke="#c3bfd6"/><path d="M84 38v42m39-42v42m40-42v42m40-42v42" stroke="#ece9f2"/><rect x="66" y="37" width="153" height="8" rx="3" fill="#bdb2db"/><rect x="94" y="53" width="49" height="8" rx="3" fill="#b2cec9"/><rect x="144" y="53" width="62" height="8" rx="3" fill="#e4c7ad"/><rect x="169" y="69" width="33" height="8" rx="3" fill="#c3b8dd"/>',
      phone:'<rect x="169" y="17" width="49" height="86" rx="9" fill="#fff" stroke="#a4bab7"/><rect x="176" y="28" width="35" height="33" rx="4" fill="#d3e6da"/><path d="M181 69h25m-25 8h19m-19 8h22" stroke="#b8c7be" stroke-width="3"/><path d="M95 40h62m-62 35h62" stroke="#c2c3d5" stroke-dasharray="4 4"/><rect x="67" y="27" width="43" height="25" rx="5" fill="#ece9f7" stroke="#c7bcdf"/><rect x="67" y="62" width="43" height="25" rx="5" fill="#e3eee9" stroke="#b1c6b9"/>',
      branch:'<path d="M61 59h73m28 0h78m-91-5V29h91m-91 35v25h91" stroke="#c2b9d4" stroke-width="1.7" fill="none"/><rect x="33" y="42" width="48" height="33" rx="7" fill="#fff" stroke="#c1b5d6"/><path d="m149 43 17 16-17 16-17-16Z" fill="#e6ddf2" stroke="#beaed4"/><rect x="212" y="16" width="50" height="27" rx="6" fill="#e5f0e8" stroke="#b7cabb"/><rect x="212" y="47" width="50" height="26" rx="6" fill="#f7eadb" stroke="#dec3a4"/><rect x="212" y="76" width="50" height="26" rx="6" fill="#f6e3e5" stroke="#d8b7be"/>',
      flow:'<path d="M63 61h174M150 53V29" stroke="#bcb5d1" stroke-width="1.7" stroke-dasharray="4 4"/><rect x="25" y="43" width="61" height="39" rx="8" fill="#fff" stroke="#c3bad7"/><rect x="119" y="43" width="61" height="39" rx="8" fill="#e9e3f6" stroke="#bcb0d7"/><rect x="213" y="43" width="61" height="39" rx="8" fill="#fff" stroke="#c3bad7"/><rect x="133" y="12" width="34" height="21" rx="5" fill="#e1ede6" stroke="#b3cabd"/><path d="M39 56h31M39 64h20M135 56h30M135 64h19M228 56h30M228 64h19" stroke="#c0b6d1" stroke-width="3"/>',
      layers:'<rect x="44" y="17" width="212" height="84" rx="9" fill="#fff" stroke="#c5bdd6"/><rect x="53" y="26" width="49" height="66" rx="5" fill="#e9e3f3"/><path d="M113 40h129M113 54h129M113 68h129M113 82h83" stroke="#e1dceb" stroke-width="5"/><rect x="131" y="33" width="47" height="14" rx="4" fill="#b8cfc6"/><rect x="177" y="60" width="46" height="14" rx="4" fill="#d5c2de"/>',
      /* Epic status board: Epic status left; the diagram with its step strip and Edit history right.
         Pastel tints of the live state colors: done, in progress, blocked, to do (dashed). */
      status:'<rect x="44" y="12" width="96" height="93" rx="7" fill="#fff" stroke="#c3cbdc"/><circle cx="62" cy="31" r="8" fill="none" stroke="#e3e7f0" stroke-width="3"/><path d="M62 23a8 8 0 0 1 7.6 10.5" fill="none" stroke="#a6d39a" stroke-width="3"/><rect x="76" y="25" width="50" height="4" rx="2" fill="#d8dcea"/><rect x="76" y="33" width="34" height="3" rx="1.5" fill="#e3e6ef"/><rect x="54" y="50" width="3" height="7" fill="#a6d39a"/><rect x="54" y="62" width="3" height="7" fill="#8fc7ec"/><rect x="54" y="74" width="3" height="7" fill="#e3a9a9"/><rect x="54" y="86" width="3" height="7" fill="#c5d4f1"/><path d="M61 53.5h42m-42 12h42m-42 12h42m-42 12h42" stroke="#e4e7ef" stroke-width="4" stroke-linecap="round"/><rect x="110" y="50.5" width="20" height="6" rx="3" fill="#e0f3da"/><rect x="110" y="62.5" width="20" height="6" rx="3" fill="#d9eefc"/><rect x="110" y="74.5" width="20" height="6" rx="3" fill="#f9e0e0"/><rect x="110" y="86.5" width="20" height="6" rx="3" fill="#eef3ff"/><rect x="150" y="12" width="106" height="58" rx="7" fill="#fff" stroke="#c3cbdc"/><path d="M182 27h8m24 0h8m-20 6v6" stroke="#c7cddb" stroke-width="1.5" stroke-dasharray="3 2"/><rect x="158" y="21" width="24" height="12" rx="3" fill="#e0f3da" stroke="#a6d39a"/><rect x="190" y="21" width="24" height="12" rx="3" fill="#d9eefc" stroke="#8fc7ec"/><rect x="222" y="21" width="24" height="12" rx="3" fill="#eef3ff" stroke="#b5c9ee" stroke-dasharray="3 2"/><rect x="190" y="39" width="24" height="12" rx="3" fill="#f9e0e0" stroke="#e3a9a9"/><path d="M150 56h106" stroke="#e8eaf1"/><circle cx="160" cy="63" r="2.6" fill="#a6d39a"/><circle cx="168" cy="63" r="2.6" fill="#a6d39a"/><circle cx="176" cy="63" r="2.6" fill="#8fc7ec"/><circle cx="184" cy="63" r="2.6" fill="#e3a9a9"/><circle cx="192" cy="63" r="2.6" fill="#c5d4f1"/><rect x="200" y="61.5" width="48" height="3" rx="1.5" fill="#e3e6ef"/><rect x="150" y="75" width="106" height="30" rx="7" fill="#fff" stroke="#c3cbdc"/><path d="M158 84h56m-56 7h80m-80 6h64" stroke="#e1e4ed" stroke-width="3" stroke-linecap="round"/>',
      perspectives:'<rect x="29" y="23" width="106" height="70" rx="8" fill="#fff" stroke="#c2b8d4"/><rect x="165" y="23" width="106" height="70" rx="8" fill="#fff" stroke="#c2b8d4"/><path d="M135 58h30" stroke="#b3a6cb" stroke-width="2"/><path d="m49 53 33-19 33 19v25H49Z" fill="#dfede5" stroke="#b8cabb"/><path d="M181 58h73" stroke="#b8afd0"/><rect x="178" y="47" width="20" height="23" rx="4" fill="#e8def2"/><rect x="208" y="47" width="20" height="23" rx="4" fill="#e8def2"/><rect x="239" y="47" width="20" height="23" rx="4" fill="#e8def2"/>'
    };
    svg.innerHTML = drawings[mode] || drawings.flow;
    return svg;
  }
  function card(entry, isBlank){
    var button = document.createElement('button'); button.type = 'button';
    button.className = 'welcome-template-card' + (isBlank ? ' welcome-blank' : '');
    button.dataset.category = entry.category || 'team';
    var art = document.createElement('span'); art.className = 'welcome-template-art'; art.setAttribute('aria-hidden', 'true');
    if (isBlank){ var plus = document.createElement('span'); plus.textContent = '+'; art.appendChild(plus); } else art.appendChild(artwork(entry));
    button.appendChild(art);
    var copy = document.createElement('span'); copy.className = 'welcome-template-copy';
    function line(cls, value){ var span = document.createElement('span'); span.className = cls; span.textContent = value; copy.appendChild(span); return span; }
    var eyebrow = line('welcome-template-eyebrow', isBlank ? 'Start from scratch' : entry.tag || categories[entry.category] || 'Team template');
    var title = line('welcome-template-title', entry.name); var arrow = document.createElement('span'); arrow.textContent = '↗'; arrow.setAttribute('aria-hidden','true'); title.appendChild(arrow);
    line('welcome-template-desc', entry.desc || 'An editable Flowview project.');
    line('welcome-template-meta', isBlank ? 'No sample nodes. All possibility.' : starterCountLine(entry.spec));
    button.appendChild(copy);
    button.dataset.search = diagramSearchText([eyebrow.textContent, entry.name, entry.desc, categories[entry.category]].concat((entry.categories || []).map(function(key){ return categories[key]; })), isBlank ? null : entry.spec);
    button.addEventListener('click', function(){ openSpec(entry.spec, 'welcome-template-error', !isBlank && entry.demoLiveStatus); });
    return button;
  }
  function renderTemplates(){
    templateGrid.replaceChildren(card(blank, true));
    var shown = templates.filter(function(entry){ return filter === 'all' || entry.category === filter || (entry.categories || []).indexOf(filter) >= 0; });
    shown.forEach(function(entry){ templateGrid.appendChild(card(entry, false)); });
    el('welcome-template-status').textContent = shown.length + ' editable examples · Every project can be changed in the workbench';
    el('welcome-template-filters').querySelectorAll('button').forEach(function(button){ button.setAttribute('aria-pressed', String(button.dataset.category === filter)); });
    filterTemplates();
  }
  /* The text filter narrows the category's built-ins, Blank and team templates alike. */
  function filterTemplates(){
    var query = el('welcome-template-search').value.trim(), needle = query.toLowerCase(), shown = 0, company = 0;
    el('welcome-new-screen').querySelectorAll('.welcome-template-card').forEach(function(card){
      card.hidden = !!needle && card.dataset.search.indexOf(needle) < 0;
      if (!card.hidden){ shown++; if (card.parentElement.id === 'welcome-company-grid') company++; }
    });
    el('welcome-company-templates').hidden = !company;
    var empty = el('welcome-template-empty'); empty.hidden = shown > 0;
    empty.textContent = empty.hidden ? '' : 'No templates match “' + query + '”' + (filter === 'all' ? '' : ' in ' + categories[filter]) + '. Try a name, description, tag or service.';
  }
  el('welcome-template-search').addEventListener('input', filterTemplates);
  Object.keys(categories).forEach(function(key){
    var button = document.createElement('button'); button.type = 'button'; button.textContent = categories[key]; button.dataset.category = key;
    button.addEventListener('click', function(){ filter = key; renderTemplates(); }); el('welcome-template-filters').appendChild(button);
  });
  function loadManifest(){
    if (manifestStarted || typeof fetch !== 'function' || window.location.protocol === 'file:') return;
    manifestStarted = true;
    fetch('starters.json', {cache:'no-store'}).then(function(response){
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Team templates could not be loaded (' + response.status + ').');
      return response.text();
    }).then(function(text){
      if (text == null) return;
      var parsed = parseStarterManifest(text);
      if (parsed.error) throw new Error(parsed.error);
      var company = el('welcome-company-grid');
      parsed.entries.forEach(function(entry){ company.appendChild(card(entry, false)); });
      filterTemplates();
      if (parsed.skipped){ el('welcome-manifest-status').textContent = parsed.skipped + ' team template entries were skipped because their name or spec was missing.'; el('welcome-manifest-status').hidden = false; }
    }).catch(function(ex){
      el('welcome-manifest-status').textContent = 'Team templates unavailable. ' + ex.message + ' Built-in examples are ready to use.';
      el('welcome-manifest-status').hidden = false;
    });
  }
  /* The build's site config names the examples gallery ("examples" in site.json);
     without it the links stay hidden. No runtime request decides this. */
  if (typeof WORKBENCH_EXAMPLES === 'string' && WORKBENCH_EXAMPLES){
    document.querySelectorAll('[data-examples-gallery]').forEach(function(link){ link.href = WORKBENCH_EXAMPLES; link.hidden = false; });
  }
  /* Likewise "liveStatusExample" (an https URL the build validated) reveals the
     Live Feature Delivery Status Board row; without it the row stays hidden. */
  if (typeof WORKBENCH_LIVE_STATUS_EXAMPLE === 'string' && WORKBENCH_LIVE_STATUS_EXAMPLE){
    el('welcome-live-status').querySelector('[data-live-status-example]').href = WORKBENCH_LIVE_STATUS_EXAMPLE;
    el('welcome-live-status').hidden = false;
  }
  var repositoryInput = el('welcome-repository'), revisionInput = el('welcome-revision');
  var repositoryKey = 'dv-workbench-authoring-repository-v1', config;
  try { config = JSON.parse(localStorage.getItem(repositoryKey)); } catch (ex){}
  if (config && !welcomeRepository(config.repository, config.revision).error){ repositoryInput.value = config.repository; revisionInput.value = config.revision; }
  function updatePrompt(){
    var repository = welcomeRepository(repositoryInput.value, revisionInput.value);
    error('welcome-repo-error', repository.error || '');
    repositoryInput.setAttribute('aria-invalid', String(!!repository.error));
    el('welcome-copy-prompt').disabled = !!repository.error;
    if (repository.error){ el('welcome-prompt').value = ''; el('welcome-skill-link').hidden = true; return; }
    el('welcome-skill-link').hidden = false;
    el('welcome-skill-link').href = repository.skill;
    el('welcome-repo-link').href = repository.repository;
    var selected = root.querySelector('input[name="welcome-prompt-kind"]:checked');
    var audience = el('welcome-audience');
    el('welcome-prompt').value = welcomeAgentPrompt(selected.value, el('welcome-brief').value, audience.options[audience.selectedIndex].text, repository, audience.value);
    el('welcome-copy-status').textContent = 'Paste into your agent’s conversation.';
    try { localStorage.setItem(repositoryKey, JSON.stringify({repository:repository.repository,revision:repository.revision})); } catch (ex){}
  }
  [repositoryInput, revisionInput, el('welcome-brief'), el('welcome-audience')].forEach(function(input){ input.addEventListener('input', updatePrompt); });
  root.querySelectorAll('input[name="welcome-prompt-kind"]').forEach(function(input){ input.addEventListener('change', updatePrompt); });
  el('welcome-copy-prompt').addEventListener('click', function(){
    var text = el('welcome-prompt').value;
    if (!text) return;
    function fallback(){ el('welcome-prompt').focus(); el('welcome-prompt').select(); el('welcome-copy-status').textContent = 'Prompt selected. Press ⌘C / Ctrl+C to copy.'; }
    if (!navigator.clipboard || !navigator.clipboard.writeText){ fallback(); return; }
    navigator.clipboard.writeText(text).then(function(){ el('welcome-copy-status').textContent = 'Copied. Paste into your agent and attach your sources.'; }, fallback);
  });
  renderTemplates(); updatePrompt();
  var handoff=readWorkspaceHandoff(location.hash),legacyCanon=handoff && new URLSearchParams(location.search).get('canon');
  navigation=createWelcomeNavigation(window,opts.skipWelcome?'editor':'home',display,!el('welcome-library').hidden);
  library=initWorkbenchLibrary({builtin:opts.canon,handoff:handoff,legacyCanon:legacyCanon,selected:navigation.diagram,shareable:navigation.shareable,skin:opts.skin,
    browse:navigation.browse,
    position:navigation.readerTarget,savePosition:navigation.readerTarget,
    open:function(id,published){navigation.go('reader',id,published);},
    unknown:function(value){navigation.replace('home',true);error('welcome-link-error','No published diagram matches “'+value+'”. Choose one from Browse diagrams.');},edit:function(spec,request,direct,topologyContext,target){
    if(direct)builder.preserveDraft();
    if(!builder.loadSpec(spec,request?{title:(spec.page || spec).title || request.id,id:request.id,entity:request.entity || null,digest:request.revision || null,origin:'Backstage'}:null,topologyContext))throw new Error('Could not open the authored source. Your draft has not changed.');
    if(request){var url=new URL(location.href),hash=new URLSearchParams(url.hash.slice(1));hash.delete('fv');url.hash=hash.toString();history.replaceState(history.state,'',url.pathname+url.search+url.hash);}
    if(direct)navigation.replace('editor',true);else enterEditor();
    if(request){builder.navigate(request.target);if(request.action==='build')builder.startAgent();}
    else if(target)builder.navigate(target);
  }});
  display(navigation.screen(),false);
  window.addEventListener('pagehide',function(){retireRead();if(builder.prepareWelcome)builder.prepareWelcome();});
  return {show:show, enterEditor:enterEditor, openWorkspace:enterEditor, buildWithAgent:function(){buildWithAgent('external',true);},
    setSkin:function(skin){if(library && library.setSkin)library.setSkin(skin);},
    localProjectOpened:navigation.localProject,
    canonicalLoaded:function(){if(navigation.screen()==='editor')displayEditor(false);else updateResume();}};
}
