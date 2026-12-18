// SPDX-License-Identifier: AGPL-3.0-or-later
// Scanblick: Copyright (C) 2026 Pascal Baumgartner, Solothurn
'use strict';
const VERSION = '6.0', BUILD = '18.12.2026';
const $ = id => document.getElementById(id);

/* ---------- Hintergrundrechner ---------- */
const worker = new Worker('worker.js'), waiting = new Map(); let callId = 0;
worker.onmessage = ({ data }) => { const p = waiting.get(data.id); waiting.delete(data.id); data.err ? p.no(new Error(data.err)) : p.ok(data.r); };
worker.onerror = () => { for (const p of waiting.values()) p.no(new Error('Rechner gestoppt')); waiting.clear(); };
const call = (op, args = {}, move = []) => new Promise((ok, no) => { const id = ++callId; waiting.set(id, { ok, no }); worker.postMessage({ id, op, ...args }, move); });

/* ---------- Speicher auf dem Gerät: Dokumente und Seiten ---------- */
const db = new Promise(ok => {
  try {
    const r = indexedDB.open('scanner', 2);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('pages')) d.createObjectStore('pages', { keyPath: 'id' }); if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' }); };
    r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
  } catch { ok(null); }
});
const store = (name, mode, fn) => db.then(d => d && new Promise(ok => { try { const t = d.transaction(name, mode), q = fn(t.objectStore(name)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ok(null); } catch { ok(null); } }));
const putPage = p => { const r = { ...p }; delete r.part; delete r.ocrFail; return store('pages', 'readwrite', s => s.put(r)); };
const putDoc = d => store('docs', 'readwrite', s => s.put({ ...d }));

/* ---------- Zustand ---------- */
let docs = [], pages = [], cur = null, openDoc = null, draft = null, target = null, pdfDoc = null, pdfFile = null, job = 0;
const prefs = (() => { const d = { mode: 'bw', strength: 0, straight: true, text: true }; try { return { ...d, ...JSON.parse(localStorage.getItem('scanner-prefs') || '{}') }; } catch { return d; } })();
const savePrefs = () => { try { localStorage.setItem('scanner-prefs', JSON.stringify(prefs)); } catch { } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pagesOf = id => pages.filter(p => p.docId === id).sort((a, b) => a.pos - b.pos);
const docOf = id => docs.find(d => d.id === id) || (draft && draft.id === id ? draft : null);
const SCREENS = ['home', 'doc', 'crop', 'edit', 'settings'];
const show = id => { for (const s of SCREENS) $(s).hidden = s !== id; if (id === 'edit') fit(); };
const busy = t => { $('busy').hidden = !t; $('busyText').textContent = t || ''; };
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const day = t => { const d = new Date(t), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const docName = d => d.name || `Scan ${day(d.created)}`;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function ask(title, text, yes, no, red) {
  $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes; $('askYes').classList.toggle('red', !!red); $('askNo').textContent = no || ''; $('askNo').hidden = !no;
  $('ask').returnValue = ''; $('ask').showModal(); return new Promise(r => $('ask').addEventListener('close', () => r($('ask').returnValue === 'yes'), { once: true }));
}
$('askYes').onclick = () => $('ask').close('yes'); $('askNo').onclick = () => $('ask').close('');
const fail = (e, text) => { console.error(e); busy(''); return ask('Das hat nicht geklappt', text, 'OK'); };

/* ---------- Zoomen nur in der Vorschau, nicht in der App ---------- */
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });

/* ---------- Dokumentliste ---------- */
let selecting = false, picked = [];
function renderHome() {
  docs.sort((a, b) => b.created - a.created);
  if (!docs.length) selecting = false; picked = picked.filter(id => docs.some(d => d.id === id));
  $('selectDocs').hidden = !docs.length; $('selectDocs').textContent = selecting ? 'Abbrechen' : 'Auswählen';
  $('homeBar').hidden = selecting; $('selBar').hidden = !selecting; $('docs').classList.toggle('sel', selecting);
  $('merge').disabled = picked.length < 2; $('selDel').disabled = !picked.length; $('selInfo').textContent = picked.length ? `${picked.length} ausgewählt` : 'Dokumente antippen';
  $('empty').hidden = docs.length > 0; $('docs').hidden = !docs.length;
  $('docs').replaceChildren(...docs.map(d => {
    const ps = pagesOf(d.id), li = el('li'), b = el('button'), pic = el('span', 'pic'), im = el('img'), t = el('span', 'txt'), st = el('small');
    im.alt = ''; if (ps[0]) im.src = ps[0].thumb; pic.append(im); st.dataset.doc = d.id; st.textContent = docLabel(d);
    t.append(el('b', '', docName(d)), el('small', '', `${ps.length} ${ps.length === 1 ? 'Seite' : 'Seiten'} · ${new Date(d.created).toLocaleDateString('de-CH')}`), st);
    if (selecting) { const k = picked.indexOf(d.id), c = el('span', 'chk' + (k >= 0 ? ' on' : ''), k >= 0 ? String(k + 1) : ''); b.append(c); b.setAttribute('aria-pressed', k >= 0); }
    b.append(pic, t); if (!selecting) b.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#i-next"/></svg>');
    b.onclick = () => { if (!selecting) return showDoc(d.id); const k = picked.indexOf(d.id); if (k >= 0) picked.splice(k, 1); else picked.push(d.id); renderHome(); }; li.append(b); return li;
  }));
  openDoc = null; show('home');
}
$('selectDocs').onclick = () => { selecting = !selecting; picked = []; renderHome(); };
$('merge').onclick = async () => {
  const ds = picked.map(docOf).filter(Boolean); if (ds.length < 2) return; const n = ds.reduce((s, d) => s + pagesOf(d.id).length, 0);
  if (!await ask('Dokumente zusammenführen?', `${ds.length} Dokumente werden zu «${docName(ds[0])}» mit ${n} Seiten. Die Seiten folgen in der Reihenfolge deiner Auswahl.`, 'Zusammenführen', 'Abbrechen')) return;
  let pos = 0; for (const d of ds) for (const p of pagesOf(d.id)) { p.docId = ds[0].id; p.pos = pos++; putPage(p); }
  for (const d of ds.slice(1)) { docs = docs.filter(x => x.id !== d.id); store('docs', 'readwrite', s => s.delete(d.id)); }
  selecting = false; picked = []; renderHome(); showDoc(ds[0].id);
};
$('selDel').onclick = async () => {
  const ds = picked.map(docOf).filter(Boolean); if (!ds.length) return; const n = ds.length;
  if (!await ask(n === 1 ? 'Dokument löschen?' : `${n} Dokumente löschen?`, `${n === 1 ? `«${docName(ds[0])}» wird` : `${n} Dokumente werden`} gelöscht. Das lässt sich nicht rückgängig machen.`, 'Löschen', 'Abbrechen', true)) return;
  for (const d of ds) dropDoc(d.id); selecting = false; picked = []; renderHome();
};
$('newDoc').onclick = () => { draft = { id: uid(), name: '', created: Date.now() }; target = draft.id; $('cam').click(); };

/* ---------- Ein Dokument ---------- */
function showDoc(id) {
  const d = docOf(id); if (!d || !pagesOf(id).length) return renderHome(); openDoc = id;
  $('docTitle').textContent = docName(d);
  $('grid').replaceChildren(...pagesOf(id).map((p, i) => {
    const li = el('li'), b = el('button'), s = el('span', 'pic'), im = el('img'), st = el('small');
    im.src = p.thumb; im.alt = ''; s.append(im); st.dataset.page = p.id; st.textContent = ocrLabel(p);
    b.append(s, `Seite ${i + 1}`, st); b.setAttribute('aria-label', `Seite ${i + 1} bearbeiten`); b.onclick = () => { if (!dragDone) openPage(p); }; li.dataset.id = p.id; li.append(b); sortable(li); return li;
  }));
  $('sortHint').hidden = pagesOf(id).length < 2;
  show('doc');
}
// Seite gedrückt halten, dann ziehen
let drag = null, dragDone = false;
function sortable(li) {
  li.onpointerdown = e => {
    if (pagesOf(openDoc).length < 2) return; dragDone = false; const x0 = e.clientX, y0 = e.clientY;
    const t = setTimeout(() => {
      const r = li.getBoundingClientRect(), g = li.querySelector('.pic').cloneNode(true); g.className = 'ghost'; Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: li.querySelector('.pic').offsetHeight + 'px' });
      document.body.append(g); li.classList.add('hole'); navigator.vibrate?.(10); drag = { li, g, dx: x0 - r.left, dy: y0 - r.top, id: e.pointerId };
    }, 380);
    const move = ev => { if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) stop(); else if (drag) dragTo(ev); };
    const stop = () => { clearTimeout(t); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    const up = () => { stop(); if (drag) dropPage(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  li.oncontextmenu = e => e.preventDefault();
}
$('grid').addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
function dragTo(e) {
  const { li, g } = drag; g.style.left = e.clientX - drag.dx + 'px'; g.style.top = e.clientY - drag.dy + 'px';
  const grid = $('grid'), gr = grid.getBoundingClientRect(); if (e.clientY > gr.bottom - 60) grid.scrollTop += 10; else if (e.clientY < gr.top + 60) grid.scrollTop -= 10;
  for (const o of grid.children) {
    if (o === li) continue; const r = o.getBoundingClientRect();
    if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) { const after = [...grid.children].indexOf(o) > [...grid.children].indexOf(li); o[after ? 'after' : 'before'](li); break; }
  }
}
function dropPage() {
  const { li, g } = drag; g.remove(); li.classList.remove('hole'); drag = null; dragDone = true; setTimeout(() => dragDone = false, 50);
  [...$('grid').children].forEach((o, i) => { const p = pages.find(q => q.id === o.dataset.id); if (p && p.pos !== i) { p.pos = i; putPage(p); } });
  pdfFile = null; showDoc(openDoc);
}
const back = () => openDoc && pagesOf(openDoc).length ? showDoc(openDoc) : renderHome();
$('docBack').onclick = () => { selecting = false; renderHome(); };
$('addPage').onclick = () => { target = openDoc; $('cam').click(); };
$('docShare').onclick = () => openFinish(openDoc);
$('docDel').onclick = async () => {
  const d = docOf(openDoc), n = pagesOf(openDoc).length;
  if (await ask('Dokument löschen?', `«${docName(d)}» mit ${n} ${n === 1 ? 'Seite' : 'Seiten'} wird gelöscht.`, 'Löschen', 'Behalten', true)) removeDoc(openDoc);
};
function dropDoc(id) {
  for (const p of pagesOf(id)) store('pages', 'readwrite', s => s.delete(p.id));
  pages = pages.filter(p => p.docId !== id); docs = docs.filter(d => d.id !== id); store('docs', 'readwrite', s => s.delete(id));
  if (reading && reading.docId === id) OCR.stop();
}
function removeDoc(id) { dropDoc(id); renderHome(); }

/* ---------- Texterkennung im Hintergrund ---------- */
let reading = null, ocrMissing = false;
const pending = () => pages.filter(p => !p.words && p.scan && !p.ocrFail);
const ocrLabel = p => !prefs.text || ocrMissing ? '' : p.words ? (p.words.length ? 'Text erkannt' : 'Kein Text gefunden') : p.ocrFail ? 'Text nicht erkannt' : p === reading ? 'Text wird erkannt …' + (p.part ? ` ${Math.round(p.part * 100)} %` : '') : p.scan ? 'Text folgt …' : '';
function docLabel(d) {
  if (!prefs.text || ocrMissing) return ''; const ps = pagesOf(d.id), open = ps.filter(p => !p.words && p.scan && !p.ocrFail).length;
  return open ? (ps.some(p => p === reading) ? 'Text wird erkannt …' : 'Text folgt …') : ps.length && ps.every(p => p.words) ? 'Text erkannt' : '';
}
function ocrShow(done) {
  document.querySelectorAll('[data-page]').forEach(e => { const p = pages.find(q => q.id === e.dataset.page); if (p) e.textContent = ocrLabel(p); });
  document.querySelectorAll('[data-doc]').forEach(e => { const d = docOf(e.dataset.doc); if (d) e.textContent = docLabel(d); });
  if ($('pdfBox').open) done ? makePDF() : pdfStatus();
}
async function readNext() {
  if (reading || !prefs.text || ocrMissing) return;
  const q = pending(), p = q.find(x => x.docId === pdfDoc) || q.find(x => x.docId === openDoc) || q[0]; if (!p) return; // sichtbares Dokument zuerst
  reading = p; p.part = 0; ocrShow();
  try { const w = await OCR.read(p.scan, v => { p.part = v; ocrShow(); }); p.words = w; delete p.scan; delete p.part; }
  catch (e) { console.warn(e); if (e.missing) ocrMissing = true; else p.ocrFail = true; }
  reading = null; if (pages.includes(p)) putPage(p);
  ocrShow(true); readNext();
}

/* ---------- Foto laden ---------- */
let saving = Promise.resolve();
let queue = [], qTotal = 0, qLabel = '';
async function loadFile(f) {
  try {
    busy('Blatt wird gesucht …'); await saving;
    const old = cur && cur.retake ? cur : null;
    await begin({ id: old ? old.id : uid(), docId: old ? old.docId : target, photo: await f.arrayBuffer(), type: f.type, quad: null, mode: prefs.mode, strength: prefs.strength, straight: prefs.straight });
  } catch (e) { await fail(e, 'Das Foto konnte nicht gelesen werden. Bitte wähle oder nimm es noch einmal.'); cur = null; if (!nextQueued()) back(); }
}
$('cam').onchange = () => { const f = $('cam').files[0]; $('cam').value = ''; if (f) { qLabel = queue.length ? qLabel : ''; loadFile(f); } };
// Mehrere Fotos aus der Mediathek: werden nacheinander die Seiten eines Dokuments
$('lib').onchange = () => { const fs = [...$('lib').files]; $('lib').value = ''; if (!fs.length) return; queue = fs; qTotal = fs.length; nextQueued(); };
function nextQueued() { const f = queue.shift(); if (!f) { qLabel = ''; return false; } qLabel = qTotal > 1 ? `Foto ${qTotal - queue.length} von ${qTotal}. ` : ''; loadFile(f); return true; }
// Bild-Symbol: Fotos aus der Mediathek oder ein PDF aus der Dateien-App
const pickFor = (id, title) => { target = id; $('pickTitle').textContent = title; $('pick').showModal(); };
$('pickPhotos').onclick = () => { $('pick').close(); $('lib').click(); };
$('pickPdf').onclick = () => { $('pick').close(); $('pdfIn').click(); };
$('pickNo').onclick = () => $('pick').close();
$('newFromLib').onclick = () => { draft = { id: uid(), name: '', created: Date.now() }; pickFor(draft.id, 'Neues Dokument'); };
$('addLib').onclick = () => pickFor(openDoc, 'Seiten hinzufügen');
const preview = $('photo');
async function decode(p) {
  const url = URL.createObjectURL(new Blob([p.photo], { type: p.type || 'image/jpeg' }));
  try {
    const im = new Image(); im.src = url; await im.decode();
    const k = Math.min(1, 4032 / Math.max(im.naturalWidth, im.naturalHeight), Math.sqrt(12.5e6 / (im.naturalWidth * im.naturalHeight)));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, c.width, c.height); return await loadCanvas(c);
  } finally { URL.revokeObjectURL(url); }
}
async function loadCanvas(c) {
  const g = c.getContext('2d', { willReadFrequently: true });
  const v = Math.min(1, 1800 / Math.max(c.width, c.height)); preview.width = Math.round(c.width * v); preview.height = Math.round(c.height * v); preview.getContext('2d').drawImage(c, 0, 0, preview.width, preview.height);
  const d = g.getImageData(0, 0, c.width, c.height), size = { w: c.width, h: c.height }; c.width = c.height = 0; // Speicher auf dem iPhone freigeben
  const r = await call('load', { ...size, buf: d.data.buffer }, [d.data.buffer]); return { ...size, ...r };
}
async function begin(p) {
  cur = p; await paint(); const r = await decode(p); p.pw = r.w; p.ph = r.h; p.quad = r.quad;
  $('cropHint').textContent = qLabel + (r.ok ? 'Blatt erkannt. Bei Bedarf die Ecken nachziehen.' : 'Kein Blatt erkannt. Ziehe die Ecken auf das Dokument.');
  busy(''); openCrop();
}

