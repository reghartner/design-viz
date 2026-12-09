/* Published indexes contain metadata and relative URLs; specs load on demand.
   Version 1 remains readable for existing deployments and the offline demo. */
function canonLibrarySpec(raw,entry){
  var spec=JSON.parse(JSON.stringify(raw));
  if(entry.canon){
    if(!spec || !spec.page || typeof spec.page!=='object' || Array.isArray(spec.page))throw new Error('Expected a page spec: '+entry.id);
    spec.page.canon=JSON.parse(JSON.stringify(entry.canon));
  }
  if(!spec || spec.page?.canon?.id!==entry.id)throw new Error('Library and spec IDs differ: '+entry.id);
  var errors=FlowCanon.validate(spec).concat(entry.version===3?[]:validate(normalize(spec)).errors);
  if(errors.length)throw new Error('Invalid diagram '+entry.id+': '+errors.join('; '));
  return spec;
}
/* #1495 A library entry's history (tools/canon/history.mjs writes library-history/<id>/ beside
   diagrams.json; tools/canon/library.mjs points at its history.json). null when the entry has
   none or the value is not a same-origin relative history.json. */
function canonLibraryHistoryURL(value,base){
  if(typeof value!=='string')return null;
  try{var url=canonLibrarySpecURL(value,base);}catch(ex){return null;}
  return /\/history\.json$/.test(new URL(url).pathname)?url:null;
}
/* #1514 Whether a stored version's text is the diagram the library publishes now. The published
   spec is the authored file (Canon membership adds page.canon) and a stored version is that file
   at a merge, or, with topology, its resolved form: equal when the JSON matches one of them,
   ignoring key order and page.canon. */
