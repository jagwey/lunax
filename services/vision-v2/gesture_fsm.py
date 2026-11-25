"""Deterministic gesture finite state machine for Lunax Vision v2.

Mirrors `LunaxGestureFsm` in `packages/shared/src/lunaxVision.ts`:
- Pinch-freeze cursor lock + enter/exit hysteresis
- Clutch dwell toggle (fist hold)
- Two-finger scroll & horizontal swipe cooldowns
- Window grab + high-velocity multi-monitor fling
- Face-guard, game-guard, mute, and E-stop suppression
"""
from __future__ import annotations

import math
from dataclasses import dataclass

try:
    from filters import (
        OneEuroFilter1D,
        clamp01,
        classify_hand_pose,
        is_hand_near_face_guard,
    )
    from protocol import (
        GestureBinding,
        GestureDispatchEvent,
        HandFrameInput,
        HandLandmarkPoint,
        PointerCoordinate,
        VisionConfig,
    )
except ImportError:
    from .filters import (
        OneEuroFilter1D,
        clamp01,
        classify_hand_pose,
        is_hand_near_face_guard,
    )
    from .protocol import (
        GestureBinding,
        GestureDispatchEvent,
        HandFrameInput,
        HandLandmarkPoint,
        PointerCoordinate,
        VisionConfig,
    )


@dataclass(frozen=True)
class GestureStepResult:
    active_gesture: str
    pointer: PointerCoordinate | None
    events: tuple[GestureDispatchEvent, ...]
    suppressed_by: str | None
    clutch_active: bool
    pinch_frozen: bool
    face_guard_suppressed: bool
    hand_count: int


