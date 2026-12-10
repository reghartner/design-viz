/* Workbench contract reference and editor/welcome wiring. */

var CONTRACT = [
  'You are generating a Flowspec page: one JSON document that renders as a',
  'technical-documentation page of animated data-flow diagrams and guided',
  'click-throughs. Emit ONLY JSON matching this shape — no HTML, no coordinates,',
  'no pixel values, no styling.',
  'Save/Export adds page.flowview with authoredWith, minVersion, and feature IDs.',
  'For agent output, stamp with tools/compatibility.js --stamp before publishing.',
  'Preserve declared requirements; the authoring version alone is not a minimum.',
  '',
  '{',
  '  "page": {',
  '    "title": "<page title>",',
  '    "skin": "pastel",                      // pastel (default)|aurora|blueprint|terminal|rose|lavender|lilac',
  '    "protocols": {                         // optional: add new edge kinds',
  '      "<kind>": {"label": "<legend label>", "color": "#RRGGBB"}',
  '    },',
  '    "lanes": {                             // optional: step lane pills',
  '      "<LANE>": {"color": "#RRGGBB", "label": "<pill text>"}',
  '    },',
  '    "blocks": [                            // ordered page content',
  '      { <section> },                       // a plain section, or:',
  '      { "tabs": [ {"label": "<tab name>", "sections": [ <section>, ... ]} ] }',
  '    ]',
  '  }',
  '}',
  '',
  'A <section> is one accent-colored bounding box:',
  '{',
  '  "heading": "<section heading>",',
  '  "accent": "green",                 // green|blue|violet|amber|pink|cyan|red|slate or "#RRGGBB"',
  '  "source": "<permalink URL>",       // optional: "source" chip beside the heading',
  '  "text": ["<paragraph>", ...],      // optional prose above the diagram',
  '  "bullets": ["<point>", {"text":"<point>", "sub":[], "revealAt":1, "hideAt":3}],',
  '                                      // optional nested bullets + zero-based step reveals',
  '  "contract": {                      // optional "on the wire" message-contract card',
  '    "title": "<card title>", "source": "<permalink URL>",',
  '    "fields": [{"k":"<field>", "v":"<sample value>", "g":"<gloss>",',
  '                "hot": true, "delta":"added|removed|changed",',
  '                "revealAt":1, "hideAt":3,',
  '                "link": "<permalink URL>"}],    // per-field source arrow',
  '    "note": "<footer note>"',
  '  },',
  '  "diagram": {',
  '    "view": "ambient",               // "ambient" (toggle to step) | "step" (opens as',
  '                                     // click-through) | "ambient-only" (no toggle)',
  '    "autoplay": false,               // optional; true = advance every 3s on step entry',
  '    "followActive": true,            // optional; false = keep camera fixed until Resume follow',
  '    "brand": {"app":"<company/app name>", "icon":"house", "accent":"#318585"}, // optional shared panel brand',
  '    "nodes":  {"<id>": {"title":"<name>", "sub":"<one-line detail>",',
  '                        "icon":"<icon>", "tint":"<tint>", "style":"<node style>", // style optional: preset card colors',
  '                        "image":"data:image/png;base64,...", "alt":"<description>", // optional embedded raster node',
  '                        "group":"<groupId>",          // optional: containment boundary',
  '                        "link":"<permalink URL>"}},   // optional: clickable arrow on the card',
  '    "groups": {"<groupId>": {"title":"<boundary title>", "icon":"<icon>"}}, // optional icon; dashed box around members',
  '    "rows":   [["<id>", "<id>", ...],           // row 1, left-to-right',
  '               ["<id>", ["<id>","<id>"], ...]], // row 2, left-to-right; nested array = stack',
  '    "floats": [{"id":"<id>", "side":"above"}],  // branch nodes (auth, signing)',
  '                // optional x/y pin a float center in diagram units; row nodes keep their grid layout',
  '    "edges":  [{"from":"<id>", "to":"<id>", "kind":"https|int|mqtt",',
  '                "ret":false, "label":"<short label>", "revealAt":1, "hideAt":3}],',
  '                // optional fromPort/toPort: {"side":"right","offset":0.5}; top/right/bottom/left, offset 0–1',
  '    "storyTime": {"start":"2026-09-24T22:30", "clock":"12h", "date":"short"},',
  '                // optional story clock: first ask the span (start, end or duration); steps set "time" and every',
  '                // phone/deviceapp/appscreens clock+date and battery drain follow it',
  '    "deviceDefaults": {"battery":{"drainPerHour":0.5, "chargePerHour":12}}, // rates from the source/user;',
  '                // omitted rates use built-in 1/20 PLACEHOLDERS (not device facts) - label them as estimates on the page',
  '    "panels": [                              // optional synchronized inspector panels',
  '                // any panel accepts visible:false to start hidden in step mode',
  '      {"id":"copies", "type":"replicas", "replicas":[{"id":"remote","label":"Remote"}]}',
  '                                     // patch reference:{series,position} and replicas:{remote:{series,position,status,lagMs}}; same-sequence comparisons only',
  '      {"id":"inside", "type":"trace", "spans":[{"id":"request","service":"api","name":"handle","startMs":0,"ms":100}]}',
  '                                     // patch {"selected":"request"}; inclusive / union of direct children / uncovered wall time (not CPU)',
  '      {"id":"data", "type":"table", "columns":[{"id":"key","label":"Field"},{"id":"value","label":"Value"}]}',
  '                                     // patch {"rows":[{"id":"r","cells":{"key":"status","value":"ready"},"status":"changed"}]}',
  '      {"id":"gate", "type":"checks", "checks":[{"id":"auth","label":"Authorized"}]}',
  '                                     // patch {"results":{"auth":{"status":"pass","detail":"scope present"}}}; authored outcomes only',
  '      {"id":"limits", "type":"budget", "metrics":[{"id":"ram","label":"Memory","unit":"KiB","max":64,"warn":48}]}',
  '                                     // patch {"values":{"ram":52}}; missing/null = NO DATA; rows/results/values replace wholesale',
  '      {"id":"trace", "type":"waterfall", "spans":[{"id":"a","label":"request","ms":100,"startMs":0}]}',
  '                                     // startMs preserves concurrent offsets; total is elapsed extent, not summed nested time',
  '      {"id":"<pid>", "type":"state", "title":"...", "states":["OFF","BOOT"], "initial":{"state":"OFF"}},',
  '      {"id":"<pid>", "type":"leds",  "title":"...", "leds":[{"id":"radio","label":"RADIO"}], "initial":{"radio":"on"}},',
  '      {"id":"<pid>", "type":"gauge", "title":"...", "unit":"mA", "max":400, "initial":{"value":2}},',
  '      {"id":"<pid>", "type":"log",   "title":"...", "tags":{"NET":"#38E1FF"}},',
  '      {"id":"<pid>", "type":"screen","title":"...", "scene":"person-at-door-night", "initial":{"mode":"off"}},',
  '      {"id":"<pid>", "type":"queue", "title":"...", "initial":{"state":"empty"}},  // mailbox: patch',
  '                                     // {"state":"enqueue|held|dequeue|empty", "label":"<msg>",',
  '                                     //  "from":"<arrival ctx>", "to":"<departure ctx>", "reason":"<waiting-on line>"}',
  '      {"id":"<pid>", "type":"inflight", "title":"...",',
  '       "lanes":[{"id":"a","label":"plan upload"}]} // patch {"start":[{"lane":"a","label":"seq 4182"}],',
  '                                     //        "end":["a"], "mark":[{"lane":"a","state":"ok|retry|failed"}]}',
  '      {"id":"<pid>", "type":"timeline", "title":"...", "span":"6h",',
  '       "cadence":{"every":"30m","label":"heartbeat"}, "initial":{"now":"0m"}}',
  '                                     // wall-clock axis; steps patch {"now":"2h"} and',
  '                                     // {"events":[{"at":"1h30m","label":"...","kind":"ok|alert|info"}]} (append)',
  '      {"id":"<pid>", "type":"phone", "title":"...", "initial":{"clock":"9:41"}} // omit clock/date with storyTime',
  '                                     // patch {"notify":{"app":"Homestead","title":"...","text":"..."}}',
  '                                     // or {"notify":[...]} (accumulates newest first); {"clear":true} dismisses all',
  '      {"id":"<pid>", "type":"battery", "title":"...", "low":20, "crit":10, "initial":{"charge":80}}',
  '                                     // with storyTime it drains per story hour (charges while trend "charging");',
  '                                     // patch {"drain":1} for a one-time cost; {"charge":62} anchors a known reading',
  '      {"id":"app", "type":"deviceapp", "device":"Front door doorbell",',
  '       "fields":[{"id":"battery","label":"Battery","kind":"battery"}],',
  '       "initial":{"battery":{"value":68,"status":"ready"}}}',
  '                                     // patch {"battery":{"status":"stale"}} keeps the last value;',
  '                                     // with storyTime, patch {"battery":{"value":41,"reportedAt":"now"}} on the step that delivers',
  '                                     // a report; the card then shows "Updated 5 min ago" etc. by itself - never hand-write freshness',
  '                                     // in detail (detail overrides it). reportedAt: now | -15m | 06:05 | 2026-09-25T06:05;',
  '                                     // field "freshness":"absolute" shows "Last report 6:05 PM", "off" disables it',
  '                                     // patch {"notify":{"app":"Homestead","title":"Doorbell pressed"}}; {"clear":true} dismisses notifications only',
  '                                     // sources and per-field source mappings are optional; showSources:false hides their map and badges',
  '                                     // status: unknown/loading/ready/stale/error; source override allowed',
  '    ],',
  '    "steps":  [{"edge":"<from>-><to>", "text":"<caption>", "lane":"<LANE>",',
  '                "link":"<permalink URL>",',
  '                "time":"+45m",               // story time: +45m | 06:50 (next 6:50) | 2026-09-25T06:50; omit to keep',
  '                "nodes":["<id>"],            // light nodes directly (edgeless steps allowed)',
  '                "panelVisibility":{"<pid>":true}, // whole panel Show/Hide; omission inherits along this path',
  '                "panels":{"<pid>": {"state":"BOOT", "mode":"live", "value":320,',
  '                                    "log":[{"tag":"DEV","text":"<line>"}]}}},',
  '               {"edges":["<a>-><b>", "<a>-><c>"], "text":"<caption>"}]',
  '  }',
  '}',
  '',
  'Rules:',
  '- Section text, bullets, step captions and contract notes/glosses support',
  '  `inline code` and triple-backtick fenced code blocks. Code stays literal.',
  '  Use actual newlines in text fields, \\n in JSON. Keep node/panel labels plain.',
  '- ONE diagram spec always yields BOTH flavors: the ambient animated view and',
  '  the guided step click-through. steps drives the numbered coins, the ambient',
  '  packet schedule, and the click-through playback (lit hops + caption from',
  '  text). You never author them separately.',
  '- Every rows array is visual LEFT-TO-RIGHT order. The engine computes',
  '  positions from that order. Each row retains its horizontal order when',
  '  other rows are added, moved, or removed.',
  '- Put a long sequence on two rows (3-5 slots per row). A nested array inside',
  '  a row is a stack: one column of fan-out targets. Two nodes with the same',
  '  "group" get a dashed containment boundary (a device with two chips) — put',
  '  group members in one stack column; an edge between stack members draws as',
  '  a vertical interconnect.',
  '- A branch service (auth, signing) goes in floats, not rows.',
  '- kind is the PROTOCOL of the hop. "ret": true marks a response/ack — drawn',
  '  as a fine dash in the protocol color. New protocols: declare in page.protocols.',
  '- Carry source permalinks from the design doc: section.source, nodes.<id>.link,',
  '  steps[n].link. Every rendered element should trace back to its source; all',
  '  three are optional and cost nothing visually when absent.',
  '- steps number the hops in narrative order; use edges:[...] when hops happen',
  '  together (a fan-out, a round trip) — their packets fire in order, staggered.',
  '  A step may be EDGELESS: give it nodes:[...] and/or panels patches instead',
  '  (a device booting, a state change with no message).',
  '- Optional steps[n].failures maps existing edge keys to "dropped" or "blocked".',
  '  Example: failures:{"broker->device":"dropped"}. Dropped means an attempted',
  '  send never arrived; blocked means not sent. A static break remains when',
  '  motion is reduced. Failed hops focus the sender and suppress delivery',
  '  packets; other successful hops still work. Effects apply only to this step.',
  '  Use only for established non-delivery, not a received request with an error.',
  '- Optional step.color: #RGB or #RRGGBB colors that step circle/coin only.',
  '  Repeat on adjacent steps for phases; omit for default colors. Never carries.',
  '- step.coinOffsets {"a->b":{dx,dy}} is set by dragging step circles in the',
  '  Workbench. Keep it when rewriting a step; do not invent offsets.',
  '- Parallel connections: the first connection between two nodes has no id and',
  '  stays "from->to". A later connection with the same from/to adds "id"',
  '  ([A-Za-z0-9_-]+, unique on the pair), named "from->to#id" in step edge,',
  '  edges, failures, coinOffsets, edgeLabels, contracts, packets and',
  '  traceScope.skip. Stamping records flow.edge-ids.',
  '- Optional step.edgeLabels {"from->to":"name"} renames a connection this step',
  '  lights (its edge, edges or failures keys) for this step only;',
  '  other steps keep the connection label. Other keys and blank names warn.',
  '- Optional diagram.paths: [{id, label, color, steps:[step IDs]}]. First path is',
  '  the default; steps becomes a shared registry. Reuse IDs for the shared prefix,',
  '  then reference different outcome steps. Path chips sit left of aligned step',
  '  rows beneath playback controls. Shared steps before the fork appear as',
  '  clickable 35%-opacity shadows; columns after the path ends stay blank.',
  '  The colored branch begins at the first differing step, after all shared steps.',
  '  Each path has its own playback ending and folded panel state.',
  '  Example: happy=[accept,auth,queue,deliver,ack], drop=[accept,auth,queue,lost].',
  '  Path IDs must be unique; each path needs existing, non-repeated step IDs.',
  '- Optional diagram.sectionLayout declares columns:24 and default/backstage/confluence tile arrays.',
  '- Explore panelPlacements [{panel,placement}] selects floating or canvas per named panel. Missing panel overrides use legacy panelPlacement: floating (default) or canvas. Mixed placement keeps floating panels viewport anchored; Fit reserves them. canvas.panels [{panel,x,y,w,h}] and canvas.prose {x,y,w,h} store separate graph-unit rectangles from the SVG upper-left, finite within ±10000 with positive w/h. They pan and scale with the diagram. exploreLayout.controlsPlacement floating (default, viewport pinned) or canvas independently places step controls in Explore; exploreLayout.controls retains the floating viewport-fraction rectangle and exploreLayout.canvas.controls stores the separate graph rectangle. Canvas step controls pan, zoom, move and resize with the diagram; Fit includes them without reserving an overlay. Their handles appear on selection. Preserve both arrangements through toggles. Legacy canvas.controlsScale (0.5–1.25) remains a floating-playback fallback. New exploreLayout.controlsScale (0.5–1.25), edited in Panels → Step controls, scales all step-control content; Panels → Floating panels edits overlayScale independently. Standard authoring keeps stacked sections, grid panels and grid step controls, ignoring Explore placement and rectangles while preserving them for return to Explore. Standard grid readers honor caption direction and explicit size. Section notes independently use prosePlacement floating or canvas; omitted values initially inherit legacy panelPlacement. Preserve this initial notes placement explicitly before changing panel/default placement. Explore notes use 18px logical text, captions 16px and path/transport labels 13px. exploreLayout.textScale.prose sets the Section notes 0.75–1.75 text multiplier (default 1), editable through Inspect Text size (%). Legacy textScale.controls remains supported as saved typography, multiplied by controlsScale; there is no step-control Text size inspector. Frame resizing and overlayScale preserve these logical sizes; canvas objects follow diagram zoom. Resize their own rectangle. Notes visibility remains in prose.hidden. Fit includes visible canvas objects. The Panels menu labels every named panel placement; Default placement changes only the fallback.',
  '- Explore view defaults: exploreLayout.panels [{panel,x,y,w,h,stacked?}] and controls {x,y,w,h} use viewport fractions. Panel dimensions and control height are at 100% content size; control width retains its span. steps.textPosition is below (default), above, left or right. Path tracks scroll on overflow. overlayScale (0.5–1.25) sizes floating panels; controlsScale independently sizes playback content. Saved legacy control sizing remains the fallback until explicitly changed. With no scale or saved panel/prose/controls geometry, pristine layouts use 1 below 800px, 0.8 from 800px through 1280px, then respond to 1 at 1440px; saved geometry without a scale uses 1. camera {zoom,x,y} saves scale (0.15–4) and SVG-relative center. Workbench gestures save defaults with Undo; reader moves stay temporary.',
  '- View → Arrange selected section → Visible elements saves section arrangement visibility with Undo/Redo. It uses the diagram sectionLayout tile hidden flag. Panels, prose and controls stay available. Readers cannot temporarily reveal an authored hidden diagram.',
  '- Explore section text/bullets share one independently placed Section notes window; keep the diagram as the full canvas. Optional exploreLayout.prose saves x/y/w/h viewport fractions together plus stacked and hidden booleans; hidden may stand alone. Notes ignore overlayScale and retain step reveals. Both placements use 18px logical notes text across desktop widths, multiplied by textScale.prose. textScale.controls independently sizes caption, path and transport text. Notes headings share the notes scale; section headings, View navigation and widget typography retain their own sizing. New canvas notes start at a wider content-sized rectangle and keep fitting on browser resize until moved, resized, or authored. Saved rectangles keep their dimensions. Canvas notes scale with diagram zoom, so manual zoom-out makes the text smaller. Standard restores normal prose collapse. Visible elements saves notes visibility; window Hide stays temporary.',
  '- Tabs contain sections. Sections own content and views:[{id,name,presentation,layout?}]. Each View renders exactly its owning section; Standard and full Explore replace the main content area. View IDs are local to the section; links use section + View. section.defaultView chooses its default; tab/page.opening is {section,view}. diagram.layouts holds arrangements; View presentation is authoritative. Detail domains stay drilldown-only. New documents must not use tab/page.views or View membership lists. See docs/tab-views.md.',
  '- Optional diagram.layouts: [{id,name,sectionLayout,paths?,steps?,presentation?,exploreLayout?,pathLabelWidth?,playbackPosition?}] provides section arrangements referenced by View members; legacy files also use their presentation. playbackPosition is auto (default), above or beside: places play buttons relative to steps in Standard and Explore, independently of captions and window placement. pathLabelWidth is 160–360 logical pixels (default 230) shared by matrix and timeline path labels in Standard and Explore. Labels wrap to two lines; select the step controls to edit their arrangement width in Inspect.',
  '  presentation is standard (default) or explore, shared by all host profiles.',
  '  controlsPlacement and its rectangles are Explore-only. Effective canonical View presentation overrides the arrangement legacy presentation flag: Standard always uses its sectionLayout grid controls and preserves Explore placement unchanged, so switching Views never rewrites layout or content.',
  '  Explore uses a full-height graph and independently placed panels. Steps default to Floating (viewport pinned); each section arrangement can place them On canvas.',
  '  Optional paths:[IDs] hides entire alternate paths in that view; omit for all.',
  '  Optional steps:[IDs] filters playback stops, while skipped states still apply.',
  '  Views share the same step definitions, paths and panels; defaultLayout picks',
  '  the opening ID. Tile hidden:true hides only that view’s diagram or panel.',
  '  Each tile uses integer x/y/w/h on 24 columns (unmarked layouts use legacy 12), h 3–40; panel names a panel ID;',
  '  controls:"steps" identifies playback controls; attachTo:"diagram" or',
  '  attachTo:"panel:<homemap ID>" couples them to that tile; omit for detached.',
  '  Optimize preserves hidden tiles and coupling. Omit both',
  '  panel and controls for the diagram. Arrange section authors layouts; Preview',
  '  and Optimize layout select the host profile. See docs/section-layouts.md.',
  '- Panels never add Views or change the opening View. Author named arrangements and explicit View members for alternate presentations. See docs/panel-view-migration.md for older focus diagrams.',
  '- homemap panels declare devices:[{id,kind,label,x,y}], subjects:[{id,label,x,y}],',
  '  optional rooms:[{label,x,y,w,h}], and initial state in a 320x180 map frame.',
  '  A room with kind:"outdoor" draws grounds beneath the house; indoor objects',
  '  do not tint the grounds. outline:{w,h,x,y} sizes/positions the house only;',
  '  omitted x/y center each axis. Rooms/devices keep their own coordinates.',
  '  For a wall door use an entry device with display:"door". x/y is the hinge,',
  '  facing the closed leaf direction (clockwise degrees from +x, default 0),',
  '  doorWidth its length (8–48, default 24), doorSwing its opening angle',
  '  (signed 15–135 degrees, default +90 clockwise). Patch its ID open/closed/',
  '  alert; alert stays closed. Doors do not simulate collision or occlusion.',
  '  Device states use visual cues instead of chips. Subject labels are hidden',
  '  by default; set showSubjectLabels:true on the panel to display them.',
  '  Device kinds: camera, entry, sensor, hub. Patch device IDs with states and',
  '  subject IDs with {x,y} or null to hide. Both carry along the selected path.',
  '  Device values may also be {state:"off",thermal:"hot"}. State and thermal',
  '  carry independently; thermal is normal|warm|hot|cold|freezing. A state',
  '  string changes operation without clearing thermal. Use thermal:normal',
  '  to clear heat/frost. The step inspector has separate inherited controls.',
  '  signals:[{from,to}] between device IDs lasts only for that step. The workbench',
  '  supports inherited state selectors, visitor placement, and signal controls.',
  '  Drag devices or room borders/labels in the step placement map to edit their',
  '  shared layout across all paths. Subject moves still patch the selected step.',
  '  Edit layout also has a shared drag map without selecting a step: move rooms,',
  '  devices, doors, and starting subjects; the House grip moves the outline and',
  '  square corners resize the house/rooms. Step overrides remain unchanged.',
  '- panels declare synchronized inspector widgets beside the board; steps carry',
  '  SPARSE panel patches (only what changed). The engine folds patches into',
  '  complete per-step state, so jumping to any step is always consistent. A',
  '  "log" patch key APPENDS lines; an "enterOnce" sub-object applies only at',
  '  its own step. Screen modes: off | boot | active | live | rec | save | playing | unavailable; scenes:',
  '  person-at-door-night | person-through-door | doorbell-run-away | doorbell-runners |',
  '  package-drop | kitchen-fire | raccoon-at-night | static-noise.',
  '  Screen mode:playing = a saved clip being played back (PLAYING chip; banner titles it).',
  '  It is not live view and differs from scenePlayback. A state scene overrides the',
  '  declared clip and carries; scene:null returns to the declared scene.',
  '  playing, state scenes and raccoon-at-night need Flowview 0.2.0 (stamped as',
  '  media.screen-playing / media.screen-scene-override / media.scene-raccoon-at-night).',
  '  Screen scenePlayback:waiting holds a quiet scene independently of mode:rec.',
  '  Patch scenePlayback:playing later to start the event while recording carries.',
  '  Omission defaults to playing; waiting/playing carry across steps and paths.',
  '  Screen mode:unavailable hides the scene and shows plain-text reason.',
  '  Thermo supports lowWarn/lowCrit (at-or-below) plus warn/crit (at-or-above).',
  '  Leave a safe interval. Temperature does not automatically change camera',
  '  mode, charging, or Home thermal state; author each from the design.',
  '- steps[n].lane tags the acting layer (declare colors in page.lanes; the pill',
  '  shows on the caption line).',
  '- Use tabs to group related diagrams and click-throughs into one experience;',
  '  a diagram repeated in another tab with view:"step" gives readers a guided',
  '  version at zero extra authoring cost.',
  '- icons (one shared library): ' + ICON_SET.join(' '),
  '  Browse icons in the workbench searches names/tokens and filters categories.',
  '  Nodes, groups, Home camera/hub/sensor/subject icons, Device app fields and',
  '  company marks share these IDs. Home default device kinds keep their behavior.',
  '  Home initial/step device or subject objects accept icon:<known ID>|null;',
  '  omission carries, null restores the layout icon, and icon-only subject',
  '  patches preserve visibility. Whole subject:null hides and clears its facts.',
  '  Device app fields[].icon is the default; initial/step {field:{icon:"hot"}}',
  '  changes that card icon independently of value/status. Omission carries;',
  '  icon:null resets to declaration/default. Inspector Inherit removes an override.',
  '  Choose state icons from evidence; a card value never implies alarm or heat.',
  '  Global company defaults come from src/company-brand.config.js and appear',
  '  in the document header plus Phone, Device app, Camera and Security panels.',
  '  diagram.brand shares {app,icon|logo|logoImage,accent,bg,fg} across Phone,',
  '  Device app, Camera screen and Security monitoring. Missing panel.brand',
  '  inherits; false hides the brand; a partial object overrides inherited fields.',
  '  diagram.brand:false opts that diagram out of the global panel fallback.',
  '  A local mark replaces the shared mark. logo is a 1–4 character monogram;',
  '  logoImage is embedded PNG/JPEG/WebP <=512 KiB; colors are #RGB or #RRGGBB.',
  '  Company branding in the panel inspector edits shared or panel-only settings.',
  '- tints (icon color): cmd auth data mqtt dev',
  '- node styles (card border, background and text as one preset; omit for the skin default):',
  '  slate rose ember amber moss teal sky indigo violet magenta sand ink',
  '- Edge labels: protocol verbs and topics (POST /x, PUBLISH a/b/c) read best.'
].join('\n');

