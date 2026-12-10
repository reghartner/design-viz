/* Pure authored steps, paths, communications and panel patches. Source step
   indices and path occurrences remain distinct from filtered viewer stops. */

function planDeleteStep(text, raw, sectionIdx, stepIdx){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (!Array.isArray(got.d.steps) || !got.d.steps[stepIdx])
    return {error: 'step not found — reselect and try again'};
  var id=got.d.steps[stepIdx].id;
  if((got.d.layouts || []).some(function(v){return Array.isArray(v.steps) && v.steps.length===1 && v.steps[0]===id;}))return {error:'This is the only selected step in a view. Choose another step in that view first.'};
  if (got.d.paths){
    if (got.d.paths.some(function(p){return p.steps.length === 1 && p.steps[0] === id;}))
      return {error:'This is the only step in a path. Remove that path or add another step first.'};
  }
  var orphans=[];
  var plan=builderRewrite(text, raw, got.path, function(d){
    d.steps.splice(stepIdx,1);
    (d.paths || []).forEach(function(p){p.steps=p.steps.filter(function(ref){return ref!==id;});});
    (d.layouts || []).forEach(function(v){if(Array.isArray(v.steps))v.steps=v.steps.filter(function(ref){return ref!==id;});});
    // #1290: a trace parent step that names the deleted step is removed in the same edit,
    // so the board stays valid and one Undo brings both back.
    if(id)(d.steps || []).forEach(function(st){
      if(!st || typeof st!=='object')return;
      var hit=false;
      [].concat(st.traceMatch || []).forEach(function(m){if(m && typeof m==='object' && m.parentStepId===id){delete m.parentStepId;hit=true;}});
      if(st.traceScope && typeof st.traceScope==='object' && st.traceScope.parentStepId===id){delete st.traceScope.parentStepId;hit=true;}
      if(hit)orphans.push(st.id || st.text || 'untitled');
    });
  });
  if(!plan.error && orphans.length)plan.message='Step deleted. '+(orphans.length===1?'Step “'+orphans[0]+'” used it as its trace parent step; that parent is removed.':'Steps '+orphans.map(function(n){return '“'+n+'”';}).join(', ')+' used it as their trace parent step; those parents are removed.');
  return builderDetailCascade(plan,sectionIdx,function(detail,owner,target){
    if(target===sectionIdx && detail.step===id)delete detail.step;
    if(detail.stepMap){
      Object.keys(detail.stepMap).forEach(function(parentId){
        if(owner===sectionIdx && parentId===id || target===sectionIdx && detail.stepMap[parentId] && detail.stepMap[parentId].step===id)
          delete detail.stepMap[parentId];
      });
      if(!Object.keys(detail.stepMap).length)delete detail.stepMap;
    }
  });
}

function planRenameStep(text,raw,sectionIdx,stepIdx,newId){
  var got=builderDiagram(text,raw,sectionIdx);
  if(got.error)return got;
  var step=got.d.steps && got.d.steps[stepIdx],oldId=step && step.id;
  if(!step)return {error:'step not found — reselect and try again'};
  if(typeof newId!=='string' || !/^[a-zA-Z][\w.-]*$/.test(newId))return {error:'Step IDs start with a letter and use letters, digits, _, . or -.'};
  if((got.d.steps || []).some(function(st,i){return i!==stepIdx && st.id===newId;}))return {error:'That step ID is already in use.'};
  var plan=builderRewrite(text,raw,got.path,function(d){
    d.steps[stepIdx].id=newId;
    if(!oldId)return;
    (d.paths || []).forEach(function(path){path.steps=path.steps.map(function(id){return id===oldId?newId:id;});});
    (d.layouts || []).forEach(function(view){if(view.steps)view.steps=view.steps.map(function(id){return id===oldId?newId:id;});});
    // #1290: trace match and trace scope parents that name the step follow it.
    (d.steps || []).forEach(function(st){
      if(!st || typeof st!=='object')return;
      [].concat(st.traceMatch || []).forEach(function(m){if(m && typeof m==='object' && m.parentStepId===oldId)m.parentStepId=newId;});
      if(st.traceScope && typeof st.traceScope==='object' && st.traceScope.parentStepId===oldId)st.traceScope.parentStepId=newId;
    });
  });
  if(!oldId)return plan;
  return builderDetailCascade(plan,sectionIdx,function(detail,owner,target){
    if(target===sectionIdx && detail.step===oldId)detail.step=newId;
    if(!detail.stepMap)return;
    if(owner===sectionIdx && Object.prototype.hasOwnProperty.call(detail.stepMap,oldId)){
      var mappings=Object.create(null);
      Object.keys(detail.stepMap).forEach(function(id){mappings[id===oldId?newId:id]=detail.stepMap[id];});
      detail.stepMap=mappings;
    }
    if(target===sectionIdx)Object.keys(detail.stepMap).forEach(function(id){
      if(detail.stepMap[id] && detail.stepMap[id].step===oldId)detail.stepMap[id].step=newId;
    });
  });
}

/* ---------------- insert planners ----------------
   Each takes the CURRENT editor text plus its parsed form and returns
   {text, start, end, ...} on success or {error} with a plain sentence. */

function planAddStep(text, raw, sectionIdx, pathId){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (got.d.paths) return planPathStepEdit(text,raw,sectionIdx,pathId,-1,'add');
  var edges = Array.isArray(got.d.edges) ? got.d.edges : [];
  /* prefer an edge no step uses as its FIRST hop, so the new placeholder
     step shows a fresh hop (shared first hops are fine: their coins sit side
     by side along the edge) */
  var used = {};
  (got.d.steps || []).forEach(function(st){
    var k = st && (st.edge || (Array.isArray(st.edges) && st.edges[0]));
    if (typeof k === 'string') used[k] = true;
  });
  var pick = null;
  for (var i = 0; i < edges.length; i++){
    var e = edges[i] || {};
    var k = builderEdgeKey(e);
    if (!used[k]){ pick = k; break; }
  }
  if (!pick && edges.length) pick = builderEdgeKey(edges[0] || {});
  var item = JSON.stringify(Object.assign(pick ? {edge:pick} : {}, {text:'Describe what happens in this step'}));
  var r = jsonInsertListItemOrCreate(text, got.path, 'steps', item);
  if (!r) return {error: 'could not edit steps in the editor text'};
  return {text: r.text, start: r.start, end: r.end, kind: 'step',
          index: (got.d.steps || []).length};
}
function builderViewStepsError(d){
  var pathIds=diagramPathList(d).map(function(path){return path.id;});
  var view=(d.layouts || []).find(function(v){return (Array.isArray(v.paths) && v.paths.some(function(id){return pathIds.indexOf(id)<0;})) || (Array.isArray(v.steps) && !sectionViewStepsReachable(d,v.steps,v.paths));});
  if(!view)return null;
  return Array.isArray(view.paths)
    ?{error:'Choose another path or step in view "'+view.name+'" before removing its last reachable path or step.'}
    :{error:'Choose another step in view "'+view.name+'" before removing its last reachable step or path.'};
}
/* Finalize a cloned diagram edit once. The mutator returns its existing error
   shape and writes explicit selection metadata: index is a raw registry slot,
   pathId is a route identity, and optional position is a route occurrence.
   These are never indices in a filtered viewer. Failure publishes no text. */
