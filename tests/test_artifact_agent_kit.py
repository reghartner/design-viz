"""#1463: python3 tools/build.py --artifact writes the agent kit, workbench/agent/, which Claude
publishes beside the artifact Workbench page. Run: python3 -m unittest tests.test_artifact_agent_kit"""
import importlib.util
import json
import os
import pathlib
import shutil
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
AGENT = ROOT / 'workbench' / 'agent'
KIT = ['README.md', 'spec-contract.md', 'spec-edit.md', 'validate.cjs']


def keep_build_outputs(case):
    """#1517: a --no-config build writes the upstream sample into this checkout. Put back what was
    there when the class ends, so a company checkout never keeps identity-off outputs (inject.py
    refuses them) for the tests that run after this one."""
    names = [*json.loads((ROOT / 'tools/generated-paths.json').read_text())['pages'],
             'tools/canon/generated-runtime.cjs', 'workbench/artifact.html']
    files = {ROOT / name: (ROOT / name).read_bytes() if (ROOT / name).is_file() else None for name in names}
    agent = ROOT / 'workbench/agent'
    kit = {path.name: path.read_bytes() for path in agent.iterdir() if path.is_file()} if agent.is_dir() else None
    def restore():
        for path, data in files.items():
            if data is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(data)
        shutil.rmtree(agent, ignore_errors=True)
        if kit is not None:
            agent.mkdir(parents=True)
            for name, data in kit.items():
                (agent / name).write_bytes(data)
    case.addClassCleanup(restore)


class ArtifactAgentKitBuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        keep_build_outputs(cls)
        AGENT.mkdir(parents=True, exist_ok=True)
        # A file from an older build must not survive the next one.
        (AGENT / 'stale.md').write_text('stale')
        result = subprocess.run([sys.executable, str(ROOT / 'tools/build.py'), '--no-config', '--artifact'],
                                capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        cls.stdout = result.stdout
        cls.files = {path.name: path.read_text() for path in sorted(AGENT.iterdir())}

    def test_build_writes_exactly_the_kit(self):
        self.assertEqual(sorted(self.files), KIT)
        self.assertIn('built workbench/agent/', self.stdout)

    def test_readme_is_the_maintained_guide(self):
        self.assertEqual(self.files['README.md'], (ROOT / 'src/workbench/artifact-agent-readme.md').read_text())

    def test_spec_documents_are_generated_from_their_sources(self):
        sys.path.insert(0, str(ROOT / 'tools'))
        spec = importlib.util.spec_from_file_location('authoring_packet', ROOT / 'tools/authoring-packet.py')
        packet = importlib.util.module_from_spec(spec)
        previous = os.environ.get('FLOWVIEW_COMPANY_IDENTITY')
        os.environ['FLOWVIEW_COMPANY_IDENTITY'] = 'off'
        try:
            spec.loader.exec_module(packet)
            document, _ = packet.generate([], [], 'edit')
            contract = packet.read_document(packet.CONTRACT)
        finally:
            if previous is None:
                os.environ.pop('FLOWVIEW_COMPANY_IDENTITY', None)
            else:
                os.environ['FLOWVIEW_COMPANY_IDENTITY'] = previous
        self.assertTrue(self.files['spec-edit.md'].endswith(document))
        self.assertTrue(self.files['spec-contract.md'].endswith(contract))

    def test_validator_is_one_file_with_the_runtime_inside(self):
        validator = self.files['validate.cjs']
        self.assertNotIn("require('./", validator)
        self.assertNotIn('require("./', validator)
        self.assertIn('function validateSpec', validator)
        self.assertIn('lintPage', validator)

    def test_kit_is_deterministic(self):
        result = subprocess.run([sys.executable, str(ROOT / 'tools/build.py'), '--no-config', '--artifact'],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual({path.name: path.read_text() for path in sorted(AGENT.iterdir())}, self.files)


if __name__ == '__main__':
    unittest.main()
