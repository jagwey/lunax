"""Composition root. Only explicitly supplied adapters become executable tools."""
from pathlib import Path
from .core import Engine, Journal, Tool
from .files import Workspace
from .models import ChatEndpoint, ModelRequest
from .claude import ClaudeCode


def create_engine(workspace: Path, *, journal: Journal | None = None, live=False,
                  local_model: ChatEndpoint | None = None,
                  cloud_model: ChatEndpoint | None = None,
                  claude: ClaudeCode | None = None) -> Engine:
    files = Workspace(workspace)
    tools = {"files.list": Tool(files.list_files, consent=False),
             "files.read": Tool(files.read_text)}
    if live:
        from .github import repository_info
        from .windows import foreground_window
        tools["github.info"] = Tool(repository_info)
        tools["windows.foreground"] = Tool(foreground_window, resource="screen")
        if local_model is not None:
            if local_model.cloud:
                raise ValueError("Yerel model adaptörü bulut olamaz")
            tools["model.local"] = Tool(
                lambda args: local_model.complete(ModelRequest(args["text"])),
                resource="local_model")
        if cloud_model is not None:
            if not cloud_model.cloud:
                raise ValueError("Bulut adaptörü açıkça cloud=True olmalı")
            # Registering this adapter is trusted host configuration. Every request still
            # requires a per-task grant; private content remains rejected by transport.
            tools["model.cloud"] = Tool(lambda args: cloud_model.complete(ModelRequest(
                args["text"], private=args.get("private", True) is not False,
                cloud_consent=args.get("cloud_consent") is True)))
        if claude is not None:
            tools["claude.delegate"] = Tool(claude.run)
    return Engine(tools, journal)