/* ---------------- wire up ---------------- */
// Capture only the pristine shipped document, before loading a user's draft,
// catalog, agent recovery data or hash handoff into any form or DOM node.
var workbenchPractice=!!document.documentElement.dataset.flowviewPractice;
var workbenchPristine=workbenchPractice?null:'<!doctype html>'+document.documentElement.outerHTML;
var workbenchPracticeAgent=workbenchPractice?createWorkbenchPracticeAgent(WORKBENCH_ONBOARDING):null;
if(!workbenchPractice)installWorkbenchTourKeyGuard(window);
var workbenchArtifact=!workbenchPractice && workbenchArtifactHost(document),workbenchArtifactSave=null;
if(workbenchArtifact)document.documentElement.dataset.flowviewHost='artifact';
var view = document.getElementById('docview');
var src = document.getElementById('src');
var msgs = document.getElementById('msgs');
var activeSkin = null; /* explicit picker/host choice for this Workbench session */
var workbenchPreview=createWorkbenchPreviewController({view:view,skin:currentSkin,findings:showMsgs,previewButton:document.getElementById('open-page-preview'),restoreDetails:false,
  resolve:function(raw){return workbenchBuilder?workbenchBuilder.resolve(raw):raw;},
  present:function(skin){setSkinButtons(skin);applySkinClasses(document.body,view,skin);},
  arrangementSection:function(request,next,previous){return workbenchBuilder?workbenchBuilder.arrangementSection(request,next,previous):null;},
  beforeReplace:function(request){if(workspace)workspace.canvas.capture();if(workbenchBuilder)workbenchBuilder.beforePreviewReplace(request);},
  completed:function(outcome){if(workspace)workspace.canvas.rendered(outcome);if(workbenchBuilder)workbenchBuilder.previewRendered(outcome);if(workbenchArtifactSave)workbenchArtifactSave.refresh();
    // An edit can add or remove tickets: the snapshot status line follows every render.
    if(outcome && outcome.ok && workbenchPreview && workbenchPreview.liveSnapshot())describeLiveSnapshot(workbenchPreview.liveSnapshotState());},
  liveSnapshotChanged:function(state){describeLiveSnapshot(state);},
  // #1241: a Tickets row dropped on a node or connection in the preview attaches its key (one Undo step).
  ticketDrop:function(ref,key){return workbenchBuilder?workbenchBuilder.dropTicket(ref,key):false;}
});

