import types
import unittest
from unittest.mock import patch
import rei.elevation as elevation


class ShellCall:
    def __init__(self, result):
        self.result = result
        self.calls = []
    def __call__(self, *args):
        self.calls.append(args)
        return self.result


class ElevationTests(unittest.TestCase):
    def test_requests_standard_uac_and_handles_decline(self):
        call = ShellCall(5)
        api = types.SimpleNamespace(shell32=types.SimpleNamespace(ShellExecuteW=call))
        with patch.object(elevation.sys, 'platform', 'win32'), \
             patch.object(elevation.sys, 'frozen', True, create=True), \
             patch.object(elevation, 'is_admin', return_value=False), \
             patch.object(elevation.ctypes, 'windll', api, create=True):
            self.assertFalse(elevation.request_elevated_restart(['REI.exe']))
            self.assertEqual(call.calls[0][1], 'runas')
            call.result = 42
            self.assertTrue(elevation.request_elevated_restart(['REI.exe']))

    def test_does_not_repeat_prompt_when_already_administrator(self):
        with patch.object(elevation.sys, 'platform', 'win32'), \
             patch.object(elevation.sys, 'frozen', True, create=True), \
             patch.object(elevation, 'is_admin', return_value=True):
            self.assertFalse(elevation.request_elevated_restart(['REI.exe']))