/* ---------- Zuschneiden ---------- */
let box = { x: 0, y: 0, k: 1 }, backQuad = null;
function openCrop() { cur.turned = 0; backQuad = cur.quad.map(p => p.slice()); show('crop'); layout(); }
function layout() {
  if ($('crop').hidden || !cur) return; const s = $('stage'), W = s.clientWidth, H = s.clientHeight, k = Math.min(W / cur.pw, H / cur.ph);
  box = { k, x: (W - cur.pw * k) / 2, y: (H - cur.ph * k) / 2 }; Object.assign(preview.style, { left: box.x + 'px', top: box.y + 'px', width: cur.pw * k + 'px', height: cur.ph * k + 'px' }); drawQuad();
}
function drawQuad() {
  const q = cur.quad.map(([x, y]) => [box.x + x * box.k, box.y + y * box.k]), a = box.x, b = box.y, c = a + cur.pw * box.k, d = b + cur.ph * box.k;
  $('poly').setAttribute('points', q.map(p => p.join()).join(' ')); $('shade').setAttribute('d', `M${a} ${b}H${c}V${d}H${a}ZM${q.map(p => p.join(' ')).join('L')}Z`);
  // Griffe nach Lage im Bild beschriften, auch nach dem Drehen
  document.querySelectorAll('.corner').forEach((e, i) => { e.style.left = q[i][0] + 'px'; e.style.top = q[i][1] + 'px'; });
}
addEventListener('resize', layout);
const convex = q => q.every((b, i) => { const a = q[(i + 3) % 4], c = q[(i + 1) % 4]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > cur.pw * cur.ph * .002; });
function moveCorner(i, x, y) { const q = cur.quad.map(p => p.slice()); q[i] = [Math.min(cur.pw, Math.max(0, x)), Math.min(cur.ph, Math.max(0, y))]; if (convex(q)) { cur.quad = q; drawQuad(); } }
function loupe(i) {
  const l = $('loupe'), g = l.getContext('2d'), [x, y] = cur.quad[i], v = preview.width / cur.pw, r = preview.width * .045; l.hidden = false;
  g.fillStyle = '#000'; g.fillRect(0, 0, 240, 240); g.drawImage(preview, x * v - r, y * v - r, 2 * r, 2 * r, 0, 0, 240, 240);
  const p = j => { const [a, b] = cur.quad[j]; return [120 + (a - x) * v * 120 / r, 120 + (b - y) * v * 120 / r]; };
  g.strokeStyle = '#3d9bff'; g.lineWidth = 4; g.beginPath(); g.moveTo(...p((i + 3) % 4)); g.lineTo(120, 120); g.lineTo(...p((i + 1) % 4)); g.stroke();
  const left = box.x + x * box.k > $('stage').clientWidth / 2; Object.assign(l.style, { left: left ? '0' : 'auto', right: left ? 'auto' : '0', top: '0' });
}
document.querySelectorAll('.corner').forEach(e => {
  const i = +e.dataset.i; let off = null;
  e.onpointerdown = ev => { e.setPointerCapture(ev.pointerId); off = [cur.quad[i][0] * box.k - ev.clientX, cur.quad[i][1] * box.k - ev.clientY]; loupe(i); ev.preventDefault(); };
  e.onpointermove = ev => { if (!off) return; moveCorner(i, (ev.clientX + off[0]) / box.k, (ev.clientY + off[1]) / box.k); loupe(i); };
  e.onpointerup = e.onpointercancel = () => { off = null; $('loupe').hidden = true; };
  e.onkeydown = ev => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]; if (!d) return; ev.preventDefault(); const s = cur.pw / 300; moveCorner(i, cur.quad[i][0] + d[0] * s, cur.quad[i][1] + d[1] * s); };
});
const turn = q => [q[3], q[0], q[1], q[2]]; // Vierteldrehung im Uhrzeigersinn
$('cropRotate').onclick = () => { cur.quad = turn(cur.quad); drawQuad(); cur.turned = ((cur.turned || 0) + 1) % 4; $('cropHint').textContent = cur.turned ? `Das Ergebnis wird um ${cur.turned * 90}° gedreht.` : 'Keine Drehung.'; };
$('again').onclick = () => { cur.retake = true; $('cam').click(); };
$('cropCancel').onclick = () => { if (cur.ready) { cur.quad = backQuad; return show('edit'); } cur = null; if (!nextQueued()) back(); }; // bei mehreren Fotos: dieses überspringen
$('cropOk').onclick = () => process(true);