/* one button per skin, generated from SKIN_NAMES so a new skin appears
   here without touching the skeleton */
var skinBtns = {};
(function(){
  var holder = document.getElementById('skinbtns');
  SELECTABLE_SKINS.forEach(function(name){
    var b = document.createElement('button');
    b.className = 'skbtn';
    b.id = 'sk-' + name;
    b.setAttribute('aria-pressed', name === DEFAULT_SKIN ? 'true' : 'false');
    b.textContent = skinLabel(name);
    b.addEventListener('click', function(){
      activeSkin = name; setSkinButtons(name);
      workbenchPreview.repaint(name);
    });
    holder.appendChild(b);
    skinBtns[name] = b;
  });
})();

document.getElementById('preview-skin-default').addEventListener('click',function(){
  /* This is a deliberate one-time choice of the current document's saved
     default, not a mode that lets each later document replace the site skin. */
  var skin=resolveSkin('',workbenchPreview.page() && workbenchPreview.page().skin);
  activeSkin=skin;setSkinButtons(skin);workbenchPreview.repaint(skin);
});
document.getElementById('preview-skin-settings').addEventListener('click',function(){
  document.getElementById('workspace-appearance').open=false;
  document.getElementById('document-settings').click();
});

document.getElementById('contract').textContent = CONTRACT;
document.getElementById('copy-contract').addEventListener('click', function(){
  var b = this;
  try {
    navigator.clipboard.writeText(CONTRACT).then(function(){
      b.textContent = 'Copied'; setTimeout(function(){ b.textContent = 'Copy'; }, 1500);
    }, function(){ b.textContent = 'Select manually'; });
  } catch (e){ b.textContent = 'Select manually'; }
});

