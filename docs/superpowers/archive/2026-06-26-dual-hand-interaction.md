# Dual-Hand Interaction System — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade single-hand rigid dragging to dual-hand spring-based interaction with rotation, scaling, camera tracking, and new gesture actions.

**Architecture:** Refactor `app.js` state from single-hand to dual-hand, add spring physics for smooth movement, implement three manipulation modes (translate/translate+rotate/translate+scale), add camera tracking, wire up throw/delete actions.

**Tech Stack:** Three.js, Cannon-es, MediaPipe Hands, vanilla JS (no framework)

---

### Task 1: Constants & New State Shape

**Files:**
- Modify: `app.js:1-54`

- [ ] **Step 1: Replace constants and state block**

Replace the existing constants and `state` object with the expanded dual-hand version:

```js
// ─────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────
const HAND_SCALE           = 7;
const HAND_Z_OFFSET        = 1.5;
const LERP_HAND            = 0.25;
const PINCH_ENTER          = 0.05;
const PINCH_EXIT           = 0.08;
const GESTURE_HOLD         = 2;
const MOUSE_HOVER_RADIUS   = 2.2;

// Spring physics
const SPRING_STIFFNESS     = 8.0;
const SPRING_DAMPING       = 4.5;
const MOVE_GAIN            = 3.0;
const ROTATION_GAIN        = 2.5;

// Camera tracking
const CAMERA_TRACK_SPEED   = 0.04;
const SETTLE_VELOCITY_THR  = 0.1;
const SETTLE_FRAME_COUNT   = 30;

// Scale limits
const SCALE_MIN            = 0.2;
const SCALE_MAX            = 5.0;

// Throw
const THROW_VELOCITY_MULT  = 1.5;

// ─────────────────────────────────────────────
//  STATE
// ─────────────────────────────────────────────
const state = {
    selectedObject: null,
    objects: [],
    pointerTarget: null,
    markerMesh: null,
    handLostAt: null,
    _started: false,

    // Per-hand state (indexed by 'Left' | 'Right')
    hands: {
        Left: {
            detected: false,
            gesture: 'None',
            prevGesture: 'None',
            gestureHold: 0,
            pendingGesture: null,
            handPos: new THREE.Vector3(),
            palmNDC: new THREE.Vector2(),
            pinchDist: 0,
            indexTipWorld: new THREE.Vector3(),
            smoothedLm: null,
            // Spring state
            isGrabbing: false,
            grabbedObject: null,
            springVel: new THREE.Vector3(),
            moveBaseHand: new THREE.Vector3(),
            moveBaseObj: new THREE.Vector3(),
            // Rotation state (for open-palm rotation)
            rotBaseQuat: new THREE.Quaternion(),
            rotBasePalmNrm: new THREE.Vector3(),
            // Scale state
            scaleBaseDist: 0,
            scaleBaseObjScale: 1,
            // Throw
            throwVelocity: new THREE.Vector3(),
            velHistory: [],
        },
        Right: {
            // Same shape as Left
            detected: false,
            gesture: 'None',
            prevGesture: 'None',
            gestureHold: 0,
            pendingGesture: null,
            handPos: new THREE.Vector3(),
            palmNDC: new THREE.Vector2(),
            pinchDist: 0,
            indexTipWorld: new THREE.Vector3(),
            smoothedLm: null,
            isGrabbing: false,
            grabbedObject: null,
            springVel: new THREE.Vector3(),
            moveBaseHand: new THREE.Vector3(),
            moveBaseObj: new THREE.Vector3(),
            rotBaseQuat: new THREE.Quaternion(),
            rotBasePalmNrm: new THREE.Vector3(),
            scaleBaseDist: 0,
            scaleBaseObjScale: 1,
            throwVelocity: new THREE.Vector3(),
            velHistory: [],
        },
    },
};
```

- [ ] **Step 2: Verify no syntax errors**

The file should load without errors. Check the browser console for any parse errors.

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: add constants and dual-hand state shape"
```

---

### Task 2: Helper to Get/Create Hand State

**Files:**
- Modify: `app.js` (after state block)

- [ ] **Step 1: Add getHand helper**

Find the line `// ───────────────────────────────────────────── // THREE.JS SETUP` and insert this helper before it:

```js
// ─────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────
function getHand(label) {
    return state.hands[label] || state.hands.Left;
}

function otherHand(label) {
    return label === 'Left' ? state.hands.Right : state.hands.Left;
}
```

- [ ] **Step 2: Commit**

```bash
git add app.js
git commit -m "feat: add hand state helpers"
```

---

### Task 3: MediaPipe Dual-Hand Config

**Files:**
- Modify: `app.js` (MediaPipe init section)

- [ ] **Step 1: Change maxNumHands to 2**

Locate the `handsModel.setOptions` call and change `maxNumHands: 1` to `maxNumHands: 2`.

```js
handsModel.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.55,
    minTrackingConfidence: 0.5,
});
```

- [ ] **Step 2: Commit**

```bash
git add app.js
git commit -m "feat: enable dual-hand tracking in MediaPipe"
```

---

### Task 4: Per-Hand Functions — World Mapping, Gesture Detection, Skeleton

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Refactor `updateHandSkeleton` to accept hand label**

Change `updateHandSkeleton(landmarks)` → `updateHandSkeleton(landmarks, handLabel)`. The hand skeleton meshes need duplication for two hands. Create two sets of joint/bone meshes — one per hand labeled `jointMeshesLeft`/`jointMeshesRight` and `boneMeshesLeft`/`boneMeshesRight`. Also two palm lights.

After the existing joint mesh creation code, duplicate for the right hand:

```js
// Right-hand skeleton (same structure, offset color)
const jointMatsRight = Array.from({length: NUM_JOINTS}, (_, i) => {
    const isTip = [4,8,12,16,20].includes(i);
    return new THREE.MeshStandardMaterial({
        color:    isTip ? 0x60a5fa : 0x34d399,
        emissive: isTip ? 0x60a5fa : 0x34d399,
        emissiveIntensity: isTip ? 0.8 : 0.4,
        roughness: 0.3, metalness: 0.1,
    });
});

const jointMeshesRight = jointMatsRight.map(mat => {
    const m = new THREE.Mesh(jointGeo, mat);
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const boneMatRight = new THREE.MeshStandardMaterial({
    color: 0x34d399, emissive: 0x2aab7a, emissiveIntensity: 0.3,
    roughness: 0.4, metalness: 0.1, transparent: true, opacity: 0.85,
});
const boneMeshesRight = HAND_CONNECTIONS.map(() => {
    const boneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const m = new THREE.Mesh(boneGeo, boneMatRight.clone());
    m.visible = false;
    m.castShadow = false;
    scene.add(m);
    return m;
});

const palmLightRight = new THREE.PointLight(0x34d399, 0, 4);
scene.add(palmLightRight);
```

Rename existing joint meshes to `jointMeshesLeft`, `boneMeshesLeft`, `palmLight`, and update `updateHandSkeleton` to use the correct set based on `handLabel`:

```js
function updateHandSkeleton(landmarks, handLabel) {
    const isLeft = handLabel !== 'Right';
    const jointMeshes = isLeft ? jointMeshesLeft : jointMeshesRight;
    const boneMeshes = isLeft ? boneMeshesLeft : boneMeshesRight;
    const pLight = isLeft ? palmLight : palmLightRight;

    if (!landmarks) {
        jointMeshes.forEach(m => m.visible = false);
        boneMeshes.forEach(m => m.visible = false);
        pLight.intensity = 0;
        return;
    }
    // ... rest of existing updateHandSkeleton body unchanged, using jointMeshes/boneMeshes/pLight
}
```

- [ ] **Step 2: Refactor `detectGestures` to be stateless**

Change `detectGestures(lm)` → `detectGestures(lm, handState)` so it reads/writes gesture state from the per-hand object:

