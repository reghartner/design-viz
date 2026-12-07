/* #1450 Artifact Workbench History: the versions #1449 stores beside the page (history.json and
   versions/<n>.spec.json), newest first, and a compare of any two in the shared compare view
   (core/compare.js, viewer/compare-view.js), as the agent-update preview mounts it.

   Relative URLs serve the version this view loaded, also after its own Saves; the version store
   keeps what this view saved. Names come from user.profiles(ids) at render (ids only are stored;
   "Someone" when a name does not resolve). Each browser remembers the newest version it has
   looked at (localStorage, best effort) and later offers "N changes since you last looked".

   #1495: the hosted Workbench's library diagrams use the same History, read only, for the
   versions tools/canon/history.mjs generates from merged PRs on main. base (optional) is the URL
   of that diagram's history.json: the store reads history.json and versions/<n>.spec.json beside
   it instead of beside the page. */
function createArtifactVersionStore(win,base){
  var loading=null,history=null,copies=new Map();
  function fetchText(path){
    var url=base?new URL(path,base).href:path;
    return win.fetch(url,{cache:'no-store'}).then(function(response){
      if(response.status===404)return null;
      if(!response.ok)throw Error(path+' could not be read (HTTP '+response.status+')');
      return response.text();
    });
  }
  return {
    // The parsed history.json (null: none yet). Rejects for one this editor did not write.
    load:function(){
      if(!loading)loading=fetchText('history.json').then(function(text){
        var parsed=null;
        if(text!=null){try{parsed=JSON.parse(text);}catch(ex){throw Error('history.json is not valid JSON');}}
        if(!artifactHistoryVersions(parsed))throw Error('history.json is not a version history this editor can extend');
        history=parsed;return parsed;
      });
      loading.catch(function(){loading=null;});
      return loading;
    },
    // A stored copy's text (null: not stored).
    copy:function(n){
      if(!copies.has(n)){var read=fetchText(artifactVersionPath(n));copies.set(n,read);read.catch(function(){copies.delete(n);});}
      return copies.get(n);
    },
    // #1464: history.json read again now, not cached (Accept checks it just before saving).
    fresh:function(){
      return fetchText('history.json').then(function(text){
        var parsed=null;
        if(text!=null){try{parsed=JSON.parse(text);}catch(ex){throw Error('history.json is not valid JSON');}}
        if(!artifactHistoryVersions(parsed))throw Error('history.json is not a version history this editor can extend');
        return parsed;
      });
    },
    // After this view's Save: its history and the copies it wrote.
    saved:function(next,texts){
      history=next;loading=Promise.resolve(next);
      Object.keys(texts).forEach(function(n){copies.set(Number(n),Promise.resolve(texts[n]));});
    },
    history:function(){return history;}
  };
}

/* opts: {document, window, store, skin() (the current preview skin), seenKey (optional)}.
   History's button and its "since you last looked" offer form one group; mount(host) places it
   in the read-only view or the editor toolbar (#1456). seenKey names where this browser remembers
   the newest version it has looked at (default: one per artifact page). */