function readCookieText(){
  try { return document.cookie || ''; }
  catch (ex) { return ''; } /* sandboxed pages may deny cookie reads */
}
function currentSkin(page){
  if (activeSkin) return activeSkin;
  /* The Workbench is a site shell: its selected/default skin owns every
     document surface. Authored page.skin remains saved source metadata and
     is only chosen by the explicit "Use document default" action above. */
  return resolveSkin(readCookieText());
}
function setSkinButtons(skin){
  var page=workbenchPreview && workbenchPreview.page(),saved=resolveSkin('',page && page.skin);
  var status=document.getElementById('preview-skin-status');
  if(status)status.textContent='Preview: '+skin+' · Saved default: '+saved+'.';
  SKIN_NAMES.forEach(function(name){
    if (skinBtns[name]) skinBtns[name].setAttribute('aria-pressed', name === skin ? 'true' : 'false');
  });
}
/* Host skin channel — same contract as the viewer (boot.flowview.js): an
   embedding shell posts {type:'dv_skin', skin:<name>} when its navbar theme
   picker changes, or calls window.dvSetSkin(name) directly. No origin
   restriction on purpose — the page is a static file served from arbitrary
   hosts, so the legitimate origin is unknowable at build time; the payload
   is whitelist-validated and the only immediate effect is a skin class
   swap. Unlike the skin buttons this never rebuilds the preview — a rebuild
   would discard an armed ADD TO STEP / connect mode and any form focus —
   the choice is remembered in activeSkin so every later render uses it. */