class LunaxGestureFsm:
    """Pure deterministic gesture FSM mirroring TypeScript `LunaxGestureFsm`."""

    def __init__(self, config: VisionConfig | None = None) -> None:
        self.config = config if config is not None else VisionConfig()
        self._filter_x = OneEuroFilter1D(
            self.config.one_euro_min_cutoff,
            self.config.one_euro_beta,
            self.config.one_euro_d_cutoff,
        )
        self._filter_y = OneEuroFilter1D(
            self.config.one_euro_min_cutoff,
            self.config.one_euro_beta,
            self.config.one_euro_d_cutoff,
        )
        self._event_seq = 0
        self.muted = False
        self.game_guard_active = False
        self.estop_active = False

        self.active_gesture = "none"
        self.pointer: PointerCoordinate | None = None
        self._last_committed: tuple[float, float] | None = None

        self.pinch_active = False
        self.pinch_dragging = False
        self._pinch_start_ms = 0
        self._pinch_frozen_pointer: tuple[float, float] | None = None
        self._pinch_cooldown_until_ms = 0

        self._right_click_active = False
        self._right_click_cooldown_until_ms = 0

        self._double_click_active = False
        self._double_click_cooldown_until_ms = 0

        self.clutch_active = False
        self._fist_start_ms: int | None = None
        self._fist_toggled_clutch = False
        self._clutch_cooldown_until_ms = 0

        self._two_finger_prev: tuple[float, float, int] | None = None
        self._scroll_cooldown_until_ms = 0
        self._swipe_cooldown_until_ms = 0

        self.window_grab_active = False
        self._window_grab_prev: tuple[float, float, int] | None = None
        self._window_fling_cooldown_until_ms = 0

        self._radial_hold_start_ms: int | None = None
        self._radial_cooldown_until_ms = 0

        self._wake_hold_start_ms: int | None = None
        self._wake_cooldown_until_ms = 0

        self._estop_hold_start_ms: int | None = None
        self._estop_cooldown_until_ms = 0

        self.face_guard_suppressed = False

    def update_config(self, config: VisionConfig) -> None:
        self.config = config
        self._filter_x.configure(
            config.one_euro_min_cutoff,
            config.one_euro_beta,
            config.one_euro_d_cutoff,
        )
        self._filter_y.configure(
            config.one_euro_min_cutoff,
            config.one_euro_beta,
            config.one_euro_d_cutoff,
        )

    def set_muted(self, muted: bool) -> None:
        self.muted = bool(muted)

    def set_game_guard(self, active: bool) -> None:
        self.game_guard_active = bool(active)

    @property
    def pinch_frozen(self) -> bool:
        return self._pinch_frozen_pointer is not None and not self.pinch_dragging

    def reset(self) -> None:
        self._filter_x.reset()
        self._filter_y.reset()
        self.active_gesture = "none"
        self.pointer = None
        self._last_committed = None
        self.pinch_active = False
        self.pinch_dragging = False
        self._pinch_start_ms = 0
        self._pinch_frozen_pointer = None
        self._pinch_cooldown_until_ms = 0
        self._right_click_active = False
        self._right_click_cooldown_until_ms = 0
        self._double_click_active = False
        self._double_click_cooldown_until_ms = 0
        self.clutch_active = False
        self._fist_start_ms = None
        self._fist_toggled_clutch = False
        self._clutch_cooldown_until_ms = 0
        self._two_finger_prev = None
        self._scroll_cooldown_until_ms = 0
        self._swipe_cooldown_until_ms = 0
        self.window_grab_active = False
        self._window_grab_prev = None
        self._window_fling_cooldown_until_ms = 0
        self._radial_hold_start_ms = None
        self._radial_cooldown_until_ms = 0
        self._wake_hold_start_ms = None
        self._wake_cooldown_until_ms = 0
        self._estop_hold_start_ms = None
        self._estop_cooldown_until_ms = 0
        self.estop_active = False
        self.face_guard_suppressed = False

    def _get_binding(self, gesture: str) -> GestureBinding | None:
        for binding in self.config.bindings:
            if binding.gesture == gesture:
                return binding
        return None

    def _is_gesture_enabled(self, gesture: str) -> bool:
        binding = self._get_binding(gesture)
        if binding is None:
            return True
        if not binding.enabled:
            return False
        if binding.hand_mode != "both" and binding.hand_mode != self.config.hand_mode:
            return False
        return True

    def _next_id(self, gesture: str) -> str:
        self._event_seq += 1
        return f"gv2_{self._event_seq}_{gesture}"

    def _emit(
        self,
        events: list[GestureDispatchEvent],
        *,
        timestamp_ms: int,
        gesture: str,
        phase: str,
        hand: str | None,
        confidence: float,
        pointer: PointerCoordinate | None,
        delta_x: float | None = None,
        delta_y: float | None = None,
        velocity_x: float | None = None,
        velocity_y: float | None = None,
        target_direction: str | None = None,
        suppressed_by: str | None = None,
    ) -> bool:
        if not self._is_gesture_enabled(gesture):
            return False
        binding = self._get_binding(gesture)
        events.append(
            GestureDispatchEvent(
                id=self._next_id(gesture),
                timestamp_ms=timestamp_ms,
                gesture=gesture,
                phase=phase,
                hand=hand,
                confidence=confidence,
                pointer=pointer,
                delta_x=delta_x,
                delta_y=delta_y,
                velocity_x=velocity_x,
                velocity_y=velocity_y,
                target_direction=target_direction,
                suppressed_by=suppressed_by,
                action=binding.action if binding is not None else None,
            )
        )
        return True

    def _release_active_latches(
        self,
        events: list[GestureDispatchEvent],
        timestamp_ms: int,
        suppressed_by: str | None,
    ) -> None:
        if self.pinch_dragging:
            self._emit(
                events,
                timestamp_ms=timestamp_ms,
                gesture="pinch_drag",
                phase="end",
                hand=self.config.dominant_hand,
                confidence=1.0,
                pointer=self.pointer,
                suppressed_by=suppressed_by,
            )
        if self.window_grab_active:
            self._emit(
                events,
                timestamp_ms=timestamp_ms,
                gesture="window_grab",
                phase="end",
                hand=self.config.dominant_hand,
                confidence=1.0,
                pointer=self.pointer,
                suppressed_by=suppressed_by,
            )
        self.pinch_active = False
        self.pinch_dragging = False
        self._pinch_frozen_pointer = None
        self._right_click_active = False
        self._double_click_active = False
        self.window_grab_active = False
        self._window_grab_prev = None
        self._two_finger_prev = None
        self._fist_start_ms = None
        self._fist_toggled_clutch = False
        self._radial_hold_start_ms = None
        self._wake_hold_start_ms = None
        self._estop_hold_start_ms = None
        self.active_gesture = "none"

    def _filter_pointer(
        self,
        landmarks: tuple[HandLandmarkPoint, ...],
        timestamp_ms: int,
        frozen: bool,
    ) -> PointerCoordinate:
        if frozen and self._pinch_frozen_pointer is not None:
            return PointerCoordinate(
                x=self._pinch_frozen_pointer[0],
                y=self._pinch_frozen_pointer[1],
                frozen=True,
            )

        idx_tip = landmarks[8]
        raw_x = clamp01(1.0 - idx_tip.x if self.config.mirror_x else idx_tip.x)
        raw_y = clamp01(idx_tip.y)
        t_sec = timestamp_ms / 1000.0
        fx = clamp01(self._filter_x.filter(raw_x, t_sec))
        fy = clamp01(self._filter_y.filter(raw_y, t_sec))

        if self._last_committed is not None:
            movement = math.hypot(fx - self._last_committed[0], fy - self._last_committed[1])
            if movement < self.config.deadzone:
                return PointerCoordinate(
                    x=self._last_committed[0],
                    y=self._last_committed[1],
                    frozen=False,
                )

        self._last_committed = (fx, fy)
        return PointerCoordinate(x=fx, y=fy, frozen=False)

    def step(self, frame: HandFrameInput) -> GestureStepResult:
        events: list[GestureDispatchEvent] = []
        ts = frame.timestamp_ms

        if self.muted or frame.muted:
            self.face_guard_suppressed = False
            self._release_active_latches(events, ts, "muted")
            return GestureStepResult(
                active_gesture="none",
                pointer=self.pointer,
                events=tuple(events),
                suppressed_by="muted",
                clutch_active=self.clutch_active,
                pinch_frozen=False,
                face_guard_suppressed=False,
                hand_count=len(frame.hands),
            )

        effective_game_guard = (
            self.config.game_guard_enabled
            and not self.config.game_guard_override
            and (self.game_guard_active or frame.game_guard_active)
        )
        if effective_game_guard:
            self.face_guard_suppressed = False
            self._release_active_latches(events, ts, "game_guard")
            return GestureStepResult(
                active_gesture="none",
                pointer=self.pointer,
                events=tuple(events),
                suppressed_by="game_guard",
                clutch_active=self.clutch_active,
                pinch_frozen=False,
                face_guard_suppressed=False,
                hand_count=len(frame.hands),
            )

        valid_hands = [h for h in frame.hands if len(h.landmarks) >= 21]
        if self.config.face_guard_enabled and frame.face_box is not None:
            usable_hands = [
                h for h in valid_hands if not is_hand_near_face_guard(h.landmarks, frame.face_box)
            ]
        else:
            usable_hands = valid_hands

        self.face_guard_suppressed = len(valid_hands) > 0 and len(usable_hands) == 0
        if self.face_guard_suppressed:
            self._release_active_latches(events, ts, "face_guard")
            return GestureStepResult(
                active_gesture="none",
                pointer=self.pointer,
                events=tuple(events),
                suppressed_by="face_guard",
                clutch_active=self.clutch_active,
                pinch_frozen=False,
                face_guard_suppressed=True,
                hand_count=len(valid_hands),
            )

        if not usable_hands:
            self.estop_active = False
            self._release_active_latches(events, ts, None)
            return GestureStepResult(
                active_gesture="none",
                pointer=self.pointer,
                events=tuple(events),
                suppressed_by=None,
                clutch_active=self.clutch_active,
                pinch_frozen=False,
                face_guard_suppressed=False,
                hand_count=0,
            )

        dominant = self.config.dominant_hand
        non_dominant = "left" if dominant == "right" else "right"

        pointer_hand = next((h for h in usable_hands if h.handedness == dominant), None)
        if pointer_hand is None and self.config.hand_mode == "single_hand":
            pointer_hand = usable_hands[0]
        action_hand = (
            next((h for h in usable_hands if h.handedness == non_dominant), None)
            if self.config.hand_mode == "two_hand"
            else None
        )

        pointer_class = (
            classify_hand_pose(
                pointer_hand.landmarks,
                prev_pinch=(self.config.hand_mode == "single_hand" and self.pinch_active),
                prev_middle_pinch=(
                    self.config.hand_mode == "single_hand" and self._right_click_active
                ),
                enter_threshold=self.config.pinch_enter_threshold,
                exit_threshold=self.config.pinch_exit_threshold,
            )
            if pointer_hand is not None
            else None
        )

        action_class = (
            classify_hand_pose(
                action_hand.landmarks,
                prev_pinch=(self.config.hand_mode == "two_hand" and self.pinch_active),
                prev_middle_pinch=False,
                enter_threshold=self.config.pinch_enter_threshold,
                exit_threshold=self.config.pinch_exit_threshold,
            )
            if action_hand is not None
            else None
        )

        both_open_palms = (
            pointer_class is not None
            and pointer_class.pose == "open_palm"
            and action_class is not None
            and action_class.pose == "open_palm"
        )
        thumb_down_stop = pointer_class is not None and pointer_class.pose == "thumb_down"
        if both_open_palms or thumb_down_stop:
            if self._estop_hold_start_ms is None:
                self._estop_hold_start_ms = ts
            estop_binding = self._get_binding("estop")
            hold_req = estop_binding.requires_hold_ms if estop_binding else 260
            cooldown = estop_binding.cooldown_ms if estop_binding else 800
            if ts - self._estop_hold_start_ms >= hold_req and ts >= self._estop_cooldown_until_ms:
                self._release_active_latches(events, ts, "estop")
                self.estop_active = True
                self._estop_cooldown_until_ms = ts + cooldown
                self.active_gesture = "estop"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="estop",
                    phase="trigger",
                    hand=pointer_hand.handedness if pointer_hand else None,
                    confidence=pointer_class.confidence if pointer_class else 0.9,
                    pointer=self.pointer,
                )
                return GestureStepResult(
                    active_gesture="estop",
                    pointer=self.pointer,
                    events=tuple(events),
                    suppressed_by="estop",
                    clutch_active=self.clutch_active,
                    pinch_frozen=False,
                    face_guard_suppressed=False,
                    hand_count=len(usable_hands),
                )
        else:
            self._estop_hold_start_ms = None
            self.estop_active = False

        # Clutch dwell toggle on pointer hand fist.
        if pointer_hand is not None and pointer_class is not None and pointer_class.pose == "fist":
            if self._fist_start_ms is None:
                self._fist_start_ms = ts
                self._fist_toggled_clutch = False
            if (
                not self._fist_toggled_clutch
                and ts - self._fist_start_ms >= self.config.clutch_dwell_ms
                and ts >= self._clutch_cooldown_until_ms
            ):
                self.clutch_active = not self.clutch_active
                self._fist_toggled_clutch = True
                clutch_binding = self._get_binding("clutch_pause")
                self._clutch_cooldown_until_ms = ts + (
                    clutch_binding.cooldown_ms if clutch_binding else 350
                )
                if self.clutch_active:
                    self.pinch_active = False
                    self.pinch_dragging = False
                    self._pinch_frozen_pointer = None
                    self._two_finger_prev = None
                self.active_gesture = "clutch_pause"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="clutch_pause",
                    phase="start" if self.clutch_active else "end",
                    hand=pointer_hand.handedness,
                    confidence=pointer_class.confidence,
                    pointer=self.pointer,
                )
            if self.clutch_active:
                frozen_pt = (
                    PointerCoordinate(x=self.pointer.x, y=self.pointer.y, frozen=True)
                    if self.pointer is not None
                    else None
                )
                return GestureStepResult(
                    active_gesture="clutch_pause",
                    pointer=frozen_pt,
                    events=tuple(events),
                    suppressed_by="clutch",
                    clutch_active=True,
                    pinch_frozen=False,
                    face_guard_suppressed=False,
                    hand_count=len(usable_hands),
                )
        else:
            self._fist_start_ms = None
            self._fist_toggled_clutch = False

        if self.clutch_active:
            frozen_pt = (
                PointerCoordinate(x=self.pointer.x, y=self.pointer.y, frozen=True)
                if self.pointer is not None
                else None
            )
            return GestureStepResult(
                active_gesture="clutch_pause",
                pointer=frozen_pt,
                events=tuple(events),
                suppressed_by="clutch",
                clutch_active=True,
                pinch_frozen=False,
                face_guard_suppressed=False,
                hand_count=len(usable_hands),
            )

        pinch_source_hand = action_hand if self.config.hand_mode == "two_hand" else pointer_hand
        pinch_source_class = action_class if self.config.hand_mode == "two_hand" else pointer_class
        is_pinching_now = pinch_source_class is not None and pinch_source_class.pose == "pinch"

        if pointer_hand is not None:
            if is_pinching_now and not self.pinch_active:
                if self._last_committed is not None:
                    anchor_x, anchor_y = self._last_committed
                else:
                    initial_pt = self._filter_pointer(pointer_hand.landmarks, ts, False)
                    anchor_x, anchor_y = initial_pt.x, initial_pt.y
                self._pinch_frozen_pointer = (anchor_x, anchor_y)
                self.pointer = PointerCoordinate(x=anchor_x, y=anchor_y, frozen=True)
            else:
                should_freeze = is_pinching_now and not self.pinch_dragging
                self.pointer = self._filter_pointer(pointer_hand.landmarks, ts, should_freeze)

        if is_pinching_now and pinch_source_hand is not None and pinch_source_class is not None:
            if not self.pinch_active:
                self.pinch_active = True
                self.pinch_dragging = False
                self._pinch_start_ms = ts
                if self.pointer is not None and self._pinch_frozen_pointer is None:
                    self._pinch_frozen_pointer = (self.pointer.x, self.pointer.y)
                self.active_gesture = "pinch_click"
            elif (
                not self.pinch_dragging
                and ts - self._pinch_start_ms >= self.config.pinch_drag_hold_ms
            ):
                self.pinch_dragging = True
                self._pinch_frozen_pointer = None
                if pointer_hand is not None:
                    self.pointer = self._filter_pointer(pointer_hand.landmarks, ts, False)
                self.active_gesture = "pinch_drag"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="pinch_drag",
                    phase="start",
                    hand=pinch_source_hand.handedness,
                    confidence=pinch_source_class.confidence,
                    pointer=self.pointer,
                )
            elif self.pinch_dragging:
                self.active_gesture = "pinch_drag"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="pinch_drag",
                    phase="hold",
                    hand=pinch_source_hand.handedness,
                    confidence=pinch_source_class.confidence,
                    pointer=self.pointer,
                )
        elif self.pinch_active:
            click_pointer = (
                PointerCoordinate(
                    x=self._pinch_frozen_pointer[0],
                    y=self._pinch_frozen_pointer[1],
                    frozen=True,
                )
                if self._pinch_frozen_pointer is not None
                else self.pointer
            )
            if self.pinch_dragging:
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="pinch_drag",
                    phase="end",
                    hand=pinch_source_hand.handedness if pinch_source_hand else dominant,
                    confidence=0.9,
                    pointer=self.pointer,
                )
            elif ts >= self._pinch_cooldown_until_ms:
                click_binding = self._get_binding("pinch_click")
                self._pinch_cooldown_until_ms = ts + (
                    click_binding.cooldown_ms if click_binding else 140
                )
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="pinch_click",
                    phase="trigger",
                    hand=pinch_source_hand.handedness if pinch_source_hand else dominant,
                    confidence=0.92,
                    pointer=click_pointer,
                )
            self.pinch_active = False
            self.pinch_dragging = False
            self._pinch_frozen_pointer = None
            self.active_gesture = "none"

        is_right_click = (
            action_class is not None and action_class.pose == "two"
            if self.config.hand_mode == "two_hand"
            else pointer_class is not None and pointer_class.pose == "middle_pinch"
        )
        if is_right_click:
            if not self._right_click_active and ts >= self._right_click_cooldown_until_ms:
                self._right_click_active = True
                rc_binding = self._get_binding("right_click")
                self._right_click_cooldown_until_ms = ts + (
                    rc_binding.cooldown_ms if rc_binding else 320
                )
                self.active_gesture = "right_click"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="right_click",
                    phase="trigger",
                    hand=(
                        action_hand.handedness
                        if self.config.hand_mode == "two_hand" and action_hand is not None
                        else (pointer_hand.handedness if pointer_hand is not None else dominant)
                    ),
                    confidence=(
                        action_class.confidence
                        if self.config.hand_mode == "two_hand" and action_class is not None
                        else (pointer_class.confidence if pointer_class is not None else 0.88)
                    ),
                    pointer=self.pointer,
                )
        else:
            self._right_click_active = False

        if self.config.hand_mode == "two_hand" and action_hand is not None and action_class is not None:
            if action_class.pose == "fist":
                if not self._double_click_active and ts >= self._double_click_cooldown_until_ms:
                    self._double_click_active = True
                    dc_binding = self._get_binding("double_click")
                    self._double_click_cooldown_until_ms = ts + (
                        dc_binding.cooldown_ms if dc_binding else 380
                    )
                    self.active_gesture = "double_click"
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture="double_click",
                        phase="trigger",
                        hand=action_hand.handedness,
                        confidence=action_class.confidence,
                        pointer=self.pointer,
                    )
            else:
                self._double_click_active = False

            if action_class.pose == "open_palm" and not both_open_palms:
                if self._radial_hold_start_ms is None:
                    self._radial_hold_start_ms = ts
                radial_binding = self._get_binding("radial_menu")
                hold_req = radial_binding.requires_hold_ms if radial_binding else 360
                cooldown = radial_binding.cooldown_ms if radial_binding else 600
                if ts - self._radial_hold_start_ms >= hold_req and ts >= self._radial_cooldown_until_ms:
                    self._radial_cooldown_until_ms = ts + cooldown
                    self._radial_hold_start_ms = ts
                    self.active_gesture = "radial_menu"
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture="radial_menu",
                        phase="trigger",
                        hand=action_hand.handedness,
                        confidence=action_class.confidence,
                        pointer=self.pointer,
                    )
            else:
                self._radial_hold_start_ms = None
        else:
            self._double_click_active = False
            self._radial_hold_start_ms = None

        if pointer_hand is not None and pointer_class is not None and pointer_class.pose == "spider":
            palm_x = clamp01(
                1.0 - pointer_hand.landmarks[9].x
                if self.config.mirror_x
                else pointer_hand.landmarks[9].x
            )
            palm_y = clamp01(pointer_hand.landmarks[9].y)
            if not self.window_grab_active:
                self.window_grab_active = True
                self._window_grab_prev = (palm_x, palm_y, ts)
                self.active_gesture = "window_grab"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="window_grab",
                    phase="start",
                    hand=pointer_hand.handedness,
                    confidence=pointer_class.confidence,
                    pointer=self.pointer,
                )
            elif self._window_grab_prev is not None:
                prev_x, prev_y, prev_t = self._window_grab_prev
                dt_sec = max(0.008, (ts - prev_t) / 1000.0)
                dx = palm_x - prev_x
                dy = palm_y - prev_y
                vx = dx / dt_sec
                vy = dy / dt_sec
                self._window_grab_prev = (palm_x, palm_y, ts)

                if (
                    abs(vx) >= self.config.window_fling_velocity_threshold
                    and abs(vx) > abs(vy) * 1.4
                    and ts >= self._window_fling_cooldown_until_ms
                ):
                    fling_binding = self._get_binding("window_fling")
                    self._window_fling_cooldown_until_ms = ts + (
                        fling_binding.cooldown_ms if fling_binding else 650
                    )
                    self.window_grab_active = False
                    self._window_grab_prev = None
                    self.active_gesture = "window_fling"
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture="window_fling",
                        phase="trigger",
                        hand=pointer_hand.handedness,
                        confidence=pointer_class.confidence,
                        pointer=self.pointer,
                        delta_x=dx,
                        delta_y=dy,
                        velocity_x=vx,
                        velocity_y=vy,
                        target_direction="left" if vx < 0 else "right",
                    )
                else:
                    self.active_gesture = "window_grab"
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture="window_grab",
                        phase="hold",
                        hand=pointer_hand.handedness,
                        confidence=pointer_class.confidence,
                        pointer=self.pointer,
                        delta_x=dx,
                        delta_y=dy,
                        velocity_x=vx,
                        velocity_y=vy,
                    )
        elif self.window_grab_active:
            self.window_grab_active = False
            self._window_grab_prev = None
            self._emit(
                events,
                timestamp_ms=ts,
                gesture="window_grab",
                phase="end",
                hand=pointer_hand.handedness if pointer_hand else dominant,
                confidence=0.9,
                pointer=self.pointer,
            )

        if pointer_hand is not None and pointer_class is not None and pointer_class.pose == "two":
            idx_tip = pointer_hand.landmarks[8]
            mid_tip = pointer_hand.landmarks[12]
            raw_mid_x = (idx_tip.x + mid_tip.x) / 2.0
            mid_x = clamp01(1.0 - raw_mid_x if self.config.mirror_x else raw_mid_x)
            mid_y = clamp01((idx_tip.y + mid_tip.y) / 2.0)
            if self._two_finger_prev is not None:
                prev_x, prev_y, prev_t = self._two_finger_prev
                dt_sec = max(0.008, (ts - prev_t) / 1000.0)
                dx = mid_x - prev_x
                dy = mid_y - prev_y
                vx = dx / dt_sec
                vy = dy / dt_sec
                if (
                    abs(vx) >= self.config.swipe_velocity_threshold
                    and abs(vx) > abs(vy) * 1.5
                    and ts >= self._swipe_cooldown_until_ms
                ):
                    swipe_gesture = "swipe_left" if vx < 0 else "swipe_right"
                    self._swipe_cooldown_until_ms = ts + self.config.swipe_cooldown_ms
                    self._scroll_cooldown_until_ms = max(self._scroll_cooldown_until_ms, ts + 220)
                    self.active_gesture = swipe_gesture
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture=swipe_gesture,
                        phase="trigger",
                        hand=pointer_hand.handedness,
                        confidence=pointer_class.confidence,
                        pointer=self.pointer,
                        delta_x=dx,
                        delta_y=dy,
                        velocity_x=vx,
                        velocity_y=vy,
                        target_direction="left" if vx < 0 else "right",
                    )
                elif abs(dy) >= 0.012 and ts >= self._scroll_cooldown_until_ms:
                    self._scroll_cooldown_until_ms = ts + self.config.scroll_cooldown_ms
                    self.active_gesture = "scroll"
                    self._emit(
                        events,
                        timestamp_ms=ts,
                        gesture="scroll",
                        phase="trigger",
                        hand=pointer_hand.handedness,
                        confidence=pointer_class.confidence,
                        pointer=self.pointer,
                        delta_x=dx,
                        delta_y=dy * self.config.scroll_sensitivity,
                        velocity_y=vy,
                        target_direction="up" if dy < 0 else "down",
                    )
            self._two_finger_prev = (mid_x, mid_y, ts)
        else:
            self._two_finger_prev = None

        if (
            pointer_hand is not None
            and pointer_class is not None
            and pointer_class.pose == "open_palm"
            and not both_open_palms
        ):
            if self._wake_hold_start_ms is None:
                self._wake_hold_start_ms = ts
            wake_binding = self._get_binding("open_palm_wake")
            hold_req = wake_binding.requires_hold_ms if wake_binding else 450
            cooldown = wake_binding.cooldown_ms if wake_binding else 900
            if ts - self._wake_hold_start_ms >= hold_req and ts >= self._wake_cooldown_until_ms:
                self._wake_cooldown_until_ms = ts + cooldown
                self._wake_hold_start_ms = ts
                self.active_gesture = "open_palm_wake"
                self._emit(
                    events,
                    timestamp_ms=ts,
                    gesture="open_palm_wake",
                    phase="trigger",
                    hand=pointer_hand.handedness,
                    confidence=pointer_class.confidence,
                    pointer=self.pointer,
                )
        else:
            self._wake_hold_start_ms = None

        if not events and not self.pinch_active and not self.window_grab_active:
            if pointer_class is not None and pointer_class.pose == "point":
                self.active_gesture = "point"
            elif pointer_class is not None and pointer_class.pose == "two":
                self.active_gesture = "scroll"
            else:
                self.active_gesture = "none"

        return GestureStepResult(
            active_gesture=self.active_gesture,
            pointer=self.pointer,
            events=tuple(events),
            suppressed_by=None,
            clutch_active=self.clutch_active,
            pinch_frozen=self.pinch_frozen,
            face_guard_suppressed=False,
            hand_count=len(usable_hands),
        )
