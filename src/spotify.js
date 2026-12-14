'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

/**
 * Spotify ships its UI inside an "Apps" directory as one of:
 *   - a zip bundle  : Apps/xpui.spa            (classic / most builds)
 *   - an extracted  : Apps/xpui/index.html     (some builds)
 *   - a nested zip  : Apps/xpui/xpui.spa       (some builds)
 *
 * This module finds whichever is present and reports which shape it found.
 */

function candidateAppsDirs() {
  const dirs = [];
  const home = os.homedir();

  if (process.platform === 'win32') {
    if (process.env.APPDATA) {
      dirs.push(path.join(process.env.APPDATA, 'Spotify', 'Apps'));
    }
    if (process.env.LOCALAPPDATA) {
      const pkgRoot = path.join(process.env.LOCALAPPDATA, 'Packages');
      let entries = [];
      try {
        entries = fs.existsSync(pkgRoot) ? fs.readdirSync(pkgRoot) : [];
      } catch {
        entries = [];
      }
      for (const name of entries) {
        if (!name.startsWith('SpotifyAB.SpotifyMusic_')) continue;
        const base = path.join(pkgRoot, name);
        dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps'));
        dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps', 'xpui'));
        dirs.push(path.join(base, 'LocalCache', 'Roaming', 'Spotify', 'Apps'));
      }
    }
  } else if (process.platform === 'darwin') {
    dirs.push(path.join(home, 'Library', 'Application Support', 'Spotify', 'Apps'));
  } else {
    // Linux: native, Snap and Flatpak layouts.
    dirs.push(path.join(home, '.config', 'spotify', 'Apps'));
    dirs.push(path.join(home, '.var', 'app', 'com.spotify.Client', 'config', 'spotify', 'Apps'));
    dirs.push(path.join(home, 'snap', 'spotify', 'current', '.config', 'spotify', 'Apps'));
  }

  return [...new Set(dirs)];
}

/**
 * Returns one of:
 *   { appsDir, mode: 'spa',    spaPath, xpuiDir }
 *   { appsDir, mode: 'folder', xpuiDir, indexHtml }
 * or null when no install is found.
 */
function locate() {
  for (const appsDir of candidateAppsDirs()) {
    // Classic: the bundle lives directly in Apps/.
    const spaPath = path.join(appsDir, 'xpui.spa');
    if (fs.existsSync(spaPath) && fs.statSync(spaPath).isFile()) {
      return { appsDir, mode: 'spa', spaPath, xpuiDir: path.join(appsDir, 'xpui') };
    }

    // Already-extracted UI folder.
    const xpuiDir = path.join(appsDir, 'xpui');
    const indexHtml = path.join(xpuiDir, 'index.html');
    if (fs.existsSync(indexHtml) && fs.statSync(indexHtml).isFile()) {
      return { appsDir, mode: 'folder', xpuiDir, indexHtml };
    }

    // Bundle nested one level down.
    const nestedSpa = path.join(xpuiDir, 'xpui.spa');
    if (fs.existsSync(nestedSpa) && fs.statSync(nestedSpa).isFile()) {
      return { appsDir, mode: 'spa', spaPath: nestedSpa, xpuiDir };
    }
  }
  return null;
}

/**
 * True if a Spotify client is currently running. Writing the bundle while it is
 * open will usually fail (or be ignored on next launch) on Windows, so callers
 * use this to bail early with a clear message.
 */
function isSpotifyRunning() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'tasklist',
        ['/FI', 'IMAGENAME eq Spotify.exe', '/NH'],
        { encoding: 'utf8', windowsHide: true }
      );
      return /spotify\.exe/i.test(out);
    }
    const out = execFileSync('pgrep', ['-x', 'spotify'], { encoding: 'utf8' });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

function isElevated() {
  if (process.platform !== 'win32') {
    return typeof process.getuid === 'function' && process.getuid() === 0;
  }
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

module.exports = { locate, candidateAppsDirs, isSpotifyRunning, isElevated };
