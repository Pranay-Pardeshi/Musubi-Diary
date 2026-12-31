// Musubi Diary - Real-Time Live Development Server
// Zero external dependencies (uses native Node.js http, fs, path, os)

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT_START = 3000;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
};

// Connected live-reload clients (Server-Sent Events)
const sseClients = new Set();

const LIVE_RELOAD_SCRIPT = `
<!-- Musubi Live Reload -->
<script>
(function() {
    if (window._liveReloadConnected) return;
    window._liveReloadConnected = true;
    let es;
    function connect() {
        es = new EventSource('/__livereload');
        es.onopen = function() {
            console.log('%c[Musubi Live]%c Connected to live reload stream ☄️', 'background:#4A90D9;color:#fff;padding:2px 6px;border-radius:4px;font-weight:bold;', '');
        };
        es.onmessage = function(e) {
            if (e.data === 'reload') {
                console.log('%c[Musubi Live]%c File change detected! Reloading page...', 'background:#FF6B81;color:#fff;padding:2px 6px;border-radius:4px;font-weight:bold;', '');
                location.reload();
            }
        };
        es.onerror = function() {
            es.close();
            setTimeout(connect, 1500);
        };
    }
    connect();
})();
</script>
`;

// Helper: Broadcast reload to all browsers
let debounceTimer = null;
function notifyClients() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
        console.log(`[${new Date().toLocaleTimeString()}] 🔄 Change detected! Broadcasting reload to ${sseClients.size} client(s)...`);
        for (const client of sseClients) {
            try {
                client.write(`data: reload\n\n`);
            } catch (err) {
                sseClients.delete(client);
            }
        }
    }, 120);
}

// Watch directory recursively for real file edits (verified by mtimeMs + size)
const WATCHED_EXTS = new Set(['.html', '.css', '.js', '.json', '.png', '.jpg', '.jpeg', '.svg']);
const fileFingerprints = new Map();

try {
    fs.watch(ROOT_DIR, { recursive: true }, (eventType, filename) => {
        if (!filename) return;
        const norm = filename.replace(/\\/g, '/');
        if (norm.startsWith('.git') || norm.includes('/.git') || norm === 'dev-server.js' || norm.endsWith('.tmp')) return;
        const ext = path.extname(norm).toLowerCase();
        if (!WATCHED_EXTS.has(ext)) return;

        const fullPath = path.join(ROOT_DIR, filename);
        fs.stat(fullPath, (err, stats) => {
            if (err || !stats.isFile()) return;
            const fp = `${stats.mtimeMs}:${stats.size}`;
            if (fileFingerprints.get(fullPath) === fp) return;
            fileFingerprints.set(fullPath, fp);
            notifyClients();
        });
    });
    console.log(`[Musubi Live] 👁️ Watching ${ROOT_DIR} for real-time changes...`);
} catch (err) {
    console.warn('[Musubi Live] Recursive watch warning (falling back):', err.message);
}

// Helper: Read local .env / .env.local for local /api/firebase-config emulation
function loadLocalEnv() {
    const env = { ...process.env };
    for (const file of ['.env', '.env.local']) {
        const full = path.join(ROOT_DIR, file);
        if (!fs.existsSync(full)) continue;
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line || line.startsWith('#')) continue;
            const eq = line.indexOf('=');
            if (eq === -1) continue;
            const key = line.slice(0, eq).trim();
            let val = line.slice(eq + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
            }
            env[key] = val;
        }
    }
    return env;
}

