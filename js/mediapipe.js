import { videoEl } from './shared.js';
import { onResults } from './onresults.js';

// ─────────────────────────────────────────────
//  MEDIAPIPE INIT (WITH SAFE RETRY FOR CDN LOADING)
// ─────────────────────────────────────────────
function startMediaPipe() {
    if (typeof Hands === 'undefined' || typeof Camera === 'undefined') {
        console.warn('MediaPipe Hands/Camera not loaded yet. Retrying in 100ms...');
        setTimeout(startMediaPipe, 100);
        return;
    }

    try {
        const handsModel = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
        handsModel.setOptions({
            maxNumHands: 2,
            modelComplexity: 1,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.3, // Lowered from 0.5 — keeps tracking alive during fast/occluded moves
        });
        handsModel.onResults(onResults);

        const camUtil = new Camera(videoEl, {
            onFrame: async () => { await handsModel.send({ image: videoEl }); },
            width: 320, height: 240,
        });

        camUtil.start()
            .then(() => {
                const loader = document.getElementById('loader');
                if (loader) {
                    loader.style.opacity = '0';
                    setTimeout(() => loader.remove(), 600);
                }
            })
            .catch(err => {
                console.error(err);
                const sub = document.getElementById('loader-sub');
                if (sub) sub.textContent = 'camera access denied';
            });
    } catch (e) {
        console.error('Failed to initialize MediaPipe:', e);
        const sub = document.getElementById('loader-sub');
        if (sub) sub.textContent = 'MediaPipe initialization failed';
    }
}

startMediaPipe();
