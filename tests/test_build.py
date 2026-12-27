import unittest

from scripts.build import ROOT, app_version


class BuildTests(unittest.TestCase):
    def test_development_and_release_versions(self):
        self.assertEqual(app_version(None), '0.0.0-dev')
        self.assertEqual(app_version(''), '0.0.0-dev')
        for version in ('0.1.2', '0.2.0', '1.0.0', '65535.65535.65535'):
            self.assertEqual(app_version('v' + version), version)

    def test_invalid_tags(self):
        for tag in ('1.2.3', 'V1.2.3', 'v1.2', 'v1.2.3.4', 'v01.2.3', 'v1.2.3-rc1',
                    'v1.2.3+build', 'v1.2.3\n', 'v1.２.3', 'v1.2.65536'):
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                app_version(tag)

    def test_upgrade_identity(self):
        setup = (ROOT / 'scripts/setup.iss').read_text(encoding='utf8').splitlines()
        self.assertIn('AppId=NcmPixelBarLyrics', setup)
        self.assertIn('AppVersion={#Version}', setup)
        self.assertIn('OutputBaseFilename=ncm-pixelbar-lyrics-v{#Version}-x64', setup)
        self.assertIn('PrivilegesRequired=lowest', setup)
        self.assertIn(r'DefaultDirName={localappdata}\Programs\{#Name}', setup)
