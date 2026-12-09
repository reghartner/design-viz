#!/usr/bin/env python3
"""Assemble local single-file pages and the packaged Node runtime from src/.

  template/flowview.html = standalone entrypoint + skeleton + demo spec
  workbench/flowspec.html = workbench entrypoint + skeleton + curated templates
  workbench/status-colors.html = desktop palette editor + production viewer
  workbench/artifact.html = workbench for a claude.ai artifact (only with --artifact)
  workbench/agent/ = agent kit published beside that artifact page (only with --artifact)
  tools/canon/generated-runtime.cjs = static DOM-free backend entrypoint
  workbench/diagrams.json = metadata index for folders listed in root canon.json

Every HTML output carries <meta name="dv-build-identity" content="company|upstream|off">
(#1517; see build_identity), and tools/inject.py refuses an "off" template in a company checkout.

The source loader owns entrypoint expansion, exports and asset inventory.
Deterministic: same src -> byte-identical output. Run from anywhere.
"""
import argparse
import html
import json
import os
import pathlib
import re
import sys
import subprocess
import urllib.parse
try:
    from folder_agent_kit import folder_agent_kit
except ModuleNotFoundError:
    from tools.folder_agent_kit import folder_agent_kit
from functools import lru_cache

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"

# Embed curated source specs: built-ins also work from a downloaded HTML file.
# Keep metadata here, and the example itself in its existing authored location.
WORKBENCH_TEMPLATES = [
    {"name": "Epic status board", "desc": "A diagram, step controls, Epic status and edit history, already laid out. Add your epic key, or ask your agent for one.", "category": "delivery", "tag": "Live Jira status", "art": "status", "demoLiveStatus": True, "source": "starters/epic-status-board.json"},
    {"name": "Simple service flow", "desc": "A client, a service, and a store. Start with the essentials and make them yours.", "category": "engineering", "tag": "The essentials", "art": "flow", "source": "starters/minimal.json", "title": "Simple service flow"},
    {"name": "Messaging cost tradeoffs", "desc": "Compare an event bus with a queue and relay at 1M, 10M and 100M messages, including fixed costs and engineering nodes.", "category": "engineering", "categories": ["business"], "tag": "Cost & architecture · illustrative", "art": "branch", "source": "starters/messaging-cost.json"},
    {"name": "Retries & recovery", "desc": "Follow a request through retries, deadlines, and a circuit that opens and recovers.", "category": "engineering", "tag": "Alternate outcomes", "art": "branch", "source": "starters/resilience.json"},
    {"name": "A trace, explained", "desc": "Unpack a checkout request with concurrent spans and a recorded payment error.", "category": "engineering", "tag": "Observed execution · fictional", "art": "trace", "source": "starters/honeycomb-trace.json"},
    {"name": "Doorbell domain drilldowns", "desc": "Explore connectivity and recording domains with overview maps, and follow failures into nested detail flows.", "category": "engineering", "categories": ["devices"], "tag": "Focused drilldowns", "art": "layers", "source": "starters/domain-drilldown.json"},
    {"name": "Event fan-out handoffs", "desc": "End an overview at three arrow-shaped destinations, each pointing to its own diagram document.", "category": "engineering", "tag": "Across documents", "art": "branch", "source": "starters/diagram-handoffs.json"},
    {"name": "Backstage architecture", "desc": "Explore service ownership, the inline viewer, and reviewed diagrams across repositories.", "category": "engineering", "tag": "Platform architecture", "art": "layers", "source": "../docs/diagrams/backstage/backstage.spec.json"},
    {"name": "Rollout decisions", "desc": "Explain when to promote a release, hold a wave, or roll back—with visible evidence.", "category": "business", "categories": ["engineering"], "tag": "Decisions & evidence", "art": "branch", "source": "starters/rollout.json"},
    {"name": "One story, two perspectives", "desc": "Connect the engineering detail to a visitor’s experience. Same steps, two ways to understand.", "category": "business", "categories": ["engineering", "devices"], "tag": "Engineering + business", "art": "perspectives", "source": "../docs/diagrams/doorbell-perspectives/doorbell-perspectives.spec.json"},
    {"name": "A connected home", "desc": "Tell a story across rooms, devices, and people—including an internet outage.", "category": "devices", "tag": "Physical interactions", "art": "home", "source": "starters/homemap-story.json"},
    {"name": "From alarm to response", "desc": "Follow security monitoring and emergency dispatch through a confirmed incident, a false alarm, or a failed handoff.", "category": "devices", "categories": ["business", "engineering"], "tag": "Monitoring & dispatch", "art": "home", "source": "starters/security-response.json"},
    {"name": "Sound at the door", "desc": "See conversations, chimes, recorded replies, sirens and sound detection—including audio failures while video keeps working.", "category": "devices", "categories": ["business", "engineering"], "tag": "Audio & intervention", "art": "home", "source": "starters/audio-story.json"},
    {"name": "Behind the app", "desc": "See where each camera-app value comes from, and what changes when telemetry fails.", "category": "devices", "tag": "App & backend", "art": "phone", "source": "starters/device-app-sources.json"},
]


