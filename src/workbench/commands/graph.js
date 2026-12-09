/* Pure graph identity, reference cascades and insert templates. Uses common
   commands, raw targets, source edits and registry-owned panel rewrites. */

function planBindNodeService(text, raw, sectionIdx, nodeId, binding){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var node = got.d.nodes && got.d.nodes[nodeId];
  if (!node || typeof node !== 'object' || Array.isArray(node)) return {error: 'node not found'};
  var fields = [['binding', binding ? JSON.stringify(binding) : null]];
  /* Read the current raw title, not the inspector's earlier snapshot. Binding
     and its initial display name are one edit; API changes use field edits. */
  if (binding && (node.title == null || (typeof node.title === 'string' && !node.title.trim()))){
    var title = typeof binding.label === 'string' && binding.label.trim() ? binding.label : binding.entityRef;
    fields.push(['title', JSON.stringify(title)]);
  }
  return planSetFields(text, raw, got.path.concat(['nodes', nodeId]), fields);
}

function planSetNodesLocked(text,raw,sectionIdx,nodeIds,locked){
  var got=builderDiagram(text,raw,sectionIdx);if(got.error)return got;
  if(typeof locked!=='boolean')return {error:'Choose locked or unlocked.'};
  var ids=Array.from(new Set((nodeIds || []).filter(function(id){return typeof id==='string';})));
  if(!ids.length)return {error:'Choose graph nodes to lock.'};
  for(var i=0;i<ids.length;i++){
    var node=got.d.nodes && got.d.nodes[ids[i]];
    if(!node || typeof node!=='object' || Array.isArray(node))return {error:'node "'+ids[i]+'" not found'};
  }
  var changed=ids.filter(function(id){return (got.d.nodes[id].locked===true)!==locked;});
  if(!changed.length)return {noop:true};
  var positions=layout(got.d).pos;
  /* The flag alone pins the node where it is: a row node keeps its slot, so
     no neighbour re-spaces. The session lock guard lifts it to a float when a
     later edit would move it (builderPinMovedLocks). */
  return builderRewrite(text,raw,got.path,function(d){
    changed.forEach(function(id){if(locked)d.nodes[id].locked=true;else delete d.nodes[id].locked;});
    if(locked){
      var missing=changed.find(function(id){return !positions[id];});
      if(missing)return {error:'Place “'+missing+'” in the diagram before locking its position.'};
    }
  });
}
function planSetNodeLocked(text,raw,sectionIdx,nodeId,locked){
  return planSetNodesLocked(text,raw,sectionIdx,[nodeId],locked);
}

function planAddNode(text, raw, sectionIdx, preset, point, context){
  /* preset (optional): {icon, tint, title} from NODE_PRESETS — the id stem
     follows the icon so the spec reads well (db1, antenna1, ...) */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var d = got.d;
  var icon = preset && preset.icon ? preset.icon : 'gear';
  var tint = preset && preset.tint ? preset.tint : 'cmd';
  var title = preset && preset.title ? preset.title : 'New node';
  var id = builderUniqueKey(d.nodes || {}, preset && preset.icon ? preset.icon : 'node');
  var placed = text;
  if (!d.rows || !d.rows.length){
    var rows = jsonSetField(placed, got.path, 'rows', '[[]]');
    if (!rows) return {error: 'could not edit rows in the editor text'};
    placed = rows.text;
  }
  if(point && (!floatCoordinate(point.x) || !floatCoordinate(point.y)))return {error:'Choose a point within the supported canvas coordinates.'};
  var placement=point?{id:id,side:'below',x:point.x,y:point.y,noSpread:true}:{id:id,side:'below',noSpread:true};
  var r1 = jsonInsertListItemOrCreate(placed, got.path, 'floats', JSON.stringify(placement));
  if (!r1) return {error: 'could not edit floats in the editor text'};
  var r2 = jsonInsertMember(r1.text, got.path.concat(['nodes']), id,
    '{"title": ' + JSON.stringify(title) + ', "sub": "what it does", "icon": ' +
    JSON.stringify(icon) + ', "tint": ' + JSON.stringify(tint) + '}');
  if (!r2) return {error: 'could not edit nodes in the editor text'};
  if(!point){
    try{r2={text:normalizeWorkbenchAgentPlacement(text,r2.text,context)};}
    catch(ex){return {error:ex.message};}
  }
  var range=jsonLocate(r2.text,got.path.concat(['nodes',id]));
  return {text:r2.text,start:range && range.start,end:range && range.end,kind:'node',id:id};
}

function planAddTextBox(text,raw,sectionIdx,point,context){
  var plan=planAddNode(text,raw,sectionIdx,{icon:'text',title:'Text'},point,context);
  if(plan.error)return plan;
  var next=JSON.parse(plan.text),got=builderDiagram(plan.text,next,sectionIdx);
  var edit=jsonReplaceValue(plan.text,got.path.concat(['nodes',plan.id]),JSON.stringify({type:'text',text:'Type your text',textStyle:{fontSize:24,width:280,height:80}}));
  if(!edit)return {error:'Could not create the text box.'};
  if(!point){var placement=planPlaceOptimally(edit.text,JSON.parse(edit.text),[{kind:'node',section:sectionIdx,id:plan.id}],context);if(placement.error)return placement;if(placement.text)edit=placement;}
  var range=jsonLocate(edit.text,got.path.concat(['nodes',plan.id]));
  return Object.assign({},plan,edit,{start:range && range.start,end:range && range.end});
}
function planEditTextBox(text,raw,sectionIdx,id,changes){
  var got=builderDiagram(text,raw,sectionIdx);if(got.error)return got;
  var node=got.d.nodes && got.d.nodes[id];if(!isTextBoxNode(node))return {error:'Text box not found.'};
  changes=Object.assign({},changes);
  if(changes.textStyle && typeof changes.textStyle==='object' && !Array.isArray(changes.textStyle)){
    changes.textStyle=Object.assign({},changes.textStyle);
    if(changes.textStyle.color==null || typeof changes.textStyle.color==='string' && !changes.textStyle.color.trim())delete changes.textStyle.color;
  }
  var next=Object.assign({},node,changes),errors=[];validateTextBox(next,'Text box',errors);
  if(errors.length)return {error:errors.join('. ')};
  return planSetFields(text,raw,got.path.concat(['nodes',id]),Object.keys(changes).map(function(key){return [key,JSON.stringify(changes[key])];}));
}

