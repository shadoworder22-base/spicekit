# spicekit

A minimal, Spicetify-style **theming + plugin injector** for the Spotify
desktop client. It patches the UI bundle, injects a small runtime plus your
CSS/JS, and gives you a clean CLI to apply and restore.

- **Themes** — recolour the whole client and rearrange its player, each with its own motion.
- **Plugins (extensions)** — real JS running inside the UI, with a small stable
  API instead of raw DOM poking.
- **Two-line CLI** — `apply` / `restore`, plus `update`, `status`, `themes`, `extensions`.

---

## How it works

Spotify desktop is an **Electron app**. Its UI is shipped in an `Apps`
directory, in one of three shapes:

| Shape | Path |
|-------|------|
| zip bundle (classic) | `Apps/xpui.spa` |
| extracted folder | `Apps/xpui/index.html` |
| nested zip | `Apps/xpui/xpui.spa` |

`spicekit` auto-detects which one is present.

| Platform | `Apps` directory |
|----------|------------------|
| Windows (desktop) | `%APPDATA%\Spotify\Apps` |
| Windows (Store) | `%LOCALAPPDATA%\Packages\SpotifyAB.SpotifyMusic_*\...\Spotify\Apps` |
| macOS | `~/Library/Application Support/Spotify/Apps` |
| Linux / Snap / Flatpak | `~/.config/spotify/Apps`, `~/snap/spotify/...`, `~/.var/app/com.spotify.Client/...` |

On `apply`:

1. **Backs up** the pristine bundle to `~/.spicekit/xpui.spa.backup` (zip
   layouts only).
2. **Extracts** the bundle to a temp dir (or works in place for folder layouts).
3. **Stages** `spicekit/inject.js`, `spicekit/theme.css`, `spicekit/catalog.js`,
   every theme under `spicekit/themes/`, and every plugin under
   `spicekit/extensions/`.
4. **Rewrites the HTML entry point** to load `catalog.js`, `inject.js`, and each
   plugin as deferred scripts, inside `<!-- spicekit:begin -->` …
   `<!-- spicekit:end -->` markers so re-applies stay clean. Each plugin checks
   its enabled state at startup, so Shop toggles apply on reload.
5. **Repacks** the bundle (zip layouts).

`restore` puts the pristine bundle back (or strips the injection and removes
`spicekit/` for folder layouts).

---

## Install & use

### One-liner (Windows PowerShell)

```powershell
iwr -useb https://raw.githubusercontent.com/shadoworder22-base/spicekit/main/install.ps1 | iex
```

That is the whole install: it downloads spicekit to `%LOCALAPPDATA%\spicekit`,
fetches a portable Node.js 18+ only if you don't have one, closes Spotify
(asking first), patches it, and starts it again. It also adds the install
folder to your user `PATH`, so afterwards you can run:

```powershell
spicekit update     # check for a newer release, install it, restart Spotify
```

Updates keep themes, plugin choices, motion and volume settings. Re-running the
one-liner does the same thing (the installer and `spicekit update` both read
`install.json`, written at install time, to know where updates come from).

If you fork the repo, change `$Repo` at the top of `install.ps1` (and the raw
URL in the README) to your own GitHub `user/repo`, so the command matches the
host.

### Sharing with a Discord server

The reliable way to keep spicekit to server members is to hand it out in the
server: post the installer and the release zip in a members-only channel. People
who are not in the server never get the files. Discord does not let a desktop
app read someone's server list without that person authorizing a login, and any
check that runs on their own PC can be edited, so an in-app lock would always
need either a Discord login or a password.

### Manual

Requires **Node.js 18+**.

```bash
cd spicekit
npm install

node bin/spicekit.js status       # find Spotify + show patch state
node bin/spicekit.js themes       # list themes
node bin/spicekit.js extensions   # list plugins
node bin/spicekit.js apply        # inject theme + plugins
node bin/spicekit.js update       # pull the latest release and re-apply
node bin/spicekit.js reinstall    # restore and apply again (repair)
node bin/spicekit.js restore      # revert to pristine client
node bin/spicekit.js uninstall    # restore Spotify and remove spicekit
```