```js
function detectGestures(lm, handState) {
    const wrist = lm[0];
    const pairs = [[8,5],[12,9],[16,13],[20,17]];

    // Pinch
    const pinchD = dist3(lm[4], lm[8]);
    handState.pinchDist = pinchD;
    const enterPinch = (handState.gesture === 'Pinch') ? PINCH_EXIT : PINCH_ENTER;
    const nowPinch = pinchD < enterPinch;

    // Point
    const indexExtended = dist3(lm[8], wrist) > dist3(lm[5], wrist) * 1.5;
    const othersCurled = pairs.slice(1).every(([tip, mcp]) =>
        dist3(lm[tip], wrist) < dist3(lm[mcp], wrist) * 1.5
    );
    const nowPoint = indexExtended && othersCurled;

    // Open
    const allExtended = pairs.every(([tip, mcp]) =>
        dist3(lm[tip], wrist) > dist3(lm[mcp], wrist) * 1.35
    );
    const thumbExtended = dist3(lm[4], lm[2]) > dist3(lm[4], lm[5]) * 1.2;
    const nowOpen = allExtended && thumbExtended;

    // Fist: all fingertips closer to wrist than their MCPs
    const nowFist = pairs.every(([tip, mcp]) =>
        dist3(lm[tip], wrist) < dist3(lm[mcp], wrist) * 1.3
    );

    // Priority: Fist > Pinch > Point > Open
    let raw;
    if (nowFist)                        raw = 'Fist';
    else if (nowPinch && !nowPoint)     raw = 'Pinch';
    else if (nowPoint)                  raw = 'Point';
    else if (nowOpen)                   raw = 'Open';

    // Hold counter
    if (!raw) {
        handState.gesture = 'None';
        handState.gestureHold = 0;
        handState.pendingGesture = null;
    } else if (raw === handState.pendingGesture) {
        handState.gestureHold++;
        if (handState.gestureHold >= GESTURE_HOLD) {
            handState.gesture = raw;
            handState.pendingGesture = null;
        }
    } else {
        handState.pendingGesture = raw;
        handState.gestureHold = 1;
    }

    return handState.gesture;
}
```

- [ ] **Step 3: Refactor `getPalmNDC` — no change needed, but ensure it's used per-hand**

`getPalmNDC(lm)` can stay as-is — it just computes a value from landmarks.

- [ ] **Step 4: Create `computePalmNormal` helper**

Add this function for rotation mode:

```js
function computePalmNormal(lm) {
    // Use wrist (0), index MCP (5), pinky MCP (17) to compute palm plane normal
    const p0 = new THREE.Vector3(lm[0].x, lm[0].y, lm[0].z);
    const p1 = new THREE.Vector3(lm[5].x, lm[5].y, lm[5].z);
    const p2 = new THREE.Vector3(lm[17].x, lm[17].y, lm[17].z);
    const a = new THREE.Vector3().copy(p1).sub(p0);
    const b = new THREE.Vector3().copy(p2).sub(p0);
    const nrm = new THREE.Vector3().crossVectors(a, b).normalize();
    // Ensure normal points forward (away from palm)
    if (nrm.z > 0) nrm.negate();
    return nrm;
}
```

- [ ] **Step 5: Commit**

```bash
git add app.js
git commit -m "feat: refactor gesture/skeleton for per-hand operation, add Fist gesture"
```

---

### Task 5: Spring Physics Engine

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add spring physics function**

Add this after the constants section:

```js
// ─────────────────────────────────────────────
//  SPRING PHYSICS
// ─────────────────────────────────────────────
function springUpdate(velocity, current, target, dt) {
    const force = new THREE.Vector3()
        .copy(target)
        .sub(current)
        .multiplyScalar(SPRING_STIFFNESS)
        .sub(velocity.clone().multiplyScalar(SPRING_DAMPING));
    velocity.add(force.multiplyScalar(dt));
    const result = current.clone().add(velocity.clone().multiplyScalar(dt));
    return result;
}
```

- [ ] **Step 2: Commit**

```bash
git add app.js
git commit -m "feat: add spring physics engine"
```

---

### Task 6: Rewrite `onResults` for Dual-Hand Processing

**Files:**
- Modify: `app.js` (the entire `onResults` function)

This is the largest change. The `onResults` function must iterate over all detected hands, process each independently, then evaluate combined manipulation modes.

