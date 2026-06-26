import * as THREE from 'three';
import {
    jointMeshesLeft, boneMeshesLeft, palmLightLeft,
    jointMeshesRight, boneMeshesRight, palmLightRight,
    HAND_CONNECTIONS
} from './shared.js';
import { getHandOrientation } from './helpers.js';
import { dlog } from './ui.js';

// ─────────────────────────────────────────────
//  3D HAND SKELETON UPDATE
// ─────────────────────────────────────────────
export function updateHandSkeleton(landmarks, handLabel, handState) {
    const isLeft = handLabel !== 'Right';
    const jointMeshes = isLeft ? jointMeshesLeft : jointMeshesRight;
    const boneMeshes = isLeft ? boneMeshesLeft : boneMeshesRight;
    const pLight = isLeft ? palmLightLeft : palmLightRight;

    if (!landmarks) {
        jointMeshes.forEach(m => m.visible = false);
        boneMeshes.forEach(m => m.visible = false);
        pLight.intensity = 0;
        return;
    }

    const wrist = landmarks[0];
    const HAND_SIZE = 4.0;
    const handQuat = getHandOrientation(handState.handPos);

    const worldPts = landmarks.map(lm => {
        const dx = -(lm.x - wrist.x) * HAND_SIZE;
        const dy = -(lm.y - wrist.y) * HAND_SIZE;
        const dz = (lm.z - wrist.z) * HAND_SIZE;
        const offset = new THREE.Vector3(dx, dy, dz);
        offset.applyQuaternion(handQuat);
        return handState.handPos.clone().add(offset);
    });

    handState.indexTipWorld.copy(worldPts[8]);

    jointMeshes.forEach((mesh, i) => {
        mesh.position.copy(worldPts[i]);
        mesh.visible = true;
    });

    HAND_CONNECTIONS.forEach(([a, b], i) => {
        const pA = worldPts[a];
        const pB = worldPts[b];
        if (!pA || !pB) return;
        const len = pA.distanceTo(pB);
        if (len < 0.001) { boneMeshes[i].visible = false; return; } // skip degenerate
        const mid = pA.clone().add(pB).multiplyScalar(0.5);
        const dir = pB.clone().sub(pA).normalize();
        const bone = boneMeshes[i];
        bone.position.copy(mid);
        bone.scale.set(1, len, 1);
        const up = new THREE.Vector3(0, 1, 0);
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
        bone.quaternion.copy(quat);
        bone.visible = true;
    });

    pLight.position.copy(worldPts[0]);
    pLight.intensity = 1.2;
}
