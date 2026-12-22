#!/usr/bin/env node
'use strict';

const patcher = require('../src/patcher');
const updater = require('../src/update');
const uninstaller = require('../src/uninstall');
const reinstaller = require('../src/reinstall');
const discord = require('../src/discord');
const handoff = require('../src/handoff');

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';

function has(flag) {
  return argv.includes(flag);
}
function opt(flag, fallback) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
}

function memberSummary(m) {
  if (!m || !m.linked) return 'not logged in - run "spicekit login"';
  if (m.member) {
    return 'verified' + (m.username ? ` (${m.username})` : '') + (m.checkedAt ? ` at ${m.checkedAt}` : '');
  }
  const why = m.reason || 'not_in_server';
  if (why === 'not_in_server') return 'locked - Discord account is not in the server';
  if (why === 'offline') return 'locked - could not reach Discord';
  if (why === 'login_expired') return 'locked - Discord login expired, run "spicekit login"';
  return `locked - ${why}`;
}

function print(obj) {
  for (const [k, v] of Object.entries(obj)) {
    const val = Array.isArray(v) ? v.join(', ') : String(v);
    console.log(`  ${k}: ${val}`);
  }
}

function help() {
  console.log(`
spicekit - theming + extension injector for Spotify desktop

spicekit is only available to members of the spicekit Discord server.

usage:
  spicekit status                 show install path, patch state, backup, membership
  spicekit login                  sign in with Discord and verify server membership
  spicekit logout                 forget the saved Discord login
  spicekit apply [options]        inject theme + extensions into Spotify
  spicekit update [options]       fetch the latest release, re-apply it, restart Spotify
  spicekit reinstall              restore the original bundle and apply again
  spicekit uninstall [options]    restore Spotify and remove spicekit completely
  spicekit restore                restore the pristine client
  spicekit themes                 list available themes
  spicekit extensions             list available extensions

login options:
  --client-id <id>                Discord application ID (saved after first use)
  --no-browser                    print the authorization URL instead of opening it

apply options:
  --theme <name>                  theme from assets/themes (default: default)
  --readonly                      mark xpui.spa read-only so updates don't clobber it
  --force                         apply even if Spotify is still running

update options:
  --check                         only report whether a newer version exists
  --repo <user/repo>              GitHub repo to update from (default: install.json)
  --branch <name>                 branch to update from (default: main)
  --zip <url>                     download a specific zip instead (mirrors/testing)
  --force                         reinstall even when the version is unchanged
  --no-restart                    do not relaunch Spotify afterwards

reinstall options:
  --no-restart                    do not relaunch Spotify afterwards

uninstall options:
  --yes                           do not ask for confirmation
  --keep-backup                   keep ~/.spicekit (state + pristine backup)

after applying, fully quit and relaunch Spotify.
`);
}

