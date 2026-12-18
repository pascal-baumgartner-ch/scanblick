// SPDX-License-Identifier: AGPL-3.0-or-later
/* Texterkennung im Hintergrund mit Tesseract (Dateien liegen im selben Ordner wie die App). */
'use strict';
const OCR = (() => {
  const url = f => new URL(f, location.href).href;
  let engine = null, idle = 0, onProgress = () => { };
  const script = () => window.Tesseract ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'tesseract.min.js'; s.onload = ok; s.onerror = () => { s.remove(); no(Object.assign(new Error('Tesseract fehlt'), { missing: true })); }; document.head.append(s); });
  async function start() {
    await script();
    const w = await Tesseract.createWorker(['deu', 'eng', 'fra', 'ita'], 1, {
      workerPath: url('worker.min.js'), workerBlobURL: false, corePath: url('tesseract-core-simd-lstm.wasm.js'), langPath: url('.').replace(/\/$/, ''), gzip: true, cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') onProgress(m.progress); }, errorHandler: e => console.error(e),
    });
    await w.setParameters({ tessedit_pageseg_mode: '3', user_defined_dpi: '300' }); return w;
  }
  const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Zeit abgelaufen')), ms))]);
  async function stop() { const e = engine; engine = null; clearTimeout(idle); try { (await e)?.terminate(); } catch { } }
  return {
    async read(png, progress) { // -> [Text, x0, x1, Grundlinie, Zeilenhöhe]
      onProgress = progress; clearTimeout(idle);
      try {
        engine = engine || start(); const { data } = await limit(engine.then(w => w.recognize(new Blob([png], { type: 'image/png' }), {}, { text: false, blocks: true })), 180000), out = [];
        for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
          const B = l.baseline, size = Math.max(6, (l.bbox.y1 - l.bbox.y0) * .95);
          for (const w of l.words || []) {
            const t = (w.text || '').trim(); if (!t || w.confidence < 25 || w.bbox.x1 <= w.bbox.x0) continue;
            const base = B && B.x1 > B.x0 ? B.y0 + (B.y1 - B.y0) * ((w.bbox.x0 + w.bbox.x1) / 2 - B.x0) / (B.x1 - B.x0) : l.bbox.y1 - size * .2;
            out.push([t, w.bbox.x0, w.bbox.x1, Math.round(base), Math.round(size)]);
          }
        }
        idle = setTimeout(stop, 45000); return out; // Speicher wieder freigeben
      } catch (e) { await stop(); throw e; }
    }, stop,
  };
})();
