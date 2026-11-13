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
    var name = "none";
    var confidence = 0.5;
    // A fist also brings the thumb near the index. A pinch keeps the index out from the wrist.
    if (pinch < 0.07 && indexReach > 0.18 && up >= 1 && up <= 2) {
      name = "pinch";
      confidence = Math.min(0.98, 0.75 + (0.07 - pinch) * 3);
    } else if (up === 4) {
      name = "open_palm";
      confidence = 0.9;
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

  return {
    DEFAULT_MAP: DEFAULT_MAP,
    classifyHand: classifyHand,
    createDebouncer: createDebouncer,
    createSwipe: createSwipe,
    actionFor: actionFor,
    voiceTrigger: voiceTrigger,
    estop: estop,
    judgeLatency: judgeLatency,
    pointerFrom: pointerFrom,
    dist: dist
  };
});