- [ ] **Step 1: Replace `onResults` with dual-hand version**

The new structure:

```js
function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    try {
        const hands = results.multiHandLandmarks || [];
        const handednessList = results.multiHandedness || [];

        // Reset all hand detections first
        Object.values(state.hands).forEach(h => { h.detected = false; });

        // Process each detected hand
        for (let hi = 0; hi < hands.length; hi++) {
            const raw = hands[hi];
            const info = handednessList[hi];
            const label = info ? info.label : (hi === 0 ? 'Left' : 'Right');
            const handState = getHand(label);
            handState.detected = true;
            state.handLostAt = null;

            // Smooth landmarks
            if (!handState.smoothedLm || handState.smoothedLm.length !== raw.length) {
                handState.smoothedLm = raw.map(p => ({x: p.x, y: p.y, z: isFinite(p.z) ? p.z : 0}));
            }
            const a = state.hands.Left.smoothAlpha || 0.35; // same alpha for both
            for (let i = 0; i < raw.length; i++) {
                if (!isFinite(raw[i].x) || !isFinite(raw[i].y) || !isFinite(raw[i].z)) continue;
                handState.smoothedLm[i].x += (raw[i].x - handState.smoothedLm[i].x) * a;
                handState.smoothedLm[i].y += (raw[i].y - handState.smoothedLm[i].y) * a;
                handState.smoothedLm[i].z += (raw[i].z - handState.smoothedLm[i].z) * a;
            }
            const lm = handState.smoothedLm;

            // Draw 2D skeleton on PiP canvas
            const color = label === 'Right' ? '#34d399' : '#7c6dfa';
            drawConnectors(canvasCtx, lm, HAND_CONNECTIONS, { color, lineWidth: 1.5 });
            drawLandmarks(canvasCtx, lm, { color: label === 'Right' ? '#60a5fa' : '#f472b6', lineWidth: 1, radius: 2.5 });

            // Detect gesture for this hand
            const gesture = detectGestures(lm, handState);
            handState.prevGesture = handState.gesture;
            handState.gesture = gesture;

            // ── WORLD MAPPING ──
            const SPREAD_X = 16;
            const SPREAD_Y = 10;
            const BASE_DEPTH = -8;
            const reachZ = BASE_DEPTH + (lm[0].z * 20);
            const localWrist = new THREE.Vector3(
                -(lm[0].x - 0.5) * SPREAD_X,
                -(lm[0].y - 0.5) * SPREAD_Y,
                reachZ
            );
            const targetWorldWrist = localWrist.applyMatrix4(camera.matrixWorld);
            targetWorldWrist.y = Math.max(0.5, targetWorldWrist.y);
            handState.handPos.lerp(targetWorldWrist, LERP_HAND);

            // Update skeleton
            updateHandSkeleton(lm, label);

            // Store index tip for pointing
            const worldPts = computeWorldPoints(lm, handState.handPos, label);
            handState.indexTipWorld.copy(worldPts[8]);

            // ── POINT: Select ──
            if (gesture === 'Point' && !handState.isGrabbing) {
                const rc = new THREE.Raycaster();
                const aimDir = handState.indexTipWorld.clone().sub(camera.position).normalize();
                rc.set(camera.position, aimDir);
                const hits = rc.intersectObjects(state.objects.map(o => o.mesh));
                if (hits.length > 0) {
                    const hitObj = state.objects.find(o => o.mesh === hits[0].object);
                    state.pointerTarget = hitObj;
                    state.markerMesh.visible = true;
                    state.markerMesh.position.copy(hits[0].point);
                    const normal = hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld);
                    if (normal.lengthSq() > 0.001) {
                        state.markerMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), normal.normalize());
                    }
                    if (state.selectedObject !== hitObj) {
                        selectObject(hitObj);
                    }
                } else {
                    if (label === 'Left' || !getHand('Left').detected) {
                        state.pointerTarget = null;
                        state.markerMesh.visible = false;
                    }
                }
            } else if (!handState.isGrabbing && handState.prevGesture === 'Point') {
                // Only clear if no other hand is pointing
                const other = otherHand(label);
                if (other.gesture !== 'Point') {
                    state.pointerTarget = null;
                    state.markerMesh.visible = false;
                }
            }

            // ── PINCH: Grab ──
            if (gesture === 'Pinch' && state.selectedObject && !handState.isGrabbing) {
                // Check no other hand is already grabbing this
                const other = otherHand(label);
                if (other.isGrabbing && other.grabbedObject === state.selectedObject) {
                    // This hand is joining for scale mode — don't re-grab
                } else {
                    startGrab(handState, label);
                }
            }

            // ── FIST: Delete ──
            if (gesture === 'Fist' && !handState.isGrabbing) {
                if (state.selectedObject) {
                    removeObject(state.selectedObject);
                    notify('deleted');
                } else {
                    // Clear all
                    [...state.objects].forEach(o => removeObject(o));
                    notify('cleared all');
                }
            }

            // Track velocity history for throw
            if (handState.isGrabbing) {
                handState.velHistory.push(handState.handPos.clone());
                if (handState.velHistory.length > 10) handState.velHistory.shift();
            }
        }

        // ── MULTI-HAND MANIPULATION MODES ──
        const leftHand = state.hands.Left;
        const rightHand = state.hands.Right;

        // Determine which hand is the primary grabber
        const grabHand = leftHand.isGrabbing ? leftHand : (rightHand.isGrabbing ? rightHand : null);
        const other = grabHand ? otherHand(grabHand === leftHand ? 'Left' : 'Right') : null;

        if (grabHand && state.selectedObject) {
            const obj = state.selectedObject;
            const dt = 1/60;

            // --- Always: Spring position from grab hand ---
            const targetPos = grabHand.moveBaseObj.clone().add(
                grabHand.handPos.clone().sub(grabHand.moveBaseHand).multiplyScalar(MOVE_GAIN)
            );
            const springPos = springUpdate(
                grabHand.springVel,
                obj.mesh.position,
                targetPos,
                dt
            );

            // Apply to physics body
            obj.body.position.set(springPos.x, springPos.y, springPos.z);
            obj.body.velocity.setZero();

            // --- Mode detection ---
            const otherGesture = other ? other.gesture : 'None';

            if (other && other.detected && otherGesture === 'Open' && !other.isGrabbing) {
                // ── TRANSLATE + ROTATE mode ──
                const palmNrm = computePalmNormal(other.smoothedLm);
                // Map palm normal to object rotation
                const currentPalmNrm = new THREE.Vector3(palmNrm.x, palmNrm.y, palmNrm.z);
                // Compute rotation delta from base
                const q = new THREE.Quaternion().setFromUnitVectors(
                    other.rotBasePalmNrm,
                    currentPalmNrm
                );
                // Apply to object with gain
                const rotQuat = new THREE.Quaternion().copy(other.rotBaseQuat).premultiply(q);
                obj.mesh.quaternion.slerp(rotQuat, 0.15);
                obj.body.quaternion.copy(obj.mesh.quaternion);

            } else if (other && other.detected && otherGesture === 'Pinch' && state.selectedObject) {
                // ── TRANSLATE + SCALE mode (both pinching) ──
                const d = other.handPos.distanceTo(grabHand.handPos);
                const scaleFactor = other.scaleBaseObjScale * (d / other.scaleBaseDist);
                const clamped = Math.max(SCALE_MIN, Math.min(SCALE_MAX, scaleFactor));
                obj.mesh.scale.setScalar(clamped);
            } else {
                // ── TRANSLATE ONLY ──
                // Spring position already handled above
            }

            // Sync mesh
            obj.mesh.position.copy(obj.body.position);
        }

        // --- Throw detection ---
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.isGrabbing && h.gesture !== 'Pinch') {
                // Released — compute throw velocity
                const vel = computeThrowVelocity(h);
                releaseGrab(h, label, vel);
            }
        }

        // --- Hand lost cleanup ---
        const anyDetected = leftHand.detected || rightHand.detected;
        if (!anyDetected) {
            if (!state.handLostAt) state.handLostAt = Date.now();
            if (Date.now() - state.handLostAt > 500) {
                for (const label of ['Left', 'Right']) {
                    const h = state.hands[label];
                    if (h.isGrabbing) forceReleaseGrab(h);
                }
                state.handDetected = false;
                state.markerMesh.visible = false;
                updateHandSkeleton(null, 'Left');
                updateHandSkeleton(null, 'Right');
                updateGestureUI(null, null);
            }
        } else {
            state.handDetected = true;
        }

        // --- UI ---
        if (leftHand.detected) updateGestureUI(leftHand.gesture, 'Left', leftHand);
        if (rightHand.detected) updateGestureUI(rightHand.gesture, 'Right', rightHand);

    } catch (err) {
        console.error('onResults error', err);
        for (const label of ['Left', 'Right']) forceReleaseGrab(state.hands[label]);
        controls.enabled = true;
        state.markerMesh.visible = false;
    }

    canvasCtx.restore();
}
```

