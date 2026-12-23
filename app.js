/* =========================================================
   Folio Docs — an offline, Docs-style word processor
   Pure HTML/CSS/JS. No network, no dependencies.
   Storage: IndexedDB (falls back to localStorage).
   ========================================================= */
'use strict';
(() => {

/* ================= Utilities ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const el = (tag, attrs = {}, html = '') => {
  const e = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'class') e.className = attrs[k];
    else if (k.startsWith('on') && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
    else e.setAttribute(k, attrs[k]);
  }
  if (html) e.innerHTML = html;
  return e;
};
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const kbd = s => isMac ? s.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : s;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ================= Preferences ================= */
const PREF_KEY = 'folio.prefs';
const prefs = Object.assign({
  theme: 'light', author: 'You', autoformat: true, autoreplace: true, spellcheck: true,
  showOutline: true, showRuler: true, showHF: true, showComments: false,
  homeView: 'grid', sort: 'updated', defaultFont: 'Arial', defaultSize: 11,
  defaultSetup: null, pageNumbers: true, zoom: 100,
}, (() => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch { return {}; } })());
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} };

/* ================= Extension hooks (used by pro.js) ================= */
const H = {};

/* ================= Storage ================= */
/* When the app is served by server.js, documents and media live in MongoDB.
   Opened as a plain file (or from a static server), it falls back to IndexedDB. */
const Store = (() => {
  let dbp = null, useLS = false, remote = false;
  const LS = 'folio.doc.';
  const API = /^https?:$/.test(location.protocol) ? new URL('api/', location.href).href : null;
  async function api(path, opts = {}) {
    const r = await fetch(API + path, { cache: 'no-store', ...opts });
    if (r.status === 404 && (!opts.method || opts.method === 'GET')) return null;
    if (!r.ok) { let m = 'Server error ' + r.status; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
    return r.json();
  }
  async function probe() {
    if (!API) return false;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3000);
      const r = await fetch(API + 'health', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      return r.ok && !!(await r.json()).ok;
    } catch { return false; }
  }
  function open() {
    if (dbp) return dbp;
    dbp = probe().then(ok => { remote = ok; if (ok) return null; return openIdb(); });
    return dbp;
  }
  function openIdb() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open('folio-docs', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    }).catch(() => { useLS = true; return null; });
  }
  async function run(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('docs', mode);
      const req = fn(t.objectStore('docs'));
      t.oncomplete = () => res(req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Storage aborted'));
    });
  }
  return {
    get remote() { return remote; },
    get mode() { return remote ? 'mongodb' : useLS ? 'localstorage' : 'indexeddb'; },
    ready: open,
    /* Upload an image/video to MongoDB (GridFS). Resolves to its URL, or null when there is no server. */
    async uploadMedia(blob, name = 'upload', onProgress) {
      await open(); if (!remote) return null;
      const res = await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('POST', API + 'media');
        x.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
        x.setRequestHeader('X-Filename', encodeURIComponent(name));
        if (onProgress) x.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total);
        x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(j) : reject(new Error(j.error || 'Upload failed (' + x.status + ')')); };
        x.onerror = () => reject(new Error('Could not reach the server'));
        x.send(blob);
      });
      return new URL(res.url, location.href).href;
    },
    async all() { await open(); if (remote) return api('docs'); if (useLS) return Object.keys(localStorage).filter(k => k.startsWith(LS)).map(k => JSON.parse(localStorage.getItem(k))); return run('readonly', s => s.getAll()); },
    async get(id) { await open(); if (remote) return api('docs/' + encodeURIComponent(id)); if (useLS) return JSON.parse(localStorage.getItem(LS + id) || 'null'); return run('readonly', s => s.get(id)); },
    async put(d) { await open(); if (H.serialize) d = await H.serialize(d); if (remote) { await api('docs/' + encodeURIComponent(d.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }); return; } if (useLS) { localStorage.setItem(LS + d.id, JSON.stringify(d)); return; } return run('readwrite', s => s.put(d)); },
    async del(id) { await open(); if (remote) { await api('docs/' + encodeURIComponent(id), { method: 'DELETE' }); return; } if (useLS) { localStorage.removeItem(LS + id); return; } return run('readwrite', s => s.delete(id)); },
  };
})();

/* ================= Icons ================= */
const IC = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  paint: '<rect x="3" y="3" width="14" height="6" rx="1.5"/><path d="M17 6h2.5A1.5 1.5 0 0 1 21 7.5V11a1.5 1.5 0 0 1-1.5 1.5H12V15"/><rect x="10" y="15" width="4" height="7" rx="1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  addComment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4V8z"/>',
  alignLeft: '<path d="M21 6H3M15 12H3M17 18H3"/>',
  alignCenter: '<path d="M21 6H3M17 12H7M19 18H5"/>',
  alignRight: '<path d="M21 6H3M21 12H9M21 18H7"/>',
  alignJustify: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  spacing: '<path d="m3 6 3-3 3 3M3 18l3 3 3-3M6 3v18M13 6h8M13 12h8M13 18h8"/>',
  checklist: '<path d="m3 6 2 2 4-4"/><path d="m3 16 2 2 4-4"/><path d="M13 6h8M13 12h8M13 18h8"/>',
  bullets: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.3" fill="currentColor"/><circle cx="4" cy="12" r="1.3" fill="currentColor"/><circle cx="4" cy="18" r="1.3" fill="currentColor"/>',
  numbered: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 4h1v5M4 9h2"/><path d="M6.5 20H4c0-1.5 2.5-2 2.5-3.5a1.2 1.2 0 0 0-2.4-.3"/>',
  indent: '<path d="M3 4h18M11 10h10M11 14h10M3 20h18"/><path d="m3 9 4 3-4 3"/>',
  outdent: '<path d="M3 4h18M11 10h10M11 14h10M3 20h18"/><path d="m7 9-4 3 4 3"/>',
  clear: '<path d="M4 7V4h16v3M9 20h4M13 4 9 20"/><path d="m15 15 6 6M21 15l-6 6"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1z"/>',
  starFill: '<path fill="currentColor" d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2-6.2 3.2L7 14.2 2 9.3l6.9-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  outline: '<path d="M3 6h18M7 12h14M11 18h10"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  more: '<circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  edit: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8M8 9h2"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  unlink: '<path d="m18.8 13.4 1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7M5.2 10.6l-1.7 1.7a5 5 0 0 0 7.1 7.1l1.7-1.7M8 2v3M2 8h3M16 22v-3M22 16h-3"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  fullscreen: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  omega: '<path d="M4 20h5v-2a7 7 0 1 1 6 0v2h5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  hr: '<path d="M3 12h18"/>',
  pagebreak: '<path d="M5 3v5h14V3M5 21v-5h14v5"/><path d="M2 12h3M9 12h2M13 12h2M19 12h3"/>',
  toc: '<path d="M4 6h10M4 12h10M4 18h10M18 6h2M18 12h2M18 18h2"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  saved: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4 12 14l-3-3"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  columns: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z"/>',
  newtab: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/>',
  backup: '<path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[n] || ''}</svg>`;
let logoN = 0;
const LOGO = () => { const id = 'flg' + (++logoN); return `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c6bff"/><stop offset="1" stop-color="#4338ca"/></linearGradient></defs><rect width="40" height="40" rx="10" fill="url(#${id})"/><rect x="10" y="11.5" width="20" height="3" rx="1.5" fill="#fff"/><rect x="10" y="18.5" width="20" height="3" rx="1.5" fill="#fff" opacity=".85"/><rect x="10" y="25.5" width="12" height="3" rx="1.5" fill="#fff" opacity=".7"/></svg>`; };

/* ================= Document typography (shared with exports) ================= */
const DOC_CSS = `
.doc{font-family:Arial,sans-serif;font-size:11pt;line-height:1.15;color:#000;white-space:pre-wrap;overflow-wrap:break-word;tab-size:4}
.doc p,.doc div{margin:0}
.doc h1,.doc h2,.doc h3,.doc h4{font-weight:400;line-height:1.2}
.doc h1{font-size:20pt;margin:20pt 0 6pt}
.doc h2{font-size:16pt;margin:18pt 0 6pt}
.doc h3{font-size:14pt;margin:16pt 0 4pt;color:#434343}
.doc h4{font-size:12pt;margin:14pt 0 4pt;color:#666}
.doc>:first-child{margin-top:0}
.doc .title{font-size:26pt;margin:0 0 3pt;line-height:1.2}
.doc .subtitle{font-size:15pt;color:#666;margin:0 0 16pt}
.doc ul,.doc ol{margin:0;padding-left:28pt}
.doc li{margin:0}
.doc a{color:#1155cc;text-decoration:underline}
.doc blockquote{margin:6pt 0;padding:2pt 0 2pt 14pt;border-left:3px solid #dadce0;color:#555}
.doc pre{font-family:Consolas,"Courier New",monospace;font-size:10pt;background:#f1f3f4;padding:10px 12px;border-radius:4px;margin:6pt 0;white-space:pre-wrap}
.doc code{font-family:Consolas,"Courier New",monospace;background:#f1f3f4;padding:1px 4px;border-radius:3px;font-size:.92em}
.doc table{border-collapse:collapse;width:100%;margin:6pt 0;table-layout:fixed}
.doc td,.doc th{border:1px solid #000;padding:5pt;vertical-align:top;min-width:24px;overflow-wrap:anywhere}
.doc table.borderless td,.doc table.borderless th{border-color:transparent}
.doc .media-embed{display:inline-block;vertical-align:bottom;max-width:100%;box-sizing:border-box;line-height:0}
.doc .media-embed video,.doc .media-embed iframe{display:block;width:100%;max-width:100%;border:0;border-radius:4px;background:#000}
.doc .media-embed video{height:auto}
.doc .media-embed iframe{aspect-ratio:16/9;height:auto}
.doc img{max-width:100%;height:auto}
.doc hr{border:0;border-top:1px solid #9aa0a6;margin:10pt 0}
.doc hr.pb{border-top:1px dashed #9aa0a6;margin:22px -1px;overflow:visible;position:relative;height:0}
.doc hr.pb::after{content:"Page break";position:absolute;left:50%;top:-8px;transform:translateX(-50%);background:var(--page-color,#fff);padding:0 8px;font:11px Arial,sans-serif;color:#80868b}
.doc ul.checklist{list-style:none;padding-left:26pt}
.doc ul.checklist>li{position:relative}
.doc ul.checklist>li::before{content:"";position:absolute;left:-22px;top:.18em;width:12px;height:12px;border:1.5px solid #5f6368;border-radius:3px;cursor:pointer;background:#fff}
.doc ul.checklist>li.checked::before{border-color:#5046e5;background:#5046e5 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 12l5 5L20 7'/%3E%3C/svg%3E") center/10px no-repeat}
.doc ul.checklist>li.checked{text-decoration:line-through;color:#80868b}
.doc span.cmt{background:rgba(251,188,4,.25);border-bottom:2px solid #fbbc04}
.doc span.cmt.on{background:rgba(251,188,4,.55)}
.doc span.cmt.resolved{background:none;border-bottom:0}
.doc .toc{border:1px solid #dadce0;border-radius:6px;padding:10px 14px;margin:6pt 0;user-select:none;white-space:normal;cursor:default}
.doc .toc .toc-head{font-weight:700;margin-bottom:4px}
.doc .toc p{margin:2px 0}
.doc .toc a{text-decoration:none;color:#1155cc;cursor:pointer}
.doc .toc a:hover{text-decoration:underline}
.doc .toc .toc-h2{padding-left:16px}.doc .toc .toc-h3{padding-left:32px}.doc .toc .toc-h4{padding-left:48px}
.doc .toc .toc-empty{color:#80868b;font-style:italic}
.doc.cols-2{column-count:2;column-gap:.5in}
.doc.cols-3{column-count:3;column-gap:.4in}
.doc .callout{position:relative;margin:8pt 0;padding:10px 14px 10px 44px;border-radius:8px;border:1px solid #c7d2fe;background:#eef2ff;white-space:pre-wrap}
.doc .callout::before{position:absolute;left:14px;top:9px;font-size:15px;line-height:1.3;content:"💡"}
.doc .callout.warning{background:#fff7e6;border-color:#fcd9a0}.doc .callout.warning::before{content:"⚠️"}
.doc .callout.success{background:#ecfdf3;border-color:#a7e3bf}.doc .callout.success::before{content:"✅"}
.doc .callout.danger{background:#fef0f0;border-color:#f5b5b5}.doc .callout.danger::before{content:"⛔"}
.doc .callout.note{background:#f4f4f5;border-color:#d4d4d8}.doc .callout.note::before{content:"📝"}
.doc .math{font-family:"Cambria Math","Cambria","Times New Roman",serif;font-style:normal;white-space:nowrap;display:inline-block;vertical-align:middle;padding:0 2px;line-height:1.1}
.doc .math i{font-style:italic}
.doc .math-block{text-align:center;margin:8pt 0}
.doc .math-block .math{font-size:1.25em}
.doc .m-frac{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;margin:0 2px;font-size:.92em}
.doc .m-frac>span:first-child{border-bottom:1px solid currentColor;padding:0 3px 1px}
.doc .m-frac>span:last-child{padding:1px 3px 0}
.doc .m-sqrt{display:inline-flex;align-items:stretch}
.doc .m-sqrt>.m-rad{font-size:1.15em;line-height:1}
.doc .m-sqrt>.m-body{border-top:1px solid currentColor;padding:1px 2px 0;margin-top:2px}
.doc .m-big{font-size:1.5em;vertical-align:-.15em;margin:0 1px}
.doc .math sup,.doc .math sub{font-size:.7em}
.doc sup.fn-ref{color:#5046e5;font-size:.72em;cursor:pointer;padding:0 1px;user-select:none}
.doc ol.footnotes{margin-top:18pt;padding-top:8pt;border-top:1px solid #9aa0a6;font-size:.88em;color:#3c4043}
.doc td.fx{background:rgba(80,70,229,.06);text-align:right;font-variant-numeric:tabular-nums}
.doc img.smart{display:block;margin:6pt auto}
`;
document.head.appendChild(el('style', { id: 'docCss' }, DOC_CSS));

/* ================= Constants ================= */
const FONTS = ['Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Garamond', 'Georgia', 'Helvetica', 'Impact', 'Lucida Sans Unicode', 'Palatino Linotype', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
const SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72, 96];
const PAPER = {
  letter: { name: 'Letter (8.5" × 11")', w: 8.5, h: 11 },
  legal: { name: 'Legal (8.5" × 14")', w: 8.5, h: 14 },
  a4: { name: 'A4 (21 cm × 29.7 cm)', w: 8.27, h: 11.69 },
  a5: { name: 'A5 (14.8 cm × 21 cm)', w: 5.83, h: 8.27 },
  tabloid: { name: 'Tabloid (11" × 17")', w: 11, h: 17 },
};
const PALETTE = [
  '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff',
  '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff',
  '#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc',
  '#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd',
  '#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0',
  '#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79',
  '#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47',
  '#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130',
];
const SPECIAL = {
  Symbols: '© ® ™ § ¶ † ‡ • · … ‰ ′ ″ ° ℃ ℉ № ℗ ※ ☐ ☑ ☒ ✓ ✔ ✗ ✘ ★ ☆ ♠ ♣ ♥ ♦ ♪ ♫ ☀ ☁ ☂ ☎ ✉ ✂ ✏ ⌘ ⌥ ⇧ ⏎ ⌫',
  Arrows: '← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙ ⇐ ⇑ ⇒ ⇓ ⇔ ⇕ ➔ ➜ ➝ ➞ ↩ ↪ ↺ ↻ ⟵ ⟶ ⟷ ▲ ▼ ◀ ▶ △ ▽ ◁ ▷',
  Math: '± × ÷ = ≠ ≈ ≡ < > ≤ ≥ ∞ √ ∛ ∑ ∏ ∫ ∂ ∆ ∇ ∈ ∉ ⊂ ⊃ ⊆ ⊇ ∪ ∩ ∧ ∨ ¬ ∀ ∃ ∅ ∝ ∠ ⊥ ∥ ½ ⅓ ⅔ ¼ ¾ ⅛ ¹ ² ³ ⁴ ⁿ ₀ ₁ ₂ ₃ π',
  Greek: 'α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ τ υ φ χ ψ ω Α Β Γ Δ Ε Ζ Η Θ Ι Κ Λ Μ Ν Ξ Ο Π Ρ Σ Τ Υ Φ Χ Ψ Ω',
  Currency: '$ € £ ¥ ¢ ₹ ₽ ₩ ₪ ₫ ₺ ₴ ₦ ₱ ฿ ₡ ₲ ₵ ₸ ₼ ₾ ₿ ¤',
  Punctuation: '– — ‐ ‘ ’ ‚ “ ” „ ‹ › « » ¡ ¿ ‽ ⁂ ⁄ ‖ ¦ ¨ ´ ˆ ˜ ¸',
  Emoji: '😀 😃 😄 😁 😆 😅 😂 🙂 😉 😊 😍 🤩 😘 😎 🤔 😐 😴 😮 😢 😭 😡 👍 👎 👏 🙌 🙏 💪 👋 ✌️ 🤝 ❤️ 🧡 💛 💚 💙 💜 🖤 ✨ 🔥 ⭐ 🌟 ⚡ 🎉 🎊 🎁 🏆 🥇 📌 📎 📝 📅 📈 📉 📊 💡 🔑 🔒 ⚠️ ❗ ❓ ✅ ❌ 🚀 🌍 ☕ 🍕',
};
const AUTOREPLACE = { '(c)': '©', '(r)': '®', '(tm)': '™', '->': '→', '<-': '←', '=>': '⇒', '--': '—', '!=': '≠', '<=': '≤', '>=': '≥', '...': '…', '1/2': '½', '1/4': '¼', '3/4': '¾' };

/* ================= Templates ================= */
const mini = s => s.replace(/>\s+</g, '><').trim();
const TEMPLATES = [
  { id: 'blank', name: 'Blank document', html: '<p><br></p>' },
  { id: 'resume', name: 'Resume', html: mini(`
    <p class="title">Alex Morgan</p>
    <p class="subtitle">Product Designer · Lisbon, Portugal · alex@example.com · (555) 123-4567</p>
    <h2>Summary</h2>
    <p>Designer with 6+ years of experience shipping consumer and B2B products. Passionate about clear interfaces, research-driven decisions and close collaboration with engineering.</p>
    <h2>Experience</h2>
    <h3><b>Northwind Labs</b> — Senior Product Designer</h3>
    <p><i>March 2021 – Present</i></p>
    <ul><li>Led the redesign of the onboarding flow, lifting activation by 18%.</li><li>Built and maintained a component library used by 5 product teams.</li><li>Mentored three junior designers through structured critique sessions.</li></ul>
    <h3><b>Blue Harbor</b> — Product Designer</h3>
    <p><i>June 2018 – February 2021</i></p>
    <ul><li>Designed the mobile checkout used by 2M monthly customers.</li><li>Ran 40+ usability sessions and turned findings into roadmap items.</li></ul>
    <h2>Education</h2>
    <h3><b>University of Porto</b> — B.A. Communication Design</h3>
    <p><i>2014 – 2018</i></p>
    <h2>Skills</h2>
    <p>Interaction design · Prototyping · User research · Design systems · Accessibility · HTML/CSS</p>`) },
  { id: 'letter', name: 'Letter', html: mini(`
    <p>Your Name</p><p>123 Your Street</p><p>Your City, ST 12345</p><p><br></p>
    <p>December 10, 2026</p><p><br></p>
    <p>Recipient Name</p><p>Company</p><p>456 Their Street</p><p>Their City, ST 67890</p><p><br></p>
    <p>Dear Recipient,</p><p><br></p>
    <p>I am writing to tell you about something worth your attention. Use this first paragraph to introduce yourself and the reason for your letter.</p><p><br></p>
    <p>In the second paragraph, give the details: what you are asking for, what you are offering, and why it matters to the reader.</p><p><br></p>
    <p>Close by thanking the reader and explaining the next step you would like them to take.</p><p><br></p>
    <p>Sincerely,</p><p><br></p><p><br></p><p>Your Name</p>`) },
  { id: 'notes', name: 'Meeting notes', html: mini(`
    <p class="title">Project sync</p>
    <p class="subtitle">Meeting notes · December 10, 2026</p>
    <h2>Attendees</h2>
    <table class="doc-table"><tbody><tr><td><b>Name</b></td><td><b>Role</b></td></tr><tr><td>Sam</td><td>Product</td></tr><tr><td>Priya</td><td>Engineering</td></tr><tr><td>Jordan</td><td>Design</td></tr></tbody></table>
    <h2>Agenda</h2>
    <ol><li>Status update</li><li>Risks and blockers</li><li>Next milestone</li></ol>
    <h2>Notes</h2>
    <ul><li>Beta build is feature-complete; QA starts Monday.</li><li>Analytics events still need review.</li></ul>
    <h2>Action items</h2>
    <ul class="checklist"><li>Sam — share the release checklist</li><li>Priya — fix the sync bug before Friday</li><li class="checked">Jordan — send final icons</li></ul>`) },
  { id: 'proposal', name: 'Project proposal', html: mini(`
    <p class="title">Project Proposal</p>
    <p class="subtitle">A new customer feedback portal</p>
    <h1>Overview</h1>
    <p>Summarize the project in two or three sentences: the problem, the proposed solution and the expected impact.</p>
    <h1>Goals</h1>
    <ol><li>Collect structured feedback from every customer segment.</li><li>Reduce time-to-response on reported issues by 50%.</li><li>Give product teams a single source of truth.</li></ol>
    <h1>Timeline</h1>
    <table class="doc-table"><tbody><tr><td><b>Phase</b></td><td><b>Dates</b></td><td><b>Deliverable</b></td></tr><tr><td>Discovery</td><td>Jan 5 – Jan 23</td><td>Research summary</td></tr><tr><td>Build</td><td>Jan 26 – Mar 13</td><td>Working beta</td></tr><tr><td>Launch</td><td>Mar 16 – Mar 27</td><td>Public release</td></tr></tbody></table>
    <h1>Budget</h1>
    <p>Describe the people, tools and costs involved.</p>
    <h1>Risks</h1>
    <ul><li>Low adoption by customers — mitigated by in-app prompts.</li><li>Scope creep — mitigated by a fixed MVP list.</li></ul>`) },
  { id: 'essay', name: 'Report / essay', html: mini(`
    <p class="title" style="text-align:center">The Title of Your Report</p>
    <p style="text-align:center">Your Name · Course or Department · December 2026</p><p><br></p>
    <h1>Introduction</h1>
    <p style="line-height:2">Begin with a hook that draws the reader in, give the necessary background, and end the introduction with a clear thesis statement.</p>
    <h1>Body</h1>
    <p style="line-height:2">Each body paragraph should present one main idea that supports the thesis, backed by evidence and analysis.</p>
    <h1>Conclusion</h1>
    <p style="line-height:2">Restate the thesis in new words, summarize the key points and leave the reader with something to think about.</p>
    <h2>References</h2>
    <p>Author, A. (2025). <i>Title of the work</i>. Publisher.</p>`) },
  { id: 'brochure', name: 'Newsletter', setup: { columns: 1 }, html: mini(`
    <p class="title" style="text-align:center"><font color="#5046e5">The Monthly Brief</font></p>
    <p class="subtitle" style="text-align:center">Issue 12 · December 2026</p>
    <hr>
    <h2>What's new</h2>
    <p>Share the biggest news of the month here. Keep it short and lead with what matters most to your readers.</p>
    <h2>Highlights</h2>
    <ul><li><b>Launch:</b> a short description of something that shipped.</li><li><b>Team:</b> welcome new people and celebrate wins.</li><li><b>Events:</b> list upcoming dates worth saving.</li></ul>
    <blockquote>“Add a quote from a customer or team member that captures the spirit of this issue.”</blockquote>
    <h2>Coming up</h2>
    <p>Tease next month's topics so readers look forward to the next issue.</p>`) },
];

/* ================= State ================= */
let docs = [];
let cur = null;
let savedRange = null, activeRoot = null;
let saveTimer = null, dirty = false;
let readOnly = false;
let paintFmt = null;
let homeTab = 'all';
let selectedImg = null;
let activeComment = null;
let showResolved = false;
let pageCount = 1;
let zoom = clamp(+prefs.zoom || 100, 25, 300);
let plainNext = false;
let lastFore = '#000000', lastBack = '#ffff00';

const content = $('#content'), docHeader = $('#docHeader'), docFooter = $('#docFooter');
const pageEl = $('#page'), canvas = $('#canvas'), zoomer = $('#zoomer');
const editables = [content, docHeader, docFooter];
const BLOCK_SEL = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,div:not(.toc)';

try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}

/* ================= Generic UI: toast, download, modal ================= */
let toastT;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const fileBase = t => (t || 'document').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 100) || 'document';

function modal({ title, body, buttons = [], width = 440, onClose, cls = '' }) {
  const back = el('div', { class: 'modal-back' });
  const m = el('div', { class: 'modal ' + cls });
  m.style.width = width + 'px';
  m.innerHTML = `<div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn sm" data-x title="Close">${icon('close')}</button></div><div class="modal-body"></div><div class="modal-foot"></div>`;
  const b = $('.modal-body', m);
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  const foot = $('.modal-foot', m);
  let closed = false;
  const close = () => { if (closed) return; closed = true; back.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
  const click = async bt => { const r = bt.action ? await bt.action(m) : undefined; if (r !== false) close(); };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
    else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
      const p = buttons.find(x => x.primary); if (p) { e.preventDefault(); click(p); }
    }
  };
  buttons.forEach(bt => {
    const btn = el('button', { class: 'btn' + (bt.primary ? ' primary' : '') + (bt.danger ? ' danger' : '') + (bt.left ? ' left' : '') + (bt.text ? ' text' : '') });
    btn.textContent = bt.label;
    if (bt.id) btn.id = bt.id;
    btn.onclick = () => click(bt);
    foot.appendChild(btn);
  });
  if (!buttons.length) foot.remove();
  $('[data-x]', m).onclick = close;
  back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  back.appendChild(m); document.body.appendChild(back);
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => {
    const f = m.querySelector('[autofocus]') || m.querySelector('.modal-body input[type=text], .modal-body textarea');
    if (f) { f.focus(); if (f.select && f.type === 'text') f.select(); }
  }, 30);
  return { el: m, close };
}
const ask = (title, label, value = '', okLabel = 'OK') => new Promise(res => {
  let done = false;
  modal({
    title, body: `<label class="field"><span>${esc(label)}</span><input type="text" value="${esc(value)}" autofocus></label>`,
    buttons: [{ label: 'Cancel', text: true }, { label: okLabel, primary: true, action: m => { done = true; res($('input', m).value); } }],
    onClose: () => { if (!done) res(null); },
  });
});
const confirmBox = (title, msg, okLabel = 'OK', danger = false) => new Promise(res => {
  let done = false;
  modal({
    title, body: `<p style="margin:4px 0 8px;color:var(--muted);line-height:1.5">${esc(msg)}</p>`,
    buttons: [{ label: 'Cancel', text: true }, { label: okLabel, primary: !danger, danger, action: () => { done = true; res(true); } }],
    onClose: () => { if (!done) res(false); },
  });
});

