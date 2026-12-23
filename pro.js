/* =========================================================
   Folio Docs — Pro features
   Command palette, slash menu, floating format bar, focus &
   zen modes, writing goals & streaks, focus timer, writing
   insights, read aloud, voice typing, equations, diagrams,
   charts, drawing, callouts, footnotes, table formulas,
   inline calculator, password protection (AES-GCM), writing
   replay, document compare, mail merge, page skins,
   watermarks, split view and text transforms.
   ========================================================= */
'use strict';
(() => {
const F = window.Folio;
if (!F) return;
const { H, $, $$, el, esc, uid, clamp, debounce, icon, IC, prefs, savePrefs, toast, modal, ask, confirmBox, showMenu, closeMenus,
  exec, restoreSel, placeCaret, closestBlock, closestTag, editableOf, content, canvas, pageEl, kbd } = F;
const cur = () => F.cur;
const ZW = /​/g;

Object.assign(prefs, Object.assign({ bubble: true, calc: true, slash: true, typewriter: false, goalCelebrated: {} }, prefs));
for (const k of ['bubble', 'calc', 'slash', 'typewriter']) if (prefs[k] === undefined) prefs[k] = true;

/* ---------- extra icons ---------- */
Object.assign(IC, {
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.2"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  speaker: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/>',
  sigma: '<path d="M18 4H6l6 8-6 8h12"/>',
  flow: '<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v5a2 2 0 0 0 2 2h9v1"/>',
  chart: '<path d="M3 3v18h18"/><rect x="7" y="11" width="3" height="6"/><rect x="12" y="7" width="3" height="10"/><rect x="17" y="13" width="3" height="4"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  callout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h5"/>',
  foot: '<path d="M4 6h16M4 10h16M4 14h10"/><path d="M17 17v4M15 19h4"/>',
  replay: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="m10 9 5 3-5 3z"/>',
  diff: '<path d="M12 3v18"/><path d="M5 8h4M7 6v4"/><path d="M15 16h4"/>',
  merge: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 6 9 7 9-7"/>',
  skin: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.5-.8 1.5-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a6 6 0 0 0 6-6c0-4.9-4.5-8.6-10-8.6z"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/>',
  split: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/>',
  wand: '<path d="m15 4 5 5L9 20l-5-5z"/><path d="M5 2v3M3.5 3.5h3M19 14v3M17.5 15.5h3"/>',
  insight: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z"/>',
  zen: '<path d="M12 3c3 4 3 8 0 12-3-4-3-8 0-12z"/><path d="M4 13c3 0 6 1 8 5 2-4 5-5 8-5"/><path d="M3 21h18"/>',
  shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/>',
  play: '<path d="m6 4 14 8-14 8z"/>',
  pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
});

/* ---------- hook fan-out ---------- */
const on = { edit: [], opened: [], closed: [], clean: [], key: [], menus: [], sel: [] };
H.edit = () => on.edit.forEach(f => f());
H.opened = d => on.opened.forEach(f => f(d));
H.closed = d => on.closed.forEach(f => f(d));
H.clean = c => on.clean.forEach(f => f(c));
H.key = e => on.key.some(f => f(e));
H.menus = M => on.menus.forEach(f => f(M));
document.addEventListener('selectionchange', () => on.sel.forEach(f => f()));
const inEditor = () => !!cur() && !$('#editor').classList.contains('hidden');
const modalOpen = () => !!document.querySelector('.modal-back');
const mod = e => e.ctrlKey || e.metaKey;

/* ---------- text helpers ---------- */
const countWords = t => (String(t).replace(ZW, '').match(/[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu) || []).length;
const docWords = () => countWords(content.innerText || '');
const fmtN = n => Number(n).toLocaleString();
/** Flatten content text with a map back to DOM text nodes (blocks separated by \n). */
function textMap(root = content) {
  const parts = [], nodes = [];
  let len = 0, lastBlock = null;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: n => (n.parentElement && n.parentElement.closest('.math,.toc,sup.fn-ref,[contenteditable="false"]')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let n;
  while ((n = w.nextNode())) {
    const b = closestBlock(n) || root;
    if (lastBlock && b !== lastBlock) { parts.push('\n'); len += 1; }
    lastBlock = b;
    nodes.push({ node: n, start: len });
    parts.push(n.data); len += n.data.length;
  }
  const text = parts.join('');
  const locate = i => {
    let lo = 0, hi = nodes.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (nodes[m].start <= i) lo = m; else hi = m - 1; }
    const e = nodes[lo]; if (!e) return null;
    return { node: e.node, offset: clamp(i - e.start, 0, e.node.data.length) };
  };
  const range = (a, b) => {
    const s = locate(a), e = locate(b); if (!s || !e) return null;
    const r = document.createRange();
    try { r.setStart(s.node, s.offset); r.setEnd(e.node, e.offset); } catch { return null; }
    return r;
  };
  return { text, range, locate, nodes };
}
const HL = window.CSS && CSS.highlights && typeof Highlight !== 'undefined';
function setHL(name, ranges) {
  if (!HL) return;
  if (!ranges || !ranges.length) CSS.highlights.delete(name);
  else CSS.highlights.set(name, new Highlight(...ranges));
}
function caretRect() {
  const s = getSelection(); if (!s.rangeCount) return null;
  const r = s.getRangeAt(0).cloneRange(); r.collapse(true);
  let rect = r.getClientRects()[0];
  if (!rect) { const b = closestBlock(s.anchorNode) || (s.anchorNode && s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode && s.anchorNode.parentElement); rect = b && b.getBoundingClientRect(); }
  return rect;
}
function insertHtmlAtCaret(html) {
  restoreSel();
  document.execCommand('insertHTML', false, html);
  F.normalizeContent(); F.onEdit();
}
/** Insert HTML at the caret by direct DOM manipulation (safe for contenteditable=false inline nodes). */
function insertNodesAtCaret(html, range) {
  if (!range) restoreSel();
  const s = getSelection(); const r = range || (s.rangeCount ? s.getRangeAt(0) : null);
  if (!r || !editableOf(r.startContainer)) return;
  r.deleteContents();
  const t = document.createElement('template'); t.innerHTML = html;
  const last = t.content.lastChild; r.insertNode(t.content);
  const after = document.createRange();
  if (last && last.nodeType === 3) after.setStart(last, last.data.length); else after.setStartAfter(last);
  after.collapse(true); s.removeAllRanges(); s.addRange(after);
  F.savedRange = after.cloneRange();
  F.onEdit();
}
function svgToPng(svg, w, h, scale = 2) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale);
      const g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0, w, h);
      try { res(c.toDataURL('image/png')); } catch (e) { rej(e); }
    };
    img.onerror = () => rej(new Error('Could not render graphic'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
let measureCtx;
function textWidth(t, font = '13px Segoe UI, Arial, sans-serif') {
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  measureCtx.font = font; return measureCtx.measureText(t).width;
}
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function smartImgHtml(kind, src, png, w, opt) {
  return `<img class="smart" data-kind="${kind}" data-src="${esc(encodeURIComponent(src))}"${opt ? ` data-opt="${esc(encodeURIComponent(JSON.stringify(opt)))}"` : ''} src="${png}" alt="${esc(kind)}" style="width:${Math.round(w)}px">`;
}
const decodeAttr = v => { try { return decodeURIComponent(v || ''); } catch { return ''; } };
function replaceOrInsert(target, html) {
  if (target && content.contains(target)) {
    const t = document.createElement('template'); t.innerHTML = html;
    target.replaceWith(t.content); F.onEdit();
  } else insertHtmlAtCaret(html);
}
function sourcePanel({ title, width = 900, editorLabel, value, placeholder, examples, options, render, onInsert, insertLabel = 'Insert', help }) {
  const body = el('div', { class: 'src-dlg' });
  body.innerHTML = `<div class="src-left">
      ${options ? `<div class="src-opts"></div>` : ''}
      <label class="field"><span>${esc(editorLabel)}</span><textarea class="src-ta" spellcheck="false" placeholder="${esc(placeholder || '')}"></textarea></label>
      ${examples ? `<div class="src-ex"><span>Examples:</span></div>` : ''}
      ${help ? `<div class="src-help">${help}</div>` : ''}
    </div>
    <div class="src-right"><div class="src-prev"></div><div class="src-err"></div></div>`;
  const ta = $('.src-ta', body), prev = $('.src-prev', body), err = $('.src-err', body);
  ta.value = value || '';
  if (options) $('.src-opts', body).appendChild(options);
  if (examples) for (const [name, v] of examples) { const b = el('button', { class: 'chip' }); b.textContent = name; b.onclick = () => { ta.value = v; upd(); }; $('.src-ex', body).appendChild(b); }
  let last = null;
  const upd = debounce(async () => {
    try { last = await render(ta.value); prev.innerHTML = ''; prev.appendChild(last.node); err.textContent = ''; }
    catch (e) { err.textContent = e.message; last = null; }
  }, 160);
  ta.addEventListener('input', upd);
  ta.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); } });
  if (options) options.addEventListener('input', upd), options.addEventListener('change', upd);
  const m = modal({ title, body, width, cls: 'wide', buttons: [{ label: 'Cancel', text: true }, { label: insertLabel, primary: true, action: async () => { if (!last) { last = await render(ta.value).catch(e => { err.textContent = e.message; return null; }); } if (!last) return false; await onInsert(last, ta.value); } }] });
  ta.focus(); upd();
  return m;
}

/* =========================================================
   Command registry + command palette
   ========================================================= */
const CMDS = [];
const cmd = (label, run, o = {}) => CMDS.push({ label, run, ...o });
function flattenMenus() {
  if (!inEditor()) return [];
  const out = [], M = F.getMenus();
  const walk = (items, path) => {
    for (const it of (typeof items === 'function' ? items() : items) || []) {
      if (!it || it === '-' || it.header || it.custom) continue;
      if (typeof it.hidden === 'function' ? it.hidden() : it.hidden) continue;
      if (it.sub) { walk(it.sub, path.concat(it.label)); continue; }
      const dis = typeof it.disabled === 'function' ? it.disabled() : it.disabled;
      if (dis || !it.action) continue;
      const checked = typeof it.check === 'function' ? it.check() : it.check;
      out.push({ label: it.label, path: path.join(' › '), kbd: it.kbd, icon: it.icon, run: it.action, checked });
    }
  };
  for (const k of Object.keys(M)) walk(M[k], [k]);
  return out;
}
function fuzzy(q, s) {
  if (!q) return 1;
  s = s.toLowerCase();
  const i = s.indexOf(q);
  if (i >= 0) return 1000 - i * 2 - s.length * 0.1 + (i === 0 || /\W/.test(s[i - 1]) ? 200 : 0);
  let score = 0, j = 0, streak = 0;
  for (const ch of q) {
    const k = s.indexOf(ch, j); if (k < 0) return 0;
    streak = k === j ? streak + 1 : 0; score += 10 + streak * 6 + (k === 0 || /\W/.test(s[k - 1]) ? 15 : 0); j = k + 1;
  }
  return score - s.length * 0.2;
}
let paletteEl = null;
function openPalette(initial = '') {
  if (paletteEl) { closePalette(); return; }
  closeMenus();
  const back = el('div', { class: 'pal-back' });
  back.innerHTML = `<div class="cmdk" role="dialog" aria-label="Command palette"><div class="pal-in">${icon('zap')}<input placeholder="Type a command, or a document name…" autocomplete="off" spellcheck="false"><span class="pal-hint">${esc(kbd('Ctrl+Shift+P'))}</span></div><div class="pal-list" role="listbox"></div><div class="pal-foot"><span><b>↑↓</b> navigate</span><span><b>Enter</b> run</span><span><b>Esc</b> close</span><span class="spacer"></span><span>Tip: start with <b>&gt;</b> for commands only, <b>@</b> for documents</span></div></div>`;
  document.body.appendChild(back); paletteEl = back;
  const inp = $('input', back), list = $('.pal-list', back);
  const sources = [
    ...flattenMenus(),
    ...CMDS.filter(c => !c.when || c.when()).map(c => ({ ...c, path: c.group || 'Pro', checked: c.check && c.check() })),
  ];
  const seen = new Set(); const items = [];
  for (const s of sources) { const k = s.path + '|' + s.label; if (!seen.has(k)) { seen.add(k); items.push(s); } }
  const docItems = F.docs.filter(d => !d.trashed && (!cur() || d.id !== cur().id)).sort((a, b) => b.updated - a.updated)
    .map(d => ({ label: d.title, path: 'Open document', icon: d.enc ? 'lock' : 'doc', run: () => F.openDocNav(d.id), isDoc: true }));
  let shown = [], sel = 0;
  const render = () => {
    let q = inp.value.trim().toLowerCase(), pool = items.concat(docItems);
    if (q.startsWith('>')) { pool = items; q = q.slice(1).trim(); } else if (q.startsWith('@')) { pool = docItems; q = q.slice(1).trim(); }
    shown = pool.map(it => ({ it, s: Math.max(fuzzy(q, it.label), fuzzy(q, (it.path + ' ' + it.label)) * 0.8) }))
      .filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 60).map(x => x.it);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.innerHTML = shown.length ? shown.map((it, i) => `<div class="pal-item${i === sel ? ' on' : ''}" data-i="${i}" role="option"><span class="pal-ic">${it.checked ? icon('check') : it.icon && IC[it.icon] ? icon(it.icon) : ''}</span><span class="pal-label">${esc(it.label)}</span><span class="pal-path">${esc(it.path)}</span>${it.kbd ? `<span class="kbd">${esc(kbd(it.kbd))}</span>` : ''}</div>`).join('')
      : `<div class="pal-empty">No matching commands</div>`;
  };
  const run = i => { const it = shown[i]; if (!it) return; closePalette(); setTimeout(() => it.run(), 0); };
  inp.addEventListener('input', () => { sel = 0; render(); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = clamp(sel + (e.key === 'ArrowDown' ? 1 : -1), 0, shown.length - 1); render(); $('.pal-item.on', list)?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => { const r = e.target.closest('.pal-item'); if (r) run(+r.dataset.i); });
  list.addEventListener('mousemove', e => { const r = e.target.closest('.pal-item'); if (r && +r.dataset.i !== sel) { sel = +r.dataset.i; $$('.pal-item', list).forEach((x, i) => x.classList.toggle('on', i === sel)); } });
  back.addEventListener('mousedown', e => { if (e.target === back) closePalette(); });
  inp.value = initial; render(); inp.focus();
}
function closePalette() { if (!paletteEl) return; paletteEl.remove(); paletteEl = null; if (inEditor()) restoreSel(); }
on.key.push(e => {
  if (mod(e) && e.shiftKey && e.code === 'KeyP') { if (modalOpen()) return false; openPalette(); return true; }
  return false;
});

/* =========================================================
   Slash command menu (type "/" on an empty line)
   ========================================================= */
const SLASH = [
  { k: 'text paragraph normal', label: 'Text', hint: 'Plain paragraph', ic: 'text', run: () => F.applyBlockStyle('normal') },
  { k: 'h1 heading title', label: 'Heading 1', hint: 'Big section heading', ic: 'text', run: () => F.applyBlockStyle('h1') },
  { k: 'h2 heading', label: 'Heading 2', hint: 'Medium heading', ic: 'text', run: () => F.applyBlockStyle('h2') },
  { k: 'h3 heading', label: 'Heading 3', hint: 'Small heading', ic: 'text', run: () => F.applyBlockStyle('h3') },
  { k: 'bullet list unordered', label: 'Bulleted list', hint: 'Simple bullets', ic: 'bullets', run: () => F.toggleBullets() },
  { k: 'numbered list ordered', label: 'Numbered list', hint: '1, 2, 3…', ic: 'numbered', run: () => exec('insertOrderedList') },
  { k: 'todo checklist task', label: 'Checklist', hint: 'Tick-off tasks', ic: 'checklist', run: () => F.toggleChecklist() },
  { k: 'quote blockquote', label: 'Quote', hint: 'Indented quotation', ic: 'quote', run: () => F.applyBlockStyle('quote') },
  { k: 'code block pre', label: 'Code block', hint: 'Monospaced code', ic: 'code', run: () => F.applyBlockStyle('code') },
  { k: 'callout info note box', label: 'Callout', hint: 'Highlighted info box', ic: 'callout', run: () => insertCallout('info') },
  { k: 'warning callout', label: 'Warning box', hint: 'Yellow caution callout', ic: 'callout', run: () => insertCallout('warning') },
  { k: 'success callout', label: 'Success box', hint: 'Green callout', ic: 'callout', run: () => insertCallout('success') },
  { k: 'table grid', label: 'Table', hint: '3 × 3 table', ic: 'table', run: () => F.insertTable(3, 3) },
  { k: 'equation math formula latex', label: 'Equation', hint: 'Math like \\frac{a}{b}', ic: 'sigma', run: () => openEquation() },
  { k: 'diagram flowchart mindmap', label: 'Diagram', hint: 'Flowchart from text', ic: 'flow', run: () => openDiagram() },
  { k: 'chart graph bar pie line', label: 'Chart', hint: 'Bar, line or pie chart', ic: 'chart', run: () => openChart() },
  { k: 'drawing sketch signature', label: 'Drawing', hint: 'Sketch or signature', ic: 'pen', run: () => openDrawing() },
  { k: 'image picture photo', label: 'Image', hint: 'Upload an image', ic: 'image', run: () => $('#imageInput').click() },
  { k: 'video movie clip upload', label: 'Video', hint: 'Upload a video file', ic: 'video', run: () => $('#videoInput').click() },
  { k: 'youtube vimeo video embed link', label: 'Video by URL', hint: 'YouTube, Vimeo or .mp4 link', ic: 'video', run: () => F.insertVideoByUrl() },
  { k: 'footnote note reference', label: 'Footnote', hint: 'Numbered note at the end', ic: 'foot', run: () => insertFootnote() },
  { k: 'divider line hr', label: 'Divider', hint: 'Horizontal line', ic: 'hr', run: () => F.insertHr() },
  { k: 'page break', label: 'Page break', hint: 'Start a new page', ic: 'pagebreak', run: () => F.insertPageBreak() },
  { k: 'toc contents table of', label: 'Table of contents', hint: 'Auto-updating', ic: 'toc', run: () => F.insertToc() },
  { k: 'date today time', label: 'Date', hint: "Today's date", ic: 'calendar', run: () => F.insertDate() },
  { k: 'lorem ipsum placeholder dummy', label: 'Lorem ipsum', hint: 'Placeholder text', ic: 'text', run: () => insertLorem(2) },
  { k: 'link url', label: 'Link', hint: 'Insert a link', ic: 'link', run: () => F.openLinkDialog() },
];
let slash = null;
function slashText(b) { return (b.textContent || '').replace(ZW, ''); }
function openSlash(block) {
  closeSlash();
  const r = caretRect(); if (!r) return;
  const m = el('div', { class: 'dropdown slash-menu' });
  document.body.appendChild(m);
  slash = { block, m, sel: 0, list: SLASH };
  m.addEventListener('mousedown', e => e.preventDefault());
  m.addEventListener('click', e => { const it = e.target.closest('.mi'); if (it) chooseSlash(+it.dataset.i); });
  renderSlash();
  const mr = m.getBoundingClientRect();
  let top = r.bottom + 6; if (top + mr.height > innerHeight - 8) top = Math.max(8, r.top - mr.height - 6);
  m.style.left = clamp(r.left - 8, 8, innerWidth - mr.width - 8) + 'px'; m.style.top = top + 'px';
}
function renderSlash() {
  const q = slashText(slash.block).slice(1).trim().toLowerCase();
  slash.list = SLASH.map(x => ({ x, s: Math.max(fuzzy(q, x.label), fuzzy(q, x.k) * 0.9) })).filter(o => o.s > 0).sort((a, b) => b.s - a.s).map(o => o.x);
  if (!slash.list.length) { closeSlash(); return; }
  slash.sel = Math.min(slash.sel, slash.list.length - 1);
  slash.m.innerHTML = `<div class="mhead">Insert block</div>` + slash.list.map((x, i) => `<div class="mi${i === slash.sel ? ' hl' : ''}" data-i="${i}"><span class="mi-ic">${icon(x.ic)}</span><span class="mi-label">${esc(x.label)}<small>${esc(x.hint)}</small></span></div>`).join('');
}
function chooseSlash(i) {
  const s = slash; if (!s) return; const it = s.list[i]; closeSlash();
  if (!it) return;
  if (content.contains(s.block)) {
    s.block.innerHTML = '<br>';
    placeCaret(s.block, true);
    const r = getSelection().getRangeAt(0); F.savedRange = r.cloneRange();
  }
  it.run(); F.onEdit();
}
function closeSlash() { if (slash) { slash.m.remove(); slash = null; } }
content.addEventListener('input', e => {
  if (F.readOnly) return;
  if (slash) {
    const t = slashText(slash.block);
    if (!content.contains(slash.block) || !t.startsWith('/') || t.length > 24 || / {2}/.test(t)) closeSlash(); else renderSlash();
    return;
  }
  if (prefs.slash && e.inputType === 'insertText' && e.data === '/') {
    const b = closestBlock(getSelection().anchorNode);
    if (b && content.contains(b) && slashText(b) === '/' && !b.closest('pre,td,th')) openSlash(b);
  }
});
content.addEventListener('keydown', e => {
  if (!slash) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slash.sel = clamp(slash.sel + (e.key === 'ArrowDown' ? 1 : -1), 0, slash.list.length - 1); renderSlash(); $('.mi.hl', slash.m)?.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); chooseSlash(slash.sel); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlash(); }
}, true);
document.addEventListener('mousedown', e => { if (slash && !slash.m.contains(e.target)) closeSlash(); });
canvas.addEventListener('scroll', closeSlash, { passive: true });