function libraryVersionIsLatest(text,candidates){
  function key(value){
    var copy=JSON.parse(JSON.stringify(value));
    if(copy && copy.page && typeof copy.page==='object')delete copy.page.canon;
    return JSON.stringify(copy,function(name,item){
      return item && typeof item==='object' && !Array.isArray(item)?Object.keys(item).sort().reduce(function(out,k){out[k]=item[k];return out;},{}):item;
    });
  }
  try{var stored=key(JSON.parse(text));}catch(ex){return false;}
  return candidates.some(function(candidate){return candidate!=null && key(candidate)===stored;});
}
function canonLibrarySpecURL(value,base){
  if(typeof value!=='string' || !value || /^[a-z][a-z0-9+.-]*:|^[\/]|[\\?#\x00-\x20]/i.test(value))throw new Error('Diagram spec URL must be a relative JSON file.');
  var url=new URL(value,base);
  if(url.origin!==new URL(base).origin || !/^https?:$/.test(url.protocol) || !/\.json$/i.test(url.pathname))throw new Error('Diagram spec URL must be a same-origin JSON file.');
  return url.href;
}
/* Library cards and templates filter on their labels plus node (service)
   titles, lower-cased for case-insensitive substring matching. */
function diagramSearchText(values,spec){
  var names=[];
  if(spec)FlowCanon.sections(spec).forEach(function(section){
    Object.keys(section.diagram.nodes || {}).forEach(function(id){var node=section.diagram.nodes[id];if(node && typeof node.title==='string')names.push(node.title);});
  });
  return values.concat(names).filter(function(value){return typeof value==='string';}).join('\n').toLowerCase();
}
/* Description and tags are optional; indexes published before them, or with
   malformed values, still load as if the metadata were absent. */
function libraryDescription(value){return typeof value==='string'?value:'';}
/* Folder is optional discovery metadata, never a diagram ID. The last
   directory owns the diagram; only its parents form the browse namespace,
   which a Browse link may name as a filter. */
function libraryNamespace(value){
  if(typeof value!=='string' || value.length>2048 || /[\\\x00-\x1f\x7f]/.test(value))return [];
  var parts=value.split('/');
  if(parts.some(function(part){return !part || part==='.' || part==='..' || part!==part.trim();}))return [];
  if(parts[0]==='diagrams')parts.shift();
  parts.pop();return parts;
}
function libraryInNamespace(entry,namespace){
  return namespace.every(function(part,i){return entry.namespace[i]===part;});
}
function libraryTags(value){return Array.isArray(value)?value.filter(function(tag){return typeof tag==='string' && tag;}):[];}
/* Optional published bindings are never inferred from display names or fetched.
   Ignore malformed records and duplicate identities without trusting their counts. */
function libraryBoundServices(value){
  var seen=new Set(),out=[];
  if(Array.isArray(value))value.forEach(function(service){
    if(!service || !FlowCanon.entityRef(service.entityRef) || seen.has(service.entityRef) || !Number.isSafeInteger(service.edgeCount) || service.edgeCount<0)return;
    seen.add(service.entityRef);
    out.push({entityRef:service.entityRef,label:typeof service.label==='string' && service.label.trim()?service.label.trim():service.entityRef,edgeCount:service.edgeCount});
  });
  // An authored empty summary is meaningful; a wholly malformed list is not.
  if(Array.isArray(value) && value.length && !out.length)return undefined;
  return FlowCanon.sortServiceSummaries(out);
}
/* Only publisher-owned PNG paths with the matching authored revision are
   accepted. No raw markup, remote URLs, traversal, queries or fragments. */
function libraryPreviewData(value,revision){
  if(!value || value.version!==1 || value.revision!==revision || !/^[a-f0-9]{64}$/.test(revision || '') || typeof value.url!=='string' || value.url!==value.url.trim() || !/^library-thumbnails\/[a-f0-9]{64}\/[a-f0-9]{64}\.png$/.test(value.url) || value.width!==960 || value.height!==600)return null;
  return {version:1,url:value.url,revision:revision,width:960,height:600};
}
function libraryTeamName(raw){
  var match=/^([^:]+):([^/]+)\/(.+)$/.exec(raw || '');
  if(!match)return raw || 'Unassigned';
  var name=match[3].replace(/[-_]+/g,' ').replace(/\b\w/g,function(c){return c.toUpperCase();});
  return name+(match[2]!=='default'?' · '+match[2]:'')+(match[1]!=='group'?' ('+match[1]+')':'');
}
function libraryPreviewElement(preview){
  var box=document.createElement('span');box.className='canon-library-preview';
  function fallback(){box.replaceChildren();box.classList.add('canon-library-preview-missing');var note=document.createElement('span');note.textContent='Preview unavailable';var hint=document.createElement('small');hint.textContent='Open to explore this diagram';box.append(note,hint);}
  if(!preview){fallback();return box;}
  var img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';img.width=preview.width;img.height=preview.height;
  img.addEventListener('error',fallback,{once:true});img.src=new URL(preview.url,new URL('diagrams.json',location.href)).href;box.append(img);return box;
}
function parseCanonLibrary(raw){
  if(!raw || ![1,2,3].includes(raw.version) || !Array.isArray(raw.diagrams))throw new Error('Expected a version 1, 2 or 3 diagram library.');
  var ids=new Set();
  return raw.diagrams.map(function(entry){
    if(!entry || typeof entry.id!=='string' || !entry.id.trim() || entry.id.length>200 || ids.has(entry.id))throw new Error('Every library diagram needs a unique ID.');
    ids.add(entry.id);
    var title=typeof entry.title==='string' && entry.title.trim()?entry.title:entry.id;
    if(raw.version===1){
      var spec=canonLibrarySpec(entry.spec,{id:entry.id});
      return {id:entry.id,namespace:libraryNamespace(entry.folder),title:typeof entry.title==='string' && entry.title.trim()?entry.title:spec.page.title || entry.id,description:libraryDescription(spec.page.description),tags:libraryTags(spec.page.tags),contentText:FlowCanon.contentSearchText(spec),boundServices:FlowCanon.serviceSummaries(spec),spec:spec,canon:spec.page.canon,source:entry.source,topologyContext:entry.topologyContext};
    }
    if(!entry.canon || entry.canon.id!==entry.id || FlowCanon.validate({page:{canon:entry.canon}}).length)throw new Error('Invalid diagram membership: '+entry.id);
    canonLibrarySpecURL(entry.specUrl,'https://library.invalid/workbench/diagrams.json');
    if(!entry.counts || ['nodes','steps','panels'].some(function(key){return !Number.isSafeInteger(entry.counts[key]) || entry.counts[key]<0;}))throw new Error('Invalid diagram counts: '+entry.id);
    if(raw.version===3 && !/^[a-f0-9]{64}$/.test(entry.revision || ''))throw new Error('Invalid source revision: '+entry.id);
    var services=Array.isArray(entry.services)?entry.services.filter(function(name){return typeof name==='string';}):[];
    var exports=Array.isArray(entry.exports)?entry.exports.filter(function(name){return typeof name==='string';}):undefined;
    return {id:entry.id,namespace:libraryNamespace(entry.folder),title:title,preview:libraryPreviewData(entry.preview,entry.revision),description:libraryDescription(entry.description),contentText:libraryDescription(entry.contentText),tags:libraryTags(entry.tags),canon:entry.canon,counts:entry.counts,services:services,boundServices:Array.isArray(entry.boundServices)?libraryBoundServices(entry.boundServices):undefined,exports:exports,specUrl:entry.specUrl,history:typeof entry.history==='string'?entry.history:undefined,version:raw.version,revision:entry.revision};
  });
}

/* A Canon edit starts from the reader's authored navigation identity, never
   from DOM positions. This is deliberately the same small vocabulary used by
   workspace handoffs and deep links, so paths with shared steps retain their
   source occurrence instead of collapsing to a visible-step ordinal. */
function canonReaderTarget(ctl){
  if(!ctl || !Array.isArray(ctl.sections))return null;
  var active=ctl.activeTarget || {},rec=null;
  if(active.kind==='diagram')rec=ctl.sections.find(function(item){return item.number===active.section;});
  if(!rec && active.kind==='tab')rec=ctl.sections.find(function(item){return item.stepper && item.tabBlock===active.tabBlock && item.tab===active.tab;});
  if(!rec)rec=ctl.sections.find(function(item){
    return item.stepper && (item.tabBlock==null || ctl.tabBlocks && ctl.tabBlocks[item.tabBlock-1] && ctl.tabBlocks[item.tabBlock-1].active()===item.tab);
  });
  if(!rec || rec.reference==null)return null;
  var target={d:String(rec.reference)},sp=rec.stepper;
  var ownerView=ctl.views && ctl.views.current(rec);
  if(ownerView && !ownerView.legacy)target.v=ownerView.id;
  else if(rec.presentation && rec.presentation.viewId)target.v=rec.presentation.viewId();
  if(sp){
    target.m=sp.mode();
    if(sp.paths && sp.paths().length>1)target.p=sp.path();
    if(target.m==='step')target.s=stepReference(sp.ids(),sp.current().n);
  }
  return target;
}
/* Only acquisition branches can authorize opening an unresolved local draft.
   Provider bodies and their error messages never grant this permission. */
function topologyUnavailable(message){var error=new Error(message);error.topologyUnavailable=true;return error;}
async function readCanonLibraryJSON(response,label){
  if(!response.ok)throw new Error(label+' unavailable ('+response.status+').');
  if(Number(response.headers.get('content-length'))>30*1024*1024)throw new Error(label+' exceeds 30 MB.');
  var text=await response.text();
  if(new TextEncoder().encode(text).length>30*1024*1024)throw new Error(label+' exceeds 30 MB.');
  return JSON.parse(text);
}

/* One read of this site's diagrams.json per page, shared by Browse, the
   reference picker, agent proposals and file opening, made on first need (a
   page that already browsed or read a diagram has it). Only a successful read
   is kept; a 404, a transport failure or a bad body is retried on demand, so
   nothing is ever cached as "unavailable". `fresh` re-reads for Browse, and
   only Browse may `follow` a redirect (as it always has); every other read
   aborts on redirect, so topology never requests another origin, and a
   redirected body Browse did read is refused for topology use. */
var siteRepositoryIndex=(function(){
  var cached=null,pending=null;
  return function(options){
    if(!/^https?:$/.test(new URL(location.href).protocol))return Promise.reject(topologyUnavailable('Referenced topology needs a deployed Workbench. This offline editor has no published diagram library.'));
    if(pending)return pending;
    if(cached && !(options && options.fresh))return Promise.resolve(cached);
    var url=new URL('diagrams.json',location.href).href,redirect=options && options.follow?'follow':'error';
    pending=(async function(){
      var response=await fetch(url,{cache:'no-cache',redirect:redirect}),raw=null;
      if(response.status!==404){
        // Only a body shaped like a diagram library counts as a read; any
        // other JSON (for example a placeholder) is "no library" and is not kept.
        var body=await readCanonLibraryJSON(response,'Repository catalog');
        if(body && [1,2,3].includes(body.version)){parseCanonLibrary(body);raw=body;}
      }
      return {status:response.status,redirected:!!response.redirected,raw:raw,url:url};
    })();
    pending.then(function(result){if(result.raw)cached=result;pending=null;},function(){pending=null;});
    return pending;
  };
})();

/* Acquisition pins this site's index automatically wherever providers are
   needed; frozen providers are never reloaded or replaced. Only an explicit
   refresh (below) may adopt a later index, and only when every frozen
   provider keeps its revision. */
function createTopologyCatalogLoader(context){
  var catalog=context && context.catalog;
  if(!catalog || catalog.version!==3 || !context.catalogURL || !/^https?:$/.test(new URL(location.href).protocol))throw new Error('Referenced topology is unavailable. Loading missing providers requires a deployed version 3 authored-source repository catalog. Offline and legacy libraries do not provide one.');
  var entries=parseCanonLibrary(catalog),base=new URL(context.catalogURL);
  if(base.origin!==new URL(location.href).origin || !/\.json$/.test(base.pathname) || base.search || base.hash)throw new Error('The frozen catalog address is unavailable at this origin. Reopen Canon here.');
  context=JSON.parse(JSON.stringify(context));
  var requests=new Map();
  (context.specs || []).forEach(function(source){requests.set(source.page.canon.id,Promise.resolve(source));});
  function source(entry){
    if(!requests.has(entry.id)){
      var request=(async function(){
        var response=await fetch(canonLibrarySpecURL(entry.specUrl,base),{cache:'no-cache',redirect:'error'});
        var raw=canonLibrarySpec(await readCanonLibraryJSON(response,'Provider '+entry.id),entry);
        try{await verifyWorkspaceHandoff(raw,{id:entry.id,revision:entry.revision},window.crypto);}
        catch(ex){var mismatch=new Error('Source revision mismatch for '+entry.id+': it was republished after this session pinned the library. Use the latest published library, or reopen the diagram; your draft has not changed.');mismatch.revisionMismatch=true;throw mismatch;}
        return raw;
      })().catch(function(ex){
        // Share in-flight work, but cache only verified successful sources.
        // A retry still checks the original revision lock; it is not a refresh.
        if(requests.get(entry.id)===request)requests.delete(entry.id);
        throw ex;
      });
      requests.set(entry.id,request);
    }
    return requests.get(entry.id);
  }
  return {entries:entries,load:async function(id,currentContext){
    var frozen=currentContext || context;
    var specs=new Map(frozen.specs.map(function(spec){return [spec.page.canon.id,spec];})),visited=new Set();
    async function visit(key){
      if(visited.has(key))return;visited.add(key);
      var entry=entries.find(function(item){return item.id===key;});
      if(!entry)throw topologyUnavailable('Missing authored provider '+key+' in the frozen catalog.');
      var raw=await source(entry);specs.set(key,raw);
      for(var dependency of FlowTopology.dependencies(raw))await visit(dependency);
    }
    await visit(id);
    var expanded=Object.assign({},frozen,{specs:Array.from(specs.values())});
    var resolved=FlowTopology.materialize(expanded.specs);
    return {context:JSON.parse(JSON.stringify(expanded)),source:JSON.parse(JSON.stringify(specs.get(id))),resolved:resolved.find(function(spec){return spec.page.canon.id===id;})};
  }};
}

function authoredTopologyDependencies(raw){
  var source=raw && !raw.page && (raw.nodes || raw.rows || raw.topologyImports || raw.topologyExports)?{page:{sections:[{diagram:raw}]}}:raw;
  return FlowTopology.dependencies(source);
}

/* Prepare a private review context from the browser's approved catalog only.
   Proposal JSON supplies provider IDs, never catalog addresses or snapshots.
   A draft without a context pins this site's index here, so an agent never
   receives an instruction that only a human at the UI could follow. */
async function prepareTopologyProposal(raw,context,local){
  var dependencies=authoredTopologyDependencies(raw);
  if(!dependencies.length)return context;
  if(!context)context=await connectTopologyRepository({page:{sections:[{diagram:{nodes:{},rows:[[]]}}]}});
  var missing=dependencies.filter(function(id){return !context.specs.some(function(spec){return spec.page.canon.id===id;});});
  if(!missing.length)return context;
  if(context.local){
    // #883: a local consumer reads and validates the proposal's whole provider closure
    // from the source it already uses: the helper's attached snapshot (exactly that
    // closure) or the repository grant. A local context never falls back to the
    // deployed site library. Frozen providers stay frozen (only a refresh replaces
    // them); the providers this proposal adds join the context, as a pinned catalog's do.
    if(local && (local.sources || local.directory)){
      var source=JSON.stringify(raw),acquired=local.sources?await readSuppliedLocalTopology(source,local.sources):
        await readLocalRepositoryTopology(local.directory,source,local.path || null,null,local.selectionId || null);
      var frozen=new Set(context.specs.map(function(spec){return spec.page.canon.id;}));
      return Object.assign({},context,{specs:context.specs.concat(acquired.specs.filter(function(spec){var id=spec.page.canon.id;return id!==acquired.id && !frozen.has(id);}))});
    }
    // A consumer opened from the repository root reopens it; any other local consumer
    // selects its source repository through its helper (#883 F3).
    var missingMessage='The frozen local repository snapshot is missing provider '+missing.join(', ')+'. ';
    if(context.localSource && context.localSource.path)throw topologyUnavailable(missingMessage+'Reopen the repository root containing canon.json to load its complete import closure.');
    throw topologyUnavailable(missingMessage+'Run python3 "<diagram folder>/.flowview-agent/folder-agent.py" refresh-sources --source-repo <repository> first to select this consumer\'s provider repository, then propose again.');
  }
  var loader=createTopologyCatalogLoader(context),prepared=context;
  for(var id of missing)prepared=(await loader.load(id,prepared)).context;
  return prepared;
}

/* Opening a diagram file/folder authorizes acquisition from this site's
   repository. Reuse approved frozen providers, never file-supplied context.
   A different consumer gets private membership instead of borrowing Canon's ID. */
async function prepareAuthoredTopology(raw,context){
  var page=raw && (raw.page || raw),dependencies=authoredTopologyDependencies(raw);
  var sameConsumer=context && (context.ephemeral===true || page && page.canon && page.canon.id===context.id);
  if(!dependencies.length)return sameConsumer?context:null;
  var scaffold={page:{sections:[{diagram:{nodes:{},rows:[[]]}}]}};
  if(!context)context=await connectTopologyRepository(scaffold);
  else if(!context.local && (!context.catalog || context.catalog.version!==3) && dependencies.some(function(id){return !context.specs.some(function(spec){return spec.page.canon.id===id;});})){
    // A backend snapshot may be complete without a catalog. Only a missing
    // provider needs this site's index; all prior provider bytes stay frozen.
    var repository=await connectTopologyRepository(scaffold);
    context=Object.assign({},context,{catalog:repository.catalog,catalogURL:repository.catalogURL});
  }
  if(!sameConsumer && !context.ephemeral){
    context=JSON.parse(JSON.stringify(context));
    var ids=new Set(context.specs.map(function(spec){return spec.page.canon.id;}));
    ((context.catalog || {}).diagrams || []).forEach(function(entry){ids.add(entry.id);});
    var id='workbench-draft',suffix=2;while(ids.has(id))id='workbench-draft-'+suffix++;
    context.id=id;context.ephemeral=true;
    // A copied consumer does not inherit the registered source path of the
    // diagram whose providers it reuses. Refresh needs a new explicit binding.
    delete context.localSource;
    context.specs.push({page:{canon:{version:1,id:id,kind:'design',owner:'group:default/workbench-draft'},sections:[{diagram:{nodes:{},rows:[[]]}}]}});
  }
  // The auxiliary consumer is already resolvable while each missing dependency
  // loads; the complete authored folder source is validated only after closure.
  return prepareTopologyProposal(raw,context);
}

/* A local draft pins this site's authored-source catalog automatically.
   Its synthetic consumer membership exists only in this auxiliary context;
   saved JSON remains an ordinary local document with topologyImports. */
async function connectTopologyRepository(raw){
  var index=await siteRepositoryIndex();
  if(index.redirected)throw new Error('This Workbench redirects its diagram library elsewhere, so referenced topology is unavailable here.');
  if(!index.raw)throw topologyUnavailable('This Workbench has no published diagram library, so referenced topology is unavailable here. Local exports still work.');
  var catalog=index.raw,catalogURL=new URL(index.url);
  if(!catalog || catalog.version!==3)throw topologyUnavailable('Referenced topology is unavailable here: this Workbench publishes a version '+(catalog && catalog.version)+' diagram library, and a version 3 authored-source repository catalog is required.');
  var entries=parseCanonLibrary(catalog),ids=new Set(entries.map(function(entry){return entry.id;})),id='workbench-draft',suffix=2;
  while(ids.has(id))id='workbench-draft-'+suffix++;
  var value=JSON.parse(JSON.stringify(raw)),spec;
  if(value && value.page && typeof value.page==='object' && !Array.isArray(value.page))spec=value;
  else if(value && (value.nodes || value.rows || Object.prototype.hasOwnProperty.call(value,'topologyImports') || Object.prototype.hasOwnProperty.call(value,'topologyExports')))spec={page:{sections:[{diagram:value}]}};
  else spec={page:value};
  if(!spec.page || typeof spec.page!=='object' || Array.isArray(spec.page))throw new Error('Open a valid diagram before connecting the repository catalog.');
  spec.page.canon={version:1,id:id,kind:'design',owner:'group:default/workbench-draft'};
  return {version:1,id:id,ephemeral:true,specs:[spec],catalog:JSON.parse(JSON.stringify(catalog)),catalogURL:catalogURL.href};
}

/* Adopt a later deployment of the index without touching frozen providers:
   every provider already frozen in the session must keep its published
   revision, otherwise the draft has to be reopened. */
function frozenRevisionsUnchanged(context,catalog){
  var before=new Map(((context.catalog || {}).diagrams || []).map(function(entry){return [entry.id,entry.revision];}));
  var after=new Map(((catalog || {}).diagrams || []).map(function(entry){return [entry.id,entry.revision];}));
  return (context.specs || []).every(function(spec){
    var id=spec.page.canon.id;return !before.has(id) || after.get(id)===before.get(id);
  });
}
async function refreshTopologyRepository(context){
  if(!context || !context.catalog || context.catalog.version!==3 || !context.catalogURL)throw new Error('Referenced topology is unavailable. There is no pinned repository catalog to refresh.');
  var index=await siteRepositoryIndex({fresh:true});
  if(index.redirected || !index.raw || index.raw.version!==3)throw new Error('This Workbench no longer publishes a version 3 diagram library.');
  if(index.url!==context.catalogURL)throw new Error('The pinned catalog address differs from this site. Reopen the diagram here.');
  parseCanonLibrary(index.raw);
  if(!frozenRevisionsUnchanged(context,index.raw))throw new Error('A provider frozen in this session was republished. Reopen the diagram to use the latest deployment; your draft has not changed.');
  // Frozen specs are shared by reference, never copied or replaced; only the catalog changes.
  return Object.assign({},context,{catalog:JSON.parse(JSON.stringify(index.raw))});
}

function initWorkbenchLibrary(opts){
  var grid=document.getElementById('welcome-library-grid'),status=document.getElementById('welcome-library-status');
  var reader=document.getElementById('canon-reader'),error=document.getElementById('canon-reader-error');
  var edit=document.getElementById('canon-reader-edit'),title=document.getElementById('canon-reader-title');
  var intro=document.getElementById('canon-reader-intro'),toolbar=intro.querySelector('.canon-reader-toolbar'),headerTitle=document.getElementById('workbench-reader-title');
  var retry=document.getElementById('welcome-library-retry'),readerRetry=document.getElementById('canon-reader-retry');
  var copy=document.getElementById('canon-reader-copy');
  var search=document.getElementById('welcome-library-search'),empty=document.getElementById('welcome-library-empty');
  var specRequests=new Map(),headerObserver=null,namespace=[],folderRows=new Map(),folderExpansion=new Map(),foldersOpen=true;
  var linkNote=document.getElementById('welcome-library-link-note'),linkFilters=null;
  var folders=document.getElementById('welcome-library-folders'),folderPath=document.getElementById('welcome-library-folder-path'),folderTree=document.getElementById('welcome-library-folder-tree');
  var folderShell=document.getElementById('welcome-library-shell'),folderToggle=document.getElementById('welcome-library-folders-toggle'),folderToolbar=document.getElementById('welcome-library-folder-toolbar');
  var pending=null,entries=[],origin='',published=false,ctl=null,tour=null,shortcuts=null,exploreCanvas=null,deepLinks=null,positionChange=null,active=null,sequence=0,current=null,openedBuild=false,backendContext=null;
  var historyView=null,historySlot=null,versionView=null,versionRow=null;
  var header=document.querySelector('.workbench-header');
  // #1495 History of a library diagram: read only (no Save on this host).
  function retireHistory(){
    if(versionView)versionView.destroy();versionView=null;if(versionRow)versionRow.remove();versionRow=null;edit.hidden=false;
    if(historyView)historyView.destroy();historyView=null;if(historySlot)historySlot.remove();historySlot=null;
  }
  /* #1514 History's "View this version" and a Version picker beside History open a stored version
     on its own, as the artifact read-only view does (initArtifactVersionView). Its not-latest
     banner and version errors form a full-width row of the sticky reader header, so they never
     scroll away and the document navigation starts below them (headerSize). While an older
     version is shown, Edit is hidden, and Copy link copies the latest diagram's link: that
     rendering has no deep links and does not record a reader position. */
  function mountHistory(entry,page){
    var url=published && typeof initWorkbenchArtifactHistory==='function'?canonLibraryHistoryURL(entry.history,new URL('diagrams.json',location.href).href):null;
    if(!url)return;
    historySlot=document.createElement('span');historySlot.className='canon-reader-history';
    toolbar.insertBefore(historySlot,copy.parentNode===toolbar?copy:null);
    historyView=initWorkbenchArtifactHistory({document:document,window:window,store:createArtifactVersionStore(window,url),
      skin:function(){return selectedSkin(page);},seenKey:'flowview-library-seen:'+url});
    historyView.mount(historySlot);
    if(typeof initArtifactVersionView!=='function')return;
    versionRow=document.createElement('div');versionRow.className='canon-reader-version';
    (header || intro).append(versionRow);
    versionView=initArtifactVersionView({document:document,history:historyView,pickerHost:historySlot,bannerHost:versionRow,
      render:function(version){renderShown(version,false);},
      renderLatest:function(){renderShown(normalize(JSON.parse(JSON.stringify(entry.spec))),true);},
      errors:function(version){return validate(version).errors;},
      sameAsLatest:function(text){return libraryVersionIsLatest(text,[entry.source,entry.spec]);},
      unlistedLatest:'Latest · the published diagram',
      onState:function(old){edit.hidden=old;}});
  }
  function retireHeader(){
    if(title.parentElement!==intro){intro.prepend(toolbar);toolbar.after(title);}
    headerTitle.hidden=true;title.removeAttribute('title');
  }
  function showHeader(){
    title.title=title.textContent;headerTitle.append(title,toolbar);headerTitle.hidden=false;
  }
  function retireViewer(){
    if(headerObserver)headerObserver.disconnect();headerObserver=null;document.body.classList.remove('canon-reader-active','dv-embed');retireHeader();reader.style.removeProperty('--flowview-navigation-top');reader.style.removeProperty('--flowview-navigation-bottom');
    retireRendering(retireHistory);
  }
  /* Retire one rendering of the diagram (the latest, or a stored version, #1514) and what is bound
     to it. between (optional) runs once the canvas has given back the toolbar controls it moved. */
  function retireRendering(between){
    if(positionChange && ctl && ctl.onChange===positionChange.wrapped)ctl.onChange=positionChange.prior;
    positionChange=null;
    if(exploreCanvas)exploreCanvas.destroy();exploreCanvas=null;
    if(between)between();
    if(shortcuts)shortcuts.destroy();shortcuts=null;
    if(tour)tour.destroy();tour=null;
    if(deepLinks)deepLinks.destroy();deepLinks=null;
    if(ctl)ctl.destroy();ctl=null;
  }
  // The viewer's fixed document navigation starts below the sticky header, banner included.
  function headerSize(){var height=header?Math.ceil(header.getBoundingClientRect().height):0;reader.style.setProperty('--flowview-navigation-top',height+'px');var nav=reader.querySelector('.explore-navigation');if(nav)reader.style.setProperty('--flowview-navigation-bottom',Math.ceil(height+nav.getBoundingClientRect().height+8)+'px');}
  function wireRendering(page,latest){
    exploreCanvas=initViewerExploreCanvas(ctl,reader,{action:historySlot?[historySlot,edit,copy]:[edit,copy],singleShareAction:true,allowEmbedShare:true});
    tour=wireTour(ctl,reader,window,tourUsableConfig(page.tour)?page.tour:TOUR_DEFAULT_CONFIG);
    shortcuts=wireReaderShortcuts(ctl,reader,window);
    if(latest && opts.savePosition){
      var priorChange=ctl.onChange,wrapped=function(){
        if(priorChange)priorChange.apply(ctl,arguments);
        if(!ctl.suppressFragmentWrites)opts.savePosition(canonReaderTarget(ctl));
      };
      positionChange={prior:priorChange,wrapped:wrapped};ctl.onChange=wrapped;
    }
  }
  // #1514 Show a stored version (latest false) or the latest again, at its opening state.
  function renderShown(page,latest){
    if(!current)return;
    retireRendering(null);reader.replaceChildren();
    ctl=renderPage(reader,page,selectedSkin(page),null,readerOptions());
    if(latest)deepLinks=wireDeepLinks(ctl,window,null,{history:false,linkBase:canonDiagramURL(location.href,current.id)});
    wireRendering(page,latest);headerSize();
  }
  function stop(){
    retireServiceRows();
    sequence++;active=null;current=null;edit.disabled=true;copy.disabled=true;removeManualCopyField(copy);
    retireViewer();reader.replaceChildren();
  }
  function load(){
    if(pending)return pending;
    pending=(async function(){
      if(opts.handoff && opts.handoff.error)throw new Error(opts.handoff.error);
      var raw=opts.builtin;published=false;backendContext=null;
      origin='Fictional example · no company library configured';
      if(opts.legacyCanon){
        if(opts.legacyCanon!==opts.handoff.id)throw new Error('The diagram address and Backstage link do not match.');
        var contextResponse=await fetch('/api/canon/context?id='+encodeURIComponent(opts.legacyCanon),{cache:'no-cache'});
        if(!contextResponse.ok)throw new Error('Company story unavailable ('+contextResponse.status+').');
        var context=await contextResponse.json();
        if(context.source)backendContext=context;
        raw={version:1,diagrams:[{id:opts.legacyCanon,spec:context.spec}]};published=true;origin=/*@company:name*/'Company repository snapshot';
      }else if(location.protocol!=='file:'){
        // Browse re-reads the index; the editor shares whatever it read last.
        var index=await siteRepositoryIndex({fresh:true,follow:true});
        if(index.status!==404){
          raw=index.raw;origin='Published repository snapshot';published=true;
        }
      }else origin='Bundled fictional example · offline';
      entries=parseCanonLibrary(raw);return entries;
    })();
    return pending;
  }
  function loadSource(entry){
    if(entry.spec)return Promise.resolve(entry.spec);
    if(!specRequests.has(entry))specRequests.set(entry,(async function(){
      var url=canonLibrarySpecURL(entry.specUrl,new URL('diagrams.json',location.href).href);
      var response=await fetch(url,{cache:'no-cache',redirect:'error'});
      var source=canonLibrarySpec(await readCanonLibraryJSON(response,'Diagram'),entry);
      if(entry.version===3){
        try{await verifyWorkspaceHandoff(source,{id:entry.id,revision:entry.revision},window.crypto);}
        catch(ex){throw new Error('Source revision mismatch for '+entry.id+'. Reload after deployment. Your draft has not changed.');}
      }
      return source;
    })());
    return specRequests.get(entry);
  }
  async function loadSpec(entry){
    var snapshotEntries=entries.slice();
    var source=await loadSource(entry);
    if(entry.source)return {source:entry.source,spec:FlowTopology.resolveSource(entry.source,entry.topologyContext),topologyContext:entry.topologyContext};
    if(backendContext){
      source=backendContext.source;
      return {source:source,spec:FlowTopology.resolveSource(source,backendContext.topologyContext),topologyContext:backendContext.topologyContext};
    }
    if(entry.version!==3)return {source:source,spec:source,topologyContext:null};
    var sources=new Map();
    async function visit(selected){
      if(sources.has(selected.id))return;
      var raw=await loadSource(selected);sources.set(selected.id,raw);
      for(var id of FlowTopology.dependencies(raw)){
        var dependency=snapshotEntries.find(function(item){return item.id===id;});
        if(!dependency || dependency.version!==3)throw new Error('Missing authored provider '+id+' required by '+selected.id);
        await visit(dependency);
      }
    }
    await visit(entry);
    var context={version:1,id:entry.id,specs:Array.from(sources.values()),catalog:{version:3,diagrams:snapshotEntries},catalogURL:new URL('diagrams.json',location.href).href};
    return {source:source,spec:FlowTopology.resolveSource(source,context),topologyContext:context};
  }
  function readerOptions(){
    var frozen=entries.slice(),site=new URL(location.href);site.search='';site.hash='';
    return {autoplay:false,handoffHost:'site',siteBaseUrl:site.href,resolveDiagramLink:function(reference){
      var entry=frozen.find(function(item){return item.id===reference.spec;});
      if(!entry || reference.revision && reference.revision!==entry.revision)return null;
      return documentSiteURL(site.href,reference);
    },loadDetail:async function(reference,signal){
      var entry=frozen.find(function(item){return item.id===reference.spec;});
      if(!entry)throw new Error('The detail diagram is not in this published library.');
      if(reference.revision && reference.revision!==entry.revision)throw new Error('The detail revision is no longer in this published library. Reload after deployment.');
      if(signal.aborted)throw new Error('Detail request cancelled.');
      var loaded=await loadSpec(entry);if(signal.aborted)throw new Error('Detail request cancelled.');return loaded.spec;
    }};
  }
  function applyCanonEmbedMode(){
    var req=embedRequestFromHash(location.hash);if(!req)return;
    var route=parseHash(location.hash).d,target=embedTargetSection(ctl,route || req.section) || embedTargetSection(ctl,req.section);
    if(!target){if(window.console)console.warn('flowspec: #embed section "'+req.section+'" not found');return;}
    if(target.tabBlock != null && target.tab != null){var block=ctl.tabBlocks[target.tabBlock-1];if(block)block.select(target.tab,false,false);}
    document.body.classList.add('dv-embed');target.sectionEl.classList.add('dv-embed-target');
  }
  function selectedSkin(page){return typeof opts.skin==='function'?opts.skin(page):resolveSkin('',page && page.skin);}
  function setSkin(name){
    if(!current || SKIN_NAMES.indexOf(name)<0)return false;
    return applySkinClasses(document.body,reader,name);
  }
  var facets={team:document.getElementById('welcome-library-team'),service:document.getElementById('welcome-library-service'),topic:document.getElementById('welcome-library-topic')};
  var count=document.getElementById('welcome-library-count'),activeFilters=document.getElementById('welcome-library-active'),filterChips=document.getElementById('welcome-library-filter-chips');
  var recentSection=document.getElementById('welcome-library-recent'),recentItems=document.getElementById('welcome-library-recent-items');
  var recentKey='flowview-library-recent-v1:'+new URL('diagrams.json',location.href).href,recent=[],recentLoaded=false;
  function saveRecent(){try{if(recent.length)localStorage.setItem(recentKey,JSON.stringify(recent));else localStorage.removeItem(recentKey);}catch(ignored){}}
  function readRecent(){
    if(!recentLoaded){recentLoaded=true;try{var stored=JSON.parse(localStorage.getItem(recentKey) || '[]');recent=Array.isArray(stored)?stored.filter(function(id){return typeof id==='string';}):[];}catch(ignored){recent=[];}}
    recent=Array.from(new Set(recent)).filter(function(id){return entries.some(function(entry){return entry.id===id;});}).slice(0,6);saveRecent();
  }
  function remember(entry){if(!published || opts.legacyCanon)return;readRecent();recent=[entry.id].concat(recent.filter(function(id){return id!==entry.id;})).slice(0,6);saveRecent();}
  function link(entry,className){
    var el=document.createElement(published?'a':'button');el.className=className;
    if(published)el.href=canonDiagramURL(location.href,entry.id);else el.type='button';
    el.setAttribute('aria-label',entry.title);
    el.addEventListener('click',function(event){
      if(published && (event.button!==0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey))return;
      event.preventDefault();opts.open(entry.id,published);
    });return el;
  }
  function services(entry){
    if(entry.services)return entry.services;
    var names=[];if(entry.spec)FlowCanon.sections(entry.spec).forEach(function(section){Object.values(section.diagram.nodes || {}).forEach(function(node){if(typeof node.title==='string')names.push(node.title);});});return names;
  }
  var serviceLabels=new Map(),serviceValues=new Map(),serviceRefs=new Map(),serviceRows=[],serviceObserver=null;
  function retireServiceRows(){
    if(serviceObserver)serviceObserver.disconnect();serviceObserver=null;
    serviceRows.forEach(function(row){row.close();});serviceRows=[];
  }
  function serviceLabel(ref){return serviceLabels.get(ref) || ref;}
  function serviceRow(entry){
    if(!entry.boundServices || !entry.boundServices.length)return null;
    var row=document.createElement('div');row.className='canon-library-services';
    var label=document.createElement('button');label.type='button';label.className='canon-library-services-label';label.textContent='Services:';
    label.setAttribute('aria-label','Show all services for '+entry.title);label.setAttribute('aria-expanded','false');
    var strip=document.createElement('div');strip.className='canon-library-services-strip';
    var popup=document.createElement('div');popup.className='canon-library-services-popup';popup.setAttribute('popover','manual');popup.setAttribute('role','group');popup.setAttribute('aria-label','All services for '+entry.title);
    popup.id='canon-library-services-'+entry.id;label.setAttribute('aria-controls',popup.id);
    var heading=document.createElement('strong');heading.textContent='Services';popup.append(heading);
    var timer=null,suppressed=false;
    function close(){clearTimeout(timer);timer=null;if(popup.matches(':popover-open'))popup.hidePopover();label.setAttribute('aria-expanded','false');}
    function position(){
      var rect=row.getBoundingClientRect();popup.style.width=Math.min(400,window.innerWidth-24)+'px';
      popup.style.left=Math.max(12,Math.min(rect.left,window.innerWidth-popup.offsetWidth-12))+'px';
      popup.style.top=Math.max(12,rect.bottom+popup.offsetHeight>window.innerHeight-12?rect.top-popup.offsetHeight:rect.bottom)+'px';
    }
    function show(){clearTimeout(timer);if(suppressed || row.getBoundingClientRect().width===0)return;serviceRows.forEach(function(other){if(other.element!==row)other.close();});if(!popup.matches(':popover-open'))popup.showPopover();label.setAttribute('aria-expanded','true');position();}
    function leave(){clearTimeout(timer);timer=setTimeout(function(){timer=null;if(!row.matches(':hover') && !popup.matches(':hover') && !row.contains(document.activeElement))close();},120);}
    function chip(service){
      var button=document.createElement('button');button.type='button';button.className='canon-library-service';button.dataset.service=service.entityRef;button.textContent=serviceLabel(service.entityRef);button.title=service.entityRef;button.setAttribute('aria-label','Filter by service: '+serviceLabel(service.entityRef));
      button.addEventListener('click',function(){facets.service.value=serviceValues.get(service.entityRef);suppressed=true;label.focus({preventScroll:true});filterCards();});return button;
    }
    entry.boundServices.forEach(function(service){strip.append(chip(service));popup.append(chip(service));});
    row.append(label,strip,popup);
    function measure(){
      if(!row.getBoundingClientRect().width)return;
      var overflow=strip.scrollWidth>strip.clientWidth+1;row.classList.toggle('has-overflow',overflow);
      var end=strip.getBoundingClientRect().right-(overflow?16:0);
      Array.from(strip.children).forEach(function(button){var visible=button.getBoundingClientRect().right<=end+1;button.style.visibility=visible?'':'hidden';button.tabIndex=visible?0:-1;button.setAttribute('aria-hidden',String(!visible));});
      if(popup.matches(':popover-open'))position();
    }
    row.addEventListener('mouseenter',function(){suppressed=false;show();});row.addEventListener('mouseleave',leave);
    popup.addEventListener('mouseenter',function(){clearTimeout(timer);});popup.addEventListener('mouseleave',leave);
    row.addEventListener('focusin',show);row.addEventListener('focusout',function(event){if(!row.contains(event.relatedTarget)){suppressed=false;close();}});
    label.addEventListener('click',function(){suppressed=false;show();});
    row.addEventListener('keydown',function(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();suppressed=true;label.focus({preventScroll:true});close();}});
    var owner={element:row,close:close,measure:measure};serviceRows.push(owner);return row;
  }
  function updateServiceRows(){serviceRows.forEach(function(row){row.measure();});}
  function matches(entry,ignoreNamespace){
    return (ignoreNamespace || libraryInNamespace(entry,namespace)) && (!search.value.trim() || entry.searchText.includes(search.value.trim().toLowerCase())) &&
      (!facets.team.value || entry.canon.owner===facets.team.value) &&
      (!facets.service.value || (serviceRefs.has(facets.service.value)?(entry.boundServices || []).some(function(service){return service.entityRef===serviceRefs.get(facets.service.value);}):!entry.boundServices && entry.serviceNames.includes(facets.service.value))) &&
      (!facets.topic.value || (entry.tags || []).includes(facets.topic.value));
  }
  function folderButton(label,parts){
    var button=document.createElement('button');button.type='button';button.textContent=label;
    button.setAttribute('aria-label','Browse folder: '+(parts.join(' / ') || 'All folders'));
    button.addEventListener('click',function(){
      namespace=parts.slice();for(var depth=1;depth<parts.length;depth++)folderExpansion.set(JSON.stringify(parts.slice(0,depth)),true);
      foldersOpen=true;filterCards();folderRows.get(JSON.stringify(parts)).button.focus({preventScroll:true});
    });return button;
  }
  function folderBreadcrumb(parts,root){
    var nav=document.createElement('nav');nav.className='library-folder-path';nav.setAttribute('aria-label',root?'Current folder':'Diagram folder');
    function append(label,path,current){
      if(nav.children.length){var separator=document.createElement('span');separator.textContent='›';separator.setAttribute('aria-hidden','true');nav.append(separator);}
      var button=folderButton(label,path);if(current)button.setAttribute('aria-current','location');nav.append(button);
    }
    if(root)append('All folders',[],!parts.length);
    parts.forEach(function(part,i){append(part,parts.slice(0,i+1),root && i===parts.length-1);});return nav;
  }
  // Build only when the catalog changes. Counts, selection and disclosure state
  // update in place so filtering never replaces a focused sidebar control.
  function buildFolderTree(){
    folderTree.replaceChildren();folderRows.clear();var root={parts:[],children:new Map()};
    entries.forEach(function(entry){var parent=root;entry.namespace.forEach(function(name,i){if(!parent.children.has(name))parent.children.set(name,{parts:entry.namespace.slice(0,i+1),children:new Map()});parent=parent.children.get(name);});});
    function row(node,parent){
      var key=JSON.stringify(node.parts),line=document.createElement('div');line.className='library-folder-row';
      var button=folderButton(node.parts.at(-1) || 'All folders',node.parts),label=document.createElement('span'),count=document.createElement('small');
      label.textContent=button.textContent;button.replaceChildren(label,count);button.className='library-folder-select';line.append(button);parent.append(line);
      var children=null,disclosure=null;
      if(node.children.size){
        children=document.createElement('ul');children.className='library-folder-branches';parent.append(children);
        if(node.parts.length){
          disclosure=document.createElement('button');disclosure.type='button';disclosure.className='library-folder-disclosure';disclosure.textContent='›';
          children.id='library-folder-branch-'+folderRows.size;disclosure.setAttribute('aria-controls',children.id);line.prepend(disclosure);
          if(!folderExpansion.has(key))folderExpansion.set(key,node.parts.length===1);
          disclosure.addEventListener('click',function(){folderExpansion.set(key,!folderExpansion.get(key));renderFolders();});
        }else children.classList.add('library-folder-roots');
      }
      folderRows.set(key,{parts:node.parts,button:button,count:count,children:children,disclosure:disclosure});
      Array.from(node.children.keys()).sort().forEach(function(name){var item=document.createElement('li');children.append(item);row(node.children.get(name),item);});
    }
    row(root,folderTree);
  }
  function renderFolders(){
    var available=entries.some(function(entry){return entry.namespace.length;});
    folderShell.classList.toggle('has-folders',available);folderShell.classList.toggle('folders-closed',!foldersOpen);
    folders.hidden=!available || !foldersOpen;folderToolbar.hidden=!available;folderToggle.setAttribute('aria-expanded',String(foldersOpen));
    folderPath.replaceChildren(folderBreadcrumb(namespace,true));
    var counts=new Map();
    entries.forEach(function(entry){if(matches(entry,true))for(var depth=0;depth<=entry.namespace.length;depth++){var key=JSON.stringify(entry.namespace.slice(0,depth));counts.set(key,(counts.get(key)||0)+1);}});
    folderRows.forEach(function(row,key){
      var count=counts.get(key)||0;row.count.textContent=count;row.button.setAttribute('aria-description',count+' diagram'+(count===1?'':'s'));
      if(key===JSON.stringify(namespace))row.button.setAttribute('aria-current','location');else row.button.removeAttribute('aria-current');
      if(row.disclosure){
        var expanded=folderExpansion.get(key);row.children.hidden=!expanded;row.disclosure.setAttribute('aria-expanded',String(expanded));
        row.disclosure.setAttribute('aria-label',(expanded?'Collapse':'Expand')+' folder: '+row.parts.join(' / '));
      }
    });
  }
  function setFoldersOpen(open){foldersOpen=open;renderFolders();folderToggle.focus({preventScroll:true});}
  folderToggle.addEventListener('click',function(){setFoldersOpen(!foldersOpen);});
  document.getElementById('welcome-library-folders-close').addEventListener('click',function(){setFoldersOpen(false);});
  // Apply a Browse link's filters once the catalog's options exist. Values the
  // catalog no longer has are dropped and named, so the page never shows a
  // subset the link did not ask for.
  function applyLink(link){
    var dropped=[];
    function option(select,value){return Array.from(select.options).some(function(item){return item.value===value;});}
    search.value=link.q || '';
    ['team','topic'].forEach(function(key){
      facets[key].value='';
      if(link[key]){if(option(facets[key],link[key]))facets[key].value=link[key];else dropped.push(key+' “'+link[key]+'”');}
    });
    facets.service.value='';
    if(link.service){
      var value=serviceValues.has(link.service)?serviceValues.get(link.service):!serviceRefs.has(link.service) && option(facets.service,link.service)?link.service:null;
      if(value)facets.service.value=value;else dropped.push('service “'+link.service+'”');
    }
    namespace=[];
    if(link.folder){
      if(entries.some(function(entry){return libraryInNamespace(entry,link.folder);})){
        namespace=link.folder.slice();for(var depth=1;depth<namespace.length;depth++)folderExpansion.set(JSON.stringify(namespace.slice(0,depth)),true);
      }else dropped.push('folder “'+link.folder.join('/')+'”');
    }
    linkNote.textContent=dropped.length?'Some filters in this link no longer match and were removed: '+dropped.join(', ')+'.':'';
    linkNote.hidden=!dropped.length;
  }
  function currentLink(){
    var service=facets.service.value;
    return {q:search.value,team:facets.team.value,service:serviceRefs.has(service)?serviceRefs.get(service):service,topic:facets.topic.value,folder:namespace};
  }
  function cards(){
    retireServiceRows();grid.replaceChildren();
    if(!entries.some(function(entry){return libraryInNamespace(entry,namespace);}))namespace=[];
    serviceLabels=new Map();serviceValues=new Map();serviceRefs=new Map();
    var legacyServiceNames=new Set(entries.filter(function(entry){return !entry.boundServices;}).flatMap(services));
    entries.forEach(function(entry){(entry.boundServices || []).forEach(function(service){if(!serviceLabels.has(service.entityRef))serviceLabels.set(service.entityRef,service.label);});});
    serviceLabels.forEach(function(label,ref){var value='entity:'+ref;while(legacyServiceNames.has(value) || serviceRefs.has(value))value='entity:'+value;serviceValues.set(ref,value);serviceRefs.set(value,ref);});
    var labels=Array.from(serviceLabels.entries());
    labels.forEach(function(pair){if(labels.some(function(other){return other[0]!==pair[0] && other[1]===pair[1];}))serviceLabels.set(pair[0],pair[1]+' · '+pair[0]);});
    entries.forEach(function(entry){
      entry.serviceNames=services(entry);entry.searchText=diagramSearchText([entry.title,entry.id,entry.canon.owner,libraryTeamName(entry.canon.owner),entry.description,entry.contentText,entry.namespace.join('/')].concat(entry.tags || [],entry.serviceNames,(entry.boundServices || []).flatMap(function(service){return [service.label,service.entityRef];})));
      var card=document.createElement('article');card.className='canon-library-card';card.dataset.id=entry.id;
      var open=link(entry,'canon-library-open'),preview=libraryPreviewElement(entry.preview);preview.setAttribute('aria-hidden','true');
      var name=document.createElement('strong');name.textContent=entry.title;open.append(preview,name);
      if(entry.description){var description=document.createElement('span');description.className='canon-library-description';description.textContent=entry.description;open.append(description);}
      var metadata=document.createElement('div');metadata.className='canon-library-metadata';
      var owner=document.createElement('span');owner.className='canon-library-owner';owner.textContent=libraryTeamName(entry.canon.owner);owner.title=entry.canon.owner || entry.id;
      var detail=document.createElement('span');detail.className='canon-library-counts';detail.textContent=entry.spec?starterCountLine(entry.spec):['nodes','steps','panels'].map(function(key){return entry.counts[key]+' '+(entry.counts[key]===1?key.slice(0,-1):key);}).join(' · ');
      var tags=document.createElement('div');tags.className='canon-library-tags';
      (entry.tags || []).forEach(function(tag){var chip=document.createElement('button');chip.type='button';chip.className='canon-library-tag';chip.textContent=tag;chip.setAttribute('aria-label','Filter by topic: '+tag);chip.setAttribute('aria-pressed',String(facets.topic.value===tag));chip.addEventListener('click',function(){facets.topic.value=facets.topic.value===tag?'':tag;filterCards();});tags.append(chip);});
      metadata.append(owner,tags);var row=serviceRow(entry);if(row)metadata.append(row);metadata.append(detail);var main=document.createElement('div');main.className='canon-library-main';main.append(open);if(entry.namespace.length)main.append(folderBreadcrumb(entry.namespace,false));card.append(main,metadata);grid.append(card);
    });
    Object.keys(facets).forEach(function(key){
      var select=facets[key],current=select.value,values=Array.from(new Set(entries.flatMap(function(entry){return key==='team'?[entry.canon.owner]:key==='service'?(entry.boundServices?entry.boundServices.map(function(service){return serviceValues.get(service.entityRef);}):entry.serviceNames):entry.tags || [];}))).filter(Boolean);
      values.sort(function(a,b){return a.toLowerCase()<b.toLowerCase()?-1:a.toLowerCase()>b.toLowerCase()?1:0;});
      select.replaceChildren();var all=document.createElement('option');all.value='';all.textContent='All '+({team:'teams',service:'services',topic:'topics'}[key]);select.append(all);
      values.forEach(function(value){var option=document.createElement('option');option.value=value;option.textContent=key==='team'?libraryTeamName(value):key==='service' && serviceRefs.has(value)?serviceLabel(serviceRefs.get(value)):value+(key==='service' && Array.from(serviceLabels.values()).includes(value)?' (node title)':'');if(key==='team' && values.some(function(other){return other!==value && libraryTeamName(other)===option.textContent;}))option.textContent+=' ('+value+')';option.title=value;select.append(option);});
      select.value=values.includes(current)?current:'';
    });
    serviceObserver=new ResizeObserver(updateServiceRows);serviceRows.forEach(function(row){serviceObserver.observe(row.element);});
    document.fonts.ready.then(function(){if(serviceObserver)updateServiceRows();});
    if(linkFilters){applyLink(linkFilters);linkFilters=null;}
    buildFolderTree();if(published)readRecent();filterCards();
  }
  function renderRecent(){
    recentItems.replaceChildren();
    var shown=published?recent.map(function(id){return entries.find(function(entry){return entry.id===id;});}).filter(function(entry){return entry && matches(entry);}):[];
    recentSection.hidden=!shown.length;
    shown.forEach(function(entry){var item=link(entry,'canon-recent-link');var title=document.createElement('span');title.textContent=entry.title;var team=document.createElement('small');team.textContent=libraryTeamName(entry.canon.owner);item.append(title,team);recentItems.append(item);});
  }
  function filterCards(){
    var query=search.value.trim(),shown=0;
    Array.from(grid.children).forEach(function(card,i){card.hidden=!matches(entries[i]);if(!card.hidden)shown++;});
    count.textContent=shown+' of '+entries.length+' diagrams';
    empty.hidden=!entries.length || shown>0;
    empty.textContent=empty.hidden?'':'No diagrams match'+(query?' “'+query+'”':' these filters')+(namespace.length?' in '+namespace.join(' / '):'')+'. Try another keyword, clear your filters, or browse another folder.';
    filterChips.replaceChildren();
    var filters=[{label:'Search',value:query,clear:function(){search.value='';}}];
    Object.keys(facets).forEach(function(key){filters.push({label:key[0].toUpperCase()+key.slice(1),value:key==='team' && facets[key].value?libraryTeamName(facets[key].value):key==='service' && serviceRefs.has(facets[key].value)?serviceLabel(serviceRefs.get(facets[key].value)):facets[key].value,clear:function(){facets[key].value='';}});});
    filters.filter(function(filter){return filter.value;}).forEach(function(filter){var chip=document.createElement('button');chip.type='button';chip.textContent=filter.label+': '+filter.value+' ×';chip.setAttribute('aria-label','Remove '+filter.label.toLowerCase()+' filter: '+filter.value);chip.addEventListener('click',function(){filter.clear();filterCards();search.focus();});filterChips.append(chip);});
    activeFilters.hidden=!filterChips.children.length;
    grid.querySelectorAll('.canon-library-tag').forEach(function(chip){chip.setAttribute('aria-pressed',String(chip.textContent===facets.topic.value));});
    serviceRows.forEach(function(row){row.close();});updateServiceRows();
    grid.querySelectorAll('.canon-library-service').forEach(function(chip){chip.setAttribute('aria-pressed',String(serviceValues.get(chip.dataset.service)===facets.service.value));});
    renderFolders();renderRecent();
    if(active==='library' && opts.browse)opts.browse(currentLink());
  }
  window.addEventListener('resize',updateServiceRows);
  window.addEventListener('scroll',function(event){if(event.target===document)serviceRows.forEach(function(row){row.close();});},true);
  search.addEventListener('input',filterCards);Object.values(facets).forEach(function(select){select.addEventListener('change',filterCards);});
  document.getElementById('welcome-library-clear').addEventListener('click',function(){search.value='';Object.values(facets).forEach(function(select){select.value='';});filterCards();search.focus();});
  document.getElementById('welcome-library-clear-recent').addEventListener('click',function(){recent=[];saveRecent();renderRecent();search.focus();});
  ['grid','list'].forEach(function(mode){document.getElementById('welcome-library-'+mode+'-view').addEventListener('click',function(){grid.classList.toggle('canon-library-list',mode==='list');serviceRows.forEach(function(row){row.close();});updateServiceRows();['grid','list'].forEach(function(name){document.getElementById('welcome-library-'+name+'-view').setAttribute('aria-pressed',String(name===mode));});});});
  async function show(screen,id){
    stop();active=screen;var token=sequence;
    pending=null;specRequests.clear();
    status.textContent='Loading diagrams…';retry.hidden=true;empty.hidden=true;readerRetry.hidden=true;
    document.getElementById('canon-reader-origin').textContent='';
    error.hidden=true;error.textContent='';title.textContent='Loading diagram…';
    try{
      await load();if(token!==sequence)return;
      if(screen==='library'){
        linkFilters=opts.browse?opts.browse():null;linkNote.hidden=true;linkNote.textContent='';
        cards();status.textContent=origin+' · '+entries.length+' diagram'+(entries.length===1?'':'s')+(entries.length?'':'. Your repository snapshot is empty.');return;
      }
      if(opts.shareable() && !published)throw new Error('No published diagram library is available at this address. Publish the site’s diagrams.json and retry.');
      var selected=entries.find(function(entry){return entry.id===id;});
      // A direct link to anything that is not a published ID returns to
      // Welcome, naming the value; nothing is fetched or opened for it.
      if(!selected && !opts.handoff && opts.unknown){stop();opts.unknown(typeof id==='string'?id:'');return;}
      if(!selected)throw new Error('This diagram is no longer in the published library. Return to Browse diagrams to choose another.');
      var loaded=await loadSpec(selected);if(token!==sequence)return;
      current=Object.assign({},selected,loaded);
      var handoff=opts.handoff && (opts.handoff.error || opts.handoff.id===id)?opts.handoff:null;
      await verifyWorkspaceHandoff(handoff && handoff.sourceRevision?current.source:current.spec,handoff,window.crypto);if(token!==sequence)return;
      if(handoff && handoff.action==='build' && !openedBuild){
        // Validate the exact target against the actual renderer before saving
        // or switching projects. A bad fragment leaves the existing draft intact.
        var checked=normalize(JSON.parse(JSON.stringify(current.spec)));
        ctl=renderPage(reader,checked,selectedSkin(checked),null,readerOptions());
        applyWorkspaceTarget(ctl,checked,handoff.target);retireViewer();
        opts.edit(JSON.parse(JSON.stringify(current.source)),handoff,true,current.topologyContext);openedBuild=true;return;
      }
      title.textContent=current.title;
      document.getElementById('canon-reader-origin').textContent=origin+(handoff?' · Opened from '+(handoff.entity || 'Backstage'):'')+' · Reading does not change your draft.';
      var spec=JSON.parse(JSON.stringify(current.spec));
      var page=normalize(spec);
      ctl=renderPage(reader,page,selectedSkin(page),null,readerOptions());
      applyCanonEmbedMode();
      var remembered=opts.position && opts.position();
      if(remembered){
        try{applyWorkspaceTarget(ctl,page,remembered);}
        catch(ex){
          // The published story may have changed while this history entry was
          // away. Rebuild once so a partially applied stale view/path cannot
          // replace the authored opening state.
          ctl.destroy();reader.replaceChildren();ctl=renderPage(reader,page,selectedSkin(page),null,readerOptions());
          if(opts.savePosition)opts.savePosition(null);
        }
      }
      edit.disabled=false;copy.disabled=!published;
      deepLinks=wireDeepLinks(ctl,window,null,{history:false,linkBase:canonDiagramURL(location.href,current.id)});
      if(handoff)applyWorkspaceTarget(ctl,page,handoff.target);
      edit.textContent=handoff && handoff.action==='build'?'Build with Claude →':'Edit in Workbench →';
      document.body.classList.add('canon-reader-active');
      showHeader();
      headerSize();if(header){headerObserver=new ResizeObserver(headerSize);headerObserver.observe(header);}
      mountHistory(current,page);
      wireRendering(page,true);
      remember(current);
    }catch(ex){
      if(token!==sequence)return;
      current=null;edit.disabled=true;copy.disabled=true;retireViewer();reader.replaceChildren();
      if(screen==='library'){grid.replaceChildren();recentSection.hidden=true;count.textContent='';status.textContent='Could not load published diagrams. '+ex.message;retry.hidden=false;}
      else {title.textContent='Diagram unavailable';error.textContent=ex.message;error.hidden=false;readerRetry.hidden=false;}
    }
  }
  bindCopyControl(window,document.getElementById('welcome-library-copy'),function(){return location.href;});
  bindCopyControl(window,copy,function(){return deepLinks?deepLinks.currentURL():canonDiagramURL(location.href,current.id);});
  function refresh(){pending=null;specRequests.clear();show(active,opts.selected());}
  retry.addEventListener('click',refresh);readerRetry.addEventListener('click',refresh);
  edit.addEventListener('click',function(){
    if(!current || versionView && versionView.old())return;
    try{
      var target=canonReaderTarget(ctl);
      if(opts.savePosition)opts.savePosition(target);
      opts.edit(JSON.parse(JSON.stringify(current.source)),opts.handoff && opts.handoff.id===current.id?opts.handoff:null,false,current.topologyContext,target);
    }
    catch(ex){error.textContent=ex.message;error.hidden=false;}
  });
  window.addEventListener('pagehide',function(){sequence++;retireServiceRows();retireViewer();});
  window.addEventListener('pageshow',function(event){if(event.persisted && active)show(active,opts.selected());});
  return {show:show,hide:stop,setSkin:setSkin};
}