def workbench_templates() -> str:
    def default_routing(page):
        # New projects start without lanes. Only template copies change; opening
        # authored specs or the Canon library retains their explicit routing.
        for section in page.get("blocks", page.get("sections", [])):
            if isinstance(section.get("diagram"), dict):
                section["diagram"].pop("routing", None)
            for tab in section.get("tabs", []):
                default_routing(tab)

    entries = []
    for template in WORKBENCH_TEMPLATES:
        entry = {key: value for key, value in template.items() if key not in ("source", "title")}
        entry["spec"] = json.loads(read(template["source"]))
        # The legacy minimal example calls itself blank, but contains 3 nodes.
        if "title" in template:
            entry["spec"]["page"]["title"] = template["title"]
        entry["spec"].get("page", entry["spec"])["skin"] = "pastel"
        default_routing(entry["spec"].get("page", entry["spec"]))
        entries.append(entry)
    return json.dumps(entries, ensure_ascii=True).replace("<", "\\u003c")


def workbench_canon() -> str:
    registry_path = ROOT / 'examples/canon/registry.json'
    manifest = json.loads(registry_path.read_text())
    for entry in manifest['diagrams']:
        entry['spec'] = json.loads((registry_path.parent / entry.pop('path')).read_text())
    return json.dumps(manifest, ensure_ascii=True).replace('<', '\\u003c')


def embedded_json(value) -> str:
    """JSON safe inside an inline script and skeleton substitution, including closing tags."""
    return json.dumps(value, ensure_ascii=True).replace('<', '\\u003c').replace('{{', '\\u007b\\u007b')


def site_config_path(config=None) -> pathlib.Path:
    return pathlib.Path(config).resolve() if config is not None else ROOT / 'workbench/site.json'


def workbench_landing(config=None, *, no_config=False, runtime=None) -> str:
    """Read company-owned inputs without changing them. Paths belong to config."""
    path = site_config_path(config)
    if no_config or (config is None and not path.exists()):
        return embedded_json({'spec': json.loads(read('starters/onboarding.json')),
                              'title': 'A visitor at the door', 'label': 'Fictional example',
                              'footer': 'One story. System flow, Home map, App screens, and Device app—moving together.'})
    try:
        data = json.loads(path.read_text())
        if not isinstance(data, dict) or set(data) - {'examples', 'liveStatusExample'} != {'version', 'landing'}:
            raise ValueError('expected only version, landing and optional examples and liveStatusExample fields')
        if type(data['version']) is not int or data['version'] != 1:
            raise ValueError('version must be 1')
        landing = data['landing']
        if not isinstance(landing, dict) or set(landing) - {'spec', 'title', 'label', 'footer'}:
            raise ValueError('landing allows only spec, title, label and footer')
        if not isinstance(landing.get('spec'), str) or not landing['spec'].strip():
            raise ValueError('landing.spec must be a non-empty path')
        for key in ('title', 'label', 'footer'):
            if key in landing and not isinstance(landing[key], str):
                raise ValueError('landing.' + key + ' must be plain text')
        spec_path = (path.parent / landing['spec']).resolve()
        raw = json.loads(spec_path.read_text())
        # Execute the freshly assembled validator, never a stale generated runtime.
        check = (runtime if runtime is not None else canon_runtime()) + '\n' + (
            'const raw = ' + embedded_json(raw) + ';\n'
            'const result = module.exports.validateSpec(raw);\n'
            'if (!result.errors.length && !module.exports.viewerRouting().sectionRecords('
            'module.exports.viewerRouting().normalize(raw)).some(r => r.section.diagram && !r.section.detailOnly))'
            'result.errors.push("Landing needs a non-detail diagram section");\n'
            'process.stdout.write(JSON.stringify(result.errors));\n')
        errors = json.loads(subprocess.check_output(['node'], input=check, text=True))
        if errors:
            raise ValueError(str(spec_path) + ': ' + '; '.join(errors))
        return embedded_json({'spec': raw, 'title': landing.get('title', 'Company diagram'),
                              'label': landing.get('label', 'Company example'),
                              'footer': landing.get('footer', '')})
    except (OSError, ValueError) as error:
        raise SystemExit(f'Invalid site config {path}: {error}') from error


