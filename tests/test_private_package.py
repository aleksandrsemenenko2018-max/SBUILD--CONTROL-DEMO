"""One offline acceptance scenario using the public command line."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/private-package.py'
SHA = '13c0cb0d770971f338563a61331ae0ff57be680a'
MANIFEST = 'sbuild-build-manifest.json'


class PrivatePackage(unittest.TestCase):
    def test_clean_transfer_and_rejection_of_rehashed_test_data(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'app.zip'
            def command(action):
                return subprocess.run([sys.executable, SCRIPT, action, SHA, path],
                                      capture_output=True, text=True)

            for action in ('build', 'verify'):
                result = command(action)
                self.assertEqual(result.returncode, 0, result.stderr)
            with zipfile.ZipFile(path) as z:
                files = {name: z.read(name) for name in z.namelist()}
            manifest = json.loads(files[MANIFEST])
            self.assertEqual(manifest['sourceSha'], SHA)
            self.assertEqual({f['path'] for f in manifest['files']}, files.keys() - {MANIFEST})
            self.assertNotIn('sbuild-config.json', files)
            for row in manifest['files']:
                data = files[row['path']]
                self.assertEqual(row['sha256'], hashlib.sha256(data).hexdigest())
                self.assertEqual(row['bytes'], len(data))
            print('Clean package accepted.', result.stdout.strip())

            # Keep the path, byte count and manifest internally consistent.
            marker = b'SBUILD_FORBIDDEN_TEST_DATA'
            files['app.html'] = marker + files['app.html'][len(marker):]
            app = next(f for f in manifest['files'] if f['path'] == 'app.html')
            app['sha256'] = hashlib.sha256(files['app.html']).hexdigest()
            files[MANIFEST] = (json.dumps(manifest, indent=2) + '\n').encode()
            with zipfile.ZipFile(path, 'w') as z:
                for name, data in files.items():
                    z.writestr(zipfile.ZipInfo(name), data)
            result = command('verify')
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('Forbidden content', result.stderr)
            print('Rejected synthetic marker in app.html despite recalculated SHA-256.')


if __name__ == '__main__':
    unittest.main(verbosity=2)
