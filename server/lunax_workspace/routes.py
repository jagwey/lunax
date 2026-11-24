"""Lunax Workspace FastAPI yönlendiricisi (/api/lunax/workspace/*)."""
from __future__ import annotations

import asyncio
import json
from typing import Any, AsyncIterator

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from .models import (
    ApprovalDecideRequest,
    CoordinatorExecuteRequest,
    CoordinatorPlanRequest,
    MergeRequestPayload,
    ProjectCreateRequest,
    ProjectUpdateRequest,
    SessionCreateRequest,
    SessionMessageRequest,
    TerminalRunRequest,
    WorktreeCleanupRequest,
)
from .routes_extras import register_extra_routes
from .routes_terminal import default_owner_check, register_terminal_routes
from .tool_approvals import INTERACTIVE_KINDS
from .orchestrator import (
    ConflictError,
    NotFoundError,
    ValidationError,
    WorkspaceError,
    WorkspaceOrchestrator,
    get_orchestrator,
)


def _approval_owner_check(request: Request) -> bool:
    """Owner session or loopback (like the terminal), or the master token in a header.

    The master token is the owner's credential: only a device the owner paired holds it, so the
    phone app can answer a tool approval. Query-string tokens and other device tokens are refused.
    """
    if default_owner_check(request):
        return True
    try:
        from rei import guard as rei_guard

        return bool(rei_guard.token_ok(request.headers, ""))
    except Exception:
        return False


def _raise_http(exc: WorkspaceError) -> None:
    if isinstance(exc, NotFoundError):
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if isinstance(exc, ConflictError):
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if isinstance(exc, ValidationError):
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    raise HTTPException(status_code=500, detail=str(exc)) from exc


