'use strict';

/**
 * Discord membership check.
 *
 * spicekit is only available to members of the spicekit Discord server
 * (https://discord.gg/u6jFsJWPB8, guild 1560691424817586247). No bot is
 * involved: the user signs in with their own Discord account through a normal
 * OAuth2 flow with PKCE, and the app asks Discord whether that account is in
 * the server.
 *
 *   1. `spicekit login` opens Discord's authorize page in the browser,
 *   2. catches the redirect on http://localhost:8788/discord,
 *   3. exchanges the code (PKCE, no client secret) for an access + refresh
 *      token,
 *   4. checks the member's guild list / guild member record and saves the
 *      result (and tokens) to ~/.spicekit/discord.json.
 *
 * The runtime reads the saved record through membership.js and re-checks the
 * membership live with Discord at launch, on focus and every few seconds, so
 * leaving the server or revoking authorization locks Spotify again without any
 * bot or server of our own. This is a
 * client-side gate: someone with full control of their own PC can still edit
 * local files, but the honest path stays simple and no secret ships in the app.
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
const SCOPES = 'identify guilds guilds.members.read';
const AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const TOKEN_URL = 'https://discord.com/api/oauth2/token';
const REVOKE_URL = 'https://discord.com/api/oauth2/token/revoke';
const API = 'https://discord.com/api/v10';

// Baked in once the owner creates the Discord application, so recipients only
// ever run `spicekit login`. Can also be supplied with --client-id or the
// SPICEKIT_DISCORD_CLIENT_ID environment variable while testing.
const DEFAULT_CLIENT_ID = '1584928591341166695';

// How long a successful check keeps working without reaching Discord. The
// The runtime checks live every few seconds, so this only covers short outages.
const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000;
const REFRESH_SKEW_MS = 5 * 60 * 1000;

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

// A stable id for one `spicekit login` session. The Spotify runtime carries it
// in every stored check so an old running instance (still locked from before
// the login) can never poison a fresh login with a newer failure timestamp.
function loginIdFor(rec) {
  if (!rec || typeof rec !== 'object') return null;
  if (rec.loginId) return rec.loginId;
  const stamp = rec.checkedAt || rec.userId || rec.tokenExpiresAt || 'unknown';
  return 'legacy-' + stamp;
}

function clearAuth() {
  try {
    fs.rmSync(AUTH_FILE, { force: true });
    fs.rmSync(path.join(DATA_DIR, 'handoff.json'), { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * The saved record, reduced to what the UI/CLI needs. `member` is false when
 * the record is missing, was a failed check, targets another guild, or is past
 * its grace window.
 */
function status() {
  const rec = readAuth();
  if (!rec) {
    return {
      linked: false,
      member: false,
      ok: false,
      invite: INVITE,
      guild: GUILD_ID,
      reason: 'not_logged_in',
    };
  }
  const expiry = rec.validUntil ? Date.parse(rec.validUntil) : 0;
  const hasToken = Boolean(rec.accessToken || rec.refreshToken);
  const valid = rec.ok === true && rec.guild === GUILD_ID && expiry > Date.now() && hasToken;
  return {
    linked: Boolean(rec.accessToken || rec.refreshToken || rec.userId),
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
    reason: rec.reason || (valid ? null : rec.ok === true ? 'offline' : null),
  };
}

/**
 * What membership.js embeds for the Spotify runtime. Tokens are included so
 * the runtime can verify membership live and refresh when the access token
 * expires.
 */
function membershipPayload(rec) {
  if (!rec) return null;
  return {
    ok: rec.ok === true,
    loginId: loginIdFor(rec),
    guild: rec.guild || null,
    guildName: rec.guildName || null,
    userId: rec.userId || null,
    username: rec.username || null,
    checkedAt: rec.checkedAt || null,
    validUntil: rec.validUntil || null,
    clientId: rec.clientId || null,
    accessToken: rec.accessToken || null,
    refreshToken: rec.refreshToken || null,
    tokenExpiresAt: rec.tokenExpiresAt || null,
    reason: rec.reason || null,
  };
}

function publicResult(rec, ok, reason) {
  const r = rec || {};
  return {
    linked: Boolean(r.accessToken || r.refreshToken || r.userId || r.clientId),
    ok: Boolean(ok),
    member: Boolean(ok),
    guild: r.guild || GUILD_ID,
    guildName: r.guildName || null,
    userId: r.userId || null,
    username: r.username || null,
    checkedAt: r.checkedAt || null,
    validUntil: r.validUntil || null,
    clientId: r.clientId || null,
    reason: reason || null,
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

async function requestJson(url, options) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    const e = new Error('Could not reach Discord: ' + (err && err.message ? err.message : 'network error'));
    e.network = true;
    throw e;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data };
}

