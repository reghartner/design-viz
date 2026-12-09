# Source assembly and build assets

`src/source-bundles.json` owns the named build entrypoints, deliberate module
exports and asset selections. `tools/source-loader.cjs` is the only physical
source expansion and substitution implementation. Python calls its CLI; host
builders and Node tests call the same API. Assembly runs during development and
packaging. Deployed pages and packages contain static code and local assets,
without a source checkout, runtime filesystem reads or source evaluation. The
validator bundle includes `src/company-brand.config.js` exactly once before
`src/icons/brand.js`, so standalone, workbench, native, Backstage, Forge and
Confluence renderers receive the same offline global company brand. Rebrand all
targets by editing that config object; do not add host-specific runtime fetches
or generated copies.

## Entrypoints and host boundaries

| Name | Composition and consumer |
| --- | --- |
| `standalone` | Shared compatibility, Canon, validator/core/panels and engine, followed by explicit viewer boot; Python fills the offline HTML skeleton |
| `status-colors` | Shared viewer and production CSS with the desktop status palette editor boot; emits `workbench/status-colors.html` |
| `workbench` | Shared viewer and all editor bundles, followed by explicit workbench boot; Python adds the existing curated templates and skeleton |
| `backend` | Compatibility, Canon, validator/core/panels and `core/backend.js`; exports the existing Canon default facade plus `compatibility`, `validateSpec` and `viewerRouting` |
| `native` | Shared viewer definitions without boot; the native adapter adds its instance environment, mount lifecycle, scoped styles and namespaced fonts |
| `forge` | Shared viewer definitions plus Confluence helpers; the declared exports are the production `flowview-core` module used by the Forge app and its tests |
| `compatibility` | Compatibility definitions and the `FlowviewCompatibility` module export used by the copied Backstage package |

The backend never includes the engine or initializes a DOM renderer.
`core/backend.js` owns its small public facade; it is not part of the shared
validator bundle. The original `tools/canon/core.cjs` import remains compatible.
Native `src/native/` environment and mount code, CSS scoping and Backstage package
declarations remain adapter responsibilities in `tools/native-viewer-build.mjs`
and `apps/backstage/build-viewer.mjs`. Forge bundling, bridge integration, resource
HTML and local font-file emission remain in `apps/confluence/build.mjs`.

These are build contracts, not a new public export of every private renderer or
editor helper. The manifest's `exports` mapping defines each module's public
names and local bindings. Build-time verification rejects missing bindings.
Keep test-only access in a VM context; do not add exports just to expose private
functions to a test.

## Source API

Logical bundle arrays still contain physical files and sorted `directory/*.js`
globs. They do not recursively expand other logical bundles. Named entrypoints
list those logical bundles or physical leaves in declaration order. Duplicate
physical files, missing inputs, empty globs and unknown entrypoints fail the
build. Each physical source is normalized to LF and trimmed at its end once.

```js
const loader = require('../tools/source-loader.cjs');
const entry = loader.entrypoint('workbench');
entry.records; // ordered {file, source}, including the explicit boot record
entry.body;    // assembled definitions, excluding boot
entry.source;  // complete assembly, including boot
loader.moduleSource('forge', 'esm');
loader.moduleSource('backend', 'cjs');
loader.entrypointAssets('native');
```

`readSource(name)` retains the logical/physical fragment API for focused tests
and tools. `composeSources(names)` adds the same source-file comments used by
named assembly. Complete UI/core harnesses use the relevant named `body` or
`source`; pure command tests continue to load only their required leaves.
Tests of emitted HTML assert that the declared complete assembly occurs once,
rather than finding a private function or cutting code between neighboring
comments. An explicit boot boundary allows headless definition tests without
running browser startup.

Compatibility metadata is substituted when the expanded physical input is
`compatibility.js`, including through a differently named logical bundle. Panel
registration supplies that metadata; there is no second panel feature list.
The source marker must exist. Registration runs trusted repository definitions
in a build-time VM with no DOM, process, filesystem or network capability; spec
data and boot code never execute there.

