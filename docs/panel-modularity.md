# Adding a panel

Each panel type has one authored JavaScript file in `src/panels/types/`. It owns
validation, state rules, presentation, editor metadata and custom controls,
picker examples, styles, layout capabilities, reference paths and release metadata.
All built-in types use this contract. There is no central panel allowlist,
picker table, import list or compatibility entry to update.

A company fork puts its own panel types in `company/panels/types/`, shared
helpers in `company/panels/`, and each type's documentation in
`company/contract/`; see [company forks](company-overlay.md).

Add a panel definition and its tests, then rebuild generated artifacts. A new
kind of shared control or animation may still require a shared API change.
Panel code is trusted repository code shipped in a Flowview release; specs cannot
load JavaScript, register plugins, or fetch a newer renderer.

## Definition and examples

Use `PanelRegistry.define(type, definition)` in the new file. `extend` adds
non-overlapping facets and rejects duplicate facets; built-ins use it to keep
longer files organized. Registration must not access the DOM, start timers or
fetch anything. Helper functions and editor factories run later.

See the complete executable [extension fixture](../tests/fixtures/panel-extension.js),
[Gauge](../src/panels/types/gauge.js) for simple rendering/editor metadata,
[Home Map](../src/panels/types/homemap.js) for custom editing and rich state, or
[Device app](../src/panels/types/deviceapp.js) for declared node references.

| Facet | Purpose |
| --- | --- |
| `label`, `since` | Compatibility feature name and actual first supported release |
| `validateDeclaration(panel, path, warnings, errors, diagram)` | Validate configuration and initial state; optionally return per-instance validation context |
| `validatePatch(patch, path, panel, warnings, context)` | Validate step patches using that instance's context |
| `fold(panel, steps)` | Optional pure specialized folder returning absolute snapshots, including an initial snapshot for an empty story |
| `storyTime(panel, states, steps, story, diagram)` | Optional pure post-fold step for time-derived fields; `story` is the path's resolved [story time](step-time.md) or null. Must return the states unchanged when it does not apply |
| `render(host, panel, state, skin, states, stepIndex, animate)` | Describe presentation of an already-folded snapshot |
| `visibilityEvidence(panel, state, field)` | Optional pure evidence facet; return supported/visible/reason plus trusted DOM address metadata for an internal field. Unsupported fields must say so; whole-panel content is generic. See [visibility evidence](visibility-evidence.md). |
| `presentation` | Shared traits: `growing`, `ambientInitial`, `historyRequiresSteps` |
| `authoring` | Template, setup/step fields, picker description/example, provenance and custom editor hooks |
| `layout` | Control attachment, large sizing and preferred height |
| `references` | Paths such as `{nodes: ['sources.*.node']}` for rename, deletion and cross-spec paste |
| `styles`, `editorStyles` | Panel-only CSS; shared themes and reusable primitives remain shared |

`layout` supports `attachControls`, `large`,
`height`, `supporting`, `fallbackHeight` and `canvasSizing`. Panels never create Views or choose the opening View. Retired `focusByDefault`
and `focusLabel` flags have no runtime effect. A preferred size
never overrides a saved size or hidden choice. `fallbackHeight` is used when
appending a panel to an existing layout. `canvasSizing` is an opt-in Explore
canvas policy. `mode: 'fixed-aspect'` fits the rendered content and uses the
declared `aspect` to translate vertical resize input; `mode: 'content-fit'`
tracks intrinsic content height and may declare `maxHeight` for scrolling.
`resizeAxis: 'width'` keeps width canonical for either policy. These policies
change only displayed canvas geometry until the user explicitly resizes.

Reference paths visit own properties; `*` visits array elements or object values.
The shared remapper mutates a caller-owned clone. Missing mappings preserve a
reference, mapped null deletes it, and cross-spec paste removes references absent
from the destination. The Home-element clipboard format and queue trace evidence
contract remain explicit domain features, not panel registration rules.

