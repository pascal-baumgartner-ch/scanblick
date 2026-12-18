// SPDX-License-Identifier: AGPL-3.0-or-later
/* Kleiner PDF-Schreiber: pro Seite ein Bild, dazu auf Wunsch der erkannte Text als unsichtbare Ebene. */
'use strict';
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,552,400,549,333,333,333,576,537,333,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,549,611,556,556,556,556,500,556,500]; // Zeichenbreiten ab Code 32
const CP = new Map([...'\u20ac\u0000\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u0000\u017d\u0000\u0000\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u0000\u017e\u0178'].map((c, i) => [c, 128 + i]).filter(([c]) => c !== '\u0000'));
const winAnsi = s => [...s.normalize('NFC')].map(c => CP.get(c) ?? (c.charCodeAt(0) < 256 && c.length === 1 && c >= ' ' ? c.charCodeAt(0) : 63));
// words: [Text, x0, x1, Grundlinie, Zeilenhöhe] in Pixeln der Seite
function textLayer(words, k, H) {
  const o = ['BT 3 Tr'];
  for (const [t, x0, x1, base, size] of words) {
    const c = winAnsi(t), n = c.reduce((s, v) => s + (HELV[v - 32] || 500), 0) / 1000, S = Math.max(2, size * k); if (!n) continue;
    o.push(`/F ${S.toFixed(2)} Tf ${((x1 - x0) * k / (n * S) * 100).toFixed(1)} Tz 1 0 0 1 ${(x0 * k).toFixed(2)} ${(H - base * k).toFixed(2)} Tm <${[...c, 32].map(v => v.toString(16).padStart(2, '0')).join('')}> Tj`);
  }
  return o.join('\n') + '\nET';
}
function buildPDF(pages, title, withText) {
  const enc = new TextEncoder(), parts = [], off = [0]; let pos = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : new Uint8Array(x); parts.push(b); pos += b.length; };
  const obj = (n, dict, stream) => { off[n] = pos; put(`${n} 0 obj\n${dict}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  const hex = s => '<FEFF' + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
  const d = new Date(), z = n => String(n).padStart(2, '0'), date = `D:${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
  put('%PDF-1.4\n'); put([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${hex(title)} /Creator (Scanner) /CreationDate (${date}) >>`);
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const n = 5 + i * 3, w = p.mmW * 72 / 25.4, h = p.mmH * 72 / 25.4, W = w.toFixed(2), H = h.toFixed(2);
    let c = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`; if (withText && p.words && p.words.length) c += '\n' + textLayer(p.words, w / p.w, h);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I ${n + 2} 0 R >> /Font << /F 4 0 R >> >> /Contents ${n + 1} 0 R >>`);
    const cb = enc.encode(c); obj(n + 1, `<< /Length ${cb.length} >>`, cb);
    const iw = p.kind === 'fax' ? p.fw : p.w, ih = p.kind === 'fax' ? p.fh : p.h, base = `<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /Length ${p.data.byteLength}`;
    obj(n + 2, p.kind === 'fax' ? `${base} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns ${iw} /Rows ${ih} >> >>`
      : p.kind === 'bw' ? `${base} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 1 /BitsPerComponent 1 /Columns ${iw} >> >>`
      : `${base} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate true /Filter /DCTDecode >>`, p.data);
  });
  const N = 5 + pages.length * 3, x = pos;
  put(`xref\n0 ${N}\n0000000000 65535 f \n`); for (let i = 1; i < N; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${N} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${x}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