switch (cmd) {
  case 'status': {
    const s = patcher.status();
    if (!s.installed) {
      console.log('Spotify not found. Nothing to do.');
      process.exitCode = 1;
      break;
    }
    print({
      installed: s.installed,
      patched: s.patched,
      mode: s.mode,
      appsDir: s.appsDir,
      bundle: s.spaPath || s.xpuiDir,
      hash: s.currentHash.slice(0, 12) + '...',
      backup: s.backupExists,
      theme: s.state.theme || '(none)',
      extensions: s.state.extensions || [],
      discord: memberSummary(s.member),
      windowsUser: s.redirected ? `${s.windowsUser} (different Windows user)` : s.windowsUser,
    });
    break;
  }

  case 'login': {
    (async () => {
      const loginOptions = {
        clientId: opt('--client-id', ''),
        noBrowser: has('--no-browser'),
      };
      const saved = discord.readAuth();
      const hasSavedLogin = Boolean(saved && (saved.accessToken || saved.refreshToken));
      let rec = null;

      // Check an existing authorization against the Discord server first.
      // Only open Discord's authorization page when there is no saved login
      // (or the saved login has expired).
      if (hasSavedLogin) {
        console.log('Checking your saved Discord authorization against the server first...');
        rec = await discord.verify({ clientId: loginOptions.clientId });
        if (rec.reason === 'offline' && !rec.ok) {
          console.error(
            'Could not reach Discord to check your saved login. Check your connection and run "spicekit login" again.'
          );
          process.exitCode = 1;
          return;
        }
        if (rec.reason === 'not_logged_in' || rec.reason === 'login_expired') {
          rec = await discord.login(loginOptions);
        }
      } else {
        rec = await discord.login(loginOptions);
      }

      if (rec.ok) {
        console.log(
          `Discord verified: ${rec.username || rec.userId || 'account'}` +
            (rec.guildName ? ` is in ${rec.guildName}.` : ' is in the spicekit server.')
        );
      } else if (rec.reason === 'not_in_server') {
        const savedAfter = discord.readAuth();
        const authKept = Boolean(savedAfter && (savedAfter.accessToken || savedAfter.refreshToken));
        console.log(
          `Discord account ${rec.username || rec.userId || 'this account'} is NOT in the spicekit server yet.`
        );
        if (authKept) {
          console.log(
            `Join ${discord.INVITE}, then click "I joined - check again" in Spotify.`
          );
          console.log(
            'You can also run "spicekit login" again: it checks the server first without asking you to authorize again.'
          );
        } else {
          console.log(
            `Authorization was not saved. Join ${discord.INVITE} first, then run "spicekit login" again to authorize.`
          );
        }
        process.exitCode = 1;
      } else {
        console.log(
          `Discord login saved for ${rec.username || rec.userId || 'this account'}, but it could not be verified (${rec.reason || 'unknown'}).`
        );
        process.exitCode = 1;
      }

      let sync = null;
      try {
        sync = patcher.syncMembership();
        if (sync.updated) {
          console.log('Updated the Spotify bundle.');
        } else if (sync.reason && !/not applied yet/i.test(sync.reason)) {
          console.log(`Note: ${sync.reason}`);
        }
      } catch (err) {
        console.log(`Could not update the patched Spotify bundle: ${err.message}`);
        console.log('Close Spotify and run "spicekit apply" again.');
      }

      // Hand the fresh result (verified login or "not in server" state) to an
      // already-running Spotify over a short-lived localhost helper. Never
      // close or restart Spotify: the lock screen can apply the pending state
      // immediately with "Check authorization" / "I joined - check again".
      const handoffable = Boolean(
        rec && (rec.ok === true || rec.reason === 'not_in_server')
      );
      if (!handoffable) {
        handoff.clearHandoff();
        return;
      }
      let st = null;
      try {
        st = patcher.status();
      } catch {
        st = null;
      }
      if (!st || !st.patched) {
        handoff.clearHandoff();
        return;
      }
      const payload = discord.membershipPayload(discord.readAuth());
      if (!payload || !(payload.ok === true || payload.reason === 'not_in_server')) {
        handoff.clearHandoff();
        return;
      }
      try {
        const r = await handoff.notifyLogin(payload, { timeoutMs: 3500 });
        if (r.delivered) {
          console.log(
            rec.ok
              ? 'Spotify unlocked automatically - no restart needed.'
              : 'Spotify updated to the join screen automatically - no restart needed.'
          );
        } else if (r.running) {
          console.log(
            rec.ok
              ? 'Spotify is still open. If it is locked, click "Check authorization" in Spotify - no restart needed.'
              : 'Spotify is still open. Join the server, then click "I joined - check again" in Spotify - no restart needed.'
          );
        } else {
          console.log(
            rec.ok
              ? 'Open Spotify to use the new login.'
              : 'Open Spotify, join the Discord server, and click "I joined - check again".'
          );
        }
      } catch (err) {
        console.log(`Note: could not hand the membership update to Spotify: ${err.message}`);
      }
    })().catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
    break;
  }

  case 'logout': {
    (async () => {
      const prev = discord.readAuth();
      handoff.clearHandoff();
      discord.logout();
      try {
        const sync = patcher.syncMembership();
        if (sync.updated) console.log('Spotify bundle updated for the signed-out state.');
      } catch (err) {
        console.log(`Note: could not update the patched Spotify bundle: ${err.message}`);
      }
      console.log('Logged out of Discord. Run "spicekit login" to unlock spicekit again.');
      // Lock an already-running Spotify immediately without a restart by handing
      // it the signed-out state. If Spotify is not running, the synced bundle
      // already contains the lock for next launch.
      const now = new Date().toISOString();
      const payload = {
        ok: false,
        loginId: (prev && (prev.loginId || prev.userId || prev.checkedAt)) || 'logout-' + Date.now(),
        guild: discord.GUILD_ID,
        guildName: (prev && prev.guildName) || null,
        userId: (prev && prev.userId) || null,
        username: (prev && prev.username) || null,
        checkedAt: now,
        validUntil: now,
        updatedAt: now,
        clientId: (prev && prev.clientId) || null,
        accessToken: null,
        refreshToken: null,
        tokenExpiresAt: null,
        reason: 'not_logged_in',
      };
      try {
        const r = await handoff.notifyLogin(payload, { timeoutMs: 7000 });
        if (r.delivered) {
          console.log('Spotify locked automatically - no restart needed.');
        } else if (r.running) {
          console.log('Spotify will lock automatically in a few seconds - no restart needed.');
        }
      } catch (err) {
        console.log(`Note: could not hand the signed-out state to Spotify: ${err.message}`);
      }
    })().catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
    break;
  }

  case 'apply': {
    discord
      .verify()
      .then((member) => {
        if (!member.ok) {
          console.error('apply failed: ' + memberSummary(member));
          if (member.reason === 'not_in_server' || !member.linked) {
            console.error(`Join ${discord.INVITE} and run "spicekit login" first.`);
          }
          process.exitCode = 1;
          return;
        }
        try {
          const r = patcher.apply({
            theme: opt('--theme', 'default'),
            readonly: has('--readonly'),
            force: has('--force'),
          });
          console.log('patched. restart Spotify to load spicekit.');
          print({
            mode: r.mode,
            appsDir: r.appsDir,
            bundle: r.spaPath || r.xpuiDir,
            theme: r.theme,
            extensions: r.extensions,
            entry: r.entry,
            readonly: r.readonly,
          });
        } catch (err) {
          console.error('apply failed:', err.message);
          process.exitCode = 1;
        }
      })
      .catch((err) => {
        console.error('apply failed:', err.message);
        process.exitCode = 1;
      });
    break;
  }

  case 'update': {
    updater
      .run({
        repo: opt('--repo', ''),
        branch: opt('--branch', ''),
        zip: opt('--zip', ''),
        check: has('--check'),
        force: has('--force'),
        noRestart: has('--no-restart'),
      })
      .then((r) => {
        if (r.check) {
          console.log(
            r.available
              ? `update available: ${r.current} -> ${r.latest}`
              : `up to date (${r.current})`
          );
          return;
        }
        if (!r.updated) {
          console.log(`already up to date (${r.version})`);
          return;
        }
        console.log(`updated ${r.from} -> ${r.version}`);
        print({ theme: r.theme, extensions: r.extensions });
        console.log(
          r.restarted
            ? 'Spotify restarted with the new build.'
            : 'restart Spotify to load the new build.'
        );
      })
      .catch((err) => {
        console.error('update failed:', err.message);
        process.exitCode = 1;
      });
    break;
  }

  case 'reinstall': {
    reinstaller
      .run({ noRestart: has('--no-restart') })
      .then((r) => {
        console.log('reinstalled.');
        print({ theme: r.theme, extensions: r.extensions });
        console.log(
          r.restarted
            ? 'Spotify restarted with the fresh patch.'
            : 'restart Spotify to load the fresh patch.'
        );
      })
      .catch((err) => {
        console.error('reinstall failed:', err.message);
        process.exitCode = 1;
      });
    break;
  }

  case 'uninstall': {
    uninstaller
      .run({ yes: has('--yes'), keepBackup: has('--keep-backup') })
      .then((r) => {
        if (r.cancelled) {
          console.log('cancelled.');
          return;
        }
        console.log(
          r.restored
            ? 'Spotify restored. Start it to see the original UI.'
            : 'Spotify was not patched.'
        );
        console.log(
          r.managed
            ? 'spicekit removed.'
            : 'spicekit is no longer applied. Delete this folder to finish.'
        );
      })
      .catch((err) => {
        console.error('uninstall failed:', err.message);
        process.exitCode = 1;
      });
    break;
  }

  case 'restore': {
    try {
      const r = patcher.restore();
      console.log('restored pristine client. restart Spotify.');
      print({ mode: r.mode, bundle: r.spaPath || r.xpuiDir });
    } catch (err) {
      console.error('restore failed:', err.message);
      process.exitCode = 1;
    }
    break;
  }

  case 'themes': {
    const themes = patcher.listThemes();
    if (!themes.length) console.log('no themes found in assets/themes');
    else themes.forEach((t) => console.log('  ' + t));
    break;
  }

  case 'extensions': {
    const exts = patcher.listExtensions();
    if (!exts.length) console.log('no extensions found in assets/extensions');
    else exts.forEach((e) => console.log('  ' + e));
    break;
  }

  case 'help':
  case '--help':
  case '-h':
  default:
    help();
    break;
}