/* ================= Menus & popovers ================= */
let openMenus = [];
function closeMenus(level = 0) {
  while (openMenus.length > level) openMenus.pop().remove();
  if (level === 0) $$('.mtop.open').forEach(b => b.classList.remove('open'));
}
function showMenu(items, x, y, level = 0, opts = {}) {
  closeMenus(level);
  const m = el('div', { class: 'dropdown' + (opts.popOnly ? ' pop-only' : '') });
  m._anchor = opts.anchor || null;
  for (const it of items) {
    if (it === '-') { m.appendChild(el('div', { class: 'msep' })); continue; }
    if (!it) continue;
    if (it.header) { m.appendChild(el('div', { class: 'mhead' }, esc(it.header))); continue; }
    if (it.custom) { m.appendChild(it.custom()); continue; }
    if (typeof it.hidden === 'function' ? it.hidden() : it.hidden) continue;
    const checked = typeof it.check === 'function' ? it.check() : it.check;
    const dis = typeof it.disabled === 'function' ? it.disabled() : !!it.disabled;
    const row = el('div', { class: 'mi' + (dis ? ' disabled' : '') });
    row.innerHTML = `<span class="mi-ic">${checked ? icon('check') : (it.icon ? icon(it.icon) : '')}</span><span class="mi-label" ${it.style ? `style="${it.style}"` : ''}>${esc(it.label)}</span>${it.kbd ? `<span class="kbd">${esc(kbd(it.kbd))}</span>` : ''}${it.sub ? `<span class="sub-arrow">${icon('chevronRight')}</span>` : ''}`;
    row.addEventListener('mousedown', e => e.preventDefault());
    row.addEventListener('mouseenter', () => { $$('.mi.hl', m).forEach(r => r.classList.remove('hl')); });
    if (it.sub) {
      const open = () => {
        if (row.classList.contains('hl') && openMenus.length > level + 1) return;
        const r = row.getBoundingClientRect();
        const sub = typeof it.sub === 'function' ? it.sub() : it.sub;
        showMenu(sub, r.right - 2, r.top - 6, level + 1, { flipX: r.left });
        row.classList.add('hl');
      };
      row.addEventListener('mouseenter', open);
      row.addEventListener('click', open);
    } else {
      row.addEventListener('mouseenter', () => closeMenus(level + 1));
      if (!dis) row.addEventListener('click', () => { closeMenus(0); it.action && it.action(); });
    }
    m.appendChild(row);
  }
  if (opts.custom) m.appendChild(opts.custom);
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  let left = x, top = y;
  if (left + r.width > innerWidth - 8) left = opts.flipX != null ? Math.max(8, opts.flipX - r.width + 2) : Math.max(8, innerWidth - r.width - 8);
  if (top + r.height > innerHeight - 8) top = Math.max(8, innerHeight - r.height - 8);
  m.style.left = left + 'px'; m.style.top = top + 'px';
  openMenus.push(m);
  return m;
}
function popAt(anchor, node) {
  if (openMenus[0] && openMenus[0]._anchor === anchor) { closeMenus(); return; }
  const r = anchor.getBoundingClientRect();
  showMenu([], r.left, r.bottom + 4, 0, { custom: node, anchor, popOnly: true });
}
document.addEventListener('mousedown', e => {
  if (!e.target.closest('.dropdown') && !e.target.closest('.mtop') && !(openMenus[0] && openMenus[0]._anchor && openMenus[0]._anchor.contains(e.target))) closeMenus();
});
window.addEventListener('blur', () => closeMenus());

/* ================= Selection helpers ================= */
function editableOf(node) {
  let e = node && (node.nodeType === 1 ? node : node.parentElement);
  while (e) { if (editables.includes(e)) return e; e = e.parentElement; }
  return null;
}
function closestBlock(n) {
  let e = n && (n.nodeType === 1 ? n : n.parentElement);
  while (e && !editables.includes(e)) { if (e.matches && e.matches(BLOCK_SEL)) return e; e = e.parentElement; }
  return null;
}
function closestTag(n, tag) {
  let e = n && (n.nodeType === 1 ? n : n.parentElement);
  while (e && !editables.includes(e)) { if (e.tagName === tag) return e; e = e.parentElement; }
  return null;
}
function rangeValid(r) { return r && document.contains(r.startContainer) && document.contains(r.endContainer) && editableOf(r.startContainer); }
function restoreSel() {
  const root = activeRoot && document.contains(activeRoot) ? activeRoot : content;
  if (document.activeElement !== root) root.focus({ preventScroll: true });
  const s = getSelection();
  if (rangeValid(savedRange)) { s.removeAllRanges(); s.addRange(savedRange); }
  else if (!s.rangeCount || !editableOf(s.anchorNode)) placeCaret(content.lastElementChild || content, false);
}
function placeCaret(node, atStart = true) {
  const r = document.createRange();
  r.selectNodeContents(node); r.collapse(atStart);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  const root = editableOf(node) || content;
  root.focus({ preventScroll: true });
  s.removeAllRanges(); s.addRange(r);
}
function selectedBlocks() {
  const s = getSelection();
  const r = s.rangeCount && editableOf(s.anchorNode) ? s.getRangeAt(0) : savedRange;
  if (!r) return [];
  const root = editableOf(r.startContainer) || content;
  const sb = closestBlock(r.startContainer);
  if (r.collapsed) return sb ? [sb] : [];
  const out = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => (n.matches(BLOCK_SEL) && r.intersectsNode(n) && (n.tagName === 'LI' || !n.querySelector(BLOCK_SEL))) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  });
  let n; while ((n = w.nextNode())) out.push(n);
  if (!out.length && sb) out.push(sb);
  return out;
}

document.addEventListener('selectionchange', () => {
  const s = getSelection(); if (!s.rangeCount) return;
  const r = s.getRangeAt(0);
  const root = editableOf(r.commonAncestorContainer);
  if (root) { savedRange = r.cloneRange(); activeRoot = root; scheduleToolbar(); }
});

/* ================= Core editing commands ================= */
function exec(cmd, val = null) {
  if (readOnly && !['copy', 'selectAll'].includes(cmd)) return false;
  restoreSel();
  const css = ['foreColor', 'hiliteColor', 'backColor'].includes(cmd);
  document.execCommand('styleWithCSS', false, css);
  let ok = false;
  try { ok = document.execCommand(cmd, false, val); } catch {}
  if (css) document.execCommand('styleWithCSS', false, false);
  onEdit(); scheduleToolbar();
  return ok;
}

function setFontSize(pt, skipRestore) {
  if (readOnly) return;
  pt = clamp(Math.round(pt * 2) / 2, 1, 400);
  if (!skipRestore) restoreSel();
  const s = getSelection(); if (!s.rangeCount) return;
  const root = editableOf(s.anchorNode) || content;
  if (s.isCollapsed) {
    const sp = document.createElement('span');
    sp.style.fontSize = pt + 'pt';
    sp.appendChild(document.createTextNode('​'));
    s.getRangeAt(0).insertNode(sp);
    const nr = document.createRange(); nr.setStart(sp.firstChild, 1); nr.collapse(true);
    s.removeAllRanges(); s.addRange(nr);
  } else {
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    $$('font[size="7"]', root).forEach(f => {
      f.removeAttribute('size'); f.style.fontSize = pt + 'pt';
      f.querySelectorAll('[style*="font-size"]').forEach(x => { x.style.fontSize = ''; if (!x.getAttribute('style')) x.removeAttribute('style'); });
    });
    $$('span[style*="xxx-large"]', root).forEach(x => { x.style.fontSize = pt + 'pt'; });
  }
  $('#sizeInput').value = pt;
  onEdit();
}
function bumpSize(dir) {
  const curSize = parseFloat($('#sizeInput').value) || 11;
  let next;
  if (dir > 0) next = SIZES.find(s => s > curSize) || curSize + 12;
  else next = [...SIZES].reverse().find(s => s < curSize) || Math.max(1, curSize - 1);
  setFontSize(next);
}

function applyBlockStyle(v) {
  if (readOnly) return;
  restoreSel();
  const map = { normal: 'p', title: 'p', subtitle: 'p', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'blockquote', code: 'pre' };
  const sb = closestBlock(getSelection().anchorNode);
  if (v === 'normal' && sb && sb.closest('blockquote') && content.contains(sb)) document.execCommand('formatBlock', false, '<p>');
  document.execCommand('formatBlock', false, '<' + (map[v] || 'p') + '>');
  selectedBlocks().forEach(b => {
    b.classList.remove('title', 'subtitle');
    if (v === 'title' || v === 'subtitle') b.classList.add(v);
    if (!b.getAttribute('class')) b.removeAttribute('class');
  });
  onEdit(); scheduleToolbar();
}