window.dvSkins = SKIN_NAMES.slice();
window.dvSetSkin = function(name){
  if (SKIN_NAMES.indexOf(name) < 0) return false;
  activeSkin = name;
  setSkinButtons(name);
  if(welcome && welcome.setSkin)welcome.setSkin(name);
  if(workbenchBuilder && workbenchBuilder.setSkin)workbenchBuilder.setSkin(name);
  if(workbenchReaderPreview && workbenchReaderPreview.active())workbenchReaderPreview.setSkin(name);
  return applySkinClasses(document.body, view, name);
};
window.addEventListener('message', function(e){
  if (e.data && e.data.type === 'dv_skin' &&
      typeof window.dvSetSkin === 'function' &&
      SKIN_NAMES.indexOf(e.data.skin) >= 0){
    window.dvSetSkin(e.data.skin);
  }
});
function showMsgs(v){
  msgs.innerHTML = '';
  function add(cls, label, m){
    var li = document.createElement('li');
    li.className = cls;
    li.textContent = label + m;
    /* clicking a finding selects the offending JSON in the editor
       (BUILDER_JUMP_TO_FINDING is assigned once the builder starts) */
    li.addEventListener('click', function(){
      if (BUILDER_JUMP_TO_FINDING) BUILDER_JUMP_TO_FINDING(m);
    });
    msgs.appendChild(li);
  }
  v.errors.forEach(function(m){ add('e', 'ERROR ', m); });
  v.warnings.forEach(function(m){ add('w', 'warn ', m); });
  (v.notes || []).forEach(function(m){ add('n', 'note ', m); });
}