## Shared behavior

`src/panels/shared.js` owns state accumulation/reset/transient helpers and the
presentation lifecycle: unchanged-DOM reuse, easing, reduced motion, cancellation,
settling, mounting and teardown. Prefer `foldCommonPanelStates` to copying its
logic. It accepts append and acceptance policies for specialized histories.
The default folder carries ordinary fields from `initial` through sparse patches.
Folders must not mutate input or recover state from the DOM. Path selection and
step filtering remain in the player: alternates have independent carried state,
and skipped playback stops still contribute state.

`src/panels/notifications.js` owns notification validation, folding and card
markup shared by Phone and Device app. Both consume absolute snapshots: `notify`
adds cards and `clear` removes their notification history without clearing other
panel values. Keep notification behavior in this helper rather than duplicating
it in each phone surface.

`src/icons/library.js` owns shared colored pictograms. Use
`FlowIcons.render(id, {className, label, tone, monochrome})` for inline SVG or
`FlowIcons.glyph(id, {tone, monochrome})` for a group in a 24 × 24 SVG coordinate
space. Prefer a known semantic ID to a panel-local path dictionary. The frozen
`FlowIcons.ids` and `registry` supply validation and picker metadata; invalid IDs
resolve safely. Decorative icons need no label; meaningful standalone icons
need accessible text. Geometry, charts and scene artwork remain panel-owned.
See [shared icons](shared-icons.md) for IDs, palettes and the full panel review.

`src/company-brand.config.js` defines the immutable global fallback.
`src/icons/brand.js` resolves global → `diagram.brand` → `panel.brand`; supported
panels opt in with `authoring.branding: true`. Panel rendering receives the
resolved brand, including diagram and panel `false` suppression. Use `FlowBrand.render` for a
shared name/mark or `{compact:true}` for a mark-only watermark. Existing Phone
monograms remain supported. `src/panels/media.js` validates embedded PNG, JPEG
and WebP assets for images, app screens and company logos; reuse it instead of
adding remote URLs or accepting authored SVG markup.

The render result supports `html`, `baseline`, `level`, `glide`, `pulse`,
`enterBars`, `bars`, `transient`, `settle`, `patch` and `mounted`. These describe
work for the shared lifecycle, not separate animation loops. Camera screens use
`patch` to preserve an animated scene while changing overlays. Read
[Screen](../src/panels/types/screen.js) before adding surgical DOM updates.

Panel bodies activate only while their section belongs to both the selected
Tab and View. Lightweight cards and navigation remain mounted; folded state
continues to update while inactive. Activation renders the latest snapshot
with `animate: false` after the section becomes visible. Departure pauses and
settles the step before unmounting its bodies. Returning restores that step
without restarting playback; finite CSS entrance animations are finished on
remount. Ordinary documents still render all visible sections on opening.
The default tour's synchronous discovery pass inspects navigation shells with
panel activation suspended, then restores the original selection.

A renderer that needs a Canvas, animation loop, observer or external listener
creates it in `mounted`, and assigns an idempotent
`host._panelMotionCleanup` function to cancel frames, disconnect observers and
remove listeners. `cancelPanelMotion` invokes and clears this hook on settling,
replacement, deactivation and destruction. Cleanup must leave the last painted
DOM/Canvas intact; the shared lifecycle removes the body when unmounting. A
settled render must paint synchronously, and its `mounted` callback must be
safe to repeat after cleanup even when the HTML is unchanged. This also makes
printing safe: `beforeprint` materializes settled snapshots for hidden tabs and
immediately releases their live resources; `afterprint` restores normal lazy
activation. Persisted panel state belongs in the fold, never in mounted DOM.

The editor generates ordinary controls from `setupFields` and `patchFields`.
`expandPatchFields(panel)` adds fields derived from configuration. The picker
clones `template` and passes a fresh `{panel, state, states, step}` to
`example(sample, context)`; previews must not mutate insertion defaults.

