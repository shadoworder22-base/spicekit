'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn, spawnSync } = require('child_process');
const AdmZip = require('adm-zip');

const discord = require('./discord');
const patcher = require('./patcher');
const { isSpotifyRunning } = require('./spotify');
const { normalizeRepo } = require('./repo');

function memberMessage(member) {
  if (!member || !member.linked) {
    return 'spicekit requires a verified Discord account. Run `spicekit login` first (join ' +
      discord.INVITE +
      ').';
  }
  if (member.reason === 'not_in_server') {
    return 'This Discord account is not in the spicekit server. Join ' +
      discord.INVITE +
      ', then run `spicekit login` and try again.';
  }
  if (member.reason === 'offline') {
    return 'Could not verify your Discord membership right now. Connect to the internet and try again.';
  }
  return 'Your Discord login is missing or expired. Run `spicekit login` to verify you are in ' +
    discord.INVITE +
    ', then try again.';
}

const ROOT = path.join(__dirname, '..');
const REPLACE_DIRS = ['assets', 'src', 'bin'];
const COPY_FILES = ['package.json', 'package-lock.json', 'README.md', 'install.ps1'];

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'install.json'), 'utf8'));
  } catch {
    return {};
  }
}

function rememberRepo(repo, branch) {
  const cfg = readConfig();
  cfg.repo = repo;
  cfg.branch = branch;
  fs.writeFileSync(path.join(ROOT, 'install.json'), JSON.stringify(cfg, null, 2) + '\n');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function compare(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function download(url, dest, redirects = 0) {
  if (!/^https?:/i.test(url)) {
    let src = url;
    if (/^file:/i.test(src)) src = require('url').fileURLToPath(src);
    fs.copyFileSync(src, dest);
    return Promise.resolve();
  }
  return downloadHttp(url, dest, redirects);
}

function downloadHttp(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { headers: { 'user-agent': 'spicekit-updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return downloadHttp(new URL(res.headers.location, url).href, dest, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`download failed: HTTP ${res.statusCode}`));
      }
      const out = fs.createWriteStream(dest);
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('download timed out')));
  });
}

function fetchText(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { headers: { 'user-agent': 'spicekit-updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        return fetchText(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`fetch failed: HTTP ${res.statusCode}`));
      }
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve(text));
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('request timed out')));
  });
}

async function fetchPublishedVersion(repo, branch) {
  const urls = [
    `https://raw.githubusercontent.com/${repo}/${branch}/package.json`,
    `https://cdn.jsdelivr.net/gh/${repo}@${branch}/package.json`,
  ];
  let best = null;
  let lastErr = null;
  for (const url of urls) {
    try {
      const version = JSON.parse(await fetchText(url)).version;
      // A CDN can briefly serve the previous release just after publishing;
      // check every source and keep the newest so --check stays accurate.
      if (version && (!best || compare(version, best) > 0)) best = version;
    } catch (err) {
      lastErr = err;
    }
  }
  if (best) return best;
  throw lastErr || new Error('no update source configured');
}

/** Find the folder in the extracted zip that holds bin/spicekit.js. */
function findPackageRoot(dir) {
  if (fs.existsSync(path.join(dir, 'bin', 'spicekit.js'))) return dir;
  for (const name of fs.readdirSync(dir)) {
    const sub = path.join(dir, name);
    if (!fs.statSync(sub).isDirectory()) continue;
    if (fs.existsSync(path.join(sub, 'bin', 'spicekit.js'))) return sub;
  }
  return null;
}

function hasDeps(pkg) {
  return !pkg.dependencies || Object.keys(pkg.dependencies).every((name) => {
    try {
      return fs.existsSync(path.join(ROOT, 'node_modules', name, 'package.json'));
    } catch {
      return false;
    }
  });
}

function npmInstall() {
  const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const args = ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'];
  const result = fs.existsSync(npmCli)
    ? spawnSync(process.execPath, [npmCli, ...args], { cwd: ROOT, stdio: 'inherit' })
    : spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
        cwd: ROOT,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
  if (result.status !== 0) throw new Error('npm install failed');
}

function stopSpotify() {
  if (!isSpotifyRunning()) return false;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/IM', 'Spotify.exe', '/F'], { stdio: 'ignore' });
  } else if (process.platform === 'darwin') {
    spawnSync('osascript', ['-e', 'quit app "Spotify"'], { stdio: 'ignore' });
  } else {
    spawnSync('pkill', ['-f', 'spotify'], { stdio: 'ignore' });
  }
  const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && isSpotifyRunning()) wait(300);
  return true;
}

