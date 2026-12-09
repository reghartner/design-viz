# Full Workbench image

`Dockerfile` builds the full Workbench from a company fork's root: nginx serves
`workbench/flowspec.html`, the diagram library under **Browse diagrams**
(`workbench/diagrams.json` and `diagrams/`, from root `canon.json`), the library
thumbnails and the starter files. `nginx.conf` is its server configuration.
`Dockerfile.prebuilt` is the rehearsal image for prebuilt HTML. See
[Browse canon diagrams in the workbench](../../docs/workbench-canon-library.md).

```sh
node tools/canon/history.mjs library    # optional: version history, below
docker build -f deploy/workbench/Dockerfile -t flowview-workbench .
```

## Version history of library diagrams (#1495)

A library diagram can show **History**, the same view as an artifact's: its
versions newest first, and a compare of any two in the shared compare view.
Readers can view any version on its own (**View this version** or the **Version**
picker, #1514) and compare. There is no Save on this host.

The versions come from the git history of main, so they are generated before
`docker build`: the build stage copies no `.git`. Run the generator at the fork
root, in a checkout with the full history of main (in GitHub Actions, check out
with `fetch-depth: 0`). Commit nothing it writes; `workbench/library-history/`
is ignored by git and the image build copies it with `workbench/`. The generator owns that
folder: each run replaces it whole (it carries a `.flowview-library-history`
marker), so a diagram removed from `canon.json` loses its history, and it
refuses a non-empty folder without the marker.

```sh
git fetch origin main
node tools/canon/history.mjs library [--ref origin/main] [--registry canon.json] [--out workbench/library-history]
```

It reads the first-parent merges of the ref (default `origin/main` when it
exists, else `main`) and writes, for each diagram in `canon.json`,
`workbench/library-history/<id>/history.json` and `versions/<n>.spec.json`
(the artifact history format, `src/workbench/artifact-versions.js`). The
library build then adds `"history": "library-history/<id>/history.json"` to that
diagram's entry in `diagrams.json`, and the reader shows **History** for it.

- Each merged pull request that changed the diagram's spec is one version:
  `at` is the merge time, `note` the PR title with its number, `by` null, and
  `author` the merge commit's author name, which History shows in place of a
  saver. Only GitHub merge commits ("Merge pull request #N from ...") count:
  direct commits, other merges, and squash or rebase merges are not versions.
- A version is kept only if this build's validator accepts it after the
  compatibility upgrade the viewer applies. Going back in time, history stops
  at the first version it rejects; older versions are not listed.
- A spec with topology imports or exports is stored standalone, resolved
  against its providers as they were at the same merge (`canon.json` and the
  provider specs at that commit). A merge that changed only a provider is not
  a version of its consumers.
- The limits are those of artifact Save: at most 100 copies and 20 MB of
  copies, oldest pruned first. History says how many older versions were
  removed.
- Without a generated `history.json` (a diagram no merged PR changed, or a
  build without the generator) the reader shows no History.
