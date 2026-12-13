// Annonces vocales d'une séance (liste datée de clips) + rendu en une seule piste WAV pour l'écran verrouillé (iPhone).
(function (global) {
  'use strict';

  function num(n) {
    n = Math.round(n);
    if (n < 0) n = 0;
    if (n <= 100) return ['n' + n];
    if (n < 200) return ['cent', 'n' + (n - 100)];
    if (n === 200) return ['n200'];
    return ['n' + Math.floor(n / 100), 'cent', 'n' + (n % 100)];
  }
  // minute, heure et seconde sont féminins : « une minute », pas « un minute ».
  const numF = (n) => (n === 1 ? ['une'] : num(n));
  function dur(sec) {
    sec = Math.round(sec);
    if (sec < 60) return numF(sec).concat([sec > 1 ? 'secondes' : 'seconde']);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    let out = [];
    if (h) out = out.concat(numF(h), [h > 1 ? 'heures' : 'heure']);
    if (m) out = out.concat(numF(m), h ? [] : [m > 1 ? 'minutes' : 'minute']);
    if (s && !h) out = out.concat(num(s));
    return out;
  }
  function pace(sec) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return num(m).concat([m > 1 ? 'minutes' : 'minute'], s ? num(s) : []);
  }

  function segClip(g) {
    const l = g.label || '';
    const map = [
      [/^Marche active/, 'k_walk_active'], [/^Marche (récup|tranquille)/, 'k_walk_rec'], [/^Course continue/, 'k_continuous'],
      [/^Course dynamique/, 'k_stride'], [/^Course$/, 'k_run'], [/^Footing (lent|très)/, 'k_footing_lent'], [/Trot|Récup trot|^Retour$/, 'k_trot'],
      [/Descente|Redescente/, 'k_descent'], [/^Légère montée/, 'k_hill_soft'], [/^Montée/, 'k_hill'], [/^Accélération/, 'k_accel'],
      [/^Plus vite/, 'k_plus_vite'], [/^Simulation/, 'k_simulation'], [/^Sortie moyenne/, 'k_medium'], [/^Sortie longue/, 'k_long'],
      [/^Récup active/, 'k_rest'], [/^Fin allure course/, 'k_race'],
    ];
    for (const [re, k] of map) if (re.test(l)) return k;
    return { warm: 'k_warm', cool: 'k_cool', walk: 'k_walk', run: 'k_run', easy: 'k_easy', stride: 'k_stride', rec: 'k_rec', tempo: 'k_tempo', fast: 'k_fast', hill: 'k_hill', race: 'k_race', test: 'k_test' }[g.k] || 'k_easy';
  }
  const SESSION_CLIP = { frac: 's_frac', endurance: 's_endurance', medium: 's_medium', long: 's_long', easy: 's_easy', test: 's_test', rest: 's_rest' };

  function targetClips(t) {
    const out = [];
    if (!t) return out;
    if (t.pace) out.push('allure', 'entre', ...pace(t.pace[0]), 'et', ...pace(t.pace[1]), 'au_kilo');
    else out.push('allure_libre');
    if (t.hr) out.push('freq_entre', ...num(t.hr[0]), 'et', ...num(t.hr[1]));
    else out.push('zone', ...num(t.zone[1]));
    out.push('effort', ...num(t.rpe[1]), 'sur_dix');
    return out;
  }

  const WORK = ['run', 'easy', 'stride', 'tempo', 'fast', 'hill', 'race', 'test'];

  // Construit la liste des annonces : [{ t, clips, kind: 'voice' }] et des bips [{ t, f, d }].
  function build(session, opts) {
    opts = opts || {};
    const segs = session.segments.map((g, i) => Object.assign({}, g, { d: g.d || g.est || 600, t: session.targets && session.targets[i], open: !g.d }));
    const voice = [], beeps = [];
    const sig = (g) => `${g.k}|${g.label}|${g.d}`;
    const counts = {};
    segs.forEach((g) => { if (WORK.includes(g.k)) counts[sig(g)] = (counts[sig(g)] || 0) + 1; });
    const seen = {};
    let T = 0, enc = 0;
    const encNext = () => 'enc' + ((enc++ % 8) + 1);
    segs.forEach((g, i) => {
      const clips = [];
      if (i === 0) clips.push(opts.named ? 'go_name' : 'go', ...(opts.test ? [] : [SESSION_CLIP[session.type] || 's_easy']));
      else beeps.push({ t: T, f: 1320, d: 0.45 });
      const key = sig(g);
      const total = counts[key] || 0;
      if (WORK.includes(g.k) && total > 1) {
        seen[key] = (seen[key] || 0) + 1;
        if (seen[key] === total) clips.push('derniere_rep');
        else clips.push('rep', ...num(seen[key]), 'sur', ...num(total));
      }
      clips.push(segClip(g));
      if (g.open) clips.push('arrivee_bouton');
      else clips.push('pendant', ...dur(g.d));
      const first = !seen[key] || seen[key] === 1;
      if (g.t && (first || g.d >= 120) && !(g.k === 'walk' && g.d < 120 && !first)) clips.push(...targetClips(g.t));
      if (g.k === 'stride' || g.k === 'fast') clips.push('ne_pas_sprinter');
      voice.push({ t: T + (i === 0 ? 0.3 : 0.6), clips });

      if (g.d >= 240) voice.push({ t: T + g.d / 2, clips: ['mi_parcours', ...(WORK.includes(g.k) ? [encNext()] : [])] });
      if (g.d >= 600) {
        for (let r = g.d - 300; r > 120; r -= 300) {
          const at = T + g.d - r;
          if (Math.abs(at - (T + g.d / 2)) > 45) voice.push({ t: at, clips: ['encore', ...dur(Math.round(r / 60) * 60), ...(g.t ? (g.t.hr ? ['freq_sous', ...num(g.t.hr[1])] : ['zone', ...num(g.t.zone[1])]) : [])] });
        }
      }
      if (g.d >= 120) voice.push({ t: T + g.d - 60, clips: ['plus_une_minute'] });
      const next = segs[i + 1];
      if (next && g.d >= 45) voice.push({ t: T + g.d - 13, clips: ['dans_10', segClip(next)] });
      if (next && g.d >= 8) for (let c = 3; c >= 1; c--) beeps.push({ t: T + g.d - c, f: 880, d: 0.15 });
      T += g.d;
    });
    beeps.push({ t: T, f: 1320, d: 0.8 });
    voice.push({ t: T + 1, clips: opts.test ? ['fin'] : [opts.named ? 'fin_name' : 'fin', 'note_app'] });
    voice.sort((a, b) => a.t - b.t);
    const bounds = [];
    let acc = 0;
    segs.forEach((g) => { bounds.push({ start: acc, end: acc + g.d, seg: g }); acc += g.d; });
    return { voice, beeps, total: T + 6, bounds };
  }

  function toText(clips, manifest) {
    return clips.map((k) => (manifest[k] ? manifest[k].text : '')).join(' ').replace(/\s+/g, ' ').trim();
  }

  // ---------- Rendu audio (WAV PCM 8 bits mono) ----------
  let manifestP = null;
  const decoded = {};
  function loadManifest(base) {
    if (!manifestP) manifestP = fetch((base || 'voice/') + 'manifest.json').then((r) => r.json());
    return manifestP;
  }
  async function loadClips(keys, rate, base, onProgress) {
    const manifest = await loadManifest(base);
    const Ctx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const ctx = new Ctx(1, 1, rate);
    const list = Array.from(new Set(keys)).filter((k) => manifest[k] && !decoded[rate + k]);
    let done = 0;
    await Promise.all(list.map(async (k) => {
      const buf = await fetch((base || 'voice/') + manifest[k].file).then((r) => r.arrayBuffer());
      const audio = await new Promise((res, rej) => {
        const p = ctx.decodeAudioData(buf, res, rej);
        if (p && p.then) p.then(res, rej);
      });
      decoded[rate + k] = audio.getChannelData(0).slice();
      done++;
      if (onProgress) onProgress(done / list.length);
    }));
    return manifest;
  }

  async function render(session, opts, onProgress) {
    opts = opts || {};
    const plan = build(session, opts);
    const rate = plan.total > 75 * 60 ? 8000 : 11025;
    const keys = plan.voice.flatMap((v) => v.clips);
    await loadClips(keys, rate, opts.base, (p) => onProgress && onProgress(p * 0.6));
    const N = Math.ceil(plan.total * rate);
    const mix = new Float32Array(N);
    for (const b of plan.beeps) {
      const s0 = Math.floor(b.t * rate), len = Math.floor(b.d * rate);
      for (let i = 0; i < len && s0 + i < N; i++) {
        const env = Math.min(1, i / 80, (len - i) / 200);
        mix[s0 + i] += 0.45 * env * Math.sin(2 * Math.PI * b.f * i / rate);
      }
    }
    let cursor = 0;
    for (const v of plan.voice) {
      let pos = Math.max(Math.floor(v.t * rate), cursor);
      for (const k of v.clips) {
        const c = decoded[rate + k];
        if (!c) continue;
        for (let i = 0; i < c.length && pos + i < N; i++) mix[pos + i] += c[i] * 0.95;
        pos += c.length + Math.floor(0.06 * rate);
      }
      cursor = pos + Math.floor(0.25 * rate);
    }
    if (onProgress) onProgress(0.8);
    const header = 44;
    const out = new Uint8Array(header + N);
    const dv = new DataView(out.buffer);
    const wstr = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
    wstr(0, 'RIFF'); dv.setUint32(4, 36 + N, true); wstr(8, 'WAVE'); wstr(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
    wstr(36, 'data'); dv.setUint32(40, N, true);
    for (let i = 0; i < N; i++) {
      const x = mix[i];
      out[header + i] = x === 0 ? 128 : Math.max(0, Math.min(255, Math.round(128 + x * 127)));
    }
    if (onProgress) onProgress(1);
    return { blob: new Blob([out], { type: 'audio/wav' }), plan, rate, bytes: out.length };
  }

  global.Cues = { build, render, toText, loadManifest, segClip, dur, num, pace };
})(typeof window !== 'undefined' ? window : globalThis);
