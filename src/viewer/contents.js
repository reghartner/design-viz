/* Shared document shell over the Tab View controller. Original utility DOM
   stays owned by createExploreNavigation; this controller owns only its tree,
   reader zoom and temporary presentation state, never authored source. */
/* #1305: one rail marker per document page (the "Page n of m" list: each section in each View
   of each Tab), numbered in pager order, with the pager's current page marked. */
function readerRailPages(pages,current,title){
  return pages.map(function(page,i){return {label:'Page '+(i+1)+': '+title(page.rec)+' · '+page.definition.name,owner:page.owner,definition:page.definition,rec:page.rec,current:i===current};});
}
function createReaderContents(ctl,nav,actions,options){
  var doc=ctl.view.ownerDocument,view=ctl.view,retired=false,current=null,viewportRecord=null,owner=null,members=[],narrow=false,opened=typeof options.initialOpen==='boolean'?options.initialOpen:null,pinnedTop=null,scrollHeld=false,holdFrame=0;
  var expandedTabs=new Set(),collapsedViews=new Set(),standardZoom=new Map(),moved=[],overflowActions=null,actionAttemptWidth=null;
  // Closed Contents leaves a numbered rail; hovering it floats the panel over the page
  // and clicking a marker goes to that part with Contents still closed.
  var search=null,textView=null;
  var hovering=false,overlayTabs=new Set(),intentTimer=0,leaveTimer=0,partCount=0,RAIL_WIDTH=44,toggleFit=null;
  function element(tag,cls,text,parent){var el=doc.createElement(tag);el.className=cls;if(text)el.textContent=text;if(parent)parent.appendChild(el);return el;}
  function button(label,text,parent,fn){var el=element('button','reader-button',text,parent);el.type='button';el.setAttribute('aria-label',label);el.title=label;
    var paths={'☰':'M4 6h16M4 12h16M4 18h16','‹':'m14 6-6 6 6 6','›':'m9 6 6 6-6 6','«':'M9 4H4v16h16V4h-5M14 8l-4 4 4 4','⋯':'M5 12h.01M12 12h.01M19 12h.01'};
    if(paths[text])el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[text]+'"/></svg>';
    el.addEventListener('click',fn);return el;}
  nav.classList.add('reader-navigation');nav.classList.toggle('reader-single-toolbar',!!options.singleReaderToolbar);view.classList.add('has-reader-contents');
  // #1318: the Workbench canvas styles its zoom buttons from this class instead of :has(#docview.has-reader-contents) on <body>.
  var workspaceCanvas=view.id==='docview' && view.closest?view.closest('.workspace-canvas'):null;if(workspaceCanvas)workspaceCanvas.classList.add('workspace-docview-contents');
  // #1318: count the Contents using the inset host, so a replacement (destroy, then mount) keeps --reader-host-inset.
  var insetHost=options.insetTarget || null;if(insetHost)insetHost._readerContentsUsers=(insetHost._readerContentsUsers || 0)+1;
  var top=element('div','reader-top',null,nav),toggle=button('Open Contents','☰',top,function(){setOpen(!opened,true,true);});
  element('span','reader-toggle-label','Contents',toggle);element('span','reader-toggle-separator',' · ',toggle).setAttribute('aria-hidden','true');var toggleCount=element('span','reader-toggle-count',null,toggle);
  var breadcrumb=element('div','reader-breadcrumb',null,top),tabLabel=element('span','reader-tab-label',null,breadcrumb);
  var detailSeparator=element('span','reader-detail-separator','/'),detailLabel=element('span','reader-detail-label');detailSeparator.setAttribute('aria-hidden','true');
  var viewSwitcher=options.singleReaderToolbar?element('div','reader-view-switcher',null,top):top,viewStrip=element('div','reader-view-strip',null,viewSwitcher);viewStrip.setAttribute('role','tablist');viewStrip.setAttribute('aria-label','Views in selected section');
  var viewPicker=options.singleReaderToolbar?element('select','reader-view-picker',null,viewSwitcher):null;if(viewPicker){viewPicker.setAttribute('aria-label','Choose View');viewPicker.hidden=true;}top.appendChild(actions);
  var utilities=element('details','reader-utilities',null,actions),utilitySummary=element('summary','reader-button','⋯',utilities);utilitySummary.setAttribute('aria-label','More actions');
  var utilityBody=element('div','reader-utility-options',null,utilities);
  var pageUtilities=element('details','reader-page-utilities',null,actions),pageUtilitySummary=element('summary','reader-button','⋯',pageUtilities);pageUtilitySummary.setAttribute('aria-label','More page actions');
  var pageUtilityBody=element('div','reader-utility-options reader-page-utility-options',null,pageUtilities);pageUtilities.hidden=true;actions.insertBefore(pageUtilities,utilities);
  var toolbar=element('div','reader-toolbar',null,nav),zoomGroup=element('div','reader-zoom-controls',null,toolbar);
  var zoomScope=options.zoomLabels?element('span','reader-zoom-scope','Canvas zoom',zoomGroup):null;
  var minus=button('Zoom out','−',zoomGroup,function(){zoomBy(.8);});
  var zoomMenu=element('details','reader-zoom-menu',null,zoomGroup),zoomSummary=element('summary','reader-button','100%',zoomMenu);zoomSummary.setAttribute('aria-label','Zoom');
  var zoomOptions=element('div','reader-zoom-options',null,zoomMenu);
  [50,75,100,125,150,200].forEach(function(percent){button('Zoom '+percent+'%',percent+'%',zoomOptions,function(){setZoom(percent/100);zoomMenu.open=false;zoomSummary.focus();});});
  var plus=button('Zoom in','+',zoomGroup,function(){zoomBy(1.25);});
  var pager=element('div','reader-page-index',null,toolbar);pager.setAttribute('role','group');
  var previous=button('Previous page','‹',pager,function(){pageBy(-1);}),pageLabel=element('span','reader-page-label',null,pager),next=button('Next page','›',pager,function(){pageBy(1);});pageLabel.setAttribute('aria-live','polite');
  var fit=button('Fit','Fit',toolbar,function(){var handled=options.fit && options.fit(current,viewportRecord,owner)!==false;if(!handled && viewportRecord && viewportRecord.viewport && viewportRecord.viewport.isExplore())viewportRecord.viewport.fitCanvas();else if(!handled)setZoom(1);updateZoom();});
  if(options.singleReaderToolbar){toolbar.append(pager,zoomGroup,fit);top.insertBefore(toolbar,actions);}
  var scrim=button('Close Contents','',nav,function(){setOpen(false,true,true);});scrim.classList.add('reader-scrim');scrim.tabIndex=-1;
  var sidebar=element('aside','reader-contents',null,nav);sidebar.setAttribute('aria-label','Contents');
  var heading=element('div','reader-contents-heading',null,sidebar);element('strong','','Contents',heading);
  var pin=button('Pin Contents open','Pin',heading,function(){setOpen(true,true,true);});pin.classList.add('reader-contents-pin');pin.hidden=true;
  pin.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 6 4 4H6l4-4zM12 14v6"/></svg>');
  var unpin=button('Close Contents','«',heading,function(){setOpen(false,true,true);});
  var tree=element('div','reader-contents-tree',null,sidebar);
  var rail=element('nav','reader-rail',null,nav),railList=element('ol','reader-rail-list',null,rail),railCount=element('div','reader-rail-count',null,rail);rail.setAttribute('aria-label','Section rail');rail.hidden=true;
  var destinations=element('div','reader-document-links',null,sidebar);
  (ctl.documentDestinations || []).forEach(function(item){
    var row=element('div','reader-document-link',null,destinations),link=element('a','reader-button',item.label,row);link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';
    var copy=button('Copy '+(item.kind==='claude'?'Claude link':'internal site link'),'Copy',row,function(){});bindCopyControl(window,copy,function(){return item.url;});
  });
  destinations.hidden=!destinations.children.length;
  // #1322: a "Text view" row of its own, outside the tree and the document links,
  // so the text view is reachable at every bar width (filled by createReaderTextView).
  var textEntry=element('div','reader-text-view-entry',null,sidebar);
  var footer=element('div','reader-theme-footer',null,sidebar);element('span','reader-theme-label','Theme',footer);
  var themeMenu=element('details','reader-theme-menu',null,footer),themeSummary=element('summary','reader-button',null,themeMenu);themeSummary.setAttribute('aria-label','Choose theme');
  var themeOptions=element('div','reader-theme-options',null,themeMenu);themeOptions.setAttribute('role','menu');themeOptions.setAttribute('aria-label','Themes');
  SELECTABLE_SKINS.forEach(function(skin){var choice=button(skinLabel(skin),skinLabel(skin),themeOptions,function(){if(typeof window.dvSetSkin==='function')window.dvSetSkin(skin);applySkinClasses(document.body,view,skin);themeMenu.open=false;themeSummary.focus();});choice.setAttribute('role','menuitemradio');choice.setAttribute('data-reader-skin',skin);});
  // The editor has one skin control (header Appearance); only readers get this picker.
  if(options.themePicker===false)footer.remove();
  function updateTheme(ev){
    var skin=ev && ev.detail && ev.detail.skin || SKIN_NAMES.slice().reverse().find(function(name){return view.classList.contains('sk-'+name);}) || DEFAULT_SKIN;
    themeSummary.textContent=skinLabel(skin)+'　⌃';themeSummary.setAttribute('data-current-skin',skin);
    themeOptions.querySelectorAll('[data-reader-skin]').forEach(function(choice){choice.setAttribute('aria-checked',String(choice.getAttribute('data-reader-skin')===skin));});
  }
  function focusable(){return Array.from(sidebar.querySelectorAll('button,summary,a[href],input')).filter(function(el){return el.getClientRects().length && !el.disabled;});}
  function setOpen(value,focus,remember){
    var overlay=hovering;if(overlay)hideOverlay(true);
    opened=value;sidebar.hidden=!value;scrim.hidden=!value || !narrow;view.classList.toggle('reader-contents-open',value);toggle.setAttribute('aria-expanded',String(value));toggle.setAttribute('aria-label',value?'Close Contents':'Open Contents');toggle.title=value?'Close Contents':'Open Contents';
    if(remember && options.onOpenChange)options.onOpenChange(value);
    if(!value)themeMenu.open=false;if(overlay)drawTree();geometry();
    if(focus)(value?tree.querySelector('[aria-current="page"]') || focusable()[0]:toggle).focus({preventScroll:true});
  }
  function geometry(){
    if(retired || !nav.isConnected)return;
    var rect=nav.getBoundingClientRect(),root=view.getRootNode(),host=root.host && root.host.getBoundingClientRect(),bottom=host?Math.min(window.innerHeight,host.bottom):window.innerHeight;
    // Hidden layouts and browser full-page capture can report a 0–1px viewport.
    // Preserve the last real layout until usable bounds return.
    if(rect.width<=1)return;
    nav.classList.toggle('reader-wrapped',rect.width<=900);
    nav.classList.toggle('reader-tight',rect.width<=420);
    var nextNarrow=rect.width<=670;if(nextNarrow!==narrow){narrow=nextNarrow;nav.classList.toggle('reader-narrow',narrow);
      // A desktop push sidebar must not become an unsolicited modal overlay.
      if(narrow && opened){var focused=root.activeElement || doc.activeElement;setOpen(false,sidebar.contains(focused),false);}
      if(narrow && hovering)hideOverlay();
    }
    // #1486: an authored page.contentsOpen:false (status boards) starts Contents closed on a document with several pages
    // and, while closed, leaves no rail, so the page keeps its full width.
    var closedFull=!!(ctl.page && ctl.page.contentsOpen===false);
    if(opened===null){opened=!narrow && documentPages().length!==1 && !closedFull;sidebar.hidden=!opened;toggle.setAttribute('aria-expanded',String(opened));toggle.setAttribute('aria-label',opened?'Close Contents':'Open Contents');toggle.title=opened?'Close Contents':'Open Contents';view.classList.toggle('reader-contents-open',opened);if(options.onOpenChange)options.onOpenChange(opened);}
    var containerRect=options.container && (options.container!==document.body || host) && options.container.getBoundingClientRect();if(containerRect)bottom=Math.min(bottom,containerRect.bottom);
    var width=Math.max(0,Math.min(284,rect.width-42));
    var railShown=!opened && !narrow && partCount>1 && !closedFull;rail.hidden=!railShown;
    rail.style.left=rect.left+'px';rail.style.top=rect.bottom+'px';rail.style.height=Math.max(0,bottom-rect.bottom)+'px';
    // A long rail scrolls; keep the current marker in view.
    if(railShown){var mark=railList.querySelector('[aria-current="page"]'),box=mark && mark.getBoundingClientRect(),list=railList.getBoundingClientRect();if(box && (box.top<list.top || box.bottom>list.bottom))railList.scrollTop+=box.top-list.top-(list.height-box.height)/2;}
    sidebar.style.left=(hovering?rect.left+RAIL_WIDTH:rect.left)+'px';sidebar.style.top=rect.bottom+'px';sidebar.style.width=width+'px';sidebar.style.height=Math.max(0,bottom-rect.bottom)+'px';
    scrim.style.left=rect.left+'px';scrim.style.top=rect.bottom+'px';scrim.style.width=rect.width+'px';scrim.style.height=Math.max(0,bottom-rect.bottom)+'px';scrim.hidden=!opened || !narrow;
    view.style.setProperty('--reader-left',rect.left+'px');view.style.setProperty('--reader-width',rect.width+'px');
    var inset=opened && !narrow?width+'px':railShown?RAIL_WIDTH+'px':'0px';view.style.setProperty('--reader-inset',inset);
    // #1318: an inherited property on the host (the Workbench body) restyles the whole page when written, so write it only when it changes.
    if(options.insetTarget && options.insetTarget.style.getPropertyValue('--reader-host-inset')!==inset)options.insetTarget.style.setProperty('--reader-host-inset',inset);
    themeOptions.style.maxHeight=Math.max(70,bottom-rect.bottom-110)+'px';
    fitToggle(rect.width);
  }
  // A crowded header keeps its row height: the toggle drops its label before
  // the View strip would wrap. Recheck when width, labels or action bounds change;
  // panel counts and control visibility can change between presentations.
  function activeElement(){var root=view.getRootNode();return root.activeElement || doc.activeElement;}
  function closeNestedMenus(node){node.querySelectorAll('details[open]').forEach(function(menu){var body=menu.querySelector(':scope > [popover]');menu.open=false;if(body && body.matches(':popover-open'))body.hidePopover();});}
  function reopenNestedMenus(node){node.querySelectorAll('details[open]').forEach(function(menu){syncNavigationPopover(menu);});}
  function overflowViewportActions(value){
    if(value && !overflowActions){
      var node=actions.querySelector(':scope > .viewport-actions');if(!node)return;
      var focused=activeElement(),restore=node.contains(focused)?focused:null;if(!restore)closeNestedMenus(node);
      var anchor=doc.createComment('reader overflow actions'),entry={node:node,anchor:anchor};node.before(anchor);pageUtilityBody.appendChild(node);moved.push(entry);overflowActions=entry;pageUtilities.hidden=false;
      if(restore){pageUtilities.open=true;reopenNestedMenus(node);restore.focus({preventScroll:true});}
    }
    else if(!value && overflowActions){
      var entry=overflowActions,index=moved.indexOf(entry),focused=activeElement(),restore=entry.node.contains(focused)?focused:null,summaryFocused=focused===pageUtilitySummary;
      if(entry.anchor.parentNode && pageUtilityBody.contains(entry.node))entry.anchor.before(entry.node);entry.anchor.remove();if(index>=0)moved.splice(index,1);overflowActions=null;pageUtilities.open=false;pageUtilities.hidden=true;
      if(restore){reopenNestedMenus(entry.node);restore.focus({preventScroll:true});}else if(summaryFocused && !pageUtilitySummary.checkVisibility({visibilityProperty:true})){var target=Array.from(entry.node.querySelectorAll('summary,button,[href],select')).find(function(control){return !control.disabled && control.checkVisibility({visibilityProperty:true});});if(target)target.focus({preventScroll:true});}
    }
  }
  // #1322 Text launcher: lowest priority in the bar; no other control ever moves.
  // Every pass fits the bar without it (exactly as before it existed), then:
  // inline if it fits; else the last item of "More page actions" when the base
  // shows that menu; else a ⋯ menu for Text alone if that fits; else nothing in
  // the bar. The Contents panel always has a "Text view" entry. The decision
  // never feeds back into the base fit, so it cannot oscillate.
  var textPlace='none',textMenuOnly=false;
  function measureText(){
    if(!textView)return;textView.place('measure',textMenuOnly && !overflowActions);
    if(textMenuOnly){textMenuOnly=false;if(!overflowActions)pageUtilities.hidden=true;}
  }
  function fitText(fits){
    if(!textView)return;
    if(narrow)textPlace='none';
    else{
      textView.place('inline',true);
      if(fits())textPlace='inline';
      else if(overflowActions && !pageUtilities.hidden)textPlace='menu';
      else{pageUtilities.hidden=false;textView.place('menu',true);if(fits()){textMenuOnly=true;textPlace='menu';}else{pageUtilities.hidden=true;textPlace='none';}}
    }
    // A ⋯ that is hidden is closed, so it never reappears already open.
    if(pageUtilities.hidden)pageUtilities.open=false;
    textView.place(textPlace);
  }
  function fitToggle(width){
    measureText();
    if(options.singleReaderToolbar){
      var root=view.getRootNode(),focused=root.activeElement || doc.activeElement,focusedView=viewStrip.contains(focused),focusedPicker=focused===viewPicker;
      if(overflowActions && width>900 && actionAttemptWidth!==width){actionAttemptWidth=width;overflowViewportActions(false);}
      function centerBounds(){var center=toolbar.getBoundingClientRect(),fitBounds=fit.hidden?center:fit.getBoundingClientRect();return{left:Math.min(center.left,fitBounds.left),right:Math.max(center.right,fitBounds.right)};}
      function overlapsCenter(node){var rect=node.getBoundingClientRect(),center=centerBounds();return rect.width && rect.right>center.left-6 && rect.left<center.right+6;}
      // Page-specific controls yield before either set of common controls changes
      // shape. Re-measure the View control only after that space is reclaimed.
      if(!overflowActions && width>900 && overlapsCenter(actions)){overflowViewportActions(true);actionAttemptWidth=width;}
      function settle(){
        top.classList.remove('reader-toggle-compact');viewSwitcher.style.removeProperty('max-width');viewStrip.hidden=false;viewPicker.hidden=true;
        function visibleViewOverlap(){var center=centerBounds(),controls=viewPicker.hidden?Array.from(viewStrip.children):[viewPicker];return controls.some(function(control){var rect=control.getBoundingClientRect();return rect.width && rect.right>center.left-6 && rect.left<center.right+6;});}
        function fitViewSwitcher(){if(width<=900)return;var center=centerBounds(),rect=viewSwitcher.getBoundingClientRect(),available=Math.floor(center.left-rect.left-6);if(available>0)viewSwitcher.style.maxWidth=Math.max(48,available)+'px';}
        function viewOverflow(){var stripRect=viewStrip.getBoundingClientRect(),clipped=Array.from(viewStrip.children).some(function(choice){return choice.scrollWidth>choice.clientWidth+1;});return clipped || viewStrip.scrollWidth>viewStrip.clientWidth+1 || stripRect.height>38 || top.scrollWidth>top.clientWidth+1 || visibleViewOverlap();}
        if(!narrow && viewOverflow())top.classList.add('reader-toggle-compact');
        var needs=viewStrip.children.length>1 && viewOverflow();if(needs){viewStrip.hidden=true;viewPicker.hidden=false;fitViewSwitcher();}
        if(!narrow && top.scrollWidth>top.clientWidth+1)top.classList.add('reader-toggle-compact');return needs;
      }
      var needsPicker=settle();
      if(!overflowActions && width>900 && (top.scrollWidth>top.clientWidth+1 || overlapsCenter(actions))){overflowViewportActions(true);actionAttemptWidth=width;needsPicker=settle();}
      // The base's own overlap test (overlapsCenter), so Text takes exactly the room
      // the base leaves and never more.
      fitText(function(){return !overlapsCenter(actions) && top.scrollWidth<=top.clientWidth+1;});
      if(needsPicker && (focusedView || focusedPicker))viewPicker.focus({preventScroll:true});
      else if(focusedPicker){var selected=viewStrip.querySelector('[aria-selected="true"]');if(selected)selected.focus({preventScroll:true});}
      return;
    }
    var actionBounds=actions.getBoundingClientRect();
    var key=[width,narrow,tabLabel.textContent,viewStrip.textContent,toggleCount.textContent,actionBounds.width,actionBounds.height,doc.fonts && doc.fonts.status].join('|');if(key===toggleFit){if(textView){if(textPlace==='menu' && !overflowActions){pageUtilities.hidden=false;textMenuOnly=true;}textView.place(textPlace);}return;}toggleFit=key;
    top.classList.remove('reader-toggle-compact');if(!narrow){
    var full=top.getBoundingClientRect().height;top.classList.add('reader-toggle-compact');
    if(top.getBoundingClientRect().height>=full)top.classList.remove('reader-toggle-compact');}
    var settled=top.getBoundingClientRect().height;
    fitText(function(){return top.getBoundingClientRect().height<=settled+.5 && top.scrollWidth<=top.clientWidth+1;});
  }
  function title(rec){var record=rec && rec.viewOwner && rec.viewOwner.records.find(function(r){return r.runtime===rec;});return record && record.section.heading || rec && rec.sectionEl.querySelector('.sec-h')?.textContent || 'Section';}
  // An open drill-down stays inside its root section; name each open level.
  function detailTrail(){var open=ctl.details && ctl.details.activeSections();return open && open[0]===current?ctl.details.activeTrail():[];}
  function ownerLabel(item){return item.source.label || item.source.title || 'Document';}
  function embedded(){return ctl.sections.find(function(section){return section.sectionEl.classList.contains('dv-embed-target');});}
  function choose(item,definition,rec,fromTop){
    rec=embedded() || rec || definition.members[0].record.runtime;
    if(item.tabBlock)ctl.tabBlocks[item.tabBlock-1].select(item.tab,false,false);
    expandedTabs.add(item.path);
    ctl.views.select(item.records[0].runtime,definition.id,rec);
    var target=rec || item.selected;if(target && options.selectSection){options.selectSection(target);pinnedTop=target.sectionEl.getBoundingClientRect().top;}
    if(narrow)setOpen(false,!fromTop);
  }
  function drawViews(){
    var root=view.getRootNode(),focused=root.activeElement || doc.activeElement;
    var focusKey=viewStrip.contains(focused) && focused.getAttribute('data-reader-key'),embed=embedded();
    viewStrip.replaceChildren();if(viewPicker)viewPicker.replaceChildren();
    var canonical=owner && owner.records.some(function(record){return Array.isArray(record.section.views);}),seen=new Set();
    viewStrip.setAttribute('aria-label',canonical?'Views in selected section':'Views in selected Tab');
    if(owner)owner.views.filter(function(definition){if(embed || canonical)return definition.members[0].record.runtime===(embed || current);if(seen.has(definition.id))return false;seen.add(definition.id);return true;}).forEach(function(definition){
      if(!canonical)definition=owner.views.find(function(d){return d.id===definition.id && d.members[0].record.runtime===current;}) || definition;
      var item=owner,key=item.path+':'+(canonical?definition.key:definition.id);
      var choice=button(definition.name,definition.name,viewStrip,function(){
        choose(item,definition,null,true);
        // Selection can synchronously rebuild both navigation surfaces. Restore
        // the activated control, including focus inside a native ShadowRoot.
        var replacement=Array.from(viewStrip.children).find(function(el){return el.getAttribute('data-reader-key')===key;});
        if(replacement)replacement.focus({preventScroll:true});
      });
      choice.classList.add('reader-top-view');choice.setAttribute('role','tab');choice.setAttribute('data-tab-view',definition.id);choice.setAttribute('data-reader-key',key);choice.setAttribute('aria-selected',String(item.current===definition));choice.tabIndex=item.current===definition?0:-1;
      if(viewPicker){var option=element('option','',definition.name,viewPicker);option.value=key;option.selected=item.current===definition;}
    });
    if(focusKey){var target=Array.from(viewStrip.children).find(function(el){return el.getAttribute('data-reader-key')===focusKey;});if(target){Array.from(viewStrip.children).forEach(function(choice){choice.tabIndex=choice===target?0:-1;});target.focus({preventScroll:true});}}
  }
  if(viewPicker)viewPicker.addEventListener('change',function(){
    var target=Array.from(viewStrip.children).find(function(choice){return choice.getAttribute('data-reader-key')===viewPicker.value;});
    if(target){target.click();viewPicker.focus({preventScroll:true});}
  });
  function drawTree(){
    var focused=doc.activeElement,root=view.getRootNode();if(root.activeElement)focused=root.activeElement;
    var focusKey=tree.contains(focused) && focused.getAttribute('data-reader-key'),scroll=tree.scrollTop;
    tree.replaceChildren();
    // The overlay keeps its own disclosure set: only the current part opens.
    // #1305: page rows carry the rail's numbers (pager order); Tab rows are not numbered.
    var shown=hovering?overlayTabs:expandedTabs,pages=documentPages(),numbered=pages.length>1;
    tree.classList.toggle('reader-tree-numbered',numbered);
    topParts().forEach(function(item){
      var embed=embedded(),canonical=item.records.some(function(record){return Array.isArray(record.section.views);}),groups=[];
      // Keep each section/View occurrence intact, then omit grouping levels
      // that offer no choice. Canonical sections own Views; legacy Views own sections.
      item.views.filter(function(definition){return !embed || definition.members[0].record.runtime===embed;}).forEach(function(definition){
        var record=definition.members[0].record,id=canonical?record:definition.id,group=groups.find(function(group){return group.id===id;});
        if(!group){group={id:id,record:record,definitions:[]};groups.push(group);}group.definitions.push(definition);
      });
      var only=groups.length===1 && groups[0].definitions.length===1 && groups[0].definitions[0];
      var tab=element('div','reader-contents-tab',null,tree),tabButton=button(ownerLabel(item),ownerLabel(item),tab,function(){
        if(only)choose(item,only,only.members[0].record.runtime);
        else{if(shown.has(item.path))shown.delete(item.path);else shown.add(item.path);drawTree();}
      });
      if(search)search.mark(tabButton,item);
      tabButton.classList.add('reader-tree-tab');tabButton.setAttribute('data-reader-key','tab:'+item.path);
      if(item===owner)tabButton.setAttribute('data-current-part','true');
      function trail(parent){var levels=detailTrail();if(levels.length){var details=element('ol','reader-tree-details',null,parent);levels.forEach(function(level,i){var entry=element('li','reader-tree-detail',level.label,details);entry.title=level.title;if(i===levels.length-1)entry.setAttribute('aria-current','location');});}}
      function leaf(choice,definition,parent,key){
        var rec=definition.members[0].record.runtime,selected=item===owner && item.current===definition && current===rec;
        if(search)search.mark(choice,item,rec,definition);
        var page=numbered?pages.findIndex(function(entry){return entry.owner===item && entry.definition===definition && entry.rec===rec;}):-1;
        // The number is drawn by CSS from data-page-index, so row text and names stay the section/View title.
        if(page>=0){choice.setAttribute('data-page-index',String(page+1));choice.setAttribute('aria-description','Page '+(page+1)+' of '+pages.length);}
        choice.classList.add('reader-tree-leaf');choice.setAttribute('data-tab-view',definition.id);choice.setAttribute('data-reader-section',rec.reference);choice.setAttribute('data-owner-selected',String(item.current===definition));choice.setAttribute('data-reader-key',key);choice.setAttribute('aria-current',selected?'page':'false');choice.setAttribute('aria-pressed',String(selected));
        if(definition.presentation==='explore'){choice.setAttribute('data-explore-view','true');choice.setAttribute('aria-description',(page>=0?'Page '+(page+1)+' of '+pages.length+'. ':'')+'Explore: pan and zoom the graph.');}
        if(selected)trail(parent);
      }
      function viewLeaf(definition,parent){
        var rec=definition.members[0].record.runtime,row=element('div','reader-tree-view-row',null,parent),choice=button(definition.name,definition.name,row,function(){choose(item,definition,rec);});choice.classList.add('reader-tree-view');leaf(choice,definition,row,item.path+':'+definition.key);
      }
      function sectionLeaf(definition,parent,key){
        var rec=definition.members[0].record.runtime,li=element('li','',null,parent),choice=button(title(rec),title(rec),li,function(){choose(item,definition,rec);});choice.classList.add('reader-tree-section');if(canonical)choice.classList.add('reader-tree-single-view');leaf(choice,definition,li,key);
      }
      function disclosure(row,key,label){
        var expanded=!collapsedViews.has(key),control=button((expanded?'Collapse ':'Expand ')+label,expanded?'⌄':'›',row,function(){if(collapsedViews.has(key))collapsedViews.delete(key);else collapsedViews.add(key);drawTree();});control.classList.add('reader-view-disclosure');control.setAttribute('aria-expanded',String(expanded));control.setAttribute('data-reader-key',key+':disclosure');return expanded;
      }
      if(only){leaf(tabButton,only,tab,'tab:'+item.path);return;}
      tabButton.setAttribute('aria-expanded',String(shown.has(item.path)));
      if(!shown.has(item.path))return;
      if(canonical){
        if(groups.length===1){var views=element('div','reader-tree-views',null,tab);groups[0].definitions.forEach(function(definition){viewLeaf(definition,views);});return;}
        var sections=element('ol','reader-tree-sections',null,tab);
        groups.forEach(function(group){
          var rec=group.record.runtime,key=item.path+':section:'+rec.number;
          if(group.definitions.length===1){sectionLeaf(group.definitions[0],sections,item.path+':'+group.definitions[0].key);return;}
          var li=element('li','',null,sections),row=element('div','reader-tree-view-row',null,li),heading=button(title(rec),title(rec),row,function(){choose(item,sectionViewDefault(item,group.record,item.views),rec);});heading.classList.add('reader-tree-section');heading.setAttribute('data-reader-key',key);heading.setAttribute('data-reader-section',rec.reference);
          if(disclosure(row,key,title(rec))){var views=element('div','reader-tree-views',null,li);group.definitions.forEach(function(definition){viewLeaf(definition,views);});}
        });return;
      }
      if(groups.length===1){var sections=element('ol','reader-tree-sections',null,tab);sections.setAttribute('data-reader-view',groups[0].id);groups[0].definitions.forEach(function(definition){sectionLeaf(definition,sections,item.path+':'+groups[0].id+':'+definition.members[0].record.runtime.number);});return;}
      var views=element('div','reader-tree-views',null,tab);
      groups.forEach(function(group){
        if(group.definitions.length===1){viewLeaf(group.definitions[0],views);return;}
        var definition=group.definitions.find(function(d){return d.members[0].record.runtime===item.selected;}) || group.definitions[0],key=item.path+':'+group.id,row=element('div','reader-tree-view-row',null,views),choice=button(definition.name,definition.name,row,function(){choose(item,definition);});choice.classList.add('reader-tree-view');choice.setAttribute('data-tab-view',definition.id);choice.setAttribute('data-owner-selected',String(group.definitions.indexOf(item.current)>=0));choice.setAttribute('data-reader-key',key);choice.setAttribute('aria-pressed',String(item===owner && group.definitions.indexOf(item.current)>=0));
        if(definition.presentation==='explore'){choice.setAttribute('data-explore-view','true');choice.setAttribute('aria-description','Explore: pan and zoom the graph.');}
        if(disclosure(row,key,definition.name)){var sections=element('ol','reader-tree-sections',null,views);sections.setAttribute('data-reader-view',definition.id);group.definitions.forEach(function(d){sectionLeaf(d,sections,key+':'+d.members[0].record.runtime.number);});}
      });
    });
    tree.scrollTop=scroll;
    if(focusKey){var target=Array.from(tree.querySelectorAll('[data-reader-key]')).find(function(el){return el.getAttribute('data-reader-key')===focusKey;});if(target)target.focus({preventScroll:true});}
  }
  /* A part is a top-level Contents entry: the page's own sections, then each Tab.
     The rail and the tree's page numbers follow documentPages() (#1305). */
  function topParts(){var embed=embedded();return (ctl.views?ctl.views.owners:[]).filter(function(item){return item.views.length && !(embed && ctl.views.owner(embed)!==item);});}
  // #1305: the rail lists the pager's document pages, so marker n is "Page n of m".
  function parts(){var pages=documentPages();return readerRailPages(pages,currentPageIndex(pages),title);}
  function goPart(part){
    choose(part.owner,part.definition,part.rec,true);
  }
  // A document page is one navigable rendering of a section in a View. Preserve
  // owner, View and member order so a shared section remains reachable in each
  // authored context, including when View IDs repeat in separate Tabs.
  function documentPages(){
    var embed=embedded(),pages=[];
    topParts().forEach(function(item){item.views.forEach(function(definition){definition.members.forEach(function(member){var rec=member.record.runtime;if(!rec.detailOnly && (!embed || rec===embed))pages.push({owner:item,definition:definition,rec:rec});});});});
    return pages;
  }
  function currentPageIndex(pages){return pages.findIndex(function(page){return page.owner===owner && page.definition===(owner && owner.current) && page.rec===current;});}
  function pageBy(delta){var list=documentPages(),target=list[currentPageIndex(list)+delta];if(target)choose(target.owner,target.definition,target.rec,true);}
  function drawParts(){
    var pages=documentPages(),pageIndex=currentPageIndex(pages),pageCount=pages.length;
    pageLabel.textContent='Page '+(pageIndex+1 || 1)+' of '+(pageCount || 1);previous.disabled=pageIndex<=0;next.disabled=pageIndex<0 || pageIndex>=pageCount-1;
    pager.setAttribute('aria-label','Document pages');
    var list=parts(),index=list.findIndex(function(part){return part.current;}),count=list.length;partCount=count;
    toggleCount.textContent=(pageCount || 1)+(pageCount>1?' pages':' page');toggle.setAttribute('aria-description',toggleCount.textContent);
    // A rebuild keeps keyboard focus on the same marker, so a marker that
    // navigates (without opening Contents) stays focused.
    var root=view.getRootNode(),focused=root.activeElement || doc.activeElement,focusIndex=railList.contains(focused)?Array.from(railList.querySelectorAll('.reader-rail-mark')).indexOf(focused):-1;
    railList.replaceChildren();
    list.forEach(function(part,i){
      // #1318: the item carries its past state, so the connector style needs no :has().
      var li=element('li',i<index?'reader-rail-past-item':'',null,railList),mark=button(part.label,String(i+1),li,function(){goPart(part);});
      if(search)search.mark(mark,part.owner || owner,part.rec,part.definition);
      mark.classList.add('reader-rail-mark');if(i<index)mark.classList.add('reader-rail-past');if(i===index)mark.setAttribute('aria-current','page');
      if(i===focusIndex)mark.focus({preventScroll:true});
    });
    railCount.textContent=(index+1 || 1)+'/'+(count || 1);
  }
  function showOverlay(){
    intentTimer=0;if(retired || opened || narrow || hovering)return;
    hovering=true;overlayTabs=new Set(owner?[owner.path]:[]);sidebar.hidden=false;sidebar.classList.add('reader-contents-overlay');pin.hidden=false;unpin.hidden=true;
    doc.addEventListener('keydown',overlayKey,true);drawTree();geometry();
  }
  function hideOverlay(silent){
    clearTimeout(intentTimer);clearTimeout(leaveTimer);intentTimer=leaveTimer=0;if(!hovering)return;
    hovering=false;sidebar.classList.remove('reader-contents-overlay');pin.hidden=true;unpin.hidden=false;doc.removeEventListener('keydown',overlayKey,true);
    if(silent)return;sidebar.hidden=!opened;drawTree();geometry();
  }
  function overlayKey(ev){if(ev.key==='Escape' && hovering){ev.preventDefault();ev.stopPropagation();hideOverlay();}}
  function leaveSoon(){clearTimeout(intentTimer);intentTimer=0;if(hovering){clearTimeout(leaveTimer);leaveTimer=setTimeout(hideOverlay,300);}}
  // Hover intent starts only from a buttonless mouse moving over the rail, so
  // canvas drags and their release over the rail never open the overlay.
  rail.addEventListener('pointermove',function(ev){if(ev.pointerType!=='mouse' || ev.buttons)return;clearTimeout(leaveTimer);if(!hovering && !intentTimer)intentTimer=setTimeout(showOverlay,200);});
  rail.addEventListener('pointerleave',leaveSoon);sidebar.addEventListener('pointerleave',leaveSoon);
  sidebar.addEventListener('pointerenter',function(){if(hovering)clearTimeout(leaveTimer);});
  function zoom(){return viewportRecord && viewportRecord.viewport && viewportRecord.viewport.isExplore()?viewportRecord.viewport.canvasZoom():standardZoom.get(owner && owner.current) || 1;}
  function setZoom(value){if(!current)return;if(viewportRecord && viewportRecord.viewport && viewportRecord.viewport.isExplore())viewportRecord.viewport.canvasZoom(value);else{value=Math.max(.5,Math.min(2,value));standardZoom.set(owner && owner.current,value);members.forEach(function(rec){rec.sectionEl.style.zoom=value;});}updateZoom();view.dispatchEvent(new CustomEvent('reader-zoom-change',{bubbles:true}));}
  function zoomBy(factor){setZoom(zoom()*factor);}
  function updateZoom(){var value=zoom(),explore=!!(owner && owner.current && owner.current.presentation==='explore');zoomSummary.textContent=(Number.isFinite(value)?Math.round(value*100):100)+'% ⌄';minus.disabled=plus.disabled=!current;fit.disabled=!current;fit.hidden=!explore;
    if(zoomScope){var vp=viewportRecord && viewportRecord.viewport,scope=vp && vp.isExplore() && vp.panelPlacement()!=='canvas'?'Diagram':'Canvas';zoomScope.textContent=scope+' zoom';zoomSummary.setAttribute('aria-label',scope+' zoom');minus.setAttribute('aria-label',scope+' zoom out');plus.setAttribute('aria-label',scope+' zoom in');}
  }
  function release(){moved.slice().reverse().forEach(function(entry){if(nav.contains(entry.node) && entry.anchor.parentNode)entry.anchor.before(entry.node);entry.anchor.remove();});moved=[];overflowActions=null;actionAttemptWidth=null;pageUtilities.open=false;pageUtilities.hidden=true;}
  function refresh(rec,actual){
    if(retired)return;
    current=rec;viewportRecord=actual || rec;owner=ctl.views && ctl.views.owner(rec);members=ctl.views?ctl.views.members(rec):[];if(embedded())members=members.filter(function(member){return member===embedded();});
    ctl.sections.forEach(function(section){section.sectionEl.style.removeProperty('zoom');});
    if(owner && owner.current.presentation==='standard' && !(options.isCanvas && options.isCanvas()))members.forEach(function(section){section.sectionEl.style.zoom=standardZoom.get(owner.current) || 1;});
    var choices=owner?owner.views.filter(function(definition){return !owner.records.some(function(record){return Array.isArray(record.section.views);}) || definition.members[0].record.runtime===current;}):[];
    nav.setAttribute('data-reader-multiple-views',String(new Set(choices.map(function(definition){return definition.id;})).size>1));
    tabLabel.textContent=owner?ownerLabel(owner):'Document';tabLabel.title=tabLabel.textContent;
    var trail=detailTrail(),deepest=trail[trail.length-1];
    if(deepest){detailLabel.textContent=deepest.label;detailLabel.title=trail.map(function(level){return level.title;}).join(' › ');breadcrumb.append(detailSeparator,detailLabel);}
    else{detailSeparator.remove();detailLabel.remove();}
    breadcrumb.setAttribute('aria-label',tabLabel.textContent+(deepest?' / '+trail.map(function(level){return level.title;}).join(' / '):''));
    top.classList.toggle('reader-detail-open',!!deepest);
    if(owner)expandedTabs.add(owner.path);
    if(hovering && owner && !overlayTabs.has(owner.path))overlayTabs=new Set([owner.path]);
    drawParts();
    // Shared utility controls remain live. Ordinary readers surface the hidden
    // Tab bar's real copy control; a host-owned share action consolidates it.
    release();
    if(!options.singleShareAction && !options.skipTabShare && owner && owner.tabBlock){var block=ctl.tabBlocks[owner.tabBlock-1],copy=block.copyButtons[owner.tab];if(copy){var anchor=doc.createComment('reader tab copy');copy.before(anchor);actions.prepend(copy);moved.push({node:copy,anchor:anchor});}}
    if(options.singleReaderToolbar){var pageActions=actions.querySelector(':scope > .viewport-actions');if(pageActions)Array.from(actions.querySelectorAll(':scope > .embedcopy')).filter(function(node){return node!==copy;}).forEach(function(node){var anchor=doc.createComment('reader page action');node.before(anchor);pageActions.appendChild(node);moved.push({node:node,anchor:anchor});});}
    Array.from(actions.children).filter(function(node){return node!==utilities && !node.classList.contains('viewport-actions') && !node.classList.contains('document-search-launch') && !node.classList.contains('text-view-launch');}).forEach(function(node){var anchor=doc.createComment('reader utility');node.before(anchor);utilityBody.appendChild(node);moved.push({node:node,anchor:anchor});});
    if(!options.singleReaderToolbar){var expand=actions.querySelector('.viewport-expand');if(expand){var anchor=doc.createComment('reader expand');expand.before(anchor);utilityBody.appendChild(expand);moved.push({node:expand,anchor:anchor});}}
    utilities.hidden=!utilityBody.children.length;
    scrollHeld=true;cancelAnimationFrame(holdFrame);holdFrame=requestAnimationFrame(function(){scrollHeld=false;pinnedTop=current && current.sectionEl.getBoundingClientRect().top;});
    drawViews();drawTree();updateZoom();updateTheme();geometry();if(search)search.refresh();if(textView)textView.refresh();
  }
  function keydown(ev){
    if(viewStrip.contains(ev.target) && (ev.key==='Enter' || ev.key===' '))ev.stopPropagation();
    if(viewStrip.contains(ev.target) && ['ArrowRight','ArrowLeft','Home','End'].indexOf(ev.key)>=0){
      ev.preventDefault();ev.stopPropagation();var choices=Array.from(viewStrip.children),index=choices.indexOf(ev.target);
      index=ev.key==='Home'?0:ev.key==='End'?choices.length-1:(index+(ev.key==='ArrowRight'?1:-1)+choices.length)%choices.length;
      choices.forEach(function(choice,i){choice.tabIndex=i===index?0:-1;});choices[index].focus({preventScroll:true});
    }

    if(ev.key==='Escape'){
      if(themeMenu.open){ev.preventDefault();ev.stopPropagation();themeMenu.open=false;themeSummary.focus();}
      else if(zoomMenu.open){ev.preventDefault();ev.stopPropagation();zoomMenu.open=false;zoomSummary.focus();}
      else if(opened && (narrow || !(view.getRootNode().host || view).closest('dialog[open]')) && !view.querySelector('.viewport-expanded') && !ev.target.closest('details[open]')){ev.preventDefault();ev.stopPropagation();setOpen(false,true);}
    }
    if(ev.key==='Tab' && opened && narrow){var nodes=focusable(),first=nodes[0],last=nodes[nodes.length-1];if(ev.shiftKey && (ev.target===first || !sidebar.contains(ev.target))){ev.preventDefault();last.focus();}else if(!ev.shiftKey && (ev.target===last || !sidebar.contains(ev.target))){ev.preventDefault();first.focus();}}
    if(themeMenu.open && ['ArrowDown','ArrowUp','Home','End'].indexOf(ev.key)>=0 && themeMenu.contains(ev.target)){ev.preventDefault();var nodes=Array.from(themeOptions.querySelectorAll('button')),index=nodes.indexOf(ev.target);index=ev.key==='Home'?0:ev.key==='End'?nodes.length-1:(index+(ev.key==='ArrowDown'?1:-1)+nodes.length)%nodes.length;nodes[index].focus();}
  }
  search=createDocumentSearch(ctl,nav,top,actions,documentPages,choose,function(){if(search){drawParts();drawTree();geometry();}});
  textView=typeof createReaderTextView==='function'?createReaderTextView(ctl,nav,actions,function(){return current;},{menu:pageUtilityBody,closeMenu:function(){pageUtilities.open=false;},menuSummary:pageUtilitySummary,
    entry:textEntry,contentsButton:toggle,
    // A narrow Contents panel is a modal overlay with a focus trap: close it before the window opens.
    closeContents:function(){if(narrow && opened)setOpen(false,false,true);}}):null;
  if(textView){toggleFit=null;geometry();}
  if(opened!==null)setOpen(opened,false,false);
  var initialFrame=requestAnimationFrame(function(){if(retired)return;(ctl.views?ctl.views.owners:[]).forEach(function(item){expandedTabs.add(item.path);});drawTree();});
  nav.addEventListener('keydown',keydown,true);view.addEventListener('reader-skin-change',updateTheme);view.addEventListener('viewer-presentation-changing',release);view.addEventListener('reader-zoom-change',updateZoom);window.addEventListener('resize',geometry);window.addEventListener('scroll',geometry,true);
  function snapshot(){return {opened:opened,expanded:Array.from(expandedTabs),collapsed:Array.from(collapsedViews),zoom:(ctl.views?ctl.views.owners:[]).flatMap(function(item){return item.views.map(function(definition){return {owner:item.path,id:definition.id,section:definition.members[0].record.reference,value:standardZoom.get(definition) || 1};});})};}
  function restore(saved){if(!saved)return;cancelAnimationFrame(initialFrame);expandedTabs=new Set(saved.expanded || []);collapsedViews=new Set(saved.collapsed || []);(saved.zoom || []).forEach(function(entry){var item=ctl.views && ctl.views.owners.find(function(item){return item.path===entry.owner;}),definition=item && item.views.find(function(definition){return definition.id===entry.id && (!entry.section || definition.members[0].record.reference===entry.section);});if(definition)standardZoom.set(definition,entry.value);});setOpen(saved.opened===true,false,false);refresh(current,viewportRecord);}
  return {zoom:zoom,setZoom:setZoom,snapshot:snapshot,restore:restore,setOpen:function(value){setOpen(value,false,false);},refresh:refresh,geometry:geometry,release:release,retainScroll:function(){if(scrollHeld)return true;if(pinnedTop===null || !current)return false;if(Math.abs(current.sectionEl.getBoundingClientRect().top-pinnedTop)<1)return true;pinnedTop=null;return false;},destroy:function(){retired=true;if(search)search.destroy();if(textView)textView.destroy();hideOverlay(true);cancelAnimationFrame(initialFrame);cancelAnimationFrame(holdFrame);release();view.removeEventListener('reader-skin-change',updateTheme);view.removeEventListener('viewer-presentation-changing',release);view.removeEventListener('reader-zoom-change',updateZoom);nav.removeEventListener('keydown',keydown,true);window.removeEventListener('resize',geometry);window.removeEventListener('scroll',geometry,true);view.classList.remove('has-reader-contents','reader-contents-open');if(workspaceCanvas)workspaceCanvas.classList.remove('workspace-docview-contents');view.style.removeProperty('--reader-inset');view.style.removeProperty('--reader-left');view.style.removeProperty('--reader-width');if(insetHost){insetHost._readerContentsUsers--;Promise.resolve().then(function(){if(!insetHost._readerContentsUsers)insetHost.style.removeProperty('--reader-host-inset');});}ctl.sections.forEach(function(rec){rec.sectionEl.style.removeProperty('zoom');});}};
}
