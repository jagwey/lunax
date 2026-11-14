import unittest
from unittest.mock import patch
from rei.guard import companion_request_allowed
class CompanionAuth(unittest.TestCase):
    @patch('rei.guard.token', return_value='test-secret')
    def test_scope(self, _):
        h={'authorization':'Bearer test-secret'}
        self.assertTrue(companion_request_allowed('/rei/state',h,'192.168.0.2'))
        for p in ['/rei/token','/rei/pair','/rei/index','/files','/rei/face/reset']:
            self.assertFalse(companion_request_allowed(p,h,'192.168.0.2'))
        self.assertFalse(companion_request_allowed('/rei/state',{},'192.168.0.2'))
        self.assertFalse(companion_request_allowed('/rei/state',h,'8.8.8.8'))
if __name__=='__main__':unittest.main()
