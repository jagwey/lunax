"""Lunax Workspace error types (re-exported by orchestrator for older imports)."""
from __future__ import annotations


class WorkspaceError(Exception):
    """Lunax Workspace temel hata sınıfı."""


class NotFoundError(WorkspaceError):
    """Kayıt bulunamadığında fırlatılır (HTTP 404)."""


class ConflictError(WorkspaceError):
    """Durum çakışması yaşandığında fırlatılır (HTTP 409)."""


class WorktreeDirtyError(ConflictError):
    """Worktree silme işlemi açıkça zorlanmadı."""


class ValidationError(WorkspaceError):
    """Geçersiz girdi veya güvenlik kısıtı ihlali (HTTP 400)."""
