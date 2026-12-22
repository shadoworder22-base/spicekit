'use strict';

/**
 * Push a fresh Discord login into an already-running Spotify.
 *
 * The Spotify renderer polls http://127.0.0.1:8789/membership while it is
 * locked. `spicekit login` serves the new membership payload on that address
 * for a few seconds, so the open client can unlock without a manual restart.
 * If the client does not pick it up (for example an older runtime), we fall
 * back to restarting Spotify automatically.
 */

const http = require('http');
const { isSpotifyRunning } = require('./spotify');
const { stopSpotify, launchSpotify } = require('./update');

const HOST = '127.0.0.1';
const PORT = 8789;
const PATH = '/membership';
const PICKUP_TIMEOUT_MS = 4500;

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

function waitForPickup(payload, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const server = http.createServer((req, res) => {
      const origin = String(req.headers.origin || '');
      const pathname = String(req.url || '').split('?')[0];
      if (req.method !== 'GET' || pathname !== PATH) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('not found');
        return;
      }
      if (!allowedOrigin(origin)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('forbidden');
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
      res.end(JSON.stringify(payload), () => finish(true));
    });

    function finish(delivered) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        server.close();
      } catch {
        /* ignore */
      }
      resolve(delivered);
    }

    server.on('error', () => finish(false));
    server.listen(PORT, HOST, () => {
      timer = setTimeout(() => finish(false), timeoutMs || PICKUP_TIMEOUT_MS);
    });
  });
}

/**
 * Try to hand the login to the running client. Returns:
 *   { running, delivered, restarted }
 * `delivered` means Spotify fetched the new login and will unlock itself.
 * When it cannot, Spotify is restarted unless `noRestart` is set.
 */
async function unlockRunningSpotify(payload, options = {}) {
  if (!payload || payload.ok !== true) {
    return { running: isSpotifyRunning(), delivered: false, restarted: false };
  }
  if (!isSpotifyRunning()) {
    return { running: false, delivered: false, restarted: false };
  }

  const delivered = await waitForPickup(payload, options.timeoutMs || PICKUP_TIMEOUT_MS);
  if (delivered) return { running: true, delivered: true, restarted: false };
  if (options.noRestart) return { running: true, delivered: false, restarted: false };

  stopSpotify();
  launchSpotify();
  return { running: true, delivered: false, restarted: true };
}

module.exports = { unlockRunningSpotify, PORT, PATH };
