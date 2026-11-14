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
if __name__=='__main__':unittest.main()
