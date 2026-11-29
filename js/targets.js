// Cibles par segment : allure, zone cardio, RPE. Calculées depuis le niveau estimé (courbe de progression,
// tests et adaptations) et les objectifs de course.
(function (global) {
  'use strict';
  const P = global.Plan;

  function age(profile, onDate) {
    if (!profile || !profile.dob) return null;
    const b = P.parseDate(profile.dob), d = onDate ? P.parseDate(onDate) : new Date();
    let a = d.getFullYear() - b.getFullYear();
    if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--;
    return a;
  }
  function hrMax(profile) {
    if (profile && Number(profile.hrMax) > 100) return Number(profile.hrMax);
    const a = age(profile);
    return a ? 220 - a : null;
  }
  // Zones en % FCmax, ou Karvonen (% de réserve) si la FC de repos est connue.
  const ZONE_PCT = [[0.50, 0.60], [0.60, 0.70], [0.70, 0.80], [0.80, 0.90], [0.90, 1.00]];
  function zones(profile) {
    const max = hrMax(profile);
    if (!max) return null;
    const rest = Number(profile.hrRest) > 30 ? Number(profile.hrRest) : null;
    return ZONE_PCT.map(([a, b], i) => ({
      z: i + 1,
      lo: Math.round(rest ? rest + a * (max - rest) : a * max),
      hi: Math.round(rest ? rest + b * (max - rest) : b * max),
    }));
  }
  function bmi(profile) {
    const w = Number(profile && profile.weight), h = Number(profile && profile.height) / 100;
    return w > 0 && h > 0 ? w / (h * h) : null;
  }

  // Temps de course servant aux allures « course » : l'objectif s'il reste plausible (≥ 30 %), sinon le pronostic.
  function racePlan(block) {
    const a = block.assessment, race = block.race;
    const useGoal = a.prob >= 0.3 && !!a.goal && (a.type === 'time' || a.type === 'pace' || !a.type);
    const time = useGoal ? a.goal : a.predicted;
    return { goal: a.goal, predicted: a.predicted, time, useGoal, flatPace: time / P.kmEffort(race.distance, race.dplus), avgPace: time / race.distance };
  }

  // Multiplicateurs de l'allure 10 km [rapide, lent] ; zones [min, max] ; RPE [min, max].
  const SPEC = {
    warm: { pace: [1.38, 1.60], z: [1, 2], rpe: [2, 3] },
    cool: { pace: [1.40, 1.65], z: [1, 2], rpe: [2, 3] },
    walk: { pace: null, z: [1, 2], rpe: [2, 3] },
    run: { pace: [1.30, 1.50], z: [2, 2], rpe: [3, 4] },
    easy: { pace: [1.25, 1.40], z: [2, 2], rpe: [3, 4] },
    medium: { pace: [1.17, 1.27], z: [2, 3], rpe: [4, 5] },
    stride: { pace: [1.05, 1.15], z: [3, 4], rpe: [6, 7] },
    strideSoft: { pace: [1.15, 1.28], z: [3, 3], rpe: [5, 6] },
    rec: { pace: [1.45, 1.80], z: [1, 2], rpe: [2, 3] },
    tempo: { pace: [1.03, 1.08], z: [4, 4], rpe: [7, 7] },
    fast: { pace: [0.90, 0.96], z: [4, 5], rpe: [8, 9] },
    hill: { pace: null, z: [3, 4], rpe: [7, 8] },
    hillSoft: { pace: null, z: [3, 3], rpe: [5, 6] },
    race: { pace: null, z: [3, 4], rpe: [6, 7] },
    test: { pace: null, z: [4, 5], rpe: [9, 9] },
  };

  function segSpec(seg, sess) {
    if (seg.k === 'walk' && sess.type === 'rest' && /Footing/.test(seg.label)) return SPEC.rec;
    if (seg.k === 'easy' && sess.type === 'medium') return SPEC.medium;
    if (seg.k === 'stride' && (sess.level !== undefined || /dynamique/i.test(seg.label))) return SPEC.strideSoft;
    if (seg.k === 'hill' && sess.level !== undefined) return SPEC.hillSoft;
    if ((seg.k === 'warm' || seg.k === 'cool') && /Marche/.test(seg.label)) return SPEC.walk;
    return SPEC[seg.k] || SPEC.easy;
  }

  function annotate(season, profile) {
    const zs = zones(profile);
    const races = {};
    for (const b of season.blocks) races[b.race.id] = racePlan(b);
    for (const w of season.weeks) {
      for (const s of w.sessions) {
        const p10 = s.T10 / 10;
        const rp = races[s.block];
        s.targets = s.segments.map((g) => {
          const sp = segSpec(g, s);
          const t = { rpe: sp.rpe.slice(), zone: sp.z.slice() };
          if (sp.pace) t.pace = [Math.round(p10 * sp.pace[0] / 5) * 5, Math.round(p10 * sp.pace[1] / 5) * 5];
          if (g.k === 'race' && rp) t.pace = [Math.round(rp.flatPace * 0.98 / 5) * 5, Math.round(rp.flatPace * 1.02 / 5) * 5];
          if (g.k === 'test' && s.testKm) {
            const est = P.riegel(p10 * 10, 10, s.testKm);
            t.pace = [Math.round(est / s.testKm * 0.97), Math.round(est / s.testKm * 1.03)];
            t.estSec = Math.round(est);
          }
          if (zs) { t.hr = [zs[t.zone[0] - 1].lo, zs[t.zone[1] - 1].hi]; }
          return t;
        });
        // Segments ouverts (test, simulation) : durée estimée pour le guidage audio.
        s.segments.forEach((g, i) => {
          if (!g.d) {
            const t = s.targets[i];
            const km = s.testKm || (parseFloat((g.label.match(/(\d+(?:[.,]\d+)?) km/) || [])[1]) || 10);
            g.est = t.estSec || Math.round(((t.pace ? (t.pace[0] + t.pace[1]) / 2 : p10) * km));
          }
        });
        s.estDur = s.segments.reduce((a, g) => a + (g.d || g.est || 0), 0);
        const main = mainTarget(s);
        s.summary = main;
        if (s.raceDay && rp) {
          s.raceTargets = rp;
        }
      }
    }
    return season;
  }

  // Cible principale (segment le plus représentatif) pour l'affichage compact.
  function mainTarget(s) {
    const order = ['test', 'race', 'fast', 'tempo', 'hill', 'stride', 'run', 'easy'];
    for (const k of order) {
      const i = s.segments.findIndex((g) => g.k === k);
      if (i >= 0) return Object.assign({ k, label: s.segments[i].label }, s.targets[i]);
    }
    return s.targets[0] ? Object.assign({ k: s.segments[0].k, label: s.segments[0].label }, s.targets[0]) : null;
  }

  function fmtPace(sec) {
    if (!sec || !isFinite(sec)) return '–';
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return s === 60 ? `${m + 1}'00` : `${m}'${String(s).padStart(2, '0')}`;
  }
  function describe(t) {
    if (!t) return '';
    const parts = [];
    if (t.pace) parts.push(`${fmtPace(t.pace[0])}–${fmtPace(t.pace[1])}/km`);
    parts.push(t.zone[0] === t.zone[1] ? `Z${t.zone[0]}` : `Z${t.zone[0]}-${t.zone[1]}`);
    if (t.hr) parts.push(`${t.hr[0]}-${t.hr[1]} bpm`);
    parts.push(`RPE ${t.rpe[0] === t.rpe[1] ? t.rpe[0] : t.rpe.join('-')}`);
    return parts.join(' · ');
  }

  // Calories : course ≈ 1 kcal/kg/km ; sinon MET × kg × h.
  const MET = { walk: 4.3, warm: 4.3, cool: 4.3, rec: 5, run: 7.5, easy: 8.5, stride: 10, tempo: 11, fast: 12.5, hill: 11, race: 11, test: 12 };
  function kcal(session, weight, distanceM) {
    const kg = Number(weight) || 75;
    if (distanceM) return Math.round(kg * distanceM / 1000 * 1.0);
    return Math.round(session.segments.reduce((a, g) => a + (MET[g.k] || 8) * kg * (g.d || g.est || 0) / 3600, 0));
  }

  global.Targets = { age, hrMax, zones, bmi, racePlan, annotate, describe, fmtPace, kcal, mainTarget, SPEC };
})(typeof window !== 'undefined' ? window : globalThis);