function withToken(rec, data) {
  const now = Date.now();
  const expires = Number(data && data.expires_in) > 0 ? Number(data.expires_in) : 604800;
  return Object.assign({}, rec, {
    accessToken: (data && data.access_token) || rec.accessToken || null,
    refreshToken: (data && data.refresh_token) || rec.refreshToken || null,
    tokenExpiresAt: new Date(now + expires * 1000).toISOString(),
    scope: (data && data.scope) || rec.scope || null,
  });
}

async function exchangeCode(clientId, code, verifier) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
  const r = await requestJson(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (r.status !== 200 || !r.data || !r.data.access_token) {
    const detail = (r.data && (r.data.error_description || r.data.error)) || `HTTP ${r.status}`;
    throw new Error('Discord rejected the login: ' + detail);
  }
  return r.data;
}

async function refreshTokens(rec, clientId) {
  if (!rec.refreshToken || !clientId) {
    const e = new Error('Discord login expired. Run `spicekit login` again.');
    e.http = 401;
    throw e;
  }
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: rec.refreshToken,
  });
  const r = await requestJson(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (r.status !== 200 || !r.data || !r.data.access_token) {
    const e = new Error('Discord login expired. Run `spicekit login` again.');
    e.http = r.status || 400;
    e.detail = (r.data && (r.data.error_description || r.data.error)) || `HTTP ${r.status}`;
    throw e;
  }
  return withToken(rec, r.data);
}

// The guild list endpoint allows 1 request/second and always returns all
// guilds a normal user can join (200 max), so it is the primary membership
// check. The single-member endpoint is limited to 5 requests per 5 minutes,
// so it is only a fallback for tokens without the `guilds` scope.
async function fetchGuildListMembership(token) {
  const r = await requestJson(`${API}/users/@me/guilds`, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
  });
  if (r.status === 401) return { status: 401, member: false };
  if (r.status !== 200 || !Array.isArray(r.data)) {
    const err = Object.assign(
      new Error(`Discord API /users/@me/guilds failed (HTTP ${r.status})`),
      { temporary: true }
    );
    if (r.status === 403) err.http = 403;
    if (r.status === 429 && r.data && Number(r.data.retry_after) > 0) {
      err.retryAfterMs = Number(r.data.retry_after) * 1000;
    }
    throw err;
  }
  const guild = r.data.find((g) => g && g.id === GUILD_ID) || null;
  if (guild) return { status: 200, member: true, guildName: guild.name || null };
  return { status: 200, member: false, guildName: null };
}

async function fetchDirectMember(token) {
  const r = await requestJson(`${API}/users/@me/guilds/${GUILD_ID}/member`, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
  });
  if (r.status === 200) return { status: 200, member: true };
  if (r.status === 401) return { status: 401, member: false };
  if (r.status === 404) return { status: 200, member: false, guildName: null };
  const err = Object.assign(new Error(`Discord API answered HTTP ${r.status}`), {
    temporary: true,
  });
  if (r.status === 429 && r.data && Number(r.data.retry_after) > 0) {
    err.retryAfterMs = Number(r.data.retry_after) * 1000;
  }
  throw err;
}

// Errors from Discord (429/5xx/network) must never be mistaken for
// "not in the server". Retry transient failures a few times before giving up.
async function fetchMembershipWithRetry(token, attempts = 5) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const m = await fetchMembership(token);
      if (m.status === 401) return m;
      return m;
    } catch (err) {
      if (!(err && (err.temporary || err.network))) throw err;
      lastErr = err;
      if (i < attempts - 1) {
        const backoff = 700 * (i + 1);
        const rateWait = Math.min(5000, Math.max(0, err.retryAfterMs || 0));
        await new Promise((resolve) => setTimeout(resolve, Math.max(backoff, rateWait)));
      }
    }
  }
  throw lastErr;
}

/**
 * True when the token's account is in GUILD_ID. Checks the account's guild
 * list first and only falls back to the stricter single-member endpoint when
 * the token lacks the guilds scope. Only a confirmed absence is reported as
 * "not in the server"; temporary Discord failures throw instead so the caller
 * keeps the previous verified state.
 */
async function fetchMembership(token) {
  try {
    return await fetchGuildListMembership(token);
  } catch (err) {
    if (err && err.http === 403) return fetchDirectMember(token);
    throw err;
  }
}

function saveFailure(rec, reason, err) {
  const now = Date.now();
  const next = Object.assign({}, rec, {
    ok: false,
    reason,
    checkedAt: new Date(now).toISOString(),
    validUntil: new Date(now).toISOString(),
  });
  writeAuth(next);
  const out = publicResult(next, false, reason);
  if (err && err.detail) out.detail = err.detail;
  return out;
}