function go(fromText,request){
  return workbenchPreview.render(src.value,request || {origin:'manual'});
}

document.getElementById('go').addEventListener('click', function(){ go(true); });

src.value = JSON.stringify(welcomeBlankSpec(), null, 2);
setSkinButtons(currentSkin(null));
applySkinClasses(document.body, view, currentSkin(null));

/* builder: click any rendered node/edge/label/coin/panel/section to jump to
   its definition in the editor; INSERT buttons splice ready-made snippets */
var workspace = initWorkbenchWorkspace();
workspace.canvas.bind(workbenchPreview.controller,workbenchPreview.page);
var canonContext, loadingCanon=false;
/* #1265: File → Load snapshot… shows an agent's snapshot of real Jira and metrics data in the preview. It is
   preview state only; another project forgets it. */
var liveSnapshotStatus=document.getElementById('live-snapshot-status'),liveSnapshotName='',LIVE_SNAPSHOT_MAX_BYTES=8*1024*1024;
function sayLiveSnapshot(text,kind){if(!liveSnapshotStatus)return;liveSnapshotStatus.textContent=text || '';liveSnapshotStatus.hidden=!text;liveSnapshotStatus.setAttribute('data-kind',kind || 'info');}
/* The status line always describes the snapshot as it is now: shown or not, how much of the open board it
   covers, and the errors the agent's run recorded. Refreshed after every Snapshot or Demo change. */
