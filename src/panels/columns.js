/* Shared, view-local table widths. Keys include the table and column identity,
   never row/node identity; live evidence updates cannot accumulate row state. */
function panelColumnWidth(value) { return typeof value === 'number' && isFinite(value) && value > 0 ? value : null; }
function panelColumnClamp(value) { return Math.max(40, Math.min(1600, Math.round(value))); }
function panelColumnWarnings(panel, path, warnings) {
  if (panel.columnWidths === undefined) return;
  if (!panelObject(panel.columnWidths)) { warnings.push(path + '.columnWidths: expected an object of pixel widths — ignored'); return; }
  Object.keys(panel.columnWidths).forEach(function(key) {
    var value = panel.columnWidths[key];
    if (panelColumnWidth(value) === null || value < 40 || value > 1600)
      warnings.push(path + '.columnWidths.' + key + ': expected 40–1600 pixels — ignored');
  });
}
function panelColumnSaved(panel, key) {
  var value = panelOwn(panel.columnWidths, key) && panel.columnWidths[key];
  return panelColumnWidth(value) !== null && value >= 40 && value <= 1600 ? value : null;
}
function panelDataColumns(items) {
  return items.map(function(col) { return {key:'column:' + col.id,label:col.label || col.id,width:panelColumnWidth(col.width)}; });
}
function panelColumnKey(table, column) { return JSON.stringify([table, column]); }
function mountPanelColumns(host, panel, state, previousFocus) {
  var descriptor = PanelRegistry.get(panel.type);
  if (!descriptor || !descriptor.dataColumns || !host.querySelectorAll || !host.ownerDocument) return;
  var focusKey = previousFocus && previousFocus.getAttribute && previousFocus.getAttribute('data-column-key');
  if (host._panelColumnsCleanup) host._panelColumnsCleanup();
  var cleanups = [], controllers = [], retiring = false, cache = host._panelColumnWidths || (host._panelColumnWidths = new Map()), doc = host.ownerDocument;
  // A host owns this state for its whole presentation lifetime. Limit transient
  // log configurations while retaining ordinary panels and their step changes.
  function remember(key,value) { cache.delete(key); cache.set(key,value); while(cache.size > 512) cache.delete(cache.keys().next().value); }
  host.querySelectorAll('table').forEach(function(table) {
    var definition = descriptor.dataColumns(panel,state,table); if (!definition) return;
    var heads = Array.prototype.slice.call(table.querySelectorAll('thead th')), columns = definition.columns;
    if (heads.length !== columns.length || !heads.length) return;
    // Keep native automatic/mixed layout intact until an override or gesture
    // needs measured geometry. Cleanup restores exactly the authored markup.
    var originalGroup=table.querySelector('colgroup'), managedGroup=null;
    var originalStyle={width:table.style.width,minWidth:table.style.minWidth,tableLayout:table.style.tableLayout};
    var widths=[], handles=[], unwait=null;
    table.classList.add('panel-columns');
    function restore(){
      if(managedGroup){managedGroup.remove();managedGroup=null;}
      if(originalGroup && originalGroup.parentNode!==table)table.insertBefore(originalGroup,table.querySelector('thead'));
      Object.keys(originalStyle).forEach(function(key){table.style[key]=originalStyle[key];});
      table.classList.remove('panel-columns-sized');
    }
    function measure(){
      var scale=table.offsetWidth?table.getBoundingClientRect().width/table.offsetWidth:1;
      if(!isFinite(scale) || scale<=0)scale=1;
      return heads.map(function(head,i){return head.getBoundingClientRect().width/scale || panelColumnWidth(columns[i].width) || 120;});
    }
    function readout(){handles.forEach(function(handle,i){
      var current=Math.round(widths[i]);handle.setAttribute('aria-valuenow',String(current));
      // Native/legacy widths may lie outside the limits for newly authored sizes.
      handle.setAttribute('aria-valuemin',String(Math.min(40,current)));
      handle.setAttribute('aria-valuemax',String(Math.max(1600,current)));
    });}
    function paint(){
      if(!managedGroup){
        if(originalGroup)originalGroup.remove();
        managedGroup=doc.createElement('colgroup');
        columns.forEach(function(){managedGroup.appendChild(doc.createElement('col'));});
        table.insertBefore(managedGroup,table.querySelector('thead'));
      }
      table.classList.add('panel-columns-sized');
      var total=widths.reduce(function(sum,w){return sum+w;},0);
      table.style.width=total+'px';table.style.minWidth=total+'px';table.style.tableLayout='fixed';
      Array.prototype.forEach.call(managedGroup.children,function(col,i){col.style.width=widths[i]+'px';});readout();
    }
    // #1443: a table that is not laid out yet (hidden, detached) measures 0 wide.
    // Painting then would fix every unsaved column at its fallback width, so
    // wait once for the table to get a size and settle then.
    function laidOut(){return heads.some(function(head){return head.getBoundingClientRect().width>0;});}
    function stopWaiting(){if(unwait){var stop=unwait;unwait=null;stop();}}
    function waitForLayout(){
      var view=doc.defaultView,Observer=view && view.ResizeObserver;
      if(typeof Observer!=='function')return false;
      var observer=new Observer(function(){if(alive && !gesture && laidOut()){stopWaiting();settle();}});
      observer.observe(table);unwait=function(){observer.disconnect();};return true;
    }
    function settle(){
      stopWaiting();restore();
      if(!laidOut() && waitForLayout())return;
      widths=measure();var overridden=false;
      columns.forEach(function(col,i){var key=panelColumnKey(definition.key,col.key),value=cache.get(key) || panelColumnSaved(panel,key);if(value){widths[i]=value;overridden=true;}});
      if(overridden)paint();else readout();
    }
    var gesture = null, alive = true;
    controllers.push(function(){return !!gesture;});
    function flush(){if(!retiring && host._panelColumnsPending){var pending=host._panelColumnsPending;host._panelColumnsPending=null;pending();}}
    function listen(el,type,fn) { el.addEventListener(type,fn); cleanups.push(function(){el.removeEventListener(type,fn);}); }
    function cancel() {
      if (!gesture) return;
      var old = gesture; gesture = null; settle();
      if (old.handle.hasPointerCapture && old.handle.hasPointerCapture(old.pointer)) old.handle.releasePointerCapture(old.pointer);
      flush();
    }
    function begin(handle,i) {
      cancel();stopWaiting();
      var request = {commit:null, cancelled:false};
      host.dispatchEvent(new CustomEvent('panel-column-resize-start',{bubbles:true,detail:request}));
      if (request.cancelled || !alive || !handle.isConnected) return null;
      // Re-measure after focus/Inspector commits and container resizing.
      widths=measure();
      return {handle:handle,index:i,before:widths.slice(),commit:request.commit};
    }
    function finish() {
      if (!gesture) return;
      var g = gesture, after = widths.slice(); gesture = null;
      if (g.handle.hasPointerCapture && g.handle.hasPointerCapture(g.pointer)) g.handle.releasePointerCapture(g.pointer);
      if (after.every(function(w,i){return w===g.before[i];})) {settle();flush();return;}
      var values = Object.create(null);
      columns.forEach(function(col,i){if(after[i]!==g.before[i])values[panelColumnKey(definition.key,col.key)] = after[i];});
      if (g.commit) { if (!g.commit(values)) settle(); }
      else {columns.forEach(function(col,i){if(after[i]!==g.before[i])remember(panelColumnKey(definition.key,col.key),after[i]);});settle();}
      flush();
    }
    columns.forEach(function(col,i) {
      var handle = heads[i].querySelector('.panel-column-resize') || doc.createElement('button');handle.type='button';handle.className='panel-column-resize';
      handle.setAttribute('data-column-key',panelColumnKey(definition.key,col.key));
      handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
      handle.setAttribute('aria-label','Resize ' + col.label + ' column');handle.setAttribute('aria-valuemin','40');handle.setAttribute('aria-valuemax','1600');
      handle.title='Drag to resize column. Left / Right changes width; Shift changes by 50 pixels.';
      if (handle.parentNode !== heads[i]) heads[i].appendChild(handle);handles.push(handle);
      listen(handle,'click',function(ev){ev.preventDefault();ev.stopPropagation();});
      listen(handle,'pointerdown',function(ev){
        if(ev.button!==0 || ev.isPrimary===false)return;
        ev.preventDefault();ev.stopPropagation();handle.focus({preventScroll:true});
        var g=begin(handle,i);if(!g)return;
        var rect=table.getBoundingClientRect();g.scale=table.offsetWidth?rect.width/table.offsetWidth:1;
        g.pointer=ev.pointerId;g.x=ev.clientX;gesture=g;handle.setPointerCapture(ev.pointerId);
      });
      function move(ev){if(!gesture || gesture.pointer!==ev.pointerId)return;ev.preventDefault();var delta=(ev.clientX-gesture.x)/gesture.scale;widths[i]=delta===0?gesture.before[i]:panelColumnClamp(gesture.before[i]+delta);paint();}
      listen(handle,'pointermove',move);
      listen(handle,'pointerup',function(ev){if(!gesture || gesture.pointer!==ev.pointerId)return;move(ev);ev.stopPropagation();finish();});
      listen(handle,'pointercancel',cancel);listen(handle,'lostpointercapture',cancel);
      listen(handle,'keydown',function(ev){
        if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();cancel();return;}
        if(ev.ctrlKey || ev.metaKey || ev.altKey || !['ArrowLeft','ArrowRight','Home','End'].includes(ev.key))return;
        ev.preventDefault();ev.stopPropagation();
        if(!gesture){gesture=begin(handle,i);if(!gesture)return;}
        widths[i]=ev.key==='Home'?40:ev.key==='End'?1600:panelColumnClamp(widths[i]+(ev.key==='ArrowLeft'?-1:1)*(ev.shiftKey?50:10));paint();
      });
      listen(handle,'keyup',function(ev){if(gesture && gesture.pointer===undefined && ['ArrowLeft','ArrowRight','Home','End'].includes(ev.key)){ev.preventDefault();ev.stopPropagation();finish();}});
      listen(handle,'blur',function(){if(gesture && gesture.pointer===undefined)finish();});
    });
    settle();
    if (focusKey) handles.some(function(handle){if(handle.getAttribute('data-column-key')!==focusKey)return false;handle.focus({preventScroll:true});return true;});
    listen(doc.defaultView,'blur',cancel);
    cleanups.push(function(){alive=false;cancel();stopWaiting();restore();});
  });
  host._panelColumnsBusy = function(){return controllers.some(function(busy){return busy();});};
  host._panelColumnsCleanup = function(){retiring=true;host._panelColumnsPending=null;host._panelColumnsBusy=null;host._panelColumnsCleanup=null;cleanups.reverse().forEach(function(fn){fn();});};
}