function builderNarrativeResult(text, raw, path, mutate){
  var result = {}, plan = builderRewrite(text, raw, path, function(d){
    var error = mutate(d, result);
    if (error) return error;
    var errors = []; validatePaths(d, 'diagram', errors);
    if (errors.length) return {error:errors.join('\n')};
    return builderViewStepsError(d);
  });
  if (plan.error) return plan;
  Object.assign(plan, {kind:'step'}, result);
  var range = jsonLocate(plan.text, path.concat(['steps', result.index]));
  if (range){ plan.start = range.start; plan.end = range.end; }
  return plan;
}
function planMoveStep(text, raw, sectionIdx, stepIdx, delta, pathId){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (got.d.paths) return planPathStepEdit(text,raw,sectionIdx,pathId,stepIdx,delta < 0 ? 'earlier' : 'later');
  var steps = got.d.steps;
  var to = stepIdx + delta;
  if (!Array.isArray(steps) || !steps[stepIdx]) return {error: 'step not found'};
  if (to < 0 || to >= steps.length) return {error: 'already at that end'};
  var r = builderRewrite(text, raw, got.path.concat(['steps']), function(copy){
    var item = copy.splice(stepIdx, 1)[0];
    copy.splice(to, 0, item);
  });
  if (r.error) return r;
  r.index = to;
  return r;
}

/* Reorder whole paths without touching their step references or registry.
   The destination is expressed relative to another authored path so a
   filtered View can move its visible chips while hidden paths stay intact. */
function planReorderPath(text,raw,sectionIdx,pathId,targetId,placement){
  var got=builderDiagram(text,raw,sectionIdx);
  if(got.error)return got;
  var paths=got.d && got.d.paths;
  if(!Array.isArray(paths) || paths.length<2)return {noop:true};
  if(placement!=='before' && placement!=='after')return {error:'Choose where to move the path.'};
  var from=paths.findIndex(function(path){return path && path.id===pathId;});
  var target=paths.findIndex(function(path){return path && path.id===targetId;});
  if(from<0)return {error:'Path no longer exists. Render, then try again.'};
  if(target<0)return {error:'Destination path no longer exists. Render, then try again.'};
  if(from===target)return {noop:true};
  var order=paths.slice(),item=order.splice(from,1)[0];
  target=order.findIndex(function(path){return path && path.id===targetId;});
  var to=target+(placement==='after'?1:0);
  order.splice(to,0,item);
  if(order.every(function(path,index){return path===paths[index];}))return {noop:true};
  var plan=builderRewrite(text,raw,got.path.concat(['paths']),function(copy){
    var source=copy.findIndex(function(path){return path && path.id===pathId;});
    var moved=copy.splice(source,1)[0];
    var anchor=copy.findIndex(function(path){return path && path.id===targetId;});
    copy.splice(anchor+(placement==='after'?1:0),0,moved);
  });
  if(plan.error)return plan;
  plan.kind='path';plan.pathId=pathId;plan.index=to;
  var range=jsonLocate(plan.text,got.path.concat(['paths',to]));
  if(range){plan.start=range.start;plan.end=range.end;}
  return plan;
}

function planDuplicateStep(text, raw, sectionIdx, stepIdx, pathId){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (got.d.paths) return planPathStepEdit(text,raw,sectionIdx,pathId,stepIdx,'duplicate');
  var steps = got.d.steps;
  if (!Number.isInteger(stepIdx) || !Array.isArray(steps) || !steps[stepIdx]) return {error:'step not found'};
  var clone = builderClone(steps[stepIdx]);
  delete clone.coinOffsets; /* a copy placed on its original's circle would hide it */
  if (typeof clone.id === 'string' && clone.id){
    var taken = Object.create(null);
    steps.forEach(function(step){ if (step && typeof step.id === 'string') taken[step.id] = true; });
    clone.id = builderUniqueKey(taken, clone.id + '-copy');
  }
  var r = jsonInsertArrayItemAfter(text, got.path.concat(['steps']), stepIdx, JSON.stringify(clone, null, 2));
  if (!r) return {error:'could not edit steps in the editor text'};
  return {text:r.text, start:r.start, end:r.end, kind:'step', index:stepIdx + 1};
}

