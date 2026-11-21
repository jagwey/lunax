/* Pure gesture mapping. No camera, no network. Node tests require() this file. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ReiGestureLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var TIPS = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
  var PIPS = { thumb: 3, index: 6, middle: 10, ring: 14, pinky: 18 };
  var JOINTS = { index: [5, 6, 8], middle: [9, 10, 12], ring: [13, 14, 16], pinky: [17, 18, 20] };
  var DEFAULT_MAP = {
    open_palm: "wake",
    fist: "cancel",
    pinch: "click",
    point: "pointer",
    two: "pointer",
    swipe_left: "panel_prev",
    swipe_right: "panel_next",
    thumbs_up: "confirm",
    thumb_down: "privacy_mute"
  };

  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y, dz = (a.z || 0) - (b.z || 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  function dist2d(a, b) {
    return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
  }

  function cosAngle(a, b, c, useZ) {
    var v1x = a.x - b.x, v1y = a.y - b.y;
    var v2x = c.x - b.x, v2y = c.y - b.y;
    var n1, n2, dot;
    if (useZ) {
      var v1z = (a.z || 0) - (b.z || 0), v2z = (c.z || 0) - (b.z || 0);
      n1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z);
      n2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
      dot = v1x * v2x + v1y * v2y + v1z * v2z;
    } else {
      n1 = Math.hypot(v1x, v1y);
      n2 = Math.hypot(v2x, v2y);
      dot = v1x * v2x + v1y * v2y;
    }
    if (n1 <= 1e-6 || n2 <= 1e-6) return 0;
    return Math.max(-1, Math.min(1, dot / (n1 * n2)));
  }

  function extended(lm, name, palmScale) {
    var ps = palmScale || Math.max(0.02, dist2d(lm[9], lm[0]), dist2d(lm[5], lm[17]));
    if (name === "thumb") {
      var awayIdx = dist2d(lm[4], lm[5]) > ps * 0.48;
      var awayMid = dist2d(lm[4], lm[9]) > ps * 0.44;
      var awayPnk = dist2d(lm[4], lm[17]) > ps * 0.48;
      return dist2d(lm[4], lm[0]) > dist2d(lm[3], lm[0]) * 1.08 && awayIdx && (awayMid || awayPnk);
    }
    var j = JOINTS[name];
    var mcp = lm[j[0]], pip = lm[j[1]], tip = lm[j[2]];
    var tipW = dist2d(tip, lm[0]), pipW = dist2d(pip, lm[0]), mcpW = dist2d(mcp, lm[0]);
    var tipMcp = dist2d(tip, mcp), pipMcp = dist2d(pip, mcp);
    var ang2 = cosAngle(mcp, pip, tip, false);
    if (tipW > pipW * 1.12 && tipMcp > Math.max(1e-5, pipMcp) * 1.10 && ang2 < 0) return true;
    if (Math.abs((tip.z || 0) - (mcp.z || 0)) > 0.015) {
      var tipMcp3 = dist(tip, mcp), pipMcp3 = dist(pip, mcp);
      if (tipMcp3 > Math.max(1e-5, pipMcp3) * 1.24 && cosAngle(mcp, pip, tip, true) < -0.35 && tipW >= mcpW * 0.88) return true;
    }
    return false;
  }

  function classifyHand(landmarks, opts) {
    if (!landmarks || landmarks.length !== 21) return { name: "none", confidence: 0 };
    opts = opts || {};
    var palmScale = Math.max(0.02, dist2d(landmarks[9], landmarks[0]), dist2d(landmarks[5], landmarks[17]), dist2d(landmarks[5], landmarks[0]));
    var index = extended(landmarks, "index", palmScale);
    var middle = extended(landmarks, "middle", palmScale);
    var ring = extended(landmarks, "ring", palmScale);
    var pinky = extended(landmarks, "pinky", palmScale);
    var thumb = extended(landmarks, "thumb", palmScale);
    var up = [index, middle, ring, pinky].filter(Boolean).length;
    var pinchD = dist2d(landmarks[4], landmarks[8]);
    var middleD = dist2d(landmarks[4], landmarks[12]);
    var pinchNorm = pinchD / palmScale;
    var midNorm = middleD / palmScale;
    var enterNorm = 0.30, exitNorm = 0.49;
    var idxLim = opts.prevPinch ? exitNorm : enterNorm;
    var midLim = opts.prevMiddlePinch ? exitNorm : enterNorm;
    var dzIdxOk = Math.abs((landmarks[4].z || 0) - (landmarks[8].z || 0)) < palmScale * 0.70;
    var dzMidOk = Math.abs((landmarks[4].z || 0) - (landmarks[12].z || 0)) < palmScale * 0.70;
    var idxLoopOk = index || (dist2d(landmarks[8], landmarks[5]) > palmScale * 0.44 && dist2d(landmarks[8], landmarks[0]) > dist2d(landmarks[5], landmarks[0]) * 1.12);
    var midLoopOk = middle || (dist2d(landmarks[12], landmarks[9]) > palmScale * 0.44 && dist2d(landmarks[12], landmarks[0]) > dist2d(landmarks[9], landmarks[0]) * 1.12);
    var notFistIdx = !(!index && !middle && !ring && !pinky) || (dist2d(landmarks[8], landmarks[9]) > palmScale * 0.42 && dist2d(landmarks[8], landmarks[0]) > palmScale * 0.72);
    var notFistMid = !(!index && !middle && !ring && !pinky) || (dist2d(landmarks[12], landmarks[5]) > palmScale * 0.42 && dist2d(landmarks[12], landmarks[0]) > palmScale * 0.72);
    var idxHit = dzIdxOk && pinchNorm <= idxLim && dist2d(landmarks[8], landmarks[0]) > palmScale * 0.68 && idxLoopOk && notFistIdx;
    var midHit = dzMidOk && midNorm <= midLim && dist2d(landmarks[12], landmarks[0]) > palmScale * 0.68 && midLoopOk && notFistMid;
    if (idxHit && midHit) {
      if (pinchD <= middleD) midHit = false;
      else idxHit = false;
    }

    var name = "none";
    var confidence = 0.5;
    if (idxHit) {
      name = "pinch";
      confidence = Math.min(0.98, 0.84 + Math.max(0, idxLim - pinchNorm) * 0.60);
    } else if (midHit) {
      name = "middle_pinch";
      confidence = Math.min(0.98, 0.84 + Math.max(0, midLim - midNorm) * 0.60);
    } else if (up === 4 || (up === 3 && index && middle && ring)) {
      name = "open_palm";
      confidence = up === 4 ? 0.92 : 0.83;
    } else if (up === 0 && !thumb) {
      name = "fist";
      confidence = 0.90;
    } else if (thumb && up === 0 && pinchNorm > 0.48 && midNorm > 0.48) {
      var dy = landmarks[0].y - landmarks[4].y;
      var tdy = Math.abs(landmarks[4].y - landmarks[2].y);
      var tdx = Math.abs(landmarks[4].x - landmarks[2].x);
      if (dy > palmScale * 0.40 && tdy > Math.max(palmScale * 0.25, tdx * 1.15)) {
        name = "thumbs_up";
        confidence = 0.88;
      } else if (-dy > palmScale * 0.44 && tdy > Math.max(palmScale * 0.25, tdx * 1.25)) {
        name = "thumb_down";
        confidence = 0.88;
      }
    } else if (index && middle && !ring && !pinky) {
      var idxReach = dist2d(landmarks[8], landmarks[0]);
      var midReach = dist2d(landmarks[12], landmarks[0]);
      var midLen = dist2d(landmarks[12], landmarks[9]);
      if (midReach < idxReach * 0.84 || midLen < palmScale * 0.56) {
        name = "point";
        confidence = 0.86;
      } else {
        name = "two";
        confidence = 0.87;
      }
    } else if (index && !middle && !ring && !pinky) {
      name = "point";
      confidence = 0.88;
    }
    return { name: name, confidence: name === "none" ? 0 : confidence, pinchNorm: Number(pinchNorm.toFixed(3)), middlePinchNorm: Number(midNorm.toFixed(3)) };
  }

  function folded(lm, name) {
    var j = JOINTS[name];
    return dist2d(lm[j[2]], lm[0]) < dist2d(lm[j[1]], lm[0]) * 1.02;
  }

  function classifyActionHand(landmarks, opts) {
    if (!landmarks || landmarks.length !== 21) return { name: "none", pinchNorm: 9.9, palmScale: 0 };
    opts = opts || {};
    var ps = Math.max(0.02, dist2d(landmarks[9], landmarks[0]), dist2d(landmarks[5], landmarks[17]), dist2d(landmarks[5], landmarks[0]));
    var ext = {
      index: extended(landmarks, "index", ps),
      middle: extended(landmarks, "middle", ps),
      ring: extended(landmarks, "ring", ps),
      pinky: extended(landmarks, "pinky", ps)
    };
    var fold = {
      index: folded(landmarks, "index"),
      middle: folded(landmarks, "middle"),
      ring: folded(landmarks, "ring"),
      pinky: folded(landmarks, "pinky")
    };
    var nExt = (ext.index ? 1 : 0) + (ext.middle ? 1 : 0) + (ext.ring ? 1 : 0) + (ext.pinky ? 1 : 0);
    var nFold = (fold.index ? 1 : 0) + (fold.middle ? 1 : 0) + (fold.ring ? 1 : 0) + (fold.pinky ? 1 : 0);
    var pinchNorm = dist2d(landmarks[4], landmarks[8]) / ps;
    var dzOk = Math.abs((landmarks[4].z || 0) - (landmarks[8].z || 0)) < ps * 0.70;
    var lim = opts.prevPose === "pinch" ? 0.50 : 0.34;
    var notFoldCount = (!fold.middle ? 1 : 0) + (!fold.ring ? 1 : 0) + (!fold.pinky ? 1 : 0);
    var othersFree = (notFoldCount >= 2) || (!fold.middle && ext.middle && nFold <= 2);
    var indexReach = dist2d(landmarks[8], landmarks[0]) > dist2d(landmarks[5], landmarks[0]) * 0.95;

    var name = "other";
    if (pinchNorm <= lim && dzOk && othersFree && indexReach && !(nFold >= 3 && nExt === 0)) {
      name = "pinch";
    } else if (nFold >= 4 || (nFold === 3 && nExt === 0)) {
      name = "fist";
    } else if (ext.index && ext.middle && !ext.ring && !ext.pinky && pinchNorm > 0.50 && dist2d(landmarks[12], landmarks[0]) >= dist2d(landmarks[8], landmarks[0]) * 0.78) {
      name = "vsign";
    } else if (nExt === 4 || (nExt === 3 && ext.index && ext.middle && pinchNorm > 0.48)) {
      name = "open";
    }
    return { name: name, pinchNorm: Number(pinchNorm.toFixed(3)), palmScale: Number(ps.toFixed(4)), extended: nExt, folded: nFold };
  }

  function createDebouncer(holdMs) {
    var current = "";
    var since = 0;
    var fired = "";
    return function (name, now) {
      name = name || "";
      if (name !== current) {
        current = name;
        since = now;
        if (!name) fired = "";
        return { name: name, fire: false, held: 0 };
      }
      var held = now - since;
      var fire = !!name && held >= holdMs && fired !== name;
      if (fire) fired = name;
      return { name: name, fire: fire, held: held };
    };
  }

  function createSwipe(minDx, windowMs) {
    var start = null;
    var lockUntil = 0;
    return function (pose, x, now) {
      if (pose !== "two") { start = null; return ""; }
      if (now < lockUntil) return "";
      if (!start) { start = { x: x, t: now }; return ""; }
      if (now - start.t > windowMs) { start = { x: x, t: now }; return ""; }
      var dx = x - start.x;
      if (Math.abs(dx) < minDx) return "";
      start = null;
      lockUntil = now + 400;
      return dx < 0 ? "swipe_left" : "swipe_right";
    };
  }

  function actionFor(name, map) {
    var table = map || DEFAULT_MAP;
    return table[name] || "";
  }

  function voiceTrigger(input, cfg) {
    cfg = cfg || {};
    if (cfg.voiceEnabled === false) return false;
    var palm = input.gesture === "open_palm";
    var wake = !!input.wake;
    if (cfg.voiceOnEither !== false) return palm || wake;
    return palm && wake;
  }

  function estop(phrase, gesture) {
    var text = String(phrase || "").toLowerCase();
    var said = /(?:lunax|lunaks|luneks|lüneks|lunex|luniks|lunaz|luna\s*x|luna\s*ks|rei)\s+dur/.test(text);
    return said && gesture === "fist";
  }

  function judgeLatency(ms) {
    return { ms: ms, ok: ms < 150, limit_ms: 150 };
  }

  function pointerFrom(landmarks, mirror) {
    if (!landmarks || !landmarks[8]) return null;
    var x = landmarks[8].x;
    if (mirror !== false) x = 1 - x;
    return { x: x, y: landmarks[8].y };
  }

  function createOneEuro(minCutoff, beta) {
    var prev = null;
    var prevT = 0;
    minCutoff = minCutoff || 1.35;
    beta = beta == null ? 0.25 : beta;
    function alpha(cutoff, dt) {
      var tau = 1 / (2 * Math.PI * cutoff);
      return 1 / (1 + tau / dt);
    }
    return function (x, y, now) {
      if (!prev) { prev = { x: x, y: y }; prevT = now; return { x: x, y: y }; }
      var dt = Math.max(0.001, (now - prevT) / 1000);
      var dx = (x - prev.x) / dt;
      var dy = (y - prev.y) / dt;
      var speed = Math.sqrt(dx * dx + dy * dy);
      var cutoff = minCutoff + beta * speed;
      var a = alpha(cutoff, dt);
      prev = { x: prev.x + a * (x - prev.x), y: prev.y + a * (y - prev.y) };
      prevT = now;
      return { x: prev.x, y: prev.y, speed: speed };
    };
  }

  function cursorGain(speed, sensitivity) {
    var s = speed || 0;
    var mult = sensitivity == null ? 1 : Math.max(0.4, Math.min(2.5, Number(sensitivity) || 1));
    if (s < 0.4) return 0.55 * mult;
    if (s < 1.5) return 1 * mult;
    return 1.6 * mult;
  }

  function predictPoint(prev, vx, vy, dtSec, damping) {
    if (!prev) return null;
    var dt = Math.max(0, Math.min(0.08, Number(dtSec) || 0));
    var damp = damping == null ? 0.82 : damping;
    return {
      x: Math.max(0, Math.min(1, prev.x + (vx || 0) * dt * damp)),
      y: Math.max(0, Math.min(1, prev.y + (vy || 0) * dt * damp))
    };
  }

  function cursorStep(nx, ny, prevX, prevY, deadzone, sensitivity) {
    var cx = Math.max(0, Math.min(1, Number(nx) || 0));
    var cy = Math.max(0, Math.min(1, Number(ny) || 0));
    if (prevX == null || prevY == null) return { x: cx, y: cy, moved: true };
    var d = Math.hypot(cx - prevX, cy - prevY);
    var dz = deadzone == null ? 0.004 : Math.max(0, Number(deadzone) || 0);
    if (d < dz) return { x: prevX, y: prevY, moved: false };
    return { x: cx, y: cy, moved: true };
  }

  function pickHands(hands, handedness, dominant, mirroredOutput, twoHandMode) {
    if (!hands || !hands.length) return { pointer: null, action: null, pointerRole: "right" };
    var dom = dominant === "left" ? "left" : "right";
    var domSlot = dom === "left" ? "Left" : "Right";
    var actSlot = dom === "left" ? "Right" : "Left";
    var twoOn = twoHandMode !== false;
    var slots = {};
    var valid = hands.map(function (lm, idx) {
      var raw = handedness && handedness[idx] ? String(handedness[idx]).toLowerCase() : "";
      var lbl = raw.indexOf("r") === 0 ? "Right" : (raw.indexOf("l") === 0 ? "Left" : "");
      return { lm: lm, lbl: lbl, x: lm && lm[0] ? lm[0].x : 0.5 };
    });
    if (valid.length >= 2) {
      var a = valid[0], b = valid[1];
      if (a.lbl && b.lbl && a.lbl !== b.lbl) {
        slots[a.lbl] = a.lm;
        slots[b.lbl] = b.lm;
      } else {
        // In unmirrored video buffer, camera-left (smaller raw x) corresponds to physical Right hand in front of camera
        var rFirst = mirroredOutput ? (a.x >= b.x) : (a.x <= b.x);
        slots.Right = rFirst ? a.lm : b.lm;
        slots.Left = rFirst ? b.lm : a.lm;
      }
    } else {
      var sole = valid[0];
      if (twoOn && sole.lbl && sole.lbl === actSlot) {
        slots[actSlot] = sole.lm;
      } else {
        slots[domSlot] = sole.lm;
      }
    }
    return {
      pointer: slots[domSlot] || null,
      action: slots[actSlot] || null,
      pointerRole: dom
    };
  }

  function pointerFromHand(landmarks, mirror, dominant) {
    var point = pointerFrom(landmarks, mirror);
    if (!point) return null;
    if (dominant === "left") point.x = 1 - point.x;
    return point;
  }

  function twoHand(a, b, prevDist) {
    if (!a || !b) return { name: "", dist: 0 };
    var bothPinch = a.name === "pinch" && b.name === "pinch";
    var d = Math.abs((a.x || 0) - (b.x || 0));
    if (!bothPinch) return { name: "", dist: d };
    if (prevDist && d - prevDist > 0.06) return { name: "pinch_zoom_out", dist: d };
    if (prevDist && prevDist - d > 0.06) return { name: "pinch_zoom_in", dist: d };
    return { name: "two_pinch", dist: d };
  }

  function circleTurns(points) {
    if (!points || points.length < 8) return 0;
    var area = 0;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var q = points[(i + 1) % points.length];
      area += p.x * q.y - q.x * p.y;
    }
    return area / 2;
  }

  function knnMatch(sample, library, k) {
    k = k || 3;
    if (!sample || !library || !library.length) return { name: "", distance: 1 };
    var scored = library.map(function (item) {
      var d = 0;
      var n = Math.min(sample.length, item.points.length);
      for (var i = 0; i < n; i++) {
        var dx = sample[i].x - item.points[i].x;
        var dy = sample[i].y - item.points[i].y;
        d += dx * dx + dy * dy;
      }
      return { name: item.name, distance: n ? d / n : 1 };
    }).sort(function (p, q) { return p.distance - q.distance; });
    var top = scored.slice(0, k);
    var votes = {};
    top.forEach(function (row) { votes[row.name] = (votes[row.name] || 0) + 1; });
    var best = "";
    var count = 0;
    Object.keys(votes).forEach(function (name) {
      if (votes[name] > count) { best = name; count = votes[name]; }
    });
    return { name: best, distance: top[0] ? top[0].distance : 1, votes: count };
  }

  function calibrationHint(brightness, faceSize) {
    var light = brightness >= 40 && brightness <= 220;
    var distance = faceSize >= 0.12 && faceSize <= 0.55;
    return { ok: light && distance, light: light, distance: distance };
  }

  var EXTRA = {
    swipe_up: "volume_up",
    swipe_down: "volume_down",
    palm_push: "pause_media",
    circle: "undo",
    pinch_zoom_in: "zoom_in",
    pinch_zoom_out: "zoom_out"
  };

  return {
    DEFAULT_MAP: DEFAULT_MAP,
    EXTRA: EXTRA,
    classifyHand: classifyHand,
    classifyActionHand: classifyActionHand,
    createDebouncer: createDebouncer,
    createSwipe: createSwipe,
    createOneEuro: createOneEuro,
    cursorGain: cursorGain,
    actionFor: actionFor,
    voiceTrigger: voiceTrigger,
    estop: estop,
    judgeLatency: judgeLatency,
    pointerFrom: pointerFrom,
    pointerFromHand: pointerFromHand,
    twoHand: twoHand,
    circleTurns: circleTurns,
    knnMatch: knnMatch,
    calibrationHint: calibrationHint,
    predictPoint: predictPoint,
    cursorStep: cursorStep,
    pickHands: pickHands,
    dist: dist
  };
});