/* =========================================================
   Floating format bar on text selection
   ========================================================= */
const bubble = el('div', { class: 'fmt-bubble hidden', role: 'toolbar' });
bubble.innerHTML = [
  ['bold', '<b>B</b>', 'Bold'], ['italic', '<i>I</i>', 'Italic'], ['underline', '<u>U</u>', 'Underline'], ['strikeThrough', '<s>S</s>', 'Strikethrough'],
  ['|'], ['h1', 'H1', 'Heading 1'], ['h2', 'H2', 'Heading 2'], ['|'],
  ['mark', icon('highlight'), 'Highlight'], ['link', icon('link'), 'Link'], ['comment', icon('addComment'), 'Comment'], ['code', icon('code'), 'Inline code'],
  ['|'], ['speak', icon('speaker'), 'Read selection aloud'], ['more', icon('zap'), 'More commands'],
].map(([c, h, t]) => c === '|' ? '<span class="fb-sep"></span>' : `<button data-c="${c}" title="${t}">${h}</button>`).join('');
document.body.appendChild(bubble);
bubble.addEventListener('mousedown', e => e.preventDefault());
bubble.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const c = b.dataset.c;
  if (['bold', 'italic', 'underline', 'strikeThrough'].includes(c)) exec(c);
  else if (c === 'h1' || c === 'h2') F.applyBlockStyle(c);
  else if (c === 'mark') exec('hiliteColor', '#fff475');
  else if (c === 'link') F.openLinkDialog();
  else if (c === 'comment') F.addComment();
  else if (c === 'code') wrapInlineCode();
  else if (c === 'speak') { hideBubble(); readAloud(true); return; }
  else if (c === 'more') { hideBubble(); openPalette('>'); return; }
  setTimeout(posBubble, 0);
});
let mouseDown = false;
document.addEventListener('mousedown', e => { if (!bubble.contains(e.target)) { mouseDown = true; hideBubble(); } });
document.addEventListener('mouseup', () => { mouseDown = false; setTimeout(posBubble, 10); });
const hideBubble = () => bubble.classList.add('hidden');
function posBubble() {
  const s = getSelection();
  if (!prefs.bubble || F.readOnly || mouseDown || !inEditor() || !s.rangeCount || s.isCollapsed || editableOf(s.anchorNode) !== content || modalOpen() || paletteEl) { hideBubble(); return; }
  const r = s.getRangeAt(0).getBoundingClientRect();
  if (!r.width && !r.height) { hideBubble(); return; }
  bubble.classList.remove('hidden');
  const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
  let top = r.top - bh - 8; if (top < 60) top = r.bottom + 8;
  bubble.style.left = clamp(r.left + r.width / 2 - bw / 2, 8, innerWidth - bw - 8) + 'px';
  bubble.style.top = top + 'px';
}
const posBubbleSoon = debounce(posBubble, 140);
on.sel.push(() => { if (!getSelection().isCollapsed) posBubbleSoon(); else hideBubble(); });
canvas.addEventListener('scroll', () => { if (!bubble.classList.contains('hidden')) posBubble(); }, { passive: true });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideBubble(); });
function wrapInlineCode() {
  restoreSel();
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
  const r = s.getRangeAt(0);
  const inCode = closestTag(r.commonAncestorContainer, 'CODE');
  if (inCode) { inCode.replaceWith(...inCode.childNodes); F.onEdit(); return; }
  document.execCommand('insertHTML', false, `<code>${esc(r.toString())}</code>`);
  F.onEdit();
}

/* =========================================================
   Focus mode, Zen mode, typewriter scrolling
   ========================================================= */
let focusOn = false, zenOn = false;
function toggleFocus(v = !focusOn, quiet) {
  focusOn = v; document.body.classList.toggle('focus-mode', v); markFocus();
  if (!quiet) toast(v ? 'Focus mode on — only the current paragraph is highlighted' : 'Focus mode off');
}
function markFocus() {
  $$('.fm-top,.fm-cur', content).forEach(x => x.classList.remove('fm-top', 'fm-cur'));
  if (!focusOn) return;
  const s = getSelection(); if (!s.rangeCount || editableOf(s.anchorNode) !== content) return;
  let top = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
  while (top && top.parentElement !== content) top = top.parentElement;
  if (top && top !== content) top.classList.add('fm-top');
  const b = closestBlock(s.anchorNode); if (b && b !== top) b.classList.add('fm-cur');
}
function toggleZen(v = !zenOn) {
  zenOn = v; document.body.classList.toggle('zen', v);
  if (v) {
    if (!$('#zenExit')) {
      const b = el('button', { id: 'zenExit', class: 'zen-exit', title: 'Exit zen mode (Esc)' }, `${icon('close')}<span>Exit zen</span>`);
      b.onclick = () => toggleZen(false); document.body.appendChild(b);
    }
    if (!focusOn) toggleFocus(true, true);
    document.documentElement.requestFullscreen?.().catch(() => {});
    toast('Zen mode — press Esc to exit');
  } else {
    $('#zenExit')?.remove();
    if (focusOn) toggleFocus(false, true);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }
  setTimeout(F.updateGuides, 60);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && zenOn) toggleZen(false); });
const typewriterSoon = debounce(() => {
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed || editableOf(s.anchorNode) !== content) return;
  const r = caretRect(); if (!r) return;
  const cr = canvas.getBoundingClientRect(), d = r.top - (cr.top + cr.height * 0.45);
  if (Math.abs(d) > 6) canvas.scrollBy({ top: d, behavior: 'smooth' });
}, 40);
function setTypewriter(v) { prefs.typewriter = v; savePrefs(); document.body.classList.toggle('typewriter', v); if (v) typewriterSoon(); toast(v ? 'Typewriter scrolling on — the line you type stays centred' : 'Typewriter scrolling off'); }
document.body.classList.toggle('typewriter', !!prefs.typewriter);
on.sel.push(() => { if (!inEditor()) return; if (focusOn) markFocus(); if (prefs.typewriter) typewriterSoon(); });
on.clean.push(c => c.querySelectorAll('.fm-top,.fm-cur').forEach(x => x.classList.remove('fm-top', 'fm-cur')));
on.closed.push(() => { if (zenOn) toggleZen(false); else if (focusOn) toggleFocus(false, true); });
on.key.push(e => {
  if (e.key === 'Escape' && zenOn && !modalOpen() && !$('.dropdown') && !paletteEl && !slash) { toggleZen(false); return true; }
  if (mod(e) && e.shiftKey && e.altKey && e.code === 'KeyZ' && inEditor()) { toggleZen(); return true; }
  return false;
});

/* =========================================================
   Writing goals, daily stats & streaks
   ========================================================= */
const STATS_KEY = 'folio.stats';
const stats = (() => { try { return JSON.parse(localStorage.getItem(STATS_KEY)) || { days: {} }; } catch { return { days: {} }; } })();
const saveStats = debounce(() => { try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch {} }, 800);
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function streak() {
  let n = 0; const d = new Date();
  if (!(stats.days[dayKey(d)] > 0)) d.setDate(d.getDate() - 1);
  while (stats.days[dayKey(d)] > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
let lastCount = 0;
const sbGoal = el('button', { class: 'sb-btn sb-goal', id: 'sbGoal', title: 'Writing goal & streak' });
const trackWords = debounce(() => {
  const d = cur(); if (!d) return;
  const n = docWords(), delta = n - lastCount;
  if (delta > 0 && delta < 5000) { const k = dayKey(); stats.days[k] = (stats.days[k] || 0) + delta; saveStats(); }
  lastCount = n;
  renderGoal(n);
  if (d.goal && d.goal.words && n >= d.goal.words && !d.goal.done) {
    d.goal.done = true; F.markDirty();
    confetti(); toast(`🎉 Goal reached — ${fmtN(n)} words!`, 4000);
  }
}, 700);
function renderGoal(n = docWords()) {
  const d = cur(); if (!d) return;
  const g = d.goal && d.goal.words, st = streak();
  const pct = g ? clamp(n / g, 0, 1) : 0, C = 2 * Math.PI * 7;
  sbGoal.innerHTML = g
    ? `<svg class="ring" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" class="bg"/><circle cx="9" cy="9" r="7" class="fg${pct >= 1 ? ' done' : ''}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg><span>${fmtN(n)} / ${fmtN(g)}</span>${st > 1 ? `<span class="streak">🔥${st}</span>` : ''}`
    : `${icon('target')}<span>Set goal</span>${st > 1 ? `<span class="streak">🔥${st}</span>` : ''}`;
}
function openGoal() {
  const d = cur(); if (!d) return;
  const days = []; const t = new Date(); t.setDate(t.getDate() - 13);
  for (let i = 0; i < 14; i++) { days.push({ k: dayKey(t), lbl: t.toLocaleDateString(undefined, { weekday: 'narrow' }), n: stats.days[dayKey(t)] || 0 }); t.setDate(t.getDate() + 1); }
  const max = Math.max(50, ...days.map(x => x.n));
  const total = Object.values(stats.days).reduce((a, b) => a + b, 0);
  const n = docWords();
  const body = `<div class="goal-dlg">
    <div class="goal-top">
      <div class="kpi"><b>${fmtN(stats.days[dayKey()] || 0)}</b><span>words today</span></div>
      <div class="kpi"><b>${streak()} 🔥</b><span>day streak</span></div>
      <div class="kpi"><b>${fmtN(total)}</b><span>words all-time</span></div>
    </div>
    <div class="goal-bars">${days.map(x => `<div class="gb" title="${x.k}: ${fmtN(x.n)} words"><i style="height:${Math.round(x.n / max * 100)}%"></i><span>${x.lbl}</span></div>`).join('')}</div>
    <label class="field"><span>Word goal for this document (currently ${fmtN(n)} words)</span><input type="text" inputmode="numeric" id="goalIn" value="${d.goal?.words || ''}" placeholder="e.g. 1000" autofocus></label>
    <div class="chips">${[250, 500, 1000, 1500, 2000, 5000].map(v => `<button class="chip" data-v="${v}">${fmtN(v)}</button>`).join('')}</div>
  </div>`;
  const m = modal({ title: 'Writing goal', body, width: 460, buttons: [
    { label: 'Remove goal', text: true, left: true, action: () => { delete d.goal; F.markDirty(); renderGoal(); } },
    { label: 'Cancel', text: true },
    { label: 'Set goal', primary: true, action: mm => { const v = parseInt($('#goalIn', mm).value.replace(/\D/g, ''), 10); if (v > 0) { d.goal = { words: v, done: docWords() >= v }; F.markDirty(); renderGoal(); toast(`Goal set: ${fmtN(v)} words`); } } },
  ] });
  $$('.chip', m.el).forEach(c => c.onclick = () => { $('#goalIn', m.el).value = c.dataset.v; });
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = el('canvas', { class: 'confetti' }); document.body.appendChild(c);
  c.width = innerWidth; c.height = innerHeight; const g = c.getContext('2d');
  const cols = ['#5046e5', '#f59e0b', '#10b981', '#ef4444', '#3b82f6', '#ec4899'];
  const P = Array.from({ length: 180 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 200, y: innerHeight * .35, vx: (Math.random() - .5) * 16, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, c: cols[Math.random() * cols.length | 0], a: Math.random() * 6, va: (Math.random() - .5) * .4 }));
  const t0 = performance.now();
  (function frame(t) {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of P) { p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va; g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore(); }
    if (t - t0 < 3200) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
on.opened.push(() => { lastCount = docWords(); renderGoal(lastCount); });
on.edit.push(trackWords);
sbGoal.onclick = openGoal;
const homeStreak = el('div', { class: 'home-streak hidden', title: 'Your writing activity' });
function renderHomeStreak() {
  const st = streak(), today = stats.days[dayKey()] || 0;
  homeStreak.innerHTML = `<span>🔥 ${st}-day streak</span><span class="dot">·</span><span>${fmtN(today)} words today</span>`;
  homeStreak.classList.toggle('hidden', !(st || today));
}
on.closed.push(() => setTimeout(renderHomeStreak, 50));

/* =========================================================
   Focus timer (Pomodoro)
   ========================================================= */
const timer = { len: 25, state: 'idle', end: 0, remain: 25 * 60, iv: null };
const sbTimer = el('button', { class: 'sb-btn sb-timer', title: 'Focus timer — click to start/pause, right-click for options' });
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function renderTimer() {
  const s = timer.state === 'run' ? Math.max(0, (timer.end - Date.now()) / 1000) : timer.remain;
  sbTimer.innerHTML = `${icon(timer.state === 'run' ? 'pause' : 'timer')}<span>${timer.state === 'idle' ? 'Focus timer' : mmss(Math.ceil(s))}</span>`;
  sbTimer.classList.toggle('on', timer.state === 'run');
  if (timer.state === 'run' && s <= 0) timerDone();
}
function timerStart(min) {
  if (min) { timer.len = min; timer.remain = min * 60; }
  timer.end = Date.now() + timer.remain * 1000; timer.state = 'run';
  clearInterval(timer.iv); timer.iv = setInterval(renderTimer, 500); renderTimer();
}
function timerPause() { timer.remain = Math.max(0, (timer.end - Date.now()) / 1000); timer.state = 'pause'; clearInterval(timer.iv); renderTimer(); }
function timerReset() { clearInterval(timer.iv); timer.state = 'idle'; timer.remain = timer.len * 60; renderTimer(); }
function timerDone() {
  clearInterval(timer.iv); timer.state = 'idle'; timer.remain = timer.len * 60; renderTimer();
  beep(); toast(`⏰ ${timer.len}-minute session complete — time for a short break!`, 6000);
  const t = document.title; let i = 0; const iv = setInterval(() => { document.title = i++ % 2 ? t : '⏰ Time is up!'; if (i > 9) { clearInterval(iv); document.title = t; } }, 700);
}
function beep() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    [0, .25, .5].forEach(dt => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.0001, a.currentTime + dt); g.gain.exponentialRampToValueAtTime(.25, a.currentTime + dt + .02); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + dt + .2); o.start(a.currentTime + dt); o.stop(a.currentTime + dt + .22); });
  } catch {}
}
sbTimer.onclick = () => timer.state === 'run' ? timerPause() : timerStart();
function timerMenu(x, y) {
  showMenu([{ header: 'Focus timer' },
    ...[15, 25, 45, 60].map(m => ({ label: `${m} minutes`, check: () => timer.len === m, action: () => timerStart(m) })),
    { label: 'Custom…', action: async () => { const v = parseInt(await ask('Focus timer', 'Minutes', String(timer.len), 'Start'), 10); if (v > 0) timerStart(clamp(v, 1, 600)); } },
    '-', { label: '5-minute break', action: () => timerStart(5) },
    { label: 'Reset', disabled: () => timer.state === 'idle', action: timerReset }], x, y);
}
sbTimer.addEventListener('contextmenu', e => { e.preventDefault(); timerMenu(e.clientX, e.clientY - 220); });

/* =========================================================
   Writing insights: readability, style issues, keywords, summary
   ========================================================= */
