"""Lunax Workspace - OpenAI Codex CLI sağlayıcı adaptörü."""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import time
from pathlib import Path
from typing import Any, Callable

from ..turn_options import codex_turn_args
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


class CodexAdapter(ProviderAdapter):
    provider_id = "codex"
    name = "Codex CLI"
    supports_acp = False
    supports_resume = True
    supports_effort = True
    supports_images = True
    install_hint = "npm install -g @openai/codex"

    def find_binary(self) -> str | None:
        appdata = os.environ.get("APPDATA", "")
        localappdata = os.environ.get("LOCALAPPDATA", "")
        home = Path.home()
        which_hit = shutil.which("codex")
        candidates: list[str | Path | None] = [
            (os.environ.get("LUNAX_CODEX_BIN") or "").strip() or None,
            (os.environ.get("REI_CODEX_BIN") or "").strip() or None,
            Path(appdata) / "npm" / "codex.ps1" if appdata else None,
            Path(appdata) / "npm" / "codex.cmd" if appdata else None,
            which_hit,
            Path(localappdata) / "Programs" / "codex" / "codex.exe" if localappdata else None,
            home / ".npm-global" / "bin" / "codex",
        ]
        # Eğer shutil.which doğrudan .exe bulduysa en başa koy
        if which_hit and which_hit.lower().endswith(".exe"):
            candidates.insert(2, which_hit)
        return first_existing_path(candidates, allow_batch=False)

    @staticmethod
    def _read_configured_model() -> str | None:
        codex_home = Path(os.environ.get("CODEX_HOME") or (Path.home() / ".codex"))
        cfg = codex_home / "config.toml"
        if not cfg.is_file():
            return None
        try:
            text = cfg.read_text(encoding="utf-8", errors="replace")
            m = re.search(r'^\s*model\s*=\s*"([^"]+)"', text, re.MULTILINE)
            if m:
                return m.group(1).strip()
        except Exception:
            pass
        return None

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
                "auth_detail": "Codex CLI bu bilgisayarda kurulu değil.",
                "models": [],
                "default_model": None,
                "supports_acp": self.supports_acp,
                "supports_resume": self.supports_resume,
                "install_hint": self.install_hint,
                "usage_info": {
                    "quota_note": "ChatGPT / OpenAI abonelik kotası Codex CLI üzerinden yönetilir",
                },
                "note": "Kurulumdan sonra 'codex login' ile giriş yapın.",
            }

        rc_ver, out_ver, err_ver = await run_probe_command(binary, ["--version"], timeout=10.0)
        ver_raw = out_ver.strip() or err_ver.strip()
        version = ver_raw.splitlines()[0].strip() if ver_raw else None
        if rc_ver != 0 and not version:
            version = None

        rc_login, out_login, err_login = await run_probe_command(binary, ["login", "status"], timeout=10.0)
        login_text = (out_login.strip() or err_login.strip()).splitlines()[0].strip() if (out_login.strip() or err_login.strip()) else ""
        lower = login_text.lower()

        if rc_login == 0 and ("logged in" in lower or "chatgpt" in lower or "api key" in lower):
            auth_status = "authenticated"
            auth_detail = login_text
        elif os.environ.get("OPENAI_API_KEY"):
            auth_status = "api_key"
            auth_detail = "OPENAI_API_KEY ortam değişkeni algılandı"
        else:
            auth_status = "unauthenticated"
            auth_detail = login_text or "Oturum açık değil ('codex login' çalıştırın)"

        cfg_model = self._read_configured_model()
        models = ["gpt-5.4", "gpt-5.3-codex", "o3"]
        if cfg_model and cfg_model not in models:
            models.insert(0, cfg_model)

        return {
            "id": self.provider_id,
            "name": self.name,
            "installed": True,
            "binary_path": binary,
            "version": version,
            "auth_status": auth_status,
            "auth_detail": auth_detail,
            "models": models,
            "default_model": cfg_model or models[0],
            "supports_acp": self.supports_acp,
            "supports_resume": self.supports_resume,
            "install_hint": self.install_hint,
            "usage_info": {
                "quota_note": "ChatGPT / OpenAI abonelik kotası Codex CLI üzerinden yönetilir",
                "metered_source": "turn.completed",
            },
            "note": "Gerçek token metrikleri her turun turn.completed olayından okunur.",
        }

    @staticmethod
    def _map_sandbox(permission_mode: str | None) -> str:
        # `codex exec` has no host approval channel (only the experimental app-server does), so
        # Güvenli cannot ask per tool call. It runs read-only instead of writing unasked.
        mode = (permission_mode or "supervised").strip().lower()
        if mode in ("read_only", "supervised"):
            return "read-only"
        if mode == "autonomous":
            return "danger-full-access"
        return "workspace-write"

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
            msg = f"Codex CLI kurulu değil. Kurulum: {self.install_hint}"
            await emit("error", msg, {"provider_id": self.provider_id})
            return TurnResult(error=msg, duration_ms=0)

        model = (session.get("model") or "").strip()
        if resume_id:
            # `exec resume` has no --sandbox flag; the config override carries the same level.
            sandbox = self._map_sandbox(session.get("permission_mode"))
            args = ["exec", "resume", "--json", "-c", f"sandbox_mode={sandbox}"]
            if model:
                args.extend(["--model", model])
            args.extend(codex_turn_args(session, cwd))
            args.extend(["--", resume_id])
        else:
            sandbox = self._map_sandbox(session.get("permission_mode"))
            args = [
                "exec",
                "--json",
                "--cd",
                cwd,
                "--sandbox",
                sandbox,
                "--skip-git-repo-check",
            ]
            if model:
                args.extend(["--model", model])
            args.extend(codex_turn_args(session, cwd))

        # Codex reads stdin when PROMPT is omitted. PowerShell -File rejects a bare "-".
        argv = build_command_argv(binary, args)
        proc = await asyncio.create_subprocess_exec(
            *argv,
            cwd=cwd,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=clean_subprocess_env(),
            limit=_SUBPROCESS_STREAM_LIMIT,
            **subprocess_kwargs(new_group=True),
        )
        handle = TurnHandle(proc=proc, pid=proc.pid, meta={"provider_id": self.provider_id})
        if on_handle:
            on_handle(handle)

        # Prompt'u stdin'e yaz ve hemen EOF ile kapat (Windows takılmasını önler)
        if proc.stdin is not None:
            try:
                proc.stdin.write(prompt.encode("utf-8"))
                await proc.stdin.drain()
                if proc.stdin.can_write_eof():
                    proc.stdin.write_eof()
                proc.stdin.close()
            except Exception:
                pass

        stderr_lines: list[str] = []

        async def _drain_stderr() -> None:
            assert proc.stderr is not None
            while True:
                raw = await proc.stderr.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").rstrip()
                if line:
                    stderr_lines.append(line)

        async def _watch_cancel() -> None:
            await cancel_event.wait()
            if proc.returncode is None:
                await kill_process_tree(proc.pid)

        stderr_task = asyncio.create_task(_drain_stderr())
        cancel_task = asyncio.create_task(_watch_cancel())

        provider_session_id = resume_id
        messages: list[str] = []
        usage: dict[str, Any] = {}
        error_msg: str | None = None

        try:
            assert proc.stdout is not None
            while True:
                raw_line = await proc.stdout.readline()
                if not raw_line:
                    break
                if cancel_event.is_set():
                    break
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    ev = json.loads(line)
                except json.JSONDecodeError:
                    await emit("log", line, {"stream": "stdout"})
                    continue
                if not isinstance(ev, dict):
                    continue

                ev_type = str(ev.get("type") or "")
                if ev_type == "thread.started":
                    tid = ev.get("thread_id")
                    if tid:
                        provider_session_id = str(tid)
                    await emit(
                        "provider_init",
                        "Codex iş parçacığı başlatıldı",
                        {"provider_session_id": provider_session_id},
                    )
                elif ev_type == "turn.started":
                    await emit("turn_started", "Codex yanıt üretiyor...", None)
                elif ev_type in ("item.started", "item.updated", "item.completed"):
                    item = ev.get("item") or {}
                    item_type = str(item.get("type") or "")
                    if item_type == "agent_message":
                        txt = str(item.get("text") or "")
                        if txt and ev_type == "item.completed":
                            messages.append(txt)
                            await emit("assistant_delta", txt, {"item_id": item.get("id")})
                        elif txt and ev_type == "item.updated":
                            await emit("assistant_progress", txt, {"item_id": item.get("id")})
                    elif item_type == "reasoning":
                        txt = str(item.get("text") or "")
                        if txt:
                            await emit("thinking_delta", txt, {"item_id": item.get("id")})
                    elif item_type == "command_execution":
                        cmd = item.get("command") or ""
                        if ev_type == "item.started":
                            await emit("tool_use", f"Komut: {cmd}", {"command": cmd, "status": item.get("status")})
                        elif ev_type == "item.completed":
                            out_txt = str(item.get("aggregated_output") or "")[:2000]
                            await emit(
                                "tool_result",
                                out_txt,
                                {
                                    "command": cmd,
                                    "exit_code": item.get("exit_code"),
                                    "status": item.get("status"),
                                },
                            )
                    elif item_type == "file_change":
                        await emit(
                            "tool_result",
                            "Dosya değişikliği uygulandı",
                            {"changes": item.get("changes") or [], "status": item.get("status")},
                        )
                    elif item_type == "mcp_tool_call":
                        await emit(
                            "tool_use",
                            f"MCP araç: {item.get('tool') or item.get('server') or 'mcp'}",
                            {"item": item},
                        )
                elif ev_type == "turn.completed":
                    raw_usage = ev.get("usage")
                    if isinstance(raw_usage, dict):
                        usage.update(raw_usage)
                elif ev_type in ("turn.failed", "error"):
                    err_obj = ev.get("error")
                    if isinstance(err_obj, dict):
                        error_msg = str(err_obj.get("message") or json.dumps(err_obj, ensure_ascii=False))
                    else:
                        error_msg = str(ev.get("message") or err_obj or "Codex turu başarısız oldu.")
                    await emit("error", error_msg, None)

            await proc.wait()
        finally:
            cancel_task.cancel()
            try:
                await cancel_task
            except asyncio.CancelledError:
                pass
            try:
                await stderr_task
            except Exception:
                pass

        elapsed_ms = int((time.monotonic() - started) * 1000)
        if cancel_event.is_set():
            return TurnResult(
                text="\n".join(messages),
                provider_session_id=provider_session_id,
                usage=usage,
                duration_ms=elapsed_ms,
                cancelled=True,
            )

        if proc.returncode != 0 and not error_msg:
            stderr_tail = "\n".join(stderr_lines[-8:]).strip()
            error_msg = stderr_tail or f"Codex CLI çıkış kodu {proc.returncode} ile sonlandı."

        return TurnResult(
            text="\n".join(messages),
            provider_session_id=provider_session_id,
            usage=usage,
            duration_ms=elapsed_ms,
            error=error_msg,
            cancelled=False,
        )
