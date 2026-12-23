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
      /* Update gate: full-screen lock with a step-by-step update tutorial. */
      'html.spicekit-update-required,html.spicekit-update-required body{overflow:hidden!important}',
      '#spicekit-update{position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:28px 20px;box-sizing:border-box;',
      'z-index:2147483647;display:flex;align-items:flex-start;justify-content:center;overflow:auto;',
      'color:#f3f0f6;font:14px/1.55 system-ui,"Segoe UI",sans-serif;text-align:left;',
      'background:radial-gradient(ellipse at 50% 14%,#2b131b 0%,#120a0f 44%,#070509 100%);',
      'user-select:none;-webkit-user-select:none}',
      '#spicekit-update *{box-sizing:border-box}',
      '#spicekit-update .sk-up-card{width:min(640px,100%);margin:auto;padding:34px 38px 28px;border-radius:22px;',
      'background:linear-gradient(180deg,#1e1218 0%,#120b10 100%);border:1px solid rgba(255,86,108,.34);',
      'box-shadow:0 34px 100px rgba(0,0,0,.72),0 0 90px rgba(255,45,72,.13),inset 0 1px 0 rgba(255,255,255,.06);text-align:center}',
      '#spicekit-update .sk-up-kicker{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;',
      'font:800 10.5px/1 system-ui,"Segoe UI",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#fff;',
      'background:linear-gradient(135deg,#ff3b5c,#b91632);box-shadow:0 6px 22px rgba(255,45,72,.35)}',
      '#spicekit-update .sk-up-kicker::before{content:"";width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 8px #fff}',
      '#spicekit-update h1{margin:18px 0 8px;font-size:clamp(23px,3vw,31px);line-height:1.12;letter-spacing:-.025em;font-weight:800}',
      '#spicekit-update .sk-up-lead{margin:0 auto;max-width:500px;color:#c8c1cc;font-size:14.5px}',
      '#spicekit-update .sk-up-vers{display:flex;justify-content:center;align-items:center;gap:10px;margin:20px 0 22px;flex-wrap:wrap}',
      '#spicekit-update .sk-up-pill{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;',
      'background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:#a9a2b2;font-size:11.5px;font-weight:600}',
      '#spicekit-update .sk-up-pill-new{background:rgba(255,59,92,.14);border-color:rgba(255,86,108,.38);color:#ffc9d2}',
      '#spicekit-update .sk-up-ver{color:#fff;font-variant-numeric:tabular-nums;font-weight:800}',
      '#spicekit-update .sk-up-arrow{color:#ff6b83;font-weight:800}',
      '#spicekit-update .sk-up-steps{list-style:none;margin:0;padding:0;display:grid;gap:10px;text-align:left}',
      '#spicekit-update .sk-up-steps li{display:flex;gap:13px;align-items:flex-start;padding:13px 15px;border-radius:14px;',
      'background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07)}',
      '#spicekit-update .sk-up-n{flex:0 0 26px;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;',
      'font:800 12px/1 system-ui,"Segoe UI",sans-serif;color:#fff;background:linear-gradient(135deg,#ff3b5c,#c01c38);',
      'box-shadow:0 4px 14px rgba(255,45,72,.3);margin-top:1px}',
      '#spicekit-update .sk-up-step{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}',
      '#spicekit-update .sk-up-step b{font-size:13.5px;font-weight:800;color:#fff}',
      '#spicekit-update .sk-up-step span{font-size:12.5px;color:#aaa2b4;line-height:1.45}',
      '#spicekit-update .sk-up-step em{font-style:normal;color:#fff;font-weight:700}',
      '#spicekit-update .sk-up-cmd{display:flex;align-items:center;gap:8px;margin:7px 0 4px;flex-wrap:wrap}',
      '#spicekit-update code{font:700 14px/1 ui-monospace,Consolas,"Cascadia Mono",monospace;color:#ffe3e8;',
      'background:rgba(0,0,0,.52);border:1px solid rgba(255,86,108,.3);padding:11px 14px;border-radius:9px;',
      'user-select:text;-webkit-user-select:text}',
      '#spicekit-update button{all:unset;box-sizing:border-box;cursor:pointer;padding:10px 17px;',
      'border-radius:999px;background:rgba(255,255,255,.1);color:#f3f0f6;font:700 12px/1 system-ui,"Segoe UI",sans-serif;',
      'transition:background .15s,transform .15s,filter .15s}',
      '#spicekit-update button:hover{background:rgba(255,255,255,.18)}',
      '#spicekit-update button:active{transform:translateY(1px)}',
      '#spicekit-update button[disabled]{opacity:.6;cursor:default}',
      '#spicekit-update .sk-up-cmd button{padding:10px 15px}',
      '#spicekit-update .sk-up-actions{display:flex;justify-content:center;margin:20px 0 0}',
      '#spicekit-update .sk-up-retry{background:linear-gradient(135deg,#ff3b5c,#c81e3b);color:#fff;padding:13px 24px;font-size:13px;',
      'box-shadow:0 10px 26px rgba(255,45,72,.26)}',
      '#spicekit-update .sk-up-retry:hover{background:linear-gradient(135deg,#ff3b5c,#c81e3b);filter:brightness(1.12)}',
      '#spicekit-update .sk-up-status{min-height:18px;margin:10px 0 0;text-align:center;font-size:12px;font-weight:600}',
      '#spicekit-update .sk-up-status.bad{color:#ff9aaa}',
      '#spicekit-update .sk-up-status.ok{color:#8ef0b0}',
      '#spicekit-update .sk-up-fine{margin:12px 0 0;padding-top:14px;border-top:1px solid rgba(255,255,255,.07);',
      'font-size:11.5px;line-height:1.55;color:#7d7585;text-align:center}',
      '#spicekit-update .sk-up-fine code{font-size:11px;padding:2px 6px;border-radius:5px;border-color:rgba(255,255,255,.12);color:#c9c1d2;background:rgba(255,255,255,.05)}',
      /* Discord membership gate: full-screen lock with join / login steps. */
      'html.spicekit-member-locked,html.spicekit-member-locked body{overflow:hidden!important}',
      '#spicekit-member{position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:28px 20px;box-sizing:border-box;',
      'z-index:2147483646;display:flex;align-items:flex-start;justify-content:center;overflow:auto;',
      'color:#f3f0f6;font:14px/1.55 system-ui,"Segoe UI",sans-serif;text-align:left;',
      'background:radial-gradient(ellipse at 50% 14%,#1b2250 0%,#0b0e20 46%,#05060c 100%);',
      'user-select:none;-webkit-user-select:none}',
      '#spicekit-member *{box-sizing:border-box}',
      '#spicekit-member .sk-mem-card{width:min(620px,100%);margin:auto;padding:34px 38px 28px;border-radius:22px;',
      'background:linear-gradient(180deg,#161a3a 0%,#0d1024 100%);border:1px solid rgba(88,101,242,.42);',
      'box-shadow:0 34px 100px rgba(0,0,0,.72),0 0 90px rgba(88,101,242,.15),inset 0 1px 0 rgba(255,255,255,.06);text-align:center}',
      '#spicekit-member .sk-mem-kicker{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;',
      'font:800 10.5px/1 system-ui,"Segoe UI",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#fff;',
      'background:linear-gradient(135deg,#5865f2,#3944c9);box-shadow:0 6px 22px rgba(88,101,242,.38)}',
      '#spicekit-member .sk-mem-kicker::before{content:"";width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 8px #fff}',
      '#spicekit-member h1{margin:18px 0 8px;font-size:clamp(23px,3vw,30px);line-height:1.12;letter-spacing:-.025em;font-weight:800}',
      '#spicekit-member .sk-mem-lead{margin:0 auto;max-width:500px;color:#c5c8e0;font-size:14.5px}',
      '#spicekit-member .sk-mem-steps{list-style:none;margin:22px 0 0;padding:0;display:grid;gap:10px;text-align:left}',
      '#spicekit-member .sk-mem-steps li{display:flex;gap:13px;align-items:flex-start;padding:13px 15px;border-radius:14px;',
      'background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}',
      '#spicekit-member .sk-mem-n{flex:0 0 26px;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;',
      'font:800 12px/1 system-ui,"Segoe UI",sans-serif;color:#fff;background:linear-gradient(135deg,#5865f2,#3944c9);',
      'box-shadow:0 4px 14px rgba(88,101,242,.32);margin-top:1px}',
      '#spicekit-member .sk-mem-step{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}',
      '#spicekit-member .sk-mem-step b{font-size:13.5px;font-weight:800;color:#fff}',
      '#spicekit-member .sk-mem-step span{font-size:12.5px;color:#a9adc6;line-height:1.45}',
      '#spicekit-member .sk-mem-step a{color:#a8b3ff;text-decoration:underline}',
      '#spicekit-member .sk-mem-cmd{display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap}',
      '#spicekit-member code{font:700 14px/1 ui-monospace,Consolas,"Cascadia Mono",monospace;color:#dfe3ff;',
      'background:rgba(0,0,0,.52);border:1px solid rgba(88,101,242,.36);padding:10px 13px;border-radius:9px;',
      'user-select:text;-webkit-user-select:text}',
      '#spicekit-member .sk-mem-actions{display:flex;justify-content:center;align-items:center;gap:10px;margin-top:22px;flex-wrap:wrap}',
      '#spicekit-member .sk-mem-join{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;',
      'padding:12px 22px;border-radius:999px;background:linear-gradient(135deg,#5865f2,#4450d8);color:#fff;',
      'font:800 13px/1 system-ui,"Segoe UI",sans-serif;box-shadow:0 10px 26px rgba(88,101,242,.3)}',
      '#spicekit-member .sk-mem-join:hover{filter:brightness(1.12)}',
      '#spicekit-member button{all:unset;box-sizing:border-box;cursor:pointer;padding:11px 18px;border-radius:999px;',
      'background:rgba(255,255,255,.1);color:#f3f0f6;font:700 12.5px/1 system-ui,"Segoe UI",sans-serif;',
      'transition:background .15s,transform .15s}',
      '#spicekit-member button:hover{background:rgba(255,255,255,.18)}',
      '#spicekit-member button:active{transform:translateY(1px)}',
      '#spicekit-member button[disabled]{opacity:.6;cursor:default}',
      '#spicekit-member .sk-mem-retry{background:linear-gradient(135deg,#5865f2,#3d49cf);color:#fff;',
      'box-shadow:0 10px 26px rgba(88,101,242,.26)}',
      '#spicekit-member .sk-mem-retry:hover{background:linear-gradient(135deg,#5865f2,#3d49cf);filter:brightness(1.12)}',
      '#spicekit-member .sk-mem-status{min-height:18px;margin:10px 0 0;text-align:center;font-size:12px;font-weight:600}',
      '#spicekit-member .sk-mem-status.bad{color:#ff9aaa}',
      '#spicekit-member .sk-mem-status.ok{color:#8ef0b0}',
      '#spicekit-member .sk-mem-fine{margin:14px 0 0;padding-top:14px;border-top:1px solid rgba(255,255,255,.08);',
      'font-size:11.5px;line-height:1.55;color:#7d82a3;text-align:center}',
      '#spicekit-member .sk-mem-fine code{font-size:11px;padding:2px 6px;border-radius:5px;border-color:rgba(255,255,255,.12);color:#c9cdea;background:rgba(255,255,255,.05)}',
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

  api.version = '0.28.13';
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
  // The repo comes from install.json (staged into the catalog). Installs made
  // with the old account URL still carry that name, and local/ZIP installs may
  // have no repo at all; both fall back to the public repo so the update gate
  // keeps working everywhere.
  const CANONICAL_REPO = 'shadoworder22-base/spicekit';
  const LEGACY_REPOS = { 'adrianokokunja012-debug/spicekit': true };
  function normalizeUpdateRepo(value) {
    const repo = typeof value === 'string' ? value.trim() : '';
    if (!repo || LEGACY_REPOS[repo.toLowerCase()]) return CANONICAL_REPO;
    return repo;
  }
  const UPDATE_REPO = normalizeUpdateRepo(catalog && catalog.repo);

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
  let lastCheckError = null;
  let lastAttemptAt = 0;
  let internalAction = false;

  // Honour the last successful check immediately, before any plugin starts.
  (function bootUpdateState() {
    const cached = api.settings.get('latest', null);
    if (cached && typeof cached.version === 'string' && compareVersions(cached.version, api.version) > 0) {
      api.latestVersion = cached.version;
      api.updateRequired = true;
    }
  })();

  function updateSources() {
    const override = api.settings.get('updateUrl', '');
    if (override) return [override];
    // raw.githubusercontent is canonical; jsDelivr is a second CDN in case the
    // first one is blocked, slow or still serving the previous release.
    return [
      'https://raw.githubusercontent.com/' + UPDATE_REPO + '/main/package.json',
      'https://cdn.jsdelivr.net/gh/' + UPDATE_REPO + '@main/package.json',
    ];
  }

  async function fetchPublishedVersion() {
    let best = null;
    let lastErr = null;
    for (const source of updateSources()) {
      try {
        const url = source + (source.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const latest = data && typeof data.version === 'string' ? data.version : null;
        if (!latest) throw new Error('no version');
        // Check every source and keep the newest: a CDN can briefly serve the
        // previous release while the other one already has the new version.
        if (!best || compareVersions(latest, best) > 0) best = latest;
      } catch (err) {
        lastErr = err;
      }
    }
    if (best) return best;
    throw lastErr || new Error('no update source');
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

  // Clicking Spotify's own pause control while the input guard is active would
  // be swallowed, so mark our internal click as allowed.
  function pausePlaybackForUpdate() {
    try {
      if (!api.player || api.player.isPlaying() !== true) return;
      internalAction = true;
      api.player.pause();
    } catch {
      /* ignore */
    } finally {
      internalAction = false;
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
    // Stop whatever is playing and drop focus so Spotify shortcuts cannot fire.
    try {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    } catch {
      /* ignore */
    }
    pausePlaybackForUpdate();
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
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'spicekit update required');
    el.innerHTML = [
      '<div class="sk-up-card">',
      '<span class="sk-up-kicker">Update required</span>',
      '<h1>Update spicekit to unlock Spotify</h1>',
      '<p class="sk-up-lead">This version of spicekit is out of date, so Spotify has been locked until you update. It only takes a minute.</p>',
      '<div class="sk-up-vers">',
      '  <span class="sk-up-pill">Installed <b class="sk-up-ver sk-up-cur"></b></span>',
      '  <span class="sk-up-arrow">&rarr;</span>',
      '  <span class="sk-up-pill sk-up-pill-new">Latest <b class="sk-up-ver sk-up-latest"></b></span>',
      '</div>',
      '<ol class="sk-up-steps">',
      '  <li><span class="sk-up-n">1</span><div class="sk-up-step">',
      '    <b>Open PowerShell</b>',
      '    <span>Press the <em>Windows key</em> on your keyboard, type <em>PowerShell</em>, then open <em>Windows PowerShell</em>.</span>',
      '  </div></li>',
      '  <li><span class="sk-up-n">2</span><div class="sk-up-step">',
      '    <b>Type this command and press Enter</b>',
      '    <div class="sk-up-cmd"><code>spicekit update</code>',
      '    <button type="button" data-up="copy">Copy</button></div>',
      '    <span>Already have a PowerShell window open? Just type the command in and hit Enter.</span>',
      '  </div></li>',
      '  <li><span class="sk-up-n">3</span><div class="sk-up-step">',
      '    <b>Wait for Spotify to reopen</b>',
      '    <span>Spotify closes, installs the update and opens again by itself. This screen disappears when the new version is ready.</span>',
      '  </div></li>',
      '</ol>',
      '<div class="sk-up-actions"><button type="button" class="sk-up-retry" data-up="retry">I updated - check again</button></div>',
      '<p class="sk-up-status" aria-live="polite"></p>',
      '<p class="sk-up-fine">Your account, music and playlists are untouched. If PowerShell says <code>spicekit</code> is not recognized, close it, open a new PowerShell window and try again. Still stuck? Run <code>spicekit restore</code> to go back to plain Spotify.</p>',
      '</div>',
    ].join('');
    const cur = el.querySelector('.sk-up-cur');
    if (cur) cur.textContent = api.version;
    const latest = el.querySelector('.sk-up-latest');
    if (latest) latest.textContent = api.latestVersion || 'newer';
    (document.body || document.documentElement).appendChild(el);
    el.addEventListener('click', function (e) {
      const btn = e.target && e.target.closest ? e.target.closest('[data-up]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-up');
      if (action === 'copy') {
        const ok = copyText('spicekit update');
        api.toast(ok ? 'Copied "spicekit update".' : 'Type: spicekit update');
      } else if (action === 'retry') {
        const status = el.querySelector('.sk-up-status');
        btn.disabled = true;
        btn.textContent = 'Checking...';
        if (status) {
          status.textContent = '';
          status.className = 'sk-up-status';
        }
        checkForUpdates(true).then(function (stillRequired) {
          btn.disabled = false;
          btn.textContent = stillRequired ? 'I updated - check again' : 'Up to date - reloading...';
          if (!status) return;
          if (stillRequired) {
            status.textContent = lastCheckError
              ? 'Could not reach the update server. Check your connection and try again.'
              : 'Still on the old version. Run "spicekit update" in PowerShell, then try again.';
            status.className = 'sk-up-status bad';
          } else {
            status.textContent = 'Up to date! Reloading Spotify...';
            status.className = 'sk-up-status ok';
          }
        });
      }
    });
  }

  async function checkForUpdates(manual) {
    if (!updateSources().length) {
      if (manual) api.toast('No update source configured yet.');
      return api.updateRequired;
    }
    lastAttemptAt = Date.now();
    try {
      const latest = await fetchPublishedVersion();
      lastCheckError = null;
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
        return false;
      } else if (required) {
        const slot = document.querySelector('#spicekit-update .sk-up-latest');
        if (slot) slot.textContent = latest;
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
      lastCheckError = err;
      if (manual) api.toast('Could not check for updates. Are you online?');
      return api.updateRequired;
    }
  }

  // Exposed so the Shop and the update card can re-check on demand.
  api.checkForUpdates = function () {
    return checkForUpdates(true);
  };

  // While locked, swallow keyboard and pointer input aimed at Spotify so the
  // lock cannot be dismissed or bypassed. Only the lock card is usable.
  function guardActive() {
    return api.updateRequired || !memberAccessOk();
  }
  function guardKey(e) {
    if (!guardActive()) return;
    const t = e.target;
    const btn = t && t.closest ? t.closest('#spicekit-update [data-up], #spicekit-member [data-member]') : null;
    const joinLink = t && t.closest ? t.closest('#spicekit-member a.sk-mem-join') : null;
    e.stopImmediatePropagation();
    if (e.type === 'keydown' && joinLink && e.key === 'Enter') return;
    if (e.type === 'keydown' && btn && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      btn.click();
      return;
    }
    e.preventDefault();
  }
  ['keydown', 'keyup', 'keypress'].forEach(function (type) {
    window.addEventListener(type, guardKey, true);
  });

  function guardPointer(e) {
    if (!guardActive() || internalAction) return;
    const t = e.target;
    if (t && t.closest && t.closest('#spicekit-update, #spicekit-member')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }
  [
    'click',
    'mousedown',
    'mouseup',
    'pointerdown',
    'pointerup',
    'touchstart',
    'touchend',
    'wheel',
    'contextmenu',
  ].forEach(function (type) {
    window.addEventListener(type, guardPointer, true);
  });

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
  // spicekit only works for members of the spicekit Discord server. `spicekit
  // login` saves OAuth tokens and writes membership.js next to this file; the
  // runtime re-checks the account with Discord at launch, on focus, and every
  // 5 seconds, and locks the whole client the moment membership or the Discord
  // authorization is gone.
  const MEMBER_GUILD = '1560691424817586247';
  const MEMBER_INVITE = 'https://discord.gg/u6jFsJWPB8';
  const MEMBER_API = 'https://discord.com/api/v10';
  const MEMBER_TOKEN_URL = 'https://discord.com/api/oauth2/token';
  const MEMBER_GRACE_MS = 24 * 60 * 60 * 1000;
  const MEMBER_REFRESH_SKEW_MS = 5 * 60 * 1000;
  const MEMBER_LOCAL_KEY = 'memberAuth';
  const MEMBER_CHECK_MS = 5 * 1000;
  const MEMBER_FOCUS_MS = 2 * 1000;
  const MEMBER_HANDOFF_URL = 'http://127.0.0.1:8789/membership';
  const MEMBER_HANDOFF_MS = 1500;
  const MEMBER_HANDOFF_FAILURES = { not_in_server: true, login_expired: true, not_logged_in: true };

  function memberTime(value) {
    const t = Date.parse(value || '');
    return Number.isFinite(t) ? t : 0;
  }

  function membershipRecordOk(rec) {
    if (!rec || rec.ok !== true) return false;
    if (rec.guild !== MEMBER_GUILD) return false;
    if (!rec.accessToken && !rec.refreshToken) return false;
    return memberTime(rec.validUntil) > Date.now();
  }

  function normalizeMemberRecord(rec) {
    if (!rec || typeof rec !== 'object') {
      return { signedOut: true, ok: false, guild: MEMBER_GUILD, checkedAt: new Date(0).toISOString() };
    }
    if (rec.guild && rec.guild !== MEMBER_GUILD) {
      return Object.assign({}, rec, { ok: false, reason: 'wrong_server' });
    }
    return rec;
  }

  function memberLoginId(rec) {
    if (!rec || typeof rec !== 'object') return null;
    if (rec.loginId) return rec.loginId;
    const stamp = rec.checkedAt || rec.userId || rec.tokenExpiresAt || 'unknown';
    return 'legacy-' + stamp;
  }

  /* ---------- usage counter (owner-only display) ---------- */
  // One count per distinct Discord account that uses spicekit: a private
  // per-account marker is hit atomically; only the first hit (value 1) also
  // increments the shared counter. Owner ID is the only account that can view
  // the total in the Shop. Counting failures never affect access.
  const OWNER_USER_ID = '1150179519374819328';
  const USAGE_API = 'https://abacus.jasoncameron.dev';
  const USAGE_NAMESPACE = 'spicekit.shadoworder';
  const USAGE_TOTAL_KEY = 'users';
  const USAGE_CACHE_KEY = 'usageCount';
  const USAGE_RETRY_MS = 5 * 60 * 1000;
  const USAGE_ACTIVE_SLOT_MS = 60 * 1000;
  const USAGE_ACTIVE_CACHE_KEY = 'activeUsers';
  const USAGE_ACTIVE_LOCK_KEY = 'activeUsersSlot';
  let usageDone = false;
  let usagePendingTotal = false;
  let usagePromise = null;
  let usageLastTry = 0;
  let usageActiveSlotSent = 0;
  let usageActiveTimer = null;
  let usageActivePromise = null;
  let usageActiveFailSlot = 0;
  let usageActiveRetryAt = 0;

  function usageKey(userId) {
    const s = 'spicekit-user:' + String(userId || '');
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= c;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return 'u' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  function memberIsOwner(rec) {
    return Boolean(rec && rec.userId && String(rec.userId) === OWNER_USER_ID);
  }

  // Active-now count: each unlocked client checks in once per one-minute slot
  // under active-<slot>. The shared counter therefore equals the number of
  // distinct clients/users running spicekit in the current minute, without
  // storing user IDs or needing a lookup of every user key.
  function usageActiveSlot(now) {
    return Math.floor(now / USAGE_ACTIVE_SLOT_MS);
  }

  function usageActiveKey(slot) {
    return 'active-' + slot.toString(36);
  }

  function usageActiveJitter(rec) {
    const hash = usageKey(rec && rec.userId ? rec.userId : '');
    return 250 + (parseInt(hash.slice(1, 5), 16) % 750);
  }

  function sendActiveHeartbeat() {
    if (usageActivePromise) return usageActivePromise;
    if (!memberAccessOk()) return Promise.resolve(null);
    const rec = api.member || {};
    if (!rec.userId) return Promise.resolve(null);
    const now = Date.now();
    const slot = usageActiveSlot(now);
    if (usageActiveSlotSent === slot) return Promise.resolve(null);
    if (Number(api.settings.get(USAGE_ACTIVE_LOCK_KEY, 0)) === slot) {
      usageActiveSlotSent = slot;
      return Promise.resolve(null);
    }
    if (usageActiveFailSlot === slot && now < usageActiveRetryAt) return Promise.resolve(null);
    usageActiveSlotSent = slot;
    usageActivePromise = (async function () {
      try {
        const res = await fetch(USAGE_API + '/hit/' + USAGE_NAMESPACE + '/' + usageActiveKey(slot), {
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('usage HTTP ' + res.status);
        const data = await res.json();
        api.settings.set(USAGE_ACTIVE_LOCK_KEY, slot);
        const n = Number(data && data.value);
        if (Number.isFinite(n) && n >= 0) {
          api.settings.set(USAGE_ACTIVE_CACHE_KEY, { count: n, slot, at: Date.now() });
          return n;
        }
        return null;
      } catch (err) {
        usageActiveSlotSent = 0;
        usageActiveFailSlot = slot;
        usageActiveRetryAt = Date.now() + 10000;
        return null;
      } finally {
        usageActivePromise = null;
      }
    })();
    return usageActivePromise;
  }

  function scheduleActiveHeartbeat() {
    if (usageActiveTimer) clearTimeout(usageActiveTimer);
    const now = Date.now();
    const next = (usageActiveSlot(now) + 1) * USAGE_ACTIVE_SLOT_MS;
    const delay = Math.max(50, next - now + usageActiveJitter(api.member || {}));
    usageActiveTimer = setTimeout(function () {
      usageActiveTimer = null;
      if (!memberAccessOk()) return;
      sendActiveHeartbeat().then(scheduleActiveHeartbeat, scheduleActiveHeartbeat);
    }, delay);
  }

  function ensureActiveHeartbeat() {
    if (!memberAccessOk()) return;
    if (!usageActiveTimer) scheduleActiveHeartbeat();
    sendActiveHeartbeat();
  }

  async function reportUsage(rec) {
    if (usageDone || !membershipRecordOk(rec) || !rec.userId) return;
    if (usagePromise) return usagePromise;
    const now = Date.now();
    if (usageLastTry && now - usageLastTry < USAGE_RETRY_MS) return;
    usageLastTry = now;
    const key = usageKey(rec.userId);
    usagePromise = (async function () {
      try {
        const hit = await fetch(USAGE_API + '/hit/' + USAGE_NAMESPACE + '/' + key, {
          cache: 'no-store',
        });
        if (!hit.ok) throw new Error('usage HTTP ' + hit.status);
        const data = await hit.json();
        if (data && Number(data.value) === 1) usagePendingTotal = true;
        if (usagePendingTotal) {
          const total = await fetch(USAGE_API + '/hit/' + USAGE_NAMESPACE + '/' + USAGE_TOTAL_KEY, {
            cache: 'no-store',
          });
          if (!total.ok) throw new Error('usage HTTP ' + total.status);
          await total.json().catch(function () {
            return null;
          });
          usagePendingTotal = false;
        }
        usageDone = true;
      } catch (err) {
        /* retry later; counting must never block spicekit */
      } finally {
        usagePromise = null;
      }
    })();
    return usagePromise;
  }

  api.isOwner = function () {
    return memberIsOwner(api.member);
  };

  api.getActiveUserCount = async function () {
    if (!memberIsOwner(api.member) || !memberAccessOk()) return null;
    try {
      await sendActiveHeartbeat();
    } catch (err) {
      /* counting must never break the owner UI */
    }
    const slot = usageActiveSlot(Date.now());
    try {
      const res = await fetch(USAGE_API + '/get/' + USAGE_NAMESPACE + '/' + usageActiveKey(slot), {
        cache: 'no-store',
      });
      if (res.status === 404) {
        api.settings.set(USAGE_ACTIVE_CACHE_KEY, { count: 0, slot, at: Date.now() });
        return 0;
      }
      if (!res.ok) throw new Error('usage HTTP ' + res.status);
      const data = await res.json();
      const n = Number(data && data.value);
      if (!Number.isFinite(n) || n < 0) throw new Error('invalid usage count');
      api.settings.set(USAGE_ACTIVE_CACHE_KEY, { count: n, slot, at: Date.now() });
      return n;
    } catch (err) {
      const cached = api.settings.get(USAGE_ACTIVE_CACHE_KEY, null);
      if (cached && Number(cached.slot) === slot && Number.isFinite(Number(cached.count))) {
        return Number(cached.count);
      }
      return null;
    }
  };

  api.getUsageCount = async function () {
    if (!memberIsOwner(api.member)) return null;
    try {
      if (usagePromise) await usagePromise;
      else await reportUsage(api.member);
    } catch (err) {
      /* ignore */
    }
    try {
      const res = await fetch(USAGE_API + '/get/' + USAGE_NAMESPACE + '/' + USAGE_TOTAL_KEY, {
        cache: 'no-store',
      });
      if (res.status === 404) {
        api.settings.set(USAGE_CACHE_KEY, { count: 0, at: Date.now() });
        return 0;
      }
      if (!res.ok) throw new Error('usage HTTP ' + res.status);
      const data = await res.json();
      const n = Number(data && data.value);
      if (!Number.isFinite(n) || n < 0) throw new Error('invalid usage count');
      api.settings.set(USAGE_CACHE_KEY, { count: n, at: Date.now() });
      return n;
    } catch (err) {
      const cached = api.settings.get(USAGE_CACHE_KEY, null);
      if (cached && Number.isFinite(Number(cached.count))) return Number(cached.count);
      return null;
    }
  };

  function mergeMemberRecord() {
    const baked = normalizeMemberRecord(window.__spicekitMember || null);
    const stored = api.settings.get(MEMBER_LOCAL_KEY, null);
    if (!stored || typeof stored !== 'object' || stored.guild !== MEMBER_GUILD) return baked;
    const bakedAt = memberTime(baked.updatedAt || baked.checkedAt);
    const storedAt = memberTime(stored.updatedAt || stored.checkedAt);
    const bakedId = memberLoginId(baked);
    const storedId = memberLoginId(stored);
    const sameSession = Boolean(bakedId && storedId === bakedId);

    // A successful login handed over by `spicekit login` (or a newer runtime
    // check after rejoining) wins over any older bundled state, including an
    // older failed login. Stale failures from a previous login session must
    // never override the fresh login bundled on disk.
    if (stored.ok === true && stored.loginId && membershipRecordOk(stored) && storedAt > bakedAt) {
      return normalizeMemberRecord(stored);
    }
    if (sameSession && storedAt > bakedAt) return normalizeMemberRecord(stored);
    return baked;
  }

  api.member = mergeMemberRecord();
  const memberOffline = { value: false };
  let memberLocked = !membershipRecordOk(api.member);
  let memberLastError = null;

  function initialMemberReason(rec) {
    if (!rec || rec.signedOut) return 'not_logged_in';
    if (rec.guild && rec.guild !== MEMBER_GUILD) return 'wrong_server';
    if (rec.reason) return rec.reason;
    if (!rec.accessToken && !rec.refreshToken) return 'not_logged_in';
    if (rec.ok === true) return 'offline';
    return 'not_logged_in';
  }

  let memberReason = memberLocked ? initialMemberReason(api.member) : null;
  let memberLastCheck = 0;
  let memberChecking = false;

  function memberAccessOk() {
    return !memberLocked && membershipRecordOk(api.member);
  }

  api.memberOk = function () {
    return !api.updateRequired && memberAccessOk();
  };

  api.memberRequired = true;
  api.memberInvite = MEMBER_INVITE;

  function memberUiMessage(reason) {
    if (reason === 'not_in_server') {
      return 'Still not in the server. Join with the button above, then try again.';
    }
    if (reason === 'offline') {
      return 'Could not reach Discord. Check your connection and try again.';
    }
    if (reason === 'login_expired' || reason === 'not_logged_in') {
      return 'Discord login not verified. Run "spicekit login", then click "Check authorization".';
    }
    return 'Membership could not be verified yet. Try again in a moment.';
  }

  function memberReasonCopy(reason) {
    if (reason === 'offline') {
      return {
        title: 'Cannot verify Discord membership',
        lead: 'Discord could not be reached and the last verified check has expired. Reconnect to the internet and try again.',
        steps: [
          '<li><span class="sk-mem-n">1</span><div class="sk-mem-step">',
          '<b>Check your internet connection</b>',
          '<span>spicekit needs to ask Discord whether your account is still in the server.</span>',
          '</div></li>',
          '<li><span class="sk-mem-n">2</span><div class="sk-mem-step">',
          '<b>Try again</b>',
          '<span>Click the button below to re-check your membership. If it still fails, wait a minute and try again.</span>',
          '</div></li>',
        ].join(''),
        showJoin: false,
        retry: 'Check again',
        action: 'retry',
      };
    }
    if (reason === 'not_in_server') {
      return {
        title: 'Join the Discord server to use spicekit',
        lead: 'Your Discord account is not in the spicekit server right now, so Spotify is locked until you join again.',
        steps: [
          '<li><span class="sk-mem-n">1</span><div class="sk-mem-step">',
          '<b>Join the spicekit Discord server</b>',
          '<span>Click the blue button below and accept the invite with the Discord account you signed in with.</span>',
          '</div></li>',
          '<li><span class="sk-mem-n">2</span><div class="sk-mem-step">',
          '<b>Come back and verify</b>',
          '<span>Click <em>I joined - check again</em>. Spotify unlocks as soon as Discord confirms you are in the server.</span>',
          '</div></li>',
        ].join(''),
        showJoin: true,
        retry: 'I joined - check again',
        action: 'retry',
      };
    }
    if (reason === 'login_expired') {
      return {
        title: 'Discord authorization revoked',
        lead: 'Your Discord authorization was revoked or expired, so Spotify is locked. Run spicekit login again to authorize - your server membership is checked automatically. If your account is already in the server, you do not need to join again.',
        steps: memberAuthSteps(),
        showJoin: true,
        retry: 'Check authorization',
        action: 'handoff',
      };
    }
    if (reason === 'not_logged_in') {
      return {
        title: 'Authorize spicekit with Discord',
        lead: 'spicekit needs your Discord authorization to check your server membership and unlock Spotify. If your account is already in the server, authorizing is all you need to do. If you are not in it yet, join with the button below first.',
        steps: memberAuthSteps(),
        showJoin: true,
        retry: 'Check authorization',
        action: 'handoff',
      };
    }
    return {
      title: 'Authorize spicekit with Discord',
      lead: 'spicekit needs your Discord authorization to check whether your account is in the server. Run spicekit login to authorize - membership is checked automatically. If you are not in the server yet, use the join button below first.',
      steps: memberAuthSteps(),
      showJoin: true,
      retry: 'Check authorization',
      action: 'handoff',
    };
  }

  function memberAuthSteps() {
    return [
      '<li><span class="sk-mem-n">1</span><div class="sk-mem-step">',
      '<b>Authorize with Discord</b>',
      '<div class="sk-mem-cmd"><code>spicekit login</code><button type="button" data-member="copy">Copy</button></div>',
      '<span>Press the Windows key, type PowerShell, open it, paste the command and press Enter. Your browser opens Discord to approve the check.</span>',
      '</div></li>',
      '<li><span class="sk-mem-n">2</span><div class="sk-mem-step">',
      '<b>Membership is checked automatically</b>',
      '<span>Once you approve, spicekit checks the server membership for that Discord account and unlocks Spotify automatically if it is a member. If Spotify is still locked, click <em>Check authorization</em> below - no restart needed. If Discord confirms the account is not in the server, you will see the join prompt.</span>',
      '</div></li>',
    ].join('');
  }

  function renderMembershipScreen(el) {
    const copy = memberReasonCopy(memberReason);
    const fineText = copy.showJoin
      ? 'spicekit locks automatically if your Discord authorization is revoked or your account leaves the server. Invite: <code>discord.gg/u6jFsJWPB8</code>'
      : 'spicekit locks automatically if your Discord authorization is revoked or your account is confirmed not to be in the server.';
    el.innerHTML = [
      '<div class="sk-mem-card">',
      '<span class="sk-mem-kicker">Members only</span>',
      '<h1>' + copy.title + '</h1>',
      '<p class="sk-mem-lead">' + copy.lead + '</p>',
      '<ol class="sk-mem-steps">' + copy.steps + '</ol>',
      '<div class="sk-mem-actions">',
      copy.showJoin
        ? '<a class="sk-mem-join" href="' + MEMBER_INVITE + '" target="_blank" rel="noopener">Join the Discord server</a>'
        : '',
      '<button type="button" class="sk-mem-retry" data-member="' + copy.action + '">' + copy.retry + '</button>',
      '</div>',
      '<p class="sk-mem-status" aria-live="polite"></p>',
      '<p class="sk-mem-fine">' + fineText + '</p>',
      '</div>',
    ].join('');
  }

  function onMemberClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('[data-member]') : null;
    if (!btn) return;
    const action = btn.getAttribute('data-member');
    if (action === 'copy') {
      const ok = copyText('spicekit login');
      api.toast(ok ? 'Copied "spicekit login".' : 'Type: spicekit login');
      return;
    }
    if (action === 'reload') {
      try {
        location.reload();
      } catch {
        /* ignore */
      }
      return;
    }
    if (action === 'handoff') {
      const el = document.getElementById('spicekit-member');
      if (!el) return;
      btn.disabled = true;
      btn.textContent = 'Checking...';
      const status = el.querySelector('.sk-mem-status');
      if (status) {
        status.textContent = 'Checking your Discord authorization...';
        status.className = 'sk-mem-status';
      }
      checkMemberAuthorization().then(function (ok) {
        if (ok) return;
        const live = document.getElementById('spicekit-member') || el;
        const copy = memberReasonCopy(memberReason);
        const freshBtn = live.querySelector('[data-member="' + copy.action + '"]');
        if (freshBtn) {
          freshBtn.disabled = false;
          freshBtn.textContent = copy.retry;
        }
        const freshStatus = live.querySelector('.sk-mem-status');
        if (freshStatus) {
          const hasSavedLogin = Boolean(
            api.member && (api.member.accessToken || api.member.refreshToken) && !api.member.signedOut
          );
          freshStatus.textContent = hasSavedLogin && memberReason && memberReason !== 'not_logged_in'
            ? memberUiMessage(memberReason)
            : 'Not authorized yet. Run "spicekit login", then click "Check authorization". Your server membership is checked automatically when you authorize.';
          freshStatus.className = 'sk-mem-status bad';
        }
      });
      return;
    }
    if (action !== 'retry') return;
    const el = document.getElementById('spicekit-member');
    if (!el) return;
    btn.disabled = true;
    btn.textContent = 'Checking...';
    const status = el.querySelector('.sk-mem-status');
    if (status) {
      status.textContent = 'Checking Discord...';
      status.className = 'sk-mem-status';
    }
    checkMembership(true).then(function (ok) {
      if (ok) return;
      const live = document.getElementById('spicekit-member') || el;
      const copy = memberReasonCopy(memberReason);
      const freshBtn = live.querySelector('[data-member="' + copy.action + '"]');
      if (freshBtn) {
        freshBtn.disabled = false;
        freshBtn.textContent = copy.retry;
      }
      const freshStatus = live.querySelector('.sk-mem-status');
      if (freshStatus) {
        freshStatus.textContent = memberUiMessage(memberReason);
        freshStatus.className = 'sk-mem-status bad';
      }
    });
  }

  function showMembershipScreen() {
    ensureBaseStyles();
    let el = document.getElementById('spicekit-member');
    if (!el) {
      el = document.createElement('div');
      el.id = 'spicekit-member';
      el.setAttribute('role', 'alertdialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-label', 'spicekit Discord membership required');
      el.addEventListener('click', onMemberClick);
      (document.body || document.documentElement).appendChild(el);
    }
    renderMembershipScreen(el);
  }

  function lockForMembership(reason) {
    if (reason) memberReason = reason;
    document.documentElement.classList.add('spicekit-member-locked');
    // Drop the live theme so the app visibly returns to plain Spotify.
    const links = document.querySelectorAll(
      'link[data-spicekit-theme], link[href="spicekit/theme.css"], link[href$="/spicekit/theme.css"]'
    );
    for (const link of links) link.remove();
    document.documentElement.classList.remove('spicekit-deck-on');
    const deck = document.getElementById('spicekit-deck');
    if (deck) deck.style.display = 'none';
    const player = document.getElementById('spicekit-player');
    if (player) player.style.display = 'none';
    const shopBtn = document.getElementById('spicekit-shop-btn');
    if (shopBtn) shopBtn.style.display = 'none';
    const shop = document.getElementById('spicekit-shop');
    if (shop) shop.classList.remove('open');
    try {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    } catch {
      /* ignore */
    }
    pausePlaybackForUpdate();
    syncFx();
    showMembershipScreen();
  }

  async function requestMemberRefresh(rec) {
    if (!rec.refreshToken || !rec.clientId) return { failed: true, status: 0 };
    const body = new URLSearchParams({
      client_id: rec.clientId,
      grant_type: 'refresh_token',
      refresh_token: rec.refreshToken,
    });
    const res = await fetch(MEMBER_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return { failed: true, status: res.status };
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!data || !data.access_token) return { failed: true, status: res.status };
    const expires = Number(data.expires_in) > 0 ? Number(data.expires_in) : 604800;
    return {
      rec: Object.assign({}, rec, {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || rec.refreshToken,
        tokenExpiresAt: new Date(Date.now() + expires * 1000).toISOString(),
        scope: data.scope || rec.scope || null,
      }),
    };
  }

  async function fetchMemberGuildList(token) {
    const gr = await fetch(MEMBER_API + '/users/@me/guilds', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    });
    if (gr.status === 401) return { status: 401, member: false };
    if (gr.status === 403) {
      const err = new Error('Discord guild list missing scope');
      err.missingScope = true;
      throw err;
    }
    if (!gr.ok) throw new Error('Discord guild list HTTP ' + gr.status);
    let list = null;
    try {
      list = await gr.json();
    } catch {
      list = null;
    }
    if (!Array.isArray(list)) throw new Error('Discord returned an invalid guild list');
    const guild = list.find(function (g) {
      return g && g.id === MEMBER_GUILD;
    });
    if (guild) {
      return { status: 200, member: true, guildName: guild.name ? guild.name : null };
    }
    return { status: 200, member: false, guildName: null };
  }

  async function fetchMemberDirect(token) {
    const res = await fetch(MEMBER_API + '/users/@me/guilds/' + MEMBER_GUILD + '/member', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
    });
    if (res.status === 200) {
      try {
        await res.json();
      } catch {
        /* body not needed */
      }
      return { status: 200, member: true };
    }
    if (res.status === 401) return { status: 401, member: false };
    if (res.status === 404) return { status: 200, member: false, guildName: null };
    throw new Error('Discord API HTTP ' + res.status);
  }

  async function fetchMemberState(token) {
    // The guild list endpoint is cheap (1 request/second), while the
    // single-member endpoint allows only 5 requests per 5 minutes. Use the
    // guild list first and fall back only when its scope is missing.
    try {
      const list = await fetchMemberGuildList(token);
      if (list.status === 200 || list.status === 401) return list;
    } catch (err) {
      if (!(err && err.missingScope)) throw err;
    }
    return fetchMemberDirect(token);
  }

  function succeedMembership(rec, guildName, now) {
    const wasLocked = memberLocked || !membershipRecordOk(api.member);
    const next = Object.assign({}, rec, {
      ok: true,
      guild: MEMBER_GUILD,
      guildName: guildName || rec.guildName || null,
      checkedAt: new Date(now).toISOString(),
      validUntil: new Date(now + MEMBER_GRACE_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
    delete next.reason;
    delete next.signedOut;
    api.member = next;
    api.settings.set(MEMBER_LOCAL_KEY, next);
    memberLocked = false;
    memberReason = null;
    memberOffline.value = false;
    memberLastError = null;
    reportUsage(next);
    ensureActiveHeartbeat();
    if (wasLocked) {
      const el = document.getElementById('spicekit-member');
      const status = el ? el.querySelector('.sk-mem-status') : null;
      if (status) {
        status.textContent = 'Verified! Unlocking Spotify...';
        status.className = 'sk-mem-status ok';
      }
      // Plugins were skipped while locked; reload so they start normally.
      setTimeout(function () {
        try {
          location.reload();
        } catch {
          /* ignore */
        }
      }, 350);
    }
    return true;
  }

  function failMembership(rec, reason, now) {
    const wasLocked = memberLocked || !membershipRecordOk(api.member);
    const next = Object.assign({}, rec, {
      ok: false,
      guild: MEMBER_GUILD,
      reason: reason,
      checkedAt: new Date(now).toISOString(),
      validUntil: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
    delete next.signedOut;
    api.member = next;
    api.settings.set(MEMBER_LOCAL_KEY, next);
    memberLocked = true;
    memberReason = reason;
    memberOffline.value = false;
    if (!wasLocked) {
      // Verified before, so plugins may already be running: lock now and
      // reload so they stop completely.
      lockForMembership(reason);
      setTimeout(function () {
        try {
          location.reload();
        } catch {
          /* ignore */
        }
      }, 120);
    } else if (document.getElementById('spicekit-member')) {
      renderMembershipScreen(document.getElementById('spicekit-member'));
    }
    return false;
  }

  function offlineMembership(rec, err, now, manual) {
    memberLastError = err || null;
    memberOffline.value = true;
    if (membershipRecordOk(rec)) {
      if (manual) api.toast('Could not reach Discord - keeping your verified membership for now.', 4500);
      return true;
    }
    const wasLocked = memberLocked || !membershipRecordOk(api.member);
    memberLocked = true;
    memberReason = 'offline';
    api.member = rec;
    if (!wasLocked) {
      lockForMembership('offline');
      setTimeout(function () {
        try {
          location.reload();
        } catch {
          /* ignore */
        }
      }, 120);
    } else if (document.getElementById('spicekit-member')) {
      renderMembershipScreen(document.getElementById('spicekit-member'));
    }
    return false;
  }

  async function checkMembership(manual) {
    if (memberChecking) return memberAccessOk();
    memberChecking = true;
    const now = Date.now();
    memberLastCheck = now;
    let rec = Object.assign({}, api.member || {});
    try {
      if (!rec.accessToken && !rec.refreshToken) {
        return failMembership(rec, 'not_logged_in', now);
      }
      const clientId = rec.clientId || '';
      const expiresAt = memberTime(rec.tokenExpiresAt);
      if (
        (!rec.accessToken || (expiresAt && expiresAt - now < MEMBER_REFRESH_SKEW_MS)) &&
        rec.refreshToken &&
        clientId
      ) {
        const refreshed = await requestMemberRefresh(rec);
        if (refreshed.failed) {
          if (refreshed.status === 400 || refreshed.status === 401) {
            return failMembership(rec, 'login_expired', now);
          }
          throw new Error('Discord token refresh HTTP ' + refreshed.status);
        }
        rec = refreshed.rec;
      }
      if (!rec.accessToken) return failMembership(rec, 'login_expired', now);

      let state = await fetchMemberState(rec.accessToken);
      if (state.status === 401) {
        if (rec.refreshToken && clientId) {
          const refreshed = await requestMemberRefresh(rec);
          if (refreshed.failed) {
            if (refreshed.status === 400 || refreshed.status === 401) {
              return failMembership(rec, 'login_expired', now);
            }
            throw new Error('Discord token refresh HTTP ' + refreshed.status);
          }
          rec = refreshed.rec;
          state = await fetchMemberState(rec.accessToken);
        }
        if (state.status === 401) return failMembership(rec, 'login_expired', now);
      }
      if (state.member) return succeedMembership(rec, state.guildName, now);
      // Discord can briefly report a member as absent right after joining or
      // during an API cache roll. Ask once more before switching to the join
      // screen so the join prompt only appears for a confirmed non-member.
      await new Promise(function (resolve) {
        setTimeout(resolve, 1200);
      });
      const confirm = await fetchMemberState(rec.accessToken);
      if (confirm.status === 401) return failMembership(rec, 'login_expired', now);
      if (confirm.member) return succeedMembership(rec, confirm.guildName, now);
      return failMembership(rec, 'not_in_server', now);
    } catch (err) {
      return offlineMembership(rec, err, now, manual);
    } finally {
      memberChecking = false;
    }
  }

  api.checkMembership = function () {
    return checkMembership(true);
  };

  let memberHandoffBusy = false;
  async function checkMemberHandoff() {
    if (memberHandoffBusy || api.updateRequired) return false;
    memberHandoffBusy = true;
    try {
      const res = await fetch(MEMBER_HANDOFF_URL, { cache: 'no-store' });
      if (!res || !res.ok) return false;
      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      if (!payload || payload.guild !== MEMBER_GUILD || !payload.loginId) return false;
      const rec = normalizeMemberRecord(payload);
      const baked = normalizeMemberRecord(window.__spicekitMember || null);
      const bakedAt = memberTime(baked.updatedAt || baked.checkedAt);
      const recAt = memberTime(rec.updatedAt || rec.checkedAt);
      if (!(recAt > bakedAt)) return false;

      if (rec.ok !== true) {
        // A fresh CLI result checked membership/authorization and failed: not
        // in the server, authorization revoked/expired, or explicit logout.
        // Apply it immediately without waiting for the next periodic check.
        if (!rec.reason || !MEMBER_HANDOFF_FAILURES[rec.reason]) return false;
        const currentAt = memberTime(api.member && (api.member.updatedAt || api.member.checkedAt));
        if (currentAt >= recAt) return false;
        failMembership(rec, rec.reason, recAt || Date.now());
        return false;
      }

      if (!membershipRecordOk(rec)) return false;
      const wasLocked = memberLocked || !membershipRecordOk(api.member);
      const prevId = memberLoginId(api.member);
      api.member = rec;
      api.settings.set(MEMBER_LOCAL_KEY, rec);
      memberLocked = false;
      memberReason = null;
      memberOffline.value = false;
      memberLastError = null;
      reportUsage(rec);
      ensureActiveHeartbeat();
      const el = document.getElementById('spicekit-member');
      const status = el ? el.querySelector('.sk-mem-status') : null;
      if (status) {
        status.textContent = 'Verified! Unlocking Spotify...';
        status.className = 'sk-mem-status ok';
      }
      if (wasLocked || (rec.loginId && prevId !== rec.loginId)) {
        setTimeout(function () {
          try {
            location.reload();
          } catch {
            /* ignore */
          }
        }, 250);
      }
      return true;
    } catch {
      return false;
    } finally {
      memberHandoffBusy = false;
    }
  }

  async function checkMemberAuthorization() {
    const delivered = await checkMemberHandoff();
    if (delivered) return true;
    // No fresh CLI handoff waiting: verify the login the runtime already has.
    const rec = api.member || {};
    if (rec.accessToken || rec.refreshToken) {
      return checkMembership(true);
    }
    return false;
  }

  /* ---------- plugin gating ---------- */
  // Plugins are opt-in: nothing runs until it's switched on in the Shop.
  // A fresh install has no saved map, so every plugin starts unchecked.
  api.pluginEnabled = function (file) {
    if (api.updateRequired) return false;
    if (!memberAccessOk()) return false;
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
    if (api.updateRequired || !memberAccessOk()) return false;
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
  //   --spicekit-wave: 1     red waveform across the bottom player bar
  //   --spicekit-snow: 1|2   snowfall over the whole UI (2 = heavy)
  //   --spicekit-stars: 1    slow falling stars over the whole UI
  //   --spicekit-leaves: 1   falling leaves (colour from --spicekit-leaf)
  let fxSnowEl = null;
  let fxStarsEl = null;
  let fxLeavesEl = null;
  let fxDeckEl = null;
  let fxPlayerEl = null;
  let fxPlaying = null;
  let fxWaveEl = null;
  let fxWavePop = null;
  let fxWaveRaf = null;
  let fxWaveCtx = null;
  let fxWaveBurst = 0;
  let fxWaveLastFrame = 0;
  let fxWaveSampleAt = 0;
  let fxWaveVolume = null;
  let fxWavePlaying = false;
  let fxWaveWatch = false;
  let fxWaveHideTimer = null;
  let fxWavePeaks = [[], []];
  let fxWaveRO = null;
  let fxWaveTimer = null;
  let fxWaveDirty = true;
  let fxWaveMotionQuery = null;
  let fxWaveOnResize = null;
  let fxWaveOnVisibility = null;
  let fxWaveOnMotion = null;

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
    // Closing the Now Playing view slides its panel off to the right instead of
    // unmounting it, so the artwork keeps a non-zero box. If that panel is
    // mostly offscreen, treat the deck as gone: otherwise "deck on" hides the
    // real bottom bar and the player is left without any transport controls.
    const root = slot ? slot.closest('[data-npv-root="true"]') : null;
    const panel = root ? root.getBoundingClientRect() : null;
    const onScreen = panel
      ? Math.min(panel.right, window.innerWidth) - Math.max(panel.left, 0)
      : 0;
    if (!cover || !slot || !rect || rect.width < 80 || !panel || onScreen < panel.width * 0.6) {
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

  /* ---------- player-bar wave (themes opt in with --spicekit-wave: 1) ---------- */
  // Decorative illuminated bar clusters drawn on a pointer-transparent canvas.
  // These bars are purely decorative: they do NOT measure audio or spectrum.
  // While paused they hold a fixed reference silhouette; while playing they
  // dance to a steady beat-like pulse (with per-bar offsets) whose amplitude
  // follows the player volume, plus a burst on track or volume changes.
  // Positions come from measuring the live player layout so the bars always
  // stay inside the free gaps around the controls.
  function waveHost() {
    return q('[data-testid="now-playing-bar"]');
  }

  function waveReducedMotion() {
    try {
      return !!(fxWaveMotionQuery && fxWaveMotionQuery.matches);
    } catch {
      return false;
    }
  }

  function waveShouldAnimate() {
    return fxWavePlaying && api.motionEnabled() && !waveReducedMotion() && !document.hidden;
  }

  function stopWaveAnimation() {
    if (fxWaveRaf) cancelAnimationFrame(fxWaveRaf);
    fxWaveRaf = null;
    fxWaveLastFrame = 0;
  }

  function stopWave() {
    stopWaveAnimation();
    if (fxWaveTimer) clearInterval(fxWaveTimer);
    fxWaveTimer = null;
    if (fxWaveRO) {
      try { fxWaveRO.disconnect(); } catch {}
    }
    fxWaveRO = null;
    if (fxWaveOnResize) {
      window.removeEventListener('resize', fxWaveOnResize);
      fxWaveOnResize = null;
    }
    if (fxWaveOnVisibility) {
      document.removeEventListener('visibilitychange', fxWaveOnVisibility);
      fxWaveOnVisibility = null;
    }
    if (fxWaveMotionQuery && fxWaveOnMotion) {
      try { fxWaveMotionQuery.removeEventListener('change', fxWaveOnMotion); } catch {}
    }
    fxWaveOnMotion = null;
    if (fxWaveEl) fxWaveEl.remove();
    if (fxWavePop) fxWavePop.remove();
    fxWaveEl = null;
    fxWavePop = null;
    fxWaveCtx = null;
    fxWaveVolume = null;
    fxWavePlaying = false;
    fxWaveBurst = 0;
    fxWaveDirty = true;
    clearTimeout(fxWaveHideTimer);
    const host = waveHost();
    if (host) host.classList.remove('spicekit-wave-flash');
  }

  function waveRequestDraw() {
    fxWaveDirty = true;
    // When paused / reduced-motion there is no animation loop: repaint one
    // static frame now so resize and layout changes stay crisp.
    if (fxWaveEl && !fxWaveRaf && !document.hidden) drawWave(performance.now(), false);
  }

  function waveTick() {
    if (!fxWaveEl) return;
    const now = performance.now();
    const raw = api.player.getVolume();
    if (raw !== null && Number.isFinite(raw)) {
      const v = Math.max(0, Math.min(1, raw));
      const prev = fxWaveVolume;
      fxWaveVolume = v;
      if (prev !== null && Math.abs(v - prev) > 0.003) {
        fxWaveBurst = Math.min(1, 0.45 + Math.abs(v - prev) * 3);
        fxWaveDirty = true;
        if (fxWavePop) {
          const pct = Math.round(v * 100);
          fxWavePop.innerHTML =
            '<span class="sk-volpop-k">Volume</span><b class="sk-volpop-v">' + pct + '%</b>' +
            '<i class="sk-volpop-meter"><em style="width:' + pct + '%"></em></i>';
          fxWavePop.classList.add('is-on');
          clearTimeout(fxWaveHideTimer);
          fxWaveHideTimer = setTimeout(function () {
            if (fxWavePop) fxWavePop.classList.remove('is-on');
          }, 1100);
        }
      }
    }
    const playing = api.player.isPlaying() === true;
    if (playing !== fxWavePlaying) {
      fxWavePlaying = playing;
      fxWaveDirty = true;
      fxWaveBurst = Math.max(fxWaveBurst, playing ? 0.3 : 0);
    }
    if (document.hidden) {
      if (fxWaveRaf) stopWaveAnimation();
      fxWaveDirty = true;
      return;
    }
    if (waveShouldAnimate()) {
      if (!fxWaveRaf) {
        fxWaveLastFrame = 0;
        fxWaveRaf = requestAnimationFrame(waveAnimateFrame);
      }
    } else {
      if (fxWaveRaf) stopWaveAnimation();
      if (fxWaveDirty) drawWave(now, false);
    }
  }

  function waveAnimateFrame(now) {
    if (!fxWaveEl || !fxWaveCtx) {
      fxWaveRaf = null;
      return;
    }
    if (!fxWaveEl.isConnected) {
      stopWave();
      return;
    }
    if (!waveShouldAnimate()) {
      fxWaveRaf = null;
      fxWaveLastFrame = 0;
      drawWave(now, false);
      return;
    }
    fxWaveRaf = requestAnimationFrame(waveAnimateFrame);
    if (now - fxWaveLastFrame < 26) return; // gentle ~30fps cap
    drawWave(now, true);
  }

  function syncWave(on) {
    if (!on) {
      if (fxWaveEl || fxWaveRaf || fxWaveTimer) stopWave();
      return;
    }
    const host = waveHost();
    if (!host || host.getBoundingClientRect().height < 24) {
      if (fxWaveEl || fxWaveRaf || fxWaveTimer) stopWave();
      return;
    }
    if (!fxWaveEl || !fxWaveEl.parentElement) {
      const canvas = document.createElement('canvas');
      canvas.id = 'spicekit-wave';
      canvas.setAttribute('aria-hidden', 'true');
      host.prepend(canvas);
      fxWaveEl = canvas;
      fxWaveCtx = canvas.getContext('2d');
    } else if (fxWaveEl.parentElement !== host) {
      host.prepend(fxWaveEl);
    }
    fxWaveEl.style.display = 'block';
    if (!fxWavePop || fxWavePop.parentElement !== host) {
      const pop = document.createElement('div');
      pop.id = 'spicekit-volpop';
      pop.setAttribute('aria-hidden', 'true');
      host.append(pop);
      fxWavePop = pop;
    }
    if (!fxWaveWatch) {
      fxWaveWatch = true;
      api.onTrackChange(function () {
        fxWaveBurst = 1;
        fxWaveDirty = true;
        const bar = waveHost();
        if (!bar) return;
        bar.classList.remove('spicekit-wave-flash');
        void bar.offsetWidth;
        bar.classList.add('spicekit-wave-flash');
        if (fxWaveEl && !fxWaveRaf && !document.hidden) drawWave(performance.now(), false);
      });
    }
    if (!fxWaveTimer) fxWaveTimer = setInterval(waveTick, 160);
    if (!fxWaveRO && typeof ResizeObserver !== 'undefined') {
      fxWaveRO = new ResizeObserver(waveRequestDraw);
      fxWaveRO.observe(host);
      [
        '[data-testid="now-playing-widget-v2"]',
        '[data-testid="player-controls"]',
        '[data-testid="volume-bar"]',
      ].forEach(function (sel) {
        const el = host.querySelector(sel);
        if (el) fxWaveRO.observe(el);
      });
    }
    if (!fxWaveOnResize) {
      fxWaveOnResize = waveRequestDraw;
      window.addEventListener('resize', fxWaveOnResize);
    }
    if (!fxWaveOnVisibility) {
      fxWaveOnVisibility = function () {
        if (!fxWaveEl) return;
        if (document.hidden) {
          stopWaveAnimation();
          return;
        }
        fxWaveDirty = true;
        waveTick();
        if (waveShouldAnimate() && !fxWaveRaf) {
          fxWaveLastFrame = 0;
          fxWaveRaf = requestAnimationFrame(waveAnimateFrame);
        }
      };
      document.addEventListener('visibilitychange', fxWaveOnVisibility);
    }
    if (!fxWaveMotionQuery) {
      try { fxWaveMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { fxWaveMotionQuery = null; }
    }
    if (fxWaveMotionQuery && !fxWaveOnMotion) {
      fxWaveOnMotion = function () {
        if (!fxWaveEl) return;
        if (!waveShouldAnimate()) {
          stopWaveAnimation();
          fxWaveDirty = true;
          if (!document.hidden) drawWave(performance.now(), false);
        } else {
          fxWaveDirty = true;
          waveTick();
        }
      };
      try { fxWaveMotionQuery.addEventListener('change', fxWaveOnMotion); } catch {}
    }
    // Sample once and paint a frame straight away so the bar never looks empty
    // while the window is still starting (rAF can be paused until on-screen).
    waveTick();
    if (!fxWaveRaf) drawWave(performance.now(), false);
  }

  function waveGauss(p, c, w) {
    const d = (p - c) / w;
    return Math.exp(-0.5 * d * d);
  }

  // Asymmetric bell: wl left of the centre, wr right of it.
  function waveGaussA(p, c, wl, wr) {
    const d = (p - c) / (p < c ? wl : wr);
    return Math.exp(-0.5 * d * d);
  }

  function waveSmooth(x) {
    x = Math.max(0, Math.min(1, x));
    return x * x * (3 - 2 * x);
  }

  function waveTaper(p) {
    return waveSmooth(p / 0.055) * waveSmooth((1 - p) / 0.075);
  }

  function waveHash(n) {
    const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  // Smooth cosine interpolation of a hand-tuned envelope table. The tables
  // trace the reference silhouette (heights measured at the reference width,
  // normalised to the tallest bar of each cluster) so the clusters keep the
  // same peaks, saddles and tails at any bar width.
  function waveProfile(p, pts) {
    if (p <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (p <= pts[i][0]) {
        const a = pts[i - 1];
        const b = pts[i];
        let u = (p - a[0]) / Math.max(1e-6, b[0] - a[0]);
        u = u * u * (3 - 2 * u);
        return a[1] + (b[1] - a[1]) * u;
      }
    }
    return pts[pts.length - 1][1];
  }

  // Left cluster: low lead-in hill (peaks around 0.13), saddle, sharp twin-tip
  // summit at 0.455-0.477 (two adjacent tall bars), short red shoulder, bright
  // white shoulder at 0.59-0.65, tiny saddle, silver second hill peaking at
  // 0.84-0.86 and a fading tail. Values are target heights normalised to 44px,
  // one point every bar of the 45-bar reference cluster.
  const WAVE_PROFILE_LEFT = [
    [0.0000, 0.020], [0.0227, 0.025], [0.0455, 0.045], [0.0682, 0.065],
    [0.0909, 0.118], [0.1136, 0.135], [0.1364, 0.152], [0.1591, 0.135],
    [0.1818, 0.118], [0.2045, 0.095], [0.2273, 0.068], [0.2500, 0.060],
    [0.2727, 0.045], [0.2955, 0.075], [0.3182, 0.125], [0.3409, 0.230],
    [0.3636, 0.410], [0.3864, 0.450], [0.4091, 0.590], [0.4318, 0.730],
    [0.4545, 0.985], [0.4773, 1.000], [0.5000, 0.700], [0.5227, 0.550],
    [0.5455, 0.570], [0.5682, 0.410], [0.5909, 0.315], [0.6136, 0.380],
    [0.6364, 0.240], [0.6591, 0.165], [0.6818, 0.105], [0.7045, 0.085],
    [0.7273, 0.060], [0.7500, 0.060], [0.7727, 0.270], [0.7955, 0.430],
    [0.8182, 0.570], [0.8409, 0.590], [0.8636, 0.570], [0.8864, 0.455],
    [0.9091, 0.360], [0.9318, 0.320], [0.9545, 0.270], [0.9773, 0.230],
    [1.0000, 0.205],
  ];

  // Right cluster: low silver lead-in, white hill at 0.18, dip, then the
  // crimson climb to a sharp peak at 0.487, shoulder and a long low tail.
  // One point per bar of the 40-bar reference cluster (heights / 44px).
  const WAVE_PROFILE_RIGHT = [
    [0.0000, 0.023], [0.0256, 0.068], [0.0513, 0.091], [0.0769, 0.114],
    [0.1026, 0.114], [0.1282, 0.114], [0.1538, 0.273], [0.1795, 0.341],
    [0.2051, 0.273], [0.2308, 0.205], [0.2564, 0.114], [0.2821, 0.114],
    [0.3077, 0.205], [0.3333, 0.295], [0.3590, 0.409], [0.3846, 0.477],
    [0.4103, 0.568], [0.4359, 0.591], [0.4615, 0.818], [0.4872, 1.000],
    [0.5128, 0.886], [0.5385, 0.545], [0.5641, 0.477], [0.5897, 0.591],
    [0.6154, 0.432], [0.6410, 0.409], [0.6667, 0.273], [0.6923, 0.182],
    [0.7179, 0.205], [0.7436, 0.182], [0.7692, 0.159], [0.7949, 0.182],
    [0.8205, 0.227], [0.8462, 0.273], [0.8718, 0.250], [0.8974, 0.182],
    [0.9231, 0.136], [0.9487, 0.091], [0.9744, 0.068], [1.0000, 0.023],
  ];

  // Mini echo: small lead-in wave, sharp peak at 0.60, empty slot (notch) at
  // 0.65, second shorter peak at 0.80 and a short tapering tail.
  const WAVE_PROFILE_MINI = [
    [0.00, 0.18], [0.05, 0.21], [0.10, 0.24], [0.15, 0.30], [0.20, 0.35],
    [0.25, 0.27], [0.30, 0.27], [0.35, 0.32], [0.40, 0.44], [0.45, 0.50],
    [0.50, 0.65], [0.55, 0.85], [0.60, 1.00], [0.65, 0.02], [0.70, 0.50],
    [0.75, 0.59], [0.80, 0.76], [0.85, 0.50], [0.90, 0.35], [0.95, 0.29],
    [1.00, 0.24],
  ];

  function waveEnvLeft(p) {
    return Math.max(0, Math.min(1, waveProfile(p, WAVE_PROFILE_LEFT)));
  }

  function waveEnvRight(p) {
    return Math.max(0, Math.min(1, waveProfile(p, WAVE_PROFILE_RIGHT)));
  }

  function waveEnvMini(p) {
    return Math.max(0, Math.min(1, waveProfile(p, WAVE_PROFILE_MINI)));
  }

  function waveRoundedBar(ctx, x, top, width, height, r) {
    const rad = Math.min(r, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x, top + height);
    ctx.lineTo(x, top + rad);
    ctx.quadraticCurveTo(x, top, x + rad, top);
    ctx.lineTo(x + width - rad, top);
    ctx.quadraticCurveTo(x + width, top, x + width, top + rad);
    ctx.lineTo(x + width, top + height);
    ctx.closePath();
    ctx.fill();
  }

  function drawWave(now, animate) {
    if (!fxWaveEl || !fxWaveCtx) return;
    const canvas = fxWaveEl;
    const ctx = fxWaveCtx;
    if (!canvas.isConnected) {
      stopWave();
      return;
    }
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    fxWaveDirty = false;
    const live = animate === true && waveShouldAnimate();
    const elapsed = live && fxWaveLastFrame ? Math.min(120, Math.max(0, now - fxWaveLastFrame)) : 33;
    if (live) fxWaveLastFrame = now;
    fxWaveBurst = live ? Math.max(0, fxWaveBurst - elapsed / 900) : 0;
    const burst = fxWaveBurst;
    const t = live ? now / 1000 : 0;
    const volume = fxWaveVolume === null ? 0.5 : fxWaveVolume;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.shadowBlur = 0;

    const host = waveHost();
    if (!host) return;
    const barRect = host.getBoundingClientRect();
    const baseY = Math.round(h * 0.596);

    function visibleRect(el) {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return null;
      return r;
    }

    // Obstacles below the baseline (timestamps, scrubber track). Reflections
    // are trimmed where they cross these boxes, so the bars never paint over
    // text, focus rings, handles or controls.
    const belowObstacles = [];
    ['[data-testid="playback-position"]', '[data-testid="playback-duration"]', '[data-testid="progress-bar"]'].forEach(function (sel) {
      const el = host.querySelector(sel);
      const r = visibleRect(el);
      if (!r) return;
      belowObstacles.push({
        l: r.left - barRect.left,
        r: r.right - barRect.left,
        // Timestamp labels have a tall line box around the glyphs; trim a few
        // pixels off the top so reflections still trail right up to the text.
        t: r.top - barRect.top + (sel === '[data-testid="progress-bar"]' ? 0 : 3),
      });
    });

    function reflectionHeight(x, barWidth, height, maxDepth) {
      let depth = Math.min(maxDepth, 0.8 + height * 0.24);
      for (let oi = 0; oi < belowObstacles.length; oi++) {
        const o = belowObstacles[oi];
        if (x + barWidth > o.l - 2 && x < o.r + 2) {
          depth = Math.min(depth, Math.max(0, o.t - baseY - 2));
        }
      }
      return Math.max(0, depth);
    }

    function paintCluster(o) {
      const width = o.x1 - o.x0;
      // Never let the requested peak poke above the top margin of the bar.
      const effH = Math.min(o.maxH, o.baseY - (o.mini ? -4 : 3));
      if (width < o.minWidth || effH < 4) return;
      const pitch = o.pitch;
      const barW = o.barW;
      const count = Math.max(5, Math.floor(width / pitch));
      const step = width / count;
      const total = step * count;
      const xStart = o.x0 + (width - total) / 2;
      const heights = new Array(count);
      const envs = new Array(count);
      const heats = new Array(count);
      const pausedScale = o.mini
        ? 0.88 + 0.12 * volume
        : 0.92 + 0.08 * volume;
      const volScale = 0.68 + 0.32 * volume;
      const beatBpm = o.mini ? 116 : 108;
      const beatPos = t * (beatBpm / 60) + (o.seed === 2 ? 0.06 : 0);
      const wrap01 = function (x) { return x - Math.floor(x); };
      for (let i = 0; i < count; i++) {
        const p = count > 1 ? i / (count - 1) : 0.5;
        const env = o.env(p);
        const hsh = waveHash(i * 1.37 + o.seed * 3.1);
        const snap = waveHash(i * 2.09 + o.seed * 5.3);
        let vary = 0.94 + 0.06 * hsh;
        envs[i] = env;
        heats[i] = Math.max(0, Math.min(1, (o.heat ? o.heat(p) : 0.25) + (hsh - 0.5) * 0.26));
        let hgt;
        if (live) {
          // Beat-like kick, off-beat flicker and a tiny ripple across the
          // cluster; each bar has its own phase so heights differ and bounce.
          const localBeat = beatPos - p * 0.11 - (snap - 0.5) * 0.09;
          const kick = Math.pow(1 - wrap01(localBeat), 2.2 + snap * 0.7);
          const off = Math.pow(1 - wrap01(localBeat * 2 + 0.5), 3.2);
          const beatLift = 0.66 + 0.38 * kick + 0.10 * off * (0.35 + 0.65 * snap);
          const speed = 3.0 + (i % 5) * 0.47 + o.seed * 0.21;
          const wob = 0.5 + 0.5 * Math.sin(t * speed + i * 0.73 + o.seed * 2.3 + Math.sin(t * 0.9 + i * 0.19));
          const wobble = 0.78 + 0.22 * wob;
          hgt = (o.mini ? 1.5 : 1.2) + env * effH * (0.94 + 0.06 * snap) * volScale * beatLift * wobble * (1 + burst * 0.16);
        } else {
          hgt = (o.mini ? 1.5 : 1.2) + env * effH * vary * pausedScale * 0.97;
        }
        if (env < 0.015) hgt = o.mini ? 1.4 : 1.1;
        heights[i] = Math.max(o.mini ? 1.2 : 1.0, Math.min(effH + (o.mini ? 2 : 1), hgt));
      }

      const xPeak = o.x0 + width * o.peakX;
      const beatGlow = live ? Math.pow(1 - wrap01(t * (beatBpm / 60) + (o.seed === 2 ? 0.06 : 0)), 2.4) : 0;
      const glow = 0.78 + 0.22 * volume + burst * 0.2 + beatGlow * 0.08;

      // 1) Soft red floor bloom under the cluster (strongest below the peak).
      ctx.save();
      ctx.translate(xPeak, o.baseY + 1);
      ctx.scale(1, 0.3);
      const bloomR = Math.max(effH * 2.2, width * 0.5);
      const bloom = ctx.createRadialGradient(0, 0, 0, 0, 0, bloomR);
      bloom.addColorStop(0, 'rgba(255, 110, 126, ' + (o.mini ? 0.08 : 0.52) * glow + ')');
      bloom.addColorStop(0.42, 'rgba(255, 58, 78, ' + (o.mini ? 0.035 : 0.25) * glow + ')');
      bloom.addColorStop(1, 'rgba(255, 36, 56, 0)');
      ctx.fillStyle = bloom;
      ctx.beginPath();
      ctx.arc(0, 0, bloomR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 1a) Cool grey haze under the neutral (silver/white) hill so the floor
      //     glow stays two-toned like the reference, not all magenta.
      if (!o.mini && o.coolX) {
        ctx.save();
        ctx.translate(o.x0 + width * o.coolX, o.baseY + 1);
        ctx.scale(1, 0.32);
        const coolR = Math.max(effH * 1.55, width * 0.32);
        const cool = ctx.createRadialGradient(0, 0, 0, 0, 0, coolR);
        cool.addColorStop(0, 'rgba(216, 218, 226, ' + (0.28 * glow) + ')');
        cool.addColorStop(0.45, 'rgba(176, 178, 188, ' + (0.14 * glow) + ')');
        cool.addColorStop(1, 'rgba(170, 172, 180, 0)');
        ctx.fillStyle = cool;
        ctx.beginPath();
        ctx.arc(0, 0, coolR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 1b) Slanted crimson light beam trailing off the right cluster, like a
      //     reflected stage light skimming off the floor of the player bar.
      if (!o.mini && o.flare) {
        const bx0 = o.x0 + width * 0.83;
        const bx1 = Math.min(w - 4, bx0 + 208);
        const len = bx1 - bx0;
        if (len > 40) {
          ctx.save();
          ctx.translate(bx0, o.baseY + 1);
          ctx.rotate(0.1);
          const beam = ctx.createLinearGradient(0, 0, len, 0);
          beam.addColorStop(0, 'rgba(255, 28, 48, 0)');
          beam.addColorStop(0.16, 'rgba(255, 30, 50, ' + (0.5 * glow) + ')');
          beam.addColorStop(0.5, 'rgba(255, 40, 58, ' + (0.34 * glow) + ')');
          beam.addColorStop(0.82, 'rgba(228, 18, 36, ' + (0.18 * glow) + ')');
          beam.addColorStop(1, 'rgba(200, 12, 28, 0)');
          ctx.fillStyle = beam;
          ctx.shadowColor = 'rgba(255, 24, 53, 0.68)';
          ctx.shadowBlur = 9;
          ctx.fillRect(0, -3.5, len, 7);
          ctx.shadowBlur = 4;
          const ray = ctx.createLinearGradient(0, 0, len, 0);
          ray.addColorStop(0, 'rgba(255, 48, 64, 0)');
          ray.addColorStop(0.22, 'rgba(255, 96, 106, ' + (0.76 * glow) + ')');
          ray.addColorStop(0.72, 'rgba(255, 52, 68, ' + (0.5 * glow) + ')');
          ray.addColorStop(1, 'rgba(220, 16, 34, 0)');
          ctx.fillStyle = ray;
          ctx.globalAlpha = 0.66;
          ctx.fillRect(6, -8, len - 20, 1.4);
          ctx.fillRect(0, 4, len - 14, 1.2);
          ctx.globalAlpha = 0.4;
          ctx.rotate(-0.075);
          const ray2 = ctx.createLinearGradient(0, 0, len, 0);
          ray2.addColorStop(0, 'rgba(255, 60, 74, 0)');
          ray2.addColorStop(0.3, 'rgba(255, 84, 98, ' + (0.56 * glow) + ')');
          ray2.addColorStop(1, 'rgba(220, 16, 34, 0)');
          ctx.fillStyle = ray2;
          ctx.fillRect(12, 1, len - 34, 1.4);
          const flareX = len * 0.58;
          const flare = ctx.createRadialGradient(flareX, 1, 0, flareX, 1, 14);
          flare.addColorStop(0, 'rgba(255, 150, 154, ' + (0.95 * glow) + ')');
          flare.addColorStop(0.4, 'rgba(255, 44, 64, ' + (0.48 * glow) + ')');
          flare.addColorStop(1, 'rgba(255, 24, 53, 0)');
          ctx.fillStyle = flare;
          ctx.fillRect(flareX - 14, -12, 28, 28);
          ctx.restore();
          ctx.globalAlpha = 1;
        }
      }

      // 2) Fading mirrored reflections below the floor line. Red bars mirror in
      //    warm crimson and "silver" bars in cool grey, like the reference.
      const reflMax = o.mini ? 5 : 20;
      const reflGradRed = ctx.createLinearGradient(0, o.baseY + 1, 0, o.baseY + 1 + reflMax);
      reflGradRed.addColorStop(0, 'rgba(252, 152, 160, 0.58)');
      reflGradRed.addColorStop(0.24, 'rgba(218, 96, 108, 0.42)');
      reflGradRed.addColorStop(0.62, 'rgba(154, 42, 56, 0.22)');
      reflGradRed.addColorStop(1, 'rgba(150, 20, 36, 0)');
      const reflGradSilver = ctx.createLinearGradient(0, o.baseY + 1, 0, o.baseY + 1 + reflMax);
      reflGradSilver.addColorStop(0, 'rgba(218, 218, 224, 0.54)');
      reflGradSilver.addColorStop(0.28, 'rgba(176, 176, 184, 0.36)');
      reflGradSilver.addColorStop(0.66, 'rgba(124, 124, 132, 0.19)');
      reflGradSilver.addColorStop(1, 'rgba(190, 190, 196, 0)');
      ctx.save();
      ctx.shadowBlur = o.mini ? 1.5 : 3;
      for (let i = 0; i < count; i++) {
        const env = envs[i];
        if (env < 0.04) continue;
        const x = xStart + i * step + (step - barW) / 2;
        let depth = Math.min(reflMax, (o.mini ? 1 : 2) + heights[i] * (o.mini ? 0.09 : 0.43));
        let limit = depth;
        for (let oi = 0; oi < belowObstacles.length; oi++) {
          const ob = belowObstacles[oi];
          if (x + barW > ob.l - 2 && x < ob.r + 2) {
            limit = Math.min(limit, Math.max(0, ob.t - o.baseY - 2));
          }
        }
        if (limit < 0.6) continue;
        const reflSilver = heats[i] > 0.5;
        ctx.fillStyle = reflSilver ? reflGradSilver : reflGradRed;
        ctx.shadowColor = reflSilver ? 'rgba(200, 200, 208, 0.55)' : 'rgba(248, 86, 100, 0.62)';
        ctx.globalAlpha = Math.min(1, 0.24 + env * 0.7);
        ctx.fillRect(x - 0.5, o.baseY + 1, barW + 1, limit);
      }
      ctx.restore();
      ctx.globalAlpha = 1;

      // 3) Soft bloom bars behind the crisp bars (red glow under red bars,
      //    neutral haze under silver/white bars).
      const haloRed = ctx.createLinearGradient(0, o.baseY - effH - 2, 0, o.baseY);
      haloRed.addColorStop(0, 'rgba(255, 76, 92, 0.62)');
      haloRed.addColorStop(0.5, 'rgba(255, 24, 52, 0.5)');
      haloRed.addColorStop(1, 'rgba(196, 12, 34, 0.32)');
      const haloSilver = ctx.createLinearGradient(0, o.baseY - effH - 2, 0, o.baseY);
      haloSilver.addColorStop(0, 'rgba(236, 236, 240, 0.44)');
      haloSilver.addColorStop(0.5, 'rgba(184, 184, 190, 0.3)');
      haloSilver.addColorStop(1, 'rgba(118, 118, 124, 0.18)');
      ctx.save();
      ctx.shadowBlur = (o.mini ? 1.6 : 9) + burst * 5 + (live ? beatGlow * 3 : 0);
      for (let i = 0; i < count; i++) {
        const env = envs[i];
        if (env < 0.02) continue;
        const x = xStart + i * step + (step - barW) / 2;
        const silver = heats[i] > 0.5;
        ctx.fillStyle = silver ? haloSilver : haloRed;
        ctx.shadowColor = silver ? 'rgba(210, 210, 216, 0.58)' : (o.mini ? 'rgba(255, 22, 44, 0.55)' : 'rgba(255, 22, 44, 0.88)');
        ctx.globalAlpha = Math.min(1, (o.mini ? 0.035 + env * 0.13 : 0.16 + env * 0.58));
        const hw = o.mini ? barW : barW + 1;
        waveRoundedBar(ctx, x - (o.mini ? 0 : 0.5), o.baseY - heights[i], hw, heights[i], hw / 2);
      }
      ctx.restore();
      ctx.globalAlpha = 1;

      // 4) Main bars. Each bar gets its own vertical gradient keyed to its own
      //    height: soft crimson at the tip, warming to a pale pink/white base.
      //    White/silver bars use a neutral grey-white ramp for the shoulders
      //    and the second hills. Mini echo bars use deep red with a dark base.
      const gradCache = new Map();
      function barPaint(kind, hgt) {
        const key = kind + ':' + Math.round(hgt * 2);
        let g = gradCache.get(key);
        if (g) return g;
        const top = o.baseY - hgt;
        g = ctx.createLinearGradient(0, top, 0, o.baseY);
        if (kind === 'white') {
          g.addColorStop(0, 'rgba(232, 232, 234, 0.96)');
          g.addColorStop(0.18, 'rgba(250, 250, 250, 0.99)');
          g.addColorStop(0.6, 'rgba(249, 248, 248, 1)');
          g.addColorStop(1, 'rgba(254, 254, 254, 1)');
        } else if (kind === 'silver') {
          g.addColorStop(0, 'rgba(176, 176, 178, 0.95)');
          g.addColorStop(0.25, 'rgba(194, 194, 196, 0.97)');
          g.addColorStop(0.6, 'rgba(208, 208, 210, 0.98)');
          g.addColorStop(1, 'rgba(228, 228, 230, 0.99)');
        } else if (kind === 'mini') {
          g.addColorStop(0, 'rgba(255, 96, 104, 0.99)');
          g.addColorStop(0.18, 'rgba(250, 78, 86, 0.99)');
          g.addColorStop(0.5, 'rgba(240, 58, 68, 0.99)');
          g.addColorStop(0.75, 'rgba(226, 50, 62, 0.98)');
          g.addColorStop(0.88, 'rgba(186, 38, 50, 0.96)');
          g.addColorStop(1, 'rgba(128, 26, 36, 0.94)');
        } else {
          // Short bars lean toward pastel pink; tall bars keep the deep red tip.
          const lite = Math.max(0, Math.min(1, (17 - hgt) / 12)) * 0.78;
          const m = function (r, gc, b, a) {
            return 'rgba(' + Math.round(r + (253 - r) * lite) + ',' +
              Math.round(gc + (140 - gc) * lite) + ',' +
              Math.round(b + (148 - b) * lite) + ',' + a + ')';
          };
          g.addColorStop(0, m(250, 90, 100, 0.99));
          g.addColorStop(0.22, m(250, 104, 114, 0.99));
          g.addColorStop(0.48, m(248, 118, 128, 0.99));
          g.addColorStop(0.64, m(251, 162, 168, 0.99));
          g.addColorStop(0.76, m(253, 196, 199, 0.99));
          g.addColorStop(0.86, m(252, 222, 225, 0.99));
          g.addColorStop(0.94, m(250, 238, 241, 1));
          g.addColorStop(1, m(253, 248, 249, 1));
        }
        gradCache.set(key, g);
        return g;
      }
      ctx.save();
      for (let i = 0; i < count; i++) {
        const env = envs[i];
        const hgt = heights[i];
        const p = count > 1 ? i / (count - 1) : 0.5;
        const x = xStart + i * step + (step - barW) / 2;
        const fade = Math.min(1, env * 14);
        const tail = o.tailFade ? o.tailFade(p) : 1;
        const kind = o.mini ? 'mini' : (heats[i] > 0.8 ? 'white' : (heats[i] > 0.5 ? 'silver' : 'red'));
        ctx.fillStyle = barPaint(kind, hgt);
        ctx.shadowColor = kind === 'red' || kind === 'mini' ? 'rgba(255, 34, 50, 0.9)' : 'rgba(228, 228, 234, 0.6)';
        ctx.shadowBlur = (kind === 'mini' ? 2 : 5) + (live ? beatGlow * 2 : 0);
        if (kind === 'mini') {
          ctx.globalAlpha = 0.84 + 0.16 * (0.45 * waveHash(i * 1.91 + o.seed * 4.7) + 0.55 * env);
        } else {
          ctx.globalAlpha = Math.min(1, 0.14 + 0.86 * fade) * tail;
        }
        waveRoundedBar(ctx, x, o.baseY - hgt, barW, hgt, barW / 2);
      }
      ctx.restore();
      ctx.globalAlpha = 1;

      // 6) Faint glowing floor line that fades at both cluster ends.
      if (!o.mini) {
        const line = ctx.createLinearGradient(o.x0, 0, o.x1, 0);
        line.addColorStop(0, 'rgba(255, 40, 64, 0)');
        line.addColorStop(0.5, 'rgba(255, 84, 100, ' + (0.26 * glow) + ')');
        line.addColorStop(1, 'rgba(255, 40, 64, 0)');
        ctx.save();
        ctx.shadowColor = 'rgba(255, 24, 53, 0.7)';
        ctx.shadowBlur = 5;
        ctx.fillStyle = line;
        ctx.fillRect(o.x0, o.baseY - 0.5, width, 1);
        ctx.restore();
      }
    }

    // ---- measure live free space around the controls ----
    // Clip an element's box to any overflow-hidden ancestors inside the bar
    // so a long, visually truncated track title does not report its full
    // untruncated text width and squeeze the waveform out of existence.
    function clippedRect(el) {
      const r = el.getBoundingClientRect();
      let l = r.left;
      let rr = r.right;
      let p = el.parentElement;
      while (p && p !== host) {
        const cs = getComputedStyle(p);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
          const pr = p.getBoundingClientRect();
          if (pr.width > 0) {
            l = Math.max(l, pr.left);
            rr = Math.min(rr, pr.right);
          }
        }
        p = p.parentElement;
      }
      if (rr <= l) return null;
      return { left: l, right: rr, top: r.top, bottom: r.bottom, width: rr - l, height: r.height };
    }

    const local = (r) => r ? { l: r.left - barRect.left, r: r.right - barRect.left, t: r.top - barRect.top } : null;
    const widget = host.querySelector('[data-testid="now-playing-widget-v2"]');
    let contentRight = 0;
    if (widget) {
      widget.querySelectorAll('[data-testid="cover-art-container"], [data-testid="context-item-link"], [data-testid="now-playing-widget-v2-byline"], button').forEach(function (el) {
        const r = visibleRect(el);
        if (!r) return;
        const cr = clippedRect(el);
        if (cr) contentRight = Math.max(contentRight, cr.right);
      });
      if (!contentRight) {
        const r = visibleRect(widget);
        if (r) contentRight = r.left + Math.min(r.width, 200);
      }
    }

    let controlsLeft = 0;
    let controlsRight = 0;
    const controls = host.querySelector('[data-testid="general-controls"]');
    if (controls) {
      controls.querySelectorAll('button').forEach(function (b) {
        const r = visibleRect(b);
        if (!r) return;
        const l = r.left - barRect.left;
        const rr = r.right - barRect.left;
        if (!controlsLeft || l < controlsLeft) controlsLeft = l;
        controlsRight = Math.max(controlsRight, rr);
      });
    }

    const volumeBar = host.querySelector('[data-testid="volume-bar"]');
    let actionsLeft = Infinity;
    let rightSection = null;
    if (volumeBar) {
      let c = volumeBar;
      while (c && c.parentElement && c.parentElement.parentElement !== host) c = c.parentElement;
      if (c && c.parentElement && c.parentElement.parentElement === host) rightSection = c;
    }
    if (!rightSection) {
      const wrap = Array.from(host.children).find(function (el) {
        return el.tagName === 'DIV' && el.id !== 'spicekit-volpop';
      });
      if (wrap) rightSection = wrap.lastElementChild;
    }
    if (rightSection) {
      rightSection.querySelectorAll('button').forEach(function (b) {
        const r = visibleRect(b);
        if (!r) return;
        const l = r.left - barRect.left;
        // only buttons that live in the right-hand action row (not popovers)
        if (r.top - barRect.top > h * 0.65) return;
        if (l < actionsLeft) actionsLeft = l;
      });
    }

    // "White"/"silver" vs red styling for individual bars, keyed on horizontal
    // position. Left: red through the summit, white shoulder after the drop,
    // tiny dark saddle, then the muted silver second hill and fading tail.
    // Right: silver lead-in and white hill, white climb, then crimson peak
    // and pink/red tail.
    function waveHeatLeft(p) {
      const silverRegion = waveSmooth((p - 0.545) / 0.03);
      const whiteZone = waveSmooth((p - 0.55) / 0.03) * (1 - waveSmooth((p - 0.70) / 0.03));
      return Math.max(0.14, 0.62 * silverRegion, 0.95 * whiteZone);
    }

    function waveHeatRight(p) {
      const lead = 1 - waveSmooth((p - 0.31) / 0.07);
      const whiteRise = waveSmooth((p - 0.27) / 0.04) * (1 - waveSmooth((p - 0.465) / 0.02));
      return Math.max(0.14, 0.62 * lead, 0.95 * whiteRise);
    }

    const leftTime = local(visibleRect(host.querySelector('[data-testid="playback-position"]')));
    const controlsCenter = controlsLeft && controlsRight ? (controlsLeft + controlsRight) / 2 : 0;

    // Left cluster: anchored left of the transport controls, 45 bars across
    // ~226px like the reference, never touching the track widget or the time.
    let leftEnd = w - 16;
    if (controlsLeft) leftEnd = Math.min(leftEnd, controlsLeft - 18);
    if (leftTime) leftEnd = Math.min(leftEnd, leftTime.l - 9);
    const leftContentEdge = contentRight ? contentRight - barRect.left : 0;
    const leftWidth = Math.min(226, leftEnd - (leftContentEdge + 18));
    if (contentRight && leftWidth >= 90) {
      let lx0 = leftContentEdge + 18;
      if (controlsCenter) {
        const wanted = controlsCenter - 460 - 0.47 * leftWidth;
        if (wanted > lx0) lx0 = Math.min(wanted, leftEnd - leftWidth);
      }
      paintCluster({
        x0: lx0,
        x1: Math.min(leftEnd, lx0 + leftWidth),
        baseY: baseY - 1,
        maxH: Math.min(47, Math.max(30, h * 0.55)),
        env: waveEnvLeft,
        heat: waveHeatLeft,
        seed: 1,
        pitch: 4.95,
        barW: 2.0,
        peakX: 0.466,
        coolX: 0.845,
        minWidth: 90,
        mini: false,
        tailFade: function (p) { return 0.28 + 0.72 * waveSmooth((1 - p) / 0.14); },
      });
    }

    // Right cluster: 40 bars across ~199px, base a little higher than the
    // left cluster like the reference, compact silver lead-in then red peak.
    if (controlsRight) {
      let rx0 = controlsRight + 180;
      let rx1 = isFinite(actionsLeft) ? actionsLeft - 44 : w - 16;
      rx1 = Math.min(rx1, rx0 + 199);
      if (rx1 - rx0 < 150) {
        rx0 = controlsRight + 70;
        rx1 = Math.min(isFinite(actionsLeft) ? actionsLeft - 28 : w - 16, rx0 + 220);
      }
      if (rx1 - rx0 >= 120) {
        paintCluster({
          x0: rx0,
          x1: rx1,
          baseY: Math.max(24, baseY - 7),
          maxH: Math.min(56, Math.max(30, h * 0.6)),
          env: waveEnvRight,
          heat: waveHeatRight,
          seed: 2,
          pitch: 4.95,
          barW: 2.0,
          peakX: 0.487,
          coolX: 0.14,
          minWidth: 120,
          mini: false,
          flare: true,
        });
      }
    }

    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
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
    if (api.updateRequired || !memberAccessOk()) {
      if (api.updateRequired && !document.getElementById('spicekit-update')) showUpdateScreen();
      if (!api.updateRequired && !memberAccessOk() && !document.getElementById('spicekit-member')) {
        showMembershipScreen();
      }
      syncSnow(0);
      syncStars(0);
      syncLeaves(0);
      syncWave(false);
      const deck = document.getElementById('spicekit-deck');
      if (deck) deck.style.display = 'none';
      const strip = document.getElementById('spicekit-player');
      if (strip) strip.style.display = 'none';
      document.documentElement.classList.remove('spicekit-deck-on');
      // Keep playback stopped; media keys must not sneak music through the lock.
      pausePlaybackForUpdate();
      return;
    }
    const motion = api.motionEnabled();
    syncSnow(motion ? fxNumber('--spicekit-snow') : 0);
    syncStars(motion ? fxNumber('--spicekit-stars') : 0);
    syncLeaves(motion ? fxNumber('--spicekit-leaves') : 0);
    syncWave(fxNumber('--spicekit-wave') > 0);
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
    if (api.updateRequired || !memberAccessOk()) return false;
    const t = themeById(id);
    if (!t) return false;
    applyThemeFile(t.file);
    api.settings.set('theme', t.id);
    setTimeout(syncFx, 220);
    return true;
  };

  // Apply a previously chosen theme right away.
  (function applySavedTheme() {
    if (api.updateRequired || !memberAccessOk()) return;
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
    if (api.updateRequired || !memberAccessOk()) return;
    setTimeout(bootVolume, 1000);
    setTimeout(syncFx, 1200);
  }

  document.documentElement.classList.add('spicekit-on');
  ensureBaseStyles();
  window.SpiceKit = api;
  window.__spicekit = api;

  // A cached "newer release" check pauses everything before plugins start.
  if (api.updateRequired) lockForUpdate();
  // Membership is checked before plugins start too: a non-member or someone
  // who left the server gets the lock screen, not themes or plugins.
  if (!memberAccessOk()) lockForMembership(memberReason || initialMemberReason(api.member));
  else {
    reportUsage(api.member);
    ensureActiveHeartbeat();
  }

  // Refresh the check right after launch, often while left open, and when the
  // window is brought back to the front so a new release locks old builds fast.
  setTimeout(function () {
    checkForUpdates(false);
  }, 1200);
  setInterval(function () {
    checkForUpdates(false);
  }, 15 * 60 * 1000);
  window.addEventListener('focus', function () {
    if (api.updateRequired) return;
    if (Date.now() - lastAttemptAt > 5 * 60 * 1000) checkForUpdates(false);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || api.updateRequired) return;
    if (Date.now() - lastAttemptAt > 5 * 60 * 1000) checkForUpdates(false);
  });

  // Live membership checks: right after launch, every 5 seconds, and when
  // Spotify is focused again, so leaving the Discord server or revoking the
  // Discord authorization locks the open client without a restart.
  memberLastCheck = Date.now();
  setTimeout(function () {
    checkMembership(false);
  }, 350);
  setInterval(function () {
    checkMembership(false);
  }, MEMBER_CHECK_MS);
  window.addEventListener('focus', function () {
    if (Date.now() - memberLastCheck > MEMBER_FOCUS_MS) checkMembership(false);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (Date.now() - memberLastCheck > MEMBER_FOCUS_MS) checkMembership(false);
  });
  window.addEventListener('online', function () {
    if (Date.now() - memberLastCheck > 5 * 1000) checkMembership(false);
  });

  // Listen for a fresh `spicekit login` / `spicekit logout` handoff on
  // localhost. Fast while locked so unlock is instant; the same cadence as the
  // membership check while unlocked so `spicekit logout` locks immediately.
  let memberLastHandoffPoll = 0;
  setInterval(function () {
    if (api.updateRequired || memberChecking) return;
    const now = Date.now();
    if (!memberLocked && now - memberLastHandoffPoll < MEMBER_CHECK_MS) return;
    memberLastHandoffPoll = now;
    checkMemberHandoff();
  }, MEMBER_HANDOFF_MS);

  // Spotify renders its shell shortly after load, so give it a beat.
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(markReady, 800);
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(markReady, 800);
    }, { once: true });
  }
})();
