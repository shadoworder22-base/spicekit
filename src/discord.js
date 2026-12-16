'use strict';

/**
 * Discord membership check.
 *
 * Plugins are meant to be a perk for members of the spicekit Discord
 * (https://discord.gg/u6jFsJWPB8). Discord never tells a local app "is this
 * person in this server" without permission, so `spicekit login` runs a small
 * OAuth2 flow with PKCE:
 *
 *   1. opens Discord's authorize page in the browser,
 *   2. catches the redirect on http://localhost:8788/discord,
 *   3. reads the member's guild list with the `guilds` scope,
 *   4. saves the result to ~/.spicekit/discord.json.
 *
 * The result is what the runtime reads (via a tiny membership.js file), and it
 * is re-checked whenever the user runs `spicekit login` again. This is a soft
 * gate - anyone with control of their own machine can edit local files - but it
 * keeps the honest path simple and does not put any secret in the app.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { dataHome } = require('./spotify');

const DATA_DIR = path.join(dataHome(), '.spicekit');
const AUTH_FILE = path.join(DATA_DIR, 'discord.json');

const GUILD_ID = '1560691424817586247';
const INVITE = 'https://discord.gg/u6jFsJWPB8';
const PORT = 8788;
const CALLBACK_PATH = '/discord';
const REDIRECT_URI = `http://localhost:${PORT}${CALLBACK_PATH}`;
const SCOPES = 'identify guilds';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const TOKEN_URL = 'https://discord.com/api/oauth2/token';
const API = 'https://discord.com/api/v10';

// Baked in once the owner creates the Discord application, so recipients only
// ever run `spicekit login`. Left empty until then.
const DEFAULT_CLIENT_ID = '';

// How long a successful check stays valid before plugins lock again.
const VALID_DAYS = 30;

/* ------------------------------------------------------------------ */
/* storage                                                           */
/* ------------------------------------------------------------------ */

function readAuth() {
  try {
    const text = fs.readFileSync(AUTH_FILE, 'utf8').replace(/^\uFEFF/, '');
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object') return null;
    return raw;
  } catch {
    return null;
  }
}

function writeAuth(record) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2));
}