def create_router(
    orchestrator: WorkspaceOrchestrator | None = None,
    prefix: str = "/api/lunax/workspace",
) -> APIRouter:
    """Lunax Workspace API uç noktalarını taşıyan APIRouter üretir."""
    api = APIRouter(prefix=prefix, tags=["lunax-workspace"])

    def _orch() -> WorkspaceOrchestrator:
        return orchestrator if orchestrator is not None else get_orchestrator()

    @api.get("/health")
    async def workspace_health() -> dict[str, Any]:
        return _orch().health()

    # ------------------------------------------------------------------
    # Projeler
    # ------------------------------------------------------------------

    @api.get("/projects")
    async def list_projects() -> dict[str, Any]:
        return {"projects": await _orch().list_projects()}

    @api.post("/projects")
    async def create_project(body: ProjectCreateRequest) -> dict[str, Any]:
        try:
            proj = await _orch().add_project(
                path=body.path,
                name=body.name,
                default_provider=body.default_provider,
                default_model=body.default_model,
                settings=body.settings,
            )
            return {"project": proj}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.patch("/projects/{project_id}")
    async def update_project(project_id: str, body: ProjectUpdateRequest) -> dict[str, Any]:
        try:
            proj = await _orch().update_project(
                project_id,
                name=body.name,
                default_provider=body.default_provider,
                default_model=body.default_model,
                settings=body.settings,
            )
            return {"project": proj}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.delete("/projects/{project_id}")
    async def delete_project(project_id: str) -> dict[str, Any]:
        try:
            _orch().delete_project(project_id)
            return {"ok": True}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/projects/{project_id}/tree")
    async def project_tree(
        project_id: str,
        subpath: str = Query(default=""),
        depth: int = Query(default=2, ge=1, le=6),
    ) -> dict[str, Any]:
        try:
            return _orch().get_project_tree(project_id, subpath=subpath, depth=depth)
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/projects/{project_id}/file")
    async def project_file(
        project_id: str,
        path: str = Query(..., min_length=1),
    ) -> dict[str, Any]:
        try:
            return _orch().read_project_file(project_id, path)
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/projects/{project_id}/git")
    async def project_git(project_id: str) -> dict[str, Any]:
        try:
            return await _orch().get_project_git(project_id)
        except WorkspaceError as exc:
            _raise_http(exc)

    # ------------------------------------------------------------------
    # Sağlayıcılar
    # ------------------------------------------------------------------

    @api.get("/providers")
    async def list_providers(refresh: bool = Query(default=False)) -> dict[str, Any]:
        return {"providers": await _orch().discover_providers(refresh=refresh)}

    # ------------------------------------------------------------------
    # Oturumlar, Olaylar, SSE Akışı, Diff ve Worktree
    # ------------------------------------------------------------------

    @api.get("/sessions")
    async def list_sessions(project_id: str | None = Query(default=None)) -> dict[str, Any]:
        pid = project_id.strip() if project_id else None
        return {"sessions": _orch().list_sessions(project_id=pid)}

    @api.post("/sessions")
    async def create_session(body: SessionCreateRequest) -> dict[str, Any]:
        try:
            sess = await _orch().create_session(
                project_id=body.project_id,
                provider_id=body.provider_id,
                model=body.model,
                title=body.title,
                prompt=body.prompt,
                use_worktree=body.use_worktree,
                permission_mode=body.permission_mode,
                effort=body.effort,
                attachments=body.attachments,
            )
            return {"session": sess}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/sessions/{session_id}")
    async def get_session(session_id: str) -> dict[str, Any]:
        try:
            return _orch().get_session_detail(session_id)
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.post("/sessions/{session_id}/message")
    async def send_session_message(session_id: str, body: SessionMessageRequest) -> dict[str, Any]:
        try:
            sess = await _orch().send_message(
                session_id,
                prompt=body.prompt,
                model=body.model,
                permission_mode=body.permission_mode,
                effort=body.effort,
                attachments=body.attachments,
            )
            return {"ok": True, "session": sess}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.post("/sessions/{session_id}/cancel")
    async def cancel_session(session_id: str) -> dict[str, Any]:
        try:
            sess = await _orch().cancel_session(session_id)
            return {"ok": True, "session": sess}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/sessions/{session_id}/events")
    async def session_events(
        session_id: str,
        since: int = Query(default=0, ge=0),
    ) -> dict[str, Any]:
        try:
            return _orch().get_events(session_id, since=since)
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/sessions/{session_id}/stream")
    async def stream_session_events(
        session_id: str,
        request: Request,
        since: int = Query(default=0, ge=0),
        once: bool = Query(default=False),
    ) -> StreamingResponse:
        orch = _orch()
        try:
            orch.get_session_detail(session_id)
        except WorkspaceError as exc:
            _raise_http(exc)

        async def _sse_gen() -> AsyncIterator[str]:
            aiter = orch.stream_events(session_id, since=since).__aiter__()
            pending_next: asyncio.Task[Any] | None = None
            idle_seconds = 0.0
            try:
                while True:
                    if await request.is_disconnected():
                        break
                    if pending_next is None:
                        pending_next = asyncio.create_task(aiter.__anext__())
                    done, _ = await asyncio.wait({pending_next}, timeout=0.5)
                    if not done:
                        idle_seconds += 0.5
                        if idle_seconds >= 15.0:
                            idle_seconds = 0.0
                            yield ": keepalive\n\n"
                        continue
                    try:
                        event = pending_next.result()
                    except StopAsyncIteration:
                        pending_next = None
                        break
                    finally:
                        pending_next = None
                    idle_seconds = 0.0
                    payload = json.dumps(event, ensure_ascii=False, separators=(",", ":"))
                    yield f"id: {event['seq']}\nevent: session_event\ndata: {payload}\n\n"
                    if once and event.get("kind") in ("turn_completed", "session_error", "session_cancelled"):
                        break
            finally:
                if pending_next is not None and not pending_next.done():
                    pending_next.cancel()
                    try:
                        await pending_next
                    except (asyncio.CancelledError, StopAsyncIteration):
                        pass
                aclose = getattr(aiter, "aclose", None)
                if aclose is not None:
                    await aclose()

        return StreamingResponse(
            _sse_gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @api.get("/sessions/{session_id}/diff")
    async def session_diff(session_id: str, target_branch: str | None = None) -> dict[str, Any]:
        try:
            return await _orch().get_session_diff(session_id, target_branch=target_branch)
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.post("/sessions/{session_id}/merge-request")
    async def session_merge_request(
        session_id: str,
        body: MergeRequestPayload | None = None,
    ) -> dict[str, Any]:
        try:
            return await _orch().create_merge_request(
                session_id,
                target_branch=body.target_branch if body else None,
            )
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.post("/sessions/{session_id}/worktree/cleanup")
    async def session_worktree_cleanup(
        session_id: str,
        body: WorktreeCleanupRequest | None = None,
    ) -> dict[str, Any]:
        try:
            workspace = _orch()
            with workspace.session_operation(session_id):
                return await workspace.cleanup_worktree(session_id, force=bool(body.force) if body else False)
        except WorkspaceError as exc:
            _raise_http(exc)

    # ------------------------------------------------------------------
    # Onay Aracısı
    # ------------------------------------------------------------------

    @api.get("/approvals")
    async def list_approvals(
        status: str = Query(default="pending"),
        session_id: str | None = Query(default=None),
    ) -> dict[str, Any]:
        return {"approvals": _orch().list_approvals(status=status, session_id=session_id)}

    @api.post("/approvals/{approval_id}/decide")
    async def decide_approval(approval_id: str, body: ApprovalDecideRequest, request: Request) -> dict[str, Any]:
        try:
            workspace = _orch()
            apr = workspace.store.get_approval(approval_id)
            if apr and apr.get("kind") in INTERACTIVE_KINDS:
                check = getattr(api, "lunax_owner_check", None) or _approval_owner_check
                if not check(request):
                    raise HTTPException(status_code=403, detail={
                        "code": "approval_owner_only",
                        "message": "Only the owner can decide a tool approval.",
                    })
            return await workspace.decide_approval(
                approval_id,
                decision=body.decision,
                note=body.note,
                decided_by=body.decided_by,
                remember=bool(body.remember),
            )
        except WorkspaceError as exc:
            _raise_http(exc)

    # ------------------------------------------------------------------
    # Çoklu Ajan Koordinatörü
    # ------------------------------------------------------------------

    @api.post("/coordinator/plan")
    async def create_coordinator_plan(body: CoordinatorPlanRequest) -> dict[str, Any]:
        try:
            plan = await _orch().create_coordinator_plan(
                project_id=body.project_id,
                instruction=body.instruction,
                preferred_providers=body.preferred_providers,
            )
            return {"plan": plan}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.post("/coordinator/execute")
    async def execute_coordinator_plan(body: CoordinatorExecuteRequest) -> dict[str, Any]:
        try:
            plan = await _orch().execute_coordinator_plan(body.plan_id, wait=body.wait)
            return {"plan": plan}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/coordinator/plans")
    async def list_coordinator_plans(project_id: str | None = Query(default=None)) -> dict[str, Any]:
        pid = project_id.strip() if project_id else None
        return {"plans": _orch().list_coordinator_plans(project_id=pid)}

    # ------------------------------------------------------------------
    # Proje Terminali & Test Çalıştırıcısı
    # ------------------------------------------------------------------

    @api.post("/terminal/run")
    async def run_terminal(body: TerminalRunRequest) -> dict[str, Any]:
        if body.command is None and body.script_name is None:
            raise HTTPException(status_code=422, detail="Provide a command or project script.")
        try:
            run = await _orch().run_terminal_command(
                project_id=body.project_id,
                command=body.command,
                script_name=body.script_name,
                cwd=body.cwd,
                session_id=body.session_id,
                is_test=body.is_test,
            )
            return {"run": run}
        except WorkspaceError as exc:
            _raise_http(exc)

    @api.get("/terminal/runs")
    async def list_terminal_runs(project_id: str | None = Query(default=None)) -> dict[str, Any]:
        pid = project_id.strip() if project_id else None
        return {"runs": _orch().list_terminal_runs(project_id=pid)}

    @api.post("/terminal/runs/{run_id}/cancel")
    async def cancel_terminal_run(run_id: str) -> dict[str, Any]:
        try:
            run = await _orch().cancel_terminal_run(run_id)
            return {"ok": True, "run": run}
        except WorkspaceError as exc:
            _raise_http(exc)

    # ------------------------------------------------------------------
    # Sistem Telemetrisi ve Acil Durdurma
    # ------------------------------------------------------------------

    @api.get("/system")
    async def system_metrics() -> dict[str, Any]:
        return await _orch().get_system_metrics()

    @api.get("/mind-graph")
    async def mind_graph(project_id: str | None = Query(default=None)) -> dict[str, Any]:
        pid = project_id.strip() if project_id else None
        return await _orch().get_mind_graph(project_id=pid)

    @api.get("/mind-stream")
    async def mind_stream(
        request: Request,
        project_id: str | None = Query(default=None),
        once: bool = Query(default=False),
    ) -> StreamingResponse:
        pid = project_id.strip() if project_id else None
        orch = _orch()

        async def _sse_gen() -> AsyncIterator[str]:
            aiter = orch.stream_mind_graph(project_id=pid, once=once).__aiter__()
            pending_next: asyncio.Task[Any] | None = None
            idle_seconds = 0.0
            try:
                while True:
                    if await request.is_disconnected():
                        break
                    if pending_next is None:
                        pending_next = asyncio.create_task(aiter.__anext__())
                    done, _ = await asyncio.wait({pending_next}, timeout=0.6)
                    if not done:
                        idle_seconds += 0.6
                        if idle_seconds >= 15.0:
                            idle_seconds = 0.0
                            yield ": keepalive\n\n"
                        continue
                    try:
                        snap = pending_next.result()
                    except StopAsyncIteration:
                        pending_next = None
                        break
                    finally:
                        pending_next = None
                    idle_seconds = 0.0
                    payload = json.dumps(snap, ensure_ascii=False, separators=(",", ":"))
                    yield f"event: mind_snapshot\ndata: {payload}\n\n"
                    if once:
                        break
            finally:
                if pending_next is not None and not pending_next.done():
                    pending_next.cancel()
                    try:
                        await pending_next
                    except (asyncio.CancelledError, StopAsyncIteration):
                        pass
                aclose = getattr(aiter, "aclose", None)
                if aclose is not None:
                    await aclose()

        return StreamingResponse(
            _sse_gen(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    register_extra_routes(api, _orch, _raise_http)
    register_terminal_routes(api, _orch)

    @api.post("/estop")
    async def emergency_stop() -> dict[str, Any]:
        return await _orch().emergency_stop()

    return api


router = create_router()