def workbench_examples(config=None, *, no_config=False) -> str:
    """Optional examples-gallery URL from site config, or null (no Welcome link)."""
    path = site_config_path(config)
    if no_config or (config is None and not path.exists()):
        return 'null'
    try:
        data = json.loads(path.read_text())
        if not isinstance(data, dict) or 'examples' not in data:
            return 'null'
        url = data['examples']
        # Same-site only: a relative or root-relative path, never a scheme or another host.
        if (not isinstance(url, str) or not url or any(c <= ' ' or c == '\x7f' for c in url)
                or re.match(r'[A-Za-z][A-Za-z0-9+.-]*:', url) or url.startswith('//') or '\\' in url):
            raise ValueError('examples must be a relative or same-site path to the examples gallery')
        return embedded_json(url)
    except (OSError, ValueError) as error:
        raise SystemExit(f'Invalid site config {path}: {error}') from error


def workbench_live_status_example(config=None, *, no_config=False) -> str:
    """Optional live status board example URL from site config, or null (no Welcome row)."""
    path = site_config_path(config)
    if no_config or (config is None and not path.exists()):
        return 'null'
    try:
        data = json.loads(path.read_text())
        if not isinstance(data, dict) or 'liveStatusExample' not in data:
            return 'null'
        url = data['liveStatusExample']
        invalid = ValueError('liveStatusExample must be an absolute https:// URL without credentials or whitespace')
        # Unlike examples, the board may live on another host (a claude.ai artifact), but only
        # as an absolute https URL with a host: no credentials, whitespace, controls or backslash.
        if (not isinstance(url, str) or not url.startswith('https://')
                or any(c.isspace() or c < ' ' or c == '\x7f' or c == '\\' for c in url)):
            raise invalid
        parts = urllib.parse.urlsplit(url)
        # Reading .port raises ValueError for a malformed port.
        if not parts.hostname or '@' in parts.netloc or parts.port == 0:
            raise invalid
        return embedded_json(url)
    except (OSError, ValueError) as error:
        raise SystemExit(f'Invalid site config {path}: {error}') from error


UPSTREAM_REPOSITORY = 'https://github.com/reghartner/design-viz'
SKILL_PATH = '/.claude/skills/hld-to-page/SKILL.md'


@lru_cache(maxsize=None)
def company() -> dict:
    """Fork identity from company/company.json; the source loader validates it."""
    return json.loads(loader('--company')) or {}


def company_markers() -> dict:
    """Workbench skeleton values. Without company config they equal upstream's."""
    config = company()
    repository = config.get('repository') or UPSTREAM_REPOSITORY
    revision = config.get('revision') or 'main'
    return {key: html.escape(value, quote=True) for key, value in {
        'COMPANY_REPOSITORY': repository,
        'COMPANY_REVISION': revision,
        'COMPANY_SKILL_URL': repository + '/blob/' + urllib.parse.quote(revision, safe='') + SKILL_PATH,
    }.items()}


def human_guide() -> str:
    """The user guide names the same company labels as the workbench."""
    guide = read('workbench/human-guide.html')
    name = company().get('companyName')
    if name:
        for label in ('Company service', 'Company repository'):
            guide = guide.replace(label, html.escape(name) + label[len('Company'):])
    return guide


def read(name: str) -> str:
    return (SRC / name).read_text()


def loader(mode: str, *names: str) -> str:
    """One Node build-time owner expands physical sources and substitutions."""
    return subprocess.check_output(['node', str(ROOT / 'tools/source-loader.cjs'), mode, *names], text=True)


def source_files(name: str) -> list[str]:
    return json.loads(loader('--files', name))