const STOP = new Set('a an the and or but if then else of to in on at by for with from as is are was were be been being am do does did have has had i you he she it we they me him her us them my your his its our their this that these those there here what which who whom whose when where why how not no nor so than too very can will just should would could may might must shall into over under about above below up down out off again further once all any both each few more most other some such only own same also don now one two three get got make made like use used'.split(' '));
const FILLER = ['very', 'really', 'just', 'actually', 'basically', 'literally', 'quite', 'rather', 'somewhat', 'totally', 'simply', 'definitely', 'certainly', 'kind of', 'sort of', 'a lot', 'pretty much', 'needless to say', 'in my opinion', 'i think'];
const SIMPLER = { 'utilize': 'use', 'utilise': 'use', 'utilization': 'use', 'in order to': 'to', 'due to the fact that': 'because', 'at this point in time': 'now', 'commence': 'start', 'endeavor': 'try', 'facilitate': 'help', 'prior to': 'before', 'subsequently': 'later', 'approximately': 'about', 'numerous': 'many', 'demonstrate': 'show', 'assistance': 'help', 'individuals': 'people', 'purchase': 'buy', 'in the event that': 'if', 'with regard to': 'about', 'a large number of': 'many', 'is able to': 'can', 'in spite of the fact that': 'although', 'for the purpose of': 'for', 'at the present time': 'now', 'ascertain': 'find out', 'terminate': 'end', 'sufficient': 'enough', 'additional': 'more' };
const ADVERB_OK = new Set('only family early reply supply apply july italy daily likely holy ugly belly jelly fly rely imply comply ally rally bully lily silly friendly lonely lovely elderly monthly weekly yearly costly assembly anomaly butterfly multiply firefly emily kelly billy sally molly holly jolly curly hourly orderly scholarly unlikely deadly oily woolly wily italy reply'.split(' '));
const PASSIVE = /\b(am|is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(\w+ed|\w+en|made|done|built|known|seen|given|taken|written|shown|found|told|sold|held|kept|left|lost|paid|put|said|sent|set|thought|brought|bought|caught|taught|felt|heard|meant|run|won|hit|cut|led|fed|met|spent|understood)\b/gi;
const CATS = [
  { id: 'vlong', label: 'Very hard sentences', hint: '35+ words — split them up' },
  { id: 'long', label: 'Hard sentences', hint: '25+ words — consider shortening' },
  { id: 'passive', label: 'Passive voice', hint: 'Prefer active voice' },
  { id: 'adverb', label: 'Adverbs', hint: 'Use stronger verbs' },
  { id: 'filler', label: 'Filler words', hint: 'Often safe to delete' },
  { id: 'simpler', label: 'Simpler alternatives', hint: 'Plain-English swaps' },
  { id: 'repeat', label: 'Repeated words', hint: 'Probably a typo' },
];
const insightOff = new Set((() => { try { return JSON.parse(localStorage.getItem('folio.insightOff') || '[]'); } catch { return []; } })());
function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g); return Math.max(1, m ? m.length : 1);
}
function analyze() {
  const tm = textMap(), text = tm.text;
  const issues = [], sentences = [];
  const sentRe = /[^.!?\n]+(?:[.!?]+["'”’)\]]*)?/g;
  let m;
  while ((m = sentRe.exec(text))) {
    const s = m[0]; if (!s.trim()) continue;
    const lead = s.length - s.trimStart().length;
    const start = m.index + lead, str = s.trim(), wc = countWords(str);
    if (!wc) continue;
    sentences.push({ start, end: start + str.length, text: str, words: wc });
    if (wc >= 35) issues.push({ cat: 'vlong', a: start, b: start + str.length, text: str });
    else if (wc >= 25) issues.push({ cat: 'long', a: start, b: start + str.length, text: str });
  }
  const scan = (re, cat, f) => { re.lastIndex = 0; let x; while ((x = re.exec(text))) { const r = f ? f(x) : { a: x.index, b: x.index + x[0].length }; if (r) issues.push({ cat, text: x[0], ...r }); } };
  scan(PASSIVE, 'passive');
  scan(/\b[A-Za-z]{3,}ly\b/g, 'adverb', x => ADVERB_OK.has(x[0].toLowerCase()) ? null : { a: x.index, b: x.index + x[0].length });
  scan(new RegExp(`\\b(${FILLER.map(f => f.replace(/ /g, '\\s+')).join('|')})\\b`, 'gi'), 'filler');
  scan(new RegExp(`\\b(${Object.keys(SIMPLER).map(f => f.replace(/ /g, '\\s+')).join('|')})\\b`, 'gi'), 'simpler', x => ({ a: x.index, b: x.index + x[0].length, fix: SIMPLER[x[0].toLowerCase().replace(/\s+/g, ' ')] }));
  scan(/(?<![\p{L}'])([\p{L}']+)\s+\1(?![\p{L}'])/giu, 'repeat', x => /^(that|had|is|bye|ha|no|so|very|knock|bora)$/i.test(x[1]) ? null : { a: x.index, b: x.index + x[0].length, fix: x[1] });
  const words = text.match(/[\p{L}\p{N}']+/gu) || [];
  const wc = words.length, sc = Math.max(1, sentences.length);
  const syl = words.reduce((a, w) => a + syllables(w), 0);
  const flesch = wc ? clamp(206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc), 0, 100) : 0;
  const grade = wc ? Math.max(0, 0.39 * (wc / sc) + 11.8 * (syl / wc) - 15.59) : 0;
  const freq = new Map();
  for (const w of words) { const k = w.toLowerCase(); if (k.length > 2 && !STOP.has(k) && !/^\d+$/.test(k)) freq.set(k, (freq.get(k) || 0) + 1); }
  const keywords = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const maxF = keywords[0] ? keywords[0][1] : 1;
  const scored = sentences.filter(s => s.words >= 6).map((s, i) => {
    const ws = (s.text.match(/[\p{L}']+/gu) || []).map(w => w.toLowerCase()).filter(w => !STOP.has(w));
    return { ...s, score: ws.reduce((a, w) => a + (freq.get(w) || 0) / maxF, 0) / Math.pow(ws.length || 1, .6) + (i === 0 ? .35 : 0) };
  });
  const nSum = clamp(Math.round(sentences.length / 8), 1, 5);
  const summary = scored.sort((a, b) => b.score - a.score).slice(0, nSum).sort((a, b) => a.start - b.start).map(s => s.text);
  const paragraphs = text.split('\n').filter(x => x.trim()).length;
  const unique = new Set(words.map(w => w.toLowerCase())).size;
  issues.sort((a, b) => a.a - b.a);
  return { tm, issues, sentences, wc, sc: sentences.length, paragraphs, flesch, grade, keywords, summary, unique, avgWord: wc ? words.join('').length / wc : 0 };
}
const sidePanels = [];
function sidePanel(id, title, iconName) {
  const p = el('aside', { class: 'side-panel hidden', id });
  p.innerHTML = `<div class="sp-head">${icon(iconName)}<span>${esc(title)}</span><span class="spacer"></span><button class="icon-btn sm" data-close title="Close">${icon('close')}</button></div><div class="sp-body"></div>`;
  $('.ed-body').appendChild(p); sidePanels.push(p);
  $('[data-close]', p).onclick = () => closeSide(p);
  return p;
}
function openSide(p) {
  sidePanels.forEach(x => x !== p && closeSide(x));
  $('#commentsPanel').classList.add('hidden');
  p.classList.remove('hidden'); p._onOpen && p._onOpen();
  setTimeout(F.updateGuides, 50);
}
function toggleSide(p) { if (p.classList.contains('hidden')) openSide(p); else closeSide(p); }
function closeSide(p) { if (p.classList.contains('hidden')) return; p.classList.add('hidden'); p._onClose && p._onClose(); setTimeout(F.updateGuides, 50); }
new MutationObserver(() => { if (!$('#commentsPanel').classList.contains('hidden')) sidePanels.forEach(closeSide); }).observe($('#commentsPanel'), { attributes: true, attributeFilter: ['class'] });
const insights = sidePanel('insightsPanel', 'Writing insights', 'insight');
let lastAnalysis = null;
function renderInsights() {
  if (insights.classList.contains('hidden') || !cur()) return;
  const A = lastAnalysis = analyze();
  const label = !A.wc ? '—' : A.flesch >= 80 ? 'Very easy' : A.flesch >= 65 ? 'Easy' : A.flesch >= 50 ? 'Fairly difficult' : A.flesch >= 30 ? 'Difficult' : 'Very difficult';
  const counts = {}; A.issues.forEach(i => counts[i.cat] = (counts[i.cat] || 0) + 1);
  const t = m => m < 1 ? `${Math.max(A.wc ? 1 : 0, Math.round(m * 60))} sec` : `${Math.round(m)} min`;
  const body = $('.sp-body', insights), st = body.scrollTop;
  const shown = A.issues.map((i, k) => ({ i, k })).filter(x => !insightOff.has(x.i.cat)).slice(0, 80);
  body.innerHTML = `
    <div class="ins-score">
      <div class="gauge" style="--deg:${Math.round(A.flesch * 3.6)}deg"><b>${Math.round(A.flesch)}</b><span>score</span></div>
      <div><div class="ins-label">${label}</div><div class="muted">Grade ${A.grade.toFixed(1)} reading level</div><div class="muted">${A.wc ? (A.flesch >= 60 ? 'Clear for most readers 👍' : 'Try shorter sentences and words') : 'Start writing to see analysis'}</div></div>
    </div>
    <div class="ins-grid">
      <div><b>${fmtN(A.wc)}</b><span>Words</span></div><div><b>${fmtN(A.sc)}</b><span>Sentences</span></div><div><b>${fmtN(A.paragraphs)}</b><span>Paragraphs</span></div>
      <div><b>${t(A.wc / 238)}</b><span>Reading time</span></div><div><b>${t(A.wc / 140)}</b><span>Speaking time</span></div><div><b>${A.sc ? (A.wc / A.sc).toFixed(1) : 0}</b><span>Words/sentence</span></div>
      <div><b>${A.avgWord.toFixed(1)}</b><span>Letters/word</span></div><div><b>${fmtN(A.unique)}</b><span>Unique words</span></div><div><b>${A.wc ? Math.round(A.unique / A.wc * 100) : 0}%</b><span>Vocabulary</span></div>
    </div>
    <div class="ins-sec">Style suggestions</div>
    ${CATS.map(c => `<label class="ins-cat"><input type="checkbox" data-cat="${c.id}" ${insightOff.has(c.id) ? '' : 'checked'}><span class="sw hl-${c.id}"></span><span class="nm">${c.label}<small>${c.hint}</small></span><b>${counts[c.id] || 0}</b></label>`).join('')}
    <div class="ins-issues">${shown.map(({ i, k }) => `<div class="ins-issue" data-k="${k}"><span class="sw hl-${i.cat}"></span><span class="tx">${esc(i.text.length > 90 ? i.text.slice(0, 88) + '…' : i.text)}</span>${i.fix !== undefined ? `<button class="chip sm" data-fix="${k}" title="Replace with “${esc(i.fix)}”">→ ${esc(i.fix)}</button>` : ''}</div>`).join('') || (A.wc ? '<div class="muted pad">No issues found — nice writing! ✨</div>' : '')}</div>
    <div class="ins-sec">Top keywords</div>
    <div class="chips">${A.keywords.map(([w, n]) => `<button class="chip" data-kw="${esc(w)}" title="Find “${esc(w)}”">${esc(w)} <small>${n}</small></button>`).join('') || '<span class="muted">—</span>'}</div>
    <div class="ins-sec">Auto summary</div>
    <div class="ins-summary">${A.summary.length ? A.summary.map(s => `<p>${esc(s)}</p>`).join('') : '<span class="muted">Write a few sentences to get an automatic summary.</span>'}</div>
    ${A.summary.length ? `<div class="row-btns"><button class="btn sm" data-act="ins-sum">Insert at top</button><button class="btn sm text" data-act="copy-sum">Copy</button></div>` : ''}`;
  body.scrollTop = st;
  paintInsights();
}
function paintInsights() {
  for (const c of CATS) setHL('ins-' + c.id, null);
  if (!lastAnalysis || insights.classList.contains('hidden')) return;
  const by = {};
  for (const i of lastAnalysis.issues) { if (insightOff.has(i.cat)) continue; const r = lastAnalysis.tm.range(i.a, i.b); if (r) (by[i.cat] = by[i.cat] || []).push(r); }
  for (const k in by) setHL('ins-' + k, by[k]);
}
insights._onOpen = renderInsights;
insights._onClose = () => { for (const c of CATS) setHL('ins-' + c.id, null); };
const renderInsightsSoon = debounce(renderInsights, 900);
on.edit.push(() => { if (!insights.classList.contains('hidden')) renderInsightsSoon(); });
insights.addEventListener('change', e => {
  const c = e.target.dataset.cat; if (!c) return;
  if (e.target.checked) insightOff.delete(c); else insightOff.add(c);
  localStorage.setItem('folio.insightOff', JSON.stringify([...insightOff])); renderInsights();
});
function selectRange(r) {
  if (!r) return;
  const s = getSelection(); content.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(r);
  scrollToRange(r);
}
function scrollToRange(r) {
  const rect = r.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
  if (rect.top < cr.top + 50 || rect.bottom > cr.bottom - 50) canvas.scrollBy({ top: rect.top - cr.top - cr.height / 3, behavior: 'smooth' });
}
insights.addEventListener('click', e => {
  const fx = e.target.closest('[data-fix]');
  if (fx) {
    const i = lastAnalysis.issues[+fx.dataset.fix]; const r = lastAnalysis.tm.range(i.a, i.b); if (!r || F.readOnly) return;
    let rep = i.fix; if (/^[A-Z]/.test(i.text)) rep = rep.charAt(0).toUpperCase() + rep.slice(1);
    selectRange(r); document.execCommand('insertText', false, rep); F.onEdit(); renderInsights(); return;
  }
  const it = e.target.closest('.ins-issue');
  if (it) { const i = lastAnalysis.issues[+it.dataset.k]; selectRange(lastAnalysis.tm.range(i.a, i.b)); return; }
  const kw = e.target.closest('[data-kw]');
  if (kw) { F.openFind(false); const fi = $('#findInput'); fi.value = kw.dataset.kw; fi.dispatchEvent(new Event('input')); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  if (a.dataset.act === 'copy-sum') navigator.clipboard?.writeText(lastAnalysis.summary.join(' ')).then(() => toast('Summary copied'));
  if (a.dataset.act === 'ins-sum' && !F.readOnly) {
    const first = content.firstElementChild;
    const box = el('div', { class: 'callout note' }, `<p><b>Summary</b></p><p>${esc(lastAnalysis.summary.join(' '))}</p>`);
    let anchor = first && first.matches('.title') ? first : null;
    if (anchor && anchor.nextElementSibling?.matches('.subtitle')) anchor = anchor.nextElementSibling;
    if (anchor) anchor.after(box); else content.prepend(box);
    F.onEdit(); toast('Summary inserted');
  }
});
on.closed.push(() => closeSide(insights));

/* =========================================================
   Read aloud (text-to-speech with word highlighting)
   ========================================================= */
const tts = { on: false, queue: [], idx: 0, tm: null, rate: +(localStorage.getItem('folio.ttsRate') || 1), voice: localStorage.getItem('folio.ttsVoice') || '', bar: null, keep: [] };
function rangeOffset(tm, node, offset) {
  if (node.nodeType === 3) { const e = tm.nodes.find(x => x.node === node); if (e) return e.start + offset; }
  const r = document.createRange(); try { r.setStart(node, offset); } catch { return 0; }
  for (const e of tm.nodes) { if (r.comparePoint(e.node, 0) >= 0) return e.start; }
  return tm.text.length;
}
function readAloud(selOnly) {
  if (!('speechSynthesis' in window)) { toast('Read aloud is not supported in this browser'); return; }
  stopReading(true);
  const tm = textMap(); if (!tm.text.trim()) { toast('Nothing to read yet'); return; }
  const s = getSelection();
  let a = 0, b = tm.text.length;
  if (s.rangeCount && editableOf(s.anchorNode) === content) {
    const r = s.getRangeAt(0);
    a = rangeOffset(tm, r.startContainer, r.startOffset);
    if (!r.collapsed) b = rangeOffset(tm, r.endContainer, r.endOffset);
    else a = tm.text.lastIndexOf('\n', a - 1) + 1;
    if (a >= tm.text.length - 1) a = 0;
  }
  const chunks = []; const re = /[^.!?\n]+[.!?]*["'”’)]*\s*/g; re.lastIndex = a; let m;
  while ((m = re.exec(tm.text)) && m.index < b) { const end = Math.min(b, m.index + m[0].length); const t = tm.text.slice(m.index, end); if (t.trim()) chunks.push({ a: m.index, b: end, t }); }
  if (!chunks.length) { toast('Nothing to read here'); return; }
  Object.assign(tts, { on: true, queue: chunks, idx: 0, tm, paused: false });
  showTtsBar(); speakNext();
}
function speakNext() {
  if (!tts.on) return;
  const c = tts.queue[tts.idx];
  if (!c) { stopReading(true); toast('Finished reading'); return; }
  const u = new SpeechSynthesisUtterance(c.t);
  u.rate = tts.rate;
  const v = speechSynthesis.getVoices().find(x => x.name === tts.voice); if (v) u.voice = v;
  u.onboundary = e => {
    if (e.name && e.name !== 'word') return;
    const s = c.a + e.charIndex, w = c.t.slice(e.charIndex).match(/^\S+/);
    const r = tts.tm.range(s, s + (e.charLength || (w ? w[0].length : 1)));
    setHL('tts-word', r ? [r] : null);
  };
  u.onstart = () => { const r = tts.tm.range(c.a, c.b); setHL('tts-sent', r ? [r] : null); if (r) scrollToRange(r); updTtsBar(); };
  u.onend = () => { if (!tts.on || u._skip) return; tts.idx++; speakNext(); };
  u.onerror = e => { if (u._skip) return; if (e.error !== 'interrupted' && e.error !== 'canceled') { toast('Read aloud stopped: ' + e.error); stopReading(true); } };
  tts.keep = [u];
  speechSynthesis.speak(u);
}
function stopReading(silent) {
  const was = tts.on; tts.on = false;
  tts.keep.forEach(u => u._skip = true);
  try { speechSynthesis.cancel(); } catch {}
  setHL('tts-word', null); setHL('tts-sent', null);
  tts.bar && tts.bar.remove(); tts.bar = null;
  if (was && !silent) toast('Stopped reading');
}
function jumpTts(d) {
  if (!tts.on) return;
  tts.keep.forEach(u => u._skip = true);
  speechSynthesis.cancel();
  tts.idx = clamp(tts.idx + d, 0, tts.queue.length - 1); tts.paused = false;
  setTimeout(speakNext, 80);
}
function showTtsBar() {
  const b = tts.bar = el('div', { class: 'tts-bar' });
  const voices = speechSynthesis.getVoices();
  b.innerHTML = `<span class="tts-ic">${icon('speaker')}</span><button class="icon-btn sm" data-a="prev" title="Previous sentence">‹</button><button class="icon-btn sm" data-a="pp" title="Pause / resume"></button><button class="icon-btn sm" data-a="next" title="Next sentence">›</button><button class="icon-btn sm" data-a="stop" title="Stop">${icon('stop')}</button>
    <span class="tts-pos"></span>
    <select class="sel sm" data-a="rate" title="Speed">${[0.75, 1, 1.25, 1.5, 1.75, 2].map(r => `<option value="${r}" ${r === tts.rate ? 'selected' : ''}>${r}×</option>`).join('')}</select>
    ${voices.length ? `<select class="sel sm" data-a="voice" title="Voice" style="max-width:170px"><option value="">Default voice</option>${voices.map(v => `<option ${v.name === tts.voice ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>` : ''}`;
  document.body.appendChild(b);
  b.addEventListener('mousedown', e => { if (!e.target.closest('select')) e.preventDefault(); });
  b.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'stop') stopReading();
    else if (a === 'pp') { if (tts.paused) { speechSynthesis.resume(); tts.paused = false; } else { speechSynthesis.pause(); tts.paused = true; } updTtsBar(); }
    else if (a === 'prev') jumpTts(-1); else if (a === 'next') jumpTts(1);
  });
  b.addEventListener('change', e => {
    const a = e.target.dataset.a;
    if (a === 'rate') { tts.rate = +e.target.value; localStorage.setItem('folio.ttsRate', tts.rate); jumpTts(0); }
    if (a === 'voice') { tts.voice = e.target.value; localStorage.setItem('folio.ttsVoice', tts.voice); jumpTts(0); }
  });
  updTtsBar();
}
function updTtsBar() {
  if (!tts.bar) return;
  $('.tts-pos', tts.bar).textContent = `${tts.idx + 1} / ${tts.queue.length}`;
  $('[data-a="pp"]', tts.bar).innerHTML = icon(tts.paused ? 'play' : 'pause');
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();
on.closed.push(() => stopReading(true));

/* =========================================================
   Voice typing (dictation)
   ========================================================= */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const dict = { rec: null, on: false, ui: null };
const SPOKEN = [[/\s*\b(new paragraph|new line|next line)\b\s*/gi, '\n'], [/\s*\b(period|full stop)\b/gi, '.'], [/\s*\bcomma\b/gi, ','], [/\s*\bquestion mark\b/gi, '?'], [/\s*\bexclamation (mark|point)\b/gi, '!'], [/\s*\bsemicolon\b/gi, ';'], [/\s*\bcolon\b/gi, ':']];
function toggleDictation() {
  if (dict.on) { stopDictation(); return; }
  if (!SR) { toast('Voice typing is not supported in this browser — try Chrome or Edge', 4500); return; }
  if (F.readOnly) { toast('Switch to Editing mode to use voice typing'); return; }
  const rec = dict.rec = new SR();
  rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) dictInsert(r[0].transcript); else interim += r[0].transcript;
    }
    if (dict.ui) $('.dict-text', dict.ui).textContent = interim || 'Listening…';
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('Microphone access was blocked'); stopDictation(); }
    else if (e.error === 'network') { toast('Voice typing needs an internet connection in this browser', 4500); stopDictation(); }
  };
  rec.onend = () => { if (dict.on) { try { rec.start(); } catch {} } };
  try { rec.start(); } catch { toast('Could not start voice typing'); return; }
  dict.on = true;
  dict.ui = el('div', { class: 'dict-ui' }, `<span class="dict-dot"></span><span class="dict-text">Listening…</span><button class="btn sm">Stop</button>`);
  $('button', dict.ui).onclick = stopDictation; document.body.appendChild(dict.ui);
  toast('Speak now — say “period”, “comma” or “new line” for punctuation', 4000);
}
function dictInsert(t) {
  for (const [re, v] of SPOKEN) t = t.replace(re, v);
  t = t.trim(); if (!t) return;
  restoreSel();
  const s = getSelection(); if (!s.rangeCount) return;
  const r = s.getRangeAt(0); const pre = r.startContainer.nodeType === 3 ? r.startContainer.data.slice(0, r.startOffset).replace(ZW, '') : '';
  if (!pre.trim() || /[.!?]\s*$/.test(pre)) t = t.charAt(0).toUpperCase() + t.slice(1);
  t.split('\n').forEach((p, i) => {
    if (i > 0) document.execCommand('insertParagraph');
    if (p.trim()) document.execCommand('insertText', false, (i === 0 && pre && !/\s$/.test(pre) && !/^[.,!?:;]/.test(p) ? ' ' : '') + p.trim() + ' ');
  });
  F.onEdit();
}
function stopDictation() { dict.on = false; try { dict.rec && dict.rec.stop(); } catch {} dict.ui && dict.ui.remove(); dict.ui = null; }
on.closed.push(stopDictation);

/* =========================================================
   Equations (LaTeX-style, rendered offline)
   ========================================================= */
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const SYM = { times: '×', div: '÷', pm: '±', mp: '∓', cdot: '·', ast: '∗', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', infty: '∞', partial: '∂', nabla: '∇', in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖', forall: '∀', exists: '∃', nexists: '∄', to: '→', rightarrow: '→', leftarrow: '←', gets: '←', Rightarrow: '⇒', Leftarrow: '⇐', implies: '⇒', iff: '⇔', Leftrightarrow: '⇔', leftrightarrow: '↔', mapsto: '↦', uparrow: '↑', downarrow: '↓', ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', circ: '∘', bullet: '•', angle: '∠', perp: '⊥', parallel: '∥', therefore: '∴', because: '∵', emptyset: '∅', varnothing: '∅', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', prime: '′', degree: '°', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨', oplus: '⊕', otimes: '⊗', star: '⋆', dagger: '†', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', mid: '∣', vert: '|', Vert: '‖', backslash: '∖', quad: ' ', qquad: '  ', ',': ' ', ':': ' ', ';': ' ', ' ': ' ', '!': '', '{': '{', '}': '}', '%': '%', '$': '$', '#': '#', '&': '&amp;', '_': '_', '|': '‖', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ' };
const BIGOPS = { sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂' };
const FUNCS = new Set(['lim', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'lg', 'exp', 'max', 'min', 'sup', 'inf', 'det', 'deg', 'gcd', 'arg', 'dim', 'ker', 'mod', 'Pr']);
const ACCENT = { vec: '⃗', hat: '̂', bar: '̅', tilde: '̃', dot: '̇', ddot: '̈' };
function texToHtml(src) {
  const s = String(src); let i = 0;
  const raw = () => { if (s[i] !== '{') return s[i++] || ''; let d = 0, t = ''; i++; while (i < s.length) { if (s[i] === '{') d++; else if (s[i] === '}') { if (!d) break; d--; } t += s[i++]; } i++; return t; };
  const group = () => { while (s[i] === ' ') i++; if (s[i] === '{') { i++; const h = seq('}'); i++; return h; } return atom(); };
  function atom() {
    const c = s[i];
    if (c === undefined) return '';
    if (c === '\\') {
      i++; let name = '';
      if (/[a-zA-Z]/.test(s[i] || '')) { while (/[a-zA-Z]/.test(s[i] || '')) name += s[i++]; } else name = s[i++] || '';
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { const a = group(), b = group(); return `<span class="m-frac"><span>${a}</span><span>${b}</span></span>`; }
      if (name === 'binom') { const a = group(), b = group(); return `(<span class="m-frac m-binom"><span>${a}</span><span>${b}</span></span>)`; }
      if (name === 'sqrt') {
        let idx = ''; if (s[i] === '[') { i++; let t = ''; while (i < s.length && s[i] !== ']') t += s[i++]; i++; idx = `<sup class="m-idx">${esc(t)}</sup>`; }
        return `<span class="m-sqrt">${idx}<span class="m-rad">√</span><span class="m-body">${group()}</span></span>`;
      }
      if (['text', 'textrm', 'mathrm', 'operatorname', 'textit', 'mbox'].includes(name)) return `<span class="m-text">${esc(raw())}</span>`;
      if (name === 'mathbf' || name === 'textbf' || name === 'boldsymbol') return `<b>${group()}</b>`;
      if (name === 'mathbb') { const t = raw(); return t.split('').map(ch => SYM[ch] && /[NZQRC]/.test(ch) ? SYM[ch] : esc(ch)).join(''); }
      if (name === 'overline') return `<span style="text-decoration:overline">${group()}</span>`;
      if (name === 'underline') return `<span style="text-decoration:underline">${group()}</span>`;
      if (ACCENT[name]) { const g = group(); return g + ACCENT[name]; }
      if (name === 'left' || name === 'right' || name === 'big' || name === 'Big' || name === 'bigg') {
        while (s[i] === ' ') i++;
        let d = s[i++] || ''; if (d === '\\') { let n = ''; while (/[a-zA-Z{}|]/.test(s[i] || '') && (n === '' || /[a-zA-Z]/.test(s[i]))) n += s[i++]; d = SYM[n] || n; }
        return d === '.' ? '' : `<span class="m-delim">${esc(d)}</span>`;
      }
      if (GREEK[name]) return /^[a-z]/.test(name) ? `<i>${GREEK[name]}</i>` : GREEK[name];
      if (BIGOPS[name]) return `<span class="m-big">${BIGOPS[name]}</span>`;
      if (FUNCS.has(name)) return `<span class="m-fn">${name}</span> `;
      if (SYM[name] !== undefined) return /^(times|div|pm|mp|cdot|le|leq|ge|geq|ne|neq|approx|equiv|sim|to|rightarrow|leftarrow|Rightarrow|implies|iff|in|notin|subset|subseteq|cup|cap|propto|cong)$/.test(name) ? ` ${SYM[name]} ` : SYM[name];
      return esc('\\' + name);
    }
    i++;
    if (c === '{') { const h = seq('}'); i++; return h; }
    if (/[a-zA-Z]/.test(c)) return `<i>${c}</i>`;
    if (c === '-') return ' − ';
    if (c === '*') return '∗';
    if (c === "'") return '′';
    if ('=<>+'.includes(c)) return ` ${esc(c)} `;
    if (c === ' ') return '';
    return esc(c);
  }
  function seq(end) {
    let h = '';
    while (i < s.length && s[i] !== end) {
      if (s[i] === '^' || s[i] === '_') { const t = s[i++]; const g = group(); h += t === '^' ? `<sup>${g}</sup>` : `<sub>${g}</sub>`; }
      else h += atom();
    }
    return h;
  }
  return seq(undefined);
}
const mathHtml = (tex, block) => {
  const span = `<span class="math" contenteditable="false" data-tex="${esc(tex)}">${texToHtml(tex)}</span>`;
  return block ? `<p class="math-block">${span}</p><p><br></p>` : span + '​';
};
function openEquation(target) {
  if (F.readOnly) return;
  const tex = target ? target.dataset.tex : '';
  const block = target ? !!target.closest('.math-block') : false;
  const opts = el('div', { class: 'src-row' }, `<label><input type="radio" name="mdisp" value="inline" ${block ? '' : 'checked'}> Inline (in a sentence)</label><label><input type="radio" name="mdisp" value="block" ${block ? 'checked' : ''}> Display (own line, centred)</label>`);
  const symbols = ['\\frac{a}{b}', 'x^{2}', 'x_{i}', '\\sqrt{x}', '\\sum_{i=1}^{n}', '\\int_{a}^{b}', '\\lim_{x \\to 0}', '\\alpha', '\\beta', '\\pi', '\\theta', '\\infty', '\\pm', '\\times', '\\le', '\\ge', '\\ne', '\\approx', '\\rightarrow', '\\in', '\\Delta', '\\vec{v}'];
  sourcePanel({
    title: target ? 'Edit equation' : 'Insert equation', width: 820, editorLabel: 'Equation (LaTeX style)', value: tex, placeholder: 'e.g. x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}',
    options: opts,
    examples: [['Quadratic', 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'], ['Pythagoras', 'a^2 + b^2 = c^2'], ['Euler', 'e^{i\\pi} + 1 = 0'], ['Sum', '\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}'], ['Integral', '\\int_{0}^{\\infty} e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}'], ['Einstein', 'E = mc^2'], ['Limit', '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1']],
    help: `<div class="sym-grid">${symbols.map(x => `<button class="chip sm" data-ins="${esc(x)}" title="${esc(x)}">${texToHtml(x)}</button>`).join('')}</div>`,
    render: async v => { if (!v.trim()) throw new Error('Type an equation'); const n = el('div', { class: 'doc math-prev' }, `<span class="math">${texToHtml(v)}</span>`); return { node: n }; },
    insertLabel: target ? 'Update' : 'Insert',
    onInsert: (_, v) => {
      const blk = document.querySelector('input[name="mdisp"]:checked')?.value === 'block';
      const html = mathHtml(v.trim(), blk);
      if (target) replaceOrInsert(target.closest('.math-block') || target, html);
      else if (blk) insertHtmlAtCaret(html);
      else insertNodesAtCaret(mathHtml(v.trim(), false).replace(ZW, '') + '\u00a0');
    },
  });
  setTimeout(() => $$('.sym-grid [data-ins]').forEach(b => b.onclick = () => { const ta = $('.src-ta'); ta.focus(); document.execCommand('insertText', false, b.dataset.ins); ta.dispatchEvent(new Event('input')); }), 30);
}

/* =========================================================
   Diagrams: flowcharts & mind maps from plain text
   ========================================================= */
const THEMES = {
  Indigo: { fill: '#eef2ff', stroke: '#5046e5', text: '#1e1b4b', edge: '#6366f1', root: '#5046e5', rootText: '#fff', pal: ['#5046e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'] },
  Ocean: { fill: '#e0f2fe', stroke: '#0284c7', text: '#0c4a6e', edge: '#0ea5e9', root: '#0369a1', rootText: '#fff', pal: ['#0369a1', '#0891b2', '#14b8a6', '#22c55e', '#6366f1', '#0ea5e9'] },
  Forest: { fill: '#ecfdf5', stroke: '#059669', text: '#064e3b', edge: '#10b981', root: '#047857', rootText: '#fff', pal: ['#047857', '#65a30d', '#0d9488', '#ca8a04', '#15803d', '#0891b2'] },
  Sunset: { fill: '#fff7ed', stroke: '#ea580c', text: '#7c2d12', edge: '#f97316', root: '#c2410c', rootText: '#fff', pal: ['#c2410c', '#db2777', '#d97706', '#dc2626', '#9333ea', '#ea580c'] },
  Mono: { fill: '#ffffff', stroke: '#374151', text: '#111827', edge: '#4b5563', root: '#111827', rootText: '#fff', pal: ['#111827', '#374151', '#4b5563', '#6b7280', '#1f2937', '#9ca3af'] },
};
const DFONT = '13px "Segoe UI", Arial, sans-serif';
function parseNodeTok(t) {
  t = t.trim();
  let m;
  if ((m = t.match(/^\(\((.+)\)\)$/))) return { label: m[1].trim(), shape: 'circle' };
  if ((m = t.match(/^\{(.+)\}$/))) return { label: m[1].trim(), shape: 'diamond' };
  if ((m = t.match(/^\((.+)\)$/))) return { label: m[1].trim(), shape: 'round' };
  if ((m = t.match(/^\[(.+)\]$/))) return { label: m[1].trim(), shape: 'box' };
  return { label: t, shape: null };
}
function parseFlow(src) {
  const nodes = new Map(), edges = []; let dir = 'TD';
  const node = tok => { const p = parseNodeTok(tok); if (!p.label) return null; let n = nodes.get(p.label); if (!n) { n = { id: p.label, label: p.label, shape: p.shape || 'box', order: nodes.size }; nodes.set(p.label, n); } else if (p.shape) n.shape = p.shape; return n; };
  for (let line of src.split('\n')) {
    line = line.replace(/%%.*$/, '').trim(); if (!line) continue;
    const dm = line.match(/^(direction\s*:?\s*)?(TD|TB|LR|RL|BT)$/i); if (dm) { dir = /LR|RL/i.test(dm[2]) ? 'LR' : 'TD'; continue; }
    let label = null; const lm = line.match(/^(.*(?:->|=>|→).*?)\s*:\s*([^:>]+)$/); if (lm) { line = lm[1]; label = lm[2].trim(); }
    const parts = line.split(/\s*(?:-->|->|=>|→)\s*/);
    const ns = parts.map(node).filter(Boolean);
    for (let k = 0; k + 1 < ns.length; k++) edges.push({ from: ns[k], to: ns[k + 1], label: k === ns.length - 2 ? label : null });
  }
  if (!nodes.size) throw new Error('Write steps like: Start -> Step -> End');
  return { nodes: [...nodes.values()], edges, dir };
}
function layoutFlow({ nodes, edges, dir }, th) {
  for (const n of nodes) {
    const tw = textWidth(n.label, DFONT);
    if (n.shape === 'diamond') { n.w = Math.max(110, tw + 56); n.h = 64; }
    else if (n.shape === 'circle') { n.w = n.h = Math.max(64, tw + 28); }
    else { n.w = Math.max(96, tw + 30); n.h = 42; }
  }
  // break cycles (DFS) then longest-path layering
  const out = new Map(nodes.map(n => [n, []])); edges.forEach(e => out.get(e.from).push(e));
  const state = new Map(); const back = new Set();
  const dfs = n => { state.set(n, 1); for (const e of out.get(n)) { const s = state.get(e.to); if (s === 1) back.add(e); else if (!s) dfs(e.to); } state.set(n, 2); };
  nodes.forEach(n => { if (!state.get(n)) dfs(n); });
  const fwd = edges.filter(e => !back.has(e) && e.from !== e.to);
  const layer = new Map(nodes.map(n => [n, 0]));
  for (let it = 0; it < nodes.length; it++) { let ch = false; for (const e of fwd) if (layer.get(e.to) < layer.get(e.from) + 1) { layer.set(e.to, layer.get(e.from) + 1); ch = true; } if (!ch) break; }
  const L = []; nodes.forEach(n => { const l = layer.get(n); (L[l] = L[l] || []).push(n); });
  for (let l = 0; l < L.length; l++) L[l] = L[l] || [];
  const pos = n => L[layer.get(n)].indexOf(n);
  for (let sweep = 0; sweep < 6; sweep++) {
    const down = sweep % 2 === 0;
    const order = down ? L.map((_, i) => i) : L.map((_, i) => L.length - 1 - i);
    for (const l of order) {
      const bc = new Map(L[l].map(n => {
        const nb = fwd.filter(e => down ? e.to === n : e.from === n).map(e => pos(down ? e.from : e.to));
        return [n, nb.length ? nb.reduce((a, b) => a + b, 0) / nb.length : pos(n)];
      }));
      L[l].sort((a, b) => bc.get(a) - bc.get(b));
    }
  }
  const LR = dir === 'LR', gapMain = LR ? 70 : 56, gapCross = LR ? 26 : 36, pad = 24;
  const mainSize = L.map(ns => Math.max(...ns.map(n => LR ? n.w : n.h), 0));
  const crossTot = L.map(ns => ns.reduce((a, n) => a + (LR ? n.h : n.w), 0) + gapCross * Math.max(0, ns.length - 1));
  const maxCross = Math.max(...crossTot);
  let main = pad;
  L.forEach((ns, l) => {
    let c = pad + (maxCross - crossTot[l]) / 2;
    for (const n of ns) {
      const cs = LR ? n.h : n.w;
      if (LR) { n.x = main + (mainSize[l] - n.w) / 2; n.y = c; } else { n.x = c; n.y = main + (mainSize[l] - n.h) / 2; }
      c += cs + gapCross;
    }
    main += mainSize[l] + gapMain;
  });
  const W = (LR ? main - gapMain : maxCross) + pad * 2 - (LR ? 0 : 0) + (LR ? 0 : pad * 0), Hh = (LR ? maxCross : main - gapMain) + pad;
  const loops = back.size > 0 || edges.some(e => e.from === e.to);
  const width = Math.ceil((LR ? main - gapMain + pad : maxCross + pad * 2) + (loops && !LR ? 56 : 0)), height = Math.ceil((LR ? maxCross + pad * 2 : main - gapMain + pad) + (loops && LR ? 50 : 0));
  void W; void Hh;
  let svg = '';
  const cx = n => n.x + n.w / 2, cy = n => n.y + n.h / 2;
  for (const e of edges) {
    const a = e.from, b = e.to; let d, lx, ly;
    if (a === b) { const x = a.x + a.w, y = cy(a); d = `M${x} ${y - 8} C${x + 40} ${y - 30} ${x + 40} ${y + 30} ${x} ${y + 8}`; lx = x + 34; ly = y; }
    else if (!back.has(e) && layer.get(b) > layer.get(a)) {
      if (LR) { const x1 = a.x + a.w, y1 = cy(a), x2 = b.x, y2 = cy(b), m = (x1 + x2) / 2; d = `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2 - 2} ${y2}`; lx = m; ly = (y1 + y2) / 2; }
      else { const x1 = cx(a), y1 = a.y + a.h, x2 = cx(b), y2 = b.y, m = (y1 + y2) / 2; d = `M${x1} ${y1} C${x1} ${m} ${x2} ${m} ${x2} ${y2 - 2}`; lx = (x1 + x2) / 2; ly = m; }
    } else {
      if (LR) { const x1 = cx(a), y1 = a.y + a.h, x2 = cx(b), y2 = b.y + b.h, o = Math.max(y1, y2) + 40; d = `M${x1} ${y1} C${x1} ${o} ${x2} ${o} ${x2} ${y2 + 2}`; lx = (x1 + x2) / 2; ly = o - 10; }
      else { const x1 = a.x + a.w, y1 = cy(a), x2 = b.x + b.w, y2 = cy(b), o = Math.max(x1, x2) + 50; d = `M${x1} ${y1} C${o} ${y1} ${o} ${y2} ${x2 + 2} ${y2}`; lx = o - 12; ly = (y1 + y2) / 2; }
    }
    svg += `<path d="${d}" fill="none" stroke="${th.edge}" stroke-width="1.8" marker-end="url(#ah)"/>`;
    if (e.label) { const tw = textWidth(e.label, '12px "Segoe UI", Arial, sans-serif'); svg += `<rect x="${lx - tw / 2 - 5}" y="${ly - 10}" width="${tw + 10}" height="20" rx="4" fill="#fff" stroke="${th.edge}" stroke-width=".6"/><text x="${lx}" y="${ly + 4}" font-size="12" text-anchor="middle" fill="${th.text}">${xmlEsc(e.label)}</text>`; }
  }
  for (const n of nodes) {
    const x = n.x, y = n.y, w = n.w, h = n.h;
    let shape;
    if (n.shape === 'diamond') shape = `<path d="M${x + w / 2} ${y} L${x + w} ${y + h / 2} L${x + w / 2} ${y + h} L${x} ${y + h / 2} Z" fill="${th.fill}" stroke="${th.stroke}" stroke-width="1.8"/>`;
    else if (n.shape === 'circle') shape = `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${w / 2}" fill="${th.root}" stroke="${th.stroke}" stroke-width="1.8"/>`;
    else shape = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${n.shape === 'round' ? h / 2 : 8}" fill="${th.fill}" stroke="${th.stroke}" stroke-width="1.8"/>`;
    svg += shape + `<text x="${x + w / 2}" y="${y + h / 2 + 4.5}" font-size="13" text-anchor="middle" fill="${n.shape === 'circle' ? th.rootText : th.text}">${xmlEsc(n.label)}</text>`;
  }
  return { svg, width, height };
}
function parseMind(src) {
  const lines = src.split('\n').filter(l => l.trim() && !/^\s*%%/.test(l));
  if (!lines.length) throw new Error('Write a topic, then indented sub-topics');
  const ind = l => l.match(/^\s*/)[0].replace(/\t/g, '  ').length;
  const clean = l => l.trim().replace(/^[-*•+]\s*/, '');
  const root = { label: clean(lines[0]), kids: [], depth: 0 };
  const stack = [{ n: root, i: ind(lines[0]) }];
  for (const l of lines.slice(1)) {
    const i = ind(l), n = { label: clean(l), kids: [] };
    while (stack.length > 1 && stack[stack.length - 1].i >= i) stack.pop();
    const p = stack[stack.length - 1].n; n.depth = p.depth + 1; p.kids.push(n); stack.push({ n, i });
  }
  return root;
}
function layoutMind(root, th) {
  const font = d => d === 0 ? 'bold 15px "Segoe UI", Arial, sans-serif' : d === 1 ? '600 13px "Segoe UI", Arial, sans-serif' : DFONT;
  const gapX = 46, gapY = 12, pad = 24;
  const size = n => { n.w = textWidth(n.label, font(n.depth)) + (n.depth === 0 ? 36 : 24); n.h = n.depth === 0 ? 46 : n.depth === 1 ? 36 : 30; n.kids.forEach(size); };
  size(root);
  const colW = []; const walkW = n => { colW[n.depth] = Math.max(colW[n.depth] || 0, n.w); n.kids.forEach(walkW); }; walkW(root);
  const colX = [pad]; for (let d = 1; d < colW.length; d++) colX[d] = colX[d - 1] + colW[d - 1] + gapX;
  let y = pad;
  const place = n => {
    if (!n.kids.length) { n.y = y; y += n.h + gapY; }
    else { n.kids.forEach(place); const f = n.kids[0], l = n.kids[n.kids.length - 1]; n.y = (f.y + f.h / 2 + l.y + l.h / 2) / 2 - n.h / 2; }
    n.x = colX[n.depth];
  };
  place(root);
  const width = Math.ceil(colX[colX.length - 1] + colW[colW.length - 1] + pad), height = Math.ceil(Math.max(y - gapY + pad, root.y + root.h + pad));
  let svg = '';
  const draw = (n, color) => {
    n.kids.forEach((k, i) => {
      const c = n.depth === 0 ? th.pal[i % th.pal.length] : color;
      const x1 = n.x + n.w, y1 = n.y + n.h / 2, x2 = k.x, y2 = k.y + k.h / 2, m = (x1 + x2) / 2;
      svg += `<path d="M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}" fill="none" stroke="${c}" stroke-width="${n.depth === 0 ? 2.4 : 1.6}" stroke-opacity=".85"/>`;
      draw(k, c);
    });
    if (n.depth === 0) svg += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${n.h / 2}" fill="${th.root}"/><text x="${n.x + n.w / 2}" y="${n.y + n.h / 2 + 5}" font-size="15" font-weight="bold" text-anchor="middle" fill="${th.rootText}">${xmlEsc(n.label)}</text>`;
    else if (n.depth === 1) svg += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" fill="#fff" stroke="${color}" stroke-width="2"/><text x="${n.x + n.w / 2}" y="${n.y + n.h / 2 + 4.5}" font-size="13" font-weight="600" text-anchor="middle" fill="${th.text}">${xmlEsc(n.label)}</text>`;
    else svg += `<text x="${n.x + 8}" y="${n.y + n.h / 2 + 4.5}" font-size="13" fill="${th.text}">${xmlEsc(n.label)}</text><line x1="${n.x}" x2="${n.x + n.w}" y1="${n.y + n.h - 3}" y2="${n.y + n.h - 3}" stroke="${color}" stroke-width="1.4"/>`;
  };
  draw(root, th.edge);
  return { svg, width, height };
}
function wrapSvg({ svg, width, height }, th, bg = '#ffffff') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Arial, sans-serif"><defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="${th ? th.edge : '#555'}"/></marker></defs>${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${svg}</svg>`;
}
function renderDiagram(src, opt) {
  const th = THEMES[opt.theme] || THEMES.Indigo;
  const mind = opt.type === 'mind' || (opt.type === 'auto' && !/->|=>|→/.test(src));
  const lay = mind ? layoutMind(parseMind(src), th) : layoutFlow(Object.assign(parseFlow(src), opt.dir && opt.dir !== 'auto' ? { dir: opt.dir } : {}), th);
  return { ...lay, svgText: wrapSvg(lay, th) };
}
function openDiagram(target) {
  if (F.readOnly) return;
  const src = target ? decodeAttr(target.dataset.src) : '';
  let opt = { type: 'auto', theme: 'Indigo', dir: 'auto' };
  try { if (target?.dataset.opt) opt = Object.assign(opt, JSON.parse(decodeAttr(target.dataset.opt))); } catch {}
  const opts = el('div', { class: 'src-row' }, `
    <label>Type <select class="sel sm" data-o="type"><option value="auto">Auto-detect</option><option value="flow">Flowchart</option><option value="mind">Mind map</option></select></label>
    <label>Direction <select class="sel sm" data-o="dir"><option value="auto">Auto</option><option value="TD">Top → down</option><option value="LR">Left → right</option></select></label>
    <label>Colours <select class="sel sm" data-o="theme">${Object.keys(THEMES).map(t => `<option>${t}</option>`).join('')}</select></label>`);
  $$('[data-o]', opts).forEach(s => s.value = opt[s.dataset.o]);
  const read = () => { $$('[data-o]', opts).forEach(s => opt[s.dataset.o] = s.value); return opt; };
  sourcePanel({
    title: target ? 'Edit diagram' : 'Insert diagram', editorLabel: 'Describe your diagram', value: src,
    placeholder: 'Start -> Sign in -> {Password OK?}\n{Password OK?} -> Dashboard : yes\n{Password OK?} -> Sign in : no',
    options: opts,
    examples: [
      ['Flowchart', '(Start) -> Sign in -> {Password OK?}\n{Password OK?} -> Dashboard : yes\n{Password OK?} -> Reset password : no\nReset password -> Sign in\nDashboard -> ((Done))'],
      ['Process (left → right)', 'LR\nIdea -> Research -> Draft -> Review -> Publish\nReview -> Draft : changes'],
      ['Mind map', 'Product launch\n  Marketing\n    Social media\n    Email campaign\n    Press release\n  Engineering\n    Final QA\n    Release build\n  Support\n    Help articles\n    Training'],
      ['Org chart', 'CEO -> CTO\nCEO -> CFO\nCEO -> COO\nCTO -> Engineering\nCTO -> Design\nCOO -> Operations'],
    ],
    help: '<b>Flowchart:</b> connect steps with <code>-&gt;</code>. Shapes: <code>[box]</code> <code>(rounded)</code> <code>{decision}</code> <code>((circle))</code>. Add a label with <code>A -&gt; B : label</code>. Put <code>LR</code> on a line for left-to-right.<br><b>Mind map:</b> a topic on the first line, then indented sub-topics.',
    render: async v => { const r = renderDiagram(v, read()); const n = el('div', { class: 'svg-prev' }, r.svgText); return { node: n, r }; },
    insertLabel: target ? 'Update' : 'Insert',
    onInsert: async (last, v) => {
      const r = last.r, png = await svgToPng(r.svgText, r.width, r.height);
      const w = target ? Math.min(parseFloat(target.style.width) || r.width, r.width) : Math.min(r.width, 624);
      replaceOrInsert(target, smartImgHtml('diagram', v, png, w, read()));
    },
  });
}

/* =========================================================
   Charts (bar, column, line, area, pie, doughnut)
   ========================================================= */
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  const delim = text.includes('\t') ? '\t' : (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length ? ';' : ',');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(f.trim()); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f.trim()); f = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f.trim()); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
const num = v => { const x = parseFloat(String(v).replace(/[,\s$€£¥%]/g, '')); return isFinite(x) ? x : NaN; };
function niceScale(min, max, ticks = 5) {
  if (min === max) { max = min + 1; }
  const range = max - min, rough = range / ticks, p = Math.pow(10, Math.floor(Math.log10(rough))), f = rough / p;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = []; for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}
const short = v => Math.abs(v) >= 1e9 ? +(v / 1e9).toFixed(1) + 'B' : Math.abs(v) >= 1e6 ? +(v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? +(v / 1e3).toFixed(1) + 'K' : String(+v.toFixed(2));
function renderChart(text, opt) {
  const rows = parseCsv(text.trim());
  if (rows.length < 1) throw new Error('Enter data: one row per label, e.g. "Jan, 120"');
  let header = null;
  if (rows[0].slice(1).some(c => isNaN(num(c)))) header = rows.shift();
  const labels = rows.map(r => r[0]);
  const nS = Math.max(...rows.map(r => r.length)) - 1;
  if (nS < 1) throw new Error('Each row needs a label and at least one number');
  const series = []; for (let s = 0; s < nS; s++) series.push({ name: header ? header[s + 1] || `Series ${s + 1}` : `Series ${s + 1}`, vals: rows.map(r => num(r[s + 1])) });
  if (series.every(s => s.vals.every(v => isNaN(v)))) throw new Error('No numbers found');
  const th = THEMES[opt.theme] || THEMES.Indigo, pal = th.pal;
  const W = 640, H = 380, t = opt.title || '';
  let svg = '', top = t ? 44 : 18;
  if (t) svg += `<text x="${W / 2}" y="28" font-size="17" font-weight="600" text-anchor="middle" fill="#202124">${xmlEsc(t)}</text>`;
  const legend = (x, y, items, vertical) => { let s = '', cx = x; items.forEach((it, i) => { const tw = textWidth(it, '12px Segoe UI, Arial'); if (vertical) { s += `<rect x="${x}" y="${y + i * 22}" width="12" height="12" rx="2" fill="${pal[i % pal.length]}"/><text x="${x + 18}" y="${y + i * 22 + 10.5}" font-size="12" fill="#3c4043">${xmlEsc(it)}</text>`; } else { s += `<rect x="${cx}" y="${y}" width="12" height="12" rx="2" fill="${pal[i % pal.length]}"/><text x="${cx + 17}" y="${y + 10.5}" font-size="12" fill="#3c4043">${xmlEsc(it)}</text>`; cx += tw + 40; } }); return s; };
  if (opt.type === 'pie' || opt.type === 'doughnut') {
    const vals = series[0].vals.map(v => isNaN(v) || v < 0 ? 0 : v), tot = vals.reduce((a, b) => a + b, 0) || 1;
    const R = Math.min(140, (H - top - 20) / 2), cx = 40 + R + 20, cy = top + (H - top) / 2;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 + v / tot * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, r) => `${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r}`;
      if (v > 0) {
        if (v === tot) svg += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${pal[i % pal.length]}"/>`;
        else svg += `<path d="M${cx} ${cy} L${p(a0, R)} A${R} ${R} 0 ${large} 1 ${p(a1, R)} Z" fill="${pal[i % pal.length]}" stroke="#fff" stroke-width="2"/>`;
        const pct = v / tot * 100; if (pct >= 4) { const m = (a0 + a1) / 2, rr = opt.type === 'doughnut' ? R * .78 : R * .62; svg += `<text x="${cx + Math.cos(m) * rr}" y="${cy + Math.sin(m) * rr + 4}" font-size="12" font-weight="600" text-anchor="middle" fill="#fff">${Math.round(pct)}%</text>`; }
      }
      a0 = a1;
    });
    if (opt.type === 'doughnut') svg += `<circle cx="${cx}" cy="${cy}" r="${R * .55}" fill="#fff"/><text x="${cx}" y="${cy + 6}" font-size="18" font-weight="600" text-anchor="middle" fill="#202124">${short(tot)}</text>`;
    svg += legend(cx + R + 50, cy - labels.length * 11, labels.map((l, i) => `${l} — ${short(vals[i])}`), true);
    return { svg, width: W, height: H };
  }
  const all = series.flatMap(s => s.vals.filter(v => !isNaN(v)));
  const ticks = niceScale(Math.min(0, ...all), Math.max(0, ...all));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const showLeg = series.length > 1, bottom = H - (showLeg ? 52 : 34);
  if (opt.type === 'bar') {
    const left = 18 + Math.min(150, Math.max(...labels.map(l => textWidth(l, '12px Segoe UI, Arial')))) + 10, right = W - 24;
    const X = v => left + (v - lo) / (hi - lo) * (right - left);
    ticks.forEach(v => { svg += `<line x1="${X(v)}" x2="${X(v)}" y1="${top}" y2="${bottom}" stroke="#e8eaed"/><text x="${X(v)}" y="${bottom + 16}" font-size="11" text-anchor="middle" fill="#5f6368">${short(v)}</text>`; });
    const band = (bottom - top) / labels.length, bw = band * .7 / series.length;
    labels.forEach((l, i) => {
      svg += `<text x="${left - 8}" y="${top + band * i + band / 2 + 4}" font-size="12" text-anchor="end" fill="#3c4043">${xmlEsc(l)}</text>`;
      series.forEach((s, k) => { const v = s.vals[i]; if (isNaN(v)) return; const y = top + band * i + band * .15 + k * bw; svg += `<rect x="${Math.min(X(0), X(v))}" y="${y}" width="${Math.abs(X(v) - X(0))}" height="${bw - 2}" rx="2" fill="${pal[k % pal.length]}"/>`; });
    });
    svg += `<line x1="${X(0)}" x2="${X(0)}" y1="${top}" y2="${bottom}" stroke="#9aa0a6"/>`;
  } else {
    const left = 18 + Math.max(...ticks.map(v => textWidth(short(v), '11px Segoe UI, Arial'))) + 8, right = W - 20;
    const Y = v => bottom - (v - lo) / (hi - lo) * (bottom - top);
    ticks.forEach(v => { svg += `<line x1="${left}" x2="${right}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e8eaed"/><text x="${left - 8}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="#5f6368">${short(v)}</text>`; });
    const band = (right - left) / labels.length;
    const every = Math.ceil(labels.length / Math.floor((right - left) / 60));
    labels.forEach((l, i) => { if (i % every === 0) svg += `<text x="${left + band * i + band / 2}" y="${bottom + 16}" font-size="11.5" text-anchor="middle" fill="#3c4043">${xmlEsc(l.length > 14 ? l.slice(0, 13) + '…' : l)}</text>`; });
    if (opt.type === 'column') {
      const bw = band * .72 / series.length;
      series.forEach((s, k) => s.vals.forEach((v, i) => { if (isNaN(v)) return; const x = left + band * i + band * .14 + k * bw; svg += `<rect x="${x}" y="${Math.min(Y(0), Y(v))}" width="${bw - 2}" height="${Math.abs(Y(v) - Y(0))}" rx="2" fill="${pal[k % pal.length]}"/>`; }));
    } else {
      series.forEach((s, k) => {
        const pts = s.vals.map((v, i) => isNaN(v) ? null : [left + band * i + band / 2, Y(v)]).filter(Boolean);
        if (!pts.length) return;
        const c = pal[k % pal.length];
        if (opt.type === 'area') svg += `<path d="M${pts[0][0]} ${Y(Math.max(lo, 0))} ${pts.map(p => `L${p[0]} ${p[1]}`).join(' ')} L${pts[pts.length - 1][0]} ${Y(Math.max(lo, 0))} Z" fill="${c}" fill-opacity=".18"/>`;
        svg += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
        pts.forEach(p => { svg += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#fff" stroke="${c}" stroke-width="2"/>`; });
      });
    }
    svg += `<line x1="${left}" x2="${right}" y1="${Y(Math.max(lo, 0))}" y2="${Y(Math.max(lo, 0))}" stroke="#9aa0a6"/>`;
  }
  if (showLeg) { const tw = series.reduce((a, s) => a + textWidth(s.name, '12px Segoe UI, Arial') + 40, 0); svg += legend(W / 2 - tw / 2 + 10, H - 24, series.map(s => s.name)); }
  return { svg, width: W, height: H };
}
function tableToCsv(t) { return [...t.rows].map(r => [...r.cells].map(c => { const v = c.innerText.replace(ZW, '').trim(); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(', ')).join('\n'); }
function openChart(target, fromTable) {
  if (F.readOnly) return;
  let src = target ? decodeAttr(target.dataset.src) : '';
  let opt = { type: 'column', theme: 'Indigo', title: '' };
  try { if (target?.dataset.opt) opt = Object.assign(opt, JSON.parse(decodeAttr(target.dataset.opt))); } catch {}
  if (!target && fromTable) src = tableToCsv(fromTable);
  const opts = el('div', { class: 'src-row' }, `
    <label>Type <select class="sel sm" data-o="type"><option value="column">Column</option><option value="bar">Bar</option><option value="line">Line</option><option value="area">Area</option><option value="pie">Pie</option><option value="doughnut">Doughnut</option></select></label>
    <label>Colours <select class="sel sm" data-o="theme">${Object.keys(THEMES).map(t => `<option>${t}</option>`).join('')}</select></label>
    <label class="grow">Title <input type="text" class="sel sm" data-o="title" placeholder="Chart title"></label>`);
  $$('[data-o]', opts).forEach(s => s.value = opt[s.dataset.o]);
  const read = () => { $$('[data-o]', opts).forEach(s => opt[s.dataset.o] = s.value); return opt; };
  sourcePanel({
    title: target ? 'Edit chart' : 'Insert chart', editorLabel: 'Data (comma or tab separated — first row can be headers)', value: src,
    placeholder: 'Month, Sales, Costs\nJan, 120, 80\nFeb, 150, 95\nMar, 170, 110',
    options: opts,
    examples: [['Monthly sales', 'Month, Sales, Costs\nJan, 120, 80\nFeb, 150, 95\nMar, 170, 110\nApr, 160, 105\nMay, 210, 130\nJun, 240, 150'], ['Market share', 'Company, Share\nNorthwind, 38\nContoso, 27\nFabrikam, 18\nOthers, 17'], ['Survey', 'Answer, Votes\nVery happy, 42\nHappy, 31\nNeutral, 15\nUnhappy, 8']],
    help: 'Tip: put the cursor inside a table and choose <b>Insert → Chart → From this table</b> to chart it instantly. Paste straight from a spreadsheet too.',
    render: async v => { const r = renderChart(v, read()); const sv = wrapSvg(r, null); return { node: el('div', { class: 'svg-prev' }, sv), r: { ...r, svgText: sv } }; },
    insertLabel: target ? 'Update' : 'Insert',
    onInsert: async (last, v) => {
      const r = last.r, png = await svgToPng(r.svgText, r.width, r.height);
      const w = target ? (parseFloat(target.style.width) || 560) : 560;
      if (!target && fromTable && content.contains(fromTable)) {
        let n = fromTable.nextElementSibling;
        if (!n || n.tagName !== 'P' || n.textContent.replace(ZW, '').trim()) { n = el('p', {}, '<br>'); fromTable.after(n); }
        placeCaret(n, true); F.savedRange = getSelection().getRangeAt(0).cloneRange();
      }
      replaceOrInsert(target, smartImgHtml('chart', v, png, w, read()));
    },
  });
}

/* =========================================================
   Drawing & signatures
   ========================================================= */
function openDrawing(target, signature) {
  if (F.readOnly) return;
  const W = signature ? 600 : 800, Hh = signature ? 220 : 460, DPR = 2;
  const COLORS = ['#202124', '#5046e5', '#1a73e8', '#0f9d58', '#f4b400', '#db4437', '#ec4899', '#ffffff'];
  const body = el('div', { class: 'draw-dlg' });
  body.innerHTML = `<div class="draw-tools">
      ${[['pen', 'Pen', 'pen'], ['marker', 'Highlighter', 'highlight'], ['line', 'Line', 'minus'], ['arrow', 'Arrow', 'chevronRight'], ['rect', 'Rectangle', 'table'], ['ellipse', 'Ellipse', 'target'], ['text', 'Text', 'text'], ['eraser', 'Eraser', 'clear']].map(([t, n, ic]) => `<button class="tb-btn" data-tool="${t}" title="${n}">${icon(ic)}</button>`).join('')}
      <span class="tb-sep"></span>
      ${COLORS.map(c => `<button class="sw-btn" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}<input type="color" data-color-in value="#202124" title="Custom colour">
      <span class="tb-sep"></span>
      <label class="draw-size">Size <input type="range" min="1" max="24" value="${signature ? 3 : 4}" data-size></label>
      <span class="spacer"></span>
      <button class="tb-btn" data-act="undo" title="Undo">${icon('undo')}</button><button class="tb-btn" data-act="redo" title="Redo">${icon('redo')}</button><button class="btn sm text" data-act="clear">Clear</button>
    </div>
    <div class="draw-wrap"><canvas width="${W * DPR}" height="${Hh * DPR}" style="width:${W}px;height:${Hh}px"></canvas>${signature ? '<div class="sig-line">Sign above the line</div>' : ''}</div>
    <label class="draw-opt"><input type="checkbox" data-trim checked> Trim empty space around the drawing</label>`;
  const cv = $('canvas', body), g = cv.getContext('2d');
  const st = { tool: 'pen', color: '#202124', size: signature ? 3 : 4, ops: [], redo: [], cur: null, base: null };
  const setTool = t => { st.tool = t; $$('[data-tool]', body).forEach(b => b.classList.toggle('on', b.dataset.tool === t)); cv.style.cursor = t === 'text' ? 'text' : 'crosshair'; };
  const setColor = c => { st.color = c; $$('[data-color]', body).forEach(b => b.classList.toggle('on', b.dataset.color === c)); };
  setTool('pen'); setColor(st.color);
  if (target) { const im = new Image(); im.onload = () => { st.base = im; redraw(); }; im.src = target.src; }
  function drawOp(o) {
    g.save(); g.scale(DPR, DPR); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = o.color; g.lineWidth = o.size;
    if (o.tool === 'eraser') { g.globalCompositeOperation = 'destination-out'; g.lineWidth = o.size * 4; }
    if (o.tool === 'marker') { g.globalAlpha = .35; g.lineWidth = o.size * 4; g.lineCap = 'square'; }
    if (o.pts) {
      g.beginPath(); const p = o.pts; g.moveTo(p[0][0], p[0][1]);
      if (p.length === 1) g.lineTo(p[0][0] + .1, p[0][1] + .1);
      for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; g.quadraticCurveTo(p[i][0], p[i][1], mx, my); }
      if (p.length > 1) g.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      g.stroke();
    } else if (o.tool === 'text') { g.font = `${Math.max(12, o.size * 5)}px Segoe UI, Arial, sans-serif`; g.textBaseline = 'top'; g.fillText(o.text, o.a[0], o.a[1]); }
    else {
      const [x1, y1] = o.a, [x2, y2] = o.b; g.beginPath();
      if (o.tool === 'line' || o.tool === 'arrow') { g.moveTo(x1, y1); g.lineTo(x2, y2); if (o.tool === 'arrow') { const an = Math.atan2(y2 - y1, x2 - x1), L = 10 + o.size * 2.5; g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(an - .45), y2 - L * Math.sin(an - .45)); g.moveTo(x2, y2); g.lineTo(x2 - L * Math.cos(an + .45), y2 - L * Math.sin(an + .45)); } }
      else if (o.tool === 'rect') g.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      else if (o.tool === 'ellipse') g.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  }
  function redraw() {
    g.clearRect(0, 0, cv.width, cv.height);
    if (st.base) { const nw = st.base.naturalWidth, nh = st.base.naturalHeight, sc = Math.min(W / nw, Hh / nh, 1), dw = nw * sc, dh = nh * sc; g.drawImage(st.base, (W - dw) / 2 * DPR, (Hh - dh) / 2 * DPR, dw * DPR, dh * DPR); }
    st.ops.forEach(drawOp); if (st.cur) drawOp(st.cur);
  }
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * Hh / r.height]; };
  cv.addEventListener('pointerdown', async e => {
    e.preventDefault(); const p = pt(e);
    if (st.tool === 'text') { const t = await ask('Add text', 'Text', '', 'Add'); if (t) { st.ops.push({ tool: 'text', color: st.color, size: st.size, a: p, text: t }); st.redo = []; redraw(); } return; }
    cv.setPointerCapture(e.pointerId);
    st.cur = ['pen', 'marker', 'eraser'].includes(st.tool) ? { tool: st.tool, color: st.color, size: st.size, pts: [p] } : { tool: st.tool, color: st.color, size: st.size, a: p, b: p };
    redraw();
  });
  cv.addEventListener('pointermove', e => { if (!st.cur) return; const p = pt(e); if (st.cur.pts) st.cur.pts.push(p); else st.cur.b = p; redraw(); });
  const end = () => { if (!st.cur) return; st.ops.push(st.cur); st.cur = null; st.redo = []; redraw(); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  body.addEventListener('click', e => {
    const t = e.target.closest('[data-tool]'); if (t) return setTool(t.dataset.tool);
    const c = e.target.closest('[data-color]'); if (c) return setColor(c.dataset.color);
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'undo' && st.ops.length) { st.redo.push(st.ops.pop()); redraw(); }
    if (a === 'redo' && st.redo.length) { st.ops.push(st.redo.pop()); redraw(); }
    if (a === 'clear') { st.ops = []; st.base = null; redraw(); }
  });
  $('[data-color-in]', body).addEventListener('input', e => setColor(e.target.value));
  $('[data-size]', body).addEventListener('input', e => { st.size = +e.target.value; });
  const keyH = e => { if (mod(e) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); $(`[data-act="${e.shiftKey ? 'redo' : 'undo'}"]`, body).click(); } };
  document.addEventListener('keydown', keyH, true);
  modal({
    title: target ? 'Edit drawing' : signature ? 'Draw your signature' : 'Drawing', body, width: W + 48, cls: 'wide', onClose: () => document.removeEventListener('keydown', keyH, true),
    buttons: [{ label: 'Cancel', text: true }, { label: target ? 'Update' : 'Insert', primary: true, action: () => {
      if (!st.ops.length && !st.base) { toast('Draw something first'); return false; }
      let out = cv;
      if ($('[data-trim]', body).checked) {
        const d = g.getImageData(0, 0, cv.width, cv.height).data; let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
        for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) if (d[(y * cv.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 >= 0) { const P = 16; x0 = Math.max(0, x0 - P); y0 = Math.max(0, y0 - P); x1 = Math.min(cv.width, x1 + P); y1 = Math.min(cv.height, y1 + P); out = document.createElement('canvas'); out.width = x1 - x0; out.height = y1 - y0; out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height); }
      }
      const w = Math.round(out.width / DPR);
      replaceOrInsert(target, smartImgHtml(signature ? 'signature' : 'drawing', '', out.toDataURL('image/png'), signature ? Math.min(w, 260) : Math.min(w, 624)));
    } }],
  });
}

/* ---------- double-click smart objects to edit ---------- */
content.addEventListener('dblclick', e => {
  if (F.readOnly) return;
  const m = e.target.closest('.math'); if (m && content.contains(m)) { e.preventDefault(); openEquation(m); return; }
  const img = e.target.closest('img.smart'); if (!img) return;
  e.preventDefault();
  const k = img.dataset.kind;
  if (k === 'diagram') openDiagram(img); else if (k === 'chart') openChart(img); else if (k === 'drawing' || k === 'signature') openDrawing(img, k === 'signature');
});
content.addEventListener('click', e => {
  const m = e.target.closest('.math');
  if (m && !F.readOnly) { const r = document.createRange(); r.selectNode(m); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
});

/* =========================================================
   Callouts
   ========================================================= */
function insertCallout(type = 'info') {
  if (F.readOnly) return;
  restoreSel();
  const s = getSelection(); const b = s.rangeCount ? closestBlock(s.anchorNode) : null;
  const existing = b && b.closest('.callout');
  if (existing && content.contains(existing)) { existing.className = 'callout ' + type; F.onEdit(); return; }
  let top = b; while (top && top.parentElement !== content) top = top.parentElement;
  const box = el('div', { class: 'callout ' + type });
  if (top && content.contains(top) && !top.matches('table,ol.footnotes,.toc,hr')) {
    const empty = !top.textContent.replace(ZW, '').trim() && !top.querySelector('img');
    top.replaceWith(box); box.appendChild(empty ? el('p', {}, '<br>') : top);
    if (!box.nextElementSibling) box.after(el('p', {}, '<br>'));
    placeCaret(box.lastElementChild, false);
  } else {
    content.appendChild(box); box.innerHTML = '<p><br></p>'; box.after(el('p', {}, '<br>')); placeCaret(box.firstChild, true);
  }
  F.onEdit();
}
function removeCallout() {
  restoreSel(); const b = closestBlock(getSelection().anchorNode), c = b && b.closest('.callout');
  if (!c) { toast('Put the cursor inside a callout first'); return; }
  c.replaceWith(...c.childNodes); F.onEdit();
}
content.addEventListener('keydown', e => {
  if (F.readOnly || slash) return;
  if (e.key !== 'Enter' || e.shiftKey || mod(e)) return;
  const s = getSelection(); const b = closestBlock(s.anchorNode); const c = b && b.closest('.callout');
  if (!c || b.parentElement !== c || b !== c.lastElementChild || b.textContent.replace(ZW, '').trim() || b.querySelector('img')) return;
  if (c.children.length < 2) return;
  e.preventDefault(); e.stopImmediatePropagation();
  b.remove(); const p = el('p', {}, '<br>'); c.after(p); placeCaret(p, true); F.onEdit();
}, true);

/* =========================================================
   Footnotes
   ========================================================= */
async function insertFootnote() {
  if (F.readOnly) return;
  const saved = F.savedRange && F.savedRange.cloneRange();
  const t = await ask('Insert footnote', 'Footnote text', '', 'Insert');
  if (!t || !t.trim()) return;
  if (saved) F.savedRange = saved;
  const id = 'fn' + uid();
  insertNodesAtCaret(`<sup class="fn-ref" contenteditable="false" data-fn="${id}">*</sup>\u200b`);
  let list = $('ol.footnotes', content);
  if (!list) { list = el('ol', { class: 'footnotes' }); content.appendChild(list); }
  const li = el('li', { 'data-fn': id }); li.textContent = t.trim(); list.appendChild(li);
  renumberFootnotes(); F.onEdit(); toast('Footnote added at the end of the document');
}
function renumberFootnotes() {
  const refs = $$('sup.fn-ref', content);
  let list = $('ol.footnotes', content);
  if (!refs.length) { if (list && !$$('li', list).some(li => !li.dataset.fn && li.textContent.trim())) list.remove(); return; }
  if (!list) { list = el('ol', { class: 'footnotes' }); content.appendChild(list); }
  const ids = refs.map(r => r.dataset.fn);
  refs.forEach((r, i) => { const n = String(i + 1); if (r.textContent !== n) r.textContent = n; });
  const lis = $$(':scope > li[data-fn]', list);
  lis.forEach(li => { if (!ids.includes(li.dataset.fn)) li.remove(); });
  const cur2 = $$(':scope > li[data-fn]', list).map(li => li.dataset.fn);
  ids.forEach(id => { if (!cur2.includes(id)) { const li = el('li', { 'data-fn': id }); li.textContent = '…'; list.appendChild(li); } });
  const now = $$(':scope > li[data-fn]', list).map(li => li.dataset.fn);
  if (now.join() !== ids.join()) ids.forEach(id => list.appendChild($(`:scope > li[data-fn="${id}"]`, list)));
}
const renumberSoon = debounce(() => { if (cur() && $('sup.fn-ref, ol.footnotes', content)) renumberFootnotes(); }, 400);
on.edit.push(renumberSoon);
on.opened.push(() => { if ($('sup.fn-ref', content)) renumberFootnotes(); });
content.addEventListener('click', e => {
  const r = e.target.closest('sup.fn-ref'); if (!r) return;
  const li = $(`ol.footnotes > li[data-fn="${r.dataset.fn}"]`, content); if (!li) return;
  li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1200);
  if (!F.readOnly) placeCaret(li, false);
});
on.clean.push(c => c.querySelectorAll('li.flash').forEach(x => x.classList.remove('flash')));

/* =========================================================
   Formula engine: table formulas (=SUM(A1:A3)) & inline calculator
   ========================================================= */
const colIdx = s => [...s.toUpperCase()].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
function evalFormula(src, ctx) {
  const toks = []; const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z]+\d+(?::[A-Za-z]+\d+)?)|([A-Za-z_]+)|(\*\*|[-+*/^%(),×÷]))/y;
  let m; re.lastIndex = 0;
  const s = src.replace(/,(?=\d{3}\b)/g, '');
  while (re.lastIndex < s.length) {
    const p = re.lastIndex; m = re.exec(s);
    if (!m) { if (/^\s*$/.test(s.slice(p))) break; throw new Error('Bad formula'); }
    if (m[1]) toks.push({ t: 'n', v: parseFloat(m[1]) }); else if (m[2]) toks.push({ t: 'ref', v: m[2].toUpperCase() }); else if (m[3]) toks.push({ t: 'id', v: m[3].toUpperCase() }); else toks.push({ t: 'op', v: m[4] === '×' ? '*' : m[4] === '÷' ? '/' : m[4] === '**' ? '^' : m[4] });
  }
  let i = 0;
  const peek = () => toks[i], eat = v => { if (toks[i] && toks[i].v === v) { i++; return true; } return false; };
  const cellNum = (r, c) => { if (!ctx) throw new Error('No table'); const v = ctx.get(r, c); if (v === undefined) throw new Error('Bad ref'); return v; };
  const refRC = ref => { const mm = ref.match(/^([A-Z]+)(\d+)$/); return [parseInt(mm[2], 10) - 1, colIdx(mm[1])]; };
  function list() {
    const out = [];
    do {
      const t = peek();
      if (t && t.t === 'ref' && t.v.includes(':')) { i++; const [a, b] = t.v.split(':').map(refRC); for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++) for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++) { const v = cellNum(r, c); if (!isNaN(v)) out.push(v); } }
      else if (t && t.t === 'id' && ['ABOVE', 'LEFT', 'BELOW', 'RIGHT'].includes(t.v)) { i++; out.push(...ctx.dir(t.v)); }
      else out.push(expr());
    } while (eat(','));
    return out;
  }
  const FN = {
    SUM: a => a.reduce((x, y) => x + y, 0), AVERAGE: a => a.length ? FN.SUM(a) / a.length : 0, AVG: a => FN.AVERAGE(a), MEAN: a => FN.AVERAGE(a),
    MIN: a => Math.min(...a), MAX: a => Math.max(...a), COUNT: a => a.length, PRODUCT: a => a.reduce((x, y) => x * y, 1),
    MEDIAN: a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; },
    ROUND: a => { const f = Math.pow(10, a[1] || 0); return Math.round(a[0] * f) / f; }, ABS: a => Math.abs(a[0]), SQRT: a => Math.sqrt(a[0]),
    POW: a => Math.pow(a[0], a[1]), PI: () => Math.PI, INT: a => Math.trunc(a[0]), MOD: a => a[0] % a[1],
  };
  function primary() {
    const t = toks[i++]; if (!t) throw new Error('Incomplete');
    if (t.t === 'n') { let v = t.v; if (eat('%')) v /= 100; return v; }
    if (t.t === 'op' && t.v === '(') { const v = expr(); if (!eat(')')) throw new Error('Missing )'); return v; }
    if (t.t === 'ref' && !t.v.includes(':')) { const [r, c] = refRC(t.v); const v = cellNum(r, c); return isNaN(v) ? 0 : v; }
    if (t.t === 'id' && FN[t.v]) { if (!eat('(')) throw new Error('Expected ('); const a = peek() && peek().v === ')' ? [] : list(); if (!eat(')')) throw new Error('Missing )'); return FN[t.v](a); }
    throw new Error('Unknown: ' + t.v);
  }
  function unary() { if (eat('-')) return -unary(); if (eat('+')) return unary(); return primary(); }
  function power() { const b = unary(); if (eat('^')) return Math.pow(b, power()); return b; }
  function term() { let v = power(); for (;;) { if (eat('*')) v *= power(); else if (eat('/')) v /= power(); else if (peek() && peek().v === '%' && eat('%')) v /= 100; else return v; } }
  function expr() { let v = term(); for (;;) { if (eat('+')) v += term(); else if (eat('-')) v -= term(); else return v; } }
  const v = expr(); if (i < toks.length) throw new Error('Unexpected ' + toks[i].v);
  return v;
}
const fmtNum = v => !isFinite(v) ? '#DIV/0' : Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 4 });
let activeCell = null;
function tableCtx(table, selfCell) {
  const grid = [...table.rows].map(r => [...r.cells]);
  const val = td => { if (!td || td === selfCell) return NaN; if (td.dataset.f !== undefined) return td.dataset.v !== undefined ? parseFloat(td.dataset.v) : NaN; return num(td.innerText.replace(ZW, '')); };
  let pos = null; grid.forEach((row, r) => row.forEach((c, k) => { if (c === selfCell) pos = [r, k]; }));
  return {
    get: (r, c) => grid[r] && grid[r][c] ? val(grid[r][c]) : undefined,
    dir: d => {
      if (!pos) return []; const [r, c] = pos, out = [];
      if (d === 'ABOVE') for (let k = r - 1; k >= 0; k--) out.push(val(grid[k][c]));
      if (d === 'BELOW') for (let k = r + 1; k < grid.length; k++) out.push(val(grid[k][c]));
      if (d === 'LEFT') for (let k = c - 1; k >= 0; k--) out.push(val(grid[r][k]));
      if (d === 'RIGHT') for (let k = c + 1; k < grid[r].length; k++) out.push(val(grid[r][k]));
      return out.filter(v => !isNaN(v));
    },
  };
}
function recalcTables() {
  if (!cur()) return 0;
  let n = 0;
  for (const table of $$('table', content)) {
    const cells = $$('td,th', table).filter(td => td.closest('table') === table);
    for (const td of cells) {
      if (td === activeCell) continue;
      const t = td.innerText.replace(ZW, '').trim();
      if (td.dataset.f === undefined && /^=\s*\S/.test(t)) { td.dataset.f = t.replace(/^=\s*/, ''); }
    }
    const fx = cells.filter(td => td.dataset.f !== undefined && td !== activeCell);
    if (!fx.length) continue;
    for (let pass = 0; pass < 3; pass++) for (const td of fx) {
      let v; try { v = evalFormula(td.dataset.f, tableCtx(table, td)); } catch { v = NaN; }
      td.dataset.v = String(v);
      const show = isNaN(v) ? '#ERROR' : fmtNum(v);
      if (td.textContent !== show) td.textContent = show;
      td.classList.add('fx'); td.title = '=' + td.dataset.f; n++;
    }
  }
  return n;
}
on.sel.push(() => {
  if (!inEditor()) return;
  const s = getSelection(); const n = s.rangeCount ? s.anchorNode : null;
  const td = n && editableOf(n) === content ? (closestTag(n, 'TD') || closestTag(n, 'TH')) : null;
  if (td === activeCell) return;
  const prev = activeCell; activeCell = td;
  if (prev && document.contains(prev) && prev.classList.contains('fx-edit')) {
    prev.classList.remove('fx-edit');
    const t = prev.innerText.replace(ZW, '').trim();
    if (/^=\s*\S/.test(t)) prev.dataset.f = t.replace(/^=\s*/, '');
    else { delete prev.dataset.f; delete prev.dataset.v; prev.classList.remove('fx'); prev.removeAttribute('title'); }
  }
  if (td && td.dataset.f !== undefined && !F.readOnly) {
    td.classList.add('fx-edit'); td.textContent = '=' + td.dataset.f;
    const r = document.createRange(); r.selectNodeContents(td); r.collapse(false); s.removeAllRanges(); s.addRange(r);
  }
  if (prev) { recalcTables(); F.markDirty(); }
});
const recalcSoon = debounce(() => { if (cur() && $('td[data-f],th[data-f]', content)) recalcTables(); }, 500);
on.edit.push(recalcSoon);
on.opened.push(() => { activeCell = null; recalcTables(); });
on.clean.push(c => c.querySelectorAll('td.fx-edit,th.fx-edit').forEach(td => { td.classList.remove('fx-edit'); const v = parseFloat(td.dataset.v); td.textContent = isNaN(v) ? '#ERROR' : fmtNum(v); }));

/* inline calculator ("12*4.5=" → 54) and $inline math$ */
content.addEventListener('input', e => {
  if (F.readOnly || e.inputType !== 'insertText' || !e.data) return;
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return;
  const node = s.anchorNode; if (!node || node.nodeType !== 3 || closestTag(node, 'PRE') || closestTag(node, 'CODE')) return;
  const before = node.data.slice(0, s.anchorOffset);
  if (prefs.calc && e.data === '=' && !closestTag(node, 'TD') && !closestTag(node, 'TH')) {
    const m = before.match(/(?:^|[\s(:])((?:\(?\s*-?\d[\d,]*(?:\.\d+)?%?\s*\)?\s*[-+*/×÷^]\s*)+\(?\s*-?\d[\d,]*(?:\.\d+)?%?\s*\)?)\s*=$/);
    if (m) {
      try {
        const v = evalFormula(m[1]);
        if (isFinite(v)) { document.execCommand('insertText', false, (/\s=$/.test(before) ? ' ' : '') + fmtNum(Math.round(v * 1e10) / 1e10)); F.onEdit(); }
      } catch {}
    }
    return;
  }
  if (/\s$/.test(e.data)) {
    const m = before.match(/\$(\S(?:[^$\n]*\S)?)\$\s$/);
    if (m) {
      const r = document.createRange(); r.setStart(node, before.length - m[0].length); r.setEnd(node, before.length);
      insertNodesAtCaret(mathHtml(m[1], false).replace(ZW, '') + '\u00a0', r);
    }
  }
});

/* =========================================================
   Lorem ipsum
   ========================================================= */
const LOREM = ['Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.', 'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.', 'Curabitur pretium tincidunt lacus. Nulla gravida orci a odio. Nullam varius, turpis et commodo pharetra, est eros bibendum elit, nec luctus magna felis sollicitudin mauris. Integer in mauris eu nibh euismod gravida.', 'Praesent dapibus, neque id cursus faucibus, tortor neque egestas augue, eu vulputate magna eros eu erat. Aliquam erat volutpat. Nam dui mi, tincidunt quis, accumsan porttitor, facilisis luctus, metus.'];
function insertLorem(n = 2) { if (F.readOnly) return; insertHtmlAtCaret(Array.from({ length: n }, (_, i) => `<p>${LOREM[i % LOREM.length]}</p>`).join('')); }

/* =========================================================
   Password protection (AES-GCM 256, PBKDF2-SHA256 key)
   ========================================================= */
const keys = new Map();
const SECRET = ['html', 'header', 'footer', 'versions', 'comments', 'replay', 'goal'];
const b64e = buf => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const cryptoOK = () => !!(window.crypto && crypto.subtle);
async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
H.serialize = async d => {
  if (!d.lock) return d;
  let k = keys.get(d.id) || (d._lockId && keys.get(d._lockId));
  if (!k) { if (d.enc) return d; throw new Error('This document is locked. Open it with its password before saving.'); }
  keys.set(d.id, k);
  const payload = {}; SECRET.forEach(f => { if (d[f] !== undefined) payload[f] = d[f]; });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, new TextEncoder().encode(JSON.stringify(payload)));
  const out = { ...d, html: '', header: '', footer: '', versions: [], comments: [], enc: { v: 1, salt: b64e(k.salt), iv: b64e(iv), data: b64e(data) } };
  delete out.replay; delete out.goal; delete out._lockId;
  return out;
};
async function decryptInto(d, key) {
  const e = d.enc;
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(e.iv) }, key, b64d(e.data));
  Object.assign(d, JSON.parse(new TextDecoder().decode(plain)));
  delete d.enc; d.lock = true; d._lockId = d.id;
  return d;
}
H.load = async d => {
  if (!d.enc) return d;
  if (!cryptoOK()) { toast('This browser cannot decrypt protected documents'); return null; }
  const k = keys.get(d.id);
  if (k) { try { return await decryptInto(d, k.key); } catch { keys.delete(d.id); } }
  return new Promise(res => {
    let done = false;
    const body = `<div class="lock-dlg"><div class="lock-ic">${icon('lock')}</div><p><b>${esc(d.title)}</b> is password protected.</p>
      <label class="field"><span>Password</span><input type="password" id="unlockPw" autocomplete="current-password" autofocus></label><div class="pw-err"></div></div>`;
    const m = modal({ title: 'Unlock document', body, width: 400, onClose: () => { if (!done) res(null); }, buttons: [
      { label: 'Cancel', text: true },
      { label: 'Unlock', primary: true, action: async mm => {
        const pw = $('#unlockPw', mm).value; if (!pw) return false;
        const btn = $('.modal-foot .primary', mm); btn.disabled = true; btn.textContent = 'Unlocking…';
        try {
          const salt = b64d(d.enc.salt), key = await deriveKey(pw, salt);
          await decryptInto(d, key); keys.set(d.id, { key, salt }); done = true; res(d);
        } catch { $('.pw-err', mm).textContent = 'Wrong password — try again.'; btn.disabled = false; btn.textContent = 'Unlock'; $('#unlockPw', mm).select(); return false; }
      } },
    ] });
    setTimeout(() => $('#unlockPw', m.el)?.focus(), 50);
  });
};
function pwStrength(p) { let s = 0; if (p.length >= 8) s++; if (p.length >= 12) s++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^\w\s]/.test(p)) s++; return Math.min(4, s); }
function setPassword() {
  const d = cur(); if (!d) return;
  if (!cryptoOK()) { toast('Encryption is not available in this browser'); return; }
  const body = el('div', { class: 'lock-dlg' });
  body.innerHTML = `<div class="lock-ic">${icon('lock')}</div>
    <p class="muted">The document, its comments and version history are encrypted with <b>AES-256</b> on this device. Without the password nobody can read it — not even from the browser's storage.</p>
    <label class="field"><span>New password</span><input type="password" id="pw1" autocomplete="new-password" autofocus></label>
    <div class="pw-meter"><i></i><i></i><i></i><i></i></div><div class="pw-hint muted"></div>
    <label class="field"><span>Confirm password</span><input type="password" id="pw2" autocomplete="new-password"></label>
    <div class="warn-box">⚠️ If you forget this password, the document <b>cannot be recovered</b>.</div><div class="pw-err"></div>`;
  const upd = () => { const s = pwStrength($('#pw1', body).value); $$('.pw-meter i', body).forEach((x, i) => x.className = i < s ? 'on s' + s : ''); $('.pw-hint', body).textContent = ['Too weak', 'Weak', 'Okay', 'Good', 'Strong'][s]; };
  $('#pw1', body).addEventListener('input', upd); upd();
  modal({ title: d.lock ? 'Change password' : 'Protect with password', body, width: 440, buttons: [
    { label: 'Cancel', text: true },
    { label: d.lock ? 'Change password' : 'Protect', primary: true, action: async mm => {
      const a = $('#pw1', mm).value, b = $('#pw2', mm).value, err = $('.pw-err', mm);
      if (a.length < 4) { err.textContent = 'Use at least 4 characters.'; return false; }
      if (a !== b) { err.textContent = 'Passwords do not match.'; return false; }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(a, salt);
      keys.set(d.id, { key, salt }); d.lock = true; d._lockId = d.id; delete d.enc;
      F.markDirty(); await F.flushSave(); updLockBadge();
      toast('🔒 Document is now password protected');
    } },
  ] });
}
async function removePassword() {
  const d = cur(); if (!d || !d.lock) return;
  if (!await confirmBox('Remove password?', 'The document will be stored without encryption on this device.', 'Remove password', true)) return;
  d.lock = false; delete d._lockId; delete d.enc; keys.delete(d.id);
  F.markDirty(); await F.flushSave(); updLockBadge(); toast('Password removed');
}
function lockNow() { const d = cur(); if (!d || !d.lock) return; location.hash = ''; toast('🔒 Locked'); }
on.closed.push(d => { if (d && d.lock) { keys.delete(d.id); if (d._lockId) keys.delete(d._lockId); } });
const lockBadge = el('button', { class: 'icon-btn sm lock-badge hidden', title: 'Password protected — click to lock now' }, icon('lock'));
lockBadge.onclick = lockNow;
function updLockBadge() { lockBadge.classList.toggle('hidden', !(cur() && cur().lock)); }
on.opened.push(updLockBadge);

/* =========================================================
   Writing replay (time-lapse of how the document was written)
   ========================================================= */
const PLACEHOLDER_IMG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='3'%3E%3Crect width='4' height='3' fill='%23e8eaed'/%3E%3C/svg%3E";
let lastFrameT = 0, frameTimer = null;
function frameHtml() {
  const c = content.cloneNode(true);
  c.querySelectorAll('img').forEach(i => { if ((i.getAttribute('src') || '').length > 3000) i.setAttribute('src', PLACEHOLDER_IMG); });
  on.clean.forEach(f => f(c));
  return c.innerHTML;
}
function recordFrame() {
  frameTimer = null;
  const d = cur(); if (!d || prefs.recordReplay === false) return;
  const h = frameHtml(); d.replay = d.replay || [];
  const last = d.replay[d.replay.length - 1];
  if (last && last.h === h) return;
  d.replay.push({ t: Date.now(), h }); lastFrameT = Date.now();
  let size = d.replay.reduce((a, f) => a + f.h.length, 0);
  while ((d.replay.length > 600 || size > 3e6) && d.replay.length > 20) { const i = 1 + Math.floor(Math.random() * (d.replay.length - 2)); size -= d.replay[i].h.length; d.replay.splice(i, 1); }
}
on.edit.push(() => { if (frameTimer) return; const wait = Math.max(0, 2500 - (Date.now() - lastFrameT)); frameTimer = setTimeout(recordFrame, wait); });
on.opened.push(d => { clearTimeout(frameTimer); frameTimer = null; lastFrameT = 0; if (!d.replay || !d.replay.length) { d.replay = [{ t: Date.now(), h: frameHtml() }]; } });
on.closed.push(() => { if (frameTimer) { clearTimeout(frameTimer); frameTimer = null; } });
async function openReplay() {
  const d = cur(); if (!d) return;
  recordFrame(); await F.flushSave();
  const fr = d.replay || [];
  if (fr.length < 2) { toast('Keep writing — every editing session is recorded so you can replay it later', 4500); return; }
  const s = d.setup;
  const body = el('div', { class: 'replay' });
  body.innerHTML = `<div class="replay-stage"><div class="replay-page doc" style="font-family:${esc(s.font)};font-size:${s.fontSize}pt"></div></div>
    <div class="replay-ctl"><button class="icon-btn" data-a="play" title="Play / pause (Space)"></button>
      <input type="range" min="0" max="${fr.length - 1}" value="0" class="replay-slider">
      <span class="replay-time"></span>
      <select class="sel sm" data-a="speed">${[1, 2, 4, 8, 16].map(v => `<option value="${v}" ${v === 2 ? 'selected' : ''}>${v}×</option>`).join('')}</select></div>
    <div class="replay-meta muted"></div>`;
  const page = $('.replay-page', body), sl = $('.replay-slider', body), stage = $('.replay-stage', body);
  let i = 0, playing = false, iv = null;
  const show = k => {
    i = clamp(k, 0, fr.length - 1); page.innerHTML = fr[i].h; sl.value = i;
    $('.replay-time', body).textContent = `${i + 1} / ${fr.length} · ${new Date(fr[i].t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    $('.replay-meta', body).textContent = `${fmtN(countWords(page.innerText))} words`;
    if (playing) stage.scrollTop = stage.scrollHeight;
  };
  const setPlay = v => {
    playing = v; clearInterval(iv);
    $('[data-a="play"]', body).innerHTML = icon(v ? 'pause' : 'play');
    if (v) { if (i >= fr.length - 1) show(0); iv = setInterval(() => { if (i >= fr.length - 1) { setPlay(false); return; } show(i + 1); }, 400 / +$('[data-a="speed"]', body).value); }
  };
  sl.addEventListener('input', () => { setPlay(false); show(+sl.value); });
  $('[data-a="play"]', body).onclick = () => setPlay(!playing);
  $('[data-a="speed"]', body).onchange = () => { if (playing) setPlay(true); };
  const key = e => { if (e.code === 'Space' && e.target.tagName !== 'SELECT') { e.preventDefault(); setPlay(!playing); } };
  document.addEventListener('keydown', key, true);
  modal({ title: 'Writing replay', body, width: 980, cls: 'wide', onClose: () => { clearInterval(iv); document.removeEventListener('keydown', key, true); }, buttons: [
    { label: 'Clear recording', text: true, left: true, action: async () => { if (await confirmBox('Clear the replay recording?', 'Your document is not affected — only the time-lapse history is removed.', 'Clear', true)) { d.replay = [{ t: Date.now(), h: frameHtml() }]; F.markDirty(); toast('Recording cleared'); } else return false; } },
    { label: 'Close', primary: true },
  ] });
  show(0); setTimeout(() => setPlay(true), 400);
}

/* =========================================================
   Compare documents / versions (word-level diff)
   ========================================================= */
function lcsAlign(a, b, eq = (x, y) => x === y) {
  const n = a.length, m = b.length;
  if (n * m > 4e6) return null;
  const W = m + 1, dp = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * W + j] = eq(a[i], b[j]) ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m) { if (eq(a[i], b[j])) { ops.push(['=', a[i], b[j]]); i++; j++; } else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) ops.push(['-', a[i++]]); else ops.push(['+', b[j++]]); }
  while (i < n) ops.push(['-', a[i++]]); while (j < m) ops.push(['+', b[j++]]);
  return ops;
}
function wordDiff(a, b) {
  const ta = a.match(/\s+|[^\s]+/g) || [], tb = b.match(/\s+|[^\s]+/g) || [];
  const ops = lcsAlign(ta, tb);
  if (!ops) return { html: `<del>${esc(a)}</del><ins>${esc(b)}</ins>`, add: countWords(b), del: countWords(a) };
  let html = '', add = 0, del = 0;
  for (const [o, x] of ops) { if (o === '=') html += esc(x); else if (o === '+') { html += `<ins>${esc(x)}</ins>`; if (/\S/.test(x)) add++; } else { html += `<del>${esc(x)}</del>`; if (/\S/.test(x)) del++; } }
  return { html: html.replace(/<\/ins><ins>/g, '').replace(/<\/del><del>/g, ''), add, del };
}
function diffTexts(oldT, newT) {
  const A = oldT.split('\n').filter(x => x.trim()), B = newT.split('\n').filter(x => x.trim());
  const ops = lcsAlign(A, B) || [...A.map(x => ['-', x]), ...B.map(x => ['+', x])];
  const out = []; let add = 0, del = 0, dels = [], adds = [];
  const flush = () => {
    const k = Math.min(dels.length, adds.length);
    for (let i = 0; i < k; i++) { const w = wordDiff(dels[i], adds[i]); out.push({ t: 'chg', html: w.html }); add += w.add; del += w.del; }
    for (const x of dels.slice(k)) { out.push({ t: 'del', html: `<del>${esc(x)}</del>` }); del += countWords(x); }
    for (const x of adds.slice(k)) { out.push({ t: 'add', html: `<ins>${esc(x)}</ins>` }); add += countWords(x); }
    dels = []; adds = [];
  };
  for (const [o, x] of ops) { if (o === '=') { flush(); out.push({ t: 'same', html: esc(x) }); } else if (o === '-') dels.push(x); else adds.push(x); }
  flush();
  return { out, add, del };
}
function blocksText(html) {
  const d = document.createElement('div'); d.innerHTML = html; const out = [];
  const B = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th,div';
  d.querySelectorAll(B).forEach(b => { if (b.querySelector(B)) return; const t = b.textContent.replace(ZW, '').trim(); if (t) out.push(t); });
  return out.join('\n');
}
function openCompare() {
  const d = cur(); if (!d) return;
  const vers = (d.versions || []).slice().reverse();
  const others = F.docs.filter(x => x.id !== d.id && !x.trashed && !x.enc).sort((a, b) => b.updated - a.updated);
  if (!vers.length && !others.length) { toast('Nothing to compare yet — name a version (File → Version history) or create another document'); return; }
  const body = `<label class="field"><span>Compare “${esc(d.title)}” (current) with</span><select class="sel" id="cmpSel" style="height:38px">
    ${vers.length ? `<optgroup label="Versions of this document">${vers.map(v => `<option value="v:${v.id}">${esc(v.name || (v.auto ? 'Auto-saved' : 'Version'))} — ${new Date(v.t).toLocaleString()}</option>`).join('')}</optgroup>` : ''}
    ${others.length ? `<optgroup label="Other documents">${others.map(o => `<option value="d:${o.id}">${esc(o.title)}</option>`).join('')}</optgroup>` : ''}</select></label>`;
  modal({ title: 'Compare documents', body, width: 520, buttons: [{ label: 'Cancel', text: true }, { label: 'Compare', primary: true, action: mm => {
    const v = $('#cmpSel', mm).value, [kind, id] = v.split(':');
    const src = kind === 'v' ? d.versions.find(x => x.id === id) : F.docs.find(x => x.id === id);
    const label = kind === 'v' ? (src.name || 'version from ' + new Date(src.t).toLocaleString()) : src.title;
    setTimeout(() => showDiff(blocksText(src.html || ''), blocksText(F.cleanHtml(content)), label), 30);
  } }] });
}
function showDiff(oldT, newT, label) {
  const r = diffTexts(oldT, newT);
  const body = el('div', { class: 'diff-wrap' });
  const render = onlyChanges => {
    let html = '', skip = 0;
    for (const p of r.out) {
      if (onlyChanges && p.t === 'same') { skip++; continue; }
      if (skip) { html += `<div class="diff-skip">··· ${skip} unchanged paragraph${skip === 1 ? '' : 's'} ···</div>`; skip = 0; }
      html += `<p class="diff-${p.t}">${p.html}</p>`;
    }
    if (skip) html += `<div class="diff-skip">··· ${skip} unchanged paragraph${skip === 1 ? '' : 's'} ···</div>`;
    $('.diff-doc', body).innerHTML = html || '<p class="muted">The documents are identical.</p>';
  };
  body.innerHTML = `<div class="diff-head"><span class="diff-stat add">+${fmtN(r.add)} words added</span><span class="diff-stat del">−${fmtN(r.del)} words removed</span><span class="muted">Comparing with <b>${esc(label)}</b> → current</span><span class="spacer"></span><label><input type="checkbox" id="diffOnly"> Show only changes</label></div><div class="diff-doc doc"></div>`;
  $('#diffOnly', body).onchange = e => render(e.target.checked);
  render(false);
  modal({ title: 'Comparison', body, width: 920, cls: 'wide', buttons: [{ label: 'Close', primary: true }] });
}

/* =========================================================
   Mail merge & fields ({{name}})
   ========================================================= */
const FIELD_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
function docFields() {
  const t = content.innerText + '\n' + F.docHeader.innerText + '\n' + F.docFooter.innerText;
  const set = new Map(); let m; FIELD_RE.lastIndex = 0;
  while ((m = FIELD_RE.exec(t))) { const k = m[1].trim(); if (!set.has(k.toLowerCase())) set.set(k.toLowerCase(), k); }
  return [...set.values()];
}
function fillHtml(html, vals) {
  const t = document.createElement('template'); t.innerHTML = html;
  const w = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT); const ns = []; let n; while ((n = w.nextNode())) ns.push(n);
  for (const x of ns) if (x.data.includes('{{')) x.data = x.data.replace(FIELD_RE, (all, k) => { const v = vals[k.trim().toLowerCase()]; return v !== undefined ? v : all; });
  return t.innerHTML;
}
async function insertField() {
  if (F.readOnly) return;
  const saved = F.savedRange && F.savedRange.cloneRange();
  const fields = docFields();
  const name = await ask('Insert merge field', fields.length ? `Field name (already used: ${fields.join(', ')})` : 'Field name, e.g. FirstName', fields[0] || '', 'Insert');
  if (!name || !name.trim()) return;
  if (saved) F.savedRange = saved;
  restoreSel(); document.execCommand('insertText', false, `{{${name.trim()}}}`); F.onEdit();
}
function openMailMerge() {
  const d = cur(); if (!d) return;
  const fields = docFields();
  if (!fields.length) {
    modal({ title: 'Mail merge', width: 480, body: `<p>Mail merge creates personalised copies of this document — letters, certificates, invitations — from a list of names.</p><p class="muted">1. Add fields like <b>{{FirstName}}</b> or <b>{{Company}}</b> where personal details go (Insert → Merge field).<br>2. Come back here and paste your list (from Excel, Sheets or a CSV file).</p>`, buttons: [{ label: 'Close', text: true }, { label: 'Insert a field now', primary: true, action: () => setTimeout(insertField, 50) }] });
    return;
  }
  const body = el('div', { class: 'merge-dlg' });
  body.innerHTML = `<p class="muted">Fields found in this document: ${fields.map(f => `<code>{{${esc(f)}}}</code>`).join(' ')}</p>
    <label class="field"><span>Data — the first row must be the field names (paste from a spreadsheet, or a CSV)</span><textarea id="mmData" spellcheck="false" style="height:160px;font-family:Consolas,monospace;font-size:12.5px" placeholder="${esc(fields.join(', '))}\n${esc(fields.map((f, i) => ['Ada', 'Lovelace', 'Contoso', 'London'][i % 4]).join(', '))}"></textarea></label>
    <div class="row-btns"><button class="btn sm" id="mmFile">${icon('upload')} Load CSV file…</button><span class="spacer"></span><span class="mm-status muted"></span></div>
    <div class="mm-prev"></div>
    <div class="radio-row" style="margin-top:12px"><label><input type="radio" name="mmMode" value="many" checked> A separate document for each row</label><label><input type="radio" name="mmMode" value="one"> One document, a page per row</label></div>`;
  const ta = $('#mmData', body);
  const parse = () => {
    const rows = parseCsv(ta.value.trim()); if (rows.length < 2) return null;
    const head = rows[0].map(h => h.trim().toLowerCase().replace(/^\{\{|\}\}$/g, ''));
    return { head, rows: rows.slice(1, 501).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))) };
  };
  const upd = () => {
    const p = parse(), st = $('.mm-status', body), pv = $('.mm-prev', body);
    if (!p) { st.textContent = 'Paste at least a header row and one data row'; pv.innerHTML = ''; return; }
    const missing = fields.filter(f => !p.head.includes(f.toLowerCase()));
    st.innerHTML = `${p.rows.length} row${p.rows.length === 1 ? '' : 's'}${missing.length ? ` · <span style="color:var(--danger)">missing: ${missing.map(esc).join(', ')}</span>` : ' · all fields matched ✓'}`;
    pv.innerHTML = `<table class="mm-table"><tr>${fields.map(f => `<th>${esc(f)}</th>`).join('')}</tr>${p.rows.slice(0, 4).map(r => `<tr>${fields.map(f => `<td>${esc(r[f.toLowerCase()] ?? '')}</td>`).join('')}</tr>`).join('')}${p.rows.length > 4 ? `<tr><td colspan="${fields.length}" class="muted">…and ${p.rows.length - 4} more</td></tr>` : ''}</table>`;
  };
  ta.addEventListener('input', debounce(upd, 150));
  $('#mmFile', body).onclick = () => { const i = el('input', { type: 'file', accept: '.csv,.tsv,.txt' }); i.onchange = async () => { if (i.files[0]) { ta.value = await i.files[0].text(); upd(); } }; i.click(); };
  modal({ title: 'Mail merge', body, width: 640, buttons: [{ label: 'Cancel', text: true }, { label: 'Create documents', primary: true, action: async mm => {
    const p = parse(); if (!p) { toast('Add some data first'); return false; }
    await F.flushSave();
    const html = F.cleanHtml(content), setup = JSON.parse(JSON.stringify(d.setup));
    const mode = $('input[name="mmMode"]:checked', mm).value;
    const firstKey = fields[0].toLowerCase();
    if (mode === 'one') {
      const parts = p.rows.map(r => fillHtml(html, r));
      const nd = F.newDocObj(`${d.title} (merged)`, parts.join('<hr class="pb">'), setup);
      nd.header = d.header; nd.footer = d.footer;
      await F.Store.put(nd); toast(`Created 1 document with ${p.rows.length} pages`); F.openDocNav(nd.id);
    } else {
      let n = 0;
      for (const r of p.rows) { const nd = F.newDocObj(`${d.title} — ${r[firstKey] || ++n}`, fillHtml(html, r), JSON.parse(JSON.stringify(setup))); nd.header = fillHtml(d.header || '', r); nd.footer = fillHtml(d.footer || '', r); await F.Store.put(nd); }
      await F.loadDocs(); toast(`✉️ Created ${p.rows.length} documents — find them on the home screen`, 4000);
    }
  } }] });
  setTimeout(upd, 0);
}
function fillFieldsNow() {
  const fields = docFields(); if (!fields.length) { toast('No {{fields}} in this document'); return; }
  const body = fields.map((f, i) => `<label class="field"><span>${esc(f)}</span><input type="text" data-f="${esc(f.toLowerCase())}" ${i ? '' : 'autofocus'}></label>`).join('');
  modal({ title: 'Fill in fields', body, width: 420, buttons: [{ label: 'Cancel', text: true }, { label: 'Fill in', primary: true, action: mm => {
    const vals = {}; $$('input[data-f]', mm).forEach(i => { if (i.value) vals[i.dataset.f] = i.value; });
    for (const root of [content, F.docHeader, F.docFooter]) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const ns = []; let n; while ((n = w.nextNode())) ns.push(n);
      for (const x of ns) if (x.data.includes('{{')) x.data = x.data.replace(FIELD_RE, (all, k) => vals[k.trim().toLowerCase()] ?? all);
    }
    F.onEdit(); toast('Fields filled in');
  } }] });
}

/* =========================================================
   Page styles (skins) & watermark
   ========================================================= */
const SKINS = { none: 'Plain white', paper: 'Warm paper', notebook: 'Notebook (lined)', grid: 'Graph paper', dots: 'Dot grid', typewriter: 'Typewriter', blueprint: 'Blueprint', terminal: 'Terminal', midnight: 'Midnight' };
function applySkin() {
  const d = cur(); const sk = (d && d.setup.skin) || 'none';
  Object.keys(SKINS).forEach(k => pageEl.classList.toggle('skin-' + k, k === sk && k !== 'none'));
  let wm = $('#wmLayer', pageEl);
  const w = d && d.setup.watermark;
  if (w && w.text) {
    if (!wm) { wm = el('div', { id: 'wmLayer', class: 'wm-layer', 'aria-hidden': 'true' }); pageEl.appendChild(wm); }
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='520' height='420'><text x='50%' y='50%' text-anchor='middle' dominant-baseline='middle' transform='rotate(-35 260 210)' font-family='Arial, sans-serif' font-weight='700' font-size='${clamp(w.size || 64, 20, 140)}' fill='${w.color || '#9aa0a6'}' fill-opacity='${clamp(w.opacity ?? .18, .04, .6)}'>${xmlEsc(w.text)}</text></svg>`;
    wm.style.backgroundImage = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
  } else if (wm) wm.remove();
}
function setSkin(k) { const d = cur(); if (!d) return; d.setup.skin = k; applySkin(); F.markDirty(); }
function openWatermark() {
  const d = cur(); if (!d) return; const w = d.setup.watermark || {};
  const body = `<label class="field"><span>Watermark text</span><input type="text" id="wmText" value="${esc(w.text || '')}" placeholder="e.g. DRAFT, CONFIDENTIAL" autofocus></label>
    <div class="chips" style="margin:-6px 0 12px">${['DRAFT', 'CONFIDENTIAL', 'SAMPLE', 'DO NOT COPY', 'APPROVED'].map(t => `<button class="chip" data-t="${t}">${t}</button>`).join('')}</div>
    <div class="grid2"><label class="field"><span>Colour</span><input type="color" id="wmColor" value="${w.color || '#9aa0a6'}" style="height:38px;width:100%"></label>
    <label class="field"><span>Transparency</span><input type="range" id="wmOp" min="4" max="60" value="${Math.round((w.opacity ?? .18) * 100)}"></label></div>
    <label class="field"><span>Size</span><input type="range" id="wmSize" min="24" max="140" value="${w.size || 64}"></label><p class="muted" style="font-size:12px">The watermark shows on screen and when printing or saving as PDF.</p>`;
  let applied = false;
  const m = modal({ title: 'Watermark', body, width: 440, onClose: () => { if (!applied) { if (w.text) d.setup.watermark = w; else delete d.setup.watermark; applySkin(); } }, buttons: [
    { label: 'Remove', text: true, left: true, action: () => { applied = true; delete d.setup.watermark; applySkin(); F.markDirty(); } },
    { label: 'Cancel', text: true },
    { label: 'Apply', primary: true, action: mm => { applied = true; const t = $('#wmText', mm).value.trim(); if (!t) delete d.setup.watermark; F.markDirty(); applySkin(); } },
  ] });
  const live = () => { const t = $('#wmText', m.el).value.trim(); d.setup.watermark = t ? { text: t, color: $('#wmColor', m.el).value, opacity: $('#wmOp', m.el).value / 100, size: +$('#wmSize', m.el).value } : undefined; applySkin(); };
  m.el.addEventListener('input', live);
  $$('[data-t]', m.el).forEach(b => b.onclick = () => { $('#wmText', m.el).value = b.dataset.t; live(); });
}
on.opened.push(applySkin);
on.closed.push(() => { Object.keys(SKINS).forEach(k => pageEl.classList.remove('skin-' + k)); $('#wmLayer')?.remove(); });

/* =========================================================
   Split view: show another document alongside for reference
   ========================================================= */
const refPanel = sidePanel('refPanel', 'Reference document', 'split');
refPanel.classList.add('wide-panel');
let refId = localStorage.getItem('folio.refDoc') || '';
function renderRef() {
  const d = cur(); if (!d) return;
  const list = F.docs.filter(x => x.id !== d.id && !x.trashed && !x.enc).sort((a, b) => b.updated - a.updated);
  if (!list.find(x => x.id === refId)) refId = list[0]?.id || '';
  const r = list.find(x => x.id === refId);
  const body = $('.sp-body', refPanel);
  body.innerHTML = list.length ? `<div class="ref-top"><select class="sel sm" id="refSel">${list.map(x => `<option value="${x.id}" ${x.id === refId ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select><button class="btn sm text" id="refOpen" title="Open this document">${icon('newtab')}</button></div>
    <div class="ref-doc doc" style="font-family:${esc(r.setup.font)};font-size:${r.setup.fontSize}pt">${r.html}</div>` : '<p class="muted pad">Create another document to view it here side by side.</p>';
  $('#refSel', body)?.addEventListener('change', e => { refId = e.target.value; localStorage.setItem('folio.refDoc', refId); renderRef(); });
  $('#refOpen', body)?.addEventListener('click', () => F.openDocNav(refId));
  $$('.ref-doc [contenteditable]', body).forEach(x => x.removeAttribute('contenteditable'));
}
refPanel._onOpen = async () => { await F.loadDocs(); renderRef(); };
on.closed.push(() => closeSide(refPanel));

/* =========================================================
   Text transforms & table tools
   ========================================================= */
function siblingsBlocks() {
  restoreSel();
  const bs = F.selectedBlocks().filter(b => content.contains(b));
  if (bs.length < 2) { toast('Select two or more lines or list items first'); return null; }
  const p = bs[0].parentElement;
  if (!bs.every(b => b.parentElement === p)) { toast('Select lines that sit together (in the same list or section)'); return null; }
  return bs;
}
function transformLines(kind) {
  if (F.readOnly) return;
  const bs = siblingsBlocks(); if (!bs) return;
  const anchor = document.createComment('x'); bs[0].before(anchor);
  let out = bs.slice();
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const txt = b => b.innerText.replace(ZW, '').trim();
  if (kind === 'asc') out.sort((a, b) => coll.compare(txt(a), txt(b)));
  if (kind === 'desc') out.sort((a, b) => coll.compare(txt(b), txt(a)));
  if (kind === 'rev') out.reverse();
  if (kind === 'shuffle') for (let i = out.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [out[i], out[j]] = [out[j], out[i]]; }
  if (kind === 'dedupe') { const seen = new Set(); out = out.filter(b => { const k = txt(b).toLowerCase(); if (seen.has(k)) { b.remove(); return false; } seen.add(k); return true; }); }
  const frag = document.createDocumentFragment(); out.forEach(b => frag.appendChild(b)); anchor.replaceWith(frag);
  F.onEdit(); toast({ asc: 'Sorted A → Z', desc: 'Sorted Z → A', rev: 'Order reversed', shuffle: 'Shuffled', dedupe: `Removed ${bs.length - out.length} duplicate${bs.length - out.length === 1 ? '' : 's'}` }[kind]);
}
function linesToTable() {
  if (F.readOnly) return;
  restoreSel();
  const bs = F.selectedBlocks().filter(b => content.contains(b) && b.tagName !== 'LI');
  if (!bs.length) { toast('Select some lines of text first'); return; }
  const lines = bs.map(b => b.innerText.replace(ZW, '').trim()).filter(Boolean);
  const delim = lines.some(l => l.includes('\t')) ? '\t' : lines.every(l => l.includes('|')) ? '|' : lines.every(l => l.includes(';')) ? ';' : ',';
  const rows = parseCsv(lines.map(l => delim === '|' ? l.replace(/^\||\|$/g, '').split('|').map(x => x.trim()).join('\t') : l).join('\n'));
  const cols = Math.max(...rows.map(r => r.length));
  const t = el('table', { class: 'doc-table' }); const tb = el('tbody'); t.appendChild(tb);
  rows.forEach((r, i) => { const tr = el('tr'); for (let c = 0; c < cols; c++) { const td = el('td'); td.innerHTML = i === 0 && rows.length > 1 ? `<b>${esc(r[c] || '')}</b>` : esc(r[c] || '') || '<br>'; tr.appendChild(td); } tb.appendChild(tr); });
  bs[0].before(t); bs.forEach(b => b.remove());
  if (!t.nextElementSibling) t.after(el('p', {}, '<br>'));
  F.onEdit(); toast(`Created a ${rows.length} × ${cols} table`);
}
function sortTable(desc) {
  if (F.readOnly) return;
  restoreSel();
  const n = getSelection().anchorNode, td = closestTag(n, 'TD') || closestTag(n, 'TH');
  if (!td) { toast('Put the cursor in the column you want to sort by'); return; }
  const table = td.closest('table'), ci = td.cellIndex, rows = [...table.rows];
  const head = rows[0].cells[0] && ([...rows[0].cells].every(c => c.tagName === 'TH' || /^(B|STRONG)$/.test(c.firstElementChild?.tagName || '') && c.innerText.trim() === c.firstElementChild.innerText.trim()));
  const body = head ? rows.slice(1) : rows;
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const key = r => (r.cells[ci]?.dataset.v ?? r.cells[ci]?.innerText ?? '').replace(ZW, '').trim();
  body.sort((a, b) => { const x = key(a), y = key(b), nx = num(x), ny = num(y); const c = !isNaN(nx) && !isNaN(ny) ? nx - ny : coll.compare(x, y); return desc ? -c : c; });
  const parent = body[0]?.parentElement; body.forEach(r => parent.appendChild(r));
  recalcTables(); F.onEdit(); toast(`Table sorted ${desc ? 'Z → A' : 'A → Z'}${head ? ' (header row kept)' : ''}`);
}
function tableCsvDownload() {
  restoreSel(); const t = closestTag(getSelection().anchorNode, 'TABLE');
  if (!t) { toast('Put the cursor in a table first'); return; }
  F.download(F.fileBase(cur().title) + '-table.csv', '﻿' + tableToCsv(t).replace(/, /g, ','), 'text/csv'); toast('Table downloaded as CSV');
}
const inTable = () => { const s = getSelection(); const n = s.rangeCount && editableOf(s.anchorNode) === content ? s.anchorNode : F.savedRange?.startContainer; return n ? closestTag(n, 'TABLE') : null; };

/* =========================================================
   Feature tour
   ========================================================= */
function openTour() {
  const K = s => `<span class="kbd">${esc(kbd(s))}</span>`;
  const items = [
    ['zap', 'Command palette', `Press ${K('Ctrl+Shift+P')} and type anything — every command and every document is one search away.`],
    ['text', 'Slash commands', 'Type <b>/</b> on an empty line to insert headings, tables, charts, equations, diagrams, callouts and more.'],
    ['sigma', 'Equations', 'Insert → Equation, or type <b>$x^2$</b> followed by a space. Fractions, roots, sums, Greek letters and more.'],
    ['flow', 'Diagrams & mind maps', 'Write <b>Start -&gt; Review -&gt; Done</b> and get a flowchart. Indented lines become a mind map.'],
    ['chart', 'Charts', 'Turn any table into a bar, line, area, pie or doughnut chart in one click.'],
    ['pen', 'Drawing & signatures', 'Sketch with pens, shapes, arrows and text — or sign documents.'],
    ['sigma', 'Smart tables & calculator', 'Type <b>=SUM(ABOVE)</b> or <b>=A2*B2</b> in a table cell. Type <b>12*4.5=</b> anywhere for the answer.'],
    ['insight', 'Writing insights', `Readability score, hard sentences, passive voice, filler words, keywords and an automatic summary. ${K('Ctrl+Alt+I')}`],
    ['speaker', 'Read aloud & voice typing', `Hear your document with word-by-word highlighting (${K('Ctrl+Alt+R')}), or dictate with ${K('Ctrl+Shift+S')}.`],
    ['zen', 'Focus, Zen & typewriter modes', `Dim everything but the current paragraph, or go distraction-free with ${K('Ctrl+Alt+Shift+Z')}.`],
    ['target', 'Goals, streaks & focus timer', 'Set a word goal (with confetti 🎉), track your daily streak, and run Pomodoro sessions from the status bar.'],
    ['lock', 'Password protection', 'Encrypt any document with AES-256. Only the password opens it.'],
    ['replay', 'Writing replay', 'Watch a time-lapse of your document being written, keystroke-session by session.'],
    ['diff', 'Compare', 'See exactly what changed between versions or two documents, word by word.'],
    ['merge', 'Mail merge', 'Add {{fields}}, paste a list, and generate personalised letters in seconds.'],
    ['skin', 'Page styles & watermarks', 'Notebook, graph paper, blueprint, terminal and more — plus DRAFT / CONFIDENTIAL watermarks.'],
    ['split', 'Split view', 'Keep a reference document open beside the one you are writing.'],
    ['callout', 'Callouts & footnotes', 'Coloured info/warning/success boxes, and auto-numbered footnotes.'],
  ];
  modal({ title: 'Folio Docs Pro — feature tour', width: 760, cls: 'wide', body: `<div class="tour">${items.map(([ic, t, d]) => `<div class="tour-it"><span class="tour-ic">${icon(ic)}</span><div><b>${t}</b><p>${d}</p></div></div>`).join('')}</div>`, buttons: [{ label: 'Open command palette', text: true, action: () => setTimeout(() => openPalette(), 50) }, { label: 'Got it', primary: true }] });
}

/* =========================================================
   Menu integration
   ========================================================= */
const ro = () => F.readOnly;
const insertAfter = (arr, label, ...items) => { const i = arr.findIndex(x => x && x.label === label); arr.splice(i < 0 ? arr.length : i + 1, 0, ...items); };
on.menus.push(M => {
  insertAfter(M.File, 'Make a copy', { label: 'Password protection', icon: 'lock', sub: () => cur()?.lock ? [
    { label: 'Change password…', action: setPassword }, { label: 'Remove password…', action: removePassword }, '-', { label: 'Lock now', icon: 'lock', action: lockNow },
  ] : [{ label: 'Protect with password…', icon: 'lock', action: setPassword }] });
  insertAfter(M.File, 'Version history',
    { label: 'Replay writing…', icon: 'replay', action: openReplay },
    { label: 'Compare documents…', icon: 'diff', action: openCompare });
  insertAfter(M.Edit, 'Find and replace', '-', { label: 'Command palette', icon: 'zap', kbd: 'Ctrl+Shift+P', action: () => openPalette() });
  insertAfter(M.View, 'Show comments',
    { label: 'Writing insights', check: () => !insights.classList.contains('hidden'), kbd: 'Ctrl+Alt+I', action: () => toggleSide(insights) },
    { label: 'Split view (reference document)', icon: 'split', check: () => !refPanel.classList.contains('hidden'), action: () => toggleSide(refPanel) });
  insertAfter(M.View, 'Zoom', '-',
    { label: 'Focus mode', icon: 'target', check: () => focusOn, action: () => toggleFocus() },
    { label: 'Zen mode', icon: 'zen', kbd: 'Ctrl+Alt+Shift+Z', check: () => zenOn, action: () => toggleZen() },
    { label: 'Typewriter scrolling', check: () => !!prefs.typewriter, action: () => setTypewriter(!prefs.typewriter) },
    { label: 'Page style', icon: 'skin', sub: () => Object.entries(SKINS).map(([k, v]) => ({ label: v, check: () => ((cur()?.setup.skin) || 'none') === k, action: () => setSkin(k) })) },
    { label: 'Watermark…', icon: 'skin', action: openWatermark },
    { label: 'Floating format bar', check: () => prefs.bubble, action: () => { prefs.bubble = !prefs.bubble; savePrefs(); } });
  insertAfter(M.Insert, 'Table',
    { label: 'Chart', icon: 'chart', disabled: ro, sub: () => [{ label: 'New chart…', action: () => openChart() }, { label: 'From this table', disabled: () => !inTable(), action: () => openChart(null, inTable()) }] },
    { label: 'Diagram…', icon: 'flow', disabled: ro, action: () => openDiagram() },
    { label: 'Equation…', icon: 'sigma', disabled: ro, action: () => openEquation() },
    { label: 'Drawing…', icon: 'pen', disabled: ro, action: () => openDrawing() },
    { label: 'Signature…', icon: 'pen', disabled: ro, action: () => openDrawing(null, true) });
  insertAfter(M.Insert, 'Table of contents',
    { label: 'Footnote', icon: 'foot', disabled: ro, action: insertFootnote },
    { label: 'Callout box', icon: 'callout', disabled: ro, sub: [
      { label: '💡  Info', action: () => insertCallout('info') }, { label: '⚠️  Warning', action: () => insertCallout('warning') }, { label: '✅  Success', action: () => insertCallout('success') },
      { label: '⛔  Danger', action: () => insertCallout('danger') }, { label: '📝  Note', action: () => insertCallout('note') }, '-', { label: 'Remove callout', action: removeCallout }] },
    { label: 'Merge field…', disabled: ro, action: insertField },
    { label: 'Placeholder text (lorem ipsum)', disabled: ro, action: () => insertLorem(3) });
  M.Format.push('-', { label: 'Transform', icon: 'wand', disabled: ro, sub: [
    { label: 'Sort lines A → Z', action: () => transformLines('asc') }, { label: 'Sort lines Z → A', action: () => transformLines('desc') },
    { label: 'Reverse order', action: () => transformLines('rev') }, { label: 'Shuffle', action: () => transformLines('shuffle') }, { label: 'Remove duplicate lines', action: () => transformLines('dedupe') },
    '-', { label: 'Convert lines to table', action: linesToTable },
    { label: 'Sort table by this column (A → Z)', disabled: () => !inTable(), action: () => sortTable(false) },
    { label: 'Sort table by this column (Z → A)', disabled: () => !inTable(), action: () => sortTable(true) },
    { label: 'Download table as CSV', disabled: () => !inTable(), action: tableCsvDownload },
  ] });
  M.Tools.unshift(
    { label: 'Command palette', icon: 'zap', kbd: 'Ctrl+Shift+P', action: () => openPalette() },
    { label: 'Writing insights', icon: 'insight', kbd: 'Ctrl+Alt+I', action: () => openSide(insights) },
    { label: 'Read aloud', icon: 'speaker', kbd: 'Ctrl+Alt+R', check: () => tts.on, action: () => tts.on ? stopReading() : readAloud() },
    { label: 'Voice typing', icon: 'mic', kbd: 'Ctrl+Shift+S', check: () => dict.on, action: toggleDictation, disabled: ro },
    { label: 'Writing goal…', icon: 'target', action: openGoal },
    { label: 'Focus timer', icon: 'timer', sub: () => [...[15, 25, 45, 60].map(m => ({ label: `Start ${m} minutes`, action: () => timerStart(m) })), { label: 'Pause', disabled: () => timer.state !== 'run', action: timerPause }, { label: 'Reset', disabled: () => timer.state === 'idle', action: timerReset }] },
    '-',
    { label: 'Mail merge…', icon: 'merge', action: openMailMerge, disabled: ro },
    { label: 'Fill in {{fields}}…', action: fillFieldsNow, disabled: ro },
    { label: 'Compare documents…', icon: 'diff', action: openCompare },
    { label: 'Recalculate table formulas', icon: 'sigma', action: () => { const n = recalcTables(); toast(n ? 'Formulas recalculated' : 'No formulas found — type =SUM(ABOVE) in a table cell'); } },
    '-');
  insertAfter(M.Tools, 'Automatic substitutions',
    { label: 'Inline calculator (2+2= → 4)', check: () => prefs.calc, action: () => { prefs.calc = !prefs.calc; savePrefs(); } },
    { label: 'Slash commands ( / )', check: () => prefs.slash, action: () => { prefs.slash = !prefs.slash; savePrefs(); } },
    { label: 'Record writing replay', check: () => prefs.recordReplay !== false, action: () => { prefs.recordReplay = prefs.recordReplay === false; savePrefs(); } });
  M.Help.unshift({ label: 'Pro feature tour', icon: 'zap', action: openTour }, '-');
});

/* palette-only extras */
cmd('Toggle dark theme', () => $('#themeBtn').click(), { icon: 'moon', group: 'View' });
cmd('New document', () => F.createDoc('blank'), { icon: 'doc', group: 'File' });
cmd('Go to home screen', () => { location.hash = ''; }, { icon: 'doc', group: 'Navigate', when: inEditor });
cmd('Export backup of all documents', async () => { await F.flushSave(); const all = await F.Store.all(); F.download(`folio-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'folio-docs', version: 1, exported: Date.now(), docs: all }), 'application/json'); }, { icon: 'download', group: 'File' });
cmd('Pro feature tour', openTour, { icon: 'zap', group: 'Help' });
cmd('Writing streak & goal', openGoal, { icon: 'target', group: 'Tools', when: inEditor });
cmd('Stop reading aloud', () => stopReading(), { icon: 'stop', group: 'Tools', when: () => tts.on });