The CLI provides `--entrypoint NAME`, `--entry-assets NAME`,
`--module NAME esm|cjs`, `--sources SOURCES...`, `--files SOURCE`,
`--font-css PROFILE`, `--assets` and `--styles STYLESHEET`. Structured modes emit
JSON. `tools/build.py` retains its `entrypoint`, `entrypoint_assets`, `js_bundle`
and source/style adapters by delegating to these commands. After writing the
backend runtime, it reads root `canon.json`, validates the listed flat or
namespaced `diagrams/<namespace>/<leaf>` folders, and validates the listed specs
with that runtime and publishes a metadata-only
`workbench/diagrams.json` index pointing to those source files.
The snapshot is ignored by Git; missing JSON/HTML, invalid specs, duplicate
folders, and escaping paths fail publication while preserving the prior snapshot.

## Assets and distribution policies

The manifest selects ordered page/core/workbench styles and the common SVG icon
sprite. **Page and tour CSS stay raw.** The standalone and workbench readers share `style.tour.css`; native/Forge mounts do not include tour chrome. Core and workbench styles receive their registry
style contributions in their existing order. Appending panel CSS to page CSS
would duplicate it when page and core are combined.

`src/fonts/manifest.json` records each font's family, weight, WOFF2 file, license,
profiles and, where applicable, Fontsource import. The `all` profile contains the
existing 22 weights for portable and native viewers. The `forge` profile retains
its existing nine weights: IBM Plex Sans 400/500/600, IBM Plex Mono
400/500/600/700 and Sora 600/700. This inventory does not expand Forge's shipped
font policy. Forge imports its selected locked Fontsource CSS and emits local
WOFF/WOFF2 assets; portable HTML embeds WOFF2 data URLs, and the native adapter
owns its namespaced font lifetime. Each selected font carries its license.

`entrypointAssets()` returns ordered style records, the icon sprite, selected
font records with embedded data and deduplicated license text. The host decides
how to package those assets. Keep the current license ordering and font selection
when changing a wrapper; identical input should produce identical output.

## Build outputs and distribution

Generated entrypoints and runtime bundles are ignored local build outputs. Commit
sources, declarations and license inputs, never the generated copies. This replaces
the former policy requiring committed runtime JavaScript. Authored pages under
`diagrams/`, `docs/diagrams/` and `examples/` retain their own export workflow.

| Ignored output | Authored inputs / generator |
| --- | --- |
| `tools/canon/generated-runtime.cjs` | Named `backend` in `src/source-bundles.json`, including `src/core/backend.js`; `tools/build.py` through the source loader |
| `apps/backstage/src/generated/nativeViewer.js` | Named `native`, shared styles/icons/fonts, `src/native/environment.js` and `src/native/mount.js`; `tools/native-viewer-build.mjs` and `apps/backstage/build-viewer.mjs` |
| `apps/backstage/src/generated/compatibility.js` | Named `compatibility`, `src/compatibility.js` and registry-derived panel/icon metadata; `apps/backstage/build-viewer.mjs` |
| `apps/backstage/src/generated/nativeViewer.d.ts` | Exact copy of authored `src/native/mount.d.ts` |
| `apps/backstage/src/generated/compatibility.d.ts` | Exact copy of authored `src/compatibility.d.ts` |
| `apps/backstage/src/generated/FONT-LICENSES.txt` | License files selected by `src/fonts/manifest.json` through the named native asset profile |
| `template/flowview.html`, `workbench/flowspec.html`, `workbench/status-colors.html`, `workbench/diagrams.json` | Shared manifest, HTML skeletons, authoring kit and Canon inputs; `tools/build.py` |

Use Node 24 and Python 3.10+ from a clean checkout:

