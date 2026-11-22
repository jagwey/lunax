"""Lunax Workspace — JSON-RPC 2.0 ACP (Agent Client Protocol) stdio istemcisi ve adaptörleri.

Desteklenen yerleşik ACP sağlayıcıları:
- gemini-cli (`gemini --acp`)
- opencode (`opencode acp`)
- antigravity-acp (`antigravity-acp` veya resmi `agy acp` çalışma zamanı; IDE otomasyonu DEĞİLDİR)
Ayrıca `register_custom_acp_provider(...)` ile yeni ACP ajanları (örn. Cursor/özel ACP) eklenebilir.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any, Callable

from ..models import get_app_version
from .base import (
    ApprovalCallback,
    EmitFn,
    ProviderAdapter,
    TurnHandle,
    TurnResult,
    build_command_argv,
    clean_subprocess_env,
    first_existing_path,
    kill_process_tree,
    run_probe_command,
    subprocess_kwargs,
)

_SUBPROCESS_STREAM_LIMIT = 4 * 1024 * 1024


class AcpRpcError(RuntimeError):
    """ACP JSON-RPC 2.0 protokol hatası."""


class AcpStdioClient:
    """Satır sonlu JSON-RPC 2.0 stdio üzerinden ACP konuşan gerçek istemci."""

    def __init__(
        self,
        argv: list[str],
        cwd: str,
        emit: EmitFn,
        *,
        permission_mode: str = "supervised",
        approval_callback: ApprovalCallback | None = None,
    ) -> None:
        self.argv = argv
        self.cwd = cwd
        self.emit = emit
        self.permission_mode = permission_mode
        self.approval_callback = approval_callback
        self.proc: asyncio.subprocess.Process | None = None
        self._next_id = 1
        self._pending: dict[int, asyncio.Future[Any]] = {}
        self._reader_task: asyncio.Task[None] | None = None
        self._stderr_task: asyncio.Task[None] | None = None
        self._write_lock = asyncio.Lock()
        self.stderr_lines: list[str] = []
        self.collected_text: list[str] = []
        self.usage: dict[str, Any] = {}

    async def start(self) -> None:
        self.proc = await asyncio.create_subprocess_exec(
            *self.argv,
            cwd=self.cwd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=clean_subprocess_env(),
            limit=_SUBPROCESS_STREAM_LIMIT,
            **subprocess_kwargs(new_group=True),
        )
        self._reader_task = asyncio.create_task(self._read_stdout())
        self._stderr_task = asyncio.create_task(self._read_stderr())

    async def _send_json(self, payload: dict[str, Any]) -> None:
        if self.proc is None or self.proc.stdin is None:
            raise AcpRpcError("ACP alt süreci başlatılmadı.")
        raw = (json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        async with self._write_lock:
            self.proc.stdin.write(raw)
            await self.proc.stdin.drain()

    async def request(self, method: str, params: dict[str, Any], *, timeout: float = 300.0) -> Any:
        req_id = self._next_id
        self._next_id += 1
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[Any] = loop.create_future()
        self._pending[req_id] = fut
        await self._send_json({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params})
        try:
            return await asyncio.wait_for(fut, timeout=timeout)
        finally:
            self._pending.pop(req_id, None)

    async def notify(self, method: str, params: dict[str, Any]) -> None:
        await self._send_json({"jsonrpc": "2.0", "method": method, "params": params})

    async def initialize(self) -> dict[str, Any]:
        result = await self.request(
            "initialize",
            {
                "protocolVersion": 1,
                "clientCapabilities": {
                    "fs": {"readTextFile": False, "writeTextFile": False},
                    "terminal": False,
                },
                "clientInfo": {"name": "Lunax", "version": get_app_version()},
            },
            timeout=30.0,
        )
        return result if isinstance(result, dict) else {}

    async def session_new(self, cwd: str, mcp_servers: list[dict[str, Any]] | None = None) -> str:
        res = await self.request(
            "session/new",
            {"cwd": cwd, "mcpServers": mcp_servers or []},
            timeout=30.0,
        )
        if not isinstance(res, dict) or not res.get("sessionId"):
            raise AcpRpcError("ACP sunucusu geçerli bir sessionId döndürmedi.")
        return str(res["sessionId"])

    async def session_load(self, session_id: str, cwd: str) -> dict[str, Any]:
        res = await self.request(
            "session/load",
            {"sessionId": session_id, "cwd": cwd, "mcpServers": []},
            timeout=30.0,
        )
        return res if isinstance(res, dict) else {}

    async def session_prompt(self, session_id: str, prompt: str) -> dict[str, Any]:
        res = await self.request(
            "session/prompt",
            {"sessionId": session_id, "prompt": [{"type": "text", "text": prompt}]},
            timeout=1800.0,
        )
        return res if isinstance(res, dict) else {}

    async def session_cancel(self, session_id: str) -> None:
        try:
            await self.notify("session/cancel", {"sessionId": session_id})
        except Exception:
            pass

    async def _read_stderr(self) -> None:
        assert self.proc is not None and self.proc.stderr is not None
        while True:
            raw = await self.proc.stderr.readline()
            if not raw:
                break
            line = raw.decode("utf-8", errors="replace").rstrip()
            if line:
                self.stderr_lines.append(line)

    async def _read_stdout(self) -> None:
        assert self.proc is not None and self.proc.stdout is not None
        try:
            while True:
                raw = await self.proc.stdout.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except json.JSONDecodeError:
                    await self.emit("log", line, {"protocol": "acp"})
                    continue
                if not isinstance(msg, dict):
                    continue

                if "id" in msg and "method" not in msg:
                    req_id = msg["id"]
                    fut = self._pending.get(req_id)
                    if fut and not fut.done():
                        if "error" in msg and msg["error"] is not None:
                            err = msg["error"]
                            err_txt = err.get("message") if isinstance(err, dict) else str(err)
                            fut.set_exception(AcpRpcError(err_txt or "ACP hatası"))
                        else:
                            fut.set_result(msg.get("result"))
                elif "method" in msg and "id" in msg:
                    asyncio.create_task(self._handle_server_request(msg))
                elif "method" in msg:
                    await self._handle_notification(msg)
        finally:
            for fut in list(self._pending.values()):
                if not fut.done():
                    tail = "\n".join(self.stderr_lines[-5:]).strip()
                    fut.set_exception(AcpRpcError(tail or "ACP bağlantısı beklenmedik biçimde kapandı."))

    async def _handle_notification(self, msg: dict[str, Any]) -> None:
        method = str(msg.get("method") or "")
        params = msg.get("params") or {}
        if method != "session/update" or not isinstance(params, dict):
            await self.emit("log", method, {"params": params})
            return

        update = params.get("update") if isinstance(params.get("update"), dict) else params
        kind = str(update.get("sessionUpdate") or update.get("type") or "")

        if kind in ("agent_message_chunk", "message_chunk"):
            content = update.get("content")
            txt = ""
            if isinstance(content, dict):
                txt = str(content.get("text") or "")
            elif isinstance(content, str):
                txt = content
            elif update.get("text"):
                txt = str(update["text"])
            if txt:
                self.collected_text.append(txt)
                await self.emit("assistant_delta", txt, {"protocol": "acp"})
        elif kind in ("agent_thought_chunk", "thought_chunk"):
            content = update.get("content")
            txt = str(content.get("text") if isinstance(content, dict) else (content or ""))
            if txt:
                await self.emit("thinking_delta", txt, {"protocol": "acp"})
        elif kind in ("tool_call", "tool_call_update"):
            title = str(update.get("title") or update.get("toolName") or "ACP Araç")
            status = str(update.get("status") or "")
            ev_kind = "tool_result" if status in ("completed", "failed") else "tool_use"
            await self.emit(ev_kind, f"{title} ({status})" if status else title, {"update": update})
        elif kind == "plan":
            await self.emit("plan_update", "ACP planı güncellendi", {"entries": update.get("entries") or []})
        elif kind == "usage_update" or isinstance(update.get("usage"), dict):
            u = update.get("usage") if isinstance(update.get("usage"), dict) else update
            for k in ("input_tokens", "output_tokens", "inputTokens", "outputTokens", "total_cost_usd"):
                if k in u:
                    self.usage[k] = u[k]
        else:
            await self.emit("acp_update", kind or "update", {"update": update})

    async def _handle_server_request(self, msg: dict[str, Any]) -> None:
        req_id = msg["id"]
        method = str(msg.get("method") or "")
        params = msg.get("params") or {}

        if method == "session/request_permission":
            options = params.get("options") if isinstance(params.get("options"), list) else []
            tool_call = params.get("toolCall") if isinstance(params.get("toolCall"), dict) else {}
            title = str(tool_call.get("title") or "ACP izin isteği")
            allow_opt = next(
                (o for o in options if isinstance(o, dict) and str(o.get("kind", "")).startswith("allow")),
                options[0] if options else None,
            )
            deny_opt = next(
                (o for o in options if isinstance(o, dict) and str(o.get("kind", "")).startswith("reject")),
                None,
            )

            approved = False
            if self.permission_mode == "autonomous":
                approved = True
            elif self.permission_mode == "read_only":
                approved = False
            elif self.approval_callback is not None:
                approved = await self.approval_callback(
                    "acp_permission",
                    title,
                    f"ACP ajanı izin istiyor: {title}",
                    "medium",
                    {"tool_call": tool_call, "options": options},
                )
            else:
                approved = False

            if approved and isinstance(allow_opt, dict) and allow_opt.get("optionId"):
                outcome = {"outcome": "selected", "optionId": allow_opt["optionId"]}
            elif not approved and isinstance(deny_opt, dict) and deny_opt.get("optionId"):
                outcome = {"outcome": "selected", "optionId": deny_opt["optionId"]}
            else:
                outcome = {"outcome": "cancelled"}

            await self._send_json({"jsonrpc": "2.0", "id": req_id, "result": {"outcome": outcome}})
            return

        await self._send_json(
            {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Desteklenmeyen istemci yöntemi: {method}"},
            }
        )

    async def close(self) -> None:
        if self.proc is not None:
            if self.proc.stdin is not None:
                try:
                    self.proc.stdin.close()
                except Exception:
                    pass
            if self.proc.returncode is None:
                await kill_process_tree(self.proc.pid)
        for t in (self._reader_task, self._stderr_task):
            if t is not None and not t.done():
                t.cancel()
                try:
                    await t
                except asyncio.CancelledError:
                    pass


class AcpProviderAdapter(ProviderAdapter):
    """Herhangi bir ACP stdio CLI ajanını Lunax Workspace'e bağlayan genel adaptör."""

    supports_acp = True
    supports_resume = True

    def __init__(
        self,
        *,
        provider_id: str,
        name: str,
        binary_names: list[str],
        acp_args: list[str],
        env_var: str = "",
        extra_paths: list[Path] | None = None,
        install_hint: str = "",
        note: str = "",
        acp_probe_args: list[str] | None = None,
        default_models: list[str] | None = None,
    ) -> None:
        self.provider_id = provider_id
        self.name = name
        self.binary_names = list(binary_names)
        self.acp_args = list(acp_args)
        self.env_var = env_var
        self.extra_paths = list(extra_paths or [])
        self.install_hint = install_hint
        self.note = note
        self.acp_probe_args = list(acp_probe_args) if acp_probe_args else None
        self.default_models = list(default_models or [])

    def find_binary(self) -> str | None:
        candidates: list[str | Path | None] = []
        if self.env_var:
            env_val = (os.environ.get(self.env_var) or "").strip()
            if env_val:
                candidates.append(env_val)
        for bname in self.binary_names:
            hit = shutil.which(bname)
            if hit:
                candidates.append(hit)
        candidates.extend(self.extra_paths)
        return first_existing_path(candidates)

    def _effective_acp_args(self, binary_path: str) -> list[str]:
        return list(self.acp_args)

    async def discover(self) -> dict[str, Any]:
        binary = self.find_binary()
        if not binary:
            return {
                "id": self.provider_id,
                "name": self.name,
                "installed": False,
                "binary_path": None,
                "version": None,
                "auth_status": "not_installed",
                "auth_detail": f"{self.name} bu bilgisayarda kurulu değil.",
                "models": [],
                "default_model": None,
                "supports_acp": True,
                "supports_resume": self.supports_resume,
                "install_hint": self.install_hint,
                "usage_info": {"protocol": "acp-jsonrpc-stdio"},
                "note": f"{self.name} kurulu değil. Kurulum: {self.install_hint}",
            }

        rc_ver, out_ver, err_ver = await run_probe_command(binary, ["--version"], timeout=8.0)
        ver_raw = out_ver.strip() or err_ver.strip()
        version = ver_raw.splitlines()[0].strip() if ver_raw else None
        if rc_ver != 0 and not version:
            version = None

        acp_supported = True
        auth_status = "installed"
        auth_detail = f"{self.name} ACP ikilisi algılandı."
        note = self.note

        if self.acp_probe_args is not None:
            rc_p, out_p, err_p = await run_probe_command(binary, self.acp_probe_args, timeout=8.0)
            combined_p = f"{out_p}\n{err_p}".lower()
            if "acp" in combined_p or "agent client protocol" in combined_p:
                acp_supported = True
                auth_status = "ready"
                label = self.name if "acp" in self.name.lower() else f"{self.name} ACP"
                auth_detail = f"{label} stdio sunucusu hazır."
            else:
                acp_supported = False
                auth_status = "unsupported"
                auth_detail = f"Bu {self.name} ikilisi ACP alt komutunu raporlamadı (çıkış={rc_p})."

        return {
            "id": self.provider_id,
            "name": self.name,
            "installed": True,
            "binary_path": binary,
            "version": version,
            "auth_status": auth_status,
            "auth_detail": auth_detail,
            "models": list(self.default_models),
            "default_model": self.default_models[0] if self.default_models else None,
            "supports_acp": acp_supported,
            "supports_resume": self.supports_resume,
            "install_hint": self.install_hint,
            "usage_info": {"protocol": "acp-jsonrpc-stdio"},
            "note": note,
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
        binary = self.find_binary()
        if not binary:
            msg = f"{self.name} kurulu değil. Kurulum: {self.install_hint}"
            await emit("error", msg, {"provider_id": self.provider_id})
            return TurnResult(error=msg, duration_ms=0)

        argv = build_command_argv(binary, self._effective_acp_args(binary))
        client = AcpStdioClient(
            argv,
            cwd,
            emit,
            permission_mode=str(session.get("permission_mode") or "supervised"),
            approval_callback=approval_callback,
        )
        acp_session_id = resume_id

        async def _cancel_acp() -> None:
            if acp_session_id:
                await client.session_cancel(acp_session_id)
            await client.close()

        try:
            await client.start()
            handle = TurnHandle(
                proc=client.proc,
                pid=client.proc.pid if client.proc else None,
                cancel_fn=_cancel_acp,
                meta={"provider_id": self.provider_id, "protocol": "acp"},
            )
            if on_handle:
                on_handle(handle)

            async def _watch_cancel() -> None:
                await cancel_event.wait()
                await _cancel_acp()

            cancel_task = asyncio.create_task(_watch_cancel())
            try:
                init_res = await client.initialize()
                await emit(
                    "provider_init",
                    f"{self.name} ACP bağlantısı kuruldu",
                    {"protocol_version": init_res.get("protocolVersion"), "agent_info": init_res.get("agentInfo")},
                )
                if resume_id:
                    try:
                        await client.session_load(resume_id, cwd)
                        acp_session_id = resume_id
                    except Exception:
                        acp_session_id = await client.session_new(cwd)
                else:
                    acp_session_id = await client.session_new(cwd)

                prompt_res = await client.session_prompt(acp_session_id, prompt)
                if isinstance(prompt_res.get("usage"), dict):
                    client.usage.update(prompt_res["usage"])
            finally:
                cancel_task.cancel()
                try:
                    await cancel_task
                except asyncio.CancelledError:
                    pass
        except Exception as exc:
            elapsed_ms = int((time.monotonic() - started) * 1000)
            if cancel_event.is_set():
                return TurnResult(
                    text="".join(client.collected_text),
                    provider_session_id=acp_session_id,
                    usage=client.usage,
                    duration_ms=elapsed_ms,
                    cancelled=True,
                )
            err = f"{self.name} ACP turu başarısız: {exc}"
            await emit("error", err, None)
            return TurnResult(
                text="".join(client.collected_text),
                provider_session_id=acp_session_id,
                usage=client.usage,
                duration_ms=elapsed_ms,
                error=err,
            )
        finally:
            await client.close()

        return TurnResult(
            text="".join(client.collected_text),
            provider_session_id=acp_session_id,
            usage=client.usage,
            duration_ms=int((time.monotonic() - started) * 1000),
            cancelled=cancel_event.is_set(),
        )


class GeminiCliAdapter(AcpProviderAdapter):
    def __init__(self) -> None:
        appdata = os.environ.get("APPDATA", "")
        extra = [Path(appdata) / "npm" / "gemini.cmd", Path(appdata) / "npm" / "gemini.ps1"] if appdata else []
        super().__init__(
            provider_id="gemini-cli",
            name="Gemini CLI",
            binary_names=["gemini"],
            acp_args=["--acp"],
            env_var="LUNAX_GEMINI_BIN",
            extra_paths=extra,
            install_hint="npm install -g @google/gemini-cli",
            note="Google Gemini CLI (ACP modu). Kurulum sonrası 'gemini' komutuyla kimlik doğrulayın.",
            default_models=["gemini-2.5-pro", "gemini-2.5-flash"],
        )


class OpenCodeAdapter(AcpProviderAdapter):
    def __init__(self) -> None:
        appdata = os.environ.get("APPDATA", "")
        extra = [Path(appdata) / "npm" / "opencode.cmd", Path(appdata) / "npm" / "opencode.ps1"] if appdata else []
        super().__init__(
            provider_id="opencode",
            name="OpenCode",
            binary_names=["opencode"],
            acp_args=["acp"],
            env_var="LUNAX_OPENCODE_BIN",
            extra_paths=extra,
            install_hint="npm install -g opencode-ai",
            note="OpenCode CLI (ACP modu). Çoklu model destekli açık kaynak kodlama ajanı.",
            default_models=[],
        )


class AntigravityAcpAdapter(AcpProviderAdapter):
    def __init__(self) -> None:
        localappdata = os.environ.get("LOCALAPPDATA", "")
        home = Path.home()
        extra = [
            Path(localappdata) / "agy" / "bin" / "agy.EXE" if localappdata else home / ".local" / "bin" / "agy",
            Path(localappdata) / "Programs" / "antigravity" / "agy.exe" if localappdata else home / ".antigravity" / "bin" / "agy",
            home / ".local" / "bin" / "antigravity-acp",
            home / ".local" / "bin" / "agy",
        ]
        super().__init__(
            provider_id="antigravity-acp",
            name="Antigravity ACP",
            binary_names=["antigravity-acp", "agy"],
            acp_args=["acp"],
            env_var="LUNAX_ANTIGRAVITY_ACP_BIN",
            extra_paths=extra,
            install_hint="irm https://antigravity.google/cli/install.ps1 | iex",
            note=(
                "Resmi Antigravity ACP ajan çalışma zamanı (Antigravity IDE otomasyonu DEĞİLDİR). "
                "Standart JSON-RPC 2.0 ACP stdio protokolü ile iletişim kurar."
            ),
            acp_probe_args=["acp", "--help"],
            default_models=[],
        )

    def find_binary(self) -> str | None:
        rei_agy = (os.environ.get("REI_AGY_BIN") or "").strip()
        if rei_agy and Path(rei_agy).is_file():
            return rei_agy
        return super().find_binary()

    def _effective_acp_args(self, binary_path: str) -> list[str]:
        stem = Path(binary_path).stem.lower()
        if stem == "antigravity-acp":
            return []
        return ["acp"]

    async def discover(self) -> dict[str, Any]:
        binary = self.find_binary()
        if binary and Path(binary).stem.lower() == "antigravity-acp":
            orig_probe = self.acp_probe_args
            self.acp_probe_args = ["--help"]
            try:
                return await super().discover()
            finally:
                self.acp_probe_args = orig_probe
        return await super().discover()


def register_custom_acp_provider(
    *,
    provider_id: str,
    name: str,
    binary: str,
    acp_args: list[str] | None = None,
    install_hint: str = "",
    note: str = "",
    registry: dict[str, ProviderAdapter] | None = None,
) -> AcpProviderAdapter:
    """Gelecekteki ACP ajanları (örn. Cursor veya özel ACP sunucuları) için genişletilebilir kayıt yardımcısı."""
    adapter = AcpProviderAdapter(
        provider_id=provider_id,
        name=name,
        binary_names=[binary],
        acp_args=list(acp_args or ["acp"]),
        install_hint=install_hint or f"{name} ACP ikilisini PATH'e ekleyin.",
        note=note or f"{name} özel ACP sağlayıcısı.",
    )
    if registry is not None:
        registry[provider_id] = adapter
    return adapter