function builderImageTitle(filename){
  var name=typeof filename==='string'?filename.split(/[\\/]/).pop():'';
  name=name.replace(/\.(?:png|jpe?g|webp)$/i,'').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim();
  if(!name)return 'Pasted image';
  return name.slice(0,1).toUpperCase()+name.slice(1,80);
}
function builderImageIdStem(title){
  var stem=String(title || '').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32);
  if(!/^[a-z]/.test(stem))stem='image'+(stem?'-'+stem:'');
  return stem || 'image';
}
function planAddImageNode(text,raw,sectionIdx,asset,placement){
  var got=builderDiagram(text,raw,sectionIdx);if(got.error)return got;
  if(!asset || !embeddedImageKind(asset.data))return {error:'Choose a readable PNG, JPEG or WebP image up to 512 KiB.'};
  var d=got.d,title=builderImageTitle(asset.name),id=builderUniqueKey(d.nodes || {},builderImageIdStem(title));
  var node={title:title,alt:typeof asset.alt==='string' && asset.alt.trim()?asset.alt.trim():title,image:asset.data};
  var placed=text,rows=builderClone(Array.isArray(d.rows)&&d.rows.length?d.rows:[[]]);
  if(rows.some(function(row){return !Array.isArray(row);}))return {error:'Correct the diagram rows before adding an image.'};
  if(placement){
    if(!Number.isInteger(placement.row) || !Array.isArray(rows[placement.row]) || !Number.isInteger(placement.slot) || placement.slot<0 || placement.slot>rows[placement.row].length)
      return {error:'The drop position is no longer available. Drop the image again.'};
    rows[placement.row].splice(placement.slot,0,id);
  }else rows[rows.length-1].push(id);
  var rowEdit=jsonSetField(placed,got.path,'rows',JSON.stringify(rows));
  if(!rowEdit)return {error:'Could not place the image in this diagram.'};
  placed=rowEdit.text;
  var inserted=jsonInsertMember(placed,got.path.concat(['nodes']),id,JSON.stringify(node));
  if(!inserted)return {error:'Could not add the image node to this diagram.'};
  return {text:inserted.text,start:inserted.start,end:inserted.end,kind:'node',id:id};
}
function planAddEdge(text, raw, sectionIdx){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var ids = builderFlatRowIds(got.d.rows);
  (got.d.floats || []).forEach(function(f){ if (f && ids.indexOf(f.id) < 0) ids.push(f.id); });
  if (ids.length < 2) return {error: 'an edge needs two placed nodes — add nodes first'};
  /* prefer a pair with no connection at all yet (#1505: a tagged parallel
     connection still occupies its pair), nearest row neighbors first */
  var existing = {};
  (Array.isArray(got.d.edges) ? got.d.edges : []).forEach(function(e){
    if (e) existing[builderEdgePairKey(e)] = true;
  });
  var from = ids[0], to = ids[1];
  outer:
  for (var gap = 1; gap < ids.length; gap++){
    for (var i = 0; i + gap < ids.length; i++){
      if (!existing[ids[i] + '->' + ids[i + gap]]){
        from = ids[i]; to = ids[i + gap];
        break outer;
      }
      if (!existing[ids[i + gap] + '->' + ids[i]]){
        from = ids[i + gap]; to = ids[i];
        break outer;
      }
    }
  }
  var item = '{"from": ' + JSON.stringify(from) + ', "to": ' + JSON.stringify(to) +
             ', "kind": "int", "label": "describe the hop"}';
  var r = jsonInsertListItemOrCreate(text, got.path, 'edges', item);
  if (!r) return {error: 'could not edit edges in the editor text'};
  return {text: r.text, start: r.start, end: r.end, kind: 'edge',
          index: Array.isArray(got.d.edges) ? got.d.edges.length : 0};
}

function planAddPanel(text, raw, sectionIdx, type, destination){
  /* type (optional): a PANEL_TEMPLATES key; default queue */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var tplKey = type && PANEL_TEMPLATES[type] ? type : 'queue';
  var taken = Object.create(null);
  (got.d.panels || []).forEach(function(p){ if (p && p.id) taken[p.id] = true; });
  var id = builderUniqueKey(taken, tplKey);
  var tpl = builderClone(PANEL_TEMPLATES[tplKey]);
  var entry = {id: id, type: tplKey};
  Object.keys(tpl).forEach(function(k){ entry[k] = tpl[k]; });
  var instantiate = panelAuthoring(tplKey).instantiate;
  if (instantiate) entry = instantiate(entry, got.d) || entry;
  var r = jsonInsertListItemOrCreate(text, got.path, 'panels', JSON.stringify(entry, null, 2));
  if (!r) return {error: 'could not edit panels in the editor text'};
  if(destination && destination.explore){
    var point=destination.point;
    if(!point || !floatCoordinate(point.x) || !floatCoordinate(point.y))return {error:'Choose a point within the supported canvas coordinates.'};
    var next=JSON.parse(r.text),placed=builderRewrite(r.text,next,got.path,function(d){
      var chapter=destination.chapter;
      // A Tab can present a Standard or legacy arrangement on its Explore canvas.
      if(!Array.isArray(d.layouts)){var promoted=builderPromoteSectionViews(d,chapter);if(promoted.error)return promoted;chapter=promoted.layoutId;}
      var definition=(d.layouts || []).find(function(v){return v.id===chapter;});
      if(!definition)return {error:'The canvas view changed. Open Add again.'};
      var explore=definition.exploreLayout || (definition.exploreLayout={}),canvas=explore.canvas || (explore.canvas={});
      (canvas.panels || (canvas.panels=[])).push({panel:id,x:point.x,y:point.y,w:320,h:240});
      (explore.panelPlacements || (explore.panelPlacements=[])).push({panel:id,placement:'canvas'});
    });
    if(placed.error)return placed;
    var range=jsonLocate(placed.text,got.path.concat(['panels',(got.d.panels || []).length]));
    r=Object.assign({},placed,range && {start:range.start,end:range.end});
  }
  return {text: r.text, start: r.start, end: r.end, kind: 'panel',
          index: (got.d.panels || []).length};
}