```sh
# Shared CLIs, mock servers, drift tools, Node/Python tests and portable HTML:
python3 tools/build.py
node --test tests/*.test.js
python3 -m unittest discover -s tests -v

# Backend alone, when HTML is unnecessary (no npm dependencies):
python3 tools/build.py --runtime-only

# Backstage: check/test/verify/build/pack generate their inputs automatically.
npm ci --prefix apps/backstage --no-fund --no-audit
npm run verify --prefix apps/backstage
npm run check:viewer --prefix apps/backstage
npm run build --prefix apps/backstage
node --test tests/canon-bundle.test.mjs
node tools/verify-backstage-package.mjs --skip-build
npm pack ./apps/backstage

# Forge and the required browser fixtures build their own inputs:
npm ci --prefix apps/confluence --no-fund --no-audit
npm run verify --prefix apps/confluence
# Install the locked runner/browser as described in tools/browser-tests/README.md.
npm test --prefix tools/browser-tests
```

The normal HTML build reads company-owned `workbench/site.json` when present.
Use `--config PATH` for config outside a replaced vendor tree; spec paths resolve
from that config's directory. `--no-config` intentionally builds the upstream
sample. Config errors fail before HTML is overwritten; `--runtime-only` does not
read site config. See [homepage configuration](homepage-example.md) for schema,
input ownership and deployment. Reapply the configured build after running
upstream tests, which build their default fixtures with `--no-config`.

