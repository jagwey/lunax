/* Rei gesture mapping, debounce, and the either-one voice trigger.
   node tests/js/test_rei_gesture.js
*/
const assert = require("node:assert/strict");
const L = require("../../dashboard/rei-gesture-logic.js");

function lm(points) {
  const hand = [];
  for (let i = 0; i < 21; i++) hand.push({ x: 0.5, y: 0.7, z: 0 });
  Object.keys(points).forEach((i) => { hand[i] = points[i]; });
  return hand;
}

const wrist = { x: 0.5, y: 0.8, z: 0 };
function far(nameTip, x, y) { return { [nameTip]: { x, y, z: 0 } }; }

const open = lm(Object.assign({ 0: wrist },
  { 8: { x: 0.42, y: 0.2, z: 0 }, 6: { x: 0.44, y: 0.55, z: 0 },
    12: { x: 0.5, y: 0.18, z: 0 }, 10: { x: 0.5, y: 0.55, z: 0 },
    16: { x: 0.58, y: 0.22, z: 0 }, 14: { x: 0.56, y: 0.55, z: 0 },
    20: { x: 0.66, y: 0.28, z: 0 }, 18: { x: 0.62, y: 0.58, z: 0 },
    4: { x: 0.3, y: 0.5, z: 0 }, 3: { x: 0.38, y: 0.62, z: 0 } }));
assert.equal(L.classifyHand(open).name, "open_palm");

const fist = lm({ 0: wrist,
  8: { x: 0.52, y: 0.72, z: 0 }, 6: { x: 0.5, y: 0.6, z: 0 },
  12: { x: 0.5, y: 0.72, z: 0 }, 10: { x: 0.5, y: 0.6, z: 0 },
  16: { x: 0.48, y: 0.72, z: 0 }, 14: { x: 0.48, y: 0.6, z: 0 },
  20: { x: 0.46, y: 0.72, z: 0 }, 18: { x: 0.46, y: 0.6, z: 0 },
  4: { x: 0.55, y: 0.74, z: 0 }, 3: { x: 0.55, y: 0.62, z: 0 } });
assert.equal(L.classifyHand(fist).name, "fist");

const point = lm({ 0: wrist,
  8: { x: 0.5, y: 0.15, z: 0 }, 6: { x: 0.5, y: 0.55, z: 0 },
  12: { x: 0.52, y: 0.72, z: 0 }, 10: { x: 0.52, y: 0.6, z: 0 },
  16: { x: 0.56, y: 0.72, z: 0 }, 14: { x: 0.56, y: 0.6, z: 0 },
  20: { x: 0.6, y: 0.72, z: 0 }, 18: { x: 0.6, y: 0.6, z: 0 },
  4: { x: 0.4, y: 0.74, z: 0 }, 3: { x: 0.42, y: 0.62, z: 0 } });
assert.equal(L.classifyHand(point).name, "point");

const pinch = lm({ 0: wrist,
  8: { x: 0.4, y: 0.5, z: 0 }, 6: { x: 0.44, y: 0.6, z: 0 },
  4: { x: 0.41, y: 0.51, z: 0 }, 3: { x: 0.45, y: 0.62, z: 0 },
  12: { x: 0.5, y: 0.72, z: 0 }, 10: { x: 0.5, y: 0.6, z: 0 },
  16: { x: 0.55, y: 0.72, z: 0 }, 14: { x: 0.55, y: 0.6, z: 0 },
  20: { x: 0.6, y: 0.72, z: 0 }, 18: { x: 0.6, y: 0.6, z: 0 } });
assert.equal(L.classifyHand(pinch).name, "pinch");

const up = lm({ 0: wrist,
  4: { x: 0.35, y: 0.4, z: 0 }, 3: { x: 0.42, y: 0.65, z: 0 },
  8: { x: 0.52, y: 0.74, z: 0 }, 6: { x: 0.5, y: 0.6, z: 0 },
  12: { x: 0.5, y: 0.74, z: 0 }, 10: { x: 0.5, y: 0.6, z: 0 },
  16: { x: 0.55, y: 0.74, z: 0 }, 14: { x: 0.55, y: 0.6, z: 0 },
  20: { x: 0.6, y: 0.74, z: 0 }, 18: { x: 0.58, y: 0.6, z: 0 } });
assert.equal(L.classifyHand(up).name, "thumbs_up");

const deb = L.createDebouncer(300);
assert.equal(deb("fist", 0).fire, false);
assert.equal(deb("fist", 299).fire, false);
assert.equal(deb("fist", 300).fire, true);
assert.equal(deb("fist", 500).fire, false, "one fire per hold");
assert.equal(deb("open_palm", 501).fire, false);
assert.equal(deb("open_palm", 801).fire, true);

assert.equal(L.actionFor("open_palm"), "wake");
assert.equal(L.actionFor("fist"), "cancel");
assert.equal(L.actionFor("pinch"), "click");
assert.equal(L.actionFor("swipe_left"), "panel_prev");
assert.equal(L.actionFor("thumbs_up"), "confirm");
assert.equal(L.actionFor("thumb_down"), "privacy_mute");

const either = { voiceEnabled: true, voiceOnEither: true };
assert.equal(L.voiceTrigger({ gesture: "open_palm", wake: false }, either), true);
assert.equal(L.voiceTrigger({ gesture: "fist", wake: true }, either), true);
assert.equal(L.voiceTrigger({ gesture: "fist", wake: false }, either), false);
assert.equal(L.estop("Rei dur", "fist"), true);
assert.equal(L.estop("Rei dur", "open_palm"), false);
assert.equal(L.estop("merhaba", "fist"), false);

