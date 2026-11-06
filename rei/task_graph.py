"""Bounded metadata graph coordinating existing executors, never replaying actions.

Adapters implement start(payload, timeout), status(id), cancel(id). They own the
actual permissioned execution. Graph approvals never substitute for those gates.
Payloads and executor outputs deliberately remain in memory only.
"""
from contextlib import contextmanager
from copy import deepcopy
from dataclasses import asdict, dataclass
import json
from pathlib import Path
import sqlite3
import threading
import time
from uuid import uuid4

ROLES = frozenset({"general", "coding", "browser", "computer", "research", "robot"})
TERMINAL = frozenset({"completed", "failed", "cancelled", "interrupted"})
PERMISSIONS = {"SAFE": 0, "MONITOR": 1, "ASK": 2, "BLOCK": 3}


@dataclass(frozen=True)
class GraphLimits:
    max_steps: int = 32
    timeout: float = 900
    max_tokens: int = 16000
    max_depth: int = 3
    max_concurrent: int = 2

    def validate(self):
        for name, upper in (("max_steps", 128), ("max_tokens", 1000000),
                            ("max_depth", 8), ("max_concurrent", 8)):
            value = getattr(self, name)
            if type(value) is not int or not 1 <= value <= upper:
                raise ValueError("Görev grafı sınırı geçersiz: " + name)
        if isinstance(self.timeout, bool) or not .05 <= float(self.timeout) <= 3600:
            raise ValueError("Görev grafı süresi geçersiz")
        return self