/* =========================================================
   Keyboard shortcuts
   ========================================================= */
on.key.push(e => {
  if (!inEditor() || modalOpen() || !mod(e) || (e.getModifierState && e.getModifierState('AltGraph'))) return false;
  if (e.altKey && !e.shiftKey && e.code === 'KeyR') { tts.on ? stopReading() : readAloud(); return true; }
  if (e.altKey && !e.shiftKey && e.code === 'KeyI') { toggleSide(insights); return true; }
  if (!e.altKey && e.shiftKey && e.code === 'KeyS') { toggleDictation(); return true; }
  return false;
});

/* =========================================================
   Mount UI: toolbar buttons, status bar, home
   ========================================================= */
function mountToolbar() {
  const tb = $('#toolbar'), spacer = $('.tb-spacer', tb);
  if (!spacer || $('.pro-btn', tb)) return;
  const btns = [
    ['palette', `Command palette (${kbd('Ctrl+Shift+P')})`, 'zap', () => openPalette(), 'keep'],
    ['equation', 'Insert equation', 'sigma', () => openEquation()],
    ['diagram', 'Insert diagram', 'flow', () => openDiagram()],
    ['chart', 'Insert chart', 'chart', () => openChart(null, inTable())],
    ['draw', 'Drawing', 'pen', () => openDrawing()],
    ['insights', `Writing insights (${kbd('Ctrl+Alt+I')})`, 'insight', () => toggleSide(insights), 'keep'],
    ['speak', `Read aloud (${kbd('Ctrl+Alt+R')})`, 'speaker', () => tts.on ? stopReading() : readAloud(), 'keep'],
    ['mic', `Voice typing (${kbd('Ctrl+Shift+S')})`, 'mic', toggleDictation],
  ];
  const frag = document.createDocumentFragment();
  frag.appendChild(el('span', { class: 'tb-sep' }));
  for (const [id, title, ic, fn, cls] of btns) {
    const b = el('button', { class: 'tb-btn pro-btn ' + (cls || ''), title, 'data-pro': id }, icon(ic));
    b.addEventListener('click', fn); frag.appendChild(b);
  }
  tb.insertBefore(frag, spacer);
}
on.opened.push(mountToolbar);
function mount() {
  const pages = $('#sbPages'); pages.after(sbGoal); sbGoal.after(sbTimer); renderTimer();
  $('#starBtn').after(lockBadge);
  $('.home-actions').before(homeStreak); renderHomeStreak();
  const hb = el('button', { class: 'icon-btn', title: `Command palette (${kbd('Ctrl+Shift+P')})` }, icon('zap')); hb.onclick = () => openPalette();
  $('.home-actions').prepend(hb);
  if (!localStorage.getItem('folio.proSeen')) { localStorage.setItem('folio.proSeen', '1'); setTimeout(() => toast(`✨ New: press ${kbd('Ctrl+Shift+P')} for the command palette, or type / on an empty line`, 6000), 1200); }
}
mount();

})();
