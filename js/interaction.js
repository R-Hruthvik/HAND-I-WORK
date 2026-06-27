import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
    state, scene, camera, world, defaultMat,
    OBJECT_DEFS, THROW_VELOCITY_MULT
} from './shared.js';
import { getHand, otherHand, computePalmNormal } from './helpers.js';
import { updateHUD, notify, dlog } from './ui.js';

// ─────────────────────────────────────────────
//  VISUAL OBJECT STATES
// ─────────────────────────────────────────────
// States: idle | hover | selected | dragging
export function setObjVisualState(obj, s) {
    if (obj.state === s) return;
    obj.state = s;
    const m = obj.mesh.material;
    switch (s) {
        case 'idle':
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
            obj.mesh.scale.setScalar(1);
            break;
        case 'hover':
            m.emissive.setHex(obj.baseColor);
            m.emissiveIntensity = 0.18;
            break;
        case 'selected':
            m.emissive.setHex(0x34d399);
            m.emissiveIntensity = 0.35;
            obj.mesh.scale.setScalar(1.06);
            break;
        case 'dragging':
            m.emissive.setHex(0xfbbf24);
            m.emissiveIntensity = 0.55;
            obj.mesh.scale.setScalar(1.1);
            break;
    }
}

export function selectObject(obj) {
    if (state.selectedObject && state.selectedObject !== obj) {
        setObjVisualState(state.selectedObject, 'idle');
        // Release any active grabs on previous object
        for (const label of ['Left', 'Right']) {
            const h = state.hands[label];
            if (h.grabbedObject === state.selectedObject) {
                dlog('GRAB', `force-release ${label} on selectObject`);
                forceReleaseGrab(h);
            }
        }
    }
    state.selectedObject = obj;
    if (obj) setObjVisualState(obj, 'selected');
    dlog('SELECT', obj?.type || 'null');
    updateHUD();
}

export function removeObject(obj) {
    dlog('REMOVE', obj.type);
    spawnBurst(obj.mesh.position.clone(), obj.baseColor);
    scene.remove(obj.mesh);
    obj.mesh.geometry.dispose();
    obj.mesh.material.dispose();
    world.removeBody(obj.body);
    state.objects = state.objects.filter(o => o !== obj);
    if (state.selectedObject === obj) {
        state.selectedObject = null;
        dlog('REMOVE', 'selectedObject cleared');
    }
    // Release from any hand
    for (const label of ['Left', 'Right']) {
        const h = state.hands[label];
        if (h.grabbedObject === obj) {
            dlog('REMOVE', `released ${label} grab`);
            h.grabbedObject = null;
            h.isGrabbing = false;
            h.velHistory = [];
        }
    }
    updateHUD();
    notify('object removed');
}

// ─────────────────────────────────────────────
//  BURST PARTICLE EFFECT
// ─────────────────────────────────────────────
export function spawnBurst(worldPos, hexColor) {
    const COUNT = 14;
    const geo   = new THREE.BufferGeometry();
    const pos   = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
        pos[i*3] = worldPos.x; pos[i*3+1] = worldPos.y; pos[i*3+2] = worldPos.z;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat    = new THREE.PointsMaterial({ color: hexColor, size: 0.18, transparent: true, opacity: 1 });
    const points = new THREE.Points(geo, mat);
    scene.add(points);

    const vels = Array.from({length: COUNT}, () => new THREE.Vector3(
        (Math.random() - 0.5) * 6,
        Math.random() * 5 + 1,
        (Math.random() - 0.5) * 6
    ));
    let life = 1.0;
    function tick() {
        life -= 0.035;
        if (life <= 0) { scene.remove(points); geo.dispose(); mat.dispose(); return; }
        const arr = geo.attributes.position.array;
        vels.forEach((v, i) => {
            arr[i*3]   += v.x * 0.016; arr[i*3+1] += v.y * 0.016; arr[i*3+2] += v.z * 0.016;
            v.y -= 0.12;
        });
        geo.attributes.position.needsUpdate = true;
        mat.opacity = life;
        requestAnimationFrame(tick);
    }
    tick();
}

