/* Shared pure command helpers and bulk dispatch. Load source edits, raw
   targets and the validator/panel core first; dispatch calls the graph,
   document and narrative command leaves at call time. No UI/session access. */

/* Registry-backed compatibility views. No editor caches a list of panel types. */
function panelAuthoring(type){
  var definition = PanelRegistry.get(type);
  return definition && definition.authoring || {};
}
function panelAuthoringMap(key){
  return new Proxy(Object.create(null), {
    get:function(_,type){return panelAuthoring(type)[key];},
    ownKeys:function(){return PanelRegistry.types().filter(function(type){return Object.prototype.hasOwnProperty.call(panelAuthoring(type),key);});},
    getOwnPropertyDescriptor:function(_,type){
      var value=panelAuthoring(type)[key];
      return value === undefined ? undefined : {configurable:true,enumerable:true,value:value};
    }
  });
}

function builderUniqueKey(taken, stem){
  var n = 1;
  while (taken[stem + n]) n++;
  return stem + n;
}
function builderFlatRowIds(rows){
  var ids = [];
  (rows || []).forEach(function(row){
    (Array.isArray(row) ? row : []).forEach(function(slot){
      if (typeof slot === 'string') ids.push(slot);
      else if (Array.isArray(slot)) slot.forEach(function(s){ if (typeof s === 'string') ids.push(s); });
    });
  });
  return ids;
}

function builderNewNodeFloats(d, ids){
  /* Seed free nodes on a four-column grid, skipping occupied cards. Saved
     centers keep later insertions and connection edits from rearranging them. */
  var rows = d.rows && d.rows.length ? d.rows : [[]];
  var pos = layout(Object.assign({}, d, {rows:rows})).pos;
  var occupied = Object.keys(pos).map(function(id){ return pos[id]; });
  var slot = 0;
  return ids.map(function(id){
    var x, y;
    do {
      if(d.routing==='lanes' && laneRoutingSupported(Object.assign({},d,{rows:rows}))){
        x = W + 160 + (slot % 2) * 200;
        y = 80 + Math.floor(slot / 2) * (FLOAT_H + 40);
      }else{
        x = LEFT_X + (slot % 4) * (RIGHT_X - LEFT_X) / 3;
        y = 42 + CARD_H / 2 + Math.floor(slot / 4) * (CARD_H + ROW_GAP);
      }
      slot++;
    } while (occupied.some(function(p){
      return Math.abs(x - p.cx) < (150 + p.w) / 2 + 24 &&
        Math.abs(y - p.cy) < (FLOAT_H + p.h) / 2 + 24;
    }));
    occupied.push({cx:x, cy:y, w:150, h:FLOAT_H});
    return {id:id, side:'below', x:x, y:y, noSpread:true};
  });
}

/* ---------------- field edits, renames, deletes, reorders ----------------
   Two edit strategies. Single-field edits are SURGICAL: replace, insert, or
   remove one member's text and leave the rest of the document byte-for-byte
   untouched. Edits that must stay consistent across several diagram keys
   (renaming a node id, deleting a node, retargeting an edge) REWRITE one
   value — usually the section's diagram object — from a mutated copy,
   serialized with two-space indents and re-indented to the container
   depth. */

function builderClone(v){ return JSON.parse(JSON.stringify(v)); }
/* Rendered connection identity; shared with the standalone board editor (#828). #1505: the
   same key as edgeKey in src/core/paths.js, `from->to` or `from->to#id` for a later connection
   on the same pair (#1501). Code that means "any connection between A and B" compares
   builderEdgePairKey instead. */
function builderEdgeKey(e){ return builderEdgePairKey(e) + (e && typeof e.id === 'string' && e.id !== '' ? '#' + e.id : ''); }
function builderEdgePairKey(e){ return ((e && e.from) || '') + '->' + ((e && e.to) || ''); }
/* Planners operate on authored source, which can intentionally omit topology
   supplied by a frozen Workbench session. Callers editing a live document pass
   session.validate; standalone command tests and import preparation retain the
   ordinary source validator fallback. */
