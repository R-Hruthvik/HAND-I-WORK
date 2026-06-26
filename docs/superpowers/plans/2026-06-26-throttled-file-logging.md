# Throttled File Logger & Clean UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a local zero-dependency Node.js background logging server and a client-side throttled logging engine in `js/ui.js`, and completely remove the on-screen debug panel to eliminate Chrome lag.

**Architecture:** Create `logger-server.js` in the root directory. Modify `js/ui.js` to implement rate-limiting (max 2 logs/sec), hook unhandled browser exceptions, and intercept console logs safely using original console reference fallbacks. Remove the `#debug-log` DOM element from `index.html`.

**Tech Stack:** Node.js (http/fs/path), JavaScript (ES modules, Fetch API, performance.now).

---

### Task 1: Node.js Logger Server

**Files:**
- Create: `logger-server.js`

- [ ] **Step 1: Write the zero-dependency Node.js server**

Create `logger-server.js` in the project root folder. Write the complete server logic utilizing only native modules (`http`, `fs`, `path`) to listen on port 3001, handle CORS preflight OPTIONS, and append incoming text to `debug.log`:

```javascript
const http = require('http');
const fs = require('fs');
const path = require('path');

const LOG_FILE = path.join(__dirname, 'debug.log');

const server = http.createServer((req, res) => {
    // Enable CORS for localhost:3000 / all origins
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.method === 'POST' && req.url === '/log') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                // Append log message with a newline
                fs.appendFileSync(LOG_FILE, body + '\n', 'utf8');
                res.writeHead(200, { 'Content-Type': 'text/plain' });
                res.end('OK');
            } catch (err) {
                console.error('Failed to write log to file:', err);
                res.writeHead(500);
                res.end('Internal Server Error');
            }
        });
    } else {
        res.writeHead(404);
        res.end('Not Found');
    }
});

const PORT = 3001;
server.listen(PORT, () => {
    console.log(`[HAND-I-WORK LOG SERVER] Running on http://localhost:${PORT}`);
    console.log(`[HAND-I-WORK LOG SERVER] Appending logs to: ${LOG_FILE}`);
});
```

- [ ] **Step 2: Commit**

```bash
git add logger-server.js
git commit -m "feat: add zero-dependency node logging server"
```

---

### Task 2: Throttled Client-Side Logger

**Files:**
- Modify: `js/ui.js`

- [ ] **Step 1: Implement throttling and console hooking in `js/ui.js`**

Replace the existing `showError` and `dlog` functions, and add global window error trapping and console hooks at the bottom of the file. Maintain original console references to prevent infinite recursion during logging failures:

```javascript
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
```

- [ ] **Step 2: Commit**

```bash
git add js/ui.js
git commit -m "feat: implement throttled client-side logging and console hooks"
```

---

### Task 3: UI Cleanup

**Files:**
- Modify: `index.html`

- [ ] **Step 1: Remove `#debug-log` panel**

Remove the HTML element `<div id="debug-log" ...></div>` from `index.html` (around line 155):

```html
<<<<
    <!-- Debug log panel -->
    <div id="debug-log" style="position:fixed; bottom:70px; left:20px; right:auto; width:350px; max-height:200px; overflow-y:auto; background:rgba(0,0,0,0.85); color:#0f0; font-family:'Space Mono',monospace; font-size:10px; padding:6px 8px; border-radius:6px; z-index:999; border:1px solid #333; display:none;"></div>
====
    <!-- (Debug log panel removed) -->
>>>>
```

- [ ] **Step 2: Commit**

```bash
git add index.html
git commit -m "style: remove debug log panel from HTML"
```

---

### Task 4: Verification & Syntax Checks

- [ ] **Step 1: Run syntax validation**

Verify that all ES modules parse successfully without syntax issues:

```powershell
Get-ChildItem js/*.js | ForEach-Object { node --check $_.FullName }
```

Expected output: Command completes successfully with all 11 files printed.

- [ ] **Step 2: Start background logging server**

Propose the command to start the logging server in the background:

Run: `node logger-server.js`

- [ ] **Step 3: Verification**

Ask the user to hard refresh Chrome, open the developer tools console, perform some spawns/throws, and check `debug.log` at the project root to verify the output formatting and that there is zero lag.
