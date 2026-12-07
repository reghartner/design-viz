---
name: live-status-board
description: Author a Flowview live-status board (an "Epic Status board") with live Jira state (grey to do, blue in progress, green done, red blocked or missing) and, when explicitly requested, production metrics/proof. Load for live Jira, ticket tracking, metrics, traffic, Grafana, Honeycomb, Loki, CloudWatch or proof on a diagram; plain Flowview authoring stays on hld-to-page.
---

# Live-status board

Load this skill for a board that must show live ticket state or explicit
production metrics/proof. It adds tracking to ordinary Flowview authoring; it
does not replace hld-to-page for the story, nodes, edges and steps. Do not apply
it to a plain diagram. Document editing is desktop-only.

Read these on demand, not up front: `docs/live-status.md` (state model,
rendering, demo mode, publishing), the `tracking` paragraphs of
`contract/authoring-contract.md`, the worked example
`examples/live-status/live-status.spec.json` with its
`live-status.timeline.json`, and
`deploy/cloudflare/mock-atlassian-mcp/README.md` for the mock server.

## Metrics requests (conditional)

Only when the request mentions metrics, traffic, Grafana, Honeycomb, Loki, CloudWatch or
proof, read [Metrics authoring](metrics.md). That chapter applies to every
carrier: local nodes and edges, direct and nested imported carriers, consumer
overlays, and carriers on the detail page the loader actually selects. A
metrics-only request does not require Jira; never invent an Epic, tickets or
ticket status to use telemetry. A request with none of these signals does not
load the chapter.

For feature metrics, start with the scoped Jira tickets and linked PR diffs:
identify the new queues/topics/pipes/routes and their instrumentation, then
find only indicators proving that feature path in its deployed environment.
Use the Metrics chapter's evidence mapping and gap rules; broad service health
is not the default evidence for new work.

### Find a trace from a log line (Load trace lookups)

When the field that tells traces apart is only on a Loki log line, not a span
attribute, add `tracking.telemetry.lookups` so readers can find the trace in
Status → Trace → **Load trace**. The board needs a trace connection and
`tracking.telemetry.grafana.loki`. For a company whose camera model is structured
metadata on the line `Handling camera stats message`, next to `trace_id` and
`span_id`:

```json
{"tracking": {"telemetry": {"lookups": {"camera-model": {
  "label": "Camera model",
  "query": "{env=\"$env\"} |= \"Handling camera stats message\" | cameraModel=\"$value\"",
  "values": ["arch", "wren"]
}}}}}
```

