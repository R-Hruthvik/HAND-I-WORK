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
    if (!area) return;
    const el   = document.createElement('div');
    el.className    = 'notif-msg';
    el.textContent  = msg;
    area.appendChild(el);
    setTimeout(() => el.remove(), 1900);
}

// ─────────────────────────────────────────────
//  LIGHTWEIGHT LOGGING ENGINE
// ─────────────────────────────────────────────

// Keep a set of active errors to prevent showing the exact same error repeatedly (flooding)
const activeErrors = new Set();
// Keep track of rate limit for server logs
let lastLogTime = 0;
const SERVER_LOG_INTERVAL = 3000; // Only send to server at most once every 3 seconds

function sendToServer(msg, tag = 'INFO') {
    const now = Date.now();
    if (now - lastLogTime < SERVER_LOG_INTERVAL) return; // Drop to prevent crash/stutter
    lastLogTime = now;

    const timestamp = new Date().toISOString();
    const formattedLog = `[${timestamp}] [${tag}] ${msg}`;

    fetch('http://localhost:3001/log', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: formattedLog
    }).catch(() => {
        // Fail completely silently to prevent recursive crash if server is down
    });
}

export function showError(err) {
    const msg = err?.message || String(err);
    
    // Only display and print unique errors to prevent spamming
    if (activeErrors.has(msg)) return;
    activeErrors.add(msg);
    // Auto-remove from active errors set after 6 seconds
    setTimeout(() => activeErrors.delete(msg), 6000);

    const el = document.getElementById('error-display');
    if (el) {
        el.textContent = '⚠ ' + msg;
        el.style.display = 'block';
        clearTimeout(_errorTimer);
        _errorTimer = setTimeout(() => { el.style.display = 'none'; }, 5000);
    }

    console.error('[showError]', err);
    sendToServer(`${msg}\n${err?.stack || ''}`, 'ERROR');
}

export function dlog(...args) {
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    console.log('[dlog]', ...args);
    sendToServer(msg, 'INFO');
}


