import {
    state, scene, camera, renderer, controls, clock, world,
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

        // ── Camera tracking ──
        if (state.selectedObject) {
            const objPos = state.selectedObject.mesh.position;
            if (isGrabbed) {
                state.cameraTracking = true;
                state.settleTimer = 0;
            }
            if (state.cameraTracking) {
                controls.target.lerp(objPos, CAMERA_TRACK_SPEED);
                if (!isGrabbed) {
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

        controls.update();
        renderer.render(scene, camera);
    } catch (animErr) {
        console.error('animate error:', animErr?.message || animErr || '(empty/null)');
        console.error('animate stack:', animErr?.stack);
        // Re-schedule next frame even after error so loop doesn't die
        requestAnimationFrame(animate);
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
