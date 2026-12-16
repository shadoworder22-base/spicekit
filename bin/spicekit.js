#!/usr/bin/env node
'use strict';

const patcher = require('../src/patcher');
const updater = require('../src/update');
const uninstaller = require('../src/uninstall');
const reinstaller = require('../src/reinstall');

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';

function has(flag) {
  return argv.includes(flag);
}
function opt(flag, fallback) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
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

usage:
  spicekit status                 show install path, patch state, backup
  spicekit apply [options]        inject theme + extensions into Spotify
  spicekit update [options]       fetch the latest release, re-apply it, restart Spotify
  spicekit reinstall              restore the original bundle and apply again
  spicekit uninstall [options]    restore Spotify and remove spicekit completely
  spicekit restore                restore the pristine client
  spicekit themes                 list available themes
  spicekit extensions             list available extensions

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
      windowsUser: s.redirected ? `${s.windowsUser} (different Windows user)` : s.windowsUser,
    });
    break;
  }

  case 'apply': {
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
    try {
      const r = reinstaller.run({ noRestart: has('--no-restart') });
      console.log('reinstalled.');
      print({ theme: r.theme, extensions: r.extensions });
      console.log(
        r.restarted
          ? 'Spotify restarted with the fresh patch.'
          : 'restart Spotify to load the fresh patch.'
      );
    } catch (err) {
      console.error('reinstall failed:', err.message);
      process.exitCode = 1;
    }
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
