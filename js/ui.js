import { state } from './shared.js';

// ─────────────────────────────────────────────
//  UI HELPERS
// ─────────────────────────────────────────────
export function updateGestureUI(gesture, handedness, handState) {
    const isRight = handedness === 'Right';
    const chip    = document.getElementById(isRight ? 'gesture-chip-r' : 'gesture-chip');
    const val     = document.getElementById(isRight ? 'gesture-val-r' : 'gesture-val');
    const handEl  = document.getElementById('hand-chip');
    const handVal = document.getElementById('hand-val');
    const pip     = document.getElementById('pip-hand-status');

    // Safety: if DOM elements are missing, silently skip to prevent
    // exceptions from cascading into the onResults catch block.
    if (!chip || !val) return;

    if (!gesture || !handState || !handState.detected) {
        if (!isRight) {
            if (handEl && handVal && pip) {
                val.textContent = 'no hand';
                handEl.style.display = 'none';
                pip.className = '';
            }
        }
        chip.className = 'status-chip';
        return;
    }

    chip.className = 'status-chip';
    val.textContent = gesture.toLowerCase();
    if (gesture === 'Point')   chip.classList.add('point');
    if (gesture === 'Pinch')   chip.classList.add('pinch');
    if (gesture === 'Open')    chip.classList.add('open');
    if (gesture === 'Fist')    chip.classList.add('fist');

    if (!isRight) {
        if (handVal && handEl && pip) {
            handVal.textContent = handedness + ' hand';
            handEl.style.display = 'inline-flex';
            pip.className = 'on';
        }
    }
}

export function updateHUD() {
    const cnt = document.getElementById('obj-count-chip');
    const sel = document.getElementById('selected-chip');
    if (!cnt) return;
    cnt.textContent = `${state.objects.length} object${state.objects.length !== 1 ? 's' : ''}`;
    if (sel) {
        if (state.selectedObject) {
            sel.textContent = `▸ ${state.selectedObject.type}`;
            sel.style.display = 'inline-flex';
        } else {
            sel.style.display = 'none';
        }
    }
}

let _notifTimer = null;
export function notify(msg) {
    const area = document.getElementById('notif');
    if (!area) return; // Safety: DOM not ready
    const el   = document.createElement('div');
    el.className    = 'notif-msg';
    el.textContent  = msg;
    area.appendChild(el);
    setTimeout(() => el.remove(), 1900);
}

// ─────────────────────────────────────────────
//  ON-SCREEN ERROR DISPLAY
// ─────────────────────────────────────────────
let _errorTimer = null;
export function showError(err) {
    const el = document.getElementById('error-display');
    if (!el) return;
    const msg = err?.message || String(err);
    el.textContent = '⚠ ' + msg;
    el.style.display = 'block';
    clearTimeout(_errorTimer);
    _errorTimer = setTimeout(() => { el.style.display = 'none'; }, 5000);
}

// ─────────────────────────────────────────────
//  DEBUG LOGGER — shows on-screen panel
// ─────────────────────────────────────────────
let _logCount = 0;
export function dlog(...args) {
    const el = document.getElementById('debug-log');
    if (!el) { console.log('[dlog]', ...args); return; }
    el.style.display = 'block';
    _logCount++;
    const timestamp = performance.now().toFixed(1);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    const line = document.createElement('div');
    line.textContent = `[${timestamp}] ${msg}`;
    el.appendChild(line);
    if (el.children.length > 60) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
    console.log(`[${timestamp}]`, ...args);
}