For custom controls, `authoring.editor(context)` returns hooks such as
`setupRows`, `setupField`, `stepControl`, `clickTarget` and `decoratePreview`.
It is created once per editor/type. The context supplies live source/selection
reads, shared controls, `commit` for a field and `transact` for a mutation planner.
`controls.groupActions(label)` creates an accessible action row for a nested
composer. Append it after the group's summary and short consequence note,
before its fields. Reserve primary styling for that group's explicit Apply;
auto-committing fields need no Apply button. Row-local actions remain on their
item, and list Add controls appear before the list.
Use those commands so a gesture is one Undo/Redo operation and selection is
restored consistently. Do not implement another history stack or JSON writer.
Home uses shared row controls with decorations for its draggable elements.
Declare icon row columns with `kind:'icon'` to receive the shared visual picker;
custom editors can wrap their select with `context.controls.iconPicker(select)`.
The common picker preserves the owning select's change/Undo/Redo behavior and
form lifetime. `authoring.branding` adds **Company branding** to the inspector
with diagram-wide inheritance, per-panel overrides and raster upload support.

Custom editor controls register events through `context.listen(target, type,
callback, options)` and resource cancellation through
`context.onFormRetire(cleanup)`. Both belong to the currently rendered inspector
form: replacing/retiring that form removes listeners and cancels pointer capture,
preview motion or other resources. Retained event callbacks stay inert. Cleanup
must not commit edits or return focus; the owner attempts all cleanups before
reporting a thrown cleanup error. Shared `context.controls` already follows this
lifetime. The per-type editor factory may retain expansion preferences, but must
not retain retired form DOM.

`context.selectClipboard(target)` selects an authored Home subelement;
`context.clearClipboard()` clears that selection when choosing an outline or
another non-copyable element. Access clipboard state through this context rather
than referencing the builder initializer's private variables. Panel editing stays
registry-dispatched; do not add type switches to the interaction owner.

## Styles and assembly

Use a CSS string for a new panel, with a unique class prefix and shared skin
variables such as `--dink`, `--dtext` and `--dfaint`. Include print and reduced
motion behavior when needed. Migrated built-ins use ordered CSS blocks to retain
the historical cascade against shared rules; new panels normally need no ordering
metadata. Shared styles contain matching type-independent order markers. Do not
duplicate rules between modules.

`src/source-bundles.json` discovers `panels/types/*.js` deterministically, then
the optional company overlay globs `@company/panels/*.js` (before the types)
and `@company/panels/types/*.js` (after them). The
validator bundle includes DOM-free definitions; the viewer adds the engine and
the workbench adds generic editing code. Named entrypoints order these bundles
and select shared assets and deliberate exports. `tools/source-loader.cjs` owns
physical expansion and substitution; Python consumes its CLI, and host builders
use its API. See [build entrypoints](build-entrypoints.md). Use `readSource('validator.js')` from
`tools/source-loader.cjs` for headless tools/tests; it assembles the registry,
validator, pure core leaves, shared helpers and type definitions. Geometry lives in
`core/geometry.js` and uses the validator's existing `clamp()` helper at call time.
It is included once, after the validator helpers and before panel definitions,
so `layout`, routing, collision helpers and `lintPage` work without the renderer.
The validation CLI uses this headless assembly. Document, navigation, path,
section-layout and state helpers share its outer scope, each declared once.
Add `readSource('engine.js')` when player/renderer helpers are needed. The navigation
leaf can also load alone for pure reference/hash operations (link-base
canonicalization needs `URL`). See [shared core](shared-core.md) for ownership,
section records and the exact source-step lookup.
Reading raw bundle files directly skips their manifest dependencies.
Feature metadata and CSS are collected at build time for
standalone, workbench, Backstage and Forge. Metadata substitution follows the
physical `compatibility.js` file even through a logical alias. Core and workbench
CSS include ordered registry contributions; page CSS remains raw so combining
page and core does not duplicate panel styles.