function describeLiveSnapshot(state){
  // Without a loaded snapshot the line keeps what it says (a refusal stays until another load or project).
  var read=state && state.snapshot;if(!read)return;
  // Plain words only: the exception text is for developers, not the author.
  if(state.failure){sayLiveSnapshot('Snapshot not shown: '+(liveSnapshotName || 'the snapshot')+' could not be read for this board.','error');return;}
  var page=workbenchPreview.page(),keys=page?Object.keys(workbenchDemoStatus(page)):[],covered=read.covers(keys),kind='info',parts=[];
  parts.push((state.showing?'Showing ':'Loaded, not shown: ')+read.label+(liveSnapshotName?' ('+liveSnapshotName+')':'')+': '+read.tickets+' tickets, '+(read.unknown?read.unknown+' unknown, ':'')+read.carriers+' carriers with metrics.');
  if(keys.length && !covered){kind='warn';parts.push('None of this board\'s '+keys.length+' tickets are in it'+(read.board?' (it was taken of '+read.board+')':'')+', so they show as missing.');}
  else if(keys.length && covered<keys.length)parts.push(covered+' of this board\'s '+keys.length+' tickets are in it.');
  if(read.errors){kind='warn';parts.push('The agent\'s run recorded '+read.errors+' error'+(read.errors===1?'':'s')+'; first: '+read.firstError+'.');}
  if(!state.showing)parts.push('Check it beside Preview to show it.');
  sayLiveSnapshot(parts.join(' '),kind);
}
function showLiveSnapshot(text,name,turnOn){
  var read=workbenchLiveSnapshot(text);
  if(!read.ok){sayLiveSnapshot('Snapshot not loaded: '+read.error,'error');return false;}
  if(!workbenchPreview.page()){sayLiveSnapshot('Open a board first, then load its snapshot.','warn');return false;}
  liveSnapshotName=name || '';workbenchPreview.setLiveSnapshot(read,turnOn);
  return true;
}
(function(){
  var open=document.getElementById('live-snapshot-open'),input=document.getElementById('live-snapshot-input');
  if(!open || !input)return;
  open.addEventListener('click',function(){input.value='';input.click();});
  input.addEventListener('change',function(){
    var file=input.files && input.files[0];if(!file)return;
    if(file.size>LIVE_SNAPSHOT_MAX_BYTES){sayLiveSnapshot('Snapshot not loaded: '+file.name+' is larger than 8 MB.','error');return;}
    file.text().then(function(text){showLiveSnapshot(text,file.name,true);},function(){sayLiveSnapshot('Snapshot not loaded: the file could not be read.','error');});
  });
})();
var workbenchBuilder=initWorkbenchBuilder({view: view, src: src, render: function(request){return go(true,request);}, workspace:workspace,
  offerLiveSnapshot:function(text,name){showLiveSnapshot(text,name,false);},
  practice:workbenchPracticeAgent,previewSkin:currentSkin,
  catalog:function(){return workbenchPractice?workbenchTourCatalog():canonContext && canonContext.catalog;},
  importCatalog:function(raw){if(canonContext)canonContext.importCatalog(raw);},
  deferInitialSave:true,
  isActive:function(){return !document.getElementById('workbench-workspace').hidden;},
  beforeProjectLoad:function(){
    workspace.canvas.reset();
    workbenchPreview.forgetDocument();liveSnapshotName='';sayLiveSnapshot('');
    if(!loadingCanon){
      if(welcome && welcome.localProjectOpened)welcome.localProjectOpened();
      if(canonContext && canonContext.detach)canonContext.detach();
    }
  },
  renderedText:workbenchPreview.renderedText,
  ctl:workbenchPreview.controller,page:workbenchPreview.page});
