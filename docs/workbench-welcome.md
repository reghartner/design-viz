# Start a project in Flowview Workbench

Open `workbench/flowspec.html` to begin at the welcome screen. The authoring entry
points lead to the same editor:

- **Paste JSON** accepts a Flowview page spec or a bare diagram. Paste JSON
  without Markdown fences. Invalid JSON or a spec validation error stays on the
  welcome screen so you can correct it; the current project remains available.
- **Open file** validates a local `.json` file, then keeps it as the working file.
  With writable access, ordinary edits autosave to that actual file and browser
  recovery together. Files are not uploaded.
- **Start new project** offers a curated set of editable examples and a **Blank
  diagram**. The blank has one diagram section with no nodes, edges, or steps.
  Use **Add to diagram** to add the first elements.

**Open file**, including **File → Open working file…** inside the editor, loads shared topology
references from the workbench site's approved authored-source catalog. No Canon
visit is required. Already loaded provider revisions stay frozen; missing
providers and their dependencies are checked against the pinned catalog before
replacing your draft. The JSON keeps its authored imports, with provider copies
stored separately in browser recovery. Import-free files make no provider requests.
Unavailable catalogs or invalid providers leave your current project and Undo
history intact. Working-file opens require a valid diagram. Import/paste and browser recovery
remain separate from working-file association.

**User guide** opens the bundled human walkthrough, including alternates and
shared-step editing. **Browse diagrams** opens the [published library](workbench-canon-library.md)
read-only; choose **Edit in Workbench** to start a local edit at the reader's
current chapter, playback mode, path, and step. Browser navigation also covers
the library and its reader, including that reading position when you return from the editor.