/* ---------- Bearbeiten ---------- */
const result = $('result');
async function process(geometry) {
  const me = ++job, p = cur; $('cropOk').disabled = true;
  try {
    busy(geometry ? (p.straight ? 'Seite wird begradigt …' : 'Seite wird entzerrt …') : 'Filter wird angewendet …'); await paint();
    if (!await develop(p, geometry, () => me === job && cur === p)) return;
    syncEdit(); show('edit'); busy('');
  } catch (e) { if (me === job) { await fail(e, 'Die Seite konnte nicht verarbeitet werden. Prüfe die Ecken und versuche es noch einmal.'); openCrop(); } }
  finally { $('cropOk').disabled = false; }
}
// Seite rechnen und in die Vorschau zeichnen
async function develop(p, geometry, still = () => true) {
  if (geometry) { p.ready = false; Object.assign(p, await call('warp', { quad: p.quad, straight: p.straight })); p.ready = true; }
  const r = await call('filter', { mode: p.mode, strength: p.strength }); if (!still()) return false;
  result.width = r.w; result.height = r.h; const g = result.getContext('2d');
  sharpPath = r.path ? new Path2D(r.path) : null; $('sharp').hidden = true;
  if (r.path) { g.fillStyle = '#fff'; g.fillRect(0, 0, r.w, r.h); g.fillStyle = '#000'; g.setTransform(.2, 0, 0, .2, 0, 0); g.fill(new Path2D(r.path), 'evenodd'); g.setTransform(1, 0, 0, 1, 0, 0); }
  else g.putImageData(new ImageData(new Uint8ClampedArray(r.rgba), r.w, r.h), 0, 0);
  p.packed = r.fax || r.packed || null; p.kind = r.fax ? 'fax' : 'bw'; p.fw = r.fw; p.fh = r.fh; return true;
}
const isNew = p => !pages.some(q => q.id === p.id);
function syncEdit() {
  const ps = pagesOf(cur.docId), i = ps.findIndex(p => p.id === cur.id); $('editTitle').textContent = `Seite ${(i < 0 ? ps.length : i) + 1}`;
  $('editOk').textContent = !isNew(cur) ? 'Sichern' : queue.length ? 'Nächstes Foto' : 'Fertig'; $('next').hidden = !isNew(cur) || queue.length > 0;
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-checked', b.dataset.mode === cur.mode)); $('strength').value = cur.strength; $('straight').checked = cur.straight;
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { if (cur.mode === b.dataset.mode) return; cur.mode = b.dataset.mode; syncEdit(); process(false); });
$('strength').onchange = e => { cur.strength = +e.target.value; process(false); };
$('straight').onchange = e => { cur.straight = e.target.checked; process(true); };
$('editRotate').onclick = () => { cur.quad = turn(cur.quad); process(true); };
$('editCrop').onclick = () => { $('cropHint').textContent = 'Ziehe die Ecken auf das Dokument.'; openCrop(); };