/* Path edits change references; shared step bodies remain in one registry. */
function planPathStepEdit(text,raw,section,pathId,index,action,metadata){
  var got = builderDiagram(text,raw,section);
  if (got.error) return got;
  var resultIndex=index, resultPath=pathId;
  var plan=builderNarrativeResult(text,raw,got.path,function(d,result){
    var steps=d.steps || [], taken=Object.create(null);
    steps.forEach(function(s){if(s && s.id) taken[s.id]=true;});
    function newId(stem){var id=builderUniqueKey(taken,stem);taken[id]=true;return id;}
    if (!d.paths){
      if (action !== 'fork') return {error:'No alternate paths yet.'};
      if (!steps.length || !steps[index]) return {error:'Select a step to branch from first.'};
      steps.forEach(function(s){if(!s.id) s.id=newId('step-');});
      d.paths=[{id:'happy',label:'Happy path',color:'#38bdf8',steps:steps.map(function(s){return s.id;})}];
    }
    var p=d.paths.find(function(p){return p.id === pathId;}) || (!pathId ? d.paths[0] : null);
    if(!p) return {error:'Path no longer exists. Select it again.'};
    var at=steps[index] ? p.steps.indexOf(steps[index].id) : -1;
    if (['fork','duplicate','earlier','later'].indexOf(action)>=0 && at<0) return {error:'Select a step in this path first.'};
    resultPath=p.id;
    if(action === 'fork'){
      var pathIds=Object.create(null);d.paths.forEach(function(p){pathIds[p.id]=true;});
      var id=builderUniqueKey(pathIds,'alternate-');
      var step={id:newId('outcome-'),text:'Describe what happens on this alternate path',nodes:Object.keys(d.nodes || {}).slice(0,1)};
      resultIndex=steps.length;steps.push(step);resultPath=id;
      d.paths.push({id:id,label:d.paths.length===1?'Dropped signal':'Alternate path '+d.paths.length,
        color:['#fb923c','#c084fc','#f472b6','#4ade80'][(d.paths.length-1)%4],steps:p.steps.slice(0,at+1).concat(step.id)});
    } else if(action === 'add' || action === 'duplicate'){
      var step=action==='duplicate'?builderClone(steps[index]):{text:'Describe what happens in this step',nodes:Object.keys(d.nodes || {}).slice(0,1)};
      delete step.coinOffsets;
      step.id=newId(action==='duplicate'?step.id+'-copy':'step-');resultIndex=steps.length;steps.push(step);
      p.steps.splice(action==='duplicate'?at+1:p.steps.length,0,step.id);
    } else if(action === 'earlier' || action === 'later'){
      var to=at+(action==='earlier'?-1:1);
      if(to<0 || to>=p.steps.length) return {error:'Already at that end of this path.'};
      p.steps.splice(to,0,p.steps.splice(at,1)[0]);
    } else if(action === 'metadata'){
      if(!metadata || typeof metadata.label!=='string' || !metadata.label.trim() || !isHex(metadata.color))
        return {error:'Give the path a label and a hex color.'};
      p.label=metadata.label.trim();p.color=metadata.color;
      if(Object.prototype.hasOwnProperty.call(metadata,'basedOn')){
        if(metadata.basedOn==='')delete p.basedOn;
        else p.basedOn=metadata.basedOn;
      }
      if(at<0) resultIndex=steps.findIndex(function(s){return s.id===p.steps[0];});
    } else if(action === 'remove'){
      if(d.paths.length<2 || d.paths[0]===p) return {error:'Keep the primary path; remove an alternate instead.'};
      d.paths=d.paths.filter(function(other){return other!==p;});resultPath=d.paths[0].id;
      resultIndex=steps.findIndex(function(s){return s.id===d.paths[0].steps[0];});
    } else return {error:'Unknown path edit.'};
    result.index=resultIndex;result.pathId=resultPath;
  });
  if(action!=='remove')return plan;
  return builderDetailCascade(plan,section,function(detail,owner,target){
    if(target!==section)return;
    if(detail.path===pathId){delete detail.path;delete detail.step;}
    if(detail.stepMap){
      Object.keys(detail.stepMap).forEach(function(id){if(detail.stepMap[id] && detail.stepMap[id].path===pathId)delete detail.stepMap[id];});
      if(!Object.keys(detail.stepMap).length)delete detail.stepMap;
    }
  });
}

/* ---------------- step contract editing ----------------
   A step's membership: hops (edge / edges), lit nodes (nodes), and
   panel patches (panels). Toggles normalize the hop shape: zero hops
   removes the key (edgeless steps are legal), one hop stores
   edge: "a->b", two or more store edges: [...]. */

function builderStepHops(st){
  /* tolerate the malformed both-keys shape: merge edge and edges so a
     later toggle's rebuild cannot silently drop listed hops */
  if (!st) return [];
  var out = [];
  if (typeof st.edge === 'string') out.push(st.edge);
  if (Array.isArray(st.edges)) st.edges.forEach(function(k){
    if (typeof k === 'string' && out.indexOf(k) < 0) out.push(k);
  });
  Object.keys(stepFailures(st)).forEach(function(key){if (out.indexOf(key) < 0) out.push(key);});
  return out;
}

function builderStepAt(raw, sectionIdx, stepIdx){
  var rec = specSectionPaths(raw)[sectionIdx];
  if (!rec) return null;
  var d = specValueAt(raw, rec.diagram);
  if (!d || !Array.isArray(d.steps) || !d.steps[stepIdx]) return null;
  return {rec: rec, d: d, st: d.steps[stepIdx],
          path: rec.diagram.concat(['steps', stepIdx])};
}

/* #1103: removing a hop or node drops every key the step no longer lights from
   its ticketFilter; an emptied filter is dropped, so the step shows every ticket.
   `raw` is the resolved spec the Workbench passes, so imported carriers and a lit
   node's same-page drill-down count, as in the shared lit set. */
function builderPruneStepTicketFilter(raw, d, st){
  if (!Array.isArray(st.ticketFilter)) return;
  var lit = trackingStepLitTickets(d, st, normalize(raw)), kept = st.ticketFilter.filter(function(key){ return lit.indexOf(key) >= 0; });
  if (kept.length) st.ticketFilter = kept; else delete st.ticketFilter;
}

function planStepToggleHop(text, raw, sectionIdx, stepIdx, key){
  var got = builderStepAt(raw, sectionIdx, stepIdx);
  if (!got) return {error: 'step not found — reselect and try again'};
  var hops = builderStepHops(got.st);
  var has = hops.indexOf(key) >= 0;
  if (!has){
    var known = (got.d.edges || []).some(function(e){ return e && builderEdgeKey(e) === key; });
    if (!known) return {error: 'no edge "' + key + '" in this diagram'};
  }
  var next = has ? hops.filter(function(k){ return k !== key; }) : hops.concat([key]);
  var r = builderRewrite(text, raw, got.path, function(st){
    var failures = stepFailures(st);
    if (has) delete failures[key];
    if(has && st.contracts){delete st.contracts[key];if(!Object.keys(st.contracts).length)delete st.contracts;}
    if(has && st.coinOffsets && typeof st.coinOffsets==='object'){delete st.coinOffsets[key];if(!Object.keys(st.coinOffsets).length)delete st.coinOffsets;}
    if(has && st.edgeLabels && typeof st.edgeLabels==='object'){delete st.edgeLabels[key];if(!Object.keys(st.edgeLabels).length)delete st.edgeLabels;}
    if (has && Array.isArray(st.packets)) st.packets = st.packets.filter(function(pk){return pk.edge !== key;});
    var delivered = next.filter(function(k){return !Object.prototype.hasOwnProperty.call(failures,k);});
    delete st.edge; delete st.edges;
    if (delivered.length === 1) st.edge = delivered[0];
    else if (delivered.length > 1) st.edges = delivered;
    if (Object.keys(failures).length) st.failures = failures; else delete st.failures;
    if (has) builderPruneStepTicketFilter(raw, got.d, st);
  });
  if (r.error) return r;
  r.added = !has;
  return r;
}