/* The same effective values feed existing numeric controls. An explicit edit
   clears only the corresponding live default, in the existing transaction. */
function panelColumnEditorValue(panel,field,value){
  var definition=PanelRegistry.get(panel.type),binding=definition && definition.columnWidthFields && definition.columnWidthFields[field];
  if(!binding)return value;
  if(binding.column)return panelColumnSaved(panel,panelColumnKey(binding.table,binding.column)) || value;
  if(!Array.isArray(value))return value;
  return value.map(function(col){
    if(!panelObject(col))return col;
    var saved=panelColumnSaved(panel,panelColumnKey(binding.table,'column:'+col.id));
    return saved?Object.assign({},col,{width:saved}):col;
  });
}
function panelColumnOverridesAfterEdit(panel,field,value){
  var definition=PanelRegistry.get(panel.type),binding=definition && definition.columnWidthFields && definition.columnWidthFields[field];
  if(!binding || !panelObject(panel.columnWidths))return null;
  var next=Object.assign(Object.create(null),panel.columnWidths),changed=false;
  Object.keys(next).forEach(function(key){
    var pair;try{pair=JSON.parse(key);}catch(_){return;}
    if(!Array.isArray(pair) || pair[0]!==binding.table)return;
    var clear=false;
    if(binding.column)clear=pair[1]===binding.column;
    else if(typeof pair[1]==='string' && pair[1].indexOf('column:')===0){
      var id=pair[1].slice(7),col=Array.isArray(value) && value.find(function(col){return panelObject(col) && col.id===id;});
      clear=!col || col.width!==next[key];
    }
    if(clear){delete next[key];changed=true;}
  });
  return changed?next:null;
}

function panelColumnStoredValue(panel,field,value,base){
  var definition=PanelRegistry.get(panel.type),binding=definition && definition.columnWidthFields && definition.columnWidthFields[field];
  if(!binding || binding.column || !Array.isArray(value))return value;
  base=Array.isArray(base)?base:Array.isArray(panel[field])?panel[field]:[];
  return value.map(function(col){
    if(!panelObject(col))return col;
    var saved=panelColumnSaved(panel,panelColumnKey(binding.table,'column:'+col.id));
    if(!saved || col.width!==saved)return col;
    var original=base.find(function(item){return panelObject(item) && item.id===col.id;}),next=Object.assign({},col);
    if(original && panelOwn(original,'width'))next.width=original.width;else delete next.width;
    return next;
  });
}