def js_bundle(*names: str) -> str:
    return loader('--sources', *names)


@lru_cache(maxsize=None)
def entrypoint(name: str) -> dict:
    return json.loads(loader('--entrypoint', name))


@lru_cache(maxsize=None)
def entrypoint_assets(name: str) -> dict:
    return json.loads(loader('--entry-assets', name))


def panel_assets() -> dict:
    return json.loads(loader('--assets'))


def panel_css(name: str) -> str:
    return loader('--styles', name)


def canon_runtime() -> str:
    """Static module for backend bundlers; never read/evaluate source at runtime."""
    return ("// GENERATED FILE — python3 tools/build.py; edit src/, not this file.\n"
            "'use strict';\n" + loader('--module', 'backend', 'cjs'))


@lru_cache(maxsize=None)
def font_css(profile: str = 'all') -> str:
    return loader('--font-css', profile)


def welcome_hidden(hide: bool) -> str:
    """Attribute text for an optional Welcome entry. Default builds show every entry;
    --no-library and --no-catalog are explicit choices for hosts that publish no
    diagram library or service catalog (deploy/cloudflare/). They are never inferred
    from workbench/diagrams.json or workbench/catalog.json: packagers build this page
    in another checkout and ship it beside a company's own library and catalog."""
    return ' hidden' if hide else ''


ARTIFACT_DOCUMENT = 'flowspec.json'
IDENTITY_META = 'dv-build-identity'


def build_identity() -> str:
    """#1517: what every HTML output records about the identity it was built with. "upstream"
    without company/company.json; in a checkout with it, "company", or "off" when --no-config or
    FLOWVIEW_COMPANY_IDENTITY=off built the upstream sample. tools/inject.py refuses an "off"
    template in a company checkout."""
    if not (ROOT / 'company/company.json').is_file():
        return 'upstream'
    return 'off' if os.environ.get('FLOWVIEW_COMPANY_IDENTITY') == 'off' else 'company'


def stamp_identity(page: str) -> str:
    """One <meta name="dv-build-identity"> line right after the page's charset meta."""
    meta = '<meta charset="utf-8">'
    if meta not in page:
        raise SystemExit('build: ' + meta + ' missing from a built page')
    return page.replace(meta, meta + '\n<meta name="' + IDENTITY_META + '" content="' + build_identity() + '">', 1)


def warn_identity_off() -> None:
    """--no-config (or FLOWVIEW_COMPANY_IDENTITY=off) in a company checkout overwrites its outputs
    with the upstream sample. Tests need that build; nobody should publish it."""
    if build_identity() != 'off':
        return
    rule = '!' * 78
    print('\n'.join([rule,
        'WARNING: IDENTITY OFF. This checkout has company/company.json, but --no-config or',
        'FLOWVIEW_COMPANY_IDENTITY=off builds the UPSTREAM SAMPLE: no company brand, links or',
        'configuration (trace profiles, AWS accounts, site). Its pages are stamped',
        '<meta name="' + IDENTITY_META + '" content="off">, and tools/inject.py refuses them here.',
        'Before injecting or publishing, rebuild with: python3 tools/build.py',
        rule]), file=sys.stderr)


def artifact_page(page: str) -> str:
    """The Workbench page Claude publishes as a claude.ai artifact, with flowspec.json beside it.
    Its sandboxed frame has no file pickers, downloads or dialogs; the marker makes the page open
    that file on boot and offer only what works there (src/workbench/io-browser.js)."""
    meta = '<meta charset="utf-8">'
    if not page.startswith(meta):
        raise SystemExit('artifact build: ' + meta + ' missing from the workbench page')
    marker = ('<script type="application/json" id="flowview-artifact-host">'
              + json.dumps({'document': ARTIFACT_DOCUMENT}) + '</script>')
    return page.replace(meta, meta + '\n' + marker, 1)


def fill(skel: str, mapping: dict) -> str:
    out = skel
    for key, val in mapping.items():
        marker = "{{" + key + "}}"
        if marker not in out:
            raise SystemExit(f"marker {marker} missing from skeleton")
        out = out.replace(marker, val)
    if "{{" in out:
        raise SystemExit("unfilled marker left in output: " + out[out.index("{{"):out.index("{{") + 40])
    return out