/* Place this step's coin on edge `key` at offset {dx, dy} from the edge
   midpoint (rounded), or with offset null return it to its automatic slot.
   A null key with a null offset resets every coin of the step. The step is
   always consumer-authored, so imported edges need no provider edit. */
function planStepCoinOffset(text,raw,sectionIdx,stepIdx,key,offset){
  var got = builderStepAt(raw,sectionIdx,stepIdx);
  if (!got) return {error:'step not found — reselect and try again'};
  var cur = got.st.coinOffsets, map = Object.create(null);
  if (cur != null && (typeof cur !== 'object' || Array.isArray(cur))) return {error:'Fix this step\'s coinOffsets to be an object before placing its circle.'};
  Object.keys(cur || {}).forEach(function(k){ map[k] = cur[k]; });
  if (offset){
    if (typeof key !== 'string' || builderStepHops(got.st).indexOf(key) < 0) return {error:'This circle no longer belongs to that step. Render, then try again.'};
    var dx = Math.round(offset.dx), dy = Math.round(offset.dy);
    if (!isFinite(dx) || !isFinite(dy)) return {error:'Circle offsets must be finite numbers.'};
    map[key] = {dx:dx, dy:dy};
  } else if (key == null){
    if (!Object.keys(map).length) return {error:'This step\'s circle is already in its automatic position.'};
    map = Object.create(null);
  } else {
    if (!Object.prototype.hasOwnProperty.call(map,key)) return {error:'This circle is already in its automatic position.'};
    delete map[key];
  }
  return planSetField(text,raw,got.path,'coinOffsets',Object.keys(map).length ? JSON.stringify(map) : null);
}

/* #1519: this step's own name for connection `key`, which it must light (a hop or a failure).
   A blank or null name removes the key, and the field once it is empty. The step is always
   consumer-authored, so an imported connection needs no provider edit. */
function planStepEdgeLabel(text,raw,sectionIdx,stepIdx,key,name){
  var got = builderStepAt(raw,sectionIdx,stepIdx);
  if (!got) return {error:'Select a step first.'};
  if (typeof key !== 'string' || builderStepHops(got.st).indexOf(key) < 0) return {error:'This step does not light that connection. Select the step again.'};
  var cur = got.st.edgeLabels, map = Object.create(null);
  if (cur != null && (typeof cur !== 'object' || Array.isArray(cur))) return {error:'Fix this step\'s edgeLabels to be an object before naming a connection.'};
  Object.keys(cur || {}).forEach(function(k){ map[k] = cur[k]; });
  var value = typeof name === 'string' ? name.trim() : '';
  if (value) map[key] = value; else delete map[key];
  return planSetField(text,raw,got.path,'edgeLabels',Object.keys(map).length ? JSON.stringify(map) : null);
}

function planStepCommunication(text,raw,sectionIdx,stepIdx,key,outcome){
  var got = builderStepAt(raw,sectionIdx,stepIdx);
  if (!got) return {error:'Select a step first.'};
  if (['delivered','dropped','blocked'].indexOf(outcome) < 0) return {error:'Choose delivered, dropped or blocked.'};
  if (!(got.d.edges || []).some(function(e){return e && builderEdgeKey(e) === key;})) return {error:'Choose an existing edge.'};
  return builderRewrite(text,raw,got.path,function(st){
    var failures = stepFailures(st), delivered = builderStepHops(st).filter(function(k){
      return k !== key && !Object.prototype.hasOwnProperty.call(failures,k);
    });
    if (outcome === 'delivered'){ delete failures[key]; delivered.push(key); }
    else failures[key] = outcome;
    delete st.edge; delete st.edges;
    if (delivered.length === 1) st.edge = delivered[0]; else if (delivered.length > 1) st.edges = delivered;
    if (Object.keys(failures).length) st.failures = failures; else delete st.failures;
  });
}

var STEP_TONE_TOKENS = ['alert', 'warn', 'ok', 'dim', 'base'];
function planStepTone(text, raw, sectionIdx, stepIdx, nodeId, tokenOrNull){
  var got = builderStepAt(raw, sectionIdx, stepIdx);
  if (!got) return {error: 'step not found — reselect and try again'};
  if (!(got.d.nodes && Object.prototype.hasOwnProperty.call(got.d.nodes, nodeId)))
    return {error: 'no node "' + nodeId + '" in this diagram'};
  if (tokenOrNull != null && STEP_TONE_TOKENS.indexOf(tokenOrNull) < 0)
    return {error: 'tone must be one of ' + STEP_TONE_TOKENS.join(', ')};
  return builderRewrite(text, raw, got.path, function(st){
    var tone = Object.create(null);
    /* tolerant read (not stepTonePatch: that helper lives in the validator
       bundle, and this file is unit-tested standalone) */
    var cur = (st.tone && typeof st.tone === 'object' && !Array.isArray(st.tone)) ? st.tone : {};
    Object.keys(cur).forEach(function(k){ tone[k] = cur[k]; });
    if (tokenOrNull == null) delete tone[nodeId];
    else tone[nodeId] = tokenOrNull;
    /* keep the null-prototype object: assigning "__proto__" into a plain
       {} would hit the inherited setter and silently drop the entry.
       JSON.stringify serializes own properties of a null-proto object. */
    if (Object.keys(tone).length) st.tone = tone; else delete st.tone;
  });
}