var workbenchReaderPreview=initWorkbenchReaderPreview({page:workbenchPreview.page,controller:workbenchPreview.controller,skin:currentSkin,render:renderWorkbenchReaderPreview});
var welcome;
if(workbenchPractice){
  initWorkbenchPractice({builder:workbenchBuilder,workspace:workspace,controller:workbenchPreview.controller,agent:workbenchPracticeAgent});
}else{
welcome=initWorkbenchWelcome({src:src,builder:workbenchBuilder,templates:WORKBENCH_TEMPLATES,canon:WORKBENCH_CANON,
  workspace:workspace,skin:currentSkin,skipWelcome:workbenchArtifact || new URLSearchParams(location.search).has('canon'),
  demoLiveStatus:workbenchPreview.setDemoLiveStatus});
// An artifact edits diagrams built on the hosted Workbench: no Canon library or catalog (#1447).
if(!workbenchArtifact)canonContext=initCanonWorkbench({src:src,handoff:!!readWorkspaceHandoff(location.hash),catalogChanged:function(){workbenchBuilder.refreshCatalog();},loadSpec:function(raw,topologyContext){
  loadingCanon=true;
  try{var result=workbenchBuilder.loadSpec(raw,null,topologyContext);if(result)welcome.canonicalLoaded();return result;}
  finally{loadingCanon=false;}
}});

initWorkbenchHumanGuide();
initWorkbenchOnboarding({source:workbenchPristine,welcome:welcome});
if(workbenchArtifact)openWorkbenchArtifact(workbenchBuilder,welcome);
}

/* #1448/#1456: an artifact page opens the diagram Claude published beside it read-only for
   every viewer, with History (#1450). Edit (editors only) opens the editor on it as the saved
   baseline: a browser draft of that same published diagram resumes there; a draft made on an
   earlier version (a Save conflict, or Claude republished it) stays in browser recovery and is
   offered back (#1449). A file that cannot be opened is reported in the page, never blank. */
function openWorkbenchArtifact(builder,welcome){
  // Nothing editable shows before the read-only view decides (#1456): Welcome opened the
  // editor workspace synchronously, so hide it and the editor header before fetching.
  document.getElementById('workbench-workspace').hidden=true;document.body.classList.add('artifact-reading');
  var name='flowspec.json';
  try{name=JSON.parse(document.getElementById('flowview-artifact-host').textContent).document || name;}catch(ex){}
  function fail(reason){
    document.getElementById('workbench-workspace').hidden=true;document.body.classList.add('artifact-reading');
    var box=document.createElement('section'),heading=document.createElement('h1'),detail=document.createElement('p');
    box.className='workbench-artifact-error';box.setAttribute('role','alert');
    heading.textContent='This diagram could not be opened';
    detail.textContent=name+' could not be opened: '+reason;
    box.append(heading,detail);document.querySelector('.workbench-header').after(box);
  }
  fetch(name,{cache:'no-store'}).then(function(response){
    if(!response.ok)throw Error('the server answered HTTP '+response.status+'.');
    return response.text();
  }).then(function(text){
    var raw;
    try{raw=JSON.parse(text);}catch(ex){throw Error('JSON parse: '+ex.message);}
    var errors=artifactSpecErrors(normalize(raw));if(errors.length)throw Error(errors.join('\n'));
    // #1450: one version store for Save and History; History is open to every viewer.
    var versionStore=createArtifactVersionStore(window);
    var history=initWorkbenchArtifactHistory({document:document,window:window,store:versionStore,
      skin:function(){return currentSkin(workbenchPreview.page());}});
    function edit(text){
      var draft=builder.draft(),draftBaseline=builder.draftBaseline(),earlier=null;
      if(!(draft && draftBaseline===text && builder.restoreDraft())){
        if(draft && draft.text!==text && draft.text!==draftBaseline)earlier=draft.text;
        builder.loadText(text);
      }
      welcome.openWorkspace();
      workbenchArtifactSave=initWorkbenchArtifactSave({document:document,window:window,builder:builder,store:versionStore,published:text,
        saved:function(next){history.saved(next);}});
      history.mount(workbenchArtifactSave.bar);
      if(earlier)workbenchArtifactSave.offerDraft(earlier);
    }
    initWorkbenchArtifactReader({document:document,window:window,text:text,history:history,edit:edit,skin:currentSkin,
      agent:function(reader){return initWorkbenchArtifactAgent({document:document,window:window,history:history,reader:reader});}});
  }).catch(function(ex){fail(ex && ex.message || String(ex));});
}

// Opt-in hosting configuration is injected only by the AWS/mock packager.
// Ordinary portable builds make no cloud requests and show no cloud controls.
if(!workbenchPractice && !workbenchArtifact && document.getElementById('flowview-cloud-config')){
  initFlowviewCloud({builder:workbenchBuilder,welcome:welcome,workspace:workspace});
}
