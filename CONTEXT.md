# Domain Context: 3D Hand Motion Sandbox

This document outlines the canonical domain vocabulary and rules for the 3D Hand Motion Sandbox.

## Glossary

### Sandbox Object
A unified interactive entity within the sandbox simulation. It is composed of three tightly bound aspects:
*   **Visual Mesh**: The 3D geometric representation rendered via Three.js.
*   **Physics Body**: The rigid physical representation simulated via Cannon-es.
*   **Interaction State**: The state machine representing how hands are interacting with the object:
    *   `idle`: Resting, unaffected by hand proximity.
    *   `hover`: A hand's pointer is targeting the object.
    *   `selected`: The active target for potential manipulation or destruction.
    *   `dragging`: Being actively held and manipulated (translated, scaled, or rotated) by one or both hands.

#### Lifecycle Rules:
1.  **Atomic Destruction**: The destruction of a `Sandbox Object` must be atomic. The `Visual Mesh` must be removed from the Three.js scene, its geometry/materials disposed of, and the `Physics Body` must be removed from the Cannon-es world in the same transaction to prevent "ghost collisions" with invisible physical bodies.
2.  **Destruction Hook**: Destruction triggers a lifecycle event hook to notify all listening systems (e.g. clearing active grabs, resetting selection, and notifying HUD/UI components).

### Gesture Recognition Invariants

To guarantee physical stability and prevent visual jitter or accidental triggers, gesture detection is governed by these constraints:

*   **Gesture Priority**: The strict hierarchy evaluated when a hand pose satisfies multiple gesture parameters simultaneously. The hierarchy is: `Fist` > `Pinch` > `Point` > `Open`.
*   **Gesture Debounce (Hold Count)**: The minimum consecutive frames a hand must maintain a gesture shape before the state is committed. High-impact gestures require a larger hold count:
    *   `Fist` (Destruction): Requires 6 consecutive frames.
    *   `Pinch` (Grabbing): Requires 3 consecutive frames.
    *   `Point` (Selection) / `Open` (Release/Rotation): Requires 1 frame.
*   **Velocity Lockout (Transition Lockout)**: If a hand is moving above a high velocity threshold (`0.15` units per frame), gesture changes to `Fist` or `Pinch` are ignored. This ensures gestures are only recognized when the hand is steady or moving deliberately, eliminating transient trigger states during rapid hand movement.
