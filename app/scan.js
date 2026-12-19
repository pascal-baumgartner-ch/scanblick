// SPDX-License-Identifier: AGPL-3.0-or-later
'use strict';
/* Bildverarbeitung der Scanner-App. Reines JavaScript ohne fremde Bibliotheken,
   läuft im Web Worker. Bilder: {w, h, d} mit d = RGBA (Quelle), RGB oder Grau. */

const Scan = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const median = a => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[s.length >> 1]; };

  /* ---------- Verkleinern ---------- */
  function shrinkRGB(img, long) {
    const f = Math.max(1, Math.max(img.w, img.h) / long);
    const w = Math.max(1, Math.round(img.w / f)), h = Math.max(1, Math.round(img.h / f));
    const out = new Float32Array(w * h * 3), st = Math.max(1, Math.floor(f / 4));
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * img.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * img.h / h));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * img.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * img.w / w));
        let r = 0, g = 0, b = 0, n = 0;
        for (let v = y0; v < y1; v += st) for (let u = x0; u < x1; u += st) {
          const i = (v * img.w + u) * 4; r += img.d[i]; g += img.d[i + 1]; b += img.d[i + 2]; n++;
        }
        const o = (y * w + x) * 3; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
      }
    }
    return { w, h, d: out };
  }
  function blur3(im, ch) {
    const { w, h } = im; let s = im.d;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const t = new Float32Array(s.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = (clamp(y - dy, 0, h - 1) * w + clamp(x - dx, 0, w - 1)) * ch,
          b = (clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1)) * ch, c = (y * w + x) * ch;
        for (let k = 0; k < ch; k++) t[c + k] = (s[a + k] + 2 * s[c + k] + s[b + k]) / 4;
      }
      s = t;
    }
    return { w, h, d: s };
  }
  const lum = im => {
    const n = im.w * im.h, o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = .3 * im.d[i * 3] + .59 * im.d[i * 3 + 1] + .11 * im.d[i * 3 + 2];
    return { w: im.w, h: im.h, d: o };
  };

  /* ---------- Blatt im Foto finden ---------- */
  function detect(img) {
    const inset = (p) => { const a = img.w * p, b = img.h * p; return [[a, b], [img.w - a, b], [img.w - a, img.h - b], [a, img.h - b]]; };
    const sm = blur3(shrinkRGB(img, 360), 3), { w, h } = sm, L = lum(sm).d;
    const mag = new Float32Array(w * h), ang = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; let best = 0, A = 0;
      for (let c = 0; c < 3; c++) {
        const p = (u, v) => sm.d[((y + v) * w + x + u) * 3 + c];
        const gx = p(1, -1) + 2 * p(1, 0) + p(1, 1) - p(-1, -1) - 2 * p(-1, 0) - p(-1, 1);
        const gy = p(-1, 1) + 2 * p(0, 1) + p(1, 1) - p(-1, -1) - 2 * p(0, -1) - p(1, -1);
        const m = Math.hypot(gx, gy) / 8; if (m > best) { best = m; A = Math.atan2(gy, gx); }
      }
      mag[i] = best; ang[i] = A;
    }
    const s = Float32Array.from(mag).sort(), thr = Math.max(2.2, s[Math.floor(s.length * .86)] * .6);
    const R = Math.ceil(Math.hypot(w, h)), T = 180, H = new Float32Array(T * (2 * R + 1));
    const cs = [], sn = []; for (let t = 0; t < T; t++) { cs.push(Math.cos(t * Math.PI / T)); sn.push(Math.sin(t * Math.PI / T)); }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, m = mag[i]; if (m < thr) continue;
      const ux = Math.round(Math.cos(ang[i])), uy = Math.round(Math.sin(ang[i]));
      if (m < mag[i + ux + uy * w] || m < mag[i - ux - uy * w]) continue;
      const t0 = Math.round(ang[i] / Math.PI * T);
      for (let k = -4; k <= 4; k++) {
        const t = ((t0 + k) % T + T) % T, r = Math.round(x * cs[t] + y * sn[t]) + R;
        H[t * (2 * R + 1) + r] += Math.min(m, 14) / 14 + .35;
      }
    }
    // stärkste Linien getrennt nach liegend und stehend
    const pick = (ok, n) => {
      const c = [];
      for (let t = 0; t < T; t++) if (ok(t)) for (let r = 1; r < 2 * R; r++) {
        const v = H[t * (2 * R + 1) + r] + .5 * (H[t * (2 * R + 1) + r - 1] + H[t * (2 * R + 1) + r + 1]); if (v > 12) c.push([v, t, r - R]);
      }
      c.sort((a, b) => b[0] - a[0]); const o = [];
      for (const [v, t, r] of c) {
        if (o.length >= n) break;
        if (o.some(q => { let dt = Math.abs(q.t - t), rr = r; if (dt > 90) { dt = 180 - dt; rr = -r; } return dt < 6 && Math.abs(q.r - rr) < 7; })) continue;
        o.push({ t, r, a: cs[t], b: sn[t], v });
      }
      return o;
    };
    const ho = pick(t => t > 45 && t < 135, 16), ve = pick(t => t <= 45 || t >= 135, 16);
    ho.push({ a: 0, b: 1, r: 1, edge: 1 }, { a: 0, b: 1, r: h - 2, edge: 1 }); ve.push({ a: 1, b: 0, r: 1, edge: 1 }, { a: 1, b: 0, r: w - 2, edge: 1 });
    const X = (p, q) => { const D = p.a * q.b - q.a * p.b; return Math.abs(D) < 1e-6 ? null : [(p.r * q.b - q.r * p.b) / D, (p.a * q.r - q.a * p.r) / D]; };
    const at = (x, y) => L[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
    const mg = (x, y) => { x = Math.round(x); y = Math.round(y); let m = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) m = Math.max(m, mag[clamp(y + v, 0, h - 1) * w + clamp(x + u, 0, w - 1)]); return m; };
    const side = (p, q, line) => {
      if (line.edge) return .3;
      const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l < 20) return 0;
      const nx = -dy / l, ny = dx / l; let s = 0; const n = 36; // Normale zeigt nach innen
      for (let k = 1; k <= n; k++) {
        const x = p[0] + dx * k / (n + 1), y = p[1] + dy * k / (n + 1);
        if (mg(x, y) < thr) continue;
        // hellster Wert beidseits: am Textrand ist beides Papier, an der Blattkante nicht
        let a = 0, b = 0, d = 0; for (const v of [3, 5, 7, 9, 11, 13]) { a = Math.max(a, at(x + nx * v, y + ny * v)); b = Math.max(b, at(x - nx * v, y - ny * v)); if (v === 7) d = a - b; }
        d = d < 0 ? d : Math.min(d, a - b + 1); s += d > 5 ? 1 : d < -8 ? .4 : d > 2 ? .6 : .08;
      }
      return s / n;
    };
    let best = null;
    const cx = (l, y) => (l.r - l.b * y) / l.a, cy = (l, x) => (l.r - l.a * x) / l.b;
    for (const A of ho) for (const B of ho) {
      if (cy(B, w / 2) - cy(A, w / 2) < h * .25) continue;
      for (const C of ve) for (const D of ve) {
        if (cx(D, h / 2) - cx(C, h / 2) < w * .12) continue;
        const q = [X(A, C), X(A, D), X(B, D), X(B, C)];
        if (q.some(p => !p || p[0] < -w * .04 || p[0] > w * 1.04 || p[1] < -h * .04 || p[1] > h * 1.04)) continue;
        let area = 0, conv = true;
        for (let i = 0; i < 4; i++) {
          const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]; area += a[0] * b[1] - b[0] * a[1];
          const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), n = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
          if (cr < .7 * n) conv = false;
        }
        area = area / 2 / (w * h); if (!conv || area < .1) continue;
        const k = .35 + .65 * Math.sqrt(area); if (best && k < best.s) continue;
        const v = [side(q[0], q[1], A), side(q[1], q[2], D), side(q[2], q[3], B), side(q[3], q[0], C)];
        const sc = (.6 * (v[0] + v[1] + v[2] + v[3]) / 4 + .4 * Math.min(...v)) * k;
        if (!best || sc > best.s) best = { s: sc, q, v, e: [A.edge, D.edge, B.edge, C.edge] };
      }
    }