**Build identity stamp (#1517).** Every HTML page the build writes
(`template/flowview.html`, `workbench/flowspec.html`, `workbench/status-colors.html`
and `workbench/artifact.html`) has `<meta name="dv-build-identity" content="…">`
right after `<meta charset="utf-8">`: `upstream` in a checkout without
`company/company.json`, `company` when that file's configuration was applied, and
`off` when a checkout with it was built with `--no-config` or
`FLOWVIEW_COMPANY_IDENTITY=off`. That build prints an IDENTITY OFF warning, and in
that checkout `tools/inject.py`, normal or `--two-file`, refuses a template stamped
`off`, or one with no stamp (built before the stamp existed): it exits 1, writes nothing and says to rebuild with `python3 tools/build.py`.
`--allow-identity-off` injects anyway, for a deliberate sample page;
`FLOWVIEW_COMPANY_IDENTITY=off` in its environment counts as the same choice (the
browser contracts set it). An injected
page keeps its template's stamp. A company script that calls `inject.py`, such as a
two-file build, gets the refusal and exit status unchanged; to check a built page
itself, read the stamp:
`grep -o '<meta name="dv-build-identity" content="[a-z]*">' <page.html>`.
`--no-library` hides the Welcome **Browse diagrams** button in the built page,
for hosts that publish no diagram library. `--no-catalog` hides the Welcome
**From service catalog** actions (home page and Start new project), for hosts
that publish no service catalog; the editor's Add menu keeps its catalog entry.
Default builds keep every entry. Both are explicit choices, never inferred from
`workbench/diagrams.json` or `workbench/catalog.json`: packagers such as the
Backstage vendoring script build this page in another checkout and ship it
beside a company's own library and catalog. Both combine with either config option.
`--artifact` also writes `workbench/artifact.html`, the Workbench that Claude
publishes as a claude.ai artifact with the diagram beside it as `flowspec.json`.
On boot every viewer gets a read-only view of that file instead of Home, and a
missing or invalid file is reported in the page. **Edit** appears only when the
artifact runtime can publish and the viewer can edit; it opens the editor with
the file as the saved baseline. Its sandboxed frame allows no file
pickers, downloads or dialogs, so this page hides the library, catalog,
exports, working files and folders, local repositories and agent pairing. File
import uses the file input and drag and drop. The normal Workbench page is unchanged.

Before publishing, check the stamp on `workbench/artifact.html` (see Build
identity stamp above): in a fork it must say `company`. `off` is the upstream
sample, without the company's brand and configuration such as its trace profiles;
rebuild with `python3 tools/build.py --artifact` first.
To publish one, Claude publishes `workbench/artifact.html` as the page, with the
diagram as the supporting file `flowspec.json`, and declares the capabilities
`{"artifact": {}, "user": {"scopes": ["profile"]}, "db": {"rules": [{"path": "flowview-agent", "read": "admin", "write": "admin"}]}, "comments": {"composer_only": true, "customAnchors": true}}`
(the profile scope lets History show savers' names; the db rule keeps agent
proposals and decisions to Editors and the Owner). With the comments entry the
read-only view places claude.ai comment pins as a published Flowview page does
([Comments on claude.ai artifacts](tab-views.md#comments-on-claudeai-artifacts)),
for the latest or a stored version, whichever is shown (#1511). While the editor
is open the page reports no pins and takes no comment clicks.

**Imports are flattened before publishing (#1475).** The artifact holds one
`flowspec.json` and no provider diagrams, so every spec in it is a standalone
snapshot: `flowspec.json`, each `versions/<n>.spec.json` and each agent
proposal. When any section of the spec has `topologyImports`, or
`topologyExports` (a provider diagram), run `python3 tools/build.py` in the
diagram's repository, then
`node tools/canon/local-imports.mjs <spec> <repository folder or registry.json>`,
and publish its output as `flowspec.json`. The output inlines the imported
nodes, edges and groups, records them in `topologyProvenance`, and drops
`topologyImports` and `topologyExports`; a flattened provider no longer
exports anything. The published diagram is a snapshot of the providers at
publish time: provider changes reach the artifact only when it is republished
from a fresh resolve. The artifact editor keeps imported structure read only,
as in any resolved snapshot. The page, and the agent kit's `validate.cjs`,
refuse a spec that still has either declaration and name this command. Edits stay a browser draft until **Save**. Each
Save is one `artifact.publish(files)` call that writes these files:

- `flowspec.json`;
- `versions/<n>.spec.json`, a full copy of version n;
- `history.json`, one entry per stored version with its number, time, saver
  user id, note, change counts and size.

The first Save, or any Save after Claude republished `flowspec.json`, first
records the published file as its own version. Saves keep at most 100 copies and
20 MB of copies and delete the oldest first. The call has no `ifMatch`, so it is
compare-and-set on the whole version: when someone saved first it rejects
`conflict`, and the page reopens on their version; Edit then offers the browser
draft back. Viewers who cannot edit get no Edit and no Save.

**History**, open to every viewer, lists the stored versions newest first:
number, time, saver name (resolved from the stored id, "Someone" when it does
not resolve), note and change counts. An entry written without counts shows
counts computed from the stored copies; viewing never writes `history.json`.
(Backfilling `history.json`, for example from git commits, is a migration the
owner runs outside the proposal workflow; agents working through proposals never
write it. Each backfilled `versions/<n>.spec.json` must be standalone too:
resolve the spec of each commit against the providers at the same commit, not
today's providers, for example by extracting that commit to a scratch folder
and running `local-imports.mjs` inside it.) It also says how many older versions were
removed. Choosing a version compares it with the one before it in the shared
compare view; any two versions can be compared. Each browser remembers the
newest version it has looked at, and later offers "N changes since you last
looked" until the viewer opens or dismisses it.

The read-only view's **Version** picker, and **View this version** in History,
open any stored version on its own. Latest is `flowspec.json`: when it is the
newest stored version it is listed once, as Latest; after a republish without a
Save it is "not yet saved as a version". While an older version is shown, a
high-contrast banner under the bar says which version it is and that it is not
the latest, and offers **Back to latest**. Edit is not offered then. A missing or
invalid version file is reported, and the latest diagram stays. (The hosted
Workbench's library reader shares this code, `src/workbench/artifact-version-view.js`,
#1514.)

**Repo-built artifact history (#1495).** For an artifact whose diagram is a
spec in a git repository, `--artifact-spec <spec.json>` (with `--artifact`) also
writes `workbench/artifact-history/`: `history.json` and `versions/<n>.spec.json`
from the merged pull requests on main that changed that spec, by the same
generator and rules as the full Workbench library
([deploy/workbench/README.md](../deploy/workbench/README.md#version-history-of-library-diagrams-1495)):
one version per merged PR (merge time, PR title with its number, `by` null, the
merge author's name as `author`), old specs the validator rejects dropped, and
the 100-copy and 20 MB limits. `--history-ref <ref>` chooses the main line
(default `origin/main` when it exists, else `main`); the spec's own repository
is read. The generator is `node tools/canon/history.mjs spec <spec.json> --out <folder>`.

Publishing it never replaces the artifact's history: `history.json` also holds
the versions saved inside the artifact. Merge, then publish:

1. Read the live artifact's `history.json` with the Artifact tool
   (`action: "read"`, `path: "history.json"`) and save it to a local file. An
   artifact with no `history.json` yet has none; omit `--live`.
2. `node tools/canon/history.mjs merge --git workbench/artifact-history --live <live history.json> --out <empty folder>`.
   It runs `mergeArtifactHistory` (`src/workbench/artifact-versions.js`), a
   plain function of the live history and the generated versions: every live
   entry and stored copy is kept unchanged and never renumbered; only the
   generated versions newer (by `at`) than the newest live entry are appended,
   numbered after the last live one (with no live history the generated
   numbers are kept); pruning follows Save (oldest first, never the copies it
   adds).
3. Publish, in one call to the same artifact `url`: the page, `flowspec.json`,
   and every path in the folder's `publish.json`: each `write` path from that
   folder, and each `delete` path as `null`.

Run the merge with the live history read in the same session, just before the
publish: a Save between the read and the publish would be lost. When the merge
appends versions, publish the newest appended copy (`versions/<n>.spec.json` in
the output folder: the spec as merged on main, flattened when it has topology
declarations) as `flowspec.json`, so the next Save does not record it again as
"Published outside the editor".

**Agent kit (#1463).** `--artifact` also writes `workbench/agent/`. Publish every
file in it beside the page as `agent/<name>`, so a Claude session that has only
the artifact link can read them with the Artifact tool (`action: "read"`, `path`):

- `agent/README.md` (source `src/workbench/artifact-agent-readme.md`): how an
  agent changes the diagram. It sends a **proposal** to the page through the
  artifact database and reads the page's **decision**, and it never publishes
  `index.html`, `flowspec.json`, `history.json` or `versions/` itself.
- `agent/spec-edit.md`: the edit-mode authoring packet
  (`tools/authoring-packet.py --mode edit`), and `agent/spec-contract.md`: the
  full authoring contract. Both are generated from their sources at build time.
- `agent/validate.cjs`: `tools/validate.js` with the backend runtime inlined.
  `node validate.cjs flowspec.json` needs no other file and prints the same
  findings, except that it refuses a spec with `topologyImports` or
  `topologyExports` (an artifact holds only standalone specs) instead of
  loading providers.

`src/workbench/artifact-agent-contract.js` defines the database paths once for
the page and the kit (`ARTIFACT_AGENT_DB`):

- proposal: collection `flowview-agent`, document `proposal`, fields `summary`,
  `spec` (the full spec text), `base` (the `n` of the newest `history.json`
  entry it was made on, 0 before the first Save), `from` and `at`;
- decision: collection `flowview-agent`, document `decision`, fields `decision`
  (`accepted`, `rejected` or `invalid`), `text`, `findings` (strings),
  `version` (when accepted), `for` (the proposal's `at`), `at`, and `proposal`
  (a digest, only on `invalid` when the proposal had no usable `at`);
- at most 262144 bytes (256 KiB) per document.

`python3 tools/artifact_agent_kit.py --out <empty folder>` writes the same kit
without the page build. It reads the backend runtime
`tools/canon/generated-runtime.cjs`, which is generated and git-ignored, so in a
clean checkout run `python3 tools/build.py` first (or pass
`--runtime <generated-runtime.cjs>`). Without the runtime it exits with status 2
and names that command.

**Agent proposals** (#1462). An agent writes a proposal to the artifact's db
document `flowview-agent/proposal`: `summary`, `spec` (the full spec text, at
most 256 KiB), `base` (the version it was made on, a whole number; 0 without
`history.json`), `from` and `at`. A `base` that is not a whole number of 0 or more
makes the proposal invalid. For
editors, the read-only view validates it with the page's own validator. A valid
proposal shows "Agent proposal ready" with a preview of the changes and a
warning when it was made on an older version. **Accept** is offered once the
editor has previewed that exact proposal, and saves it as a normal
version with the note "Agent: <summary>" and answers `accepted` with that version
in `flowview-agent/decision`; if the answer cannot be written, the page says so
and offers Retry. The page never deletes the proposal document (the db has no
conditional delete): an answered proposal stays hidden until the agent replaces it.
The version's `history.json` entry records the proposal's `at` (`proposal`), so
after a reload a saved proposal is never offered for Accept again, only **Tell
the agent**. Accept is offered only after `history.json` was read, and Accept
reads it again just before saving. **Reject** answers
`rejected` with the editor's feedback. An invalid proposal is answered `invalid`
with its findings. Each decision also has `text`, `findings`, `for` (the
proposal's `at`) and `at`. A proposal whose `at` is not a non-blank string is invalid; its
answer has `for: null` and `proposal`, a short digest of its summary and spec,
so it is answered only once. Non-editors see none of this.

**Work with an agent** (#1465), in the read-only bar for editors only (the rule
Edit uses), copies a handoff for any Claude session: the artifact's own
`https://claude.ai/artifact/<id>` link and where its agent guide is
(`agent/README.md`). The page takes the uuid from its frame host
(`<uuid>.frame.claudeusercontent.com`), writes it as the 22-character base58 id
(Bitcoin alphabet, padded with `1`; `src/workbench/artifact-link.js`) and uses
the link only when `artifact.metadata([link])` answers that uuid. Otherwise the
text has "[paste this artifact's link]" in its place and the page says so. The
button shows "Checking link…", disabled, until that check answers (at most 10
seconds, then the placeholder), so a click always copies at once: the clipboard
accepts a write only inside the click. When the clipboard refuses, the text is
shown selected in a read-only box.

`build:viewer` emits native artifacts only; `build:runtime` emits native and backend
artifacts. `check:viewer` now deletes the known generated outputs and compares two
fresh builds byte for byte, including declarations, licenses, HTML and the backend.
It is a development/CI command, never an installed-consumer hook. Do not run this
check concurrently with tests or other builds in the same checkout.
`node tools/check-generated.mjs --tracking-only` rejects tracked files anywhere in
the generated directory, the backend runtime and the portable HTML/index paths.
`tools/page_build.py` generates missing template/backend inputs before validation.
Its `--resolve-imports <folder-or-registry>` option rebuilds current inputs and
resolves the registered dependency closure before validation and injection;
see [local repository authoring](local-repository-authoring.md). Page builds
also detect and rebuild stale template branding. Build logs warn when
`company/brand.json` exists but default branding is active.
Direct validator, compatibility, state-walk and Canon commands use the static backend;
run `python3 tools/build.py` after checkout/update first. Downloaded kits are prebuilt.
Builds leave tracked files unchanged. After updating an older branch, remove any
staged generated files and rebuild; merge authored source changes instead of bundles.
GitHub source ZIPs contain source and require these build commands.

CI already provides the two distribution formats needed here; no registry
publication or new archive format is required. Choose a successful **ci** run for
the desired commit in GitHub Actions, then download and extract its artifacts, or:

```sh
gh run download RUN_ID --name flowview-html --dir flowview-html
gh run download RUN_ID --name backstage-plugin-package --dir backstage-package
# In the consumer workspace, install the downloaded .tgz (no build scripts):
npm install --ignore-scripts /absolute/path/to/backstage-package/flowview-backstage-plugin-1.1.0.tgz
```

**flowview-html** contains the standalone viewer/workbench, adjacent catalog, Canon
metadata and static library thumbnails, diagram folders, starter assets and the project `LICENSE`. Open `workbench/flowspec.html` for
offline authoring, or serve the extracted root (for example,
`python3 -m http.server --directory flowview-html 8000`) to fetch catalog/Canon
files. HTML already embeds fonts, licenses and the folder-agent kit. The kit's
validators and state walker load its static backend without source assembly.
HTML artifacts are retained for 30 days.

**backstage-plugin-package** contains the prebuilt npm tarball: ESM/CJS exports,
flattened declarations, project/font licenses and the static renderer/backend.
React is a consumer peer; optional Backstage adapters need their documented host
peers. Install the tarball and follow the [plugin integration guide](../apps/backstage/README.md).
The portable Backstage rehearsal likewise builds the package before copying it;
its host installer repacks prebuilt files without upstream sources or build tools.

`deploy/workbench/Dockerfile` builds from the company fork's source in a Node +
Python/locked Playwright Chromium stage, then copies only the web assets into nginx.
The production image and CI site artifact run `tools/canon/library.mjs --thumbnails`
after the lightweight Python build; browser dependencies stay in the build stage.
See [library publication](workbench-canon-library.md) for capture bounds and local
asset restrictions. No local build is
required before `docker build`. The Backstage rehearsal builds HTML in a
temporary directory from the pinned checkout's tracked source, ignoring local
HTML. Its runtime-only package uses `Dockerfile.prebuilt`, installed as its
ordinary Dockerfile by the packager; company source forks use the default
source-building Dockerfile.

As of 2026-10-22, both Dockerfiles pin patched Node 24.22.1 and nginx 1.30.6
releases; CI uses the same Node patch version. Maintainers should keep the Node
pins aligned when updating them.
These updates address the separate [Node security release](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)
and [nginx advisories](https://nginx.org/en/security_advisories.html). The
static deployment has no PHP runtime, so the [2026-10-21 PHP fixes](https://www.php.net/archive/2026.php#2026-10-21-5)
do not apply to this image. Rebuild images with `docker build --pull` and
redeploy them so the pinned base images are present in the running service.

`deploy/cloudflare/deploy.sh` is the smaller standalone option: it builds locally
with `--no-library --no-catalog`, copies the editor, starters, export template and an empty library index into an
ignored `deploy/cloudflare/site/` directory, and uploads them to Cloudflare Workers
as static assets. Gating the Worker with Cloudflare Access is a separate manual
step. No catalog, Canon library or imported topology ships; the fork's company
overlay is built in as usual. See [deploy/cloudflare/README.md](../deploy/cloudflare/README.md).

## Verification

CI rebuilds the HTML for Python, Node, browser and example checks. Build
determinism compares two fresh builds. The image smoke test verifies its served
workbench includes the launch screen and agent kit, and compares the served
viewer and catalog with the checkout's build outputs.

CI generates backend/native JavaScript before any consumer imports it and checks
two builds from absent outputs. The build also regenerates ignored
`workbench/diagrams.json` and fails if Canon index generation fails. Distribution
checks install with scripts disabled and execute with upstream source reads denied.

`tests/source-loader.test.js` covers physical alias substitution, sorted expansion,
boot separation, CLI/API agreement, export failures, duplicate inputs, DOM-free
backend parity and the asset profiles. `tests/test_build.py` checks complete
declared source in the emitted pages. Forge tests consume the production named
exports. Its artifact-only `resource-contract.mjs` verifies a copied production
resource's local scripts, styles and font URLs without upstream source access;
the copy test also verifies font inventory and license text.

Run `python3 tools/build.py`, the matching shared Node/Python suites,
`npm run build:viewer --prefix apps/backstage` and
`npm run verify --prefix apps/confluence` when changing assembly. Check generation/determinism with `npm run check:viewer --prefix apps/backstage`; upstream CJS/ESM
backend and isolated plugin-copy checks verify source-unavailable distribution.
Keep emitted-content assertions alongside source-level tests. The required
[browser contracts](../tools/browser-tests/README.md) use a pinned downloaded
Chromium across offline HTML, workbench/lifetime, native React and copied Forge
resources. Its CI job must pass alongside package distribution and pure checks. These
fixtures do not establish company host or CSP acceptance.
