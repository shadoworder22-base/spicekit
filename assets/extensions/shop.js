/*
 * plugin: shop
 * An in-app marketplace for spicekit. The launcher sits in Spotify's top bar
 * next to Home; clicking it opens a full Shop page over the main content area
 * (falling back to a floating launcher + full-window page if the top bar or
 * main view can't be found).
 *
 * Themes switch live. Plugin toggles are read by each plugin at startup, so a
 * reload applies them.
 */
(function () {
  'use strict';

  const api = window.SpiceKit;
  if (!api) return;

  const ROOT_ID = 'spicekit-shop';
  const BTN_ID = 'spicekit-shop-btn';
  const STYLE_ID = 'spicekit-shop-style';

  const BAG_SVG = [
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"',
    ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
    '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>',
    '<path d="M3 6h18"/>',
    '<path d="M16 10a4 4 0 0 1-8 0"/>',
    '</svg>',
  ].join('');

  const EYE_SVG = [
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"',
    ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',
    '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/>',
    '<circle cx="12" cy="12" r="3"/>',
    '</svg>',
  ].join('');

  // Fallbacks when a theme doesn't declare its own colours.
  const PALETTES = {
    default: { a: '#7c5cff', b: '#0e0e13' },
    midnight: { a: '#38bdf8', b: '#070b14' },
    nord: { a: '#88c0d0', b: '#2e3440' },
    aurora: { a: '#5eead4', a2: '#a78bfa', b: '#050b12' },
    neon: { a: '#ff2fd6', a2: '#00e5ff', b: '#05020b' },
    sakura: { a: '#ff9ec7', a2: '#ffd6a5', b: '#170b12' },
    ember: { a: '#ff9f43', a2: '#ff5c7a', b: '#120806' },
    emerald: { a: '#4ade80', a2: '#22d3ee', b: '#04120c' },
    tokyo: { a: '#7aa2f7', a2: '#bb9af7', b: '#0b1021' },
    catppuccin: { a: '#cba6f7', a2: '#f5c2e7', b: '#1e1e2e' },
  };

  const THEME_DESC = {
    default: 'Soft violet, the spicekit classic.',
    midnight: 'Deep blue night with cyan light.',
    nord: 'Cool, calm arctic blues.',
    aurora: 'Drifting polar teal and violet.',
    neon: 'Synthwave grid with magenta glow.',
    sakura: 'Falling blossoms and rose light.',
    ember: 'Warm firelight, rising embers.',
    emerald: 'Forest mist and drifting fireflies.',
    tokyo: 'Night-city indigo and purple.',
    catppuccin: 'Mocha pastels, gentle and warm.',
  };

  // Themes whose background or controls move.
  const ANIMATED = new Set(['aurora', 'neon', 'sakura', 'ember', 'emerald', 'tokyo', 'catppuccin']);

  const PLUGIN_DESC = {
    'shop.js': 'Browse themes and add-ons, all in one place.',
    'adblock.js': 'Hides ad banners and mutes audio ads automatically.',
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent = [
      /* launcher lives in Spotify's nav bar, so style it by id */
      '#spicekit-shop-btn.sk-top{display:grid;place-items:center;width:48px;height:48px;flex:none;',
      'align-self:center;border:none;border-radius:50%;margin:0 0 0 8px;padding:0;cursor:pointer;color:#fff;',
      'background:linear-gradient(135deg,#7c5cff,#5b8cff);-webkit-app-region:no-drag;',
      'box-shadow:0 2px 10px rgba(124,92,255,.45);transition:filter .15s,transform .15s,box-shadow .15s}',
      '#spicekit-shop-btn.sk-top:hover{filter:brightness(1.12);transform:scale(1.06)}',
      '#spicekit-shop-btn.sk-top.is-open{box-shadow:0 0 0 2px rgba(255,255,255,.4),0 2px 14px rgba(124,92,255,.7)}',
      '#spicekit-shop-btn.sk-top svg{width:22px;height:22px;display:block}',
      '#spicekit-shop-btn.sk-fab{position:fixed;top:10px;left:50%;transform:translateX(-50%);',
      'z-index:2147480600;display:flex;align-items:center;gap:6px;padding:8px 16px;',
      'border-radius:999px;border:none;background:linear-gradient(135deg,#7c5cff,#5b8cff);',
      'color:#fff;cursor:pointer;font:700 12px/1 system-ui,"Segoe UI",sans-serif;',
      'letter-spacing:.02em;box-shadow:0 10px 26px rgba(92,92,255,.45)}',
      '#spicekit-shop-btn.sk-fab:hover{filter:brightness(1.08)}',
      /* overlay: covers the main content area, opens like a page */
      '#spicekit-shop{position:fixed;left:8px;top:64px;width:calc(100vw - 16px);height:calc(100vh - 160px);',
      'z-index:2147480400;display:none;color:#ececf5;font:14px/1.45 system-ui,"Segoe UI",sans-serif}',
      '#spicekit-shop.open{display:block}',
      '#spicekit-shop .sk-page{position:absolute;inset:0;display:flex;flex-direction:column;',
      'border-radius:10px;overflow:hidden;background:linear-gradient(180deg,#1c1c27 0%,#0f0f16 100%);',
      'border:1px solid rgba(255,255,255,.07);box-shadow:0 24px 60px rgba(0,0,0,.6)}',
      /* header */
      '#spicekit-shop .sk-head{display:flex;align-items:center;gap:14px;padding:20px 22px 12px}',
      '#spicekit-shop .sk-back,#spicekit-shop .sk-close{all:unset;box-sizing:border-box;cursor:pointer;',
      'display:grid;place-items:center;width:34px;height:34px;border-radius:50%;',
      'background:rgba(255,255,255,.06);color:#cfcfdd;font-size:17px;line-height:1}',
      '#spicekit-shop .sk-back:hover,#spicekit-shop .sk-close:hover{background:rgba(255,255,255,.15);color:#fff}',
      '#spicekit-shop .sk-close{margin-left:auto;font-size:20px}',
      '#spicekit-shop .sk-owner-users{margin-left:auto;display:inline-flex;align-items:center;gap:6px;',
      'padding:6px 12px;border-radius:999px;background:rgba(124,92,255,.16);',
      'border:1px solid rgba(124,92,255,.35);color:#d9d4ff;font-size:12px;font-weight:700;',
      'white-space:nowrap;letter-spacing:.01em}',
      '#spicekit-shop .sk-owner-users[hidden]{display:none}',
      '#spicekit-shop .sk-owner-users svg{width:15px;height:15px;display:block;flex:none}',
      '#spicekit-shop .sk-owner-users b{color:#fff;font-weight:800}',
      '#spicekit-shop .sk-owner-users:not([hidden]) + .sk-close{margin-left:0}',
      '#spicekit-shop .sk-h1{margin:0;font-size:26px;font-weight:800;letter-spacing:-.02em}',
      '#spicekit-shop .sk-tag{margin:2px 0 0;color:#9a9ab2;font-size:12px}',
      /* category chips */
      '#spicekit-shop .sk-tabs{display:flex;flex-wrap:wrap;gap:8px;padding:2px 22px 12px}',
      '#spicekit-shop .sk-tabs button{all:unset;box-sizing:border-box;cursor:pointer;padding:8px 15px;',
      'border-radius:999px;background:rgba(255,255,255,.07);color:#d8d8e5;font-weight:600;font-size:12.5px;',
      'transition:background .15s,color .15s}',
      '#spicekit-shop .sk-tabs button:hover{background:rgba(255,255,255,.15)}',
      '#spicekit-shop .sk-tabs button.on{background:#fff;color:#0b0b11}',
      '#spicekit-shop .sk-tab-n{margin-left:6px;font-size:11px;font-weight:700;opacity:.55}',
      /* scroll + sections */
      '#spicekit-shop .sk-section[hidden]{display:none}',
      '#spicekit-shop .sk-scroll{flex:1;overflow-y:auto;padding:6px 22px 20px}',
      '#spicekit-shop .sk-scroll::-webkit-scrollbar{width:10px}',
      '#spicekit-shop .sk-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:8px}',
      '#spicekit-shop .sk-section{margin-top:16px}',
      '#spicekit-shop .sk-h2{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:16px;font-weight:700}',
      '#spicekit-shop .sk-count{font-size:11px;font-weight:600;color:#8a8aa0;',
      'background:rgba(255,255,255,.07);padding:1px 7px;border-radius:999px}',
      '#spicekit-shop .sk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px}',
      "#spicekit-shop .sk-grid-plugins{grid-template-columns:repeat(auto-fill,minmax(230px,1fr))}",
      /* theme cards */
      '#spicekit-shop .sk-card{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);',
      'border-radius:12px;overflow:hidden;transition:transform .15s,border-color .15s}',
      '#spicekit-shop .sk-card:hover{transform:translateY(-2px);border-color:rgba(255,255,255,.16)}',
      '#spicekit-shop .sk-card.is-active{border-color:rgba(124,92,255,.65);box-shadow:0 0 0 1px rgba(124,92,255,.3)}',
      '#spicekit-shop .sk-pv{position:relative;aspect-ratio:16/10;overflow:hidden;background:var(--sk-b,#121218)}',
      '#spicekit-shop .sk-pv-glow{position:absolute;inset:0;',
      'background:radial-gradient(120% 90% at 75% -20%,var(--sk-a,#7c5cff),transparent 62%);opacity:.55}',
      '#spicekit-shop .sk-pv-top{position:absolute;top:9%;left:8%;right:8%;height:9%;border-radius:999px;',
      'background:rgba(255,255,255,.12)}',
      '#spicekit-shop .sk-pv-card{position:absolute;left:8%;bottom:12%;width:42%;height:38%;border-radius:8px;',
      'background:linear-gradient(135deg,var(--sk-a,#7c5cff),var(--sk-a2,#5b8cff) 58%,rgba(255,255,255,.16))}',
      '#spicekit-shop .sk-pv-lines{position:absolute;right:8%;bottom:15%;width:36%;height:30%;',
      'display:flex;flex-direction:column;gap:6px}',
      '#spicekit-shop .sk-pv-lines i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.18)}',
      '#spicekit-shop .sk-pv-lines i:first-child{width:78%;background:var(--sk-a,#7c5cff);opacity:.9}',
      /* animated previews breathe and drift like the real theme */
      '#spicekit-shop .sk-pv.is-motion .sk-pv-glow{animation:sk-pv-drift 7s ease-in-out infinite alternate}',
      '#spicekit-shop .sk-pv.is-motion .sk-pv-card{animation:sk-pv-hue 9s ease-in-out infinite alternate}',
      '@keyframes sk-pv-drift{from{transform:translate3d(-6%,-4%,0) scale(1)}',
      'to{transform:translate3d(8%,6%,0) scale(1.18)}}',
      '@keyframes sk-pv-hue{from{filter:hue-rotate(0deg)}to{filter:hue-rotate(26deg)}}',
      '#spicekit-shop .sk-pv-badge{position:absolute;top:8px;right:8px;font-size:10px;font-weight:700;',
      'letter-spacing:.04em;text-transform:uppercase;color:#fff;background:rgba(0,0,0,.45);',
      'border:1px solid rgba(255,255,255,.16);padding:2px 7px;border-radius:999px}',
      '#spicekit-shop .sk-card-foot{display:flex;align-items:center;gap:10px;padding:11px 12px}',
      '#spicekit-shop .sk-card-main{flex:1;min-width:0}',
      '#spicekit-shop .sk-name{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#spicekit-shop .sk-file{font-size:11px;color:#8a8aa0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#spicekit-shop .sk-tdesc{font-size:11px;color:#8a8aa0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#spicekit-shop .sk-moves{display:inline-block;font-size:9px;font-weight:800;letter-spacing:.06em;',
      'text-transform:uppercase;color:#c3b6ff;background:rgba(124,92,255,.18);padding:1px 6px;',
      'border-radius:999px;margin-left:6px;vertical-align:1px}',
      /* buttons */
      '#spicekit-shop .sk-btn{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:999px;',
      'font-weight:700;font-size:12px;background:rgba(255,255,255,.09);color:#ececf5}',
      '#spicekit-shop .sk-btn:hover{background:rgba(255,255,255,.17)}',
      '#spicekit-shop .sk-btn.on{background:#7c5cff;color:#fff;cursor:default;opacity:.9}',
      /* plugin cards */
      '#spicekit-shop .sk-plug{display:flex;align-items:center;gap:12px;padding:13px 14px;',
      'background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);border-radius:12px}',
      '#spicekit-shop .sk-plug-ico{flex:none;display:grid;place-items:center;width:38px;height:38px;',
      'border-radius:10px;background:rgba(124,92,255,.16);color:#c3b6ff;font-weight:800;font-size:16px}',
      '#spicekit-shop .sk-plug-main{flex:1;min-width:0}',
      '#spicekit-shop .sk-desc{font-size:11.5px;color:#8a8aa0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#spicekit-shop .sk-core{font-size:10px;font-weight:700;color:#8f75ff;margin-left:6px;',
      'background:rgba(124,92,255,.16);padding:1px 6px;border-radius:999px;margin-left:6px}',
      '#spicekit-shop .sk-switch{all:unset;box-sizing:border-box;cursor:pointer;position:relative;',
      'width:38px;height:22px;border-radius:999px;background:rgba(255,255,255,.14);',
      'transition:background .15s;flex:none}',
      '#spicekit-shop .sk-switch span{position:absolute;top:3px;left:3px;width:16px;height:16px;',
      'border-radius:50%;background:#fff;transition:transform .15s}',
      '#spicekit-shop .sk-switch.on{background:#7c5cff}',
      '#spicekit-shop .sk-switch.on span{transform:translateX(16px)}',
      '#spicekit-shop .sk-switch[disabled]{opacity:.4;cursor:not-allowed}',
      /* misc */
      '#spicekit-shop .sk-empty{padding:18px;text-align:center;color:#8a8aa0;',
      'border:1px dashed rgba(255,255,255,.12);border-radius:12px}',
      '#spicekit-shop .sk-fine{margin:22px 0 0;color:#6f6f86;font-size:11px}',
      '#spicekit-shop .sk-fine code{background:rgba(255,255,255,.07);padding:1px 5px;border-radius:4px}',
      '#spicekit-shop .sk-footbar{display:flex;align-items:center;justify-content:space-between;gap:10px;',
      'padding:10px 22px;border-top:1px solid rgba(255,255,255,.07);color:#8a8aa0;font-size:12px;min-height:18px}',
      '#spicekit-shop .sk-reload{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:999px;',
      'background:#7c5cff;color:#fff;font-weight:700;font-size:12px}',
      '#spicekit-shop .sk-reload[hidden]{display:none}',
      'html:not(.spicekit-motion) #spicekit-shop .sk-pv.is-motion .sk-pv-glow,',
      'html:not(.spicekit-motion) #spicekit-shop .sk-pv.is-motion .sk-pv-card{animation:none}',
      '#spicekit-shop .sk-motion{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 13px;border-radius:999px;',
      'font-weight:700;font-size:12px;background:rgba(255,255,255,.07);color:#d8d8e5;margin-left:auto}',
      '#spicekit-shop .sk-motion:hover{background:rgba(255,255,255,.15)}',
      '#spicekit-shop .sk-motion.off{opacity:.55}',
    ].join('');
    (document.head || document.documentElement).appendChild(el);
  }

  api.onReady(function () {
    if (!api.memberOk()) return;
    if (document.getElementById(ROOT_ID)) return;
    injectStyle();

    const cat = api.catalog || { themes: [], extensions: [] };

    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = [
      '<div class="sk-page" role="dialog" aria-label="spicekit Shop">',
      '  <div class="sk-head">',
      '    <button class="sk-back" title="Back">\u2190</button>',
      '    <div><h1 class="sk-h1">Shop</h1><p class="sk-tag">Themes and add-ons for your Spotify</p></div>',
      '    <span class="sk-owner-users" data-owner-users title="People using spicekit" aria-label="People using spicekit" hidden></span>',
      '    <button class="sk-close" title="Close">\u00d7</button>',
      '  </div>',
      '  <div class="sk-tabs">',
      '    <button data-filter="all" class="on">All</button>',
      '    <button data-filter="themes">Themes<span class="sk-tab-n" data-tab-count="themes"></span></button>',
      '    <button data-filter="plugins">Plugins<span class="sk-tab-n" data-tab-count="plugins"></span></button>',
      '  </div>',
      '  <div class="sk-scroll">',
      '    <section class="sk-section" data-section="themes"><h2 class="sk-h2">Themes <span class="sk-count" data-count="themes"></span></h2>',
      '      <div class="sk-grid sk-theme-grid"></div></section>',
      '    <section class="sk-section" data-section="plugins"><h2 class="sk-h2">Plugins <span class="sk-count" data-count="plugins"></span></h2>',
      '      <div class="sk-grid sk-grid-plugins"></div></section>',
      '    <p class="sk-fine">Plugins start off — switch on what you want. Drop a <code>.css</code> theme into <code>assets/themes/</code> or a plugin into <code>assets/extensions/</code>, then re-run apply.</p>',
      '  </div>',
      '  <div class="sk-footbar"><span class="sk-note"></span><button class="sk-motion" aria-pressed="true">Motion on</button><button class="sk-reload" hidden>Reload</button></div>',
      '</div>',
    ].join('');
    (document.body || document.documentElement).appendChild(root);

    const page = root.querySelector('.sk-page');
    const scroll = root.querySelector('.sk-scroll');
    const themeGrid = root.querySelector('.sk-theme-grid');
    const pluginGrid = root.querySelector('.sk-grid-plugins');
    const note = root.querySelector('.sk-note');
    const reloadBtn = root.querySelector('.sk-reload');
    const motionBtn = root.querySelector('.sk-motion');
    const ownerUsers = root.querySelector('[data-owner-users]');
    const countThemes = root.querySelector('[data-count="themes"]');
    const countPlugins = root.querySelector('[data-count="plugins"]');
    const themeTabCount = root.querySelector('[data-tab-count="themes"]');
    const pluginTabCount = root.querySelector('[data-tab-count="plugins"]');
    const sections = {
      themes: root.querySelector('[data-section="themes"]'),
      plugins: root.querySelector('[data-section="plugins"]'),
    };
    const tabs = Array.prototype.slice.call(root.querySelectorAll('.sk-tabs button'));

    let isOpen = false;
    let filter = 'all';

    function setFilter(next) {
      filter = next;
      for (const b of tabs) {
        const on = b.getAttribute('data-filter') === next;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      if (sections.themes) sections.themes.hidden = !(next === 'all' || next === 'themes');
      if (sections.plugins) sections.plugins.hidden = !(next === 'all' || next === 'plugins');
      scroll.scrollTop = 0;
    }

    /* ---------- launcher mounting ---------- */
    function makeTopButton() {
      const btn = document.createElement('button');
      btn.id = BTN_ID;
      btn.className = 'sk-top';
      btn.type = 'button';
      btn.title = 'spicekit Shop';
      btn.setAttribute('aria-label', 'Open spicekit Shop');
      btn.innerHTML = BAG_SVG;
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      });
      return btn;
    }

    function findHost() {
      const home =
        document.querySelector('[data-testid="home-button"]') ||
        document.querySelector('a[aria-label="Home"]') ||
        document.querySelector('button[aria-label="Home"]');
      if (home && home.parentElement) return { home: home, parent: home.parentElement };
      const bar =
        document.querySelector('[data-testid="global-nav-bar"]') ||
        document.querySelector('[data-testid="top-bar"]') ||
        document.querySelector('.Root__top-bar');
      if (bar) return { home: null, parent: bar };
      return null;
    }

    let fallbackMade = false;
    let topFailed = false;
    let attempts = 0;

    function makeFallbackButton() {
      if (fallbackMade) return;
      fallbackMade = true;
      const btn = document.createElement('button');
      btn.id = BTN_ID;
      btn.className = 'sk-fab';
      btn.type = 'button';
      btn.textContent = 'Shop';
      btn.addEventListener('click', toggle);
      root.appendChild(btn);
    }

    function ensureMounted() {
      if (document.getElementById(BTN_ID)) return;
      if (topFailed) {
        makeFallbackButton();
        return;
      }
      const host = findHost();
      if (host && host.parent) {
        const btn = makeTopButton();
        if (host.home) host.parent.insertBefore(btn, host.home);
        else host.parent.appendChild(btn);
        setTimeout(function () {
          const r = btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
          if (!r || r.width === 0) {
            topFailed = true;
            try { btn.remove(); } catch (e) { /* ignore */ }
            makeFallbackButton();
          }
        }, 1600);
        return;
      }
      attempts += 1;
      if (attempts >= 4) makeFallbackButton();
    }

    /* ---------- page placement ---------- */
    function place() {
      let rect = null;
      const host =
        document.querySelector('main') ||
        document.querySelector('.main-view-container') ||
        document.querySelector('[data-testid="main-view-container"]');
      if (host) rect = host.getBoundingClientRect();
      if (!rect || rect.width < 200 || rect.height < 200) {
        rect = { left: 8, top: 64, width: window.innerWidth - 16, height: window.innerHeight - 160 };
      }
      root.style.left = rect.left + 'px';
      root.style.top = rect.top + 'px';
      root.style.width = rect.width + 'px';
      root.style.height = rect.height + 'px';
    }

    /* ---------- rendering ---------- */
    function activeThemeId() {
      const saved = api.settings.get('theme', null);
      if (saved) return saved;
      return cat.activeTheme || null;
    }

    function palette(t) {
      const p = PALETTES[t.id] || {};
      return {
        a: t.accent || p.a || '#7c5cff',
        a2: t.accent2 || p.a2 || t.accent || p.a || '#5b8cff',
        b: t.background || p.b || '#121218',
      };
    }

    function themeCard(t) {
      const on = t.id === activeThemeId();
      const p = palette(t);
      const motion = typeof t.motion === 'boolean' ? t.motion : ANIMATED.has(t.id);
      const desc = t.desc || THEME_DESC[t.id] || 'spicekit theme';
      return (
        '<article class="sk-card' + (on ? ' is-active' : '') + '">' +
        '<div class="sk-pv' + (motion ? ' is-motion' : '') + '" style="--sk-a:' + esc(p.a) +
        ';--sk-a2:' + esc(p.a2) + ';--sk-b:' + esc(p.b) + '" title="' + esc(t.file) + '">' +
        '<span class="sk-pv-glow"></span>' +
        '<span class="sk-pv-top"></span>' +
        '<span class="sk-pv-card"></span>' +
        '<span class="sk-pv-lines"><i></i><i></i><i></i></span>' +
        '<span class="sk-pv-badge">' + (on ? 'Active' : 'Preview') + '</span>' +
        '</div>' +
        '<div class="sk-card-foot"><div class="sk-card-main">' +
        '<div class="sk-name">' + esc(t.name) + (motion ? '<span class="sk-moves">moves</span>' : '') + '</div>' +
        '<div class="sk-tdesc">' + esc(desc) + '</div></div>' +
        '<button class="sk-btn' + (on ? ' on' : '') + '" data-use="' + esc(t.id) + '"' +
        (on ? ' disabled' : '') + '>' + (on ? 'Active' : 'Use') + '</button>' +
        '</div></article>'
      );
    }

    function pluginCard(e) {
      const on = api.isPluginEnabled(e);
      const desc = PLUGIN_DESC[e.file] || 'spicekit add-on';
      return (
        '<div class="sk-plug">' +
        '<span class="sk-plug-ico">' + esc(String(e.name || '?').charAt(0).toUpperCase()) + '</span>' +
        '<div class="sk-plug-main">' +
        '<div class="sk-name">' + esc(e.name) + (e.core ? '<span class="sk-core">built-in</span>' : '') + '</div>' +
        '<div class="sk-desc">' + esc(desc) + '</div></div>' +
        '<button class="sk-switch' + (on ? ' on' : '') + '" data-toggle="' + esc(e.file) + '"' +
        ' role="switch" aria-checked="' + (on ? 'true' : 'false') + '"' +
        (e.core ? ' disabled aria-disabled="true"' : '') + '><span></span></button>' +
        '</div>'
      );
    }

    function renderThemes() {
      const themes = cat.themes || [];
      countThemes.textContent = String(themes.length);
      if (themeTabCount) themeTabCount.textContent = String(themes.length);
      themeGrid.innerHTML = themes.length
        ? themes.map(themeCard).join('')
        : '<div class="sk-empty">No themes staged yet.</div>';
    }

    function renderPlugins() {
      const exts = cat.extensions || [];
      countPlugins.textContent = String(exts.length);
      if (pluginTabCount) pluginTabCount.textContent = String(exts.length);
      pluginGrid.innerHTML = exts.length
        ? exts.map(pluginCard).join('')
        : '<div class="sk-empty">No plugins staged yet.</div>';
    }

    function renderAll() {
      renderThemes();
      renderPlugins();
    }

    function syncMotion() {
      if (!motionBtn) return;
      const on = typeof api.motionEnabled === 'function' ? api.motionEnabled() : true;
      motionBtn.textContent = on ? 'Motion on' : 'Motion off';
      motionBtn.classList.toggle('off', !on);
      motionBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    let ownerStatsBusy = false;
    let ownerStatsTimer = null;
    let ownerStatsLast = null;
    function renderOwnerStats() {
      if (!ownerUsers) return;
      const owner = typeof api.isOwner === 'function' && api.isOwner();
      ownerUsers.hidden = !owner;
      if (!owner) {
        ownerStatsLast = null;
        return;
      }
      const show = function (n) {
        ownerStatsLast = n;
        ownerUsers.innerHTML = EYE_SVG + '<b>' + esc(n == null ? '\u2014' : String(n)) + '</b>';
      };
      if (ownerStatsLast == null) ownerUsers.innerHTML = EYE_SVG + '<b>\u2026</b>';
      if (ownerStatsBusy) return;
      ownerStatsBusy = true;
      Promise.resolve(typeof api.getActiveUserCount === 'function' ? api.getActiveUserCount() : null)
        .then(function (n) {
          if (n != null) show(n);
          else if (ownerStatsLast == null) show(null);
        })
        .catch(function () {})
        .then(function () { ownerStatsBusy = false; });
    }

    /* ---------- open / close ---------- */
    function open() {
      if (isOpen) return;
      isOpen = true;
      place();
      root.classList.add('open');
      root.setAttribute('aria-hidden', 'false');
      const btn = document.getElementById(BTN_ID);
      if (btn) btn.classList.add('is-open');
      renderAll();
      renderOwnerStats();
      if (ownerStatsTimer) clearInterval(ownerStatsTimer);
      ownerStatsTimer = setInterval(function () {
        if (isOpen) renderOwnerStats();
      }, 5000);
      setTimeout(place, 60);
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      if (ownerStatsTimer) {
        clearInterval(ownerStatsTimer);
        ownerStatsTimer = null;
      }
      root.classList.remove('open');
      root.setAttribute('aria-hidden', 'true');
      const btn = document.getElementById(BTN_ID);
      if (btn) btn.classList.remove('is-open');
    }

    function toggle() {
      if (isOpen) close();
      else open();
    }

    root.querySelector('.sk-back').addEventListener('click', close);
    root.querySelector('.sk-close').addEventListener('click', close);

    for (const b of tabs) {
      b.addEventListener('click', function () {
        setFilter(b.getAttribute('data-filter'));
      });
    }

    document.addEventListener('keydown', function (e) {
      if (isOpen && e.key === 'Escape') close();
    });

    // Clicking anywhere outside the page dismisses it (like leaving a page).
    document.addEventListener('click', function (e) {
      if (!isOpen) return;
      const t = e.target;
      if (!t) return;
      if (root.contains(t)) return;
      const btn = document.getElementById(BTN_ID);
      if (btn && (t === btn || btn.contains(t))) return;
      close();
    });

    window.addEventListener('resize', function () {
      if (isOpen) place();
    });

    /* ---------- interactions ---------- */
    root.addEventListener('click', function (e) {
      const target = e.target;
      if (!target || !target.closest) return;

      const use = target.closest('[data-use]');
      if (use && !use.disabled) {
        const id = use.getAttribute('data-use');
        if (api.setTheme(id)) {
          note.textContent = 'Theme applied.';
          renderThemes();
        }
        return;
      }

      const toggleBtn = target.closest('[data-toggle]');
      if (toggleBtn && !toggleBtn.disabled) {
        const file = toggleBtn.getAttribute('data-toggle');
        const ext = (cat.extensions || []).find(function (x) {
          return x.file === file;
        });
        if (!ext) return;
        const enabled = !api.isPluginEnabled(ext);
        const map = api.settings.get('plugins', {}) || {};
        map[file] = enabled;
        api.settings.set('plugins', map);
        toggleBtn.classList.toggle('on', enabled);
        toggleBtn.setAttribute('aria-checked', enabled ? 'true' : 'false');
        note.textContent = 'Reload to apply plugin changes.';
        reloadBtn.hidden = false;
      }
    });

    reloadBtn.addEventListener('click', function () {
      location.reload();
    });

    if (motionBtn) {
      motionBtn.addEventListener('click', function () {
        if (typeof api.setMotion !== 'function') return;
        const on = !api.motionEnabled();
        api.setMotion(on);
        syncMotion();
        note.textContent = on ? 'Theme motion on.' : 'Theme motion off.';
      });
    }

    ensureMounted();
    setInterval(ensureMounted, 800);
    renderAll();
    syncMotion();
    setFilter('all');
  });
})();