function builderValidateSource(raw, validateSource){
  return validateSource ? validateSource(raw) : validate(normalize(raw));
}
function builderRewrite(text, raw, path, mutate){
  /* Rewrite the value at path from a mutated deep copy. mutate(copy) edits
     in place and may return {error}. */
  var cur = specValueAt(raw, path);
  if (cur == null || typeof cur !== 'object')
    return {error: 'element not found in the editor text (click Render, then reselect)'};
  var copy = builderClone(cur);
  var out = mutate(copy);
  if (out && out.error) return out;
  var r = jsonReplaceValue(text, path, JSON.stringify(copy, null, 2));
  if (!r) return {error: 'could not rewrite the editor text'};
  return r;
}

function planSetField(text, raw, targetPath, key, valueTextOrNull){
  /* Surgical single-field edit on the object at targetPath. */
  if (!jsonLocate(text, targetPath))
    return {error: 'element not found in the editor text (click Render, then reselect)'};
  var r = jsonSetField(text, targetPath, key, valueTextOrNull);
  if (!r) return {error: 'could not edit the editor text'};
  return r;
}

function planPanelColumnOverrides(plan,raw,path,key,value){
  if(plan.error)return plan;
  var panel=specValueAt(raw,path),remaining=panel && panelColumnOverridesAfterEdit(panel,key,value);
  if(!remaining)return plan;
  var edited=jsonSetField(plan.text,path,'columnWidths',Object.keys(remaining).length?JSON.stringify(remaining):null);
  return edited?Object.assign({},plan,{text:edited.text}):{error:'Could not update the column width default.'};
}
function planPanelColumnField(text,raw,path,key,valueText){
  var value;try{value=valueText===null?undefined:JSON.parse(valueText);}catch(_){return {error:'Invalid field value.'};}
  var panel=specValueAt(raw,path),stored=panel?panelColumnStoredValue(panel,key,value):value;
  var storedText=JSON.stringify(stored)===JSON.stringify(value)?valueText:stored===undefined?null:JSON.stringify(stored);
  return planPanelColumnOverrides(planSetField(text,raw,path,key,storedText),raw,path,key,value);
}

function planReplaceValue(text, raw, path, valueText){
  /* Replace one whole value (a bullet string, a paragraph) in place. */
  if (!jsonLocate(text, path))
    return {error: 'element not found in the editor text (click Render, then reselect)'};
  var r = jsonReplaceValue(text, path, valueText);
  if (!r) return {error: 'could not edit the editor text'};
  return r;
}
function planSetFields(text, raw, targetPath, pairs){
  /* Several surgical field edits on one object under a single undo step
     (the label drag commits labelDx and labelDy together). */
  if (!jsonLocate(text, targetPath))
    return {error: 'element not found in the editor text (click Render, then reselect)'};
  var out = text;
  for (var i = 0; i < pairs.length; i++){
    var r = jsonSetField(out, targetPath, pairs[i][0], pairs[i][1]);
    if (!r) return {error: 'could not edit the editor text'};
    out = r.text;
  }
  return {text: out};
}

/* Detail declarations stay on ordinary nodes/sections. Walk raw paths for
   source edits and use the shared viewer records for reference identity. */
function builderDetailRecords(raw){
  var records=sectionRecords(normalize(raw)),paths=specSectionPaths(raw);
  return records.map(function(record,i){
    return {section:record.section,reference:record.reference,aliases:record.aliases || [],
      number:record.number,path:paths[i].section,diagram:paths[i].diagram};
  });
}
function builderDetailIndex(records,detail){
  if (!detail || detail.spec || detail.section==null) return -1;
  var key=String(detail.section),index=records.findIndex(function(record){return record.reference===key;});
  if(index<0)index=records.findIndex(function(record){return record.aliases.indexOf(key)>=0;});
  if(index<0 && /^\d+$/.test(key)) index=Number(key)-1;
  return index>=0 && index<records.length?index:-1;
}
function builderEditDetails(text,raw,edit){
  var out=text,records=builderDetailRecords(raw),error=null;
  records.forEach(function(record,owner){
    var diagram=specValueAt(raw,record.diagram);
    var owners=Object.keys(diagram && diagram.nodes || {}).map(function(id){return {id:id,path:record.diagram.concat(['nodes',id]),field:'detail',detail:diagram.nodes[id] && diagram.nodes[id].detail};});
    (diagram && diagram.topologyImports || []).forEach(function(imp,index){Object.keys(imp.nodeDetails || {}).forEach(function(id){owners.push({id:imp.as+'::'+id,path:record.diagram.concat(['topologyImports',index,'nodeDetails']),field:id,detail:imp.nodeDetails[id],imported:true});});});
    owners.forEach(function(item){
      if(error)return;
      var id=item.id,detail=item.detail;
      if(!detail || typeof detail!=='object' || Array.isArray(detail))return;
      var next=builderClone(detail),target=builderDetailIndex(records,detail);
      var result=edit(next,owner,target,id);
      if(result && result.error){error=result;return;}
      if(result===null)next=null;
      if(JSON.stringify(next)===JSON.stringify(detail))return;
      var changed=jsonSetField(out,item.path,item.field,next==null?(item.imported?'null':null):JSON.stringify(next,null,2));
      if(!changed){error={error:'could not update a detail reference'};return;}
      out=changed.text;
    });
  });
  return error || {text:out};
}
/* #1103: after a plan removes tickets (a deleted node or edge, or a ticket taken
   off a carrier), drop each removed key from every step ticketFilter on the page
   that no longer lights it. A step lights a same-page detail section's tickets
   through its node, so a removal in one section can prune another's step. An
   emptied filter is removed. `resolve(raw)` gives the resolved spec so imported
   carriers count; when it is missing or fails on a spec with topology imports,
   filters are left alone (a stale key only warns). */
