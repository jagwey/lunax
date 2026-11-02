"""Explicit routing. A failed local request never silently uploads to a cloud."""
from dataclasses import dataclass
import json
import os
from urllib.parse import urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PermissionError("Yönlendirme kapalı")


@dataclass(frozen=True)
class ModelRequest:
    text: str
    private: bool = True
    vision: bool = False
    cloud_consent: bool = False


class Router:
    def choose(self, request: ModelRequest, *, gaming=False, local_available=True) -> str:
        # Qwen3-14B is text-only. Screens require a separate VLM provider.
        if not gaming and local_available and not request.vision:
            return "local"
        if request.private or not request.cloud_consent:
            raise PermissionError("Bulut aktarım izni yok; görev ertelendi")
        return "cloud_vision" if request.vision else "cloud"


class ChatEndpoint:
    """Text-only chat-completions transport; output is untrusted text, never code."""
    def __init__(self, url: str, model: str, *, cloud=False, key_env="REI_API_KEY"):
        parsed = urlparse(url)
        if parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError("Geçersiz uç nokta")
        if cloud:
            if parsed.scheme != "https":
                raise ValueError("Bulut uç noktası HTTPS olmalı")
        elif parsed.hostname not in {"127.0.0.1", "localhost", "::1"} or parsed.scheme != "http":
            raise ValueError("Yerel model yalnızca loopback HTTP kullanır")
        self.url, self.model, self.cloud, self.key_env = url, model, cloud, key_env

    def complete(self, request: ModelRequest) -> str:
        if request.vision:
            raise NotImplementedError("VLM adaptörü henüz bağlı değil")
        if self.cloud and (request.private or not request.cloud_consent):
            raise PermissionError("Özel veri buluta gönderilemez")
        if len(request.text) > 16000:
            raise ValueError("İstek çok uzun")
        headers = {"Content-Type": "application/json"}
        if self.cloud:
            headers["Authorization"] = "Bearer " + os.environ[self.key_env]
        body = json.dumps({"model": self.model, "messages": [
            {"role": "user", "content": request.text}], "max_tokens": 512}).encode()
        # Ignore ambient proxies for loopback and never follow credential-bearing redirects.
        opener = build_opener(NoRedirect(), *([] if self.cloud else [ProxyHandler({})]))
        with opener.open(Request(self.url, data=body, headers=headers), timeout=30) as response:
            raw = response.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError("Yanıt sınırı aşıldı")
        return json.loads(raw)["choices"][0]["message"]["content"]