/* Changing type is an explicit replacement. Field-name overlap does not prove
   compatible meaning (for example state, span, or initial), so only common
   identity/visibility and supported branding survive. Registry steps are edited
   once, including dormant legacy aliases, without changing path membership. */
function planReplacePanel(text,raw,sectionIdx,panelIdx,type,validateSource){
  var got=builderDiagram(text,raw,sectionIdx);if(got.error)return got;
  var old=Array.isArray(got.d.panels) && got.d.panels[panelIdx],authoring=panelAuthoring(type);
  if(!specObject(old) || !Number.isInteger(panelIdx) || !old.id)return {error:'Select an existing panel to replace.'};
  if((got.d.panels || []).filter(function(p){return p && p.id===old.id;}).length!==1)return {error:'Give this panel a unique ID before replacing it.'};
  if(!authoring.template || !authoring.picker)return {error:'Choose a supported panel type.'};
  if(type===old.type)return {error:'Choose a different panel type.'};
  if(got.d.steps!=null && !Array.isArray(got.d.steps))return {error:'Correct the steps list before replacing a panel.'};
  var entry=builderClone(authoring.template);entry.id=old.id;entry.type=type;
  if(authoring.instantiate)entry=authoring.instantiate(entry,builderClone(got.d)) || entry;
  var common=['id','title','visible'];if(authoring.branding)common.push('brand');
  common.forEach(function(key){if(Object.prototype.hasOwnProperty.call(old,key))entry[key]=builderClone(old[key]);});
  entry.id=old.id;entry.type=type;
  var review={from:old.type,to:type,id:old.id,title:old.title || old.id,
    kept:common.filter(function(key){return Object.prototype.hasOwnProperty.call(old,key);}),
    removedFields:Object.keys(old).filter(function(key){return key!=='type' && common.indexOf(key)<0;}),steps:[],detached:[],original:builderClone(got.d)};
  var out=text,failed=null;
  function remove(path,key){
    if(failed)return;
    var result=jsonRemoveMember(out,path,key);if(!result){failed={error:'Could not remove the old panel data.'};return;}out=result.text;
  }
  var paths=diagramPathList(got.d);
  (got.d.steps || []).forEach(function(step,index){
    if(!step)return;
    var fields=[];
    ['panels','patch'].forEach(function(key){
      if(!specObject(step[key]) || !Object.prototype.hasOwnProperty.call(step[key],old.id))return;
      fields.push(key+'.'+old.id+(specObject(step[key][old.id])?' ('+Object.keys(step[key][old.id]).join(', ')+')':''));
      // Keep an empty panels map: removing it could activate a dormant patch alias.
      remove(got.path.concat(['steps',index,key]),old.id);
    });
    if(fields.length)review.steps.push({index:index,id:step.id,text:step.text || '',fields:fields,
      paths:paths.filter(function(path){return path.indices.indexOf(index)>=0;}).map(function(path){return path.label;})});
  });
  if(!panelCapability(type,'attachControls',false)){
    [{value:got.d,path:got.path,label:'Default layout'}].concat((Array.isArray(got.d.layouts)?got.d.layouts:[]).map(function(layout,index){
      return {value:layout,path:got.path.concat(['layouts',index]),label:layout && (layout.name || layout.id) || 'View '+(index+1)};
    })).forEach(function(view){
      if(!view.value || !specObject(view.value.sectionLayout))return;
      Object.keys(view.value.sectionLayout).forEach(function(profile){
        var items=view.value.sectionLayout[profile];if(!Array.isArray(items))return;
        items.forEach(function(item,index){
          if(!item || item.attachTo!=='panel:'+old.id)return;
          review.detached.push(view.label+' / '+profile+' / tile '+(index+1));
          remove(view.path.concat(['sectionLayout',profile,index]),'attachTo');
        });
      });
    });
  }
  if(failed)return failed;
  var plan=planReplaceValue(out,raw,got.path.concat(['panels',panelIdx]),JSON.stringify(entry,null,2));
  if(plan.error)return plan;
  var errors=builderValidateSource(JSON.parse(plan.text),validateSource).errors;
  if(errors.length)return {error:'The replacement would be invalid: '+errors.join('; ')};
  plan.kind='panel';plan.index=panelIdx;plan.replacement=review;return plan;
}

function builderGroupsShapeError(d){
  /* the validator treats a non-object diagram.groups as "no declarations";
     every mutation planner refuses that shape outright — numeric own keys
     on strings and arrays would otherwise slip past hasOwnProperty checks
     and get object-coerced, corrupting the author's value */
  if (d.groups != null && (typeof d.groups !== 'object' || Array.isArray(d.groups)))
    return {error: 'diagram.groups is not an object — fix it in the JSON first'};
  return null;
}

function planSetNodeGroup(text, raw, sectionIdx, nodeId, keyOrNull){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  if (!got.d.nodes || !Object.prototype.hasOwnProperty.call(got.d.nodes, nodeId))
    return {error: 'node "' + nodeId + '" not found'};
  if (keyOrNull != null && typeof keyOrNull !== 'string') return {error: 'group key must be text'};
  var key = keyOrNull == null ? null : keyOrNull.trim() || null;
  var plan = planSetField(text, raw, got.path.concat(['nodes', nodeId]), 'group',
                          key == null ? null : JSON.stringify(key));
  if (plan.error || key == null) return plan;
  var groups = got.d.groups;
  if (groups && Object.prototype.hasOwnProperty.call(groups, key)) return plan;
  var r = groups ? jsonSetField(plan.text, got.path.concat(['groups']), key, '{}')
                 : jsonSetField(plan.text, got.path, 'groups', '{' + JSON.stringify(key) + ': {}}');
  return r || {error: 'could not declare group'};
}

function planBulkSetGroup(text, raw, targets, keyOrNull){
  var cur = text;
  for (var i = 0; i < targets.length; i++){
    try { raw = JSON.parse(cur); }
    catch (ex){ return {error: 'bulk stopped: the JSON no longer parses (' + ex.message + ')'}; }
    var t = targets[i];
    if (t.kind !== 'node') return {error: 'groups can only contain nodes'};
    var plan = planSetNodeGroup(cur, raw, t.section, t.id, keyOrNull);
    if (plan.error) return {error: 'selection ' + (i + 1) + ': ' + plan.error};
    cur = plan.text;
  }
  return {text: cur, count: targets.length};
}

