"""Lunax Workspace sağlayıcı adaptör paketi."""
from __future__ import annotations

from .acp import (
    AcpProviderAdapter,
    AcpRpcError,
    AcpStdioClient,
    AntigravityAcpAdapter,
    GeminiCliAdapter,
    OpenCodeAdapter,
    register_custom_acp_provider,
)
from .base import (
    ApprovalCallback,
    EmitFn,
    ProviderAdapter,
    TurnHandle,
    TurnResult,
    build_command_argv,
    clean_subprocess_env,
    kill_process_tree,
    run_probe_command,
    subprocess_creationflags,
    subprocess_kwargs,
)
from .claude_code import ClaudeCodeAdapter
from .codex import CodexAdapter
from .ollama import OllamaAdapter


def create_default_providers() -> dict[str, ProviderAdapter]:
    """Standart Lunax Workspace sağlayıcı kayıt defterini oluşturur."""
    adapters: list[ProviderAdapter] = [
        ClaudeCodeAdapter(),
        CodexAdapter(),
        GeminiCliAdapter(),
        OpenCodeAdapter(),
        OllamaAdapter(),
        AntigravityAcpAdapter(),
    ]
    return {a.provider_id: a for a in adapters}


__all__ = [
    "AcpProviderAdapter",
    "AcpRpcError",
    "AcpStdioClient",
    "AntigravityAcpAdapter",
    "ApprovalCallback",
    "ClaudeCodeAdapter",
    "CodexAdapter",
    "EmitFn",
    "GeminiCliAdapter",
    "OllamaAdapter",
    "OpenCodeAdapter",
    "ProviderAdapter",
    "TurnHandle",
    "TurnResult",
    "build_command_argv",
    "clean_subprocess_env",
    "create_default_providers",
    "kill_process_tree",
    "register_custom_acp_provider",
    "run_probe_command",
    "subprocess_creationflags",
    "subprocess_kwargs",
]
