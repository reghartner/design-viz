# Required browser contracts

This package keeps Playwright out of the shipped Backstage and Forge packages.
The exact `@playwright/test` version and lockfile select its matching downloaded
Chromium. The runner never uses `channel: chrome`, a system browser or a fallback.
A launch preflight prints the actual browser version before building fixtures and
fails with installation guidance if launch is unavailable.

Use Node 24 and install the locked host build dependencies from the repository:

```sh
npm ci --prefix apps/backstage --no-fund --no-audit
npm ci --prefix apps/confluence --no-fund --no-audit
npm ci --prefix tools/browser-tests --no-fund --no-audit
npm run install:browser --prefix tools/browser-tests
npm test --prefix tools/browser-tests
```

On Linux, install Chromium and its system dependencies with
`npm exec --prefix tools/browser-tests -- playwright install --with-deps chromium`.
Changing the pinned Playwright version requires its matching browser download and
a full contract run. There are no retries or missing-browser skips. Twelve isolated
`browser-contract-shards` CI jobs run on every pull request and main push. CI uses
Playwright's test-level sharding to keep large spec files from becoming
indivisible long poles, while every shard retains one worker because its
checkout's generated fixtures share fixed paths. Each job uses Ubuntu 24.04,
explicitly selects Node 24, and installs the Chromium build pinned by Playwright
1.64.1's lockfile.
`fail-fast` is disabled so failures do not discard other shards' diagnostics.
The stable `browser-contracts` job merges their blob reports, uploads the merged
HTML/JSON plus each shard's traces and screenshots, and fails unless every shard
passed; use that aggregate as the required check.

## One spec on demand

To prove one new or changed test red (or green) without queuing a full `ci`
run, start the `one-spec` workflow (`.github/workflows/one-spec.yml`) on the
branch:

```sh
gh workflow run one-spec.yml -R reghartner/design-viz --ref <branch> \
  -f spec=<file>.spec.mjs [-f grep=<test title filter>]
gh run list -R reghartner/design-viz --workflow one-spec.yml --branch <branch>
```

It runs one file from `tests/` in one job with the same setup and
`playwright.ci.config.mjs` as the CI shards, and uploads `test-results/` as the
`one-spec-results` artifact. The run's head SHA is the commit the result
applies to. It is not a required check; full CI still runs on every pull request and
every push to `main`. The
branch must contain the workflow file, so a long-lived branch picks it up by
merging `main`.

## What runs

| Case | Production boundary and assertions |
| --- | --- |
| Offline standalone | Normal `inject.py` uses the current template, then deletes the input JSON. The only delivered file opens offline and restores a composed tab/section/step/contract-row reference, row focus and local fonts; real fragment navigation after fonts settle verifies exact scroll alignment. |
| Built workbench | The production HTML rebuilt from current source edits an inspector field with exact surrounding bytes and focus; Undo/Redo retains handwritten source; a real pointer swap has one Undo; a wholly hidden alternate remains the exact source step; a held file read cannot replace a newer project. |
| Workbench browser navigation | Native Back/Forward follows welcome, paste, templates, agent guidance and editor screens; unfinished text and editor Undo survive; reload restores a local draft; pending imports stay retired; detached canonical review URLs cannot reappear. The first app entry still allows Back to leave normally. |
| Staged file import | Welcome and the editor accept external Flowview, Mermaid and Markdown files through drop or the File panel; preview confirmation is the only mutation point, Escape/cancel and invalid/multiple/internal drags preserve source, editor import is one Undo, and stale/project/destroy lifetimes retire held work. |
| Builder lifetime | The production named workbench assembly and skeleton receive an appended test-only facade. Destroy retires held graph and captured Home gestures, old controls and public callbacks; two same-DOM remounts each retain one exact Undo. Open picker cleanup and global resource counts return to the still-mounted boot/workspace/Canon/preview baseline. |
| Native React host | The actual `InlineFlowview` component imports its freshly built static renderer. Two viewers resist hostile host CSS, retain independent state and exact hidden/numeric navigation, reject stale revisions, remount and release their listeners/timers/observers/fonts. |
| Forge resource | The normal production build is copied to an isolated serving root. Only the installed bridge transport is simulated: import/save/reload, invalid-save refusal, alternate/view/transport behavior and explicit link routing run through the shipped app. |
| Tracker contract | Real browser listeners verify duplicate/capture/once/abort and callback receivers; timers, RAF and observer retirement validate the shared instrumentation. |

The server binds an ephemeral loopback port and serves only temporary fixture
outputs. The workbench fixtures include the real local catalog. Global setup
uses normal build commands and shared named entrypoints; no private source or
neighboring-comment slicing is used. Global setup generates HTML, the backend and native artifacts before fixtures
import or copy them, including on fresh clones. Those builds are the identity-off
upstream sample, so every global setup puts back the checkout's build outputs it
found (or removes the ones that were absent) when the run ends or the setup fails,
then fails the run if any output still differs (`helpers/checkout-outputs.mjs`,
#1517): a company fork never keeps the sample to inject or publish. Temporary
serving roots are removed after the suite. Forge's ordinary ignored
`static/viewer` build remains in its normal
location. The full installed Backstage rehearsal remains a separate documented
integration check; this thin React host does not replace it or establish company
SSO, authorization or CSP acceptance.

Fixtures fix viewport, locale, timezone and motion. Forge uses normal motion to
exercise Play/Pause with autoplay disabled; other cases reduce motion. Waits
observe DOM/source/callback or resource completion rather than elapsed sleeps.
The offline case observes the initial native row `scrollIntoView({block:
'start'})` request without changing it. Initial font loading can shift layout;
after fonts settle, real hash changes select another row and return to the target.
The precise scroll assertion uses the requested row position clamped to the
document maximum, with one-pixel rounding tolerance. It does not directly scroll
from the test or require continued automatic scrolling while fonts load. Both
initial and settled geometry are attached to the report.
Pointer tests hover the current node before measuring coordinates after a render.
No page errors, console errors, failed/HTTP-error requests or outbound requests
are accepted. External requests are blocked and still fail the audit.

## Resource ownership and diagnostics

`helpers/resources.mjs` is test-only instrumentation installed before host code.
It counts listeners on window, document and shadow roots, function timeouts,
intervals, animation frames, observed owners and font faces. Ordinary detached
control nodes are not stored in a listener ledger. Observer targets use weak sets.
Native receivers, listener duplicate/capture identity, once removal, abort signals
and timeout/interval cancellation aliases retain browser behavior. String timeout
handlers are passed through unchanged; the product uses function callbacks.
This is an ownership regression probe, not a heap profiler or whole-page teardown
claim. Compare the actual baseline of the surrounding host that remains mounted.

Reports stay in ignored `playwright-report/`, `test-results/` and `report.json`.
A failed case retains its trace, screenshots (including extra pages) and strict
browser audit. CI uploads these results even on failure. A launch failure has no
page to screenshot and is reported as a global setup error.

The ordinary local command above remains serialized and writes the usual HTML and
JSON reports. `playwright.ci.config.mjs` is reserved for isolated CI checkouts and
writes a mergeable blob report instead.

```sh
npm exec --prefix tools/browser-tests -- playwright show-report tools/browser-tests/playwright-report
npm exec --prefix tools/browser-tests -- playwright show-trace path/to/trace.zip
```

For a missing-browser check, point `PLAYWRIGHT_BROWSERS_PATH` at a new empty
temporary directory and run the normal test command. It must exit nonzero before
fixture builds, without falling back to another installation. Do not delete or
move a shared browser cache to perform this check.
