const http = require('http');
const fs = require('fs');
const path = require('path');

const LOG_FILE = path.join(__dirname, 'debug.log');

// ── LOG ROTATION: Clear old log file on server start ──
// Each server session starts with a fresh log file.
// Previous logs are overwritten so the file doesn't grow unbounded.
try {
    const sessionHeader = `=== HAND-I-WORK Debug Session ===\n` +
                          `Started: ${new Date().toISOString()}\n` +
                          `${'='.repeat(34)}\n`;
    fs.writeFileSync(LOG_FILE, sessionHeader, 'utf8');
    console.log(`[HAND-I-WORK LOG SERVER] Cleared old log, starting fresh session`);
} catch (err) {
    console.error(`[HAND-I-WORK LOG SERVER] Could not reset log file:`, err);
}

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
    console.log(`[HAND-I-WORK LOG SERVER] Logging to: ${LOG_FILE}`);
});