/* Vorschau: mit zwei Fingern zoomen und verschieben, doppeltippen */
const view = $('view'), touch = new Map(); let z = { s: 1, x: 0, y: 0 }, base = { w: 1, h: 1 }, pinch = null, tap = { t: 0, x: 0, y: 0 };
function fit() {
  if ($('edit').hidden || !result.width) return; const W = view.clientWidth, H = view.clientHeight, k = Math.min((W - 40) / result.width, (H - 24) / result.height);
  base = { w: result.width * k, h: result.height * k }; result.style.width = base.w + 'px'; result.style.height = base.h + 'px'; z = { s: 1, x: (W - base.w) / 2, y: (H - base.h) / 2 }; apply();
}
function apply() {
  const W = view.clientWidth, H = view.clientHeight, w = base.w * z.s, h = base.h * z.s;
  z.x = w + 40 <= W ? (W - w) / 2 : Math.min(20, Math.max(W - w - 20, z.x)); z.y = h + 24 <= H ? (H - h) / 2 : Math.min(12, Math.max(H - h - 12, z.y));
  result.style.transform = `translate(${z.x}px,${z.y}px) scale(${z.s})`; $('sharp').hidden = true; clearTimeout(sharpT); if (z.s > 1.05) sharpT = setTimeout(sharpen, 180);
}
// Nach dem Zoomen den sichtbaren Ausschnitt in voller Auflösung zeichnen
let sharpPath = null, sharpT = 0;
function sharpen() {
  if ($('edit').hidden || touch.size || z.s <= 1.05 || !result.width) return;
  const c = $('sharp'), r = devicePixelRatio || 1, W = view.clientWidth, H = view.clientHeight, k = z.s * base.w / result.width;
  c.width = Math.round(W * r); c.height = Math.round(H * r); const g = c.getContext('2d');
  g.setTransform(r * k, 0, 0, r * k, r * z.x, r * z.y); g.fillStyle = '#fff'; g.fillRect(0, 0, result.width, result.height);
  if (sharpPath) { g.scale(.2, .2); g.fillStyle = '#000'; g.fill(sharpPath, 'evenodd'); } // Schwarzweiss: Umrisse, beliebig scharf
  else { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(result, 0, 0); }
  c.hidden = false;
}
function zoomAt(s, cx, cy) { s = Math.min(8, Math.max(1, s)); z.x = cx - (cx - z.x) * s / z.s; z.y = cy - (cy - z.y) * s / z.s; z.s = s; apply(); }
addEventListener('resize', fit);
const pos = e => { const r = view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
view.onpointerdown = e => { view.setPointerCapture(e.pointerId); touch.set(e.pointerId, pos(e)); pinch = null; };
view.onpointermove = e => {
  if (!touch.has(e.pointerId)) return; const [x, y] = pos(e), [ox, oy] = touch.get(e.pointerId); touch.set(e.pointerId, [x, y]);
  if (touch.size >= 2) {
    const [a, b] = [...touch.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pinch) { z.x += c[0] - pinch.c[0]; z.y += c[1] - pinch.c[1]; zoomAt(z.s * d / pinch.d, c[0], c[1]); } pinch = { d, c };
  } else if (z.s > 1) { z.x += x - ox; z.y += y - oy; apply(); }
};
view.onpointerup = view.onpointercancel = e => {
  const p = touch.get(e.pointerId); touch.delete(e.pointerId); pinch = null; if (!p || e.type === 'pointercancel') return;
  const t = Date.now(); if (t - tap.t < 320 && Math.hypot(p[0] - tap.x, p[1] - tap.y) < 30) { zoomAt(z.s > 1.2 ? 1 : 3, p[0], p[1]); tap.t = 0; } else tap = { t, x: p[0], y: p[1] };
};
view.onwheel = e => { e.preventDefault(); const [x, y] = pos(e); zoomAt(z.s * Math.exp(-e.deltaY / 300), x, y); };

async function keep() { // Seite fertig: Bild für das PDF und Vorschaubild ablegen
  const p = cur, fresh = isNew(p);
  Object.assign(prefs, { mode: p.mode, strength: p.strength, straight: p.straight }); savePrefs();
  const scan = await call('ocr');
  const t = document.createElement('canvas'), k = 420 / Math.max(result.width, result.height); t.width = Math.round(result.width * k); t.height = Math.round(result.height * k);
  const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(result, 0, 0, t.width, t.height);
  let data = p.packed, kind = p.kind; if (!data) { kind = 'jpg'; const b = await new Promise(r => result.toBlob(r, 'image/jpeg', .85)); if (!b) throw new Error('Bild leer'); data = await b.arrayBuffer(); }
  const ps = pagesOf(p.docId), old = pages.find(q => q.id === p.id), pos = old ? old.pos : (ps.length ? ps[ps.length - 1].pos + 1 : 0);
  const rec = { id: p.id, docId: p.docId, pos, photo: p.photo, type: p.type, quad: p.quad, pw: p.pw, ph: p.ph, mode: p.mode, strength: p.strength, straight: p.straight, w: result.width, h: result.height, mmW: p.mmW, mmH: p.mmH, kind, data, fw: p.fw, fh: p.fh, scan, thumb: t.toDataURL('image/jpeg', .8) };
  if (!docs.some(d => d.id === p.docId)) { const d = docOf(p.docId) || { id: p.docId, name: '', created: Date.now() }; docs.push(d); putDoc(d); if (draft && draft.id === d.id) draft = null; }
  if (old) pages[pages.indexOf(old)] = rec; else pages.push(rec);
  pdfFile = null; cur = null; openDoc = p.docId; putPage(rec); readNext(); return fresh;
}
$('editOk').onclick = async () => {
  let fresh; try { fresh = await (saving = keep()); } catch (e) { saving = Promise.resolve(); return fail(e, 'Die Seite konnte nicht gespeichert werden.'); }
  showDoc(openDoc); if (!fresh) return;
  if (queue.length) return nextQueued(); // mehrere Fotos: gleich das nächste
  openFinish(openDoc, true); // Dokument fertig: Name und Teilen
};
$('next').onclick = () => { target = cur.docId; queue = []; $('cam').click(); saving = keep().then(() => { }, e => fail(e, 'Die Seite konnte nicht gespeichert werden.')); };
$('del').onclick = async () => {
  if (isNew(cur)) { cur = null; if (!nextQueued()) back(); return; }
  if (!await ask('Seite löschen?', 'Das Foto dieser Seite wird entfernt.', 'Löschen', 'Behalten', true)) return;
  const id = cur.id, d = cur.docId; pages = pages.filter(p => p.id !== id); pdfFile = null; cur = null; store('pages', 'readwrite', s => s.delete(id));
  if (!pagesOf(d).length) removeDoc(d); else showDoc(d);
};
async function openPage(rec) {
  try { busy('Seite wird geöffnet …'); cur = { ...rec }; delete cur.data; const q = rec.quad; await paint(); await decode(cur); cur.quad = q; await process(true); }
  catch (e) { await fail(e, 'Das Foto dieser Seite konnte nicht geöffnet werden.'); cur = null; back(); }
}

/* ---------- Dokument abschliessen und als PDF teilen ---------- */
const clean = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\.pdf$/i, '').replace(/\s+/g, ' ').trim();
let finishing = false;
function openFinish(id, done) {
  const d = docOf(id); if (!d) return; pdfDoc = id; finishing = !!done;
  $('pdfTitle').textContent = done ? 'Dokument fertig' : 'Als PDF teilen'; $('fname').value = docName(d); $('textOn').checked = prefs.text;
  $('pdfBox').showModal(); makePDF(); if (prefs.text) { ocrMissing = false; for (const p of pagesOf(id)) delete p.ocrFail; readNext(); }
  if (done || !d.name) { $('fname').focus(); $('fname').select(); }
}
function saveName() { const d = docOf(pdfDoc); if (!d) return; const n = clean($('fname').value); if (n === docName(d)) return; d.name = n; putDoc(d); $('docTitle').textContent = docName(d); }
function makePDF() {
  const d = docOf(pdfDoc); if (!d) return; const ps = pagesOf(pdfDoc), n = clean($('fname').value) || docName(d);
  pdfFile = new File([buildPDF(ps, n, prefs.text)], n + '.pdf', { type: 'application/pdf' }); pdfStatus(); $('share').disabled = !ps.length;
}
function pdfStatus() {
  if (!pdfFile) return; const ps = pagesOf(pdfDoc), kb = pdfFile.size / 1024, wait = prefs.text && !ocrMissing ? ps.filter(p => !p.words && p.scan && !p.ocrFail).length : 0, done = ps.filter(p => p.words).length, part = reading && reading.docId === pdfDoc && reading.part ? ` (${Math.round(reading.part * 100)} %)` : '';
  $('pdfInfo').textContent = `${ps.length} ${ps.length === 1 ? 'Seite' : 'Seiten'}, ${kb < 1000 ? Math.round(kb) + ' KB' : (kb / 1024).toFixed(1) + ' MB'}`;
  $('textInfo').textContent = !prefs.text ? 'Der Text im PDF lässt sich nicht suchen oder kopieren.' : ocrMissing ? 'Die Texterkennung ist noch nicht eingerichtet. Im Repository fehlen die drei Tesseract-Dateien (siehe README).'
    : wait ? `Text wird erkannt, noch ${wait} ${wait === 1 ? 'Seite' : 'Seiten'}${part}. Das PDF wird danach automatisch ergänzt.` : done === ps.length ? 'Text erkannt. Du kannst im PDF suchen und kopieren.' : `Text auf ${done} von ${ps.length} Seiten erkannt. Für die übrigen die Seite antippen und «Fertig» wählen.`;
  $('share').querySelector('span').textContent = wait ? 'Jetzt ohne vollen Text teilen' : 'Teilen';
}
$('textOn').onchange = e => { prefs.text = e.target.checked; savePrefs(); if (prefs.text) { ocrMissing = false; for (const p of pages) delete p.ocrFail; readNext(); } else OCR.stop(); ocrShow(); makePDF(); };
$('fname').onchange = () => { saveName(); makePDF(); }; $('fname').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('fname').blur(); } };
$('pdfClose').onclick = () => $('pdfBox').close();
$('pdfBox').addEventListener('close', () => { saveName(); pdfDoc = null; if (finishing || !$('home').hidden) renderHome(); finishing = false; });
$('share').onclick = async () => {
  saveName(); const id = pdfDoc, d = docOf(id); if (!pdfFile || pdfFile.name !== (clean($('fname').value) || docName(d)) + '.pdf') makePDF();
  try {
    if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) await navigator.share({ files: [pdfFile] });
    else { const a = document.createElement('a'), u = URL.createObjectURL(pdfFile); a.href = u; a.download = pdfFile.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  } catch (e) { if (e.name === 'AbortError') return; $('pdfBox').close(); return fail(e, 'Das PDF konnte nicht geteilt werden. Versuche es noch einmal.'); }
  finishing = false; $('pdfBox').close();
  if (await ask('Dokument löschen?', `Falls «${docName(d)}» gut angekommen ist, kannst du es in der App jetzt löschen.`, 'Löschen', 'Behalten')) removeDoc(id); else renderHome();
};