// ─────────────────────────────────────────────
//  OBJECT SPAWNING
// ─────────────────────────────────────────────
export function spawnObject(type) {
    const def  = OBJECT_DEFS[type];
    if (!def) { dlog('SPAWN', `unknown type ${type}`); return; }
    const x = (Math.random() - 0.5) * 5;
    const z = (Math.random() - 0.5) * 3;
    const y = 6;

    const mat  = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.35, metalness: 0.15 });
    const mesh = new THREE.Mesh(def.geo(), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    scene.add(mesh);

    const body = new CANNON.Body({ mass: 1, material: defaultMat, shape: def.shape(),
        position: new CANNON.Vec3(x, y, z), linearDamping: 0.05, angularDamping: 0.1 });
    world.addBody(body);

    const obj = { mesh, body, type, baseColor: def.color, state: 'idle' };
    state.objects.push(obj);
    dlog('SPAWN', type, `at (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
    selectObject(obj);
    updateHUD();
    notify(`${type} spawned`);
    return obj;
}
window.spawnObject = spawnObject;

// ─────────────────────────────────────────────
//  GRAB / RELEASE
// ─────────────────────────────────────────────
export function startGrab(handState, label) {
    if (!state.selectedObject) { dlog('GRAB', 'start skipped - no selectedObject'); return; }
    handState.isGrabbing = true;
    handState.grabbedObject = state.selectedObject;
    handState.moveBaseHand.copy(handState.handPos);
    handState.moveBaseObj.copy(state.selectedObject.mesh.position);
    handState.springVel.set(0, 0, 0);
    handState.velHistory = [];
    handState.releaseHold = 0;  // Critical: clear any leftover from previous grab
    dlog('GRAB', label, 'start on', state.selectedObject.type);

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
    // controls.enabled removed
}

export function releaseGrab(handState, label, velocity) {
    if (!handState.grabbedObject) { dlog('GRAB', 'release skipped - no grabbedObject'); return; }
    const obj = handState.grabbedObject;
    dlog('GRAB', label, 'release');
    obj.body.type = CANNON.Body.DYNAMIC;
    obj.body.mass = 1;
    obj.body.updateMassProperties();
    obj.body.wakeUp();

    if (velocity && velocity.lengthSq() > 35.0) {
        obj.body.velocity.set(velocity.x, velocity.y, velocity.z);
        obj.body.angularVelocity.set(
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2,
            (Math.random() - 0.5) * 2
        );
        dlog('THROW', label, velocity.length().toFixed(2));
        notify('thrown!');
        
        // Trigger cinematic throw
        state.cameraState.mode = 'cinematic_throw';
        state.cameraState.throwTarget = obj;
        state.cameraState.returnTimer = 0;
        state.cameraState.dragStartPos.copy(camera.position);
        state.cameraState.dragStartLookAt.copy(state.cameraState.lookAt);
    }

    setObjVisualState(obj, 'selected');
    handState.isGrabbing = false;
    handState.grabbedObject = null;
    state._dualGrabActive = false;
    // controls.enabled removed
}

export function forceReleaseGrab(handState) {
    if (!handState.isGrabbing) return;
    const label = handState === state.hands.Left ? 'Left' : 'Right';
    dlog('GRAB', label, 'force-release');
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
    state._dualGrabActive = false;
}

export function computeThrowVelocity(handState) {
    if (handState.velHistory.length < 2) return null;
    const last = handState.velHistory[handState.velHistory.length - 1];
    const first = handState.velHistory[0];
    const dt = (handState.velHistory.length - 1) * (1/60);
    const vel = new THREE.Vector3().copy(last).sub(first).multiplyScalar(THROW_VELOCITY_MULT / dt);
    return vel;
}
