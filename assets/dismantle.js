// Strona Dismantle przyciemnia się tak jak program.
// Kształty, wartości domyślne i klawisze pochodzą z aplikacji (repozytorium KamilKozera/dismantle):
// zaokrąglone prostokąty z miękką krawędzią (Rendering/Overlay.hlsl), domyślne profile (Config/AppConfig.cs),
// prostokąty zdania (Text/TextLayout.cs, MakeSentence) i klawisz Dismantle (krótko, przytrzymanie, kombinacje).
(() => {
  'use strict';

  const STRINGS = window.DISMANTLE_STRINGS || { en: {}, pl: {} };
  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const forcedColors = window.matchMedia('(forced-colors: active)');
  const touchFirst = window.matchMedia('(hover: none), (pointer: coarse)');

  const MODES = ['spotlight', 'ruler', 'text', 'element', 'window'];
  const UNITS = ['line', 'sentence', 'paragraph'];
  // Domyślne profile programu (AppConfig.CreateDefaultProfiles), rozmiary w pikselach CSS.
  const DEFAULTS = {
    spotlight: { width: 760, height: 200, radius: 18, feather: 28, opacity: 0.72 },
    ruler: { height: 96, radius: 10, feather: 14, opacity: 0.75 },
    text: { pad: 5, radius: 10, feather: 14, opacity: 0.75 },
    element: { pad: 6, radius: 10, feather: 10, opacity: 0.75 },
    window: { radius: 8, feather: 0, opacity: 0.6 },
  };
  const INTRO_LOOK = { radius: 18, feather: 28, opacity: 0.72 };
  const SENTENCE_FEATHER = 4; // jak w FocusController: zdanie ma ostrzejszą krawędź
  const SMOOTHING = 0.06;     // s, jak szybko jasne pole dogania cel
  const FADE = 0.14;          // s, pojawianie się i znikanie
  const HOLD_MS = 300;        // dłuższe przytrzymanie prawego Ctrl = zerknięcie
  const DEAD_ZONE = 3;        // px, prostokąt i linijka ignorują mniejsze ruchy
  const MAX_HOLES = 8;
  const STORE_KEY = 'dismantle-site';

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const inflate = (r, p) => ({ l: r.l - p, t: r.t - p, r: r.r + p, b: r.b + p });
  const union = (list) => list.reduce((u, r) => ({ l: Math.min(u.l, r.l), t: Math.min(u.t, r.t), r: Math.max(u.r, r.r), b: Math.max(u.b, r.b) }));
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const inside = (r, p, tx, ty) => p.x >= r.l - tx && p.x <= r.r + tx && p.y >= r.t - ty && p.y <= r.b + ty;
  const visible = (el) => el.getClientRects().length > 0;
  const outsideDemo = (el) => el && !el.closest('.demo-bar, .osd');

  // ---------------- Ustawienia zapamiętane w tej przeglądarce ----------------

  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
  }
  const stored = readStore();

  const state = {
    on: stored.on !== false,
    mode: MODES.includes(stored.mode) ? stored.mode : 'text',
    unit: UNITS.includes(stored.unit) ? stored.unit : 'sentence',
    lang: 'en',
    langChosen: stored.lang === 'en' || stored.lang === 'pl',
    profiles: JSON.parse(JSON.stringify(DEFAULTS)),
    peek: false,
    touch: touchFirst.matches,
    pointer: null,      // ostatnia pozycja myszy (px okna)
    anchor: null,       // pozycja prostokąta i linijki po martwej strefie
    read: null,         // dotyk: linia czytania jako ułamek okna {fx, fy}
    intro: true,        // zanim ktoś ruszy myszą: jasna jest sekcja na górze
    pinned: null,       // fragment wybrany klawiszami albo fokusem; wygrywa, dopóki mysz się nie ruszy
    pinnedAt: null,
    lastText: null,     // ostatnie zaznaczenie tekstu (dla następnego / poprzedniego)
    lastElement: null,
    elementChain: null, elementBase: null, elementLevel: 0,
    target: null,       // dokąd zmierza jasne pole
    current: null,      // gdzie jest teraz (płynne przejście)
    vis: 0,             // 0 = nakładka niewidoczna, 1 = pełna
    snap: true,
  };

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ on: state.on, mode: state.mode, unit: state.unit, lang: state.langChosen ? state.lang : undefined }));
    } catch { /* bez dostępu do pamięci ustawienia żyją do zamknięcia karty */ }
  }

  // ---------------- Języki ----------------
  // Angielski tekst jest w index.html; strings.js ma polski i komunikaty demo.

  const EN = {};
  const I18N = [
    ['i18n', (el) => el.textContent, (el, v) => { el.textContent = v; }],
    ['i18nHtml', (el) => el.innerHTML, (el, v) => { el.innerHTML = v; }],
    ['i18nTitle', (el) => el.getAttribute('title'), (el, v) => { el.title = v; el.setAttribute('aria-label', v); }],
    ['i18nAria', (el) => el.getAttribute('aria-label'), (el, v) => { el.setAttribute('aria-label', v); }],
    ['i18nAlt', (el) => el.getAttribute('alt'), (el, v) => { el.alt = v; }],
    ['i18nSrc', (el) => el.getAttribute('src'), (el, v) => { if (el.getAttribute('src') !== v) el.src = v; }],
  ];
  const attrOf = (prop) => 'data-' + prop.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

  function captureEnglish() {
    for (const [prop, read] of I18N) {
      for (const el of document.querySelectorAll(`[${attrOf(prop)}]`)) {
        const key = el.dataset[prop];
        const value = read(el);
        if (value && !(key in EN)) EN[key] = value;
      }
    }
  }

  function t(key, ...args) {
    const table = STRINGS[state.lang] || {};
    let s = key in table ? table[key] : key in EN ? EN[key] : (STRINGS.en || {})[key];
    if (s == null) s = key;
    return s.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ''));
  }

  function initialLang() {
    const asked = new URLSearchParams(location.search).get('lang');
    if (asked === 'en' || asked === 'pl') return asked;
    if (state.langChosen) return stored.lang;
    const first = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    return /^pl\b/i.test(first) ? 'pl' : 'en';
  }

  function applyLang() {
    root.lang = state.lang;
    for (const [prop, , write] of I18N) {
      for (const el of document.querySelectorAll(`[${attrOf(prop)}]`)) write(el, t(el.dataset[prop]));
    }
    document.title = t('page.title');
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', t('page.description'));
    const sw = document.querySelector('[data-lang-switch]');
    if (sw) {
      sw.textContent = t('lang.other');
      sw.lang = state.lang === 'pl' ? 'en' : 'pl';
    }
    textCache = new WeakMap();
    segmenters.clear();
  }

  function switchLang() {
    state.lang = state.lang === 'pl' ? 'en' : 'pl';
    state.langChosen = true;
    save();
    const url = new URL(location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', state.lang);
      history.replaceState(null, '', url);
    }
    applyLang();
    if (demo) { demo.sync(); demo.retargetSoon(); }
  }

  // ---------------- Tekst: bloki, zdania, wiersze ----------------

  let textCache = new WeakMap();
  const segmenters = new Map();

  // Elementy w linii (span, a, kbd) należą do zdania; blokowe (p, h2, div) to osobne bloki.
  function isInline(el) {
    if (el.tagName === 'KBD' || el.tagName === 'BR') return true;
    const d = getComputedStyle(el).display;
    return d === 'inline' || d === 'contents';
  }

  function splitSentences(text) {
    const out = [];
    const push = (a, b) => {
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
      if (b > a) out.push({ start: a, end: b });
    };
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      let seg = segmenters.get(state.lang);
      if (!seg) segmenters.set(state.lang, (seg = new Intl.Segmenter(state.lang, { granularity: 'sentence' })));
      for (const s of seg.segment(text)) push(s.index, s.index + s.segment.length);
    } else {
      const re = /[.!?…]+["'”»)]*\s+/g;
      let a = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        push(a, m.index + m[0].length);
        a = m.index + m[0].length;
      }
      push(a, text.length);
    }
    return out;
  }

  function textOf(block) {
    let info = textCache.get(block);
    if (info) return info;
    const nodes = [];
    let text = '';
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : isInline(n) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: n, start: text.length });
      text += n.data;
    }
    info = { nodes, text, sentences: splitSentences(text) };
    textCache.set(block, info);
    return info;
  }

  function textBlockOf(el) {
    while (el && el !== document.body && isInline(el)) el = el.parentElement;
    if (!el || el === document.body || el === root || !outsideDemo(el)) return null;
    return textOf(el).sentences.length ? el : null;
  }

  function locate(info, pos, atEnd) {
    for (const { node, start } of info.nodes) {
      const end = start + node.data.length;
      if (pos < end || (atEnd && pos === end)) return { node, offset: Math.max(0, pos - start) };
    }
    const last = info.nodes[info.nodes.length - 1];
    return { node: last.node, offset: last.node.data.length };
  }

  // Prostokąty łączone w wiersze (słowa i klawisze w jednej linii dają jeden prostokąt).
  function groupRows(rects) {
    const rows = [];
    for (const r of rects.slice().sort((a, b) => a.t - b.t)) {
      const cy = (r.t + r.b) / 2;
      const row = rows.find((w) => cy >= w.t && cy <= w.b);
      if (row) Object.assign(row, union([row, r]));
      else rows.push({ ...r });
    }
    return rows.sort((a, b) => a.t - b.t);
  }

  function rowsOf(info, start, end) {
    const range = document.createRange();
    const a = locate(info, start, false);
    const b = locate(info, end, true);
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    const rects = Array.from(range.getClientRects())
      .filter((r) => r.width > 0.5 && r.height > 0.5)
      .map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    return groupRows(rects);
  }

  const sameRow = (a, b) => { const c = (a.t + a.b) / 2; return c >= b.t && c <= b.b; };

  // Jak TextLayout.MakeSentence: najwyżej 3 prostokąty (pierwszy wiersz, środek, ostatni), bez przerw między
  // wierszami, a z boku najwyżej pół odstępu do sąsiedniego zdania, żeby nie wchodzić na jego słowa.
  function sentenceHoles(sentences, i, pad) {
    const s = sentences[i];
    let rows = s.rows.map((r) => ({ ...r }));
    const lineHeight = rows.reduce((sum, r) => sum + (r.b - r.t), 0) / rows.length;
    if (rows.length > 3) rows = [rows[0], union(rows.slice(1, -1)), rows[rows.length - 1]];
    for (let k = 0; k + 1 < rows.length; k++) {
      const gap = rows[k + 1].t - rows[k].b;
      if (gap > 0 && gap < 1.5 * lineHeight) {
        const mid = (rows[k].b + rows[k + 1].t) / 2;
        rows[k].b = mid;
        rows[k + 1].t = mid;
      }
    }
    const first = s.rows[0];
    const last = s.rows[s.rows.length - 1];
    let leftPad = pad;
    let rightPad = pad;
    const prev = sentences[i - 1] && sentences[i - 1].rows[sentences[i - 1].rows.length - 1];
    const next = sentences[i + 1] && sentences[i + 1].rows[0];
    if (prev && sameRow(prev, first)) leftPad = clamp((first.l - prev.r) / 2, 0, pad);
    if (next && sameRow(next, last)) rightPad = clamp((next.l - last.r) / 2, 0, pad);
    return rows.map((r, k) => ({
      l: r.l - (k === 0 ? leftPad : pad),
      t: r.t - pad,
      r: r.r + (k === rows.length - 1 ? rightPad : pad),
      b: r.b + pad,
    }));
  }

  // Linia, zdanie albo akapit bloku: pod punktem {x, y} albo o numerze {index}.
  function textSelection(block, unit, pick) {
    const info = textOf(block);
    const sentences = info.sentences.map((s) => ({ ...s, rows: rowsOf(info, s.start, s.end) })).filter((s) => s.rows.length);
    if (!sentences.length) return null;
    const rows = groupRows(sentences.flatMap((s) => s.rows));
    const pad = state.profiles.text.pad;
    const byIndex = pick.index != null;
    if (unit === 'paragraph') {
      const all = union(rows);
      if (!byIndex && !inside(all, pick, pad, pad)) return null;
      return { holes: [inflate(all, pad)], index: 0, count: 1 };
    }
    if (unit === 'line') {
      const index = byIndex ? pick.index : rows.findIndex((r) => inside(r, pick, pad, 4));
      if (index < 0 || index >= rows.length) return null;
      return { holes: [inflate(rows[index], pad)], index, count: rows.length };
    }
    const index = byIndex ? pick.index : sentences.findIndex((s) => s.rows.some((r) => inside(r, pick, 3, 4)));
    if (index < 0 || index >= sentences.length) return null;
    return { holes: sentenceHoles(sentences, index, pad), index, count: sentences.length };
  }

  // ---------------- Elementy i okna ----------------

  const ELEMENT_PICK = '[data-element], [data-window], a, button, summary, img, figure, h1, h2, h3, p, li, .readable, .combo';

  function windowRect(section) {
    const s = rectOf(section);
    const wrap = rectOf(section.querySelector('.wrap') || section);
    return { l: Math.max(0, wrap.l - 8), t: s.t + 8, r: Math.min(view.w, wrap.r + 8), b: s.b - 8 };
  }

  // ---------------- Nakładka: WebGL (ten sam wzór co shader programu), awaryjnie Canvas 2D ----------------

  const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';
  const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uSize;
