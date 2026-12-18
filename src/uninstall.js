'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const patcher = require('./patcher');
const { stopSpotify } = require('./update');
const { dataHome } = require('./spotify');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(dataHome(), '.spicekit');

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test(answer.trim()));
    });
  });
}

function removeFromUserPath(dir) {
  if (process.platform !== 'win32') return false;
  const literal = dir.replace(/'/g, "''");
  const script = [
    "$p = [Environment]::GetEnvironmentVariable('Path','User')",
    'if ($p) {',
    "  $parts = @($p -split ';' | Where-Object { $_ -and ($_.TrimEnd('\\') -ne " + "'" + literal + "'" + ') })',
    "  [Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'User')",
    '}',
  ].join('; ');
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { stdio: 'ignore', windowsHide: true }
  );
  return result.status === 0;
}

/** Delete the install folder after this process exits (Windows locks files in use). */
function scheduleRemoval(dir) {
  if (process.platform === 'win32') {
    const literal = dir.replace(/'/g, "''");
    const script = `Start-Sleep -Seconds 2; Remove-Item -LiteralPath '${literal}' -Recurse -Force -ErrorAction SilentlyContinue`;
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    return true;
  }
  spawn('sh', ['-c', 'sleep 1; rm -rf "$1"', 'spicekit-uninstall', dir], {
    detached: true,
    stdio: 'ignore',
  }).unref();
  return true;
}

async function run(opts = {}) {
  const managed = fs.existsSync(path.join(ROOT, 'install.json'));

  console.log('  uninstall will:');
  console.log('    - restore the original Spotify bundle (Spotify is closed first)');
  console.log('    - remove spicekit settings' + (opts.keepBackup ? ' (keeping the backup)' : ' and the pristine backup'));
  if (managed) {
    console.log('    - remove the install folder from your user PATH');
    console.log('    - delete ' + ROOT);
  } else {
    console.log('    - leave this folder alone (it looks like a manual checkout)');
  }

  if (!opts.yes) {
    if (!process.stdin.isTTY) {
      throw new Error('confirmation required; run "spicekit uninstall --yes"');
    }
    const ok = await ask('  continue? [y/N] ');
    if (!ok) return { cancelled: true };
  }

  const status = patcher.status();
  let restored = false;
  if (status.installed && (status.patched || status.injected)) {
    console.log('  stopping Spotify');
    stopSpotify();
    console.log('  restoring the pristine bundle');
    patcher.restore();
    const after = patcher.status();
    if (after.patched || after.injected) {
      throw new Error(
        'Spotify still looks patched after restore; nothing was deleted. ' +
          'Run `spicekit uninstall --yes` again or reinstall Spotify.'
      );
    }
    restored = true;
  } else {
    console.log('  Spotify is not patched, nothing to restore');
  }

  if (managed) {
    const removedPath = removeFromUserPath(ROOT);
    console.log(
      removedPath
        ? '  removed the install folder from PATH'
        : '  PATH was not changed (nothing to remove)'
    );
  }

  if (!opts.keepBackup) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log('  removed ' + DATA_DIR);
  }

  let scheduled = false;
  let removedNow = false;
  if (managed) {
    try {
      fs.rmSync(ROOT, { recursive: true, force: true });
      removedNow = !fs.existsSync(ROOT);
    } catch {
      removedNow = false;
    }
    if (removedNow) {
      console.log('  removed ' + ROOT);
    } else {
      scheduled = scheduleRemoval(ROOT);
      console.log('  this folder will disappear in a couple of seconds');
    }
  }

  return {
    restored,
    managed,
    scheduled,
    removedNow,
    root: ROOT,
    keptBackup: Boolean(opts.keepBackup),
  };
}

module.exports = { run };
