import * as THREE from 'three';
import {
    state, scene, camera, renderer, clock, world,
    STEP, CAMERA_TRACK_SPEED, SETTLE_VELOCITY_THR, SETTLE_FRAME_COUNT
} from './shared.js';
import { spawnObject, computeThrowVelocity } from './interaction.js';

// ─────────────────────────────────────────────
//  ANIMATION LOOP
// ─────────────────────────────────────────────
let   fpsFrames = 0, fpsLast = performance.now(), fpsVal = 60;

function animate() {
    try {
        requestAnimationFrame(animate);

        const dt = clock.getDelta();
        world.step(STEP, dt, 3);

        // Check if any hand is grabbing
        const isGrabbed = state.hands.Left.isGrabbing || state.hands.Right.isGrabbing;

        // Sync meshes to physics
        state.objects.forEach(obj => {
            const heldByLeft = state.hands.Left.grabbedObject === obj;
            const heldByRight = state.hands.Right.grabbedObject === obj;
            if (heldByLeft || heldByRight) {
                // Held — mesh position set by spring system in onResults
                obj.mesh.position.copy(obj.body.position);
            } else {
                obj.mesh.position.copy(obj.body.position);
                obj.mesh.quaternion.copy(obj.body.quaternion);
            }
            // Safety reset if fallen through floor
            if (obj.mesh.position.y < -15) {
                obj.body.position.set((Math.random()-0.5)*4, 6, (Math.random()-0.5)*4);
                obj.body.velocity.setZero();
                obj.body.wakeUp();
            }
        });

        // ── Camera tracking / Rotation panning ──
        const cs = state.cameraState;

        // Reset camera positions if they ever become NaN
        if (isNaN(camera.position.x) || isNaN(camera.position.y) || isNaN(camera.position.z)) {
            console.warn('[Camera Safety] Position was NaN, resetting camera.');
            camera.position.set(0, 5, 12);
        }
        if (isNaN(cs.lookAt.x) || isNaN(cs.lookAt.y) || isNaN(cs.lookAt.z)) {
            cs.lookAt.set(0, 0, 0);
        }

        // Apply panning rotation around center if velocity is valid and finite
        if (isFinite(cs.panVelocity.y) && Math.abs(cs.panVelocity.y) > 0.0001) {
            const rotY = cs.panVelocity.y;
            
            // Orbit camera position around LookAt target
            const offset = camera.position.clone().sub(cs.lookAt);
            
            // Safety: Ensure camera is at a minimum distance to prevent lookAt degeneracy
            if (isNaN(offset.lengthSq()) || offset.lengthSq() < 0.2) {
                offset.set(0, 0, 1).multiplyScalar(5.0);
            }

            offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
            
            const nextPos = cs.lookAt.clone().add(offset);
            if (isFinite(nextPos.x) && isFinite(nextPos.y) && isFinite(nextPos.z)) {
                camera.position.copy(nextPos);
            }
            
            // Decay the velocity
            cs.panVelocity.multiplyScalar(0.88);
        }

        // Double check minimum distance safety (including NaN check)
        const camTargetDist = camera.position.distanceTo(cs.lookAt);
        if (isNaN(camTargetDist) || camTargetDist < 0.5) {
            camera.position.set(0, 5, 12);
            cs.lookAt.set(0, 0, 0);
        }

        if (cs.mode === 'cinematic_throw') {
            if (!cs.throwTarget || !cs.throwTarget.body) {
                // Safety: thrown object was deleted or doesn't exist — abort tracking
                cs.mode = 'returning';
                cs.returnTimer = 0;
            } else {
                // Track the thrown object
                const objPos = cs.throwTarget.mesh.position;
                const targetCamPos = objPos.clone().add(new THREE.Vector3(0, 3, 5));
                camera.position.lerp(targetCamPos, CAMERA_TRACK_SPEED * 0.5);
                cs.lookAt.lerp(objPos, CAMERA_TRACK_SPEED);
                camera.lookAt(cs.lookAt);

                // Check if object is settling
                const v = cs.throwTarget.body.velocity;
                const velSq = v.x * v.x + v.y * v.y + v.z * v.z;
                cs.returnTimer++;
                if (velSq < SETTLE_VELOCITY_THR) {
                    if (cs.returnTimer > SETTLE_FRAME_COUNT) {
                        cs.mode = 'returning';
                        cs.returnTimer = 0;
                    }
                }
                // Safety timeout: if tracking for more than 300 frames (~5s), force return
                if (cs.returnTimer > 300) {
                    cs.mode = 'returning';
                    cs.returnTimer = 0;
                }
            }
        } else if (cs.mode === 'returning') {
            // Smoothly swoop back to original position
            const targetPos = cs.dragStartPos;
            const targetLook = cs.dragStartLookAt;
            camera.position.lerp(targetPos, CAMERA_TRACK_SPEED * 0.3);
            cs.lookAt.lerp(targetLook, CAMERA_TRACK_SPEED * 0.3);
            camera.lookAt(cs.lookAt);

            if (camera.position.distanceTo(targetPos) < 0.1 && cs.lookAt.distanceTo(targetLook) < 0.1) {
                cs.mode = 'hud';
                cs.throwTarget = null;
            }
        } else {
            // 'hud' mode or returning: default camera alignment
            camera.lookAt(cs.lookAt);
        }

        // ── Throw indicator ──
        const grabHand = state.hands.Left.isGrabbing ? state.hands.Left : (state.hands.Right.isGrabbing ? state.hands.Right : null);
        const throwBar = document.getElementById('throw-indicator');
        const throwFill = document.getElementById('throw-bar-fill');
        if (throwBar && throwFill) {
            if (grabHand && grabHand.velHistory.length > 1) {
                const vel = computeThrowVelocity(grabHand);
                const power = vel ? Math.min(1, vel.length() / 15) : 0;
                throwFill.style.width = (power * 100) + '%';
                throwBar.classList.add('visible');
            } else {
                throwBar.classList.remove('visible');
                throwFill.style.width = '0%';
            }
        }

        // FPS counter (update every 30 frames)
        fpsFrames++;
        if (fpsFrames >= 30) {
            const now = performance.now();
            fpsVal = Math.round(30000 / (now - fpsLast));
            fpsLast = now; fpsFrames = 0;
            const fpEl = document.getElementById('fps-val');
            if (fpEl) fpEl.textContent = fpsVal;
            const fpChip = document.getElementById('fps-chip');
            if (fpChip) {
                fpChip.querySelector('.dot').style.background =
                    fpsVal > 50 ? 'var(--green)' : fpsVal > 30 ? 'var(--amber)' : 'var(--red)';
            }
        }

        // controls.update() removed
        renderer.render(scene, camera);
    } catch (animErr) {
        const errMsg = animErr?.message || String(animErr || '(empty/null)');
        // Only report each unique animate error once to prevent console flood
        if (errMsg !== animate._lastErr) {
            animate._lastErr = errMsg;
            console.warn('animate error (reported once):', errMsg);
            if (animErr?.stack) console.warn('animate stack:', animErr.stack);
        }
        // Removed duplicate requestAnimationFrame here to prevent exponential loop explosion
    }
}

window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

animate();

// Pre-spawn a few objects so the scene isn't empty
setTimeout(() => {
    spawnObject('cube');
    spawnObject('sphere');
    spawnObject('diamond');
}, 800);