function builderPruneTicketFilters(plan,sectionIdx,removed,resolve){
  if(plan.error || !removed || !removed.length)return plan;
  var raw=JSON.parse(plan.text),paths=specSectionPaths(raw),source=null,text=plan.text;
  if(resolve){try{source=resolve(raw);}catch(ex){source=null;}}
  if(!source){
    if(paths.some(function(rec){var d=specValueAt(raw,rec.diagram);return d && Array.isArray(d.topologyImports) && d.topologyImports.length;}))return plan;
    source=raw;
  }
  var page=normalize(source),records=sectionRecords(page);
  paths.forEach(function(rec,sectionAt){
    var d=specValueAt(raw,rec.diagram),view=records[sectionAt] && records[sectionAt].section.diagram;
    (d && view && Array.isArray(d.steps)?d.steps:[]).forEach(function(st,index){
      if(!st || !Array.isArray(st.ticketFilter) || !st.ticketFilter.some(function(key){return removed.indexOf(key)>=0;}))return;
      var lit=trackingStepLitTickets(view,st,page),kept=st.ticketFilter.filter(function(key){return removed.indexOf(key)<0 || lit.indexOf(key)>=0;});
      if(kept.length===st.ticketFilter.length)return;
      var next=jsonSetField(text,rec.diagram.concat(['steps',index]),'ticketFilter',kept.length?JSON.stringify(kept):null);
      if(next)text=next.text;
    });
  });
  if(text===plan.text)return plan;
  plan.text=text;
  var at=specSectionPaths(JSON.parse(text))[sectionIdx],range=at && jsonLocate(text,at.diagram);
  if(range){plan.start=range.start;plan.end=range.end;}
  return plan;
}
function builderDetailCascade(plan,sectionIdx,edit){
  if(plan.error)return plan;
  var updated=builderEditDetails(plan.text,JSON.parse(plan.text),function(detail,owner,target,id){
    return edit(detail,owner,target,id);
  });
  if(updated.error)return updated;
  if(updated.text===plan.text)return plan;
  plan.text=updated.text;
  var record=specSectionPaths(JSON.parse(plan.text))[sectionIdx];
  var range=record && jsonLocate(plan.text,record.diagram);
  if(range){plan.start=range.start;plan.end=range.end;}
  return plan;
}
function builderNodeDetailOwner(text,raw,sectionIdx,nodeId,context){
  var path=builderTargetPath(raw,{kind:'node',section:sectionIdx,id:nodeId}),node=path && specValueAt(raw,path);
  if(node)return {path:path,node:node};
  if(!context)return {error:'Open the authored consumer with its providers to edit this imported detail.'};
  try{
    var resolved=FlowTopology.resolveSource(raw,context),record=specSectionPaths(resolved)[sectionIdx],d=record && specValueAt(resolved,record.diagram);
    var origin=d && FlowTopology.origin(d,'nodes',nodeId),authored=specSectionPaths(raw)[sectionIdx],source=authored && specValueAt(raw,authored.diagram);
    var index=origin?(source.topologyImports || []).findIndex(function(imp){return imp.as===origin.as;}):-1;
    if(index<0 || !d.nodes[nodeId])return {error:'Node not found in an authored import. Render and reselect.'};
    return {path:authored.diagram.concat(['topologyImports',index]),node:d.nodes[nodeId],relative:nodeId.slice(origin.as.length+2),import:source.topologyImports[index]};
  }catch(ex){return {error:ex.message};}
}
function planSetNodeDetail(text,raw,sectionIdx,nodeId,detail,context,restore){
  var owner=builderNodeDetailOwner(text,raw,sectionIdx,nodeId,context);if(owner.error)return owner;
  var path=owner.path;
  if(detail!=null){
    if(owner.node.handoff!=null)return {error:'Remove the existing diagram handoff before applying a domain detail.'};
    if(!detail || typeof detail!=='object' || Array.isArray(detail))return {error:'Detail must be a JSON object.'};
    if(['focus','link'].indexOf(detail.mode)<0)return {error:'Choose focus for a drilldown or link for an external destination. Inline expansion is no longer supported.'};
    if(!detail.section && !detail.spec && !detail.url)return {error:'Choose a local section or enter an external detail target.'};
    if(detail.spec || !detail.section){
      if(detail.mode!=='link')return {error:'External details use link mode.'};
      if(detail.spec && (typeof detail.spec!=='string' || !detail.spec.trim() || typeof detail.section!=='string' || !detail.section.trim()))
        return {error:'An approved spec detail needs a spec ID and section reference.'};
      if(!detail.spec && !detail.url)return {error:'Choose a local section or enter a URL.'};
    }else{
      var records=builderDetailRecords(raw),index=builderDetailIndex(records,detail);
      if(index<0)return {error:'That detail section does not exist.'};
      detail=builderClone(detail);detail.section=records[index].reference;detail.mode='focus';
    }
    if(detail.url!=null && !isValidLinkBase(detail.url))return {error:'Detail URL must be an absolute http or https URL.'};
  }
  var plan;
  if(owner.import){
    var map=builderClone(owner.import.nodeDetails || {});
    if(restore)delete map[owner.relative];else Object.defineProperty(map,owner.relative,{value:detail,enumerable:true,writable:true,configurable:true});
    plan=planSetField(text,raw,path,'nodeDetails',Object.keys(map).length?JSON.stringify(map,null,2):null);
  }else plan=planSetField(text,raw,path,'detail',detail==null?null:JSON.stringify(detail,null,2));
  if(plan.error)return plan;
  if(typeof validateDetails==='function'){
    var candidate;try{candidate=context?FlowTopology.resolveSource(JSON.parse(plan.text),context):JSON.parse(plan.text);}catch(ex){return {error:ex.message};}
    var errors=[];validateDetails(normalize(candidate),errors,[]);
    if(errors.length)return {error:errors.join('\n')};
  }
  return plan;
}
function planDeleteListItem(text, raw, containerPath, index){
  /* Remove one entry from a plain list (bullets, text paragraphs,
     contract fields). */
  if (!jsonLocate(text, containerPath))
    return {error: 'list not found in the editor text'};
  var r = jsonRemoveMember(text, containerPath, index);
  if (!r) return {error: 'no such entry'};
  return r;
}

