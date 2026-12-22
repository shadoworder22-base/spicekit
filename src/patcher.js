'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');

// During a self-update the old updater keeps its previously loaded ./spotify
// module cached, and older versions did not export every helper this patcher
// needs (for example dataHome). Reload the local helpers from disk so an
// in-place update always applies with the freshly downloaded code.
for (const mod of ['./spotify', './discord', './repo']) {
  try {
    delete require.cache[require.resolve(mod)];
  } catch {
    /* not present in older layouts */
  }
}

const { locate, isSpotifyRunning, isElevated, spotifyProfile, dataHome } = require('./spotify');
const { normalizeRepo } = require('./repo');
const discord = require('./discord');

const ASSETS = path.join(__dirname, '..', 'assets');
const RUNTIME = path.join(ASSETS, 'runtime');
const THEMES = path.join(ASSETS, 'themes');
const EXTENSIONS = path.join(ASSETS, 'extensions');

// State and the pristine backup live beside the Spotify they belong to, so an
// elevated install (which may target another Windows user's profile) keeps its
// backup with that user's Spotify instead of in the Administrator profile.
const DATA_DIR = path.join(dataHome(), '.spicekit');
const BACKUP_SPA = path.join(DATA_DIR, 'xpui.spa.backup');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

// Marker comments so we can strip old injections cleanly on re-apply.
const MARK_BEGIN = '<!-- spicekit:begin -->';
const MARK_END = '<!-- spicekit:end -->';

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

function hashFile(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * Microsoft Store Spotify lives in WindowsApps, whose files are owned by
 * TrustedInstaller and are read-only even for Administrators. When this process
 * is elevated, take ownership of that one bundle file and grant Administrators
 * full control so the patch can be written (and restored later).
 */
function ensureFileWritable(file) {
  const writable = () => {
    try {
      fs.accessSync(file, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (writable()) return true;
  try {
    fs.chmodSync(file, 0o666);
  } catch {
    /* non-fatal */
  }
  if (writable()) return true;

  if (process.platform === 'win32' && isElevated()) {
    // The file the Store package keeps inside WindowsApps is the only one we
    // touch; grant Administrators (S-1-5-32-544) full control on it.
    try {
      execFileSync('takeown', ['/F', file], { stdio: 'ignore', windowsHide: true });
    } catch {
      /* non-fatal */
    }
    try {
      execFileSync('icacls', [file, '/grant', '*S-1-5-32-544:F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      /* non-fatal */
    }
    if (writable()) return true;
  }
  return false;
}

function writeFailure(file) {
  if (/\\WindowsApps\\/i.test(file)) {
    return new Error(
      'Spotify came from the Microsoft Store and its files are protected. Close this window, open PowerShell as Administrator ("Run as administrator"), and run the same command again.'
    );
  }
  return new Error(
    `Could not write ${file}. Fully quit Spotify (tray -> Quit), make sure this folder is writable, then run this again.`
  );
}

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
}

function listThemes() {
  return listFiles(THEMES)
    .filter((f) => f.endsWith('.css'))
    .map((f) => f.replace(/\.css$/, ''));
}

function listExtensions() {
  return listFiles(EXTENSIONS).filter((f) => f.endsWith('.js'));
}

function titleCase(s) {
  return s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const EXT_LABELS = {
  shop: 'Shop',
  adblock: 'Ad Blocker',
};

function extLabel(file) {
  const base = file.replace(/\.js$/, '');
  return EXT_LABELS[base] || titleCase(base);
}

/**
 * The repo this install updates from. The installer writes it to install.json;
 * old installs and manual checkouts are normalised to the public repo so the
 * runtime still has somewhere to check for releases.
 */
function updateRepo() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'install.json'), 'utf8'));
    return normalizeRepo(cfg.repo);
  } catch {
    return normalizeRepo('');
  }
}

function updateBranch() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'install.json'), 'utf8'));
    return typeof cfg.branch === 'string' && cfg.branch.trim() ? cfg.branch.trim() : 'main';
  } catch {
    return 'main';
  }
}

