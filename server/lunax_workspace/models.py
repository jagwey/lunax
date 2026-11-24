"""Lunax Workspace veri modelleri, sabitler ve gizli bilgi maskeleme yardımcıları."""
from __future__ import annotations

import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

APP_NAME = "Lunax"

SessionStatus = Literal[
    "waiting",
    "planning",
    "running",
    "awaiting_approval",
    "completed",
    "error",
    "cancelled",
]

ApprovalStatus = Literal["pending", "approved", "denied", "failed"]

PermissionMode = Literal["supervised", "accept_edits", "read_only", "autonomous"]

ReasoningEffort = Literal["low", "medium", "high", "max"]

DEFAULT_PROVIDER_IDS: tuple[str, ...] = (
    "claude-code",
    "codex",
    "gemini-cli",
    "opencode",
    "ollama",
    "antigravity-acp",
)


def utc_now_iso() -> str:
    """ISO-8601 UTC zaman damgası döndürür."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def new_id(prefix: str = "") -> str:
    """Kısa ve benzersiz kimlik üretir."""
    raw = uuid.uuid4().hex[:12]
    return f"{prefix}_{raw}" if prefix else raw


def get_app_version() -> str:
    """Repo kökündeki VERSION dosyasından uygulama sürümünü okur."""
    candidates = [
        Path(__file__).resolve().parents[2] / "VERSION",
        Path(__file__).resolve().parents[1] / "VERSION",
    ]
    for path in candidates:
        try:
            if path.is_file():
                ver = path.read_text(encoding="utf-8").strip()
                if ver:
                    return ver
        except Exception:
            continue
    return "3.2.1"


def resolve_state_dir(state_dir: str | Path | None = None) -> Path:
    """Lunax Workspace durum dizinini (DB ve worktree klasörü) çözümler."""
    if state_dir is not None:
        p = Path(state_dir)
    else:
        env_dir = (os.environ.get("LUNAX_STATE_DIR") or os.environ.get("REI_STATE_DIR") or "").strip()
        if env_dir:
            p = Path(env_dir)
        else:
            p = Path(__file__).resolve().parent.parent
    p.mkdir(parents=True, exist_ok=True)
    return p


# ---------------------------------------------------------------------------
# Secret redaction (kaydedilmeden önce log/event/terminal çıktılarında çalışır)
# ---------------------------------------------------------------------------

_SECRET_PREFIX_RE = re.compile(
    r"(?<![A-Za-z0-9_-])("
    r"sk-ant-[A-Za-z0-9_-]{10,}"
    r"|sk-proj-[A-Za-z0-9_-]{10,}"
    r"|sk-or-[A-Za-z0-9_-]{10,}"
    r"|sk-[A-Za-z0-9_-]{14,}"
    r"|xai-[A-Za-z0-9]{16,}"
    r"|gsk_[A-Za-z0-9]{10,}"
    r"|ghp_[A-Za-z0-9]{10,}"
    r"|gho_[A-Za-z0-9]{10,}"
    r"|ghu_[A-Za-z0-9]{10,}"
    r"|ghs_[A-Za-z0-9]{10,}"
    r"|github_pat_[A-Za-z0-9_]{10,}"
    r"|AIza[A-Za-z0-9_-]{25,}"
    r"|hf_[A-Za-z0-9]{10,}"
    r"|tvly-[A-Za-z0-9]{10,}"
    r"|xox[baprs]-[A-Za-z0-9-]{10,}"
    r"|AKIA[0-9A-Z]{16}"
    r")(?![A-Za-z0-9_-])"
)
_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_=-]{4,})?")
_AUTH_HEADER_RE = re.compile(
    r"((?:authorization|x-api-key|x-auth-token)\s*[:=]\s*)((?:Bearer|Basic|Token)\s+)?([^\s\"',;]{8,})",
    re.IGNORECASE,
)
_ENV_SECRET_RE = re.compile(
    r"\b([A-Z0-9_]*(?:API_KEY|SECRET_KEY|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|PASSWORD|CLIENT_SECRET)\s*=\s*)([^\s\"'&;]{6,})",
    re.IGNORECASE,
)
_DB_CONN_RE = re.compile(
    r"((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp)://[^:\s/]+:)([^@\s]+)(@)",
    re.IGNORECASE,
)
_TELEGRAM_BOT_RE = re.compile(r"(bot)?(\d{8,}):([-A-Za-z0-9_]{30,})")


def _mask_token(token: str) -> str:
    if not token or len(token) < 16:
        return "***"
    return f"{token[:6]}...{token[-4:]}"


def redact_secrets(text: str) -> str:
    """API anahtarları, JWT, parola ve bağlantı dizelerini maskeler."""
    if not text or not isinstance(text, str):
        return text
    out = text
    if "eyJ" in out:
        out = _JWT_RE.sub(lambda m: _mask_token(m.group(0)), out)
    if any(
        marker in out
        for marker in (
            "sk-",
            "xai-",
            "gsk_",
            "ghp_",
            "gho_",
            "ghu_",
            "ghs_",
            "github_pat_",
            "AIza",
            "hf_",
            "tvly-",
            "xox",
            "AKIA",
        )
    ):
        out = _SECRET_PREFIX_RE.sub(lambda m: _mask_token(m.group(1)), out)
    if ":" in out or "=" in out:
        out = _AUTH_HEADER_RE.sub(
            lambda m: f"{m.group(1)}{m.group(2) or ''}{_mask_token(m.group(3))}",
            out,
        )
        out = _ENV_SECRET_RE.sub(
            lambda m: f"{m.group(1)}{_mask_token(m.group(2))}",
            out,
        )
        out = _TELEGRAM_BOT_RE.sub(lambda m: f"{m.group(1) or ''}{m.group(2)}:***", out)
    if "://" in out:
        out = _DB_CONN_RE.sub(lambda m: f"{m.group(1)}***{m.group(3)}", out)
    return out


def redact_data(value: Any) -> Any:
    """JSON uyumlu iç içe yapılardaki tüm metinlerde gizli bilgileri maskeler."""
    if isinstance(value, str):
        return redact_secrets(value)
    if isinstance(value, list):
        return [redact_data(item) for item in value]
    if isinstance(value, tuple):
        return [redact_data(item) for item in value]
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for k, v in value.items():
            key_lower = str(k).lower()
            if any(s in key_lower for s in ("api_key", "secret", "password", "access_token", "refresh_token")) and isinstance(v, str) and v:
                result[k] = _mask_token(v)
            else:
                result[k] = redact_data(v)
        return result
    return value


# ---------------------------------------------------------------------------
# FastAPI / Pydantic Request & Response Models
# ---------------------------------------------------------------------------


class ProjectCreateRequest(BaseModel):
    path: str = Field(..., min_length=1)
    name: str | None = None
    default_provider: str | None = None
    default_model: str | None = None
    settings: dict[str, Any] = Field(default_factory=dict)


class ProjectUpdateRequest(BaseModel):
    name: str | None = None
    default_provider: str | None = None
    default_model: str | None = None
    settings: dict[str, Any] | None = None


_PROVIDER_ALIASES = {
    "claude": "claude-code",
    "gemini": "gemini-cli",
    "antigravity": "antigravity-acp",
}


class SessionCreateRequest(BaseModel):
    project_id: str = ""
    provider_id: str = Field(default="auto", min_length=1)
    model: str | None = None
    title: str | None = None
    prompt: str | None = None
    use_worktree: bool = True
    permission_mode: PermissionMode = "supervised"
    effort: ReasoningEffort | None = None
    attachments: list[str] = Field(default_factory=list, max_length=6)

    @model_validator(mode="before")
    @classmethod
    def _normalize_provider_field(cls, data: Any) -> Any:
        if isinstance(data, dict):
            out = dict(data)
            if not out.get("provider_id") and out.get("provider"):
                out["provider_id"] = out["provider"]
            raw_pid = str(out.get("provider_id") or "").strip()
            if not raw_pid:
                out["provider_id"] = "auto"
            else:
                out["provider_id"] = _PROVIDER_ALIASES.get(raw_pid.lower(), raw_pid)
            if out.get("project_id") is None:
                out["project_id"] = ""
            return out
        return data


class SessionMessageRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    model: str | None = None
    permission_mode: PermissionMode | None = None
    effort: ReasoningEffort | None = None
    attachments: list[str] = Field(default_factory=list, max_length=6)


class SessionUpdateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)


class AttachmentUploadRequest(BaseModel):
    name: str = Field(default="", max_length=200)
    mime: str = Field(..., min_length=1, max_length=40)
    data_base64: str = Field(..., min_length=1, max_length=12_000_000)


class GitCommitRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)


class GitPushRequest(BaseModel):
    confirmed: Literal[True]


class CheckpointRestoreRequest(BaseModel):
    confirmed: Literal[True]


class GitPullRequestRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    body: str = Field(default="", max_length=20000)


class MergeRequestPayload(BaseModel):
    target_branch: str | None = None


class WorktreeCleanupRequest(BaseModel):
    force: bool = False


class ApprovalDecideRequest(BaseModel):
    decision: Literal["approve", "deny"]
    note: str = ""
    decided_by: str = "user"
    approved: bool | None = None
    remember: bool = False

    @model_validator(mode="before")
    @classmethod
    def _normalize_decision_field(cls, data: Any) -> Any:
        if isinstance(data, dict):
            out = dict(data)
            raw = out.get("decision")
            if isinstance(raw, str):
                low = raw.strip().lower()
                if low in ("approve_always", "always"):
                    out["decision"] = "approve"
                    out["remember"] = True
                elif low in ("approve", "approved", "allow"):
                    out["decision"] = "approve"
                elif low in ("deny", "denied", "reject", "rejected"):
                    out["decision"] = "deny"
            elif out.get("approved") is not None:
                out["decision"] = "approve" if bool(out.get("approved")) else "deny"
            return out
        return data


class CoordinatorPlanRequest(BaseModel):
    project_id: str = Field(..., min_length=1)
    instruction: str = Field(..., min_length=1)
    preferred_providers: list[str] = Field(default_factory=list)


class CoordinatorExecuteRequest(BaseModel):
    plan_id: str = Field(..., min_length=1)
    wait: bool = False


class TerminalRunRequest(BaseModel):
    project_id: str = Field(..., min_length=1)
    command: str | None = Field(default=None, min_length=1)
    script_name: str | None = Field(default=None, min_length=1, max_length=40)
    cwd: str | None = None
    session_id: str | None = None
    is_test: bool = False