/* ---------------- multi-select: bulk planners ----------------
   Node/panel selections can be mixed because node cascades do not remove
   panels. Other mixed-kind deletes can invalidate sibling targets through
   cascades (a node delete prunes edges/steps). Deletes apply highest-index-first
   per section so earlier deletions cannot shift later targets. */
var BUILDER_MULTI_KINDS = ['node', 'edge', 'step', 'panel', 'bullet', 'crow'];

function builderDeletePlan(text, raw, t, resolve){
  if (t.kind === 'tab') return planDeleteTab(text, raw, t.block, t.tab);
  if (t.kind === 'group') return planDeleteGroup(text, raw, t.section, t.id);
  if (t.kind === 'node') return planDeleteNode(text, raw, t.section, t.id, resolve);
  if (t.kind === 'edge') return planDeleteEdge(text, raw, t.section, t.index, resolve);
  if (t.kind === 'step') return planDeleteStep(text, raw, t.section, t.index);
  if (t.kind === 'panel') return planDeletePanel(text, raw, t.section, t.index);
  var rec = specSectionPaths(raw)[t.section];
  if (!rec) return {error: 'no such section'};
  if (t.kind === 'prose'){
    if (!rec.section.length) return {error: 'A bare diagram has no section notes.'};
    return planSetFields(text, raw, rec.section, [['text', null], ['bullets', null]]);
  }
  if (t.kind === 'bullet'){
    var bulletPath=builderTargetPath(raw,t);
    return bulletPath?planDeleteListItem(text,raw,bulletPath.slice(0,-1),bulletPath[bulletPath.length-1]):{error:'Bullet no longer exists.'};
  }
  if (t.kind === 'para'){
    var sec = specValueAt(raw, rec.section);
    if (sec && typeof sec.text === 'string') return planSetField(text, raw, rec.section, 'text', null);
    return planDeleteListItem(text, raw, rec.section.concat(['text']), t.index);
  }
  if (t.kind === 'crow') return planDeleteListItem(text, raw, builderTargetPath(raw,t).slice(0,-1), t.index);
  if (t.kind === 'contract'){
    var cp=builderTargetPath(raw,t);
    return jsonRemoveMember(text,cp.slice(0,-1),cp[cp.length-1]) || {error:'contract block not found'};
  }
  if (t.kind === 'section') return planDeleteSection(text, raw, t.section);
  return {error: 'This selection cannot be deleted.'};
}

