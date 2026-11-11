import json
import unittest

from rei import openjarvis
from rei.cowork import CoworkAgent


class FakeResp:
    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return json.dumps(self.payload).encode()


class OpenJarvisTests(unittest.TestCase):
    def test_messages_conversion(self):
        contents = [{"role": "user", "parts": [{"text": "a"}]}, {"role": "model", "parts": [{"text": "b"}]}]
        self.assertEqual(openjarvis.to_messages("sys", contents), [
            {"role": "system", "content": "sys"},
            {"role": "user", "content": "a"},
            {"role": "assistant", "content": "b"}])

    def test_call_posts_and_parses(self):
        seen = {}

        def fake(req, timeout):
            seen["url"], seen["body"] = req.full_url, json.loads(req.data)
            return FakeResp({"choices": [{"message": {"content": "merhaba"}}]})
        llm = openjarvis.openjarvis_llm(urlopen=fake)
        self.assertEqual(llm("s", [{"role": "user", "parts": [{"text": "x"}]}]), "merhaba")
        self.assertTrue(seen["url"].endswith("/v1/chat/completions"))
        self.assertEqual(seen["body"]["messages"][0]["role"], "system")

    def test_empty_reply_raises(self):
        llm = openjarvis.openjarvis_llm(urlopen=lambda req, timeout: FakeResp({"choices": []}))
        with self.assertRaises(RuntimeError):
            llm("s", [])

    def test_refuses_remote_host(self):
        with self.assertRaises(ValueError):
            openjarvis.openjarvis_llm("http://example.com:8000")
        with self.assertRaises(ValueError):
            openjarvis.is_up("http://10.0.0.5:8000")

    def test_is_up(self):
        self.assertTrue(openjarvis.is_up(urlopen=lambda url, timeout: FakeResp({"status": "ok"})))

        def boom(url, timeout):
            raise OSError("down")
        self.assertFalse(openjarvis.is_up(urlopen=boom))

    def test_drives_cowork_agent(self):
        reply = json.dumps({"thought": "t", "tool": None, "args": {}, "final": "bitti"})
        llm = openjarvis.openjarvis_llm(
            urlopen=lambda req, timeout: FakeResp({"choices": [{"message": {"content": reply}}]}))
        agent = CoworkAgent(llm=llm, tools=[], access_enabled=lambda: True)
        self.assertEqual(agent.run("test"), "bitti")


if __name__ == "__main__":
    unittest.main()
