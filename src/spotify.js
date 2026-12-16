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
 *
 * Windows note: Spotify is installed per user, inside that user's
 * %APPDATA%\Spotify. A PowerShell window started with "Run as administrator"
 * can belong to a different account (or point at the Administrator profile),
 * so the profile is resolved first: normally the current user, but when this
 * process is elevated and the current profile has no usable Spotify bundle,
 * the other Windows profiles are scanned and the one whose Spotify was used
 * most recently wins. Everything else (data dir, install, launch) follows that
 * profile, so an elevated install patches the right Spotify.
 */

const SKIP_PROFILES = new Set(['public', 'default', 'default user', 'all users']);

function currentHome() {
  return os.homedir();
}

function windowsUsersRoot() {
  return path.join(process.env.SystemDrive || 'C:', 'Users');
}

function windowsUserHomes() {
  const found = new Set();
  const skipPath = (p) => {
    const leaf = path.basename(p).toLowerCase();
    if (SKIP_PROFILES.has(leaf)) return true;
    return /\\(system32|serviceprofiles)(\\|$)/i.test(p);
  };
  const add = (p) => {
    const full = p && p.trim();
    if (!full || skipPath(full)) return;
    try {
      if (fs.statSync(full).isDirectory()) found.add(full);
    } catch {
      /* profile folder gone */
    }
  };

  // Registry covers profiles on another drive; C:\Users is the fallback.
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProfileList', '/s', '/v', 'ProfileImagePath'],
      { encoding: 'utf8', windowsHide: true }
    );
    for (const m of out.matchAll(/ProfileImagePath\s+REG_[A-Z_]+\s+([^\r\n]+)/g)) add(m[1]);
  } catch {
    /* registry lookup unavailable */
  }

  try {
    for (const entry of fs.readdirSync(windowsUsersRoot(), { withFileTypes: true })) {
      if (entry.isDirectory()) add(path.join(windowsUsersRoot(), entry.name));
    }
  } catch {
    /* nothing readable */
  }
  return [...found];
}

function classicSpotify(home) {
  return path.join(home, 'AppData', 'Roaming', 'Spotify');
}

/** Microsoft Store Spotify package folders for a profile. */
function storePackages(home) {
  const pkgRoot = path.join(home, 'AppData', 'Local', 'Packages');
  let names = [];
  try {
    names = fs.readdirSync(pkgRoot);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.startsWith('SpotifyAB.SpotifyMusic_'))
    .map((name) => path.join(pkgRoot, name));
}

function hasBundle(appsDir) {
  return (
    fs.existsSync(path.join(appsDir, 'xpui.spa')) ||
    fs.existsSync(path.join(appsDir, 'xpui', 'index.html')) ||
    fs.existsSync(path.join(appsDir, 'xpui', 'xpui.spa'))
  );
}

let cachedStore = null;

/**
 * Microsoft Store Spotify: the UI bundle lives inside the app package at
 * <InstallLocation>\Apps (under C:\Program Files\WindowsApps), and the user
 * data is in <home>\AppData\Local\Packages\<PackageFamilyName>. Returns
 * [{ home, appsDir }] for every profile that owns the package.
 */
function storeSpotifyDirs() {
  if (process.platform !== 'win32') return [];
  if (cachedStore) return cachedStore;
  const results = [];
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    '$p=@()',
    "try { $p += Get-AppxPackage -Name 'SpotifyAB.SpotifyMusic' } catch {}",
    "try { $p += Get-AppxPackage -AllUsers -Name 'SpotifyAB.SpotifyMusic' } catch {}",
    "$p | Where-Object { $_.InstallLocation } | Sort-Object InstallLocation -Unique | ForEach-Object { $_.InstallLocation + '|' + $_.PackageFamilyName }",
  ].join('; ');
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
    });
    for (const line of out.split(/\r?\n/)) {
      const [installLoc, family] = line.trim().split('|');
      if (!installLoc || !family) continue;
      const appsDir = path.join(installLoc, 'Apps');
      if (!hasBundle(appsDir)) continue;
      const homes = windowsUserHomes().filter((h) =>
        fs.existsSync(path.join(h, 'AppData', 'Local', 'Packages', family))
      );
      for (const home of homes.length ? homes : [currentHome()]) {
        if (!results.some((r) => r.home === home && r.appsDir === appsDir)) {
          results.push({ home, appsDir });
        }
      }
    }
  } catch {
    /* Store lookup unavailable */
  }
  cachedStore = results;
  return results;
}

