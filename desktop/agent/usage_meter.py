from pathlib import Path
import threading
from rei.usage import UsageLedger, MeteredClient

_ledger = None
_lock = threading.Lock()


def ledger():
    global _ledger
    with _lock:
        if _ledger is None:
            from core.resource_manager import ResourceManager
            _ledger = UsageLedger(Path(ResourceManager.get_writable_path("rei_usage.sqlite")))
        return _ledger


def wrap_client(client, provider):
    from core.config_manager import ConfigManager
    return MeteredClient(client, provider, ledger(), ConfigManager.load_settings)
