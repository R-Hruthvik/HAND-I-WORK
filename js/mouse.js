import { state, raycaster, mouse, camera } from './shared.js';
import { selectObject } from './interaction.js';

// ─────────────────────────────────────────────
//  MOUSE FALLBACK (click to select)
// ─────────────────────────────────────────────
window.addEventListener('pointerdown', e => {
    if (state.hands.Left.detected || state.hands.Right.detected) return;
    if (e.target.closest('#library, #gesture-guide, #webcam-pip')) return;
    mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(state.objects.map(o => o.mesh));
    selectObject(hits.length ? state.objects.find(o => o.mesh === hits[0].object) : null);
});