function launchSpotify() {
  try {
    if (process.platform === 'win32') {
      const { spotifyExe, isElevated, storeSpotifyDirs } = require('./spotify');
      const exe = spotifyExe();
      if (exe) {
        if (isElevated()) {
          // Explorer runs as the signed-in user, so this launches Spotify
          // unelevated (and with that user's %APPDATA%) from an admin window.
          spawn('explorer.exe', [exe], { detached: true, stdio: 'ignore' }).unref();
          return;
        }
        spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
        return;
      }
      // Microsoft Store Spotify has no Spotify.exe under %APPDATA%; open it
      // through its app entry instead.
      const store = storeSpotifyDirs()[0];
      if (store) {
        const installName = path.basename(path.dirname(store.appsDir));
        const parts = installName.split('_');
        if (parts.length >= 2) {
          const family = `${parts[0]}_${parts[parts.length - 1]}`;
          spawn('explorer.exe', [`shell:AppsFolder\\${family}!Spotify`], {
            detached: true,
            stdio: 'ignore',
          }).unref();
          return;
        }
      }
      return;
    } else if (process.platform === 'darwin') {
      spawn('open', ['-a', 'Spotify'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('spotify', [], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    /* best effort */
  }
}

function copyTree(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}

async function versionFromZip(zipUrl) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spicekit-check-'));
  const zipPath = path.join(tmp, 'latest.zip');
  try {
    await download(zipUrl, zipPath);
    const zip = new AdmZip(zipPath);
    const entry = zip
      .getEntries()
      .find(
        (e) =>
          /(^|[\\/])package\.json$/.test(e.entryName) &&
          e.entryName.split(/[\\/]/).length <= 2
      );
    if (!entry) throw new Error('the download did not look like spicekit');
    return JSON.parse(zip.readAsText(entry)).version;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function run(opts = {}) {
  const cfg = readConfig();
  const repo = normalizeRepo(opts.repo || cfg.repo || '');
  const branch = opts.branch || cfg.branch || 'main';
  const zipOverride = opts.zip || cfg.zip || '';
  const current = readJson(path.join(ROOT, 'package.json'));

  if (opts.check) {
    const latest = zipOverride
      ? await versionFromZip(zipOverride)
      : await fetchPublishedVersion(repo, branch);
    return {
      check: true,
      current: current.version,
      latest,
      available: compare(latest, current.version) > 0,
    };
  }

  const status = patcher.status();
  if (!status.installed) throw new Error('Spotify was not found on this machine');
  const member = await discord.verify();
  if (!member.ok) throw new Error(memberMessage(member));

  const zipUrl =
    zipOverride || `https://codeload.github.com/${repo}/zip/refs/heads/${branch}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spicekit-update-'));

  try {
    const zipPath = path.join(tmp, 'latest.zip');
    const unpack = path.join(tmp, 'unpacked');
    console.log(`  checking ${repo || zipUrl} (${branch})`);
    await download(zipUrl, zipPath);
    new AdmZip(zipPath).extractAllTo(unpack, true);

    const root = findPackageRoot(unpack);
    if (!root) throw new Error('the download did not look like spicekit');

    const latest = readJson(path.join(root, 'package.json'));
    if (!opts.force && compare(latest.version, current.version) <= 0) {
      if (!opts.repo && !opts.zip) rememberRepo(repo, branch);
      return { updated: false, version: current.version };
    }

    // Keep a copy so a failed patch does not leave a half-updated install.
    const backup = path.join(tmp, 'backup');
    fs.mkdirSync(backup, { recursive: true });
    for (const dir of REPLACE_DIRS) {
      if (fs.existsSync(path.join(ROOT, dir))) {
        fs.cpSync(path.join(ROOT, dir), path.join(backup, dir), { recursive: true });
      }
    }
    for (const file of COPY_FILES) {
      if (fs.existsSync(path.join(ROOT, file))) {
        fs.copyFileSync(path.join(ROOT, file), path.join(backup, file));
      }
    }

    const applyUpdate = () => {
      console.log(`  updating ${current.version} -> ${latest.version}`);
      for (const dir of REPLACE_DIRS) copyTree(path.join(root, dir), path.join(ROOT, dir));
      for (const file of COPY_FILES) {
        if (fs.existsSync(path.join(root, file))) fs.copyFileSync(path.join(root, file), path.join(ROOT, file));
      }
      if (!hasDeps(latest)) {
        console.log('  installing dependencies');
        npmInstall();
      }

      // This module was loaded before the files above were replaced, so drop
      // the cached local modules and use the freshly installed code. Without
      // this, an update applies new assets with old code (or a cached ./spotify
      // from an older release that lacks helpers the new patcher needs).
      for (const mod of ['./patcher', './spotify', './discord', './repo']) {
        try {
          delete require.cache[require.resolve(mod)];
        } catch {
          /* optional module */
        }
      }
      const freshPatcher = require('./patcher');

      const theme = status.state.theme || 'default';
      console.log('  stopping Spotify');
      stopSpotify();
      console.log(`  applying theme "${theme}"`);
      const applied = freshPatcher.apply({ theme, force: true });
      if (!opts.repo && !opts.zip) rememberRepo(repo, branch);
      return applied;
    };

    let applied;
    try {
      applied = applyUpdate();
    } catch (err) {
      for (const dir of REPLACE_DIRS) {
        if (fs.existsSync(path.join(backup, dir))) copyTree(path.join(backup, dir), path.join(ROOT, dir));
      }
      for (const file of COPY_FILES) {
        if (fs.existsSync(path.join(backup, file))) fs.copyFileSync(path.join(backup, file), path.join(ROOT, file));
      }
      throw err;
    }

    if (!opts.noRestart) launchSpotify();

    return {
      updated: true,
      from: current.version,
      version: latest.version,
      theme: applied.theme,
      extensions: applied.extensions,
      restarted: !opts.noRestart,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { run, stopSpotify, launchSpotify };
