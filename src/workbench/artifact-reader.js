/* #1456 Artifact Workbench read-only view. Every viewer opens the artifact on the saved diagram
   (flowspec.json) rendered by the shared viewer, with History; the editor stays hidden. Edit
   appears only when use('artifact') has publish and user.canEdit() resolves true, the rule
   status boards use (src/viewer/board-edit.js); anyone else never sees it. Edit hands over to
   the editor (opts.edit), which owns drafts and Save.

   opts: {document, window, text (flowspec.json), skin(page), history (its mount(host)), edit()}.
   section.dataset.access: pending until the runtime answers, then read or edit. */
function initWorkbenchArtifactReader(opts){
  var doc=opts.document,win=opts.window,page=normalize(JSON.parse(opts.text)),skin=opts.skin(page),closed=false;
  function el(tag,props,parent){var node=doc.createElement(tag);Object.assign(node,props || {});if(parent)parent.appendChild(node);return node;}
  var workspace=doc.getElementById('workbench-workspace');
  var section=el('section',{id:'artifact-reader',className:'artifact-reader'});
  section.setAttribute('aria-label','Diagram, read only');section.dataset.access='pending';
  var bar=el('div',{className:'artifact-reader-bar'},section);
  el('h1',{className:'artifact-reader-title',textContent:page.title || 'Diagram'},bar);
  el('span',{className:'canon-library-badge',textContent:'Read only'},bar);
  var actions=el('div',{className:'artifact-reader-actions'},bar);
  var view=el('div',{id:'artifact-reader-view',className:'docview'},section);
  var header=doc.querySelector('.workbench-header');
  if(header)header.after(section);else doc.body.appendChild(section);
  workspace.hidden=true;doc.body.classList.add('artifact-reading');
  opts.history.mount(actions);
  applySkinClasses(doc.body,view,skin);
  var ctl=null,canvas=null;
  try{ctl=renderPage(view,page,skin,null,{autoplay:false});canvas=initViewerExploreCanvas(ctl,view,{});}
  catch(ex){if(ctl)ctl.destroy();section.remove();doc.body.classList.remove('artifact-reading');throw ex;}
  // The viewer's fixed document navigation and full-window canvas start below this bar, as the
  // Canon library reader places them below its header (library.workbench.js).
  function barSize(){
    var height=Math.ceil(bar.getBoundingClientRect().height),nav=view.querySelector('.explore-navigation');
    view.style.setProperty('--flowview-navigation-top',height+'px');
    if(nav)view.style.setProperty('--flowview-navigation-bottom',Math.ceil(height+nav.getBoundingClientRect().height+8)+'px');
  }
  barSize();var barObserver=new ResizeObserver(barSize);barObserver.observe(bar);

  function destroy(){
    if(closed)return;closed=true;
    barObserver.disconnect();canvas.destroy();ctl.destroy();section.remove();doc.body.classList.remove('artifact-reading');
  }
  function offerEdit(){
    var edit=el('button',{type:'button',id:'artifact-edit',className:'rbtn',textContent:'Edit',title:'Edit this diagram; Save stores a new version'},actions);
    edit.addEventListener('click',function(){destroy();opts.edit();});
  }
  var claude=null;try{claude=win.claude;}catch(ex){claude=null;}
  if(!claude || typeof claude.use!=='function')section.dataset.access='read';
  else{
    // use() never rejects by contract; guard anyway. Only a true canEdit() offers Edit.
    Promise.all([
      Promise.resolve().then(function(){return claude.use('artifact');}).catch(function(){return null;}),
      Promise.resolve().then(function(){return claude.use('user');}).catch(function(){return null;})
    ]).then(function(found){
      var artifact=found[0],user=found[1];
      if(!artifact || typeof artifact.publish!=='function' || !user || typeof user.canEdit!=='function')return false;
      return Promise.resolve(user.canEdit()).catch(function(){return false;});
    }).then(function(canEdit){
      if(closed)return;
      section.dataset.access=canEdit===true?'edit':'read';
      if(canEdit===true)offerEdit();
    });
  }
  return {destroy:destroy};
}
