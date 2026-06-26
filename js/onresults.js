import * as THREE from 'three';
import {
    state, scene, camera, controls, markerMesh, HAND_CONNECTIONS,
    LERP_HAND, MOVE_GAIN, SCALE_MIN, SCALE_MAX,
    canvasEl, canvasCtx
} from './shared.js';
import {
    getHand, otherHand, springUpdate, computeWorldPoints, computePalmNormal
} from './helpers.js';
import { detectGestures } from './gestures.js';
import { updateHandSkeleton } from './skeleton.js';
import {
    startGrab, releaseGrab, forceReleaseGrab, computeThrowVelocity,
    selectObject, removeObject
} from './interaction.js';
import { updateGestureUI, notify, showError, dlog } from './ui.js';

// ─────────────────────────────────────────────
//  GLOBAL ERROR CATCH — displays on screen
// ─────────────────────────────────────────────
window.addEventListener('error', (e) => {
    showError(e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
    showError(e.reason);
});

// ─────────────────────────────────────────────
//  MEDIAPIPE RESULTS HANDLER
// ─────────────────────────────────────────────
export function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    try {
        const hands = results.multiHandLandmarks || [];
        const handednessList = results.multiHandedness || [];
        const numHands = Math.min(hands.length, handednessList.length || hands.length);
        // If one array is longer, cap to shortest to avoid index mismatch.

        // Reset all hand detections — they'll be set to true below if present
        for (const label of ['Left', 'Right']) {
            state.hands[label].detected = false;
        }
        let anyHandDetected = false;

        // Track which labels we've already assigned — MediaPipe sometimes
        // returns duplicate labels (e.g. "Left" & "Left") which would overwrite
        // the same hand slot and leave the other hand undetected.
        const usedLabels = new Set();

        // Process each detected hand
        for (let hi = 0; hi < numHands; hi++) {
            const raw = hands[hi];
            const info = handednessList[hi];
            const label = info ? info.label : (hi === 0 ? 'Left' : 'Right');

            // If label is missing or already used, assign the opposite
            // of whichever label is already taken.
            const finalLabel = (!label || usedLabels.has(label))
                ? (usedLabels.has('Left') ? 'Right' : 'Left')
                : label;
            usedLabels.add(finalLabel);

            // Ghost-hand filter: MediaPipe can hallucinate a second hand
            // (e.g. from face/body). Real hands have landmarks spread across
            // a reasonable area — ghosts are tiny/collapsed or at frame edges.
            const xs = raw.map(p => p.x);
            const ys = raw.map(p => p.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            const spanX = maxX - minX;
            const spanY = maxY - minY;
            // Ultra-generous bound — only filters out collapsed noise detections.
            // During pinch the landmark spread shrinks but still far exceeds this.
            if (spanX < 0.01 || spanY < 0.01) continue;

            const handState = getHand(finalLabel);
            if (!handState) continue; // safety: should never happen
            handState.detected = true;
            anyHandDetected = true;
            state.handLostAt = null;

            // Smooth landmarks
            if (!handState.smoothedLm || handState.smoothedLm.length !== raw.length) {
                handState.smoothedLm = raw.map(p => ({x: p.x, y: p.y, z: isFinite(p.z) ? p.z : 0}));
            }
            const a = handState.smoothAlpha;
            for (let i = 0; i < raw.length; i++) {
                if (!isFinite(raw[i].x) || !isFinite(raw[i].y) || !isFinite(raw[i].z)) continue;
                handState.smoothedLm[i].x += (raw[i].x - handState.smoothedLm[i].x) * a;
                handState.smoothedLm[i].y += (raw[i].y - handState.smoothedLm[i].y) * a;
                handState.smoothedLm[i].z += (raw[i].z - handState.smoothedLm[i].z) * a;
            }
            const lm = handState.smoothedLm;

            // Draw 2D skeleton on PiP canvas
            const drawColor = label === 'Right' ? '#34d399' : '#7c6dfa';
            drawConnectors(canvasCtx, lm, HAND_CONNECTIONS, { color: drawColor, lineWidth: 1.5 });
            drawLandmarks(canvasCtx, lm, { color: label === 'Right' ? '#60a5fa' : '#f472b6', lineWidth: 1, radius: 2.5 });

            // Save previous gesture BEFORE detectGestures updates it
            handState.prevGesture = handState.gesture;
            // Detect gesture for this hand
            const gesture = detectGestures(lm, handState);
            // detectGestures already writes to handState.gesture internally
            // handState.gesture is already set — no need to assign again

            if (gesture !== handState.prevGesture) {
                dlog('GEST', finalLabel, `${handState.prevGesture} → ${gesture}`);
            }

            // ── WORLD MAPPING ──
            // The PiP canvas is CSS-mirrored (scaleX(-1)), which means MediaPipe
            // sees a mirrored image. In a mirror, the physical left hand looks
            // like a right hand — so MediaPipe's handedness label is inverted.
            // We account for this by inverting the label→side mapping.
            // Ensure camera matrix is fresh (could have moved via OrbitControls).
            camera.updateMatrixWorld(true);
            const SPREAD_X = 16;
            const SPREAD_Y = 10;
            const BASE_DEPTH = -8;
            const reachZ = BASE_DEPTH + (lm[0].z * 20);
            // Invert: MediaPipe "Left" → physical right hand → right side (+1)
            const side = label === 'Left' ? 1 : -1;
            const localWrist = new THREE.Vector3(
                side * Math.abs(lm[0].x - 0.5) * SPREAD_X,
                -(lm[0].y - 0.5) * SPREAD_Y,
                reachZ
            );
            const targetWorldWrist = localWrist.applyMatrix4(camera.matrixWorld);
            targetWorldWrist.y = Math.max(0.5, targetWorldWrist.y);
            handState.handPos.lerp(targetWorldWrist, LERP_HAND);

            // Update 3D skeleton
            updateHandSkeleton(lm, label, handState);

            // Compute world points for pointing
            const worldPts = computeWorldPoints(lm, handState.handPos);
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
                    // Only clear if no other hand is pointing
                    const other = otherHand(label);
                    if (!other.detected || other.gesture !== 'Point') {
                        state.pointerTarget = null;
                        state.markerMesh.visible = false;
                    }
                }
            } else if (!handState.isGrabbing && handState.prevGesture === 'Point') {
                const other = otherHand(label);
                if (!other.detected || other.gesture !== 'Point') {
                    state.pointerTarget = null;
                    state.markerMesh.visible = false;
                }
            }

            // ── PINCH: Grab ──
            if (gesture === 'Pinch' && state.selectedObject && !handState.isGrabbing) {
                startGrab(handState, label);
            }

            // ── FIST: Delete / Clear All ──
            if (gesture === 'Fist' && !handState.isGrabbing) {
                if (state.selectedObject) {
                    removeObject(state.selectedObject);
                    notify('deleted');
                } else if (state.objects.length > 0) {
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

        // Determine which hands are grabbing
        const bothGrabbing = leftHand.isGrabbing && rightHand.isGrabbing;
        const grabHand = leftHand.isGrabbing ? leftHand : (rightHand.isGrabbing ? rightHand : null);
        const other = grabHand ? otherHand(grabHand === leftHand ? 'Left' : 'Right') : null;

        // Isolate manipulation logic with its own error handler so transient math
        // errors (NaN quaternions, degenerate vectors) don't cascade into the
        // outer catch and hide both skeletons.
        try {
            if (grabHand && state.selectedObject) {
                const obj = state.selectedObject;
                const dt = 1 / 60;

                let targetPos;
                if (bothGrabbing) {
                    // DUAL-GRAB: follow the midpoint of both hands
                    const midHand = new THREE.Vector3().add(leftHand.handPos).add(rightHand.handPos).multiplyScalar(0.5);
                    const midBase = new THREE.Vector3().add(leftHand.moveBaseHand).add(rightHand.moveBaseHand).multiplyScalar(0.5);
                    const midObj  = new THREE.Vector3().add(leftHand.moveBaseObj).add(rightHand.moveBaseObj).multiplyScalar(0.5);
                    targetPos = midObj.clone().add(midHand.clone().sub(midBase).multiplyScalar(MOVE_GAIN));
                } else {
                    // SINGLE-GRAB: follow the grabbing hand
                    targetPos = grabHand.moveBaseObj.clone().add(
                        grabHand.handPos.clone().sub(grabHand.moveBaseHand).multiplyScalar(MOVE_GAIN)
                    );
                }

                const springPos = springUpdate(grabHand.springVel, obj.mesh.position, targetPos, dt);

                // Apply to physics body
                obj.body.position.set(springPos.x, springPos.y, springPos.z);
                obj.body.velocity.setZero();

                // --- Mode detection ---
                const otherGesture = other ? other.gesture : 'None';

                if (bothGrabbing) {
                    // ── TRANSLATE + SCALE mode (both pinching) ──
                    const d = leftHand.handPos.distanceTo(rightHand.handPos);
                    // Use the average of both hands' base scales & distances
                    const avgBaseDist = (leftHand.scaleBaseDist + rightHand.scaleBaseDist) / 2;
                    const avgBaseScale = (leftHand.scaleBaseObjScale + rightHand.scaleBaseObjScale) / 2;
                    const scaleFactor = avgBaseScale * (d / Math.max(0.01, avgBaseDist));
                    const clamped = Math.max(SCALE_MIN, Math.min(SCALE_MAX, scaleFactor));
                    obj.mesh.scale.setScalar(clamped);
                } else if (other && other.detected && otherGesture === 'Open' && !other.isGrabbing) {
                    // ── TRANSLATE + ROTATE mode (one pinches, other opens palm) ──
                    const palmNrm = computePalmNormal(other.smoothedLm);
                    const currentPalmNrm = new THREE.Vector3(palmNrm.x, palmNrm.y, palmNrm.z);
                    // Initialize base if first frame in Open gesture
                    if (other.rotBasePalmNrm.lengthSq() < 0.001 || other.prevGesture !== 'Open') {
                        other.rotBasePalmNrm.copy(currentPalmNrm);
                        other.rotBaseQuat.copy(obj.mesh.quaternion);
                    }
                    const q = new THREE.Quaternion().setFromUnitVectors(other.rotBasePalmNrm, currentPalmNrm);
                    const rotQuat = new THREE.Quaternion().copy(other.rotBaseQuat).premultiply(q);
                    obj.mesh.quaternion.slerp(rotQuat, 0.15);
                    obj.body.quaternion.copy(obj.mesh.quaternion);
                } else if (other && other.detected && !other.isGrabbing) {
                    // Reset rotation base when not in Open gesture
                    other.rotBasePalmNrm.set(0, 0, 0);
                }
                // else: TRANSLATE ONLY

                // Sync mesh
                obj.mesh.position.copy(obj.body.position);
            }
        } catch (manipErr) {
            // Log manipulation errors but DON'T hide skeletons — they persist
            // at their last valid pose until the next successful frame.
            console.error('manipulation error (isolated, skeletons preserved):', manipErr);
            showError(manipErr);
        }

        // --- Throw detection (pinch released) ---
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.isGrabbing) {
                if (h.gesture !== 'Pinch') {
                    h.releaseHold = (h.releaseHold || 0) + 1;
                    dlog('THROW', label, `releaseHold=${h.releaseHold} gesture=${h.gesture}`);
                    // Require gesture != 'Pinch' for 3+ consecutive frames to release
                    if (h.releaseHold >= 3) {
                        const vel = computeThrowVelocity(h);
                        releaseGrab(h, label, vel);
                    }
                } else {
                    h.releaseHold = 0;
                }
            } else {
                h.releaseHold = 0;
            }
        }

        // --- Per-hand skeleton cleanup (debounced) ---
        // CRITICAL: When any hand is grabbing, NEVER hide skeletons — freeze them at
        // their last known position instead. This prevents MediaPipe tracking dropouts
        // (common during pinch due to finger occlusion + low modelComplexity) from
        // making both hands disappear mid-interaction.
        const anyGrabbing = state.hands.Left.isGrabbing || state.hands.Right.isGrabbing;
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (!h.detected) {
                if (anyGrabbing) {
                    // Freeze skeleton at last known position instead of hiding.
                    // Reset counter so cleanup doesn't trigger immediately when grab ends.
                    h.lostFrameCount = 0;
                } else {
                    h.lostFrameCount = (h.lostFrameCount || 0) + 1;
                    if (h.lostFrameCount >= 8) {
                        dlog('SKEL-CLEANUP', label, `HIDE (lost ${h.lostFrameCount} frames)`);
                        updateHandSkeleton(null, label, h);
                    }
                }
            } else {
                h.lostFrameCount = 0;
            }
        }

        // --- Both-hands lost cleanup (debounced) ---
        // Also suppressed during active grab for the same reason.
        if (!anyHandDetected && !anyGrabbing) {
            if (!state.handLostAt) state.handLostAt = Date.now();
            if (Date.now() - state.handLostAt > 500) {
                for (const label of ['Left', 'Right']) {
                    const h = state.hands[label];
                    if (h.isGrabbing) forceReleaseGrab(h);
                }
                state.pointerTarget = null;
                state.markerMesh.visible = false;
                updateGestureUI(null, null, null);
            }
        } else {
            state.handLostAt = null;
        }

        // --- UI updates ---
        if (leftHand.detected) updateGestureUI(leftHand.gesture, 'Left', leftHand);
        else updateGestureUI(null, 'Left', leftHand);
        if (rightHand.detected) updateGestureUI(rightHand.gesture, 'Right', rightHand);
        else updateGestureUI(null, 'Right', rightHand);

        // Show/hide right hand chip
        const rightChip = document.getElementById('gesture-chip-r');
        if (rightChip) rightChip.style.display = rightHand.detected ? 'inline-flex' : 'none';

    } catch (err) {
        console.error('onResults error (supressed skeleton hide during grab):', err);
        showError(err);
        // CRITICAL: During active grab, DO NOT hide skeletons — they freeze at
        // their last position instead. This prevents transient errors during pinch
        // (e.g. from MediaPipe landmark dropout or edge-case math) from making
        // both hands disappear mid-interaction. Only force-cleanup when idle.
        if (!state.hands.Left.isGrabbing && !state.hands.Right.isGrabbing) {
            for (const label of ['Left', 'Right']) {
                const h = state.hands[label];
                if (h.isGrabbing) forceReleaseGrab(h);
                updateHandSkeleton(null, label, h);
            }
            controls.enabled = true;
            state.pointerTarget = null;
            state.markerMesh.visible = false;
        }
    }

    canvasCtx.restore();
}