/** True when this profile has a Spotify UI bundle we can patch. */
function profileHasSpotify(home) {
  if (process.platform !== 'win32') return true;
  if (hasBundle(path.join(classicSpotify(home), 'Apps'))) return true;
  if (hasBundle(path.join(home, 'AppData', 'Local', 'Spotify', 'Apps'))) return true;
  for (const base of storePackages(home)) {
    if (hasBundle(path.join(base, 'LocalState', 'Spotify', 'Apps'))) return true;
    if (hasBundle(path.join(base, 'LocalCache', 'Roaming', 'Spotify', 'Apps'))) return true;
  }
  const key = path.resolve(home).toLowerCase();
  return storeSpotifyDirs().some((s) => path.resolve(s.home).toLowerCase() === key);
}

/** Newest write time of the Spotify client in a profile, for ranking. */
function profileSpotifyStamp(home) {
  const candidates = [
    path.join(classicSpotify(home), 'Spotify.exe'),
    path.join(classicSpotify(home), 'Apps', 'xpui.spa'),
    path.join(classicSpotify(home), 'Apps'),
    ...storePackages(home),
  ];
  let newest = 0;
  for (const p of candidates) {
    try {
      newest = Math.max(newest, fs.statSync(p).mtimeMs);
    } catch {
      /* missing is fine */
    }
  }
  return newest;
}

let cachedProfile = null;

/**
 * The Windows profile that owns Spotify.
 * Returns { home, current, redirected, user }.
 */
function spotifyProfile() {
  if (cachedProfile) return cachedProfile;

  const home = currentHome();
  const result = {
    home,
    current: true,
    redirected: false,
    user: path.basename(home),
  };

  if (process.platform === 'win32') {
    // The installer sets this after it resolves the real profile, so the
    // elevated Node process and the PowerShell script agree on the target.
    const override = String(process.env.SPICEKIT_HOME || '').trim();
    if (override) {
      const resolved = path.resolve(override);
      if (fs.existsSync(resolved)) {
        result.home = resolved;
        result.current = resolved.toLowerCase() === path.resolve(home).toLowerCase();
        result.redirected = !result.current;
        result.user = path.basename(resolved);
        cachedProfile = result;
        return result;
      }
    }

    if (isElevated() && !profileHasSpotify(home)) {
      const candidates = windowsUserHomes()
        .filter((other) => other.toLowerCase() !== home.toLowerCase())
        .filter(profileHasSpotify)
        .map((other) => ({ home: other, stamp: profileSpotifyStamp(other) }))
        .sort((a, b) => b.stamp - a.stamp);
      if (candidates.length) {
        result.home = candidates[0].home;
        result.current = false;
        result.redirected = true;
        result.user = path.basename(candidates[0].home);
      }
    }
  }

  cachedProfile = result;
  return result;
}

/** The profile home that owns the Spotify install and the .spicekit state. */
function dataHome() {
  return spotifyProfile().home;
}

/** The Spotify launcher for the resolved profile, when it exists. */
function spotifyExe() {
  if (process.platform === 'win32') {
    const exe = path.join(classicSpotify(spotifyProfile().home), 'Spotify.exe');
    if (fs.existsSync(exe)) return exe;
    if (process.env.APPDATA) {
      const fallback = path.join(process.env.APPDATA, 'Spotify', 'Spotify.exe');
      if (fs.existsSync(fallback)) return fallback;
    }
    return null;
  }
  return null;
}

