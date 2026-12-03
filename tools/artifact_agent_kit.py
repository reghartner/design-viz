#!/usr/bin/env python3
"""The agent kit published beside the artifact Workbench page as agent/ (#1463).

A Claude session that has only the artifact's link reads these files with the Artifact tool:
  README.md        how to send a proposal to the page and act on its decision
                   (src/workbench/artifact-agent-readme.md; db paths in artifact-agent-contract.js)
  spec-edit.md     the edit-mode authoring packet (tools/authoring-packet.py)
  spec-contract.md the full authoring contract, with any company fragments
  validate.cjs     tools/validate.js with the backend runtime inlined: one file, same output,
                   except that it refuses topology declarations (ARTIFACT_STANDALONE_REMEDY, #1475)

build.py --artifact writes them to workbench/agent/. Standalone, after python3 tools/build.py
has written the runtime (it is generated and git-ignored):
  python3 tools/artifact_agent_kit.py --out DIR [--runtime tools/canon/generated-runtime.cjs]
Deterministic: same sources -> byte-identical files.
"""
import argparse
import json
import re
import importlib.util
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
README = 'src/workbench/artifact-agent-readme.md'
RUNTIME = 'tools/canon/generated-runtime.cjs'
CONTRACT = 'src/workbench/artifact-agent-contract.js'
REMEDY_UNSET = 'const ARTIFACT_STANDALONE_REMEDY = null;\n'
CORE_REQUIRE = "const core = require('./canon/core.cjs');\n"
GENERATED = ('/* GENERATED FILE: python3 tools/build.py --artifact (tools/artifact_agent_kit.py). '
             'tools/validate.js with the Flowview backend runtime inlined, so it needs no other file. */\n')


def _packet_module(root):
    tools = str(pathlib.Path(root) / 'tools')
    if tools not in sys.path:
        sys.path.insert(0, tools)
    spec = importlib.util.spec_from_file_location('authoring_packet', pathlib.Path(root) / 'tools/authoring-packet.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def standalone_remedy(root):
    """ARTIFACT_STANDALONE_REMEDY from the shared contract (#1475): one double-quoted string line."""
    found = re.findall(r'^var ARTIFACT_STANDALONE_REMEDY=("(?:[^"\\]|\\.)*");$',
                       (pathlib.Path(root) / CONTRACT).read_text(), re.M)
    if len(found) != 1:
        raise SystemExit('artifact agent kit: ' + CONTRACT + ' must define ARTIFACT_STANDALONE_REMEDY once, '
                         'as one double-quoted string line')
    return json.loads(found[0])


def single_file_validator(root, runtime):
    """tools/validate.js with its one local require replaced by the runtime, wrapped as a module,
    and the standalone rule of an artifact switched on."""
    source = (pathlib.Path(root) / 'tools/validate.js').read_text()
    if source.count(REMEDY_UNSET) != 1:
        raise SystemExit('artifact agent kit: tools/validate.js no longer has ' + REMEDY_UNSET.strip() +
                         ' exactly once; update tools/artifact_agent_kit.py')
    source = source.replace(REMEDY_UNSET, 'const ARTIFACT_STANDALONE_REMEDY = ' +
                            json.dumps(standalone_remedy(root)) + ';\n')
    if source.count(CORE_REQUIRE) != 1:
        raise SystemExit('artifact agent kit: tools/validate.js no longer loads ' + CORE_REQUIRE.strip() +
                         ' exactly once; update tools/artifact_agent_kit.py')
    head, tail = source.split(CORE_REQUIRE)
    if not head.startswith('#!/usr/bin/env node\n'):
        raise SystemExit('artifact agent kit: tools/validate.js lost its node shebang')
    inlined = ('const core = (function(){\nconst module = {exports: {}}, exports = module.exports;\n'
               + runtime.rstrip() + '\nreturn module.exports;\n})();\n')
    return head.replace('#!/usr/bin/env node\n', '#!/usr/bin/env node\n' + GENERATED, 1) + inlined + tail


def artifact_agent_kit(root, runtime):
    """{file name: text} for agent/. runtime is the generated backend runtime text."""
    root = pathlib.Path(root)
    packet = _packet_module(root)
    edit, _ = packet.generate([], [], 'edit')
    note = ('<!-- GENERATED FILE: python3 tools/build.py --artifact from {source}. Paths and links below name files '
            'in the design-viz repository; they are not published beside this artifact. -->\n\n')
    return {
        'README.md': (root / README).read_text(),
        'spec-edit.md': note.format(source='tools/authoring-packet.py --mode edit') + edit,
        'spec-contract.md': note.format(source=packet.CONTRACT) + packet.read_document(packet.CONTRACT),
        'validate.cjs': single_file_validator(root, runtime),
    }


def write_kit(out, files, replace=False):
    """Write the kit to out/. With replace (build.py's own workbench/agent/), first remove the
    regular files an older build left there; otherwise out/ must be empty or missing."""
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    present = sorted(out.iterdir())
    if present and not replace:
        raise SystemExit('artifact agent kit: ' + str(out) + ' is not empty')
    for path in present:
        if path.is_file() and not path.is_symlink():
            path.unlink()
        else:
            raise SystemExit('artifact agent kit: ' + str(path) + ' is not a file this build wrote')
    for name, text in files.items():
        (out / name).write_text(text)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', type=pathlib.Path, required=True)
    parser.add_argument('--runtime', type=pathlib.Path, default=ROOT / RUNTIME,
                        help='the backend runtime build.py writes (default ' + RUNTIME + ')')
    args = parser.parse_args()
    if not args.runtime.is_file():
        # The runtime is generated and git-ignored: a clean checkout has none until a build runs.
        print('artifact_agent_kit.py: ' + str(args.runtime) + ' does not exist; run python3 tools/build.py first, '
              'or pass --runtime <generated-runtime.cjs>', file=sys.stderr)
        return 2
    write_kit(args.out, artifact_agent_kit(ROOT, args.runtime.read_text()))
    return 0


if __name__ == '__main__':
    sys.exit(main())