The reader picks or types a value; one `query_loki_logs` call over the Load trace
lookback lists up to 10 newest lines (time, line, trace ID), and **Load** loads
that trace and focuses the line's span. Readers can also type a LogQL log query.
Use only a query and field names verified on a real line; set `fields: {traceId,
spanId}` when the IDs are not `trace_id` / `span_id`. Suggested `values` need a
`$value` slot. Declare `query_loki_logs` on the Grafana connector
(`tools/inject.py` adds it). Contract:
[Find a trace from a log line](../../../docs/live-status.md#find-a-trace-from-a-log-line).

## 0. The interaction

The usual request is "give me an Epic Status board for DOOR-100". The agent
then: reads the epic's child stories from Jira (through the author's
connector, or asks the author to paste the list when no connector is available
to the agent), proposes which story delivers which node or edge, settles the
open facts below in one batch, writes the spec, and asks the author to
authorize publishing. With that authorization it builds and publishes the
artifact and republishes it after every later accepted change; without it, it
delivers the spec (and built HTML only when standalone output was explicitly
requested). Stories the agent cannot place stay
off the diagram on purpose: the panel's Tickets table lists included children of the
linked epic and tags the unplaced ones NOT ON DIAGRAM (a small chip under the
key; the table's **Not on diagram first** toggle lists them at the top), so the
author can decide later. Mention them in the hand-over message as well.

Where the author sees real colors: only in the published artifact. The
Workbench never calls Jira; its **Demo live status** shows sample colors so
the layout can be checked. So, once publishing is authorized, after each spec
change the agent rebuilds and republishes to the same artifact URL (section
4), then tells the author to reload. A publish that creates a new artifact loses the old one's comments.

Parent scope uses the existing `tracking.jira.epic` field (one key or an array).
The desktop document control is **Tracking → Parent**. Jira metadata detects
Epic versus Initiative: an Initiative discovers its child Epics and their stories,
with distinct story totals and an Epic label per story. Do not add an authored
initiative field or infer type from a key prefix. Use `parent = KEY` for each
level when researching the hierarchy. Containers do not become story carriers
merely because they were returned by a parent query. The offline Workbench demo
cannot detect type without Jira; explicit runtime/demo metadata is documented in
`docs/live-status.md`. “Diagram ready to demo” remains about primary-path carriers.

Use `tracking.jira.exclude: ["DOOR-108"]` for inherited stories outside the
board's purpose. Desktop **Status board settings → Jira → Exclude story** adds
keys; remove controls undo exclusions. Each edit has one Undo/Redo and survives
export. Invalid keys or a non-array value warn and are ignored.

Count distinct (parent stories minus source-page exclusions) plus manual
node/edge tickets plus displayed upstream dependency stories, including those
outside the initiative. Manual tickets and needed dependencies add excluded
keys back; each loaded approved source applies its own exclusions. Containers
never count, and unknown status counts in the denominator but never as done.
The reader's **Excluded stories** list shows keys and inclusion overrides; it
has no editing controls. Story counts and waiting use displayed story rows;
carrier paint/readiness remain separate. Inspect a waiting row's unmet upstream
links before changing status or removing a real dependency.

## 1. Settle the tracking facts before writing JSON

Ask the author, in one batch, only what the source does not already state:

- **Carriers.** Which Jira keys or browse URLs deliver each node and each edge. A node is a
  thing a team builds; an edge is an integration between two of them. Edges
  often carry the cross-team ticket. Steps, coins and chips never carry
  tickets; they derive their state from the nodes and edges they involve.
- **Teams.** Which `lanes` exist and which step belongs to which lane. Lane
  chips are omitted from status-board step captions. Beneath the step's text,
  each Jira ticket appears on its own line with its state, derived from nodes
  explicitly added to the step and selected edges, including failed edges.
  A delivered edge highlights both endpoints and a failed edge its source,
  without adding endpoint-node tickets to the list; add those endpoints to the step's `nodes` when their work belongs in that step.
  Keys are deduplicated within each step. Aggregate captions, coin states and
  readiness still include edge endpoints. Unresolved keys say No status.
- **Step subsets.** When a step is about only some of a lit node's or edge's
  stories, set the step's `ticketFilter` to those keys (`"ticketFilter":["FW-45"]`).
  The step's coin, caption and ticket list then use only them; carriers keep all
  of theirs. Keys may come from a lit node's same-page drill-down section, not from a
  remote detail. A key the step does not light warns and is ignored.
  See `docs/live-status.md` § Step ticket filters.
- **Blocked.** The overlay marks a ticket blocked when Jira has it Flagged
  (JQL `Flagged = Impediment`) or its status name contains "block". Confirm
  the team uses one of those; otherwise blockers will not show.
- **Jira site.** The absolute site URL for `page.tracking.jira.site`, used to
  pick the right Atlassian resource and to link keys.
- **Stale threshold.** `tracking.staleDays` (default 7): active work not
  updated for longer gets a stale ring without changing its color.
- **PR links.** Pull-request URLs the author wants shown as icons in the PRs
  column and the carrier popover. With the viewer's GitHub connector the icons
  take the pull request's state, checks and review (tooltip and colour, inside
  the panel only); without it they stay plain icons and Jira's Development
  count (open or merged; other states are dropped) is the only PR evidence.
- **GitHub scope.** `tracking.github`: `{"repos": ["owner/repo", ...]}` or
  `{"org": "name"}`. Pull requests are discovered by searching each ticket key
  in titles and bodies within that scope; without it only the authored PRs'
  repositories are searched. Ask which repositories carry the epic's work.

## 2. Author the spec

