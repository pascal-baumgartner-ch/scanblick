// SPDX-License-Identifier: AGPL-3.0-or-later
/* Offline-Betrieb: Dateien der App werden auf dem iPhone gespeichert.
   Mit Internet wird zuerst die neue Version geladen, sonst die gespeicherte. */
const CACHE = 'scanner-60';
const FILES = ['./', 'index.html', 'theme.js', 'app.css', 'app.js', 'pdf.js', 'scan.js', 'worker.js', 'g4.js', 'ocr.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
// Texterkennung und PDF-Import: grosse Dateien, fehlen sie, läuft die App trotzdem
const OCR = ['pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'pdfjs/wasm/openjpeg.wasm', 'pdfjs/wasm/jbig2.wasm', 'pdfjs/wasm/qcms_bg.wasm', 'tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'deu.traineddata.gz', 'eng.traineddata.gz', 'fra.traineddata.gz', 'ita.traineddata.gz'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('scanner-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()).then(() => { caches.open(CACHE).then(c => Promise.allSettled(OCR.map(f => c.match(f).then(r => r || c.add(f))))); })));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(e.request, { ignoreSearch: true });
    if (old && OCR.some(f => e.request.url.split('?')[0].endsWith('/' + f))) return old;
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.then(r => r.ok ? r : old), new Promise(r => setTimeout(() => r(old), 2500))]).catch(() => old);
  })());
});
