import { PINCH_ENTER, PINCH_EXIT, GESTURE_HOLD } from './shared.js';
import { dist2, dist3 } from './helpers.js';

// ─────────────────────────────────────────────
//  GESTURE DETECTION  (distance-to-wrist method)
// ─────────────────────────────────────────────
export function detectGestures(lm, handState) {
    const wrist = lm[0];
    const pairs = [[8,5],[12,9],[16,13],[20,17]];

    // Pinch: thumb tip [4] close to index tip [8] — use 2D for stability
    const pinchD = dist2(lm[4], lm[8]);
    handState.pinchDist = pinchD;
    const enterPinch = (handState.gesture === 'Pinch') ? PINCH_EXIT : PINCH_ENTER;
    const nowPinch = pinchD < enterPinch;

    // Point: index extended (USE 3D — pointing toward camera is Z-axis movement),
    // other 3 fingers clearly curled (use 2D).
    // 3D captures forward extension toward camera; 2D alone misses it.
    const indexExtended = dist3(lm[8], wrist) > dist3(lm[5], wrist) * 1.1;
    const middleCurled  = dist2(lm[12], wrist) < dist2(lm[9], wrist) * 1.0;
    const ringCurled    = dist2(lm[16], wrist) < dist2(lm[13], wrist) * 1.0;
    const pinkyCurled   = dist2(lm[20], wrist) < dist2(lm[17], wrist) * 1.0;
    const othersCurled  = middleCurled && ringCurled && pinkyCurled;
    const nowPoint = indexExtended && othersCurled;

    // Open: all 4 fingertips extended past their MCPs — use 2D
    const allExtended = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) > dist2(lm[mcp], wrist) * 1.05
    );
    // Thumb: tip further from wrist than thumb IP joint (landmark 3)
    const thumbExtended = dist2(lm[4], wrist) > dist2(lm[3], wrist) * 1.05;
    const nowOpen = allExtended && thumbExtended && !nowPinch;

    // Fist: ALL fingertips closer to wrist than their MCPs (curled) — use 2D
    const nowFist = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) < dist2(lm[mcp], wrist) * 1.0
    );

    // Priority: Fist > Pinch > Point > Open
    let raw;
    if (nowFist)                        raw = 'Fist';
    else if (nowPinch && !nowPoint)     raw = 'Pinch';
    else if (nowPoint)                  raw = 'Point';
    else if (nowOpen)                   raw = 'Open';

    // Hold counter: require GESTURE_HOLD consecutive frames before committing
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
