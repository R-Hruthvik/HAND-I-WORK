# ADR 0002: Adaptive Gesture Debouncing and Velocity Lockout

## Status
Accepted

## Context
Transitioning between hand poses (e.g. from an Open palm to a Fist) naturally passes through intermediate skeletal shapes. In a high-frequency tracking system (60 FPS), these intermediate shapes can satisfy the criteria for other gestures (e.g. a brief Pinch) for 1–2 frames. This resulted in false-positive triggers, such as objects being briefly grabbed or thrown accidentally while the user was simply trying to form a Fist to delete them.

## Decision
1. We will replace the single global `GESTURE_HOLD` parameter with an adaptive, gesture-specific hold count:
   * **Fist**: 6 frames of consecutive agreement required.
   * **Pinch**: 3 frames of consecutive agreement required.
   * **Point / Open**: 1 frame (instantaneous reaction for low-latency selection/release).
2. We will implement a **Velocity Lockout** mechanism. If the hand's spatial velocity exceeds `0.15` units per frame, high-impact state transitions (`Pinch` and `Fist`) will be locked out and ignored.

## Consequences
* **Positive**: Eradicates visual jitter and transient ghost actions during quick movements.
* **Positive**: Accidental object deletions and grabs are eliminated.
* **Negative**: Introduces a minor 3-frame (~50ms) latency to grabs and 6-frame (~100ms) latency to deletions, which is imperceptible to users but provides vast stability gains.
