# Throttled File Logger & Clean UI — Design Specification

## Overview

A robust design to eliminate all browser-side performance bottlenecks (lagginess, high-frequency paint/reflow storms, browser crashes) and UI obstructions by:
1. **Removing the on-screen green debug panel entirely** from the DOM.
2. **Setting up a lightweight, zero-dependency Node.js logging server** (`logger-server.js` running on port 3001) that appends beautifully formatted log details to a project file (`debug.log`).
3. **Implementing client-side rate-limiting (throttling)** to cap console error and action logging at **2 logs per second** to prevent network/browser thread choking, while aggregating suppressed logs into a summary.
4. **Hooking into all unhandled browser errors, promise rejections, and console.error/warn** to intercept and record library-level (Three.js, MediaPipe) issues.

---

## 1. System Architecture

```mermaid
graph TD
    A[Web Browser - Port 3000] -->|Throttled POST /log| B[logger-server.js - Port 3001]
    B -->|Append| C[debug.log]
    
    subgraph Web Browser Application
        D[App Events & Actions] -->|dlog| F[Rate-Limiting Logger]
        E[Console Errors & Unhandled Exceptions] -->|window.onerror| F
        F -->|If Rate < 2/sec| A
        F -->|If Rate >= 2/sec| G[Buffer & Suppress]
    end
```

---

## 2. Component Design

### 2.1 Client-Side Logger (`js/ui.js`)
We will replace the DOM-manipulating `dlog` function with a high-performance, rate-limited logger.

* **Rate Limiting Engine**:
  * We will use a token bucket or rolling window algorithm.
  * Maximum capacity: **2 logs per second**.
  * Aggregation: If more than 2 logs occur within a 1-second window, we increment a `suppressedCount` counter and discard the individual logs.
  * Periodically (every 1 second), if `suppressedCount > 0`, we send a summary log to the server: `[SUPPRESSED] <N> duplicate/spam logs omitted in the last second`.
* **CORS-safe HTTP Post**:
  * Logs will be sent asynchronously via `fetch('http://localhost:3001/log', { method: 'POST', body: logData })`.
  * The fetch will be wrapped in a try-catch and will fail silently (or fallback to basic `console.log`) if the server is offline, ensuring the main app never crashes due to logging server downtime.

### 2.2 Global Error Hooking (`js/onresults.js` & `js/ui.js`)
We will intercept all forms of errors:
* Hook `window.onerror` and `window.onunhandledrejection`.
* Intercept `console.error` and `console.warn` by wrapping the original window methods. This captures silent errors thrown by dependencies like MediaPipe or Three.js.

### 2.3 Zero-Dependency Node.js Server (`logger-server.js`)
A simple, single-file server located in the project root:
* Built using Node's native `http` and `fs` modules.
* Listens on port `3001` (CORS headers enabled: `Access-Control-Allow-Origin: *`).
* Appends incoming logs to `debug.log` with a clean, standard ISO timestamp:
  `[YYYY-MM-DD HH:mm:ss.SSS] [TAG] message`

### 2.4 UI Cleanup (`index.html`)
* The `<div id="debug-log">` element will be completely deleted from the HTML.
* CSS rules for `#debug-log` (if any remain) will be cleaned up.

---

## 3. Verification Plan

### Automated Verification
* Run syntax checks on all modified modules to ensure no module graph issues:
  `Get-ChildItem js/*.js | ForEach-Object { node --check $_.FullName }`

### Manual Verification
1. **Start the Logging Server**: Run `node logger-server.js` in a separate terminal.
2. **Launch the App**: Open Chrome at `http://localhost:3000`.
3. **Verify Performance**: Move hands, trigger actions (point, pinch, fist), and verify that frame rates stay at a stable **60 FPS** with no lag.
4. **Verify File Output**: Open `debug.log` in the project directory and verify that logs are appended with the correct timestamp and formatting.
5. **Verify Rate-Limiting**: Intentionally trigger a fast repeating error (e.g., throwing a dummy error in the animation loop) and verify that the console/log file only receives exactly 2 logs per second and displays the suppression summary.
