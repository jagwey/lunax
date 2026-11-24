"""Lunax Workspace — Yerel Ollama HTTP API adaptörü (gerçek VRAM & tok/s metrikleri)."""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import time
from pathlib import Path
from typing import Any, Callable

import httpx

from .base import (
    ApprovalCallback,
    EmitFn,
    ProviderAdapter,
    TurnHandle,
    TurnResult,
    first_existing_path,
    run_probe_command,
)


def resolve_ollama_endpoint(raw: str | None = None) -> str:
    host = (raw or os.environ.get("OLLAMA_HOST") or "http://127.0.0.1:11434").strip().rstrip("/")
    if not host:
        return "http://127.0.0.1:11434"
    if "://" not in host:
        host = f"http://{host}"
    if host.count(":") == 1 and host.startswith("http://"):
        host = f"{host}:11434"
    return host


class OllamaAdapter(ProviderAdapter):
    provider_id = "ollama"
    name = "Ollama (Yerel)"
    supports_acp = False
    supports_resume = True
    install_hint = "winget install Ollama.Ollama (veya https://ollama.com/download)"

    def __init__(self, endpoint: str | None = None) -> None:
        self._explicit_endpoint = endpoint
        self._histories: dict[str, list[dict[str, str]]] = {}

    @property
    def endpoint(self) -> str:
        return resolve_ollama_endpoint(self._explicit_endpoint)

    def find_binary(self) -> str | None:
        localappdata = os.environ.get("LOCALAPPDATA", "")
        candidates: list[str | Path | None] = [
            (os.environ.get("LUNAX_OLLAMA_BIN") or "").strip() or None,
            shutil.which("ollama"),
            Path(localappdata) / "Programs" / "Ollama" / "ollama.exe" if localappdata else None,
            Path("/usr/local/bin/ollama"),
            Path("/usr/bin/ollama"),
        ]
        return first_existing_path(candidates)

    async def discover(self) -> dict[str, Any]:
        binary = self.find_binary()
        endpoint = self.endpoint
        version: str | None = None
        models: list[str] = []
        ps_models: list[dict[str, Any]] = []
        total_vram = 0
        online = False

        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(2.5, connect=1.5)) as client:
                ver_resp = await client.get(f"{endpoint}/api/version")
                if ver_resp.status_code == 200:
                    online = True
                    vdata = ver_resp.json()
                    version = str(vdata.get("version") or "").strip() or None

                tags_resp = await client.get(f"{endpoint}/api/tags")
                if tags_resp.status_code == 200:
                    online = True
                    tdata = tags_resp.json()
                    for item in tdata.get("models") or []:
                        if isinstance(item, dict) and item.get("name"):
                            models.append(str(item["name"]))

                ps_resp = await client.get(f"{endpoint}/api/ps")
                if ps_resp.status_code == 200:
                    pdata = ps_resp.json()
                    for item in pdata.get("models") or []:
                        if isinstance(item, dict):
                            vram = int(item.get("size_vram") or 0)
                            total_vram += vram
                            ps_models.append(
                                {
                                    "name": item.get("name"),
                                    "size": int(item.get("size") or 0),
                                    "size_vram": vram,
                                }
                            )
        except Exception:
            online = False

        if not online and binary:
            _, out_ver, err_ver = await run_probe_command(binary, ["--version"], timeout=5.0)
            combined = f"{out_ver}\n{err_ver}"
            m = re.search(r"(\d+\.\d+\.\d+)", combined)
            if m:
                version = m.group(1)

        if online:
            return {
                "id": self.provider_id,
                "name": self.name,
                "installed": True,
                "binary_path": binary,
                "version": version,
                "auth_status": "ready",
                "auth_detail": f"Yerel Ollama servisi aktif ({endpoint})",
                "models": models,
                "default_model": models[0] if models else None,
                "supports_acp": False,
                "supports_resume": True,
                "install_hint": self.install_hint,
                "usage_info": {
                    "endpoint": endpoint,
                    "loaded_models": ps_models,
                    "total_vram_bytes": total_vram,
                    "metered_source": "ollama_api_chat",
                },
                "note": (
                    f"{len(models)} yerel model hazır."
                    if models
                    else "Ollama servisi çalışıyor ancak henüz indirilmiş model yok ('ollama pull qwen2.5-coder')."
                ),
            }

        return {
            "id": self.provider_id,
            "name": self.name,
            "installed": bool(binary),
            "binary_path": binary,
            "version": version,
            "auth_status": "offline" if binary else "not_installed",
            "auth_detail": (
                f"Ollama servisi çevrimdışı ({endpoint})"
                if binary
                else "Ollama bu bilgisayarda kurulu değil."
            ),
            "models": [],
            "default_model": None,
            "supports_acp": False,
            "supports_resume": True,
            "install_hint": self.install_hint,
            "usage_info": {"endpoint": endpoint, "loaded_models": [], "total_vram_bytes": 0},
            "note": (
                "Ollama servisi çalışmıyor (ollama serve)"
                if binary
                else f"Ollama kurulu değil. Kurulum: {self.install_hint}"
            ),
        }

    async def run_turn(
        self,
        session: dict[str, Any],
        prompt: str,
        cwd: str,
        emit: EmitFn,
        cancel_event: asyncio.Event,
        resume_id: str | None = None,
        on_handle: Callable[[TurnHandle], None] | None = None,
        approval_callback: ApprovalCallback | None = None,
    ) -> TurnResult:
        started = time.monotonic()
        endpoint = self.endpoint
        session_key = resume_id or str(session.get("id") or "ollama")
        model = (session.get("model") or "").strip()

        if not model:
            info = await self.discover()
            avail = info.get("models") or []
            if not avail:
                msg = (
                    "Ollama servisi çalışmıyor (ollama serve)"
                    if info.get("auth_status") == "offline"
                    else "Ollama'da seçili veya yüklü bir model bulunamadı."
                )
                await emit("error", msg, {"endpoint": endpoint})
                return TurnResult(error=msg, duration_ms=int((time.monotonic() - started) * 1000))
            model = str(avail[0])

        history = list(self._histories.get(session_key, []))
        history.append({"role": "user", "content": prompt})

        payload = {
            "model": model,
            "messages": history,
            "stream": True,
        }

        chunks: list[str] = []
        usage: dict[str, Any] = {}
        active_client: httpx.AsyncClient | None = None

        async def _cancel_http() -> None:
            if active_client is not None:
                try:
                    await active_client.aclose()
                except Exception:
                    pass

        handle = TurnHandle(cancel_fn=_cancel_http, meta={"provider_id": self.provider_id, "endpoint": endpoint})
        if on_handle:
            on_handle(handle)

        await emit("provider_init", f"Ollama ({model}) ile akış başlatıldı", {"model": model, "endpoint": endpoint})

        try:
            active_client = httpx.AsyncClient(timeout=httpx.Timeout(None, connect=5.0))
            async with active_client.stream("POST", f"{endpoint}/api/chat", json=payload) as resp:
                if resp.status_code >= 400:
                    body = (await resp.aread()).decode("utf-8", errors="replace")[:500]
                    err = f"Ollama API hatası (HTTP {resp.status_code}): {body}"
                    await emit("error", err, None)
                    return TurnResult(error=err, duration_ms=int((time.monotonic() - started) * 1000))

                async for line in resp.aiter_lines():
                    if cancel_event.is_set():
                        return TurnResult(
                            text="".join(chunks),
                            provider_session_id=session_key,
                            usage=usage,
                            duration_ms=int((time.monotonic() - started) * 1000),
                            cancelled=True,
                        )
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        data = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if data.get("error"):
                        err = f"Ollama hatası: {data['error']}"
                        await emit("error", err, None)
                        return TurnResult(error=err, duration_ms=int((time.monotonic() - started) * 1000))
                    msg = data.get("message") or {}
                    content = msg.get("content") or ""
                    if content:
                        chunks.append(content)
                        await emit("assistant_delta", content, None)
                    if data.get("done"):
                        prompt_tokens = int(data.get("prompt_eval_count") or 0)
                        output_tokens = int(data.get("eval_count") or 0)
                        eval_ns = int(data.get("eval_duration") or 0)
                        usage = {
                            "input_tokens": prompt_tokens,
                            "output_tokens": output_tokens,
                            "prompt_eval_count": prompt_tokens,
                            "eval_count": output_tokens,
                            "eval_duration_ns": eval_ns,
                            "total_duration_ns": int(data.get("total_duration") or 0),
                        }
                        if eval_ns > 0 and output_tokens > 0:
                            usage["tokens_per_second"] = round(output_tokens / (eval_ns / 1_000_000_000), 2)
        except httpx.ConnectError:
            err = "Ollama servisi çalışmıyor (ollama serve)"
            await emit("error", err, {"endpoint": endpoint})
            return TurnResult(error=err, duration_ms=int((time.monotonic() - started) * 1000))
        except Exception as exc:
            if cancel_event.is_set():
                return TurnResult(
                    text="".join(chunks),
                    provider_session_id=session_key,
                    usage=usage,
                    duration_ms=int((time.monotonic() - started) * 1000),
                    cancelled=True,
                )
            err = f"Ollama isteği başarısız oldu: {exc}"
            await emit("error", err, None)
            return TurnResult(error=err, duration_ms=int((time.monotonic() - started) * 1000))
        finally:
            if active_client is not None:
                try:
                    await active_client.aclose()
                except Exception:
                    pass

        full_text = "".join(chunks)
        history.append({"role": "assistant", "content": full_text})
        self._histories[session_key] = history[-40:]

        return TurnResult(
            text=full_text,
            provider_session_id=session_key,
            usage=usage,
            duration_ms=int((time.monotonic() - started) * 1000),
            cancelled=False,
        )