The logical `builder.workbench.js` bundle loads source-edit, raw-target and command
leaves before the generic builder. Pure layout/reuse/clipboard planners share
those source owners with their satellite controllers. Use assembled source for editor and
cross-family tests; [workbench modules](workbench-modules.md) describes the pure
command test surface, clipboard bundle and source-preservation contract.

Radar's module keeps geometry and alert state separate: the model computes
distance and occupancy, while authored `alert` booleans fold through the shared
state helper. No geometric test sets the alert. The old PIR panel is removed;
convert old declarations and events explicitly as described in the authoring
contract rather than adding a runtime alias or inferred alarm rule.

The packaged backend contains generated code and has no runtime source-file or
VM dependency. Its cached `viewerRouting()` facade exposes the shared pure core
from the validator scope, including navigation; it never initializes the DOM
renderer. Backstage's standalone compatibility checker contains generated
feature metadata, not a second handwritten list. Company release and upgrade PR
boundaries are unchanged. Rebuild the native artifact when upgrading Backstage;
its trusted static code mounts within an owned ShadowRoot. Panel CSS root selectors
are scoped at build time, and timers/observers use the explicit instance environment.
See [native ownership](native-viewer.md); no generated script hash is required.

## Verification and release

Use the project's Node version and locked app dependencies:

```sh
python3 tools/build.py
node --test tests/*.test.js
python3 -m unittest discover -s tests -v
npm run build:viewer --prefix apps/backstage
npm run verify --prefix apps/backstage
node --test tests/canon-bundle.test.mjs
npm run verify --prefix apps/confluence
```

`tests/panel-extension.test.js` copies the source tree, adds exactly one panel
file, and verifies validation, folding, alternate isolation, editing, references,
picker discovery, rendering, CSS, compatibility and a real portable build. It
checks that no existing source file changed. Separate editor tests exercise
custom controls through the real editor's shared Undo/Redo commands.

For a new panel, add focused tests and an authored example, document its fields in
the authoring contract, and browser-check its controls, layouts, motion and print
presentation. Rebuild generated assets for validation and distribution; commit their authored sources only. Documentation, tests and
output are expected additions; existing implementation files should need no new
panel-specific branches or registration entries.


Panels can set `authoring.initialFields: true` to reuse their typed patch fields
(including dynamic fields) for the panel inspector's **Starting state**. This
writes `panel.initial`, separately from step patches. `editor.patchField` receives
an optional third argument `{initial: true}` for context-specific labels. The
shared inspector owns transactions, unknown-field preservation, and Undo/Redo;
panels should not duplicate that machinery.