- [ ] **Step 2: Add grab/release helper functions**

Add these before `onResults`:

```js
function startGrab(handState, label) {
    if (!state.selectedObject) return;
    handState.isGrabbing = true;
    handState.grabbedObject = state.selectedObject;
    handState.moveBaseHand.copy(handState.handPos);
    handState.moveBaseObj.copy(state.selectedObject.mesh.position);
    handState.springVel.setZero();
    handState.velHistory = [];

    // Store rotation base for open-palm mode
    if (handState.smoothedLm) {
        const palmNrm = computePalmNormal(handState.smoothedLm);
        handState.rotBasePalmNrm.copy(palmNrm);
        handState.rotBaseQuat.copy(state.selectedObject.mesh.quaternion);
    }

    // Store scale base for dual-pinch mode
    const other = otherHand(label);
    handState.scaleBaseDist = other.detected ? handState.handPos.distanceTo(other.handPos) : 1;
    handState.scaleBaseObjScale = state.selectedObject.mesh.scale.x;

    // Disable physics
    state.selectedObject.body.type = CANNON.Body.KINEMATIC;
    state.selectedObject.body.mass = 0;
    state.selectedObject.body.updateMassProperties();
    state.selectedObject.body.velocity.setZero();
    state.selectedObject.body.angularVelocity.setZero();

    setObjVisualState(state.selectedObject, 'dragging');
    controls.enabled = false;
}

function releaseGrab(handState, label, velocity) {
    if (!handState.grabbedObject) return;
    const obj = handState.grabbedObject;
    obj.body.type = CANNON.Body.DYNAMIC;
    obj.body.mass = 1;
    obj.body.updateMassProperties();
    obj.body.wakeUp();

    if (velocity && velocity.lengthSq() > 0.5) {
        // Throw!
        obj.body.velocity.set(velocity.x, velocity.y, velocity.z);
        obj.body.angularVelocity.set(
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2
        );
        notify('thrown!');
    }

    setObjVisualState(obj, 'selected');
    handState.isGrabbing = false;
    handState.grabbedObject = null;
    controls.enabled = true;
}

function forceReleaseGrab(handState) {
    if (!handState.isGrabbing) return;
    const obj = handState.grabbedObject;
    if (obj) {
        obj.body.type = CANNON.Body.DYNAMIC;
        obj.body.mass = 1;
        obj.body.updateMassProperties();
        obj.body.wakeUp();
        obj.body.velocity.setZero();
        setObjVisualState(obj, 'selected');
    }
    handState.isGrabbing = false;
    handState.grabbedObject = null;
    controls.enabled = true;
}

function computeThrowVelocity(handState) {
    if (handState.velHistory.length < 2) return null;
    const last = handState.velHistory[handState.velHistory.length - 1];
    const first = handState.velHistory[0];
    const dt = (handState.velHistory.length - 1) * (1/60);
    const vel = new THREE.Vector3().copy(last).sub(first).multiplyScalar(THROW_VELOCITY_MULT / dt);
    return vel;
}

function computeWorldPoints(lm, handPos, label) {
    const wrist = lm[0];
    const HAND_SIZE = 4.0;
    const isLeft = label !== 'Right';
    return lm.map(lmPt => {
        const dx = -(lmPt.x - wrist.x) * HAND_SIZE;
        const dy = -(lmPt.y - wrist.y) * HAND_SIZE;
        const dz = (lmPt.z - wrist.z) * HAND_SIZE;
        const offset = new THREE.Vector3(dx, dy, dz);
        offset.applyQuaternion(camera.quaternion);
        return handPos.clone().add(offset);
    });
}
```

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: rewrite onResults for dual-hand processing with grab/release/throw"
```

---

### Task 7: Dynamic Camera Tracking

**Files:**
- Modify: `app.js` (animate loop)

- [ ] **Step 1: Add camera tracking state variable**

Add to the state object (in Task 1's state area):

```js
    cameraTracking: false,
    settleTimer: 0,
