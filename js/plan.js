// Bibliothèque de séances, utilitaires de dates/formatage et placement sur les jours d'entraînement.
// La progression elle-même est décidée par engine.js à partir des résultats réels.
(function (global) {
  'use strict';

  const DAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
  const DAY_SHORT = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  function parseDate(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }
  function iso(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  function addDays(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }
  function mondayOf(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return addDays(x, -((x.getDay() + 6) % 7));
  }
  function daysBetween(a, b) {
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  }
  const r5 = (x) => Math.max(5, Math.round(x / 5) * 5);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  function fmtShort(sec) {
    if (sec < 60) return `${sec} s`;
    const m = Math.floor(sec / 60), s = sec % 60;
    return s ? `${m} min ${String(s).padStart(2, '0')}` : `${m} min`;
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  }
  function fmtHM(min) {
    min = Math.round(min);
    const h = Math.floor(min / 60), m = min % 60;
    return h ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
  }
  function fmtGoal(sec) {
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return `${h}:${p(m)}:${p(s)}`;
  }
  function fmtDate(s, withYear) {
    const d = typeof s === 'string' ? parseDate(s) : s;
    return `${d.getDate()} ${MONTHS[d.getMonth()]}${withYear ? ' ' + d.getFullYear() : ''}`;
  }
  function parseTime(str) {
    if (!str) return NaN;
    const parts = String(str).trim().replace(/h/i, ':').split(':').map((x) => x.trim()).filter((x) => x !== '');
    if (!parts.length || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return NaN;
    return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  }

  const KINDS = {
    warm: { label: 'Échauffement', color: '#64748b' },
    cool: { label: 'Retour au calme', color: '#64748b' },
    walk: { label: 'Marche', color: '#2563eb' },
    run: { label: 'Course', color: '#16a34a' },
    easy: { label: 'Footing', color: '#0d9488' },
    stride: { label: 'Course dynamique', color: '#ea580c' },
    rec: { label: 'Récup', color: '#2563eb' },
    tempo: { label: 'Seuil', color: '#d97706' },
    fast: { label: 'Rapide', color: '#dc2626' },
    hill: { label: 'Côte', color: '#b45309' },
    race: { label: 'Allure course', color: '#c2410c' },
    test: { label: 'Test', color: '#7c3aed' },
  };
  const TYPES = {
    frac: { label: 'Fractionné', color: '#ea580c' },
    endurance: { label: 'Endurance', color: '#16a34a' },
    medium: { label: 'Sortie moyenne', color: '#0d9488' },
    long: { label: 'Sortie longue', color: '#2563eb' },
    easy: { label: 'Footing', color: '#14b8a6' },
    rest: { label: 'Repos actif', color: '#94a3b8' },
    test: { label: 'Test', color: '#7c3aed' },
    race: { label: 'Course', color: '#dc2626' },
  };
  const PHASES = {
    'Fondations': '#22c55e', 'Récupération': '#94a3b8', 'Base': '#14b8a6', 'Développement': '#f59e0b',
    'Spécifique': '#f97316', 'Affûtage': '#a855f7', 'Course': '#dc2626',
  };

  const seg = (k, d, label) => ({ k, d: Math.round(d), label: label || KINDS[k].label });
  const min = (x) => x * 60;
  function reps(n, a, b) {
    const out = [];
    for (let i = 0; i < n; i++) { out.push(a); if (b && i < n - 1) out.push(b); }
    return out;
  }
  function session(type, title, desc, segments, extra) {
    const dur = segments.reduce((a, s) => a + (s.d || 0), 0);
    return Object.assign({ type, title, desc, segments, dur, hard: ['frac', 'long', 'test', 'race'].includes(type) }, extra || {});
  }

  // ---------- Séances ----------
  // Progression de l'endurance débutant : la durée de course continue s'allonge jusqu'à 30 min.
  const ENDURANCE = [
    { r: 20, w: 100, n: 8 }, { r: 30, w: 90, n: 8 }, { r: 45, w: 90, n: 8 }, { r: 60, w: 90, n: 8 },
    { r: 90, w: 90, n: 7 }, { r: 120, w: 60, n: 7 }, { r: 180, w: 60, n: 6 }, { r: 240, w: 60, n: 5 },
    { r: 300, w: 60, n: 4 }, { r: 480, w: 60, n: 3 }, { r: 600, w: 60, n: 3 }, { r: 720, w: 60, n: 2 },
    { r: 900, w: 60, n: 2 }, { cont: 20 }, { cont: 25 }, { cont: 30 },
  ];
  // Fractionné doux débutant : efforts courts, récupération marchée généreuse.
  const SOFT_FRAC = [
    [15, 105, 6], [15, 105, 7], [20, 100, 7], [20, 100, 8], [20, 100, 8], [25, 95, 8], [25, 95, 8], [30, 90, 8],
    [30, 90, 8], [30, 90, 8], [40, 90, 8], [40, 90, 8], [45, 90, 8], [45, 90, 8], [60, 90, 8], [60, 90, 8],
  ];
  const MILESTONES = [20, 30, 45, 60, 120, 180, 300, 480, 600, 900, 1200, 1800];

  function enduranceSession(level, f) {
    const p = ENDURANCE[clamp(level, 0, ENDURANCE.length - 1)];
    if (p.cont) {
      const m = p.cont;
      return session('endurance', `Endurance : ${m} min de course continue`,
        `5 min de marche active puis ${m} min de course très lente sans t'arrêter. Si tu dois marcher, marche 1 min et repars : ce n'est pas un échec.`,
        [seg('warm', min(5), 'Marche active'), seg('run', min(m), 'Course continue'), seg('cool', min(5), 'Marche tranquille')], { level });
    }
    const n = Math.max(2, Math.round(p.n * (f || 1)));
    return session('endurance', `Endurance : ${fmtShort(p.r)} course / ${fmtShort(p.w)} marche × ${n}`,
      `5 min de marche active, puis ${n} × (${fmtShort(p.r)} de course très lente + ${fmtShort(p.w)} de marche), 5 min de marche. ` +
      (level === 0 ? "Si 20 s c'est déjà dur, fais 15 s. À cette étape, plus lent c'est mieux." : 'Course en aisance respiratoire : tu dois pouvoir parler.'),
      [seg('warm', min(5), 'Marche active')].concat(reps(n, seg('run', p.r), seg('walk', p.w))).concat([seg('cool', min(5), 'Marche tranquille')]), { level });
  }
  function softFrac(level, variant, f) {
    const [e, w, n0] = SOFT_FRAC[clamp(level, 0, SOFT_FRAC.length - 1)];
    const n = Math.max(3, Math.round(n0 * (f || 1)));
    const hill = variant === 2 && level >= 4;
    const k = hill ? 'hill' : 'stride';
    const label = hill ? 'Légère montée' : 'Course dynamique';
    const title = hill ? `Fractionné doux en côte ${n} × ${fmtShort(e)}` : `Fractionné doux ${n} × ${fmtShort(e)}`;
    const desc = `5 min de marche active, puis ${n} × (${fmtShort(e)} de course ${hill ? 'en légère montée' : 'un peu plus rythmée'} + ${fmtShort(w)} de marche${hill ? ' en redescendant' : ''}), 5 min de marche. ` +
      'Intensité 6/10 maximum : dynamique mais jamais un sprint. Le but est de solliciter le cœur sans casser les jambes.';
    return session('frac', title, desc,
      [seg('warm', min(5), 'Marche active')].concat(reps(n, seg(k, e, label), seg('walk', w, 'Marche récup'))).concat([seg('cool', min(5), 'Marche tranquille')]), { level });
  }
  function easyRun(m, strides, label) {
    let segs = [seg('easy', min(m), 'Footing facile')];
    let desc = `${m} min de footing en aisance respiratoire (tu peux tenir une conversation).`;
    if (strides) {
      segs = [seg('easy', min(m - 5), 'Footing facile')]
        .concat(reps(strides, seg('stride', 20, 'Accélération'), seg('rec', 70, 'Trot')))
        .concat([seg('cool', 180, 'Footing très lent')]);
      desc += ` Termine par ${strides} accélérations progressives de 20 s (pas un sprint), récup 1 min 10.`;
    }
    return session('easy', label || `Footing ${m} min${strides ? ' + accélérations' : ''}`, desc, segs);
  }
  function mediumRun(m) {
    return session('medium', `Sortie moyenne ${fmtHM(m)}`, `${fmtHM(m)} à allure facile à modérée, régulière. Ni trop lent ni appuyé : 5/10.`,
      [seg('easy', min(m), 'Sortie moyenne')]);
  }
  function restSession(beginner) {
    return session('rest', beginner ? 'Repos ou marche 20-30 min' : 'Repos ou footing très léger 20 min',
      'Séance remplacée par du repos actif. Si la douleur persiste plus de quelques jours ou augmente, consulte un médecin ou un kiné avant de reprendre.',
      [seg('walk', min(beginner ? 20 : 20), beginner ? 'Marche tranquille' : 'Footing très léger')]);
  }
  function quality(title, desc, main) {
    const segs = [seg('warm', min(15), 'Échauffement')].concat(main).concat([seg('cool', min(10), 'Retour au calme')]);
    return session('frac', title, `15 min de footing d'échauffement. ${desc} 10 min de retour au calme.`, segs);
  }
  function longRun(m, opts) {
    opts = opts || {};
    const tail = opts.raceTail || 0;
    const segs = tail
      ? [seg('easy', min(m - tail), 'Sortie longue'), seg('race', min(tail), 'Fin allure course')]
      : [seg('easy', min(m), 'Sortie longue')];
    let desc = `${fmtHM(m)} à allure facile${opts.terrain ? `, ${opts.terrain}` : ''}.`;
    if (opts.dplus) desc += ` Vise environ ${opts.dplus} m D+.`;
    if (tail) desc += ` Les ${tail} dernières minutes à allure course.`;
    if (opts.walkBreaks) desc += ' Pauses marche de 1 min autorisées si besoin.';
    return session('long', `${opts.trail ? 'Sortie longue trail' : 'Sortie longue'} ${fmtHM(m)}`, desc, segs);
  }
  function fartlek(m, n) {
    return session('frac', `Fartlek ${m} min`, `${m} min de footing avec ${n} × 1 min un peu plus vite (7/10), récup 1 min 30 en trottinant. Jeu d'allures, sans montre stressante.`,
      [seg('easy', min(8), 'Footing')].concat(reps(n, seg('stride', 60, 'Plus vite'), seg('rec', 90, 'Trot'))).concat([seg('cool', min(Math.max(5, m - 8 - n * 2.5)), 'Footing')]));
  }

  const SEUIL = [[3, 6, 2], [3, 8, 2], [4, 8, 2], [2, 12, 3], [3, 10, 2], [2, 15, 3], [1, 25, 0]];
  const Q2 = [
    { k: 'hill', n: 8, s: 60, r: 90 }, { k: 'fast', n: 10, s: 60, r: 60 },
    { k: 'hill', n: 6, s: 120, r: 120 }, { k: 'fast', n: 8, s: 120, r: 90 },
    { k: 'hill', n: 8, s: 90, r: 120 }, { k: 'fast', n: 6, s: 180, r: 120 },
    { k: 'hill', n: 5, s: 180, r: 150 }, { k: 'fast', n: 5, s: 240, r: 150 },
  ];
  const VMA = [[10, 60, 60], [12, 60, 60], [8, 120, 90], [10, 90, 75], [6, 180, 120], [5, 240, 150], [15, 45, 45]];
  const RACEPACE = [[3, 10, 3], [3, 12, 3], [2, 20, 4], [4, 10, 2], [1, 40, 0], [3, 15, 3]];
  const LONGHILLS = [[5, 180, 180], [4, 240, 180], [6, 180, 150], [3, 360, 180]];
  const CLIMBS = [[3, 6, 4], [3, 8, 5], [2, 12, 6], [4, 8, 5], [2, 15, 8], [1, 25, 0]];
  const sc = (n, f) => Math.max(2, Math.round(n * (f || 1)));

  function seuilSession(i, f) {
    const [n0, m, r] = SEUIL[clamp(i, 0, SEUIL.length - 1)];
    const n = n0 === 1 ? 1 : sc(n0, f);
    const main = n === 1 ? [seg('tempo', min(m), 'Seuil')] : reps(n, seg('tempo', min(m), 'Seuil'), seg('rec', min(r), 'Footing lent'));
    return quality(n === 1 ? `Seuil ${m} min continu` : `Seuil ${n} × ${m} min`,
      `${n === 1 ? `${m} min` : `${n} × ${m} min (récup ${r} min footing lent)`} à allure seuil : « confortablement difficile », quelques mots possibles mais pas de discussion.`, main);
  }
  function vmaSession(v, f) {
    const [n0, s, r] = v;
    const n = sc(n0, f);
    return quality(`Fractionné ${n} × ${fmtShort(s)}`, `${n} × ${fmtShort(s)} rapide (≈ allure 5 km), récup ${fmtShort(r)} trot.`,
      reps(n, seg('fast', s, 'Rapide'), seg('rec', r, 'Récup trot')));
  }
  function q2Session(i, f) {
    const q = Q2[i % Q2.length];
    if (q.k === 'hill') {
      const n = sc(q.n, f);
      return quality(`Côtes ${n} × ${fmtShort(q.s)}`, `${n} × ${fmtShort(q.s)} en montée (pente 5-8 %), effort soutenu mais contrôlé, redescente en trottinant (${fmtShort(q.r)}).`,
        reps(n, seg('hill', q.s, 'Montée'), seg('rec', q.r, 'Redescente')));
    }
    return vmaSession([q.n, q.s, q.r], f);
  }
  function racePaceSession(i, terrain, f) {
    const [n0, m, r] = RACEPACE[clamp(i, 0, RACEPACE.length - 1)];
    const n = n0 === 1 ? 1 : sc(n0, f);
    const main = n === 1 ? [seg('race', min(m))] : reps(n, seg('race', min(m)), seg('rec', min(r), 'Footing lent'));
    return quality(n === 1 ? `Allure course ${m} min` : `Allure course ${n} × ${m} min`,
      `${n === 1 ? `${m} min` : `${n} × ${m} min (récup ${r} min)`} à allure objectif${terrain ? ` ${terrain}` : ''}.`, main);
  }
  function longHillSession(i, f) {
    const [n0, s, r] = LONGHILLS[i % LONGHILLS.length];
    const n = sc(n0, f);
    return quality(`Côtes longues ${n} × ${fmtShort(s)}`, `${n} × ${fmtShort(s)} en montée à effort course, descente souple pour travailler la technique (${fmtShort(r)}).`,
      reps(n, seg('hill', s, 'Montée'), seg('rec', r, 'Descente souple')));
  }
  function climbSession(i, f) {
    const [n0, m, r] = CLIMBS[clamp(i, 0, CLIMBS.length - 1)];
    const n = n0 === 1 ? 1 : sc(n0, f);
    const main = n === 1 ? [seg('hill', min(m), 'Montée continue')] : reps(n, seg('hill', min(m), 'Montée continue'), seg('rec', min(r), 'Descente rapide'));
    return quality(n === 1 ? `Montée continue ${m} min` : `Montées ${n} × ${m} min`,
      `Spécial Gineste : ${n === 1 ? `${m} min` : `${n} × ${m} min`} de montée régulière (pente 4-7 %) à allure course, sans t'asphyxier.${n > 1 ? ` Redescends en courant vite mais relâché (${r} min) : la descente vers Cassis se prépare aussi.` : ''}`, main);
  }
  function testSession(distKm, estSec) {
    const segs = [seg('warm', min(15), 'Échauffement'), seg('test', 0, `Test ${distKm} km`), seg('cool', min(10), 'Retour au calme')];
    return session('test', `Test ${distKm} km`, `Après 15 min d'échauffement, cours ${distKm} km sur terrain plat le plus vite possible en restant régulier (≈ ${fmtClock(estSec)} attendu). Appuie sur « Suivant » à l'arrivée : le temps est enregistré et le pronostic recalculé.`, segs, { testKm: distKm });
  }

  const PROFILES = {
    trail: {
      longTerrain: 'idéalement sur chemins/garrigue avec du dénivelé, marche dans les côtes raides comme le jour J',
      raceTerrain: 'sur terrain vallonné, en gérant l\'effort dans les bosses',
      specQ: (i, f) => longHillSession(i, f),
    },
    climb: {
      longTerrain: 'avec une longue montée (5 km et plus si possible) au milieu, puis la descente en relâchement',
      raceTerrain: 'en côte régulière puis sur le plat',
      specQ: (i, f) => climbSession(i, f),
    },
    road: {
      longTerrain: 'sur route ou voie verte, au calme',
      raceTerrain: 'sur le plat',
      specQ: (i, f) => vmaSession(VMA[clamp(i + 2, 0, VMA.length - 1)], f),
    },
  };

  // ---------- Modèle de niveau ----------
  function kmEffort(dist, dplus) { return dist + (dplus || 0) / 100; }
  function riegel(t1, d1, d2) { return t1 * Math.pow(d2 / d1, 1.06); }
  function raceFactor(race) { return Math.pow(kmEffort(race.distance, race.dplus) / 10, 1.06); }
  // Temps au 10 km (min) atteignable après `weeks` semaines en partant de zéro : prudent / optimiste.
  function attainable10k(weeks) {
    const typical = weeks <= 52 ? clamp(76 - 0.42 * weeks, 54, 80) : Math.max(46, 54.2 - 0.1 * (weeks - 52));
    return { typical, optimistic: typical - 6 };
  }
  function assessRace(race, programStart) {
    const weeks = Math.max(0, daysBetween(parseDate(programStart), parseDate(race.date)) / 7);
    const factor = raceFactor(race);
    const goalSec = parseTime(race.goal);
    const att = attainable10k(weeks);
    const typical = att.typical * 60 * factor, optimistic = att.optimistic * 60 * factor;
    let verdict, level;
    if (weeks < 16) { verdict = 'Délai très court : vise simplement de finir en alternant course et marche.'; level = 'bad'; }
    else if (goalSec <= optimistic * 0.97) { verdict = 'Très ambitieux, peu réaliste dans ce délai en partant de zéro.'; level = 'bad'; }
    else if (goalSec <= typical * 0.97) { verdict = 'Ambitieux mais jouable si tout se passe bien (régularité, zéro blessure).'; level = 'warn'; }
    else { verdict = 'Réaliste avec de la régularité.'; level = 'ok'; }
    const inter = Math.round(((typical + optimistic) / 2) / 300) * 300;
    return {
      weeks, factor, kmEffort: kmEffort(race.distance, race.dplus), goalSec, need10k: goalSec / factor,
      typical, optimistic, verdict, level, intermediate: Math.max(goalSec, inter), goalPace: goalSec / race.distance,
    };
  }
  function predictFromTest(race, distKm, sec) { return riegel(sec, distKm, kmEffort(race.distance, race.dplus)); }
  function deriveGoal(refRace, race) {
    const need10k = parseTime(refRace.goal) / raceFactor(refRace);
    return fmtGoal(Math.round(need10k * raceFactor(race) / 60) * 60);
  }

  // ---------- Placement des séances sur les jours choisis ----------
  const circ = (a, b) => { const d = Math.abs(a - b); return Math.min(d, 7 - d); };
  // `blocked` : jours où une séance dure est à éviter (lendemain ou jour d'un autre sport intense).
  function placeRoles(roles, days, longDay, blocked) {
    days = Array.from(new Set(days)).sort((a, b) => a - b);
    blocked = blocked || [];
    const free = new Set(days);
    const placed = [];
    const hardDays = [];
    const take = (role, d, conflict, why) => { placed.push(Object.assign({}, role, { day: d, conflict, blockedWhy: why })); free.delete(d); if (role.hard && !conflict) hardDays.push(d); };
    const long = roles.find((r) => r.role === 'long');
    if (long && free.size) {
      const weekend = days.filter((d) => d >= 5);
      const ld = free.has(longDay) ? longDay : (weekend.length ? weekend[weekend.length - 1] : days[days.length - 1]);
      take(long, ld, false, blocked.includes(ld));
    }
    for (const r of roles.filter((x) => x.hard && x.role !== 'long')) {
      if (!free.size) break;
      const cand = Array.from(free).map((d) => ({
        d, conf: hardDays.filter((h) => circ(h, d) <= 1).length + (blocked.includes(d) ? 1 : 0),
        dist: hardDays.length ? Math.min(...hardDays.map((h) => circ(h, d))) : 7,
      })).sort((a, b) => a.conf - b.conf || b.dist - a.dist || a.d - b.d);
      take(r, cand[0].d, cand[0].conf > 0, blocked.includes(cand[0].d));
    }
    for (const r of roles.filter((x) => !x.hard)) {
      if (!free.size) break;
      const used = placed.map((p) => p.day);
      const cand = Array.from(free).map((d) => ({ d, dist: used.length ? Math.min(...used.map((u) => circ(u, d))) : 7 }))
        .sort((a, b) => b.dist - a.dist || a.d - b.d);
      take(r, cand[0].d, false);
    }
    return placed.sort((a, b) => a.day - b.day);
  }

  // Rôles de la semaine selon le nombre de jours : 2 fractionnés + 1 endurance par défaut (3 jours).
  function roleList(n, cap) {
    const order = ['frac1', 'long', 'frac2', 'medium', 'easy', 'easy2', 'easy3'];
    const count = Math.min(n, cap || 7);
    const keep = n === 2 ? ['frac1', 'long'] : order.slice(0, count);
    return keep;
  }

  global.Plan = {
    assessRace, predictFromTest, deriveGoal, raceFactor, attainable10k, placeRoles, roleList,
    parseDate, iso, addDays, mondayOf, daysBetween, r5, clamp,
    fmtShort, fmtClock, fmtHM, fmtGoal, fmtDate, parseTime, kmEffort, riegel,
    seg, reps, session, enduranceSession, softFrac, easyRun, mediumRun, restSession, quality, longRun, fartlek,
    seuilSession, vmaSession, q2Session, racePaceSession, longHillSession, climbSession, testSession,
    PROFILES, ENDURANCE, SOFT_FRAC, SEUIL, VMA, RACEPACE, CLIMBS, LONGHILLS,
    KINDS, TYPES, PHASES, DAY_NAMES, DAY_SHORT, MONTHS, MILESTONES,
  };
})(typeof window !== 'undefined' ? window : globalThis);