Fully quit Spotify from the tray/menu bar before `apply`/`restore`, then
relaunch. `spicekit apply` refuses to run while Spotify is open unless you pass
`--force`.

Options:

```bash
node bin/spicekit.js apply --theme midnight
node bin/spicekit.js apply --readonly      # lock xpui.spa after patching
node bin/spicekit.js apply --force         # patch even if Spotify is running
```

### Updating

`spicekit update` downloads the latest `main` (or whatever repo/branch is in
`install.json`), replaces `assets`, `src` and `bin`, reinstalls dependencies if
they changed, closes Spotify, re-applies with your saved theme, and relaunches.
Your theme choice, plugin toggles, motion and volume settings are kept.

Released builds enforce this: on launch (and within a few minutes while open),
spicekit checks the published `package.json`. If it is newer, the theme
returns to stock, plugins stop, any music pauses and a full-screen red
**Update required** lock covers Spotify. It shows a three-step tutorial (open
PowerShell, run `spicekit update`, wait for Spotify to reopen) with a Copy
button; keyboard shortcuts and player controls are disabled until the update
is installed. Running `spicekit update` installs the new version and restarts
Spotify, which removes the lock. The check repeats on launch, when Spotify is
brought back to the front and every 15 minutes, so a new version published
while someone is listening locks their old build too. The update check always
uses the public `shadoworder22-base/spicekit` repo (an old
`adrianokokunja012-debug/spicekit` name in `install.json`, or a missing
`install.json` from a manual/ZIP install, is normalised to it), so every
release enforces updates. It tries raw.githubusercontent.com first and jsDelivr
as a fallback, and an offline launch with no cached newer version fails open
rather than locking you out.

> **Installs made before 0.24.1 with the old one-liner** still carry the old
> account URL and an older runtime, which only checks the retired repo (stuck
> at 0.23.0). Those PCs do not see newer releases until the current one-liner
> above is run once (or `spicekit update --repo shadoworder22-base/spicekit`);
> after that they check the public repo and self-update normally with
> `spicekit update`. All releases live in `shadoworder22-base/spicekit`;
> old-account names and a missing `install.json` are pointed there
> automatically, and `spicekit update` rewrites `install.json` to the current
> repo. If an old 0.23.x updater fails with `dataHome is not a function`, it
> kept a stale helper module cached; retry `spicekit update` (0.24.2 reloads
> the local modules before patching) or run the current one-liner once.