When the company site config sets `liveStatusExample`, a **Live Feature Delivery
Status Board** row appears under **Browse diagrams**. It reads “A living Claude
Artifact which hydrates your diagram with live Jira ticket status, all sourced
from a root Epic or Initiative.” Its **Click here for an example** link opens the
configured URL in a new tab; the rest of the row is not a control. Without that
field, including upstream builds and `--no-config` builds, the row is hidden. See
[homepage configuration](homepage-example.md#optional-link-a-live-status-board-example).

Examples cover simple service requests, retries, traces, Backstage architecture,
rollout decisions, a shared engineering/business story, a connected home, and
an app’s backend sources. Category filters help narrow the choices. These specs
are embedded in the built HTML; they also work when the workbench is opened from
a downloaded file. Each new example uses the pastel skin by default. An explicit
skin choice or hosting preference can override it.

The **Delivery status** filter lists the **Epic status board** template, which
also appears under **All examples**. It opens a diagram whose nodes and
connections carry Jira ticket keys, with a Jira site and Epic set in
`page.tracking` and two panels already arranged: **Epic status** on the left, the
diagram with its step controls attached on the right, and **Edit history** below
the diagram (the Backstage and Confluence profiles stack them full width). That is
its Standard View; an **Explore** View adds the **Status controls** panel so a
reader can close Epic status and keep the controls (#1486). It is
the only template that opens with **Demo live status**
checked, so the diagram and **Epic status** show sample states at once;
**Next day** in **Epic status** moves them along. **Paste JSON**, **Open file**,
the other built-in examples and team templates open with the demo off. Replace
the example Jira site, Epic and ticket keys with your own; see
[live ticket status](live-status.md#workbench).

Use **← New / open** in the workspace toolbar, or the Flowview wordmark, to return
to welcome. **Continue** returns to the current project with its undo history.
Opening another project starts a fresh Undo/Redo history. The two most recent
distinct outgoing drafts are kept in **Earlier drafts** in this browser; older
browser snapshots are removed, so save files to disk for longer-term recovery.
If browser storage cannot fit two snapshots, Workbench keeps only the newest
outgoing draft. If even that copy cannot be saved, the project switch stops and
the recovery banner offers **Download current draft** and **Free browser storage**
in place; the cleanup removes Flowview's earlier drafts from this browser, keeps
the current draft and any other site data, and reports how much it freed, so you
can retry without opening browser developer tools. The same control sits beside
the File pane's **Browser recovery unavailable** status, where it also saves the
draft again. Each entry under **Earlier drafts** has **Export** (the exact source
as a `.spec.json` file) and **Delete**; the section also shows how much browser
storage Flowview's recovery data uses. **Remove current draft…** appears only
while no project is open and asks for confirmation in the page, with a download
offered first. Undo never changes which file is open. Welcome
navigation cancels temporary editor modes and pauses playback while retaining
the current project's source and panel history.

The browser’s **Back** and **Forward** buttons follow the welcome, template
picker, agent guidance, Paste JSON, and editor screens. The in-app **Back** button
uses the same history. Unfinished pasted JSON and agent briefs stay in their forms
while you navigate. Returning to the editor keeps the latest project, exact source
text (including unfinished JSON), and its Undo/Redo history; history entries do
not store older project versions. The initial screen adds no extra Back stop, so
Back can leave the workbench normally.

Reloading the same tab restores its screen. An editor reload recovers the saved
local draft when available, or returns safely to welcome; Undo/Redo history and
unfinished welcome forms are not persisted across reloads. Reload returns to
browser-only editing; explicitly reopen the working file or folder to review its
current disk contents and restore writable access. Leaving the editor
flushes its current draft before the normal autosave delay. Navigating away also
retires pending file reads and provider loading, so a late import cannot reopen
the editor. Selecting another file or changing the draft also retires the earlier
open operation. This works
for hosted and downloaded workbenches. Screen routes use small browser history
metadata, keeping the existing URL, query, fragment and unrelated history state;
specs, briefs and credentials are not placed in history URLs.

If this browser has a saved draft, welcome offers **Resume** with its title and
save time. A partially edited draft can still be recovered when its JSON is
unfinished. Drafts are browser-local; use Export project for a portable JSON, HTML and ledger bundle with README. Copy unfinished JSON from the JSON workspace into a repair file. The
welcome screen itself does not replace a saved draft. A canonical diagram link
using `?canon=…` opens directly in the editor. Starting another project detaches
that review and clears its URL parameters. Back/Forward through its older screen
entries keeps the latest local project and removes the retired Canon parameters,
so reloading recovers the local draft rather than reattaching the old review. A
small per-visit retirement marker lives in session storage; if storage is blocked,
visited history entries still carry that metadata. It does not retire unrelated
future Canon links. A Canon response arriving after you leave the editor may
finish loading the project, but does not navigate you back into the editor.

## Build with your own agent

**Build with Claude** offers **Work in your agent — Recommended** for copy/paste
communication and **Talk here with Claude — Beta** for conversation through
Claude Monitor. Both open the same durable diagram folder, containing a spec and
coverage ledger, with connection data inside `.flowview-agent/`. Select an
existing folder or one where these artifacts should be created. Agent proposals
show a full-window preview of both artifacts and require **Accept changes**; Undo restores
both. Questions, permissions and interrupts stay in your agent app in the
recommended flow. See [diagram folders](folder-agent-session.md) for setup,
merge/conflict feedback and reopening an existing diagram.

The separate **Need a standalone authoring brief instead?** option creates a ready-to-copy prompt. Choose
whether to explain a design, explore a codebase, or improve an existing diagram;
optionally describe the question and select the audience. The prompt directs
your coding agent to the repository’s
[authoring skill](../.claude/skills/hld-to-page/SKILL.md), then asks for a source-grounded
story, a `.spec.json`, a coverage ledger, validation, and a checked visual result.

Copy the prompt into your agent’s conversation and provide the design, docs,
code, or existing spec it should use. The agent runs in your own tools; the
workbench does not start an agent session. Open the resulting `.spec.json` with
**Paste JSON** or **Open file**.

Under **Using a company fork?**, set the GitHub repository URL and branch, tag,
or commit. GitHub Enterprise hosts are supported. Enter the repository root
without `/tree/…` or `/blob/…`; put the revision in its separate field. These
settings are stored in this browser and update both the prompt and the authoring
skill link. No access token belongs in the URL. If clipboard access is unavailable,
the workbench selects the prompt for manual copying with ⌘C or Ctrl+C.

## Team templates on a hosted workbench

Existing deployments can continue to place `starters.json` beside the workbench
HTML. The welcome screen loads it when **Start new project** opens and presents
its entries under **From your team**. This deployment filename is retained for
compatibility; the old editor Starters gallery has been replaced.

The manifest is a JSON array, or an object with a `starters` array. Each entry
contains a `name`, an optional `desc`, and the complete `spec` object:

```json
[
  {
    "name": "Our service template",
    "desc": "A blank section ready for a service story.",
    "spec": {
      "page": {
        "title": "New service story",
        "skin": "pastel",
        "blocks": [
          {"heading": "Request flow", "diagram": {"nodes": {}, "rows": [[]], "edges": [], "steps": []}}
        ]
      }
    }
  }
]
```

Missing manifests are normal. Invalid entries are counted, while valid entries
remain available; malformed manifests and failed requests show a message without
hiding the embedded examples. Team specs are validated when selected. Loading a
manifest requires an HTTP(S) host; downloaded `file:` pages use the embedded set.

## Start fresh with an agent

**Build with Claude** shows **Start a new diagram** and **Continue** (with the
current or saved title), or **Open an existing diagram** when there is no draft.
The setup dialog also has **Start new diagram**. New projects keep the previous
draft in **Earlier drafts**, disconnect the old folder, and require a fresh folder
without existing diagram artifacts or connection metadata.

The recommended **Work in your agent** setup uses copy/paste and explicitly tells
the agent not to start Monitor or a background watcher. Only the separately labeled
Beta conversation includes Monitor startup and renewal commands.
