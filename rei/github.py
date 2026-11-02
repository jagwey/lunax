"""Public GitHub metadata only; no cloning or execution of downloaded content."""
import json
import re
from urllib.request import Request, build_opener
from .models import NoRedirect


def repository_info(args: dict) -> dict:
    repo = args["repository"]
    if not isinstance(repo, str) or not re.fullmatch(r"[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+", repo):
        raise ValueError("owner/repo biçimi gerekli")
    request = Request("https://api.github.com/repos/" + repo,
                      headers={"Accept": "application/vnd.github+json", "User-Agent": "REI/0.1"})
    with build_opener(NoRedirect()).open(request, timeout=15) as response:
        raw = response.read(512 * 1024 + 1)
    if len(raw) > 512 * 1024:
        raise ValueError("Yanıt çok büyük")
    data = json.loads(raw)
    return {key: data.get(key) for key in ("full_name", "html_url", "description", "default_branch")}
