'use strict';

/**
 * Tiny detached localhost helper started by `spicekit login`.
 * Serves the pending login payload to a locked Spotify renderer (or its
 * "Check authorization" button) and exits once the handoff expires or is
 * cleared by logout. It never touches the Spotify processes.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const HOST = '127.0.0.1';
const PORT = 8789;
const PATHNAME = '/membership';
const GUILD_ID = '1560691424817586247';
const FILE =
  process.env.SPICEKIT_HANDOFF_FILE || path.join(os.homedir(), '.spicekit', 'handoff.json');

function acceptablePayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.guild !== GUILD_ID || !payload.loginId) return false;
  return (
    payload.ok === true ||
    payload.reason === 'not_in_server' ||
    payload.reason === 'login_expired' ||
    payload.reason === 'not_logged_in'
  );
}

function allowedOrigin(origin) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'spotify.com' || url.hostname.endsWith('.spotify.com'))
    );
  } catch {
    return false;
  }
}

function readHandoff() {
  try {
    const text = fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || !acceptablePayload(data.payload)) return null;
    if (!(Date.parse(data.expiresAt || '') > Date.now())) return null;
    return data;
  } catch {
    return null;
  }
}

function writeHandoff(data) {
  const tmp = FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, FILE);
  } catch {
    try {
      fs.rmSync(FILE, { force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(tmp, FILE);
  }
}

function markDelivered(nonce) {
  try {
    const data = readHandoff();
    if (!data || data.nonce !== nonce || data.deliveredAt) return;
    data.deliveredAt = new Date().toISOString();
    writeHandoff(data);
  } catch {
    /* ignore */
  }
}

const server = http.createServer((req, res) => {
  const origin = String(req.headers.origin || '');
  const pathname = String(req.url || '').split('?')[0];
  if (req.method !== 'GET' || pathname !== PATHNAME) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  if (!allowedOrigin(origin)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('forbidden');
    return;
  }
  const handoff = readHandoff();
  if (!handoff) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('no active handoff');
    return;
  }
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }
  res.writeHead(200, headers);
  res.end(JSON.stringify(handoff.payload), () => markDelivered(handoff.nonce));
});

server.on('error', () => process.exit(0));
server.listen(PORT, HOST);

const timer = setInterval(() => {
  if (!readHandoff()) {
    clearInterval(timer);
    try {
      server.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  }
}, 2000);
