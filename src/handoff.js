'use strict';

/**
 * Hand a fresh Discord membership result (verified login or "not in server")
 * to an already-running Spotify.
 *
 * The Spotify renderer polls http://127.0.0.1:8789/membership while it is
 * locked and the lock screen's "Check authorization" button fetches the same
 * address. `spicekit login` writes the fresh payload to a short-lived handoff
 * file and starts a tiny detached localhost server that serves it. That way an
 * open, locked Spotify can react immediately (or when the user presses the
 * button) without ever closing or restarting the Spotify app.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { isSpotifyRunning } = require('./spotify');
const discord = require('./discord');

const HOST = '127.0.0.1';
const PORT = 8789;
const PATH = '/membership';
const HANDOFF_FILE = path.join(path.dirname(discord.AUTH_FILE), 'handoff.json');
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const PICKUP_TIMEOUT_MS = 3500;
const SERVER_SCRIPT = path.join(__dirname, 'handoff-server.js');

function acceptablePayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.guild !== discord.GUILD_ID || !payload.loginId) return false;
  return (
    payload.ok === true ||
    payload.reason === 'not_in_server' ||
    payload.reason === 'login_expired' ||
    payload.reason === 'not_logged_in'
  );
}

function allowedOrigin(origin) {
  if (!origin) return true; // local tools / non-browser clients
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
    const text = fs.readFileSync(HANDOFF_FILE, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || !acceptablePayload(data.payload)) return null;
    if (!(Date.parse(data.expiresAt || '') > Date.now())) return null;
    return data;
  } catch {
    return null;
  }
}

function writeHandoff(data) {
  fs.mkdirSync(path.dirname(HANDOFF_FILE), { recursive: true });
  const tmp = HANDOFF_FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, HANDOFF_FILE);
  } catch {
    try {
      fs.rmSync(HANDOFF_FILE, { force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(tmp, HANDOFF_FILE);
  }
}

function publishHandoff(payload, options = {}) {
  if (!acceptablePayload(payload)) return null;
  const now = Date.now();
  const ttl = Number(options.ttlMs) > 0 ? Number(options.ttlMs) : DEFAULT_TTL_MS;
  const data = {
    nonce: crypto.randomBytes(12).toString('hex'),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttl).toISOString(),
    payload,
  };
  writeHandoff(data);
  return data;
}

function clearHandoff() {
  try {
    fs.rmSync(HANDOFF_FILE, { force: true });
  } catch {
    /* ignore */
  }
}

function ensureHandoffServer() {
  try {
    const child = spawn(process.execPath, [SERVER_SCRIPT], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: Object.assign({}, process.env, { SPICEKIT_HANDOFF_FILE: HANDOFF_FILE }),
    });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function waitForDelivery(nonce, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const check = () => {
      const data = readHandoff();
      if (data && data.nonce === nonce && data.deliveredAt) return resolve(true);
      if (Date.now() >= deadline) return resolve(false);
      setTimeout(check, 150);
    };
    check();
  });
}

/**
 * Publish a fresh membership result for the running Spotify and give it a
 * moment to pick it up. Never closes or restarts Spotify. Returns:
 *   { running, delivered, pending }
 * `pending` means the localhost helper is still listening so the user can
 * press "Check authorization" / "I joined - check again" later.
 */
async function notifyLogin(payload, options = {}) {
  const running = isSpotifyRunning();
  if (!acceptablePayload(payload)) {
    return { running, delivered: false, pending: false };
  }
  if (!running) {
    clearHandoff();
    return { running: false, delivered: false, pending: false };
  }
  const data = publishHandoff(payload, { ttlMs: options.ttlMs });
  if (!data) return { running: true, delivered: false, pending: false };
  ensureHandoffServer();
  const delivered = await waitForDelivery(data.nonce, options.timeoutMs || PICKUP_TIMEOUT_MS);
  return { running: true, delivered, pending: !delivered && Boolean(readHandoff()) };
}

module.exports = {
  notifyLogin,
  publishHandoff,
  clearHandoff,
  readHandoff,
  ensureHandoffServer,
  waitForDelivery,
  allowedOrigin,
  acceptablePayload,
  HANDOFF_FILE,
  HOST,
  PORT,
  PATH,
};