function offlineResult(rec, now, err) {
  const expiry = rec.validUntil ? Date.parse(rec.validUntil) : 0;
  const hasToken = Boolean(rec.accessToken || rec.refreshToken);
  const graceValid = rec.ok === true && rec.guild === GUILD_ID && expiry > now && hasToken;
  const out = publicResult(rec, graceValid, 'offline');
  out.offline = true;
  if (err && err.message) out.detail = err.message;
  // Do not overwrite the stored record on a network failure: when the
  // connection returns, the next check can confirm membership again.
  return out;
}

/**
 * Live membership check for CLI commands. Refreshes the access token when
 * needed, updates discord.json with the result, and returns a public record.
 * `ok` stays true during the offline grace window (24h) if Discord cannot be
 * reached; a 404 (left the server) fails immediately.
 */
async function verify(options = {}) {
  let rec = readAuth();
  if (!rec) return publicResult(null, false, 'not_logged_in');
  if (!rec.loginId) rec.loginId = loginIdFor(rec);

  const clientId = String(
    options.clientId ||
      rec.clientId ||
      process.env.SPICEKIT_DISCORD_CLIENT_ID ||
      DEFAULT_CLIENT_ID ||
      ''
  ).trim();
  const now = Date.now();
  const expiresAt = rec.tokenExpiresAt ? Date.parse(rec.tokenExpiresAt) : 0;

  try {
    if ((!rec.accessToken || (expiresAt && expiresAt - now < REFRESH_SKEW_MS)) && rec.refreshToken && clientId) {
      rec = await refreshTokens(rec, clientId);
      rec.clientId = clientId;
      writeAuth(rec);
    }
    if (!rec.accessToken) {
      return publicResult(rec, false, 'not_logged_in');
    }

    let m = await fetchMembershipWithRetry(rec.accessToken);
    if (m.status === 401) {
      if (rec.refreshToken && clientId) {
        rec = await refreshTokens(rec, clientId);
        rec.clientId = clientId;
        writeAuth(rec);
        m = await fetchMembershipWithRetry(rec.accessToken);
      }
      if (m.status === 401) return saveFailure(rec, 'login_expired');
    }
    if (m.member !== true) {
      // Double-check quickly before reporting "not in server": Discord cache
      // can lag right after joining.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      m = await fetchMembershipWithRetry(rec.accessToken);
      if (m.status === 401) return saveFailure(rec, 'login_expired');
    }

    const ok = m.member === true;
    const stamp = new Date(now).toISOString();
    const next = Object.assign({}, rec, {
      clientId,
      guild: GUILD_ID,
      guildName: m.guildName || rec.guildName || null,
      ok,
      reason: ok ? null : 'not_in_server',
      checkedAt: stamp,
      validUntil: new Date(now + (ok ? OFFLINE_GRACE_MS : 0)).toISOString(),
    });
    if (ok) delete next.reason;
    writeAuth(next);
    return publicResult(next, ok, ok ? null : 'not_in_server');
  } catch (err) {
    if (err && err.network) return offlineResult(rec, now, err);
    if (err && err.http && (err.http === 400 || err.http === 401)) {
      return saveFailure(rec, 'login_expired', err);
    }
    return offlineResult(rec, now, err);
  }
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
        '  4. OAuth2 -> turn on "Public Client"\n' +
        '  5. General Information -> copy Application ID\n' +
        '  6. run: spicekit login --client-id <that id>'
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

        let user = {};
        try {
          const ur = await requestJson(`${API}/users/@me`, {
            headers: { Authorization: 'Bearer ' + token.access_token },
            cache: 'no-store',
          });
          if (ur.status === 200 && ur.data) user = ur.data;
        } catch {
          /* non-fatal: membership still decides access */
        }

        let membership;
        try {
          membership = await fetchMembershipWithRetry(token.access_token);
        } catch (err) {
          // Could not ask Discord right now - never call this "not in server"
          // and never keep the unverified authorization. Leave any previously
          // saved login alone; it is not replaced by this failed attempt.
          replyPage(
            res,
            502,
            'Could not verify membership',
            'Discord did not answer the server check, so the new authorization was not saved. Wait a moment and run <code>spicekit login</code> again.'
          );
          finish(new Error('Could not verify Discord membership right now. Run "spicekit login" again.'));
          return;
        }
        if (membership.status === 401) {
          replyPage(
            res,
            502,
            'Could not verify membership',
            'Discord rejected the new login while checking the server, so it was not saved. Run <code>spicekit login</code> again.'
          );
          finish(new Error('Discord rejected the new login during the membership check. Run "spicekit login" again.'));
          return;
        }

        // A member endpoint 404 can lag behind the guild list (or the reverse).
        // Re-check a few times before telling someone they are not in the server.
        if (membership.member !== true) {
          for (let attempt = 0; attempt < 2; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
            let again;
            try {
              again = await fetchMembershipWithRetry(token.access_token);
            } catch {
              replyPage(
                res,
                502,
                'Could not verify membership',
                'Discord did not answer the server check, so the new authorization was not saved. Wait a moment and run <code>spicekit login</code> again.'
              );
              finish(new Error('Could not verify Discord membership right now. Run "spicekit login" again.'));
              return;
            }
            if (again.status === 401) {
              replyPage(
                res,
                502,
                'Could not verify membership',
                'Discord rejected the new login while checking the server, so it was not saved. Run <code>spicekit login</code> again.'
              );
              finish(new Error('Discord rejected the new login during the membership check. Run "spicekit login" again.'));
              return;
            }
            membership = again;
            if (membership.member === true) break;
          }
        }

        let guildName = membership.guildName || (saved && saved.guildName) || null;
        if (!guildName) {
          try {
            const gr = await requestJson(`${API}/users/@me/guilds`, {
              headers: { Authorization: 'Bearer ' + token.access_token },
              cache: 'no-store',
            });
            if (gr.status === 200 && Array.isArray(gr.data)) {
              const g = gr.data.find((x) => x && x.id === GUILD_ID);
              if (g && g.name) guildName = g.name;
            }
          } catch {
            /* non-fatal */
          }
        }

        const now = Date.now();
        const ok = membership.member === true;
        const record = Object.assign(withToken({}, token), {
          clientId,
          loginId: crypto.randomBytes(12).toString('hex'),
          guild: GUILD_ID,
          guildName,
          userId: user.id || null,
          username: user.global_name || user.username || null,
          ok,
          checkedAt: new Date(now).toISOString(),
          validUntil: new Date(now + (ok ? OFFLINE_GRACE_MS : 0)).toISOString(),
        });
        if (ok) {
          delete record.reason;
          writeAuth(record);
          replyPage(
            res,
            200,
            'Verified - you are in',
            'spicekit is unlocked. Close this tab and switch back to Spotify - click <em>Check authorization</em> if it is still locked. No restart needed.'
          );
          finish(null, record);
          return;
        }

        // Authorization is accepted only for members of the Discord server.
        // A non-member must join the server first and run `spicekit login`
        // again; do not keep or reuse their authorization.
        record.reason = 'not_in_server';
        clearAuth();
        try {
          const revokeToken = token.refresh_token || token.access_token;
          if (revokeToken) {
            const body = new URLSearchParams({
              token: revokeToken,
              token_type_hint: token.refresh_token ? 'refresh_token' : 'access_token',
              client_id: clientId,
            });
            fetch(REVOKE_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: body.toString(),
            }).catch(() => {
              /* best-effort revoke */
            });
          }
        } catch {
          /* best-effort revoke */
        }
        const account = user.global_name || user.username || null;
        replyPage(
          res,
          200,
          'Join the server first',
          (account
            ? 'The authorized Discord account <b>' + escHtml(account) + '</b> is not in '
            : 'Your Discord account is not in ') +
            '<a href="' +
            INVITE +
            '">the spicekit Discord</a> yet, so the authorization was not saved. If you are in the server on a different Discord account, run <code>spicekit login</code> again and choose that account. Otherwise join the server, then run <code>spicekit login</code> again to authorize.'
        );
        finish(null, publicResult(record, false, 'not_in_server'));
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

/** Forget the saved Discord login and stop the runtime from trusting it. */
function logout() {
  const rec = readAuth();
  clearAuth();
  if (rec && (rec.refreshToken || rec.accessToken)) {
    const token = rec.refreshToken || rec.accessToken;
    const clientId = String(
      rec.clientId || process.env.SPICEKIT_DISCORD_CLIENT_ID || DEFAULT_CLIENT_ID || ''
    ).trim();
    const body = new URLSearchParams({
      token,
      token_type_hint: rec.refreshToken ? 'refresh_token' : 'access_token',
    });
    if (clientId) body.set('client_id', clientId);
    fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    }).catch(() => {
      /* best-effort revoke */
    });
  }
  return true;
}

module.exports = {
  GUILD_ID,
  INVITE,
  PORT,
  REDIRECT_URI,
  SCOPES,
  AUTH_FILE,
  OFFLINE_GRACE_MS,
  login,
  logout,
  verify,
  status,
  readAuth,
  writeAuth,
  clearAuth,
  membershipPayload,
  fetchMembership,
};
