import tempfile
from pathlib import Path
import unittest
from rei.transcripts import TranscriptStore
from rei.agent_jobs import redact


class TranscriptTests(unittest.TestCase):
    def test_opt_in_ciphertext_and_order_and_delete(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "messages.sqlite"
            store = TranscriptStore(path, lambda b: b[::-1]+b"\x00", lambda b: b[:-1][::-1], redact)
            self.assertFalse(store.append("id", "user", "private"))
            self.assertFalse(path.exists())
            store.append("id", "assistant", "answer", enabled=True, created=2)
            store.append("id", "user", 'token="super-secret-value"', enabled=True, created=1)
            rows = store.read("id")
            self.assertEqual([row["role"] for row in rows], ["user", "assistant"])
            self.assertNotIn("super-secret-value", rows[0]["text"])
            self.assertNotIn(b"super-secret-value", path.read_bytes())
            self.assertNotIn(b"answer", path.read_bytes())
            store.delete("id")
            self.assertEqual(store.read("id"), [])

    def test_failed_encryption_has_no_plaintext_fallback(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "messages.sqlite"
            def fail(_data):
                raise RuntimeError("cipher unavailable")
            store = TranscriptStore(path, fail, fail, redact)
            with self.assertRaises(RuntimeError):
                store.append("id", "user", "private", enabled=True)
            self.assertFalse(path.exists())
