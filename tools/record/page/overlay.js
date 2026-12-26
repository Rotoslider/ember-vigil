/**
 * The drawn mouse pointer, captions, title cards and key hints, in the lettering and colours of the game. Everything here is
 * a function of time (`frame(t)`), so it looks the same in a live recording, in a frame-exact one, and as a transparent layer
 * for the edit (lib/cards.mjs).
 */
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const out = (t) => 1 - (1 - clamp(t)) ** 4;
  const into = (t) => clamp(t) ** 2.4;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const TONES = {
    cyan: ['#9aecff', '#52dcff', '#0a6c8c'], amber: ['#ffd58a', '#ffb43c', '#a2530c'], violet: ['#eda6ff', '#d861ff', '#691f9c'],
    red: ['#ff969f', '#ff5061', '#8d1323'], green: ['#a0ffce', '#4cee9d', '#0e7847'], steel: ['#f0f6fa', '#d6e2eb', '#41536a'],
  };
  const SPEAKERS = { vesta: ['VESTA', 'cyan'], rook: ['ROOK', 'amber'], atlas: ['ATLAS', 'green'], cantor: ['THE CANTOR', 'violet'], system: ['HEARTH', 'steel'], warden: ['WARDEN', 'steel'] };

  const CSS = `
  .rv { position: absolute; inset: 0; font-size: calc(var(--u) * 16px); color: #e9f3f8; overflow: hidden; pointer-events: none; -webkit-font-smoothing: antialiased; }
  .rv * { box-sizing: border-box; }
  .rv-item { position: absolute; will-change: transform, opacity; }
  .rv-title { inset: 0; display: grid; place-content: center; justify-items: center; text-align: center; gap: 1.1rem; }
  .rv-title { gap: 1.1em; }
  .rv-title .scrim { position: absolute; inset: 0; background: radial-gradient(75% 60% at 50% 50%, rgba(3,6,10,.80), rgba(3,6,10,.46) 60%, rgba(3,6,10,.16)); }
  .rv-title.solid .scrim { background: radial-gradient(90% 80% at 50% 45%, #101a26, #05090e 62%, #030509); }
  .rv-title > div, .rv-title > svg { position: relative; }
  .rv-kicker { font: 600 1.35em/1 'Barlow Semi Condensed', sans-serif; letter-spacing: .34em; margin-right: -.34em; text-transform: uppercase; color: var(--hi); }
  .rv-head { font: 700 5.6em/1.04 'Chakra Petch', sans-serif; letter-spacing: .045em; text-transform: uppercase; max-width: 15em; padding: 0 .4em; text-wrap: balance; text-shadow: 0 .03em .06em rgba(0,0,0,.8), 0 0 .5em color-mix(in srgb, var(--tone) 32%, transparent); }
  .rv-head span { display: inline-block; white-space: pre; }
  .rv-rule { display: flex; align-items: center; gap: .9em; width: 34em; max-width: 78vw; }
  .rv-rule i { flex: 1; height: calc(var(--u) * 1.6px); background: linear-gradient(90deg, transparent, var(--tone)); }
  .rv-rule i:last-child { transform: scaleX(-1); }
  .rv-rule b { width: .62em; height: .62em; background: var(--hi); transform: rotate(45deg); box-shadow: 0 0 .9em var(--tone); }
  .rv-sub { font: 500 1.75em/1.35 'Barlow', sans-serif; color: #c4d4df; max-width: 32em; text-wrap: balance; text-shadow: 0 .06em .2em #000; }
  .rv-lower { left: 5em; bottom: 9.5em; display: flex; }
  .rv-lower .bar { width: .32em; background: linear-gradient(180deg, var(--hi), var(--tone)); box-shadow: 0 0 1em color-mix(in srgb, var(--tone) 70%, transparent); transform-origin: 50% 100%; }
  .rv-lower .box { overflow: hidden; }
  .rv-lower .in { padding: .95em 3.4em 1.05em 1.35em; background: linear-gradient(90deg, rgba(6,11,17,.90), rgba(6,11,17,.72) 72%, rgba(6,11,17,0)); }
  .rv-lower .k { font: 600 1.05em/1 'Barlow Semi Condensed', sans-serif; letter-spacing: .22em; text-transform: uppercase; color: var(--hi); margin-bottom: .5em; }
  .rv-lower .n { font: 700 2.5em/1.08 'Chakra Petch', sans-serif; letter-spacing: .05em; text-transform: uppercase; white-space: nowrap; }
  .rv-lower .d { font: 500 1.4em/1.35 'Barlow', sans-serif; color: #b9cad6; margin-top: .35em; max-width: 34em; }
  .rv-caption { left: 50%; bottom: 7.5em; width: max-content; max-width: 62em; }
  .rv-caption > div { transform: translateX(-50%); display: grid; justify-items: center; gap: .5em; padding: .7em 1.6em .85em; text-align: center; background: linear-gradient(90deg, rgba(4,8,12,0), rgba(4,8,12,.80) 14%, rgba(4,8,12,.80) 86%, rgba(4,8,12,0)); }
  .rv-caption .who { font: 600 1.05em/1 'Barlow Semi Condensed', sans-serif; letter-spacing: .26em; margin-right: -.26em; color: var(--hi); }
  .rv-caption .t { font: 500 2em/1.3 'Barlow', sans-serif; text-wrap: balance; text-shadow: 0 .05em .15em #000; }
  .rv-punch { left: 0; right: 0; top: 17%; display: grid; justify-items: center; text-align: center; }
  .rv-punch .t { font: 700 5em/1.08 'Chakra Petch', sans-serif; letter-spacing: .02em; text-transform: uppercase; max-width: 11.4em; text-wrap: balance; -webkit-text-stroke: .11em rgba(3,6,10,.88); paint-order: stroke fill; text-shadow: 0 .06em .22em rgba(0,0,0,.75); }
  .rv-punch .t b { color: var(--tone); font-weight: 700; }
  .rv-punch .d { margin-top: .35em; font: 600 2.6em/1.25 'Barlow', sans-serif; max-width: 17em; text-wrap: balance; -webkit-text-stroke: .13em rgba(3,6,10,.88); paint-order: stroke fill; }
  .rv-key { right: 5em; bottom: 9.5em; display: flex; align-items: center; gap: 1em; padding: .9em 1.35em .9em 1.1em; background: rgba(6,11,17,.84); border-left: .22em solid var(--tone); }
  .rv-key kbd { display: inline-grid; place-items: center; min-width: 2.15em; height: 2.15em; padding: 0 .6em; font: 700 1.5em/1 'JetBrains Mono', monospace; color: var(--hi); background: linear-gradient(180deg, color-mix(in srgb, var(--hi) 20%, transparent), color-mix(in srgb, var(--hi) 7%, transparent)); border: calc(var(--u) * 1.6px) solid color-mix(in srgb, var(--hi) 55%, transparent); border-bottom-width: calc(var(--u) * 4px); border-radius: .22em; }
  .rv-key .l { font: 600 1.55em/1 'Barlow Semi Condensed', sans-serif; letter-spacing: .06em; }
  .rv-chapter { left: 5em; bottom: 8em; }
  .rv-chapter::before { content: ''; position: absolute; inset: -5em -14em -9em -6em; background: radial-gradient(60% 62% at 34% 56%, rgba(3,6,10,.72), rgba(3,6,10,0)); }
  .rv-chapter > div { position: relative; }
  .rv-chapter .n { font: 700 3.5em/1.05 'Chakra Petch', sans-serif; letter-spacing: .06em; text-transform: uppercase; white-space: nowrap; text-shadow: 0 .04em .16em rgba(0,0,0,.85); }
  .rv-chapter .q { font: 400 2.8em/1.3 'Barlow', sans-serif; font-style: italic; margin-top: .4em; height: 1.3em; white-space: nowrap; text-shadow: 0 .05em .18em rgba(0,0,0,.9); }
  .rv-lines { width: 0; height: 0; }
  .rv-lines > div { transform: translateX(-50%); width: max-content; text-align: center; font: 600 3em/1.38 'Chakra Petch', sans-serif; letter-spacing: .02em; text-shadow: 0 .05em .16em rgba(0,0,0,.95), 0 0 .8em rgba(0,0,0,.8); }
  .rv-tall .rv-lower, .rv-tall .rv-key { bottom: 24em; } .rv-tall .rv-lower { left: 2.6em; } .rv-tall .rv-key { right: 2.6em; }
  .rv-tall .rv-caption { bottom: 23em; max-width: 34em; } .rv-tall .rv-caption .t { font-weight: 600; font-size: 2.5em; }
  .rv-tall .rv-head { font-size: 5.2em; max-width: 9em; } .rv-tall .rv-lower .n { white-space: normal; }
  /* on a phone the buttons of the video app lie along the edges: words keep to the middle 82% */
  .rv-tall .rv-punch { left: 9%; right: 9%; } .rv-tall .rv-lower { max-width: 80%; } .rv-tall .rv-lower .in { padding-right: 1.6em; }
  .rv-tall .rv-title > :not(.scrim) { max-width: calc(var(--u) * 590px); } .rv-tall .rv-head { padding: 0; }
  .rv-pointer { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 5; will-change: transform; }
  .rv-pointer svg { position: absolute; overflow: visible; filter: drop-shadow(0 calc(var(--u) * 1.5px) calc(var(--u) * 2.5px) rgba(0,0,0,.65)); }
  .rv-ripple { position: absolute; left: 0; top: 0; border-radius: 50%; border: calc(var(--u) * 3px) solid #ffd58a; box-shadow: 0 0 calc(var(--u) * 10px) rgba(255,180,60,.8), inset 0 0 calc(var(--u) * 8px) rgba(255,180,60,.5); z-index: 4; }`;

  // The logotype of the title screen (src/ui/screens/parts/Logo.tsx), as a still.
  const GLYPHS = { E: [78, 'M78 8H22L8 22V78L22 92H78M27 50H66'], M: [92, 'M8 104V4L46 56 84 4V104'], B: [82, 'M8 92V8H60L74 22V37L61 50 74 63V78L60 92ZM27 50H61'], R: [82, 'M8 104V8H60L74 22V41L61 55H27M45 55 80 106'], V: [92, 'M6-6 46 95 86-6'], I: [16, 'M8-4V104'], G: [108, 'M100 24 84 8H27L8 27V73L27 92H81L100 73V50H84'], L: [74, 'M8-4V78L22 92H74'] };
  function logo(widthEm) {
    const word = (text) => { const g = [...text].map((c) => GLYPHS[c]); const gap = (520 - g.reduce((s, k) => s + k[0], 0)) / (g.length - 1); let x = 0; return g.map(([w, d]) => { const o = [d, x]; x += w + gap; return o; }); };
    // user-space gradients are measured in the letter's own coordinates, so each letter gets its own
    const row = (text, y, stops, r, cy, tag) => word(text).map(([d, x], i) => `<radialGradient id="${tag}${i}" gradientUnits="userSpaceOnUse" cx="${CX - x}" cy="${cy}" r="${r}">${stops}</radialGradient><g transform="translate(${x} ${y})"><path d="${d}" clip-path="url(#rvc)" stroke="url(#${tag}${i})"/></g>`).join('');
    const CX = word('VIGIL')[2][1] + 54;
    return `<svg viewBox="-20 -20 560 274" style="width:${widthEm}em;overflow:visible;filter:drop-shadow(0 .2em .3em rgba(0,0,0,.8)) drop-shadow(0 0 1.6em rgba(255,110,30,.32))">
      <defs><clipPath id="rvc"><rect x="-4" y="0" width="130" height="100"/></clipPath><radialGradient id="rvh"><stop offset="0" stop-color="#ffd890" stop-opacity=".95"/><stop offset=".3" stop-color="#ff8a2a" stop-opacity=".5"/><stop offset="1" stop-color="#ff500a" stop-opacity="0"/></radialGradient></defs>
      <g fill="none" stroke-width="16" stroke-miterlimit="8">${row('EMBER', 0, '<stop offset=".2" stop-color="#fff4d2"/><stop offset=".38" stop-color="#ffd06a"/><stop offset=".62" stop-color="#ff8a2a"/><stop offset="1" stop-color="#d4400f"/>', 330, 184, 'rva')}${row('VIGIL', 134, '<stop offset=".12" stop-color="#ffd98f"/><stop offset=".27" stop-color="#ffe9c9"/><stop offset=".5" stop-color="#e8f1f6"/><stop offset="1" stop-color="#93a9ba"/>', 250, 50, 'rvb')}</g>
      <path d="M0 117H${CX - 26}M${CX + 26} 117H520" stroke="#ffb65a" stroke-width="1.5" opacity=".55"/><path d="M${CX - 7} 117l7-7 7 7-7 7z" fill="#ffcf7d"/>
      <circle cx="${CX}" cy="184" r="52" fill="url(#rvh)"/><circle cx="${CX}" cy="184" r="12" fill="#ffc24a"/><circle cx="${CX}" cy="184" r="8" fill="#fffbe8"/></svg>`;
  }

  const POINTERS = {
    // hot spot at 0,0
    arrow: '<path d="M0 0 L0 19.2 L4.6 15.1 L7.6 22 L10.9 20.6 L7.9 13.8 L14 13.4 Z" fill="#f6fbff" stroke="#05090e" stroke-width="1.5" stroke-linejoin="round"/>',
    hand: '<path d="M-1.8 1.2 C-1.8 -1 1.8 -1 1.8 1.2 V8.4 C2.4 7.2 5 7.5 5.2 9 C6 8 8.3 8.4 8.5 9.9 C9.5 9.2 11.4 9.8 11.4 11.5 V16 C11.4 20.5 9 23 4.6 23 C.8 23 -1 21.4 -3 18 L-6.4 12.6 C-7.2 11 -5.2 9.8 -4 11 L-1.8 13.4 Z" fill="#f6fbff" stroke="#05090e" stroke-width="1.5" stroke-linejoin="round"/>',
    cross: '<path d="M0 -13V-4M0 4V13M-13 0H-4M4 0H13" stroke="#05090e" stroke-width="4" stroke-linecap="round"/><path d="M0 -13V-4M0 4V13M-13 0H-4M4 0H13" stroke="#ffd58a" stroke-width="1.8" stroke-linecap="round"/><circle r="1.6" fill="#ffd58a" stroke="#05090e" stroke-width=".8"/>',
    text: '<path d="M-3.4 -10 C-1 -10 0 -9 0 -8 V8 C0 9 -1 10 -3.4 10 M3.4 -10 C1 -10 0 -9 0 -8 M0 8 C0 9 1 10 3.4 10" fill="none" stroke="#05090e" stroke-width="3.6"/><path d="M-3.4 -10 C-1 -10 0 -9 0 -8 V8 C0 9 -1 10 -3.4 10 M3.4 -10 C1 -10 0 -9 0 -8 M0 8 C0 9 1 10 3.4 10" fill="none" stroke="#f6fbff" stroke-width="1.7"/>',
  };

  let root, W, H, u, pointerEl, now = 0, shape = '', press = 0;
  const items = new Map();
  const ripples = [];

  function html(kind, o) {
    switch (kind) {
      case 'title': return `<div class="scrim"></div>${o.logo ? logo(o.logo === true ? 46 : o.logo) : ''}${o.kicker ? `<div class="rv-kicker">${esc(o.kicker)}</div>` : ''}${o.title ? `<div class="rv-head">${esc(o.title).split(/( )/).map((w) => `<span>${w}</span>`).join('')}</div>` : ''}${o.rule === false || o.logo ? '' : '<div class="rv-rule"><i></i><b></b><i></i></div>'}${o.sub ? `<div class="rv-sub">${esc(o.sub)}</div>` : ''}`;
      case 'lower': return `<div class="bar"></div><div class="box"><div class="in">${o.kicker ? `<div class="k">${esc(o.kicker)}</div>` : ''}<div class="n">${esc(o.title)}</div>${o.sub ? `<div class="d">${esc(o.sub)}</div>` : ''}</div></div>`;
      case 'caption': return `<div>${o.who ? `<div class="who">${esc(SPEAKERS[o.who]?.[0] ?? o.who)}</div>` : ''}<div class="t">${esc(o.text)}</div></div>`;
      case 'punch': return `<div class="t">${esc(o.text).replace(/\*(.+?)\*/g, '<b>$1</b>')}</div>${o.sub ? `<div class="d">${esc(o.sub)}</div>` : ''}`;
      case 'key': return `${[].concat(o.keys).map((k) => `<kbd>${esc(k)}</kbd>`).join('')}<span class="l">${esc(o.label)}</span>`;
      case 'chapter': return `<div class="n">${esc(o.title)}</div><div class="q">${esc(o.ask)}</div>`;
      case 'lines': return `<div>${[].concat(o.text).map(esc).join('<br>')}</div>`;
      default: throw new Error(`no such card: ${kind}`);
    }
  }

  /** Looks of a card `t` seconds after it came, `left` seconds before it goes. */
  function pose(it, t, left) {
    const { el, kind } = it;
    const a = out(t / 0.55), z = into(1 - clamp(left / 0.35));
    const at = (sel) => el.querySelector(sel);
    const em = u * 16;
    if (kind === 'title') {
      const scrim = at('.scrim');
      const solid = it.o.solid;
      scrim.style.opacity = (solid && it.o.cut ? 1 : Math.min(clamp(t / 0.5), 1 - z)) * (it.o.scrim ?? 1);
      const parts = [...el.children].filter((c) => c !== scrim);
      parts.forEach((c, i) => {
        const k = out((t - 0.12 - i * 0.13) / 0.75);
        c.style.opacity = k * (1 - z);
        c.style.transform = `translateY(${((1 - k) * 1.1 * em).toFixed(2)}px) scale(${(1 + t * 0.0035).toFixed(5)})`;
      });
      const head = at('.rv-head');
      if (head) [...head.children].forEach((w, i) => { const k = out((t - 0.2 - i * 0.05) / 0.7); w.style.opacity = k; w.style.transform = `translateY(${((1 - k) * 0.35).toFixed(4)}em)`; });
      const rule = at('.rv-rule');
      if (rule) rule.style.width = `${(34 * out((t - 0.3) / 0.9)).toFixed(3)}em`;
    } else if (kind === 'lower') {
      at('.bar').style.transform = `scaleY(${out(t / 0.35) * (1 - z)})`;
      at('.in').style.transform = `translateX(${(-102 * (1 - out((t - 0.12) / 0.6)) - 102 * into(z)).toFixed(3)}%)`;
      el.style.opacity = 1;
    } else if (kind === 'chapter') {
      // a name, and later (`askAt`, seconds after it came) a second line under it
      const q = out((t - (it.o.askAt ?? 1)) / 0.55);
      el.style.opacity = a * (1 - z);
      at('.n').style.transform = `translateX(${((a - 1) * 1.2 * em).toFixed(2)}px)`;
      at('.q').style.opacity = q;
      at('.q').style.transform = `translateY(${((1 - q) * 0.5 * em).toFixed(2)}px)`;
    } else if (kind === 'punch') {
      const k = clamp(t / 0.22), pop = k < 1 ? 1.16 - 0.16 * out(k) : 1;
      el.style.opacity = Math.min(clamp(t / 0.1), 1 - z);
      el.style.transform = `scale(${pop.toFixed(4)})`;
    } else {
      el.style.opacity = a * (1 - z);
      el.style.transform = kind === 'key' ? `translateX(${((1 - a + z) * 1.6 * em).toFixed(2)}px)` : `translateY(${((1 - a) * 0.7 * em).toFixed(2)}px)`;
    }
  }

  window.__overlay = {
    mount(el, w, h) {
      root = el; W = w; H = h;
      const tall = H > W;
      u = tall ? W / 720 : Math.min(H / 1080, W / 1720);
      const style = document.createElement('style');
      style.textContent = (window.__recFonts ?? '') + CSS;
      document.head.append(style);
      root.classList.add('rv');
      root.classList.toggle('rv-tall', tall);
      root.style.setProperty('--u', u);
      pointerEl = document.createElement('div');
      pointerEl.className = 'rv-pointer';
      pointerEl.style.display = 'none';
      root.append(pointerEl);
      return document.fonts ? Promise.all(['700 16px "Chakra Petch"', '500 16px "Barlow"', 'italic 400 16px "Barlow"', '600 16px "Barlow"', '500 16px "Barlow Semi Condensed"', '600 16px "Barlow Semi Condensed"', '700 16px "JetBrains Mono"'].map((f) => document.fonts.load(f))).then(() => undefined) : undefined;
    },
    /** `dur` seconds, or no end until drop(). `at` = when it comes, on the clock given to frame(). */
    add(id, kind, o, dur, at = null) {
      this.remove(id);
      const el = document.createElement('div');
      el.className = `rv-item rv-${kind}${o.solid ? ' solid' : ''}`;
      const tone = TONES[o.tone ?? (o.who && SPEAKERS[o.who]?.[1]) ?? (kind === 'key' || kind === 'caption' ? 'cyan' : 'amber')];
      el.style.setProperty('--hi', tone[0]); el.style.setProperty('--tone', tone[1]); el.style.setProperty('--lo', tone[2]);
      el.innerHTML = html(kind, o);
      if (o.x !== undefined) el.style.left = `${o.x * 100}%`;
      if (o.y !== undefined) { el.style.top = `${o.y * 100}%`; el.style.bottom = 'auto'; }
      if (o.size) el.style.fontSize = `${o.size}em`;
      root.append(el);
      const it = { el, kind, o, at, end: dur == null ? Infinity : dur };
      items.set(id, it);
      pose(it, at === null ? 0 : (now - at) / 1000, 1);
    },
    drop(id) { const it = items.get(id); if (it && it.at !== null) it.end = Math.min(it.end, (now - it.at) / 1000 + 0.35); },
    remove(id) { items.get(id)?.el.remove(); items.delete(id); },
    pointer(p, game) {
      pointerEl.style.display = p.visible ? '' : 'none';
      if (!p.visible) return;
      let want = 'arrow';
      try {
        const doc = game.contentDocument, el = doc.elementFromPoint(p.x, p.y);
        const c = el ? doc.defaultView.getComputedStyle(el).cursor : '';
        want = c === 'pointer' ? 'hand' : c === 'crosshair' ? 'cross' : c === 'text' ? 'text' : 'arrow';
      } catch { /* between two pages */ }
      if (want !== shape) { shape = want; pointerEl.innerHTML = `<svg width="1" height="1"><g>${POINTERS[want]}</g></svg>`; }
      press += ((p.down ? 1 : 0) - press) * 0.45;
      const s = (p.scale ?? 1) * u * 1.45 * (1 - 0.13 * press);
      pointerEl.style.transform = `translate(${p.x}px, ${p.y}px)`;
      pointerEl.firstChild.firstChild.setAttribute('transform', `scale(${s.toFixed(4)})`);
      for (const c of p.clicks ?? []) {
        const el = document.createElement('div');
        el.className = 'rv-ripple';
        root.append(el);
        ripples.push({ el, x: c.x, y: c.y, at: null, scale: p.scale ?? 1 });
      }
    },
    frame(t) {
      now = t;
      for (const [id, it] of items) {
        it.at ??= t;
        const age = (t - it.at) / 1000;
        if (age >= it.end) { this.remove(id); continue; }
        it.el.style.visibility = age < 0 ? 'hidden' : 'visible';
        if (age >= 0) pose(it, age, it.end - age);
      }
      for (let i = ripples.length - 1; i >= 0; i--) {
        const r = ripples[i];
        r.at ??= t;
        const k = (t - r.at) / 480;
        if (k >= 1) { r.el.remove(); ripples.splice(i, 1); continue; }
        const d = (8 + 58 * out(k)) * u * r.scale;
        r.el.style.width = r.el.style.height = `${d}px`;
        r.el.style.transform = `translate(${r.x - d / 2}px, ${r.y - d / 2}px)`;
        r.el.style.opacity = (1 - k) ** 1.3;
      }
    },
  };
})();