def warn_unused_brand() -> None:
    """A fork-owned brand file must never be silently replaced by sample branding."""
    if not (ROOT / "company/brand.json").is_file():
        return
    result = subprocess.run(["node", str(ROOT / "tools/source-loader.cjs"), "--company"],
                            capture_output=True, text=True)
    if result.returncode:
        # The loader supplies the field/path to repair. Do not hide that reason
        # in CalledProcessError or expose its JavaScript stack as a Python one.
        diagnostic = re.search(r"^Error: (Invalid company config .+)$", result.stderr, re.MULTILINE)
        raise SystemExit("BUILD FAIL: " + (diagnostic.group(1) if diagnostic else
                         (result.stderr or result.stdout).strip()))
    company = json.loads(result.stdout)
    brand = (company or {}).get("brand") or {}
    if not brand or not brand.get("companyName") or brand.get("companyName") == "YOUR COMPANY":
        print('WARNING: company/brand.json exists but DEFAULT BRANDING is active. '
              'Set "brand": "brand.json" in company/company.json, configure companyName in the company or brand file, and rebuild; '
              'remove --no-config / FLOWVIEW_COMPANY_IDENTITY=off to use configured branding.',
              file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    outputs = parser.add_mutually_exclusive_group()
    outputs.add_argument("--runtime-only", action="store_true", help="build packaged backend and measurement runtimes only")
    outputs.add_argument("--template-only", action="store_true", help="build standalone template and backend without publishing the repository library")
    config = parser.add_mutually_exclusive_group()
    config.add_argument('--config', type=pathlib.Path, help='company site JSON; spec paths resolve relative to this file')
    config.add_argument('--no-config', action='store_true', help='build the upstream sample, ignoring workbench/site.json and company/company.json')
    parser.add_argument('--no-library', action='store_true',
                        help='hide the Welcome "Browse diagrams" button, for hosts that publish no diagram library')
    parser.add_argument('--no-catalog', action='store_true',
                        help='hide the Welcome "From service catalog" actions, for hosts that publish no service catalog; '
                             'the editor Add menu keeps its catalog entry')
    parser.add_argument('--artifact', action='store_true',
                        help='also build workbench/artifact.html, the Workbench for a claude.ai artifact: it opens the '
                             'flowspec.json published beside it and hides the library, catalog, exports, working files and agent pairing; '
                             'also writes workbench/agent/, the agent kit published beside it')
    parser.add_argument('--artifact-spec', type=pathlib.Path, metavar='SPEC',
                        help='with --artifact: also write workbench/artifact-history/ (history.json and versions/) for SPEC, '
                             'a spec in a git repository, from the merged pull requests on main that changed it (#1495); '
                             'merge it with the live artifact history before publishing (tools/canon/history.mjs merge)')
    parser.add_argument('--history-ref', metavar='REF',
                        help='with --artifact-spec: the main line to read (default origin/main when it exists, else main)')
    args = parser.parse_args()
    if args.no_config:
        # Every loader subprocess (and the kit's arrangement tool) inherits this.
        os.environ['FLOWVIEW_COMPANY_IDENTITY'] = 'off'
    if args.runtime_only and args.config is not None:
        parser.error('--config requires an HTML build')
    if args.artifact and (args.runtime_only or args.template_only):
        parser.error('--artifact requires the Workbench build')
    if args.artifact_spec is not None and not args.artifact:
        parser.error('--artifact-spec requires --artifact')
    if args.history_ref is not None and args.artifact_spec is None:
        parser.error('--history-ref requires --artifact-spec')
    warn_unused_brand()
    warn_identity_off()
    runtime = canon_runtime()
    landing = None if args.runtime_only or args.template_only else workbench_landing(args.config, no_config=args.no_config, runtime=runtime)
    examples = None if args.runtime_only or args.template_only else workbench_examples(args.config, no_config=args.no_config)
    live_status_example = None if args.runtime_only or args.template_only else workbench_live_status_example(args.config, no_config=args.no_config)
    runtime_path = ROOT / "tools/canon/generated-runtime.cjs"
    runtime_path.parent.mkdir(parents=True, exist_ok=True)
    runtime_path.write_text(runtime)
    if args.runtime_only:
        print("built tools/canon/generated-runtime.cjs (%d bytes)" % len(runtime))
        return 0
    for name, skeleton, output in [
        ('standalone', 'flowview.skel.html', ROOT / 'template/flowview.html'),
        ('workbench', 'workbench.skel.html', ROOT / 'workbench/flowspec.html'),
        ('status-colors', 'status-colors.skel.html', ROOT / 'workbench/status-colors.html'),
    ]:
        if args.template_only and name != 'standalone':
            continue
        entry = entrypoint(name)
        assets = entrypoint_assets(name)
        styles = {style['key']: style['source'].rstrip() for style in assets['styles']}
        mapping = {
            'STYLE_PAGE': font_css(entry['fonts']) + '\n' + '\n'.join(
                style['source'].rstrip() for style in assets['styles'] if style['key'] != 'core'),
            'STYLE_CORE': styles['core'],
            'ICONS': assets['icons'].rstrip(),
            'JS': entry['source'],
        }
        if name == 'standalone':
            mapping['DEMO_SPEC'] = read('flowview.demo.json').strip()
            mapping['HUMAN_GUIDE'] = human_guide()
        elif name == 'workbench':
            mapping['WORKBENCH_TEMPLATES'] = workbench_templates()
            mapping['WORKBENCH_CANON'] = workbench_canon()
            mapping['WORKBENCH_ONBOARDING'] = json.dumps(json.loads(read('starters/onboarding.json')), ensure_ascii=True).replace('<', '\\u003c')
            mapping['WORKBENCH_LANDING'] = landing
            mapping['WORKBENCH_EXAMPLES'] = examples
            mapping['WORKBENCH_LIVE_STATUS_EXAMPLE'] = live_status_example
            mapping['WORKBENCH_LIBRARY_HIDDEN'] = welcome_hidden(args.no_library)
            mapping['WORKBENCH_CATALOG_HIDDEN'] = welcome_hidden(args.no_catalog)
            mapping['HUMAN_GUIDE'] = human_guide()
            mapping.update(company_markers())
            mapping['FOLDER_AGENT_KIT'] = folder_agent_kit(ROOT, runtime)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(stamp_identity(fill(read(skeleton), mapping)))
        if name == 'workbench' and args.artifact:
            mapping['WORKBENCH_LIBRARY_HIDDEN'] = welcome_hidden(True)
            mapping['WORKBENCH_CATALOG_HIDDEN'] = welcome_hidden(True)
            (ROOT / 'workbench/artifact.html').write_text(stamp_identity(artifact_page(fill(read(skeleton), mapping))))
            # #1463: what a Claude session with only the artifact link reads to propose a change.
            # Imported here so a build without --artifact never needs the module.
            try:
                from artifact_agent_kit import artifact_agent_kit, write_kit
            except ModuleNotFoundError:
                from tools.artifact_agent_kit import artifact_agent_kit, write_kit
            write_kit(ROOT / 'workbench/agent', artifact_agent_kit(ROOT, runtime), replace=True)
            if args.artifact_spec is not None:
                # #1495: the same generator as the full Workbench library, for this one spec. Its own
                # repository is read (git), against this build's validator (the runtime just built).
                history = ROOT / 'workbench/artifact-history'
                command = ['node', str(ROOT / 'tools/canon/history.mjs'), 'spec', str(args.artifact_spec.resolve()), '--out', str(history)]
                if args.history_ref:
                    command += ['--ref', args.history_ref]
                subprocess.run(command, check=True)

    if args.template_only:
        print("built template/flowview.html and tools/canon/generated-runtime.cjs")
        return 0

    # Publish against the runtime just built, so newly added panels validate.
    subprocess.run([
        'node', str(ROOT / 'tools/canon/library.mjs'),
        '--registry', str(ROOT / 'canon.json'),
        '--out', str(ROOT / 'workbench/diagrams.json'),
    ], check=True)

    print("built template/flowview.html (%d bytes) and workbench/flowspec.html (%d bytes)"
          % ((ROOT / "template/flowview.html").stat().st_size, (ROOT / "workbench/flowspec.html").stat().st_size))
    if args.artifact:
        print("built workbench/artifact.html (%d bytes)" % (ROOT / "workbench/artifact.html").stat().st_size)
        print("built workbench/agent/ (%s)" % ", ".join(sorted(p.name for p in (ROOT / "workbench/agent").iterdir())))
    print("built tools/canon/generated-runtime.cjs (%d bytes)" % len(runtime))
    return 0


if __name__ == "__main__":
    sys.exit(main())