function planSetGroupTitle(text, raw, sectionIdx, key, titleOrNull){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (typeof key !== 'string' || !key.trim()) return {error: 'a group needs a key'};
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  return builderRewrite(text, raw, got.path, function(d){
    var groups = Object.assign(Object.create(null), d.groups || {});
    var meta = Object.assign(Object.create(null), groups[key] || {});
    if (titleOrNull == null || titleOrNull.trim() === '') delete meta.title;
    else meta.title = titleOrNull.trim();
    groups[key] = meta;
    d.groups = groups;
  });
}

function planSetGroupIcon(text, raw, sectionIdx, key, iconOrNull){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (typeof key !== 'string' || !key.trim()) return {error: 'a group needs a key'};
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  return builderRewrite(text, raw, got.path, function(d){
    var groups = Object.assign(Object.create(null), d.groups || {});
    var meta = Object.assign(Object.create(null), groups[key] || {});
    if (iconOrNull == null || iconOrNull.trim() === '') delete meta.icon;
    else meta.icon = iconOrNull.trim();
    groups[key] = meta;
    d.groups = groups;
  });
}

function planSetGroupParent(text, raw, sectionIdx, key, parentOrNull){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (typeof key !== 'string' || !key.trim()) return {error: 'a group needs a key'};
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  if (parentOrNull != null && typeof parentOrNull !== 'string') return {error: 'parent must be text'};
  return builderRewrite(text, raw, got.path, function(d){
    var groups = Object.assign(Object.create(null), d.groups || {});
    var meta = Object.assign(Object.create(null), groups[key] || {});
    if (parentOrNull == null || parentOrNull.trim() === '') delete meta.parent;
    else meta.parent = parentOrNull.trim();
    groups[key] = meta;
    d.groups = groups;
  });
}

function builderGroupParentOptions(groups, key){
  var parents = sanitizedGroupParents(groups);
  return Object.keys(groups || {}).filter(function(candidate){
    var cursor = candidate;
    while (cursor !== undefined){
      if (cursor === key) return false;
      cursor = parents[cursor];
    }
    return true;
  });
}

function planRenameGroup(text, raw, sectionIdx, oldKey, newKey){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  if (typeof newKey !== 'string' || !newKey.trim()) return {error: 'a group needs a key'};
  newKey = newKey.trim();
  if (newKey === oldKey) return {error: 'same key'};
  var groups = got.d.groups || {}, nodes = got.d.nodes || {};
  var declared = Object.prototype.hasOwnProperty.call(groups, oldKey);
  var members = Object.keys(nodes).filter(function(id){ return nodes[id] && nodes[id].group === oldKey; });
  if (!declared && !members.length) return {error: 'group "' + oldKey + '" not found'};
  if (Object.prototype.hasOwnProperty.call(groups, newKey) || Object.keys(nodes).some(function(id){
    return nodes[id] && nodes[id].group === newKey;
  })) return {error: 'group "' + newKey + '" is already taken'};
  return builderRewrite(text, raw, got.path, function(d){
    members.forEach(function(id){ d.nodes[id].group = newKey; });
    if (declared){
      var renamed = Object.create(null);
      Object.keys(d.groups).forEach(function(k){ renamed[k === oldKey ? newKey : k] = d.groups[k]; });
      /* children nested under the old key must follow the rename, or their
         parent link dangles and the boxes silently flatten */
      Object.keys(renamed).forEach(function(k){
        if (renamed[k] && renamed[k].parent === oldKey) renamed[k].parent = newKey;
      });
      d.groups = renamed;
    }
  });
}

function planDeleteGroup(text, raw, sectionIdx, key){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var shape = builderGroupsShapeError(got.d);
  if (shape) return shape;
  return builderRewrite(text, raw, got.path, function(d){
    /* promote through the SANITIZED links: a dangling, self, or cyclic
       parent on the deleted group must not be handed down to children */
    var promoted = sanitizedGroupParents(d.groups)[key];
    if (d.groups) delete d.groups[key];
    /* children of the deleted group climb one level: they take its parent,
       or become top-level when it had none */
    Object.keys(d.groups || {}).forEach(function(k){
      if (!d.groups[k] || d.groups[k].parent !== key) return;
      if (typeof promoted === 'string') d.groups[k].parent = promoted;
      else delete d.groups[k].parent;
    });
    Object.keys(d.nodes || {}).forEach(function(id){
      if (d.nodes[id] && d.nodes[id].group === key) delete d.nodes[id].group;
    });
  });
}

function builderRetargetTraceSkip(st, oldKey, newKey){
  /* #1290: traceScope.skip is keyed by node id or "from->to" edge key. A renamed
     carrier carries its skip list (merged when the new key already has one); a
     removed carrier takes its skip list with it. */
  var scope=st && st.traceScope;
  if(!scope || typeof scope!=='object' || !scope.skip || typeof scope.skip!=='object' || Array.isArray(scope.skip) || !Object.prototype.hasOwnProperty.call(scope.skip,oldKey))return;
  var skip=Object.create(null);
  Object.keys(scope.skip).forEach(function(key){
    var next=key===oldKey?newKey:key;
    if(!next)return;
    var list=scope.skip[key];
    if(Object.prototype.hasOwnProperty.call(skip,next) && Array.isArray(skip[next]) && Array.isArray(list))
      list=skip[next].concat(list.filter(function(item){return skip[next].indexOf(item)<0;}));
    skip[next]=list;
  });
  if(Object.keys(skip).length)scope.skip=skip;else delete scope.skip;
}

