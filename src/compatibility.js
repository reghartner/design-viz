/* Release identity and compatibility are independent of the spec's revision.
   Fork maintainers bump version on releases and register each new capability
   with its first release. 0.1.0 is the compatibility-aware baseline, not a
   claim about which historical release introduced the existing features. */
var FlowviewCompatibility = (function(){
  'use strict';
  var version = '0.2.0', contract = '1', baseline = '0.1.0';
  var features = Object.create(null);
  var panelFeatures = /* @panel-features */ {};
  var sharedIconIds = /* @icon-ids */ [];

  Object.keys(panelFeatures).forEach(function(id){features[id]=panelFeatures[id];});
  var extraLabels={ 'flow.local-handoff':'Same-spec diagram handoffs', 'flow.handoff':'Cross-document diagram handoffs', 'flow.drilldown':'Domain drill-downs', 'flow.alternates':'Alternate paths', 'flow.failures':'Failed communications', 'flow.step-colors':'Authored step-circle colors',
    'content.deviceapp':'Device app notifications and optional sources', 'content.deviceapp-navigation':'Device app phone screens and card visibility', 'content.contracts':'Multiple sized contract blocks', 'content.wire-contracts':'Step wire contract previews', 'layout.arranged':'Custom panel layouts', 'layout.named':'Named views',
    'layout.step-subsets':'View-specific step stops', 'layout.path-subsets':'View-specific alternate paths', 'layout.explore':'Explore view presentation', 'layout.explore-defaults':'Saved Explore positions and camera', 'layout.explore-canvas':'Explore panels in graph coordinates', 'layout.explore-scale':'Independent Explore panel and control scale', 'layout.explore-prose':'Floating Explore section notes', 'layout.free-nodes':'Free node placement', 'layout.edge-ports':'Explicit edge entry and exit', 'media.audio':'Audio conversations and device sounds',
    'media.spotlight':'Authored camera spotlights', 'flow.panel-visibility':'Step-specific panel visibility', 'media.shared-icons':'Shared colored state icons', 'media.branding':'Shared company logos and branding', 'flow.story-time':'Story time, step clocks and battery drain', 'content.deviceapp-freshness':'Device app report times and freshness from story time' };
  Object.keys(extraLabels).forEach(function(id){features[id]={label:extraLabels[id],since:baseline};});
  // Capabilities added after the baseline, with their first release.
  var released={
    'flow.imported-details':['Consumer-owned imported domain details','0.2.0'],
    'flow.live-status':['Live ticket status references','0.2.0'],
    'flow.missing-work':['Authored missing-work coverage markers','0.2.0'],
    'flow.missing-work-items':['Named missing-work items and consumer overrides','0.2.0'],
    'flow.ticket-availability':['Ticket-gated node and connection availability','0.2.0'],
    'flow.telemetry':['Telemetry signal bindings','0.2.0'],
    'flow.telemetry-merge':['Imported metrics bindings that merge with the provider','0.2.0'],
    'flow.telemetry-narrow':['Metric signals narrowed by an importing board','0.2.0'],
    'flow.telemetry-scoped-variables':['Telemetry variables scoped to an import or a node or connection','0.2.0'],
    'flow.trace-spans':['Trace spans declared on nodes and connections','0.2.0'],
    'flow.trace-scope':['Steps that inherit and narrow declared trace spans','0.2.0'],
    'layout.controls-scale':['Whole step-control sizing in both placements','0.2.0'],
    'layout.playback-position':['Play buttons above or beside steps','0.2.0'],
    'content.edge-json-contracts':['Edge JSON contracts and step replacements','0.2.0'],
    'content.contract-grids':['Contract blocks as grid tables (columns and cells)','0.2.0'],
    'media.node-styles':['Preset node styles','0.2.0'],
    'content.deviceapp-badges':['Optional and custom Device app tile badges','0.2.0'],
    'document.tab-views':['Legacy Tab-owned Views and section membership','0.2.0'],
    'document.section-views':['Section-owned Views and exact page identity','0.2.0'],
    'layout.grid-24':['24-column Standard panel layouts','0.2.0'],
    'layout.graph-frame':['Saved graph content framing','0.2.0'],
    'layout.explore-prose-placement':['Independent placement of Explore Section notes','0.2.0'],
    'layout.explore-controls-placement':['Independent placement of Explore step controls','0.2.0'],
    'layout.explore-panel-placement':['Independent placement of Explore panels','0.2.0'],
    'layout.inserted-floats':['Stable placement of inserted nodes','0.2.0'],
    'layout.cubic-curves':['Editable native cubic arrow routes','0.2.0'],
    'layout.edge-curves':['Editable smooth arrow curves','0.2.0'],
    'media.camera-siren':['Independent camera alarm siren','0.2.0'],
    'media.screen-playing':['Camera screen Playing mode for recorded-clip playback','0.2.0'],
    'media.screen-scene-override':['Camera screen scene changes per step','0.2.0'],
    'media.scene-raccoon-at-night':['Raccoon-at-night camera clip','0.2.0'],
    'media.residential-clips':['Driveway, garage and side-gate camera clips','0.2.0'],
    'layout.coin-positions':['Manually placed step circles','0.2.0'],
    'flow.step-ticket-filter':['Step ticket filters','0.2.0'],
    'flow.edge-ids':['Parallel connections between the same two nodes (from->to#id)','0.2.0'],
    'flow.step-edge-labels':['Step-level connection labels','0.2.0']
  };
  Object.keys(released).forEach(function(id){features[id]={label:released[id][0],since:released[id][1]};});
  // Panel capabilities come from their definitions at build time.
  // Non-panel capabilities and the release version remain owned here.
  function object(v){return !!v && typeof v==='object' && !Array.isArray(v);}
  function pageOf(raw){return object(raw) && object(raw.page) ? raw.page : raw;}
  function parseVersion(value){
    if(typeof value!=='string')return null;
    var m=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value);
    if(!m)return null;
    var pre=m[4] ? m[4].split('.') : [];
    if(pre.some(function(v){return /^\d+$/.test(v) && v.length>1 && v[0]==='0';}))return null;
    return {core:m.slice(1,4),pre:pre};
  }
  function numeric(a,b){return a.length!==b.length ? (a.length>b.length?1:-1) : a===b?0:a>b?1:-1;}
  function compare(a,b){
    a=parseVersion(a);b=parseVersion(b);if(!a || !b)return null;
    for(var i=0;i<3;i++){var n=numeric(a.core[i],b.core[i]);if(n)return n;}
    if(!a.pre.length || !b.pre.length)return a.pre.length===b.pre.length?0:a.pre.length?-1:1;
    for(var j=0;j<Math.max(a.pre.length,b.pre.length);j++){
      var x=a.pre[j],y=b.pre[j];if(x===y)continue;if(x==null)return -1;if(y==null)return 1;
      var xn=/^\d+$/.test(x),yn=/^\d+$/.test(y);
      if(xn && yn)return numeric(x,y);if(xn!==yn)return xn?-1:1;return x>y?1:-1;
    }
    return 0;
  }
  function detect(raw){
    var page=pageOf(raw),used=Object.create(null);
    function diagram(d){
      if(!object(d))return;
      function tracked(value){if(object(value) && (Array.isArray(value.missingWork) || value.missingWork===false))used['flow.missing-work-items']=true;if(object(value) && Object.prototype.hasOwnProperty.call(value,'trace'))used['flow.trace-spans']=true;if(object(value) && Object.prototype.hasOwnProperty.call(value,'telemetry')){used['flow.telemetry']=true;if(object(value.telemetry) && value.telemetry.extends===true)used['flow.telemetry-merge']=true;if(object(value.telemetry) && Object.prototype.hasOwnProperty.call(value.telemetry,'needsNarrow'))used['flow.telemetry-narrow']=true;if(object(value.telemetry) && Object.prototype.hasOwnProperty.call(value.telemetry,'variables'))used['flow.telemetry-scoped-variables']=true;if(object(value.telemetry) && object(value.telemetry.signals) && Object.keys(value.telemetry.signals).some(function(k){var sig=value.telemetry.signals[k];return object(sig) && (Object.prototype.hasOwnProperty.call(sig,'narrow') || Object.prototype.hasOwnProperty.call(sig,'needsNarrow'));}))used['flow.telemetry-narrow']=true;}if(object(value) && (value.missingWork===true || Array.isArray(value.missingWork) && value.missingWork.length>0)){used['flow.missing-work']=true;used['flow.live-status']=true;}if(object(value) && value.existsWhen==='tickets-done')used['flow.ticket-availability']=true;return object(value) && ['tickets','prs'].some(function(key){return Array.isArray(value[key]) && value[key].length;});}
      Object.values(d.nodes || {}).forEach(function(value){if(object(value) && (Array.isArray(value.missingWork) || value.missingWork===false))used['flow.missing-work-items']=true;if(object(value) && (value.missingWork===true || Array.isArray(value.missingWork) && value.missingWork.length>0)){used['flow.missing-work']=true;used['flow.live-status']=true;}});
      Object.values(d.nodes || {}).concat(Array.isArray(d.edges)?d.edges:[]).forEach(function(value){if(tracked(value))used['flow.live-status']=true;});
      (Array.isArray(d.topologyImports)?d.topologyImports:[]).forEach(function(imp){
        if(!object(imp))return;
        if(Object.prototype.hasOwnProperty.call(imp,'variables'))used['flow.telemetry-scoped-variables']=true;
        ['nodeTracking','edgeTracking'].forEach(function(field){
          if(object(imp[field]))Object.values(imp[field]).forEach(function(value){if(tracked(value))used['flow.live-status']=true;});
        });
      });
      if(d.graphFrame!=null)used['layout.graph-frame']=true;
      if(d.brand)used['media.branding']=true;
      function icons(value,inStep){
        if(!value || typeof value!=='object')return;
        Object.keys(value).forEach(function(key){
          if(key==='icon' && typeof value[key]==='string' && (inStep || sharedIconIds.indexOf(value[key])>=0))used['media.shared-icons']=true;
          else if(value[key] && typeof value[key]==='object')icons(value[key],inStep || key==='steps');
        });
      }
      icons(d,false);
      if((Array.isArray(d.floats)?d.floats:[]).some(function(f){return f && (f.x!=null || f.y!=null);}))used['layout.free-nodes']=true;
      if((Array.isArray(d.floats)?d.floats:[]).some(function(f){return f && f.noSpread===true;}))used['layout.inserted-floats']=true;
      if((Array.isArray(d.edges)?d.edges:[]).some(function(e){return e && (e.fromPort!=null || e.toPort!=null);}))used['layout.edge-ports']=true;
      if((Array.isArray(d.edges)?d.edges:[]).some(function(e){return e && Array.isArray(e.curveControls) && e.curveControls.length;}))used['layout.cubic-curves']=true;
      if((Array.isArray(d.edges)?d.edges:[]).some(function(e){return e && Array.isArray(e.curvePoints) && e.curvePoints.length;}))used['layout.edge-curves']=true;
      if(Object.values(d.nodes || {}).some(function(n){return n && n.handoff;}))used['flow.handoff']=true;
      if(Object.values(d.nodes || {}).some(function(n){return n && n.handoff && n.handoff.localSection!=null;}))used['flow.local-handoff']=true;
      if(Object.values(d.nodes || {}).some(function(n){return n && n.detail;}))used['flow.drilldown']=true;
      if((Array.isArray(d.topologyImports)?d.topologyImports:[]).some(function(imp){return imp && Object.prototype.hasOwnProperty.call(imp,'nodeDetails');})){used['flow.imported-details']=true;used['flow.drilldown']=true;}
      (Array.isArray(d.panels)?d.panels:[]).forEach(function(p){
        if(!p || typeof p.type!=='string')return;
        used['panel.'+p.type]=true;
        if(p.brand && (p.type!=='phone' || p.brand.logoImage || p.brand.icon))used['media.branding']=true;
        if(p.visible!=null)used['flow.panel-visibility']=true;
        if(p.type==='deviceapp'){
          var notify=function(v){return object(v) && (Object.prototype.hasOwnProperty.call(v,'notify') || Object.prototype.hasOwnProperty.call(v,'clear'));};
          var navigation=function(v){return object(v) && (Object.prototype.hasOwnProperty.call(v,'phoneScreen') ||
            (Array.isArray(p.fields)?p.fields:[]).some(function(f){return f && object(v[f.id]) && Object.prototype.hasOwnProperty.call(v[f.id],'visible');}));};
          var hasBadge=function(v){return object(v) && ['badgeMode','badgeText','badgeColor'].some(function(key){return Object.prototype.hasOwnProperty.call(v,key);});};
          var badges=function(v){return object(v) && (Array.isArray(p.fields)?p.fields:[]).some(function(f){return f && hasBadge(v[f.id]);});};
          if((Array.isArray(p.fields)?p.fields:[]).some(hasBadge) || badges(p.initial) ||
            (Array.isArray(d.steps)?d.steps:[]).some(function(s){var patches=s && (s.panels || s.patch);return object(patches) && badges(patches[p.id]);}))used['content.deviceapp-badges']=true;
          var reported=function(v){return object(v) && (Array.isArray(p.fields)?p.fields:[]).some(function(f){return f && object(v[f.id]) && Object.prototype.hasOwnProperty.call(v[f.id],'reportedAt');});};
          if((Array.isArray(p.fields)?p.fields:[]).some(function(f){return f && f.freshness!=null;}) || reported(p.initial) ||
            (Array.isArray(d.steps)?d.steps:[]).some(function(s){var patches=s && (s.panels || s.patch);return object(patches) && reported(patches[p.id]);}))used['content.deviceapp-freshness']=true;
          if(navigation(p.initial) || (Array.isArray(d.steps)?d.steps:[]).some(function(s){var patches=s && (s.panels || s.patch);return object(patches) && navigation(patches[p.id]);}))used['content.deviceapp-navigation']=true;
          if(p.showSources!=null || !Array.isArray(p.sources) || !p.sources.length || notify(p.initial) ||
            (Array.isArray(d.steps)?d.steps:[]).some(function(s){var patches=s && (s.panels || s.patch);return object(patches) && notify(patches[p.id]);}))used['content.deviceapp']=true;
        }
        if(['homemap','screen','security','phone'].indexOf(p.type)<0)return;
        var camera=p.type==='screen' || p.type==='security';
        if(camera && ['driveway-arrival','garage-opening','side-gate'].indexOf(p.scene)>=0)used['media.residential-clips']=true;
        if(camera && p.scene==='raccoon-at-night')used['media.scene-raccoon-at-night']=true;
        function endpoint(value){
          if(!object(value))return;
          if(object(value.audio) && Object.keys(value.audio).length)used['media.audio']=true;
          if(value.spotlight && value.spotlight!=='off')used['media.spotlight']=true;
          if(!camera)return;
          if(value.siren==='on' || value.siren==='off')used['media.camera-siren']=true;
          // Security already carried state scenes; only the new clip is new there.
          if(['driveway-arrival','garage-opening','side-gate'].indexOf(value.scene)>=0)used['media.residential-clips']=true;
          if(value.scene==='raccoon-at-night')used['media.scene-raccoon-at-night']=true;
          if(p.type!=='screen')return;
          if(value.mode==='playing')used['media.screen-playing']=true;
          if(Object.prototype.hasOwnProperty.call(value,'scene') && (value.scene===null || typeof value.scene==='string'))
            used['media.screen-scene-override']=true;
        }
        function patch(value){
          if(!object(value))return;
          if(p.type==='homemap'){
            (Array.isArray(p.devices)?p.devices:[]).concat(Array.isArray(p.subjects)?p.subjects:[])
              .forEach(function(item){if(item && Object.prototype.hasOwnProperty.call(value,item.id))endpoint(value[item.id]);});
          }else{endpoint(value);endpoint(value.enterOnce);}
        }
        patch(p.initial);
        (Array.isArray(d.steps)?d.steps:[]).forEach(function(s){
          var patches=s && (object(s.panels)?s.panels:s.patch);
          if(object(patches) && Object.prototype.hasOwnProperty.call(patches,p.id))patch(patches[p.id]);
        });
      });
      if((Array.isArray(d.edges)?d.edges:[]).some(function(e){return e && e.contract!=null;}) || (Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && s.contracts!=null;}))used['content.edge-json-contracts']=true;
      if(d.storyTime!=null)used['flow.story-time']=true;
      (Array.isArray(d.panels)?d.panels:[]).forEach(function(p){
        if(!p || p.type!=='battery')return;
        if((Array.isArray(d.steps)?d.steps:[]).some(function(s){var patches=s && (object(s.panels)?s.panels:s.patch);return object(patches) && object(patches[p.id]) && Object.prototype.hasOwnProperty.call(patches[p.id],'drain');}))used['flow.story-time']=true;
      });
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && s.color!=null;}))used['flow.step-colors']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && object(s.coinOffsets) && Object.keys(s.coinOffsets).length;}))used['layout.coin-positions']=true;
      if(object(d.nodes) && Object.keys(d.nodes).some(function(id){return object(d.nodes[id]) && d.nodes[id].style!=null;}))used['media.node-styles']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && s.panelVisibility!=null;}))used['flow.panel-visibility']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return object(s) && Object.prototype.hasOwnProperty.call(s,'traceScope');}))used['flow.trace-scope']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return object(s) && Object.prototype.hasOwnProperty.call(s,'ticketFilter');}))used['flow.step-ticket-filter']=true;
      if(Array.isArray(d.paths) && d.paths.length)used['flow.alternates']=true;
      if((Array.isArray(d.edges)?d.edges:[]).some(function(e){return object(e) && e.id!=null;}))used['flow.edge-ids']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && object(s.edgeLabels) && Object.keys(s.edgeLabels).length;}))used['flow.step-edge-labels']=true;
      if((Array.isArray(d.steps)?d.steps:[]).some(function(s){return s && object(s.failures) && Object.keys(s.failures).length;}))used['flow.failures']=true;
      if(d.sectionLayout)used['layout.arranged']=true;
      if([d].concat(Array.isArray(d.layouts)?d.layouts:[]).some(function(v){return v && object(v.sectionLayout) && v.sectionLayout.columns===24;}))used['layout.grid-24']=true;
      if(Array.isArray(d.layouts) && d.layouts.length){
        used['layout.named']=true;
        if(d.layouts.some(function(v){return v && Array.isArray(v.steps);}))used['layout.step-subsets']=true;
        if(d.layouts.some(function(v){return v && Array.isArray(v.paths);}))used['layout.path-subsets']=true;
        if(d.layouts.some(function(v){return v && v.presentation==='explore';}))used['layout.explore']=true;
        if(d.layouts.some(function(v){return v && ['above','beside'].indexOf(v.playbackPosition)>=0;}))used['layout.playback-position']=true;
        if(d.layouts.some(function(v){return v && v.exploreLayout!=null;}))used['layout.explore-defaults']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && v.exploreLayout.overlayScale!=null;}))used['layout.explore-scale']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && v.exploreLayout.controlsScale!=null;}))used['layout.controls-scale']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && (v.exploreLayout.prosePlacement==='canvas' || v.exploreLayout.controlsPlacement==='canvas' || v.exploreLayout.panelPlacement==='canvas' || v.exploreLayout.canvas!=null);}))used['layout.explore-canvas']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && Array.isArray(v.exploreLayout.panelPlacements) && v.exploreLayout.panelPlacements.length;}))used['layout.explore-panel-placement']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && v.exploreLayout.prosePlacement!=null;}))used['layout.explore-prose-placement']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && (v.exploreLayout.controlsPlacement!=null || object(v.exploreLayout.canvas) && v.exploreLayout.canvas.controls!=null);}))used['layout.explore-controls-placement']=true;
        if(d.layouts.some(function(v){return v && object(v.exploreLayout) && v.exploreLayout.prose!=null;}))used['layout.explore-prose']=true;
      }
    }
    function contracts(s){
      if(!object(s))return;
      if(Array.isArray(s.views)){used['document.section-views']=true;if(s.views.some(function(v){return v && v.presentation==='explore';}))used['layout.explore']=true;}
      if(Array.isArray(s.contracts) && s.contracts.length || object(s.contract) && s.contract.span!=null)used['content.contracts']=true;
      [s.contract].concat(Array.isArray(s.contracts)?s.contracts:[]).forEach(function(ct){
        if(object(ct) && Array.isArray(ct.wires) && ct.wires.length)used['content.wire-contracts']=true;
        if(object(ct) && Array.isArray(ct.columns))used['content.contract-grids']=true;
      });
      var prose=typeof s.text==='string'?s.text.length>0:Array.isArray(s.text) && s.text.some(function(text){return typeof text==='string' && text.length>0;});
      if((prose || Array.isArray(s.bullets) && s.bullets.length) && s.diagram && Array.isArray(s.diagram.layouts) &&
        s.diagram.layouts.some(function(v){return v && v.presentation==='explore';}))used['layout.explore-prose']=true;
    }
    function views(owner){if(!object(owner) || !Array.isArray(owner.views))return;used['document.tab-views']=true;if(owner.views.some(function(view){return view && view.presentation==='explore';}))used['layout.explore']=true;}
    if(!object(page))return [];
    if(Object.prototype.hasOwnProperty.call(page,'tracking'))used['flow.live-status']=true;
    if(object(page.tracking) && Object.prototype.hasOwnProperty.call(page.tracking,'telemetry'))used['flow.telemetry']=true;
    views(page);
    if(page.nodes && page.rows)diagram(page);
    var blocks=page.blocks || page.sections;
    (Array.isArray(blocks)?blocks:[]).forEach(function(b){
      if(!object(b))return;
      if(b.id!=null || b.detailOnly)used['flow.drilldown']=true;
      diagram(b.diagram);contracts(b);
      (Array.isArray(b.tabs)?b.tabs:[]).forEach(function(t){
        views(t);
        (t && Array.isArray(t.sections)?t.sections:[]).forEach(function(s){if(s && (s.id!=null || s.detailOnly))used['flow.drilldown']=true;diagram(s && s.diagram);contracts(s);});
      });
    });
    return Object.keys(used).sort();
  }
  function metadataWarnings(raw){
    var p=pageOf(raw),m=p && p.flowview,out=[];
    if(m==null)return out;
    if(!object(m))return ['page.flowview: expected {authoredWith?, minVersion?, features?}'];
    ['authoredWith','minVersion'].forEach(function(k){if(m[k]!=null && !parseVersion(m[k]))out.push('page.flowview.'+k+': expected a semantic version such as 1.2.3');});
    if(m.features!=null && (!Array.isArray(m.features) || m.features.some(function(id){return typeof id!=='string' || !/^[a-z][a-z0-9.-]*$/.test(id);})))
      out.push('page.flowview.features: expected feature IDs such as panel.homemap');
    return out;
  }
  function check(raw,runtime){
    runtime=runtime || {version:version,contract:contract,features:features};
    var p=pageOf(raw),m=p && object(p.flowview)?p.flowview:{},issues=metadataWarnings(raw);
    var required=detect(raw);
    (Array.isArray(m.features)?m.features:[]).forEach(function(id){if(typeof id==='string' && required.indexOf(id)<0)required.push(id);});
    var supported=runtime.features || {},missing=required.filter(function(id){return !Object.prototype.hasOwnProperty.call(supported,id);});
    var minimum=parseVersion(m.minVersion)?m.minVersion:null;
    required.forEach(function(id){var f=features[id];if(f && (!minimum || compare(f.since,minimum)>0))minimum=f.since;});
    var tooOld=minimum!=null && compare(runtime.version,minimum)<0;
    var schemaMismatch=p && p.contract!=null && String(p.contract).split('.')[0]!==runtime.contract;
    var labels=missing.map(function(id){return features[id]?features[id].label:id;});
    var messages=[];
    if(schemaMismatch)messages.push('This diagram uses spec contract '+String(p.contract)+'. This viewer supports contract '+runtime.contract+'. Upgrade Flowview before relying on this diagram.');
    if(tooOld)messages.push('This diagram requires Flowview '+minimum+' or newer. This viewer uses '+runtime.version+'. Some features may be unavailable or displayed incorrectly until Flowview is upgraded.');
    if(labels.length)messages.push('Unavailable features: '+labels.join(', ')+'. Upgrade the installed Flowview renderer for the complete diagram.');
    if(issues.length)messages.push('The diagram has invalid compatibility metadata; compatibility cannot be confirmed. '+issues.join(' '));
    return {runtimeVersion:runtime.version,minVersion:minimum,missingFeatures:missing,messages:messages,
      status:schemaMismatch?'unsupported':messages.length?'partial':p && p.flowview?'compatible':'unversioned'};
  }
  function stamp(raw,effective){
    var copy=JSON.parse(JSON.stringify(raw)),p=pageOf(copy);
    if(!object(p) || metadataWarnings(copy).length)return copy;
    if(p.nodes && p.rows){copy={page:{sections:[{diagram:p}]}};p=copy.page;}
    var m=object(p.flowview)?p.flowview:{},required=detect(copy);
    // A frozen provider closure contributes capability evidence, never topology
    // or metadata values. The returned document stays authored source.
    if(effective)detect(effective).forEach(function(id){if(required.indexOf(id)<0)required.push(id);});
    (m.features || []).forEach(function(id){if(required.indexOf(id)<0)required.push(id);});
    var minimum=m.minVersion || baseline;
    required.forEach(function(id){var f=features[id];if(f && compare(f.since,minimum)>0)minimum=f.since;});
    p.flowview=Object.assign(Object.create(null),m,{authoredWith:version,minVersion:minimum,features:required.sort()});
    if(p.contract==null)p.contract=contract;
    return copy;
  }
  function stampText(text,effective){
    try{
      var raw=JSON.parse(text,function(key,value){
        if(typeof value==='number' && !Number.isFinite(value))throw new Error('Preserve overflowing numeric input.');
        return value;
      });
      return JSON.stringify(stamp(raw,effective),null,2).replace(/</g,'\\u003c');
    }
    catch(ex){return text;} // Saving unfinished JSON must remain possible.
  }
  return {version:version,contract:contract,features:features,compare:compare,detect:detect,
    metadataWarnings:metadataWarnings,check:check,stamp:stamp,stampText:stampText};
})();
