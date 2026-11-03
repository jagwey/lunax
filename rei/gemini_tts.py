"""Google Gemini TTS request and bounded PCM decoding; no audio or keys on disk."""
import base64
import binascii
import json
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

MODEL = 'gemini-3.1-flash-tts-preview'
ENDPOINT = f'https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent'
MAX_RESPONSE = 20 * 1024 * 1024
VOICES = ('Kore', 'Puck', 'Charon', 'Aoede', 'Fenrir', 'Leda', 'Orus', 'Zephyr')


class GeminiTTSError(RuntimeError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def synthesize(text, api_key, voice='Kore', *, opener=None):
    if not isinstance(api_key, str) or not api_key.strip():
        raise GeminiTTSError('Google ses API anahtarı eksik.')
    if not isinstance(text, str) or not text.strip() or len(text) > 4000:
        raise GeminiTTSError('Ses metni boş veya çok uzun.')
    if voice not in VOICES:
        raise GeminiTTSError('Geçersiz Gemini ses seçimi.')
    body = {'contents': [{'parts': [{'text': text}]}],
            'generationConfig': {'responseModalities': ['AUDIO'],
                'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': voice}}}}}
    request = Request(ENDPOINT, data=json.dumps(body, ensure_ascii=False).encode('utf-8'),
                      headers={'x-goog-api-key': api_key.strip(), 'Content-Type': 'application/json'}, method='POST')
    try:
        with (opener or build_opener(NoRedirect()).open)(request, timeout=45) as response:
            raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise GeminiTTSError('Google ses yanıtı çok büyük.')
        data = json.loads(raw)
        parts = data['candidates'][0]['content']['parts']
        item = next(part['inlineData'] for part in parts if 'inlineData' in part)
        mime = str(item.get('mimeType', '')).lower()
        if not mime.startswith('audio/l16') or ('rate=' in mime and 'rate=24000' not in mime):
            raise GeminiTTSError('Google beklenmeyen bir ses biçimi döndürdü.')
        pcm = base64.b64decode(item['data'], validate=True)
        if not pcm or len(pcm) % 2:
            raise GeminiTTSError('Google ses verisi eksik.')
        return pcm
    except HTTPError as error:
        message = ('Google API anahtarı veya erişim izni geçersiz.' if error.code in (401, 403)
                   else 'Google ses kotası doldu; daha sonra tekrar dene.' if error.code == 429
                   else f'Google ses servisi yanıt vermedi (HTTP {error.code}).')
        raise GeminiTTSError(message) from None
    except (URLError, TimeoutError, OSError):
        raise GeminiTTSError('Google ses servisine bağlanılamadı. İnternet bağlantısını kontrol et.') from None
    except (ValueError, KeyError, IndexError, TypeError, StopIteration, binascii.Error):
        raise GeminiTTSError('Google geçerli bir ses yanıtı döndürmedi.') from None
