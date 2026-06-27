import * as THREE from 'three';
import {
    state, scene, camera, markerMesh, HAND_CONNECTIONS,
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

// Global error handlers are registered in ui.js — no duplicates needed here.

// ─────────────────────────────────────────────
//  MEDIAPIPE RESULTS HANDLER
// ─────────────────────────────────────────────
export function onResults(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    canvasCtx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    try {
        // During cinematic throw/return, we still process hand detection and draw
        // skeletons, but skip all gesture ACTIONS (grab, point, fist, camera drag).
        const cinematicLockout = (state.cameraState.mode === 'cinematic_throw' || state.cameraState.mode === 'returning');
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
            // Ensure camera matrix is fresh
            camera.updateMatrixWorld(true);
            const SPREAD_X = 16;
            const SPREAD_Y = 10;
            const BASE_DEPTH = -8;
            const reachZ = BASE_DEPTH + (lm[0].z * 20);
            
            const side = finalLabel === 'Left' ? 1 : -1;
            const localWrist = new THREE.Vector3(
                side * Math.abs(lm[0].x - 0.5) * SPREAD_X,
                -(lm[0].y - 0.5) * SPREAD_Y,
                reachZ
            );
            
            const cs = state.cameraState;
            
            // If we are in cinematic tracking mode, leave the hands anchored in world space
            // where they were before the camera flew away. We skip applying the camera matrix.
            if (cs.mode === 'cinematic_throw' || cs.mode === 'returning') {
                // Do not update targetWorldWrist; just let it lerp to whatever it was.
                // Or better, don't update handPos at all so it stays perfectly frozen.
            } else {
                const targetWorldWrist = localWrist.clone().applyMatrix4(camera.matrixWorld);
                if (isFinite(targetWorldWrist.x) && isFinite(targetWorldWrist.y) && isFinite(targetWorldWrist.z)) {
                    // The hand hits the floor instead of clipping through. We don't hard clamp the 
                    // target because we want it to feel like it presses flat against the ground.
                    if (targetWorldWrist.y < 0.5) {
                        targetWorldWrist.y = 0.5;
                    }
                    handState.handPos.lerp(targetWorldWrist, LERP_HAND);
                }
            }

            // Update 3D skeleton
            updateHandSkeleton(lm, finalLabel, handState);

            // Compute world points for pointing
            const worldPts = computeWorldPoints(lm, handState.handPos);
            handState.indexTipWorld.copy(worldPts[8]);

            // Track raw wrist X position for swipe detection (post-loop)
            handState.prevRawLmX = handState.rawLmX;
            handState.rawLmX = lm[0].x; // raw MediaPipe normalized x in [0,1]
        }

        // ── STRICT TWO-HAND CAMERA SWIPE SYSTEM ──
        // Only active if BOTH hands are detected.
        const leftHand = state.hands.Left; // Physical Right hand (MediaPipe Left)
        const rightHand = state.hands.Right; // Physical Left hand (MediaPipe Right)

        if (!cinematicLockout && leftHand.detected && rightHand.detected) {
            const leftOpen = leftHand.gesture === 'Open';
            const rightOpen = rightHand.gesture === 'Open';

            // Check for valid, finite wrist coordinates
            const leftX = Number(leftHand.rawLmX);
            const leftPrevX = Number(leftHand.prevRawLmX);
            const rightX = Number(rightHand.rawLmX);
            const rightPrevX = Number(rightHand.prevRawLmX);

            if (isFinite(leftX) && isFinite(leftPrevX) && leftOpen && !rightOpen) {
                if (leftX < 0.35) {
                    leftHand.swipeArmed = true;
                }
                if (leftHand.swipeArmed && leftX > leftPrevX) {
                    const deltaX = leftX - leftPrevX;
                    if (isFinite(deltaX) && deltaX > 0.005) {
                        const change = deltaX * 18.0;
                        if (isFinite(change)) {
                            state.cameraState.panVelocity.y -= change;
                        }
                    }
                }
            } else {
                leftHand.swipeArmed = false;
            }

            if (isFinite(rightX) && isFinite(rightPrevX) && rightOpen && !leftOpen) {
                if (rightX > 0.65) {
                    rightHand.swipeArmed = true;
                }
                if (rightHand.swipeArmed && rightX < rightPrevX) {
                    const deltaX = rightPrevX - rightX;
                    if (isFinite(deltaX) && deltaX > 0.005) {
                        const change = deltaX * 18.0;
                        if (isFinite(change)) {
                            state.cameraState.panVelocity.y += change;
                        }
                    }
                }
            } else {
                rightHand.swipeArmed = false;
            }

            if (leftOpen && rightOpen) {
                leftHand.swipeArmed = false;
                rightHand.swipeArmed = false;
            }
        } else {
            leftHand.swipeArmed = false;
            rightHand.swipeArmed = false;
        }

        // --- Per-hand skeleton cleanup (debounced) ---
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (!h.detected) {
                h.lostFrameCount = (h.lostFrameCount || 0) + 1;
                if (h.lostFrameCount === 8) {
                    dlog('SKEL-CLEANUP', label, `HIDE (lost ${h.lostFrameCount} frames)`);
                    updateHandSkeleton(null, label, h);
                }
            } else {
                h.lostFrameCount = 0;
            }
        }

        // --- Both-hands lost cleanup (debounced) ---
        if (!anyHandDetected) {
            if (!state.handLostAt) state.handLostAt = Date.now();
            if (Date.now() - state.handLostAt > 500) {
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
        const errMsg = err?.message || String(err);
        if (errMsg !== onResults._lastErr) {
            onResults._lastErr = errMsg;
            console.warn('onResults error (once):', errMsg);
        }
    }

    canvasCtx.restore();
}