function builderRetargetStepKeys(steps, oldKey, newKey){
  /* Point every step reference at newKey; null newKey removes the
     reference (a step may legally end up edgeless). */
  (steps || []).forEach(function(st){
    if (!st) return;
    builderRetargetTraceSkip(st, oldKey, newKey);
    if (st.edge === oldKey){
      if (newKey) st.edge = newKey; else delete st.edge;
    }
    if (Array.isArray(st.edges)){
      st.edges = st.edges.map(function(k){ return k === oldKey ? newKey : k; })
                         .filter(function(k){ return typeof k === 'string'; });
      if (!st.edges.length) delete st.edges;
    }
    if(st.contracts && typeof st.contracts==='object' && !Array.isArray(st.contracts)){
      var contracts=Object.create(null);
      Object.keys(st.contracts).forEach(function(key){var next=key===oldKey?newKey:key;if(next)contracts[next]=st.contracts[key];});
      if(Object.keys(contracts).length)st.contracts=contracts;else delete st.contracts;
    }
    if(st.edgeLabels && typeof st.edgeLabels==='object' && !Array.isArray(st.edgeLabels)){ // #1519
      var names=Object.create(null);
      Object.keys(st.edgeLabels).forEach(function(key){var next=key===oldKey?newKey:key;if(next)names[next]=st.edgeLabels[key];});
      if(Object.keys(names).length)st.edgeLabels=names;else delete st.edgeLabels;
    }
    if(st.coinOffsets && typeof st.coinOffsets==='object' && !Array.isArray(st.coinOffsets)){
      var coins=Object.create(null);
      Object.keys(st.coinOffsets).forEach(function(key){var next=key===oldKey?newKey:key;if(next)coins[next]=st.coinOffsets[key];});
      if(Object.keys(coins).length)st.coinOffsets=coins;else delete st.coinOffsets;
    }
    if (st.failures && typeof st.failures === 'object' && !Array.isArray(st.failures)){
      var failures = Object.create(null);
      Object.keys(st.failures).forEach(function(key){
        var next = key === oldKey ? newKey : key;
        if (next) failures[next] = st.failures[key];
      });
      if (Object.keys(failures).length) st.failures = failures; else delete st.failures;
    }
  });
}

var BUILDER_ID_RE = /^[A-Za-z0-9_-]+$/;

/* #1505: the label Connect writes is a placeholder, not a label an id comes from. */
var BUILDER_EDGE_PLACEHOLDER = 'describe the hop';
function builderEdgeIdLabel(label){ return label === BUILDER_EDGE_PLACEHOLDER ? null : label; }
/* #1505: the id a connection takes when it moves to the pair from->to (undefined: none).
   A pair keeps exactly one connection without an id when any of its connections has one:
   a tagged connection becomes the plain one of a pair that has none, and keeps its id (or
   gets an automatic one when it is taken) beside a plain one. A plain connection moved
   onto a pair with ids gets an automatic id; onto a pair without ids it stays plain, a
   duplicate as before. */
function builderMovedEdgeId(edges, e, from, to){
  if (from === e.from && to === e.to) return edgeHasId(e) ? e.id : undefined;
  var pair = (edges || []).filter(function(o){ return o && o.from === from && o.to === to; });
  var plain = pair.some(function(o){ return !edgeHasId(o); }), tagged = pair.some(edgeHasId);
  if (edgeHasId(e)){
    if (!plain) return undefined;
    return pair.some(function(o){ return o.id === e.id; }) ? edgeAutoId(pair, from, to, builderEdgeIdLabel(e.label)) : e.id;
  }
  return plain && tagged ? edgeAutoId(pair, from, to, builderEdgeIdLabel(e.label)) : undefined;
}

function planSetEdgeEndpoint(text, raw, sectionIdx, edgeIdx, field, nodeId, resolved){
  /* Change an edge's from/to and retarget every step reference to the
     edge's old key (#1505: from->to or from->to#id). */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var e = (got.d.edges || [])[edgeIdx];
  if (!e) return {error: 'edge not found — reselect and try again'};
  if (field !== 'from' && field !== 'to') return {error: 'unknown edge endpoint'};
  /* Imported nodes are valid references; the edge and rewritten narrative
     still come exclusively from the authored consumer. */
  var known = resolved ? builderDiagram(text, resolved, sectionIdx) : got;
  if (known.error) return known;
  if (!known.d.nodes || !Object.prototype.hasOwnProperty.call(known.d.nodes, nodeId))
    return {error: 'unknown node id "' + nodeId + '"'};
  var nextFrom=field==='from'?nodeId:e.from,nextTo=field==='to'?nodeId:e.to,nextId=builderMovedEdgeId(known.d.edges,e,nextFrom,nextTo);
  var oldKey = builderEdgeKey(e),nextKey=builderEdgeKey({from:nextFrom,to:nextTo,id:nextId});
  var duplicate=(known.d.edges || []).find(function(edge){return builderEdgeKey(edge)===nextKey;});
  var hasContract=!!(e.contract || duplicate && duplicate.contract) || (got.d.steps || []).some(function(step){return step && step.contracts && (Object.prototype.hasOwnProperty.call(step.contracts,oldKey) || Object.prototype.hasOwnProperty.call(step.contracts,nextKey));});
  if(nextKey!==oldKey && duplicate && hasContract)return {error:'Connections with JSON contracts need distinct endpoints.'};
  if(nextKey!==oldKey && (got.d.steps || []).some(function(step){return step && step.contracts && Object.prototype.hasOwnProperty.call(step.contracts,nextKey);}))return {error:'A contract already references the new edge key. Resolve it before changing endpoints.'};
  return builderRewrite(text, raw, got.path, function(d){
    d.edges[edgeIdx][field] = nodeId;
    if (nextId) d.edges[edgeIdx].id = nextId; else delete d.edges[edgeIdx].id;
    builderRetargetStepKeys(d.steps, oldKey, builderEdgeKey(d.edges[edgeIdx]));
  });
}

/* #1507: the connections a provider owns on the pair from->to of the resolved diagram (its
   topologyProvenance). A local connection's id must not be one of theirs: the consumer would
   no longer resolve ("edge collision"). */
function builderImportedPairEdges(text, resolved, sectionIdx, from, to){
  if (!resolved) return [];
  var known = builderDiagram(text, resolved, sectionIdx);
  if (known.error) return [];
  var owned = Object.create(null);
  ((((known.d || {}).topologyProvenance || {}).imports) || []).forEach(function(imp){ (imp.edges || []).forEach(function(key){ owned[key] = true; }); });
  return (known.d.edges || []).filter(function(o){ return o && o.from === from && o.to === to && owned[builderEdgeKey(o)]; });
}