// Nachsuche: jede Seite entlang ihrer Nachbarseiten verschieben (findet Kanten, die in Holzmaserung untergehen)
    const total = (v, q) => { let a = 0; for (let i = 0; i < 4; i++) a += q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1]; a = a / 2 / (w * h); return a < .08 ? 0 : (.6 * (v[0] + v[1] + v[2] + v[3]) / 4 + .4 * Math.min(...v)) * (.35 + .65 * Math.sqrt(a)); };
    const inside = p => p[0] > -2 && p[1] > -2 && p[0] < w + 1 && p[1] < h + 1;
    if (best) for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 4; i++) {
      const A = best.q[(i + 3) % 4], P = best.q[i], Q = best.q[(i + 1) % 4], B = best.q[(i + 2) % 4], la = Math.hypot(P[0] - A[0], P[1] - A[1]), lb = Math.hypot(Q[0] - B[0], Q[1] - B[1]);
      const ua = [(P[0] - A[0]) / la, (P[1] - A[1]) / la], ub = [(Q[0] - B[0]) / lb, (Q[1] - B[1]) / lb], q0 = best.q.slice();
      for (let s = Math.round(-la * .5); s < Math.max(w, h); s += 2) for (let t = -14; t <= 14; t += 2) {
        const p = [P[0] + ua[0] * s, P[1] + ua[1] * s], r = [Q[0] + ub[0] * (s + t), Q[1] + ub[1] * (s + t)]; if (!inside(p) || !inside(r)) continue;
        const mid = side(p, r, {}); if (mid < .5) continue;
        const q = q0.slice(); q[i] = p; q[(i + 1) % 4] = r; const v = [0, 1, 2, 3].map(k => k === i ? mid : side(q[k], q[(k + 1) % 4], { edge: best.e[k] })), sc = total(v, q);
        if (sc > best.s + .004) best = { s: sc, q, v, e: best.e.map((e, k) => k === i ? undefined : e) };
      }
    }
    if (!best || best.s < .5) return { ok: false, quad: inset(.01), score: best ? best.s : 0 };
    return { ok: true, score: best.s, quad: refine(img, best.q.map(p => [p[0] * img.w / w, p[1] * img.h / h]), best.e) };
  }
  // Seiten in höherer Auflösung verfolgen (auch gewölbte) und Ecken aus den Enden der Seiten bestimmen
  function refine(img, q, edge) {
    const L = lum(blur3(shrinkRGB(img, 1400), 3)), f = img.w / L.w, N = 120, lines = [];
    const at = (x, y) => L.d[clamp(Math.round(y), 0, L.h - 1) * L.w + clamp(Math.round(x), 0, L.w - 1)];
    const fit = (pts, fallback) => { // robuste Gerade o = a + b t
      if (pts.length < 12) return fallback; let a = median(pts.map(p => p[1])), b = 0;
      for (let it = 0; it < 14; it++) {
        let W = 0, sx = 0, sy = 0, xx = 0, xy = 0;
        for (const [t, o] of pts) { const w = 1 / (1 + ((o - a - b * t) / 1.5) ** 2); W += w; sx += w * t; sy += w * o; xx += w * t * t; xy += w * t * o; }
        const D = W * xx - sx * sx; b = (W * xy - sx * sy) / D; a = (sy - b * sx) / W;
      }
      return [a, b];
    };
    for (let i = 0; i < 4; i++) {
      const p = q[i].map(v => v / f), r = q[(i + 1) % 4].map(v => v / f), dx = r[0] - p[0], dy = r[1] - p[1], l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l, pts = [];
      const look = (k, c, rad) => {
        const t = k / N, x = p[0] + dx * t, y = p[1] + dy * t; if (x < 3 || y < 3 || x > L.w - 4 || y > L.h - 4) return null; let b = 0, o = null;
        for (let s = c - rad; s <= c + rad; s++) { const g = (at(x + nx * (s + 2), y + ny * (s + 2)) - at(x + nx * (s - 2), y + ny * (s - 2))) * (1 - .25 * Math.abs(s - c) / rad); if (g > b) { b = g; o = s; } }
        return b > 5 ? o : null;
      };
      if (!edge[i]) {
        const mid = []; for (let k = N * .35; k <= N * .65; k++) { const o = look(Math.round(k), 0, 14); if (o !== null) mid.push(o); }
        const c0 = mid.length > 8 ? median(mid) : 0;
        for (const dir of [1, -1]) { let c = c0, v = 0, miss = 0; for (let k = N / 2; k >= 0 && k <= N; k += dir) { const o = look(k, Math.round(c), 5); if (o === null) { if (++miss > 14) break; c += v; continue; } miss = 0; v = .85 * v + .15 * clamp(o - c, -3, 3); c = .5 * c + .5 * o + v * .5; pts.push([k / N, o]); } }
      }
      const g = fit(pts, [0, 0]), P = ([a, b]) => [[p[0] + nx * a, p[1] + ny * a], [r[0] + nx * (a + b), r[1] + ny * (a + b)]];
      lines.push({ start: P(fit(pts.filter(v => v[0] > .015 && v[0] < .24), g)), end: P(fit(pts.filter(v => v[0] > .76 && v[0] < .985), g)), g: P(g), len: l });
    }
    const meet = ([a, b], [c, d]) => { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], D = r[0] * s[1] - r[1] * s[0], t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / D; return [a[0] + r[0] * t, a[1] + r[1] * t]; };
    return q.map((p, i) => {
      const A = lines[(i + 3) % 4], B = lines[i], lim = .25 * Math.min(A.len, B.len); let c = meet(A.end, B.start);
      if (!(Math.hypot(c[0] - p[0] / f, c[1] - p[1] / f) < lim)) c = meet(A.g, B.g);
      if (!(Math.hypot(c[0] - p[0] / f, c[1] - p[1] / f) < lim)) c = p.map(v => v / f);
      return [clamp(c[0] * f, 0, img.w), clamp(c[1] * f, 0, img.h)];
    });
  }

  /* ---------- Perspektive ---------- */
  function homography(q, W, H) { // Ausgabe (0..W, 0..H) -> Foto
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    const D = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / D, h = (dx1 * sy - sx * dy1) / D;
    return [(x1 - x0 + g * x1) / W, (x3 - x0 + h * x3) / H, x0, (y1 - y0 + g * y1) / W, (y3 - y0 + h * y3) / H, y0, g / W, h / H];
  }
  function ratio(q, iw, ih) { // echtes Verhältnis Breite/Höhe trotz Schrägansicht
    const m = q.map(p => [p[0] - iw / 2, p[1] - ih / 2, 1]), [a, b, d, c] = m; // a=OL b=OR c=UL d=UR
    const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const ad = cr(a, d), k2 = dot(ad, c) / dot(cr(b, d), c), k3 = dot(ad, b) / dot(cr(c, d), b);
    const n2 = b.map((v, i) => k2 * v - a[i]), n3 = c.map((v, i) => k3 * v - a[i]), long = Math.max(iw, ih);
    let f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    if (!(Math.abs(n2[2]) > .04 && Math.abs(n3[2]) > .04 && f2 > (.6 * long) ** 2 && f2 < (2 * long) ** 2)) f2 = (.75 * long) ** 2;
    return Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
  }
  function pageFormat(q, iw, ih) {
    let r = ratio(q, iw, ih), a4 = false; const A = Math.SQRT2;
    if (Math.abs(r * A - 1) < .07) { r = 1 / A; a4 = true; } else if (Math.abs(r / A - 1) < .07) { r = A; a4 = true; }
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const src = Math.max(d(q[0], q[1]), d(q[2], q[3]), d(q[1], q[2]), d(q[3], q[0])), long = Math.round(clamp(src * 1.2, 2000, 3508));
    const w = r < 1 ? Math.round(long * r) : long, h = r < 1 ? long : Math.round(long / r);
    // Seitengrösse in mm: A4, schmale Belege 80 mm breit, sonst längere Seite 297 mm
    const s = !a4 && r < .5 ? 80 / w : 297 / long;
    return { w, h, mmW: w * s, mmH: h * s };
  }

  /* ---------- Abtasten über Homographie und Begradigungsgitter ---------- */
  const STEP = 16;
  function sample(img, q, W, H, map, gray) {
    const M = homography(q, W, H), n = gray ? 1 : 3, out = new Uint8Array(W * H * n), { w, h, d } = img, mx = w - 1.001, my = h - 1.001;
    const sx = map ? W / map.W : 1, sy = map ? H / map.H : 1, GW = map ? map.gw : 0;
    let o = 0;
    for (let y = 0; y < H; y++) {
      let gy = 0, fy = 0;
      if (map) { const v = y / sy / STEP; gy = Math.min(map.gh - 2, Math.floor(v)); fy = v - gy; }
      let cell = -1, ax = 0, bx = 0, ay = 0, by = 0, base = 0;
      for (let x = 0; x < W; x++) {
        let X = x, Y = y;
        if (map) {
          const u = x / sx / STEP, c = Math.min(GW - 2, Math.floor(u));
          if (c !== cell) {
            cell = c; base = c; const i = gy * GW + c, j = i + GW;
            ax = (map.x[i] * (1 - fy) + map.x[j] * fy) * sx; bx = (map.x[i + 1] * (1 - fy) + map.x[j + 1] * fy) * sx - ax;
            ay = (map.y[i] * (1 - fy) + map.y[j] * fy) * sy; by = (map.y[i + 1] * (1 - fy) + map.y[j + 1] * fy) * sy - ay;
          }
          const t = u - base; X = ax + bx * t; Y = ay + by * t;
        }
        const z = M[6] * X + M[7] * Y + 1; let px = (M[0] * X + M[1] * Y + M[2]) / z, py = (M[3] * X + M[4] * Y + M[5]) / z;
        px = px < 0 ? 0 : px > mx ? mx : px; py = py < 0 ? 0 : py > my ? my : py;
        const ix = px | 0, iy = py | 0, fx = px - ix, f = py - iy, i = (iy * w + ix) * 4, j = i + w * 4;
        if (!gray && ix > 0 && iy > 0 && ix < w - 2 && iy < h - 2) { // bikubisch: schärfere, rundere Kanten
          const x0 = fx * (-.5 + fx * (1 - .5 * fx)), x1 = 1 + fx * fx * (1.5 * fx - 2.5), x2 = fx * (.5 + fx * (2 - 1.5 * fx)), x3 = fx * fx * (.5 * fx - .5);
          const y0 = f * (-.5 + f * (1 - .5 * f)), y1 = 1 + f * f * (1.5 * f - 2.5), y2 = f * (.5 + f * (2 - 1.5 * f)), y3 = f * f * (.5 * f - .5), a = i - w * 4, e = j + w * 4;
          for (let c = 0; c < 3; c++) {
            const v = y0 * (x0 * d[a + c - 4] + x1 * d[a + c] + x2 * d[a + c + 4] + x3 * d[a + c + 8]) + y1 * (x0 * d[i + c - 4] + x1 * d[i + c] + x2 * d[i + c + 4] + x3 * d[i + c + 8])
              + y2 * (x0 * d[j + c - 4] + x1 * d[j + c] + x2 * d[j + c + 4] + x3 * d[j + c + 8]) + y3 * (x0 * d[e + c - 4] + x1 * d[e + c] + x2 * d[e + c + 4] + x3 * d[e + c + 8]);
            out[o++] = v < 0 ? 0 : v > 255 ? 255 : v;
          }
          continue;
        }
        const A = (1 - fx) * (1 - f), B = fx * (1 - f), C = (1 - fx) * f, D = fx * f;
        const r = A * d[i] + B * d[i + 4] + C * d[j] + D * d[j + 4], g = A * d[i + 1] + B * d[i + 5] + C * d[j + 1] + D * d[j + 5], b = A * d[i + 2] + B * d[i + 6] + C * d[j + 2] + D * d[j + 6];
        if (gray) out[o++] = .3 * r + .59 * g + .11 * b; else { out[o++] = r; out[o++] = g; out[o++] = b; }
      }
    }
    return { w: W, h: H, d: out };
  }

  /* ---------- Tischfläche am Seitenrand weiss machen ---------- */
  function cleanEdges(page, img, q) {
    const { w, h, d } = page, st = Math.max(3, Math.round(Math.max(w, h) / 700)), gw = Math.ceil(w / st), gh = Math.ceil(h / st), M = homography(q, w, h), n = gw * gh;
    const px = (X, Y) => { const z = M[6] * X + M[7] * Y + 1, x = clamp(Math.round((M[0] * X + M[1] * Y + M[2]) / z), 0, img.w - 1), y = clamp(Math.round((M[3] * X + M[4] * Y + M[5]) / z), 0, img.h - 1), i = (y * img.w + x) * 4; return [img.d[i], img.d[i + 1], img.d[i + 2]]; };
    const avg = (X, Y) => { const s = [0, 0, 0]; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) px(X + a * 5, Y + b * 5).forEach((v, i) => s[i] += v / 25); return s; };
    const out = w * .035, K = 60, ring = [[], [], [], []], L = c => .3 * c[0] + .59 * c[1] + .11 * c[2]; // Farbe knapp neben dem Blatt
    for (let i = 0; i <= K; i++) { const t = i / K; ring[0].push(avg(w * t, -out)); ring[1].push(avg(w + out, h * t)); ring[2].push(avg(w * t, h + out)); ring[3].push(avg(-out, h * t)); }
    const c = new Float32Array(n * 3), l = new Float32Array(n);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = y * gw + x, k = (Math.min(h - 1, y * st + (st >> 1)) * w + Math.min(w - 1, x * st + (st >> 1))) * 3; c[i * 3] = d[k]; c[i * 3 + 1] = d[k + 1]; c[i * 3 + 2] = d[k + 2]; l[i] = L(d.subarray(k, k + 3)); }
    const white = Float32Array.from(l).sort()[Math.floor(n * .6)], mask = new Uint8Array(n), stack = [], depth = .12;
    const test = (x, y) => {
      const i = y * gw + x; if (mask[i] || l[i] > white * .9) return; const u = x / gw, v = y / gh, e = [v, 1 - u, 1 - v, u], s = e.indexOf(Math.min(...e)); if (e[s] > depth) return;
      const r = ring[s][clamp(Math.round((s % 2 ? v : u) * K), 0, K)], lr = L(r); if (lr > white * .85) return;
      const p = [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]], f = clamp(l[i] / Math.max(lr, 1), .55, 1.5); // Schatten neben dem Blatt erlauben
      if (Math.hypot(p[0] - r[0] * f, p[1] - r[1] * f, p[2] - r[2] * f) > 34 || Math.abs(l[i] - lr) > 60) return; mask[i] = 1; stack.push(i);
    };
    for (let x = 0; x < gw; x++) { test(x, 0); test(x, gh - 1); } for (let y = 0; y < gh; y++) { test(0, y); test(gw - 1, y); }
    while (stack.length) { const i = stack.pop(), x = i % gw, y = (i / gw) | 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < gw && Y < gh) test(X, Y); } }
    const m2 = new Uint8Array(w * h), R = 3;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { if (!mask[y * gw + x]) continue; const x0 = Math.max(0, (x - R) * st), x1 = Math.min(w, (x + R + 1) * st); for (let v = Math.max(0, (y - R) * st); v < Math.min(h, (y + R + 1) * st); v++) m2.fill(1, v * w + x0, v * w + x1); }
    const b = Math.round(Math.min(w, h) * .004); m2.fill(1, 0, b * w); m2.fill(1, (h - b) * w); for (let y = 0; y < h; y++) { m2.fill(1, y * w, y * w + b); m2.fill(1, (y + 1) * w - b, (y + 1) * w); }
    return m2;
  }

  /* ---------- Papierhelligkeit schätzen (Schatten) ---------- */
  function paper(d, w, h, ch, c, mask) {
    const s = Math.max(12, Math.round(Math.max(w, h) / 110)), gw = Math.ceil(w / s), gh = Math.ceil(h / s); let g = new Float32Array(gw * gh);
    const hist = new Uint32Array(256);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      hist.fill(0); let n = 0;
      for (let v = y * s; v < Math.min(h, (y + 1) * s); v += 2) for (let u = x * s; u < Math.min(w, (x + 1) * s); u += 2) { if (mask && mask[v * w + u]) continue; hist[d[(v * w + u) * ch + c]]++; n++; }
      if (n < 6) { g[y * gw + x] = -1; continue; } let k = n * .15, i = 255; while (i > 0 && (k -= hist[i]) > 0) i--; g[y * gw + x] = i;
    }
    for (let it = 0, open = true; open && it < 60; it++) { // abgedeckte Zellen vom Nachbarn füllen
      open = false; const t = g.slice();
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (t[y * gw + x] < 0) { let v = -1; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < gw && Y < gh) v = Math.max(v, t[Y * gw + X]); } g[y * gw + x] = v; if (v < 0) open = true; }
    }
    const pass = (op, r) => {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const t = new Float32Array(g.length);
        for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
          let v = op === 'avg' ? 0 : g[y * gw + x], n = 0;
          for (let k = -r; k <= r; k++) { const q = g[clamp(y + k * dy, 0, gh - 1) * gw + clamp(x + k * dx, 0, gw - 1)]; if (op === 'max') v = Math.max(v, q); else if (op === 'min') v = Math.min(v, q); else { v += q; n++; } }
          t[y * gw + x] = op === 'avg' ? v / n : v;
        }
        g = t;
      }
    };
    pass('max', 2); pass('min', 2); pass('avg', 1);
    const srt = Float32Array.from(g).sort(), lo = Math.max(20, srt[Math.floor(srt.length * .9)] * .4);
    for (let i = 0; i < g.length; i++) g[i] = Math.max(g[i], lo);
    return { g, gw, gh, s };
  }
  // teilt durch die Papierhelligkeit: Papier wird 255
  function flatten(d, w, h, ch, c, out, mask) {
    const { g, gw, gh, s } = paper(d, w, h, ch, c, mask), row = new Float32Array(gw);
    for (let y = 0; y < h; y++) {
      const v = clamp((y + .5) / s - .5, 0, gh - 1.001), iy = Math.max(0, Math.min(gh - 2, v | 0)), fy = gh > 1 ? v - iy : 0;
      for (let x = 0; x < gw; x++) row[x] = g[iy * gw + x] * (1 - fy) + (gh > 1 ? g[(iy + 1) * gw + x] * fy : 0);
      for (let x = 0; x < w; x++) {
        const u = clamp((x + .5) / s - .5, 0, gw - 1.001), ix = u | 0, fx = u - ix, b = row[ix] + (row[Math.min(gw - 1, ix + 1)] - row[ix]) * fx, i = (y * w + x) * ch + c;
        const n = d[i] * 255 / b; out[i] = n > 255 || (mask && mask[y * w + x]) ? 255 : n;
      }
    }
    return out;
  }

  /* ---------- Zusammenhängende Flächen über Läufe ---------- */
  function runs(bin, w, h, min, keep = min > 1) {
    const rx0 = [], rx1 = [], ry = [], par = [], find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    let ps = 0, pe = 0;
    for (let y = 0; y < h; y++) {
      const s = rx0.length; let j = ps;
      for (let x = 0, i = y * w; x < w; x++) {
        if (!bin[i + x]) continue; const a = x; while (x < w && bin[i + x]) x++;
        if (x - a < min) continue;
        const me = rx0.length; rx0.push(a); rx1.push(x); ry.push(y); par.push(me);
        while (j < pe && rx1[j] < a) j++;
        for (let k = j; k < pe && rx0[k] <= x; k++) { const p = find(k), q = find(me); if (p !== q) par[Math.max(p, q)] = Math.min(p, q); }
      }
      ps = s; pe = rx0.length;
    }
    const m = new Map();
    for (let i = 0; i < rx0.length; i++) {
      const r = find(i); let c = m.get(r); if (!c) m.set(r, c = { x0: 1e9, x1: 0, y0: ry[i], y1: 0, a: 0, r: [] });
      c.x0 = Math.min(c.x0, rx0[i]); c.x1 = Math.max(c.x1, rx1[i]); c.y1 = ry[i] + 1; c.a += rx1[i] - rx0[i]; if (keep) c.r.push(rx0[i], rx1[i], ry[i]);
    }
    return [...m.values()];
  }
  function polyfit(p, deg) { // [[x,y]] -> Funktion, x normiert
    const n = deg + 1, a = p[0][0], b = p[p.length - 1][0] - a || 1, A = new Float64Array(n * n), y = new Float64Array(n);
    for (const [u, v] of p) { const t = (u - a) / b, q = [1, t, t * t, t * t * t]; for (let i = 0; i < n; i++) { y[i] += q[i] * v; for (let j = 0; j < n; j++) A[i * n + j] += q[i] * q[j]; } }
    for (let i = 0; i < n; i++) A[i * n + i] += 1e-9; const c = cholesky(A, y, n);
    return x => { const t = (x - a) / b; let v = 0; for (let i = n - 1; i >= 0; i--) v = v * t + c[i]; return v; };
  }
  function cholesky(A, y, n) {
    const L = Float64Array.from(A), x = Float64Array.from(y);
    for (let j = 0; j < n; j++) {
      let s = L[j * n + j]; for (let k = 0; k < j; k++) s -= L[j * n + k] ** 2; const d = L[j * n + j] = Math.sqrt(Math.max(s, 1e-12));
      for (let i = j + 1; i < n; i++) { let t = L[i * n + j]; for (let k = 0; k < j; k++) t -= L[i * n + k] * L[j * n + k]; L[i * n + j] = t / d; }
    }
    for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k]; x[i] /= L[i * n + i]; }
    for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k]; x[i] /= L[i * n + i]; }
    return x;
  }

  /* ---------- Merkmale: Textzeilen, Linien, Textränder ---------- */
  function rules(bin, w, h) { // dünne, lange, liegende Linien
    const out = [];
    for (const c of runs(bin, w, h, Math.max(24, Math.round(w / 50)))) {
      if (c.x1 - c.x0 < w * .07) continue;
      const n = c.x1 - c.x0, s = new Float64Array(n), k = new Uint16Array(n);
      for (let i = 0; i < c.r.length; i += 3) for (let x = c.r[i]; x < c.r[i + 1]; x++) { s[x - c.x0] += c.r[i + 2]; k[x - c.x0]++; }
      if (median(Array.from(k).filter((v, i) => v && i % 5 === 0)) > Math.max(8, h * .0045)) continue;
      let p = []; for (let x = 4; x < n - 4; x += 10) if (k[x]) p.push([x + c.x0, s[x] / k[x] + .5]);
      if (p.length < 6) continue; p = clean(p, w); if (p.length >= 6) out.push(p);
    }
    return out;
  }
  function clean(p, w) {
    for (let it = 0; it < 4; it++) {
      const f = polyfit(p, p[p.length - 1][0] - p[0][0] > w * .25 ? 3 : 1), r = p.map(q => q[1] - f(q[0])), m = median(r), mad = median(r.map(v => Math.abs(v - m)));
      const t = Math.max(1.5, 1.8 * mad), k = p.filter((_, i) => Math.abs(r[i] - m) < t); if (k.length === p.length || k.length < 8) break; p = k;
    }
    return p;
  }
  // gestrichelte und gepunktete Linien: viele kleine Stücke in einer Reihe
  function dashed(comps, w, h) {
    const t = Math.max(3, h * .006), c = comps.filter(c => c.h <= t && c.w <= w * .03 && c.a >= 4 && c.w >= c.h * .6).map(c => [c.x + c.w / 2, c.y + c.h / 2, c.h]).sort((a, b) => a[0] - b[0]), used = new Uint8Array(c.length), out = [];
    for (let i = 0; i < c.length; i++) {
      if (used[i]) continue; const ch = [i]; let gap = 0;
      for (let j = i + 1; j < c.length; j++) {
        if (used[j]) continue; const l = c[ch[ch.length - 1]], q = c[j], g = q[0] - l[0]; if (g > Math.max(w * .035, gap * 2.5)) break;
        const k = ch.length > 3 ? (l[1] - c[ch[ch.length - 4]][1]) / (l[0] - c[ch[ch.length - 4]][0] || 1) : 0;
        if (g < 2 || Math.abs(q[1] - l[1] - k * g) > Math.max(2.5, l[2] * .6) || Math.abs(q[2] - l[2]) > Math.max(2, l[2] * .6)) continue;
        if (gap && (g > gap * 2.2 || g < gap * .45)) continue; // gleichmässiger Abstand
        gap = gap ? .7 * gap + .3 * g : g; ch.push(j);
      }
      const span = c[ch[ch.length - 1]][0] - c[i][0];
      if (ch.length >= 10 && span > w * .12) { for (const k of ch) used[k] = 1; out.push(ch.map(k => [c[k][0], c[k][1]])); }
    }
    return out;
  }
  function transpose(b, w, h) { const o = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++) o[x * h + y] = b[i + x]; return o; }
  function features(gray, w, h, link) {
    const f = flatten(gray, w, h, 1, 0, new Uint8Array(w * h)), bin = new Uint8Array(w * h);
    const m = Math.round(Math.min(w, h) * .008); // äusserster Rand: Reste des Hintergrunds
    for (let y = m; y < h - m; y++) for (let x = m, i = y * w; x < w - m; x++) bin[i + x] = f[i + x] < 165 ? 1 : 0;
    const comps = runs(bin, w, h, 1).map(c => ({ x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0, a: c.a })), dl = dashed(comps, w, h), all = comps.filter(c => c.h >= 6 && c.h < h / 22 && c.w >= 2 && c.w < c.h * 4 && c.a > 12);
    const h0 = median(all.map(c => c.h)), L = all.filter(c => c.h > h0 * .5 && c.h < h0 * 3.2).sort((a, b) => a.x - b.x);
    const text = [], used = new Uint8Array(L.length), raw = [];
    if (L.length < 9000) for (let i = 0; i < L.length; i++) {
      if (used[i]) continue; const ch = [L[i]]; used[i] = 1; let last = i;
      for (;;) {
        const t = ch.slice(-5), hm = median(t.map(c => c.h)), l3 = ch.slice(-3), e = Math.max(...l3.map(c => c.x + c.w)), bb = median(l3.map(c => c.y + c.h)); let b = null, bj = -1;
        for (let j = last + 1; j < L.length; j++) {
          if (used[j]) continue; const c = L[j], gap = c.x - e; if (gap > 2.1 * hm) break; if (gap < -.3 * hm) continue;
          const dy = Math.abs(c.y + c.h - bb); if (dy > .35 * hm + .16 * Math.max(0, gap) || c.h > 2.4 * hm || c.h < .4 * hm) continue;
          const s = gap + 3 * dy; if (b === null || s < b) { b = s; bj = j; }
        }
        if (bj < 0) break; ch.push(L[bj]); used[bj] = 1; last = bj;
      }
      if (ch.length < 3) continue; raw.push({ p: ch.map(c => [c.x + c.w / 2, c.y + c.h]), h: median(ch.map(c => c.h)) }); const rp = ch.map(c => [c.x + c.w / 2, c.y + c.h]);
      const p = ch.length < 7 ? rp.filter(q => Math.abs(q[1] - median(rp.map(v => v[1]))) < 4) : clean(rp, w); if (p.length >= 3) text.push({ p, x: ch[0].x, y: p[0][1], h: median(ch.map(c => c.h)) });
    }
    const hl = rules(bin, w, h), vl = rules(transpose(bin, w, h), h, w).map(p => p.map(([a, b]) => [b, a]));
    // linke Textränder als schwächere senkrechte Hinweise
    const marg = []; const s = text.slice().sort((a, b) => a.y - b.y), u = new Set();
    for (let i = 0; i < s.length; i++) {
      if (u.has(i)) continue; const g = [s[i]]; u.add(i);
      for (let j = i + 1; j < s.length; j++) { const l = g[g.length - 1]; if (s[j].y - l.y > h * .07) break; if (!u.has(j) && Math.abs(s[j].x - l.x) < .3 * l.h && s[j].y - l.y > l.h * .6) { g.push(s[j]); u.add(j); } }
      if (g.length >= 5) marg.push(g.map(t => [t.x, t.y]));
    }
    // nach dem ersten Durchgang: Spalten derselben Zeile verbinden (z.B. Artikel ... Betrag)
    if (link) {
      text.sort((a, b) => a.x - b.x);
      for (let i = 0; i < text.length; i++) for (;;) {
        const t = text[i], e = t.p[t.p.length - 1], c = text.filter((q, j) => j > i && q.p[0][0] > e[0] && q.p[0][0] - e[0] < w * .6 && Math.abs(q.p[0][1] - e[1]) < .45 * t.h && Math.abs(q.h / t.h - 1) < .4);
        if (!c.length) break; const q = c[0]; t.p = t.p.concat(q.p); text.splice(text.indexOf(q), 1);
      }
    }
    return { text: text.map(t => t.p).filter(p => p.length >= 6), hl: hl.concat(dl), vl, marg, raw };
  }

  /* ---------- glattes Verschiebungsfeld (kubische B-Splines) ---------- */
  function spline(v, n) { // v in 0..1 -> [Startindex, 4 Gewichte]
    const t = clamp(v, 0, 1) * (n - 3), i = Math.min(n - 4, Math.floor(t)), u = t - i, u2 = u * u, u3 = u2 * u;
    return [i, (1 - 3 * u + 3 * u2 - u3) / 6, (4 - 6 * u2 + 3 * u3) / 6, (1 + 3 * u + 3 * u2 - 3 * u3) / 6, u3 / 6];
  }
  // sucht Feld F, so dass (Koordinate + F) auf jeder Linie konstant ist
  function field(groups, w, h, nx, ny, lam, axis, prior) {
    const N = nx * ny, terms = [], l2 = lam * lam, kink = true; // kink: Falze als Knick zulassen statt ausschmieren
    const T = (idx, co, wt, soft) => { const t = { idx, co, wt, soft, cur: wt }; terms.push(t); return t; };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i > 0 && i < nx - 1) T([k - 1, k, k + 1], [1, -2, 1], l2, kink);
      if (j > 0 && j < ny - 1) T([k - nx, k, k + nx], [1, -2, 1], l2, kink);
      if (i && j) T([k, k - 1, k - nx, k - nx - 1], [1, -1, -1, 1], l2 * .05, kink);
      T([k], [1], prior.w, false).rhs = prior.f((i - 1) / (nx - 3) * w, (j - 1) / (ny - 3) * h);
    }
    const G = groups.map(({ p, wt }) => ({ wt, v: p.map(q => q[axis]), b: p.map(([x, y]) => { const a = spline(x / w, nx), c = spline(y / h, ny), ix = [], co = []; for (let r = 0; r < 4; r++) for (let s = 0; s < 4; s++) { ix.push((c[0] + r) * nx + a[0] + s); co.push(c[r + 1] * a[s + 1]); } return { ix, co }; }) }));
    let C = new Float64Array(N);
    for (let it = 0; it < 7; it++) {
      const A = new Float64Array(N * N), y = new Float64Array(N);
      for (const t of terms) {
        if (t.soft && it >= 2) { let v = 0; for (let a = 0; a < t.idx.length; a++) v += t.co[a] * C[t.idx[a]]; t.cur = t.wt / Math.sqrt(1 + (v / 1) ** 2); }
        const { idx, co, cur } = t, rhs = t.rhs || 0;
        for (let a = 0; a < idx.length; a++) { y[idx[a]] += cur * co[a] * rhs; for (let b = 0; b < idx.length; b++) A[idx[a] * N + idx[b]] += cur * co[a] * co[b]; }
      }
      for (const g of G) {
        const val = g.b.map((b, i) => { let s = g.v[i]; for (let k = 0; k < 16; k++) s += C[b.ix[k]] * b.co[k]; return s; }), m = median(val);
        const mean = new Float64Array(N); let W = 0, mv = 0; const ws = val.map(v => g.wt / (1 + ((v - m) / (it < 2 ? 60 : it < 4 ? 10 : 2.5)) ** 2)), use = new Set();
        g.b.forEach((b, i) => {
          const q = ws[i]; W += q; mv += q * g.v[i];
          for (let k = 0; k < 16; k++) { mean[b.ix[k]] += q * b.co[k]; use.add(b.ix[k]); y[b.ix[k]] -= q * b.co[k] * g.v[i]; for (let l = 0; l < 16; l++) A[b.ix[k] * N + b.ix[l]] += q * b.co[k] * b.co[l]; }
        });
        for (const a of use) { y[a] += mean[a] * mv / W; for (const b of use) A[a * N + b] -= mean[a] * mean[b] / W; }
      }
      C = cholesky(A, y, N);
    }
    return (x, y) => { const a = spline(x / w, nx), c = spline(y / h, ny); let s = 0; for (let r = 0; r < 4; r++) for (let t = 0; t < 4; t++) s += C[(c[0] + r) * nx + a[0] + t] * c[r + 1] * a[t + 1]; return s; };
  }
  const slope = p => { const n = p.length; let sx = 0, sy = 0, xx = 0, xy = 0; for (const [x, y] of p) { sx += x; sy += y; xx += x * x; xy += x * y; } return (n * xy - sx * sy) / (n * xx - sx * sx || 1); };
  function deviation(F, w) { // mittlere Welligkeit langer Zeilen und Linien in Pixeln
    const a = [...F.text, ...F.hl].filter(p => p[p.length - 1][0] - p[0][0] > w * .3).map(p => { const f = polyfit(p, 3); let lo = 1e9, hi = -1e9; for (let i = 0; i <= 20; i++) { const v = f(p[0][0] + (p[p.length - 1][0] - p[0][0]) * i / 20); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; });
    return { n: a.length, med: median(a), max: a.length ? Math.max(...a) : 0 };
  }
  // Grundlinie einer Zeichenkette: Unterlängen (g, p, y) zählen nicht
  function baseline(c) {
    const p = c.p, h = c.h, n = p.length, m = [];
    for (let i = 0; i < n; i++) {
      const s = p.filter(q => Math.abs(q[0] - p[i][0]) <= 1.6 * h).map(q => q[1]); let v = median(s);
      for (let k = 0; k < 3; k++) { const t = s.filter(y => y < v + .12 * h && y > v - .3 * h); if (t.length) v = median(t); }
      m.push(v);
    }
    // nur Zeichen auf der Grundlinie verwenden (keine Unterlängen, keine hochgestellten Zeichen)
    const k = []; for (let i = 0; i < n; i++) if (p[i][1] < m[i] + .1 * h && p[i][1] > m[i] - .2 * h) k.push([p[i][0], p[i][1]]);
    // auf Wortbreite glätten: einzelne Buchstaben werden nicht verschoben
    return k.map(([x]) => { const s = k.filter(q => Math.abs(q[0] - x) <= .9 * h); return [x, s.reduce((a, q) => a + q[1], 0) / s.length]; });
  }
  // Feinkorrektur: jede Textzeile einzeln auf eine gerade Grundlinie ziehen (zerknitterte Blätter)
  function fineLines(F, W, H, gw, gh) {
    const L = [], ch = F.raw.filter(c => c.p.length >= 3).map(c => ({ p: c.p.slice(), h: c.h })).sort((a, b) => a.p[0][0] - b.p[0][0]);
    // Wortgruppen derselben Zeile verbinden, auch über kleine Sprünge
    for (let i = 0; i < ch.length; i++) for (;;) {
      const c = ch[i]; if (!c) break; const e = c.p[c.p.length - 1], tail = median(c.p.slice(-6).map(q => q[1]));
      let best = -1, bs = 1e9;
      for (let j = i + 1; j < ch.length; j++) {
        const d = ch[j]; if (!d) continue; const g = d.p[0][0] - e[0]; if (g > 4 * c.h) break; if (g < -c.h * .5 || Math.abs(d.h / c.h - 1) > .45) continue;
        const dy = Math.abs(median(d.p.slice(0, 6).map(q => q[1])) - tail); if (dy > .8 * c.h) continue; const s = g + 3 * dy; if (s < bs) { bs = s; best = j; }
      }
      if (best < 0) break; c.p = c.p.concat(ch[best].p); c.h = (c.h + ch[best].h) / 2; ch[best] = null;
    }
    for (const c of ch.filter(Boolean)) {
      if (c.p.length < 3) continue; const b = baseline(c); if (b.length < 2) continue; const xs = b.map(q => q[0]), x0 = xs[0], x1 = xs[xs.length - 1];
      // Ziel: gerade Linie durch die Grundlinie (kurze Zeilen: waagrecht)
      let t; if (x1 - x0 > 6 * c.h) { const n = b.length; let sx = 0, sy = 0, xx = 0, xy = 0; for (const [x, y] of b) { sx += x; sy += y; xx += x * x; xy += x * y; } const k = (n * xy - sx * sy) / (n * xx - sx * sx || 1); t = x => sy / n + k * (x - sx / n); } else { const m = median(b.map(q => q[1])); t = () => m; }
      const r = b.map(([x, y]) => { const v = clamp(y - t(x), -.5 * c.h, .5 * c.h); return Math.sign(v) * Math.max(0, Math.abs(v) - .6); }); if (Math.max(...r.map(Math.abs)) < .5) continue; // kleine Abweichungen sind Rauschen
      L.push({ xs, r, x0, x1, y: median(b.map(q => q[1])), h: c.h });
    }
    if (!L.length) return null;
    const D = new Float32Array(gw * gh); let any = false;
    const at = (l, x) => { const xs = l.xs; if (x <= xs[0]) return l.r[0]; if (x >= xs[xs.length - 1]) return l.r[l.r.length - 1]; let a = 0, b = xs.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] > x) b = m; else a = m; } const f = (x - xs[a]) / (xs[b] - xs[a] || 1); return l.r[a] * (1 - f) + l.r[b] * f; };
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const X = i * STEP, Y = j * STEP; let s = 0, q = .04;
      for (const l of L) {
        const dy = (Y - l.y) / (l.h * .9); if (dy > 3 || dy < -3.5) continue; // Zeichen ragen nach oben: oberhalb weiter wirken
        const out = X < l.x0 ? l.x0 - X : X > l.x1 ? X - l.x1 : 0; if (out > l.h * 1.5) continue;
        const w = Math.exp(-dy * dy) * (1 - out / (l.h * 1.5)); s += w * at(l, X); q += w;
      }
      const v = s / q; D[j * gw + i] = v; if (Math.abs(v) > .3) any = true;
    }
    return any ? D : null;
  }
  function straighten(img, q, W, H, opt = { straight: true }) {
    let map = null; const boxed = Math.abs(q[0][1] - q[1][1]) + Math.abs(q[0][0] - q[3][0]) < 2; // Ausschnitt ohne erkanntes Blatt: Seite kann gedreht sein
    const gw = Math.ceil(W / STEP) + 1, gh = Math.ceil(H / STEP) + 1, info = {};
    const ev = (a, x, y) => { const u = clamp(x / STEP, 0, gw - 1.001), v = clamp(y / STEP, 0, gh - 1.001), i = u | 0, j = v | 0, s = u - i, t = v - j, k = j * gw + i; return (a[k] * (1 - s) + a[k + 1] * s) * (1 - t) + (a[k + gw] * (1 - s) + a[k + gw + 1] * s) * t; };
    for (let it = 0; it < (opt.straight ? 5 : 0); it++) {
      const F = features(sample(img, q, W, H, map, true).d, W, H, it > 0), dev = deviation(F, W);
      if (!it) info.before = dev; info.after = dev; if (it > 2 && dev.max < 2) break;
      const hor = [...F.text.map(p => ({ p, wt: Math.max(1, 45 / p.length) })), ...F.hl.map(p => ({ p, wt: 3 }))], ver = [...F.vl.map(p => ({ p, wt: 3 })), ...F.marg.map(p => ({ p, wt: 2 }))];
      if (!hor.length && !ver.length) break;
      const sl = F.text.concat(F.hl).filter(p => p[p.length - 1][0] - p[0][0] > W * .12).map(slope), th = boxed && sl.length > 2 ? median(sl) : 0;
      const few = hor.length < 4, lamY = few ? 60 : 1.5;
      let D = hor.length ? field(hor, W, H, few ? 5 : 20, few ? 5 : 26, lamY, 1, { w: .003, f: x => -th * (x - W / 2) }) : () => 0;
      let E = field(ver, W, H, 9, 12, 4, 0, { w: ver.length ? .01 : 1, f: (x, y) => th * (y - H / 2) });
      const nx = new Float32Array(gw * gh), ny = new Float32Array(gw * gh); let bad = false;
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
        const X = i * STEP, Y = j * STEP; let x = X, y = Y;
        for (let k = 0; k < 10; k++) { const a = X - E(x, y), b = Y - D(x, y); x = a; y = b; }
        nx[j * gw + i] = x; ny[j * gw + i] = y; if (Math.abs(y - Y) > H * .12 || Math.abs(x - X) > W * .12) bad = true;
        if (j && ny[j * gw + i] - ny[(j - 1) * gw + i] < STEP * .4) bad = true; if (i && nx[j * gw + i] - nx[j * gw + i - 1] < STEP * .4) bad = true;
      }
      if (bad) { info.rejected = it + 1; break; } // lieber unverändert als verzerrt
      if (map) { const ox = map.x, oy = map.y, cx = new Float32Array(gw * gh), cy = new Float32Array(gw * gh); for (let i = 0; i < nx.length; i++) { cx[i] = ev(ox, nx[i], ny[i]); cy[i] = ev(oy, nx[i], ny[i]); } map = { W, H, gw, gh, x: cx, y: cy }; }
      else map = { W, H, gw, gh, x: nx, y: ny };
    }
    // Feinkorrektur pro Zeile
    if (!info.rejected && opt.straight) for (let f = 0; f < 2; f++) {
      if (!map) { const x = new Float32Array(gw * gh), y = new Float32Array(gw * gh); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { x[j * gw + i] = i * STEP; y[j * gw + i] = j * STEP; } map = { W, H, gw, gh, x, y }; }
      const F = features(sample(img, q, W, H, map, true).d, W, H, false), D = fineLines(F, W, H, gw, gh); if (!D) break;
      const cx = new Float32Array(gw * gh), cy = new Float32Array(gw * gh);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i, X = i * STEP, Y = j * STEP + D[k]; cx[k] = ev(map.x, X, Y); cy[k] = ev(map.y, X, Y); }
      map = { W, H, gw, gh, x: cx, y: cy }; info.fine = f + 1;
    }
    // Tabellen, Raster und Formularfelder: Linien genau waagrecht und senkrecht
    if (!info.rejected && opt.grid) for (let f = 0; f < 2; f++) {
      if (!map) { const x = new Float32Array(gw * gh), y = new Float32Array(gw * gh); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { x[j * gw + i] = i * STEP; y[j * gw + i] = j * STEP; } map = { W, H, gw, gh, x, y }; }
      const G = gridLines(sample(img, q, W, H, map, true).d, W, H, gw, gh, opt.mm); if (!G) break;
      const cx = new Float32Array(gw * gh), cy = new Float32Array(gw * gh);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const k = j * gw + i, X = i * STEP + G.dx[k], Y = j * STEP + G.dy[k]; cx[k] = ev(map.x, X, Y); cy[k] = ev(map.y, X, Y); }
      map = { W, H, gw, gh, x: cx, y: cy }; info.grid = G.n;
    }
    return { map, info };
  }

  /* ---------- Tabellen ausrichten ---------- */
  // Findet Linien von Tabellen, Karopapier und Formularfeldern und berechnet die Verschiebung,
  // die jede Linie genau waagrecht bzw. senkrecht stellt. Zwischen den Linien wird linear übergeblendet.
  function gridLines(g, W, H, gw, gh, mm) {
    const n = W * H, f = flatten(g, W, H, 1, 0, new Uint8Array(n)), dark = new Uint8Array(n);
    for (let i = 0; i < n; i++) dark[i] = f[i] < 220 ? 1 : 0;
    const lines = dir => { // dir 0: liegende Linien, 1: stehende (über transponiertes Bild)
      const w = dir ? H : W, h = dir ? W : H, b = dir ? transpose(dark, W, H) : dark, ff = dir ? transpose(f, W, H) : f, cand = new Uint8Array(w * h), L = Math.round(3 * mm);
      for (let y = 0; y < h; y++) { // Läufe in Linienrichtung, quer um 1 Pixel toleriert
        let s = -1; const o = y * w;
        for (let x = 0; x <= w; x++) {
          const on = x < w && (b[o + x] || (y && b[o + x - w]) || (y < h - 1 && b[o + x + w]));
          if (on && s < 0) s = x; else if (!on && s >= 0) { if (x - s >= L) for (let k = s; k < x; k++) if (b[o + k]) cand[o + k] = 1; s = -1; }
        }
      }
      const seen = new Uint8Array(w * h), out = [], st = [];
      for (let i0 = 0; i0 < w * h; i0++) {
        if (!cand[i0] || seen[i0]) continue; seen[i0] = 1; st.push(i0); let x0 = w, x1 = 0, y0 = h, y1 = 0, cnt = 0; const sy = new Map();
        while (st.length) {
          const i = st.pop(), x = i % w, y = (i / w) | 0; cnt++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          const e = sy.get(x); if (e) { e[0] += y; e[1]++; } else sy.set(x, [y, 1]);
          for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const X = x + c, Y = y + a; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (cand[j] && !seen[j]) { seen[j] = 1; st.push(j); } }
        }
        const len = x1 - x0 + 1; if (len < L || cnt / len > 1.2 * mm || y1 - y0 > len * .25 + 4 * mm) continue; // zu dick oder zu schräg: keine Linie
        const c = new Float32Array(len).fill(NaN); for (const [x, [sum, k]] of sy) c[x - x0] = sum / k;
        let last = NaN; for (let k = 0; k < len; k++) { if (!isNaN(c[k])) { if (!isNaN(last) && k - last > 1) for (let t = last + 1; t < k; t++) c[t] = c[last] + (c[k] - c[last]) * (t - last) / (k - last); last = k; } }
        const sm = new Float32Array(len), r = Math.max(4, Math.round(1.5 * mm)); for (let k = 0; k < len; k++) { let s = 0, m = 0; for (let t = Math.max(0, k - r); t <= Math.min(len - 1, k + r); t++) { s += c[t]; m++; } sm[k] = s / m; }
        // echte Linie: knapp darüber und darunter liegt Papier; bei Text sind dort Buchstaben
        const off = Math.round(1.2 * mm); let iso = 0, tot = 0;
        const win = Math.round(1.2 * mm);
        for (let k = 0; k < len; k += 2) {
          const x = x0 + k, y = Math.round(sm[k]); if (y - off - win < 0 || y + off + win >= h) continue; tot++; let ok = true;
          for (let t = off; t <= off + win && ok; t++) if (ff[(y - t) * w + x] < 232 || ff[(y + t) * w + x] < 232) ok = false; if (ok) iso++;
        }
        let cont = 0; for (let k = 0; k < len; k++) { const x = x0 + k, y = Math.round(sm[k]); let m = 255; for (let t = -1; t <= 1; t++) if (y + t >= 0 && y + t < h) m = Math.min(m, ff[(y + t) * w + x]); if (m < 170) cont++; }
        if ((!tot || iso / tot < .7) && cont / len < .97) continue; // weder freistehend noch durchgehend dunkel: Text
        out.push({ x0, x1, y0, y1, len, c: sm, t: median(Array.from(sm)) });
      }
      return out;
    };
    let hs = lines(0), vs = lines(1);
    // lange Linien sicher; kurze nur, wenn sie eine Linie der anderen Richtung berühren (Zellen, Kästchen)
    const touch = (a, b) => b.some(o => a.x0 - mm <= o.y1 && a.x1 + mm >= o.y0 && a.y0 - mm <= o.x1 && a.y1 + mm >= o.x0);
    const H1 = hs.filter(l => l.len >= 10 * mm || touch(l, vs)), V1 = vs.filter(l => l.len >= 12 * mm || touch(l, hs)); // kurze: Kästchen und Zellen
    if (H1.length + V1.length < 2) return null;
    const fade = 2 * mm, far = 5 * mm, lim = 3 * mm;
    const disp = (ls, out, along, across) => { // along: Koordinate entlang der Linie, across: quer
      for (let a = 0; a < (along === 'x' ? gw : gh); a++) {
        const p = a * STEP, at = [];
        for (const l of ls) {
          let v, wt = 1; if (p < l.x0) { if (l.x0 - p > fade) continue; v = l.c[0]; wt = 1 - (l.x0 - p) / fade; } else if (p > l.x1) { if (p - l.x1 > fade) continue; v = l.c[l.len - 1]; wt = 1 - (p - l.x1) / fade; } else v = l.c[p - l.x0];
          at.push([l.t, clamp(v - l.t, -lim, lim) * wt]);
        }
        if (!at.length) continue; at.sort((u, v) => u[0] - v[0]);
        for (let b = 0; b < (along === 'x' ? gh : gw); b++) {
          const q = b * STEP; let k = 0; while (k < at.length && at[k][0] < q) k++;
          let d; if (k === 0) d = at[0][1] * Math.exp(-(((at[0][0] - q) / far) ** 2)); else if (k === at.length) d = at[k - 1][1] * Math.exp(-(((q - at[k - 1][0]) / far) ** 2));
          else { const [t0, d0] = at[k - 1], [t1, d1] = at[k]; d = t1 > t0 ? d0 + (d1 - d0) * (q - t0) / (t1 - t0) : d0; }
          out[along === 'x' ? b * gw + a : a * gw + b] = d;
        }
      }
    };
    const dx = new Float32Array(gw * gh), dy = new Float32Array(gw * gh); disp(H1, dy, 'x'); disp(V1, dx, 'y');
    for (const a of [dx, dy]) { // leicht glätten, kleine Reste nicht anrühren
      const t = a.slice(); for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let v = 0, m = 0; for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const y = j + b, x = i + c; if (x >= 0 && y >= 0 && x < gw && y < gh) { v += t[y * gw + x]; m++; } } v /= m; a[j * gw + i] = Math.abs(v) < .3 ? 0 : v; }
    }
    return { dx, dy, n: H1.length + V1.length };
  }

  /* ---------- Löcher und Radierer ---------- */
  // Papierfarbe je Zelle, nur aus farblosen Pixeln: grosse farbige Flächen gelten nicht als Papier
  function papers(rgb) {
    const { d, w, h, mask } = rgb, s = Math.max(12, Math.round(Math.max(w, h) / 110)), gw = Math.ceil(w / s), gh = Math.ceil(h / s), n = gw * gh;
    const G = [0, 1, 2].map(() => new Float32Array(n)), hist = [0, 1, 2].map(() => new Uint32Array(256));
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      hist.forEach(a => a.fill(0)); let m = 0, all = 0;
      for (let v = y * s; v < Math.min(h, (y + 1) * s); v += 2) for (let u = x * s; u < Math.min(w, (x + 1) * s); u += 2) {
        const i = v * w + u; if (mask && mask[i]) continue; all++; const r = d[i * 3], g = d[i * 3 + 1], b = d[i * 3 + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 45) continue; hist[0][r]++; hist[1][g]++; hist[2][b]++; m++;
      }
      for (let c = 0; c < 3; c++) { if (m < 6 || m < all * .1) { G[c][y * gw + x] = -1; continue; } let k = m * .15, i = 255; while (i > 0 && (k -= hist[c][i]) > 0) i--; G[c][y * gw + x] = i; }
    }
    return G.map(g => {
      for (let it = 0, open = true; open && it < 80; it++) { open = false; const t = g.slice(); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (t[y * gw + x] < 0) { let v = -1; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < gw && Y < gh) v = Math.max(v, t[Y * gw + X]); } g[y * gw + x] = v; if (v < 0) open = true; } }
      for (let i = 0; i < n; i++) if (g[i] < 0) g[i] = 230;
      let o = g; const pass = (op, r) => { for (const [dx, dy] of [[1, 0], [0, 1]]) { const t = new Float32Array(n); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let v = op === 'avg' ? 0 : o[y * gw + x], k = 0; for (let q = -r; q <= r; q++) { const z = o[clamp(y + q * dy, 0, gh - 1) * gw + clamp(x + q * dx, 0, gw - 1)]; if (op === 'max') v = Math.max(v, z); else if (op === 'min') v = Math.min(v, z); else { v += z; k++; } } t[y * gw + x] = op === 'avg' ? v / k : v; } o = t; } };
      pass('max', 2); pass('min', 2); pass('avg', 1);
      const srt = Float32Array.from(o).sort(), lo = Math.max(20, srt[Math.floor(n * .9)] * .4); for (let i = 0; i < n; i++) o[i] = Math.max(o[i], lo);
      return { g: o, gw, gh, s };
    });
  }
  function grid(P, w, h, fn) { // Papiergitter je Pixel auswerten, zeilenweise interpoliert
    const { gw, gh, s } = P[0], rows = P.map(() => new Float32Array(gw)), v = [0, 0, 0];
    for (let y = 0; y < h; y++) {
      const t = clamp((y + .5) / s - .5, 0, gh - 1.001), iy = Math.max(0, Math.min(gh - 2, t | 0)), fy = gh > 1 ? t - iy : 0;
      for (let c = 0; c < 3; c++) for (let x = 0; x < gw; x++) rows[c][x] = P[c].g[iy * gw + x] * (1 - fy) + (gh > 1 ? P[c].g[(iy + 1) * gw + x] * fy : 0);
      for (let x = 0; x < w; x++) { const u = clamp((x + .5) / s - .5, 0, gw - 1.001), ix = u | 0, fx = u - ix, j = Math.min(gw - 1, ix + 1); for (let c = 0; c < 3; c++) v[c] = rows[c][ix] + (rows[c][j] - rows[c][ix]) * fx; fn(x, y, v); }
    }
  }
  function findHoles(rgb, P) { // runde Löcher am Rand, wo der Untergrund durchscheint
    const { w, h, d, mask } = rgb, mm = w / (rgb.mmW || 210), st = Math.max(1, Math.round(mm / 4)), lw = Math.ceil(w / st), lh = Math.ceil(h / st), n = lw * lh;
    const dk = new Uint8Array(n), { gw, s } = P[0], pl = i => .3 * P[0].g[i] + .59 * P[1].g[i] + .11 * P[2].g[i];
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const X = Math.min(w - 1, x * st), Y = Math.min(h - 1, y * st), k = (Y * w + X) * 3; if (mask && mask[Y * w + X]) continue;
      const l = .3 * d[k] + .59 * d[k + 1] + .11 * d[k + 2], p = pl(Math.min(P[0].gh - 1, (Y / s) | 0) * gw + Math.min(gw - 1, (X / s) | 0));
      if (l < p * .72) dk[y * lw + x] = 1;
    }
    const seen = new Uint8Array(n), st2 = [], out = [], zone = 24 * mm / st;
    for (let i0 = 0; i0 < n; i0++) {
      if (!dk[i0] || seen[i0]) continue; const x = i0 % lw, y = (i0 / lw) | 0; if (Math.min(x, y, lw - 1 - x, lh - 1 - y) > zone) continue;
      seen[i0] = 1; st2.push(i0); let a = 0, x0 = lw, x1 = 0, y0 = lh, y1 = 0, sx = 0, sy = 0;
      while (st2.length) { const i = st2.pop(), u = i % lw, v = (i / lw) | 0; a++; sx += u; sy += v; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; if (a > 40 * 40 * mm * mm / st / st) break;
        for (const j of [i - 1, i + 1, i - lw, i + lw]) if (j >= 0 && j < n && dk[j] && !seen[j] && Math.abs(j % lw - u) <= 1) { seen[j] = 1; st2.push(j); } }
      const bw = (x1 - x0 + 1) * st / mm, bh = (y1 - y0 + 1) * st / mm, area = a * st * st / mm / mm, deq = 2 * Math.sqrt(area / Math.PI), fill = area / (Math.PI / 4 * bw * bh);
      const cx = sx / a * st, cy = sy / a * st, edge = Math.min(cx, cy, w - cx, h - cy) / mm;
      if (deq < 3.8 || deq > 9.5 || Math.max(bw, bh) > 11 || Math.max(bw, bh) / Math.min(bw, bh) > 1.6 || fill < .72 || fill > 1.1 || edge > 22) continue;
      out.push({ cx, cy, rx: bw * mm / 2 + mm, ry: bh * mm / 2 + mm });
    }
    return out;
  }
  function retouch(rgb, opt) { // Löcher und übermalte Stellen mit Papierfarbe füllen
    const er = opt.erase || []; if (!opt.holes && !er.length) return { page: rgb, holes: 0 };
    const { w, h } = rgb, P = papers(rgb), hs = opt.holes ? findHoles(rgb, P) : [], sel = new Uint8Array(w * h);
    for (const o of hs) for (let y = Math.max(0, Math.floor(o.cy - o.ry)); y <= Math.min(h - 1, Math.ceil(o.cy + o.ry)); y++) for (let x = Math.max(0, Math.floor(o.cx - o.rx)); x <= Math.min(w - 1, Math.ceil(o.cx + o.rx)); x++) if (((x - o.cx) / o.rx) ** 2 + ((y - o.cy) / o.ry) ** 2 <= 1) sel[y * w + x] = 1;
    const dot = (cx, cy, r) => { for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) sel[y * w + x] = 1; };
    for (const e of er) { // Striche in Anteilen der Seite
      const r = e.r * w, p = e.p.map(([x, y]) => [x * w, y * h]); dot(p[0][0], p[0][1], r);
      for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by] = p[i], l = Math.hypot(bx - ax, by - ay), k = Math.max(1, Math.ceil(l / (r / 3 + .5))); for (let t = 1; t <= k; t++) dot(ax + (bx - ax) * t / k, ay + (by - ay) * t / k, r); }
    }
    const d = Uint8Array.from(rgb.d);
    grid(P, w, h, (x, y, v) => { const i = y * w + x; if (sel[i]) { d[i * 3] = v[0]; d[i * 3 + 1] = v[1]; d[i * 3 + 2] = v[2]; } });
    return { page: { ...rgb, d }, holes: hs.length, P };
  }

  /* ---------- Filter ---------- */
  // Rauschen entlang der Striche glätten, nicht quer dazu: Kanten werden ruhig und bleiben scharf
  function alongStrokes(f, w, h) {
    const W = w >> 1, H = h >> 1, g = new Float32Array(W * H), n = W * H; let A = new Float32Array(n), B = new Float32Array(n), C = new Float32Array(n), t = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0, i = 2 * y * w; x < W; x++, i += 2) g[y * W + x] = (f[i] + f[i + 1] + f[i + w] + f[i + w + 1]) / 4;
    for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
      const a = g[i + 1 - W] + 2 * g[i + 1] + g[i + 1 + W] - g[i - 1 - W] - 2 * g[i - 1] - g[i - 1 + W], b = g[i + W - 1] + 2 * g[i + W] + g[i + W + 1] - g[i - W - 1] - 2 * g[i - W] - g[i - W + 1]; A[i] = a * a; B[i] = b * b; C[i] = a * b;
    }
    const soft = s => { for (let k = 0; k < 2; k++) for (const d of [1, W]) { for (let i = 2 * d; i < n - 2 * d; i++) t[i] = .375 * s[i] + .25 * (s[i - d] + s[i + d]) + .0625 * (s[i - 2 * d] + s[i + 2 * d]); const z = s; s = t; t = z; } return s; };
    A = soft(A); B = soft(B); C = soft(C);
    const o = Float32Array.from(f), G = [1, .92, .73, .5, .3, .15], R = 5, Z = 32, off = new Int32Array(Z * R), wt = new Float32Array(Z * R * 4), dir = new Uint8Array(n).fill(255), str = new Float32Array(n);
    for (let z = 0; z < Z; z++) for (let k = 1; k <= R; k++) { // Abtastpunkte je Richtung vorberechnen
      const X = k * Math.cos(z * Math.PI / Z), Y = k * Math.sin(z * Math.PI / Z), X0 = Math.floor(X + 1e-9), Y0 = Math.floor(Y + 1e-9), fx = X - X0, fy = Y - Y0, m = z * R + k - 1;
      off[m] = Y0 * w + X0; wt[m * 4] = (1 - fx) * (1 - fy); wt[m * 4 + 1] = fx * (1 - fy); wt[m * 4 + 2] = (1 - fx) * fy; wt[m * 4 + 3] = fx * fy;
    }
    for (let i = 0; i < n; i++) {
      const a = A[i], b = B[i]; if (a + b < 3000) continue; // leeres Papier
      const c = C[i], coh = Math.hypot(a - b, 2 * c) / (a + b + 400); if (coh < .25) continue; // Ecke oder Kreuzung
      dir[i] = Math.round((.5 * Math.atan2(2 * c, a - b) / Math.PI + .5) * Z) % Z; str[i] = (coh - .25) / .75;
    }
    for (let y = R + 2; y < h - R - 3; y++) for (let x = R + 2, i = y * w + x; x < w - R - 3; x++, i++) {
      const p = f[i]; if (p > 250 || p < 25) continue; const j = Math.min(H - 1, y >> 1) * W + Math.min(W - 1, x >> 1), z = dir[j]; if (z === 255) continue;
      const L = str[j]; let s = p, q = 1;
      for (let k = 0, m = z * R; k < R; k++, m++) {
        const e = off[m], a = wt[m * 4], b = wt[m * 4 + 1], c = wt[m * 4 + 2], d = wt[m * 4 + 3], u = i + e, v = i - e;
        const s0 = a * f[u] + b * f[u + 1] + c * f[u + w] + d * f[u + w + 1], s1 = a * f[v] + b * f[v - 1] + c * f[v - w] + d * f[v - w - 1];
        let t = (s0 - p) / 60; t *= t; const w0 = G[k + 1] * L / (1 + t * t); t = (s1 - p) / 60; t *= t; const w1 = G[k + 1] * L / (1 + t * t);
        s += w0 * s0 + w1 * s1; q += w0 + w1;
      }
      o[i] = s / q;
    }
    return o;
  }
  function deblur(f, w, h) { // Unschärfe des Fotos schrittweise zurückrechnen, damit Striche schlank bleiben
    const n = w * h, u = Float32Array.from(f), t = new Float32Array(n), g = new Float32Array(n);
    const soft = (s, o, d, a, b) => { for (let i = a; i < b; i++) o[i] = .3125 * s[i] + .234375 * (s[i - d] + s[i + d]) + .09375 * (s[i - 2 * d] + s[i + 2 * d]) + .015625 * (s[i - 3 * d] + s[i + 3 * d]); };
    t.fill(255); g.fill(255);
    for (let k = 0; k < 4; k++) {
      for (let y = 0; y < h; y++) soft(u, t, 1, y * w + 3, (y + 1) * w - 3);
      soft(t, g, w, 3 * w, n - 3 * w);
      for (let i = 0; i < n; i++) { const v = u[i] + 1.5 * (f[i] - g[i]); u[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
    }
    return u;
  }
  function despeckle(b, w, h, g) {
    const R = Math.round(Math.max(w, h) / 290), M = Math.round(Math.min(w, h) * .02), near = []; let dust = 0;
    const wipe = c => { for (let i = 0; i < c.r.length; i += 3) b.fill(0, c.r[i + 2] * w + c.r[i], c.r[i + 2] * w + c.r[i + 1]); };
    for (const c of runs(b, w, h, 1, true)) {
      if ((c.x0 === 0 && c.x1 < M) || (c.y0 === 0 && c.y1 < M) || (c.x1 === w && c.x0 > w - M) || (c.y1 === h && c.y0 > h - M)) { wipe(c); continue; }
      if (c.a >= 90) continue;
      let m = 0, s = 0; for (let i = 0; i < c.r.length; i += 3) for (let x = c.r[i], y = c.r[i + 2] * w; x < c.r[i + 1]; x++) m += g[y + x]; m /= c.a;
      for (let y = Math.max(0, c.y0 - R); y < Math.min(h, c.y1 + R); y++) for (let x = Math.max(0, c.x0 - R); x < Math.min(w, c.x1 + R); x++) s += b[y * w + x];
      if (s - c.a > 25) near.push([c, m]); else if (c.a <= 30 || m > 185) { dust++; wipe(c); }
    }
    // Punkte auf i, ä, ö, ü und Satzzeichen stehen neben Schrift. Nur bei verrauschten Fotos strenger prüfen.
    const lim = dust > 400 ? 178 : dust > 60 ? 196 : 224;
    for (const [c, m] of near) if (c.a <= 1 || m > lim) wipe(c);
  }
  function smooth(b, w, h) { // einzelne Zacken auf geraden Kanten entfernen
    const s = b.slice();
    for (let y = 2; y < h - 2; y++) for (let x = 2, i = y * w + 2; x < w - 2; x++, i++) {
      if (!s[i]) continue;
      for (const [n, t] of [[w, 1], [-w, 1], [1, w], [-1, w]]) // n = zur Linie hin, t = entlang der Linie
        if (!s[i - n] && s[i + n] && s[i + n - t] && s[i + n + t] && s[i + 2 * n] && s[i + 2 * n - t] && s[i + 2 * n + t] && s[i - t] + s[i + t] + s[i - 2 * t] + s[i + 2 * t] < 3) { b[i] = 0; break; }
    }
  }
  /* ---------- Umrisse: Schrift und Linien als glatte Kurven statt Pixel ---------- */
  // v = geschärfte Helligkeit, Tinte wo v < thr. b = gültige Tinte (ohne Staub).
  function trace(v, b, w, h, thr) {
    const seen = new Uint8Array(w * h), DX = [1, 0, -1, 0], DY = [0, 1, 0, -1], ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && b[y * w + x];
    const val = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 255 : v[y * w + x], out = []; let total = 0;
    for (let sy = 0; sy < h; sy++) for (let sx = 0; sx < w; sx++) {
      const s = sy * w + sx; if (!b[s] || seen[s] || (sy && b[s - w])) continue;
      const X = [], Y = []; let x = sx, y = sy, d = 0; // an der Pixelgrenze entlang, Tinte liegt rechts
      do {
        // Tintenpixel und Papierpixel beidseits der Kante, Übergang dazwischen genau berechnen
        const ix = d === 0 ? x : d === 1 ? x - 1 : d === 2 ? x - 1 : x, iy = d === 0 ? y : d === 1 ? y : d === 2 ? y - 1 : y - 1;
        const ox = ix + (d === 1 ? 1 : d === 3 ? -1 : 0), oy = iy + (d === 0 ? -1 : d === 2 ? 1 : 0);
        if (d === 0) seen[iy * w + ix] = 1;
        const p = val(ix, iy), q = val(ox, oy), t = q > p ? clamp((thr - p) / (q - p), .08, .92) : .5;
        X.push(ix + .5 + (ox - ix) * t); Y.push(iy + .5 + (oy - iy) * t);
        x += DX[d]; y += DY[d];
        const l = d === 0 ? ink(x, y - 1) : d === 1 ? ink(x, y) : d === 2 ? ink(x - 1, y) : ink(x - 1, y - 1);
        const r = d === 0 ? ink(x, y) : d === 1 ? ink(x - 1, y) : d === 2 ? ink(x - 1, y - 1) : ink(x, y - 1);
        if (l) d = (d + 3) & 3; else if (!r) d = (d + 1) & 3;
      } while (x !== sx || y !== sy || d !== 0);
      const c = outline(X, Y); if (c) { out.push(c); total += c.length; if (total > 900000) return null; } // Foto statt Text
    }
    return out;
  }
  function outline(X, Y) { // Punktkette -> [x, y, Ecke?] je Stützpunkt
    let n = X.length; if (n < 4) return null;
    if (n > 8) for (let k = 0; k < 2; k++) { // Bildrauschen glätten
      const a = X.slice(), b = Y.slice();
      for (let i = 0; i < n; i++) { const p = (i + n - 1) % n, q = (i + 1) % n; X[i] = (a[p] + 2 * a[i] + a[q]) / 4; Y[i] = (b[p] + 2 * b[i] + b[q]) / 4; }
    }
    // lange gerade Stücke suchen, waagrecht und senkrecht: werden exakt gerade
    const lock = new Uint8Array(n);
    if (n > 90) for (const [A, B] of [[X, Y], [Y, X]]) {
      // Anfang an eine Stelle legen, die sicher nicht mitten in der Geraden liegt
      let st = 0; for (let i = 1; i < n; i++) if (A[i] < A[st]) st = i;
      for (let a = 0; a < n - 40;) {
        let lo = 1e9, hi = -1e9, e = a; const dir = Math.sign(A[(st + a + 12) % n] - A[(st + a) % n]);
        while (e < n) { const k = (st + e) % n, v = B[k]; lo = Math.min(lo, v); hi = Math.max(hi, v); if (hi - lo > 2.6 || (e > a + 10 && (A[k] - A[(st + e - 10) % n]) * dir < 4)) break; e++; }
        if (e - a > 45) {
          const m = []; for (let i = a + 4; i < e - 4; i++) m.push(B[(st + i) % n]); const c = median(m);
          let f = a, g = e - 1; while (Math.abs(B[(st + f) % n] - c) > 1.2 && f < g) f++; while (Math.abs(B[(st + g) % n] - c) > 1.2 && g > f) g--;
          const span = Math.abs(A[(st + g) % n] - A[(st + f) % n]), off = m.map(v => Math.abs(v - c)).sort((x, y) => x - y);
          if (span > 42 && off[Math.floor(off.length * .8)] < (span > 70 ? 1 : .6)) { // Buchstaben wie «m» nicht abflachen
            for (let i = f; i <= g; i++) { const k = (st + i) % n; B[k] = c; lock[k] = i === f || i === g ? 2 : 1; } a = g; continue; }
        }
        a += e - a > 45 ? 20 : Math.max(1, (e - a) >> 2);
      }
    }
    // auf wenige Stützpunkte reduzieren (Douglas-Peucker)
    let i0 = 0, i1 = 0, m = -1; for (let i = 0; i < n; i++) if (X[i] + Y[i] < X[i0] + Y[i0]) i0 = i;
    for (let i = 0; i < n; i++) { const d = (X[i] - X[i0]) ** 2 + (Y[i] - Y[i0]) ** 2; if (d > m) { m = d; i1 = i; } }
    const keep = new Uint8Array(n), stack = [[i0, (i1 - i0 + n) % n], [i1, (i0 - i1 + n) % n]], tol = .35; keep[i0] = keep[i1] = 1;
    while (stack.length) {
      const [a, len] = stack.pop(); if (len < 2) continue; const z = (a + len) % n, dx = X[z] - X[a], dy = Y[z] - Y[a], l = Math.hypot(dx, dy) || 1e-9; let b = tol, at = 0;
      for (let k = 1; k < len; k++) { const i = (a + k) % n, d = Math.abs((X[i] - X[a]) * dy - (Y[i] - Y[a]) * dx) / l; if (d > b) { b = d; at = k; } }
      if (at) { const i = (a + at) % n; keep[i] = 1; stack.push([a, at], [i, len - at]); }
    }
    const P = []; for (let i = 0; i < n; i++) if (keep[i] || lock[i] === 2) P.push(i);
    if (P.length < 3) return null; const o = [], N = P.length;
    for (let i = 0; i < N; i++) {
      const a = P[(i + N - 1) % N], b = P[i], c = P[(i + 1) % N], ux = X[b] - X[a], uy = Y[b] - Y[a], vx = X[c] - X[b], vy = Y[c] - Y[b], lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const cos = (ux * vx + uy * vy) / (lu * lv || 1); o.push(X[b], Y[b], cos < .55 || lock[b] ? 1 : 0);
    }
    return o;
  }
  function pathData(list, pdf) { // Koordinaten in Fünftelpixeln; pdf: PDF-Befehle, sonst SVG-Pfad
    const s = [], R = v => Math.round(v * 5);
    for (const c of list) {
      const n = c.length / 3, T = new Float64Array(n * 2), put = pdf ? (op, a) => s.push(a.join(' ') + ' ' + op) : (op, a) => s.push(op.toUpperCase() + a.join(' '));
      for (let i = 0; i < n; i++) if (!c[i * 3 + 2]) { const a = (i + n - 1) % n * 3, b = (i + 1) % n * 3, k = i * 3, l0 = Math.hypot(c[k] - c[a], c[k + 1] - c[a + 1]) || 1, l1 = Math.hypot(c[b] - c[k], c[b + 1] - c[k + 1]) || 1;
        // Tangente: kürzere Nachbarseite zählt mehr
        const tx = (c[k] - c[a]) / l0 * l1 + (c[b] - c[k]) / l1 * l0, ty = (c[k + 1] - c[a + 1]) / l0 * l1 + (c[b + 1] - c[k + 1]) / l1 * l0, l = Math.hypot(tx, ty) || 1; T[i * 2] = tx / l; T[i * 2 + 1] = ty / l; }
      put('m', [R(c[0]), R(c[1])]);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = i * 3, b = j * 3, dx = c[b] - c[a], dy = c[b + 1] - c[a + 1], l = Math.hypot(dx, dy), sa = c[a + 2] || l > 14, sb = c[b + 2] || l > 14;
        const off = (s, t) => s ? 0 : Math.abs(T[t * 2] * dy - T[t * 2 + 1] * dx) / 3; // Bauch der Kurve
        if (off(sa, i) < .16 && off(sb, j) < .16) { if (j) put('l', [R(c[b]), R(c[b + 1])]); continue; }
        const k = l / 3; put('c', [R(c[a] + (sa ? dx / 3 : T[i * 2] * k)), R(c[a + 1] + (sa ? dy / 3 : T[i * 2 + 1] * k)), R(c[b] - (sb ? dx / 3 : T[j * 2] * k)), R(c[b + 1] - (sb ? dy / 3 : T[j * 2 + 1] * k)), R(c[b]), R(c[b + 1])]);
      }
      s.push(pdf ? 'h' : 'Z');
    }
    return s.join(pdf ? '\n' : '');
  }
  /* ---------- Umrisse in feine Pixel umrechnen ---------- */
  // liefert je Bildzeile die schwarzen Abschnitte [x0, x1, ...] im k-fachen Raster
  function spans(list, H, k, emit) {
    const bucket = Array.from({ length: H }, () => []), q = [];
    const edge = (x0, y0, x1, y1) => {
      if (y0 > y1) { let t = y0; y0 = y1; y1 = t; t = x0; x0 = x1; x1 = t; }
      const a = Math.max(0, Math.ceil(y0 - .5)), b = Math.min(H - 1, Math.ceil(y1 - .5) - 1), m = (x1 - x0) / (y1 - y0); for (let y = a; y <= b; y++) bucket[y].push(x0 + (y + .5 - y0) * m);
    };
    eachSegment(list, (x0, y0, c, x1, y1) => {
      x0 *= k; y0 *= k; x1 *= k; y1 *= k; if (!c) return edge(x0, y0, x1, y1);
      const n = Math.max(2, Math.min(8, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3))); let px = x0, py = y0;
      for (let i = 1; i <= n; i++) { const t = i / n, s = 1 - t, a = s * s * s, b = 3 * s * s * t, d = 3 * s * t * t, e = t * t * t, x = i === n ? x1 : a * x0 + b * c[0] * k + d * c[2] * k + e * x1, y = i === n ? y1 : a * y0 + b * c[1] * k + d * c[3] * k + e * y1; edge(px, py, x, y); px = x; py = y; }
    });
    for (let y = 0; y < H; y++) { const r = bucket[y]; if (r.length > 1) r.sort((a, b) => a - b); emit(y, r); bucket[y] = null; }
  }
  function eachSegment(list, fn) {
    for (const c of list) {
      const n = c.length / 3, T = new Float64Array(n * 2);
      for (let i = 0; i < n; i++) if (!c[i * 3 + 2]) { const a = (i + n - 1) % n * 3, b = (i + 1) % n * 3, k = i * 3, l0 = Math.hypot(c[k] - c[a], c[k + 1] - c[a + 1]) || 1, l1 = Math.hypot(c[b] - c[k], c[b + 1] - c[k + 1]) || 1, tx = (c[k] - c[a]) / l0 * l1 + (c[b] - c[k]) / l1 * l0, ty = (c[k + 1] - c[a + 1]) / l0 * l1 + (c[b + 1] - c[k + 1]) / l1 * l0, l = Math.hypot(tx, ty) || 1; T[i * 2] = tx / l; T[i * 2 + 1] = ty / l; }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = i * 3, b = j * 3, dx = c[b] - c[a], dy = c[b + 1] - c[a + 1], l = Math.hypot(dx, dy), sa = c[a + 2] || l > 14, sb = c[b + 2] || l > 14, k = l / 3;
        fn(c[a], c[a + 1], sa && sb ? null : [c[a] + (sa ? dx / 3 : T[i * 2] * k), c[a + 1] + (sa ? dy / 3 : T[i * 2 + 1] * k), c[b] - (sb ? dx / 3 : T[j * 2] * k), c[b + 1] - (sb ? dy / 3 : T[j * 2 + 1] * k)], c[b], c[b + 1]);
      }
    }
  }
  function rows(list, w, h, k, line) { // Farbwechsel je Zeile im k-fachen Raster
    const W = w * k;
    spans(list, h * k, k, (y, r) => {
      const o = []; for (let i = 0; i + 1 < r.length; i += 2) { const a = Math.max(0, Math.ceil(r[i] - .5)), b = Math.min(W, Math.ceil(r[i + 1] - .5)); if (b <= a) continue; if (o.length && o[o.length - 1] >= a) o[o.length - 1] = Math.max(b, o[o.length - 1]); else o.push(a, b); }
      if (o.length && o[o.length - 1] >= W) o.pop(); line(o);
    });
  }
  function ocrGray(page) { // ruhiges Graubild für die Texterkennung
    const { w, h, d, mask } = page, n = w * h, g = new Uint8Array(n); for (let i = 0, j = 0; i < n; i++, j += 3) g[i] = (77 * d[j] + 151 * d[j + 1] + 28 * d[j + 2]) >> 8;
    const f = flatten(g, w, h, 1, 0, new Uint8Array(n), mask); for (let i = 0; i < n; i++) { const v = (f[i] - 60) * 1.5; f[i] = v < 0 ? 0 : v > 239 ? 255 : v & 0xF0; }
    return { w, h, d: f };
  }
  function filter(src, mode, strength, opt = {}) {
    const R = retouch(src, opt), rgb = R.page, { w, h, d, mask } = rgb, n = w * h, out = new Uint8ClampedArray(n * 4); let bits = null;
    if (mode === 'color') { // echte Farben: nur Schatten ausgleichen, gleicher Faktor für alle Kanäle
      const P = R.P || papers(rgb);
      const top = 243, gam = 1 + strength / 80, lut = new Uint8Array(256);
      for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(v / 255, gam);
      grid(P, w, h, (x, y, v) => {
        const i = y * w + x, j = i * 3, o = i * 4, k = clamp(top / Math.max(1, .3 * v[0] + .59 * v[1] + .11 * v[2]), .9, 3);
        if (mask && mask[i]) { out[o] = v[0] * k; out[o + 1] = v[1] * k; out[o + 2] = v[2] * k; } // Rand: Papierfarbe statt Tisch
        else { out[o] = lut[Math.min(255, d[j] * k) | 0]; out[o + 1] = lut[Math.min(255, d[j + 1] * k) | 0]; out[o + 2] = lut[Math.min(255, d[j + 2] * k) | 0]; }
        out[o + 3] = 255;
      });
      return { w, h, rgba: out, holes: R.holes, page: rgb };
    }
    const g = new Uint8Array(n); for (let i = 0, j = 0; i < n; i++, j += 3) g[i] = (77 * d[j] + 151 * d[j + 1] + 28 * d[j + 2]) >> 8;
    let f;
    if (mode === 'gray') { // Schatten wie bei Farbe ausgleichen, farbige Flächen bleiben ruhig
      const P = R.P || papers(rgb); f = new Uint8Array(n);
      grid(P, w, h, (x, y, v) => { const i = y * w + x; f[i] = mask && mask[i] ? 255 : Math.min(255, g[i] * 255 / Math.max(1, .3 * v[0] + .59 * v[1] + .11 * v[2])); });
    } else f = flatten(g, w, h, 1, 0, new Uint8Array(n), mask);
    if (mode === 'gray') {
      const lo = 70 + strength * .9, k = 255 / (226 - lo);
      for (let i = 0, j = 0; i < n; i++, j += 4) { const v = (f[i] - lo) * k; out[j] = out[j + 1] = out[j + 2] = v; out[j + 3] = 255; }
      return { w, h, rgba: out, gray: true, holes: R.holes, page: rgb };
    }
    // Schwarzweiss: leicht schärfen, dann Schwelle zwischen Tinte und Papier
    let s = 0, c = 0; for (let i = 0; i < n; i += 3) if (f[i] < 150) { s += f[i]; c++; }
    const thr = clamp(((c > 50 ? s / c : 90) + 255) / 2 - 5, 125, 195) + strength, b = new Uint8Array(n);
    const fs = alongStrokes(f, w, h), u = deblur(fs, w, h);
    for (let i = 0; i < n; i++) if (u[i] < thr && fs[i] < 232) b[i] = 1;
    despeckle(b, w, h, fs);
    const curves = trace(u, b, w, h, thr);
    if (curves) return { w, h, curves, holes: R.holes, page: rgb };
    smooth(b, w, h); // zu viele Umrisse (Foto): als Pixelbild
    const rb = (w + 7) >> 3; bits = new Uint8Array(rb * h); // 1 = weiss
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, v = b[i] ? 0 : 255; if (v) bits[y * rb + (x >> 3)] |= 128 >> (x & 7); out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
    return { w, h, rgba: out, bits, holes: R.holes, page: rgb };
  }

  function warp(img, quad, straight, grid) { // Foto + Ecken -> entzerrte, begradigte Seite in RGB
    const p = pageFormat(quad, img.w, img.h); let map = null, info = {};
    if (straight || grid) { const k = 2200 / Math.max(p.w, p.h), W = Math.round(p.w * k), H = Math.round(p.h * k), r = straighten(img, quad, W, H, { straight, grid, mm: W / p.mmW }); map = r.map; info = r.info; }
    const page = sample(img, quad, p.w, p.h, map, false), mask = cleanEdges(page, img, quad);
    return { ...page, mask, mmW: p.mmW, mmH: p.mmH, info };
  }
  return { detect, warp, filter, pathData, rows, ocrGray, features, deviation, sample, pageFormat };
})();
if (typeof module !== 'undefined') module.exports = Scan;
