/*
 * spicekit runtime
 * Runs inside Spotify's UI page and exposes a small, stable surface under
 * window.SpiceKit so extensions/plugins don't have to touch Spotify internals.
 *
 * Plugins are injected as normal deferred <script> tags by the patcher, and each
 * one checks SpiceKit.pluginEnabled() before doing anything. The Shop flips that
 * flag in localStorage; a reload then honours it.
 */
(function () {
  'use strict';

  if (window.SpiceKit) return;

  const BASE = 'spicekit/';
  const catalog = window.__spicekitCatalog || null;

  /* ---------- base styles ---------- */
  function ensureBaseStyles() {
    if (document.getElementById('spicekit-base-style')) return;
    const el = document.createElement('style');
    el.id = 'spicekit-base-style';
    el.textContent = [
      '.spicekit-toast{position:fixed;right:20px;bottom:96px;z-index:2147483000;max-width:340px;',
      'padding:12px 16px;border-radius:10px;background:rgba(20,20,28,.96);color:#ececf5;',
      'font:500 13px/1.4 system-ui,"Segoe UI",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45);',
      'border:1px solid rgba(124,92,255,.35);opacity:0;transform:translateY(12px);',
      'transition:opacity .25s ease,transform .25s ease;pointer-events:none}',
      '.spicekit-toast-in{opacity:1;transform:translateY(0)}',
      /* Transport deck under the big cover in the Now Playing view. */
      '#spicekit-deck{display:none;box-sizing:border-box;align-items:center;justify-content:center;',
      'gap:12px;padding:2px 0 0;width:100%}',
      '#spicekit-deck .sk-deck-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;',
      'width:40px;height:40px;padding:0;border-radius:999px;border:1px solid rgba(255,255,255,.16);',
      'background:rgba(255,255,255,.06);color:var(--text-base,#f5f5f7);cursor:pointer;',
      'transition:transform .18s ease,background .18s ease,color .18s ease,box-shadow .18s ease}',
      '#spicekit-deck .sk-deck-btn:hover{transform:scale(1.08);background:rgba(255,255,255,.14);',
      'color:var(--spicekit-accent,#7c5cff);border-color:rgba(255,255,255,.3)}',
      '#spicekit-deck .sk-deck-btn:active{transform:scale(.95)}',
      '#spicekit-deck .sk-deck-btn.is-on{color:var(--spicekit-accent,#7c5cff);border-color:currentColor;',
      'background:rgba(255,255,255,.13)}',
      '#spicekit-deck [data-act="repeat"][data-mode="one"]::after{content:"1";position:absolute;',
      'right:6px;bottom:4px;font:700 9px/1 system-ui,"Segoe UI",sans-serif}',
      '#spicekit-deck .sk-deck-btn svg{display:block;pointer-events:none}',
      '#spicekit-deck .sk-deck-main{width:52px;height:52px;border-color:rgba(255,255,255,.2);',
      'background:linear-gradient(135deg,var(--spicekit-accent,#7c5cff),var(--spicekit-accent-2,#5ce1ff));',
      'color:#0b0b10;box-shadow:0 8px 24px rgba(0,0,0,.45)}',
      '#spicekit-deck .sk-deck-main:hover{transform:scale(1.06);color:#0b0b10;',
      'box-shadow:0 10px 30px rgba(0,0,0,.5)}',
      /* Full player strip under the deck: progress, volume and the bar's icons. */
      '#spicekit-player{display:none;box-sizing:border-box;flex-direction:column;gap:8px;',
      'padding:2px 0 0;width:100%}',
      '#spicekit-player .sk-row{display:flex;align-items:center;gap:10px}',
      '#spicekit-player .sk-time{font:600 11px/1 system-ui,"Segoe UI",sans-serif;',
      'color:rgba(255,255,255,.68);min-width:32px;font-variant-numeric:tabular-nums}',
      '#spicekit-player .sk-time.sk-end{text-align:right}',
      '#spicekit-player .sk-track{position:relative;flex:1;height:16px;display:flex;align-items:center;',
      'cursor:pointer;touch-action:none}',
      '#spicekit-player .sk-groove{position:relative;width:100%;height:4px;border-radius:999px;',
      'background:rgba(255,255,255,.18)}',
      '#spicekit-player .sk-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;width:0;',
      'background:var(--spicekit-accent,#7c5cff);transition:width .5s linear}',
      '#spicekit-player .sk-knob{position:absolute;top:50%;left:0;width:10px;height:10px;margin-left:-5px;',
      'border-radius:50%;background:#fff;transform:translateY(-50%);opacity:0;pointer-events:none;',
      'transition:opacity .15s ease;box-shadow:0 1px 6px rgba(0,0,0,.55)}',
      '#spicekit-player .sk-track:hover .sk-knob,#spicekit-player .sk-track.is-down .sk-knob{opacity:1}',
      '#spicekit-player .sk-track:hover .sk-fill{filter:brightness(1.3)}',
      '#spicekit-player .sk-mini{display:inline-flex;align-items:center;justify-content:center;width:30px;',
      'height:30px;padding:0;border:0;border-radius:8px;background:transparent;color:rgba(255,255,255,.82);',
      'cursor:pointer;transition:background .15s ease,color .15s ease}',
      '#spicekit-player .sk-mini:hover{background:rgba(255,255,255,.12);color:#fff}',
      '#spicekit-player .sk-mini svg{display:block;pointer-events:none;width:16px;height:16px}',
      '#spicekit-player .sk-vol{position:relative;width:96px;height:16px;display:flex;align-items:center;',
      'cursor:pointer;touch-action:none}',
      '#spicekit-player .sk-vol .sk-groove{height:3px;background:rgba(255,255,255,.26)}',
      '#spicekit-player .sk-vol .sk-fill{background:rgba(255,255,255,.95);transition:width .12s linear}',
      '#spicekit-player .sk-extra{display:flex;align-items:center;gap:1px;margin-left:auto}',
      '#spicekit-player .sk-sep{width:1px;height:16px;background:rgba(255,255,255,.14);margin:0 4px}',
      /* The panel is now the whole player, so the bottom bar gets out of the way. */
      'html.spicekit-deck-on [data-testid="now-playing-bar"]{display:none !important}',
      /* Winter snow: a fixed layer on top of the UI that never eats a click. */
      '#spicekit-snow{position:fixed;inset:0;pointer-events:none;overflow:hidden;',
      'z-index:2147482000;display:none}',
      '#spicekit-snow i{position:absolute;left:-20%;top:-45%;width:140%;height:190%;',
      'display:block;background-repeat:repeat}',
      '#spicekit-snow i:nth-child(1){background-image:radial-gradient(circle,rgba(255,255,255,.95) 0 1.3px,transparent 2px);',
      'background-size:170px 170px;opacity:.85;animation:sk-snow-a 10s linear infinite}',
      '#spicekit-snow i:nth-child(2){background-image:radial-gradient(circle,rgba(255,255,255,.72) 0 2px,transparent 2.9px);',
      'background-size:290px 290px;opacity:.7;animation:sk-snow-b 12s linear infinite}',
      '#spicekit-snow i:nth-child(3){background-image:radial-gradient(circle,rgba(255,255,255,.5) 0 3px,transparent 4.2px);',
      'background-size:430px 430px;opacity:.55;animation:sk-snow-c 14s linear infinite}',
      '#spicekit-snow[data-heavy="1"] i{transform:rotate(7deg) scale(1.12)}',
      '#spicekit-snow[data-heavy="1"] i:nth-child(1){animation-duration:4s}',
      '#spicekit-snow[data-heavy="1"] i:nth-child(2){animation-duration:4.6s}',
      '#spicekit-snow[data-heavy="1"] i:nth-child(3){animation-duration:5.4s}',
      '@keyframes sk-snow-a{from{background-position:0 0}to{background-position:0 170px}}',
      '@keyframes sk-snow-b{from{background-position:0 0}to{background-position:0 290px}}',
      '@keyframes sk-snow-c{from{background-position:0 0}to{background-position:0 430px}}',
      /* Noir starfall: drifting star dust plus a handful of four-point stars. */
      '#spicekit-stars{position:fixed;inset:0;pointer-events:none;overflow:hidden;',
      'z-index:2147482000;display:none}',
      '#spicekit-stars i{position:absolute;left:-20%;top:-55%;width:140%;height:210%;',
      'display:block;background-repeat:repeat}',
      '#spicekit-stars i:nth-child(1){background-image:radial-gradient(circle,rgba(255,255,255,.95) 0 1.2px,transparent 2px);',
      'background-size:170px 170px;opacity:.9;animation:sk-stars-a 18s linear infinite}',
      '#spicekit-stars i:nth-child(2){background-image:radial-gradient(circle,rgba(255,255,255,.8) 0 1.8px,transparent 2.8px),',
      'radial-gradient(circle,rgba(255,255,255,.45) 0 1px,transparent 1.7px);',
      'background-size:300px 300px,190px 190px;background-position:0 0,60px 90px;opacity:.8;',
      'animation:sk-stars-b 24s linear infinite}',
      '#spicekit-stars i:nth-child(3){background-image:radial-gradient(circle,rgba(255,255,255,.62) 0 2.6px,transparent 3.8px);',
      'background-size:440px 440px;opacity:.55;animation:sk-stars-c 32s linear infinite}',
      '#spicekit-stars b{position:absolute;top:-10vh;display:block;background:#fff;',
      'clip-path:polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%);',
      'filter:drop-shadow(0 0 4px rgba(255,255,255,.75));',
      'animation-name:sk-star-fall;animation-timing-function:linear;animation-iteration-count:infinite}',
      '@keyframes sk-stars-a{from{background-position:0 0}to{background-position:36px 170px}}',
      '@keyframes sk-stars-b{from{background-position:0 0,60px 90px}to{background-position:82px 300px,150px 280px}}',
      '@keyframes sk-stars-c{from{background-position:0 0}to{background-position:130px 440px}}',
      '@keyframes sk-star-fall{0%{transform:translate3d(0,-12vh,0) rotate(0deg);opacity:0}',
      '8%{opacity:.9}88%{opacity:.9}100%{transform:translate3d(-44px,112vh,0) rotate(180deg);opacity:0}}',
      /* Leaf fall: Japanese pink petals for tokyo, broad green leaves for rainforest. */
      '#spicekit-leaves{position:fixed;inset:0;pointer-events:none;overflow:hidden;',
      'z-index:2147482000;display:none}',
      '#spicekit-leaves b{position:absolute;top:-14vh;display:block;',
      'background:var(--spicekit-leaf,#a7f3d0);border-radius:100% 0 100% 0;',
      'box-shadow:inset -2px -2px 4px rgba(0,0,0,.16);',
      'filter:drop-shadow(0 2px 5px rgba(0,0,0,.28));',
      'animation-name:sk-leaf-fall;animation-timing-function:linear;animation-iteration-count:infinite;',
      'will-change:transform}',
      '#spicekit-leaves b::after{content:"";position:absolute;left:48%;top:7%;bottom:7%;',
      'width:1px;background:rgba(0,0,0,.18);transform:rotate(44deg);border-radius:1px}',
      '@keyframes sk-leaf-fall{0%{transform:translate3d(0,-14vh,0) rotate(0deg) scaleX(1);opacity:0}',
      '8%{opacity:.95}26%{transform:translate3d(16px,18vh,0) rotate(70deg) scaleX(1)}',
      '50%{transform:translate3d(-12px,48vh,0) rotate(160deg) scaleX(-1)}',
      '74%{transform:translate3d(20px,78vh,0) rotate(250deg) scaleX(1)}',
      '92%{opacity:.95}100%{transform:translate3d(-20px,112vh,0) rotate(360deg) scaleX(-1);opacity:0}}',
      /* Update gate: shown when this build is older than the published release. */
      '#spicekit-update{position:fixed;left:8px;top:64px;width:calc(100vw - 16px);height:calc(100vh - 160px);',
      'z-index:2147482500;display:flex;align-items:center;justify-content:center;border-radius:10px;',
      'color:#ececf5;font:14px/1.5 system-ui,"Segoe UI",sans-serif;background:rgba(8,8,12,.74);',
      'backdrop-filter:blur(6px)}',
      '#spicekit-update .sk-up-card{width:min(520px,calc(100% - 32px));padding:30px 34px;border-radius:16px;',
      'background:linear-gradient(180deg,#1d1d29,#121219);border:1px solid rgba(124,92,255,.38);',
      'box-shadow:0 24px 70px rgba(0,0,0,.65);text-align:center}',
      '#spicekit-update .sk-up-kicker{display:inline-block;padding:5px 10px;border-radius:999px;',
      'font:800 10px/1 system-ui,"Segoe UI",sans-serif;letter-spacing:.12em;text-transform:uppercase;',
      'color:#fff;background:#7c5cff}',
      '#spicekit-update h1{margin:14px 0 6px;font-size:26px;letter-spacing:-.02em;font-weight:800}',
      '#spicekit-update p{margin:8px 0;color:#b9b9cc}',
      '#spicekit-update .sk-up-ver{color:#fff;font-variant-numeric:tabular-nums}',
      '#spicekit-update .sk-up-row{display:flex;justify-content:center;align-items:center;gap:8px;margin:14px 0}',
      '#spicekit-update code{font:600 14px/1 ui-monospace,Consolas,monospace;color:#e9e4ff;',
      'background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.12);padding:11px 14px;border-radius:8px}',
      '#spicekit-update button{all:unset;box-sizing:border-box;cursor:pointer;padding:10px 16px;',
      'border-radius:999px;background:rgba(255,255,255,.1);color:#ececf5;font-weight:700;font-size:12px}',
      '#spicekit-update button:hover{background:rgba(255,255,255,.18)}',
      '#spicekit-update button[disabled]{opacity:.6;cursor:default}',
      '#spicekit-update .sk-up-retry{background:#7c5cff;color:#fff;margin-top:6px}',
      '#spicekit-update .sk-up-retry:hover{background:#7c5cff;filter:brightness(1.12)}',
      '#spicekit-update .sk-up-fine{margin-top:14px;font-size:11px;color:#85859b}',
      '#spicekit-update .sk-up-fine code{font-size:11px;padding:2px 5px;border-radius:4px}',
    ].join('');
    (document.head || document.documentElement).appendChild(el);
  }

  /* ---------- helpers ---------- */
  function q(sel) {
    try {
      return document.querySelector(sel);
    } catch {
      return null;
    }
  }

  function clickAny(sels) {
    const list = Array.isArray(sels) ? sels : [sels];
    for (const sel of list) {
      const el = q(sel);
      if (el) {
        try {
          el.click();
          return true;
        } catch {
          /* keep trying */
        }
      }
    }
    return false;
  }

  function clickAtRatio(bar, ratio) {
    if (!bar) return false;
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return false;
    const x = rect.left + rect.width * Math.max(0, Math.min(1, ratio));
    const y = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window };
    try {
      if (typeof PointerEvent === 'function') {
        bar.dispatchEvent(new PointerEvent('pointerdown', opts));
      }
      bar.dispatchEvent(new MouseEvent('mousedown', opts));
      if (typeof PointerEvent === 'function') {
        bar.dispatchEvent(new PointerEvent('pointerup', opts));
      }
      bar.dispatchEvent(new MouseEvent('mouseup', opts));
      bar.dispatchEvent(new MouseEvent('click', opts));
      return true;
    } catch {
      return false;
    }
  }

  /* ---------- selectors (tolerant across versions) ---------- */
  const SEL = {
    playPause: [
      '[data-testid="control-button-playpause"]',
      '[data-testid="control-button-pause"]',
      '[data-testid="control-button-play"]',
    ],
    next: ['[data-testid="control-button-skip-forward"]'],
    prev: ['[data-testid="control-button-skip-back"]'],
    shuffle: ['[data-testid="control-button-shuffle"]'],
    repeat: ['[data-testid="control-button-repeat"]'],
    like: ['[data-testid="now-playing-widget"] [data-testid="add-button"]', '[data-testid="add-button"]'],
    progress: ['[data-testid="playback-progressbar"]', '[data-testid="progress-bar"]'],
    volume: ['[data-testid="volume-bar"]'],
  };

  const api = {};
  const readyCallbacks = [];
  const trackSubs = new Set();
  let isReady = false;
  let lastRaw = null;
  let trackTimer = null;

  api.version = '0.23.2';
  api.catalog = catalog;

  /* ---------- toast ---------- */
  api.toast = function (text, ms) {
    ensureBaseStyles();
    const el = document.createElement('div');
    el.className = 'spicekit-toast';
    el.textContent = String(text);
    (document.body || document.documentElement).appendChild(el);
    requestAnimationFrame(() => el.classList.add('spicekit-toast-in'));
    const life = typeof ms === 'number' ? ms : 2500;
    setTimeout(() => {
      el.classList.remove('spicekit-toast-in');
      setTimeout(() => el.remove(), 300);
    }, life);
  };

  /* ---------- ready ---------- */
  api.onReady = function (cb) {
    if (typeof cb !== 'function') return;
    if (isReady) cb(api);
    else readyCallbacks.push(cb);
  };

  /* ---------- track info ---------- */
  api.nowPlaying = function () {
    const raw = (document.title || '').trim();
    if (!raw || raw.toLowerCase() === 'spotify') return null;
    let sep = null;
    if (raw.includes(' \u2022 ')) sep = ' \u2022 ';
    else if (raw.includes(' - ')) sep = ' - ';
    if (!sep) return { title: raw, artist: null, raw };
    const parts = raw.split(sep);
    return { title: parts[0].trim(), artist: parts.slice(1).join(sep).trim(), raw };
  };

  api.currentTrack = function () {
    const np = api.nowPlaying();
    return np ? np.raw : null;
  };

  function tickTrack() {
    const np = api.nowPlaying();
    const raw = np ? np.raw : null;
    if (raw === lastRaw) return;
    lastRaw = raw;
    for (const cb of trackSubs) {
      try {
        cb(np);
      } catch (err) {
        console.error('[spicekit] track handler error:', err);
      }
    }
  }

  api.onTrackChange = function (cb) {
    if (typeof cb !== 'function') return function () {};
    trackSubs.add(cb);
    if (!trackTimer) {
      tickTrack();
      trackTimer = setInterval(tickTrack, 2000);
    }
    const np = api.nowPlaying();
    if (np) {
      try {
        cb(np);
      } catch (err) {
        console.error('[spicekit] track handler error:', err);
      }
    }
    return function () {
      trackSubs.delete(cb);
    };
  };

  /* ---------- settings ---------- */
  const NS = 'spicekit:';
  api.settings = {
    get(key, def) {
      try {
        const v = localStorage.getItem(NS + key);
        return v == null ? def : JSON.parse(v);
      } catch {
        return def;
      }
    },
    set(key, val) {
      try {
        localStorage.setItem(NS + key, JSON.stringify(val));
      } catch {
        /* storage may be unavailable */
      }
    },
    remove(key) {
      try {
        localStorage.removeItem(NS + key);
      } catch {
        /* ignore */
      }
    },
  };

  /* ---------- update gate ---------- */
  // Releases can require the previous build to stop working: on launch the
  // runtime compares itself with the published version and pauses spicekit
  // until the user runs `spicekit update`.
  //
  // The repo comes from install.json (staged into the catalog), so installs
  // from a one-liner check automatically. Local/manual installs have no repo
  // and skip the online lookup.
  const UPDATE_REPO =
    catalog && typeof catalog.repo === 'string' ? catalog.repo : '';

  function versionParts(v) {
    return String(v || '')
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map(function (n) {
        return parseInt(n, 10) || 0;
      });
  }

  function compareVersions(a, b) {
    const x = versionParts(a);
    const y = versionParts(b);
    for (let i = 0; i < 3; i++) {
      const xa = x[i] || 0;
      const ya = y[i] || 0;
      if (xa !== ya) return xa > ya ? 1 : -1;
    }
    return 0;
  }

  api.updateRequired = false;
  api.latestVersion = null;

  // Honour the last successful check immediately, before any plugin starts.
  (function bootUpdateState() {
    const cached = api.settings.get('latest', null);
    if (cached && typeof cached.version === 'string' && compareVersions(cached.version, api.version) > 0) {
      api.latestVersion = cached.version;
      api.updateRequired = true;
    }
  })();

  function updateSource() {
    const override = api.settings.get('updateUrl', '');
    if (override) return override;
    return UPDATE_REPO
      ? 'https://raw.githubusercontent.com/' + UPDATE_REPO + '/main/package.json'
      : '';
  }

  function copyText(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function lockForUpdate() {
    document.documentElement.classList.add('spicekit-update-required');
    // Drop the live theme so the app visibly returns to plain Spotify.
    const links = document.querySelectorAll(
      'link[data-spicekit-theme], link[href="spicekit/theme.css"], link[href$="/spicekit/theme.css"]'
    );
    for (const link of links) link.remove();
    document.documentElement.classList.remove('spicekit-deck-on');
    const deck = document.getElementById('spicekit-deck');
    if (deck) deck.style.display = 'none';
    const shopBtn = document.getElementById('spicekit-shop-btn');
    if (shopBtn) shopBtn.style.display = 'none';
    const shop = document.getElementById('spicekit-shop');
    if (shop) shop.classList.remove('open');
    syncFx();
    showUpdateScreen();
  }

  function showUpdateScreen() {
    ensureBaseStyles();
    const existing = document.getElementById('spicekit-update');
    if (existing) {
      const slot = existing.querySelector('.sk-up-latest');
      if (slot && api.latestVersion) slot.textContent = api.latestVersion;
      return;
    }
    const el = document.createElement('div');
    el.id = 'spicekit-update';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-label', 'spicekit update required');
    el.innerHTML = [
      '<div class="sk-up-card">',
      '<span class="sk-up-kicker">Update required</span>',
      '<h1>spicekit is paused</h1>',
      '<p>This build is <b class="sk-up-ver">' + api.version + '</b> - latest is <b class="sk-up-ver sk-up-latest">' +
        (api.latestVersion || 'newer') + '</b>.</p>',
      '<p>Open PowerShell and run:</p>',
      '<div class="sk-up-row"><code>spicekit update</code>',
      '<button type="button" data-up="copy">Copy</button></div>',
      '<button type="button" class="sk-up-retry" data-up="retry">I updated - check again</button>',
      '<p class="sk-up-fine">Spotify still plays music. Themes, plugins and the Shop stay off until spicekit is updated. If updating will not work, run <code>spicekit restore</code> to go back to plain Spotify.</p>',
      '</div>',
    ].join('');
    (document.body || document.documentElement).appendChild(el);
    el.addEventListener('click', function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-up]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-up');
      if (action === 'copy') {
        const ok = copyText('spicekit update');
        api.toast(ok ? 'Copied "spicekit update".' : 'Type: spicekit update');
      } else if (action === 'retry') {
        btn.disabled = true;
        btn.textContent = 'Checking...';
        checkForUpdates(true).then(function (stillRequired) {
          btn.disabled = false;
          btn.textContent = stillRequired ? 'Still outdated - update first' : 'Up to date - restarting...';
        });
      }
    });
  }

  async function checkForUpdates(manual) {
    const url = updateSource();
    if (!url) {
      if (manual) api.toast('No update source configured yet.');
      return false;
    }
    try {
      const res = await fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const latest = data && typeof data.version === 'string' ? data.version : null;
      if (!latest) throw new Error('no version');
      api.latestVersion = latest;
      api.settings.set('latest', { version: latest, at: Date.now() });
      const required = compareVersions(latest, api.version) > 0;
      if (required && !api.updateRequired) {
        api.updateRequired = true;
        lockForUpdate();
        api.toast('spicekit update required - run "spicekit update"', 6000);
      } else if (!required && api.updateRequired) {
        api.updateRequired = false;
        api.toast('spicekit is up to date again. Restarting...');
        setTimeout(function () {
          location.reload();
        }, 1200);
        return true;
      }
      if (manual) {
        api.toast(
          required
            ? 'Still on ' + api.version + ' - latest is ' + latest + '.'
            : 'You are up to date (' + api.version + ').'
        );
      }
      return required;
    } catch (err) {
      if (manual) api.toast('Could not check for updates. Are you online?');
      return api.updateRequired;
    }
  }

  // Exposed so the Shop and the update card can re-check on demand.
  api.checkForUpdates = function () {
    return checkForUpdates(true);
  };

  /* ---------- motion (theme animations) ---------- */
  // Theme motion is part of the look, so it defaults on even on systems that
  // ask for reduced motion; the Shop has a switch to turn it off.
  api.motionEnabled = function () {
    return api.settings.get('motion', true) !== false;
  };
  api.setMotion = function (on) {
    const enabled = Boolean(on);
    api.settings.set('motion', enabled);
    document.documentElement.classList.toggle('spicekit-motion', enabled);
    syncFx();
    return enabled;
  };
  document.documentElement.classList.toggle('spicekit-motion', api.motionEnabled());

  /* ---------- community membership ---------- */
  // `spicekit login` verifies Discord server membership and writes
  // membership.js next to this file. Plugins (everything except the Shop,
  // which shows the lock screen) require a valid check.
  const member = window.__spicekitMember || null;
  api.member = member;
  api.memberOk = function () {
    const m = api.member;
    if (!m || m.ok !== true) return false;
    if (m.guild !== '1560691424817586247') return false;
    if (m.validUntil && Date.now() > Date.parse(m.validUntil)) return false;
    return true;
  };

  /* ---------- plugin gating ---------- */
  // Plugins are opt-in: nothing runs until it's switched on in the Shop.
  // A fresh install has no saved map, so every plugin starts unchecked.
  api.pluginEnabled = function (file) {
    if (api.updateRequired) return false;
    const map = api.settings.get('plugins', {}) || {};
    return map[file] === true;
  };

  // Drop saved toggles for plugins that no longer ship, so old installs
  // don't carry dead keys like the removed built-ins.
  (function prunePlugins() {
    if (!catalog || !Array.isArray(catalog.extensions)) return;
    const map = api.settings.get('plugins', null);
    if (!map || typeof map !== 'object') return;
    const known = new Set(catalog.extensions.map((e) => e.file));
    let changed = false;
    for (const key of Object.keys(map)) {
      if (!known.has(key)) {
        delete map[key];
        changed = true;
      }
    }
    if (changed) api.settings.set('plugins', map);
  })();

  api.isPluginEnabled = function (ext) {
    if (!ext) return false;
    if (ext.core) return true;
    return api.pluginEnabled(ext.file);
  };

  /* ---------- volume helpers (real slider, not the wrapper) ---------- */
  function volumeSlider() {
    return q('[data-testid="volume-bar"] input[type="range"]');
  }

  function setRange(input, value) {
    const v = String(value);
    try {
      if (typeof HTMLInputElement !== 'undefined') {
        const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        if (desc && desc.set) desc.set.call(input, v);
        else input.value = v;
      } else {
        input.value = v;
      }
    } catch {
      input.value = v;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function writeSlider(input, ratio) {
    setRange(input, Math.max(0, Math.min(1, ratio)));
  }

  function muteButton() {
    return q('[data-testid="volume-bar-toggle-mute-button"]');
  }

  /* ---------- player control (DOM surface) ---------- */
  api.player = {
    isPlaying() {
      if (q('[data-testid="control-button-pause"]')) return true;
      if (q('[data-testid="control-button-play"]')) return false;
      const pp = q('[data-testid="control-button-playpause"]');
      if (pp) {
        const label = (pp.getAttribute('aria-label') || '').toLowerCase();
        if (label.includes('pause')) return true;
        if (label.includes('play')) return false;
      }
      return null;
    },
    playPause() {
      return clickAny(SEL.playPause);
    },
    play() {
      return api.player.isPlaying() === true ? true : clickAny(SEL.playPause);
    },
    pause() {
      return api.player.isPlaying() === false ? true : clickAny(SEL.playPause);
    },
    next() {
      return clickAny(SEL.next);
    },
    prev() {
      return clickAny(SEL.prev);
    },
    shuffle() {
      return clickAny(SEL.shuffle);
    },
    repeat() {
      return clickAny(SEL.repeat);
    },
    like() {
      return clickAny(SEL.like);
    },
    seekTo(seconds) {
      const bar = SEL.progress.map(q).find(Boolean);
      if (!bar) return false;
      const max = Number(bar.getAttribute('aria-valuemax')) || 100;
      return clickAtRatio(bar, max ? seconds / max : 0);
    },
    seekBy(delta) {
      const bar = SEL.progress.map(q).find(Boolean);
      if (!bar) return false;
      const now = Number(bar.getAttribute('aria-valuenow')) || 0;
      return api.player.seekTo(now + delta);
    },
    setVolume(ratio) {
      const input = volumeSlider();
      const v = Number(ratio);
      if (input && Number.isFinite(v)) {
        writeSlider(input, v);
        return true;
      }
      const bar = SEL.volume.map(q).find(Boolean);
      if (!bar) return false;
      return clickAtRatio(bar, ratio);
    },
    getVolume() {
      const input = volumeSlider();
      if (input) {
        const v = Number(input.value);
        if (Number.isFinite(v)) return v;
      }
      const bar = SEL.volume.map(q).find(Boolean);
      if (!bar) return null;
      const now = Number(bar.getAttribute('aria-valuenow'));
      const max = Number(bar.getAttribute('aria-valuemax')) || 1;
      return Number.isFinite(now) ? now / max : null;
    },
    isMuted() {
      const b = muteButton();
      if (b) return /unmute/i.test(b.getAttribute('aria-label') || '');
      return api.player.getVolume() === 0;
    },
    setMuted(muted) {
      const b = muteButton();
      if (b) {
        const now = /unmute/i.test(b.getAttribute('aria-label') || '');
        if (now !== !!muted) b.click();
        return true;
      }
      return muted ? api.player.setVolume(0) : api.player.setVolume(1);
    },
  };

  /* ---------- volume memory ---------- */
  // Spotify can come back muted after a restart â€” often because the ad blocker
  // silenced an ad right before the app closed. Remember the last real
  // listening level and put it back on startup instead of starting silent.
  const VOLUME_KEY = 'volume';
  let volumeTimer = null;
  let volumeHeld = false;

  // The Ad Blocker raises this while it mutes an ad, so the startup restore
  // never unmutes the ad it is trying to silence.
  api._volumeHold = function (on) {
    volumeHeld = !!on;
  };

  function rememberVolume() {
    if (volumeHeld) return;
    const ratio = api.player.getVolume();
    if (typeof ratio !== 'number' || ratio <= 0.001) return;
    if (api.player.isMuted()) return;
    api.settings.set(VOLUME_KEY, Math.round(ratio * 1000) / 1000);
  }

  function restoreVolume() {
    if (volumeHeld) return false;
    const saved = api.settings.get(VOLUME_KEY, null);
    if (typeof saved !== 'number' || saved <= 0.001) return true;

    const ratio = api.player.getVolume();
    if (ratio == null) return false; // slider not rendered yet

    const muted = api.player.isMuted();
    if (!muted && ratio > 0.001) return true; // already at a real level

    if (muted) api.player.setMuted(false);
    const now = api.player.getVolume();
    if (now == null || now <= 0.001) api.player.setVolume(saved);
    return true;
  }

  function startVolumeMemory() {
    rememberVolume();
    if (volumeTimer) return;
    volumeTimer = setInterval(rememberVolume, 5000);
    window.addEventListener('beforeunload', rememberVolume);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) rememberVolume();
    });
  }

  function bootVolume() {
    let tries = 0;
    (function attempt() {
      if (restoreVolume()) {
        startVolumeMemory();
        return;
      }
      if (++tries < 8) {
        setTimeout(attempt, 700);
      } else {
        startVolumeMemory();
      }
    })();
  }

  /* ---------- now playing deck + winter snow ---------- */
  // Themes opt in with custom properties:
  //   --spicekit-deck: 1     transport buttons under the big cover
  //   --spicekit-snow: 1|2   snowfall over the whole UI (2 = heavy)
  //   --spicekit-stars: 1    slow falling stars over the whole UI
  //   --spicekit-leaves: 1   falling leaves (colour from --spicekit-leaf)
  let fxSnowEl = null;
  let fxStarsEl = null;
  let fxLeavesEl = null;
  let fxDeckEl = null;
  let fxPlayerEl = null;
  let fxPlaying = null;

  function fxNumber(name) {
    try {
      const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      const n = parseFloat(raw);
      return Number.isFinite(n) ? n : 0;
    } catch {
      return 0;
    }
  }

  const DECK_PATHS = {
    prev: 'M4 2h1.8v12H4zM13.2 2.3a.6.6 0 0 0-.9-.5L5.9 7.1a1 1 0 0 0 0 1.7l6.4 5.3a.6.6 0 0 0 .9-.5z',
    next: 'M12 2h1.8v12H12zM2.8 2.3a.6.6 0 0 1 .9-.5l6.4 5.3a1 1 0 0 1 0 1.7L3.7 14a.6.6 0 0 1-.9-.5z',
    play: 'M3.5 2.4v11.2c0 .5.5.8.9.5l8.4-5.6a.6.6 0 0 0 0-1L4.4 1.9a.6.6 0 0 0-.9.5z',
    pause: 'M3.5 2h3v12h-3zM9.5 2h3v12h-3z',
    // Spotify's own glyphs: plain shuffle, smart-shuffle sparkle and repeat.
    smart: [
      'M2.6 2.8c.9 0 1.6.3 2.2.9l7.1 7.6c.3.3.7.5 1.2.5h.6l-.5-.5a.8.8 0 0 1 1.1-1.1l1.7 1.7-1.7 1.7a.8.8 0 0 1-1.1-1.1l.5-.5h-.6c-.9 0-1.7-.3-2.3-1L5.7 4.6a1.2 1.2 0 0 0-.9-.4H3.7V2.8z',
      'M12.8 2.4a.8.8 0 0 0-.8-.8H8.8v1.4h2.5l.4.4-1.2 1.3 1 1.1 1.7-1.8 1.2-1.2z',
      'M1.8 4.9c.4-.1.9-.1 1.4 0 .6.1 1.1.4 1.6.8l1.2 1.3-1 1.1-1.2-1.3a2 2 0 0 0-.8-.4H1.6V4.9z',
    ],
    shuffle: [
      'M13.151.922a.75.75 0 1 0-1.06 1.06L13.109 3H11.16a3.75 3.75 0 0 0-2.873 1.34l-6.173 7.356A2.25 2.25 0 0 1 .39 12.5H0V14h.391a3.75 3.75 0 0 0 2.873-1.34l6.173-7.356a2.25 2.25 0 0 1 1.724-.804h1.947l-1.017 1.018a.75.75 0 0 0 1.06 1.06L15.98 3.75zM.391 3.5H0V2h.391c1.109 0 2.16.49 2.873 1.34L4.89 5.277l-.979 1.167-1.796-2.14A2.25 2.25 0 0 0 .39 3.5z',
      'm7.5 10.723.98-1.167.957 1.14a2.25 2.25 0 0 0 1.724.804h1.947l-1.017-1.018a.75.75 0 1 1 1.06-1.06l2.829 2.828-2.829 2.828a.75.75 0 1 1-1.06-1.06L13.109 13H11.16a3.75 3.75 0 0 1-2.873-1.34l-.787-.938z',
    ],
    repeat: 'M0 4.75A3.75 3.75 0 0 1 3.75 1h8.5A3.75 3.75 0 0 1 16 4.75v5a3.75 3.75 0 0 1-3.75 3.75H9.81l1.018 1.018a.75.75 0 1 1-1.06 1.06L6.939 12.75l2.829-2.828a.75.75 0 1 1 1.06 1.06L9.811 12h2.439a2.25 2.25 0 0 0 2.25-2.25v-5a2.25 2.25 0 0 0-2.25-2.25h-8.5A2.25 2.25 0 0 0 1.5 4.75v5A2.25 2.25 0 0 0 3.75 12H5v1.5H3.75A3.75 3.75 0 0 1 0 9.75z',
  };

  function deckSvg(name) {
    const glyph = DECK_PATHS[name] || DECK_PATHS.play;
    const paths = Array.isArray(glyph) ? glyph : [glyph];
    return (
      '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">' +
      paths.map(function (d) { return '<path d="' + d + '"/>'; }).join('') +
      '</svg>'
    );
  }

  function shuffleButton() {
    return (
      q('[data-testid="player-controls"] button[aria-label*="Shuffle"]') ||
      q('[data-testid="control-button-shuffle"]')
    );
  }

  function ensureDeck() {
    if (fxDeckEl && fxDeckEl.parentElement) return fxDeckEl;
    const el = document.createElement('div');
    el.id = 'spicekit-deck';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Player controls');
    el.innerHTML =
      '<button type="button" class="sk-deck-btn" data-act="shuffle" aria-label="Smart shuffle" title="Smart shuffle">' +
      deckSvg('shuffle') +
      '</button>' +
      '<button type="button" class="sk-deck-btn" data-act="prev" aria-label="Previous track" title="Previous">' +
      deckSvg('prev') +
      '</button>' +
      '<button type="button" class="sk-deck-btn sk-deck-main" data-act="toggle" aria-label="Play" title="Play">' +
      deckSvg('play') +
      '</button>' +
      '<button type="button" class="sk-deck-btn" data-act="next" aria-label="Next track" title="Next">' +
      deckSvg('next') +
      '</button>' +
      '<button type="button" class="sk-deck-btn" data-act="repeat" aria-label="Repeat" title="Repeat">' +
      deckSvg('repeat') +
      '</button>';
    el.addEventListener('click', function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const act = btn.getAttribute('data-act');
      if (act === 'prev') api.player.prev();
      else if (act === 'next') api.player.next();
      else if (act === 'shuffle') {
        const native = shuffleButton();
        if (native) native.click();
      } else if (act === 'repeat') api.player.repeat();
      else api.player.playPause();
      refreshDeck();
      setTimeout(refreshDeck, 200);
      setTimeout(refreshDeck, 700);
    });
    (document.body || document.documentElement).appendChild(el);
    fxDeckEl = el;
    return el;
  }

  /* ---------- playback strip (progress + volume + bar icons) ---------- */
  // The bottom bar is hidden while the Now Playing panel is open, so the panel
  // carries everything the bar used to: time, seek, volume and the side icons.
  const EXT_ICONS = {
    lyrics: ['[data-testid="lyrics-button"]'],
    queue: ['[data-testid="control-button-queue"]'],
    devices: [
      '[data-testid="now-playing-bar"] button[aria-describedby*="connect"]',
      '[data-testid="now-playing-bar"] button[aria-label*="Connect"]',
    ],
    miniplayer: ['[data-testid="pip-toggle-button"]'],
    fullscreen: ['[data-testid="fullscreen-mode-button"]'],
  };

  function nativeFor(name) {
    const list = EXT_ICONS[name] || [];
    for (const sel of list) {
      const el = q(sel);
      if (el) return el;
    }
    return null;
  }

  function nativeSvg(name) {
    const btn = nativeFor(name);
    const svg = btn ? btn.querySelector('svg') : null;
    return svg ? svg.outerHTML : '';
  }

  function clockText(ms) {
    const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  function progressState() {
    const pb = q('[data-testid="playback-progressbar"]');
    const input = pb ? pb.querySelector('input[type="range"]') : null;
    let max = input ? Number(input.max) || 0 : 0;
    let value = input ? Number(input.value) || 0 : 0;
    const fill = q('[data-testid="progress-bar"]');
    if (fill) {
      const pct = parseFloat(getComputedStyle(fill).getPropertyValue('--progress-bar-transform'));
      if (Number.isFinite(pct) && max) value = (pct / 100) * max;
    }
    if (!max && input) {
      // Older builds only expose "2:41/4:03".
      const parts = (input.getAttribute('aria-valuetext') || '').split('/');
      if (parts.length === 2) {
        const toMs = function (txt) {
          return txt.trim().split(':').reduce(function (acc, n) { return acc * 60 + (Number(n) || 0); }, 0) * 1000;
        };
        value = toMs(parts[0]);
        max = toMs(parts[1]);
      }
    }
    return { max: max, value: value, ratio: max > 0 ? Math.max(0, Math.min(1, value / max)) : 0 };
  }

  function seekToRatio(ratio) {
    const pb = q('[data-testid="playback-progressbar"]');
    const input = pb ? pb.querySelector('input[type="range"]') : null;
    if (!input) return false;
    const max = Number(input.max) || 0;
    if (!max) return false;
    setRange(input, String(Math.round(max * Math.max(0, Math.min(1, ratio)))));
    return true;
  }

  function ratioIn(el, e) {
    const r = el.getBoundingClientRect();
    if (!r.width) return 0;
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  }

  function wireDrag(el, onRatio, onDone) {
    let down = false;
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      down = true;
      el.classList.add('is-down');
      if (el.setPointerCapture) {
        try { el.setPointerCapture(e.pointerId); } catch { /* noop */ }
      }
      onRatio(ratioIn(el, e));
    });
    el.addEventListener('pointermove', function (e) {
      if (down) onRatio(ratioIn(el, e));
    });
    const end = function () {
      if (!down) return;
      down = false;
      el.classList.remove('is-down');
      if (onDone) onDone();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  function ensurePlayer() {
    if (fxPlayerEl && fxPlayerEl.parentElement) return fxPlayerEl;
    const el = document.createElement('div');
    el.id = 'spicekit-player';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Playback');
    el.innerHTML =
      '<div class="sk-row">' +
      '<span class="sk-time" data-role="elapsed">0:00</span>' +
      '<div class="sk-track" data-role="seek" role="slider" tabindex="0" aria-label="Seek" ' +
      'aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
      '<div class="sk-groove"><div class="sk-fill"></div><div class="sk-knob"></div></div>' +
      '</div>' +
      '<span class="sk-time sk-end" data-role="duration">0:00</span>' +
      '</div>' +
      '<div class="sk-row">' +
      '<button type="button" class="sk-mini" data-ext="mute" aria-label="Mute"></button>' +
      '<div class="sk-vol" data-role="volume" role="slider" tabindex="0" aria-label="Volume" ' +
      'aria-valuemin="0" aria-valuemax="100" aria-valuenow="70">' +
      '<div class="sk-groove"><div class="sk-fill"></div></div>' +
      '</div>' +
      '<div class="sk-extra">' +
      '<button type="button" class="sk-mini" data-ext="lyrics" aria-label="Lyrics"></button>' +
      '<span class="sk-sep"></span>' +
      '<button type="button" class="sk-mini" data-ext="queue" aria-label="Queue"></button>' +
      '<button type="button" class="sk-mini" data-ext="devices" aria-label="Connect to a device"></button>' +
      '<button type="button" class="sk-mini" data-ext="miniplayer" aria-label="Miniplayer"></button>' +
      '<button type="button" class="sk-mini" data-ext="fullscreen" aria-label="Full screen"></button>' +
      '</div>' +
      '</div>';

    const seek = el.querySelector('[data-role="seek"]');
    const seekFill = seek.querySelector('.sk-fill');
    const seekKnob = seek.querySelector('.sk-knob');
    const paintSeek = function (ratio) {
      const pct = Math.round(ratio * 1000) / 10;
      seekFill.style.width = pct + '%';
      seekKnob.style.left = pct + '%';
      seek.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    };
    wireDrag(seek, function (ratio) {
      paintSeek(ratio);
      seekToRatio(ratio);
    }, function () {
      seekToRatio(progressState().ratio);
    });
    seek.addEventListener('keydown', function (e) {
      const step = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
      if (!step) return;
      e.preventDefault();
      seekToRatio(progressState().ratio + step / Math.max(1, progressState().max / 1000));
    });

    const vol = el.querySelector('[data-role="volume"]');
    const volFill = vol.querySelector('.sk-fill');
    const paintVol = function (ratio) {
      const pct = Math.round(ratio * 100);
      volFill.style.width = pct + '%';
      vol.setAttribute('aria-valuenow', String(pct));
    };
    wireDrag(vol, function (ratio) {
      paintVol(ratio);
      api.player.setVolume(ratio);
    }, null);
    vol.addEventListener('keydown', function (e) {
      const step = e.key === 'ArrowLeft' ? -0.05 : e.key === 'ArrowRight' ? 0.05 : 0;
      if (!step) return;
      e.preventDefault();
      api.player.setVolume(Math.max(0, Math.min(1, (api.player.getVolume() || 0) + step)));
      refreshPlayer();
    });

    el.addEventListener('click', function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-ext]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const name = btn.getAttribute('data-ext');
      if (name === 'mute') {
        api.player.setMuted(!api.player.isMuted());
      } else {
        const native = nativeFor(name);
        if (native) native.click();
      }
      refreshPlayer();
      setTimeout(refreshPlayer, 250);
    });

    (document.body || document.documentElement).appendChild(el);
    fxPlayerEl = el;
    return el;
  }

  function refreshPlayer(width) {
    const player = ensurePlayer();
    const deck = fxDeckEl;
    if (deck && deck.parentElement && (player.parentElement !== deck.parentElement || player !== deck.nextElementSibling)) {
      deck.parentElement.insertBefore(player, deck.nextSibling);
    }
    player.style.display = 'flex';
    player.style.width = Math.round(width) + 'px';

    // Icons come straight from the bar so they match Spotify exactly.
    const slots = player.querySelectorAll('[data-ext]');
    for (const btn of slots) {
      const name = btn.getAttribute('data-ext');
      if (name === 'mute') continue;
      if (!btn.firstChild) {
        const svg = nativeSvg(name);
        if (svg) btn.innerHTML = svg;
        else btn.style.display = 'none';
      }
    }
    const muteBtn = player.querySelector('[data-ext="mute"]');
    const muted = api.player.isMuted() === true;
    const volume = api.player.getVolume();
    const volRatio = Math.max(0, Math.min(1, Number(volume) || 0));
    const muteNative = q('[data-testid="volume-bar-toggle-mute-button"]');
    const muteIcon = muteNative ? muteNative.querySelector('svg') : null;
    const muteSvg = muteIcon ? muteIcon.outerHTML : '';
    if (muteBtn && muteSvg && muteBtn.getAttribute('data-state') !== String(muted)) {
      muteBtn.innerHTML = muteSvg;
      muteBtn.setAttribute('data-state', String(muted));
      muteBtn.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
      muteBtn.setAttribute('title', muted ? 'Unmute' : 'Mute');
    }

    const st = progressState();
    const elapsed = player.querySelector('[data-role="elapsed"]');
    const duration = player.querySelector('[data-role="duration"]');
    if (elapsed) elapsed.textContent = clockText(st.value);
    if (duration) duration.textContent = clockText(st.max);
    const seek = player.querySelector('[data-role="seek"]');
    if (seek) {
      const pct = Math.round(st.ratio * 1000) / 10;
      seek.querySelector('.sk-fill').style.width = pct + '%';
      seek.querySelector('.sk-knob').style.left = pct + '%';
      seek.setAttribute('aria-valuenow', String(Math.round(st.ratio * 100)));
    }
    const vol = player.querySelector('[data-role="volume"]');
    if (vol) {
      const pct = Math.round(volRatio * 100);
      vol.querySelector('.sk-fill').style.width = pct + '%';
      vol.setAttribute('aria-valuenow', String(pct));
      vol.setAttribute('aria-valuetext', Math.round(volRatio * 100) + '%');
    }
  }


  function setDeckActive(on) {
    document.documentElement.classList.toggle('spicekit-deck-on', !!on);
  }

  function hideFxUI() {
    if (fxDeckEl) fxDeckEl.style.display = 'none';
    if (fxPlayerEl) fxPlayerEl.style.display = 'none';
    setDeckActive(false);
  }

  function refreshDeck() {
    if (!(fxNumber('--spicekit-deck') > 0)) {
      hideFxUI();
      return;
    }
    const cover = q('[data-npv-root="true"] [data-testid="cover-art-image"]');
    const slot = q('[data-npv-root="true"] [data-testid="cover-art-slot"]');
    // The artwork spins, so its own bounding box grows while it turns. Measure
    // the slot instead, which stays square.
    const rect = slot ? slot.getBoundingClientRect() : null;
    if (!cover || !slot || !rect || rect.width < 80) {
      hideFxUI();
      return;
    }
    const deck = ensureDeck();
    const holder = slot.parentElement;
    const host = holder ? holder.parentElement : null;
    if (!host) {
      deck.style.display = 'none';
      setDeckActive(false);
      return;
    }
    // Sit in flow right after the artwork so the title moves down, not under.
    if (deck.parentElement !== host || deck !== holder.nextElementSibling) {
      host.insertBefore(deck, holder.nextSibling);
    }
    deck.style.display = 'flex';
    deck.style.width = Math.round(rect.width) + 'px';
    setDeckActive(true);
    const playing = api.player.isPlaying() === true;
    if (playing !== fxPlaying) {
      fxPlaying = playing;
      const main = deck.querySelector('.sk-deck-main');
      if (main) {
        main.innerHTML = deckSvg(playing ? 'pause' : 'play');
        const label = playing ? 'Pause' : 'Play';
        main.setAttribute('aria-label', label);
        main.setAttribute('title', label);
      }
    }

    // Mirror the bar's shuffle + repeat state on the deck buttons.
    const shuffleBtn = deck.querySelector('[data-act="shuffle"]');
    const nativeShuffle = shuffleButton();
    if (shuffleBtn) {
      shuffleBtn.style.display = nativeShuffle ? '' : 'none';
      if (nativeShuffle) {
        const label = nativeShuffle.getAttribute('aria-label') || 'Shuffle';
        const smart = /smart shuffle/i.test(label);
        const on = /^disable/i.test(label) || nativeShuffle.getAttribute('aria-checked') === 'true';
        if (shuffleBtn.getAttribute('data-kind') !== (smart ? 'smart' : 'plain')) {
          shuffleBtn.setAttribute('data-kind', smart ? 'smart' : 'plain');
          shuffleBtn.innerHTML = deckSvg(smart ? 'smart' : 'shuffle');
        }
        shuffleBtn.classList.toggle('is-on', on);
        shuffleBtn.setAttribute('title', (smart ? 'Smart shuffle' : 'Shuffle') + (on ? ' on' : ''));
      }
    }
    const repeatBtn = deck.querySelector('[data-act="repeat"]');
    const nativeRepeat = q('[data-testid="control-button-repeat"]');
    if (repeatBtn) {
      repeatBtn.style.display = nativeRepeat ? '' : 'none';
      if (nativeRepeat) {
        const label = nativeRepeat.getAttribute('aria-label') || 'Repeat';
        const checked = nativeRepeat.getAttribute('aria-checked');
        const on = checked === 'true' || checked === 'mixed' || /^disable/i.test(label);
        repeatBtn.classList.toggle('is-on', on);
        repeatBtn.setAttribute('data-mode', checked === 'mixed' ? 'one' : checked === 'true' ? 'all' : 'off');
        repeatBtn.setAttribute('aria-label', label);
        repeatBtn.setAttribute('title', label);
      }
    }

    // The panel carries the progress bar, volume and the bar's icons now.
    refreshPlayer(rect.width);
  }

  function syncSnow(level) {
    if (!(level > 0)) {
      if (fxSnowEl) fxSnowEl.style.display = 'none';
      return;
    }
    if (!fxSnowEl || !fxSnowEl.parentElement) {
      const el = document.createElement('div');
      el.id = 'spicekit-snow';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i></i><i></i><i></i>';
      (document.body || document.documentElement).appendChild(el);
      fxSnowEl = el;
    }
    fxSnowEl.setAttribute('data-heavy', level >= 2 ? '1' : '0');
    fxSnowEl.style.display = 'block';
  }

  function syncStars(level) {
    if (!(level > 0)) {
      if (fxStarsEl) fxStarsEl.style.display = 'none';
      return;
    }
    if (!fxStarsEl || !fxStarsEl.parentElement) {
      const el = document.createElement('div');
      el.id = 'spicekit-stars';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<i></i><i></i><i></i>';
      for (let n = 0; n < 10; n++) {
        const star = document.createElement('b');
        const size = 5 + Math.random() * 7;
        star.style.left = (Math.random() * 100).toFixed(2) + '%';
        star.style.width = size.toFixed(1) + 'px';
        star.style.height = size.toFixed(1) + 'px';
        star.style.animationDuration = (11 + Math.random() * 13).toFixed(2) + 's';
        star.style.animationDelay = (-Math.random() * 24).toFixed(2) + 's';
        el.appendChild(star);
      }
      (document.body || document.documentElement).appendChild(el);
      fxStarsEl = el;
    }
    fxStarsEl.style.display = 'block';
  }

  function syncLeaves(level) {
    if (!(level > 0)) {
      if (fxLeavesEl) fxLeavesEl.style.display = 'none';
      return;
    }
    if (!fxLeavesEl || !fxLeavesEl.parentElement) {
      const el = document.createElement('div');
      el.id = 'spicekit-leaves';
      el.setAttribute('aria-hidden', 'true');
      const count = level >= 2 ? 34 : 26;
      for (let n = 0; n < count; n++) {
        const leaf = document.createElement('b');
        const height = 8 + Math.random() * 10;
        leaf.style.left = (Math.random() * 100).toFixed(2) + '%';
        leaf.style.width = (height * 0.68).toFixed(1) + 'px';
        leaf.style.height = height.toFixed(1) + 'px';
        leaf.style.background =
          n % 3 === 0 ? 'var(--spicekit-leaf-2,#4ade80)' : 'var(--spicekit-leaf,#a7f3d0)';
        leaf.style.animationDuration = (9 + Math.random() * 11).toFixed(2) + 's';
        leaf.style.animationDelay = (-Math.random() * 20).toFixed(2) + 's';
        el.appendChild(leaf);
      }
      (document.body || document.documentElement).appendChild(el);
      fxLeavesEl = el;
    }
    fxLeavesEl.style.display = 'block';
  }

  function syncFx() {
    if (api.updateRequired) {
      syncSnow(0);
      syncStars(0);
      syncLeaves(0);
      const deck = document.getElementById('spicekit-deck');
      if (deck) deck.style.display = 'none';
      document.documentElement.classList.remove('spicekit-deck-on');
      return;
    }
    const motion = api.motionEnabled();
    syncSnow(motion ? fxNumber('--spicekit-snow') : 0);
    syncStars(motion ? fxNumber('--spicekit-stars') : 0);
    syncLeaves(motion ? fxNumber('--spicekit-leaves') : 0);
    refreshDeck();
  }
  setInterval(syncFx, 500);

  /* ---------- themes ---------- */
  // Keep old saved names working after a theme is renamed.
  const THEME_ALIASES = { monochrome: 'noir' };

  function themeById(id) {
    if (!catalog || !Array.isArray(catalog.themes)) return null;
    const key = THEME_ALIASES[id] || id;
    return catalog.themes.find((t) => t.id === key || t.name === key || t.file === key) || null;
  }

  function applyThemeFile(file) {
    const href = BASE + 'themes/' + file;
    let link =
      document.querySelector('link[data-spicekit-theme]') ||
      document.querySelector('link[href="spicekit/theme.css"]') ||
      document.querySelector('link[href$="/spicekit/theme.css"]');
    if (link) {
      link.setAttribute('href', href);
      link.setAttribute('data-spicekit-theme', '1');
      link.onload = syncFx;
      return true;
    }
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.href = href;
    el.setAttribute('data-spicekit-theme', '1');
    el.onload = syncFx;
    (document.head || document.documentElement).appendChild(el);
    return true;
  }

  // Switch the live theme. Used by the Shop; persists the choice.
  api.setTheme = function (id) {
    if (api.updateRequired) return false;
    const t = themeById(id);
    if (!t) return false;
    applyThemeFile(t.file);
    api.settings.set('theme', t.id);
    setTimeout(syncFx, 220);
    return true;
  };

  // Apply a previously chosen theme right away.
  (function applySavedTheme() {
    if (api.updateRequired) return;
    const saved = api.settings.get('theme', null);
    if (!saved) return;
    const t = themeById(saved);
    if (t) {
      applyThemeFile(t.file);
      if (saved !== t.id) api.settings.set('theme', t.id);
    }
  })();

  /* ---------- ready plumbing ---------- */
  function markReady() {
    if (isReady) return;
    isReady = true;
    api.ready = true;
    document.documentElement.classList.add('spicekit-ready');
    window.dispatchEvent(new CustomEvent('spicekit:ready', { detail: api }));
    for (const cb of readyCallbacks.splice(0)) {
      try {
        cb(api);
      } catch (err) {
        console.error('[spicekit] extension error:', err);
      }
    }
    // Give the player bar a moment to render, then put the saved volume back.
    setTimeout(bootVolume, 1000);
    setTimeout(syncFx, 1200);
  }

  document.documentElement.classList.add('spicekit-on');
  ensureBaseStyles();
  window.SpiceKit = api;
  window.__spicekit = api;

  // A cached "newer release" check pauses everything before plugins start.
  if (api.updateRequired) lockForUpdate();

  // Refresh the check shortly after launch and a few times a day.
  setTimeout(function () {
    checkForUpdates(false);
  }, 5000);
  setInterval(function () {
    checkForUpdates(false);
  }, 3 * 60 * 60 * 1000);

  // Spotify renders its shell shortly after load, so give it a beat.
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(markReady, 800);
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(markReady, 800);
    }, { once: true });
  }
})();
