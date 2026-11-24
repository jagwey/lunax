"""Lunax Workspace - Claude Code CLI sağlayıcı adaptörü."""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any, Callable

from ..tool_approvals import (
    TOOL_KIND,
    claude_control_error,
    claude_permission_reply,
    describe_tool_call,
    parse_can_use_tool,
    tool_approval_metadata,
)
from ..turn_options import claude_turn_args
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


class ClaudeCodeAdapter(ProviderAdapter):
    provider_id = "claude-code"
    name = "Claude Code"
    supports_acp = False
    supports_resume = True
    supports_effort = True
    supports_images = True
    install_hint = "irm https://claude.ai/install.ps1 | iex (veya npm install -g @anthropic-ai/claude-code)"

    def find_binary(self) -> str | None:
        home = Path.home()
        candidates: list[str | Path | None] = [
            (os.environ.get("LUNAX_CLAUDE_BIN") or "").strip() or None,
            (os.environ.get("REI_CLAUDE_BIN") or "").strip() or None,
            shutil.which("claude"),
            home / ".local" / "bin" / "claude.exe",
            home / ".local" / "bin" / "claude",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "claude" / "claude.exe",
            Path(os.environ.get("APPDATA", "")) / "npm" / "claude.cmd",
            Path(os.environ.get("APPDATA", "")) / "npm" / "claude.ps1",
        ]
        return first_existing_path(candidates, allow_batch=False)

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
                "auth_detail": "Claude Code CLI bu bilgisayarda kurulu değil.",
                "models": [],
                "default_model": None,
                "supports_acp": self.supports_acp,
                "supports_resume": self.supports_resume,
                "install_hint": self.install_hint,
                "usage_info": {
                    "quota_note": "Anthropic abonelik kotası CLI (/usage) üzerinden yönetilir",
                },
                "note": "Kurulumdan sonra 'claude auth login' ile oturum açın.",
            }

        rc_ver, out_ver, err_ver = await run_probe_command(binary, ["--version"], timeout=8.0)
        version = (out_ver.strip() or err_ver.strip()).splitlines()[0].strip() if (out_ver.strip() or err_ver.strip()) else None
        if rc_ver != 0 and not version:
            version = None

        auth_status = "unknown"
        auth_detail = "Kimlik durumu doğrulanamadı."
        plan_tier: str | None = None
        auth_method: str | None = None

        rc_auth, out_auth, err_auth = await run_probe_command(binary, ["auth", "status"], timeout=10.0)
        raw_auth = out_auth.strip() or err_auth.strip()
        if raw_auth:
            try:
                parsed = json.loads(raw_auth)
                if isinstance(parsed, dict):
                    logged_in = bool(parsed.get("loggedIn"))
                    auth_method = parsed.get("authMethod") or parsed.get("apiProvider")
                    plan_tier = parsed.get("planTier") or parsed.get("subscriptionType")
                    if logged_in:
                        auth_status = "authenticated"
                        tier_txt = f" ({plan_tier})" if plan_tier else ""
                        auth_detail = f"{auth_method or 'claude.ai'}{tier_txt} ile giriş yapılmış"
                    elif os.environ.get("ANTHROPIC_API_KEY"):
                        auth_status = "api_key"
                        auth_detail = "ANTHROPIC_API_KEY ortam değişkeni ile yapılandırılmış"
                    else:
                        auth_status = "unauthenticated"
                        auth_detail = "Oturum açık değil ('claude auth login' çalıştırın)"
            except json.JSONDecodeError:
                lower = raw_auth.lower()
                if rc_auth == 0 and ("logged in" in lower or "authenticated" in lower):
                    auth_status = "authenticated"
                    auth_detail = raw_auth.splitlines()[0][:160]
                elif os.environ.get("ANTHROPIC_API_KEY"):
                    auth_status = "api_key"
                    auth_detail = "ANTHROPIC_API_KEY ortam değişkeni algılandı"
                else:
                    auth_status = "unauthenticated"
                    auth_detail = raw_auth.splitlines()[0][:160]
        elif os.environ.get("ANTHROPIC_API_KEY"):
            auth_status = "api_key"
            auth_detail = "ANTHROPIC_API_KEY ortam değişkeni algılandı"

        return {
            "id": self.provider_id,
            "name": self.name,
            "installed": True,
            "binary_path": binary,
            "version": version,
            "auth_status": auth_status,
            "auth_detail": auth_detail,
            "models": ["sonnet", "opus", "haiku"],
            "default_model": "sonnet",
            "supports_acp": self.supports_acp,
            "supports_resume": self.supports_resume,
            "install_hint": self.install_hint,
            "usage_info": {
                "quota_note": "Anthropic abonelik kotası CLI (/usage) üzerinden yönetilir",
                "auth_method": auth_method,
                "plan_tier": plan_tier,
                "metered_source": "stream_json_result",
            },
            "note": "Gerçek token ve maliyet metrikleri her turun stream-json result olayından okunur.",
        }

    @staticmethod
    def _map_permission_mode(permission_mode: str | None) -> str | None:
        mapping = {
            "accept_edits": "acceptEdits",
            "read_only": "plan",
            "autonomous": "bypassPermissions",
        }
        return mapping.get((permission_mode or "").strip().lower())

    @staticmethod
    def uses_permission_prompts(permission_mode: str | None, approval_callback: Any) -> bool:
        """Güvenli and accept-edits turns ask the owner; Tam erişim and plan mode never do."""
        mode = (permission_mode or "supervised").strip().lower()
        return approval_callback is not None and mode in ("supervised", "accept_edits")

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
            msg = f"Claude Code CLI kurulu değil. Kurulum: {self.install_hint}"
            await emit("error", msg, {"provider_id": self.provider_id})
            return TurnResult(error=msg, duration_ms=0)

        args = [
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
        ]
        model = (session.get("model") or "").strip()
        if model:
            args.extend(["--model", model])
        if resume_id:
            args.extend(["--resume", resume_id])
        interactive = self.uses_permission_prompts(session.get("permission_mode"), approval_callback)
        perm_flag = self._map_permission_mode(session.get("permission_mode"))
        if interactive and not perm_flag:
            perm_flag = "default"
        if perm_flag:
            args.extend(["--permission-mode", perm_flag])
        if interactive:
            # Each tool call that needs a person arrives as a control_request on stdout.
            args.extend(["--permission-prompt-tool", "stdio"])
        extra_args, prompt_input = await asyncio.to_thread(
            claude_turn_args, session, prompt, stream_input=interactive
        )
        args.extend(extra_args)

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

        stdin_lock = asyncio.Lock()
        control_tasks: dict[str, asyncio.Task[Any]] = {}

        def _close_stdin() -> None:
            if proc.stdin is None or proc.stdin.is_closing():
                return
            try:
                if proc.stdin.can_write_eof():
                    proc.stdin.write_eof()
                proc.stdin.close()
            except Exception:
                pass

        async def _send(obj: dict[str, Any]) -> None:
            if proc.stdin is None or proc.stdin.is_closing():
                return
            async with stdin_lock:
                try:
                    proc.stdin.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
                    await proc.stdin.drain()
                except Exception:
                    pass

        async def _answer(req: dict[str, Any]) -> None:
            rid = req["request_id"]
            try:
                try:
                    info = describe_tool_call(req["tool_name"], req["input"])
                    meta = tool_approval_metadata(req["tool_name"], req["input"], info)
                    meta.update({"provider_id": self.provider_id, "tool_use_id": req["tool_use_id"]})
                    summary = f"{req['tool_name']}: {info['target']}"[:300]
                    assert approval_callback is not None
                    allowed = bool(await approval_callback(TOOL_KIND, info["target"], summary, info["risk_level"], meta))
                except Exception:  # noqa: BLE001 - a broken approval path must deny, never allow
                    allowed = False
                await _send(claude_permission_reply(rid, allowed, req["input"]))
            finally:
                control_tasks.pop(rid, None)

        # Prompt'u stdin'e yaz. Onay akışı yoksa EOF gönder (Windows'ta stdin bekleme takılmasını önler);
        # onay akışında stdin açık kalır, izin cevapları aynı kanaldan gider.
        if proc.stdin is not None:
            try:
                proc.stdin.write(prompt_input)
                await proc.stdin.drain()
            except Exception:
                pass
            if not interactive:
                _close_stdin()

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
        delta_chunks: list[str] = []
        final_text = ""
        usage: dict[str, Any] = {}
        error_msg: str | None = None
        result_duration_ms: int | None = None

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

                ev_type = ev.get("type")
                if ev.get("session_id") and not provider_session_id:
                    provider_session_id = str(ev["session_id"])

                if ev_type == "control_request":
                    req = parse_can_use_tool(ev) if interactive else None
                    if req is not None:
                        rid = req["request_id"]
                        if rid not in control_tasks:
                            control_tasks[rid] = asyncio.create_task(_answer(req))
                    elif ev.get("request_id"):
                        await _send(claude_control_error(str(ev["request_id"]), "Unsupported control request."))
                    continue
                if ev_type == "control_cancel_request":
                    task = control_tasks.get(str(ev.get("request_id") or ""))
                    if task is not None:
                        task.cancel()
                    continue

                if ev_type == "system":
                    if ev.get("session_id"):
                        provider_session_id = str(ev["session_id"])
                    await emit(
                        "provider_init",
                        f"Claude Code oturumu başlatıldı ({ev.get('model') or model or 'varsayılan'})",
                        {
                            "provider_session_id": provider_session_id,
                            "model": ev.get("model"),
                            "subtype": ev.get("subtype"),
                        },
                    )
                elif ev_type == "stream_event":
                    inner = ev.get("event") or {}
                    inner_type = inner.get("type")
                    if inner_type == "content_block_delta":
                        delta = inner.get("delta") or {}
                        d_type = delta.get("type")
                        if d_type == "text_delta" and delta.get("text"):
                            chunk = str(delta["text"])
                            delta_chunks.append(chunk)
                            await emit("assistant_delta", chunk, None)
                        elif d_type == "thinking_delta" and delta.get("thinking"):
                            await emit("thinking_delta", str(delta["thinking"]), None)
                    elif inner_type == "content_block_start":
                        cb = inner.get("content_block") or {}
                        if cb.get("type") == "tool_use":
                            await emit(
                                "tool_start",
                                f"Araç çağrılıyor: {cb.get('name', 'tool')}",
                                {"tool_name": cb.get("name"), "tool_use_id": cb.get("id")},
                            )
                elif ev_type == "assistant":
                    msg = ev.get("message") or {}
                    content = msg.get("content") or []
                    if isinstance(content, list):
                        for block in content:
                            if not isinstance(block, dict):
                                continue
                            btype = block.get("type")
                            if btype == "tool_use":
                                await emit(
                                    "tool_use",
                                    f"Araç: {block.get('name', 'tool')}",
                                    {
                                        "tool_name": block.get("name"),
                                        "tool_use_id": block.get("id"),
                                        "input": block.get("input"),
                                    },
                                )
                            elif btype == "text" and block.get("text") and not delta_chunks:
                                txt = str(block["text"])
                                delta_chunks.append(txt)
                                await emit("assistant_delta", txt, None)
                elif ev_type == "user":
                    msg = ev.get("message") or {}
                    content = msg.get("content") or []
                    if isinstance(content, list):
                        for block in content:
                            if isinstance(block, dict) and block.get("type") == "tool_result":
                                raw_content = block.get("content")
                                preview = (
                                    raw_content
                                    if isinstance(raw_content, str)
                                    else json.dumps(raw_content, ensure_ascii=False)
                                )[:2000]
                                await emit(
                                    "tool_result",
                                    preview,
                                    {
                                        "tool_use_id": block.get("tool_use_id"),
                                        "is_error": bool(block.get("is_error")),
                                    },
                                )
                elif ev_type == "result":
                    _close_stdin()
                    if ev.get("session_id"):
                        provider_session_id = str(ev["session_id"])
                    if isinstance(ev.get("usage"), dict):
                        usage.update(ev["usage"])
                    if ev.get("total_cost_usd") is not None:
                        usage["total_cost_usd"] = ev["total_cost_usd"]
                    if ev.get("duration_ms") is not None:
                        result_duration_ms = int(ev["duration_ms"])
                    if ev.get("is_error"):
                        error_msg = str(ev.get("result") or "Claude Code turu hata ile sonuçlandı.")
                    elif ev.get("result"):
                        final_text = str(ev["result"])
                        if not delta_chunks:
                            await emit("assistant_delta", final_text, None)

            await proc.wait()
        finally:
            pending = tuple(control_tasks.values())
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)
            _close_stdin()
            cancel_task.cancel()
            try:
                await cancel_task
            except asyncio.CancelledError:
                pass
            try:
                await stderr_task
            except Exception:
                pass

        elapsed_ms = result_duration_ms if result_duration_ms is not None else int((time.monotonic() - started) * 1000)
        if cancel_event.is_set():
            return TurnResult(
                text="".join(delta_chunks) or final_text,
                provider_session_id=provider_session_id,
                usage=usage,
                duration_ms=elapsed_ms,
                cancelled=True,
            )

        assembled = final_text or "".join(delta_chunks)
        if proc.returncode != 0 and not error_msg:
            stderr_tail = "\n".join(stderr_lines[-8:]).strip()
            error_msg = stderr_tail or f"Claude Code çıkış kodu {proc.returncode} ile sonlandı."

        return TurnResult(
            text=assembled,
            provider_session_id=provider_session_id,
            usage=usage,
            duration_ms=elapsed_ms,
            error=error_msg,
            cancelled=False,
        )
