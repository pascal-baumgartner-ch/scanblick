// SPDX-License-Identifier: AGPL-3.0-or-later
/* Rechnet im Hintergrund, damit die Bedienung flüssig bleibt. */
'use strict';
importScripts('scan.js', 'g4.js');
let photo = null, page = null, clean = null;
// Schwarzweiss-Bild verlustfrei packen (1 Bit pro Pixel, PNG-Prädiktor «Up», Deflate)
async function packBits(bits, w, h) {
  const rb = (w + 7) >> 3, raw = new Uint8Array((rb + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (rb + 1); raw[o] = 2; for (let x = 0; x < rb; x++) raw[o + 1 + x] = bits[y * rb + x] - (y ? bits[(y - 1) * rb + x] : 0); }
  return deflate(raw);
}
const deflate = raw => new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
// Graubild als PNG
const crcT = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
async function png({ w, h, d }) {
  const raw = new Uint8Array((w + 1) * h); for (let y = 0; y < h; y++) raw.set(d.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  const chunk = (t, b) => { const o = new Uint8Array(b.length + 12), v = new DataView(o.buffer); v.setUint32(0, b.length); for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i); o.set(b, 8); let c = -1; for (let i = 4; i < b.length + 8; i++) c = crcT[(c ^ o[i]) & 255] ^ (c >>> 8); v.setUint32(b.length + 8, ~c >>> 0); return o; };
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8;
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', new Uint8Array(await deflate(raw))), chunk('IEND', new Uint8Array(0))]).arrayBuffer();
}
const ops = {
  load({ w, h, buf }) { photo = { w, h, d: new Uint8ClampedArray(buf) }; page = null; return Scan.detect(photo); },
  warp({ quad, straight, grid }) { page = clean = null; page = Scan.warp(photo, quad, straight, grid); return { w: page.w, h: page.h, mmW: page.mmW, mmH: page.mmH, info: page.info }; },
  async filter({ mode, strength, holes, erase }) {
    const r = Scan.filter(page, mode, strength, { holes, erase }); clean = r.page; // bereinigt auch für die Texterkennung
    if (r.curves) { // Schwarzweiss: doppelt feines Raster (bis 600 dpi)
      const K = 2, g = G4(r.w * K); Scan.rows(r.curves, r.w, r.h, K, l => g.line(l));
      return { w: r.w, h: r.h, path: Scan.pathData(r.curves), fax: g.end().buffer, fw: r.w * K, fh: r.h * K, holes: r.holes };
    }
    const out = { w: r.w, h: r.h, rgba: r.rgba.buffer, holes: r.holes };
    if (r.bits) out.packed = await packBits(r.bits, r.w, r.h);
    return out;
  },
  async ocr() { return page && png(Scan.ocrGray(clean || page)); },
  free() { photo = page = clean = null; return true; },
};
onmessage = async ({ data }) => {
  try { const r = await ops[data.op](data); postMessage({ id: data.id, r }, r && r.rgba ? [r.rgba] : []); }
  catch (e) { postMessage({ id: data.id, err: String(e && e.message || e) }); }
};
