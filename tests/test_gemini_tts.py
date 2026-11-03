import base64
import io
import json
import unittest
from urllib.error import HTTPError
from rei.gemini_tts import synthesize, GeminiTTSError, ENDPOINT, MAX_RESPONSE


class GeminiTTSTests(unittest.TestCase):
    def test_request_uses_header_and_decodes_24khz_pcm(self):
        pcm = b'\x00\x01\x02\x03'
        payload = {'candidates': [{'content': {'parts': [{'inlineData': {
            'mimeType': 'audio/L16;rate=24000', 'data': base64.b64encode(pcm).decode()}}]}}]}
        def opener(request, timeout):
            self.assertEqual(request.full_url, ENDPOINT)
            self.assertNotIn('fake-key', request.full_url)
            self.assertEqual(request.get_header('X-goog-api-key'), 'fake-key')
            body = json.loads(request.data)
            self.assertEqual(body['generationConfig']['speechConfig']['voiceConfig']['prebuiltVoiceConfig']['voiceName'], 'Kore')
            self.assertEqual(body['contents'][0]['parts'][0]['text'], 'Merhaba')
            return io.BytesIO(json.dumps(payload).encode())
        self.assertEqual(synthesize('Merhaba', 'fake-key', opener=opener), pcm)

    def test_errors_do_not_expose_api_key_or_response_body(self):
        def denied(request, timeout):
            raise HTTPError(request.full_url, 403, 'fake-key in response', {}, None)
        with self.assertRaises(GeminiTTSError) as error:
            synthesize('Merhaba', 'fake-key', opener=denied)
        self.assertNotIn('fake-key', str(error.exception))
        self.assertIn('anahtarı', str(error.exception))

    def test_rejects_invalid_audio_and_unbounded_response(self):
        malformed = {'candidates': [{'content': {'parts': [{'inlineData': {
            'mimeType': 'audio/L16;rate=24000', 'data': base64.b64encode(b'x').decode()}}]}}]}
        with self.assertRaises(GeminiTTSError):
            synthesize('Merhaba', 'key', opener=lambda *a, **k: io.BytesIO(json.dumps(malformed).encode()))
        with self.assertRaises(GeminiTTSError):
            synthesize('Merhaba', 'key', opener=lambda *a, **k: io.BytesIO(b'x' * (MAX_RESPONSE+1)))