function initWorkbenchArtifactHistory(opts){
  var doc=opts.document,win=opts.window,store=opts.store,user=null,view=null,listRun=0,compareRun=0,versions=[],destroyed=false;
  var seenKey=typeof opts.seenKey==='string'?opts.seenKey:'flowview-artifact-seen:'+String(win.location && win.location.pathname || '');
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  function remembered(){try{var raw=win.localStorage.getItem(seenKey);return raw==null?null:Number(raw);}catch(ex){return null;}}
  function write(n){try{win.localStorage.setItem(seenKey,String(n));}catch(ex){}}
  var sinceBox=null;
  function stored(){return artifactHistoryVersions(store.history()) || [];}
  // Forward only (artifactRememberVersion), then the banner follows the new value.
  function remember(candidate){
    var before=remembered(),next=artifactRememberVersion(before,candidate);
    if(next!=null && next!==before)write(next);
    var since=artifactSinceLastLooked(stored(),remembered());
    if(sinceBox){sinceBox.remove();sinceBox=null;}
    if(since.banner)offerSince(since.banner);
  }

  var group=el('span',{className:'artifact-history-group'});
  var open=el('button',{type:'button',id:'artifact-history-open',className:'bbtn',textContent:'History',title:'Saved versions of this diagram'},group);
  open.setAttribute('aria-controls','artifact-history');
  var pop=el('div',{className:'artifact-save-pop'},group);
  var panel=el('section',{id:'artifact-history',className:'artifact-history',hidden:true},doc.body);
  panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','artifact-history-title');
  var head=el('header',{className:'artifact-history-head'},panel);
  el('h2',{id:'artifact-history-title',textContent:'Version history'},head);
  var close=el('button',{type:'button',className:'bbtn',textContent:'Close'},head);
  var body=el('div',{className:'artifact-history-body'},panel);
  var side=el('div',{className:'artifact-history-side'},body);
  var listStatus=el('p',{id:'artifact-history-status',className:'artifact-history-note'},side);listStatus.setAttribute('role','status');
  var list=el('ol',{id:'artifact-history-list',className:'artifact-history-list'},side);
  var removed=el('p',{id:'artifact-history-removed',className:'artifact-history-note',hidden:true},side);
  var main=el('div',{className:'artifact-history-main'},body);
  var controls=el('form',{className:'artifact-compare-controls'},main);controls.setAttribute('aria-label','Compare two versions');
  function picker(id,text){el('label',{htmlFor:id,textContent:text},controls);return el('select',{id:id},controls);}
  var from=picker('artifact-compare-from','From'),to=picker('artifact-compare-to','To');
  el('button',{type:'submit',className:'bbtn',textContent:'Compare'},controls);
  var compareStatus=el('p',{id:'artifact-compare-status',className:'artifact-history-note'},main);compareStatus.setAttribute('role','status');
  var host=el('div',{id:'artifact-compare',className:'artifact-compare'},main);

  var viewer=null,claude=null;try{claude=win.claude;}catch(ex){claude=null;}
  // Names resolve once the user capability has answered (null: none; every saver is "Someone").
  var userReady=claude && typeof claude.use==='function'?
    Promise.resolve().then(function(){return claude.use('user');}).then(function(found){user=found || null;},function(){}):Promise.resolve();
  function names(ids){
    return userReady.then(function(){
      if(!ids.length || !user || typeof user.profiles!=='function')return {};
      return Promise.resolve().then(function(){return user.profiles(ids);}).then(function(found){return found || {};},function(){return {};});
    });
  }
  function savers(rows){return rows.map(function(entry){return entry.by;}).filter(function(id,i,all){return typeof id==='string' && id && all.indexOf(id)===i;});}
  /* Who saved a version: a name, "Someone" when it does not resolve, the merge commit's author
     name for a version from a merged PR (#1495), or an outside publish. */
  function who(entry,profiles){
    if(entry.by)return profiles[entry.by] && profiles[entry.by].name || 'Someone';
    return typeof entry.author==='string' && entry.author?entry.author:ARTIFACT_OUTSIDE_NOTE;
  }
  function counts(changes){
    if(!changes || typeof changes!=='object')return '';
    return [['added','added'],['removed','removed'],['modified','changed']].filter(function(pair){return changes[pair[0]]>0;})
      .map(function(pair){return changes[pair[0]]+' '+pair[1];}).join(', ');
  }
  /* #1460: counts for an entry stored without them, from the stored copies (n-1 against n);
     null for the oldest or when a copy is missing or unreadable. Display only. */
  var computed=new Map();
  function computedChanges(entry){
    var need=artifactCountsNeeded(versions).filter(function(item){return item.n===entry.n;})[0];
    if(!need)return Promise.resolve(null);
    if(!computed.has(entry.n))computed.set(entry.n,Promise.all([store.copy(need.from),store.copy(need.n)])
      .then(function(texts){return artifactEntryChanges(entry,texts[0],texts[1]);},function(){return null;}));
    return computed.get(entry.n);
  }
  function when(at){var date=new Date(at);return Number.isFinite(date.getTime())?date.toLocaleString():'';}
  function renderList(history){
    var shown=artifactHistoryRows(history),token=++listRun;
    versions=artifactHistoryVersions(history) || [];
    list.replaceChildren();from.replaceChildren();to.replaceChildren();
    listStatus.textContent=shown.rows.length?'':'No saved versions yet. Each Save adds one.';
    removed.hidden=!shown.removed;
    removed.textContent=shown.removed===1?'1 older version was removed.':shown.removed+' older versions were removed.';
    versions.forEach(function(entry){
      [from,to].forEach(function(select){el('option',{value:String(entry.n),textContent:'Version '+entry.n},select);});
    });
    if(versions.length){to.value=String(versions[versions.length-1].n);from.value=String(versions[Math.max(0,versions.length-2)].n);}
    names(savers(shown.rows)).then(function(profiles){
      if(token!==listRun)return;
      shown.rows.forEach(function(entry){
        var item=el('li',{},list),button=el('button',{type:'button',className:'artifact-history-row'},item);
        button.dataset.version=String(entry.n);
        el('strong',{textContent:'Version '+entry.n},button);
        el('span',{className:'artifact-history-when',textContent:when(entry.at)},button);
        var saver=who(entry,profiles);
        el('span',{className:'artifact-history-who',textContent:saver},button);
        if(entry.note && entry.note!==saver)el('span',{className:'artifact-history-text',textContent:entry.note},button);
        var changed=counts(entry.changes);if(changed)el('span',{className:'artifact-history-counts',textContent:changed},button);
        else if(!entry.changes || typeof entry.changes!=='object')computedChanges(entry).then(function(found){
          var text=counts(found);if(text && token===listRun && button.isConnected)el('span',{className:'artifact-history-counts',textContent:text},button);
        });
        button.addEventListener('click',function(){compare(artifactComparePair(versions,entry.n));});
        // #1458: the read-only view opens a version on its own (not offered in the editor).
        if(viewer){
          var viewButton=el('button',{type:'button',className:'bbtn artifact-history-view',textContent:'View this version'},item);
          viewButton.addEventListener('click',function(){var choose=viewer;hide();choose(entry.n);});
        }
      });
    });
  }
  // Hosted-Workbench diagrams have no imports: each side resolves without provider context.
  function documentSide(text){return text==null?null:workbenchAgentReviewEngineSide(text,null,null,null);}
  function compare(pair){
    if(!pair)return;
    remember(pair.to);
    var token=++compareRun;
    if(view){view.destroy();view=null;}host.replaceChildren();
    from.value=String(pair.from==null?pair.to:pair.from);to.value=String(pair.to);
    list.querySelectorAll('.artifact-history-row').forEach(function(row){row.setAttribute('aria-current',String(row.dataset.version===String(pair.to)));});
    compareStatus.textContent='Loading version '+(pair.from==null?'':pair.from+' and ')+pair.to+'…';
    Promise.all([pair.from==null?null:store.copy(pair.from),store.copy(pair.to)]).then(function(texts){
      if(token!==compareRun)return;
      if(texts[1]==null || pair.from!=null && texts[0]==null)throw Error('a stored copy is missing');
      var before=documentSide(texts[0]),after=documentSide(texts[1]);
      view=mountCompareView(host,{before:before && before.resolved,after:after.resolved,entries:compareDocuments(before,after),skin:opts.skin(),
        titles:{before:pair.from==null?'No earlier version':'Version '+pair.from,after:'Version '+pair.to},
        emptyText:{before:'No earlier version is stored.'}});
      compareStatus.textContent=pair.from==null?'Version '+pair.to+' is the oldest stored version.':'Changes from version '+pair.from+' to version '+pair.to+'.';
    }).catch(function(ex){if(token===compareRun)compareStatus.textContent='These versions could not be compared: '+(ex && ex.message || ex)+'.';});
  }
  /* #1464: compare two diagram texts that are not both stored versions (the latest against an
     agent proposal), in the same panel and compare view. */
  function compareTexts(beforeText,afterText,titles){
    var token=++compareRun;
    if(view){view.destroy();view=null;}host.replaceChildren();
    list.querySelectorAll('.artifact-history-row').forEach(function(row){row.setAttribute('aria-current','false');});
    try{
      var before=documentSide(beforeText),after=documentSide(afterText);
      view=mountCompareView(host,{before:before && before.resolved,after:after.resolved,entries:compareDocuments(before,after),skin:opts.skin(),titles:titles});
      compareStatus.textContent='Changes from '+titles.before+' to '+titles.after+'.';
    }catch(ex){if(token===compareRun)compareStatus.textContent='These diagrams could not be compared: '+(ex && ex.message || ex)+'.';}
  }
  function show(pair,texts){
    panel.hidden=false;open.setAttribute('aria-expanded','true');
    store.load().then(function(history){renderList(history);if(pair)compare(pair);if(texts)compareTexts(texts.before,texts.after,texts.titles);close.focus();},
      function(ex){list.replaceChildren();listStatus.textContent='History could not be read: '+ex.message+'.';if(texts)compareTexts(texts.before,texts.after,texts.titles);});
  }
  function hide(){
    compareRun++;if(view){view.destroy();view=null;}host.replaceChildren();compareStatus.textContent='';
    panel.hidden=true;open.setAttribute('aria-expanded','false');open.focus();
  }
  open.addEventListener('click',function(){if(panel.hidden)show();else hide();});
  close.addEventListener('click',hide);
  panel.addEventListener('keydown',function(event){if(event.key==='Escape' && !event.defaultPrevented){event.preventDefault();hide();}});
  controls.addEventListener('submit',function(event){
    event.preventDefault();compare(artifactComparePair(versions,Number(from.value),Number(to.value)));
  });

  function offerSince(banner){
    var box=sinceBox=el('div',{id:'artifact-since',className:'artifact-draft-offer artifact-since'},pop);box.setAttribute('role','status');
    var text=banner.count===1?'1 change since you last looked.':banner.count+' changes since you last looked.';
    if(banner.pruned)text+=' Versions before '+banner.from+' were removed; showing the changes since version '+banner.from+'.';
    el('span',{textContent:text},box);
    var showChanges=el('button',{type:'button',className:'bbtn',textContent:'Show changes'},box);
    var dismiss=el('button',{type:'button',className:'bbtn',textContent:'Dismiss'},box);
    showChanges.addEventListener('click',function(){show({from:banner.from,to:banner.to});});
    dismiss.addEventListener('click',function(){var all=stored();if(all.length)remember(all[all.length-1].n);});
  }
  // On load: a first visit remembers the newest version (never backwards); later visits offer the newer ones.
  store.load().then(function(){
    if(destroyed)return;
    var since=artifactSinceLastLooked(stored(),remembered());
    if(since.remember)remember(since.remember);else if(since.banner)offerSince(since.banner);
  },function(){});
  return {
    /* host: where the History button goes. notices (optional): a container in normal flow for
       the "since you last looked" offer; without it the offer opens below the button (#1458:
       in the read-only view it must never cover the not-latest banner). */
    mount:function(host,notices){host.insertBefore(group,host.firstChild);(notices || group).appendChild(pop);},
    /* #1495 The library reader opens another diagram: remove this History, its panel and any
       compare view. */
    destroy:function(){
      destroyed=true;listRun++;compareRun++;
      if(view){view.destroy();view=null;}
      group.remove();pop.remove();panel.remove();
    },
    /* #1458 read-only view: the stored versions (oldest first) with saver names, a version's copy,
       how to describe it, and the callback History rows use to view a version (null: none). */
    versions:function(){
      return store.load().then(function(history){
        var all=artifactHistoryVersions(history) || [];
        return names(savers(all)).then(function(profiles){return {versions:all,profiles:profiles};});
      });
    },
    copy:function(n){return store.copy(n);},
    // #1464: open History on a compare of two texts, e.g. the latest against an agent proposal.
    preview:function(beforeText,afterText,titles){show(null,{before:beforeText,after:afterText,titles:titles});},
    // #1464: the stored history, and this view's Save of a version it published itself.
    load:function(){return store.load();},
    fresh:function(){return store.fresh();},
    stored:function(next,copies){store.saved(next,copies);},
    describe:function(entry,profiles){return {when:when(entry.at),who:who(entry,profiles)};},
    setViewer:function(fn){viewer=fn || null;},
    // This view saved: it has looked at its own version.
    saved:function(history){var all=artifactHistoryVersions(history) || [];if(all.length)remember(all[all.length-1].n);if(!panel.hidden)renderList(history);}
  };
}