function planSetEdgeLabel(text, raw, sectionIdx, edgeIdx, value, resolved){
  /* #1505: set a connection's label. An automatic id (the one its label gives) follows the
     new label, and every step reference follows the id; an id the author typed stays.
     #1507: with the resolved diagram, the automatic id also skips ids that imported
     connections on the pair use (they follow the authored edges, so edgeIdx still skips itself). */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var edges = got.d.edges || [], e = edges[edgeIdx], nextId = null;
  if (!e) return {error: 'edge not found — reselect and try again'};
  var pool = edges.concat(builderImportedPairEdges(text, resolved, sectionIdx, e.from, e.to));
  if (edgeHasId(e) && e.id === edgeAutoId(pool, e.from, e.to, builderEdgeIdLabel(e.label), edgeIdx)){
    nextId = edgeAutoId(pool, e.from, e.to, builderEdgeIdLabel(value), edgeIdx);
    if (nextId === e.id) nextId = null;
  }
  if (!nextId) return planSetField(text, raw, got.path.concat(['edges', edgeIdx]), 'label', value == null ? null : JSON.stringify(value));
  return builderRewrite(text, raw, got.path, function(d){
    var edge = d.edges[edgeIdx], oldKey = builderEdgeKey(edge);
    if (value == null) delete edge.label; else edge.label = value;
    edge.id = nextId;
    builderRetargetStepKeys(d.steps, oldKey, builderEdgeKey(edge));
  });
}

function planSetEdgeId(text, raw, sectionIdx, edgeIdx, value, resolved){
  /* #1505: set, change or remove a connection's id and retarget every step reference. A
     pair with ids keeps one connection without an id. #1507: with the resolved diagram, the
     pair's imported connections count too, so a local id cannot take an imported one's key. */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var e = (got.d.edges || [])[edgeIdx], next = value == null || value === '' ? null : String(value);
  if (!e) return {error: 'edge not found — reselect and try again'};
  if (next !== null && !EDGE_ID_PATTERN.test(next)) return {error: 'connection ids use letters, digits, _ and - only'};
  var imported = builderImportedPairEdges(text, resolved, sectionIdx, e.from, e.to);
  var others = got.d.edges.filter(function(o, i){ return i !== edgeIdx && o && o.from === e.from && o.to === e.to; });
  if (next !== null && imported.some(function(o){ return edgeHasId(o) && o.id === next; }))
    return {error: 'id "' + next + '" is already used by an imported ' + e.from + '->' + e.to + ' connection'};
  if (next === null && edgeHasId(e) && imported.some(function(o){ return !edgeHasId(o); }))
    return {error: e.from + '->' + e.to + ' already has an imported connection without an id, so this one needs an id'};
  if (next !== null && others.some(function(o){ return edgeHasId(o) && o.id === next; }))
    return {error: 'id "' + next + '" is already used by another ' + e.from + '->' + e.to + ' connection'};
  if (next === null && edgeHasId(e) && others.some(function(o){ return !edgeHasId(o); }))
    return {error: e.from + '->' + e.to + ' already has a connection without an id, so this one needs an id'};
  return builderRewrite(text, raw, got.path, function(d){
    var edge = d.edges[edgeIdx], oldKey = builderEdgeKey(edge);
    if (next === null) delete edge.id; else edge.id = next;
    builderRetargetStepKeys(d.steps, oldKey, builderEdgeKey(edge));
  });
}

function planRenameNode(text, raw, sectionIdx, oldId, newId){
  /* Rename a node id everywhere it is referenced: the nodes map, rows and
     stacks, floats, edge endpoints, step node lists, and the step
     "from->to" keys of every edge whose endpoint changed. */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (!BUILDER_ID_RE.test(newId || ''))
    return {error: 'node ids use letters, digits, _ and - only'};
  if (!got.d.nodes || !Object.prototype.hasOwnProperty.call(got.d.nodes, oldId))
    return {error: 'node "' + oldId + '" not found'};
  if (newId === oldId) return {error: 'same id'};
  if (Object.prototype.hasOwnProperty.call(got.d.nodes, newId))
    return {error: 'id "' + newId + '" is already taken'};
  var conflictingContract=(got.d.edges || []).some(function(edge){
    var oldKey=builderEdgeKey(edge),nextKey=builderEdgeKey({from:edge.from===oldId?newId:edge.from,to:edge.to===oldId?newId:edge.to,id:edge.id});
    return nextKey!==oldKey && (got.d.steps || []).some(function(step){return step && step.contracts && Object.prototype.hasOwnProperty.call(step.contracts,nextKey);});
  });
  if(conflictingContract)return {error:'A contract already references the renamed edge key. Resolve it before renaming the node.'};
  var plan=builderRewrite(text, raw, got.path, function(d){
    /* null-prototype map: a plain {} would route an id like "__proto__"
       through the prototype setter and silently drop the node */
    var nodes = Object.create(null);
    Object.keys(d.nodes).forEach(function(k){ nodes[k === oldId ? newId : k] = d.nodes[k]; });
    d.nodes = nodes;
    var panelNodes=Object.create(null);panelNodes[oldId]=newId;
    (d.panels || []).forEach(function(p){panelRemapReferences(p,'nodes',panelNodes);});
    d.rows = (d.rows || []).map(function(row){
      return row.map(function(slot){
        if (Array.isArray(slot)) return slot.map(function(s){ return s === oldId ? newId : s; });
        return slot === oldId ? newId : slot;
      });
    });
    (Array.isArray(d.floats) ? d.floats : []).forEach(function(f){
      if (f && f.id === oldId) f.id = newId;
    });
    var renamedKeys = [];
    (d.edges || []).forEach(function(e){
      if (!e) return;
      var was = builderEdgeKey(e), hit = false;
      if (e.from === oldId){ e.from = newId; hit = true; }
      if (e.to === oldId){ e.to = newId; hit = true; }
      if (hit) renamedKeys.push([was, builderEdgeKey(e)]);
    });
    (d.steps || []).forEach(function(st){
      if (st && Array.isArray(st.nodes))
        st.nodes = st.nodes.map(function(n){ return n === oldId ? newId : n; });
      builderRetargetTraceSkip(st, oldId, newId);
    });
    renamedKeys.forEach(function(pair){ builderRetargetStepKeys(d.steps, pair[0], pair[1]); });
  });
  return builderDetailCascade(plan,sectionIdx,function(detail,owner,target){
    if(target===sectionIdx && detail.ports)Object.keys(detail.ports).forEach(function(port){
      if(detail.ports[port]===oldId)detail.ports[port]=newId;
    });
  });
}