Field tuples stay backward compatible as `[key, kind, options?]`. A fourth
metadata object, or `authoring.fieldMeta[key]`, can declare `label`, `help`,
`group`, `advanced`, `hidden`, `unsetLabel`, and `nullLabel`; `setup`, `initial`,
and `step` objects override those values in one context. Dynamic fields should
use tuple metadata so labels can come from the declaration, for example
`[device.id, 'objf', fields, {label: device.label, group: 'Devices'}]`.
In the setup form, `group` adds a heading before the first field of each group, and
`advanced` fields share one collapsed **Advanced** section. A setup-context
`ignoredWhen(panel)` function returns the reason the renderer ignores a field for that
panel; Inspect then shows the field disabled with the reason (timeline **Shared
cadence** while lanes exist).
`assignment: false` leaves assignment UX to a registered custom field adapter: the
shared selector is not added beside an object sub-field or an `editor.patchControl`
field that sets it, so that control offers omission and any `null` choice itself
(Truth table's **Active case** lists inherit/default, each case and **No active case**).

Collections can keep their schema and transformation in the panel module with
`editor.patchControl(field, options)`. Return a DOM control for the matching
field and call `options.commit(value)` with the authored value (or `undefined`
to omit it); unless the field sets `assignment: false`, the shared inspector still supplies assignment modes; it always supplies sparse merge,
effective-value help, history and refresh. `options.panel` is the declaration
even when a step is selected. `options.effective` is the complete folded field
record (`value` and `origin`) when one is available, so snapshot composers can
show their inherited baseline without treating its nested keys as independent
assignments. The editor context's rows control
accepts `{commitValue, collect, raw:false}` for typed collection rows.
`collect(items)` may return `{value}` or `{error}` when the UI row shape differs
from the stored value. Unmatched fields return nothing and use the standard
control. Keep a panel's operation semantics in that panel module.

The editor context includes its owned `document` for constructing controls.
Rows accept `shape.wide:true` for labeled cards even with four or fewer fields,
and column `label` for captions and accessible names. Projected rows should
retain source identity through reorder or rename before reconstructing stored
objects; preserve unknown row/cell keys and distinguish strings, numbers,
booleans and null. `src/workbench/panel-collections.js` shares keyed snapshot,
typed table-cell and append-event composers used by Checks, Budget, Table and
Log. These helpers run only in the workbench; the panel module keeps its runtime
state semantics.

Panel-owned composers also need to match the runtime fold rather than treating
every array as the same kind of state. In-flight has no starting snapshot:
`start`, `end` and `mark` are operations on one selected step. Timeline `events`
and `miss` append to earlier entries. X-ray `layers` and Buffer `cells` are full
snapshots, while Buffer `mark` appends ordered range paints until a later cells
snapshot resets the base. App screens retains its bespoke upload and step
controls, and uses the shared assignment editor for its starting screen, date
and time. Unsupported or ambiguous imported shapes stay editable in
**Advanced JSON** instead of being silently normalized.

The shared state editor uses a separate assignment selector. Omitted starting
fields use the panel default; omitted step fields inherit; `null` is offered only
when `nullLabel` declares a meaningful reset (or an imported value is already
null); and **Set value** can author a real empty string. Assignment modes are UI
state only and never serialize sentinels. Typed edits preserve unknown siblings,
and removing the last starting field removes `initial` rather than writing an
empty object. **Advanced JSON** remains available for complete object editing.

`authoring.notifications: true` opts a panel into the shared notification
composer for `notify` and its clear-before-add control. It reuses the inspector
transaction/lifetime and the renderer's existing notification object contract.

`authoring.transientFields` lists top-level fields whose runtime supports
`enterOnce`. The shared step inspector exposes duration only for these fields;
Starting state is unchanged. Camera declares mode, scenePlayback, banner, reason,
audio, spotlight and siren; Phone declares audio only. Object fields are complete
snapshots. When both locations are authored, editing the temporary value leaves
the carried value intact; an explicit duration choice collapses the pair to the
current temporary value. The planner preserves unknown siblings and refuses
malformed transient containers instead of repairing them implicitly.

### Experimental Standard-section sizing

`layout.sectionSizing` is optional metadata for the offline panel-placement
experiment. Existing renderer/editor/preset behavior does not consume it, with
one exception: `height: 'content'` makes the Standard renderer grow the type's
tile to its content in whole rows, never below the authored height, and push the
tiles below it down. The saved arrangement is unchanged. Epic status
(`live-status`) declares it.
Widths (`minWidth`, `preferredWidth`, `maxWidth`) are native CSS pixels before
host scaling. `grow` permits residual row width distribution; zero preserves
fixed-body width. `aspectPolicy` is `fixed`, `intrinsic`, or `content`.
`bodyAspect` applies only to the body, excluding measured title, borders and
padding. `bodyInset` describes padding inside the content wrapper.
`contentSelector` locates the actual fitted body (for example the phone inside
Device app); `ancillarySelector` identifies audio/caption content outside that
aspect. These are trusted, panel-owned selectors, never spec-provided code.
See [the experiment and limits](panel-placement-training.md#round-3-panel-sizing-contracts)
for measured calibration, fallbacks, provenance and verification.

### Automatic fork contract troubleshooting

Fork panels automatically receive the [desktop panel contracts](company-overlay.md#automatic-desktop-panel-contracts).
Failures identify the type, source and rule, with a concrete repair suggestion.
The generated browser document starts with the template or company example's
first rendered state and places its target panel visibly and unlocked.

- **responsive-content:** inspect the panel's content, not only its title or
  outside border. Let a renderer-owned wrapper follow the available width.
  `width:100%`, `box-sizing:border-box` and `min-width:0` commonly belong on that
  wrapper. A fixed-size chart/table can live inside a responsive scroll region;
  labels and icons do not need to stretch. Inspect narrow and large allocations
  in the saved Chromium trace before changing intentional geometry.
- **standard-height-tile/card:** remove fixed height overrides on the Standard
  tile or card so both follow the grid allocation. Short intrinsic content can
  retain its height, and longer content can remain reachable through scrolling.
- **reachable-overflow:** use `min-height:0` on shrinking flex children and
  `overflow:auto` on the content region that should scroll. Remove accidental
  `overflow:hidden`/`clip` on meaningful content, and compact `max-height` caps
  that prevent a panel from using its allocated space. Keep intentional
  screen-reader captions and decorative clipping semantically identified.
- **pointer-move-x/y** or **keyboard-move-x/y:** preserve the shared Explore grip
  and its pointer/arrow-key events. Check company CSS for overrides of window
  positioning or `--float-x`/`--float-y`, and handlers that swallow gestures.
  `canvasSizing.resizeAxis:'width'` controls **resizing**, not movement: vertical
  resize input changes the canonical width, while dragging still changes both
  coordinates independently.
- **fixed-aspect** or **content-fit-height:** use an SVG `viewBox`, appropriate
  `aspect-ratio` or your renderer's fitting implementation for artwork. Declare
  a positive `aspect` for fixed-aspect canvas sizing. Content-fit cards expose
  their intrinsic `scrollHeight`, with an optional positive `maxHeight` cap
  (the shared canvas enforces a 72px minimum). A renderer-owned ResizeObserver
  belongs in `mounted`; disconnect it in idempotent `host._panelMotionCleanup`
  and support remount after cleanup. A declaration alone cannot repair fixed
  internal CSS geometry.
- **sample/validation/fold:** provide a valid template or company example with
  visible content. Keep registration DOM-free and allocate listeners/observers
  only at mount time. Validate without mutating the declaration, and fold pure
  absolute snapshots from supplied state/steps, including one snapshot for an
  empty story. Use local validation contexts and clone values before mutation.

The harness has no per-type opt-out or upstream allowlist. It does not replace
panel-specific visual, accessibility, motion or editor tests, and never imposes
mobile document editing requirements.

### Shared live column sizing

A tabular panel may register `dataColumns(panel, state, table)`, returning
`{key, columns:[{key, label, width?}]}` or null for an unrelated table. Table and
column keys must stay stable across data refreshes and use declared identities,
not row numbers or visible labels. `width` supplies the panel's existing authored
fallback (including `columns[].width`). The shared `panels/columns.js` controller
owns pointer capture, keyboard resizing, cancellation and host-local reader state.
The normal body lifecycle mounts it; a panel that updates its own DOM calls
`mountPanelColumns` after that update. Cleanup runs with presentation cleanup.
Reused header controls retain focus. Reader cache entries are bounded per host.
Workbench handles `panel-column-resize-start` and installs a guarded source commit;
standalone viewers keep these changes in memory only.

Panels with existing numeric width fields register `columnWidthFields` alongside
`dataColumns`. The shared Inspector projection shows live defaults in those
Setup controls; `planPanelColumnField` clears only explicitly edited width
defaults in the same source transaction. Initial/step controls never remove these
panel-wide defaults; affected Contract state controls show the effective values
and explain that Setup must clear the defaults before editing state widths. Untouched automatic and
mixed-width tables retain native layout and respond to their container size.