function clearAuth() {
  try {
    fs.rmSync(AUTH_FILE, { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * The saved record, reduced to what the UI needs. `member` is false when the
 * record is missing, was a failed check, targets another guild, or is past its
 * validity window.
 */
function status() {
  const rec = readAuth();
  if (!rec || !rec.checkedAt) {
    return { linked: false, member: false, invite: INVITE, guild: GUILD_ID };
  }
  const expiry = rec.validUntil ? Date.parse(rec.validUntil) : 0;
  const valid = rec.ok === true && rec.guild === GUILD_ID && expiry > Date.now();
  return {
    linked: true,
    member: valid,
    ok: rec.ok === true,
    guild: GUILD_ID,
    guildName: rec.guildName || null,
    username: rec.username || null,
    userId: rec.userId || null,
    checkedAt: rec.checkedAt || null,
    validUntil: rec.validUntil || null,
    clientId: rec.clientId || null,
    invite: INVITE,
  };
}

/* ------------------------------------------------------------------ */
/* oauth                                                             */
/* ------------------------------------------------------------------ */

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makePkce() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function authorizeUrl(clientId, challenge, state) {
  const q = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'consent',
  });
  return `${AUTHORIZE_URL}?${q.toString().replace(/\+/g, '%20')}`;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

async function exchangeCode(clientId, code, verifier) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(
      'Discord rejected the login: ' + (data.error_description || data.error || `HTTP ${res.status}`)
    );
  }
  return data;
}

async function apiGet(pathname, token) {
  const res = await fetch(API + pathname, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    throw new Error(`Discord API ${pathname} failed (HTTP ${res.status})`);
  }
  return data;
}

function escHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function replyPage(res, statusCode, title, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(
    '<!doctype html><html><head><meta charset="utf-8"><title>' +
      escHtml(title) +
      '</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;' +
      'background:#0f0f16;color:#ececf5;font:16px/1.5 system-ui,"Segoe UI",sans-serif}' +
      '.card{max-width:460px;padding:34px 38px;border-radius:16px;background:#1b1b26;' +
      'border:1px solid rgba(255,255,255,.08);text-align:center}' +
      'h1{margin:0 0 10px;font-size:22px}p{margin:0;color:#a9a9bd}' +
      'a{color:#a78bfa}</style></head><body><div class="card"><h1>' +
      escHtml(title) +
      '</h1><p>' +
      body +
      '</p></div></body></html>'
  );
}

/**
 * Run the whole login flow. Resolves with the saved record (ok true or false).
 * Rejects on setup problems (no client ID, port busy, auth denied...).
 */
function login(options = {}) {
  const saved = readAuth();
  const clientId = String(
    options.clientId ||
      (saved && saved.clientId) ||
      process.env.SPICEKIT_DISCORD_CLIENT_ID ||
      DEFAULT_CLIENT_ID ||
      ''
  ).trim();

  if (!/^\d{15,22}$/.test(clientId)) {
    const err = new Error(
      'No Discord application ID yet.\n\n' +
        'One-time setup (about 2 minutes):\n' +
        '  1. open https://discord.com/developers/applications\n' +
        '  2. New Application -> name it "spicekit" -> Create\n' +
        '  3. OAuth2 -> Redirects -> Add Redirect -> ' +
        REDIRECT_URI +
        '\n' +
        '  4. General Information -> copy Application ID\n' +
        '  5. run: spicekit login --client-id <that id>'
    );
    err.code = 'NO_CLIENT_ID';
    return Promise.reject(err);
  }

  const { verifier, challenge } = makePkce();
  const state = crypto.randomBytes(16).toString('hex');
  const url = authorizeUrl(clientId, challenge, state);
  const timeoutMs = options.timeoutMs || 5 * 60 * 1000;

  return new Promise((resolve, reject) => {
    let done = false;
    let server;

    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        server.close();
      } catch {
        /* ignore */
      }
      if (err) reject(err);
      else resolve(value);
    };

    const timer = setTimeout(() => {
      finish(new Error('Discord login timed out. Run `spicekit login` again.'));
    }, timeoutMs);

    server = http.createServer(async (req, res) => {
      let parsed;
      try {
        parsed = new URL(req.url, REDIRECT_URI);
      } catch {
        res.writeHead(400).end('bad request');
        return;
      }
      if (parsed.pathname !== CALLBACK_PATH) {
        res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
        return;
      }

      const error = parsed.searchParams.get('error');
      if (error) {
        replyPage(res, 400, 'Login cancelled', 'You can close this tab and try again.');
        finish(new Error('Discord login cancelled.'));
        return;
      }

      if (parsed.searchParams.get('state') !== state) {
        replyPage(res, 400, 'Login failed', 'The security check did not match. Run the command again.');
        finish(new Error('Discord login failed: state mismatch.'));
        return;
      }

      const code = parsed.searchParams.get('code');
      if (!code) {
        replyPage(res, 400, 'Login failed', 'Discord did not send a code. Run the command again.');
        finish(new Error('Discord login failed: no code.'));
        return;
      }

      try {
        const token = await exchangeCode(clientId, code, verifier);
        const [user, guilds] = await Promise.all([
          apiGet('/users/@me', token.access_token),
          apiGet('/users/@me/guilds', token.access_token),
        ]);
        const guild = Array.isArray(guilds) ? guilds.find((g) => g.id === GUILD_ID) : null;
        const now = Date.now();
        const record = {
          clientId,
          ok: Boolean(guild),
          guild: GUILD_ID,
          guildName: guild ? guild.name : null,
          userId: user.id || null,
          username: user.global_name || user.username || null,
          checkedAt: new Date(now).toISOString(),
          validUntil: new Date(now + VALID_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        };
        writeAuth(record);
        if (record.ok) {
          replyPage(
            res,
            200,
            'Verified - you are in',
            'Plugins are unlocked. Close this tab and go back to Spotify.'
          );
        } else {
          replyPage(
            res,
            200,
            'Not in the server yet',
            'Join <a href="' + INVITE + '">the spicekit Discord</a>, then run <code>spicekit login</code> again.'
          );
        }
        finish(null, record);
      } catch (err) {
        replyPage(res, 500, 'Login failed', escHtml(err.message));
        finish(err);
      }
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        finish(
          new Error(
            `Port ${PORT} is already in use. Close whatever is using it (often another login window), then run \`spicekit login\` again.`
          )
        );
        return;
      }
      finish(err);
    });

    server.listen(PORT, () => {
      console.log('  opening Discord in your browser...');
      console.log('  if it did not open, paste this into your browser:\n\n' + url + '\n');
      if (!options.noBrowser) openBrowser(url);
    });
  });
}

module.exports = {
  GUILD_ID,
  INVITE,
  PORT,
  REDIRECT_URI,
  AUTH_FILE,
  login,
  status,
  readAuth,
  clearAuth,
};
