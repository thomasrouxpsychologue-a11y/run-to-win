// Petits graphiques SVG (hors ligne, sans bibliothèque), pensés pour un écran d'iPhone.
(function (global) {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (v) => (Math.round(v * 10) / 10).toString();

  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1, raw = span / (n || 4);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }
  // Réduit une série à ~max points (moyenne par paquet, trous conservés).
  function thin(x, y, max) {
    if (x.length <= max) return [x, y];
    const k = Math.ceil(x.length / max), X = [], Y = [];
    for (let i = 0; i < x.length; i += k) {
      const w = y.slice(i, i + k).filter((v) => v != null && isFinite(v));
      X.push(x[Math.min(x.length - 1, i + Math.floor(k / 2))]);
      Y.push(w.length ? w.reduce((a, b) => a + b, 0) / w.length : null);
    }
    return [X, Y];
  }

  // Courbes : series [{ y, color, width, dash, fill, dots, label }] sur un axe x commun.
  function line(o) {
    const W = o.w || 600, H = o.h || 150, L = o.left == null ? 38 : o.left, R = 8, T = o.strip ? 14 : 8, B = 20;
    const xs = o.x;
    const all = o.series.flatMap((s) => s.y).filter((v) => v != null && isFinite(v));
    if (!xs.length || !all.length) return `<div class="muted small">${esc(o.empty || 'Pas de données.')}</div>`;
    let lo = o.yMin != null ? o.yMin : Math.min(...all), hi = o.yMax != null ? o.yMax : Math.max(...all);
    if (o.bands) for (const b of o.bands) { if (o.yMin == null) lo = Math.min(lo, b.y0); if (o.yMax == null) hi = Math.max(hi, b.y1); }
    if (o.refs) for (const r of o.refs) { lo = Math.min(lo, r.y); hi = Math.max(hi, r.y); }
    if (hi - lo < (o.minSpan || 1e-9)) { const m = (hi + lo) / 2, h = (o.minSpan || 1) / 2; lo = m - h; hi = m + h; }
    const pad = (hi - lo) * 0.06; lo -= o.yMin != null ? 0 : pad; hi += o.yMax != null ? 0 : pad;
    const x0 = o.xMin != null ? o.xMin : Math.min(...xs), x1 = o.xMax != null ? o.xMax : Math.max(...xs);
    const X = (v) => L + (W - L - R) * (v - x0) / ((x1 - x0) || 1);
    const Y = (v) => (o.invert ? T + (H - T - B) * (v - lo) / (hi - lo) : H - B - (H - T - B) * (v - lo) / (hi - lo));
    const clampY = (v) => Math.max(T, Math.min(H - B, Y(v)));
    let g = '';
    if (o.bands) for (const b of o.bands) g += `<rect x="${L}" width="${W - L - R}" y="${Math.min(clampY(b.y0), clampY(b.y1)).toFixed(1)}" height="${Math.abs(clampY(b.y1) - clampY(b.y0)).toFixed(1)}" fill="${b.color}" opacity="${b.op || 0.14}"/>${b.label ? `<text x="${W - R - 2}" y="${(Math.min(clampY(b.y0), clampY(b.y1)) + 10).toFixed(1)}" font-size="9" text-anchor="end" fill="${b.color}" opacity=".9">${esc(b.label)}</text>` : ''}`;
    for (const v of (o.yTicks || niceTicks(lo, hi, 4))) {
      if (v < lo || v > hi) continue;
      g += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="currentColor" opacity=".08"/><text x="${L - 4}" y="${(Y(v) + 3).toFixed(1)}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${esc((o.yFmt || f1)(v))}</text>`;
    }
    for (const v of (o.xTicks || niceTicks(x0, x1, 5))) {
      if (v < x0 || v > x1) continue;
      g += `<text x="${X(v).toFixed(1)}" y="${H - 5}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${esc((o.xFmt || f1)(v))}</text>`;
    }
    if (o.strip) for (const s of o.strip) g += `<rect x="${X(s.x0).toFixed(1)}" width="${Math.max(0.8, X(s.x1) - X(s.x0)).toFixed(1)}" y="2" height="8" fill="${s.color}"/>`;
    if (o.refs) for (const r of o.refs) g += `<line x1="${L}" x2="${W - R}" y1="${Y(r.y).toFixed(1)}" y2="${Y(r.y).toFixed(1)}" stroke="${r.color}" stroke-width="1.5" stroke-dasharray="5 4"/>${r.label ? `<text x="${L + 4}" y="${(Y(r.y) - 4).toFixed(1)}" font-size="10" fill="${r.color}">${esc(r.label)}</text>` : ''}`;
    for (const s of o.series) {
      const [tx, ty] = thin(xs, s.y, o.maxPts || 300);
      let d = '', pen = false;
      const pts = [];
      tx.forEach((xv, i) => {
        const v = ty[i];
        if (v == null || !isFinite(v)) { pen = false; return; }
        const px = X(xv).toFixed(1), py = clampY(v).toFixed(1);
        d += `${pen ? 'L' : 'M'}${px},${py}`; pen = true; pts.push([px, py]);
      });
      if (s.fill && pts.length) g += `<path d="${d}L${pts[pts.length - 1][0]},${H - B}L${pts[0][0]},${H - B}Z" fill="${s.color}" opacity=".18"/>`;
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 1.8}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linejoin="round"/>`;
      if (s.dots) g += pts.map(([px, py]) => `<circle cx="${px}" cy="${py}" r="${s.r || 3}" fill="${s.color}"/>`).join('');
    }
    const legend = o.series.filter((s) => s.label).map((s) => `<span><span class="dot" style="background:${s.color}"></span>${esc(s.label)}</span>`).join('');
    return `<svg class="chart fit" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'graphique')}">${g}</svg>${legend ? `<div class="legend">${legend}</div>` : ''}`;
  }

  // Barres empilées : groups [{ label, parts: [{ v, color }] }], courbe optionnelle par-dessus (axe à droite).
  function bars(o) {
    const W = o.w || 600, H = o.h || 160, L = 38, R = o.line ? 34 : 8, T = 10, B = 22;
    const gs = o.groups;
    if (!gs.length) return `<div class="muted small">${esc(o.empty || 'Pas de données.')}</div>`;
    const max = Math.max(o.minMax || 1e-9, ...gs.map((g) => g.parts.reduce((a, p) => a + (p.v || 0), 0)));
    const bw = (W - L - R) / gs.length;
    const Y = (v) => H - B - (H - T - B) * v / max;
    let s = '';
    for (const v of niceTicks(0, max, 4)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="currentColor" opacity=".08"/><text x="${L - 4}" y="${(Y(v) + 3).toFixed(1)}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${esc((o.yFmt || f1)(v))}</text>`;
    const every = Math.ceil(gs.length / (o.maxLabels || 8));
    gs.forEach((g, i) => {
      let acc = 0;
      const x = L + i * bw + bw * 0.15, w = bw * 0.7;
      for (const p of g.parts) {
        if (!p.v) continue;
        s += `<rect x="${x.toFixed(1)}" width="${w.toFixed(1)}" y="${Y(acc + p.v).toFixed(1)}" height="${(Y(acc) - Y(acc + p.v)).toFixed(1)}" fill="${p.color}" rx="1.5"/>`;
        acc += p.v;
      }
      if (i % every === 0 || i === gs.length - 1) s += `<text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" font-size="9.5" text-anchor="middle" fill="currentColor" opacity=".6">${esc(g.label)}</text>`;
    });
    if (o.line) {
      const lv = o.line.values, lmax = Math.max(o.line.max || 0, ...lv.filter((v) => v != null));
      const Y2 = (v) => H - B - (H - T - B) * v / (lmax || 1);
      let d = '', pen = false;
      lv.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${(L + i * bw + bw / 2).toFixed(1)},${Y2(v).toFixed(1)}`; pen = true; });
      if (o.line.ref != null) s += `<line x1="${L}" x2="${W - R}" y1="${Y2(o.line.ref).toFixed(1)}" y2="${Y2(o.line.ref).toFixed(1)}" stroke="${o.line.color}" stroke-dasharray="4 4" opacity=".6"/><text x="${W - R + 3}" y="${(Y2(o.line.ref) + 3).toFixed(1)}" font-size="10" fill="${o.line.color}">${esc(o.line.fmt(o.line.ref))}</text>`;
      s += `<path d="${d}" fill="none" stroke="${o.line.color}" stroke-width="2"/>`;
      lv.forEach((v, i) => { if (v != null) s += `<circle cx="${(L + i * bw + bw / 2).toFixed(1)}" cy="${Y2(v).toFixed(1)}" r="2.5" fill="${o.line.color}"/>`; });
    }
    const legend = (o.legend || []).map(([c, l]) => `<span><span class="dot" style="background:${c}"></span>${esc(l)}</span>`).join('');
    return `<svg class="chart fit" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || 'barres')}">${s}</svg>${legend ? `<div class="legend">${legend}</div>` : ''}`;
  }

  // Barres horizontales (temps par zone, etc.) en HTML.
  function hbars(rows) {
    const max = Math.max(1e-9, ...rows.map((r) => r.v || 0));
    return rows.map((r) => `<div class="row small" style="gap:6px;margin:3px 0"><span style="width:${r.w || 34}px">${esc(r.label)}</span><div class="grow" style="height:12px;border-radius:4px;background:var(--line);overflow:hidden"><i style="display:block;height:100%;width:${(100 * (r.v || 0) / max).toFixed(1)}%;background:${r.color}"></i></div><span style="min-width:72px;text-align:right">${esc(r.txt)}</span></div>`).join('');
  }

  global.Charts = { line, bars, hbars, niceTicks, thin };
})(typeof window !== 'undefined' ? window : globalThis);
