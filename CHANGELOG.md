# Changelog

## Workbench authoring contract names parallel connection ids and step.edgeLabels (2026-12-09)

- The Workbench page's copyable "Authoring contract" summary now has a rule for parallel
  connections (the first connection on a pair has no id; a later one carries `id` and is named
  `from->to#id`) and a rule for optional `step.edgeLabels` (that step only), and the Schema
  reference has a `diagram.edges[].id` row (#1521). No behaviour change.

## A step can rename a connection it lights (2026-12-09)

- New optional step field `edgeLabels` (#1519): `{"from->to": "name"}` gives a connection the
  step lights (its `edge`/`edges`, or a failure it marks; `from->to#id` and imported keys too)
  its own name for that step only. While the step plays (step mode, playback, a deep link to
  the step) the diagram shows the name in place of the connection's label, at the same place
  (`labelDx`/`labelDy`), and an unlabeled connection shows it too; leaving the step, Ambient
  and other steps show the connection's label. The Sequence view arrow, the Steps list and
  Copy as text use the name on that step, and the text view lists it on the step's connection.
- A key the step does not light, an empty or non-string name, or a non-object field is a
  validator warning and is ignored. Specs using it declare the `flow.step-edge-labels`
  compatibility feature, so older viewers show their "requires Flowview" warning.
- Workbench (desktop): select a step, then a connection it lights; Inspect shows **Label in
  this step**. Typing sets the name, clearing removes it (and the field when empty), with
  Undo/Redo. Renaming a node, re-pointing or deleting a connection, removing the hop from the
  step, and extracting a domain rewrite or drop the step's `edgeLabels` keys like its
  `edge`/`edges`. Specs without `edgeLabels` render, validate and export as before.

## Identity-off builds stay out of company checkouts (2026-12-09)

- Every HTML page `tools/build.py` writes records the identity it was built with:
  `<meta name="dv-build-identity" content="company|upstream|off">` (#1517). In a checkout with
  `company/company.json`, a `--no-config` or `FLOWVIEW_COMPANY_IDENTITY=off` build is stamped
  `off` and prints an IDENTITY OFF warning, and `tools/inject.py` (normal and `--two-file`)
  refuses to inject into an `off` template, or one with no stamp (built before it), with a
  rebuild message, unless
  `--allow-identity-off` is given. Checkouts without company configuration are stamped `upstream`
  and nothing is refused ([build entrypoints](docs/build-entrypoints.md)).
- The browser contracts and the Python build tests no longer leave their identity-off sample
  builds in the checkout: they put back the build outputs they found, and the browser setup fails
  when an output changed.

## View an older version of a library diagram (2026-12-09)

- The hosted Workbench's library reader opens an older version of a diagram on its own, as the
  artifact Workbench read-only view does (#1514): History offers **View this version** for each
  version, and a **Version** picker sits beside History. While an older version is shown, a
  high-contrast banner across the bottom of the sticky reader header says which version it is
  and that it is not the latest, with **Back to latest**. Edit is not offered then, and Copy link
  copies the link to the latest diagram. Back to the library, or another diagram, shows the
  latest again; a missing or invalid version file is reported and the latest stays. Compare is
  unchanged ([Canon library](docs/workbench-canon-library.md)).
- Both readers share the version code (`src/workbench/artifact-version-view.js`). In both, the
  banner of a version from a merged pull request names its author instead of "Published outside
  the editor", and View this version on the newest stored version, when it is the latest
  diagram, shows the latest without the not-latest banner.

## Comment pins after an edit on an editable board (2026-12-09)

- On a Flowview board edited in place on claude.ai, comments now keep their View after an
  edit without a reload (#1513). Before, until the page was reloaded, a pin made in one View
  of a section also showed in the section's other Views, "Go to" on a View comment could not
  switch to that View, and a comment made then lost its pin after the next reload.

## Comment pins on the artifact Workbench read-only view (2026-12-08)

- The Workbench published as a claude.ai artifact places comment pins in its read-only view as a
  published Flowview page does (#1511): step buttons, previous/next, Contents and Tabs keep
  working in comment mode, a comment on the step text stays with the step it was made on, and
  "Go to" switches Tab, View and step. This follows whichever version is shown, latest or
  stored. While the editor is open the page reports no pins and takes no comment clicks.
  Declare `comments: {"composer_only": true, "customAnchors": true}` with the artifact's other
  capabilities ([Build entrypoints](docs/build-entrypoints.md)).
- In comment mode the section's Show switch (Diagram, Sequence, Steps) and the Sequence Paths,
  Zoom and Show detail text buttons now act as controls instead of taking a comment, on
  published Flowview pages too.
## Parallel connections across imports and Canon, phase 4 (2026-12-08)

- A provider can export parallel connections (#1507, epic #1501): its export lists
  `api->store` and `api->store#audit`, and the importer gets each one. Before, two
  connections between the same nodes made the export fail with "missing or ambiguous
  exported edge".
- The importer hides, overrides and tracks each connection on its own key: leave
  `api->store#audit` out of the import's `edges` to hide it, and key `edgeOverrides` and
  `edgeTracking` by `api->store#audit`. A plain `api->store` still names only the connection
  without an id. Through a namespace the id stays last:
  `shared::api->shared::store#audit`, nested imports included.
- Connect beside an imported connection now adds a local connection with an id no
  connection on the pair uses, instead of refusing. Its label-derived id and the Connection
  id field stay clear of the imported connections' ids too. Exporting a selection, the import
  picker, the Inspector's tracking and label overrides, and extracting an imported pair to
  a detail all keep each connection separate. A provider binding dropped on a tagged
  connection is reported on that connection, and the Canon entity index follows steps on
  it. Existing imports resolve exactly as before. See
  [Parallel connections](docs/parallel-connections.md#imports-and-canon).
## Parallel connections, phase 3: data on connections (2026-12-08)

- Each connection between the same two nodes carries its own data (#1506, epic #1501): its
  tickets and live status colour (canvas, popover, Sequence and Steps views), its metrics
  (cards, cues, per-step verdicts and the Sequence values), its JSON wire contract and section
  contract wires, its declared trace spans (and the steps that inherit them), and the compare
  view's Sequence and Steps highlight. Everything keys a tagged connection as `from->to#id`.
- On a pair with an id, the plain connection's own JSON contract is no longer skipped; a step
  on `from->to#id` with `traceMatch.nodeId` set to the receiving node no longer warns.
- The Workbench metrics and trace editors find a tagged connection by its key. Trace import
  still makes one connection per service pair. Pairs without ids behave exactly as before. See [Parallel connections](docs/parallel-connections.md).

## Parallel connections in the Workbench and board editing, phase 2 (2026-12-08)

- Connect from A to B when A→B already exists now adds a second connection instead of
  refusing (#1505, epic #1501). It gets an automatic id: "2", "3", … and, once you give it a
  label, the label reduced to letters, digits, `_` and `-`, unique between those two nodes.
  The Inspector shows a Connection id field on a tagged connection (or on a pair with more
  than one) to set it yourself; a label change no longer renames an id you typed.
- Renaming a node, re-pointing, deleting, step hop toggles, delivery outcomes and the change
  summary all address `from->to#id`, so a step's references follow its own connection.
  Re-pointing a tagged connection to a pair without a plain connection makes it that
  pair's plain one. A plain connection re-pointed onto a pair that already has ids gets an
  automatic id; onto a pair without ids it stays a duplicate, as before.
- draw.io and Mermaid flowchart import keep parallel connections (the first plain, later
  ones with an id from their label, else a number) instead of refusing them. Catalog sync
  still adds one connection per pair.
- Board Edit mode and `tools/board-sync.js` name a tagged connection `[from, to, id]` in
  `page.editHistory`, so a ticket added to one of two parallel connections lands on it. See
  [Parallel connections](docs/parallel-connections.md).

## Parallel connections between the same two nodes, phase 1 (2026-12-07)

- A pair of nodes can carry more than one connection in the same direction (#1502, epic
  #1501). The first connection stays `from->to` everywhere; a later one carries an `id`
  and is referenced as `from->to#id` in step `edge`, `edges`, `failures`, `coinOffsets`,
  `contracts` and `packets`. Each connection is lit, animated and labelled on its own path,
  and the Sequence and Steps views and the text view name its own label.
- On a pair with an id, two connections without an id, a repeated id or a reference to an
  unknown id are errors. Pairs without ids validate and render exactly as before. Specs
  with a connection id declare `flow.edge-ids`. The Workbench, data on connections and
  imports follow in later phases. See [Parallel connections](docs/parallel-connections.md).

## Trace spans declared on nodes and connections (2026-11-11)

- Nodes and connections can declare the trace spans that belong to them under
  `trace.spans` (#1290): exact operation, operation prefix or attributes only, with a role
  (process, database, cache, call, work; send or receive on a connection). A loaded trace
  times a node from its spans and a connection by its hand-off (receive start minus send
  start). The receiving span is the connection's own receive span, else the receiving
  node's process spans; a connection whose send spans no receiving span pairs with reads
  "send only".
- Declarations travel with topology imports. An importing board changes, adds or hides one
  span through its `nodeTracking` / `edgeTracking` `trace` overlay; the rest keeps
  following the provider. An invalid provider declaration fails the provider's build and is
  dropped with a warning on consumers.
- Steps without `traceMatch` inherit the spans of the nodes and connections they light (a
  step on a connection owns only its send spans).
  `traceScope` narrows them (root, parent step, attributes, skip by name or role) and holds
  the optional flag and budgets. A carrier that several steps on a path light needs a scope;
  a span two steps claim is ambiguous. Pages need `flow.trace-spans` / `flow.trace-scope`.
  Reference approvals digest each step's effective selector, so a provider edit to a span a
  step inherits asks for a new approval, and a declared operation or prefix that the approved reference trace
  never shows warns on the board that owns the declaration.
- Workbench (desktop): Inspect → Tracking → Trace spans on a node or connection, local and
  imported; a trace scope mode in a step's Code and trace evidence; declared spans in the
  Links window. Board Edit mode can declare a dropped span on a node or connection
  ("Declare on …"), saved as a `trace-span` edit-history change, and
  `tools/board-sync.js pull` brings those edits into a local copy.
- A `traceMatch` on a node or edge now warns "…, or declare it under trace.spans". The
  authoring packet routes the traces docs for declarations and scopes too, with examples in
  `examples/canon/topology/orders-*.json` and `examples/trace-ready/declared.spec.json`.
- `tools/canon/trace-cli.mjs compare` on a board with `topologyImports` still runs without
  `--resolve-imports` (#1123), except when a reference step without `traceMatch` lights an
  imported node or connection: that step can inherit the provider's declared spans, which
  only resolution shows, so compare stops and names the option. Such boards compared
  without the option before; add `--resolve-imports`.
- Published boards pick this up when they are republished.

## Live status header without a GitHub connector (2026-11-04)

- The Live status header no longer shows "GitHub not connected" (#1022). PR links
  stay plain links when no GitHub connector is available.

## Over time shows missing tickets (2026-11-04)

- On a past day, a ticket with no status on that day now shows as Missing instead of
  uncolored (#1012): a ticket not created yet, or one missing today. Its node or edge
  wears the Missing paint and the Tickets table says missing. It is not a blocker: the
  blocked count, the blockers list and First blocker leave it out, and a ticket that
  depends on it waits in grey. The story total is unchanged.

## Live status Over time on real Atlassian connectors (2026-11-04)

- Over time now loads history through `getJiraIssue` with `expand: "changelog"`
  (#1009), because real Atlassian connectors do not offer `listJiraIssueChangelogs`
  or `listJiraStatuses`. Each ticket costs one call, plus one
  `searchJiraIssuesUsingJql` lookup per status no tracked ticket holds. `tools/inject.py`
  declares only `getAccessibleAtlassianResources`, `searchJiraIssuesUsingJql` and
  `getJiraIssue`, so a board must be republished to get this. The mock Atlassian
  server serves the same reply shape and no longer offers the two old tools.

## Live status panel buttons stay in place (2026-11-04)

- The Live status panel header now has a row of buttons that never move, with
  counts, the connector line and notes on one fixed-height row below them (#986).
  **First blocker** has one place and size, and reads **No blockers** greyed out
  when there are none. The demo's Play button and automatic advance are gone. **<**
  and **>** replace Next day and sit on the slider row, or on a row of their own for
  a demo in Live mode. A timeline's `intervalSeconds` is still accepted and has no
  effect.

## Live status Over time (2026-11-03)

- Readers can move a slider through past days on a Live status board and see each
  ticket's status on that day, overlaid on the current diagram (#929). The Over
  time button in the Live status panel loads history as one batch on the click;
  nothing polls, and results are cached for 7 days per viewer. It works on
  claude.ai boards through a connector that offers `listJiraIssueChangelogs` and
  `listJiraStatuses`, and on `#live=demo`. `tools/inject.py` now declares both
  tools, so a board published earlier must be republished to get the button. The
  mock Atlassian server serves both tools and a `created` field. Host providers
  are unchanged.

## Live status connector refresh (2026-11-03)

- Live status boards published as claude.ai artifacts now re-read the Jira and
  GitHub connectors every 5 minutes instead of every 60 seconds (#930), which cuts
  connector calls to one fifth. GitHub cohort rotation moves to 5 minutes as well.
  A board already published keeps the old rate until it is republished. Host
  providers set their own `refreshMs` and are unchanged.

## Side-by-side compare: agent update preview and Git Compare (2026-11-03)

- A shared compare engine (#847) lists what changed between two Flowview documents
  (sections, nodes, connections, panels, steps, paths, layouts, Views, tabs, imports,
  page fields and the coverage ledger), with the step where each change shows, including
  changes that arrive through an imported provider.
- **Preview Agent Updates** (#848) shows the current document (**Before**) on the left
  and the proposal (**After**) on the right with a list of changes; J / K or
  **Next change** / **Previous change** step through them. **Focused** (the default)
  shows only what changed: a step or panel change shows each side's step controls and
  only the panels that differ, a node or connection change crops both diagrams to it and
  its neighbours, a coverage ledger or page field change shows only the changed lines
  (#892), and a step edit that only changes highlighted nodes or connections, or a path
  edit, keeps both diagrams under the step controls at the affected step, which the list
  names ("affects steps 3-4"; a path label edit opens at step 1 and names none, #893). **Full diagram** shows both full diagrams. Accept
  still applies the whole proposal at once.
- Git Compare (#849) is a local tool for the same view between two revisions of a git
  clone (commits, branches, tags, pull requests): run `python3 tools/build.py`, then
  `node --max-semi-space-size=1 tools/compare/serve.mjs --repo <clone>`. See
  `docs/git-compare.md`.

## Registering a new exporting diagram (2026-11-02)

- Connected agents and the bundled authoring docs now state what a new exporting
  diagram needs (#873): its `diagrams/…/<id>/` folder with `<id>.spec.json`, its
  root `canon.json` entry, and every consumer import change that uses it, all in
  one commit and one PR when a consumer uses the new provider. Agents edit
  `canon.json` only with the user's authorization, ask the user to clone the
  company Flowview repository when there is no local copy, and explain that canon
  changes need a PR (and push or PR access), while local preview through
  `refresh-sources` does not. The repository address comes from
  `company/company.json` `repository` and now ships in the kit's
  `tools/company-agent-context.json`.
- The build now fails when a spec under `diagrams/` declares `topologyExports`
  (even an empty `{}`) but has no `canon.json` entry (#885). This covers a
  normal `python3 tools/build.py`, CI and the Workbench Docker image. One error lists
  every such spec path and says how to fix it: add its folder to `canon.json` in
  the same commit and PR as the consumers that import it, or remove
  `topologyExports`. A provider may still be registered before any consumer uses
  it. Agent folders such as `.flowview-agent/` and files that are not valid JSON
  are not checked. A fork that already has an unlisted exporting spec must list it
  or remove its exports before its build passes again.

## Manually placed step circles (2026-10-30)

- Workbench authors drag a step circle on the board to place it (#840). The
  offset from its edge's midpoint is saved on the step as
  `coinOffsets["from->to"]`, so the circle follows when nodes move; other
  circles on that edge keep their automatic places, and paths or views that
  re-pack circles leave a placed one where it is. Right-click the circle
  (**Reset to automatic position**) or use Inspect → **Circle position** to
  reset it; Undo covers both. Circles on imported connections work the same
  way because the offset lives on the consumer's step. Specs that use it
  record `layout.coin-positions`.

## Browser recovery storage cleanup (2026-10-28)

- Workbench frees its own browser recovery data without developer tools (#406):
  **Free browser storage** sits beside the File pane's **Browser recovery
  unavailable** status, in the draft-recovery banner after a failed archive, and
  under Home → **Earlier drafts**. It removes only Flowview's earlier drafts,
  reports how much it freed, keeps other site data, and saves the open draft
  again. Each earlier draft has **Export** and **Delete**; the current browser
  draft is removed only after an in-page confirmation with a download offered.
- Recovery copies cost about four times the spec size instead of seven: the Diff
  baseline names its draft by fingerprint instead of a second copy, and an
  earlier draft stores no baseline when it equals the text. Measurements and the
  keys sharing the quota are in `docs/workbench-modules.md`.

## Flexible table and contract columns (2026-10-21)

- Data tables can hide the Change column from desktop setup with
  `showChange:false`, preserving stored row statuses for later use.
- Data contracts can name every column, including the first with `fieldLabel`.
  First-column names support starting state, inherited step edits and
  **This step only**, with existing documents keeping the **Field** heading.

## Sports and biology panels removed from main (2026-10-19)

- Removed the sports panel (`seatmap`, its venue library, seating-chart
  importer and `tools/seatmap-import.mjs`) and the biology panels (`sequence`,
  `frames`, `reads`, `locus`, `strandscene`, `cellscene`, with `bio.js` and
  `mech.js`), plus their examples, cookbook recipes, the **Sequencing
  walkthrough** template, tests and the `company/panels/venues/` overlay glob.
  They continue as opt-in packages on PR #658.
- `funnel` and `grid` stay in core with their own tones (`neutral accent info
  warning success danger violet teal pink`; older sequence tones still render)
  and move to the **Data & charts** picker category.

## Venue library for the Venue map panel (2026-10-17)

- `seatmap` panels can reference a venue: `"venue": "ubs-arena"` supplies
  geometry, rings, sections, landmarks and the rink outline; any of those
  written on the panel overrides the venue's value. Unknown ids warn with the
  available ids. The library ships one venue, UBS Arena (Elmont, NY), traced
  as original polygons from section positions on a public seating chart
  (`examples/sports/ubs-arena/`), with capacities as an illustrative even
  split. Forks add venues in `company/panels/venues/`.
- Paths geometry accepts an optional rink outline, `field`, and the importer
  reads it from `<rect id="rink-outline">`.
- `tools/seatmap-import.mjs --venue` writes a venue file; the parser now lives
  in `src/panels/seatmap-import.js` and is shared with the workbench.
- Workbench (desktop): the Venue map inspector has a **Venue** picker and
  **Import seating chart…** (CSV or SVG), each one Undo step.
- Data: the left-end 200-ring section of the arena CSV is now `329` (was
  `229`), matching the public chart.

## Sequence-teaching panels (2026-10-17)

- Six generic science panels for step-driven teaching pages: `sequence`,
  `frames`, `reads`, `locus`, `funnel` and `grid`. Every value is authored in
  the spec; nothing is computed from data files. Shared pure helpers
  (alphabets, 1-based ranges, emphasis tones, the standard genetic code) live
  in `src/panels/bio.js`; the `sequence` module owns the shared residue and
  tone colours. Picker category **Science & sequencing**.
- New workbench template **Sequencing walkthrough**
  (`src/starters/sequencing-walkthrough.json`): a fictional plasmid, aligned
  reads, one insertion, its origin on the map, a quality filter, and an
  in-frame versus frameshift ending. Recipe: `cookbook/sequence-panels.md`.

## Company identity from configuration (2026-10-13)

- `company/company.json` sets a fork's `companyName`, `repository`,
  `revision`, `brand` file and Backstage `package` identity. The workbench
  header GitHub link, repository field, authoring-skill link, repository-root
  example and reader-tour guide link use the repository; the **Company
  repository** and **Company service** labels (and the onboarding tour and
  user guide that name them) use the company name; the brand file replaces
  the placeholder brand in every viewer, the workbench and the runtime. Forks no
  longer edit `src/workbench.skel.html`, `src/welcome.workbench.js`,
  `src/canon.workbench.js`, `src/workbench/inspector.js` or
  `src/company-brand.config.js`. Without the file, outputs are byte-identical;
  `build.py --no-config` ignores it.
- `node tools/backstage-pack.mjs pack|publish` stamps `repository.url` and
  `publishConfig.registry` from `company.json` or `FLOWVIEW_PACKAGE_*`
  variables at pack/publish time instead of edits to
  `apps/backstage/package.json`. CI packs the plugin release with it.

## Company overlay for forks (2026-10-13)

- A company fork can keep its customizations in `company/`, which upstream
  never ships content in beyond `company/README.md`. Panel types
  (`company/panels/types/`) and their helper modules (`company/panels/`) are
  bundled into every viewer, the workbench and the validator; contract
  fragments (`company/contract/*.md`) are appended to the authoring contract
  for `widget_doc`, authoring packets and the folder-agent kit; example
  folders (`company/examples/`) join the kit and must validate; tests
  (`company/tests/`) run in the normal Node and Python suites; release notes go
  in `company/CHANGELOG.md`. See [company forks](docs/company-overlay.md).
- Upstream examples join the offline folder-agent kit through an `.agent-kit`
  marker file instead of hand-maintained lists in the kit, the image tests and
  the Dockerfile. The workbench image copies `examples/` and `company/`.
- Without an overlay, the viewer, runtime and diagram library outputs are
  byte-identical to before.

## Fork-portable package and image checks (2026-10-13)

- `tools/verify-backstage-package.mjs` reads `npm pack --json` output from npm
  11 (an array) and npm 12 (an object keyed by package name), and reports
  npm's stdout and stderr when no artifact is found.
- The workbench image test publishes the image's container port from
  `FLOWVIEW_IMAGE_PORT`, else the image's single exposed TCP port, else 80, so
  forks with an unprivileged nginx image on 8080 need no test edit.

## Imported-node alignment (2026-10-13)

- Imported topology nodes can join local nodes in multi-selection and align
  horizontally or vertically from the object menu or Inspector. The consumer
  saves only `topologyImports[].position` / `nodePositions`; provider topology
  remains read-only.

## View-specific alternate paths (2026-10-01)

- Named views can declare `layouts[].paths` to show only the outcomes intended
  for that audience while reusing the diagram, panels and shared step registry.
  Hidden paths disappear from playback, path controls, print output and GIF
  frames; exact editor and detail navigation can still preview them without
  changing the saved view.
- **Arrange section → Paths shown in this view** edits the filter before the
  existing step filter. Validation and story edits keep every view reachable,
  duplication preserves both filters, and compatibility metadata tells older
  viewers that view-specific path support is required.

## Device-app freshness from story time (2026-09-27)

- A Device app field can record when its value was reported: `reportedAt`
  accepts `"now"` (this step), `"-15m"`, `"+5m"` (after the previous step),
  `"06:05"` (latest at or before this step) or a date-time, and carries
  forward. With `storyTime`, the card's detail line then reads "Updated just
  now", "Updated 5 min ago", "Updated 3 h ago" or "Last report Thu, Sep 24,
  6:05 PM" on every step, computed from the story clock. A field's
  `freshness` can be `absolute` ("Last report 6:05 PM") or `off`.
- An explicit `detail` still wins until a newer report; `status` stays
  explicit. Specs without `storyTime` and fields without a report time render
  exactly as before. The validator warns about unparsable report times,
  reports from the future and report times without story time; diagrams using
  the feature declare `content.deviceapp-freshness`.
- The workbench adds **Report time**, **Reported at this step**, **Clear
  report time** (`null`) and **Inherit** to each Device app card and a **freshness** column to its
  fields; Effective state labels the computed text as derived. See
  [story time](docs/step-time.md#device-app-report-times-and-freshness).

## Story time, step clocks and battery drain (2026-09-27)

- A diagram can declare `storyTime` (start, optional end or span, 12/24-hour
  clock and date format), and each step may set `time` as `+3h19m`, `06:50` or
  `2026-09-25T06:50`. Steps without a time keep the previous time; each path
  keeps its own sequence. Phone, Device app and App screens clocks and dates
  follow the step automatically; explicit panel values still win at their step.
- Battery panels drain with elapsed story time and charge while `charging`,
  using panel `drainPerHour`/`chargePerHour`, diagram `deviceDefaults.battery`
  or built-in placeholders (1 and 20 percent per hour), which are not device
  facts: take rates from the source or label them as estimates. A step's
  `drain` adds a one-time cost; `charge` anchors a known reading.
- The validator warns about unparsable times, time going backward on a path and
  steps after the story end. Diagrams using the feature declare
  `flow.story-time`, so older viewers show an upgrade notice. Specs without
  `storyTime` render exactly as before.
- The workbench adds **Story time and device defaults** to the section
  inspector, **Story time** with the resolved time to the step inspector, battery
  rate fields and **Extra drain %**. See [story time](docs/step-time.md).

## Every step keeps its number on shared edges (2026-09-27)

- Steps that start on the same edge (repeated heartbeats, retries, daily
  reports) each get their own numbered coin. The coins sit side by side along
  that edge in step order, clear of the cards and arrowhead, and re-pack when
  a path or view hides some steps. A short or sharply bent edge gets a compact
  block of coins in reading order that stays off every card, floats included,
  moving wholly off the edge when a card covers the midpoint; the board grows
  if the coins need the room.
- Dimmed coins no longer have the edge line running through their numbers,
  and a dimmed step-colored coin fades less so its number stays readable.
- The "shares first edge" lint is gone. Keep each step's real hops; do not
  reorder `edges` or delete hops to give a step its own edge.

## Radar sensing panels and manual alarms (2026-09-19)

- Radar is the supported sensing panel; the old `pir` panel is retired from
  the renderer and picker. Repository examples now use Radar. For older specs,
  see the [migration recipe](cookbook/motion-detection.md).
- Subject movement, zone occupancy, and threshold changes no longer activate
  alarms. Set a panel's `alert: true` in a step to turn it on and `alert: false`
  to clear it. The state carries forward along the selected path.
- Authoring and review skills now describe manual Radar alarms and the complete
  panel modules, including shared helpers and builds for every viewer host.

## Live Home / Data flow views (2026-09-14)

- Readers can switch between a large home map and a large service diagram on
  published pages and in the workbench. One timeline follows the main view;
  selected paths, steps, widget state, playback, and board sizing stay intact.
- Existing sidebar homemaps get the switch automatically. `primaryPanel`
  chooses the opening layout; reader switches do not edit the spec. Workbench
  edits and skin changes retain the current focus, while an authored change to
  the default takes precedence. Explicit centerpieces of other panel types
  support the same switch using their title.

## Alternate branch boundary (2026-09-14)

- Fixed an off-by-one that colored the last shared step as the first alternate
  step. All shared-prefix steps now use shadows; the branch color starts at the
  first differing step. Paths that only share a prefix have no invented branch.
- The step inspector names every path affected by editing a shared step.
  Distinct branch captions and panel patches remain independent of the aligned
  happy-path step. Existing specs need no changes.

## Homemap visual polish (2026-09-14)

- Device icons, state badges, softly raised room walls, and people avatars make
  the home easier to read. Rooms reflect alerts, warnings, and visible occupants.
- Activity halos breathe, doors swing, signal paths flow, and moving subjects
  leave short fading trails. Unchanged repaints preserve running effects;
  immediate renders settle at their final state.
- All six skins use their own palette. Reduced motion, print, and the placement
  editor stay steady. Existing homemap specs receive the treatment automatically.

## Homemap as the centerpiece (2026-09-14)

- `diagram.primaryPanel` gives a chosen panel the main space, keeps playback
  beneath it, and places the supporting flow in a disclosure below. Panel
  rename/delete updates this reference; existing layouts keep their defaults.
- Homemaps gain room outlines, visible device states, and static signal arrows
  that remain readable while paused or with reduced motion.
- Every homemap now has a step inspector with inherited device states, subject
  drag/tap placement, coordinates, hide/show/inherit, and signal controls.
  Sparse edits follow the selected path and support undo. Manual path/step
  transport keeps the inspector synchronized.
- Added a home-story starter with happy and internet-outage paths. See
  [Homemap editing](docs/homemap-workbench.md).

## Lane edge backgrounds follow the skin (2026-09-14)

- Fixed thick dark lines behind lane-routed edges in Pastel. The stroke that
  separates crossings now shares the diagram background color across all
  six skins and print, including when switching skins without rebuilding.

## Path chips start at step 1 (2026-09-14)

- Clicking any path chip starts its timeline at step 1, including the shared
  lead-in, and pauses playback. Clicking a numbered step still jumps directly
  to that position.

## Shared-step shadows (2026-09-14)

- Alternate path rows show shared steps before the fork at 35% opacity in
  their earlier path's color. Shadows remain clickable within that alternate;
  current and keyboard-focused steps use full opacity. Columns after a path
  ends stay empty.

## Failed communications (2026-09-14)

- Steps can mark existing edges as dropped in transit or not sent with
  `failures`. A dropped packet stops at an orange break and fades; a blocked
  send has a stop marker and no packet. Static markers and caption text keep
  the outcomes readable with reduced motion.
- Failed hops suppress successful delivery and automatic receiver focus,
  while other fan-out branches can deliver. Effects clear on step/path
  changes and Ambient. The alternate-path starter now shows the radio break.
- Per-hop Delivery controls and Add failed communication support source
  editing, undo, and node/edge reference cascades. See
  [Failed communications](docs/failed-communications.md).

## Alternate execution paths (2026-09-14)

- Added `diagram.paths`: named, colored sequences referencing shared steps.
  Path chips sit left of aligned step rows beneath the transport controls,
  leaving blank columns before a fork and after its ending. Each path controls
  its own playback length, node tones and folded panel state.
- Story steps can fork, rename, recolor and remove alternates, with path-specific
  append, duplicate and move actions, shared source editing and undo.
- Selected paths survive ordinary edits and copied deep links. The alternate
  paths starter contrasts six happy steps with a four-step dropped signal.

## Phone diagram legibility (2026-09-14)

- Routed diagrams now offer Auto, Fit width and Readable views. Narrow columns
  open at the designed label size with horizontal scrolling and a centered
  starting view. The legend stays visible; the diagram is keyboard focusable.
- View choices survive ordinary workbench edits and skin changes independently
  of playback, including diagrams without steps. Replacing a preview disposes
  its resize observers. Viewing state never enters the authored JSON.
- Reduced phone gutters across all six skins, larger view/mode buttons, and
  the missing mobile viewport tag for published pages. Print keeps fit sizing.

## Canary and firmware rollout stories (2026-09-14)

- New **rollout decisions** starter: hold for sufficient canary evidence,
  authorize then apply promotion, restore routing after failure, and stage /
  trial / confirm firmware while holding a later wave on mixed reports.
- Existing tiles, tables, budgets and checks keep deployed version, configured
  traffic and observed health separate. Unknown data stays unknown; firmware
  self-test success on v1 does not pass a v2 confirmation gate.
- Includes a complete missing-evidence cookbook example and four semantic
  regressions for denominator consistency, fresh-window resets, rollback scope
  and per-device boot facts. All measurements and policies are fictional.

## Story-step workbench editor (2026-09-14)

- Search captions, IDs, lanes, nodes, hops and panel IDs in a compact story
  list. Select across hidden tabs with exact JSON selection and retained list
  focus. Long stories use bounded pages of 200 matches.
- Append, duplicate and reorder through the existing undo pipeline. Copies
  keep complete patches and receive unique step IDs; state-only diagrams can
  now append edgeless beats. Native text editing and stale-source guards stay
  intact. Phone actions use a two-column layout.
- See [Story steps](docs/workbench-steps.md) for positional reveal thresholds,
  inherited state and repeated append semantics after structural edits.

## Stable workbench playback (2026-09-14)

- Click-through previews start paused; Play remains explicit. Selecting or
  editing pauses playback, and revealing a tab no longer restarts it.
- Rebuilding the preview disposes old intervals, delayed packets and caption
  transitions. Stale callbacks cannot advance a replacement board.
- Skin and ordinary inspector edits retain an unambiguous current step and
  preview mode. Removed or ambiguous steps use the default position. Published
  pages retain autoplay, including the reduced-motion gate.

## Replica position panel (2026-09-14)

- New `replicas` widget aligns up to eight positions against an explicit
  reference, comparing only matching sequence identities. Unknown and
  unrelated cursors stay outside the ruler; zero remains a known position.
- Reported lag, availability, role and observation labels are independent.
  Equal positions do not imply zero lag, availability, commit or read safety.
- Includes validator warnings, setup and step-patch controls, sparse/transient
  folding, a read-your-writes starter, and a device/cloud authoring recipe.
  Positions are bounded safe integers; opaque version/LSN parsing is deferred.

## Retry and circuit-breaker stories (2026-09-14)

- New **retries & circuits** starter: bounded retry success, rejection of an
  attempt that cannot fit before a deadline, and local circuit recovery.
- Offset timing, attempt outcomes, budgets, admission checks and circuit state
  use existing widgets. All values and outcomes are explicitly fictional.
- New agent cookbook recipe includes a complete failed-probe example and
  distinguishes caller timeouts, client backoff, retries, separate requests,
  local circuit rejections and actual dependency calls.
- Constrain the panel column's minimum width so wide tables scroll inside
  their panel instead of widening the phone page.

## Resizable workbench workspace (2026-09-14)

- Desktop dividers adjust editor width and inspector/JSON height, with pointer
  capture, keyboard increments, Home/End limits and double-click reset.
- Focus workspace hides reference material and keeps the scrolling preview
  beside the editor; Exit focus restores the previous page scroll.
- Saved dimensions remain independent of spec/draft/undo state, recover from
  unavailable storage, and clamp to preserve preview space on smaller windows.
- Phones use their actual device viewport and stacked panes with no dividers.
  See [workspace controls](docs/workbench-workspace.md).

## Effective-state workbench inspector (2026-09-14)

- Selected steps expose the folded state of every panel, including panels
  with no patch at that step. Ordinary values identify their initial/current/
  inherited source; `enterOnce` values are marked as transient.
- Logs, timeline arrays, buffer paints, notifications and inflight bars show
  computed input histories. Values come directly from the engine's reducer.
- Source buttons select exact authored values, and read-only snapshot JSON
  can be selected for copying. Source edits clear stale results immediately;
  refresh recalculates the view without changing the document.

## Trace preview and focused import (2026-09-14)

- Preview up to 10,000 trace events before replacing the workbench document.
  Search bounded span results with subtree sizes; focus a subtree or a service
  plus its descendants. Selections above 200 spans / 30 services remain
  previewable and need a narrower focus, with no silent trimming.
- Focus preserves child timing, original parent IDs and stable service IDs.
  Counts, boundary cuts, ancestor breadcrumbs and the rebased timing origin
  remain explicit. Clear focus returns to the loaded source export.
- The CLI shares preview/focus logic through `--preview`, `--root-span` and
  `--service`. Stale previews and pending file reads cannot replace a document.

## Inside-service timing (2026-09-14)

- The new `trace` panel shows inclusive duration, child-covered time and the
  uncovered remainder for a selected span. Overlapping direct children count
  once; service coverage also unions nested spans. Original timing is retained.
- A service picker and operation buttons navigate the shared stepper, keeping
  topology, waterfall and span details synchronized. Same-service operations,
  parent IDs, errors, missing parents and skewed intervals remain visible.
- Includes import integration, picker preset, setup/patch fields, contract
  documentation, updated starters and 13 focused timing regressions.

## Complex trace layouts (2026-09-14)

- Trace imports now support 30 services and choose dependency rows, grouping
  cycles before ranking and reducing crossings with neighbour ordering.
- Opt-in `routing: "lanes"` reserves connector ports and horizontal tracks,
  routes around cards, and separates remaining crossings visually. Existing
  authored curve layouts retain their behavior.
- Readable size / Fit width toggles support exploring dense boards on phones.
  Added a fictional 24-span, 17-service starter and geometric regression tests
  for cycles, shared dependencies, fan-out, long links and dense graphs.

## Trace import and software design panels (2026-09-14)

- Honeycomb event JSON can be pasted or opened in the workbench and converted
  into an editable service diagram, timed waterfall, and per-span inspection
  steps. Custom column mappings, trace selection, source links, completeness
  warnings, and undoable import are included. `tools/trace2spec.js` shares the
  same local converter for agent workflows. No account connection is required.
- Waterfall spans accept `startMs` and `error:true`. Concurrent and nested
  spans retain their offsets; totals report elapsed extent instead of adding
  overlapping durations. Existing sequential waterfalls retain their behavior.
- Three panels broaden the catalog to 23 types: `table` for data snapshots,
  `checks` for authored decisions, and `budget` for explicit resource limits.
  Each includes validation, picker templates, setup/patch controls, selective
  contract documentation, and a software/IoT starter.
- A searchable document outline (⌘/Ctrl K) finds sections, nodes, groups,
  edges, panels, and steps across hidden tabs. Preview sizing now uses the
  available container width; editor sections scroll without covering controls.
- Added a ranked 20-feature roadmap, trace import guide, software authoring
  recipe, and fictional trace fixture. Regression validation: 380 Node tests,
  158 Python tests, and browser checks of import failures, span selection,
  undo/redo, hidden-tab navigation, and forward/backward panel state.

## Safety recipes: cross-region failover + event-store replication (2026-09-05)

- Two backend safety scenarios join the atlas as HLD + generated page:
  `hearthline-failover` (a monitored alarm surviving the loss of a region:
  journal-first acknowledgment, connect-driven watermark reconciliation
  with a hello/hello-ack exchange, panel retention as the durability
  anchor, tickets keyed by a stable incident id so delivery is
  at-least-once with an exactly-once ticket effect, epoch fencing against
  split brain, gap-free failback) and `halovista-mirrorline` (a replicated
  event store: quorum writes with a 14 ms budget, read-your-writes
  routing, an election that keeps writes BLOCKED until a new sync replica
  reaches parity, fenced-tail rewind on rejoin, RPO 0 for acknowledged
  records).
- Externally Codex-reviewed to NO MAJORS across five cycles; the loop
  removed two unsound protocol lessons (an ack-before-replication
  durability claim; a quorum-violating write resume), an event/incident
  key confusion, a directionally impossible wire exchange, and a diagram
  that drew the ack the wrong way. The shipped recipes teach the corrected
  models consistently across HLD prose, wire contracts, plan tables,
  specs, and rendered pages.


## IoT visualization atlas (2026-09-05)

- **Five new inspector widgets** (each Codex-reviewed across a 4-cycle loop
  to NO MAJORS): `battery` (charge where LOW is bad: glyph, source/trend/
  cold/forecast row, per-step sparkline), `buffer` (segmented strip with
  cumulative `mark` range paints, wholesale-reset semantics, fold-time
  compaction), `radar` (wedge/full-circle distance rings, threshold alerts,
  sector or polygon zones with computed occupancy, engine-derived visit
  track, POLAR authoring via `scale` so specs write real units), `signal`
  (per-link health rows: ok/weak/retrying/lost/jammed, transport tags),
  `tiles` (fleet grid with a declared state vocabulary).
- **Research + fictional universe**: `docs/research/` carries the device
  catalog (27 vendors, 159 use cases), a sourced 2026 market scan, and the
  use-case-to-widget matrix. `docs/hlds/` carries ten fictional-product
  HLDs (radar doorbell, mmWave presence sensor, cloud ecosystem, offline-
  buffer cam, local AI hub, AA-battery cam, PoE NVR fleet, off-grid solar
  cam, monitored alarm, Matter hub-camera), each ending in a mechanical
  "Visualization plan" a cheap agent converts with at most documented
  field-name translation to the shipped widget contracts.
- **Ten new example pages** under `examples/<family>/`, each generated from
  its HLD by a page agent through `tools/page_build.py` (validate with 0
  errors/0 warnings, inject, manifest update — file-locked for parallel
  agents) following `cookbook/hld-to-page.md` (since superseded by the
  `.claude/skills/hld-to-page/SKILL.md` skill). Browsing surface:
  `tools/build_index.py` generates `examples/index.html` from
  `examples/manifest.json` (13 pages); `tests/test_index.py` gates
  completeness and drift.
- **Cookbook grew four recipes** (recording buffers, radar range, link
  health, fleet dashboard) and the page-conversion runbook.
- **Validator hardening driven by agent feedback**: duplicate from→to edge
  declarations warn (the engine keys edges by that string), unknown
  per-link signal fields warn (caught three `rssi` slips), radar patches
  fully checked, degenerate sectors rejected, message texts aligned to
  exact model behavior.


## Panels stop restarting animations on every step (2026-09-05)

- **Unchanged-markup skip.** `renderPanelBody` now compares the widget's new
  markup against what the host already shows and leaves the DOM alone when
  identical — so a step that does not patch a panel no longer restarts its
  animations or timers (viewfinder walk-in, REC timecode, pir sweep/pings,
  LED pulses all continue across steps).
- **Viewfinder surgical mode swap.** A `screen` panel transition between two
  scene-showing modes (live / rec / save) swaps only the mode class and the
  overlay chips and keeps the scene subtree, so the walker's animation state
  survives live→rec→save instead of replaying the walk-in three times.
  Off/boot transitions still rebuild (different scene subtree, and the
  walk-in replay there is the intended narrative).
- **Zoneframe pattern id is per-host** (was per-render), so identical
  zoneframe markup is recognized as identical. Render-level tests cover the
  skip and the surgical swap.

## Agent cookbook (2026-09-05)

- **New `cookbook/` directory** — task-shaped recipes for authoring agents,
  one file per common request: `temperature.md` (thermo thresholds),
  `battery-level.md` (gauge drain + low event; documents why thermo's
  high-is-bad zones do not fit a battery), `motion-detection.md` (pir
  geometry rules — y-down coordinates, facing table, full-cone-fit rule, a
  pre-inject verification snippet), `wake-message.md` (mailbox + wake line),
  `persistent-when-awake.md` (socket edge only in awake steps),
  `camera-to-cloud-via-lp-mqtt.md` (two-hop relay in one packet-chained
  step), `soc-egress-routing.md` (persistent OR MQTT, lane-tagged choice),
  and `adjustments.md` — a phrase-to-knob table mapping visual feedback
  ("move that up and to the right a little") to the exact spec field, with
  the non-adjustable engine constants named so an agent says so instead of
  guessing.
- **Drift gate**: `tests/test_cookbook.py` extracts every ```json fence in
  `cookbook/` and requires the real validator CLI to report 0 errors and
  0 warnings — recipes cannot drift from the engine or teach a linted
  pattern.
- Checklist step 7 in `contract/authoring-contract.md` (added earlier today)
  now has its worked counterparts; the contract points at the cookbook, and
  README documents the directory.
- **Review hardening (external Codex review, 6 cycles to NO MAJORS).** The
  cone-visibility guidance was corrected twice (nearest-edge guarantee +
  exact arc-point check instead of a facing-direction rule; explicit
  visible/exits verdict computed on unrounded coordinates) and its stroke
  caveat settled at the provable worst case (default miter limit caps join
  spikes at 3 px — keep bounds 3 px inside the frame). The cookbook drift
  gate was split so its node-independent checks run even without node. One
  reviewer finding (sampled arc points vs the ideal arc) was disputed with
  render-level evidence and WITHDRAWN — the engine draws the polygon from
  those same points.

## New `thermo` panel + animated `pir` widget (2026-09-05)

- **`thermo` inspector panel.** A temperature readout against declared
  warning / critical-shutdown thresholds: numeric readout + zone chip, a
  threshold track (shaded warn/crit bands, tick marks, a value fill that
  animates between steps), and a per-step history sparkline that plots every
  step's folded value faintly and reveals the bright line up to the current
  step. The engine COMPUTES the zone (NOMINAL / WARNING / CRITICAL) from the
  value; `label` overrides only the chip text (e.g. "HP CORE OFF"). Pure
  `thermoModel` (node-tested), themed for both skins, validator checks
  (non-numeric fields, max<=min, warn>crit), authoring-contract entry.
  `renderPanelBody` now receives the panel's full folded state array + step
  index so the sparkline can track the whole timeline.
- **`pir` widget animation.** The subject dot now GLIDES from its previous
  position on a step change (with a fading ghost + dashed trail), a sweep
  beam scans the cone, the sensor emits ping rings, the cone breathes while
  clear, and a clear→tripped transition fires one-shot cues (cone flash,
  ripple at the subject, status-pill blink) — gated so they do NOT replay on
  every step while already tripped. All motion suppressed under
  prefers-reduced-motion (the engine also skips emitting the ambient
  elements).
- **Review hardening (external Codex review, 4 cycles to NO MAJORS).**
  (1) pir one-shot trip cues fire only when the previous render was
  explicitly clear — a panel whose first render is already tripped no longer
  flashes. (2) Non-finite numbers (JSON `1e400` → Infinity) are treated as
  absent everywhere in the thermo path — model thresholds and value, the
  sparkline history, and new validator warnings on non-finite
  min/max/warn/crit, `initial.value`, and per-step patched `value` — so NaN
  can never reach an SVG/CSS attribute. (3) The thermo sparkline breaks into
  segments at a no-data step instead of drawing a line across the gap
  (render-level test via a stub host).
- **Doorbell example: new "Thermal envelope" section** exercising both — a
  PIR walk-up wakes Vision HP, the die climbs through the 75 °C warn line
  (throttle) to 95 °C critical (chip powers off mid-stream), and Sentry LP,
  still on the network, publishes the thermal event and the resident push
  while the hot chip is off; recovery below re-arm.

## Float placement: direction-aware edges + dx/dy nudge (2026-09-05)

- **Direction-aware float edges.** An edge between a float and a row node now
  attaches on the side each node faces vertically: a float *below* its partner
  connects to the partner's BOTTOM (previously it always looped to the top), a
  float above connects to the top. Fixes return arrows (e.g. an Aperture float
  feeding a RECORDING_UPDATE back up to REM) routing behind the target tile.
- **Float `dx` / `dy` nudge.** A float spec accepts optional `dx`/`dy` (px) to
  shift it from its auto position — a negative `dy` raises a below float pinned
  under a tall last row up into the inter-row gap. Manual override in the spirit
  of `bend` / `labelDx`.

## New `pir` panel: IR/PIR sensor field-of-view cone (2026-09-05)

- **`pir` inspector panel.** A mounted IR/PIR sensor projects a field-of-view
  cone over a 320×180 frame; a subject dot is tested against it and the engine
  COMPUTES tripped vs clear (coloring the subject and a status pill) rather than
  relying on the author to assert it. Declared with `sensor`, `cone`
  (`facing`/`spread`/`range`), and an optional `path`; patched per step via
  `subject`, `banner`, `status`, and an optional `tripped` override. Purpose:
  line-of-sight / wake-on-motion arguments — showing an approach that misses the
  cone (no wake) versus one that trips it. Pure `pirModel` (node-tested),
  render branch, CSS, and authoring-contract entry.

## Inline markup + nested bullets + board scroll fix (2026-09-04)

- **Inline markup** in `text`, `bullets`, and a contract card's `note`: a small
  escape-first (XSS-safe) subset — `**bold**`, `*italic*`, `` `code` ``, and
  `[label](https://url)` links (http/https only). Italics use `*` not `_`, so
  `snake_case` identifiers are left alone.
- **Nested bullets.** A bullet item may be a string or `{text, sub:[...items]}`;
  `sub` renders as an indented child list and may recurse. Lets a page mirror
  the layered bullet structure of the source design doc.
- **Bulleting-style guidance** added to the authoring contract: reproduce the
  source doc's bullets (many specific, nested sub-points, bold the subject,
  italicize emphasis, inline code and permalinks) instead of flattening to
  prose.
- **Board scrollbar fix.** A diagram sharing its row with a panel column no
  longer shows a spurious horizontal scrollbar: the 980px svg min-width is
  dropped in the `haspanels` layout so the diagram scales to the narrower
  board column instead of overflowing it.

## Tab highlight + queue fixed-height + brighter permalinks (2026-09-04)

- **Tab highlight.** A tab may set `"highlight": true` (or a named accent /
  `#RRGGBB`) to stand out in the tab bar with a leading dot and an accented
  border/label. Intended for marking a subset of tabs, e.g. a proposal versus
  the current state. Default highlight color is violet.
- **Queue widget fixed height.** The `queue` panel now reserves a constant
  height across all four states: the directional-context row (from/to) and the
  waiting-on reason line are always emitted (populated only in the relevant
  state) and clamped, so the reason length and state transitions no longer
  reflow the panel column or the step bar below it.
- **Brighter permalinks.** Node `↗` and contract-field `↗` links render in the
  accent color instead of muted grey, so authored permalinks read as present
  at a glance.

## Queue widget — directional context + waiting-on reason (2026-09-04)

- The `queue` panel gains three optional per-step string fields that make the
  handoff explicit in the widget itself: `from` (arrival context, rendered
  under the in-arrow during `enqueue`), `to` (departure context, rendered
  under the out-arrow during `dequeue`), and `reason` (a waiting-on line
  rendered while `held`; patch it alone on later held steps to narrate
  progress). Non-string values warn with field paths and are ignored; all
  three are carried like other patch fields and only the state-relevant one
  renders. Reduced motion renders the context statically; print shows the
  held label plus the reason. Demonstrated in the doorbell example (the
  Sentry LP mailbox now says where the stream command came from, why it is
  waiting, and that Vision HP takes it) and minimally in the workbench demo.

## Edge routing — straight-drop preference + node-avoidance pass (2026-09-04)

- **Straight-drop preference** — a cross-row edge whose endpoint x-centers
  align within 40px renders as a straight vertical drop; within 96px it gets
  a minimal vertical-tangent S. This intercepts x-aligned serpentine wrap
  edges too, so a wrap junction whose columns line up (the atlas Doorbell
  Moment's Pulse Events → Herald Push) drops straight instead of looping
  around the page margin. Genuinely offset pairs keep their curved routes.
- **Node-avoidance pass** — after layout and the parallel-edge offsets, every
  edge path is sampled against every foreign node card (3px margin); an
  intersecting edge tries a bounded, deterministic candidate set of sideways
  detours (left/up first at each magnitude, magnitudes ascending) and keeps
  the first clean one, else the best-scoring one. Fixed five real
  edge-through-card crossings in the shipped examples; labels re-place off
  the final routed paths. Engine-owned behavior — zero new spec vocabulary;
  author `bend`/`labelDx`/`labelDy` still win where set.
- Workbench in-page reference and demo caught up with the authoring
  capabilities wave: the schema table and agent-contract block now cover the
  `queue` panel and the message-contract card, and the demo spec renders one
  of each (a Relay queue holding the pump command, and the command-publish
  envelope with a hot `version` row and per-field permalinks).

## Authoring capabilities — queue panel, message-contract card, field permalinks (2026-09-04)

- **`queue` panel type** — a mailbox widget showing a message enqueued →
  held → dequeued (a low-power chip holding a command while a bigger chip
  boots). States `empty | enqueue | held | dequeue`, `label` carried across
  steps; CSS-driven animation gated by reduced motion; the held label prints
  statically (the only widget shown in print). Unknown state tokens fall back
  to `empty` with a validator warning. Demonstrated in
  `examples/doorbell/doorbell.spec.json`: the Sentry LP mailbox holds
  "STREAM cmd" across Vision HP's wake and boot steps.
- **Section `contract` card** — an "on the wire" field table on any section:
  `{title?, source?, fields:[{k, v?, g?, hot?, link?}], note?}`. Keys and
  values render monospace; `hot: true` rows are emphasized; the title reuses
  the section "source ↗" chip. Malformed cards degrade with warnings, never
  errors. Demonstrated in the doorbell spec (motion event) and the cumulus
  v2 spec (command publish).
- **Field-level permalinks** — every contract-card row (and the card itself)
  takes an optional `link`/`source` URL, rendered as the small ↗ affordance
  nodes and steps already have (new tab, `rel=noopener`); non-string links
  are ignored with a warning. Contract-card links are hidden in print like
  the other link affordances.

## DX wave — validator CLI, lint rules, contract version, adjacent-file specs (2026-09-04)

- **`tools/validate.js`** — validator + lint CLI (`node tools/validate.js
  [--quiet] <spec.json>...`): errors, warnings, and lint findings with field
  paths; exit 1 on errors. Loads the shipped `src/validator.js` +
  `src/engine.js`, so CLI and in-page results cannot drift. This closes the
  authoring agent's emit → validate → fix loop without a browser.
- **Lint rules** (advisory, surfaced by the CLI and the workbench, never
  errors): edge label longer than its edge can carry; >4 edges crossing one
  row corridor; two steps sharing a first edge (coin collision); declared but
  unused protocols; diagrams with 3+ rows.
- **Contract version** — the authoring contract is version **1**; specs may
  declare `page.contract: "1"`. Policy: the engine warns (never blocks) when
  a spec declares a different MAJOR version; additive schema changes keep the
  major, breaking changes bump it and the engine keeps rendering older majors
  best-effort with the warning as the signal to re-emit the spec.
- **Adjacent-file specs** — an http(s)-served template page still holding the
  built-in demo (marker `__demo`) accepts `?spec=relative/path.json`;
  `file://` cannot fetch, so injection remains the default distribution mode.
- **CI/node parity** — the node test job uses the `tests/*.test.js` glob
  (a bare directory argument behaves differently across node majors); the
  same invocation is documented in the README, and CI now also runs the
  validator CLI over all four example specs.
- Planned, not built: the spec-version diff view (two specs → visual
  before/after).

## Widgets wave — waterfall, orbit, zoneframe, xray + Atlas v2 (2026-09-04)

Four new inspector-panel widget types (schema additions, documented in the
authoring contract):
- **`waterfall`** — latency spans on one shared Gantt scale with a running
  total; patched via `{reveal, highlight, total}`. Declared `spans:[{id,
  label, ms}]`.
- **`orbit`** — a state machine on a ring; the current state enlarges,
  colors, and pulses (pulse disabled under reduced motion); patched via
  `{state, via}`. Declared `states:[...]` + optional per-state `colors`.
- **`zoneframe`** — a 320×180 camera frame with armed / ignored /
  masked-crosshatch zone polygons, a subject dot, and a verdict banner
  (`alert` / `suppress` / `never-captured`); patched via `{zones, subject,
  verdict}`. A `zones` patch replaces the zones state array wholesale.
- **`xray`** — nested encryption envelopes, outermost first; open layers draw
  dashed/unlocked and a footer states whether the payload is readable at the
  current hop; patched via `{hop, layers}`. A `layers` patch replaces the
  layers state array wholesale.

Validator: the four types join `PANEL_TYPES`; each warns (with field paths)
when its declaration is missing spans/states/zones/layers, and zoneframe
checks per-zone point counts.

Atlas v2 (`examples/doorbell-atlas/`): declares `page.lanes` (NET/DEV/CAM);
tab 1 gains the 640 ms latency waterfall revealed step by step; tab 2 gains
the live-view screen widget (off → boot → live); tab 3 gains the zoneframe
with a walking subject, a masked-window blackout, and an alert verdict; the
E2EE section gains the xray who-can-decrypt panel; new tab 7 "Offline &
Recovery" covers local-only operation (chime over 915 MHz, 72 h flash ring)
and the reconnect/backfill flow, with orbit connectivity dials tracking
ONLINE → DEGRADED → OFFLINE → RECOVERING → ONLINE.

## Wave 2 — deep links, presenter mode, print view, layout auto-cleanup (2026-09-04)

Viewer features (no authoring changes required):
- **Deep links** — the flowview page mirrors its state in the URL hash
  (`#t=<tab-slug>&m=<step|ambient>&s=<step id or number>`), read on load and
  written with `replaceState` on every tab/step/mode change. The step part
  addresses the first stepper of the active tab. Workbench pages skip deep
  links (the editor re-renders freely).
- **Stable step ids** — optional `steps[n].id` (e.g. `"ota.3"`), shown subtly
  on the caption line and addressable via `s=` in deep links. Duplicate ids
  warn with a field path.
- **Presenter mode** — a PRESENT button (flowview pages) enters fullscreen
  with enlarged captions; ArrowLeft/ArrowRight step, Space plays/pauses,
  digits 1–9 switch tabs, Esc exits.
- **Print stylesheet** — printing forces a light ground on either skin, stops
  all animation, hides controls, shows every tab, hides the panel column, and
  prints each board's step captions as a numbered list beneath it.

Layout auto-cleanup (specs need no manual nudges in the normal case):
- **Label collision pass** — after render, labels are measured (getBBox) and
  greedily nudged off nodes, step coins, sampled edge paths, and each other.
  Author-nudged labels (`labelDx`/`labelDy`) are treated as fixed.
- **Parallel-edge auto-offset** — edges sharing a node side fan their attach
  points apart; forward/return edges between the same node pair bow apart
  with opposite bends; same-row edges skipping over intermediate slots arc
  above the row. An author-set `bend` disables the auto bend for that edge.
- **Float spread + `side:"below"`** — floats sharing a side are spread apart
  automatically; floats may render below the last row.
- The engine-owned doorbell example spec dropped all 6 of its manual nudge
  fields; a geometry acceptance test (estimated text metrics) asserts the
  nudge-free doorbell, cumulus v2, and atlas specs resolve without label
  collisions.

Infrastructure: node test invocation pinned to `tests/engine.test.js` (newer
node globs would try the python files); 15 new node tests (36 total).

## Wave 1 — single-source engine, tests + CI, inspector panels (2026-09-04)

Engine / schema (all additive; existing specs render unchanged):
- **Edgeless steps** — a step may carry `nodes:[...]` and/or panel patches
  instead of `edge`/`edges`; it lights nodes directly (a boot, a state change
  with no message). Steps with nothing to show warn instead of vanishing.
- **Step lanes** — `page.lanes` declares lane colors; `steps[n].lane` shows a
  colored pill on the caption line (NET / DEV / CAM).
- **Ordered packet chains** — multi-edge steps fire their packet dots in list
  order with a 450 ms stagger, so a two-hop delivery reads as two hops.
- **Containment groups** — `diagram.groups` + `nodes.<id>.group` draw a
  dashed, titled boundary around member nodes; an edge between members of one
  stack column renders as a straight vertical interconnect (interrupt line).
- **Inspector panels** — `diagram.panels` declares synchronized widgets beside
  the board: `state` (enum readout + chip rail), `leds` (on/off/tx/rx dots),
  `gauge` (numeric bar), `log` (appending event lines), `screen` (viewfinder
  with off/boot/live/rec/save modes, blinking REC + timecode, save banner).
  Steps carry SPARSE `panels` patches; the engine folds them into complete
  per-step state at load, so any step jump is consistent. `log` patches
  append; `enterOnce` applies only at its own step.
- **Stock scenes** — `person-at-door-night`, `package-drop`, `static-noise`
  for the screen widget.

Build / infrastructure:
- **Single-sourced engine** — the engine now lives once in `src/` and
  `tools/build.py` assembles both committed single-file pages
  (`template/flowview.html`, `workbench/flowspec.html`). The two previously
  divergent engine copies are unified.
- **Tests** — `tests/test_inject.py` (injection anchoring incl. the
  comment-trap regression, title-from-spec, `</script` refusal),
  `tests/test_build.py` (determinism, one spec block, shared engine chunk
  identical across outputs), `tests/engine.test.js` (validator against the
  example specs and seeded failures, layout math, panel folding) — 11 python
  + 21 node tests, zero dependencies.
- **CI** — `.github/workflows/ci.yml`: python tests, node tests, and an
  examples-build job that rebuilds from src (fails if committed outputs
  drift) and injects both example specs.

Example:
- `examples/doorbell/doorbell.spec.json` — the northstar acceptance gate:
  the two-chip doorbell (containment group + WAKE_INT interconnect), five
  synchronized panels (wake-state machine, board LEDs, power gauge,
  viewfinder hitting the REC moment, event log), 12 lanes-tagged steps, new
  `rtp` protocol in the legend — all from pure JSON, rendered to
  `examples/doorbell/doorbell-from-spec.html` by `tools/inject.py`.

## Atlas v1 (2026-09-04)

- `examples/doorbell-atlas/` — six-tab Doorbell Feature Atlas page authored
  as a spec against the pre-wave-1 engine (PR #1).

## Initial import (2026-09-04)

- Template, injection tool, authoring contract, workbench, Cumulus end-to-end
  example, hand-built mockups.
