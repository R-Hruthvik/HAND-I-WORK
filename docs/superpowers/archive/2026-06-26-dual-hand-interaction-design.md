# Dual-Hand Interaction System — Design Spec

**Date:** 2026-06-26
**Project:** HAND-I-WORK 3D

---

## 1. Goals

- Replace rigid kinematic dragging with spring-based smooth movement
- Enable dual-hand tracking and interaction
- Add rotation and scaling via two-hand gestures
- Implement dynamic camera tracking that follows the selected object
- Add new gesture actions: Fist (delete), Open Palm (drop), velocity-based throw
- Amplify movement with configurable gain to overcome physical reach limits

---

## 2. Dual-Hand Tracking

### 2.1 MediaPipe Config

```
maxNumHands: 2
```

### 2.2 State Structure

Replace single `state.handPos`, `state.gesture`, etc. with per-hand state:

```js
hands: {
    left: { detected, gesture, handPos, pinchDist, ... },
    right: { detected, gesture, handPos, pinchDist, ... }
}
```

### 2.3 Hand Identification

- `handedness.label` from MediaPipe (`"Left"` / `"Right"`)
- Each hand independently runs gesture detection, skeleton rendering, and world mapping

---

## 3. Spring-Based Object Movement

### 3.1 Spring Physics

Replace direct position assignment with a damped spring:

```
velocity += (stiffness × (target - current) - damping × velocity) × dt
position += velocity × dt
```

Constants:
- `SPRING_STIFFNESS = 8.0` — pull strength toward target
- `SPRING_DAMPING = 4.5` — resistance (higher = less oscillation)
- `MOVE_GAIN = 3.0` — hand delta → object delta multiplier

### 3.2 Free 3D Movement

Object follows the pinch hand's **full 3D motion** — X, Y, and Z simultaneously. No axis locking. The spring smooths the path naturally.

---

## 4. Three Manipulation Modes

### 4.1 Translate Mode
**Trigger:** 1 hand pinching, object selected
**Behavior:** Object position follows pinching hand via spring + gain

### 4.2 Translate + Rotate Mode
**Trigger:** 1 hand pinching, 1 hand open palm
**Behavior:**
- Pinch hand → controls position (spring)
- Open palm hand → controls rotation

**Rotation mapping:**
- Capture open palm's initial orientation when mode activates
- Track palm normal direction changes relative to initial orientation
- Delta wrist position and finger spread influence rotation axis
- Use quaternion slerp for smooth rotation interpolation

### 4.3 Translate + Scale Mode
**Trigger:** Both hands pinching
**Behavior:**
- Primary pinch hand (first one that grabbed) → position (spring)
- Distance `d` between both pinch points → uniform scale

**Scale formula:**
```
d0 = initial inter-pinch distance
scaleFactor = baseScale × (d / d0)
clamped to [0.2, 5.0]
```

### 4.4 Mode Transitions

| Previous Mode | New Hand State | New Mode |
|--------------|----------------|----------|
| Translate | Second hand opens | Translate + Rotate |
| Translate | Second hand pinches | Translate + Scale |
| Translate + Rotate | Second hand drops | Translate |
| Translate + Scale | Second hand opens | Translate + Rotate |
| Translate + Scale | Second hand drops | Translate |

---

## 5. Gesture Actions

### 5.1 Gesture Definitions

| Gesture | Detection Logic | Priority |
|---------|----------------|----------|
| Fist | All 4 fingertips closer to wrist than their MCPs × 1.3 | 1 (highest) |
| Pinch | Thumb tip close to index tip (< threshold) | 2 |
| Point | Index extended, other 3 fingers curled | 3 |
| Open | All 5 fingers extended past MCPs | 4 (lowest) |

### 5.2 Action Table

| Gesture | Context | Action |
|---------|---------|--------|
| Point | Any | Select object under finger |
| Pinch | Object selected, nothing held | Enter Translate mode (grab) |
| Pinch + Flick Open | Holding object | **Throw** — release with velocity |
| Open Palm (slow) | Holding object | **Drop** — gentle release, no throw |
| Fist | Object selected | **Delete** selected object |
| Fist | Nothing selected | **Clear All** — destroy all objects |

### 5.3 Throw Mechanism
- Track pinch hand velocity over last N frames
- Show existing throw power bar UI as velocity increases
- On Open release: apply hand velocity × throw multiplier to object body
- Camera tracks flying object

### 5.4 Hold Counter (Existing)
- Require `GESTURE_HOLD = 2` consecutive frames before gesture commits
- Prevents flickering between gestures

---

## 6. Dynamic Camera Tracking

### 6.1 Behavior
- Camera **always tracks the selected object** (pointing or dragging)
- Smoothly interpolates `controls.target` toward object position
- Tracks in **X, Y, and Z** — full 3D
- During throw: camera continues following the flying object
- Settles and returns to free orbit once object comes to rest

### 6.2 Implementation
```js
// Each frame when object is selected:
const trackTarget = selectedObject.mesh.position.clone();
controls.target.lerp(trackTarget, CAMERA_TRACK_SPEED);

// Camera position follows relative to target
const offset = camera.position.clone().sub(controls.target);
controls.target.lerp(trackTarget, CAMERA_TRACK_SPEED);
camera.position.copy(controls.target).add(offset);
```

Constants:
- `CAMERA_TRACK_SPEED = 0.04` — smooth follow rate
- User mouse orbit still works — it biases, doesn't override

### 6.3 Settle Logic
- After throw, check object velocity each frame
- If velocity < threshold for 30 frames → object is settled
- Gradually ramp down camera tracking weight to 0

---

## 7. Visual Enhancements

### 7.1 Spring Trail
- When dragging, a faint motion trail behind the object
- Opacity fades as spring settles

### 7.2 Scale Ring
- During dual-pinch scale mode, a translucent ring appears between both hands
- Ring radius = inter-hand distance, color shifts from blue (small) → green (default) → red (large)

### 7.3 Rotation Gizmo (Optional)
- Open palm hand shows a faint translucent sphere around it
- Rotation axis lines visible as colored arrows

---

## 8. Constants Summary

| Constant | Value | Purpose |
|----------|-------|---------|
| `SPRING_STIFFNESS` | 8.0 | Spring pull strength |
| `SPRING_DAMPING` | 4.5 | Spring resistance |
| `MOVE_GAIN` | 3.0 | Hand-to-object movement multiplier |
| `ROTATION_GAIN` | 2.5 | Palm tilt-to-object rotation multiplier |
| `CAMERA_TRACK_SPEED` | 0.04 | Camera follow interpolation rate |
| `SCALE_MIN` | 0.2 | Minimum object scale |
| `SCALE_MAX` | 5.0 | Maximum object scale |
| `THROW_VELOCITY_MULT` | 1.5 | Hand velocity to throw force multiplier |
| `SETTLE_VELOCITY_THRESHOLD` | 0.1 | Velocity below which object is "settled" |
| `SETTLE_FRAME_COUNT` | 30 | Frames of low velocity before settling |

---

## 9. Files to Modify

| File | Changes |
|------|---------|
| `app.js` | Dual-hand state, spring physics, rotation, scale, camera tracking, new gestures, throw |
| `index.html` | Minor UI updates for dual-hand status |
| `main.css` | Optional: styles for scale ring, rotation gizmo |

---

## 10. Open Questions / Future

- Two-hand "smash" interaction (collision particles when two held objects meet)
- Snap-to-grid toggle
- Gesture recording / playback for demos
