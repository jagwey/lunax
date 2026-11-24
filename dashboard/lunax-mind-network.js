/* ==========================================================================
   Lunax Mind Network — Live 60fps J.A.R.V.I.S. Sub-Agent Neural Canvas
   Renders real-time Projects, Providers, Coordinator Plans, Parallel Sub-Agents,
   Terminals, Pending Approvals, and Hardware Nodes over a holographic polar grid.
   UMD module: testable directly in Node.js (zero DOM required for layout/filter).
   ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.LunaxMindNetwork = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  "use strict";

  var ACTIVE_STATUSES = {
    running: 1,
    planning: 1,
    awaiting_approval: 1,
    pending: 1,
    active: 1,
    queued: 1,
    approval: 1,
  };

  function isNodeActive(node) {
    if (!node) return false;
    var st = String(node.status || "").toLowerCase();
    return !!ACTIVE_STATUSES[st];
  }

  function nodeStatusStyle(node) {
    var n = node && typeof node === "object" ? node : {};
    var kind = String(n.kind || "").toLowerCase();
    var st = String(n.status || "idle").toLowerCase();

    if (kind === "approval" || st === "awaiting_approval" || st === "pending" || st === "approval") {
      return {
        fill: "rgba(245, 158, 11, 0.18)",
        stroke: "#f59e0b",
        glow: "rgba(245, 158, 11, 0.52)",
        text: "#fde68a",
        pulse: true,
        badge: "ONAY",
      };
    }
    if (st === "planning") {
      return {
        fill: "rgba(167, 139, 250, 0.20)",
        stroke: "#a78bfa",
        glow: "rgba(167, 139, 250, 0.55)",
        text: "#ddd6fe",
        pulse: true,
        badge: "PLAN",
      };
    }
    if (st === "running" || st === "active" || st === "queued") {
      return {
        fill: "rgba(0, 229, 255, 0.18)",
        stroke: "#00e5ff",
        glow: "rgba(0, 229, 255, 0.58)",
        text: "#cffafe",
        pulse: true,
        badge: "CANLI",
      };
    }
    if (st === "error" || st === "failed") {
      return {
        fill: "rgba(255, 59, 92, 0.18)",
        stroke: "#ff3b5c",
        glow: "rgba(255, 59, 92, 0.5)",
        text: "#fecdd3",
        pulse: false,
        badge: "HATA",
      };
    }
    if (st === "ready" || st === "completed") {
      return {
        fill: "rgba(16, 232, 155, 0.14)",
        stroke: "#10e89b",
        glow: "rgba(16, 232, 155, 0.36)",
        text: "#a7f3d0",
        pulse: false,
        badge: st === "ready" ? "HAZIR" : "BİTTİ",
      };
    }
    if (st === "needs_auth") {
      return {
        fill: "rgba(251, 191, 36, 0.14)",
        stroke: "#fbbf24",
        glow: "rgba(251, 191, 36, 0.32)",
        text: "#fef08a",
        pulse: false,
        badge: "GİRİŞ",
      };
    }
    if (kind === "project") {
      return {
        fill: "rgba(124, 156, 255, 0.14)",
        stroke: "#7c9cff",
        glow: "rgba(124, 156, 255, 0.35)",
        text: "#dbeafe",
        pulse: false,
        badge: "PROJE",
      };
    }
    return {
      fill: "rgba(100, 116, 139, 0.14)",
      stroke: "#64748b",
      glow: "rgba(100, 116, 139, 0.22)",
      text: "#94a3b8",
      pulse: false,
      badge: st === "uninstalled" ? "YOK" : "BOŞTA",
    };
  }

  function filterMindGraph(graph, filterMode) {
    var g = graph && typeof graph === "object" ? graph : { nodes: [], edges: [] };
    var nodes = Array.isArray(g.nodes) ? g.nodes : [];
    var edges = Array.isArray(g.edges) ? g.edges : [];
    var mode = String(filterMode || "all").toLowerCase();

    if (mode === "all") {
      return {
        nodes: nodes.slice(),
        edges: edges.slice(),
        recent_feed: Array.isArray(g.recent_feed) ? g.recent_feed.slice() : [],
        summary: g.summary || {},
      };
    }

    var byId = Object.create(null);
    for (var i = 0; i < nodes.length; i++) {
      byId[nodes[i].id] = nodes[i];
    }

    var keep = Object.create(null);
    keep["core:lunax"] = true;

    if (mode === "active") {
      var reverseParents = Object.create(null);
      for (var eIdx = 0; eIdx < edges.length; eIdx++) {
        var ed = edges[eIdx];
        if (!reverseParents[ed.target]) reverseParents[ed.target] = [];
        reverseParents[ed.target].push(ed.source);
      }
      var queue = [];
      for (var nIdx = 0; nIdx < nodes.length; nIdx++) {
        var nd = nodes[nIdx];
        if (nd.id === "core:lunax" || isNodeActive(nd)) {
          keep[nd.id] = true;
          queue.push(nd.id);
        }
      }
      // Retain ancestor chain (plan / project / session) for every active node
      while (queue.length) {
        var cur = queue.shift();
        var parents = reverseParents[cur] || [];
        for (var p = 0; p < parents.length; p++) {
          var pid = parents[p];
          if (!keep[pid] && byId[pid]) {
            keep[pid] = true;
            queue.push(pid);
          }
        }
      }
    } else if (mode === "subagents") {
      for (var sIdx = 0; sIdx < nodes.length; sIdx++) {
        var sn = nodes[sIdx];
        if (
          sn.kind === "core" ||
          sn.kind === "project" ||
          sn.kind === "plan" ||
          sn.kind === "subagent" ||
          sn.kind === "session" ||
          sn.kind === "approval" ||
          sn.kind === "terminal"
        ) {
          keep[sn.id] = true;
        }
      }
    } else if (mode === "providers") {
      for (var pvIdx = 0; pvIdx < nodes.length; pvIdx++) {
        var pvn = nodes[pvIdx];
        if (
          pvn.kind === "core" ||
          pvn.kind === "provider" ||
          pvn.kind === "device" ||
          ((pvn.kind === "session" || pvn.kind === "subagent") && isNodeActive(pvn))
        ) {
          keep[pvn.id] = true;
        }
      }
    } else {
      for (var aIdx = 0; aIdx < nodes.length; aIdx++) {
        keep[nodes[aIdx].id] = true;
      }
    }

    var filteredNodes = nodes.filter(function (n) { return !!keep[n.id]; });
    var filteredEdges = edges.filter(function (e) { return !!(keep[e.source] && keep[e.target]); });

    return {
      nodes: filteredNodes,
      edges: filteredEdges,
      recent_feed: Array.isArray(g.recent_feed) ? g.recent_feed.slice() : [],
      summary: g.summary || {},
    };
  }

  function distributeArc(centerAngle, span, count, index) {
    if (count <= 1) return centerAngle;
    var step = span / Math.max(1, count - 1);
    return centerAngle - span * 0.5 + step * index;
  }

  function computeRadialLayout(graph, width, height) {
    var g = graph && typeof graph === "object" ? graph : { nodes: [], edges: [] };
    var nodes = Array.isArray(g.nodes) ? g.nodes : [];
    var positions = Object.create(null);

    var w = Math.max(480, Number(width) || 960);
    var h = Math.max(360, Number(height) || 640);
    var scale = Math.max(0.76, Math.min(1.18, Math.min(w, h) / 680));

    var rProj = 165 * scale;
    var rProv = 168 * scale;
    var rPlan = 290 * scale;
    var rSub = 425 * scale;
    var rSat = 74 * scale;

    var cores = [];
    var projects = [];
    var providers = [];
    var devices = [];
    var plans = [];
    var standaloneSessions = [];
    var subagents = [];
    var terminals = [];
    var approvals = [];

    var byId = Object.create(null);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      byId[n.id] = n;
      if (n.kind === "core") cores.push(n);
      else if (n.kind === "project") projects.push(n);
      else if (n.kind === "provider") providers.push(n);
      else if (n.kind === "device") devices.push(n);
      else if (n.kind === "plan") plans.push(n);
      else if (n.kind === "subagent") subagents.push(n);
      else if (n.kind === "session") standaloneSessions.push(n);
      else if (n.kind === "terminal") terminals.push(n);
      else if (n.kind === "approval") approvals.push(n);
    }

    for (var c = 0; c < cores.length; c++) {
      positions[cores[c].id] = { x: 0, y: 0, r: 36 };
    }

    var projectAngles = Object.create(null);
    var projSpan = Math.min(Math.PI * 0.95, Math.max(0.45, (projects.length - 1) * 0.42));
    for (var pi = 0; pi < projects.length; pi++) {
      var pAng = distributeArc(-Math.PI / 2, projSpan, projects.length, pi);
      projectAngles[projects[pi].raw_id || projects[pi].id.replace(/^proj:/, "")] = pAng;
      projectAngles[projects[pi].id] = pAng;
      positions[projects[pi].id] = {
        x: Math.cos(pAng) * rProj,
        y: Math.sin(pAng) * rProj,
        r: 23,
      };
    }

    var provSpan = Math.min(Math.PI * 0.85, Math.max(0.5, (providers.length - 1) * 0.28));
    for (var pvi = 0; pvi < providers.length; pvi++) {
      var pvAng = distributeArc(Math.PI / 2, provSpan, providers.length, pvi);
      positions[providers[pvi].id] = {
        x: Math.cos(pvAng) * rProv,
        y: Math.sin(pvAng) * rProv,
        r: 19,
      };
    }

    for (var dvi = 0; dvi < devices.length; dvi++) {
      var dvAng = distributeArc(Math.PI, Math.min(0.6, Math.max(0.2, (devices.length - 1) * 0.28)), devices.length, dvi);
      positions[devices[dvi].id] = {
        x: Math.cos(dvAng) * (rProj * 1.18),
        y: Math.sin(dvAng) * (rProj * 1.18),
        r: 18,
      };
    }

    // Group plans + standalone sessions under their parent project angular sector
    var midByProj = Object.create(null);
    var midNodes = plans.concat(standaloneSessions);
    for (var mi = 0; mi < midNodes.length; mi++) {
      var mn = midNodes[mi];
      var key = mn.project_id || "__unscoped__";
      if (!midByProj[key]) midByProj[key] = [];
      midByProj[key].push(mn);
    }

    var planAngles = Object.create(null);
    var groupKeys = Object.keys(midByProj);
    for (var gi = 0; gi < groupKeys.length; gi++) {
      var gKey = groupKeys[gi];
      var bucket = midByProj[gKey];
      var baseAng = typeof projectAngles[gKey] === "number"
        ? projectAngles[gKey]
        : distributeArc(-Math.PI * 0.15, Math.PI * 0.9, groupKeys.length, gi);
      var midSpan = Math.min(Math.PI * 0.68, Math.max(0.24, (bucket.length - 1) * 0.28));
      for (var bi = 0; bi < bucket.length; bi++) {
        var item = bucket[bi];
        var mAng = distributeArc(baseAng, midSpan, bucket.length, bi);
        var radius = item.kind === "plan" ? rPlan : (rPlan + 24 * scale);
        if (item.kind === "plan") {
          planAngles[item.raw_id || item.id.replace(/^plan:/, "")] = mAng;
          planAngles[item.id] = mAng;
        }
        positions[item.id] = {
          x: Math.cos(mAng) * radius,
          y: Math.sin(mAng) * radius,
          r: item.kind === "plan" ? 21 : 20,
        };
      }
    }

    // Group sub-agents radially around their parent plan
    var subsByPlan = Object.create(null);
    for (var si = 0; si < subagents.length; si++) {
      var sub = subagents[si];
      var pk = sub.parent_plan_id || "__orphan__";
      if (!subsByPlan[pk]) subsByPlan[pk] = [];
      subsByPlan[pk].push(sub);
    }
    var planKeys = Object.keys(subsByPlan);
    for (var pki = 0; pki < planKeys.length; pki++) {
      var pkId = planKeys[pki];
      var sBucket = subsByPlan[pkId].slice().sort(function (a, b) {
        var da = Array.isArray(a.depends_on) ? a.depends_on.length : 0;
        var db = Array.isArray(b.depends_on) ? b.depends_on.length : 0;
        if (da !== db) return da - db;
        return String(a.step_id || a.id).localeCompare(String(b.step_id || b.id));
      });
      var anchorAng = typeof planAngles[pkId] === "number" ? planAngles[pkId] : -Math.PI / 2;
      var subSpan = Math.min(Math.PI * 0.62, Math.max(0.22, (sBucket.length - 1) * 0.24));
      for (var sbi = 0; sbi < sBucket.length; sbi++) {
        var sNode = sBucket[sbi];
        var sAng = distributeArc(anchorAng, subSpan, sBucket.length, sbi);
        var depDepth = Array.isArray(sNode.depends_on) ? Math.min(2, sNode.depends_on.length) : 0;
        var sRadius = rSub + depDepth * 38 * scale;
        positions[sNode.id] = {
          x: Math.cos(sAng) * sRadius,
          y: Math.sin(sAng) * sRadius,
          r: 22,
        };
      }
    }

    // Satellites: terminals & pending approvals offset from parent node
    var satCountByParent = Object.create(null);
    var satellites = approvals.concat(terminals);
    for (var satIdx = 0; satIdx < satellites.length; satIdx++) {
      var sat = satellites[satIdx];
      var parentId = sat.session_id && positions["sess:" + sat.session_id]
        ? "sess:" + sat.session_id
        : (sat.project_id && positions["proj:" + sat.project_id] ? "proj:" + sat.project_id : "core:lunax");
      var parentPos = positions[parentId] || { x: 0, y: 0, r: 30 };
      var ordinal = satCountByParent[parentId] || 0;
      satCountByParent[parentId] = ordinal + 1;

      var baseOut = (parentPos.x === 0 && parentPos.y === 0)
        ? 0
        : Math.atan2(parentPos.y, parentPos.x);
      var satAng = baseOut + ((ordinal % 2 === 0 ? 1 : -1) * (0.36 + Math.floor(ordinal / 2) * 0.34));
      var dist = sat.kind === "approval" ? rSat : (rSat + 14 * scale);
      positions[sat.id] = {
        x: parentPos.x + Math.cos(satAng) * dist,
        y: parentPos.y + Math.sin(satAng) * dist,
        r: sat.kind === "approval" ? 16 : 15,
      };
    }

    return {
      positions: positions,
      radii: { proj: rProj, prov: rProv, plan: rPlan, sub: rSub },
    };
  }

  /* ------------------------------------------------------------------------
     Interactive 60fps Canvas Controller
     ------------------------------------------------------------------------ */

  function createController(canvasEl, options) {
    var opts = options || {};
    var ctx = canvasEl && canvasEl.getContext ? canvasEl.getContext("2d") : null;
    if (!ctx) {
      return {
        update: function () {},
        setFilter: function () {},
        focusActive: function () {},
        resetView: function () {},
        selectNode: function () {},
        resize: function () {},
        destroy: function () {},
      };
    }

    var width = 800;
    var height = 560;
    var dpr = 1;

    var rawGraph = { nodes: [], edges: [], recent_feed: [], summary: {} };
    var viewGraph = { nodes: [], edges: [] };
    var filterMode = "all";
    var selectedNodeId = opts.selectedNodeId || "";
    var hoveredNodeId = "";

    var cam = { x: 0, y: 0, zoom: 1.0, targetZoom: 1.0 };
    var layoutRadii = { proj: 165, prov: 168, plan: 290, sub: 425 };

    // Persistent animated node state so SSE refreshes interpolate smoothly without jumping
    var animNodes = Object.create(null); // id -> { x, y, tx, ty, r, pinned, vx, vy, data }
    var animEdges = [];
    var clock = 0;
    var lastTime = 0;
    var rafId = 0;
    var destroyed = false;
    var reduceMotion = false;
    var ro = null;

    var dragState = null; // { kind: 'pan'|'node', nodeId, startX, startY, camX, camY, moved }

    try {
      var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      reduceMotion = !!mq.matches;
      mq.addEventListener("change", function (ev) { reduceMotion = !!ev.matches; });
    } catch (e) {}

    function resize() {
      if (!canvasEl || destroyed) return;
      var parent = canvasEl.parentElement || canvasEl;
      var rect = parent.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(320, Math.round(rect.width || canvasEl.clientWidth || 800));
      height = Math.max(260, Math.round(rect.height || canvasEl.clientHeight || 560));
      var pxW = Math.round(width * dpr);
      var pxH = Math.round(height * dpr);
      if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
        canvasEl.width = pxW;
        canvasEl.height = pxH;
      }
      recomputeTargets(false);
    }

    function recomputeTargets(snapImmediately) {
      viewGraph = filterMindGraph(rawGraph, filterMode);
      var layout = computeRadialLayout(viewGraph, width, height);
      layoutRadii = layout.radii;
      var nextIds = Object.create(null);
      var posMap = layout.positions;

      for (var i = 0; i < viewGraph.nodes.length; i++) {
        var n = viewGraph.nodes[i];
        nextIds[n.id] = true;
        var target = posMap[n.id] || { x: 0, y: 0, r: 18 };
        var rec = animNodes[n.id];
        if (!rec) {
          // Spawn new subagents/sessions cleanly near parent when possible
          var spawnX = target.x * 0.45;
          var spawnY = target.y * 0.45;
          animNodes[n.id] = {
            id: n.id,
            x: snapImmediately ? target.x : spawnX,
            y: snapImmediately ? target.y : spawnY,
            tx: target.x,
            ty: target.y,
            r: target.r,
            pinned: false,
            data: n,
          };
        } else {
          rec.data = n;
          rec.r = target.r;
          if (!rec.pinned) {
            rec.tx = target.x;
            rec.ty = target.y;
          }
        }
      }

      var existingKeys = Object.keys(animNodes);
      for (var k = 0; k < existingKeys.length; k++) {
        if (!nextIds[existingKeys[k]]) delete animNodes[existingKeys[k]];
      }
      animEdges = viewGraph.edges || [];
    }

    function worldToScreen(wx, wy) {
      return {
        x: width * 0.5 + (wx + cam.x) * cam.zoom,
        y: height * 0.5 + (wy + cam.y) * cam.zoom,
      };
    }

    function screenToWorld(sx, sy) {
      return {
        x: (sx - width * 0.5) / cam.zoom - cam.x,
        y: (sy - height * 0.5) / cam.zoom - cam.y,
      };
    }

    function hitTest(sx, sy) {
      var wpt = screenToWorld(sx, sy);
      var best = null;
      var bestDist = Infinity;
      var keys = Object.keys(animNodes);
      for (var i = 0; i < keys.length; i++) {
        var nd = animNodes[keys[i]];
        var dx = wpt.x - nd.x;
        var dy = wpt.y - nd.y;
        var hitR = nd.r + 8 / Math.max(0.5, cam.zoom);
        var d = Math.hypot(dx, dy);
        if (d <= hitR && d < bestDist) {
          best = nd;
          bestDist = d;
        }
      }
      return best;
    }

    function drawHexagon(cx, cy, r) {
      ctx.beginPath();
      for (var i = 0; i < 6; i++) {
        var ang = (Math.PI / 3) * i - Math.PI / 6;
        var px = cx + Math.cos(ang) * r;
        var py = cy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }

    function drawDiamond(cx, cy, r) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
    }

    function drawRoundRect(x, y, w, h, rad) {
      var r = Math.min(rad, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function quadPoint(x0, y0, cx, cy, x1, y1, t) {
      var u = 1 - t;
      return {
        x: u * u * x0 + 2 * u * t * cx + t * t * x1,
        y: u * u * y0 + 2 * u * t * cy + t * t * y1,
      };
    }

    function drawBackgroundPolarGrid() {
      ctx.save();
      ctx.translate(width * 0.5 + cam.x * cam.zoom, height * 0.5 + cam.y * cam.zoom);
      ctx.scale(cam.zoom, cam.zoom);

      // Subtle holographic ambient glow at Core
      var coreGlow = ctx.createRadialGradient(0, 0, 12, 0, 0, layoutRadii.sub * 1.15);
      coreGlow.addColorStop(0, "rgba(0, 229, 255, 0.11)");
      coreGlow.addColorStop(0.42, "rgba(56, 189, 248, 0.04)");
      coreGlow.addColorStop(1, "rgba(5, 8, 17, 0)");
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(0, 0, layoutRadii.sub * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Rotating soft radar wedge
      if (!reduceMotion) {
        var sweepAng = clock * 0.35;
        ctx.save();
        ctx.rotate(sweepAng);
        var wedge = ctx.createRadialGradient(0, 0, 42, 0, 0, layoutRadii.sub * 1.06);
        wedge.addColorStop(0, "rgba(0, 229, 255, 0.09)");
        wedge.addColorStop(1, "rgba(0, 229, 255, 0.015)");
        ctx.fillStyle = wedge;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, layoutRadii.sub * 1.06, -0.26, 0.26);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Concentric dashed orbit rings
      var rings = [
        { r: layoutRadii.proj, label: "PROJE / MOTOR", a: 0.14 },
        { r: layoutRadii.plan, label: "PLAN & OTURUM", a: 0.10 },
        { r: layoutRadii.sub, label: "ALT-AJANLAR", a: 0.08 },
      ];
      ctx.setLineDash([4, 7]);
      ctx.lineWidth = 1;
      for (var ri = 0; ri < rings.length; ri++) {
        ctx.strokeStyle = "rgba(56, 189, 248, " + rings[ri].a + ")";
        ctx.beginPath();
        ctx.arc(0, 0, rings[ri].r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 12 radial azimuth ticks
      ctx.strokeStyle = "rgba(56, 189, 248, 0.055)";
      for (var ai = 0; ai < 12; ai++) {
        var ang = (ai / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 52, Math.sin(ang) * 52);
        ctx.lineTo(Math.cos(ang) * (layoutRadii.sub * 1.05), Math.sin(ang) * (layoutRadii.sub * 1.05));
        ctx.stroke();
      }

      ctx.restore();
    }

    function drawEdges() {
      ctx.save();
      ctx.translate(width * 0.5 + cam.x * cam.zoom, height * 0.5 + cam.y * cam.zoom);
      ctx.scale(cam.zoom, cam.zoom);

      for (var i = 0; i < animEdges.length; i++) {
        var e = animEdges[i];
        var src = animNodes[e.source];
        var dst = animNodes[e.target];
        if (!src || !dst) continue;

        var dx = dst.x - src.x;
        var dy = dst.y - src.y;
        var len = Math.hypot(dx, dy) || 1;
        // Slight outward perpendicular bow so parallel links read cleanly
        var nx = -dy / len;
        var ny = dx / len;
        var bow = e.kind === "depends_on" ? 26 : (e.kind === "uses_provider" ? -22 : 10);
        var cx = (src.x + dst.x) * 0.5 + nx * bow;
        var cy = (src.y + dst.y) * 0.5 + ny * bow;

        var isSelEdge = selectedNodeId && (e.source === selectedNodeId || e.target === selectedNodeId);
        var active = !!e.active;

        var strokeColor = "rgba(124, 156, 255, 0.16)";
        if (e.kind === "approval") strokeColor = "rgba(245, 158, 11, 0.55)";
        else if (e.kind === "depends_on") strokeColor = active ? "rgba(167, 139, 250, 0.55)" : "rgba(167, 139, 250, 0.22)";
        else if (active) strokeColor = "rgba(0, 229, 255, 0.56)";
        else if (isSelEdge) strokeColor = "rgba(56, 189, 248, 0.45)";

        ctx.save();
        if (e.kind === "depends_on" || e.kind === "uses_provider" || e.kind === "approval") {
          ctx.setLineDash(e.kind === "approval" ? [4, 4] : [6, 5]);
          if (active && !reduceMotion) ctx.lineDashOffset = -clock * 28;
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = active || isSelEdge ? 2.0 : 1.15;
        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.quadraticCurveTo(cx, cy, dst.x, dst.y);
        ctx.stroke();
        ctx.restore();

        // Streaming photon pulses on live edges
        if (active && !reduceMotion) {
          var count = 2;
          for (var pi = 0; pi < count; pi++) {
            var t = (clock * 0.65 + i * 0.17 + pi * 0.5) % 1.0;
            var pt = quadPoint(src.x, src.y, cx, cy, dst.x, dst.y, t);
            var photonColor = e.kind === "approval" ? "#fbbf24" : (e.kind === "depends_on" ? "#c4b5fd" : "#00e5ff");
            ctx.fillStyle = photonColor;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 3.1, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.restore();
    }

    function drawCoreReactor(nd, style) {
      var r = nd.r;
      var activeAgents = Number(nd.data.active_agents || 0);
      var spinMult = activeAgents > 0 ? 1.85 : 0.45;
      var a1 = reduceMotion ? 0 : clock * spinMult;
      var a2 = reduceMotion ? 0 : -clock * (spinMult * 1.45 + 0.12);

      // Ambient reactor bloom
      var g = ctx.createRadialGradient(nd.x, nd.y, r * 0.15, nd.x, nd.y, r * 2.1);
      g.addColorStop(0, style.glow);
      g.addColorStop(0.55, "rgba(0, 229, 255, 0.08)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(nd.x, nd.y, r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Real CPU load outer gauge arc if present
      var metrics = nd.data.metrics || {};
      if (typeof metrics.cpu_percent === "number") {
        var cpuFrac = Math.max(0.03, Math.min(1, metrics.cpu_percent / 100));
        ctx.strokeStyle = "rgba(16, 232, 155, 0.55)";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(nd.x, nd.y, r + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cpuFrac);
        ctx.stroke();
      }

      // Outer 18 segmented reactor ring
      ctx.save();
      ctx.translate(nd.x, nd.y);
      ctx.rotate(a1);
      for (var s = 0; s < 18; s++) {
        var sa0 = (s / 18) * Math.PI * 2 + 0.05;
        var sa1 = ((s + 1) / 18) * Math.PI * 2 - 0.05;
        ctx.strokeStyle = (s % 3 === 0) ? style.stroke : "rgba(56, 189, 248, 0.36)";
        ctx.lineWidth = (s % 3 === 0) ? 2.8 : 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, sa0, sa1);
        ctx.stroke();
      }
      ctx.restore();

      // Inner counter-rotating containment arcs
      ctx.save();
      ctx.translate(nd.x, nd.y);
      ctx.rotate(a2);
      ctx.strokeStyle = "#7c9cff";
      ctx.lineWidth = 2.0;
      for (var d = 0; d < 3; d++) {
        var da = d * (Math.PI * 2 / 3);
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.68, da, da + 1.15);
        ctx.stroke();
      }
      ctx.restore();

      // Core orb + center count
      ctx.fillStyle = "#081020";
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(nd.x, nd.y, r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#e6fbff";
      ctx.font = "700 11px 'JetBrains Mono', Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(activeAgents > 0 ? (activeAgents + " AKTİF") : "LUNAX", nd.x, nd.y);
    }

    function drawNodes() {
      ctx.save();
      ctx.translate(width * 0.5 + cam.x * cam.zoom, height * 0.5 + cam.y * cam.zoom);
      ctx.scale(cam.zoom, cam.zoom);

      var order = { provider: 1, project: 2, device: 3, plan: 4, session: 5, subagent: 6, terminal: 7, approval: 8, core: 9 };
      var list = Object.keys(animNodes).map(function (k) { return animNodes[k]; });
      list.sort(function (a, b) {
        return (order[a.data.kind] || 0) - (order[b.data.kind] || 0);
      });

      for (var i = 0; i < list.length; i++) {
        var nd = list[i];
        var d = nd.data;
        var kind = d.kind;
        var style = nodeStatusStyle(d);
        var selected = nd.id === selectedNodeId;
        var hovered = nd.id === hoveredNodeId;

        if (kind === "core") {
          drawCoreReactor(nd, style);
          ctx.fillStyle = "rgba(207, 250, 254, 0.9)";
          ctx.font = "700 11px 'Inter', 'Segoe UI', sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("LUNAX CORE" + (d.version ? " v" + d.version : ""), nd.x, nd.y + nd.r + 22);
          continue;
        }

        // Expanding sonar wave for active sub-agents / sessions / approvals
        if (style.pulse && !reduceMotion) {
          var wave1 = (clock * 0.75 + i * 0.21) % 1.0;
          var waveR = nd.r + 4 + wave1 * 22;
          ctx.strokeStyle = style.stroke;
          ctx.globalAlpha = (1 - wave1) * 0.55;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(nd.x, nd.y, waveR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Selection or hover halo
        if (selected || hovered) {
          ctx.strokeStyle = selected ? "#ffffff" : "rgba(255,255,255,0.6)";
          ctx.lineWidth = selected ? 2.4 : 1.4;
          ctx.beginPath();
          ctx.arc(nd.x, nd.y, nd.r + 6, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Shape body by node kind
        ctx.fillStyle = "#0b1120";
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = selected ? 2.6 : 1.9;

        if (kind === "project") {
          drawHexagon(nd.x, nd.y, nd.r);
          ctx.fill();
          ctx.fillStyle = style.fill;
          ctx.fill();
          ctx.stroke();
        } else if (kind === "plan" || kind === "approval") {
          drawDiamond(nd.x, nd.y, nd.r);
          ctx.fill();
          ctx.fillStyle = style.fill;
          ctx.fill();
          ctx.stroke();
          // Plan step progress ring
          if (kind === "plan" && d.step_total > 0) {
            var frac = Math.max(0.05, Math.min(1, (d.step_completed || 0) / d.step_total));
            ctx.strokeStyle = "#10e89b";
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.arc(nd.x, nd.y, nd.r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
            ctx.stroke();
          }
        } else if (kind === "terminal") {
          drawRoundRect(nd.x - nd.r * 1.25, nd.y - nd.r * 0.85, nd.r * 2.5, nd.r * 1.7, 6);
          ctx.fill();
          ctx.fillStyle = style.fill;
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(nd.x, nd.y, nd.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = style.fill;
          ctx.fill();
          ctx.stroke();
        }

        // Inner glyph / short icon
        ctx.fillStyle = style.text;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "700 10.5px 'JetBrains Mono', Consolas, monospace";
        var innerTxt = "AI";
        if (kind === "project") innerTxt = "GIT";
        else if (kind === "provider") innerTxt = (d.raw_id || d.label || "PRV").slice(0, 3).toUpperCase();
        else if (kind === "plan") innerTxt = (d.step_completed || 0) + "/" + (d.step_total || 0);
        else if (kind === "subagent") innerTxt = String(d.role || "SUB").slice(0, 4).toUpperCase();
        else if (kind === "session") innerTxt = "AGT";
        else if (kind === "terminal") innerTxt = ">_";
        else if (kind === "approval") innerTxt = "!";
        else if (kind === "device") innerTxt = "DEV";
        ctx.fillText(innerTxt, nd.x, nd.y);

        // Node primary label below
        var label = String(d.label || nd.id);
        if (label.length > 26) label = label.slice(0, 24) + "…";
        ctx.font = (kind === "subagent" || kind === "project" ? "600 " : "500 ") + "11px 'Inter', 'Segoe UI', sans-serif";
        var tw = ctx.measureText(label).width;
        drawRoundRect(nd.x - tw * 0.5 - 6, nd.y + nd.r + 5, tw + 12, 17, 5);
        ctx.fillStyle = "rgba(5, 8, 17, 0.82)";
        ctx.fill();
        ctx.fillStyle = selected ? "#ffffff" : "#e2e8f0";
        ctx.fillText(label, nd.x, nd.y + nd.r + 14);

        // Live floating activity callout for active subagents/sessions or selected/hovered node
        var activity = String(d.current_activity || "");
        if (activity && (style.pulse || selected || hovered)) {
          var shortAct = activity.length > 34 ? activity.slice(0, 32) + "…" : activity;
          ctx.font = "500 10.5px 'JetBrains Mono', Consolas, monospace";
          var aw = ctx.measureText(shortAct).width;
          var bx = nd.x + nd.r + 10;
          var by = nd.y - 12;
          drawRoundRect(bx, by, aw + 14, 21, 6);
          ctx.fillStyle = "rgba(8, 15, 29, 0.94)";
          ctx.fill();
          ctx.strokeStyle = style.stroke;
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.textAlign = "left";
          ctx.fillStyle = style.text;
          ctx.fillText(shortAct, bx + 7, by + 11);
        }
      }

      ctx.restore();
    }

    function stepFrame(now) {
      rafId = 0;
      if (destroyed || document.hidden) return;
      var dt = lastTime ? Math.min(0.06, (now - lastTime) / 1000) : 0.016;
      lastTime = now;
      clock += dt;

      cam.zoom += (cam.targetZoom - cam.zoom) * (1 - Math.exp(-dt * 12));
      var keys = Object.keys(animNodes);
      var kPos = reduceMotion ? 1 : (1 - Math.exp(-dt * 8.5));
      for (var i = 0; i < keys.length; i++) {
        var nd = animNodes[keys[i]];
        nd.x += (nd.tx - nd.x) * kPos;
        nd.y += (nd.ty - nd.y) * kPos;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      drawBackgroundPolarGrid();
      drawEdges();
      drawNodes();

      schedule();
    }

    function schedule() {
      if (rafId || destroyed || document.hidden) return;
      rafId = window.requestAnimationFrame(stepFrame);
    }

    function pointerPos(ev) {
      var rect = canvasEl.getBoundingClientRect();
      return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    }

    function onPointerDown(ev) {
      var pt = pointerPos(ev);
      var hit = hitTest(pt.x, pt.y);
      if (hit) {
        dragState = {
          kind: "node",
          nodeId: hit.id,
          startX: pt.x,
          startY: pt.y,
          origTx: hit.tx,
          origTy: hit.ty,
          moved: false,
        };
      } else {
        dragState = {
          kind: "pan",
          startX: pt.x,
          startY: pt.y,
          camX: cam.x,
          camY: cam.y,
          moved: false,
        };
      }
      if (canvasEl.setPointerCapture) {
        try { canvasEl.setPointerCapture(ev.pointerId); } catch (e) {}
      }
    }

    function onPointerMove(ev) {
      var pt = pointerPos(ev);
      if (dragState) {
        var dx = pt.x - dragState.startX;
        var dy = pt.y - dragState.startY;
        if (Math.hypot(dx, dy) > 4) dragState.moved = true;
        if (dragState.kind === "pan") {
          cam.x = dragState.camX + dx / cam.zoom;
          cam.y = dragState.camY + dy / cam.zoom;
        } else if (dragState.kind === "node") {
          var nd = animNodes[dragState.nodeId];
          if (nd) {
            nd.pinned = true;
            nd.tx = dragState.origTx + dx / cam.zoom;
            nd.ty = dragState.origTy + dy / cam.zoom;
            nd.x = nd.tx;
            nd.y = nd.ty;
          }
        }
        return;
      }
      var hit = hitTest(pt.x, pt.y);
      hoveredNodeId = hit ? hit.id : "";
      canvasEl.style.cursor = hit ? "pointer" : "grab";
    }

    function onPointerUp(ev) {
      if (!dragState) return;
      var ds = dragState;
      dragState = null;
      if (!ds.moved) {
        var pt = pointerPos(ev);
        var hit = hitTest(pt.x, pt.y);
        if (hit) {
          selectedNodeId = hit.id;
          if (typeof opts.onSelectNode === "function") opts.onSelectNode(hit.data);
        } else {
          selectedNodeId = "";
          if (typeof opts.onSelectNode === "function") opts.onSelectNode(null);
        }
      }
    }

    function onDoubleClick(ev) {
      var pt = pointerPos(ev);
      var hit = hitTest(pt.x, pt.y);
      if (!hit) return;
      if ((hit.data.kind === "session" || hit.data.kind === "subagent") && hit.data.session_id) {
        if (typeof opts.onOpenSession === "function") opts.onOpenSession(hit.data.session_id);
      } else if (typeof opts.onSelectNode === "function") {
        opts.onSelectNode(hit.data);
      }
    }

    function onWheel(ev) {
      ev.preventDefault();
      var factor = ev.deltaY < 0 ? 1.12 : 0.89;
      var nextZoom = Math.max(0.32, Math.min(2.6, cam.targetZoom * factor));
      cam.targetZoom = nextZoom;
    }

    function onVisChange() {
      if (!document.hidden && !destroyed) {
        lastTime = 0;
        schedule();
      }
    }

    canvasEl.addEventListener("pointerdown", onPointerDown);
    canvasEl.addEventListener("pointermove", onPointerMove);
    canvasEl.addEventListener("pointerup", onPointerUp);
    canvasEl.addEventListener("dblclick", onDoubleClick);
    canvasEl.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("visibilitychange", onVisChange);

    try {
      if (window.ResizeObserver && canvasEl.parentElement) {
        ro = new ResizeObserver(function () { resize(); });
        ro.observe(canvasEl.parentElement);
      } else {
        window.addEventListener("resize", resize);
      }
    } catch (e) {
      window.addEventListener("resize", resize);
    }

    resize();
    schedule();

    return {
      update: function (nextGraph) {
        rawGraph = nextGraph && typeof nextGraph === "object" ? nextGraph : { nodes: [], edges: [] };
        recomputeTargets(false);
      },
      setFilter: function (nextMode) {
        filterMode = String(nextMode || "all");
        recomputeTargets(false);
      },
      selectNode: function (id) {
        selectedNodeId = id || "";
      },
      focusActive: function () {
        var keys = Object.keys(animNodes);
        var activePts = [];
        for (var i = 0; i < keys.length; i++) {
          var nd = animNodes[keys[i]];
          if (isNodeActive(nd.data)) activePts.push(nd);
        }
        if (!activePts.length) {
          cam.x = 0;
          cam.y = 0;
          cam.targetZoom = 1.0;
          return;
        }
        var avgX = 0;
        var avgY = 0;
        for (var j = 0; j < activePts.length; j++) {
          avgX += activePts[j].x;
          avgY += activePts[j].y;
        }
        avgX /= activePts.length;
        avgY /= activePts.length;
        cam.x = -avgX * 0.65;
        cam.y = -avgY * 0.65;
        cam.targetZoom = 1.08;
      },
      resetView: function () {
        var keys = Object.keys(animNodes);
        for (var i = 0; i < keys.length; i++) animNodes[keys[i]].pinned = false;
        cam.x = 0;
        cam.y = 0;
        cam.targetZoom = 1.0;
        recomputeTargets(false);
      },
      zoomBy: function (factor) {
        cam.targetZoom = Math.max(0.32, Math.min(2.6, cam.targetZoom * factor));
      },
      resize: resize,
      destroy: function () {
        destroyed = true;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        canvasEl.removeEventListener("pointerdown", onPointerDown);
        canvasEl.removeEventListener("pointermove", onPointerMove);
        canvasEl.removeEventListener("pointerup", onPointerUp);
        canvasEl.removeEventListener("dblclick", onDoubleClick);
        canvasEl.removeEventListener("wheel", onWheel);
        document.removeEventListener("visibilitychange", onVisChange);
        if (ro) {
          try { ro.disconnect(); } catch (e) {}
          ro = null;
        } else {
          window.removeEventListener("resize", resize);
        }
      },
    };
  }

  return {
    isNodeActive: isNodeActive,
    nodeStatusStyle: nodeStatusStyle,
    filterMindGraph: filterMindGraph,
    computeRadialLayout: computeRadialLayout,
    createController: createController,
  };
});