function planStepToggleNode(text, raw, sectionIdx, stepIdx, nodeId){
  var got = builderStepAt(raw, sectionIdx, stepIdx);
  if (!got) return {error: 'step not found — reselect and try again'};
  var list = Array.isArray(got.st.nodes) ? got.st.nodes : [];
  var has = list.indexOf(nodeId) >= 0;
  if (!has && !(got.d.nodes && Object.prototype.hasOwnProperty.call(got.d.nodes, nodeId)))
    return {error: 'no node "' + nodeId + '" in this diagram'};
  var r = builderRewrite(text, raw, got.path, function(st){
    var next = (Array.isArray(st.nodes) ? st.nodes : []).filter(function(n){ return n !== nodeId; });
    if (!has) next.push(nodeId);
    if (next.length) st.nodes = next; else delete st.nodes;
    if (has) builderPruneStepTicketFilter(raw, got.d, st);
  });
  if (r.error) return r;
  r.added = !has;
  return r;
}

function planStepTogglePanel(text, raw, sectionIdx, stepIdx, panelId){
  var got = builderStepAt(raw, sectionIdx, stepIdx);
  if (!got) return {error: 'step not found — reselect and try again'};
  var has = !!(got.st.panels && Object.prototype.hasOwnProperty.call(got.st.panels, panelId));
  if (!has && !(got.d.panels || []).some(function(p){ return p && p.id === panelId; }))
    return {error: 'no panel "' + panelId + '" in this diagram'};
  var r = builderRewrite(text, raw, got.path, function(st){
    if (has){
      delete st.panels[panelId];
      if (!Object.keys(st.panels).length) delete st.panels;
    } else {
      if (!st.panels) st.panels = {};
      st.panels[panelId] = {};
    }
  });
  if (r.error) return r;
  r.added = !has;
  return r;
}

function planStepSetPanelPatch(text, raw, sectionIdx, stepIdx, panelId, patchText){
  /* replace one panel patch with operator-supplied JSON (an object) */
  var got = builderStepAt(raw, sectionIdx, stepIdx);
  if (!got) return {error: 'step not found — reselect and try again'};
  var patch;
  try { patch = JSON.parse(patchText); }
  catch (ex){ return {error: 'the patch is not valid JSON (' + ex.message + ')'}; }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch))
    return {error: 'a panel patch is a JSON object'};
  if (!(got.st.panels && Object.prototype.hasOwnProperty.call(got.st.panels, panelId)))
    return {error: 'panel "' + panelId + '" is not in this step'};
  return builderRewrite(text, raw, got.path.concat(['panels', panelId]), function(copy, _unused){
    /* builderRewrite mutates a copy in place; replace all fields */
    Object.keys(copy).forEach(function(k){ delete copy[k]; });
    Object.keys(patch).forEach(function(k){ copy[k] = patch[k]; });
  });
}

/* #1238 step trace match form. A step's traceMatch is one selector object or,
   with alternatives, an array of them (docs/provider-traces.md). The form
   edits TRACE_MATCH_FORM_KEYS; every other key of an alternative (limits,
   parentStepId, optional, role, panelId) is its Advanced JSON and survives
   form edits unchanged. traceMatchFormEdit returns {value} (null removes the
   field), {noop:true} or {error}; planStepTraceMatch turns one edit into one
   source change, so every edit is one Undo step. */
var TRACE_MATCH_FORM_KEYS=['serviceName','operation','nodeId','namespace','attributes','occurrence','repeat'];
function traceMatchFormObject(v){return !!v && typeof v==='object' && !Array.isArray(v);}
/* The alternatives as the form shows them, [] without a traceMatch, or null
   when the value is not selector objects with scalar attributes (the form
   then falls back to raw JSON). */