Write the diagram as usual, then add, per node or edge, `"tickets": ["HW-123"]`
and optionally `"prs": ["https://..."]`. Keys must match
`^[A-Z][A-Z0-9_]+-[0-9]+$` exactly (case sensitive). Carrier tickets also accept
absolute HTTP(S) Jira browse URLs, for example
`"tickets": ["https://acme.atlassian.net/browse/HW-123"]`; self-hosted context
paths, query strings and fragments are supported. References deduplicate by
key; authored links remain available without a page Jira site. Imported carriers
use `topologyImports[].nodeTracking` / `edgeTracking` with the same grammar.
Parent roots and dependency pairs remain key-only. Put
`"tracking": {"jira": {"site": "https://<site>.atlassian.net"}, "github": {"repos": ["acme/firmware"]}, "staleDays": 7}`
on `page` beside `title` (omit `github` when no repositories are known), and list `flow.live-status` under
`page.flowview.features`. The spec stores ticket references only, never status.

### Always add the Live status panel

Add this to the diagram so the rollup is visible on open. The default profile
puts the panel in the left half and the diagram, with its step controls attached,
in the right half; narrow hosts stack them. Use all three host profiles.

```json
{
  "panels": [{"id":"status", "type":"live-status", "title":"Epic status"},
             {"id":"history", "type":"edit-history", "title":"Edit history"}],
  "sectionLayout": {"columns":24,
    "default": [
      {"panel":"status","x":0,"y":0,"w":12,"h":27},
      {"x":12,"y":0,"w":12,"h":21},
      {"controls":"steps","attachTo":"diagram","x":12,"y":30,"w":12,"h":5},
      {"panel":"history","x":0,"y":35,"w":24,"h":8}
    ],
    "backstage": [
      {"x":0,"y":0,"w":24,"h":10},
      {"controls":"steps","x":0,"y":10,"w":24,"h":6},
      {"panel":"status","x":0,"y":16,"w":24,"h":16},
      {"panel":"history","x":0,"y":32,"w":24,"h":8}
    ],
    "confluence": [
      {"x":0,"y":0,"w":24,"h":10},
      {"controls":"steps","x":0,"y":10,"w":24,"h":6},
      {"panel":"status","x":0,"y":16,"w":24,"h":16},
      {"panel":"history","x":0,"y":32,"w":24,"h":8}
    ]
  }
}
```

Add by default the `status-controls` panel (`{"id":"controls","type":"status-controls","title":"Status controls"}`,
the view controls) and two Views: put the arrangement above in
`"layouts":[{"id":"standard","name":"Standard","presentation":"standard","sectionLayout":…}]` with a
`{"panel":"controls",…,"hidden":true}` tile per profile, then `{"id":"explore","name":"Explore","presentation":"explore"}`
with controls shown, history hidden and its `exploreLayout`; `"defaultLayout":"standard"`; page `"contentsOpen":false`. Copy
`src/starters/epic-status-board.json`; see "Status boards in Explore" in docs/live-status.md.