const t0 = Date.now();
const mapped = L.actionFor("pinch");
const dt = Date.now() - t0;
assert.equal(mapped, "click");
assert.equal(L.judgeLatency(dt).ok, true);
assert.equal(L.judgeLatency(149).ok, true);
assert.equal(L.judgeLatency(150).ok, false);

const swipe = L.createSwipe(0.18, 700);
assert.equal(swipe("two", 0.8, 0), "");
assert.equal(swipe("two", 0.5, 200), "swipe_left");

const euro = L.createOneEuro(1, 0);
const a = euro(0, 0, 0);
const b = euro(1, 0, 100);
assert.ok(b.x > 0 && b.x < 1, "one euro does not jump to the raw point");
assert.equal(L.cursorGain(0.1), 0.55);
assert.equal(L.cursorGain(2), 1.6);
assert.equal(L.pointerFromHand([{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0.2,y:0.3}], true, "right").x, 0.8);
const zoom = L.twoHand({name:"pinch", x:0.2}, {name:"pinch", x:0.8}, 0.2);
assert.equal(zoom.name, "pinch_zoom_out");
const ring = [];
for (let i = 0; i < 12; i++) ring.push({x: Math.cos(i / 12 * Math.PI * 2), y: Math.sin(i / 12 * Math.PI * 2)});
assert.ok(Math.abs(L.circleTurns(ring)) > 0.5);
const lib = [
  {name:"hi", points:[{x:0,y:0},{x:1,y:0}]},
  {name:"hi", points:[{x:0.1,y:0},{x:1,y:0.1}]},
  {name:"hi", points:[{x:0,y:0.1},{x:0.9,y:0}]},
  {name:"no", points:[{x:1,y:1},{x:0,y:1}]}
];
assert.equal(L.knnMatch([{x:0,y:0},{x:1,y:0}], lib, 3).name, "hi");
assert.equal(L.EXTRA.swipe_up, "volume_up");
assert.equal(L.EXTRA.circle, "undo");
assert.equal(L.EXTRA.palm_push, "pause_media");
assert.equal(L.calibrationHint(180, 0.2).ok, true);
assert.equal(L.calibrationHint(10, 0.2).light, false);
assert.equal(L.calibrationHint(180, 0.02).distance, false);

// Desk-distance scale-invariant pinch check (palmScale=0.08 -> 0.05 gap must NOT false-pinch)
const smallPt = lm({
  0: { x: 0.5, y: 0.6, z: 0 },
  5: { x: 0.48, y: 0.54, z: 0 },
  9: { x: 0.5, y: 0.52, z: 0 },
  17: { x: 0.53, y: 0.54, z: 0 },
  6: { x: 0.48, y: 0.49, z: 0 },
  8: { x: 0.48, y: 0.44, z: 0 },
  4: { x: 0.43, y: 0.46, z: 0 }
});
assert.equal(L.classifyHand(smallPt).name, "point");

// No recursive cursor overshoot rebound
const stp = L.cursorStep(0.55, 0.55, 0.50, 0.50, 0.004, 1.8);
assert.equal(stp.x, 0.55);
assert.equal(stp.y, 0.55);

// Physical hand picker preserves Right pointer & Left action slots cleanly, and Left NEVER steers in two-hand mode
const picked = L.pickHands([open, fist], ["Left", "Right"], "right", false, true);
assert.equal(picked.pointer, fist);
assert.equal(picked.action, open);
const leftOnlyTwo = L.pickHands([point], ["Left"], "right", false, true);
assert.equal(leftOnlyTwo.pointer, null);
assert.equal(leftOnlyTwo.action, point);
const leftOnlyOne = L.pickHands([point], ["Left"], "right", false, false);
assert.equal(leftOnlyOne.pointer, point);

// Action-hand vocabulary: OK pinch vs V sign vs fist vs open palm
const okLeft = lm({
  0: wrist,
  12: { x: 0.45, y: 0.2, z: 0 }, 10: { x: 0.46, y: 0.55, z: 0 },
  16: { x: 0.55, y: 0.22, z: 0 }, 14: { x: 0.54, y: 0.55, z: 0 },
  20: { x: 0.65, y: 0.28, z: 0 }, 18: { x: 0.62, y: 0.58, z: 0 },
  6: { x: 0.44, y: 0.58, z: 0 }, 8: { x: 0.40, y: 0.50, z: 0 },
  4: { x: 0.405, y: 0.505, z: 0 }, 3: { x: 0.45, y: 0.62, z: 0 }
});
const vLeft = lm({
  0: wrist,
  8: { x: 0.44, y: 0.20, z: 0 }, 6: { x: 0.45, y: 0.55, z: 0 },
  12: { x: 0.54, y: 0.20, z: 0 }, 10: { x: 0.52, y: 0.55, z: 0 },
  16: { x: 0.56, y: 0.72, z: 0 }, 14: { x: 0.56, y: 0.60, z: 0 },
  20: { x: 0.60, y: 0.72, z: 0 }, 18: { x: 0.60, y: 0.60, z: 0 },
  4: { x: 0.40, y: 0.72, z: 0 }, 3: { x: 0.42, y: 0.62, z: 0 }
});
assert.equal(L.classifyActionHand(okLeft).name, "pinch");
assert.equal(L.classifyActionHand(vLeft).name, "vsign");
assert.equal(L.classifyActionHand(fist).name, "fist");
assert.equal(L.classifyActionHand(open).name, "open");

console.log("rei gesture: classify, debounce, either-trigger, estop, latency, euro, knn");