```

- [ ] **Step 2: Add camera tracking to animate loop**

In the `animate()` function, after the physics sync block, add:

```js
    // ── Camera tracking ──
    if (state.selectedObject) {
        const objPos = state.selectedObject.mesh.position;
        const isMoving = state.hands.Left.isGrabbing || state.hands.Right.isGrabbing;

        if (isMoving) {
            // Active tracking while holding
            state.cameraTracking = true;
            state.settleTimer = 0;
        }

        if (state.cameraTracking) {
            controls.target.lerp(objPos, CAMERA_TRACK_SPEED);

            // Check if object has settled (not being held and low velocity)
            if (!isMoving) {
                const vel = state.selectedObject.body.velocity.lengthSq();
                if (vel < SETTLE_VELOCITY_THR) {
                    state.settleTimer++;
                    if (state.settleTimer > SETTLE_FRAME_COUNT) {
                        state.cameraTracking = false;
                        state.settleTimer = 0;
                    }
                } else {
                    state.settleTimer = 0;
                }
            }
        }
    }
```

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat: add dynamic camera tracking for selected object"
```

---

### Task 8: Throw Indicator & UI Updates

**Files:**
- Modify: `app.js` (UI helpers), `index.html`, `main.css`

- [ ] **Step 1: Wire throw indicator in animate loop**

