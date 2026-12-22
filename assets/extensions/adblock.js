/*
 * plugin: adblock
 *
 * Blocks ads at the source, not just the speakers:
 *
 *   1. Native: finds the client's own AdManagers through the React platform
 *      tree, shuts down its ad managers, and flips the client's ad engine gate
 *      (`ad_enabled=false`). A watchdog re-asserts this when Spotify turns ads
 *      back on.
 *   2. Inventory: Spotify pre-fetches ads into "slots" before they play, so a
 *      disabled ad manager can still leave ads queued. The blocker clears the
 *      stream, preroll and display slots and wipes any ad the moment it lands.
 *   3. Playback: if an ad still reaches the player, the ad engine's own skip
 *      is used first, falling back to skipping the player item.
 *   4. DOM: hides every known ad surface (home shelves, banners, sponsored
 *      cards, the right-hand "Advertisement" panel).
 *
 * Muting is only a last resort for a real ad in the player, never for a
 * display/banner ad, so normal music is not silenced for a visual ad. The
 * exact pre-mute state is stored in localStorage and restored on the next
 * launch, so a relog never leaves the app silent.
 */
(function () {
  'use strict';

  const api = window.SpiceKit;
  if (!api) return;
  if (!api.pluginEnabled('adblock.js')) return;

  const STYLE_ID = 'spicekit-adblock-style';
  const TICK_MS = 500;
  const WATCH_MS = 2000;
  const GATE_MS = 15000;

  const HIDE = [
    '[data-testid="home-ads-container"]',
    '[data-testid="ad-banner"]',
    '[data-testid="ad-container"]',
    '[data-testid="ad-card"]',
    '[data-testid="ad-slot"]',
    '[data-testid="ad-break"]',
    '[data-testid="ad-feedback"]',
    '[data-testid="advertiser-name"]',
    '[data-testid="ads-container"]',
    '[data-testid="sponsored-card"]',
    '[data-testid="now-playing-ad"]',
    '[data-testid="ad-notification"]',
    '[data-testid="video-ad-container"]',
    '[data-testid="ad-video"]',
    '[aria-label="Advertisement" i]',
    '[aria-label*="advertisement" i]',
    '[data-testid*="ad-banner" i]',
    '[data-testid*="banner-ad" i]',
    '[class*="ad-banner" i]',
    '[class*="advertisement" i]',
    '[class*="video-ad" i]',
    '.ad-banner',
    '#ad-banner',
  ];

  // Hide a whole right-hand sidebar only when it is showing an ad marker.
  const SIDEBAR_AD = [
    'aside:has([data-testid="ad-break"])',
    'aside:has([data-testid="advertiser-name"])',
    'aside:has([data-testid="ad-banner"])',
    'aside:has([aria-label="Advertisement" i])',
  ];

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent = HIDE.concat(SIDEBAR_AD).join(',') + '{display:none !important}';
    (document.head || document.documentElement).appendChild(el);
  }

  function visible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  /* ---------- DOM text ads (the right-hand panel) ---------- */
  const hiddenPanels = new Set();

  function hideTextAds() {
    const heads = document.querySelectorAll('h1,h2,h3,h4,h5,[role="heading"]');
    let present = false;
    for (const el of heads) {
      if (!/^advertisement$/i.test((el.textContent || '').trim())) continue;
      present = true;
      if (!visible(el)) continue;

      // Prefer the right sidebar; otherwise the nearest card-sized ancestor.
      let panel = el.closest('aside');
      if (!panel) {
        let p = el.parentElement;
        for (let i = 0; p && i < 6; i++, p = p.parentElement) {
          const r = p.getBoundingClientRect();
          if (r.width > 200 && r.height > 120) {
            panel = p;
            break;
          }
        }
      }
      if (panel && panel !== document.body && panel !== document.documentElement) {
        panel.style.setProperty('display', 'none', 'important');
        hiddenPanels.add(panel);
      }
    }
    if (!present && hiddenPanels.size) {
      for (const el of hiddenPanels) el.style.removeProperty('display');
      hiddenPanels.clear();
    }
  }

  /* ---------- native platform / ad managers ---------- */
  let platform = null;
  let managers = null;
  let player = null;
  let connector = null;
  let busy = false;
  let lastGate = 0;
  let managersAt = 0;
  let subscribed = false;
  let vtoDone = false;
  let embeddedDone = false;

  // Slot ids Spotify uses for audio, preroll and display ads.
  const AD_SLOTS = ['stream', 'preroll', 'leaderboard', 'embedded-npv', 'hpto'];
  const SLOT_REASON = 'spicekit-adblock';
  let slotConnector = null;
  let slotSubs = [];
  let slotClearedAt = 0;

  // Empties Spotify's pre-fetched ad inventory. Disabling the ad managers
  // doesn't remove ads that were already fetched, and those are exactly the
  // ones that play between tracks.
  function clearSlot(slot) {
    if (!connector || typeof connector.clearSlot !== 'function') return;
    call(() => Promise.resolve(connector.clearSlot(slot, SLOT_REASON)).catch(() => {}));
  }

  function clearAdSlots(force) {
    if (!connector) return;
    const now = Date.now();
    if (!force && now - slotClearedAt < 2000) return;
    slotClearedAt = now;
    for (const slot of AD_SLOTS) clearSlot(slot);
  }

  function watchSlots() {
    if (!connector || typeof connector.subscribeToSlot !== 'function') return;
    if (slotConnector === connector) return;
    for (const sub of slotSubs) call(() => sub && typeof sub.cancel === 'function' && sub.cancel());
    slotSubs = [];
    slotConnector = connector;
    for (const slot of AD_SLOTS) {
      const sub = call(() =>
        connector.subscribeToSlot(slot, function (msg) {
          // A fresh ad landing in a slot: wipe it before it can play.
          const event = msg && msg.adSlotEvent;
          if (event && event.ad) clearSlot(slot);
        })
      );
      if (sub) slotSubs.push(sub);
    }
  }

  function findPlatform() {
    if (platform && typeof platform.getAdManagers === 'function') return platform;

    const starts = [
      document.querySelector('[data-testid="now-playing-bar"]'),
      document.querySelector('[data-testid="now-playing-widget"]'),
      document.querySelector('#main'),
      document.body,
    ];

    for (const start of starts) {
      if (!start) continue;
      const key = Object.keys(start).find((k) => k.startsWith('__reactFiber$'));
      if (!key) continue;
      let fiber = start[key];
      for (let i = 0; fiber && i < 400; i++, fiber = fiber.return) {
        const props = fiber.memoizedProps;
        if (props && props.platform && typeof props.platform.getAdManagers === 'function') {
          platform = props.platform;
          return platform;
        }
      }
    }
    return null;
  }

  function resolveApi(description) {
    const p = findPlatform();
    if (!p || typeof p.getRegistry !== 'function') return null;
    try {
      const registry = p.getRegistry();
      if (!registry || !registry._map) return null;
      for (const sym of registry._map.keys()) {
        if (sym && sym.description === description) return registry.resolve(sym);
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  function resolveNative() {
    if (!findPlatform()) return false;

    // Re-read the managers occasionally: a re-init replaces the object.
    const now = Date.now();
    if (!managers || now - managersAt > 10000) {
      let next = null;
      try {
        next = platform.getAdManagers();
      } catch {
        next = null;
      }
      if (next) {
        if (next !== managers) {
          managers = next;
          subscribed = false;
          vtoDone = false;
          embeddedDone = false;
        }
        connector =
          (managers.inStreamApi && managers.inStreamApi.adsCoreConnector) ||
          (managers.audio && managers.audio.inStreamApi && managers.audio.inStreamApi.adsCoreConnector) ||
          null;
        managersAt = now;
      }
    }

    if (!player) player = resolveApi('PlayerAPI');
    return !!(managers || player);
  }

  function call(fn) {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  function disableManager(mgr, method) {
    if (!mgr || typeof mgr[method] !== 'function') return;
    if (mgr.enabled === false) return;
    call(() => mgr[method]());
  }

  // Spotify calls enable() again on player/product-state updates. Redirect
  // those calls back to disable() so the ad engine cannot come back.
  function blockEnable(mgr, enableName, disableName) {
    enableName = enableName || 'enable';
    disableName = disableName || 'disable';
    if (!mgr || typeof mgr[enableName] !== 'function') return;
    if (mgr[enableName].__spicekitBlocked) return;
    const disable = typeof mgr[disableName] === 'function' ? mgr[disableName].bind(mgr) : null;
    const blocked = function () {
      try {
        if (disable) {
          const result = disable();
          if (result && typeof result.then === 'function') return result;
        }
      } catch {
        /* ignore */
      }
      return Promise.resolve();
    };
    blocked.__spicekitBlocked = true;
    try {
      mgr[enableName] = blocked;
    } catch {
      /* ignore */
    }
  }

  function assertOff(force) {
    if (busy) return;
    if (!resolveNative()) return;
    busy = true;
    try {
      if (managers) {
        blockEnable(managers.audio);
        blockEnable(managers.inStreamApi);
        blockEnable(managers.leaderboard, 'enableLeaderboard', 'disableLeaderboard');
        disableManager(managers.audio, 'disable');
        disableManager(managers.inStreamApi, 'disable');
        disableManager(managers.leaderboard, 'disableLeaderboard');
        if (!vtoDone && managers.vto && managers.vto.manager) {
          call(() => managers.vto.manager.disable());
          vtoDone = true;
        }
        if (!embeddedDone && managers.embeddedAd && managers.embeddedAd.embeddedAdManager) {
          call(() => managers.embeddedAd.embeddedAdManager.disable());
          embeddedDone = true;
        }
        if (managers.sponsoredPlaylist) disableManager(managers.sponsoredPlaylist, 'disable');
      }

      if (connector && !subscribed && typeof connector.subscribeToState === 'function') {
        subscribed = true;
        call(() =>
          connector.subscribeToState(function (msg) {
            const value = msg && msg.state && msg.state.ad_enabled && msg.state.ad_enabled.value;
            if (String(value) === 'true') {
              lastGate = 0;
              assertOff(true);
            }
          })
        );
      }

      const now = Date.now();
      if (connector && typeof connector.putState === 'function' && (force || now - lastGate > GATE_MS)) {
        lastGate = now;
        try {
          Promise.resolve(connector.putState('ad_enabled', 'false')).catch(() => {});
        } catch {
          /* ignore */
        }
      }

      if (connector) {
        watchSlots();
        clearAdSlots(force);
      }
    } finally {
      busy = false;
    }
  }

  /* ---------- native playback ads ---------- */
  const tries = new Map();

  function currentAd() {
    if (!player || typeof player.getState !== 'function') return null;
    let state;
    try {
      state = player.getState();
    } catch {
      return null;
    }
    const item = state && state.item;
    if (!item) return null;

    const md = item.metadata || {};
    // Podcast host-read ads are part of the episode; leave those alone.
    if (item.isPodcastAd === true || md.is_podcast_advertisement === 'true' || md.is_podcast_advertisement === true) {
      return null;
    }

    const isAd =
      item.type === 'ad' ||
      /^spotify:ad:/.test(item.uri || '') ||
      md.is_advertisement === 'true' ||
      md.is_advertisement === true;
    if (!isAd) return null;

    const id = [item.uid, item.id, md.ad_id, item.uri].filter(Boolean).join('|') || 'ad';
    return { id };
  }

  function skipAd(ad) {
    const n = tries.get(ad.id) || 0;
    if (n >= 6) return;
    tries.set(ad.id, n + 1);

    // Prefer the ad engine's own skip: it ends just the ad, not the track.
    let skip = null;
    if (n < 2) {
      if (managers && managers.inStreamApi && typeof managers.inStreamApi.skipToNext === 'function') {
        skip = () => managers.inStreamApi.skipToNext();
      } else if (connector && typeof connector.skipToNext === 'function') {
        skip = () => connector.skipToNext();
      }
    }
    if (!skip && player && typeof player.skipToNext === 'function') {
      skip = () => player.skipToNext();
    }
    if (skip) call(() => Promise.resolve(skip()).catch(() => {}));
    if (tries.size > 32) tries.delete(tries.keys().next().value);
  }

  /* ---------- mute fallback ---------- */
  const MUTE_KEY = 'spicekit:adblock:muted';
  let mutedByUs = false;
  let adActive = false;
  let toastShown = false;

  function saveMuteState() {
    try {
      localStorage.setItem(
        MUTE_KEY,
        JSON.stringify({ at: Date.now(), muted: api.player.isMuted(), volume: api.player.getVolume() })
      );
    } catch {
      /* ignore */
    }
  }

  function clearMuteState() {
    try {
      localStorage.removeItem(MUTE_KEY);
    } catch {
      /* ignore */
    }
  }

  const loadedAt = Date.now();
  let recoveryDone = false;

  // Spotify remembers the mute button across restarts, so a mute we applied
  // during an ad would come back on the next launch. Put the player back the
  // way the user left it before we ever touched it.
  function recoverMuteState() {
    if (recoveryDone) return;
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(MUTE_KEY) || 'null');
    } catch {
      saved = null;
    }
    if (!saved) {
      recoveryDone = true;
      return;
    }

    // Give up after the first few seconds: past that, the state is the user's.
    if (Date.now() - loadedAt > 20000) {
      recoveryDone = true;
      clearMuteState();
      return;
    }

    // Wait for the real player controls before touching anything.
    if (!document.querySelector('[data-testid="volume-bar-toggle-mute-button"]')) return;

    recoveryDone = true;
    clearMuteState();

    if (saved.muted === false && api.player.isMuted()) {
      api.player.setMuted(false);
    }
    if (saved.muted === false && saved.volume > 0) {
      const now = api.player.getVolume();
      if (now === null || now === 0) api.player.setVolume(saved.volume);
    }
  }

  function muteForAd() {
    if (mutedByUs) return;
    if (api.player.isMuted()) return; // user already silent, leave it that way

    saveMuteState();
    if (!api.player.setMuted(true)) {
      clearMuteState();
      return;
    }
    mutedByUs = true;

    if (!toastShown) {
      toastShown = true;
      api.toast('Ad blocked', 1400);
    }
    // Free-tier ads sometimes expose a skip control; use it when present.
    try {
      const buttons = document.querySelectorAll('button, a');
      for (const el of buttons) {
        if (!visible(el)) continue;
        const label = (el.textContent || '') + ' ' + (el.getAttribute('aria-label') || '');
        if (/\bskip ad(s)?\b/i.test(label)) {
          el.click();
          break;
        }
      }
    } catch {
      /* ignore */
    }
  }

  function restore() {
    if (!mutedByUs) return;
    mutedByUs = false;
    toastShown = false;
    clearMuteState();

    // If the user already unmuted during the ad, don't touch the control.
    if (!api.player.isMuted()) return;
    api.player.setMuted(false);

    // Some builds leave the slider at 0 after a mute; put the level back.
    const saved = api.settings.get('volume', null);
    if (typeof saved === 'number' && saved > 0.001) {
      const now = api.player.getVolume();
      if (now == null || now <= 0.001) api.player.setVolume(saved);
    }
  }

  function tick() {
    if (api.updateRequired || !api.memberOk()) return;
    recoverMuteState();
    hideTextAds();
    const nativeAd = currentAd();

    if (nativeAd) skipAd(nativeAd);

    // Only a real ad in the player may mute music. A display/banner ad is
    // hidden, never allowed to silence what you are listening to.
    if (nativeAd) {
      adActive = true;
      // Keep the runtime's startup volume restore from unmuting an ad.
      if (api._volumeHold) api._volumeHold(true);
      muteForAd();
    } else if (adActive) {
      adActive = false;
      if (api._volumeHold) api._volumeHold(false);
      for (const id of [...tries.keys()]) tries.delete(id);
      restore();
    }

    assertOff(false);
  }

  injectStyle();

  api.onReady(function () {
    if (api.updateRequired || !api.memberOk()) return;
    assertOff(true);
    tick();
    setInterval(tick, TICK_MS);
    setInterval(function () {
      if (api.updateRequired || !api.memberOk()) return;
      assertOff(false);
    }, WATCH_MS);
    // Catch ad surfaces that appear with SPA navigation even before the poll.
    try {
      const mo = new MutationObserver(function () {
        if (!document.getElementById(STYLE_ID)) injectStyle();
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    } catch {
      /* ignore */
    }
  });
})();
