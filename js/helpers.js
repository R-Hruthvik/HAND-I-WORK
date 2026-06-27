import * as THREE from 'three';
import { state, camera, SPRING_STIFFNESS, SPRING_DAMPING } from './shared.js';

// ─────────────────────────────────────────────
//  SPRING PHYSICS
// ─────────────────────────────────────────────
export function springUpdate(velocity, current, target, dt) {
    const force = new THREE.Vector3()
        .copy(target)
        .sub(current)
        .multiplyScalar(SPRING_STIFFNESS)
        .sub(velocity.clone().multiplyScalar(SPRING_DAMPING));
    velocity.add(force.multiplyScalar(dt));
    return current.clone().add(velocity.clone().multiplyScalar(dt));
}

// ─────────────────────────────────────────────
//  HELPERS
// ─────────────────────────────────────────────
export function getHand(label) {
    return state.hands[label] || null;
}

export function otherHand(label) {
    return label === 'Left' ? state.hands.Right : state.hands.Left;
}

// ─────────────────────────────────────────────
//  DISTANCE
// ─────────────────────────────────────────────
export function dist3(a, b) {
    return Math.sqrt((a.x-b.x)**2 + (a.y-b.y)**2 + (a.z-b.z)**2);
}
// 2D distance only (ignores noisy z-coordinates from MediaPipe)
export function dist2(a, b) {
    return Math.sqrt((a.x-b.x)**2 + (a.y-b.y)**2);
}

// ─────────────────────────────────────────────
//  PALM HELPERS
// ─────────────────────────────────────────────
export function getPalmNDC(lm) {
    const ids = [0, 5, 9, 13, 17];
    let sx = 0, sy = 0;
    ids.forEach(i => { sx += lm[i].x; sy += lm[i].y; });
    sx /= ids.length; sy /= ids.length;
    return new THREE.Vector2((sx - 0.5) * 2, -(sy - 0.5) * 2);
}

export function computePalmNormal(lm) {
    if (!lm || lm.length < 18) return new THREE.Vector3(0, 0, -1);
    const p0 = new THREE.Vector3(lm[0].x, lm[0].y, lm[0].z);
    const p1 = new THREE.Vector3(lm[5].x, lm[5].y, lm[5].z);
    const p2 = new THREE.Vector3(lm[17].x, lm[17].y, lm[17].z);
    const a = new THREE.Vector3().copy(p1).sub(p0);
    const b = new THREE.Vector3().copy(p2).sub(p0);
    const cross = new THREE.Vector3().crossVectors(a, b);
    if (cross.lengthSq() < 0.0001) return new THREE.Vector3(0, 0, -1);
    const nrm = cross.normalize();
    if (nrm.z > 0) nrm.negate();
    return nrm;
}

export function getHandOrientation(handPos) {
    // Cinematic FPS HUD Hands:
    // Hands point in the direction the camera is looking.
    // MediaPipe axes: +Y = finger dir, +Z = palm dir, +X = thumb side
    // We map: MP+X → camera right, MP+Y → camera forward, MP+Z → camera down (negate up)
    
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    
    // We want the hand to point slightly inward to look natural (like holding something)
    // but for now, straight forward aligns with the screen perfectly.
    // Let's angle them slightly down and inward for a natural relaxed HUD pose.
    // However, the cleanest mapping is just matching camera space perfectly.

    // Up vector from camera
    const up = new THREE.Vector3(0, 1, 0);
    up.applyQuaternion(camera.quaternion);

    const right = new THREE.Vector3().crossVectors(forward, up).normalize();

    // The palm should face "down" relative to the camera, so MP+Z = -up
    const m = new THREE.Matrix4().makeBasis(right, forward, up.clone().negate());
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    if (isNaN(q.x) || isNaN(q.y) || isNaN(q.z) || isNaN(q.w)) {
        return new THREE.Quaternion(); // Safe fallback identity quaternion
    }
    return q;
}

export function computeWorldPoints(lm, handPos) {
    const wrist = lm[0];
    const HAND_SIZE = 4.0;
    const handQuat = getHandOrientation(handPos);
    return lm.map(lmPt => {
        const dx = -(lmPt.x - wrist.x) * HAND_SIZE;
        const dy = -(lmPt.y - wrist.y) * HAND_SIZE;
        const dz = (lmPt.z - wrist.z) * HAND_SIZE;
        const offset = new THREE.Vector3(dx, dy, dz);
        offset.applyQuaternion(handQuat);
        return handPos.clone().add(offset);
    });
}