In `animate()`, after camera tracking, add:

```js
    // ── Throw indicator ──
    const grabHand = state.hands.Left.isGrabbing ? state.hands.Left : (state.hands.Right.isGrabbing ? state.hands.Right : null);
    const throwBar = document.getElementById('throw-indicator');
    const throwFill = document.getElementById('throw-bar-fill');
    if (grabHand && grabHand.velHistory.length > 1) {
        const vel = computeThrowVelocity(grabHand);
        const power = vel ? Math.min(1, vel.length() / 15) : 0;
        throwFill.style.width = (power * 100) + '%';
        throwBar.classList.add('visible');
    } else {
        throwBar.classList.remove('visible');
        throwFill.style.width = '0%';
    }
```

- [ ] **Step 2: Update `updateGestureUI` for dual-hand**

Replace the existing function:

```js
function updateGestureUI(gesture, handedness, handState) {
    const suffix = handedness === 'Right' ? '-r' : '';
    const chip = document.getElementById('gesture-chip' + suffix);
    const val = document.getElementById('gesture-val' + suffix);

    if (!chip) return;
    chip.className = 'status-chip';
    if (!gesture) {
        val.textContent = 'no hand';
        return;
    }
    val.textContent = gesture.toLowerCase();
    if (gesture === 'Point')   chip.classList.add('point');
    if (gesture === 'Pinch')   chip.classList.add('pinch');
    if (gesture === 'Open')    chip.classList.add('open');
    if (gesture === 'Fist')    chip.classList.add('fist');
}
```

- [ ] **Step 3: Update HTML for dual-hand status chips**

In `index.html`, add a second gesture chip for the right hand:

```html
<div id="status-row">
    <!-- Left hand -->
    <div class="status-chip" id="gesture-chip">
        <span class="dot"></span>
        <span id="gesture-val">no hand</span>
    </div>
    <!-- Right hand -->
    <div class="status-chip" id="gesture-chip-r" style="display:none">
        <span class="dot"></span>
        <span id="gesture-val-r">–</span>
    </div>
    <div class="status-chip" id="fps-chip">
        <span class="dot"></span>
        <span id="fps-val">–</span> fps
    </div>
</div>
```