// Create HTTP Server
const server = http.createServer((req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    let pathname = decodeURIComponent(parsedUrl.pathname);

    // Local emulation of Vercel /api/firebase-config endpoint
    if (pathname === '/api/firebase-config') {
        const env = loadLocalEnv();
        const cfg = {
            apiKey: env.FIREBASE_API_KEY || '',
            authDomain: env.FIREBASE_AUTH_DOMAIN || '',
            projectId: env.FIREBASE_PROJECT_ID || '',
            storageBucket: env.FIREBASE_STORAGE_BUCKET || '',
            messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID || '',
            appId: env.FIREBASE_APP_ID || '',
            measurementId: env.FIREBASE_MEASUREMENT_ID || ''
        };
        const payload = `window.__MUSUBI_FIREBASE_CONFIG__ = ${JSON.stringify(cfg)};`;
        res.writeHead(200, {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store, max-age=0',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(payload);
        return;
    }

    // Endpoint: Server-Sent Events stream
    if (pathname === '/__livereload') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
        });
        res.write(': ping\n\n');
        sseClients.add(res);

        req.on('close', () => {
            sseClients.delete(res);
        });
        return;
    }

    if (pathname === '/' || pathname === '') {
        pathname = '/index.html';
    }

    const safePath = path.normalize(path.join(ROOT_DIR, pathname));
    if (!safePath.startsWith(ROOT_DIR)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('403 Forbidden');
        return;
    }

    fs.stat(safePath, (err, stats) => {
        if (err || !stats.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<h3>404 Not Found</h3><p>File <code>${escape(pathname)}</code> not found in Musubi Diary folder.</p>`);
            return;
        }

        const ext = path.extname(safePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        // Support HTTP Range requests (needed for audio seeking & background music)
        const range = req.headers.range;
        if (range && (ext === '.mp3' || ext === '.wav' || ext === '.mp4')) {
            const parts = range.replace(/bytes=/, "").split("-");
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;
            const chunksize = (end - start) + 1;
            const fileStream = fs.createReadStream(safePath, { start, end });

            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${stats.size}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': contentType,
                'Access-Control-Allow-Origin': '*'
            });
            fileStream.pipe(res);
            return;
        }

        // HTML injection: auto-inject live reload snippet
        if (ext === '.html') {
            fs.readFile(safePath, 'utf8', (readErr, content) => {
                if (readErr) {
                    res.writeHead(500, { 'Content-Type': 'text/plain' });
                    res.end('500 Internal Server Error');
                    return;
                }
                let modified = content;
                if (modified.includes('</body>')) {
                    modified = modified.replace('</body>', `${LIVE_RELOAD_SCRIPT}\n</body>`);
                } else {
                    modified += LIVE_RELOAD_SCRIPT;
                }
                res.writeHead(200, {
                    'Content-Type': contentType,
                    'Content-Length': Buffer.byteLength(modified),
                    'Cache-Control': 'no-store',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(modified);
            });
            return;
        }

        // Standard static assets (CSS, JS, Images, Fonts)
        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stats.size,
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*'
        });
        fs.createReadStream(safePath).pipe(res);
    });
});

// Helper: Get local network IP addresses
function getLocalIPs() {
    const interfaces = os.networkInterfaces();
    const ips = [];
    for (const name of Object.keys(interfaces)) {
        for (const net of interfaces[name]) {
            if (net.family === 'IPv4' && !net.internal) {
                ips.push(net.address);
            }
        }
    }
    return ips;
}

// Start listening with port fallback
function startServer(port) {
    server.listen(port, '0.0.0.0', () => {
        const ips = getLocalIPs();
        console.log('\n======================================================');
        console.log('☄️  MUSUBI DIARY — REAL-TIME LIVE HOSTING ACTIVE  ☄️');
        console.log('======================================================');
        console.log(`\n  👉 Local PC:        http://localhost:${port}`);
        ips.forEach(ip => {
            console.log(`  📱 Mobile / Wi-Fi:  http://${ip}:${port}`);
        });
        console.log('\n  ⚡ Real-time updates: ANY file save will auto-refresh all connected devices!');
        console.log('======================================================\n');
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.log(`Port ${port} in use, trying ${port + 1}...`);
            startServer(port + 1);
        } else {
            console.error('Server error:', err);
        }
    });
}

startServer(PORT_START);
