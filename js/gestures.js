import { PINCH_ENTER, PINCH_EXIT } from './shared.js';
import { dist2, dist3 } from './helpers.js';

// ─────────────────────────────────────────────
//  GESTURE DETECTION  (distance-to-wrist method)
//  Uses debounce (hold-count) to prevent flicker.
// ─────────────────────────────────────────────
export function detectGestures(lm, handState) {
    if (!lm || lm.length < 21) {
        return 'None';
    }
    const wrist = lm[0];
    const pairs = [[8,5],[12,9],[16,13],[20,17]];

    // ── RAW GEOMETRIC CHECKS ──
    const handSize = dist2(wrist, lm[9]);
    const hSize = Math.max(0.01, handSize);

    // Pinch: thumb tip [4] close to index tip [8]
    const pinchD = dist2(lm[4], lm[8]);
    handState.pinchDist = pinchD;
    const normalizedPinchD = pinchD / hSize;
    const enterPinch = (handState.gesture === 'Pinch') ? 0.55 : 0.38; // relative ratio thresholds
    const nowPinch = normalizedPinchD < enterPinch;

    // Fist: ALL fingertips clearly closer to wrist than their MCPs
    const nowFist = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) < dist2(lm[mcp], wrist) * 0.82
    ) && (dist2(lm[4], wrist) < dist2(lm[3], wrist) * 0.88);

    // Point: ONLY index clearly extended, others clearly curled. Anti-pinch guard.
    const indexExtended3d  = dist3(lm[8], wrist) > dist3(lm[5], wrist) * 1.2;
    const middleCurled     = dist2(lm[12], wrist) < dist2(lm[9], wrist)  * 0.88;
    const ringCurled       = dist2(lm[16], wrist) < dist2(lm[13], wrist) * 0.88;
    const pinkyCurled      = dist2(lm[20], wrist) < dist2(lm[17], wrist) * 0.88;
    const nowPoint = indexExtended3d && middleCurled && ringCurled && pinkyCurled && !nowPinch && !nowFist;

    // Open: ALL 4 fingers extended AND spread apart (not tightly together)
    const allTipsExtended = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) > dist2(lm[mcp], wrist) * 1.08
    );
    const thumbExtended = dist2(lm[4], wrist) > dist2(lm[3], wrist) * 1.08;
    // Fingers must be spread — index to pinky tip span normalized by handSize
    const fingersSpread = (dist2(lm[8], lm[20]) / hSize) > 0.65;
    const nowOpen = allTipsExtended && thumbExtended && fingersSpread && !nowPinch && !nowFist;

    // Flat (Camera Drag): All 4 fingers extended AND TIGHTLY together (karate chop hand),
    // thumb clearly tucked against the palm side.
    // Must NOT be a pinch or fist.
    const allTipsExtendedFlat = pairs.every(([tip, mcp]) =>
        dist2(lm[tip], wrist) > dist2(lm[mcp], wrist) * 1.06
    );
    const fingersTight =
        (dist2(lm[8], lm[12]) / hSize) < 0.35 &&
        (dist2(lm[12], lm[16]) / hSize) < 0.35 &&
        (dist2(lm[16], lm[20]) / hSize) < 0.35;
    const thumbTuckedFlat = (dist2(lm[4], lm[5]) / hSize) < 0.4 || (dist2(lm[4], lm[9]) / hSize) < 0.4;
    const nowFlat = allTipsExtendedFlat && fingersTight && thumbTuckedFlat && !nowPinch && !nowFist;

    // ── VELOCITY LOCKOUT ──
    // Don't allow Fist or Pinch to trigger while hand is moving fast
    let handSpeed = 0;
    if (handState.velHistory && handState.velHistory.length > 0) {
        const lastPos = handState.velHistory[handState.velHistory.length - 1];
        handSpeed = handState.handPos.distanceTo(lastPos);
    }
    const isMovingFast = handSpeed > 0.18;

    // ── PRIORITY (highest → lowest) ──
    // Fist and Pinch require no fast movement.
    let raw;
    if (nowFist && !isMovingFast)                       raw = 'Fist';
    else if (nowPinch && !nowPoint && !isMovingFast)    raw = 'Pinch';
    else if (nowPoint)                                  raw = 'Point';
    else if (nowFlat && !nowPinch)                      raw = 'Flat';
    else if (nowOpen)                                   raw = 'Open';
    // else raw remains undefined → 'None'

    // ── DEBOUNCE (HOLD COUNT) ──
    // A gesture must be stable for N consecutive frames before being committed.
    // Uses two separate counters: positiveHold (for confirming gestures) and
    // noneHold (for clearing back to None).
    const requiredHold = {
        Fist:  6, // ~100ms — destructive
        Pinch: 3, // ~50ms
        Point: 5, // ~83ms — flicker-prone
        Flat:  4, // ~67ms
        Open:  2, // ~33ms
    };

    if (!raw) {
        // No recognized gesture — count frames to clear
        handState._noneHold = (handState._noneHold || 0) + 1;
        if (handState._noneHold >= 5) {
            // Stable enough: commit to None
            handState.gesture = 'None';
            handState.pendingGesture = null;
            handState.gestureHold = 0;
        }
        // Else keep the current committed gesture alive (sticky buffer)
    } else {
        handState._noneHold = 0; // Reset none counter whenever we see ANY gesture

        if (raw === handState.gesture) {
            // Already confirmed — keep stable
            handState.gestureHold = 0;
            handState.pendingGesture = null;
        } else if (raw === handState.pendingGesture) {
            // Accumulating hold frames
            handState.gestureHold = (handState.gestureHold || 0) + 1;
            if (handState.gestureHold >= (requiredHold[raw] || 1)) {
                handState.gesture = raw;
                handState.pendingGesture = null;
                handState.gestureHold = 0;
            }
        } else {
            // New candidate — start fresh hold count
            handState.pendingGesture = raw;
            handState.gestureHold = 1;
        }
    }

    return handState.gesture;
}