/**
 * Walk an extracted tree and return every .html file, best entry-point first.
 */
function findHtmlFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'spicekit') continue; // our own output
        walk(full);
      } else if (entry.name.endsWith('.html')) {
        out.push(full);
      }
    }
  };
  walk(root);
  const score = (f) => {
    const depth = f.split(path.sep).length;
    const isIndex = path.basename(f).toLowerCase() === 'index.html' ? -1 : 0;
    return depth * 2 + isIndex; // lower is better
  };
  out.sort((a, b) => score(a) - score(b));
  return out;
}

/* ------------------------------------------------------------------ */
/* html injection                                                     */
/* ------------------------------------------------------------------ */

function buildInjectionTags(extensions) {
  return [
    MARK_BEGIN,
    '<link rel="stylesheet" href="spicekit/theme.css">',
    '<script src="spicekit/membership.js"></script>',
    '<script src="spicekit/catalog.js"></script>',
    '<script src="spicekit/inject.js" defer></script>',
    ...extensions.map((e) => `<script src="spicekit/extensions/${e}" defer></script>`),
    MARK_END,
  ].join('\n');
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripOldInjection(html) {
  const re = new RegExp(`\\n?${escapeRe(MARK_BEGIN)}[\\s\\S]*?${escapeRe(MARK_END)}\\n?`, 'g');
  let out = html.replace(re, '');
  // Clean up after interrupted or very old restores that left individual
  // spicekit tags/markers behind. Removing these is always safe: the staged
  // files live only inside the bundle we own.
  out = out.replace(/\n?[ \t]*<!--\s*spicekit:(?:begin|end)\s*-->[ \t]*\n?/gi, '');
  out = out.replace(/\n?[ \t]*<link\b[^>]*href=["']spicekit\/[^"']*["'][^>]*>\s*/gi, '');
  out = out.replace(/\n?[ \t]*<script\b[^>]*src=["']spicekit\/[^"']*["'][^>]*>\s*<\/script>\s*/gi, '');
  return out;
}

function htmlHasInjection(html) {
  return /<!--\s*spicekit:|["']spicekit\/(?:inject|catalog|theme|membership)\.(?:js|css)["']/i.test(html);
}

/** True when an xpui.spa still contains spicekit files or injected tags. */
function spaHasInjection(spaPath) {
  if (!spaPath || !fs.existsSync(spaPath)) return false;
  try {
    const zip = new AdmZip(spaPath);
    if (zip.getEntries().some((e) => /^spicekit(\/|$)/i.test(e.entryName))) return true;
    return zip.getEntries().some((e) => {
      if (e.isDirectory || !/\.html?$/i.test(e.entryName)) return false;
      try {
        return htmlHasInjection(e.getData().toString('utf8'));
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/** True when the extracted xpui folder still contains spicekit files/tags. */
function folderHasInjection(loc) {
  if (fs.existsSync(path.join(loc.xpuiDir, 'spicekit'))) return true;
  try {
    return htmlHasInjection(fs.readFileSync(loc.indexHtml, 'utf8'));
  } catch {
    return false;
  }
}

function hasInjection(loc) {
  if (!loc) return false;
  return loc.mode === 'spa' ? spaHasInjection(loc.spaPath) : folderHasInjection(loc);
}

/**
 * Rebuild an already-patched bundle without the spicekit files and tags.
 * Used when the pristine backup was lost (for example an old uninstall removed
 * it before restoring) so a later install/uninstall cannot inherit the patch.
 */
function cleanSpa(spaPath) {
  const zip = new AdmZip(spaPath);
  let changed = false;
  for (const entry of [...zip.getEntries()]) {
    if (/^spicekit(\/|$)/i.test(entry.entryName)) {
      zip.deleteFile(entry.entryName);
      changed = true;
      continue;
    }
    if (entry.isDirectory || !/\.html?$/i.test(entry.entryName)) continue;
    const before = entry.getData().toString('utf8');
    const after = stripOldInjection(before);
    if (after !== before) {
      zip.updateFile(entry.entryName, Buffer.from(after, 'utf8'));
      changed = true;
    }
  }
  if (!changed) return false;
  if (!ensureFileWritable(spaPath)) throw writeFailure(spaPath);
  fs.writeFileSync(spaPath, zip.toBuffer());
  return true;
}

function injectHtml(html, extensions) {
  const clean = stripOldInjection(html);
  const block = buildInjectionTags(extensions);

  if (/<\/head>/i.test(clean)) {
    return clean.replace(/<\/head>/i, `${block}\n</head>`);
  }
  if (/<\/body>/i.test(clean)) {
    return clean.replace(/<\/body>/i, `${block}\n</body>`);
  }
  return `${block}\n${clean}`;
}

/**
 * Pull the colours, description and motion flag a theme exposes for its Shop
 * card. Themes declare colours as CSS custom properties and put their name and
 * description in the header comment, so this stays generic: drop in any theme
 * and the Shop renders it.
 */
function readThemeMeta(name) {
  try {
    const css = fs.readFileSync(path.join(THEMES, `${name}.css`), 'utf8');
    const grab = (prop) => {
      const m = css.match(new RegExp('--' + prop + '\\s*:\\s*([^;\\n]+)'));
      return m ? m[1].replace(/!important/gi, '').trim() : null;
    };
    let desc = null;
    const first = css.match(/\/\*\s*\n?\s*\*\s*([^\n*]+)/);
    if (first) {
      const line = first[1].trim();
      const dash = line.indexOf(' - ');
      desc = dash >= 0 ? line.slice(dash + 3).trim() : line;
      if (desc) desc = desc.charAt(0).toUpperCase() + desc.slice(1);
    }
    return {
      accent: grab('spicekit-accent'),
      accent2: grab('spicekit-accent-2'),
      background: grab('background-base'),
      desc,
      motion: /[;{\s]animation\s*:/.test(css),
    };
  } catch {
    return { accent: null, accent2: null, background: null, desc: null, motion: false };
  }
}

/**
 * The membership record the page reads. Kept as a plain script so it loads
 * under file:// with no fetch/CORS, exactly like catalog.js. Tokens are
 * included so the runtime can re-check membership live with Discord and
 * refresh the login when it expires.
 */
function membershipScript() {
  const rec = discord.readAuth();
  const payload = rec
    ? discord.membershipPayload(rec)
    : { signedOut: true, ok: false, checkedAt: new Date().toISOString() };
  return 'window.__spicekitMember = ' + JSON.stringify(payload, null, 2) + ';\n';
}

/**
 * Copy the runtime, the chosen theme and every extension into `outDir`, which
 * must be named `spicekit` inside the UI root so the injected tags resolve.
 */
function stageInto(outDir, activeTheme, themeFile, extensions) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'extensions'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'themes'), { recursive: true });

  fs.copyFileSync(path.join(RUNTIME, 'inject.js'), path.join(outDir, 'inject.js'));
  fs.copyFileSync(themeFile, path.join(outDir, 'theme.css')); // active by default

  // Stage every theme so the Shop can switch them live.
  for (const name of listThemes()) {
    fs.copyFileSync(path.join(THEMES, `${name}.css`), path.join(outDir, 'themes', `${name}.css`));
  }
  for (const ext of extensions) {
    fs.copyFileSync(path.join(EXTENSIONS, ext), path.join(outDir, 'extensions', ext));
  }

  const catalog = {
    version: require('../package.json').version,
    repo: updateRepo(),
    branch: updateBranch(),
    activeTheme,
    themes: listThemes().map((name) => ({
      id: name,
      name: titleCase(name),
      file: `${name}.css`,
      ...readThemeMeta(name),
    })),
    extensions: extensions.map((file) => ({
      id: file.replace(/\.js$/, ''),
      file,
      name: extLabel(file),
      core: file === 'shop.js',
    })),
  };

  // A plain script (not JSON) so it loads under file:// with no fetch/CORS.
  fs.writeFileSync(
    path.join(outDir, 'catalog.js'),
    'window.__spicekitCatalog = ' + JSON.stringify(catalog, null, 2) + ';\n'
  );
  fs.writeFileSync(path.join(outDir, 'membership.js'), membershipScript());
}

/* ------------------------------------------------------------------ */
/* status                                                             */
/* ------------------------------------------------------------------ */

function status() {
  const loc = locate();
  const state = readState();
  const profile = spotifyProfile();
  if (!loc) {
    return { installed: false, patched: false, state, windowsUser: profile.user, redirected: profile.redirected };
  }
  const liveFile = loc.mode === 'spa' ? loc.spaPath : loc.indexHtml;
  const currentHash = hashFile(liveFile);
  // The hash in state.json proves our patch, but an old uninstall could lose
  // that state while leaving the bundle patched. Inspect the live bundle too,
  // otherwise uninstall would skip the restore, delete the backup and leave
  // the update gate running forever.
  const injected = hasInjection(loc);
  const patched = injected || (Boolean(state.appliedHash) && currentHash === state.appliedHash);
  return {
    installed: true,
    mode: loc.mode,
    appsDir: loc.appsDir,
    spaPath: loc.spaPath || null,
    xpuiDir: loc.xpuiDir || null,
    currentHash,
    patched,
    injected,
    backupExists: fs.existsSync(BACKUP_SPA),
    state,
    member: discord.status(),
    windowsUser: profile.user,
    redirected: profile.redirected,
  };
}

/* ------------------------------------------------------------------ */
/* apply                                                              */
/* ------------------------------------------------------------------ */

function apply(options = {}) {
  const loc = locate();
  if (!loc) {
    const profile = spotifyProfile();
    throw new Error(
      isElevated()
        ? `Spotify install not found. Checked the Windows profiles on this PC (this window runs as Administrator, so it also looked in ${profile.user}'s profile and any other user with Spotify) - nothing usable was there. Open Spotify once as the normal user, fully quit it, then run this again. If Spotify belongs to another Windows user, log in as that user and run it there.`
        : 'Spotify install not found (no xpui.spa or xpui/index.html). Open Spotify once, fully quit it, then run this again.'
    );
  }

  if (!options.force && isSpotifyRunning()) {
    throw new Error('Spotify is running. Fully quit it (tray -> Quit), then re-run. Use --force to bypass.');
  }

  // The CLI (apply / update / reinstall) runs a live discord.verify() before
  // patching. This guard is the backstop for programmatic/fresh-patcher calls:
  // a saved account that is not a member blocks the patch. When no login
  // record exists at all (old pre-gate builds updating into this release) the
  // patch is still written, but membership.js marks the runtime signed out so
  // Spotify stays locked until the user runs `spicekit login`.
  const authRec = discord.readAuth();
  const member = discord.status();
  if (authRec && !member.member && !options.allowNonMember) {
    if (member.reason === 'not_in_server') {
      throw new Error(
        'This Discord account is not in the spicekit server. Join ' +
          discord.INVITE +
          ', then run `spicekit login` and try again.'
      );
    }
    if (member.reason === 'offline') {
      throw new Error(
        'Could not verify your Discord membership right now. Connect to the internet and run `spicekit apply` again.'
      );
    }
    throw new Error(
      'Your Discord login is missing or expired. Run `spicekit login` to verify you are in ' +
        discord.INVITE +
        ', then apply again.'
    );
  }

  const theme = options.theme || 'default';
  const themeFile = path.join(THEMES, `${theme}.css`);
  if (!fs.existsSync(themeFile)) {
    throw new Error(`Theme not found: ${theme} (looked in ${THEMES})`);
  }
  const extensions = listExtensions();
  ensureDataDir();

  return loc.mode === 'spa'
    ? applySpa(loc, { theme, themeFile, extensions, readonly: Boolean(options.readonly) })
    : applyFolder(loc, { theme, themeFile, extensions });
}

function applySpa(loc, { theme, themeFile, extensions, readonly }) {
  const state = readState();
  let currentHash = hashFile(loc.spaPath);
  const liveInjected = spaHasInjection(loc.spaPath);

  // Keep a pristine backup of the *unpatched* bundle. If an older uninstall
  // left the live bundle patched without a backup, clean it first so the next
  // uninstall cannot restore the update gate.
  if (!fs.existsSync(BACKUP_SPA)) {
    if (liveInjected) {
      cleanSpa(loc.spaPath);
      if (spaHasInjection(loc.spaPath)) {
        throw new Error(
          'The Spotify bundle still contains an old spicekit patch and could not be cleaned. ' +
            'Run `spicekit restore` (or reinstall Spotify) before applying again.'
        );
      }
      currentHash = hashFile(loc.spaPath);
    }
    fs.copyFileSync(loc.spaPath, BACKUP_SPA);
    state.originalHash = currentHash;
  } else {
    // A backup must never be a patched bundle.
    if (spaHasInjection(BACKUP_SPA)) {
      cleanSpa(BACKUP_SPA);
      if (spaHasInjection(BACKUP_SPA)) {
        throw new Error('The pristine Spotify backup is still patched and could not be cleaned.');
      }
      state.originalHash = hashFile(BACKUP_SPA);
    }
    if (!liveInjected && currentHash !== state.originalHash && currentHash !== state.appliedHash) {
      // The live bundle changed and it isn't our patched output: Spotify updated,
      // so this is the new pristine bundle. Refresh the backup from it.
      fs.copyFileSync(loc.spaPath, BACKUP_SPA);
      state.originalHash = currentHash;
      delete state.appliedHash;
    }
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spicekit-'));
  try {
    const pristine = new AdmZip(BACKUP_SPA);
    pristine.extractAllTo(workDir, true);

    stageInto(path.join(workDir, 'spicekit'), theme, themeFile, extensions);

    const htmlFiles = findHtmlFiles(workDir);
    if (htmlFiles.length === 0) {
      throw new Error(
        'No .html entry point found inside xpui.spa; this build may use a different layout. ' +
          'Run `spicekit status` and inspect the bundle.'
      );
    }
    const entry = htmlFiles[0];
    fs.writeFileSync(entry, injectHtml(fs.readFileSync(entry, 'utf8'), extensions));

    const outZip = new AdmZip();
    outZip.addLocalFolder(workDir, '');
    if (!ensureFileWritable(loc.spaPath)) throw writeFailure(loc.spaPath);
    fs.writeFileSync(loc.spaPath, outZip.toBuffer());

    if (readonly) {
      try {
        fs.chmodSync(loc.spaPath, 0o444);
      } catch {
        /* non-fatal */
      }
    }

    state.appliedHash = hashFile(loc.spaPath);
    state.mode = 'spa';
    state.theme = theme;
    state.extensions = extensions;
    state.appliedAt = new Date().toISOString();
    writeState(state);

    return {
      mode: 'spa',
      appsDir: loc.appsDir,
      spaPath: loc.spaPath,
      theme,
      extensions,
      entry: path.relative(workDir, entry).split(path.sep).join('/'),
      readonly,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function applyFolder(loc, { theme, themeFile, extensions }) {
  const state = readState();

  stageInto(path.join(loc.xpuiDir, 'spicekit'), theme, themeFile, extensions);
  fs.writeFileSync(loc.indexHtml, injectHtml(fs.readFileSync(loc.indexHtml, 'utf8'), extensions));

  state.appliedHash = hashFile(loc.indexHtml);
  state.mode = 'folder';
  state.theme = theme;
  state.extensions = extensions;
  state.appliedAt = new Date().toISOString();
  writeState(state);

  return {
    mode: 'folder',
    appsDir: loc.appsDir,
    xpuiDir: loc.xpuiDir,
    theme,
    extensions,
    entry: 'index.html',
    readonly: false,
  };
}

/* ------------------------------------------------------------------ */
/* membership                                                         */
/* ------------------------------------------------------------------ */

/**
 * Refresh the staged membership.js after a login/logout without re-patching
 * everything. Spotify must be closed while this writes the bundle.
 */
function syncMembership() {
  const loc = locate();
  if (!loc) return { updated: false, reason: 'Spotify install not found.' };

  const state = readState();
  if (!state.appliedHash) {
    return { updated: false, reason: 'spicekit is not applied yet. Run `spicekit apply` first.' };
  }

  const body = membershipScript();

  if (loc.mode === 'folder') {
    const dir = path.join(loc.xpuiDir, 'spicekit');
    if (!fs.existsSync(dir)) {
      return { updated: false, reason: 'staged files are missing. Run `spicekit apply`.' };
    }
    fs.writeFileSync(path.join(dir, 'membership.js'), body);
    return { updated: true, mode: 'folder', member: discord.status() };
  }

  if (!fs.existsSync(loc.spaPath)) {
    return { updated: false, reason: 'the Spotify bundle is missing. Run `spicekit apply`.' };
  }
  const zip = new AdmZip(loc.spaPath);
  zip.updateFile('spicekit/membership.js', Buffer.from(body, 'utf8'));
  try {
    fs.chmodSync(loc.spaPath, 0o666);
  } catch {
    /* non-fatal */
  }
  if (!ensureFileWritable(loc.spaPath)) throw writeFailure(loc.spaPath);
  fs.writeFileSync(loc.spaPath, zip.toBuffer());
  state.appliedHash = hashFile(loc.spaPath);
  writeState(state);
  return { updated: true, mode: 'spa', member: discord.status() };
}

/* ------------------------------------------------------------------ */
/* restore                                                            */
/* ------------------------------------------------------------------ */

function restore() {
  const loc = locate();
  if (!loc) throw new Error('Spotify install not found.');

  const state = readState();

  if (loc.mode === 'folder') {
    if (fs.existsSync(loc.indexHtml)) {
      fs.writeFileSync(loc.indexHtml, stripOldInjection(fs.readFileSync(loc.indexHtml, 'utf8')));
    }
    fs.rmSync(path.join(loc.xpuiDir, 'spicekit'), { recursive: true, force: true });
    if (folderHasInjection(loc)) {
      throw new Error('Could not remove the old spicekit injection from the Spotify UI folder.');
    }
    delete state.appliedHash;
    delete state.mode;
    delete state.theme;
    delete state.extensions;
    writeState(state);
    return { mode: 'folder', xpuiDir: loc.xpuiDir, restored: true };
  }

  const backupExists = fs.existsSync(BACKUP_SPA);
  const liveInjected = spaHasInjection(loc.spaPath);
  if (!backupExists && !liveInjected) throw new Error('No backup found - nothing to restore.');

  try {
    fs.chmodSync(loc.spaPath, 0o666);
  } catch {
    /* non-fatal */
  }
  if (!ensureFileWritable(loc.spaPath)) throw writeFailure(loc.spaPath);

  if (backupExists) {
    fs.copyFileSync(BACKUP_SPA, loc.spaPath);
    // The backup itself should be pristine, but guard against an old install
    // that accidentally saved a patched bundle as its backup.
    if (spaHasInjection(loc.spaPath)) cleanSpa(loc.spaPath);
  } else {
    // The backup was already deleted (old uninstall bug): rebuild a clean
    // bundle from the live one by stripping spicekit files and tags.
    cleanSpa(loc.spaPath);
  }

  if (spaHasInjection(loc.spaPath)) {
    throw new Error(
      'Could not remove the old spicekit injection from the Spotify bundle. ' +
        'Re-run the installer or reinstall Spotify, then uninstall again.'
    );
  }

  delete state.appliedHash;
  delete state.mode;
  delete state.theme;
  delete state.extensions;
  writeState(state);

  return { mode: 'spa', spaPath: loc.spaPath, restored: true, rebuilt: !backupExists };
}

module.exports = {
  status,
  apply,
  restore,
  syncMembership,
  listThemes,
  listExtensions,
  paths: { DATA_DIR, BACKUP_SPA, THEMES, EXTENSIONS, RUNTIME },
};