function candidateAppsDirs(home = spotifyProfile().home) {
  const dirs = [];

  if (process.platform === 'win32') {
    dirs.push(path.join(classicSpotify(home), 'Apps'));
    dirs.push(path.join(home, 'AppData', 'Local', 'Spotify', 'Apps'));

    // Redirected %APPDATA% (roaming profiles) on the current user.
    if (home.toLowerCase() === currentHome().toLowerCase()) {
      if (process.env.APPDATA) {
        dirs.push(path.join(process.env.APPDATA, 'Spotify', 'Apps'));
      }
      if (process.env.LOCALAPPDATA) {
        dirs.push(path.join(process.env.LOCALAPPDATA, 'Spotify', 'Apps'));
        for (const name of (() => {
          try {
            return fs.readdirSync(path.join(process.env.LOCALAPPDATA, 'Packages'));
          } catch {
            return [];
          }
        })()) {
          if (!name.startsWith('SpotifyAB.SpotifyMusic_')) continue;
          const base = path.join(process.env.LOCALAPPDATA, 'Packages', name);
          dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps'));
          dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps', 'xpui'));
          dirs.push(path.join(base, 'LocalCache', 'Roaming', 'Spotify', 'Apps'));
        }
      }
    }

    for (const base of storePackages(home)) {
      dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps'));
      dirs.push(path.join(base, 'LocalState', 'Spotify', 'Apps', 'xpui'));
      dirs.push(path.join(base, 'LocalCache', 'Roaming', 'Spotify', 'Apps'));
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
 *   { home, appsDir, mode: 'spa',    spaPath, xpuiDir }
 *   { home, appsDir, mode: 'folder', xpuiDir, indexHtml }
 * or null when no install is found.
 */
/** Look for a Spotify UI bundle inside one Apps directory. */
function locateIn(appsDir, home) {
  // Classic: the bundle lives directly in Apps/.
  const spaPath = path.join(appsDir, 'xpui.spa');
  if (fs.existsSync(spaPath) && fs.statSync(spaPath).isFile()) {
    return { home, appsDir, mode: 'spa', spaPath, xpuiDir: path.join(appsDir, 'xpui') };
  }

  // Already-extracted UI folder.
  const xpuiDir = path.join(appsDir, 'xpui');
  const indexHtml = path.join(xpuiDir, 'index.html');
  if (fs.existsSync(indexHtml) && fs.statSync(indexHtml).isFile()) {
    return { home, appsDir, mode: 'folder', xpuiDir, indexHtml };
  }

  // Bundle nested one level down.
  const nestedSpa = path.join(xpuiDir, 'xpui.spa');
  if (fs.existsSync(nestedSpa) && fs.statSync(nestedSpa).isFile()) {
    return { home, appsDir, mode: 'spa', spaPath: nestedSpa, xpuiDir };
  }
  return null;
}

function locate() {
  const profile = spotifyProfile();

  // The installer resolves the exact Apps folder (including unusual layouts)
  // and passes it down so an elevated window patches the same copy.
  const override = String(process.env.SPICEKIT_APPS_DIR || '').trim();
  if (override) {
    const hit = locateIn(path.resolve(override), profile.home);
    if (hit) return hit;
  }

  for (const appsDir of candidateAppsDirs(profile.home)) {
    const hit = locateIn(appsDir, profile.home);
    if (hit) return hit;
  }

  // Microsoft Store package (WindowsApps\SpotifyAB.SpotifyMusic_...\Apps).
  const key = path.resolve(profile.home).toLowerCase();
  for (const store of storeSpotifyDirs()) {
    if (path.resolve(store.home).toLowerCase() !== key) continue;
    const hit = locateIn(store.appsDir, profile.home);
    if (hit) return hit;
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
  // Integrity level from `whoami /groups` - no services involved, so it works
  // on locked-down machines where `net session` is unavailable.
  try {
    const out = execFileSync('whoami', ['/groups'], { encoding: 'utf8', windowsHide: true });
    if (/S-1-16-(12288|16384)/i.test(out)) return true;
    return false;
  } catch {
    /* fall through */
  }
  try {
    execFileSync('net', ['session'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  locate,
  candidateAppsDirs,
  isSpotifyRunning,
  isElevated,
  spotifyProfile,
  profileHasSpotify,
  dataHome,
  spotifyExe,
  storeSpotifyDirs,
};