/* ---------- PDF übernehmen und nachträglich verbessern ---------- */
let pdfjs = null, pmMode = 'bw';
const loadPdfjs = async () => { if (!pdfjs) { pdfjs = await import('./pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = 'pdfjs/pdf.worker.min.mjs'; } return pdfjs; };
const pmSync = () => document.querySelectorAll('[data-pm]').forEach(b => b.setAttribute('aria-checked', b.dataset.pm === pmMode));
document.querySelectorAll('[data-pm]').forEach(b => b.onclick = () => { pmMode = b.dataset.pm; pmSync(); });
$('pmNo').onclick = () => $('pdfMode').close(); $('pmGo').onclick = () => $('pdfMode').close('go');
$('pdfIn').onchange = async () => {
  const f = $('pdfIn').files[0]; $('pdfIn').value = ''; if (!f) return; const docId = target; let doc, task;
  try {
    busy('PDF wird geöffnet …'); const lib = await loadPdfjs();
    task = lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false, wasmUrl: 'pdfjs/wasm/', standardFontDataUrl: 'pdfjs/standard_fonts/', useSystemFonts: false }); doc = await task.promise;
  } catch (e) { return fail(e, e && e.name === 'PasswordException' ? 'Dieses PDF ist mit einem Passwort geschützt und kann nicht geöffnet werden.' : 'Das PDF konnte nicht geöffnet werden.'); }
  busy(''); const n = doc.numPages; pmMode = prefs.mode; pmSync(); $('pmStraight').checked = prefs.straight;
  $('pmInfo').textContent = `«${f.name.replace(/\.pdf$/i, '')}», ${n} ${n === 1 ? 'Seite' : 'Seiten'}`; $('pdfMode').returnValue = ''; $('pdfMode').showModal();
  if (await new Promise(r => $('pdfMode').addEventListener('close', () => r($('pdfMode').returnValue), { once: true })) !== 'go') { task.destroy().catch(() => { }); return; }
  const d = docOf(docId); if (d && !d.name && !docs.some(x => x.id === docId)) d.name = clean(f.name);
  let done = 0;
  try {
    for (let i = 1; i <= n; i++) {
      busy(`PDF-Seite ${i} von ${n} wird verbessert …`); await saving;
      const page = await doc.getPage(i), v0 = page.getViewport({ scale: 1 });
      const k = Math.min(3508 / Math.max(v0.width, v0.height), Math.sqrt(12e6 / (v0.width * v0.height))), vp = page.getViewport({ scale: k });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise; page.cleanup();
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); // Original zum späteren Nachbearbeiten
      const p = cur = { id: uid(), docId, photo: await blob.arrayBuffer(), type: 'image/jpeg', mode: pmMode, strength: prefs.strength, straight: $('pmStraight').checked };
      const r = await loadCanvas(c); p.pw = r.w; p.ph = r.h; p.quad = r.ok && photoLike(r.quad, r.w, r.h) ? r.quad : [[0, 0], [r.w, 0], [r.w, r.h], [0, r.h]];
      await develop(p, true); await (saving = keep()); done++;
    }
    busy(''); task.destroy().catch(() => { }); prefs.mode = pmMode; savePrefs(); showDoc(docId);
  } catch (e) { cur = null; saving = Promise.resolve(); task.destroy().catch(() => { }); await fail(e, done ? `Nach ${done} von ${n} Seiten ist ein Fehler aufgetreten. Die fertigen Seiten sind gespeichert.` : 'Das PDF konnte nicht verarbeitet werden.'); done ? showDoc(docId) : back(); }
};
// Gefundenes Blatt nur übernehmen, wenn rundherum dunkler Untergrund liegt (abfotografiertes Blatt).
// Bei einem schon zugeschnittenen Scan ist der Rand Papier, dann bleibt die ganze Seite.
function photoLike(q, w, h) {
  const W = preview.width, H = preview.height, s = W / w, px = preview.getContext('2d').getImageData(0, 0, W, H).data;
  const qs = q.map(([x, y]) => [x * s, y * s]), inside = (x, y) => { let c = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = qs[i], [xj, yj] = qs[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  let a = 0, na = 0, b = 0, nb = 0;
  for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) { const o = (y * W + x) * 4, l = px[o] * .3 + px[o + 1] * .59 + px[o + 2] * .11; if (inside(x, y)) { a += l; na++; } else { b += l; nb++; } }
  if (nb < 40 || na < 40) return false; return b / nb < .75 * (a / na);
}

/* ---------- Einstellungen ---------- */
const mb = n => n < 1e6 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
function theme(t) {
  try { localStorage.setItem('scanner-theme', t); } catch { }
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  document.querySelectorAll('[data-theme]').forEach(b => b.setAttribute('aria-checked', b.dataset.theme === t)); tint();
}
function tint() { const m = document.querySelector('meta[name=theme-color]'), t = document.documentElement.dataset.theme, dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; m.content = dark ? '#000000' : '#f2f2f7'; }
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', tint);
document.querySelectorAll('[data-theme]').forEach(b => b.onclick = () => theme(b.dataset.theme));
async function openSettings() {
  let t = 'auto'; try { t = localStorage.getItem('scanner-theme') || 'auto'; } catch { } theme(t);
  const scans = pages.reduce((s, p) => s + (p.photo ? p.photo.byteLength : 0) + (p.data ? p.data.byteLength : 0) + (p.scan ? p.scan.byteLength : 0) + p.thumb.length, 0);
  $('stDocs').textContent = `${docs.length} (${pages.length} ${pages.length === 1 ? 'Seite' : 'Seiten'})`; $('stScans').textContent = mb(scans); $('stApp').textContent = '…'; $('wipe').disabled = !docs.length;
  $('version').textContent = `Scanblick ${VERSION} · ${BUILD}`; show('settings'); $('settings').querySelector('.scroll').scrollTop = 0;
  try { const e = await navigator.storage.estimate(); $('stApp').textContent = mb(Math.max(0, e.usage - scans)); } catch { $('stApp').textContent = 'unbekannt'; }
}
$('openSettings').onclick = openSettings; $('closeSettings').onclick = renderHome;
$('wipe').onclick = async () => {
  if (!await ask('Alle Scans löschen?', `${docs.length} ${docs.length === 1 ? 'Dokument wird' : 'Dokumente werden'} unwiderruflich gelöscht.`, 'Alle löschen', 'Abbrechen', true)) return;
  OCR.stop(); docs = []; pages = []; store('pages', 'readwrite', s => s.clear()); await store('docs', 'readwrite', s => s.clear()); call('free').catch(() => { }); openSettings();
};

/* ---------- Start ---------- */
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  tint();
  docs = (await store('docs', 'readonly', s => s.getAll())) || []; pages = (await store('pages', 'readonly', s => s.getAll())) || [];
  const loose = pages.filter(p => !p.docId || !docs.some(d => d.id === p.docId)); // Seiten aus Version 3: ein Dokument
  if (loose.length) { const d = { id: uid(), name: '', created: Date.now() }; docs.push(d); putDoc(d); for (const p of loose) { p.docId = d.id; putPage(p); } }
  renderHome(); readNext();
})();
