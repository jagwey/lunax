"""Metadata-only request accounting and conservative local spending reservations."""
from datetime import datetime, timezone
from contextlib import contextmanager
import json
import math
from pathlib import Path
import sqlite3
import threading
from uuid import uuid4


class BudgetExceeded(RuntimeError):
    pass


class UsageLedger:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.lock = threading.RLock()
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS usage (id TEXT PRIMARY KEY, day TEXT, provider TEXT, "
                       "model TEXT, input INTEGER, output INTEGER, usd REAL, measured INTEGER, state TEXT)")

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            with db:
                yield db
        finally:
            db.close()

    def reserve(self, provider, model, kwargs, settings):
        # Byte count deliberately overestimates text tokens, including tool schemas.
        payload = {k: kwargs[k] for k in ("messages", "tools", "system") if k in kwargs}
        incoming = len(json.dumps(payload, ensure_ascii=False, default=str).encode()) + 128
        outgoing = max(1, int(kwargs.get("max_completion_tokens", kwargs.get("max_tokens", 4096))))
        day = datetime.now(timezone.utc).date().isoformat()
        rate = settings.get("usage_prices", {}).get(provider + "/" + model)
        rates = None
        if isinstance(rate, list) and len(rate) == 2:
            rates = [float(v) for v in rate]
            if any(not math.isfinite(v) or v < 0 for v in rates):
                raise ValueError("Geçersiz model fiyatı")
        usd = (incoming * rates[0] + outgoing * rates[1]) / 1_000_000 if rates else None
        limit = max(0, float(settings.get("usage_daily_usd", 0)))
        tokens = max(0, int(settings.get("usage_daily_tokens", 0)))
        if limit and usd is None:
            raise BudgetExceeded("Bu model için fiyat kaydı yok; bütçeli istek durduruldu.")
        identity = uuid4().hex
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            used, spent = db.execute("SELECT coalesce(sum(input+output),0),coalesce(sum(usd),0) "
                                     "FROM usage WHERE day=?", (day,)).fetchone()
            if (tokens and used + incoming + outgoing > tokens) or (limit and spent + usd > limit):
                raise BudgetExceeded("Günlük REI kullanım sınırına ulaşıldı.")
            db.execute("INSERT INTO usage VALUES(?,?,?,?,?,?,?,?,?)",
                       (identity, day, provider[:64], model[:160], incoming, outgoing, usd, 0, "reserved"))
        return identity, rates

    def finish(self, identity, rates, usage=None, state="completed"):
        if hasattr(usage, "model_dump"):
            usage = usage.model_dump()
        usage = usage if isinstance(usage, dict) else {}
        incoming = usage.get("prompt_tokens", usage.get("input_tokens"))
        outgoing = usage.get("completion_tokens", usage.get("output_tokens"))
        # Cached/reasoning units may have separate provider prices; USD remains an estimate.
        measured = isinstance(incoming, int) and isinstance(outgoing, int) and incoming >= 0 and outgoing >= 0
        with self.lock, self.connect() as db:
            if measured:
                usd = (incoming * rates[0] + outgoing * rates[1]) / 1_000_000 if rates else None
                db.execute("UPDATE usage SET input=?,output=?,usd=?,measured=1,state=? WHERE id=?",
                           (incoming, outgoing, usd, state, identity))
            else:
                db.execute("UPDATE usage SET state=? WHERE id=?", (state, identity))

    def summary(self):
        day = datetime.now(timezone.utc).date().isoformat()
        with self.connect() as db:
            rows = db.execute("SELECT provider,model,count(*),sum(input),sum(output),sum(usd),sum(measured) "
                              "FROM usage WHERE day=? GROUP BY provider,model", (day,)).fetchall()
        return {"day_utc": day, "models": [dict(zip(
            ("provider", "model", "requests", "input_tokens", "output_tokens", "estimated_usd", "measured_requests"), row)) for row in rows]}


class MeteredStream:
    def __init__(self, stream, ledger, identity, rates, anthropic=False):
        self.stream, self.ledger, self.identity, self.rates = stream, ledger, identity, rates
        self.usage, self.done = {}, False

    def __iter__(self):
        try:
            for item in self.stream:
                usage = getattr(item, "usage", None)
                if isinstance(item, dict):
                    usage = item.get("usage", usage)
                message = getattr(item, "message", None)
                usage = usage or getattr(message, "usage", None)
                if hasattr(usage, "model_dump"):
                    usage = usage.model_dump()
                if isinstance(usage, dict):
                    self.usage.update({k: v for k, v in usage.items() if v is not None})
                yield item
        finally:
            self.close()

    def close(self):
        if not self.done:
            self.done = True
            try:
                if callable(getattr(self.stream, "close", None)):
                    self.stream.close()
            finally:
                self.ledger.finish(self.identity, self.rates, self.usage, "stream_closed")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def __getattr__(self, name):
        return getattr(self.stream, name)


class MeteredClient:
    """SDK proxy: intercept completion creation, preserve all other client APIs."""
    def __init__(self, client, provider, ledger, settings, path=()):
        self._client, self._provider, self._ledger, self._settings, self._path = client, provider, ledger, settings, path

    def __getattr__(self, name):
        value = getattr(self._client, name)
        path = self._path + (name,)
        if path in {("chat",), ("chat", "completions"), ("messages",)}:
            return MeteredClient(value, self._provider, self._ledger, self._settings, path)
        if path not in {("chat", "completions", "create"), ("messages", "create")}:
            return value
        def create(*args, **kwargs):
            identity, rates = self._ledger.reserve(self._provider, str(kwargs.get("model", "")), kwargs, self._settings())
            try:
                response = value(*args, **kwargs)
            except Exception:
                self._ledger.finish(identity, rates, state="failed_or_unknown")
                raise
            if kwargs.get("stream"):
                return MeteredStream(response, self._ledger, identity, rates)
            self._ledger.finish(identity, rates, getattr(response, "usage", None))
            return response
        return create
