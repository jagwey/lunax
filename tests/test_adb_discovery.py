import unittest, tempfile, os
from pathlib import Path
from unittest.mock import patch
from rei import android
class AdbDiscovery(unittest.TestCase):
    def test_sdk_fallback(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'platform-tools'/('adb.exe' if os.name=='nt' else 'adb');p.parent.mkdir();p.touch()
            with patch('shutil.which',return_value=None),patch.dict(os.environ,{'ANDROID_SDK_ROOT':d}):
                self.assertEqual(android.which_adb(),str(p))
    def test_missing_adb_is_readable(self):
        with patch.object(android,'which_adb',return_value=''):
            result=android.dispatch({'op':'devices'})
            self.assertFalse(result['ok']);self.assertIn('ADB',result['stderr'])
    def test_timeout_is_readable(self):
        with patch.object(android,'which_adb',return_value='adb'),patch('subprocess.run',side_effect=android.subprocess.TimeoutExpired('adb',1)):
            self.assertEqual(android.dispatch({'op':'devices'})['code'],124)
    def test_reverse_port_uses_adb_reverse(self):
        self.assertEqual(android.reverse_argv('ABC123', 7777), ['adb', '-s', 'ABC123', 'reverse', 'tcp:7777', 'tcp:7777'])
        with patch.object(android, 'which_adb', return_value='adb'), patch('subprocess.run') as mock_run:
            mock_run.return_value = android.subprocess.CompletedProcess(['adb'], 0, '7777\n', '')
            out = android.dispatch({'op': 'reverse', 'port': 7777})
            self.assertTrue(out['ok'])
            self.assertEqual(mock_run.call_args.args[0], ['adb', 'reverse', 'tcp:7777', 'tcp:7777'])
if __name__=='__main__':unittest.main()