function setLineSpacing(v) {
  if (readOnly) return;
  restoreSel();
  selectedBlocks().forEach(b => { b.style.lineHeight = v; });
  onEdit();
}
function toggleParaSpace(which) {
  if (readOnly) return;
  restoreSel();
  const prop = which === 'before' ? 'marginTop' : 'marginBottom';
  const blocks = selectedBlocks();
  const on = blocks.some(b => b.style[prop]);
  blocks.forEach(b => { b.style[prop] = on ? '' : '10pt'; if (!b.getAttribute('style')) b.removeAttribute('style'); });
  onEdit();
}
function indent(dir) {
  if (readOnly) return;
  restoreSel();
  const blocks = selectedBlocks();
  if (blocks.some(b => b.tagName === 'LI')) document.execCommand(dir > 0 ? 'indent' : 'outdent');
  else blocks.forEach(b => {
    const v = Math.max(0, (parseFloat(b.style.marginLeft) || 0) + dir * 36);
    b.style.marginLeft = v ? v + 'pt' : '';
    if (!b.getAttribute('style')) b.removeAttribute('style');
  });
  onEdit();
}
// Create a list from the current block. Chrome merges a new list into an adjacent list,
// which would turn bullets into checkboxes (or vice versa), so build it by hand there.
function makeList(kind) {
  const s = getSelection();
  const b = closestBlock(s.anchorNode);
  const clash = x => x && x.tagName === 'UL' && x.classList.contains('checklist') !== (kind === 'check');
  if (kind !== 'ol' && b && b.tagName !== 'LI' && content.contains(b) && (clash(b.previousElementSibling) || clash(b.nextElementSibling))) {
    const ul = document.createElement('ul');
    if (kind === 'check') ul.className = 'checklist';
    const li = document.createElement('li');
    while (b.firstChild) li.appendChild(b.firstChild);
    if (!li.firstChild) li.innerHTML = '<br>';
    ul.appendChild(li); b.replaceWith(ul);
    placeCaret(li, false);
    return li;
  }
  document.execCommand(kind === 'ol' ? 'insertOrderedList' : 'insertUnorderedList');
  const li = closestBlock(getSelection().anchorNode);
  if (kind === 'check' && li && li.tagName === 'LI' && li.parentElement.tagName === 'UL') li.parentElement.classList.add('checklist');
  return li;
}
function toggleBullets() {
  if (readOnly) return;
  restoreSel();
  const b = closestBlock(getSelection().anchorNode);
  if (b && b.tagName === 'LI' && b.parentElement.classList.contains('checklist')) b.parentElement.classList.remove('checklist');
  else if (b && b.tagName === 'LI') document.execCommand('insertUnorderedList');
  else makeList('ul');
  onEdit(); scheduleToolbar();
}
function toggleChecklist() {
  if (readOnly) return;
  restoreSel();
  const b = closestBlock(getSelection().anchorNode);
  const ul = b && b.tagName === 'LI' ? b.parentElement : null;
  if (ul && ul.tagName === 'UL' && ul.classList.contains('checklist')) {
    document.execCommand('insertUnorderedList');
  } else if (ul && ul.tagName === 'UL') {
    ul.classList.add('checklist');
  } else {
    makeList('check');
  }
  onEdit(); scheduleToolbar();
}
function setListStyle(type) {
  if (readOnly) return;
  restoreSel();
  const ordered = ['decimal', 'lower-alpha', 'upper-alpha', 'lower-roman', 'upper-roman'].includes(type);
  let b = closestBlock(getSelection().anchorNode);
  let list = b && b.tagName === 'LI' ? b.parentElement : null;
  if (!list || (ordered ? list.tagName !== 'OL' : list.tagName !== 'UL') || list.classList.contains('checklist')) {
    if (list && list.classList.contains('checklist')) list.classList.remove('checklist');
    else document.execCommand(ordered ? 'insertOrderedList' : 'insertUnorderedList');
    b = closestBlock(getSelection().anchorNode);
    list = b && b.tagName === 'LI' ? b.parentElement : null;
  }
  if (list) list.style.listStyleType = type;
  onEdit();
}
function clearFormatting() {
  if (readOnly) return;
  exec('removeFormat');
  restoreSel();
  const s = getSelection();
  if (s.rangeCount && !s.isCollapsed) {
    const r = s.getRangeAt(0);
    $$('span[style], font', editableOf(r.commonAncestorContainer) || content).forEach(x => {
      if (r.intersectsNode(x) && !x.classList.contains('cmt')) x.replaceWith(...x.childNodes);
    });
  }
  onEdit();
}
function changeCase(mode) {
  if (readOnly) return;
  restoreSel();
  const s = getSelection(); if (s.isCollapsed) { toast('Select some text first'); return; }
  const t = s.toString();
  let out = t;
  if (mode === 'lower') out = t.toLowerCase();
  else if (mode === 'upper') out = t.toUpperCase();
  else if (mode === 'title') out = t.toLowerCase().replace(/(^|[\s\-–—(“"'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  else if (mode === 'sentence') out = t.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  document.execCommand('insertText', false, out);
  onEdit();
}
function insertPageBreak() { if (!readOnly) exec('insertHTML', '<hr class="pb"><p><br></p>'); }
function insertHr() { if (!readOnly) exec('insertHTML', '<hr><p><br></p>'); }
function insertDate() { if (!readOnly) exec('insertText', new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })); }
function insertTable(rows, cols) {
  let h = '<table class="doc-table"><tbody>';
  for (let r = 0; r < rows; r++) h += '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>';
  exec('insertHTML', h + '</tbody></table><p><br></p>');
}
function setColumns(n) { cur.setup.columns = n; applySetup(); markDirty(); }

/* ---------- Table operations ---------- */
function currentCell() {
  const n = savedRange && savedRange.startContainer;
  return closestTag(n, 'TD') || closestTag(n, 'TH');
}
function tableOp(op) {
  if (readOnly) return;
  const cell = currentCell(); if (!cell) { toast('Place the cursor inside a table'); return; }
  const row = cell.parentElement, table = cell.closest('table'), idx = cell.cellIndex;
  const mk = tag => { const c = document.createElement(tag || 'td'); c.innerHTML = '<br>'; return c; };
  switch (op) {
    case 'rowAbove': case 'rowBelow': {
      const nr = document.createElement('tr');
      for (const c of row.cells) { const nc = mk(c.tagName); if (c.colSpan > 1) nc.colSpan = c.colSpan; nr.appendChild(nc); }
      op === 'rowAbove' ? row.before(nr) : row.after(nr); break;
    }
    case 'colLeft': case 'colRight':
      for (const r of table.rows) {
        const c = r.cells[Math.min(idx, r.cells.length - 1)];
        if (!c) { r.appendChild(mk()); continue; }
        const nc = mk(c.tagName); op === 'colLeft' ? c.before(nc) : c.after(nc);
      }
      break;
    case 'delRow': if (table.rows.length <= 1) table.remove(); else row.remove(); break;
    case 'delCol': if (row.cells.length <= 1) table.remove(); else for (const r of [...table.rows]) r.cells[idx] && r.cells[idx].remove(); break;
    case 'delTable': table.remove(); break;
    case 'borders': table.classList.toggle('borderless'); break;
  }
  onEdit();
}
function cellBackground(x, y) {
  const cell = currentCell(); if (!cell) return;
  showMenu([], x, y, 0, { popOnly: true, custom: paletteNode(c => { cell.style.backgroundColor = c || ''; if (!cell.getAttribute('style')) cell.removeAttribute('style'); onEdit(); }, 'None') });
}
const tableItems = () => [
  { label: 'Insert row above', action: () => tableOp('rowAbove') },
  { label: 'Insert row below', action: () => tableOp('rowBelow') },
  { label: 'Insert column left', action: () => tableOp('colLeft') },
  { label: 'Insert column right', action: () => tableOp('colRight') },
  '-',
  { label: 'Delete row', action: () => tableOp('delRow') },
  { label: 'Delete column', action: () => tableOp('delCol') },
  { label: 'Delete table', icon: 'trash', action: () => tableOp('delTable') },
  '-',
  { label: 'Cell background color…', action: () => { const c = currentCell(); if (c) { const r = c.getBoundingClientRect(); cellBackground(r.left, r.bottom + 4); } } },
  { label: 'Toggle table borders', action: () => tableOp('borders') },
];
function moveCell(td, dir) {
  const table = td.closest('table');
  const cells = $$('td,th', table);
  let i = cells.indexOf(td) + dir;
  if (i >= cells.length) { savedRange = document.createRange(); savedRange.selectNodeContents(td); tableOp('rowBelow'); i = cells.length; }
  const all = $$('td,th', table);
  const target = all[clamp(i, 0, all.length - 1)];
  const r = document.createRange(); r.selectNodeContents(target);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

/* ---------- Links ---------- */
function normalizeUrl(u) {
  u = u.trim(); if (!u) return '';
  if (/^(https?:|mailto:|tel:|ftp:|file:|#)/i.test(u)) return u;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return 'mailto:' + u;
  return 'https://' + u;
}
function openLinkDialog() {
  if (readOnly) return;
  const r = rangeValid(savedRange) ? savedRange.cloneRange() : null;
  const a = r ? closestTag(r.startContainer, 'A') : null;
  const text = a ? a.textContent : (r ? r.toString() : '');
  const href = a ? a.getAttribute('href') : '';
  modal({
    title: a ? 'Edit link' : 'Insert link',
    body: `<label class="field"><span>Text</span><input type="text" id="lkText" value="${esc(text)}"></label>
           <label class="field"><span>Link (URL or email)</span><input type="text" id="lkUrl" value="${esc(href)}" placeholder="https://example.com" autofocus></label>`,
    buttons: [
      ...(a ? [{ label: 'Remove link', left: true, text: true, action: () => { savedRange = r; restoreSel(); const rr = document.createRange(); rr.selectNodeContents(a); const s = getSelection(); s.removeAllRanges(); s.addRange(rr); document.execCommand('unlink'); onEdit(); } }] : []),
      { label: 'Cancel', text: true },
      { label: 'Apply', primary: true, action: m => {
        const url = normalizeUrl($('#lkUrl', m).value); const t = $('#lkText', m).value;
        if (!url) return false;
        savedRange = r; restoreSel();
        if (a) { a.setAttribute('href', url); if (t && t !== a.textContent) a.textContent = t; }
        else if (r && !r.collapsed && (!t || t === text)) document.execCommand('createLink', false, url);
        else document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(t || url)}</a>`);
        onEdit();
      } },
    ],
  });
}
const linkBubble = el('div', { class: 'bubble hidden' });
document.body.appendChild(linkBubble);
let bubbleLink = null;
function updateLinkBubble() {
  const a = savedRange && savedRange.collapsed ? closestTag(savedRange.startContainer, 'A') : null;
  if (!a || !content.contains(a) || a.closest('.toc') || !cur || openMenus.length) { linkBubble.classList.add('hidden'); bubbleLink = null; return; }
  bubbleLink = a;
  const href = a.getAttribute('href') || '';
  linkBubble.innerHTML = `<a class="lb-url" href="${esc(a.href)}" target="_blank" rel="noopener noreferrer" title="Open link">${icon('external', 'sm')}<span>${esc(href)}</span></a><span class="lb-sep"></span>
    <button class="icon-btn sm" data-a="copy" title="Copy link">${icon('copy', 'sm')}</button>
    ${readOnly ? '' : `<button class="icon-btn sm" data-a="edit" title="Edit link">${icon('edit', 'sm')}</button><button class="icon-btn sm" data-a="remove" title="Remove link">${icon('unlink', 'sm')}</button>`}`;
  linkBubble.classList.remove('hidden');
  const rr = a.getBoundingClientRect();
  const bw = linkBubble.offsetWidth;
  linkBubble.style.left = clamp(rr.left, 8, innerWidth - bw - 8) + 'px';
  linkBubble.style.top = (rr.bottom + 6) + 'px';
}
linkBubble.addEventListener('mousedown', e => { if (!e.target.closest('.lb-url')) e.preventDefault(); });
linkBubble.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || !bubbleLink) return;
  const a = bubbleLink;
  if (b.dataset.a === 'copy') { navigator.clipboard?.writeText(a.href).then(() => toast('Link copied'), () => toast('Could not copy')); }
  if (b.dataset.a === 'edit') openLinkDialog();
  if (b.dataset.a === 'remove') { const r = document.createRange(); r.selectNodeContents(a); savedRange = r; restoreSel(); document.execCommand('unlink'); onEdit(); }
  linkBubble.classList.add('hidden');
});

/* ---------- Images ---------- */
function readFileAsDataURL(file) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(file); });
}
function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
async function shrinkImage(dataUrl, file) {
  const img = await loadImage(dataUrl);
  const MAX = 1800;
  if ((file && file.size < 700 * 1024 && img.naturalWidth <= MAX) || /svg|gif/.test(file?.type || '')) return { src: dataUrl, w: img.naturalWidth, h: img.naturalHeight };
  const scale = Math.min(1, MAX / img.naturalWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const png = (file?.type || '').includes('png');
  let out = c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88);
  if (png && out.length > 1.5e6) out = c.toDataURL('image/jpeg', 0.88);
  return { src: out, w: c.width, h: c.height };
}
async function insertImageFile(file) {
  if (readOnly || !file || !file.type.startsWith('image/')) return;
  try {
    const raw = await readFileAsDataURL(file);
    let { src, w } = Store.remote ? {src:raw,w:(await loadImage(raw)).naturalWidth} : await shrinkImage(raw, file);
    if (Store.remote) {
      // Keep big pictures out of the document: store them in MongoDB and link to them
      const s = savedRange;
      try { src = await Store.uploadMedia(src === raw ? file : await (await fetch(src)).blob(), file.name || 'image'); }
      catch (e) { toast('Image upload failed: '+e.message,5000); return; }
      savedRange = s;
    }
    insertImageSrc(src, w);
  } catch (e) { console.error(e); toast('Could not insert that image'); }
}
function insertImageSrc(src, naturalW) {
  const maxW = content.clientWidth || 624;
  const w = Math.round(Math.min(naturalW || maxW, maxW));
  exec('insertHTML', `<img src="${esc(src)}" style="width:${w}px" alt="">`);
}
async function insertImageByUrl() {
  const url = await ask('Insert image by URL', 'Image address (needs internet unless it is a data: URL)', '', 'Insert');
  if (!url) return;
  try { const i = await loadImage(url.trim()); insertImageSrc(url.trim(), i.naturalWidth); }
  catch { toast('Could not load that image'); }
}

/* ---------- Video ---------- */
const VIDEO_LOCAL_MAX = 25 * 1024 * 1024; // without the server, videos are stored inside the document
const SAFE_VIDEO_SRC = /^(https?:\/\/|data:video\/|blob:)/i;
/* YouTube / Vimeo links → their privacy-friendly embed players. Anything else returns null. */
function videoEmbedUrl(url) {
  let u; try { u = new URL(url.trim()); } catch { return null; }
  const h = u.hostname.replace(/^(www\.|m\.)/, '');
  let id = null;
  if (h === 'youtu.be') id = u.pathname.slice(1);
  else if (/^(youtube\.com|youtube-nocookie\.com|music\.youtube\.com)$/.test(h)) id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]+)/) || [])[1];
  if (id && /^[\w-]{6,20}$/.test(id)) {
    const t = parseInt(u.searchParams.get('t') || u.searchParams.get('start') || '', 10);
    return `https://www.youtube-nocookie.com/embed/${id}${t > 0 ? '?start=' + t : ''}`;
  }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') {
    const v = (u.pathname.match(/(?:^|\/)(\d{5,})(?:\/|$)/) || [])[1];
    if (v) return `https://player.vimeo.com/video/${v}`;
  }
  return null;
}
const isEmbedSrc = s => /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]+|player\.vimeo\.com\/video\/\d+)(\?start=\d+)?$/.test(s);
function mediaHtml(kind, src, width, extraStyle = '') {
  const inner = kind === 'iframe'
    ? `<iframe src="${esc(src)}" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy" title="Embedded video"></iframe>`
    : `<video src="${esc(src)}" controls preload="metadata" playsinline></video>`;
  return `<div class="media-embed" contenteditable="false" data-kind="${kind}" style="width:${Math.round(width)}px;${esc(extraStyle)}">${inner}</div>`;
}
function insertMedia(kind, src) {
  const w = Math.min(content.clientWidth || 624, 640);
  exec('insertHTML', mediaHtml(kind, src, w) + '&#8203;');
  normalizeContent(); onEdit();
}
async function insertVideoFile(file) {
  if (readOnly || !file || !file.type.startsWith('video/')) return;
  const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  const s = savedRange;
  try {
    let src;
    if (Store.remote) {
      toast(`Uploading video (${mb(file.size)})…`, 60000);
      src = await Store.uploadMedia(file, file.name, p => toast(`Uploading video… ${Math.round(p * 100)}%`, 60000));
      toast('Video added');
    } else {
      if (file.size > VIDEO_LOCAL_MAX) { toast(`That video is ${mb(file.size)}. Without the MongoDB server, videos up to ${mb(VIDEO_LOCAL_MAX)} can be stored in the browser. Run "npm start" to add bigger ones, or insert it by URL.`, 8000); return; }
      src = await readFileAsDataURL(file);
    }
    savedRange = s; activeRoot = content;
    insertMedia('video', src);
  } catch (e) { console.error(e); toast('Could not add that video: ' + e.message, 5000); }
}
async function insertVideoByUrl() {
  const url = await ask('Insert video by URL', 'A YouTube or Vimeo link, or a direct link to a video file (.mp4, .webm)', '', 'Insert');
  if (!url) return;
  const embed = videoEmbedUrl(url);
  if (embed) { insertMedia('iframe', embed); return; }
  if (!/^https?:\/\//i.test(url.trim())) { toast('Enter a web address that starts with http:// or https://'); return; }
  insertMedia('video', url.trim());
}
function videoMenuItems() {
  return [
    { label: 'Upload from computer', icon: 'upload', action: () => $('#videoInput').click() },
    { label: 'By URL (YouTube, Vimeo, .mp4)…', icon: 'link', action: insertVideoByUrl },
  ];
}
function insertMediaFile(file) { return file.type.startsWith('video/') ? insertVideoFile(file) : insertImageFile(file); }
const isMediaFile = f => f.type.startsWith('image/') || f.type.startsWith('video/');

const imgFrame = el('div', { class: 'img-frame hidden' }, '<span class="h nw" data-h="nw"></span><span class="h ne" data-h="ne"></span><span class="h sw" data-h="sw"></span><span class="h se" data-h="se"></span><span class="dim"></span>');
const imgBar = el('div', { class: 'img-bar hidden' });
document.body.append(imgFrame, imgBar);
function selectImage(img) {
  selectedImg = img;
  const s = getSelection(); const r = document.createRange(); r.selectNode(img); s.removeAllRanges(); s.addRange(r);
  renderImgBar(); positionImageOverlay();
}
function hideImageOverlay() { selectedImg = null; imgFrame.classList.add('hidden'); imgBar.classList.add('hidden'); }
function imgMode(img) {
  const st = img.style;
  if (st.float === 'left') return 'left';
  if (st.float === 'right') return 'right';
  if (st.display === 'block') return 'break';
  return 'inline';
}
function renderImgBar() {
  if (!selectedImg) return;
  const m = imgMode(selectedImg);
  imgBar.innerHTML = readOnly ? '' : `
    <button data-i="inline" class="${m === 'inline' ? 'on' : ''}" title="In line with text">In line</button>
    <button data-i="left" class="${m === 'left' ? 'on' : ''}" title="Wrap text, image on the left">Wrap left</button>
    <button data-i="right" class="${m === 'right' ? 'on' : ''}" title="Wrap text, image on the right">Wrap right</button>
    <button data-i="break" class="${m === 'break' ? 'on' : ''}" title="Break text, centered">Break text</button>
    <span class="sep"></span>
    <button data-i="25">25%</button><button data-i="50">50%</button><button data-i="75">75%</button><button data-i="100">100%</button>
    <span class="sep"></span>
    ${selectedImg.tagName === 'IMG' ? '<button data-i="alt" title="Alt text">Alt</button>' : ''}
    <button data-i="export" title="Export media">${icon('download','sm')}</button>
    <button data-i="del"  title="Delete ${selectedImg.tagName === 'IMG' ? 'image' : 'video'}">${icon('trash', 'sm')}</button>`;
  imgBar.classList.toggle('hidden', readOnly);
}
function positionImageOverlay() {
  if (!selectedImg) return;
  if (!content.contains(selectedImg)) { hideImageOverlay(); return; }
  const r = selectedImg.getBoundingClientRect();
  const cr = canvas.getBoundingClientRect();
  if (r.bottom < cr.top || r.top > cr.bottom || $('#editor').classList.contains('hidden')) { imgFrame.classList.add('hidden'); imgBar.classList.add('hidden'); return; }
  imgFrame.classList.remove('hidden');
  Object.assign(imgFrame.style, { left: r.left - 1 + 'px', top: r.top - 1 + 'px', width: r.width + 2 + 'px', height: r.height + 2 + 'px' });
  $('.dim', imgFrame).textContent = `${Math.round(selectedImg.offsetWidth)} × ${Math.round(selectedImg.offsetHeight)}`;
  $('.dim', imgFrame).style.display = imgFrame._drag ? '' : 'none';
  if (!readOnly) {
    imgBar.classList.remove('hidden');
    const bw = imgBar.offsetWidth, bh = imgBar.offsetHeight;
    let top = r.bottom + 10; if (top + bh > cr.bottom) top = Math.max(cr.top + 4, r.top - bh - 10);
    imgBar.style.left = clamp(r.left + r.width / 2 - bw / 2, cr.left + 4, cr.right - bw - 4) + 'px';
    imgBar.style.top = top + 'px';
  }
}
imgBar.addEventListener('mousedown', e => e.preventDefault());
imgBar.addEventListener('click', async e => {
  const b = e.target.closest('[data-i]'); if (!b || !selectedImg) return;
  const img = selectedImg, st = img.style, k = b.dataset.i;
  if(k==='export') return mediaExport(img.tagName!=='IMG',img.tagName==='IMG'?img:img.firstElementChild);
  const reset = () => { st.float = ''; st.display = ''; st.margin = ''; };
  if (k === 'inline') reset();
  else if (k === 'left') { reset(); st.float = 'left'; st.margin = '4px 14px 8px 0'; }
  else if (k === 'right') { reset(); st.float = 'right'; st.margin = '4px 0 8px 14px'; }
  else if (k === 'break') { reset(); st.display = 'block'; st.margin = '8px auto'; }
  else if (/^\d+$/.test(k)) { st.width = Math.round(content.clientWidth * (+k / 100)) + 'px'; st.height = ''; }
  else if (k === 'alt') { const t = await ask('Alt text', 'Describe this image for screen readers', img.getAttribute('alt') || '', 'Save'); if (t != null) img.setAttribute('alt', t); }
  else if (k === 'del') { img.remove(); hideImageOverlay(); onEdit(); return; }
  onEdit(); renderImgBar(); positionImageOverlay();
});
imgFrame.addEventListener('mousedown', e => {
  const h = e.target.closest('[data-h]'); if (!h || !selectedImg || readOnly) return;
  e.preventDefault();
  const img = selectedImg, startX = e.clientX, startW = img.offsetWidth;
  const dirX = h.dataset.h.includes('e') ? 1 : -1;
  const scale = zoom / 100, maxW = content.clientWidth;
  imgFrame._drag = true;
  const move = ev => { const w = clamp(startW + dirX * (ev.clientX - startX) / scale, 20, maxW); img.style.width = Math.round(w) + 'px'; img.style.height = ''; positionImageOverlay(); };
  const up = () => { imgFrame._drag = false; document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); positionImageOverlay(); onEdit(); };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
});

/* ---------- Paint format ---------- */
function findBg(e) {
  while (e && e !== content) {
    const bg = getComputedStyle(e).backgroundColor;
    if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
    e = e.parentElement;
  }
  return null;
}
function togglePaint() {
  if (paintFmt) { paintFmt = null; updatePaintUI(); return; }
  if (readOnly) return;
  const n = savedRange && savedRange.startContainer;
  const e = n && (n.nodeType === 1 ? n : n.parentElement);
  if (!e || !content.contains(e)) { toast('Place the cursor in some text first'); return; }
  restoreSel();
  const cs = getComputedStyle(e);
  const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
  paintFmt = {
    bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
    color: cs.color, bg: findBg(e), font: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
    size: Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2,
  };
  updatePaintUI();
  toast('Now select the text you want to format');
}
function updatePaintUI() { const b = $('#paintBtn'); b && b.classList.toggle('on', !!paintFmt); content.style.cursor = paintFmt ? 'copy' : ''; }
function applyPaint() {
  const f = paintFmt; paintFmt = null; updatePaintUI();
  const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
  document.execCommand('removeFormat');
  if (f.bold !== q('bold')) document.execCommand('bold');
  if (f.italic !== q('italic')) document.execCommand('italic');
  if (f.underline !== q('underline')) document.execCommand('underline');
  if (f.strike !== q('strikeThrough')) document.execCommand('strikeThrough');
  document.execCommand('fontName', false, f.font);
  document.execCommand('styleWithCSS', false, true);
  document.execCommand('foreColor', false, f.color);
  if (f.bg) document.execCommand('hiliteColor', false, f.bg);
  document.execCommand('styleWithCSS', false, false);
  setFontSize(f.size, true);
  onEdit();
}

/* ---------- Autoformat (Markdown-style shortcuts) ---------- */
// Both run right after a space was typed (from the input event), so they work with
// physical keyboards, IMEs, on-screen keyboards and dictation alike.
const SPACE_END = /[ \u00a0]$/;
function autoReplace() {
  if (!prefs.autoreplace) return false;
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false;
  const n = s.anchorNode, off = s.anchorOffset;
  if (!n || n.nodeType !== 3 || closestTag(n, 'PRE') || closestTag(n, 'CODE')) return false;
  const before = n.data.slice(0, off);
  if (!SPACE_END.test(before)) return false;
  const body = before.slice(0, -1);
  for (const [k, v] of Object.entries(AUTOREPLACE)) {
    if (!body.endsWith(k)) continue;
    const prev = body[body.length - k.length - 1];
    if (k !== '--' && k !== '...' && prev && !/\s/.test(prev)) continue;
    const r = document.createRange(); r.setStart(n, off - k.length - 1); r.setEnd(n, off);
    s.removeAllRanges(); s.addRange(r);
    document.execCommand('insertText', false, v + ' ');
    return true;
  }
  return false;
}
function autoFormat() {
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false;
  const b = closestBlock(s.anchorNode);
  if (!b || !content.contains(b) || b.tagName === 'LI' || b.tagName === 'PRE' || /^H\d$/.test(b.tagName)) return false;
  const r = document.createRange(); r.setStart(b, 0); r.setEnd(s.anchorNode, s.anchorOffset);
  const before = r.toString().replace(/\u200B/g, '');
  if (!SPACE_END.test(before)) return false;
  const token = before.slice(0, -1);
  const rules = [[/^#$/, 'h1'], [/^##$/, 'h2'], [/^###$/, 'h3'], [/^####$/, 'h4'], [/^[-*•]$/, 'ul'], [/^1[.)]$/, 'ol'], [/^\[ ?\]$/, 'check'], [/^\[x\]$/i, 'checked'], [/^>$/, 'quote'], [/^```$/, 'code']];
  const hit = rules.find(([re]) => re.test(token));
  if (!hit) return false;
  s.removeAllRanges(); s.addRange(r);
  document.execCommand('delete');
  const k = hit[1];
  if (k[0] === 'h') document.execCommand('formatBlock', false, '<' + k + '>');
  else if (k === 'ul') makeList('ul');
  else if (k === 'ol') makeList('ol');
  else if (k === 'check' || k === 'checked') {
    const li = makeList('check');
    if (k === 'checked' && li && li.tagName === 'LI') li.classList.add('checked');
  }
  else if (k === 'quote') document.execCommand('formatBlock', false, '<blockquote>');
  else if (k === 'code') document.execCommand('formatBlock', false, '<pre>');
  scheduleToolbar();
  return true;
}
let autoBusy = false;
function onContentInput(e) {
  if (!autoBusy && !readOnly && e.inputType === 'insertText' && e.data && SPACE_END.test(e.data)) {
    autoBusy = true;
    try { if (!(prefs.autoformat && autoFormat())) autoReplace(); } finally { autoBusy = false; }
  }
  onEdit();
}

/* ---------- Paste & sanitize ---------- */
const ALLOWED = new Set('P DIV SPAN B STRONG I EM U S STRIKE DEL INS SUB SUP A BR H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE TABLE THEAD TBODY TFOOT TR TD TH IMG HR FONT MARK SMALL'.split(' '));
const BLOCKISH = ['SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'CENTER', 'ADDRESS', 'DL', 'DT', 'DD', 'CAPTION'];
const STYLE_OK = ['font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'color', 'background-color', 'font-size', 'font-family', 'text-align', 'vertical-align', 'margin-left', 'line-height', 'width', 'list-style-type', 'float', 'display'];
const CLASS_OK = ['title', 'subtitle', 'checklist', 'checked', 'pb', 'doc-table', 'borderless', 'toc', 'toc-head', 'toc-h1', 'toc-h2', 'toc-h3', 'toc-h4', 'toc-empty'];
/* Rebuild a pasted/imported video from scratch, keeping only a safe source and its layout. */
function cleanMedia(node, d) {
  const box = node.tagName === 'DIV' ? node : null;
  const v = box ? box.querySelector('video, iframe') : node;
  if (!v) return null;
  const isFrame = v.tagName === 'IFRAME';
  let src = (v.getAttribute('src') || (!isFrame && v.querySelector('source[src]')?.getAttribute('src')) || '').trim();
  if (isFrame) { if (!isEmbedSrc(src)) src = videoEmbedUrl(src) || ''; if (!isEmbedSrc(src)) return null; }
  else if (!SAFE_VIDEO_SRC.test(src)) return null;
  const st = (box || v).style;
  const w = parseFloat(st.width) || parseFloat(v.getAttribute('width')) || 640;
  const extra = ['float', 'display', 'margin'].map(p => st[p] && !/expression|url\(/i.test(st[p]) ? `${p.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${st[p]};` : '').join('');
  const t = d.createElement('template'); t.innerHTML = mediaHtml(isFrame ? 'iframe' : 'video', src, w, extra);
  return d.importNode(t.content.firstChild, true);
}
function sanitizeHtml(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script,style,meta,link,title,object,embed,noscript,template,svg,math,form,input,button,select,textarea,audio,canvas').forEach(n => n.remove());
  d.querySelectorAll('b[id^="docs-internal-guid"]').forEach(b => b.replaceWith(...b.childNodes));
  const cleanAttrs = e => {
    for (const a of [...e.attributes]) {
      const n = a.name.toLowerCase();
      if (n === 'href') { if (/^\s*(javascript|vbscript|data):/i.test(a.value)) e.removeAttribute(a.name); }
      else if (n === 'src') { if (!/^(data:image\/|https?:|blob:)/i.test(a.value.trim())) e.removeAttribute(a.name); }
      else if (n === 'style') {
        const keep = [];
        for (const p of STYLE_OK) { const v = e.style.getPropertyValue(p); if (v && !/expression|url\(|javascript/i.test(v)) keep.push(`${p}:${v}`); }
        if (e.tagName === 'SPAN' && e.style.fontWeight === '400' && keep.length === 1) keep.length = 0;
        if (keep.length) e.setAttribute('style', keep.join(';')); else e.removeAttribute('style');
      }
      else if (n === 'class') { const ok = a.value.split(/\s+/).filter(x => CLASS_OK.includes(x)); if (ok.length) e.setAttribute('class', ok.join(' ')); else e.removeAttribute('class'); }
      else if (['alt', 'colspan', 'rowspan', 'face', 'color', 'id'].includes(n)) { if (n === 'id' && !/^h-/.test(a.value)) e.removeAttribute(a.name); }
      else e.removeAttribute(a.name);
    }
  };
  const walk = node => {
    for (const c of [...node.childNodes]) {
      if (c.nodeType === 8) { c.remove(); continue; }
      if (c.nodeType === 3) { if (!(c.parentElement && c.parentElement.closest('pre'))) c.data = c.data.replace(/[\r\n\t ]+/g, ' '); continue; }
      if (c.nodeType !== 1) { c.remove(); continue; }
      if (c.tagName === 'VIDEO' || c.tagName === 'IFRAME' || (c.tagName === 'DIV' && c.classList.contains('media-embed'))) {
        const m = cleanMedia(c, d); if (m) c.replaceWith(m); else c.remove(); continue;
      }
      walk(c);
      const tag = c.tagName;
      if (tag.includes(':') || !ALLOWED.has(tag)) {
        if (BLOCKISH.includes(tag)) { const p = d.createElement(tag === 'FIGCAPTION' || tag === 'DT' || tag === 'DD' || tag === 'CAPTION' ? 'p' : 'div'); while (c.firstChild) p.appendChild(c.firstChild); c.replaceWith(p); }
        else c.replaceWith(...c.childNodes);
        continue;
      }
      if (/^H[56]$/.test(tag)) { const h = d.createElement('h4'); while (c.firstChild) h.appendChild(c.firstChild); c.replaceWith(h); continue; }
      cleanAttrs(c);
      if (tag === 'IMG' && !c.getAttribute('src')) c.remove();
    }
  };
  walk(d.body);
  const trimWs = parent => [...parent.childNodes].forEach(n => { if (n.nodeType === 3 && !n.data.trim()) n.remove(); });
  trimWs(d.body); d.body.querySelectorAll('ul,ol,table,tbody,thead,tr').forEach(trimWs);
  return d.body.innerHTML;
}
async function pasteFromClipboard(plain) {
  if (readOnly) return;
  try {
    if (!plain && navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const img = it.types.find(t => t.startsWith('image/'));
        if (img) { const b = await it.getType(img); restoreSel(); await insertImageFile(new File([b], 'pasted', { type: img })); return; }
        if (it.types.includes('text/html')) { const h = await (await it.getType('text/html')).text(); restoreSel(); document.execCommand('insertHTML', false, sanitizeHtml(h)); onEdit(); return; }
      }
    }
    const t = await navigator.clipboard.readText();
    restoreSel(); document.execCommand('insertText', false, t); onEdit();
  } catch { toast(`Your browser blocked clipboard access. Use ${kbd(plain ? 'Ctrl+Shift+V' : 'Ctrl+V')} instead.`, 3500); }
}

/* ================= Toolbar ================= */
const tbBtn = (cmd, title, inner, extra = '', cls = '') => `<button class="tb-btn ${cls}" data-cmd="${cmd}" title="${esc(title)}" ${extra}>${inner}</button>`;
const SEP = '<span class="tb-sep"></span>';
function buildToolbar() {
  $('#toolbar').innerHTML = [
    tbBtn('undo', `Undo (${kbd('Ctrl+Z')})`, icon('undo')),
    tbBtn('redo', `Redo (${kbd('Ctrl+Y')})`, icon('redo')),
    tbBtn('print', `Print (${kbd('Ctrl+P')})`, icon('print'), '', 'keep'),
    tbBtn('paint', 'Paint format — copy the format of the cursor position, then select text to apply it', icon('paint'), 'id="paintBtn"'),
    `<select class="tb-select keep" id="zoomSel" title="Zoom" style="width:66px">${[50, 75, 90, 100, 125, 150, 200].map(z => `<option value="${z}">${z}%</option>`).join('')}<option value="fit">Fit</option></select>`,
    SEP,
    `<select class="tb-select" id="styleSel" title="Styles" style="width:116px"><option value="normal">Normal text</option><option value="title">Title</option><option value="subtitle">Subtitle</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="h4">Heading 4</option><option value="quote">Quote</option><option value="code">Code block</option></select>`,
    SEP,
    `<select class="tb-select" id="fontSel" title="Font" style="width:118px">${FONTS.map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</select>`,
    SEP,
    `<span class="size-box">${tbBtn('sizeDown', `Decrease font size (${kbd('Ctrl+Shift+,')})`, icon('minus'))}<input id="sizeInput" title="Font size" value="11" autocomplete="off">${tbBtn('sizeUp', `Increase font size (${kbd('Ctrl+Shift+.')})`, icon('plus'))}</span>`,
    SEP,
    tbBtn('bold', `Bold (${kbd('Ctrl+B')})`, '<span class="tb-txt" style="font-weight:700">B</span>'),
    tbBtn('italic', `Italic (${kbd('Ctrl+I')})`, '<span class="tb-txt" style="font-style:italic">I</span>'),
    tbBtn('underline', `Underline (${kbd('Ctrl+U')})`, '<span class="tb-txt" style="text-decoration:underline">U</span>'),
    tbBtn('strike', `Strikethrough (${kbd('Alt+Shift+5')})`, '<span class="tb-txt" style="text-decoration:line-through">S</span>'),
    tbBtn('color', 'Text color', `<span class="tb-col"><span class="tb-txt" style="font-size:15px;font-family:var(--ui)">A</span><span class="bar" id="foreBar" style="background:${lastFore}"></span></span>`),
    tbBtn('highlight', 'Highlight color', `<span class="tb-col">${icon('highlight')}<span class="bar" id="backBar" style="background:${lastBack}"></span></span>`),
    SEP,
    tbBtn('link', `Insert link (${kbd('Ctrl+K')})`, icon('link')),
    tbBtn('comment', `Add comment (${kbd('Ctrl+Alt+M')})`, icon('addComment')),
    tbBtn('image', 'Insert image', icon('image')),
    tbBtn('video', 'Insert video', icon('video')),
    tbBtn('table', 'Insert table', icon('table')),
    SEP,
    tbBtn('alignMenu', 'Align & indent', `<span id="alignIc">${icon('alignLeft')}</span>${icon('chevronDown', 'xs')}`),
    tbBtn('spacing', 'Line & paragraph spacing', icon('spacing')),
    tbBtn('checklist', `Checklist (${kbd('Ctrl+Shift+9')})`, icon('checklist')),
    tbBtn('bullets', `Bulleted list (${kbd('Ctrl+Shift+8')})`, icon('bullets')),
    tbBtn('numbered', `Numbered list (${kbd('Ctrl+Shift+7')})`, icon('numbered')),
    tbBtn('outdent', `Decrease indent (${kbd('Ctrl+[')})`, icon('outdent')),
    tbBtn('indent', `Increase indent (${kbd('Ctrl+]')})`, icon('indent')),
    tbBtn('clear', `Clear formatting (${kbd('Ctrl+\\')})`, icon('clear')),
    '<span class="tb-spacer"></span>',
    `<select class="tb-select keep" id="modeSel" title="Mode" style="width:92px"><option value="edit">✎ Editing</option><option value="view">👁 Viewing</option></select>`,
    tbBtn('compact', `Hide the menus (${kbd('Ctrl+Shift+F')})`, icon('chevronUp'), 'id="compactBtn"', 'keep'),
  ].join('');
}
const CMD = {
  undo: () => exec('undo'), redo: () => exec('redo'), print: doPrint, paint: togglePaint,
  sizeDown: () => bumpSize(-1), sizeUp: () => bumpSize(1),
  bold: () => exec('bold'), italic: () => exec('italic'), underline: () => exec('underline'), strike: () => exec('strikeThrough'),
  color: b => colorPop(b, 'fore'), highlight: b => colorPop(b, 'back'),
  link: openLinkDialog, comment: addComment, image: () => !readOnly && $('#imageInput').click(), video: b => { if (readOnly) return; const r = b.getBoundingClientRect(); showMenu(videoMenuItems(), r.left, r.bottom + 4, 0, { anchor: b }); },
  table: b => !readOnly && popAt(b, tablePicker()),
  alignMenu: b => alignPop(b), spacing: b => spacingPop(b),
  checklist: toggleChecklist, bullets: toggleBullets, numbered: () => exec('insertOrderedList'),
  indent: () => indent(1), outdent: () => indent(-1), clear: clearFormatting,
  compact: toggleCompact,
};
function paletteNode(onPick, resetLabel) {
  const w = el('div', { class: 'palette' });
  w.innerHTML = `<button class="cp-reset"><i></i>${esc(resetLabel)}</button><div class="cp-grid">${PALETTE.map((c, i) => (i === 10 || i === 20 ? '<span class="row-gap"></span>' : '') + `<button class="sw" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div><label class="cp-custom">${icon('plus', 'sm')} Custom color…<input type="color" value="#5046e5"></label>`;
  w.addEventListener('mousedown', e => { if (!e.target.matches('input')) e.preventDefault(); });
  w.querySelector('.cp-grid').addEventListener('click', e => { const s = e.target.closest('.sw'); if (s) { closeMenus(); onPick(s.dataset.c); } });
  w.querySelector('.cp-reset').addEventListener('click', () => { closeMenus(); onPick(null); });
  w.querySelector('input').addEventListener('change', e => { closeMenus(); onPick(e.target.value); });
  return w;
}
function colorPop(btn, kind) {
  if (readOnly) return;
  popAt(btn, paletteNode(c => {
    if (kind === 'fore') { exec('foreColor', c || '#000000'); lastFore = c || '#000000'; $('#foreBar').style.background = lastFore; }
    else { exec('hiliteColor', c || 'transparent'); if (c) { lastBack = c; $('#backBar').style.background = c; } }
  }, kind === 'fore' ? 'Reset (black)' : 'None'));
}
function tablePicker() {
  const w = el('div', { class: 'tbl-pop' });
  let h = '<div class="tbl-grid">';
  for (let r = 1; r <= 10; r++) for (let c = 1; c <= 10; c++) h += `<div class="tc" data-r="${r}" data-c="${c}"></div>`;
  w.innerHTML = h + '</div><div class="tbl-label">Insert table</div>';
  const cells = $$('.tc', w), lab = $('.tbl-label', w);
  w.addEventListener('mouseover', e => {
    const t = e.target.closest('.tc'); if (!t) return;
    const R = +t.dataset.r, C = +t.dataset.c;
    cells.forEach(x => x.classList.toggle('on', +x.dataset.r <= R && +x.dataset.c <= C));
    lab.textContent = `${C} × ${R}`;
  });
  w.addEventListener('mousedown', e => e.preventDefault());
  w.addEventListener('click', e => { const t = e.target.closest('.tc'); if (!t) return; closeMenus(); insertTable(+t.dataset.r, +t.dataset.c); });
  return w;
}
function alignPop(btn) {
  if (readOnly) return;
  const w = el('div', { class: 'icon-row' });
  [['justifyLeft', 'alignLeft', 'Left align (Ctrl+Shift+L)'], ['justifyCenter', 'alignCenter', 'Center align (Ctrl+Shift+E)'], ['justifyRight', 'alignRight', 'Right align (Ctrl+Shift+R)'], ['justifyFull', 'alignJustify', 'Justify (Ctrl+Shift+J)']].forEach(([c, ic, t]) => {
    const b = el('button', { class: 'tb-btn', title: kbd(t) }, icon(ic));
    try { if (document.queryCommandState(c)) b.classList.add('on'); } catch {}
    b.onmousedown = e => e.preventDefault();
    b.onclick = () => { closeMenus(); exec(c); };
    w.appendChild(b);
  });
  w.appendChild(el('span', { class: 'tb-sep' }));
  [['outdent', 'Decrease indent', -1], ['indent', 'Increase indent', 1]].forEach(([ic, t, d]) => {
    const b = el('button', { class: 'tb-btn', title: t }, icon(ic));
    b.onmousedown = e => e.preventDefault(); b.onclick = () => { closeMenus(); indent(d); };
    w.appendChild(b);
  });
  popAt(btn, w);
}
function spacingItems() {
  const blk = savedRange && closestBlock(savedRange.startContainer);
  const curLh = blk ? blk.style.lineHeight : '';
  const opt = (label, v) => ({ label, check: () => (curLh || '1.15') === v, action: () => setLineSpacing(v) });
  return [
    opt('Single', '1'), opt('1.15', '1.15'), opt('1.5', '1.5'), opt('Double', '2'),
    { label: 'Custom spacing…', action: async () => { const v = await ask('Custom line spacing', 'Line spacing (e.g. 1.3)', curLh || '1.15', 'Apply'); if (v && !isNaN(parseFloat(v))) setLineSpacing(String(clamp(parseFloat(v), 0.5, 5))); } },
    '-',
    { label: blk && blk.style.marginTop ? 'Remove space before paragraph' : 'Add space before paragraph', action: () => toggleParaSpace('before') },
    { label: blk && blk.style.marginBottom ? 'Remove space after paragraph' : 'Add space after paragraph', action: () => toggleParaSpace('after') },
  ];
}
function spacingPop(btn) {
  if (readOnly) return;
  if (openMenus[0] && openMenus[0]._anchor === btn) { closeMenus(); return; }
  const r = btn.getBoundingClientRect();
  showMenu(spacingItems(), r.left, r.bottom + 4, 0, { anchor: btn });
}

let tbRaf = 0;
function scheduleToolbar() { cancelAnimationFrame(tbRaf); tbRaf = requestAnimationFrame(updateToolbar); }
function updateToolbar() {
  if (!cur || !rangeValid(savedRange)) return;
  const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
  const set = (cmd, on) => { const b = $(`.tb-btn[data-cmd="${cmd}"]`); b && b.classList.toggle('on', !!on); };
  set('bold', q('bold')); set('italic', q('italic')); set('underline', q('underline')); set('strike', q('strikeThrough'));
  const n = savedRange.startContainer;
  const e = n.nodeType === 1 ? n : n.parentElement; if (!e) return;
  const blk = closestBlock(e);
  const list = blk && blk.tagName === 'LI' ? blk.parentElement : null;
  set('checklist', list && list.classList.contains('checklist'));
  set('bullets', list && list.tagName === 'UL' && !list.classList.contains('checklist'));
  set('numbered', list && list.tagName === 'OL');
  const cs = getComputedStyle(e);
  let sv = 'normal';
  if (blk) {
    const t = blk.tagName;
    if (/^H[1-4]$/.test(t)) sv = t.toLowerCase();
    else if (blk.classList.contains('title')) sv = 'title';
    else if (blk.classList.contains('subtitle')) sv = 'subtitle';
    else if (t === 'PRE') sv = 'code';
    else if (t === 'BLOCKQUOTE' || blk.closest('blockquote')) sv = 'quote';
  }
  $('#styleSel').value = sv;
  const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
  const fs = $('#fontSel');
  if (fam && ![...fs.options].some(o => o.value === fam)) fs.add(new Option(fam, fam));
  fs.value = fam;
  if (document.activeElement !== $('#sizeInput')) $('#sizeInput').value = Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2;
  const al = getComputedStyle(blk || e).textAlign;
  $('#alignIc').innerHTML = icon({ center: 'alignCenter', right: 'alignRight', justify: 'alignJustify' }[al] || 'alignLeft');
  const t = savedRange.collapsed ? '' : savedRange.toString();
  $('#sbSel').textContent = t ? `${textStats(t).words.toLocaleString()} selected` : '';
  updateLinkBubble();
  const c = e.closest && e.closest('span.cmt');
  if (c && content.contains(c) && !c.classList.contains('resolved')) activateComment(c.dataset.c, false);
}

/* ================= Menubar ================= */
function viewCheck(k) { return () => !!prefs[k]; }
function mediaExport(video, selected) {
  const items = $$(video ? 'video, .media-embed iframe' : 'img',content);
  if (!items.length) return toast(video ? 'Use Insert → Video to add a video first.' : 'Use Insert → Image to add a picture first.');
  const panel = el('div',{},'<label class="field">Media<select></select></label><div class="export-preview"></div><label class="field">Export as<select></select></label><label class="field">Quality<select><option value=".98">Maximum · 98%</option><option value=".9" selected>High · 90%</option><option value=".75">Medium · 75%</option><option value=".5">Small · 50%</option></select></label><p role="status"></p>');
  const [source,format,quality] = $$('select',panel), note=$('p',panel), preview=$('.export-preview',panel);
  const ctl = new AbortController();
  items.forEach((m,i)=>source.add(new Option((i+1)+' · '+(m.alt || (m.tagName==='IFRAME'?'Embedded player':video?'Video':'Picture')+' '+(m.videoWidth||m.naturalWidth||'?')+' × '+(m.videoHeight||m.naturalHeight||'?')),i)));
  source.selectedIndex=Math.max(0,items.indexOf(selected));
  const options = video ? [['720','MP4 · HD 720p'],['1080','MP4 · Full HD 1080p'],['2160','MP4 · Ultra HD 4K (2160p)']] : [['jpeg','JPG'],['png','PNG · lossless'],['webp','WebP']];
  options.forEach(([v,t])=>format.add(new Option(t,v)));
  format.selectedIndex=video?1:0;
  const mediaId=m=>m.tagName==='VIDEO' && new URL(m.src,location.href).origin===location.origin && new URL(m.src,location.href).pathname.match(/^\/api\/media\/([a-f0-9]{24})$/i)?.[1];
  function refresh(){
    const m=items[source.selectedIndex];
    const lossless=format.value==='png';
    quality.parentNode.hidden=video||lossless;
    quality.parentNode.style.display=video||lossless?'none':'';
    const blocked=video && (!Store.remote || !mediaId(m));
    $('#saveMedia').disabled=blocked;
    note.textContent=blocked?'Conversion needs an uploaded video. Use Insert → Video → Upload from computer on the MongoDB server.':video?'The MP4 preserves proportions with padding when needed. Upscaling cannot restore missing detail.':lossless?'PNG preserves transparency at full resolution.':'Exports use the stored resolution. JPG uses a white background.';
    preview.replaceChildren();
    if(m.tagName!=='IFRAME'){
      const copy=document.createElement(video?'video':'img');
      copy.src=m.src;
      if(video) copy.controls=true;
      preview.append(copy);
    }
  }
  source.onchange=format.onchange=refresh;
  let working=false;
  modal({title:video?'Export video':'Export picture',body:panel,onClose:()=>ctl.abort(),buttons:[{label:'Cancel'},{label:'Download',primary:true,id:'saveMedia',action:async()=>{
    if(working) return false;
    working=true;
    const m=items[source.selectedIndex], type=format.value, base=fileBase(cur.title)+'-'+(source.selectedIndex+1);
    for(const c of [source,format,quality,$('#saveMedia')]) c.disabled=true;
    try {
      if(video){
        note.textContent='Converting to '+type+'p… Keep this window open.';
        const response=await fetch('/api/export/'+mediaId(m)+'/'+type,{signal:ctl.signal});
        if(!response.ok) throw Error((await response.json()).error);
        download(base+'-'+type+'p.mp4',await response.blob());
      } else {
        const pic=new Image();
        pic.crossOrigin='anonymous';
        pic.src=m.src;
        await pic.decode();
        const canvas=document.createElement('canvas');
        canvas.width=pic.naturalWidth; canvas.height=pic.naturalHeight;
        const ctx=canvas.getContext('2d');
        if(type==='jpeg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
        ctx.drawImage(pic,0,0);
        const blob=await new Promise(r=>canvas.toBlob(r,'image/'+type,Number(quality.value)));
        if(!blob || blob.type!=='image/'+type) throw Error('Unsupported format');
        if(!ctl.signal.aborted) download(base+'.'+(type==='jpeg'?'jpg':type),blob);
      }
    } catch(e) {
      if(!ctl.signal.aborted){
        note.textContent=video?e.message:'Unable to convert this image. For external images, upload a local copy first.';
        for(const c of [source,format,quality,$('#saveMedia')]) c.disabled=false;
        working=false;
      }
      return false;
    }
  }}]});
  refresh();
}

$('#traceBtn').onclick = async () => {
  const panel=el('div',{class:'flow-panel'});
  async function load(){
    panel.textContent='Reading MongoDB…';
    try{
      if(!Store.remote) throw Error('This document uses browser storage. Open the app through npm start for MongoDB.');
      await flushSave();
      if(dirty) throw Error('Document has unsaved changes. Retry after saving.');
      const r=await fetch('/api/trace/'+encodeURIComponent(cur.id),{cache:'no-store'});
      if(!r.ok) throw Error('Could not read the saved document.');
      const t=await r.json();
      panel.replaceChildren();
      const row=(title,detail)=>panel.append(el('strong',{},esc(title)),el('div',{},esc(detail)));
      row('1 · Upload → POST /api/media','Express checks the file type and size. GridFS streams uploaded bytes into '+t.db+'.media.chunks and records metadata in media.files.');
      row('2 · Autosave → PUT /api/docs/'+t.id,t.db+'.docs · _id = '+t.id+' · '+new Date(t.updated).toLocaleString()+'. The document stores media URLs. External links stay external.');
      row('3 · Read → GET /api/media/:id','GridFS reads chunks by files_id. Video seeking uses byte ranges. Exports download separately without changing the source.');
      row('Saved body · '+t.files.length+' linked uploads',t.encrypted?'Encrypted content hides its references.':'Matched by ObjectId with chunk counts from MongoDB.');
      for(const f of t.files) row(f.filename+' · '+f.type,f._id+' · '+f.length.toLocaleString()+' bytes · '+f.chunks+' chunks · '+new Date(f.uploadDate).toLocaleString());
      if(t.missing.length) row('Missing files',t.missing.join(', '));
      row('Database totals · '+t.count+' documents',t.totals.map(a=>a._id+' × '+a.files+' · '+a.bytes.toLocaleString()+' bytes').join('\n')||'No uploads yet');
    } catch(e){panel.textContent=e.message;}
    return false;
  }
  modal({title:'MongoDB data flow',width:580,body:panel,buttons:[{label:'Refresh',action:load},{label:'Done',primary:true}]});
  await load();
};

function downloadItems() {
  return [
    { label: 'Picture / Image…', icon:'image', action:()=>mediaExport(false) },
    { label: 'Video…', icon:'video', action:()=>mediaExport(true) },
    '-',
    { label: 'Microsoft Word (.docx)', action: () => exportDoc(cur, 'docx') },
    { label: 'PDF document (.pdf)', action: () => exportDoc(cur, 'pdf') },
    { label: 'Web page (.html)', action: () => exportDoc(cur, 'html') },
    { label: 'Markdown (.md)', action: () => exportDoc(cur, 'md') },
    { label: 'Plain text (.txt)', action: () => exportDoc(cur, 'txt') },
    { label: 'Word 97-2003 compatible (.doc)', action: () => exportDoc(cur, 'doc') },
    '-',
    { label: 'Folio document (.json)', action: () => exportDoc(cur, 'json') },
  ];
}
function getMenus() {
  const ro = () => readOnly;
  const M = {
    File: [
      { label: 'New document', icon: 'doc', kbd: 'Ctrl+Alt+N', action: () => createDoc('blank') },
      { label: 'New from template', icon: 'grid', sub: () => TEMPLATES.filter(t => t.id !== 'blank').map(t => ({ label: t.name, action: () => createDoc(t.id) })) },
      { label: 'Open file…', icon: 'upload', kbd: 'Ctrl+O', action: () => $('#fileInput').click() },
      { label: 'Make a copy', icon: 'copy', action: () => duplicateDoc(cur) },
      '-',
      { label: 'Download', icon: 'download', sub: downloadItems },
      { label: 'Rename', icon: 'edit', action: () => { const t = $('#docTitle'); t.focus(); t.select(); } },
      { label: 'Move to trash', icon: 'trash', action: trashCurrent },
      '-',
      { label: 'Version history', icon: 'history', sub: [
        { label: 'Name current version', action: nameVersion },
        { label: 'See version history', kbd: 'Ctrl+Alt+Shift+H', action: openHistory },
      ] },
      '-',
      { label: 'Page setup…', icon: 'doc', action: openPageSetup },
      { label: 'Print', icon: 'print', kbd: 'Ctrl+P', action: doPrint },
    ],
    Edit: [
      { label: 'Undo', icon: 'undo', kbd: 'Ctrl+Z', action: () => exec('undo'), disabled: ro },
      { label: 'Redo', icon: 'redo', kbd: 'Ctrl+Y', action: () => exec('redo'), disabled: ro },
      '-',
      { label: 'Cut', icon: 'cut', kbd: 'Ctrl+X', action: () => exec('cut'), disabled: ro },
      { label: 'Copy', icon: 'copy', kbd: 'Ctrl+C', action: () => exec('copy') },
      { label: 'Paste', icon: 'paste', kbd: 'Ctrl+V', action: () => pasteFromClipboard(false), disabled: ro },
      { label: 'Paste without formatting', kbd: 'Ctrl+Shift+V', action: () => pasteFromClipboard(true), disabled: ro },
      '-',
      { label: 'Select all', kbd: 'Ctrl+A', action: () => exec('selectAll') },
      { label: 'Delete', action: () => exec('delete'), disabled: ro },
      '-',
      { label: 'Find and replace', icon: 'search', kbd: 'Ctrl+H', action: () => openFind(true) },
    ],
    View: [
      { label: 'Mode', icon: 'eye', sub: () => [
        { label: 'Editing', check: () => !readOnly, action: () => setReadOnly(false) },
        { label: 'Viewing', check: () => readOnly, action: () => setReadOnly(true) },
      ] },
      '-',
      { label: 'Show document outline', check: viewCheck('showOutline'), action: () => toggleOutline() },
      { label: 'Show ruler', check: viewCheck('showRuler'), action: () => { prefs.showRuler = !prefs.showRuler; savePrefs(); renderRuler(); } },
      { label: 'Show header & footer', check: viewCheck('showHF'), action: () => { prefs.showHF = !prefs.showHF; savePrefs(); applyViewPrefs(); } },
      { label: 'Show comments', check: () => !$('#commentsPanel').classList.contains('hidden'), action: () => showComments() },
      '-',
      { label: 'Page format', sub: () => [
        { label: 'Pages', check: () => !cur.setup.pageless, action: () => { cur.setup.pageless = false; applySetup(); markDirty(); } },
        { label: 'Pageless', check: () => !!cur.setup.pageless, action: () => { cur.setup.pageless = true; applySetup(); markDirty(); } },
      ] },
      { label: 'Zoom', sub: () => [50, 75, 90, 100, 125, 150, 200].map(z => ({ label: z + '%', check: () => zoom === z, action: () => setZoom(z) })).concat(['-', { label: 'Fit to width', action: () => setZoom('fit') }]) },
      '-',
      { label: 'Compact mode (hide menus)', kbd: 'Ctrl+Shift+F', check: () => document.body.classList.contains('compact'), action: toggleCompact },
      { label: 'Full screen', icon: 'fullscreen', action: toggleFullscreen },
      { label: 'Dark theme', icon: 'moon', check: () => prefs.theme === 'dark', action: toggleTheme },
    ],
    Insert: [
      { label: 'Image', icon: 'image', disabled: ro, sub: [
        { label: 'Upload from computer', icon: 'upload', action: () => $('#imageInput').click() },
        { label: 'By URL…', icon: 'link', action: insertImageByUrl },
      ] },
      { label: 'Video', icon: 'video', disabled: ro, sub: videoMenuItems },
      { label: 'Table', icon: 'table', disabled: ro, sub: () => [{ custom: () => { const d = el('div', { style: 'padding:6px 12px' }); d.appendChild(tablePicker()); return d; } }] },
      { label: 'Link', icon: 'link', kbd: 'Ctrl+K', action: openLinkDialog, disabled: ro },
      { label: 'Comment', icon: 'addComment', kbd: 'Ctrl+Alt+M', action: addComment, disabled: ro },
      '-',
      { label: 'Horizontal line', icon: 'hr', action: insertHr, disabled: ro },
      { label: 'Page break', icon: 'pagebreak', kbd: 'Ctrl+Enter', action: insertPageBreak, disabled: ro },
      { label: 'Table of contents', icon: 'toc', action: insertToc, disabled: ro },
      '-',
      { label: 'Special characters…', icon: 'omega', action: () => openSpecialChars('Symbols'), disabled: ro },
      { label: 'Emoji…', action: () => openSpecialChars('Emoji'), disabled: ro },
      { label: 'Date', icon: 'calendar', action: insertDate, disabled: ro },
      '-',
      { label: 'Checklist', icon: 'checklist', action: toggleChecklist, disabled: ro },
      { label: 'Quote', icon: 'quote', action: () => applyBlockStyle('quote'), disabled: ro },
      { label: 'Code block', icon: 'code', action: () => applyBlockStyle('code'), disabled: ro },
      '-',
      { label: 'Header', action: () => { prefs.showHF = true; applyViewPrefs(); placeCaret(docHeader, false); }, disabled: ro },
      { label: 'Footer', action: () => { prefs.showHF = true; applyViewPrefs(); placeCaret(docFooter, false); }, disabled: ro },
      { label: 'Page numbers (when printing)', check: () => prefs.pageNumbers, action: () => { prefs.pageNumbers = !prefs.pageNumbers; savePrefs(); updatePrintStyle(); toast(prefs.pageNumbers ? 'Page numbers will appear on printed pages' : 'Page numbers turned off'); } },
    ],
    Format: [
      { label: 'Text', icon: 'bold', disabled: ro, sub: [
        { label: 'Bold', kbd: 'Ctrl+B', action: () => exec('bold') },
        { label: 'Italic', kbd: 'Ctrl+I', action: () => exec('italic') },
        { label: 'Underline', kbd: 'Ctrl+U', action: () => exec('underline') },
        { label: 'Strikethrough', kbd: 'Alt+Shift+5', action: () => exec('strikeThrough') },
        { label: 'Superscript', kbd: 'Ctrl+.', action: () => exec('superscript') },
        { label: 'Subscript', kbd: 'Ctrl+,', action: () => exec('subscript') },
        '-',
        { label: 'Size', sub: [
          { label: 'Increase font size', kbd: 'Ctrl+Shift+.', action: () => bumpSize(1) },
          { label: 'Decrease font size', kbd: 'Ctrl+Shift+,', action: () => bumpSize(-1) },
        ] },
        { label: 'Capitalization', sub: [
          { label: 'lowercase', action: () => changeCase('lower') },
          { label: 'UPPERCASE', action: () => changeCase('upper') },
          { label: 'Title Case', action: () => changeCase('title') },
          { label: 'Sentence case', action: () => changeCase('sentence') },
        ] },
      ] },
      { label: 'Paragraph styles', icon: 'text', disabled: ro, sub: [
        { label: 'Normal text', kbd: 'Ctrl+Alt+0', action: () => applyBlockStyle('normal') },
        { label: 'Title', action: () => applyBlockStyle('title'), style: 'font-size:18px' },
        { label: 'Subtitle', action: () => applyBlockStyle('subtitle'), style: 'color:var(--muted)' },
        { label: 'Heading 1', kbd: 'Ctrl+Alt+1', action: () => applyBlockStyle('h1'), style: 'font-size:17px' },
        { label: 'Heading 2', kbd: 'Ctrl+Alt+2', action: () => applyBlockStyle('h2'), style: 'font-size:15.5px' },
        { label: 'Heading 3', kbd: 'Ctrl+Alt+3', action: () => applyBlockStyle('h3'), style: 'font-size:14.5px' },
        { label: 'Heading 4', kbd: 'Ctrl+Alt+4', action: () => applyBlockStyle('h4') },
        { label: 'Quote', action: () => applyBlockStyle('quote') },
        { label: 'Code block', action: () => applyBlockStyle('code'), style: 'font-family:Consolas,monospace' },
      ] },
      { label: 'Align & indent', icon: 'alignLeft', disabled: ro, sub: [
        { label: 'Left', icon: 'alignLeft', kbd: 'Ctrl+Shift+L', action: () => exec('justifyLeft') },
        { label: 'Center', icon: 'alignCenter', kbd: 'Ctrl+Shift+E', action: () => exec('justifyCenter') },
        { label: 'Right', icon: 'alignRight', kbd: 'Ctrl+Shift+R', action: () => exec('justifyRight') },
        { label: 'Justified', icon: 'alignJustify', kbd: 'Ctrl+Shift+J', action: () => exec('justifyFull') },
        '-',
        { label: 'Increase indent', icon: 'indent', kbd: 'Ctrl+]', action: () => indent(1) },
        { label: 'Decrease indent', icon: 'outdent', kbd: 'Ctrl+[', action: () => indent(-1) },
      ] },
      { label: 'Line & paragraph spacing', icon: 'spacing', disabled: ro, sub: spacingItems },
      { label: 'Columns', icon: 'columns', disabled: ro, sub: () => [1, 2, 3].map(n => ({ label: n === 1 ? 'One column' : n === 2 ? 'Two columns' : 'Three columns', check: () => (cur.setup.columns || 1) === n, action: () => setColumns(n) })) },
      { label: 'Bullets & numbering', icon: 'bullets', disabled: ro, sub: [
        { label: 'Bulleted list', sub: [
          { label: '●  Disc', action: () => setListStyle('disc') },
          { label: '○  Circle', action: () => setListStyle('circle') },
          { label: '■  Square', action: () => setListStyle('square') },
        ] },
        { label: 'Numbered list', sub: [
          { label: '1. 2. 3.', action: () => setListStyle('decimal') },
          { label: 'a. b. c.', action: () => setListStyle('lower-alpha') },
          { label: 'A. B. C.', action: () => setListStyle('upper-alpha') },
          { label: 'i. ii. iii.', action: () => setListStyle('lower-roman') },
          { label: 'I. II. III.', action: () => setListStyle('upper-roman') },
        ] },
        { label: 'Checklist', action: toggleChecklist },
      ] },
      '-',
      { label: 'Table', icon: 'table', disabled: () => readOnly || !currentCell(), sub: tableItems },
      '-',
      { label: 'Clear formatting', icon: 'clear', kbd: 'Ctrl+\\', action: clearFormatting, disabled: ro },
    ],
    Tools: [
      { label: 'Word count', kbd: 'Ctrl+Shift+C', action: openWordCount },
      { label: 'Find and replace', icon: 'search', kbd: 'Ctrl+H', action: () => openFind(true) },
      '-',
      { label: 'Spell check', check: () => prefs.spellcheck, action: () => { prefs.spellcheck = !prefs.spellcheck; savePrefs(); applyViewPrefs(); } },
      { label: 'Automatic formatting (Markdown)', check: () => prefs.autoformat, action: () => { prefs.autoformat = !prefs.autoformat; savePrefs(); } },
      { label: 'Automatic substitutions', check: () => prefs.autoreplace, action: () => { prefs.autoreplace = !prefs.autoreplace; savePrefs(); } },
      '-',
      { label: 'Preferences…', icon: 'settings', action: openPreferences },
    ],
    Help: [
      { label: 'Keyboard shortcuts', icon: 'keyboard', kbd: 'Ctrl+/', action: openShortcuts },
      { label: 'About Folio Docs', icon: 'info', action: openAbout },
    ],
  };
  if (H.menus) H.menus(M);
  return M;
}
function buildMenubar() {
  const mb = $('#menubar');
  mb.innerHTML = Object.keys(getMenus()).map(k => `<button class="mtop" data-m="${k}">${k}</button>`).join('');
  const open = b => {
    $$('.mtop.open').forEach(x => x.classList.remove('open'));
    const r = b.getBoundingClientRect();
    showMenu(getMenus()[b.dataset.m], r.left, r.bottom + 2, 0, { anchor: b });
    b.classList.add('open');
  };
  mb.addEventListener('mousedown', e => {
    const b = e.target.closest('.mtop'); if (!b) return;
    e.preventDefault();
    if (b.classList.contains('open')) closeMenus(); else open(b);
  });
  mb.addEventListener('mouseover', e => {
    const b = e.target.closest('.mtop');
    if (b && !b.classList.contains('open') && $('.mtop.open')) open(b);
  });
}

/* ================= Edit lifecycle ================= */
const refreshLight = debounce(() => { updateCounts(); updateGuides(); }, 220);
const refreshHeavy = debounce(() => { updateOutline(); refreshTocs(); if (!$('#commentsPanel').classList.contains('hidden')) renderComments(); }, 700);
function ensureNotEmpty() {
  if (!content.firstElementChild || content.innerHTML === '<br>') {
    content.innerHTML = '<p><br></p>';
    placeCaret(content.firstElementChild, true);
  }
}
function onEdit() {
  if (!cur || readOnly) return;
  ensureNotEmpty();
  markDirty();
  refreshLight(); refreshHeavy();
  if (selectedImg) positionImageOverlay();
  if (findOpen() && $('#findInput').value) refreshFindSoon();
  if (H.edit) H.edit();
}
function setStatus(kind) {
  const s = $('#saveStatus');
  if (kind === 'saving') s.innerHTML = `${icon('sync')} Saving…`;
  else if (kind === 'error') s.innerHTML = `<span style="color:var(--danger);display:inline-flex;gap:4px;align-items:center">${icon('warn')} Not saved</span>`;
  else s.innerHTML = `${icon('saved')} ${Store.remote ? 'Saved to MongoDB' : 'Saved to this device'}`;
  s.title = cur ? 'Last edit: ' + new Date(cur.updated).toLocaleString() : '';
}
let revision=0;
function markDirty() {
  if (!cur) return;
  revision++; dirty = true; setStatus('saving');
  clearTimeout(saveTimer); saveTimer = setTimeout(save, 700);
}
function cleanHtml(root) {
  const c = root.cloneNode(true);
  c.querySelectorAll('span.cmt.on').forEach(s => s.classList.remove('on'));
  if (H.clean) H.clean(c);
  c.querySelectorAll('[class=""]').forEach(s => s.removeAttribute('class'));
  return c.innerHTML;
}
function snapshotInto(d) {
  d.html = cleanHtml(content);
  d.header = docHeader.innerHTML;
  d.footer = docFooter.innerHTML;
  d.title = $('#docTitle').value.trim() || 'Untitled document';
  d.updated = Date.now();
}
function maybeAutoVersion(d) {
  const last = d.versions[d.versions.length - 1];
  if (!last || (Date.now() - last.t > 10 * 60 * 1000 && last.html !== d.html)) {
    d.versions.push({ id: uid(), t: Date.now(), title: d.title, html: d.html, header: d.header, footer: d.footer, auto: true });
    const autos = d.versions.filter(v => v.auto);
    if (autos.length > 40) d.versions.splice(d.versions.indexOf(autos[0]), 1);
  }
}
async function save() {
  clearTimeout(saveTimer);
  if (!cur || !dirty) return;
  const d = cur, savingRevision=revision;
  snapshotInto(d); maybeAutoVersion(d);
  try { await Store.put(d); if (d === cur && revision===savingRevision) { dirty = false; setStatus('saved'); } }
  catch (e) { console.error(e); setStatus('error'); toast(Store.remote ? 'Could not save to the server: ' + e.message : 'Could not save — browser storage may be full. Try removing large images, videos or old documents.', 5000); }
}
async function flushSave() { if (dirty) await save(); }

/* ================= Page setup / ruler / guides / zoom ================= */
function pageDims(s) { const p = PAPER[s.paper] || PAPER.letter; return s.orientation === 'landscape' ? { w: p.h, h: p.w } : { w: p.w, h: p.h }; }
function defaultSetup() {
  return Object.assign({ paper: 'letter', orientation: 'portrait', margins: { t: 1, r: 1, b: 1, l: 1 }, color: '#ffffff', font: prefs.defaultFont, fontSize: prefs.defaultSize, columns: 1, pageless: false },
    prefs.defaultSetup ? JSON.parse(JSON.stringify(prefs.defaultSetup)) : {});
}
function applySetup() {
  if (!cur) return;
  const s = cur.setup, ps = pageEl.style, { w, h } = pageDims(s);
  document.body.classList.toggle('pageless', !!s.pageless);
  if (s.pageless) {
    ps.setProperty('--pw', '960px'); ps.setProperty('--ph', 'calc(100vh - 190px)');
    ['--mt', '--mb'].forEach(k => ps.setProperty(k, '56px')); ['--ml', '--mr'].forEach(k => ps.setProperty(k, '72px'));
  } else {
    ps.setProperty('--pw', w + 'in'); ps.setProperty('--ph', h + 'in');
    ps.setProperty('--mt', s.margins.t + 'in'); ps.setProperty('--mr', s.margins.r + 'in');
    ps.setProperty('--mb', s.margins.b + 'in'); ps.setProperty('--ml', s.margins.l + 'in');
  }
  ps.setProperty('--page-color', s.color || '#fff');
  content.style.fontFamily = s.font || 'Arial';
  content.style.fontSize = (s.fontSize || 11) + 'pt';
  content.classList.remove('cols-2', 'cols-3');
  if (s.columns > 1) content.classList.add('cols-' + s.columns);
  updatePrintStyle(); renderRuler(); updateGuides();
}
function cssStr(t) { return '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ') + '"'; }
function updatePrintStyle() {
  if (!cur) return;
  const s = cur.setup, { w, h } = pageDims(s), m = s.margins;
  const hdr = prefs.showHF ? docHeader.innerText.trim() : '', ftr = prefs.showHF ? docFooter.innerText.trim() : '';
  const box = 'font:10pt Arial,sans-serif;color:#444;white-space:pre';
  $('#printStyle').textContent = `@page{size:${w}in ${h}in;margin:${m.t}in ${m.r}in ${m.b}in ${m.l}in;` +
    (hdr ? `@top-left{content:${cssStr(hdr)};${box};vertical-align:bottom;padding-bottom:12px}` : '') +
    (ftr ? `@bottom-left{content:${cssStr(ftr)};${box};vertical-align:top;padding-top:12px}` : '') +
    (prefs.pageNumbers ? `@bottom-right{content:counter(page);${box};vertical-align:top;padding-top:12px}` : '') +
    `}@media print{.page{background:${s.color || '#fff'} !important}}`;
}
function renderRuler() {
  const r = $('#ruler');
  if (!cur || !prefs.showRuler || cur.setup.pageless) { r.classList.add('hidden'); return; }
  r.classList.remove('hidden');
  const s = cur.setup, { w } = pageDims(s), W = Math.round(w * 96);
  const ml = s.margins.l * 96, mr = W - s.margins.r * 96;
  let svg = `<svg width="${W}" height="22"><rect class="r-bg" x="0" y="3" width="${W}" height="18" rx="2"/><rect class="r-in" x="${ml}" y="3" width="${Math.max(0, mr - ml)}" height="18"/>`;
  const startK = Math.ceil(-ml / 12), endK = Math.floor((W - ml) / 12);
  for (let k = startK; k <= endK; k++) {
    const x = Math.round(ml + k * 12) + 0.5;
    if (k % 8 === 0) { if (k !== 0) svg += `<text x="${x}" y="15.5">${Math.abs(k / 8)}</text>`; }
    else { const len = k % 4 === 0 ? 7 : 3; svg += `<line x1="${x}" x2="${x}" y1="${12 - len / 2}" y2="${12 + len / 2}"/>`; }
  }
  svg += '</svg>';
  const tri = '<svg viewBox="0 0 14 12"><path d="M1 1h12L7 11z" fill="currentColor"/></svg>';
  r.style.width = W + 'px';
  r.innerHTML = svg + `<div class="r-handle" data-side="l" style="left:${ml}px" title="Left margin">${tri}</div><div class="r-handle" data-side="r" style="left:${mr}px" title="Right margin">${tri}</div>`;
}
$('#ruler').addEventListener('mousedown', e => {
  const h = e.target.closest('.r-handle'); if (!h || !cur || readOnly) return;
  e.preventDefault();
  const s = cur.setup, { w } = pageDims(s), W = w * 96, side = h.dataset.side;
  const ruler = $('#ruler');
  const tip = el('div', { class: 'r-tip' }); ruler.appendChild(tip);
  const move = ev => {
    const rect = ruler.getBoundingClientRect(), scale = rect.width / W;
    const x = clamp((ev.clientX - rect.left) / scale, 0, W);
    let inch = Math.round((side === 'l' ? x : W - x) / 96 * 16) / 16;
    const other = side === 'l' ? s.margins.r : s.margins.l;
    inch = clamp(inch, 0, w - other - 1);
    if (side === 'l') s.margins.l = inch; else s.margins.r = inch;
    applySetup();
    const t = el('div', { class: 'r-tip' }); t.textContent = `${side === 'l' ? 'Left' : 'Right'} margin: ${inch.toFixed(2)}"`;
    t.style.left = (side === 'l' ? inch * 96 : W - inch * 96) + 'px';
    $('#ruler').appendChild(t);
  };
  const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); $$('.r-tip').forEach(t => t.remove()); markDirty(); };
  document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
});
/* Screen-only pagination. Keep layout hints outside the editable HTML and undo stack. */
const pagination = el('style',{media:'screen'});
document.head.append(pagination);
const reflowMedia=debounce(()=>{updateGuides();positionImageOverlay();},80);
content.addEventListener('load',reflowMedia,true);
content.addEventListener('loadedmetadata',reflowMedia,true);
document.fonts?.addEventListener('loadingdone',reflowMedia);
function updateGuides() {
  if(!cur || !pageEl.offsetWidth) return;
  const g=$('#pageGuides'), s=cur.setup;
  pagination.textContent='';
  pageEl.style.minHeight='';
  g.replaceChildren();
  pageCount=1;
  if(s.pageless){$('#sbPages').textContent='Pageless';return;}
  const gap=26, ph=pageDims(s).h*96, top=s.margins.t*96, bottom=s.margins.b*96;
  const room=Math.max(80,ph-top-bottom), stride=ph+gap;
  const origin=content.getBoundingClientRect().top, scale=zoom/100;
  const sheet=pagination.sheet;
  let start=0;
  function next(extra=0){
    start+=stride+extra;
    pageCount++;
    const band=el('div',{class:'sheet-gap','aria-hidden':'true'});
    band.style.top=(start-gap)+'px';
    band.style.height=gap+'px';
    g.append(band);
  }
  if(s.columns>1){
    // Balanced newspaper columns share one sheet. Avoid cutting across independent lines.
    pageEl.style.minHeight=Math.max(ph,pageEl.offsetHeight)+'px';
  } else {
    function* blocks(){
      let i=0;
      for(const node of content.children){
        const selector='#content>:nth-child('+(++i)+')';
        if(node.matches('ul,ol')){
          let j=0;
          for(const li of node.children) yield [li,selector+'>:nth-child('+(++j)+')'];
        } else yield [node,selector];
      }
    }
    for(const [block,selector] of blocks()){
      const r=block.getBoundingClientRect();
      let y=(r.top-origin)/scale, h=r.height/scale;
      if(block.matches('hr.pb')){
        next(Math.max(0,y-start-room));
        sheet.insertRule(selector+'{height:'+Math.max(0,start-y)+'px!important}',sheet.cssRules.length);
        continue;
      }
      if(y+h<=start+room+.2) continue;
      // A full-width exclusion at each boundary lets a single long paragraph wrap
      // across sheets without splitting any text nodes or moving the caret.
      if(block.matches('p,div') && !block.querySelector('img,video,iframe,table,div,ul,ol') && h>room*.35 && getComputedStyle(block).display==='block'){
        const points=['0 0'];
        let idx=-1;
        let end=y+h;
        while(end>start+room+.2){
          const cut=Math.max(0,start+room-y);
          const resume=start+stride-y;
          if(resume<=cut) break;
          points.push('0 '+cut+'px','100% '+cut+'px','100% '+resume+'px','0 '+resume+'px');
          if(idx!==-1) sheet.deleteRule(idx);
          idx=sheet.insertRule(selector+'::before{content:"";float:left;width:100%;height:'+resume+'px;shape-outside:polygon('+points.join(',')+');pointer-events:none}',sheet.cssRules.length);
          end=y+block.getBoundingClientRect().height/scale;
          next();
        }
        continue;
      }
      if(y>start+1){
        next(Math.max(0,y-start-room));
        const margin=parseFloat(getComputedStyle(block).marginTop)||0;
        sheet.insertRule(selector+'{margin-top:'+Math.max(0,start-y+margin)+'px!important}',sheet.cssRules.length);
        const actual=(block.getBoundingClientRect().top-origin)/scale;
        if(actual<start-0.5) sheet.cssRules[sheet.cssRules.length-1].style.setProperty('margin-top',Math.max(0,start-y+margin+start-actual)+'px','important');
      }
    }
    pageEl.style.minHeight=(start+ph)+'px';
  }
  if(document.activeElement===content && getSelection().isCollapsed && getSelection().rangeCount){
    const caret=getSelection().getRangeAt(0).getBoundingClientRect(), view=canvas.getBoundingClientRect();
    if(caret.height && caret.bottom>view.bottom && caret.bottom<view.bottom+(gap+top+bottom+60)*scale) canvas.scrollTop+=caret.bottom-view.bottom+36;
  }
  $('#sbPages').textContent=pageCount+' page'+(pageCount===1?'':'s');
}
function setZoom(z) {
  if (z === 'fit') {
    const pw = cur && cur.setup.pageless ? 960 : pageDims(cur ? cur.setup : defaultSetup()).w * 96;
    z = clamp(Math.floor((canvas.clientWidth - 150) / pw * 100), 25, 300);
  }
  zoom = clamp(Math.round(z), 25, 300);
  zoomer.style.zoom = zoom / 100;
  prefs.zoom = zoom; savePrefs();
  const zs = $('#zoomSel');
  if (zs) { if (![...zs.options].some(o => o.value === String(zoom))) { $$('option.tmp', zs).forEach(o => o.remove()); const o = new Option(zoom + '%', zoom); o.className = 'tmp'; zs.add(o, zs.options.length - 1); } zs.value = String(zoom); }
  $('#sbZoom').textContent = zoom + '%';
  positionImageOverlay(); updateLinkBubble();
}

/* ================= Outline, counts, TOC ================= */
let outlineHeads = [];
function updateOutline() {
  outlineHeads = $$('h1,h2,h3,h4,p.title', content).filter(h => h.textContent.trim());
  const list = $('#outlineList');
  if (!outlineHeads.length) { list.innerHTML = '<div class="ol-empty">Headings you add to the document will appear here.<br><br>Tip: type <b>#</b> + space for Heading 1.</div>'; return; }
  list.innerHTML = outlineHeads.map((h, i) => {
    const lvl = h.classList.contains('title') ? 0 : +h.tagName[1];
    return `<div class="ol-item lvl-${lvl}" data-i="${i}" title="${esc(h.textContent)}">${esc(h.textContent)}</div>`;
  }).join('');
  highlightOutline();
}
function highlightOutline() {
  if (!outlineHeads.length) return;
  const top = canvas.getBoundingClientRect().top + 60;
  let idx = 0;
  outlineHeads.forEach((h, i) => { if (h.getBoundingClientRect().top <= top) idx = i; });
  $$('.ol-item').forEach((x, i) => x.classList.toggle('on', i === idx));
}
$('#outlineList').addEventListener('click', e => {
  const it = e.target.closest('.ol-item'); if (!it) return;
  const h = outlineHeads[+it.dataset.i]; if (!h) return;
  h.scrollIntoView({ behavior: 'smooth', block: 'start' });
  placeCaret(h, true);
});
function textStats(t) {
  t = t.replace(/​/g, '');
  const words = (t.match(/[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu) || []).length;
  return { words, chars: t.replace(/\n/g, '').length, charsNoSpace: t.replace(/\s/g, '').length };
}
function updateCounts() {
  if (!cur) return;
  const st = textStats(content.innerText);
  $('#sbWords').textContent = `${st.words.toLocaleString()} word${st.words === 1 ? '' : 's'}`;
}
function tocInner() {
  const seen = new Set();
  const hs = $$('h1,h2,h3,h4', content).filter(h => h.textContent.trim() && !h.closest('.toc'));
  hs.forEach(h => { if (!h.id || seen.has(h.id)) h.id = 'h-' + uid(); seen.add(h.id); });
  return '<div class="toc-head">Table of contents</div>' + (hs.length
    ? hs.map(h => `<p class="toc-${h.tagName.toLowerCase()}"><a href="#${h.id}">${esc(h.textContent)}</a></p>`).join('')
    : '<p class="toc-empty">Add headings (Format › Paragraph styles) and they will appear here.</p>');
}
function refreshTocs() { $$('.toc', content).forEach(t => { t.setAttribute('contenteditable', 'false'); const f = tocInner(); if (t.innerHTML !== f) t.innerHTML = f; }); }
function insertToc() {
  if (readOnly) return;
  exec('insertHTML', `<div class="toc" contenteditable="false">${tocInner()}</div><p><br></p>`);
  refreshTocs();
}

/* ================= Find & replace ================= */
const findState = { matches: [], idx: -1 };
const findOpen = () => !$('#findPanel').classList.contains('hidden');
const hasHighlights = () => typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
function openFind(withReplace) {
  const p = $('#findPanel'); p.classList.remove('hidden');
  $('#replaceRow').classList.toggle('hidden', !withReplace && $('#replaceRow').classList.contains('hidden'));
  if (withReplace) $('#replaceRow').classList.remove('hidden');
  $('#findToggleReplace').textContent = $('#replaceRow').classList.contains('hidden') ? 'Replace…' : 'Hide replace';
  const sel = savedRange && !savedRange.collapsed ? savedRange.toString() : '';
  if (sel && sel.length < 80 && !sel.includes('\n')) $('#findInput').value = sel;
  $('#findInput').focus(); $('#findInput').select();
  runFind();
}
function closeFind() {
  $('#findPanel').classList.add('hidden');
  if (hasHighlights()) { CSS.highlights.delete('find-all'); CSS.highlights.delete('find-cur'); }
  const m = findState.matches[findState.idx];
  if (m && rangeValid(m)) { savedRange = m.cloneRange(); restoreSel(); } else content.focus({ preventScroll: true });
  findState.matches = []; findState.idx = -1;
}
function locate(map, pos, isEnd) {
  for (const [t, off] of map) {
    const len = t.data.length;
    if (isEnd ? (pos > off && pos <= off + len) : (pos >= off && pos < off + len)) return [t, pos - off];
  }
  const [t] = map[map.length - 1]; return [t, t.data.length];
}
function searchRanges(q, mc, whole) {
  const groups = new Map();
  const w = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.parentElement && n.parentElement.closest('.toc')) continue;
    const b = closestBlock(n) || content;
    if (!groups.has(b)) groups.set(b, []);
    groups.get(b).push(n);
  }
  const needle = mc ? q : q.toLowerCase(), out = [];
  const isWord = c => !!c && /[\p{L}\p{N}_]/u.test(c);
  for (const nodes of groups.values()) {
    let text = ''; const map = [];
    for (const t of nodes) { map.push([t, text.length]); text += t.data; }
    const hay = mc ? text : text.toLowerCase();
    let i = 0;
    while ((i = hay.indexOf(needle, i)) !== -1) {
      if (!whole || (!isWord(text[i - 1]) && !isWord(text[i + needle.length]))) {
        const r = document.createRange();
        const [sn, so] = locate(map, i, false), [en, eo] = locate(map, i + needle.length, true);
        r.setStart(sn, so); r.setEnd(en, eo); out.push(r);
      }
      i += needle.length || 1;
    }
  }
  return out;
}
function runFind(keepIdx) {
  const q = $('#findInput').value;
  findState.matches = q ? searchRanges(q, $('#findCase').checked, $('#findWord').checked) : [];
  if (!findState.matches.length) findState.idx = -1;
  else if (keepIdx && findState.idx >= 0) findState.idx = Math.min(findState.idx, findState.matches.length - 1);
  else {
    findState.idx = 0;
    if (savedRange && content.contains(savedRange.startContainer)) {
      const i = findState.matches.findIndex(m => m.compareBoundaryPoints(Range.START_TO_START, savedRange) >= 0);
      if (i >= 0) findState.idx = i;
    }
  }
  paintFind();
}
const refreshFindSoon = debounce(() => runFind(true), 300);
function paintFind() {
  const { matches, idx } = findState;
  $('#findCount').textContent = $('#findInput').value ? (matches.length ? `${idx + 1} of ${matches.length}` : '0 results') : '';
  if (hasHighlights()) {
    CSS.highlights.set('find-all', new Highlight(...matches));
    if (matches[idx]) CSS.highlights.set('find-cur', new Highlight(matches[idx])); else CSS.highlights.delete('find-cur');
  }
  const m = matches[idx];
  if (m) {
    const r = m.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    if (r.top < cr.top + 60 || r.bottom > cr.bottom - 40) canvas.scrollTop += r.top - cr.top - cr.height / 3;
    if (!hasHighlights()) { const s = getSelection(); s.removeAllRanges(); s.addRange(m); }
  }
}
function findStep(d) {
  if (!findState.matches.length) { runFind(); return; }
  findState.idx = (findState.idx + d + findState.matches.length) % findState.matches.length;
  paintFind();
}
function replaceOne() {
  if (readOnly) return;
  const m = findState.matches[findState.idx]; if (!m) return;
  content.focus({ preventScroll: true });
  const s = getSelection(); s.removeAllRanges(); s.addRange(m);
  document.execCommand('insertText', false, $('#replaceInput').value);
  onEdit(); runFind(true);
  $('#replaceInput').focus();
}
function replaceAll() {
  if (readOnly) return;
  const ms = findState.matches; if (!ms.length) return;
  const n = ms.length, rep = $('#replaceInput').value;
  content.focus({ preventScroll: true });
  const s = getSelection();
  for (let i = ms.length - 1; i >= 0; i--) { s.removeAllRanges(); s.addRange(ms[i]); document.execCommand('insertText', false, rep); }
  onEdit(); runFind();
  toast(`Replaced ${n} occurrence${n === 1 ? '' : 's'}`);
}
$('#findInput').addEventListener('input', () => runFind());
$('#findInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { e.preventDefault(); closeFind(); } });
$('#replaceInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(); } if (e.key === 'Escape') { e.preventDefault(); closeFind(); } });
$('#findCase').addEventListener('change', () => runFind());
$('#findWord').addEventListener('change', () => runFind());
$('#findNext').onclick = () => findStep(1);
$('#findPrev').onclick = () => findStep(-1);
$('#findClose').onclick = closeFind;
$('#replaceOne').onclick = replaceOne;
$('#replaceAll').onclick = replaceAll;
$('#findToggleReplace').onclick = () => {
  const rr = $('#replaceRow'); rr.classList.toggle('hidden');
  $('#findToggleReplace').textContent = rr.classList.contains('hidden') ? 'Replace…' : 'Hide replace';
  if (!rr.classList.contains('hidden')) $('#replaceInput').focus();
};

/* ================= Comments ================= */
const AV_COLORS = ['#5046e5', '#0d9488', '#c2410c', '#be185d', '#4d7c0f', '#7c3aed', '#0369a1', '#b45309'];
const colorFor = name => { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return AV_COLORS[h % AV_COLORS.length]; };
function showComments(force) {
  const p = $('#commentsPanel');
  const show = force === undefined ? p.classList.contains('hidden') : force;
  p.classList.toggle('hidden', !show);
  prefs.showComments = show; savePrefs();
  if (show) renderComments();
  setTimeout(() => { positionImageOverlay(); updateGuides(); }, 0);
}
function addComment() {
  if (readOnly || !cur) return;
  restoreSel();
  const s = getSelection();
  if (!s.rangeCount || s.isCollapsed || !content.contains(s.anchorNode)) { toast('Select some text in the document to comment on it'); return; }
  const id = uid(), quote = s.toString().replace(/\s+/g, ' ').slice(0, 160);
  const mark = '#__cmt_' + id;
  document.execCommand('createLink', false, mark);
  const anchors = $$(`a[href="${mark}"]`, content);
  if (!anchors.length) { toast('Could not add a comment here'); return; }
  anchors.forEach(a => { const sp = document.createElement('span'); sp.className = 'cmt'; sp.dataset.c = id; while (a.firstChild) sp.appendChild(a.firstChild); a.replaceWith(sp); });
  cur.comments.push({ id, author: prefs.author || 'You', t: Date.now(), text: '', quote, replies: [], resolved: false, draft: true });
  activeComment = id;
  showComments(true);
  markHighlight(id);
  setTimeout(() => { const ta = $(`.ccard[data-id="${id}"] textarea`); ta && ta.focus(); }, 30);
}
function unwrapComment(id) { $$(`span.cmt[data-c="${id}"]`, content).forEach(s => s.replaceWith(...s.childNodes)); content.normalize(); }
function markHighlight(id) {
  $$('span.cmt.on', content).forEach(s => s.classList.remove('on'));
  if (id) $$(`span.cmt[data-c="${id}"]`, content).forEach(s => s.classList.add('on'));
}
function activateComment(id, scrollDoc) {
  if (activeComment === id) return;
  activeComment = id;
  markHighlight(id);
  const p = $('#commentsPanel');
  if (!p.classList.contains('hidden')) {
    renderComments();
    const card = $(`.ccard[data-id="${id}"]`); card && card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (scrollDoc) { const a = $(`span.cmt[data-c="${id}"]`, content); a && a.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
function renderComments() {
  if (!cur) return;
  const p = $('#commentsPanel');
  const order = new Map();
  $$('span.cmt', content).forEach((s, i) => { if (!order.has(s.dataset.c)) order.set(s.dataset.c, i); });
  const open = cur.comments.filter(c => !c.resolved && !c.draft).length;
  $('#commentsBtn').dataset.count = open || '';
  if (p.classList.contains('hidden')) return;
  const list = cur.comments.filter(c => showResolved || !c.resolved)
    .sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || a.t - b.t);
  const av = (n, sm) => `<span class="avatar${sm ? ' sm' : ''}" style="background:${colorFor(n)}">${esc((n || '?').trim()[0]?.toUpperCase() || '?')}</span>`;
  const card = c => {
    const on = c.id === activeComment, orphan = !order.has(c.id);
    return `<div class="ccard${on ? ' on' : ''}${c.resolved ? ' resolved' : ''}" data-id="${c.id}">
      <div class="cc-top">${av(c.author)}<div><div class="cc-name">${esc(c.author)}</div><div class="cc-time">${fmtDate(c.t, true)}</div></div>
        <div class="cc-actions">${c.draft || readOnly ? '' : (c.resolved
          ? `<button class="icon-btn sm" data-ca="reopen" title="Re-open">${icon('restore', 'sm')}</button>`
          : `<button class="icon-btn sm" data-ca="resolve" title="Mark as resolved">${icon('check', 'sm')}</button>`) + `<button class="icon-btn sm" data-ca="delete" title="Delete">${icon('trash', 'sm')}</button>`}</div></div>
      ${orphan && !c.draft ? `<div class="cc-quote orphan">Original text was deleted</div>` : c.quote ? `<div class="cc-quote" title="${esc(c.quote)}">${esc(c.quote)}</div>` : ''}
      ${c.draft
        ? `<textarea class="cc-input" placeholder="Add a comment… (${kbd('Ctrl+Enter')} to post)" data-role="new"></textarea><div class="cc-btns"><button class="btn sm text" data-ca="cancel">Cancel</button><button class="btn sm primary" data-ca="post">Comment</button></div>`
        : `<div class="cc-text">${esc(c.text)}</div>${c.replies.map(r => `<div class="cc-reply"><div class="cc-rhead">${av(r.author, true)}<b>${esc(r.author)}</b><span class="cc-time">${fmtDate(r.t, true)}</span></div><div class="cc-text">${esc(r.text)}</div></div>`).join('')}
           ${on && !c.resolved && !readOnly ? `<textarea class="cc-input" placeholder="Reply…" data-role="reply"></textarea><div class="cc-btns hidden"><button class="btn sm text" data-ca="cancelReply">Cancel</button><button class="btn sm primary" data-ca="reply">Reply</button></div>` : ''}`}
    </div>`;
  };
  p.innerHTML = `<div class="cp-head"><span>Comments</span><label class="cp-res"><input type="checkbox" id="showRes" ${showResolved ? 'checked' : ''}> Show resolved</label><button class="icon-btn sm" data-ca="close" title="Close">${icon('close', 'sm')}</button></div>
    <div class="cp-list">${list.length ? list.map(card).join('') : `<div class="cp-empty">${icon('comment')}<p>No comments yet.</p><p>Select text and click ${icon('addComment', 'xs')} or press <kbd>${esc(kbd('Ctrl+Alt+M'))}</kbd>.</p></div>`}</div>`;
}
$('#commentsPanel').addEventListener('change', e => { if (e.target.id === 'showRes') { showResolved = e.target.checked; renderComments(); } });
$('#commentsPanel').addEventListener('focusin', e => { if (e.target.dataset.role === 'reply') e.target.nextElementSibling?.classList.remove('hidden'); });
$('#commentsPanel').addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.matches('textarea')) {
    e.preventDefault();
    const btn = e.target.closest('.ccard').querySelector('[data-ca="post"],[data-ca="reply"]'); btn && btn.click();
  }
});
$('#commentsPanel').addEventListener('click', e => {
  const act = e.target.closest('[data-ca]');
  const cardEl = e.target.closest('.ccard');
  if (act && act.dataset.ca === 'close') { showComments(false); return; }
  if (!cardEl) return;
  const c = cur.comments.find(x => x.id === cardEl.dataset.id); if (!c) return;
  if (!act) { if (activeComment !== c.id) activateComment(c.id, true); return; }
  const k = act.dataset.ca;
  if (k === 'post') {
    const t = $('textarea', cardEl).value.trim(); if (!t) return;
    c.text = t; c.draft = false; c.t = Date.now();
  } else if (k === 'cancel') {
    unwrapComment(c.id); cur.comments = cur.comments.filter(x => x !== c); activeComment = null;
  } else if (k === 'reply') {
    const t = $('textarea', cardEl).value.trim(); if (!t) return;
    c.replies.push({ author: prefs.author || 'You', text: t, t: Date.now() });
  } else if (k === 'cancelReply') {
    $('textarea', cardEl).value = ''; act.parentElement.classList.add('hidden'); return;
  } else if (k === 'resolve') {
    c.resolved = true; $$(`span.cmt[data-c="${c.id}"]`, content).forEach(s => s.classList.add('resolved')); activeComment = null; markHighlight(null);
    toast('Comment resolved');
  } else if (k === 'reopen') {
    c.resolved = false; $$(`span.cmt[data-c="${c.id}"]`, content).forEach(s => s.classList.remove('resolved'));
  } else if (k === 'delete') {
    unwrapComment(c.id); cur.comments = cur.comments.filter(x => x !== c); activeComment = null;
  }
  markDirty(); renderComments();
});

/* ================= Version history ================= */
async function nameVersion() {
  await flushSave(); dirty = true; snapshotInto(cur);
  const name = await ask('Name current version', 'Version name', new Date().toLocaleString(), 'Save');
  if (!name) return;
  cur.versions.push({ id: uid(), t: Date.now(), title: cur.title, html: cur.html, header: cur.header, footer: cur.footer, name: name.trim() });
  dirty = true; await save();
  toast('Version saved');
}
async function openHistory() {
  if (!cur) return;
  dirty = true; await save();
  const vs = [{ id: 'current', t: cur.updated, title: cur.title, html: cur.html, header: cur.header, footer: cur.footer, name: 'Current version' }, ...[...cur.versions].reverse()];
  let sel = vs[0];
  const body = el('div', { class: 'hist' });
  body.innerHTML = `<div class="hist-prev"><div class="hist-page doc"></div></div><div class="hist-list"></div>`;
  const prev = $('.hist-page', body), list = $('.hist-list', body);
  prev.style.fontFamily = cur.setup.font; prev.style.fontSize = cur.setup.fontSize + 'pt';
  const render = () => {
    list.innerHTML = vs.map(v => `<div class="hv${v === sel ? ' on' : ''}" data-id="${v.id}"><div class="hv-t">${esc(new Date(v.t).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</div>${v.name ? `<div class="hv-name">${esc(v.name)}</div>` : ''}<div class="hv-n">${esc(v.title)} · ${textStats(htmlToText(v.html)).words} words${v.auto ? ' · auto-saved' : ''}</div></div>`).join('') || '';
    prev.innerHTML = sel.html;
    $('#histRestore') && ($('#histRestore').disabled = sel.id === 'current');
    $('#histDelete') && ($('#histDelete').disabled = sel.id === 'current');
  };
  list.addEventListener('click', e => { const it = e.target.closest('.hv'); if (!it) return; sel = vs.find(v => v.id === it.dataset.id); render(); });
  modal({
    title: 'Version history', body, width: 1000,
    buttons: [
      { label: 'Delete version', id: 'histDelete', left: true, text: true, action: async () => {
        if (sel.id === 'current') return false;
        cur.versions = cur.versions.filter(v => v.id !== sel.id);
        vs.splice(vs.indexOf(sel), 1); sel = vs[0]; dirty = true; await save(); render(); return false;
      } },
      { label: 'Close', text: true },
      { label: 'Restore this version', id: 'histRestore', primary: true, action: async () => {
        if (sel.id === 'current') return false;
        cur.versions.push({ id: uid(), t: Date.now(), title: cur.title, html: cur.html, header: cur.header, footer: cur.footer, name: 'Before restore' });
        content.innerHTML = sel.html; docHeader.innerHTML = sel.header || ''; docFooter.innerHTML = sel.footer || '';
        $('#docTitle').value = sel.title;
        normalizeContent(); dirty = true; await save(); refreshAll();
        toast('Version restored');
      } },
    ],
  });
  render();
}

/* ================= Dialogs ================= */
function openPageSetup() {
  const s = cur.setup;
  const m = modal({
    title: 'Page setup', width: 480,
    body: `<div class="section-label">Format</div>
      <div class="radio-row"><label><input type="radio" name="fmt" value="pages" ${!s.pageless ? 'checked' : ''}> Pages</label><label><input type="radio" name="fmt" value="pageless" ${s.pageless ? 'checked' : ''}> Pageless</label></div>
      <div class="section-label">Orientation</div>
      <div class="radio-row"><label><input type="radio" name="ori" value="portrait" ${s.orientation !== 'landscape' ? 'checked' : ''}> Portrait</label><label><input type="radio" name="ori" value="landscape" ${s.orientation === 'landscape' ? 'checked' : ''}> Landscape</label></div>
      <div class="grid2">
        <label class="field"><span>Paper size</span><select id="psPaper">${Object.entries(PAPER).map(([k, p]) => `<option value="${k}" ${s.paper === k ? 'selected' : ''}>${p.name}</option>`).join('')}</select></label>
        <label class="field"><span>Page color</span><input type="color" id="psColor" value="${s.color || '#ffffff'}" style="height:38px;width:100%;border:1px solid var(--border);border-radius:6px;background:none;padding:2px"></label>
      </div>
      <div class="section-label">Margins (inches)</div>
      <div class="grid4">${['t', 'b', 'l', 'r'].map(k => `<label class="field"><span>${{ t: 'Top', b: 'Bottom', l: 'Left', r: 'Right' }[k]}</span><input type="number" step="0.05" min="0" max="4" id="psM${k}" value="${s.margins[k]}"></label>`).join('')}</div>
      <div class="grid2">
        <label class="field"><span>Default font</span><select id="psFont">${FONTS.map(f => `<option ${f === s.font ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
        <label class="field"><span>Default size (pt)</span><input type="number" min="6" max="72" step="0.5" id="psSize" value="${s.fontSize}"></label>
      </div>`,
    buttons: [
      { label: 'Set as default', left: true, text: true, action: mm => { const ns = read(mm); prefs.defaultSetup = ns; prefs.defaultFont = ns.font; prefs.defaultSize = ns.fontSize; savePrefs(); toast('Saved as default for new documents'); return false; } },
      { label: 'Cancel', text: true },
      { label: 'OK', primary: true, action: mm => { cur.setup = Object.assign(cur.setup, read(mm)); applySetup(); markDirty(); } },
    ],
  });
  function read(mm) {
    const num = (id, d) => { const v = parseFloat($(id, mm).value); return isNaN(v) ? d : clamp(v, 0, 4); };
    return {
      pageless: $('input[name=fmt]:checked', mm).value === 'pageless',
      orientation: $('input[name=ori]:checked', mm).value,
      paper: $('#psPaper', mm).value, color: $('#psColor', mm).value,
      margins: { t: num('#psMt', 1), b: num('#psMb', 1), l: num('#psMl', 1), r: num('#psMr', 1) },
      font: $('#psFont', mm).value, fontSize: clamp(parseFloat($('#psSize', mm).value) || 11, 6, 72),
      columns: cur.setup.columns || 1,
    };
  }
  return m;
}
function openWordCount() {
  const all = textStats(content.innerText);
  const selT = savedRange && !savedRange.collapsed && content.contains(savedRange.startContainer) ? savedRange.toString() : '';
  const sel = selT ? textStats(selT) : null;
  const row = (l, a, b) => `<tr><td>${l}</td>${sel ? `<td style="text-align:right;color:var(--muted)">${b.toLocaleString()}</td>` : ''}<td>${a.toLocaleString()}</td></tr>`;
  const paras = $$(BLOCK_SEL, content).filter(b => b.textContent.trim() && !b.querySelector(BLOCK_SEL)).length;
  modal({
    title: 'Word count', width: 400,
    body: `<table class="stats-table">${sel ? '<tr><td></td><td style="text-align:right;color:var(--muted);font-weight:500">Selection</td><td style="color:var(--muted);font-weight:500">Document</td></tr>' : ''}
      ${row('Pages', pageCount, '–')}${row('Words', all.words, sel?.words)}${row('Characters', all.chars, sel?.chars)}${row('Characters excluding spaces', all.charsNoSpace, sel?.charsNoSpace)}
      <tr><td>Paragraphs</td>${sel ? '<td></td>' : ''}<td>${paras.toLocaleString()}</td></tr>
      <tr><td>Reading time</td>${sel ? '<td></td>' : ''}<td>${Math.max(1, Math.round(all.words / 230))} min</td></tr></table>`,
    buttons: [{ label: 'OK', primary: true }],
  });
}
function openSpecialChars(tab) {
  let curTab = tab || 'Symbols';
  const body = el('div');
  body.innerHTML = `<div class="sc-tabs">${Object.keys(SPECIAL).map(k => `<button class="tab" data-t="${k}">${k}</button>`).join('')}</div><div class="sc-grid"></div><p class="muted" style="font-size:12px;margin:10px 0 0">Click a character to insert it at the cursor. The dialog stays open so you can add more.</p>`;
  const grid = $('.sc-grid', body);
  const render = () => {
    $$('.tab', body).forEach(t => t.classList.toggle('on', t.dataset.t === curTab));
    grid.innerHTML = SPECIAL[curTab].split(' ').map(ch => `<button title="${esc(ch)} U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}">${esc(ch)}</button>`).join('');
  };
  body.addEventListener('click', e => {
    const t = e.target.closest('.tab'); if (t) { curTab = t.dataset.t; render(); return; }
    const b = e.target.closest('.sc-grid button'); if (b) { exec('insertText', b.textContent); }
  });
  render();
  modal({ title: 'Special characters', body, width: 520, buttons: [{ label: 'Done', primary: true }] });
}
function openShortcuts() {
  const groups = {
    'Common actions': [['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Y'], ['Find', 'Ctrl+F'], ['Find and replace', 'Ctrl+H'], ['Print', 'Ctrl+P'], ['Open file', 'Ctrl+O'], ['New document', 'Ctrl+Alt+N'], ['Paste without formatting', 'Ctrl+Shift+V'], ['Version history', 'Ctrl+Alt+Shift+H'], ['Word count', 'Ctrl+Shift+C'], ['Hide menus', 'Ctrl+Shift+F'], ['Keyboard shortcuts', 'Ctrl+/']],
    'Text formatting': [['Bold', 'Ctrl+B'], ['Italic', 'Ctrl+I'], ['Underline', 'Ctrl+U'], ['Strikethrough', 'Alt+Shift+5'], ['Superscript', 'Ctrl+.'], ['Subscript', 'Ctrl+,'], ['Increase font size', 'Ctrl+Shift+.'], ['Decrease font size', 'Ctrl+Shift+,'], ['Clear formatting', 'Ctrl+\\'], ['Insert link', 'Ctrl+K']],
    'Paragraph formatting': [['Normal text', 'Ctrl+Alt+0'], ['Heading 1 – 4', 'Ctrl+Alt+1…4'], ['Left / center / right / justify', 'Ctrl+Shift+L / E / R / J'], ['Numbered list', 'Ctrl+Shift+7'], ['Bulleted list', 'Ctrl+Shift+8'], ['Checklist', 'Ctrl+Shift+9'], ['Increase / decrease indent', 'Ctrl+] / Ctrl+['], ['Page break', 'Ctrl+Enter'], ['Add comment', 'Ctrl+Alt+M']],
    'Markdown shortcuts (type then space)': [['Heading 1 / 2 / 3', '# / ## / ###'], ['Bulleted list', '- or *'], ['Numbered list', '1.'], ['Checklist', '[ ]'], ['Quote', '>'], ['Code block', '```'], ['Arrows, dashes, ©, ™ …', '->  --  (c)  (tm)']],
  };
  modal({
    title: 'Keyboard shortcuts', width: 620,
    body: Object.entries(groups).map(([g, rows]) => `<h4 style="margin:14px 0 4px;font-size:13px;color:var(--accent)">${g}</h4><table class="kbd-table">${rows.map(([a, k]) => `<tr><td>${a}</td><td>${k.split(' ').map(p => /^[\/…]+$/.test(p) || p === 'or' ? ` ${p} ` : `<kbd>${esc(kbd(p))}</kbd>`).join('')}</td></tr>`).join('')}</table>`).join(''),
    buttons: [{ label: 'Close', primary: true }],
  });
}
function openPreferences() {
  modal({
    title: 'Preferences', width: 460,
    body: `<label class="field"><span>Your name (shown on comments)</span><input type="text" id="pfName" value="${esc(prefs.author)}"></label>
      <label class="check"><input type="checkbox" id="pfAuto" ${prefs.autoformat ? 'checked' : ''}> Automatically detect lists and headings (Markdown shortcuts)</label>
      <label class="check"><input type="checkbox" id="pfRep" ${prefs.autoreplace ? 'checked' : ''}> Automatic substitutions (→, —, ©, ½ …)</label>
      <label class="check"><input type="checkbox" id="pfSpell" ${prefs.spellcheck ? 'checked' : ''}> Underline spelling mistakes</label>
      <label class="check"><input type="checkbox" id="pfNum" ${prefs.pageNumbers ? 'checked' : ''}> Print page numbers</label>
      <label class="check"><input type="checkbox" id="pfDark" ${prefs.theme === 'dark' ? 'checked' : ''}> Dark theme</label>`,
    buttons: [{ label: 'Cancel', text: true }, { label: 'Save', primary: true, action: m => {
      prefs.author = $('#pfName', m).value.trim() || 'You';
      prefs.autoformat = $('#pfAuto', m).checked; prefs.autoreplace = $('#pfRep', m).checked;
      prefs.spellcheck = $('#pfSpell', m).checked; prefs.pageNumbers = $('#pfNum', m).checked;
      prefs.theme = $('#pfDark', m).checked ? 'dark' : 'light';
      savePrefs(); applyViewPrefs(); updatePrintStyle(); toast('Preferences saved');
    } }],
  });
}
function openAbout() {
  modal({
    title: 'About Folio Docs', width: 440,
    body: `<div style="display:flex;gap:14px;align-items:center;margin-bottom:12px"><span style="width:52px;height:52px;display:block">${LOGO()}</span><div><div style="font-size:18px;font-weight:600">Folio Docs</div><div class="muted">Offline word processor · v1.0</div></div></div>
      <p style="line-height:1.6;color:var(--muted);margin:0">A complete document editor that runs entirely in your browser — no account, no internet, no servers. Documents are saved automatically to this device (IndexedDB). Use <b>Download</b> to export to Word, PDF, HTML, Markdown or text, and <b>Export backup</b> on the home screen to move everything to another computer.</p>`,
    buttons: [{ label: 'Close', primary: true }],
  });
}

/* ================= View toggles ================= */
function applyViewPrefs() {
  document.body.classList.toggle('dark', prefs.theme === 'dark');
  document.body.classList.toggle('hide-hf', !prefs.showHF);
  $('#outline').classList.toggle('hidden', !prefs.showOutline);
  $('#outlineOpen').classList.toggle('hidden', prefs.showOutline);
  content.spellcheck = prefs.spellcheck;
  $('#themeBtn').innerHTML = icon(prefs.theme === 'dark' ? 'sun' : 'moon');
  updatePrintStyle();
}
function toggleOutline(force) { prefs.showOutline = force === undefined ? !prefs.showOutline : force; savePrefs(); applyViewPrefs(); }
function toggleTheme() { prefs.theme = prefs.theme === 'dark' ? 'light' : 'dark'; savePrefs(); applyViewPrefs(); }
function toggleCompact() {
  document.body.classList.toggle('compact');
  $('#compactBtn').innerHTML = icon(document.body.classList.contains('compact') ? 'chevronDown' : 'chevronUp');
  $('#compactBtn').title = document.body.classList.contains('compact') ? 'Show the menus' : 'Hide the menus';
  setTimeout(positionImageOverlay, 0);
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available'));
}
function setReadOnly(v) {
  readOnly = v;
  editables.forEach(e => { e.contentEditable = v ? 'false' : 'true'; });
  $('#toolbar').classList.toggle('ro', v);
  $('#modeSel').value = v ? 'view' : 'edit';
  $('#sbMode').textContent = v ? 'Viewing — read only' : '';
  if (v) hideImageOverlay();
  if (findOpen()) runFind(true);
  renderComments();
}
function doPrint() {
  if (!cur) return;
  updatePrintStyle(); closeMenus(); hideImageOverlay();
  setTimeout(() => window.print(), 50);
}

/* ================= Markdown / HTML conversions ================= */
function htmlToText(html) { const d = new DOMParser().parseFromString(html || '', 'text/html'); return (d.body.textContent || '').replace(/​/g, ''); }
function textToHtml(t) { return t.replace(/\r\n?/g, '\n').split('\n').map(l => `<p>${esc(l) || '<br>'}</p>`).join('') || '<p><br></p>'; }
function htmlToMd(root) {
  const lines = [];
  const inl = n => {
    if (n.nodeType === 3) return n.data.replace(/​/g, '');
    if (n.nodeType !== 1) return '';
    const t = n.tagName, st = n.style || {};
    if (n.classList && n.classList.contains('math') && n.dataset.tex) return '$' + n.dataset.tex + '$';
    if (t === 'SUP' && n.classList.contains('fn-ref')) return '[^' + n.textContent + ']';
    if (t === 'BR') return '  \n';
    if (t === 'IMG') return `![${n.getAttribute('alt') || ''}](${n.getAttribute('src') || ''})`;
    if (t === 'VIDEO' || t === 'IFRAME') { const v = n.getAttribute('src') || ''; return /^data:/.test(v) ? '[Video]' : `[▶ Video](${v})`; }
    let inner = [...n.childNodes].map(inl).join('');
    if (!inner.trim()) return inner;
    const wrap = (m) => { const lead = inner.match(/^\s*/)[0], trail = inner.match(/\s*$/)[0]; return lead + m + inner.trim() + m + trail; };
    if (t === 'CODE') return '`' + inner + '`';
    if (t === 'A' && n.getAttribute('href') && !n.getAttribute('href').startsWith('#')) inner = `[${inner}](${n.getAttribute('href')})`;
    if (t === 'B' || t === 'STRONG' || st.fontWeight === 'bold' || parseInt(st.fontWeight) >= 600) inner = wrap('**');
    if (t === 'I' || t === 'EM' || st.fontStyle === 'italic') inner = wrap('*');
    if (t === 'S' || t === 'STRIKE' || t === 'DEL' || (st.textDecoration || '').includes('line-through')) inner = wrap('~~');
    return inner;
  };
  const isBlock = n => n.nodeType === 1 && /^(P|DIV|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|HR)$/.test(n.tagName);
  const list = (ul, depth) => {
    let i = 1;
    for (const li of ul.children) {
      if (li.tagName !== 'LI') { if (/^(UL|OL)$/.test(li.tagName)) list(li, depth + 1); continue; }
      const clone = li.cloneNode(true); clone.querySelectorAll('ul,ol').forEach(x => x.remove());
      const marker = ul.classList.contains('checklist') ? (li.classList.contains('checked') ? '- [x]' : '- [ ]') : ul.tagName === 'OL' ? `${i++}.` : '-';
      lines.push('    '.repeat(depth) + marker + ' ' + inl(clone).trim());
      [...li.children].filter(x => /^(UL|OL)$/.test(x.tagName)).forEach(x => list(x, depth + 1));
    }
  };
  const walk = n => {
    let buf = '';
    const flush = () => { if (buf.trim()) lines.push(buf.trim(), ''); buf = ''; };
    for (const c of n.childNodes) {
      if (!isBlock(c)) { buf += inl(c); continue; }
      flush();
      const t = c.tagName;
      if (/^H[1-6]$/.test(t)) lines.push('#'.repeat(+t[1]) + ' ' + inl(c).trim(), '');
      else if (t === 'P' || t === 'DIV') {
        if (c.classList.contains('toc')) continue;
        if ([...c.children].some(isBlock)) { walk(c); continue; }
        const txt = inl(c).trim();
        lines.push(c.classList.contains('title') ? '# ' + txt : c.classList.contains('subtitle') ? '_' + txt + '_' : txt, '');
      }
      else if (t === 'UL' || t === 'OL') { list(c, 0); lines.push(''); }
      else if (t === 'BLOCKQUOTE') { lines.push(inl(c).trim().split('\n').map(l => '> ' + l).join('\n'), ''); }
      else if (t === 'PRE') lines.push('```\n' + c.textContent + '\n```', '');
      else if (t === 'HR') lines.push('---', '');
      else if (t === 'TABLE') {
        const rows = [...c.rows].map(r => '| ' + [...r.cells].map(td => inl(td).trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ') + ' |');
        if (rows.length) { const cols = c.rows[0].cells.length; rows.splice(1, 0, '|' + ' --- |'.repeat(cols)); lines.push(...rows, ''); }
      }
      else if (t === 'LI') lines.push('- ' + inl(c).trim());
    }
    flush();
  };
  walk(root);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
function mdInline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/__([^_]+)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${esc(codes[+i])}</code>`);
}
function mdToHtml(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let html = '', i = 0;
  const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const buildList = items => {
    let h = ''; const stack = [];
    for (const it of items) {
      let task = null, text = it.text;
      const tm = text.match(/^\[( |x|X)\]\s+(.*)$/);
      if (tm) { task = tm[1] !== ' '; text = tm[2]; }
      const tag = it.ord ? 'ol' : 'ul';
      while (stack.length && it.ind < stack[stack.length - 1].ind) h += `</li></${stack.pop().tag}>`;
      if (!stack.length || it.ind > stack[stack.length - 1].ind) { h += `<${tag}${task !== null ? ' class="checklist"' : ''}>`; stack.push({ ind: it.ind, tag }); }
      else h += '</li>';
      h += `<li${task ? ' class="checked"' : ''}>${mdInline(text)}`;
    }
    while (stack.length) h += `</li></${stack.pop().tag}>`;
    return h;
  };
  while (i < lines.length) {
    const l = lines[i]; let m;
    if (/^```/.test(l)) { const code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; html += `<pre>${esc(code.join('\n'))}</pre>`; continue; }
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { const lv = Math.min(m[1].length, 4); html += `<h${lv}>${mdInline(m[2])}</h${lv}>`; i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { html += '<hr>'; i++; continue; }
    if (/^>\s?/.test(l)) { const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); html += `<blockquote>${q.map(mdInline).join('<br>')}</blockquote>`; continue; }
    if (LIST.test(l)) {
      const items = [];
      while (i < lines.length && LIST.test(lines[i])) { const mm = lines[i].match(LIST); items.push({ ind: mm[1].replace(/\t/g, '    ').length, ord: /\d/.test(mm[2]), text: mm[3] }); i++; }
      html += buildList(items); continue;
    }
    if (/^\|.*\|\s*$/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) { const r = lines[i++]; if (/^\|(\s*:?-+:?\s*\|)+\s*$/.test(r)) continue; rows.push(r.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))); }
      if (rows.length) html += '<table class="doc-table"><tbody>' + rows.map((r, ri) => '<tr>' + r.map(c => `<td>${ri === 0 ? '<b>' + mdInline(c) + '</b>' : mdInline(c) || '<br>'}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const para = [l]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\|)/.test(lines[i]) && !LIST.test(lines[i])) para.push(lines[i++]);
    html += `<p>${para.map(mdInline).join(' ').replace(/ {2,}$/gm, '<br>')}</p>`;
  }
  return html || '<p><br></p>';
}

/* ================= DOCX (Word) import / export ================= */
const DOCX = (() => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
  const enc = new TextEncoder();
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zip(files) {
    const parts = [], central = []; let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  async function unzip(buf) {
    const dv = new DataView(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not a valid .docx file');
    const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    const files = {}, dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
      p += 46 + nlen + xlen + clen;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      files[name] = { method, raw: new Uint8Array(buf, start, csize) };
    }
    return {
      async bytes(n) {
        const f = files[n]; if (!f) return null;
        if (f.method === 0) return f.raw;
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read compressed .docx files');
        const out = await new Response(new Blob([f.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        return new Uint8Array(out);
      },
      async text(n) { const b = await this.bytes(n); return b ? dec.decode(b) : null; },
    };
  }
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const ctx2d = document.createElement('canvas').getContext('2d');
  function hex(c) {
    if (!c || /^(transparent|inherit|initial|unset|currentcolor)$/i.test(c)) return null;
    ctx2d.fillStyle = '#000'; ctx2d.fillStyle = c;
    const v = ctx2d.fillStyle;
    if (v[0] === '#') return v.slice(1).toUpperCase();
    const m = v.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(',').map(parseFloat); if (p[3] === 0) return null;
    return p.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function halfPts(v) {
    if (!v) return null; const n = parseFloat(v); if (isNaN(n)) return null;
    if (/px$/.test(v)) return Math.round(n * 1.5);
    if (/pt$/.test(v)) return Math.round(n * 2);
    if (/em$/.test(v)) return Math.round(n * 22);
    return null;
  }
  function twips(v) {
    if (!v) return null; const n = parseFloat(v); if (isNaN(n)) return null;
    if (/pt$/.test(v)) return Math.round(n * 20); if (/px$/.test(v)) return Math.round(n * 15);
    if (/in$/.test(v)) return Math.round(n * 1440); if (/cm$/.test(v)) return Math.round(n * 567);
    return null;
  }
  const firstFont = f => f.split(',')[0].replace(/["']/g, '').trim();
  const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'SECTION', 'ARTICLE']);

  async function build(d, root) {
    const rels = [], media = [], nums = [];
    let rid = 10, imgN = 0;
    const addRel = (type, target, ext) => { const id = 'rId' + (rid++); rels.push({ id, type, target, ext }); return id; };

    const rPr = f => {
      let p = '';
      if (f.font) p += `<w:rFonts w:ascii="${x(f.font)}" w:hAnsi="${x(f.font)}" w:cs="${x(f.font)}"/>`;
      if (f.b) p += '<w:b/>'; if (f.i) p += '<w:i/>'; if (f.s) p += '<w:strike/>';
      if (f.color) p += `<w:color w:val="${f.color}"/>`;
      if (f.sz) p += `<w:sz w:val="${f.sz}"/><w:szCs w:val="${f.sz}"/>`;
      if (f.u) p += '<w:u w:val="single"/>';
      if (f.bg) p += `<w:shd w:val="clear" w:color="auto" w:fill="${f.bg}"/>`;
      if (f.va) p += `<w:vertAlign w:val="${f.va}"/>`;
      return p ? `<w:rPr>${p}</w:rPr>` : '';
    };
    const textRuns = (t, f) => {
      let out = '';
      t.split('\t').forEach((s, i) => {
        if (i) out += `<w:r>${rPr(f)}<w:tab/></w:r>`;
        if (s) out += `<w:r>${rPr(f)}<w:t xml:space="preserve">${x(s)}</w:t></w:r>`;
      });
      return out;
    };
    function imageRun(img) {
      let src = img.getAttribute('src') || '';
      let m = src.match(/^data:image\/(png|jpe?g|gif|bmp);base64,(.*)$/);
      if (!m && img.naturalWidth) {
        try { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); src = c.toDataURL('image/png'); m = src.match(/^data:image\/(png);base64,(.*)$/); } catch { return ''; }
      }
      if (!m) return '';
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const bin = atob(m[2]); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      imgN++;
      const name = `image${imgN}.${ext}`;
      media.push({ name: 'word/media/' + name, data: bytes });
      const id = addRel(R + '/image', 'media/' + name);
      const nw = img.naturalWidth || 300, nh = img.naturalHeight || 200;
      let w = parseFloat(img.style.width) || img.width || nw;
      let h = img.height && img.width ? img.height * (w / img.width) : w * nh / nw;
      const maxW = 6.5 * 96; if (w > maxW) { h = h * maxW / w; w = maxW; }
      const cx = Math.round(w * 9525), cy = Math.round(h * 9525);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${imgN}" name="Picture ${imgN}" descr="${x(img.getAttribute('alt') || '')}"/><a:graphic xmlns:a="${A}"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${imgN}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
    function inlineRuns(nodes, f) {
      let out = '';
      for (const c of nodes) {
        if (c.nodeType === 3) { const t = c.data.replace(/​/g, '').replace(/\n/g, ' '); if (t) out += textRuns(t, f); continue; }
        if (c.nodeType !== 1) continue;
        const t = c.tagName;
        if (t === 'BR') { out += '<w:r><w:br/></w:r>'; continue; }
        if (t === 'IMG') { out += imageRun(c); continue; }
        if (t === 'VIDEO' || t === 'IFRAME') { const v = c.getAttribute('src') || ''; out += textRuns(/^data:/.test(v) ? '▶ [Video]' : '▶ Video: ' + v, f); continue; }
        if (t === 'UL' || t === 'OL' || t === 'TABLE') continue;
        const g = { ...f }, st = c.style;
        if (t === 'B' || t === 'STRONG') g.b = true;
        if (t === 'I' || t === 'EM') g.i = true;
        if (t === 'U' || t === 'INS') g.u = true;
        if (t === 'S' || t === 'STRIKE' || t === 'DEL') g.s = true;
        if (t === 'SUP') g.va = 'superscript';
        if (t === 'SUB') g.va = 'subscript';
        if (t === 'CODE') g.font = 'Courier New';
        if (t === 'MARK') g.bg = 'FFFF00';
        if (t === 'FONT') { if (c.getAttribute('face')) g.font = firstFont(c.getAttribute('face')); if (c.getAttribute('color')) g.color = hex(c.getAttribute('color')) || g.color; }
        if (st) {
          if (st.fontWeight) g.b = st.fontWeight === 'bold' || parseInt(st.fontWeight) >= 600;
          if (st.fontStyle) g.i = st.fontStyle === 'italic';
          const td = st.textDecorationLine || st.textDecoration || '';
          if (td.includes('underline')) g.u = true;
          if (td.includes('line-through')) g.s = true;
          if (st.color) g.color = hex(st.color) || g.color;
          if (st.backgroundColor) g.bg = hex(st.backgroundColor) || g.bg;
          if (st.fontSize) g.sz = halfPts(st.fontSize) || g.sz;
          if (st.fontFamily) g.font = firstFont(st.fontFamily);
          if (st.verticalAlign === 'super') g.va = 'superscript';
          if (st.verticalAlign === 'sub') g.va = 'subscript';
        }
        const href = t === 'A' ? c.getAttribute('href') : null;
        if (href && !href.startsWith('#')) {
          const id = addRel(R + '/hyperlink', href, true);
          out += `<w:hyperlink r:id="${id}">${inlineRuns([...c.childNodes], { ...g, color: g.color || '1155CC', u: true })}</w:hyperlink>`;
          continue;
        }
        out += inlineRuns([...c.childNodes], g);
      }
      return out;
    }
    const pPr = o => {
      let p = '';
      if (o.style) p += `<w:pStyle w:val="${o.style}"/>`;
      if (o.numId != null) p += `<w:numPr><w:ilvl w:val="${o.ilvl || 0}"/><w:numId w:val="${o.numId}"/></w:numPr>`;
      if (o.border) p += '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="9AA0A6"/></w:pBdr>';
      if (o.line || o.before != null || o.after != null) p += `<w:spacing${o.before != null ? ` w:before="${o.before}"` : ''}${o.after != null ? ` w:after="${o.after}"` : ''}${o.line ? ` w:line="${Math.round(o.line * 240)}" w:lineRule="auto"` : ''}/>`;
      if (o.ind) p += `<w:ind w:left="${o.ind}"/>`;
      if (o.align) p += `<w:jc w:val="${o.align}"/>`;
      return p ? `<w:pPr>${p}</w:pPr>` : '';
    };
    const blockOpts = n => {
      const st = n.style, o = {};
      const a = st.textAlign || n.getAttribute('align');
      if (a) o.align = { left: 'left', center: 'center', right: 'right', justify: 'both', start: 'left', end: 'right' }[a];
      if (st.lineHeight && /^[\d.]+$/.test(st.lineHeight)) o.line = parseFloat(st.lineHeight);
      if (st.marginLeft) o.ind = twips(st.marginLeft);
      if (st.marginTop) o.before = twips(st.marginTop);
      if (st.marginBottom) o.after = twips(st.marginBottom);
      return o;
    };
    const para = (nodes, o, f = {}) => `<w:p>${pPr(o)}${inlineRuns(nodes, f)}</w:p>`;
    const hasBlockChild = n => [...n.children].some(c => BLOCKS.has(c.tagName));
    function list(ul, out, depth) {
      const check = ul.classList.contains('checklist');
      let numId = null;
      if (!check) { numId = nums.length + 1; nums.push({ id: numId, ordered: ul.tagName === 'OL', fmt: ul.style.listStyleType }); }
      for (const li of ul.children) {
        if (li.tagName !== 'LI') { if (/^(UL|OL)$/.test(li.tagName)) list(li, out, depth + 1); continue; }
        const inl = [], sub = [];
        for (const c of li.childNodes) {
          if (c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName)) sub.push(c);
          else if (c.nodeType === 1 && /^(P|DIV)$/.test(c.tagName)) inl.push(...c.childNodes);
          else inl.push(c);
        }
        const done = check && li.classList.contains('checked');
        const o = blockOpts(li); o.style = 'ListParagraph';
        if (check) o.ind = 360 * (depth + 1); else { o.numId = numId; o.ilvl = Math.min(depth, 8); }
        out.push(`<w:p>${pPr(o)}${check ? `<w:r><w:t xml:space="preserve">${done ? '☑' : '☐'} </w:t></w:r>` : ''}${inlineRuns(inl, done ? { s: true, color: '80868B' } : {})}</w:p>`);
        sub.forEach(s => list(s, out, depth + 1));
      }
    }
    function table(tb) {
      const rows = [...tb.rows]; if (!rows.length) return '';
      const cols = Math.max(1, ...rows.map(r => [...r.cells].reduce((a, c) => a + (c.colSpan || 1), 0)));
      const total = 9360, cw = Math.floor(total / cols);
      const bc = tb.classList.contains('borderless') ? 'none' : 'single';
      let s = `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="${bc}" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${cw}"/>`.repeat(cols)}</w:tblGrid>`;
      for (const r of rows) {
        s += '<w:tr>'; let used = 0;
        for (const c of r.cells) {
          const span = c.colSpan || 1; used += span;
          const inner = []; blocks(c, inner);
          if (!inner.length || !/<w:p[ >]|<w:p\/>/.test(inner[inner.length - 1])) inner.push('<w:p/>');
          const bg = hex(c.style.backgroundColor);
          s += `<w:tc><w:tcPr><w:tcW w:w="${cw * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${bg}"/>` : ''}</w:tcPr>${inner.join('')}</w:tc>`;
        }
        for (; used < cols; used++) s += `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
        s += '</w:tr>';
      }
      return s + '</w:tbl>';
    }
    function blocks(parent, out) {
      let buf = [];
      const flush = () => { if (buf.some(n => n.nodeType !== 3 || n.data.trim())) out.push(para(buf, {})); buf = []; };
      for (const n of [...parent.childNodes]) {
        if (n.nodeType === 3 || (n.nodeType === 1 && !BLOCKS.has(n.tagName))) { buf.push(n); continue; }
        if (n.nodeType !== 1) continue;
        flush();
        const t = n.tagName, o = blockOpts(n);
        if (/^H[1-6]$/.test(t)) { o.style = 'Heading' + Math.min(+t[1], 4); out.push(para([...n.childNodes], o)); }
        else if (t === 'P' || t === 'DIV' || t === 'SECTION' || t === 'ARTICLE') {
          if (hasBlockChild(n)) { blocks(n, out); continue; }
          if (n.classList.contains('title')) o.style = 'Title';
          else if (n.classList.contains('subtitle')) o.style = 'Subtitle';
          else if (n.classList.contains('toc-head')) o.style = 'TOCHeading';
          out.push(para([...n.childNodes], o));
        }
        else if (t === 'BLOCKQUOTE') { if (hasBlockChild(n)) blocks(n, out); else { o.style = 'Quote'; out.push(para([...n.childNodes], o)); } }
        else if (t === 'PRE') {
          o.style = 'Code';
          out.push(`<w:p>${pPr(o)}${n.textContent.split('\n').map((l, i) => (i ? '<w:r><w:br/></w:r>' : '') + `<w:r><w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join('')}</w:p>`);
        }
        else if (t === 'HR') out.push(n.classList.contains('pb') ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : `<w:p>${pPr({ border: true })}</w:p>`);
        else if (t === 'UL' || t === 'OL') list(n, out, 0);
        else if (t === 'TABLE') { out.push(table(n)); out.push('<w:p/>'); }
        else if (t === 'LI') out.push(para([...n.childNodes], o));
      }
      flush();
    }
    const body = []; blocks(root, body);
    if (!body.length) body.push('<w:p/>');

    const s = d.setup, dims = pageDims(s), m = s.margins, tw = v => Math.round(v * 1440);
    const hdrText = (d.header ? htmlToText(d.header) : '').trim();
    const ftrText = (d.footer ? htmlToText(d.footer) : '').trim();
    const hasFtr = !!ftrText || prefs.pageNumbers;
    const hfXml = (tag, inner) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} xmlns:w="${W}" xmlns:r="${R}">${inner}</w:${tag}>`;
    const hfParas = t => t.split('\n').map(l => `<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr>${l ? `<w:r><w:t xml:space="preserve">${x(l)}</w:t></w:r>` : ''}</w:p>`).join('');
    const pageNum = '<w:p><w:pPr><w:pStyle w:val="Header"/><w:jc w:val="right"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
    const sect = `<w:sectPr>${hdrText ? '<w:headerReference w:type="default" r:id="rId3"/>' : ''}${hasFtr ? '<w:footerReference w:type="default" r:id="rId4"/>' : ''}<w:pgSz w:w="${tw(dims.w)}" w:h="${tw(dims.h)}"${s.orientation === 'landscape' ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(m.t)}" w:right="${tw(m.r)}" w:bottom="${tw(m.b)}" w:left="${tw(m.l)}" w:header="${tw(Math.min(0.5, m.t / 2))}" w:footer="${tw(Math.min(0.5, m.b / 2))}" w:gutter="0"/>${s.columns > 1 ? `<w:cols w:num="${s.columns}" w:space="720"/>` : ''}</w:sectPr>`;
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}" xmlns:a="${A}" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}${sect}</w:body></w:document>`;

    const font = x(s.font || 'Arial'), size = Math.round((s.fontSize || 11) * 2);
    const ps = (id, name, sz, opts = {}) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${opts.keep ? '<w:keepNext/>' : ''}${opts.shd ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.shd}"/>` : ''}<w:spacing w:before="${opts.before || 0}" w:after="${opts.after || 0}"/>${opts.ind ? `<w:ind w:left="${opts.ind}"/>` : ''}${opts.lvl != null ? `<w:outlineLvl w:val="${opts.lvl}"/>` : ''}</w:pPr><w:rPr>${opts.font ? `<w:rFonts w:ascii="${opts.font}" w:hAnsi="${opts.font}" w:cs="${opts.font}"/>` : ''}${opts.b ? '<w:b/>' : ''}${opts.i ? '<w:i/>' : ''}${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}${sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''}</w:rPr></w:style>`;
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${ps('Title', 'Title', 52, { after: 60, keep: true })}${ps('Subtitle', 'Subtitle', 30, { after: 320, color: '666666', keep: true })}
${ps('Heading1', 'heading 1', 40, { before: 400, after: 120, keep: true, lvl: 0 })}${ps('Heading2', 'heading 2', 32, { before: 360, after: 120, keep: true, lvl: 1 })}
${ps('Heading3', 'heading 3', 28, { before: 320, after: 80, keep: true, lvl: 2, color: '434343' })}${ps('Heading4', 'heading 4', 24, { before: 280, after: 80, keep: true, lvl: 3, color: '666666' })}
${ps('Quote', 'Quote', 0, { ind: 400, color: '555555', before: 120, after: 120, i: true })}${ps('Code', 'Code', 20, { font: 'Courier New', shd: 'F1F3F4', before: 120, after: 120 })}
${ps('ListParagraph', 'List Paragraph', 0)}${ps('TOCHeading', 'TOC Heading', 0, { b: true, after: 80 })}${ps('Header', 'header', 20)}
</w:styles>`;
    const BUL = ['●', '○', '■'], ORD = ['decimal', 'lowerLetter', 'lowerRoman'];
    const CSSMAP = { 'lower-alpha': 'lowerLetter', 'upper-alpha': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman', decimal: 'decimal', disc: '●', circle: '○', square: '■' };
    const lvl = (i, ordered, top) => {
      const ind = 720 * (i + 1);
      if (ordered) return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${top || ORD[i % 3]}"/><w:lvlText w:val="%${i + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${ind}" w:hanging="360"/></w:pPr></w:lvl>`;
      return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${top || BUL[i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${ind}" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl>`;
    };
    let abs = '', numx = '';
    nums.forEach(n => {
      const mapped = CSSMAP[n.fmt];
      const top = n.ordered ? (mapped && !BUL.includes(mapped) ? mapped : null) : (BUL.includes(mapped) ? mapped : null);
      let levels = ''; for (let i = 0; i < 9; i++) levels += lvl(i, n.ordered, i === 0 ? top : null);
      abs += `<w:abstractNum w:abstractNumId="${n.id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels}</w:abstractNum>`;
      numx += `<w:num w:numId="${n.id}"><w:abstractNumId w:val="${n.id}"/></w:num>`;
    });
    const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${W}">${abs}${numx}</w:numbering>`;
    const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/numbering" Target="numbering.xml"/>${hdrText ? `<Relationship Id="rId3" Type="${R}/header" Target="header1.xml"/>` : ''}${hasFtr ? `<Relationship Id="rId4" Type="${R}/footer" Target="footer1.xml"/>` : ''}${rels.map(r => `<Relationship Id="${r.id}" Type="${r.type}" Target="${x(r.target)}"${r.ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
    const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
    const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${CT}.numbering+xml"/>${hdrText ? `<Override PartName="/word/header1.xml" ContentType="${CT}.header+xml"/>` : ''}${hasFtr ? `<Override PartName="/word/footer1.xml" ContentType="${CT}.footer+xml"/>` : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
    const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(d.title)}</dc:title><dc:creator>${x(prefs.author || 'Folio Docs')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso(d.created || Date.now())}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso(Date.now())}</dcterms:modified></cp:coreProperties>`;
    const files = [
      { name: '[Content_Types].xml', data: types },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${PR}/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
      { name: 'docProps/core.xml', data: core },
      { name: 'word/document.xml', data: documentXml },
      { name: 'word/styles.xml', data: stylesXml },
      { name: 'word/numbering.xml', data: numberingXml },
      { name: 'word/_rels/document.xml.rels', data: docRels },
      ...media,
    ];
    if (hdrText) files.push({ name: 'word/header1.xml', data: hfXml('hdr', hfParas(hdrText)) });
    if (hasFtr) files.push({ name: 'word/footer1.xml', data: hfXml('ftr', (ftrText ? hfParas(ftrText) : '') + (prefs.pageNumbers ? pageNum : '')) });
    return zip(files);
  }

  /* ----- import ----- */
  const kids = (n, name) => n ? [...n.childNodes].filter(c => c.nodeType === 1 && c.localName === name) : [];
  const ch = (n, name) => kids(n, name)[0] || null;
  const val = n => n ? (n.getAttributeNS(W, 'val') ?? n.getAttribute('w:val')) : null;
  const attr = (n, a) => n ? (n.getAttributeNS(W, a) ?? n.getAttribute('w:' + a)) : null;
  function b64(bytes) { let s = ''; const CH = 0x8000; for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH)); return btoa(s); }
  const HL = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000' };

  async function read(buf) {
    const z = await unzip(buf), P = new DOMParser();
    const xml = async n => { const t = await z.text(n); return t ? P.parseFromString(t, 'application/xml') : null; };
    const doc = await xml('word/document.xml'); if (!doc) throw new Error('This file is not a Word document');
    const relDoc = await xml('word/_rels/document.xml.rels'), rels = {};
    if (relDoc) for (const r of relDoc.getElementsByTagName('Relationship')) rels[r.getAttribute('Id')] = { target: r.getAttribute('Target'), type: r.getAttribute('Type') || '' };
    const media = {};
    for (const [id, r] of Object.entries(rels)) {
      if (!/\/image$/.test(r.type)) continue;
      let p = r.target.startsWith('/') ? r.target.slice(1) : 'word/' + r.target;
      while (/[^/]+\/\.\.\//.test(p)) p = p.replace(/[^/]+\/\.\.\//, '');
      const b = await z.bytes(p);
      if (b) { const ext = p.split('.').pop().toLowerCase(); const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }[ext]; if (mime) media[id] = `data:${mime};base64,${b64(b)}`; }
    }
    const numDoc = await xml('word/numbering.xml'), numFmt = {};
    if (numDoc) {
      const absMap = {};
      for (const a of numDoc.getElementsByTagNameNS(W, 'abstractNum')) { const id = attr(a, 'abstractNumId'); absMap[id] = {}; for (const l of kids(a, 'lvl')) absMap[id][attr(l, 'ilvl')] = val(ch(l, 'numFmt')); }
      for (const n of numDoc.getElementsByTagNameNS(W, 'num')) numFmt[attr(n, 'numId')] = absMap[val(ch(n, 'abstractNumId'))] || {};
    }
    const core = await xml('docProps/core.xml');
    const title = core ? (core.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0]?.textContent || '').trim() : '';
    const PB = '\u0001PB\u0001';

    function rHtml(r) {
      const rp = ch(r, 'rPr'); let out = '';
      for (const c of r.childNodes) {
        if (c.nodeType !== 1) continue;
        const ln = c.localName;
        if (ln === 't') out += esc(c.textContent);
        else if (ln === 'tab') out += '\t';
        else if (ln === 'br') out += attr(c, 'type') === 'page' ? PB : '<br>';
        else if (ln === 'drawing' || ln === 'pict' || ln === 'object') {
          const blip = c.getElementsByTagNameNS(A, 'blip')[0];
          let id = blip ? blip.getAttributeNS(R, 'embed') : null;
          if (!id) { const im = c.getElementsByTagNameNS('urn:schemas-microsoft-com:vml', 'imagedata')[0]; id = im ? im.getAttributeNS(R, 'id') : null; }
          const ext = c.getElementsByTagNameNS(WP, 'extent')[0];
          if (id && media[id]) { const w = ext ? Math.round(+ext.getAttribute('cx') / 9525) : 0; out += `<img src="${media[id]}"${w ? ` style="width:${w}px"` : ''} alt="">`; }
        }
      }
      if (!out || !rp) return out;
      const on = n => { const e = ch(rp, n); if (!e) return false; const v = val(e); return v !== '0' && v !== 'false' && v !== 'none'; };
      let o = out, st = '';
      if (on('b')) o = `<b>${o}</b>`; if (on('i')) o = `<i>${o}</i>`; if (on('u')) o = `<u>${o}</u>`;
      if (on('strike') || on('dstrike')) o = `<s>${o}</s>`;
      const va = val(ch(rp, 'vertAlign')); if (va === 'superscript') o = `<sup>${o}</sup>`; if (va === 'subscript') o = `<sub>${o}</sub>`;
      const color = val(ch(rp, 'color')); if (color && color !== 'auto' && /^[0-9A-Fa-f]{6}$/.test(color) && color !== '000000') st += `color:#${color};`;
      const sz = val(ch(rp, 'sz')); if (sz) st += `font-size:${+sz / 2}pt;`;
      const fonts = ch(rp, 'rFonts'); const fa = attr(fonts, 'ascii') || attr(fonts, 'hAnsi'); if (fa) st += `font-family:${fa};`;
      const hl = val(ch(rp, 'highlight')); if (hl && HL[hl]) st += `background-color:${HL[hl]};`;
      const shd = attr(ch(rp, 'shd'), 'fill'); if (!hl && shd && /^[0-9A-Fa-f]{6}$/.test(shd)) st += `background-color:#${shd};`;
      return st ? `<span style="${esc(st)}">${o}</span>` : o;
    }
    function runsOf(n) {
      let out = '';
      for (const c of n.childNodes) {
        if (c.nodeType !== 1) continue;
        const ln = c.localName;
        if (ln === 'r') out += rHtml(c);
        else if (ln === 'hyperlink') {
          const id = c.getAttributeNS(R, 'id'), anchor = attr(c, 'anchor');
          const href = id && rels[id] ? rels[id].target : anchor ? '#' + anchor : '';
          const inner = runsOf(c);
          out += href && !href.startsWith('#') ? `<a href="${esc(href)}">${inner}</a>` : inner;
        }
        else if (['del', 'moveFrom', 'pPr', 'rPr', 'bookmarkStart', 'bookmarkEnd', 'proofErr'].includes(ln)) continue;
        else out += runsOf(c);
      }
      return out;
    }
    function pInfo(p) {
      const pp = ch(p, 'pPr');
      const style = (val(ch(pp, 'pStyle')) || '').toLowerCase();
      const jc = val(ch(pp, 'jc')), numPr = ch(pp, 'numPr');
      let inner = runsOf(p);
      const pb = inner.includes(PB); inner = inner.split(PB).join('');
      let tag = 'p', cls = '', m;
      if ((m = style.match(/^heading\s?(\d)/))) tag = 'h' + Math.min(+m[1], 4);
      else if (style === 'title') cls = 'title';
      else if (style === 'subtitle') cls = 'subtitle';
      else if (style.includes('quote')) tag = 'blockquote';
      const align = jc ? ({ center: 'center', right: 'right', both: 'justify', end: 'right', distribute: 'justify' }[jc] || '') : '';
      const num = numPr ? { id: val(ch(numPr, 'numId')), lvl: +(val(ch(numPr, 'ilvl')) || 0) } : null;
      const html = (inner.replace(/<br>$/, '').trim() || !pb ? `<${tag}${cls ? ` class="${cls}"` : ''}${align ? ` style="text-align:${align}"` : ''}>${inner || '<br>'}</${tag}>` : '') + (pb ? '<hr class="pb">' : '');
      return { num: num && num.id !== '0' ? num : null, inner: inner || '<br>', align, html };
    }
    function tblHtml(t) {
      let h = '<table class="doc-table"><tbody>';
      for (const tr of kids(t, 'tr')) {
        h += '<tr>';
        for (const tc of kids(tr, 'tc')) {
          const pr = ch(tc, 'tcPr'), span = +(val(ch(pr, 'gridSpan')) || 1);
          const fill = attr(ch(pr, 'shd'), 'fill');
          const st = fill && /^[0-9A-Fa-f]{6}$/.test(fill) && fill.toUpperCase() !== 'FFFFFF' ? ` style="background-color:#${fill}"` : '';
          h += `<td${span > 1 ? ` colspan="${span}"` : ''}${st}>${bodyHtml(tc) || '<br>'}</td>`;
        }
        h += '</tr>';
      }
      return h + '</tbody></table>';
    }
    function bodyHtml(container) {
      let out = ''; const stack = [];
      const children = [];
      const flat = n => { for (const c of n.childNodes) { if (c.nodeType !== 1) continue; if (c.localName === 'sdt') { const sc = ch(c, 'sdtContent'); if (sc) flat(sc); } else children.push(c); } };
      flat(container);
      const closeAll = () => { while (stack.length) out += `</${stack.pop()}>`; };
      for (const c of children) {
        if (c.localName === 'p') {
          const p = pInfo(c);
          if (p.num) {
            const fmt = (numFmt[p.num.id] || {})[p.num.lvl] || 'bullet';
            const tag = fmt === 'bullet' || fmt === 'none' ? 'ul' : 'ol';
            const depth = p.num.lvl + 1;
            while (stack.length > depth) out += `</${stack.pop()}>`;
            if (stack.length === depth && stack[depth - 1] !== tag) out += `</${stack.pop()}>`;
            while (stack.length < depth) { const t = stack.length === depth - 1 ? tag : 'ul'; out += `<${t}>`; stack.push(t); }
            out += `<li${p.align ? ` style="text-align:${p.align}"` : ''}>${p.inner}</li>`;
          } else { closeAll(); out += p.html; }
        } else if (c.localName === 'tbl') { closeAll(); out += tblHtml(c); }
      }
      closeAll();
      return out;
    }
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    return { html: fixChecklists((body && bodyHtml(body)) || '') || '<p><br></p>', title };
  }
  // Paragraphs that start with ☐ / ☑ (how checklists are written to Word) become real checklists again.
  function fixChecklists(html) {
    const d = new DOMParser().parseFromString(html, 'text/html');
    let ul = null;
    for (const p of [...d.body.children]) {
      const m = p.tagName === 'P' && p.textContent.match(/^\s*([☐☑☒])/);
      if (!m) { ul = null; continue; }
      if (!ul) { ul = d.createElement('ul'); ul.className = 'checklist'; p.before(ul); }
      const li = d.createElement('li');
      if (m[1] !== '☐') {
        li.className = 'checked';
        p.querySelectorAll('s').forEach(x => x.replaceWith(...x.childNodes));
        p.querySelectorAll('span[style*="80868B" i]').forEach(x => x.replaceWith(...x.childNodes));
      }
      const t = d.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
      if (t) t.data = t.data.replace(/^\s*[☐☑☒]\s?/, '');
      while (p.firstChild) li.appendChild(p.firstChild);
      ul.appendChild(li); p.remove();
    }
    return d.body.innerHTML;
  }
  return { build, read };
})();

/* ================= Export / import ================= */
function waitImages(root) { return Promise.all($$('img', root).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); }
function standaloneHtml(d, html) {
  const s = d.setup, { w } = pageDims(s), m = s.margins;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.title)}</title>
<style>body{background:#f1f3f4;margin:0;padding:24px 12px}.page{max-width:${w}in;margin:0 auto;background:${s.color || '#fff'};padding:${m.t}in ${m.r}in ${m.b}in ${m.l}in;box-shadow:0 1px 3px rgba(0,0,0,.2);box-sizing:border-box}${DOC_CSS}.doc span.cmt{background:none;border:0}@media print{body{background:none;padding:0}.page{box-shadow:none;padding:0;max-width:none}}</style>
</head><body><div class="page doc" style="font-family:${esc(s.font)};font-size:${s.fontSize}pt">${html}</div></body></html>`;
}
function wordHtml(d, html) {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>${DOC_CSS}body{font-family:${esc(d.setup.font)};font-size:${d.setup.fontSize}pt}</style></head><body class="doc">${html}</body></html>`;
}
async function exportDoc(d, fmt) {
  if (!d) return;
  const isCur = cur && d.id === cur.id;
  if (isCur) { await flushSave(); d = cur; }
  if (fmt === 'pdf') {
    if (isCur) { toast('In the print dialog, choose "Save as PDF" as the destination', 4000); doPrint(); }
    else { openDocNav(d.id); setTimeout(() => { toast('Choose "Save as PDF" in the print dialog', 4000); doPrint(); }, 700); }
    return;
  }
  const name = fileBase(d.title);
  let root = content, tmp = null;
  if (!isCur) {
    tmp = el('div', { class: 'doc offscreen' });
    tmp.style.fontFamily = d.setup.font; tmp.style.fontSize = d.setup.fontSize + 'pt';
    tmp.innerHTML = d.html; document.body.appendChild(tmp); root = tmp;
    await waitImages(tmp);
  }
  try {
    switch (fmt) {
      case 'docx': download(name + '.docx', await DOCX.build(d, root)); break;
      case 'html': download(name + '.html', standaloneHtml(d, cleanHtml(root)), 'text/html'); break;
      case 'doc': download(name + '.doc', wordHtml(d, cleanHtml(root)), 'application/msword'); break;
      case 'md': download(name + '.md', htmlToMd(root), 'text/markdown'); break;
      case 'txt': download(name + '.txt', (tmp ? htmlToText(d.html) : root.innerText).replace(/​/g, ''), 'text/plain'); break;
      case 'json': download(name + '.folio.json', JSON.stringify({ app: 'folio-docs', version: 1, docs: [d] }), 'application/json'); break;
    }
    toast(`Downloaded “${name}.${fmt === 'json' ? 'folio.json' : fmt}”`);
  } catch (e) { console.error(e); toast('Export failed: ' + e.message, 4000); }
  finally { tmp && tmp.remove(); }
}
async function exportBackup() {
  await flushSave();
  const all = (await Store.all()) || [];
  download(`folio-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'folio-docs', version: 1, exported: Date.now(), docs: all }), 'application/json');
  toast(`Exported ${all.length} document${all.length === 1 ? '' : 's'}`);
}
async function importFile(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const base = file.name.replace(/\.[^.]+$/, '').replace(/\.folio$/, '');
  try {
    let html, title = base;
    if (ext === 'json') {
      const data = JSON.parse(await file.text());
      const arr = Array.isArray(data) ? data : (data.docs || [data]);
      let n = 0, last = null;
      for (const d of arr) {
        if (!d || typeof d.html !== 'string') continue;
        const nd = migrate({ ...d, id: uid(), trashed: !!d.trashed });
        await Store.put(nd); n++; last = nd;
      }
      if (!n) { toast('No documents found in that file'); return; }
      toast(`Imported ${n} document${n === 1 ? '' : 's'}`);
      if (n === 1 && !last.trashed) openDocNav(last.id); else { await loadDocs(); renderHome(); }
      return;
    }
    if (ext === 'docx') { const r = await DOCX.read(await file.arrayBuffer()); html = r.html; if (r.title) title = r.title; }
    else if (ext === 'html' || ext === 'htm') {
      const raw = await file.text();
      const d = new DOMParser().parseFromString(raw, 'text/html');
      if (d.title.trim()) title = d.title.trim();
      html = sanitizeHtml((d.querySelector('.page.doc') || d.body).innerHTML);
    }
    else if (ext === 'md' || ext === 'markdown') html = mdToHtml(await file.text());
    else if (ext === 'txt' || file.type.startsWith('text/')) html = textToHtml(await file.text());
    else { toast('Unsupported file type: .' + ext); return; }
    const d = newDocObj(title, html || '<p><br></p>');
    await Store.put(d);
    openDocNav(d.id);
    toast('Opened ' + file.name);
  } catch (e) { console.error(e); toast('Could not open file: ' + e.message, 4000); }
}

/* ================= Documents ================= */
function newDocObj(title, html, setup) {
  const now = Date.now();
  return { id: uid(), title: title || 'Untitled document', html: html || '<p><br></p>', header: '', footer: '', created: now, updated: now, starred: false, trashed: false, comments: [], versions: [], setup: setup || defaultSetup() };
}
function migrate(d) {
  const def = newDocObj();
  for (const k of Object.keys(def)) if (d[k] === undefined) d[k] = def[k];
  d.setup = Object.assign(defaultSetup(), d.setup || {});
  d.setup.margins = Object.assign({ t: 1, r: 1, b: 1, l: 1 }, d.setup.margins || {});
  return d;
}
async function createDoc(tplId = 'blank') {
  const t = TEMPLATES.find(x => x.id === tplId) || TEMPLATES[0];
  const d = newDocObj(t.id === 'blank' ? 'Untitled document' : t.name, t.html);
  if (t.setup) Object.assign(d.setup, t.setup);
  await Store.put(d);
  openDocNav(d.id);
}
async function duplicateDoc(src) {
  if (!src) return;
  if (cur && src.id === cur.id) await flushSave();
  const d = JSON.parse(JSON.stringify(src));
  d.id = uid(); d.title = 'Copy of ' + src.title; d.versions = []; d.created = d.updated = Date.now(); d.starred = false; d.trashed = false;
  await Store.put(d);
  if (cur) openDocNav(d.id); else { await loadDocs(); renderHome(); }
  toast('Copy created');
}
async function trashCurrent() {
  if (!cur) return;
  if (!await confirmBox('Move to trash?', `“${cur.title}” will be moved to the trash. You can restore it from the home screen.`, 'Move to trash', true)) return;
  snapshotInto(cur); cur.trashed = true;
  await Store.put(cur); dirty = false; cur = null;
  goHome(); toast('Moved to trash');
}
function normalizeContent() {
  [...content.childNodes].forEach(n => { if (n.nodeType === 3 && !n.data.trim()) n.remove(); });
  let p = null;
  [...content.childNodes].forEach(n => {
    const inline = n.nodeType === 3 || (n.nodeType === 1 && !n.matches('p,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr,div'));
    if (inline) { if (!p) { p = document.createElement('p'); n.before(p); } p.appendChild(n); } else p = null;
  });
  $$('.toc', content).forEach(t => t.setAttribute('contenteditable', 'false'));
  if (!content.firstElementChild) content.innerHTML = '<p><br></p>';
}
function refreshAll() { updateOutline(); updateCounts(); updateGuides(); refreshTocs(); renderComments(); }

/* ================= Routing ================= */
function openDocNav(id) { if (location.hash === '#doc=' + id) route(); else location.hash = 'doc=' + id; }
function goHome() { if (location.hash && location.hash !== '#') location.hash = ''; else showHome(); }
function route() {
  const m = location.hash.match(/^#doc=([\w-]+)/);
  if (m) openDoc(m[1]); else showHome();
}
window.addEventListener('hashchange', route);
function hideFloating() { closeMenus(); hideImageOverlay(); linkBubble.classList.add('hidden'); }
async function showHome() {
  hideFloating();
  if (cur) { await flushSave(); if (H.closed) H.closed(cur); cur = null; }
  if (findOpen()) closeFind();
  $('#editor').classList.add('hidden'); $('#home').classList.remove('hidden');
  document.title = 'Folio Docs';
  await loadDocs(); renderHome();
}
async function openDoc(id) {
  if (cur && cur.id === id && !$('#editor').classList.contains('hidden')) return;
  if (cur) { await flushSave(); if (H.closed) H.closed(cur); }
  let d = await Store.get(id);
  if (!d || d.trashed) { toast('That document could not be found'); location.hash = ''; return; }
  if (H.load) { d = await H.load(d); if (!d) { goHome(); return; } }
  cur = migrate(d);
  hideFloating();
  $('#home').classList.add('hidden'); $('#editor').classList.remove('hidden');
  if (findOpen()) closeFind();
  content.innerHTML = cur.html || '<p><br></p>';
  normalizeContent();
  docHeader.innerHTML = cur.header || ''; docFooter.innerHTML = cur.footer || '';
  $('#docTitle').value = cur.title;
  document.title = cur.title + ' — Folio Docs';
  updateStar(); setReadOnly(false); applySetup(); applyViewPrefs();
  activeComment = null; dirty = false; savedRange = null; activeRoot = content;
  $('#commentsPanel').classList.toggle('hidden', !prefs.showComments);
  setStatus('saved'); setZoom(zoom);
  refreshAll();
  canvas.scrollTop = 0;
  requestAnimationFrame(() => { placeCaret(content.firstElementChild || content, true); updateGuides(); });
  if (H.opened) H.opened(cur);
}
function updateStar() {
  const b = $('#starBtn');
  b.innerHTML = icon(cur && cur.starred ? 'starFill' : 'star', 'sm');
  b.classList.toggle('on', !!(cur && cur.starred));
  b.title = cur && cur.starred ? 'Remove star' : 'Star';
}

/* ================= Home screen ================= */
async function loadDocs() { docs = ((await Store.all()) || []).map(migrate); }
function fmtDate(t, withTime) {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (withTime) return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleDateString();
}
const thumbHtml = html => String(html || '').replace(/<(video|iframe)\b[^>]*>(?:\s*<\/\1>)?/gi, '<span class="media-thumb">▶</span>');
const thumb = (html, setup) => `<div class="thumb-page doc" aria-hidden="true" style="font-family:${esc(setup?.font || 'Arial')};font-size:${setup?.fontSize || 11}pt;background:${esc(setup?.color || '#fff')}">${thumbHtml(html)}</div>`;
const textCache = new Map();
function docText(d) { const k = d.id + d.updated; if (!textCache.has(k)) textCache.set(k, htmlToText(d.html).toLowerCase()); return textCache.get(k); }
function renderTemplates() {
  $('#templateGrid').innerHTML = TEMPLATES.map(t => `<div class="tpl" data-tpl="${t.id}" title="${esc(t.name)}"><div class="thumb">${t.id === 'blank' ? `<div class="blank">${icon('plus')}</div>` : thumb(t.html, { ...defaultSetup(), ...(t.setup || {}) })}</div><div class="name">${esc(t.name)}</div></div>`).join('');
}
function renderHome() {
  const q = $('#homeSearch').value.trim().toLowerCase();
  let list = docs.filter(d => homeTab === 'trash' ? d.trashed : !d.trashed && (homeTab !== 'starred' || d.starred));
  if (q) list = list.filter(d => d.title.toLowerCase().includes(q) || docText(d).includes(q));
  const sort = prefs.sort;
  list.sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'created' ? b.created - a.created : b.updated - a.updated);
  $('#sortSel').value = sort;
  const grid = $('#docGrid');
  grid.className = 'doc-grid' + (prefs.homeView === 'list' ? ' list' : '');
  $('#viewToggle').innerHTML = icon(prefs.homeView === 'list' ? 'grid' : 'list');
  grid.innerHTML = list.map(d => `<div class="card" data-id="${d.id}" tabindex="0">
    ${prefs.homeView === 'list' ? '' : `<div class="thumb">${d.enc ? `<div class="lock-thumb">${icon('lock')}<span>Password protected</span></div>` : thumb(d.html, d.setup)}</div>`}
    <div class="meta"><span class="doc-ic">${icon('doc')}</span><div class="mt"><div class="t">${esc(d.title)}</div><div class="d">${d.starred ? '<span class="star-on">★</span> ' : ''}${homeTab === 'trash' ? 'Trashed · ' : ''}Edited ${fmtDate(d.updated)}</div></div>
    <button class="icon-btn sm" data-act="menu" title="More actions">${icon('more')}</button></div></div>`).join('');
  const empty = $('#emptyState');
  empty.classList.toggle('hidden', list.length > 0);
  if (!list.length) {
    empty.innerHTML = q ? `${icon('search')}<p>No documents match “${esc(q)}”.</p>`
      : homeTab === 'trash' ? `${icon('trash')}<p>Trash is empty.</p>`
      : homeTab === 'starred' ? `${icon('star')}<p>Star documents to find them here quickly.</p>`
      : `${icon('doc')}<p>No documents yet. Pick a template above to get started,<br>or drop a .docx / .md / .html / .txt file anywhere on this page.</p>`;
  }
}
function cardMenu(d, x, y) {
  const items = d.trashed ? [
    { label: 'Restore', icon: 'restore', action: async () => { d.trashed = false; await Store.put(d); renderHome(); toast('Restored'); } },
    { label: 'Delete forever', icon: 'trash', action: async () => { if (await confirmBox('Delete forever?', `“${d.title}” will be permanently deleted. This cannot be undone.`, 'Delete forever', true)) { await Store.del(d.id); docs = docs.filter(x => x !== d); renderHome(); toast('Deleted'); } } },
  ] : [
    { label: 'Open', icon: 'doc', action: () => openDocNav(d.id) },
    { label: 'Open in new tab', icon: 'newtab', action: () => window.open(location.pathname + location.search + '#doc=' + d.id, '_blank') },
    '-',
    { label: 'Rename', icon: 'edit', action: async () => { const t = await ask('Rename', 'Document title', d.title, 'Rename'); if (t && t.trim()) { d.title = t.trim(); d.updated = Date.now(); await Store.put(d); renderHome(); } } },
    { label: d.starred ? 'Remove star' : 'Add star', icon: 'star', action: async () => { d.starred = !d.starred; await Store.put(d); renderHome(); } },
    { label: 'Make a copy', icon: 'copy', action: () => duplicateDoc(d) },
    { label: 'Download', icon: 'download', sub: [
      { label: 'Microsoft Word (.docx)', action: () => exportDoc(d, 'docx') },
      { label: 'Web page (.html)', action: () => exportDoc(d, 'html') },
      { label: 'Markdown (.md)', action: () => exportDoc(d, 'md') },
      { label: 'Plain text (.txt)', action: () => exportDoc(d, 'txt') },
      { label: 'Folio document (.json)', action: () => exportDoc(d, 'json') },
    ] },
    '-',
    { label: 'Move to trash', icon: 'trash', action: async () => { d.trashed = true; await Store.put(d); renderHome(); toast('Moved to trash'); } },
  ];
  showMenu(items, x, y);
}
function homeMenu(btn) {
  const r = btn.getBoundingClientRect();
  showMenu([
    { label: 'Export backup (all documents)', icon: 'backup', action: exportBackup },
    { label: 'Import backup or file…', icon: 'upload', action: () => $('#fileInput').click() },
    '-',
    { label: 'Empty trash', icon: 'trash', action: async () => {
      const t = docs.filter(d => d.trashed);
      if (!t.length) { toast('Trash is already empty'); return; }
      if (await confirmBox('Empty trash?', `${t.length} document${t.length === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`, 'Empty trash', true)) {
        for (const d of t) await Store.del(d.id); await loadDocs(); renderHome(); toast('Trash emptied');
      }
    } },
    '-',
    { label: 'Preferences…', icon: 'settings', action: openPreferences },
    { label: 'Keyboard shortcuts', icon: 'keyboard', action: openShortcuts },
    { label: 'About Folio Docs', icon: 'info', action: openAbout },
  ], r.right - 240, r.bottom + 4, 0, { anchor: btn });
}

/* ================= Event wiring ================= */
function wire() {
  $$('[data-icon]').forEach(e => { e.innerHTML = icon(e.dataset.icon); });
  $$('[data-logo]').forEach(e => { e.innerHTML = LOGO(); });

  // Home
  $('#templateGrid').addEventListener('click', e => { const t = e.target.closest('.tpl'); if (t) createDoc(t.dataset.tpl); });
  $('#homeSearch').addEventListener('input', debounce(renderHome, 120));
  $('#homeTabs').addEventListener('click', e => { const t = e.target.closest('.tab'); if (!t) return; homeTab = t.dataset.tab; $$('#homeTabs .tab').forEach(x => x.classList.toggle('on', x === t)); renderHome(); });
  $('#sortSel').addEventListener('change', e => { prefs.sort = e.target.value; savePrefs(); renderHome(); });
  $('#viewToggle').addEventListener('click', () => { prefs.homeView = prefs.homeView === 'list' ? 'grid' : 'list'; savePrefs(); renderHome(); });
  $('#docGrid').addEventListener('click', e => {
    const card = e.target.closest('.card'); if (!card) return;
    const d = docs.find(x => x.id === card.dataset.id); if (!d) return;
    if (e.target.closest('[data-act="menu"]')) { const r = e.target.closest('[data-act]').getBoundingClientRect(); cardMenu(d, r.left - 200, r.bottom + 4); return; }
    if (d.trashed) { toast('Restore this document to open it'); return; }
    openDocNav(d.id);
  });
  $('#docGrid').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('card')) e.target.click(); });
  $('#docGrid').addEventListener('contextmenu', e => { const card = e.target.closest('.card'); if (!card) return; e.preventDefault(); const d = docs.find(x => x.id === card.dataset.id); d && cardMenu(d, e.clientX, e.clientY); });
  $('#openFileBtn').addEventListener('click', () => $('#fileInput').click());
  $('#homeMenuBtn').addEventListener('click', e => homeMenu(e.currentTarget));
  $('#themeBtn').addEventListener('click', toggleTheme);
  $('#fileInput').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await importFile(f); });
  const home = $('#home'); let dragDepth = 0;
  home.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; home.classList.add('dragging'); } });
  home.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; home.classList.remove('dragging'); } });
  home.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  home.addEventListener('drop', e => { e.preventDefault(); dragDepth = 0; home.classList.remove('dragging'); const f = e.dataTransfer.files[0]; if (f) importFile(f); });

  // Editor chrome
  buildToolbar(); buildMenubar();
  $('#homeBtn').addEventListener('click', goHome);
  const title = $('#docTitle');
  const fitTitle = () => { title.style.width = Math.min(560, Math.max(80, (title.value.length + 2) * 9.6)) + 'px'; };
  title.addEventListener('input', () => { if (!cur) return; cur.title = title.value; document.title = (title.value || 'Untitled document') + ' — Folio Docs'; fitTitle(); markDirty(); });
  title.addEventListener('focus', fitTitle);
  title.addEventListener('blur', () => { if (!title.value.trim()) { title.value = 'Untitled document'; markDirty(); } fitTitle(); });
  title.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); restoreSel(); } });
  new MutationObserver(fitTitle).observe($('#editor'), { attributes: true, attributeFilter: ['class'] });
  $('#starBtn').addEventListener('click', () => { if (!cur) return; cur.starred = !cur.starred; updateStar(); markDirty(); });
  $('#historyBtn').addEventListener('click', openHistory);
  $('#commentsBtn').addEventListener('click', () => showComments());
  $('#downloadBtn').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(downloadItems(), r.right - 270, r.bottom + 6, 0, { anchor: e.currentTarget }); });
  $('#outlineClose').addEventListener('click', () => toggleOutline(false));
  $('#outlineOpen').addEventListener('click', () => toggleOutline(true));

  // Toolbar
  const tb = $('#toolbar');
  tb.addEventListener('mousedown', e => { if (e.target.closest('.tb-btn')) e.preventDefault(); });
  tb.addEventListener('click', e => { const b = e.target.closest('.tb-btn'); if (!b) return; const c = CMD[b.dataset.cmd]; if (c) c(b); });
  $('#zoomSel').addEventListener('change', e => { setZoom(e.target.value === 'fit' ? 'fit' : +e.target.value); restoreSel(); });
  $('#styleSel').addEventListener('change', e => applyBlockStyle(e.target.value));
  $('#fontSel').addEventListener('change', e => exec('fontName', e.target.value));
  $('#modeSel').addEventListener('change', e => setReadOnly(e.target.value === 'view'));
  const si = $('#sizeInput');
  si.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const v = parseFloat(si.value); if (v > 0) setFontSize(v); }
    if (e.key === 'Escape') { e.preventDefault(); restoreSel(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = (parseFloat(si.value) || 11) + (e.key === 'ArrowUp' ? 1 : -1); si.value = clamp(v, 1, 400); }
  });
  si.addEventListener('focus', () => {
    si.select();
    const r = si.getBoundingClientRect();
    showMenu(SIZES.map(s => ({ label: String(s), action: () => setFontSize(s) })), r.left - 10, r.bottom + 4, 0, { anchor: si });
  });
  si.addEventListener('blur', () => setTimeout(() => { if (openMenus[0] && openMenus[0]._anchor === si) closeMenus(); }, 150));
  $('#imageInput').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await insertImageFile(f); });
  $('#videoInput').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; for (const f of files) await insertVideoFile(f); });

  // Content events
  content.addEventListener('input', onContentInput);
  [docHeader, docFooter].forEach(ed => ed.addEventListener('input', onEdit));
  [docHeader, docFooter].forEach(ed => {
    ed.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
    ed.addEventListener('blur', updatePrintStyle);
  });
  content.addEventListener('keydown', e => {
    if (selectedImg && (e.key === 'Delete' || e.key === 'Backspace') && !readOnly) { e.preventDefault(); selectedImg.remove(); hideImageOverlay(); onEdit(); return; }
    if (selectedImg && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hideImageOverlay();
    if (readOnly) return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const n = getSelection().anchorNode;
      const td = closestTag(n, 'TD') || closestTag(n, 'TH');
      if (td) { moveCell(td, e.shiftKey ? -1 : 1); return; }
      const b = closestBlock(n);
      if (b && b.tagName === 'LI') document.execCommand(e.shiftKey ? 'outdent' : 'indent');
      else if (e.shiftKey) indent(-1);
      else document.execCommand('insertText', false, '\t');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const b = closestBlock(getSelection().anchorNode);
      // Exit a quote / code block on an empty line
      if (b && (b.tagName === 'BLOCKQUOTE' || b.tagName === 'PRE') && !b.textContent.replace(/​/g, '').trim()) { e.preventDefault(); document.execCommand('formatBlock', false, '<p>'); onEdit(); }
    }
  });
  content.addEventListener('mousedown', e => {
    const li = e.target.closest && e.target.closest('ul.checklist > li');
    if (li && e.target === li && !readOnly) {
      const r = li.getBoundingClientRect();
      if (e.clientX < r.left) { e.preventDefault(); li.classList.toggle('checked'); onEdit(); }
    }
  });
  content.addEventListener('click', e => {
    const img = e.target.closest('img, .media-embed');
    if (img && content.contains(img)) { selectImage(img); return; }
    if (selectedImg) hideImageOverlay();
    const a = e.target.closest('a');
    if (a) {
      if (a.closest('.toc')) { e.preventDefault(); const t = document.getElementById(a.getAttribute('href').slice(1)); t && t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (e.ctrlKey || e.metaKey || readOnly) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); return; }
      e.preventDefault();
    }
    const c = e.target.closest('span.cmt');
    if (c && !c.classList.contains('resolved')) { if ($('#commentsPanel').classList.contains('hidden')) showComments(true); activateComment(c.dataset.c, false); }
  });
  content.addEventListener('mouseup', () => { if (paintFmt) setTimeout(() => { if (!getSelection().isCollapsed) applyPaint(); }, 0); });
  content.addEventListener('paste', e => {
    if (readOnly) return;
    const cd = e.clipboardData; if (!cd) return;
    const files = [...cd.files].filter(isMediaFile);
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    if (files.length && !html) { e.preventDefault(); files.forEach(insertMediaFile); return; }
    e.preventDefault();
    if (html && !plainNext) document.execCommand('insertHTML', false, sanitizeHtml(html));
    else document.execCommand('insertText', false, text);
    plainNext = false;
    normalizeContent(); onEdit();
  });
  content.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  content.addEventListener('drop', e => {
    const files = [...e.dataTransfer.files].filter(isMediaFile);
    if (!files.length || readOnly) return;
    e.preventDefault();
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (r) { savedRange = r; activeRoot = content; }
    files.forEach(insertMediaFile);
  });
  content.addEventListener('contextmenu', e => {
    if (e.shiftKey) return;
    e.preventDefault();
    const img = e.target.closest('img, .media-embed');
    if (img) selectImage(img);
    const inTable = !!(closestTag(e.target, 'TD') || closestTag(e.target, 'TH'));
    if (inTable) { const r = document.createRange(); r.selectNodeContents(closestTag(e.target, 'TD') || closestTag(e.target, 'TH')); r.collapse(true); if (!savedRange || savedRange.collapsed) savedRange = r; }
    const s = getSelection(), hasSel = s.rangeCount && !s.isCollapsed;
    showMenu([
      { label: 'Cut', icon: 'cut', kbd: 'Ctrl+X', action: () => exec('cut'), disabled: !hasSel || readOnly },
      { label: 'Copy', icon: 'copy', kbd: 'Ctrl+C', action: () => exec('copy'), disabled: !hasSel },
      { label: 'Paste', icon: 'paste', kbd: 'Ctrl+V', action: () => pasteFromClipboard(false), disabled: readOnly },
      { label: 'Paste without formatting', kbd: 'Ctrl+Shift+V', action: () => pasteFromClipboard(true), disabled: readOnly },
      '-',
      { label: 'Insert link', icon: 'link', kbd: 'Ctrl+K', action: openLinkDialog, disabled: readOnly },
      { label: 'Comment', icon: 'addComment', kbd: 'Ctrl+Alt+M', action: addComment, disabled: !hasSel || readOnly },
      ...(inTable && !readOnly ? ['-', ...tableItems()] : []),
      '-',
      { label: 'Clear formatting', icon: 'clear', kbd: 'Ctrl+\\', action: clearFormatting, disabled: readOnly },
    ], e.clientX, e.clientY);
  });

  // Canvas & window
  canvas.addEventListener('scroll', () => { positionImageOverlay(); if (bubbleLink) updateLinkBubble(); highlightOutline(); closeMenus(); }, { passive: true });
  canvas.addEventListener('mousedown', e => {
    if (e.target === canvas || e.target === zoomer) { e.preventDefault(); if (!readOnly) placeCaret(content.lastElementChild || content, false); }
  });
  window.addEventListener('resize', debounce(() => { positionImageOverlay(); updateLinkBubble(); updateGuides(); }, 100));
  $('#zoomIn').onclick = () => setZoom(zoom + 10);
  $('#zoomOut').onclick = () => setZoom(zoom - 10);
  $('#sbZoom').onclick = () => setZoom(100);
  $('#sbWords').onclick = openWordCount;
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
  window.addEventListener('beforeunload', e => { if (dirty) { save(); e.preventDefault(); e.returnValue = ''; } });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (H.key && H.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Escape') {
      if (openMenus.length) { closeMenus(); return; }
      if (paintFmt) { paintFmt = null; updatePaintUI(); return; }
      if (selectedImg) { hideImageOverlay(); return; }
      if (findOpen()) { closeFind(); return; }
      return;
    }
    if ($('#editor').classList.contains('hidden') || document.querySelector('.modal-back') || !cur) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase(), c = e.code;
    const run = fn => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (!mod) { if (e.altKey && e.shiftKey && c === 'Digit5') run(() => exec('strikeThrough')); return; }
    if (e.altKey && e.shiftKey && c === 'KeyH') return run(openHistory);
    if (e.altKey && !e.shiftKey) {
      if (/^Digit[0-4]$/.test(c)) return run(() => applyBlockStyle(['normal', 'h1', 'h2', 'h3', 'h4'][+c.slice(-1)]));
      if (c === 'KeyM') return run(addComment);
      if (c === 'KeyN') return run(() => createDoc('blank'));
      return;
    }
    if (e.shiftKey) {
      switch (c) {
        case 'Digit7': return run(() => exec('insertOrderedList'));
        case 'Digit8': return run(toggleBullets);
        case 'Digit9': return run(toggleChecklist);
        case 'KeyL': return run(() => exec('justifyLeft'));
        case 'KeyE': return run(() => exec('justifyCenter'));
        case 'KeyR': return run(() => exec('justifyRight'));
        case 'KeyJ': return run(() => exec('justifyFull'));
        case 'KeyC': return run(openWordCount);
        case 'Period': return run(() => bumpSize(1));
        case 'Comma': return run(() => bumpSize(-1));
        case 'KeyF': return run(toggleCompact);
        case 'KeyV': plainNext = true; setTimeout(() => { plainNext = false; }, 500); return;
      }
      return;
    }
    switch (k) {
      case 's': return run(async () => { dirty = true; await save(); toast('Saved — all changes are also saved automatically'); });
      case 'p': return run(doPrint);
      case 'f': return run(() => openFind(false));
      case 'h': return run(() => openFind(true));
      case 'k': return run(openLinkDialog);
      case 'o': return run(() => $('#fileInput').click());
      case '\\': return run(clearFormatting);
      case '/': return run(openShortcuts);
      case '.': return run(() => exec('superscript'));
      case ',': return run(() => exec('subscript'));
      case ']': return run(() => indent(1));
      case '[': return run(() => indent(-1));
      case 'enter': if (editableOf(document.activeElement) === content) return run(insertPageBreak); return;
      case 'y': if (!isMac) return run(() => exec('redo')); return;
    }
  }, true);
}

/* ================= Boot ================= */
async function boot() {
  wire();
  applyViewPrefs();
  renderTemplates();
  zoomer.style.zoom = zoom / 100;
  try { await loadDocs(); }
  catch (e) { console.error(e); toast(Store.remote ? 'Could not load documents from the server: ' + e.message : 'Storage is unavailable in this browser mode — changes may not be saved', 6000); }
  $('#traceBtn').textContent = Store.remote ? 'MongoDB · Data flow' : 'Local · Data flow';
  if (Store.remote) $('.home-foot').textContent = 'Your documents, images and videos are saved in MongoDB on your Folio server.';
  if (!docs.length && !localStorage.getItem('folio.seeded')) {
    localStorage.setItem('folio.seeded', '1');
    const welcome = newDocObj('Welcome to Folio Docs', mini(`
      <p class="title">Welcome to Folio Docs 👋</p>
      <p class="subtitle">A full-featured word processor that works completely offline.</p>
      <h1>What you can do</h1>
      <ul><li>Rich text: fonts, sizes, colors, highlights, lists and tables</li><li>Comments, version history and find &amp; replace</li><li>Import and export Word (.docx), HTML, Markdown and text</li></ul><ul class="checklist"><li class="checked">Open Folio Docs</li><li>Try it: click this checkbox to tick it off</li></ul>
      <h1>Quick tips</h1>
      <p>Type <b>#</b> then space to make a heading, <b>-</b> then space for a bullet list, or <b>[ ]</b> then space for a checklist. Press <b>${kbd('Ctrl+/')}</b> to see every keyboard shortcut.</p>
      <p><br></p>
      <p>Everything is saved automatically to this device. Use <b>Download</b> (top right) to export, and <b>Export backup</b> on the home screen to move all your documents to another computer.</p>
      <h2>A sample table</h2>
      <table class="doc-table"><tbody><tr><td><b>Feature</b></td><td><b>Shortcut</b></td></tr><tr><td>Bold</td><td>${kbd('Ctrl+B')}</td></tr><tr><td>Find &amp; replace</td><td>${kbd('Ctrl+H')}</td></tr><tr><td>Add comment</td><td>${kbd('Ctrl+Alt+M')}</td></tr></tbody></table>
      <p><br></p>`));
    welcome.starred = true;
    await Store.put(welcome);
    await loadDocs();
  }
  route();
}

/* ================= Public API for extensions (pro.js) ================= */
window.Folio = {
  H, $, $$, el, esc, uid, clamp, debounce, sleep, kbd, icon, IC, prefs, savePrefs, Store, DOC_CSS,
  toast, download, fileBase, modal, ask, confirmBox, showMenu, closeMenus, popAt,
  editableOf, closestBlock, closestTag, restoreSel, placeCaret, selectedBlocks, exec,
  applyBlockStyle, insertPageBreak, insertHr, insertDate, insertTable, insertToc, toggleChecklist, toggleBullets,
  openLinkDialog, addComment, openFind, insertVideoByUrl, insertVideoFile, getMenus, onEdit, markDirty, flushSave, snapshotInto, normalizeContent, refreshAll,
  createDoc, openDocNav, loadDocs, renderHome, newDocObj, htmlToText, sanitizeHtml, cleanHtml, thumb, standaloneHtml, mdToHtml,
  setReadOnly, applySetup, setZoom, updateGuides,
  content, pageEl, canvas, zoomer, docHeader, docFooter,
  get cur() { return cur; }, get docs() { return docs; }, get readOnly() { return readOnly; },
  get savedRange() { return savedRange; }, set savedRange(r) { savedRange = r; activeRoot = content; },
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

})();