If raw.githubusercontent.com still serves the previous version right after you
publish (GitHub's CDN can lag a few minutes), wait a moment and re-check;
`spicekit update --check` uses the same two sources.

```bash
spicekit update --check                    # only say whether a newer version exists
spicekit update --repo user/spicekit       # override the repo (manual installs)
spicekit update --branch dev               # update from another branch
spicekit update --zip <path-or-url>        # use a specific zip (mirrors/offline)
spicekit update --force                    # reinstall even if the version matches
spicekit update --no-restart               # leave Spotify closed after patching
```

If a patch fails midway, the previous files are restored automatically.
Version numbers are the release signal: bump `package.json`,
`package-lock.json` and `SpiceKit.version` for each update you publish (the
catalog version is read from `package.json` when the patch is staged).

### Reinstalling

If Spotify looks broken after a client update or the patch got mangled:

```bash
spicekit reinstall
```

It closes Spotify, restores the original bundle, re-applies the saved theme and
plugins, and starts Spotify again. Nothing is downloaded and no settings are
lost. Use `spicekit update --force` when you also want fresh files from the repo.

### Uninstalling

```powershell
spicekit uninstall          # shows what will go, asks first
spicekit uninstall --yes    # no prompt
```

It closes Spotify, restores the pristine bundle, removes `~/.spicekit` (state
and backup), takes the install folder off your user `PATH`, and deletes the
install folder. Start Spotify afterwards and it looks like stock again.

> **Fixed in 0.25.1** — uninstall now detects a patched Spotify bundle even if
> `~/.spicekit/state.json` is missing (the old code skipped the restore, deleted
> the backup, and could leave the update-required lock in Spotify). It also
> rebuilds a clean bundle when the backup is already gone, verifies that no
> spicekit files or tags remain before deleting anything, and a fresh `apply`
> never saves a patched bundle as the pristine backup. If someone is stuck on
> that old bug: run the current one-liner to install 0.25.1, then
> `spicekit uninstall --yes`.

- `--keep-backup` keeps `~/.spicekit` in case you want to reinstall later.
- `spicekit restore` is the lighter option: it only unpatches Spotify and leaves
  the toolkit installed.
- A manual checkout is left in place after restoring, so nothing of yours is
  deleted; remove the folder yourself.

---

## Bundled plugins

These ship in `assets/extensions/` and load automatically:

| Plugin | What it does |
|--------|--------------|
| `shop.js` | In-app Shop page: switch themes live, filter categories, toggle plugins. |
| `adblock.js` | Shuts down Spotify's ad managers, skips any ad that reaches the player, and hides ad surfaces. |

### Ad Blocker

It reaches Spotify's own ad engine through the platform object on the React
tree, so ads are stopped rather than just silenced:

- shuts down the audio, in-stream and leaderboard ad managers and flips the
  engine's `ad_enabled` gate to false;
- a watchdog re-asserts that whenever Spotify turns ads back on;
- empties Spotify's pre-fetched ad inventory: ads are queued in slots before
  they play, and disabling the managers alone does not remove them. The
  blocker clears the stream, preroll and display slots and wipes any new ad the
  moment it lands;
- if an ad still reaches the player, the ad engine's own skip is used first,
  with a player skip as fallback;
- hides home ad shelves, banners, sponsored cards, video-ad containers and the
  right-hand **Advertisement** panel, including surfaces rendered after
  navigation;
- mutes only for a real ad in the player, never for a banner or side panel, so
  normal music is not silenced. The exact pre-mute volume is remembered and
  restored, so even if Spotify is closed mid-ad, the next launch comes back at
  your normal volume instead of staying silent.

No network or account changes: it only uses the client's own ad controls.

---

## The Shop

`shop.js` adds a **Shop** button in Spotify's top bar, right next to **Home**
(falls back to a floating button if the bar isn't found). Clicking it opens a
full **Shop page** over the main content area — same place Home lives — with:

- **Themes** — a preview card per staged theme (using the theme's own accent and
  background colours), with a **Use** button. Animated themes show a moving
  preview and a **moves** tag. Switching is live (no reload) and remembered
  across restarts.
- **Motion switch** in the footer turns theme animation on or off; the choice is
  remembered.
- **Plugins** — a card per plugin with a toggle. Every plugin starts **off** on a
  fresh install; switch on what you want, then reload. Toggling saves the choice
  and shows a **Reload** button; click it to reload the UI, and each plugin is
  skipped at startup if it's off. The Shop itself is built-in and can't be
  disabled.

Close the page with **←**, **×**, **Esc**, or by clicking anywhere else. The
catalog is generated at `apply` time from whatever is in `assets/themes/` and
`assets/extensions/`, so anything you drop in shows up in the Shop.

---

## Adding a theme

Bundled themes (38):

| Theme | Look |
| --- | --- |
| `default` | Spotify's original look — fresh installs start here |
| `violet` | Soft violet, the spicekit classic |
| `midnight` | Deep blue night with cyan light |
| `nord` | Cool, calm arctic blues |
| `aurora` | Drifting polar teal and violet, glowing play control |
| `neon` | Scrolling synthwave grid, magenta/cyan glow |
| `sakura` | Falling blossom petals, soft rose light |
| `ember` | Warm firelight with rising embers |
| `emerald` | Forest mist and drifting fireflies |
| `tokyo` | Night-city indigo with falling pink Japanese leaves |
| `catppuccin` | Mocha pastels, gentle and warm |
| `sunset` | Amber and rose light on a dusky horizon |
| `ocean` | Slow blue swells and cyan light |
| `galaxy` | Starfield drifting through nebula light |
| `matrix` | Green scanlines and terminal rain |
| `vaporwave` | Pink horizon and a cyan retro grid |
| `cyberpunk` | Yellow and cyan neon scanlines |
| `lavender` | Soft violet light that breathes |
| `noir` | Black glass, falling stars and a round spinning cover |
| `copper` | Warm bronze with cool patina |
| `royal` | Violet drapery and drifting gold dust |
| `candy` | Pastel bubbles floating upward |
| `volcanic` | Molten orange glow under charred crust |
| `arctic` | Pale ice light and falling snow |
| `desert` | Sandstone heat shimmer and golden haze |
| `rainforest` | Green rain and broad leaves falling through wet foliage |
| `bloodmoon` | A red moon through drifting ash |
| `holographic` | Iridescent spectrum on dark glass |
| `coffee` | Caramel crema over roasted brown |
| `grape` | Violet and cyan orbs in the dark |
| `steel` | Brushed metal light in a midnight workshop |
| `snowfall` | Snow over the app, round spinning cover, floating glass player |
| `blizzard` | Heavy fast snow, icy glass, spinning cover |
| `vinyl` | Warm record player, spinning cover with vinyl rings, dust motes |
| `disco` | Mirrorball beams, fast-spinning cover, rounded club panels |
| `aquarium` | Bubbles rising through blue glass, spinning cover |
| `zen` | Calm light, floating rounded panels, very slow-spinning cover |
| `tribal-chief` | Bloodline look: near-black panels, Roman Reigns portrait printed on the Library panel, engraved tribal band, crimson header streaks and a red player wave |

Every theme now has its own layout and motion, not just a different palette.
The full player — smart shuffle, previous, play-pause, next, repeat, plus seek,
times, volume, mute and the lyrics / queue / devices / miniplayer / full-screen
buttons — moves into the Now Playing view and changes place per theme: above the
artwork, tucked underneath it, as a tall side column, floating over it, centred,
in a two-row grid, or as a curved arc. While that view is open the bottom bar is
hidden completely; close it and the full bar comes back, so you always have a
player.

The artwork treatment and background motion change too: spinning records with
vinyl rings or orbit rings, slow breathing, tilting and floating covers, diamond
and hex crops, polaroid frames, mirrorball bloom, hue drift, plus rain, embers,
bubbles, petals, stars, city bars, contour lines, steam, aurora ribbons,
scanlines, grids, drifting dust and fireflies. `noir` adds a slow four-point
starfall over the whole app, `tokyo` drops pink Japanese leaves, and
`rainforest` drops broad green leaves through its rain. Only the winter themes
add a full-window snow layer — `snowfall` and `arctic` light, `blizzard` heavy —
which keeps falling over the app without blocking clicks. Every falling layer
ignores clicks.

Motion is on by default (even if the OS asks for reduced motion, because it is
part of the theme); switch it off with **Motion off** in the Shop footer.

Themes opt into the extras with two custom properties:

```css
--spicekit-deck: 1;   /* move the whole player into the Now Playing view */
--spicekit-snow: 1;   /* 0 = off, 1 = light snow, 2 = heavy blizzard */
--spicekit-stars: 1;  /* 0 = off, 1 = slow falling stars */
--spicekit-leaves: 1; /* 0 = off, 1 = falling leaves */
--spicekit-leaf: #ffb7d5;   /* leaf colour */
--spicekit-leaf-2: #ff7eb6; /* alternate leaf colour */
```

Drop a `.css` file into `assets/themes/` and apply with `--theme <filename>`:

```bash
node bin/spicekit.js apply --theme nord
```

Themes override Spotify's CSS custom properties (`--background-base`,
`--text-base`, `--essential-bright-accent`, …). See `assets/themes/violet.css`.

---

## Tribal Chief (Bloodline)

The **Tribal Chief** theme ships in two interchangeable forms that share the
same styling:

- **spicekit theme** — `assets/themes/tribal-chief.css` plus the decorative
  player-wave module in `assets/runtime/inject.js`. Pick it in the in-app Shop,
  or run `node bin/spicekit.js apply --theme tribal-chief` (then restart
  Spotify).
- **Standalone Spicetify theme** — the ready-to-install ZIP
  `.zip/TribalChief-Spotify-Node18.zip` (version 1.1.4), with editable source
  and an Italian README inside (`TribalChief/README.md`).

What the theme changes: off-white text on near-black panels, a printed Roman
Reigns portrait on the Library panel (with the library rows scrolling over it),
an engraved tribal band in the main panel, crimson streaks across the top bar,
a warm near-black player bar, neutral charcoal chips, and a decorative red
player wave (left and right clusters plus a small echo above the volume slider).
The 0.26.2 polish keeps the progress slider (charcoal remainder, white-hot
core with pink edges and red glow, matching handle), the transport button sizes
and spacing, and right-side icon spacing and brightness, while restoring
Spotify's native volume slider and removing the decorative echo above it; the
volume slider keeps its native shape and white knob, with the active fill
coloured theme red instead of Spotify green. The 0.26.1 release restored the
native volume bar; 0.26.0 introduced the slider and icon polish; 0.25.0 matched
the wave silhouettes, reflections and glow and the portrait ember/smoke
lighting closer to the reference layout.
No screenshot or external artwork is shipped: the portrait, tribal band, smoke
and streaks are all embedded assets.

**Setup (spicekit path, click by click)**

1. Double-click `install.ps1` or run the one-liner from *Install & use* in
   PowerShell. Spotify closes, gets patched, and reopens.
2. Click **Shop** in Spotify's top bar, find **Tribal Chief**, press **Use**.
3. If anything looks off, close Spotify fully (tray icon → Quit) and reopen it.

**Setup (standalone ZIP, Spicetify path)**

1. Install Spotify Desktop, Spicetify and Node.js 18+ (see
   `TribalChief/README.md` in the ZIP, in Italian).
2. Extract the ZIP, open PowerShell in the folder that contains `package.json`
   (the outer `TribalChief` folder, not the inner one) and run
   `node install.cjs`.
3. Restart Spotify. The Italian README covers the manual install and the
   `theme.js` requirement.

To update an existing standalone install, quit Spotify fully, extract the new
ZIP into a fresh folder and run `node install.cjs` again from the outer folder;
your theme choice and the saved config backup are kept.

**Rollback**

- spicekit: run `spicekit restore` (or `spicekit uninstall`) to return to stock
  Spotify, or switch to **default** in the Shop.
- Standalone: `spicetify restore`, or restore the theme settings saved in
  `%APPDATA%\spicetify\tribal-chief-config-before.ini` and re-run
  `spicetify apply`.

**Notes and limits**

- **Language** — the look adapts to Spotify's own UI language. The reference
  screenshot is Italian; on an English client labels stay English (for example
  "Your Library", "Create", "What do you want to play?").
- **Panel widths** — the left Library panel and right Now Playing panel are
  resizable natively. The theme follows the widths Spotify gives it; drag the
  panel edge to adjust. No fixed screen coordinates or global scaling are used,
  and native resizers keep working.
- **Wave** — the red wave is decorative and does not analyse audio. It shows a
  static paused frame, animates only while music is playing, pauses in hidden
  tabs and respects reduced-motion settings. Canvas observers are cleaned up
  when the player bar is rebuilt.
- **Content** — playlists, covers, artists and the right-hand panel contents
  come from your Spotify account; they cannot be made to match the reference.
- **Verification** — layout and styling were checked on Spotify Desktop at
  1672×941 and 1720×1040. This is a close recreation, not a pixel-perfect copy.
- **Editing the theme** — edit `assets/runtime/inject.js` for the wave, then
  rebuild the standalone copy (Node 18+):

```bash
# from the unpacked TribalChief folder (outer folder with package.json)
node build.cjs      # recompiles TribalChief/user.css from style.template.css + assets
```

Keep `style.template.css` and the live `assets/themes/tribal-chief.css` in
sync, and keep `TribalChief/theme.js`'s wave block in sync with the wave code
in `assets/runtime/inject.js`, then re-run the installer and
`spicetify apply`.

## Adding a plugin

Drop a `.js` file into `assets/extensions/`. It runs after `inject.js`, so
`window.SpiceKit` is available.

```js
(function () {
  const api = window.SpiceKit;
  if (!api) return;
  api.onReady(() => {
    api.toast('hello from my plugin');
  });
})();
```

---

## Runtime API (`window.SpiceKit`)

```js
SpiceKit.version                 // "0.26.2"
SpiceKit.catalog                 // { activeTheme, themes[], extensions[] }

// lifecycle
SpiceKit.ready                   // boolean
SpiceKit.onReady(fn)             // runs once the shell is up (or now)

// themes / plugins (used by the Shop)
SpiceKit.setTheme(id)            // switch live theme + persist -> boolean
SpiceKit.pluginEnabled(file)     // boolean; plugins gate on this at startup
SpiceKit.isPluginEnabled(ext)    // catalog entry -> boolean

// ui
SpiceKit.toast(text, ms)         // transient corner message

// track info
SpiceKit.nowPlaying()            // { title, artist, raw } | null
SpiceKit.currentTrack()          // raw title string | null
SpiceKit.onTrackChange(fn)       // fn({title,artist,raw}); returns unsubscribe

// player control (best-effort, DOM-driven)
SpiceKit.player.playPause()      // -> boolean (clicked ok)
SpiceKit.player.play()
SpiceKit.player.pause()
SpiceKit.player.next()
SpiceKit.player.prev()
SpiceKit.player.shuffle()
SpiceKit.player.repeat()
SpiceKit.player.like()
SpiceKit.player.seekTo(seconds)
SpiceKit.player.seekBy(deltaSeconds)
SpiceKit.player.setVolume(0..1)
SpiceKit.player.getVolume()      // 0..1 | null
SpiceKit.player.isPlaying()      // true | false | null

// persisted settings (localStorage, namespaced)
SpiceKit.settings.get(key, def)
SpiceKit.settings.set(key, value)
SpiceKit.settings.remove(key)
```

Player control clicks Spotify's own transport buttons via `data-testid`
selectors, so it survives most UI changes but can break on a redesign. Volume
and seek are slider clicks — treat them as best-effort.

---

## Gotchas

- **Client updates reset the patch.** Spotify replaces the bundle on update.
  `apply` detects a changed bundle, refreshes its backup from the new pristine
  copy, and re-injects — just run `apply` again. `--readonly` discourages the
  update from overwriting it.
- **Layout varies by build.** Auto-detects spa/folder/nested-spa. If `apply`
  says no HTML entry point, run `status` and inspect the bundle.
- **Running it as Administrator is fine now.** Spotify lives in the signed-in
  user's profile, and an elevated window can belong to another Windows account.
  The installer resolves the profile that actually owns Spotify, installs there,
  patches that copy, and starts Spotify unelevated (via Explorer). `spicekit
  status` shows which Windows user was used. A normal, non-elevated window is
  still the simplest path.
- **Microsoft Store Spotify works too.** Its UI bundle lives inside the app
  package (`Program Files\WindowsApps\SpotifyAB.SpotifyMusic_...\Apps`), which
  is read-only for normal processes. spicekit finds the package with
  `Get-AppxPackage`, takes ownership of `xpui.spa` when running as
  Administrator, and launches Spotify through its Store app entry. A Store app
  update can replace the bundle, so re-run the installer (or
  `spicekit reinstall` from an Administrator PowerShell) afterwards. The
  classic download from spotify.com is still the simplest option.
- **Deep player control** (queue, exact playback state) needs hooks into
  Spotify's internal module system, which changes constantly. v0.3 stays on the
  stable DOM/CSS surface on purpose.