class TaskGraph:
    def __init__(self, root, executors=None, *, auto_start=False, clock=time.time):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.executors = dict(executors or {})
        self.clock = clock
        self.auto_start = auto_start
        self.lock = threading.RLock()
        self.payloads = {}
        self.graphs = {}
        self.nodes = {}
        self.stop = threading.Event()
        self.worker = None
        with self.db() as db:
            db.execute("CREATE TABLE IF NOT EXISTS graphs (id TEXT PRIMARY KEY, metadata TEXT NOT NULL)")
            db.execute("CREATE TABLE IF NOT EXISTS nodes (id TEXT PRIMARY KEY, graph_id TEXT, metadata TEXT NOT NULL)")
            for identity, metadata in db.execute("SELECT id,metadata FROM graphs"):
                self.graphs[identity] = json.loads(metadata)
            for identity, _, metadata in db.execute("SELECT id,graph_id,metadata FROM nodes"):
                node = json.loads(metadata)
                if node["state"] not in TERMINAL:
                    node.update(state="interrupted", error="restart_requires_new_request", cancel_requested=False)
                self.nodes[identity] = node
            for graph in self.graphs.values():
                if graph["state"] not in TERMINAL:
                    graph["state"] = "interrupted"
        self._save()

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.root / "task-graph.sqlite", timeout=10)
        try:
            with db:
                yield db
        finally:
            db.close()

    def _save(self):
        # Bounds durable metadata too; no goal, prompt, args, output or secrets.
        finished = sorted((g for g in self.graphs.values() if g["state"] in TERMINAL), key=lambda g: g["created"])
        for graph in finished[:-50]:
            identity = graph["id"]
            self.graphs.pop(identity, None)
            for node_id in [n["id"] for n in self.nodes.values() if n["graph_id"] == identity]:
                self.nodes.pop(node_id, None)
                self.payloads.pop(node_id, None)
        with self.db() as db:
            db.execute("DELETE FROM graphs")
            db.execute("DELETE FROM nodes")
            db.executemany("INSERT INTO graphs VALUES(?,?)", [(g["id"], json.dumps(g)) for g in self.graphs.values()])
            db.executemany("INSERT INTO nodes VALUES(?,?,?)", [(n["id"], n["graph_id"], json.dumps(n)) for n in self.nodes.values()])

    def register(self, role, adapter):
        if role not in ROLES:
            raise ValueError("Ajan rolü geçersiz")
        with self.lock:
            if any(n["agent"] == role and n["state"] in {"planning", "running"} for n in self.nodes.values()):
                raise ValueError("Çalışan rolün adaptörü değiştirilemez")
            self.executors[role] = adapter

    def submit(self, specs, *, limits=None):
        limits = (limits if isinstance(limits, GraphLimits) else GraphLimits(**(limits or {}))).validate()
        with self.lock:
            if self.stop.is_set():
                raise ValueError("Görev grafı kapatıldı")
            if sum(g["state"] not in TERMINAL for g in self.graphs.values()) >= 8:
                raise ValueError("Görev grafı kuyruğu dolu")
            identity = uuid4().hex
            graph = {"id": identity, "state": "queued", "created": self.clock(), "limits": asdict(limits),
                     "paused": False, "cancel_requested": False, "usage_tokens": 0,
                     "token_measurement": "reported_by_executor; unknown_when_unavailable"}
            nodes, payloads = self._prepare(graph, specs)
            self.graphs[identity] = graph
            self.nodes.update(nodes)
            self.payloads.update(payloads)
            self._save()
            self._ensure_worker()
            return identity

    def _prepare(self, graph, specs, parent_id=None):
        if not isinstance(specs, list) or not specs or len(specs) > graph["limits"]["max_steps"]:
            raise ValueError("Görev adımları geçersiz")
        existing = [n for n in self.nodes.values() if n["graph_id"] == graph["id"]]
        if len(existing) + len(specs) > graph["limits"]["max_steps"]:
            raise ValueError("Azami adım sayısı aşıldı")
        if any(not isinstance(s, dict) for s in specs):
            raise ValueError("Görev adımı nesne olmalı")
        aliases = [str(s.get("id", index)) for index, s in enumerate(specs)]
        if len(set(aliases)) != len(aliases):
            raise ValueError("Tekrarlanan görev kimliği")
        mapping = {alias: uuid4().hex for alias in aliases}
        nodes, payloads = {}, {}
        for alias, spec in zip(aliases, specs):
            role = spec.get("agent", "general")
            if role not in ROLES:
                raise ValueError("Ajan rolü geçersiz")
            payload = deepcopy(spec.get("payload", {}))
            if not isinstance(payload, dict) or len(json.dumps(payload, allow_nan=False)) > 64000:
                raise ValueError("Görev girdisi geçersiz")
            deps = spec.get("dependencies", [])
            if not isinstance(deps, list) or len(deps) > 128 or any(str(d) not in mapping for d in deps):
                raise ValueError("Bağımlılık bulunamadı")
            dependencies = list(dict.fromkeys(mapping[str(d)] for d in deps))
            parent = mapping.get(str(spec["parent_id"])) if "parent_id" in spec else parent_id
            if "parent_id" in spec and parent is None:
                raise ValueError("Üst görev bulunamadı")
            timeout = spec.get("timeout", graph["limits"]["timeout"])
            retries = spec.get("max_retries", 0)
            reservation = spec.get("token_reservation", 0)
            if isinstance(timeout, bool) or not .05 <= float(timeout) <= graph["limits"]["timeout"]:
                raise ValueError("Adım süresi geçersiz")
            if type(retries) is not int or not 0 <= retries <= 2:
                raise ValueError("Yeniden deneme sınırı geçersiz")
            if type(reservation) is not int or reservation < 0:
                raise ValueError("Token rezervasyonu geçersiz")
            adapter = self.executors.get(role)
            base = str(adapter.permission(payload) if adapter is not None and callable(getattr(adapter, "permission", None)) else "ASK" if adapter is not None else "BLOCK")
            requested = spec.get("permission", base)
            if base not in PERMISSIONS or requested not in PERMISSIONS:
                raise ValueError("İzin seviyesi geçersiz")
            permission = max((base, requested), key=PERMISSIONS.get)
            node_id = mapping[alias]
            nodes[node_id] = {"id": node_id, "graph_id": graph["id"], "parent_id": parent,
                "agent": role, "dependencies": dependencies, "permission": permission,
                "state": "waiting_approval" if permission == "ASK" else "queued",
                "timeout": float(timeout), "retry_count": 0, "max_retries": retries,
                "token_reservation": reservation, "usage_tokens": None, "executor_id": None,
                "started": None, "verified": False, "verification": "not_run", "error": "",
                "approved": False, "cancel_requested": False, "cancel_reason": "", "paused": False}
            payloads[node_id] = payload
        combined = {**self.nodes, **nodes}
        def visit(identity, path, relation):
            if identity in path:
                raise ValueError("Görev grafında döngü var")
            node = combined[identity]
            targets = node[relation] if relation == "dependencies" else ([node[relation]] if node[relation] else [])
            if relation == "parent_id" and len(path) >= graph["limits"]["max_depth"] and targets:
                raise ValueError("Alt görev derinliği aşıldı")
            for target in targets:
                visit(target, path + [identity], relation)
        for identity in nodes:
            visit(identity, [], "dependencies")
            visit(identity, [], "parent_id")
        total_reserved = sum(n["token_reservation"] for n in existing + list(nodes.values()))
        if total_reserved > graph["limits"]["max_tokens"]:
            raise ValueError("Token bütçesi aşıldı")
        return nodes, payloads

    def delegate(self, parent_id, specs):
        with self.lock:
            parent = self.nodes[parent_id]
            graph = self.graphs[parent["graph_id"]]
            if parent["state"] not in {"planning", "running"} or graph["cancel_requested"]:
                raise ValueError("Bu görev alt görev açamaz")
            nodes, payloads = self._prepare(graph, specs, parent_id)
            self.nodes.update(nodes)
            self.payloads.update(payloads)
            self._save()
            return list(nodes)

    def approve(self, identity, allowed):
        """Trusted human UI only. Never register this method as an LLM tool."""
        with self.lock:
            node = self.nodes[identity]
            if node["state"] != "waiting_approval" or node["permission"] != "ASK":
                return False
            node.update(approved=bool(allowed), state="queued" if allowed else "cancelled",
                        error="" if allowed else "permission_denied")
            self._save()
            return True

    def pause(self, identity):
        with self.lock:
            item = self.graphs.get(identity) or self.nodes.get(identity)
            if item is None or item["state"] in TERMINAL:
                return False
            item["paused"] = True
            if item["state"] in {"queued", "waiting_approval"}:
                item["state"] = "paused"
            self._save()
            return True

    def resume(self, identity):
        with self.lock:
            item = self.graphs.get(identity) or self.nodes.get(identity)
            if item is None or item["state"] in TERMINAL or not item["paused"]:
                return False
            item["paused"] = False
            if item["state"] == "paused":
                item["state"] = "waiting_approval" if item.get("permission") == "ASK" and not item.get("approved") else "queued"
            self._save()
            return True

    def cancel(self, identity):
        with self.lock:
            if identity in self.graphs:
                graph = self.graphs[identity]
                graph["cancel_requested"] = True
                targets = [n for n in self.nodes.values() if n["graph_id"] == identity]
            elif identity in self.nodes:
                targets = [self.nodes[identity]]
            else:
                return False
            changed = False
            for node in targets:
                if node["state"] not in TERMINAL:
                    self._cancel_node(node, "user_cancelled")
                    changed = True
            self._save()
            return changed

    def _cancel_node(self, node, reason):
        node.update(cancel_requested=True, cancel_reason=reason)
        if node["executor_id"] is not None and node["state"] == "running":
            try:
                self.executors[node["agent"]].cancel(node["executor_id"])
            except Exception:
                node["error"] = "cancel_dispatch_failed"
        else:
            node["state"] = "cancelled" if reason == "user_cancelled" else "failed"
            node["error"] = reason
            self.payloads.pop(node["id"], None)

    def tick(self):
        with self.lock:
            before = json.dumps([self.graphs, self.nodes], sort_keys=True)
            now = self.clock()
            for graph in list(self.graphs.values()):
                if graph["state"] in TERMINAL:
                    continue
                nodes = [n for n in self.nodes.values() if n["graph_id"] == graph["id"]]
                for node in nodes:
                    if node["state"] != "running":
                        continue
                    adapter = self.executors[node["agent"]]
                    try:
                        status = adapter.status(node["executor_id"])
                    except Exception:
                        # Unknown running work must not be falsely marked stopped.
                        node["error"] = "executor_status_unavailable"
                        if not node["cancel_requested"] and now - node["started"] >= node["timeout"]:
                            self._cancel_node(node, "step_timeout")
                        continue
                    raw = status.get("state", "running")
                    if raw in {"completed", "failed", "cancelled", "interrupted", "timed_out", "unverified"}:
                        node["state"] = raw if raw in TERMINAL else "failed"
                        if node["cancel_requested"]:
                            node["state"] = "cancelled" if node["cancel_reason"] == "user_cancelled" else "failed"
                            node["error"] = node["cancel_reason"]
                        usage = status.get("usage_tokens")
                        node["usage_tokens"] = ((node["usage_tokens"] or 0) + usage) if type(usage) is int and usage >= 0 else node["usage_tokens"]
                        node["verified"] = status.get("verified") is True
                        # Keep a fixed trusted classification, never executor prose.
                        node["verification"] = "verified" if node["verified"] else "unverified"
                        retry = (node["state"] == "failed" and not node["cancel_requested"]
                                 and node["retry_count"] < node["max_retries"]
                                 and getattr(adapter, "retry_safe", False) is True)
                        if retry:
                            node.update(state="queued", retry_count=node["retry_count"] + 1, executor_id=None)
                        else:
                            self.payloads.pop(node["id"], None)
                    elif not node["cancel_requested"] and now - node["started"] >= node["timeout"]:
                        self._cancel_node(node, "step_timeout")
                graph["usage_tokens"] = sum(n["usage_tokens"] or 0 for n in nodes)
                exceeded = now - graph["created"] >= graph["limits"]["timeout"]
                budget = graph["usage_tokens"] > graph["limits"]["max_tokens"]
                if exceeded or budget:
                    graph["error"] = "graph_timeout" if exceeded else "reported_token_budget_exceeded"
                    for node in nodes:
                        if node["state"] not in TERMINAL and not node["cancel_requested"]:
                            self._cancel_node(node, "graph_timeout" if exceeded else "reported_token_budget_exceeded")
                active = sum(n["state"] in {"planning", "running"} for n in self.nodes.values())
                graph_active = sum(n["state"] in {"planning", "running"} for n in nodes)
                for node in nodes:
                    if node["state"] not in TERMINAL and node["state"] != "running" and any(self.nodes[d]["state"] in TERMINAL - {"completed"} for d in node["dependencies"]):
                        node.update(state="cancelled", error="dependency_failed")
                        self.payloads.pop(node["id"], None)
                    if node["state"] != "queued" or node["paused"] or graph["paused"] or graph["cancel_requested"]:
                        continue
                    if any(self.nodes[d]["state"] in TERMINAL - {"completed"} for d in node["dependencies"]):
                        node.update(state="cancelled", error="dependency_failed")
                        self.payloads.pop(node["id"], None)
                        continue
                    if any(self.nodes[d]["state"] != "completed" for d in node["dependencies"]):
                        continue
                    if node["permission"] == "BLOCK":
                        node.update(state="failed", error="permission_blocked")
                        self.payloads.pop(node["id"], None)
                        continue
                    if node["permission"] == "ASK" and not node["approved"]:
                        node["state"] = "waiting_approval"
                        continue
                    if graph_active >= graph["limits"]["max_concurrent"] or active >= 8:
                        continue
                    adapter = self.executors.get(node["agent"])
                    if adapter is None:
                        node.update(state="failed", error="agent_adapter_unavailable")
                        self.payloads.pop(node["id"], None)
                        continue
                    try:
                        node["state"] = "planning"
                        node["executor_id"] = str(adapter.start(deepcopy(self.payloads[node["id"]]), node["timeout"]))
                        node.update(state="running", started=now)
                        graph_active += 1
                        active += 1
                    except Exception:
                        node.update(state="failed", error="executor_start_failed")
                        self.payloads.pop(node["id"], None)
                states = {n["state"] for n in nodes}
                if states <= TERMINAL:
                    graph["state"] = ("failed" if "failed" in states or graph.get("error") else "interrupted" if "interrupted" in states
                                      else "cancelled" if "cancelled" in states else "completed")
                else:
                    graph["state"] = ("paused" if graph["paused"] else "running" if "running" in states
                                      else "waiting_approval" if "waiting_approval" in states else "queued")
            if before != json.dumps([self.graphs, self.nodes], sort_keys=True):
                self._save()

    def detail(self, identity):
        with self.lock:
            if identity in self.nodes:
                return deepcopy(self.nodes[identity])
            if identity not in self.graphs:
                return {}
            return {**deepcopy(self.graphs[identity]), "nodes": [deepcopy(n) for n in self.nodes.values() if n["graph_id"] == identity]}

    def list(self):
        with self.lock:
            return [deepcopy(g) for g in sorted(self.graphs.values(), key=lambda g: g["created"], reverse=True)]

    def _ensure_worker(self):
        if self.auto_start and self.worker is None:
            self.worker = threading.Thread(target=self._loop, name="REI-TaskGraph", daemon=True)
            self.worker.start()

    def _loop(self):
        while not self.stop.wait(.25):
            try:
                self.tick()
            except Exception:
                # Durable I/O may fail; no replay or extra action is scheduled on
                # this failure. Keep the loop alive for cancellation/recovery.
                continue

    def close(self):
        self.stop.set()
        with self.lock:
            for node in self.nodes.values():
                if node["state"] not in TERMINAL:
                    self._cancel_node(node, "shutdown")
                    node["state"] = "interrupted"
            for graph in self.graphs.values():
                if graph["state"] not in TERMINAL:
                    graph["state"] = "interrupted"
            self.payloads.clear()
            self._save()