Show/hide the right chip when that hand is detected (add to the per-hand processing loop in `onResults`):

```js
document.getElementById('gesture-chip-r').style.display = rightHand.detected ? 'inline-flex' : 'none';
```

- [ ] **Step 4: Update gesture guide in HTML**

Replace the controls panel with updated text:

```html
<div id="gesture-guide" class="panel">
    <div class="guide-title">Controls</div>
    <div class="gesture-row">
        <span class="gesture-icon">👆</span>
        <span class="gesture-desc">Point to select</span>
        <span class="gesture-key">point</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">👌</span>
        <span class="gesture-desc">Move object</span>
        <span class="gesture-key">pinch</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">🖐 + 👌</span>
        <span class="gesture-desc">Rotate object</span>
        <span class="gesture-key">pinch + open</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">👌 + 👌</span>
        <span class="gesture-desc">Scale object</span>
        <span class="gesture-key">both pinch</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">✊</span>
        <span class="gesture-desc">Delete selected</span>
        <span class="gesture-key">fist</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">🚀</span>
        <span class="gesture-desc">Throw held object</span>
        <span class="gesture-key">pinch → open</span>
    </div>
    <div class="gesture-row">
        <span class="gesture-icon">🖱</span>
        <span class="gesture-desc">Click to select</span>
        <span class="gesture-key">mouse</span>
    </div>
</div>
```

- [ ] **Step 5: Add .fist chip style in CSS**

In `main.css`, add the fist style alongside existing gesture chip styles:

```css
.status-chip.fist .dot { background: var(--red); box-shadow: 0 0 6px var(--red); }
```

- [ ] **Step 6: Commit**

```bash
git add app.js index.html main.css
git commit -m "feat: wire throw indicator, update UI for dual-hand gestures"
```

---

### Task 9: Update `selectObject` / `removeObject` for Dual-Hand

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Update `selectObject` to release any active grabs**

At the start of `selectObject`, add a check to release grabs if switching objects:

```js
function selectObject(obj) {
    // Release any active grabs if switching to a different object
    if (obj !== state.selectedObject) {
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.isGrabbing) forceReleaseGrab(h);
        }
    }
    // ... existing logic ...
}
```

- [ ] **Step 2: Update `removeObject` to handle dual-hand grabs**

```js
function removeObject(obj) {
    // Release if grabbed by either hand
    for (const label of ['Left', 'Right']) {
        const h = state.hands[label];
        if (h.grabbedObject === obj) {
            h.isGrabbing = false;
            h.grabbedObject = null;
        }
    }
    // ... existing logic ...
}
```

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "fix: update select/remove for dual-hand grab safety"
```

---

### Task 10: Add Palm Lights for Right Hand Scene Setup

**Files:**
- Modify: `app.js` (scene setup section)

- [ ] **Step 1: Ensure palmLightRight is in scene**

After creating `palmLightRight` (Task 4, Step 1), the line `scene.add(palmLightRight);` should be included. Verify it's present.

- [ ] **Step 2: Commit**

```bash
git add app.js
git commit -m "chore: ensure right-hand palm light is in scene"
```

---

### Task 11: Final Integration & Polish

**Files:**
- Modify: `app.js`, `index.html`, `main.css`

- [ ] **Step 1: Review and test in browser**

Open `index.html` in a browser. Verify:
- Two hands tracked (two colored skeletons visible)
- Point gesture selects objects
- Pinch grabs with springy smooth movement (gain visible)
- Open palm on second hand rotates the object
- Both pinches scale the object
- Fist deletes selected object
- Throwing works (pinch → flick → open)
- Camera tracks the selected object
- Throw power bar shows during fast movement

- [ ] **Step 2: Fix any issues found**

- [ ] **Step 3: Final commit**

```bash
git add -A
git commit -m "feat: complete dual-hand interaction system"
```