The `edit-history` panel (#827) lists the entries of `page.editHistory`
(the board's Edit mode appends one per Save; your own change adds one agent
entry, section 4b)
newest first, below the board in every profile; a profile that does not name
it hides it. It needs no authored state. See `docs/live-status.md` § Edit history.

Rules of thumb:

- One to three keys per carrier. A carrier with many keys rolls up to its
  worst state and the popover becomes a long list.
- Put the integration ticket on the edge, the component ticket on the node,
  so a blocked integration shows as a rose broken edge (the engine's break
  glyph, with no text on the canvas; the blocking key is in the glyph's
  accessible name and in the carrier's popover) while the nodes keep their own
  color.
- Arrows are data flow, nothing more. Waiting comes from ticket dependencies
  (section 2b), never from edge direction.
- Every key you reference must exist in Jira, or it paints red as MISSING.
  That is the intended signal for a typo or a deleted ticket, so do not add
  placeholder keys.

Validate with `node tools/validate.js <spec.json>`; tracking problems are
warnings, never errors. In the Workbench the same fields live under
**Inspect → Tracking** on a selected node or connection, and **Demo live
status** beside Preview paints sample colors without touching Jira.

## 2b. Dependencies

Waiting is dependency evidence: ticket X waits while an upstream ticket Y is not
done (grey, raised hand) or is blocked or missing (red, alarm); a done upstream
shows a green check. Two sources merge:
Jira issue links (default types `is blocked by` and `depends on`, configurable as
`tracking.jira.dependencyLinks`) and authored pairs in `tracking.dependencies`.

1. Pull the Jira links for every key on the board (through the author's
   connector, or ask for them) and present them: "FW-46 is blocked by HW-124".
2. Infer delivery dependencies from the design source, each with a reason and a
   citation: an API consumer waits on its provider, a contract lands before its
   consumer, firmware lands before the app feature that needs it.
   Never from arrows.
3. The author confirms. Write `tracking.dependencies` for the inferred pairs
   only, for example
   `{"ticket": "UX-89", "on": "BE-68", "reason": "needs the push payload contract"}`;
   Jira-linked pairs stay live and need no spec entry.
4. Offer, lightly, to create the missing Jira links from the confirmed inferred
   pairs. That happens in the agent session with explicit authorization each
   time; the page itself only shows the "Suggest link in Jira" hint and never
   writes to Jira.

## 3. Demo timeline (optional)

For a board that must tell a story without a connector, write
`<name>.timeline.json` shaped like the example: `version`, `intervalSeconds`,
and `days[]`, each with `label`, `note` and `issues` keyed by ticket with
`state` (todo | active | blocked | done), `summary`, `assignee`, `updated`,
`flagged`, `statusName`, `prs: {count, state}` and optional
`links: [{"type": "is blocked by", "key": "HW-124"}]` for Jira issue links; from the
day a PR opens, add `prs.links` in the host-provider shape (`url`, `number`, `title`,
`state`, `checks`, `review`, `repo`, `author`, `source`) so the icons show offline.
Include at least one blocked day and one day where a key is absent, so the
board shows both failure colors, and link a todo ticket to the blocked one so
the red waiting stroke appears. Open the built page with `#live=demo` to replay it.

Embed it at inject time:
`python3 tools/inject.py <spec.json> template/flowview.html <out.html> --timeline <name>.timeline.json`.
The injector checks the file's shape (`version`, `intervalSeconds`,
`days[].issues`) and fails loud on a mismatch. Without the flag, only the
example spec (`examples/live-status/live-status.spec.json`) gets the example
timeline; every other spec gets none, so `#live=demo` synthesizes four days
(todo, active, one blocker, all done) from the board's own keys. Pass
`--timeline none` to force that synthesized replay for the example too. Keys
from a timeline that does not match the board show as MISSING, so never embed
another board's timeline.

## 4. Publish as a claude.ai artifact

Publish only when asked. Steps:

1. `python3 tools/build.py`, then
   `python3 tools/inject.py <spec.json> template/flowview.html <dir>/index.html --two-file`.
   That writes `index.html` and, beside it, `flowspec.json` (the spec text
   verbatim) and marks the page so it boots from the file (#826). Publish both:
   `index.html` as `file_path`, `flowspec.json` through `files`
   (`{"flowspec.json": "<dir>/flowspec.json"}`). The two-file form is what
   lets the board save its own edits later; a single-file page
   (`<out.html>` without the flag) still works for one-off sharing.
2. claude.ai never forwards a URL `#fragment` to the artifact, so a first-run
   tour would start for every viewer. In the artifact copy only, add before
   the boot script: `<script>if(!location.hash)location.hash="#tour=0";</script>`.
   Use `#live=demo&tour=0` instead for a demo-only copy.
3. Find the viewer's Jira connector name in claude.ai Settings → Connectors
   and declare it exactly:
   `capabilities: {mcp: {servers: [{server: "<display name>", tools: ["getAccessibleAtlassianResources", "searchJiraIssuesUsingJql", "getJiraIssue"]}]}, comments: {"composer_only": true, "customAnchors": true}}`.
   Atlassian's own connector is named **Atlassian MCP**. A custom connector
   (for example the mock server) uses whatever name the viewer gave it, but
   never **Atlassian MCP**: that name resolves to Atlassian's own connector
   and asks for an Atlassian login.
   For pull-request detail add the viewer's GitHub custom connector (GitHub's
   remote MCP server `https://api.githubcopilot.com/mcp/`, OAuth) as a second
   entry under its exact display name, for example
   `{server: "GitHub", tools: ["search_pull_requests", "pull_request_read"]}`.
   Without it the board still works; PR icons stay plain and the header says
   nothing about GitHub.
   For a Jira- or telemetry-editable two-file page add the two capabilities the
   board's Edit mode needs: `artifact: {}, user: {scopes: ["profile"]}` (the
   page's agent guide prints the full declaration). These edit capabilities do
   not grant Jira permission. Single-file pages keep the declaration above.
4. The built page carries an agent guide block
   (`<script type="text/markdown" id="dv-agent-guide">`, written by
   `tools/inject.py`) with this edit loop, the declaration above as JSON, the
   tracking rules and the page's `authoredWith` version. Any editor of the
   artifact can later ask their own agent to read the page and apply a change
   without this repo; the Live status panel's last line tells them so. Keep
   the block in the artifact copy and do not add secrets to the spec or the
   HTML: every viewer can read both.
5. With the connector-selection change from #750 the provider picks the
   connector by the tools it offers, so one declared name is enough. On a
   build without that change the provider accepts only the display names
   **Atlassian MCP** and **Atlassian**; check `src/viewer/live-status-claude.js`
   for a `qualified` list before relying on a custom name. A viewer without a
   qualifying connector sees "Add the Atlassian connector in claude.ai
   Settings → Connectors".

What the viewer sees on first open: a dialog "This artifact uses connectors"
listing the connector with a toggle and Continue. After Continue the Live status panel header
may read "Jira did not answer; retrying" for a few seconds on a cold start;
the retry is automatic. Then the header's connector indicator reads
"Jira connected, refreshed <local time>", the state counts fill in, and the body's
ring shows carriers done.

Republishing: pass the artifact's existing URL as `url` on the publish call,
after reading that artifact with the Artifact tool's read action in the
current conversation; a publish without `url` creates a new artifact with a
new link and none of the old comments. For a two-file board only
`flowspec.json` changes, but the publish call still needs the page (a call
with `url` and `files` alone is refused): first bring the board's own edits
into your local spec and log your change (section 4b), then read its
`index.html` to a local file and publish with `url`, that saved page as
`file_path` unchanged, and your local spec as `flowspec.json` in `files`. The
same steps are in the page's embedded agent guide, so an editor's agent that
has only the artifact URL can run this loop too. Do this after every accepted
spec change the author has authorized publishing for; the author is working in
the Workbench and sees no live state there.

Version history of a repo-built Workbench artifact (#1495): when the board is
published as a Workbench artifact (`workbench/artifact.html` with
`flowspec.json`, `history.json` and `versions/`) and its spec lives in a git
repository, never replace its `history.json`: it holds the versions saved
inside the artifact. Build with `--artifact --artifact-spec <spec.json>`, read
the live `history.json` with the Artifact tool's read action (`path:
"history.json"`; none on a first publish), then run
`node tools/canon/history.mjs merge --git workbench/artifact-history --live <that file> --out <empty folder>`
and publish what its `publish.json` lists (`delete` paths as `null`) with the
page and `flowspec.json`. Steps and rules:
[repo-built artifact history](../../../docs/build-entrypoints.md).

## 4b. Board edits: fold them in, ask only on a conflict, log your change

A published two-file board changes without you: editors move tickets on it in
Edit mode (add a ticket to a node or edge, remove one, clear a Missing work
marker, map a trace span to a step or replace its `traceMatch`, or declare a trace span
on a node or connection). Each Save rewrites
the artifact's `flowspec.json` and appends one `page.editHistory` entry. Those
are the only edits the board allows, so a local
spec that lacks them is not broken or out of date in any other way: fold them in
and carry on. Every time you change a published board:

1. Read the artifact's current `flowspec.json` (read action with `path`), save it
   as `live.json` in your scratch directory, and run
   `node tools/board-sync.js pull <local spec> live.json`.
   - Exit 0: the board edits are now in your local spec, with their history
     entries. Tell the author the printed lines, one line each ("Bo: DOOR-104
     moved from Door API to Cloud sync"), and go on.
   - Exit 2, nothing written: the same ticket was placed differently on the
     board and in your local spec, or a board edit added a ticket to a node or
     edge your local spec no longer has, or a board edit mapped a span to a step
     your local spec maps differently, scopes differently or deleted, or a board
     edit declared a span on a node or connection your local spec no longer has
     (or whose import is gone), hides, or uses that key for another span. Show the
     author the printed conflict, ask which to keep, then rerun with
     `--resolve KEY=live` or `--resolve KEY=local` (KEY `step:<step id>` for a step,
     `'span:<node id or from->to>/<span key>'` for a declared span; keep the quotes).
   - Exit 3, nothing written: another agent republished the board from a
     different copy. Copy `live.json` over your local spec and redo the
     requested change on it. If your local spec has changes of its own that
     were never published (the author's Workbench edits), ask the author before
     replacing it.
2. Make the requested change.
3. `node tools/board-sync.js log <local spec> live.json --by "<author name>"`
   appends one agent entry to `page.editHistory`: `"source": "agent"` and a
   counted one-line `summary` such as "Added 5 nodes, moved 5 tickets" (pass
   `--summary "<one line>"` only to say what the counts cannot). The board's Edit
   history panel shows it with an agent tag, so everyone sees that an agent
   changed the board. Exit 2 means your change overrides a board edit saved
   after the newest agent entry: a board edit added, moved or removed a ticket,
   and your change puts that ticket somewhere else, removes it, puts it back,
   or deletes its node or edge; or a board edit mapped a span to a step and your
   change maps another span, removes the `traceMatch` or deletes the step
   (`--confirm step:<step id>`); or a board edit declared a span on a node or
   connection and your change removes or changes that span, or deletes that node
   or connection (`--confirm 'span:<carrier>/<span key>'`, quoted: an edge
   carrier's `->` is a shell redirection unquoted). This is the one case
   to stop and ask the author, quoting the printed line. Rerun with
   `--confirm KEY` once they agree; if they do not, put that ticket back where
   the board has it and rerun. Do not ask about board edits older than the
   newest agent entry.
4. Validate the local spec with `node tools/validate.js <local spec>` after the
   log step, so the file you publish, agent entry included, is the file you
   checked: no errors.
5. Republish (section 4) with your local spec as `flowspec.json`. If the publish
   is refused because the artifact changed after your read, read
   `flowspec.json` again, rerun step 1 (pull) only, validate again, then
   publish; the agent entry is already in your file.

Without a local spec (only the artifact URL), edit `live.json` directly and
follow the page's embedded agent guide, which states the same rules.

## 5. Verify after publishing

Open the artifact in a browser and check, in this order:

- The Live status panel beside the diagram shows the epic header box with the
  carriers done ring, the Tickets table with its Depends on buttons, Blockers
  and dependency chains, and Activity without a click.
- Its header shows Live, counts and updated time; demo controls appear only in demo mode.
  With a GitHub connector the connection line ends "· GitHub connected" and the
  PRs column icons are coloured with a tooltip (state, checks, review, author,
  repository).
- Network: two or more `api/frame/mcp/call` requests with status 200.
- Clicking one node card or edge label opens its popover, listing the keys with state and assignee. The canvas has no status badges.
- Screenshot for the author.

With the mock server, the story clock advances one story day per minute from
`DEPLOYED_AT` and loops, and a board re-reads every 5 minutes, so it shows every
fifth story day; pin a day with `?day=N` on the connector URL when a fixed state
is needed for a screenshot.

## Out of scope here

Renderer changes, provider changes, the Confluence/Forge provider (#739) and
the Tickets table panel section (#752) are implementation work, not authoring.
Never modify the renderer to make a board pass.