uniform vec4 uHoles[${MAX_HOLES}];
uniform float uRadius[${MAX_HOLES}];
uniform int uCount;
uniform float uFeather;
uniform float uAlpha;
float roundRect(vec2 p, vec2 c, vec2 h, float r) {
  r = min(r, min(h.x, h.y));
  vec2 q = abs(p - c) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  float d = 1e9;
  for (int i = 0; i < ${MAX_HOLES}; i++) {
    if (i >= uCount) break;
    vec4 h = uHoles[i];
    d = min(d, roundRect(p, (h.xy + h.zw) * 0.5, max((h.zw - h.xy) * 0.5, 0.0), uRadius[i]));
  }
  gl_FragColor = vec4(0.0, 0.0, 0.0, uAlpha * smoothstep(0.0, max(uFeather, 1.0), d));
}`;

  function glPainter(gl) {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const u = (name) => gl.getUniformLocation(prog, name);
    const uSize = u('uSize'), uHoles = u('uHoles'), uRadius = u('uRadius'), uCount = u('uCount'), uFeather = u('uFeather'), uAlpha = u('uAlpha');
    const holes = new Float32Array(MAX_HOLES * 4);
    const radii = new Float32Array(MAX_HOLES);
    return (list, feather, alpha, dpr) => {
      const c = gl.canvas;
      gl.viewport(0, 0, c.width, c.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (alpha <= 0.001) return;
      const n = Math.min(list.length, MAX_HOLES);
      for (let i = 0; i < n; i++) {
        const h = list[i];
        holes.set([h.l * dpr, h.t * dpr, h.r * dpr, h.b * dpr], i * 4);
        radii[i] = h.radius * dpr;
      }
      gl.uniform2f(uSize, c.width, c.height);
      gl.uniform4fv(uHoles, holes);
      gl.uniform1fv(uRadius, radii);
      gl.uniform1i(uCount, n);
      gl.uniform1f(uFeather, feather * dpr);
      gl.uniform1f(uAlpha, alpha);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }

  // Bez WebGL: te same okienka, tylko bez miękkiej krawędzi.
  function ctxPainter(ctx) {
    return (list, feather, alpha, dpr) => {
      const c = ctx.canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, c.width, c.height);
      if (alpha <= 0.001) return;
      ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      for (const h of list.slice(0, MAX_HOLES)) {
        const w = h.r - h.l;
        const ht = h.b - h.t;
        if (w <= 0 || ht <= 0) continue;
        if (ctx.roundRect) ctx.roundRect(h.l, h.t, w, ht, Math.min(h.radius, w / 2, ht / 2));
        else ctx.rect(h.l, h.t, w, ht);
      }
      ctx.fill();
    };
  }

  function createOverlay() {
    const make = () => {
      const c = document.createElement('canvas');
      c.className = 'dim-overlay';
      c.setAttribute('aria-hidden', 'true');
      document.body.append(c);
      return c;
    };
    let canvas = make();
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    const paint = gl && glPainter(gl);
    if (paint) {
      const overlay = { canvas, paint };
      canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
      canvas.addEventListener('webglcontextrestored', () => {
        overlay.paint = glPainter(gl) || (() => {});
        if (demo) demo.wake();
      });
      return overlay;
    }
    canvas.remove();
    canvas = make();
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, paint: ctxPainter(ctx) };
    canvas.remove();
    return null;
  }

  // ---------------- Demo ----------------

  const view = { w: window.innerWidth, h: window.innerHeight, dpr: 1 };
  let demo = null;

  function startDemo() {
    const bar = document.querySelector('.demo-bar');
    const osdEl = document.querySelector('.osd');
    if (forcedColors.matches || !bar) return null;
    const overlay = createOverlay();
    if (!overlay) return null;
    const canvas = overlay.canvas;

    function fit() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      view.w = canvas.clientWidth || window.innerWidth;
      view.h = canvas.clientHeight || window.innerHeight;
      view.dpr = dpr;
      const w = Math.max(1, Math.round(view.w * dpr));
      const h = Math.max(1, Math.round(view.h * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    const active = () => state.on || state.peek;

    function look(mode, unit = state.unit) {
      const p = state.profiles[mode];
      const feather = mode === 'text' && unit === 'sentence' ? Math.min(p.feather, SENTENCE_FEATHER) : p.feather;
      return { radius: p.radius, feather, opacity: p.opacity };
    }

    function focusPoint() {
      if (state.touch) {
        const r = state.read || { fx: 0.5, fy: 0.42 };
        return { x: r.fx * view.w, y: r.fy * view.h };
      }
      return state.pointer;
    }

    function anchorAt(p) {
      const a = state.anchor;
      if (!a || Math.hypot(p.x - a.x, p.y - a.y) > DEAD_ZONE) state.anchor = { x: p.x, y: p.y };
      return state.anchor;
    }

    function hitAt(p) {
      const el = document.elementFromPoint(p.x, p.y);
      return outsideDemo(el) ? el : null;
    }

    function elementTarget(p) {
      const hit = hitAt(p);
      if (!hit) return null;
      const chain = [];
      for (let el = hit; el && el !== document.body; el = el.parentElement) {
        if (el.matches(ELEMENT_PICK) && visible(el)) chain.push(el);
      }
      if (!chain.length) return null;
      const base = Math.max(0, chain.findIndex((el) => el.matches('[data-element]')));
      if (chain[base] !== state.elementBase) {
        state.elementBase = chain[base];
        state.elementLevel = 0;
      }
      state.elementChain = chain;
      const el = chain[clamp(base + state.elementLevel, 0, chain.length - 1)];
      state.lastElement = el;
      return { holes: [inflate(rectOf(el), state.profiles.element.pad)], look: look('element'), attached: 'content' };
    }

    function modeTarget(mode, p) {
      if (mode === 'spotlight') {
        const a = anchorAt(p);
        const pr = state.profiles.spotlight;
        const w = Math.min(pr.width, view.w - 16);
        const h = Math.min(pr.height, view.h - 16);
        return { holes: [{ l: a.x - w / 2, t: a.y - h / 2, r: a.x + w / 2, b: a.y + h / 2 }], look: look(mode), attached: 'pointer' };
      }
      if (mode === 'ruler') {
        const a = anchorAt(p);
        const h = state.profiles.ruler.height;
        return { holes: [{ l: 0, t: a.y - h / 2, r: view.w, b: a.y + h / 2 }], look: look(mode), attached: 'pointer' };
      }
      if (mode === 'text') {
        const hit = hitAt(p);
        const block = hit && textBlockOf(hit);
        const sel = block && textSelection(block, state.unit, p);
        if (!sel) return null;
        state.lastText = { block, unit: state.unit, index: sel.index };
        return { holes: sel.holes, look: look(mode), attached: 'content' };
      }
      if (mode === 'element') return elementTarget(p);
      const hit = hitAt(p);
      const section = hit && hit.closest('[data-window]');
      return section ? { holes: [windowRect(section)], look: look('window'), attached: 'content' } : null;
    }

    function introTarget() {
      const hit = document.elementFromPoint(view.w / 2, view.h * 0.35);
      const section = hit && hit.closest('[data-window]');
      return section ? { holes: [windowRect(section)], look: INTRO_LOOK, attached: 'content' } : null;
    }

    function pinnedTarget() {
      const p = state.pinned;
      if (p.kind === 'text') {
        if (!p.block.isConnected) return null;
        const sel = textSelection(p.block, p.unit, { index: p.index });
        if (!sel) return null;
        state.lastText = { block: p.block, unit: p.unit, index: sel.index };
        return { holes: sel.holes, look: look('text', p.unit), attached: 'content' };
      }
      if (!p.el.isConnected || !visible(p.el)) return null;
      state.lastElement = p.el;
      return { holes: [inflate(rectOf(p.el), state.profiles.element.pad)], look: look('element'), attached: 'content' };
    }

    function retarget() {
      const p = focusPoint();
      let next = null;
      if (state.pinned) next = pinnedTarget();
      else if (state.intro || !p) next = introTarget();
      else next = modeTarget(state.mode, p);
      if (!next) return; // nic pod myszką: jasne pole zostaje, gdzie było
      state.target = {
        holes: next.holes.map((h) => ({ ...h, radius: next.look.radius })),
        feather: next.look.feather,
        opacity: next.look.opacity,
        attached: next.attached,
      };
      if (state.pinned && state.pinned.scroll) {
        state.pinned.scroll = false;
        const b = union(state.target.holes);
        if (b.t < 70 || b.b > view.h - 100) {
          window.scrollBy({ top: (b.t + b.b) / 2 - view.h * 0.42, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
        }
      }
    }

    function shift(dx, dy) {
      if (!state.target || state.target.attached !== 'content') return;
      for (const set of [state.target, state.current]) {
        if (!set) continue;
        for (const h of set.holes) { h.l += dx; h.r += dx; h.t += dy; h.b += dy; }
      }
    }

    // Płynne przejście jak w programie: wykładnicze doganianie celu.
    function step(dt) {
      let moving = false;
      const want = (state.on ? !state.peek : state.peek) ? 1 : 0;
      if (reducedMotion.matches) state.vis = want;
      else if (state.vis < want) state.vis = Math.min(want, state.vis + dt / FADE);
      else if (state.vis > want) state.vis = Math.max(want, state.vis - dt / FADE);
      if (state.vis !== want) moving = true;

      const goal = state.target;
      if (!goal) return moving;
      if (!state.current || state.snap || reducedMotion.matches || state.vis === 0) {
        state.current = { holes: goal.holes.map((h) => ({ ...h })), feather: goal.feather, opacity: goal.opacity };
        state.snap = false;
        return moving;
      }
      const cur = state.current;
      const k = 1 - Math.exp(-dt / SMOOTHING);
      const aim = goal.holes.slice();
      while (aim.length < cur.holes.length) aim.push(aim[aim.length - 1]);
      while (cur.holes.length < aim.length) cur.holes.push({ ...cur.holes[cur.holes.length - 1] });
      let done = true;
      const approach = (obj, key, value, eps) => {
        if (Math.abs(obj[key] - value) < eps) obj[key] = value;
        else { obj[key] += (value - obj[key]) * k; done = false; }
      };
      cur.holes.forEach((h, i) => {
        for (const key of ['l', 't', 'r', 'b', 'radius']) approach(h, key, aim[i][key], 0.25);
      });
      approach(cur, 'feather', goal.feather, 0.25);
      approach(cur, 'opacity', goal.opacity, 0.003);
      if (done && cur.holes.length > goal.holes.length) cur.holes.length = goal.holes.length;
      return moving || !done;
    }

    function draw() {
      const cur = state.current;
      // Bez celu nic nie przyciemniamy (cała strona ciemna bez jasnego pola nikomu nie pomoże).
      overlay.paint(cur ? cur.holes : [], cur ? cur.feather : 1, cur ? state.vis * cur.opacity : 0, view.dpr);
    }

    let raf = 0;
    let lastTime = 0;
    let dirty = true;
    const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const retargetSoon = () => { dirty = true; wake(); };
    function frame(now) {
      raf = 0;
      const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
      if (dirty && active()) { dirty = false; retarget(); }
      const moving = step(dt);
      draw();
      if (moving) { lastTime = now; wake(); } else lastTime = 0;
    }

    // ---------------- Komunikaty (jak OSD programu) ----------------

    let osdTimer = 0;
    function osd(title, hint) {
      if (!osdEl) return;
      const strong = document.createElement('strong');
      strong.textContent = title;
      osdEl.replaceChildren(strong);
      if (hint) {
        const span = document.createElement('span');
        span.textContent = hint;
        osdEl.append(span);
      }
      osdEl.classList.add('show');
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => osdEl.classList.remove('show'), 1700);
    }

    function modeHint(mode) {
      if (state.touch) return mode === 'text' ? t('unit.' + state.unit) : '';
      const key = t('key.name');
      return mode === 'text' ? t('osd.modeHint.text', t('unit.' + state.unit), key) : t('osd.modeHint.' + mode, key);
    }

    // ---------------- Akcje ----------------

    function sync() {
      const toggle = bar.querySelector('.demo-toggle');
      toggle.setAttribute('aria-pressed', String(state.on));
      for (const b of bar.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
      for (const b of bar.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit));
      bar.querySelector('.demo-units').hidden = state.mode !== 'text';
      for (const c of document.querySelectorAll('[data-try-mode]')) c.setAttribute('aria-pressed', String(c.dataset.tryMode === state.mode));
    }

    function setOn(on, announce) {
      state.on = on;
      save();
      sync();
      if (on) { state.snap = true; retargetSoon(); } else wake();
      if (announce) {
        const hint = state.touch ? '' : t(on ? 'osd.on.hint' : 'osd.off.hint', t('key.name'));
        osd(t(on ? 'osd.on' : 'osd.off'), hint);
      }
    }

    function setMode(mode, announce) {
      state.mode = mode;
      state.pinned = null;
      state.anchor = null;
      state.intro = false;
      save();
      sync();
      if (!state.on) setOn(true, false);
      retargetSoon();
      if (announce) osd(t('mode.' + mode), modeHint(mode));
    }

    function setUnit(unit, announce) {
      state.unit = unit;
      if (state.pinned && state.pinned.kind === 'text') state.pinned = null;
      if (state.mode !== 'text') setMode('text', false);
      save();
      sync();
      if (!state.on) setOn(true, false);
      retargetSoon();
      if (announce) osd(t('unit.' + unit), state.touch ? '' : t('osd.unit.hint'));
    }

    function pin(sel) {
      state.pinned = sel;
      state.pinnedAt = state.pointer ? { ...state.pointer } : null;
      state.intro = false;
      retargetSoon();
    }

    const readable = () => Array.from(document.querySelectorAll('.readable')).filter((el) => visible(el) && outsideDemo(el));

    function neighbour(list, from, dir) {
      if (dir > 0) return list.find((el) => from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !from.contains(el)) || null;
      const before = list.filter((el) => from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING && !el.contains(from));
      return before[before.length - 1] || null;
    }

    function firstInView(list) {
      return list.find((el) => el.getBoundingClientRect().bottom > 60) || list[0] || null;
    }

    // Prawy Ctrl + strzałka: następny lub poprzedni kawałek tekstu (albo element), bez ruszania myszką.
    function stepPiece(dir) {
      if (!state.on) setOn(true, false);
      if (state.mode === 'text') {
        const unit = state.unit;
        const list = readable();
        const cur = state.pinned && state.pinned.kind === 'text' ? state.pinned : state.lastText;
        let block = null;
        let index = 0;
        if (cur && cur.block.isConnected && visible(cur.block)) {
          const sel = textSelection(cur.block, unit, { index: cur.unit === unit ? cur.index : 0 });
          index = (cur.unit === unit && sel ? sel.index : 0) + dir;
          block = cur.block;
          if (!sel || index < 0 || index >= sel.count) {
            block = neighbour(list, cur.block, dir);
            if (!block) { osd(t(dir > 0 ? 'osd.end' : 'osd.start')); return; }
            const s = textSelection(block, unit, { index: 0 });
            index = dir > 0 ? 0 : Math.max(0, (s ? s.count : 1) - 1);
          }
        } else {
          block = firstInView(list);
          if (!block) return;
        }
        pin({ kind: 'text', block, unit, index, scroll: true });
      } else if (state.mode === 'element') {
        const list = Array.from(document.querySelectorAll('[data-element], .readable'))
          .filter((el) => visible(el) && outsideDemo(el) && (el.matches('[data-element]') || !el.closest('[data-element]')));
        const cur = state.pinned && state.pinned.kind === 'element' ? state.pinned.el : state.lastElement;
        const el = cur && cur.isConnected ? neighbour(list, cur, dir) : firstInView(list);
        if (!el) { osd(t(dir > 0 ? 'osd.end' : 'osd.start')); return; }
        pin({ kind: 'element', el, scroll: true });
      }
    }

    // Prawy Ctrl + kółko: jak FocusController.AdjustWithWheel.
    let unitWheel = 0;
    let elementWheel = 0;
    function wheel(notches, shiftKey) {
      const mode = state.mode;
      const pr = state.profiles[mode];
      const opacity = mode === 'window' || (shiftKey && (mode === 'ruler' || mode === 'text' || mode === 'element'));
      if (opacity) {
        pr.opacity = clamp(Math.round((pr.opacity + 0.05 * notches) * 100) / 100, 0.05, 1);
        osd(t('osd.dim', Math.round(pr.opacity * 100)));
      } else if (mode === 'text') {
        unitWheel += notches;
        if (Math.abs(unitWheel) < 0.9) return;
        const dir = Math.sign(unitWheel);
        unitWheel = 0;
        setUnit(UNITS[clamp(UNITS.indexOf(state.unit) + dir, 0, UNITS.length - 1)], true);
        return;
      } else if (mode === 'element') {
        elementWheel += notches;
        if (Math.abs(elementWheel) < 0.9) return;
        const dir = Math.sign(elementWheel);
        elementWheel = 0;
        const chain = state.elementChain;
        if (!chain) return;
        const base = Math.max(0, chain.indexOf(state.elementBase));
        const next = base + state.elementLevel + dir;
        if (next < 0) { osd(t('osd.element.smallest'), t('osd.element.hint')); return; }
        if (next >= chain.length) { osd(t('osd.element.largest'), t('osd.element.hint')); return; }
        state.elementLevel += dir;
        osd(t(dir > 0 ? 'osd.element.larger' : 'osd.element.smaller'));
      } else if (shiftKey) {
        pr.width = clamp(Math.round(pr.width * Math.pow(1.1, notches)), 40, 8000);
        osd(t('osd.width', pr.width));
      } else {
        pr.height = clamp(Math.round(pr.height * Math.pow(1.1, notches)), 16, 8000);
        osd(t('osd.height', pr.height));
      }
      retargetSoon();
    }

    // ---------------- Klawisz Dismantle: prawy Ctrl ----------------

    const key = { down: false, combo: false, timer: 0 };
    function endPeek() {
      if (state.peek) { state.peek = false; state.snap = !state.on; wake(); }
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'ControlRight') {
        if (e.repeat || key.down) return;
        key.down = true;
        key.combo = false;
        clearTimeout(key.timer);
        key.timer = setTimeout(() => {
          if (key.down && !key.combo) { state.peek = true; retargetSoon(); }
        }, HOLD_MS);
        return;
      }
      if (!key.down) return;
      key.combo = true;
      const name = (e.key || '').toLowerCase();
      if (name === 'm') { e.preventDefault(); setMode(MODES[(MODES.indexOf(state.mode) + 1) % MODES.length], true); }
      else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); stepPiece(e.code === 'ArrowDown' ? 1 : -1); }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code !== 'ControlRight' || !key.down) return;
      key.down = false;
      clearTimeout(key.timer);
      if (state.peek) endPeek();
      else if (!key.combo) setOn(!state.on, true);
    });

    window.addEventListener('blur', () => {
      key.down = false;
      clearTimeout(key.timer);
      endPeek();
    });

    window.addEventListener('wheel', (e) => {
      if (!key.down) return;
      e.preventDefault(); // bez tego Ctrl + kółko powiększałoby stronę
      key.combo = true;
      const raw = e.deltaY || e.deltaX;
      if (!raw) return;
      const scale = e.deltaMode === 1 ? 1 / 3 : e.deltaMode === 2 ? 1 : 1 / 100;
      wheel(-raw * scale, e.shiftKey);
    }, { passive: false });

    // ---------------- Mysz, dotyk, przewijanie, fokus ----------------

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      state.touch = false;
      state.pointer = { x: e.clientX, y: e.clientY };
      if (state.pinned && (!state.pinnedAt || Math.hypot(e.clientX - state.pinnedAt.x, e.clientY - state.pinnedAt.y) > 4)) state.pinned = null;
      state.intro = false;
      if (active()) retargetSoon();
    }, { passive: true });

    let touchStart = null;
    window.addEventListener('pointerdown', (e) => {
      if (key.down) key.combo = true; // prawy Ctrl + klik to nie krótkie naciśnięcie
      if (e.pointerType !== 'touch') return;
      state.touch = true;
      touchStart = { x: e.clientX, y: e.clientY };
    }, { passive: true });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch' || !touchStart) return;
      const tap = Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) < 10;
      touchStart = null;
      if (!tap || !outsideDemo(e.target)) return;
      state.read = { fx: clamp(e.clientX / view.w, 0, 1), fy: clamp(e.clientY / view.h, 0.1, 0.9) };
      state.intro = false;
      state.pinned = null;
      if (active()) retargetSoon();
    }, { passive: true });

    let scrollPos = { x: window.scrollX, y: window.scrollY };
    window.addEventListener('scroll', () => {
      const dx = window.scrollX - scrollPos.x;
      const dy = window.scrollY - scrollPos.y;
      scrollPos = { x: window.scrollX, y: window.scrollY };
      if (state.touch) state.intro = false;
      shift(-dx, -dy); // tekst przesunął się razem ze stroną
      if (active()) retargetSoon();
    }, { passive: true });

    window.addEventListener('resize', () => {
      fit();
      state.snap = true;
      retargetSoon();
    });

    if (window.ResizeObserver) new ResizeObserver(() => { if (active()) retargetSoon(); }).observe(document.body);

    // Tab: fokus zawsze zostaje jasny, żeby było widać, gdzie jesteś.
    document.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!(el instanceof Element) || !outsideDemo(el) || !el.matches(':focus-visible')) return;
      pin({ kind: 'element', el });
    });

    // ---------------- Pasek i karty trybów ----------------

    bar.querySelector('.demo-toggle').addEventListener('click', () => setOn(!state.on, true));
    for (const b of bar.querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode, true));
    for (const b of bar.querySelectorAll('[data-unit]')) b.addEventListener('click', () => setUnit(b.dataset.unit, true));
    for (const c of document.querySelectorAll('[data-try-mode]')) c.addEventListener('click', () => setMode(c.dataset.tryMode, true));

    fit();
    sync();
    bar.hidden = false;
    retargetSoon();
    return { sync, wake, retargetSoon };
  }

  captureEnglish();
  state.lang = initialLang();
  applyLang();
  const langButton = document.querySelector('[data-lang-switch]');
  if (langButton) langButton.addEventListener('click', switchLang);
  demo = startDemo();
})();