function traceMatchFormAlternatives(value){
  if(value==null)return [];
  var list=Array.isArray(value)?value:[value];
  var ok=list.every(function(m){
    if(!traceMatchFormObject(m))return false;
    if(m.attributes===undefined)return true;
    return traceMatchFormObject(m.attributes) && Object.keys(m.attributes).every(function(k){return !traceAttributeProblem(m.attributes[k]);});
  });
  return ok?list:null;
}
function traceMatchFormAdvanced(m){
  var out={};Object.keys(m || {}).forEach(function(k){if(TRACE_MATCH_FORM_KEYS.indexOf(k)<0)out[k]=m[k];});return out;
}
/* #1413: the forms' attribute kinds: a value type (exact) or an operator. */
var TRACE_ATTRIBUTE_KINDS=[['string','Text'],['number','Number'],['boolean','True/false'],['startsWith','Starts with'],['endsWith','Ends with'],['contains','Contains'],['in','Is one of']];
function traceAttributeKind(v){return traceAttributeOperator(v) || typeof v;}
// The text a form shows for a value: the operand of an operator, a list as "a, b".
function traceAttributeText(v){
  var op=traceAttributeOperator(v);if(!op)return String(v);
  return op==='in'?(Array.isArray(v.in)?v.in.join(', '):''):String(v[op]);
}
// One-line reading of an attribute for summaries: "k=v", "k starts with v", "k is one of a, b".
function traceAttributeLabel(k,v){var op=traceAttributeOperator(v);return op?k+' '+{startsWith:'starts with',endsWith:'ends with',contains:'contains',in:'is one of'}[op]+' '+traceAttributeText(v):k+'='+String(v);}
function traceMatchAttributeValue(text,type,name){
  if(TRACE_ATTRIBUTE_OPERATORS.indexOf(type)>=0){
    var raw=String(text==null?'':text).trim();
    if(type==='in'){
      var list=raw.split(',').map(function(x){return x.trim();}).filter(Boolean);
      return list.length?{value:{in:list}}:{error:'Attribute '+name+': enter one or more values separated by commas.'};
    }
    if(!raw)return {error:'Attribute '+name+': enter the text to compare; an empty one would match every span.'};
    var out={};out[type]=raw;return {value:out};
  }
  if(type==='number'){
    var n=typeof text==='string' && text.trim()?Number(text.trim()):NaN;
    return Number.isFinite(n)?{value:n}:{error:'Attribute '+name+': enter a number.'};
  }
  if(type==='boolean'){
    var t=String(text).trim();
    return t==='true' || t==='false'?{value:t==='true'}:{error:'Attribute '+name+': enter true or false.'};
  }
  return {value:String(text==null?'':text)};
}
function traceMatchFormEdit(value,edit){
  var list=traceMatchFormAlternatives(value);
  if(!list)return {error:'This trace match is not a selector object or a list of them. Fix it in the JSON box.'};
  var many=Array.isArray(value) && value.length>0,next=builderClone(list),op=edit && edit.op;
  function done(){
    var out=many?next:next[0];
    if(!many && traceMatchFormObject(out) && !Object.keys(out).length)out=null;
    return JSON.stringify(out===undefined?null:out)===JSON.stringify(value===undefined?null:value)?{noop:true}:{value:out===undefined?null:out};
  }
  if(op==='clear')return value==null?{noop:true}:{value:null};
  if(op==='create'){
    if(list.length)return {error:'This step already has a trace match. Reselect the step.'};
    var service=typeof edit.serviceName==='string'?edit.serviceName.trim():'',operation=typeof edit.operation==='string'?edit.operation.trim():'';
    if(!service || !operation)return {error:'Enter both the service name and the operation of the span this step stands for.'};
    return {value:{serviceName:service,operation:operation}};
  }
  if(op==='add-alternative'){
    if(!list.length)return {error:'Set a service name and operation first; an alternative starts as a copy of the last one.'};
    next.push(builderClone(list[list.length-1]));many=true;return done();
  }
  var i=edit && typeof edit.alternative==='number'?edit.alternative:0;
  if(i<0 || i>=next.length || Math.floor(i)!==i)return {error:'That alternative no longer exists. Reselect the step.'};
  var m=next[i];
  if(op==='remove-alternative'){
    if(next.length<=1)return {value:null};
    next.splice(i,1);
    if(next.length===1){many=false;}
    return done();
  }
  if(op==='set'){
    var field=edit.field,v=edit.value;
    if(['serviceName','operation','nodeId','namespace'].indexOf(field)>=0){
      if(v!=null && typeof v!=='string')return {error:field+' is text.'};
      v=v==null?'':v.trim();
      if(!v && (field==='serviceName' || field==='operation'))return {error:'A trace match needs a service name and an operation. To delete it, use '+(next.length>1?'Remove alternative':'Remove trace match')+'.'};
      if(v)m[field]=v;else delete m[field];
      return done();
    }
    if(field==='occurrence'){
      var text=v==null?'':String(v).trim();
      if(!text){delete m.occurrence;return done();}
      var n=Number(text);
      if(!Number.isInteger(n) || n<1)return {error:'Occurrence is a whole number from 1: the Nth serial call of this service and operation.'};
      if(m.repeat!=null)return {error:'Turn off Retry attempts first: occurrence and retry attempts cannot be combined.'};
      m.occurrence=n;return done();
    }
    if(field==='repeat'){
      if(v){if(m.occurrence!=null)return {error:'Clear Occurrence first: occurrence and retry attempts cannot be combined.'};m.repeat='attempts';}
      else delete m.repeat;
      return done();
    }
    return {error:'Unknown trace match field '+field+'.'};
  }
  if(op==='attribute'){
    var attrs=traceMatchFormObject(m.attributes)?m.attributes:{},key=edit.key==null?null:String(edit.key),name=edit.name==null?'':String(edit.name).trim();
    if(key!=null && !Object.prototype.hasOwnProperty.call(attrs,key))return {error:'Attribute '+key+' is no longer on this alternative. Reselect the step.'};
    if(!name){
      if(key==null)return {error:'Enter an attribute name, such as deployment.environment.name.'};
      delete attrs[key];
    } else {
      if(name!==key && Object.prototype.hasOwnProperty.call(attrs,name))return {error:'Attribute '+name+' is already on this alternative.'};
      var type=edit.type || (key!=null?traceAttributeKind(attrs[key]):'string');
      if(!TRACE_ATTRIBUTE_KINDS.some(function(k){return k[0]===type;}))return {error:'Attribute kinds are text, number, true/false, starts with, ends with, contains or is one of.'};
      var parsed=traceMatchAttributeValue(edit.value!==undefined?edit.value:key!=null?traceAttributeText(attrs[key]):'',type,name);
      if(parsed.error)return parsed;
      var out={};
      if(key==null){Object.keys(attrs).forEach(function(k){out[k]=attrs[k];});out[name]=parsed.value;}
      else Object.keys(attrs).forEach(function(k){if(k===key)out[name]=parsed.value;else out[k]=attrs[k];});
      attrs=out;
    }
    if(Object.keys(attrs).length)m.attributes=attrs;else delete m.attributes;
    return done();
  }
  if(op==='advanced'){
    var extra=edit.value==null?{}:edit.value;
    if(!traceMatchFormObject(extra))return {error:'Advanced JSON is an object, such as {"maxDurationMs": 500}.'};
    var inForm=Object.keys(extra).filter(function(k){return TRACE_MATCH_FORM_KEYS.indexOf(k)>=0;});
    if(inForm.length)return {error:'Edit '+inForm.join(', ')+' in the form fields, not in Advanced JSON.'};
    var rebuilt={};
    // Every key that stays keeps its place; new advanced keys follow in the order given.
    Object.keys(m).forEach(function(k){
      if(TRACE_MATCH_FORM_KEYS.indexOf(k)>=0)rebuilt[k]=m[k];
      else if(Object.prototype.hasOwnProperty.call(extra,k))rebuilt[k]=extra[k];
    });
    Object.keys(extra).forEach(function(k){if(!Object.prototype.hasOwnProperty.call(rebuilt,k))rebuilt[k]=extra[k];});
    next[i]=rebuilt;return done();
  }
  return {error:'Unknown trace match edit.'};
}
/* #1290 PR 7: a step's traceScope, edited from the step form. Each edit is one source change.
   Ops: create (also removes a trace match), remove, root {serviceName, operation}, parent {value},
   attribute {key, attrName, value, type}, skip {carrier, entry, counts}, optional {value},
   number {field: maxDurationMs | maxQueueDepth, value}. opts.allowed lists the attribute names
   the board can match (FlowCanon.traceAttributeNames of the resolved page). */