function planBulkSetField(text, targets, key, valueTextOrNull){
  if(targets.length && targets.some(function(t){return t.kind!==targets[0].kind;}))return {error:'Mixed topology selections support export authoring only. Select one kind to edit fields.'};
  var cur = text;
  for (var i = 0; i < targets.length; i++){
    var raw;
    try { raw = JSON.parse(cur); }
    catch (ex){ return {error: 'bulk stopped: the JSON no longer parses (' + ex.message + ')'}; }
    var path = builderTargetPath(raw, targets[i]);
    if (!path) return {error: 'selection ' + (i + 1) + ' no longer resolves — re-render and reselect'};
    var plan = planSetField(cur, raw, path, key, valueTextOrNull);
    if (plan.error) return {error: 'selection ' + (i + 1) + ': ' + plan.error};
    cur = plan.text;
  }
  return {text: cur, count: targets.length};
}

function planBulkDelete(text, targets, resolve){
  if(targets.length && targets.some(function(t){return t.kind!==targets[0].kind;}) && !targets.every(function(t){return t.kind==='node' || t.kind==='panel';}))return {error:'Mixed topology selections support export authoring only. Select one kind to delete.'};
  if(targets.some(function(t){return t.kind==='bullet' && !builderBulletIndices(t);}))return {error:'Invalid bullet selection.'};
  var list = targets.filter(function(t,i){
    if(t.kind!=='bullet')return true;
    var path=builderBulletIndices(t);
    return !targets.some(function(other,j){
      if(j===i || other.kind!=='bullet' || other.section!==t.section)return false;
      var ancestor=builderBulletIndices(other);
      return ancestor.length<=path.length && (ancestor.length<path.length || j<i) && ancestor.every(function(n,k){return path[k]===n;});
    });
  }).sort(function(a, b){
    if ((a.section || 0) !== (b.section || 0)) return (b.section || 0) - (a.section || 0);
    if(a.kind==='bullet' && b.kind==='bullet'){
      var ap=builderBulletIndices(a),bp=builderBulletIndices(b);
      for(var i=0;i<Math.min(ap.length,bp.length);i++)if(ap[i]!==bp[i])return bp[i]-ap[i];
      return bp.length-ap.length;
    }
    return (typeof b.index === 'number' ? b.index : 0) - (typeof a.index === 'number' ? a.index : 0);
  });
  var cur = text;
  for (var i = 0; i < list.length; i++){
    var raw;
    try { raw = JSON.parse(cur); }
    catch (ex){ return {error: 'bulk stopped: the JSON no longer parses (' + ex.message + ')'}; }
    var target=list[i];
    if(target.kind==='panel' && target.id){var got=builderDiagram(cur,raw,target.section),index=got.error?-1:(got.d.panels || []).findIndex(function(p){return p.id===target.id;});if(index<0)return {error:'Selected panel no longer exists.'};target=Object.assign({},target,{index:index});}
    var plan = builderDeletePlan(cur, raw, target, resolve);
    if (plan.error) return {error: 'selection ' + (i + 1) + ': ' + plan.error};
    cur = plan.text;
  }
  return {text: cur, count: list.length};
}