function planRenamePanel(text, raw, sectionIdx, panelIdx, newId){
  /* Rename a panel id and move every step patch keyed by it. */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var p = (got.d.panels || [])[panelIdx];
  if (!p) return {error: 'panel not found — reselect and try again'};
  if (!BUILDER_ID_RE.test(newId || ''))
    return {error: 'panel ids use letters, digits, _ and - only'};
  var oldId = p.id;
  if (newId === oldId) return {error: 'same id'};
  if ((got.d.panels || []).some(function(q){ return q && q.id === newId; }))
    return {error: 'id "' + newId + '" is already taken'};
  return builderRewrite(text, raw, got.path, function(d){
    d.panels[panelIdx].id = newId;
    [d].concat(Array.isArray(d.layouts)?d.layouts:[]).forEach(function(v){
      if(v && v.exploreLayout && Array.isArray(v.exploreLayout.panelPlacements))v.exploreLayout.panelPlacements.forEach(function(it){if(it && it.panel===oldId)it.panel=newId;});
      if(v && v.exploreLayout)[v.exploreLayout,v.exploreLayout.canvas].forEach(function(layout){if(layout && Array.isArray(layout.panels))layout.panels.forEach(function(it){if(it && it.panel===oldId)it.panel=newId;});});
      if(v && v.sectionLayout)Object.keys(v.sectionLayout).forEach(function(target){
        if(Array.isArray(v.sectionLayout[target]))v.sectionLayout[target].forEach(function(it){if(it && it.panel===oldId)it.panel=newId;if(it && it.attachTo==='panel:'+oldId)it.attachTo='panel:'+newId;});
      });
    });
    (d.steps || []).forEach(function(st){
      if(st && specObject(st.panelVisibility) && Object.prototype.hasOwnProperty.call(st.panelVisibility,oldId)){
        var visibility=Object.create(null);
        Object.keys(st.panelVisibility).forEach(function(k){visibility[k===oldId?newId:k]=st.panelVisibility[k];});
        st.panelVisibility=visibility;
      }
      if (st && st.panels && Object.prototype.hasOwnProperty.call(st.panels, oldId)){
        var patches = Object.create(null); /* "__proto__" — see planRenameNode */
        Object.keys(st.panels).forEach(function(k){ patches[k === oldId ? newId : k] = st.panels[k]; });
        st.panels = patches;
      }
    });
  });
}

function planDeleteNode(text, raw, sectionIdx, id, resolve){
  /* Remove a node plus its row/float placement and every edge touching it;
     step references to the removed edges and the node are pruned (a step
     may legally stay as caption-only). */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  if (!got.d.nodes || !Object.prototype.hasOwnProperty.call(got.d.nodes, id))
    return {error: 'node "' + id + '" not found'};
  var removedTickets = trackingCarrierStepTickets(null,got.d.nodes[id]);
  (got.d.edges || []).forEach(function(e){ if (e && (e.from === id || e.to === id)) removedTickets = removedTickets.concat(trackingCarrierStepTickets(null,e)); });
  var plan=builderRewrite(text, raw, got.path, function(d){
    delete d.nodes[id];
    var panelNodes=Object.create(null);panelNodes[id]=null;
    (d.panels || []).forEach(function(p){panelRemapReferences(p,'nodes',panelNodes);});
    d.rows = (d.rows || []).map(function(row){
      return row.map(function(slot){
        return Array.isArray(slot) ? slot.filter(function(s){ return s !== id; }) : slot;
      }).filter(function(slot){
        return Array.isArray(slot) ? slot.length > 0 : slot !== id;
      });
    }).filter(function(row){ return row.length > 0; });
    if (!d.rows.length) d.rows = [[]]; /* floats-only diagrams keep one empty row */
    if (Array.isArray(d.floats)){
      d.floats = d.floats.filter(function(f){ return !(f && f.id === id); });
      if (!d.floats.length) delete d.floats;
    }
    var removedKeys = [];
    if (Array.isArray(d.edges)){
      d.edges = d.edges.filter(function(e){
        var hit = e && (e.from === id || e.to === id);
        if (hit) removedKeys.push(builderEdgeKey(e));
        return !hit;
      });
    }
    var surviving = {};
    (d.edges || []).forEach(function(e){ if (e) surviving[builderEdgeKey(e)] = true; });
    removedKeys.forEach(function(k){
      if (!surviving[k]) builderRetargetStepKeys(d.steps, k, null);
    });
    (d.steps || []).forEach(function(st){
      if (st && Array.isArray(st.nodes)){
        st.nodes = st.nodes.filter(function(n){ return n !== id; });
        if (!st.nodes.length) delete st.nodes;
      }
      builderRetargetTraceSkip(st, id, null);
    });
  });
  plan = builderPruneTicketFilters(plan, sectionIdx, removedTickets, resolve);
  return builderDetailCascade(plan,sectionIdx,function(detail,owner,target){
    if(target!==sectionIdx || !detail.ports)return;
    Object.keys(detail.ports).forEach(function(port){
      if(detail.ports[port]===id){delete detail.ports[port];if(detail.mode==='expand')detail.mode='focus';}
    });
    if(!Object.keys(detail.ports).length)delete detail.ports;
  });
}

function planDeleteEdge(text, raw, sectionIdx, edgeIdx, resolve){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var e = (got.d.edges || [])[edgeIdx];
  if (!e) return {error: 'edge not found — reselect and try again'};
  var key = builderEdgeKey(e);
  return builderPruneTicketFilters(builderRewrite(text, raw, got.path, function(d){
    d.edges.splice(edgeIdx, 1);
    var stillThere = d.edges.some(function(o){ return o && builderEdgeKey(o) === key; });
    if (!stillThere) builderRetargetStepKeys(d.steps, key, null);
  }), sectionIdx, trackingCarrierStepTickets(null,e), resolve);
}

