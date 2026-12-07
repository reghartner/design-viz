# Version history of a repo-built artifact

Only when publishing is authorized. A Workbench artifact (`workbench/artifact.html`
with the diagram as `flowspec.json`) keeps its versions in `history.json` and
`versions/<n>.spec.json`, including versions people saved inside the artifact.
When its diagram is a spec in a git repository, its history also gets one
version per merged pull request on main that changed the spec (#1495). Never
replace the live history; merge into it:

1. `python3 tools/build.py --artifact --artifact-spec <spec.json>` writes
   `workbench/artifact-history/` from the merged PRs.
2. Read the live artifact's `history.json` (Artifact tool, `action: "read"`,
   `path: "history.json"`) and save it locally. A first publish has none.
3. `node tools/canon/history.mjs merge --git workbench/artifact-history --live <saved history.json> --out <empty folder>`
   (omit `--live` when there is none).
4. Publish to the same `url`: the page, `flowspec.json`, each `write` path in
   `<folder>/publish.json` from that folder, and each `delete` path as `null`.
   When versions were appended, publish the newest appended copy as
   `flowspec.json`.

Use the live history read in this session, right before publishing. Details:
[Repo-built artifact history](../../../../docs/build-entrypoints.md).
