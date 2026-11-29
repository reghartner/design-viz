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
    var screenWidth=table.getBoundingClientRect().width, scale=table.offsetWidth?screenWidth/table.offsetWidth:1;
    if (!isFinite(scale) || scale<=0) scale=1;
    var widths = columns.map(function(col,i) {
      var key = panelColumnKey(definition.key,col.key);
      return cache.get(key) || panelColumnSaved(panel,key) || panelColumnWidth(col.width) || Math.max(40,heads[i].getBoundingClientRect().width/scale || 120);
    });
    var colgroup = table.querySelector('colgroup');
    if (!colgroup) { colgroup = doc.createElement('colgroup'); table.insertBefore(colgroup,table.querySelector('thead')); }
    colgroup.replaceChildren();
    var cols = columns.map(function() { var col = doc.createElement('col'); colgroup.appendChild(col); return col; });
    table.classList.add('panel-columns');
    function paint() {
      var total = widths.reduce(function(sum,w){return sum+w;},0);
      table.style.width = total + 'px'; table.style.minWidth = total + 'px'; table.style.tableLayout = 'fixed';
      cols.forEach(function(col,i){col.style.width = widths[i] + 'px';});
      handles.forEach(function(handle,i){handle.setAttribute('aria-valuenow',String(Math.round(widths[i])));});
    }
    var handles = [], gesture = null, alive = true;
    controllers.push(function(){return !!gesture;});
    function flush(){if(!retiring && host._panelColumnsPending){var pending=host._panelColumnsPending;host._panelColumnsPending=null;pending();}}
    function listen(el,type,fn) { el.addEventListener(type,fn); cleanups.push(function(){el.removeEventListener(type,fn);}); }
    function cancel() {
      if (!gesture) return;
      var old = gesture; gesture = null; widths = old.before; paint();
      if (old.handle.hasPointerCapture && old.handle.hasPointerCapture(old.pointer)) old.handle.releasePointerCapture(old.pointer);
      flush();
    }
    function begin(handle,i) {
      cancel();
      var request = {commit:null, cancelled:false};
      host.dispatchEvent(new CustomEvent('panel-column-resize-start',{bubbles:true,detail:request}));
      if (request.cancelled || !alive || !handle.isConnected) return null;
      return {handle:handle,index:i,before:widths.slice(),commit:request.commit};
    }
    function finish() {
      if (!gesture) return;
      var g = gesture, after = widths.slice(); gesture = null;
      if (g.handle.hasPointerCapture && g.handle.hasPointerCapture(g.pointer)) g.handle.releasePointerCapture(g.pointer);
      if (after.every(function(w,i){return w===g.before[i];})) {flush();return;}
      var values = Object.create(null);
      columns.forEach(function(col,i){if(after[i]!==g.before[i])values[panelColumnKey(definition.key,col.key)] = after[i];});
      if (g.commit) { if (!g.commit(values)) { widths=g.before;paint(); } }
      else columns.forEach(function(col,i){if(after[i]!==g.before[i])remember(panelColumnKey(definition.key,col.key),after[i]);});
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
    paint();
    if (focusKey) handles.some(function(handle){if(handle.getAttribute('data-column-key')!==focusKey)return false;handle.focus({preventScroll:true});return true;});
    listen(doc.defaultView,'blur',cancel);
    cleanups.push(function(){alive=false;cancel();});
  });
  host._panelColumnsBusy = function(){return controllers.some(function(busy){return busy();});};
  host._panelColumnsCleanup = function(){retiring=true;host._panelColumnsPending=null;host._panelColumnsBusy=null;host._panelColumnsCleanup=null;cleanups.reverse().forEach(function(fn){fn();});};
}