function traceScopeObject(v){return !!v && typeof v==='object' && !Array.isArray(v);}
function traceScopeLoops(steps,stepId,parentId){
  // Would stepId → parentId close a loop through traceMatch or traceScope parents?
  var parents=function(id){
    var st=steps.find(function(x){return x && x.id===id;});if(!st)return [];
    if(id===stepId)return [parentId];
    return [].concat(st.traceMatch || []).map(function(m){return m && m.parentStepId;}).concat(traceScopeObject(st.traceScope) && st.traceScope.parentStepId?[st.traceScope.parentStepId]:[]).filter(Boolean);
  };
  var seen={},queue=[parentId];
  while(queue.length){var id=queue.shift();if(id===stepId)return true;if(seen[id])continue;seen[id]=true;queue=queue.concat(parents(id));}
  return false;
}
function traceScopeCarriers(d,st){
  var keys=[],failures=st && st.failures && typeof st.failures==='object' && !Array.isArray(st.failures)?st.failures:{};
  if(st && typeof st.edge==='string')keys.push(st.edge);
  if(st && Array.isArray(st.edges))st.edges.forEach(function(k){if(typeof k==='string' && keys.indexOf(k)<0)keys.push(k);});
  var nodes=d && d.nodes && typeof d.nodes==='object'?d.nodes:{},edges=d && Array.isArray(d.edges)?d.edges:[];
  function spansOf(v){var sp=v && v.trace && typeof v.trace==='object' && v.trace.spans && typeof v.trace.spans==='object' && !Array.isArray(v.trace.spans)?v.trace.spans:{};
    return Object.keys(sp).filter(function(k){return sp[k] && typeof sp[k]==='object' && !Array.isArray(sp[k]);}).map(function(k){return {key:k,span:sp[k],role:sp[k].role};});}
  var out=keys.filter(function(k){return failures[k]!=='dropped' && failures[k]!=='blocked';}).map(function(k){
    var e=edges.find(function(x){return x && edgeKey(x)===k;}),from=e && nodes[e.from],to=e && nodes[e.to];
    var title=e?(from && from.title || e.from)+' → '+(to && to.title || e.to)+(edgeHasId(e)?' #'+e.id:''):k;
    return {kind:'edge',id:k,title:title,spans:e?spansOf(e):[]};
  });
  (st && Array.isArray(st.nodes)?st.nodes:[]).forEach(function(n){if(typeof n!=='string')return;var v=nodes[n];out.push({kind:'node',id:n,title:v && v.title || n,spans:v?spansOf(v):[]});});
  // An edge step owns its connection's send spans; a receive span only times the hand-off.
  out.forEach(function(c){c.owned=c.kind==='edge'?c.spans.filter(function(x){return x.role==='send';}):c.spans;c.handoff=c.kind==='edge'?c.spans.filter(function(x){return x.role!=='send';}):[];});
  return out;
  }
function traceScopeSpanText(x){
  var m=x.span,svc=String(m.serviceName || '');
  if(typeof m.operation==='string')return x.key+' · '+svc+' '+m.operation;
  if(typeof m.operationPrefix==='string')return x.key+' · '+svc+' '+m.operationPrefix+'… (prefix)';
  var attrs=m.attributes && typeof m.attributes==='object'?m.attributes:{};
  return x.key+' · '+svc+' where '+Object.keys(attrs).map(function(k){return traceAttributeLabel(k,attrs[k]);}).join(', ');
  }
/* The paths a step is on (every step when the board has no paths), as the core maps them. */
function traceScopeRoutes(d,index){
  var steps=d && Array.isArray(d.steps)?d.steps:[];
  var routes=typeof diagramPathList==='function'?diagramPathList(d).filter(function(r){return r.indices.indexOf(index)>=0;}):[];
  return routes.length?routes:[{label:'',indices:steps.map(function(s,i){return i;})}];
}
/* Where step `index` inherits span x of carrier c ({kind, id}): the path labels, by the core D9
   rule per path (FlowTraceMatch.effectiveSelector over that path's steps; a traceScope inherits
   shared carriers too), less skips by name or role:<role>. An edge step owns only send spans.
   Returns {on:[labels], all:<paths the step is on>}. */
