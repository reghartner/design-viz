"""#1463: tools/artifact_agent_kit.py run on its own refuses clearly instead of failing with a
traceback. Run: python3 -m unittest tests.test_artifact_agent_kit_cli"""
import pathlib
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOOL = ROOT / 'tools' / 'artifact_agent_kit.py'


def run(*args):
    return subprocess.run([sys.executable, str(TOOL), *args], capture_output=True, text=True, timeout=120)


class ArtifactAgentKitCliTests(unittest.TestCase):
    def test_missing_runtime_names_the_build_command(self):
        # A clean checkout has no generated runtime until python3 tools/build.py runs.
        with tempfile.TemporaryDirectory() as directory:
            out = pathlib.Path(directory) / 'kit'
            result = run('--out', str(out), '--runtime', str(pathlib.Path(directory) / 'generated-runtime.cjs'))
            self.assertEqual(result.returncode, 2)
            self.assertNotIn('Traceback', result.stderr)
            lines = result.stderr.strip().splitlines()
            self.assertEqual(len(lines), 1, result.stderr)
            self.assertIn('generated-runtime.cjs does not exist', lines[0])
            self.assertIn('run python3 tools/build.py first', lines[0])
            self.assertFalse(out.exists())

    def test_non_empty_output_folder_is_left_alone(self):
        with tempfile.TemporaryDirectory() as directory:
            runtime = pathlib.Path(directory) / 'runtime.cjs'
            runtime.write_text('module.exports = {};\n')
            out = pathlib.Path(directory) / 'kit'
            out.mkdir()
            (out / 'keep.txt').write_text('keep')
            result = run('--out', str(out), '--runtime', str(runtime))
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn('Traceback', result.stderr)
            self.assertIn('is not empty', result.stderr)
            self.assertEqual(sorted(path.name for path in out.iterdir()), ['keep.txt'])
            self.assertEqual((out / 'keep.txt').read_text(), 'keep')


if __name__ == '__main__':
    unittest.main()
