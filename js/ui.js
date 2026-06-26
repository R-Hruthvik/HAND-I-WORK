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
//  RATE-LIMITED FILE LOGGING ENGINE
// ─────────────────────────────────────────────
const MAX_LOGS_PER_SECOND = 2;
let logsSentInCurrentWindow = 0;
let suppressedCount = 0;

// Save original console methods to bypass hooks and prevent infinite recursion
const originalConsoleLog = console.log;
const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;

// Rolling window reset every 1 second
setInterval(() => {
    if (suppressedCount > 0) {
        sendToServer(`[SUPPRESSED] ${suppressedCount} duplicate/spam logs omitted in the last second`, 'WARN');
        suppressedCount = 0;
    }
    logsSentInCurrentWindow = 0;
}, 1000);

function sendToServer(msg, tag = 'INFO') {
    const timestamp = new Date().toISOString();
    const formattedLog = `[${timestamp}] [${tag}] ${msg}`;
    
    fetch('http://localhost:3001/log', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: formattedLog
    }).catch(err => {
        // Fallback directly to the original console warn to avoid infinite loop recursion
        originalConsoleWarn.call(console, '[Logger Server Offline] Fallback log:', formattedLog);
    });
}

// ─────────────────────────────────────────────
//  ON-SCREEN ERROR DISPLAY
// ─────────────────────────────────────────────
let _errorTimer = null;
export function showError(err) {
    const el = document.getElementById('error-display');
    const msg = err?.message || String(err);
    const stack = err?.stack || '';
    
    if (el) {
        el.textContent = '⚠ ' + msg;
        el.style.display = 'block';
        clearTimeout(_errorTimer);
        _errorTimer = setTimeout(() => { el.style.display = 'none'; }, 5000);
    }

    // Log to standard browser console
    originalConsoleError.call(console, '[showError]', err);

    // Rate-limited send to file server
    if (logsSentInCurrentWindow < MAX_LOGS_PER_SECOND) {
        logsSentInCurrentWindow++;
        sendToServer(`${msg}\n${stack}`, 'ERROR');
    } else {
        suppressedCount++;
    }
}

// ─────────────────────────────────────────────
//  DEBUG LOGGER
// ─────────────────────────────────────────────
export function dlog(...args) {
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    
    // Log to standard developer console
    originalConsoleLog.call(console, '[dlog]', ...args);

    if (logsSentInCurrentWindow < MAX_LOGS_PER_SECOND) {
        logsSentInCurrentWindow++;
        sendToServer(msg, 'INFO');
    } else {
        suppressedCount++;
    }
}

// ─────────────────────────────────────────────
//  GLOBAL ERROR HOOKS & CONSOLE INTERCEPTORS
// ─────────────────────────────────────────────
window.addEventListener('error', (e) => {
    showError(e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
    showError(e.reason);
});

// Intercept all manual console.error and console.warn calls
console.error = function(...args) {
    originalConsoleError.apply(console, args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    if (logsSentInCurrentWindow < MAX_LOGS_PER_SECOND) {
        logsSentInCurrentWindow++;
        sendToServer(msg, 'CONSOLE-ERROR');
    } else {
        suppressedCount++;
    }
};

console.warn = function(...args) {
    originalConsoleWarn.apply(console, args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    if (logsSentInCurrentWindow < MAX_LOGS_PER_SECOND) {
        logsSentInCurrentWindow++;
        sendToServer(msg, 'CONSOLE-WARN');
    } else {
        suppressedCount++;
    }
};
