// Analyse des séances importées (fichier de la montre) : calculs purs, sans effet sur le moteur ni le plan.
// Trace compacte : grille régulière de dt secondes, distance (m), FC, altitude (m), cadence (pas/min).
(function (global) {
  'use strict';

  const RUN_CAD = 140; // pas/min : au-dessus on court, en dessous on marche
  const RUN_SPEED = 1.94; // m/s (7 km/h) quand la cadence manque
  const MIN_SEG = 6; // s : un changement plus court est du bruit

  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const median = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

  // Échantillons irréguliers -> grille régulière (interpolation linéaire distance/altitude, valeur la plus proche FC/cadence).
  function resample(samples, dtWanted) {
    const pts = (samples || []).filter((x) => x && isFinite(x.s)).sort((a, b) => a.s - b.s);
    if (pts.length < 2) return null;
    const dur = pts[pts.length - 1].s - pts[0].s;
    if (dur < 10) return null;
    const dt = dtWanted || Math.max(2, Math.ceil(dur / 1200));
    const n = Math.floor(dur / dt) + 1;
    const out = { v: 1, dt, n, d: [], hr: [], alt: [], cad: [] };
    const has = { d: pts.some((p) => p.dist != null), hr: pts.some((p) => p.hr), alt: pts.some((p) => p.alt != null), cad: pts.some((p) => p.cad) };
    let j = 0;
    const lin = (key, a, b, f) => (a[key] == null ? b[key] : b[key] == null ? a[key] : a[key] + (b[key] - a[key]) * f);
    for (let i = 0; i < n; i++) {
      const s = pts[0].s + i * dt;
      while (j < pts.length - 2 && pts[j + 1].s <= s) j++;
      const a = pts[j], b = pts[j + 1];
      const f = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
      const near = f < 0.5 ? a : b;
      out.d.push(has.d ? Math.round(lin('dist', a, b, f) || 0) : null);
      out.hr.push(has.hr ? (near.hr || a.hr || b.hr || null) : null);
      out.alt.push(has.alt ? (lin('alt', a, b, f) == null ? null : Math.round(lin('alt', a, b, f) * 10) / 10) : null);
      out.cad.push(has.cad ? (near.cad || null) : null);
    }
    if (!has.hr) out.hr = null;
    if (!has.alt) out.alt = null;
    if (!has.cad) out.cad = null;
    else {
      // Certaines montres donnent la cadence d'un seul pied : on double.
      const med = median(out.cad.filter(Boolean));
      if (med && med < 100) out.cad = out.cad.map((c) => (c ? Math.round(c * 2) : null));
    }
    if (!has.d) out.d = null;
    return out;
  }

  // Vitesse (m/s) lissée sur ±w secondes.
  function speeds(tr, win) {
    if (!tr || !tr.d) return null;
    const k = Math.max(1, Math.round((win || 6) / tr.dt));
    return tr.d.map((_, i) => {
      const a = Math.max(0, i - k), b = Math.min(tr.n - 1, i + k);
      return b > a ? (tr.d[b] - tr.d[a]) / ((b - a) * tr.dt) : 0;
    });
  }
  function smooth(arr, k) {
    if (!arr) return null;
    return arr.map((_, i) => {
      const w = arr.slice(Math.max(0, i - k), i + k + 1).filter((x) => x != null);
      return w.length ? mean(w) : null;
    });
  }

  // Course / marche : cadence si disponible, sinon vitesse. Segments [{ k: 'run'|'walk', start, end }] en secondes.
  function runWalk(tr) {
    if (!tr) return [];
    const v = speeds(tr, 6);
    const cad = tr.cad ? smooth(tr.cad, Math.max(1, Math.round(4 / tr.dt))) : null;
    const isRun = (i) => (cad && cad[i] != null ? cad[i] >= RUN_CAD && (!v || v[i] > 1.2) : v ? v[i] >= RUN_SPEED : false);
    const segs = [];
    for (let i = 0; i < tr.n; i++) {
      const k = isRun(i) ? 'run' : 'walk';
      const last = segs[segs.length - 1];
      if (last && last.k === k) last.end = (i + 1) * tr.dt;
      else segs.push({ k, start: i * tr.dt, end: (i + 1) * tr.dt });
    }
    // Fusion des segments trop courts dans le précédent.
    const out = [];
    for (const s of segs) {
      const last = out[out.length - 1];
      if (last && (s.end - s.start < MIN_SEG || last.k === s.k)) { last.end = s.end; continue; }
      out.push(Object.assign({}, s));
    }
    for (let i = 1; i < out.length; i++) if (out[i].k === out[i - 1].k) { out[i - 1].end = out[i].end; out.splice(i, 1); i--; }
    if (out.length > 1 && out[0].end - out[0].start < MIN_SEG) { out[1].start = 0; out.shift(); }
    return out;
  }
  function longestRun(segs) {
    return Math.max(0, ...segs.filter((s) => s.k === 'run').map((s) => s.end - s.start));
  }

  // D+ avec hystérésis (le bruit d'altitude ne s'additionne pas).
  function climb(alts, from, to, hyst) {
    if (!alts) return null;
    const h = hyst == null ? 2 : hyst;
    let up = 0, ref = null;
    for (let i = from || 0; i < (to == null ? alts.length : to); i++) {
      const a = alts[i];
      if (a == null) continue;
      if (ref == null) { ref = a; continue; }
      if (a - ref >= h) { up += a - ref; ref = a; } else if (ref - a >= h) ref = a;
    }
    return Math.round(up);
  }

  // Temps par km : allure, FC moyenne, D+. Le dernier bout (< 1 km) est inclus s'il fait au moins 100 m.
  function splits(tr) {
    if (!tr || !tr.d) return [];
    const out = [];
    const total = tr.d[tr.n - 1];
    const timeAt = (m) => {
      for (let i = 1; i < tr.n; i++) if (tr.d[i] >= m) { const f = (m - tr.d[i - 1]) / Math.max(1e-9, tr.d[i] - tr.d[i - 1]); return (i - 1 + f) * tr.dt; }
      return (tr.n - 1) * tr.dt;
    };
    let prevT = 0, prevI = 0;
    for (let km = 1; km * 1000 <= total + 1e-6 || (km - 1) * 1000 + 100 <= total; km++) {
      const m = Math.min(km * 1000, total);
      const t = timeAt(m), len = m - (km - 1) * 1000;
      const i2 = Math.min(tr.n, Math.ceil(t / tr.dt) + 1);
      const hrs = tr.hr ? tr.hr.slice(prevI, i2).filter(Boolean) : [];
      out.push({ km, len: Math.round(len), sec: Math.round(t - prevT), pace: len > 0 ? (t - prevT) / (len / 1000) : null, hr: hrs.length ? Math.round(mean(hrs)) : null, dplus: climb(tr.alt, prevI, i2) });
      prevT = t; prevI = Math.max(0, i2 - 1);
      if (m >= total) break;
    }
    return out;
  }

  // Temps (s) dans chaque zone ; en dessous de Z1 compte en Z1, au-dessus de Z5 en Z5.
  function zoneTime(tr, zones) {
    if (!tr || !tr.hr || !zones) return null;
    const t = zones.map(() => 0);
    for (const h of tr.hr) {
      if (!h) continue;
      let z = zones.findIndex((x) => h <= x.hi);
      if (z < 0) z = zones.length - 1;
      t[z] += tr.dt;
    }
    return t;
  }

  // Dérive cardiaque (découplage allure/FC) : efficacité (vitesse / FC) de la 1re moitié vs la 2e, sur le temps couru.
  function drift(tr, segs) {
    if (!tr || !tr.hr || !tr.d) return { value: null, why: 'Il faut la FC et la distance.' };
    const v = speeds(tr, 10);
    const runIdx = [];
    const inRun = (i) => segs.some((s) => s.k === 'run' && i * tr.dt >= s.start && i * tr.dt < s.end);
    for (let i = 0; i < tr.n; i++) if (tr.hr[i] && v[i] > 0.5 && inRun(i)) runIdx.push(i);
    if (runIdx.length * tr.dt < 600) return { value: null, why: 'Moins de 10 min de course dans la séance : la dérive n\'est pas mesurable.' };
    const half = Math.floor(runIdx.length / 2);
    const ef = (idx) => mean(idx.map((i) => v[i])) / mean(idx.map((i) => tr.hr[i]));
    const a = runIdx.slice(0, half), b = runIdx.slice(half);
    const e1 = ef(a), e2 = ef(b);
    const value = Math.round((e1 - e2) / e1 * 1000) / 10;
    return { value, hr1: Math.round(mean(a.map((i) => tr.hr[i]))), hr2: Math.round(mean(b.map((i) => tr.hr[i]))), pace1: 1000 / mean(a.map((i) => v[i])), pace2: 1000 / mean(b.map((i) => v[i])) };
  }

  // Prévu / réalisé pour chaque segment de la séance (alignement par le temps depuis le début).
  function plannedVsActual(tr, plan) {
    if (!tr || !plan || !plan.length) return [];
    let T = 0;
    return plan.map((g) => {
      const d = g.d || g.est || 0;
      const i0 = Math.floor(T / tr.dt), i1 = Math.min(tr.n - 1, Math.floor((T + d) / tr.dt));
      T += d;
      const row = { k: g.k, label: g.label, d, tp: g.tp || null, thr: g.thr || null, pace: null, hr: null };
      if (i1 - i0 < 1) return row;
      if (tr.d) { const dist = tr.d[i1] - tr.d[i0]; if (dist > 20) row.pace = (i1 - i0) * tr.dt / (dist / 1000); }
      if (tr.hr) { const h = tr.hr.slice(i0, i1).filter(Boolean); if (h.length) row.hr = Math.round(mean(h)); }
      return row;
    });
  }

  // Résumé compact stocké avec le résultat, pour les courbes de tendance.
  function summary(tr, zones, plan) {
    const segs = runWalk(tr);
    const runSec = segs.filter((s) => s.k === 'run').reduce((a, s) => a + s.end - s.start, 0);
    const dur = (tr.n - 1) * tr.dt;
    const v = tr.d ? speeds(tr, 10) : null;
    const runHR = [], runV = [];
    if (tr.hr && v) for (let i = 0; i < tr.n; i++) if (tr.hr[i] && v[i] > 0.5 && segs.some((s) => s.k === 'run' && i * tr.dt >= s.start && i * tr.dt < s.end)) { runHR.push(tr.hr[i]); runV.push(v[i]); }
    const hrs = tr.hr ? tr.hr.filter(Boolean) : [];
    const dr = drift(tr, segs);
    const cads = tr.cad ? tr.cad.filter(Boolean) : [];
    return {
      v: 1, dur: Math.round(dur), dist: tr.d ? tr.d[tr.n - 1] : null,
      runSec: Math.round(runSec), walkSec: Math.round(dur - runSec), maxRun: Math.round(longestRun(segs)), nRuns: segs.filter((s) => s.k === 'run').length,
      avgHR: hrs.length ? Math.round(mean(hrs)) : null, maxHR: hrs.length ? Math.max(...hrs) : null,
      zones: zoneTime(tr, zones), dplus: climb(tr.alt),
      ef: runHR.length * tr.dt >= 120 ? Math.round(mean(runV) * 60 / mean(runHR) * 1000) / 1000 : null, // m/min par bpm, sur le temps couru
      drift: dr.value, cad: cads.length ? Math.round(mean(cads)) : null,
      pva: plan ? plannedVsActual(tr, plan).map((r) => ({ k: r.k, d: r.d, pace: r.pace ? Math.round(r.pace) : null, hr: r.hr })) : null,
    };
  }

  global.Analysis = { resample, speeds, smooth, runWalk, longestRun, climb, splits, zoneTime, drift, plannedVsActual, summary, RUN_CAD, RUN_SPEED };
})(typeof window !== 'undefined' ? window : globalThis);