function traceScopeInheritedOn(d,index,c,x){
  var steps=d && Array.isArray(d.steps)?d.steps:[],st=steps[index],none={on:[],all:0};
  if(!st || typeof st!=='object' || st.traceMatch!=null)return none;
  if(c.kind==='edge' && x.role!=='send')return none;
  if(!traceScopeCarriers(d,st).some(function(y){return y.kind===c.kind && y.id===c.id;}))return none;
  var scope=traceScopeObject(st.traceScope)?st.traceScope:null,skip=scope && traceScopeObject(scope.skip)?scope.skip:{},list=Array.isArray(skip[c.id])?skip[c.id]:[];
  if(list.indexOf(x.key)>=0 || list.indexOf('role:'+x.role)>=0)return none;
  var routes=traceScopeRoutes(d,index);
  var on=routes.filter(function(route){
    if(scope)return true;
    var eff=typeof FlowTraceMatch!=='undefined' && FlowTraceMatch.effectiveSelector?FlowTraceMatch.effectiveSelector(d,st,route.indices.map(function(i){return steps[i];}).filter(Boolean)):null;
    return !!(eff && Array.isArray(eff.inherits) && eff.inherits.indexOf(c.id)>=0);
  }).map(function(r){return r.label;});
  return {on:on,all:routes.length};
}
function traceScopeNames(list){return list.length>1?list.slice(0,-1).join(', ')+' and '+list[list.length-1]:list[0] || '';}
function stepTraceScopeTitle(st){return '“'+String(st && st.text || st && st.id || '').replace(/\s+/g,' ').trim()+'”';}
function planStepTraceScope(text,raw,sectionIdx,stepIdx,edit,opts){
  var got=builderStepAt(raw,sectionIdx,stepIdx);
  if(!got)return {error:'Step not found. Reselect it and try again.'};
  var st=got.st,op=edit && edit.op,had=Object.prototype.hasOwnProperty.call(st,'traceScope');
  if(op==='create'){
    if(typeof st.id!=='string' || !st.id.trim())return {error:'A trace scope needs a stable step ID. Enter one in Step ID above, then add the scope.',field:'create'};
    if(had && traceScopeObject(st.traceScope))
      return Object.prototype.hasOwnProperty.call(st,'traceMatch')?planSetField(text,raw,got.path,'traceMatch',null):{noop:true};
    return Object.prototype.hasOwnProperty.call(st,'traceMatch')?planSetFields(text,raw,got.path,[['traceScope','{}'],['traceMatch',null]]):planSetField(text,raw,got.path,'traceScope','{}');
  }
  if(op==='remove')return had?planSetField(text,raw,got.path,'traceScope',null):{noop:true};
  if(!traceScopeObject(st.traceScope))return {error:'Add a trace scope first.'};
  var scope=builderClone(st.traceScope),before=JSON.stringify(scope);
  function trimmed(v){return typeof v==='string'?v.trim():'';}
  if(op==='root'){
    var service=trimmed(edit.serviceName),operation=trimmed(edit.operation);
    if(!service && !operation){if(edit.clear)delete scope.root;else return {error:'A trace root needs a service and an operation. To remove it, use Clear trace root.',field:edit.field || 'serviceName'};}
    else if(!service)return {error:edit.field==='serviceName'?'A trace root needs a service and an operation. To remove it, use Clear trace root.':'Enter the root service too: a trace root is a service and an operation.',field:'serviceName'};
    else if(!operation)return {error:edit.field==='operation'?'A trace root needs a service and an operation. To remove it, use Clear trace root.':'Enter the root operation too: a trace root is a service and an operation.',field:'operation'};
    else scope.root={serviceName:service,operation:operation};
  }else if(op==='parent'){
    var parent=trimmed(edit.value),steps=(got.d && got.d.steps) || [];
    if(!parent)delete scope.parentStepId;
    else{
      if(parent===st.id)return {error:'A step cannot be its own parent step.',field:'parent'};
      var ps=steps.find(function(x){return x && x.id===parent;});
      if(!ps)return {error:'There is no step with ID '+parent+'.',field:'parent'};
      if(traceScopeLoops(steps,st.id,parent))return {error:'Step '+stepTraceScopeTitle(ps)+' already depends on this step, so this would loop. Choose another parent step.',field:'parent'};
      scope.parentStepId=parent;
    }
  }else if(op==='attribute'){
    var attrs=traceScopeObject(scope.attributes)?scope.attributes:{},key=edit.key==null?null:edit.key,name=edit.attrName==null?null:trimmed(edit.attrName);
    if(key!=null && !Object.prototype.hasOwnProperty.call(attrs,key))return {error:'Attribute '+key+' is not on this trace scope.'};
    if(name==null){var rest={};Object.keys(attrs).forEach(function(k){if(k!==key)rest[k]=attrs[k];});attrs=rest;}
    else{
      if(!name)return {error:'Enter the attribute name, for example db.system.',field:'attribute'};
      var allowed=opts && Array.isArray(opts.allowed)?opts.allowed:null;
      if(allowed && allowed.indexOf(name)<0)return {error:'Attribute '+name+' is not one this board can match. Use a supported attribute such as db.system, or list it in a trace connection\'s allowedAttributes.',field:'attribute'};
      if(name!==key && Object.prototype.hasOwnProperty.call(attrs,name))return {error:'Attribute '+name+' is already on this trace scope.',field:'attribute'};
      var type=edit.type || (key!=null?traceAttributeKind(attrs[key]):'string');
      if(!TRACE_ATTRIBUTE_KINDS.some(function(k){return k[0]===type;}))return {error:'Attribute kinds are text, number, true/false, starts with, ends with, contains or is one of.',field:'attribute'};
      var parsed=traceMatchAttributeValue(edit.value!==undefined?edit.value:key!=null?traceAttributeText(attrs[key]):'',type,name);
      if(parsed.error)return {error:parsed.error,field:'attribute'};
      var out={};
      if(key==null){Object.keys(attrs).forEach(function(k){out[k]=attrs[k];});out[name]=parsed.value;}
      else Object.keys(attrs).forEach(function(k){if(k===key)out[name]=parsed.value;else out[k]=attrs[k];});
      attrs=out;
    }
    if(Object.keys(attrs).length)scope.attributes=attrs;else delete scope.attributes;
  }else if(op==='skip'){
    var carrier=edit.carrier,entry=edit.entry;
    if(typeof carrier!=='string' || !carrier || typeof entry!=='string' || !entry)return {error:'Choose a span to skip.'};
    var skip=traceScopeObject(scope.skip)?scope.skip:{},list=Array.isArray(skip[carrier])?skip[carrier].slice():[];
    if(edit.counts)list=list.filter(function(x){return x!==entry;});else if(list.indexOf(entry)<0)list.push(entry);
    var nextSkip={};Object.keys(skip).forEach(function(k){if(k!==carrier)nextSkip[k]=skip[k];else if(list.length)nextSkip[k]=list;});
    if(!Object.prototype.hasOwnProperty.call(skip,carrier) && list.length)nextSkip[carrier]=list;
    if(Object.keys(nextSkip).length)scope.skip=nextSkip;else delete scope.skip;
  }else if(op==='optional'){
    if(edit.value===true)scope.optional=true;else delete scope.optional;
  }else if(op==='number'){
    var field=edit.field;if(field!=='maxDurationMs' && field!=='maxQueueDepth')return {error:'Unknown trace scope field.'};
    var raw_=trimmed(edit.value==null?'':String(edit.value));
    if(!raw_)delete scope[field];
    else{
      var n=Number(raw_);
      if(!Number.isFinite(n) || n<0)return {error:field==='maxDurationMs'?'Time budget is a number of milliseconds, 0 or more.':'Max queue depth is a number, 0 or more.',field:field};
      scope[field]=n;
    }
  }else return {error:'Unknown trace scope edit.'};
  if(JSON.stringify(scope)===before)return {noop:true};
  return planSetField(text,raw,got.path,'traceScope',JSON.stringify(scope));
}
function planStepTraceMatch(text,raw,sectionIdx,stepIdx,edit){
  var got=builderStepAt(raw,sectionIdx,stepIdx);
  if(!got)return {error:'Step not found. Reselect it and try again.'};
  var r=traceMatchFormEdit(got.st.traceMatch,edit);
  if(r.error || r.noop)return r;
  // #1290: a step has traceMatch or traceScope, never both: writing a trace match replaces the scope.
  if(r.value!=null && Object.prototype.hasOwnProperty.call(got.st,'traceScope'))return planSetFields(text,raw,got.path,[['traceMatch',JSON.stringify(r.value)],['traceScope',null]]);
  return planSetField(text,raw,got.path,'traceMatch',r.value==null?null:JSON.stringify(r.value));
}
