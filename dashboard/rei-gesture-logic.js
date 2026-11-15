/* Pure gesture mapping. No camera, no network. Node tests require() this file. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ReiGestureLogic = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var TIPS = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
  var PIPS = { thumb: 3, index: 6, middle: 10, ring: 14, pinky: 18 };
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

  function extended(lm, name) {
    return dist(lm[TIPS[name]], lm[0]) > dist(lm[PIPS[name]], lm[0]) * 1.12;
  }

  function classifyHand(landmarks) {
    if (!landmarks || landmarks.length !== 21) return { name: "none", confidence: 0 };
    var index = extended(landmarks, "index");
    var middle = extended(landmarks, "middle");
    var ring = extended(landmarks, "ring");
    var pinky = extended(landmarks, "pinky");
    var thumb = extended(landmarks, "thumb");
    var fingers = [index, middle, ring, pinky];
    var up = fingers.filter(Boolean).length;
    var pinch = dist(landmarks[4], landmarks[8]);
    var indexReach = dist(landmarks[8], landmarks[0]);
    var palmScale = Math.max(0.12, dist(landmarks[9], landmarks[0]));
    var name = "none";
    var confidence = 0.5;
    // A fist also brings the thumb near the index. A pinch keeps the index out from the wrist.
    if (pinch < Math.max(0.07, palmScale * 0.28) && indexReach > 0.18 && up >= 1 && up <= 2) {
      name = "pinch";
      confidence = Math.min(0.98, 0.78 + (Math.max(0.07, palmScale * 0.28) - pinch) * 3);
    } else if (up === 4 || (up === 3 && index && middle && ring)) {
      name = "open_palm";
      confidence = up === 4 ? 0.9 : 0.82;
    } else if (up === 0 && !thumb) {
      name = "fist";
      confidence = 0.88;
    } else if (thumb && up === 0 && landmarks[4].y < landmarks[0].y - 0.02) {
      name = "thumbs_up";
      confidence = 0.86;
    } else if (thumb && up === 0 && landmarks[4].y > landmarks[0].y + 0.02) {
      name = "thumb_down";
      confidence = 0.86;
    } else if (index && middle && !ring && !pinky) {
      name = "two";
      confidence = 0.84;
    } else if (index && !middle && !ring && !pinky) {
      name = "point";
      confidence = 0.84;
    }
    return { name: name, confidence: name === "none" ? 0 : confidence };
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
    var said = text.indexOf("rei dur") !== -1;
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
    if (prevX == null || prevY == null) return { x: nx, y: ny, moved: true };
    var dx = nx - prevX;
    var dy = ny - prevY;
    var d = Math.hypot(dx, dy);
    var dz = deadzone == null ? 0.004 : Math.max(0, Number(deadzone) || 0);
    // Fast sweeps bypass small-jitter deadzone cleanly
    if (d < dz) return { x: prevX, y: prevY, moved: false };
    var mult = sensitivity == null ? 1 : Math.max(0.5, Math.min(2.2, Number(sensitivity) || 1));
    if (d > dz * 3.5) {
      return {
        x: Math.max(0, Math.min(1, prevX + dx * Math.min(1.35, mult))),
        y: Math.max(0, Math.min(1, prevY + dy * Math.min(1.35, mult))),
        moved: true
      };
    }
    return { x: nx, y: ny, moved: true };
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
    dist: dist
  };
});