/* Read the effective carrier, including provider work and consumer overrides. */
function linksCarrierValue(raw,link,context){
  var resolved=(typeof FlowTopology==='undefined'?raw:FlowTopology.resolveSource(raw,context)),rec=specSectionPaths(resolved)[link.section],d=rec && specValueAt(resolved,rec.diagram);
  return d && (link.kind==='node'?(d.nodes || {})[link.id]:link.kind==='edge'?(d.edges || [])[link.index]:null);
}
/* Replace exactly one placeholder after the ticket add. One plan contains the
   carrier write and every authored filter rewrite, so Undo is atomic. */
function planCoverMissingWork(text,raw,link,item,ticket,context){
  var value;try{value=linksCarrierValue(raw,link,context);}catch(ex){return {error:ex.message};}
  var invalid=false,items=trackingMissingWork(value,function(){invalid=true;}),selected=items.find(function(old){return old.id===item.id && old.title===item.title;});
  if(invalid)return {error:'Fix invalid or duplicate missing-work items in the source before replacing one.'};
  if(!selected)return {error:'The missing work changed. Render and try again.'};
  if(item.id!==null && item.id===ticket)return {error:'A missing-work ID cannot also be its replacement Jira key. Rename the placeholder first.'};
  // A repeated named ID is ambiguous: global filter rewrites must never change
  // the meaning of another carrier's work. Validate before touching the source.
  if(item.id!==null){
    var resolved=(typeof FlowTopology==='undefined'?raw:FlowTopology.resolveSource(raw,context)),occurrences=0,collision=false;
    specSectionPaths(resolved).forEach(function(rec){var d=specValueAt(resolved,rec.diagram);Object.values(d && d.nodes || {}).concat(d && d.edges || []).forEach(function(v){
      occurrences+=trackingMissingWork(v).filter(function(work){return work.id===item.id;}).length;
      if(trackingRefs(v).tickets.indexOf(item.id)>=0)collision=true;
    });});
    if(occurrences!==1 || collision)return {error:'Missing-work IDs must be unique across the document and distinct from Jira keys. Rename '+item.id+' before replacing it.'};
  }
  var remaining=items.filter(function(old){return old!==selected;}),next=remaining.length?remaining:false;
  var got=builderDiagram(text,raw,link.section);if(got.error)return got;
  var local=link.kind==='node'?got.d.nodes && Object.prototype.hasOwnProperty.call(got.d.nodes,link.id):false,path;
  if(local)path=got.path.concat(['nodes',link.id]);
  if(link.kind==='edge'){
    var key=builderEdgeKey(value),index=(got.d.edges || []).findIndex(function(edge){return builderEdgeKey(edge)===key;});
    if(index>=0){local=true;path=got.path.concat(['edges',index]);}
  }
  var out=local?planSetField(text,raw,path,'missingWork',next===false?null:JSON.stringify(next)):
    planTopologyTracking(text,raw,link.section,link.kind,link.kind==='node'?link.id:builderEdgeKey(value),'missingWork',next,false,context,link.index);
  if(out.error || item.id===null)return out;
  var updated=JSON.parse(out.text);
  specSectionPaths(updated).forEach(function(rec){var d=specValueAt(updated,rec.diagram);
    (d && Array.isArray(d.steps)?d.steps:[]).forEach(function(st,index){
      if(!st || !Array.isArray(st.ticketFilter) || st.ticketFilter.indexOf(item.id)<0)return;
      var filter=st.ticketFilter.map(function(key){return key===item.id?ticket:key;}).filter(function(key,index,all){return key!==null && all.indexOf(key)===index;});
      var edit=jsonSetField(out.text,rec.diagram.concat(['steps',index]),'ticketFilter',filter.length?JSON.stringify(filter):null);if(edit)out.text=edit.text;
    });
  });return out;
}
function linksCoverPlan(plan,link,item,ticket,context){
  return !item || !plan || plan.error?plan:planCoverMissingWork(plan.text,JSON.parse(plan.text),link,item,ticket,context);
}