function planDeletePanel(text, raw, sectionIdx, panelIdx){
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var p = (got.d.panels || [])[panelIdx];
  if (!p) return {error: 'panel not found — reselect and try again'};
  var id = p.id;
  return builderRewrite(text, raw, got.path, function(d){
    [d].concat(Array.isArray(d.layouts)?d.layouts:[]).forEach(function(v){
      if(v && v.exploreLayout && Array.isArray(v.exploreLayout.panelPlacements))v.exploreLayout.panelPlacements=v.exploreLayout.panelPlacements.filter(function(it){return !it || it.panel!==id;});
      if(v && v.exploreLayout)[v.exploreLayout,v.exploreLayout.canvas].forEach(function(layout){if(layout && Array.isArray(layout.panels))layout.panels=layout.panels.filter(function(it){return !it || it.panel!==id;});});
      if(v && v.sectionLayout)Object.keys(v.sectionLayout).forEach(function(target){
        if(Array.isArray(v.sectionLayout[target]))v.sectionLayout[target]=v.sectionLayout[target].filter(function(it){return !it || it.panel!==id;}).map(function(it){if(it && it.attachTo==='panel:'+id)delete it.attachTo;return it;});
      });
    });
    d.panels.splice(panelIdx, 1);
    if (!d.panels.length) delete d.panels;
    (d.steps || []).forEach(function(st){
      if(st && specObject(st.panelVisibility)){
        delete st.panelVisibility[id];
        if(!Object.keys(st.panelVisibility).length)delete st.panelVisibility;
      }
      if (st && st.panels && Object.prototype.hasOwnProperty.call(st.panels, id)){
        delete st.panels[id];
        if (!Object.keys(st.panels).length) delete st.panels;
      }
    });
  });
}

/* ---------------- pass 4: insert palettes ----------------
   One node preset per icon (with the tint that icon usually carries) and
   one working starter template per panel widget type. The templates must
   validate with zero errors AND zero warnings — tests/builder.test.js
   runs the real validator over every one. */

var NODE_PRESETS = [
  {icon: 'terminal', tint: 'cmd',  title: 'Console'},
  {icon: 'cloud',    tint: 'cmd',  title: 'API'},
  {icon: 'shield',   tint: 'auth', title: 'Auth'},
  {icon: 'gear',     tint: 'cmd',  title: 'Service'},
  {icon: 'db',       tint: 'data', title: 'Store'},
  {icon: 'antenna',  tint: 'mqtt', title: 'Broker'},
  {icon: 'thermo',   tint: 'dev',  title: 'Sensor'},
  {icon: 'pump',     tint: 'dev',  title: 'Actuator'},
  {icon: 'router',   tint: 'dev',  title: 'Gateway'},
  {icon: 'package',  tint: 'data', title: 'Artifact'},
  {icon: 'key',      tint: 'auth', title: 'Signer'},
  {icon: 'server',   tint: 'cmd',  title: 'Server'},
  {icon: 'chip',     tint: 'dev',  title: 'MCU'},
  {icon: 'phone',    tint: 'dev',  title: 'Phone'}
];

var PANEL_TEMPLATES = panelAuthoringMap('template');

function planAddEdgeBetween(text, raw, sectionIdx, fromId, toId, resolved){
  /* Connect mode: the operator clicked the exact source and target. */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var reference=resolved?builderDiagram(text,resolved,sectionIdx):got;
  if(reference.error)return reference;
  var known=reference.d,nodes = known.nodes || {};
  if (!Object.prototype.hasOwnProperty.call(nodes, fromId))
    return {error: 'unknown node id "' + fromId + '"'};
  if (!Object.prototype.hasOwnProperty.call(nodes, toId))
    return {error: 'unknown node id "' + toId + '"'};
  if (fromId === toId) return {error: 'source and target are the same node'};
  /* #1505: Connect on a pair that already has its plain connection adds a parallel one
     with an automatic id. #1507: the pair's connections in the resolved diagram count, so a
     local connection beside an imported one gets an id no imported connection uses. */
  var key = fromId + '->' + toId, pair = (known.edges || []).filter(function(e){ return e && builderEdgePairKey(e) === key; });
  var tagged = pair.some(function(e){ return !edgeHasId(e); }) ? edgeAutoId(known.edges, fromId, toId, null) : null;
  var item = '{"from": ' + JSON.stringify(fromId) + ', "to": ' + JSON.stringify(toId) +
             (tagged ? ', "id": ' + JSON.stringify(tagged) : '') +
             ', "kind": "int", "label": "describe the hop"}';
  var r = jsonInsertListItemOrCreate(text, got.path, 'edges', item);
  if (!r) return {error: 'could not edit edges in the editor text'};
  return {text: r.text, start: r.start, end: r.end, kind: 'edge',
          index: Array.isArray(got.d.edges) ? got.d.edges.length : 0};
}

function planDuplicateNode(text, raw, sectionIdx, id){
  /* Copy a node definition under a fresh id and place the copy right
     beside the original (same row slot, same stack, or floats list). */
  var got = builderDiagram(text, raw, sectionIdx);
  if (got.error) return got;
  var d = got.d;
  if (!d.nodes || !Object.prototype.hasOwnProperty.call(d.nodes, id))
    return {error: 'node "' + id + '" not found'};
  var newId = builderUniqueKey(d.nodes, id);
  var placed = null;
  (d.rows || []).forEach(function(row, r){
    if (placed) return;
    row.forEach(function(slot, s){
      if (placed) return;
      if (slot === id) placed = {path: got.path.concat(['rows', r]), after: s};
      else if (Array.isArray(slot)){
        var k = slot.indexOf(id);
        if (k >= 0) placed = {path: got.path.concat(['rows', r, s]), after: k};
      }
    });
  });
  var out;
  if (placed){
    out = jsonInsertArrayItemAfter(text, placed.path, placed.after, JSON.stringify(newId));
    if (!out) return {error: 'could not edit rows in the editor text'};
  } else {
    var floats = d.floats || [];
    var fi = -1;
    floats.forEach(function(f, i){ if (fi < 0 && f && f.id === id) fi = i; });
    if (fi < 0) return {error: 'node "' + id + '" has no row or float placement to copy'};
    /* clone the WHOLE float entry (side plus any nudge fields), fresh id,
       placed directly after the original like the row cases */
    var entry = builderClone(floats[fi]);
    entry.id = newId;
    out = jsonInsertArrayItemAfter(text, got.path.concat(['floats']), fi, JSON.stringify(entry));
    if (!out) return {error: 'could not edit floats in the editor text'};
  }
  var def = jsonInsertMember(out.text, got.path.concat(['nodes']), newId,
    JSON.stringify(builderClone(d.nodes[id])));
  if (!def) return {error: 'could not edit nodes in the editor text'};
  return {text: def.text, start: def.start, end: def.end, kind: 'node', id: newId};
}
