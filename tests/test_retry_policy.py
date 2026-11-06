import unittest
from types import SimpleNamespace
from rei.retry_policy import retry_safe_step

class RetryPolicyTests(unittest.TestCase):
    def test_only_explicit_read_only_operations_allow_replay(self):
        for content in ("print(get_browser_state())", "print(len([1,2]))", "print(step_outputs['x'])"):
            self.assertTrue(retry_safe_step(SimpleNamespace(step_type='python',content=content)),content)
        for content in ("send_message('hi')", "requests.post('url')", "open('x','a').write('x')", "obj.append(1)", "import os; os.system('echo hi')", "print = send_message; print('hi')", "unknown()", "x = 1"):
            self.assertFalse(retry_safe_step(SimpleNamespace(step_type='python',content=content)),content)
        self.assertFalse(retry_safe_step(SimpleNamespace(step_type='shell',content='echo hi')))
        self.assertFalse(retry_safe_step(SimpleNamespace(step_type='python',content='print(1)',writes=['x'])))

if __name__=='__main__':unittest.main()
