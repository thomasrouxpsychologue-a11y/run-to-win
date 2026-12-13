// Moteur adaptatif : l'état de l'athlète est recalculé à partir des séances réellement faites (résultats, arrêts,
// cardio, RPE, douleurs) et des pauses déclarées, avec désentraînement selon le temps passé sans courir.
// Les séances à venir sont générées depuis cet état, vers des dates de course fixes.
(function (global) {
  'use strict';
  const P = global.Plan;
  const TOP = P.ENDURANCE.length;

  // ---------- Courbe de référence (10 km équivalent, secondes) ----------
  function curve(weeks) {
    const m = weeks <= 52 ? Math.min(80, Math.max(54, 76 - 0.42 * weeks)) : Math.max(46, 54.2 - 0.1 * (weeks - 52));
    return m * 60;
  }
  function curveInverse(t10) {
    const m = t10 / 60;
    if (m >= 76) return 0;
    if (m >= 54.2) return (76 - m) / 0.42;
    return Math.min(132, 52 + (54.2 - m) / 0.1);
  }
  const weeklyGain = (t10) => { const w = curveInverse(t10); return curve(w) - curve(w + 1); };

  function initialState() {
    return { L: 0, Q: 0, I: 0, longMin: 0, T10: curve(0), lastDate: null, restUntil: null, deloadUntil: null, forceEasyNext: false, sessions: 0, timeline: [], log: [], recent: [] };
  }
  const graduated = (st) => st.L >= TOP;

  // ---------- Désentraînement ----------
  function detrain(st, toDate, pauses, others) {
    if (!st.lastDate) return null;
    const gap = P.daysBetween(P.parseDate(st.lastDate), P.parseDate(toDate)) - 1;
    if (gap <= 4) return null;
    const sick = (pauses || []).some((p) => (p.reason === 'maladie' || p.reason === 'blessure') && p.to >= st.lastDate && p.from <= toDate);
    let steps, tf, lf, msg;
    if (gap <= 9) { steps = 1; tf = 1.01; lf = 0.95; msg = `${gap} jours sans séance : on refait la dernière étape validée.`; }
    else if (gap <= 20) { steps = 2 + Math.floor((gap - 10) / 5); tf = 1 + 0.003 * gap; lf = 0.85; msg = `${gap} jours sans séance : recul de ${steps} étapes et allures ralenties de ${Math.round((tf - 1) * 100)} %.`; }
    else { steps = Math.round(gap / 7 * 1.2); tf = 1 + Math.min(0.15, 0.003 * gap); lf = Math.max(0.35, 1 - 0.012 * gap); msg = `${gap} jours sans séance (${Math.round(gap / 7)} semaines) : recul de ${steps} étapes, allures ralenties de ${Math.round((tf - 1) * 100)} %, sortie longue réduite de ${Math.round((1 - lf) * 100)} %.`; }
    const otherMin = (others || []).filter((o) => o.date > st.lastDate && o.date < toDate).reduce((a, o) => a + (Number(o.minutes) || 0), 0);
    if (gap > 9 && otherMin >= gap / 7 * 90) { tf = 1 + (tf - 1) / 2; msg += ` Le ${(others.find((o) => o.date > st.lastDate) || {}).sport || 'sport'} pratiqué entre-temps limite la perte cardio (allures), pas celle des tendons (étapes).`; }
    if (sick) { steps += 1; tf *= 1.01; msg += ' Pause maladie/blessure : une étape de plus en arrière et première séance en douceur.'; st.forceEasyNext = true; }
    const wasGrad = graduated(st);
    if (!wasGrad) st.L = Math.max(0, st.L - steps);
    else {
      st.longMin = Math.max(20, Math.round(st.longMin * lf));
      st.I = Math.max(0, st.I - steps);
      if (gap > 28 && st.longMin < 30) { st.L = Math.max(0, TOP - Math.ceil((30 - st.longMin) / 3)); msg += ' Retour en course/marche pour reconstruire la course continue.'; }
    }
    st.Q = Math.max(0, st.Q - steps);
    st.T10 *= tf;
    return { kind: 'detrain', gap, msg };
  }

  // ---------- Classement d'une séance ----------
  function classify(r) {
    const why = [];
    const rpe = Number(r.rpe) || null;
    const completion = r.completion ?? 1;
    const stops = r.stops || 0;
    const over = r.avgHR && r.hrCap ? r.avgHR - r.hrCap : null;
    const hard = r.type === 'test' || r.type === 'race';
    let out = 'success';
    if (completion < 0.8) why.push(`${Math.round(completion * 100)} % des segments de course tenus`);
    if (stops >= 3) why.push(`${stops} arrêts non prévus`);
    if (!hard && rpe >= 8) why.push(`effort ressenti ${rpe}/10 (cible ≤ ${r.type === 'frac' ? 7 : 5})`);
    if (over !== null && over >= 10) why.push(`FC moyenne ${r.avgHR} bpm, ${over} au-dessus du plafond ${r.hrCap}`);
    if (why.length) out = 'fail';
    else {
      if (completion < 0.95) why.push(`${Math.round(completion * 100)} % des segments tenus`);
      if (stops >= 1) why.push(`${stops} arrêt${stops > 1 ? 's' : ''} non prévu${stops > 1 ? 's' : ''}`);
      if (!hard && rpe === 7 && r.type !== 'frac') why.push('effort ressenti 7/10, plus dur que prévu');
      if (over !== null && over > 3) why.push(`FC moyenne ${over} bpm au-dessus du plafond`);
      if (r.paceVerdict === 'slow' && rpe >= 7) why.push('allures plus lentes que la cible pour un effort élevé');
      if (why.length) out = 'partial';
      else if (completion >= 0.98 && rpe && rpe <= (r.type === 'frac' ? 5 : 4) && (over === null || over <= -5)) out = 'easy';
    }
    if (!rpe) why.push('RPE non renseigné : décision moins fiable');
    return { outcome: out, why };
  }

  const LABEL = { fail: 'échec', partial: 'partielle', success: 'réussie', easy: 'facile' };

  function applyResult(st, r, opts) {
    opts = opts || {};
    const notes = [];
    const role = r.role;
    if (r.pain) {
      if (!graduated(st)) st.L = Math.max(0, (r.level ?? st.L) - 1);
      st.Q = Math.max(0, st.Q - 1);
      st.I = Math.max(0, st.I - 1);
      st.restUntil = P.iso(P.addDays(P.parseDate(r.date), 7));
      notes.push(`Douleur signalée${r.painNote ? ` (${r.painNote})` : ''} : 7 jours de repos actif, puis reprise un cran en dessous. Si la douleur persiste ou augmente, consulte avant de reprendre.`);
      st.recent.push({ date: r.date, outcome: 'fail' });
      return { outcome: 'fail', notes, why: ['douleur'] };
    }
    const { outcome, why } = classify(r);
    const forced = st.forceEasyNext; st.forceEasyNext = false;
    const grad = graduated(st);

    if (r.type === 'test' && r.testSec && r.testKm) {
      const before = st.T10;
      st.T10 = P.riegel(r.testSec, r.testKm, 10);
      notes.push(`Test ${r.testKm} km en ${P.fmtClock(r.testSec)} : niveau 10 km équivalent ${P.fmtClock(st.T10)} (avant : ${P.fmtClock(before)}). Toutes les allures cibles sont recalculées.`);
    } else if (r.type === 'race' && r.durationSec && r.raceFactor) {
      st.T10 = r.durationSec / r.raceFactor;
      notes.push(`Course terminée en ${P.fmtClock(r.durationSec)} : niveau recalé sur ce chrono.`);
    }

    if (!grad && (r.type === 'endurance' || role === 'long')) {
      const base = r.level ?? Math.floor(st.L);
      const prevEasy = st.recent.filter((x) => x.role === 'long').slice(-1)[0];
      if (outcome === 'fail') { st.L = Math.max(0, base - 1); notes.push(`Endurance ${LABEL[outcome]} (${why.join(', ')}) : retour à l'étape précédente.`); }
      else if (outcome === 'partial') { st.L = base; notes.push(`Endurance ${LABEL[outcome]} (${why.join(', ')}) : même étape la prochaine fois.`); }
      else {
        const jump = outcome === 'easy' && prevEasy && prevEasy.outcome === 'easy' && !forced && !opts.impactLimited ? 2 : 1;
        st.L = Math.min(TOP, base + jump);
        notes.push(jump === 2 ? 'Deux endurances faciles de suite : on saute une étape.' : (outcome === 'easy' && opts.impactLimited ? "Endurance facile, mais on n'avance que d'une étape : ton cardio est en avance sur tes tendons et articulations (badminton), c'est l'impact qui limite." : 'Endurance validée : étape suivante.'));
      }
      if (graduated(st)) { st.longMin = Math.max(st.longMin, 30); notes.push('30 minutes de course continue atteintes : fin de la phase course/marche.'); }
    } else if (role === 'frac1' || role === 'frac2' || r.type === 'frac') {
      const key = grad ? 'I' : 'Q';
      if (outcome === 'fail') { st[key] = Math.max(0, st[key] - 1); notes.push(`Fractionné ${LABEL[outcome]} (${why.join(', ')}) : prochaine séance de ce type un cran plus facile.`); }
      else if (outcome === 'partial') notes.push(`Fractionné ${LABEL[outcome]} (${why.join(', ')}) : même niveau la prochaine fois.`);
      else st[key] += 1;
      if (r.paceVerdict === 'fast' && r.rpe && r.rpe <= 7) { st.T10 *= 0.99; notes.push('Allures plus rapides que la cible sans effort excessif : cibles accélérées de 1 %.'); }
      if (r.paceVerdict === 'slow' && r.rpe >= 8) { st.T10 *= 1.01; notes.push('Allures sous la cible avec un effort élevé : cibles ralenties de 1 %.'); }
    } else if (grad && role === 'long' && r.plannedMin) {
      const m = r.plannedMin;
      if (outcome === 'fail') { st.longMin = Math.round(m * 0.85); notes.push(`Sortie longue ${LABEL[outcome]} (${why.join(', ')}) : prochaine sortie longue raccourcie à ${st.longMin} min.`); }
      else if (outcome === 'partial') { st.longMin = Math.round(m * 0.95); notes.push(`Sortie longue ${LABEL[outcome]} (${why.join(', ')}) : durée maintenue.`); }
      else st.longMin = Math.max(st.longMin, m + Math.min(outcome === 'easy' ? 15 : 10, Math.round(m * (outcome === 'easy' ? 0.15 : 0.1))));
    } else if (outcome === 'fail') {
      notes.push(`Séance ${LABEL[outcome]} (${why.join(', ')}).`);
    }

    if (r.type !== 'test' && r.type !== 'race' && r.type !== 'rest') {
      const k = { easy: 1, success: 1, partial: 0.6, fail: 0.2 }[outcome];
      st.T10 -= weeklyGain(st.T10) / 3 * k;
    }
    st.recent.push({ date: r.date, role, outcome });
    st.recent = st.recent.slice(-12);
    if (opts.acwr && opts.acwr >= 1.5) {
      st.deloadUntil = P.iso(P.addDays(P.parseDate(r.date), 7));
      notes.push(`Charge des 7 derniers jours ${opts.acwr.toFixed(1)} × ta moyenne des 4 semaines (course + autres sports) : 7 jours allégés.`);
    }
    const fails = st.recent.filter((x) => x.outcome === 'fail' && P.daysBetween(P.parseDate(x.date), P.parseDate(r.date)) <= 10).length;
    if (fails >= 2) {
      st.deloadUntil = P.iso(P.addDays(P.parseDate(r.date), 7));
      notes.push('Deux séances ratées en 10 jours : les 7 prochains jours sont allégés de 20 %.');
    }
    if (outcome === 'easy' && !notes.length) notes.push('Séance facile pour toi : la progression continue.');
    if (!notes.length) notes.push(`Séance ${LABEL[outcome]}${why.length ? ` (${why.join(', ')})` : ''}.`);
    return { outcome, notes, why };
  }

  // Rejoue l'historique jusqu'à `today`.
  const SPORT_K = { faible: 3, moyenne: 5, haute: 8 };
  // Les séances de réglage (son, GPS, écran éteint…) ne sont jamais de l'entraînement.
  const isReglage = (r, id) => !!(r && (r.reglage || /^reglage-/.test(String(r.id || id || ''))));
  function training(results) {
    const out = {};
    for (const [id, r] of Object.entries(results || {})) if (!isReglage(r, id)) out[id] = r;
    return out;
  }
  function load(results, others, from, to) {
    let l = 0;
    for (const r of Object.values(training(results))) if (r.date > from && r.date <= to) l += ((r.durationSec || r.plannedSec || 1800) / 60) * (Number(r.rpe) || 5);
    for (const o of others || []) if (o.date > from && o.date <= to) l += (Number(o.minutes) || 0) * (SPORT_K[o.intensity] || 5);
    return l;
  }
  function acwr(results, others, date) {
    const d = (n) => P.iso(P.addDays(P.parseDate(date), n));
    const acute = load(results, others, d(-7), date), chronic = load(results, others, d(-28), date) / 4;
    return chronic > 0 ? acute / chronic : null;
  }
  function replay(results, pauses, today, opts) {
    opts = opts || {};
    const others = opts.others || [];
    const impactLimited = opts.impactLimited !== false;
    const st = initialState();
    results = training(results);
    const list = Object.values(results).filter((r) => r.date <= today).sort((a, b) => (a.date + (a.savedAt || '')).localeCompare(b.date + (b.savedAt || '')));
    st.timeline.push({ date: null, L: 0, T10: st.T10, longMin: 0, label: 'Départ' });
    for (const r of list) {
      const d = detrain(st, r.date, pauses, others);
      if (d) { st.log.push({ date: r.date, role: '*', text: d.msg }); st.timeline.push(snap(st, r.date, d.msg)); }
      const ratio = P.daysBetween(P.parseDate(Object.values(results)[0] ? list[0].date : r.date), P.parseDate(r.date)) >= 21 ? acwr(results, others, r.date) : null;
      const res = applyResult(st, r, { impactLimited, acwr: ratio });
      st.lastDate = r.date;
      st.sessions++;
      res.notes.forEach((n) => st.log.push({ date: r.date, role: r.role, sessionId: r.id, text: n }));
      st.timeline.push(snap(st, r.date, res.notes.join(' '), res.outcome));
    }
    const pending = detrain(Object.assign({}, st, { recent: st.recent.slice() }), today, pauses, others);
    if (pending && !st.lastDate) return st;
    if (pending) {
      detrain(st, today, pauses, others);
      st.log.push({ date: today, role: '*', text: pending.msg, pending: true });
      st.timeline.push(snap(st, today, pending.msg));
    }
    return st;
  }
  function snap(st, date, label, outcome) {
    return { date, L: st.L, Q: st.Q, I: st.I, longMin: st.longMin, T10: st.T10, label, outcome };
  }

  // ---------- Projection et pronostic honnête ----------
  function normCdf(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const d = 0.3989423 * Math.exp(-x * x / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return x > 0 ? 1 - p : p;
  }
  function projectT10(t10, weeks, adherence) {
    const w0 = curveInverse(t10);
    const offset = t10 - curve(w0);
    return curve(w0 + weeks * adherence) + offset;
  }
  // Minutes de course continue actuelles (estimées depuis l'étape d'endurance ou la sortie longue).
  function contMinutes(st) {
    if (graduated(st)) return Math.max(30, st.longMin);
    const e = P.ENDURANCE[Math.max(0, Math.floor(st.L) - 1)];
    return st.L < 1 ? 0 : (e.cont || e.r / 60);
  }
  // Projection des minutes de course continue après `weeks` semaines (1 étape/semaine à 85 %, puis +8 %/semaine).
  function projectCont(st, weeks) {
    let L = st.L, m = graduated(st) ? Math.max(30, st.longMin) : 0, w = weeks * 0.85;
    while (w >= 1 && L < TOP) { L += 1; w -= 1; }
    if (L >= TOP) { m = Math.max(30, m); while (w >= 1) { m = Math.min(240, m * 1.08); w -= 1; } }
    else { const e = P.ENDURANCE[Math.max(0, Math.floor(L) - 1)]; m = e.cont || e.r / 60; }
    return m;
  }
  function goalLabel(race) {
    const t = race.goalType || 'time';
    if (t === 'time') return race.goal;
    if (t === 'pace') return `${race.goalPace}/km`;
    if (t === 'continuous') return `${race.goalMinutes} min sans marcher`;
    if (t === 'distance') return `${race.distance} km en courant`;
    return 'finir';
  }
  function assess(race, st, today, nResults) {
    const weeks = Math.max(0, P.daysBetween(P.parseDate(today), P.parseDate(race.date)) / 7);
    const type = race.goalType || 'time';
    const factor = P.raceFactor(race);
    const predicted = projectT10(st.T10, weeks, 0.85) * factor;
    const lowData = nResults < 6;
    const sd = 0.05 + 0.04 * Math.min(1, weeks / 52) + (lowData ? 0.03 : 0);
    const label = goalLabel(race);
    const dataNote = lowData ? ' Données insuffisantes : moins de 6 séances enregistrées, le pronostic repose surtout sur une courbe moyenne de débutant.' : '';
    const pick = (prob) => (prob >= 0.6 ? 'ok' : prob >= 0.3 ? 'warn' : 'bad');
    if (type === 'continuous' || type === 'distance' || type === 'finish') {
      const atRace = projectCont(st, weeks);
      const need = type === 'continuous' ? Number(race.goalMinutes) || 30
        : type === 'distance' ? predicted / 60
        : Math.max(30, predicted / 60 * 0.5);
      const prob = normCdf(Math.log(atRace / need) / (0.25 + (lowData ? 0.1 : 0)));
      const verdict = prob >= 0.6 ? 'Objectif cohérent avec ta progression actuelle.'
        : prob >= 0.3 ? 'Objectif possible seulement sans coupure ni blessure.'
        : `Objectif peu probable à cette date : à ce rythme tu tiendrais environ ${Math.round(atRace)} min de course continue, il en faut ${Math.round(need)}.`;
      return {
        weeks, predicted, goal: type === 'continuous' ? null : predicted, prob, suggestion: null, verdict, lowData, sd, label, type,
        reasoning: `Aujourd'hui : environ ${Math.round(contMinutes(st))} min de course continue. Projection à ${Math.round(weeks)} semaines (85 % des séances faites, 1 étape par semaine réussie puis +8 % par semaine) : ${Math.round(atRace)} min. Besoin estimé : ${Math.round(need)} min${type === 'finish' ? ' (finir en alternant course et marche, avec au moins la moitié du temps en courant)' : ''}.${type !== 'continuous' ? ` Temps estimé sur le parcours : ${P.fmtClock(predicted)}.` : ''}` + dataNote,
        level: pick(prob),
      };
    }
    const goal = type === 'pace' ? P.parseTime(race.goalPace) * race.distance : P.parseTime(race.goal);
    const prob = normCdf(Math.log(goal / predicted) / sd);
    const suggestion = Math.ceil(predicted / 300) * 300;
    const sugLabel = type === 'pace' ? `${Math.floor(predicted / race.distance / 60)}:${String(Math.ceil(predicted / race.distance % 60)).padStart(2, '0')}/km` : P.fmtGoal(suggestion);
    let verdict;
    if (prob >= 0.6) verdict = 'Objectif cohérent avec ta progression actuelle.';
    else if (prob >= 0.3) verdict = 'Objectif ambitieux : possible seulement si la progression reste régulière, sans blessure ni coupure.';
    else if (prob >= 0.1) verdict = `Objectif peu probable au rythme actuel. Objectif ajusté proposé : ${sugLabel}.`;
    else verdict = `Objectif irréaliste à cette date selon le modèle. Objectif ajusté proposé : ${sugLabel}.`;
    return {
      weeks, predicted, goal, prob, suggestion, sugLabel, verdict, lowData, sd, label, type,
      reasoning: `Niveau actuel estimé : ${P.fmtClock(st.T10)} au 10 km. Projection à ${Math.round(weeks)} semaines avec 85 % des séances faites : ${P.fmtClock(predicted)} sur ce parcours (${race.distance} km, ${race.dplus || 0} m D+). Incertitude ±${Math.round(sd * 100)} %.` + dataNote,
      level: pick(prob),
    };
  }

  // ---------- Génération des séances à venir ----------
  function generate(settings, st, today, opts) {
    opts = opts || {};
    const results = training(opts.results);
    const pauses = opts.pauses || [];
    const days = (settings.days && settings.days.length >= 2) ? settings.days.slice().sort((a, b) => a - b) : [1, 3, 6];
    const longDay = settings.longDay ?? 6;
    const recEvery = settings.cautious ? 3 : 4;
    const blocked = [];
    for (const o of settings.otherSports || []) if (o.intensity === 'haute') blocked.push(o.day, (o.day + 1) % 7);
    const blockName = ((settings.otherSports || []).find((o) => o.intensity === 'haute') || {}).sport || 'autre sport';
    const startD = today > settings.startDate ? today : settings.startDate;
    let monday = P.mondayOf(P.parseDate(startD));
    const ps = JSON.parse(JSON.stringify({ L: st.L, Q: st.Q, I: st.I, longMin: st.longMin, T10: st.T10 }));
    const races = settings.races.filter((r) => r.enabled !== false && r.date >= startD).sort((a, b) => a.date.localeCompare(b.date));
    const pastRaces = settings.races.filter((r) => r.enabled !== false && r.date < startD).sort((a, b) => a.date.localeCompare(b.date));
    let prev = pastRaces[pastRaces.length - 1] || null;
    const nRes = Object.keys(results).length;
    const doneByDate = {};
    for (const r of Object.values(results)) doneByDate[r.date] = (doneByDate[r.date] || []).concat(r.role);
    const recentLog = st.log.filter((l) => l.date >= P.iso(P.addDays(P.parseDate(today), -10)));
    const used = {};
    let weekNo = 0;
    const blocks = [];
    let cycle = 0;

    for (const race of races) {
      const raceDate = P.parseDate(race.date);
      const raceMonday = P.mondayOf(raceDate);
      const weeks = [];
      const prof = P.PROFILES[race.profile] || P.PROFILES.road;
      const assessment = assess(race, st, today, nRes);
      const peakLong = P.clamp(P.r5(assessment.predicted / 60 * 0.9), 60, 180);
      const totalWeeks = Math.max(1, Math.round(P.daysBetween(monday, raceMonday) / 7) + 1);
      const recWeeks = prev && P.daysBetween(P.parseDate(prev.date), monday) < 14 ? (prev.distance >= 18 ? 2 : 1) : 0;

      const push = (phase, theme, defs, o) => {
        o = o || {};
        const m = P.addDays(monday, 0);
        const first = weeks.length === 0 && blocks.length === 0;
        const placed = o.fixedDays ? defs.map((d, i) => Object.assign({}, d, { day: o.fixedDays[i], conflict: false })) : P.placeRoles(defs, days, longDay, blocked);
        const sessions = [];
        for (const p of placed) {
          const date = P.iso(P.addDays(m, p.day));
          if (date < startD) continue;
          if (first && (doneByDate[date] || []).length && date === today) continue;
          if (first && Object.values(results).some((r) => r.role === p.role && r.date >= P.iso(m) && r.date <= date)) continue;
          const pause = pauses.find((x) => x.from <= date && date <= x.to);
          if (pause && !p.noAdapt) continue;
          const rest = !p.noAdapt && st.restUntil && date <= st.restUntil;
          const f = !p.noAdapt && st.deloadUntil && date <= st.deloadUntil ? 0.8 : 1;
          let s = rest ? P.restSession(!graduated(ps)) : p.build({ f, date, conflict: p.conflict && p.role !== 'long' });
          const why = [];
          if (rest) why.push('Repos actif suite à la douleur signalée.');
          else if (f < 1) why.push('Volume réduit de 20 % : séances récentes ratées.');
          if (p.conflict && p.role !== 'long' && !rest) why.push(p.blockedWhy ? `Allégée : jour ou lendemain de ${blockName} intense.` : 'Allégée : elle tombe à côté d\'une autre séance difficile avec tes jours choisis.');
          if (p.role === 'long' && p.blockedWhy && !rest) why.push(`Lendemain de ${blockName} intense : pars plus lentement, raccourcis si les jambes sont lourdes.`);
          if (!used[p.role] && !p.noAdapt) {
            const rel = recentLog.filter((l) => l.role === '*' || l.role === p.role || (p.role.startsWith('frac') && String(l.role).startsWith('frac')));
            if (rel.length) why.push(...rel.slice(-2).map((l) => l.text));
            used[p.role] = true;
          }
          s = Object.assign(s, { id: `${date}-${p.role}`, role: p.role, day: p.day, date, why: Array.from(new Set(why)), block: race.id, T10: ps.T10, raceFactor: P.raceFactor(race) });
          if (s.type === 'long' && !s.plannedMin) s.plannedMin = Math.round(s.dur / 60);
          sessions.push(s);
        }
        weeks.push({ index: ++weekNo, monday: P.iso(m), block: race.id, raceName: race.short, phase, theme, recovery: !!o.recovery, sessions, projected: { L: ps.L, T10: ps.T10, longMin: ps.longMin } });
        monday = P.addDays(monday, 7);
        ps.T10 = projectT10(ps.T10, 1, 0.85);
      };
      const left = () => totalWeeks - weeks.length;
      const roles = (cap) => P.roleList(days.length, cap);

      for (let i = 0; i < recWeeks && left() > 3; i++) {
        push('Récupération', i === 0 ? 'Après la course : repos actif' : 'Reprise en douceur', roles(3).map((role, j) => ({
          role, hard: false,
          build: () => i === 0 ? P.session('easy', `Récup active ${25 + 5 * j} min`, `${25 + 5 * j} min de marche rapide ou footing très lent. Aucune intensité.`, [P.seg('easy', (25 + 5 * j) * 60, 'Récup active')]) : P.easyRun(30 + 5 * j, j === 2 ? 4 : 0),
        })), { recovery: true });
      }

      while (!graduated(ps) && left() > 2) {
        const rec = (cycle % recEvery) === recEvery - 1 && ps.L > 0;
        cycle++;
        const L = Math.floor(rec ? Math.max(0, ps.L - 1) : ps.L);
        const Q = Math.min(P.SOFT_FRAC.length - 1, Math.floor(ps.Q));
        push('Fondations', rec ? 'Semaine allégée : on consolide' : (P.ENDURANCE[L].cont ? `Objectif : ${P.ENDURANCE[L].cont} min de course continue` : `Endurance : ${P.fmtShort(P.ENDURANCE[L].r)} de course d'affilée`),
          roles(4).map((role) => {
            if (role === 'long') return { role, hard: true, build: (c) => P.enduranceSession(L, (rec ? 0.8 : 1) * c.f) };
            if (role === 'frac1' || role === 'frac2') return { role, hard: true, build: (c) => P.softFrac(Math.max(0, Q - (c.conflict ? 2 : 0)), role === 'frac1' ? 1 : 2, (rec || c.conflict ? 0.75 : 1) * c.f) };
            return { role, hard: false, build: (c) => { const e = P.enduranceSession(Math.max(0, L - 2), 0.6 * c.f); return Object.assign(e, { type: 'medium', hard: false, title: 'Sortie moyenne : ' + e.title.replace('Endurance : ', '') }); } };
          }), { recovery: rec });
        if (!rec) { ps.L += 1; ps.Q += 1; }
        if (graduated(ps)) ps.longMin = Math.max(ps.longMin, 30);
      }

      let rem = left() - 1;
      const tp = rem >= 18 ? 3 : rem >= 8 ? 2 : rem >= 3 ? 1 : 0;
      rem -= tp;
      const beginnerBlock = blocks.length === 0 && !prev;
      const fr = beginnerBlock ? [0.4, 0.35] : [0.3, 0.35];
      const B = Math.max(0, Math.round(rem * fr[0])), Dv = Math.max(0, Math.round(rem * fr[1])), Sp = Math.max(0, rem - B - Dv);
      const caps = { Base: Math.min(90, peakLong * 0.7), 'Développement': peakLong * 0.85, 'Spécifique': peakLong };
      const phaseSeq = [].concat(Array(B).fill('Base'), Array(Dv).fill('Développement'), Array(Sp).fill('Spécifique'));
      phaseSeq.forEach((phase, idx) => {
        if (!graduated(ps)) return;
        const rec = (cycle % recEvery) === recEvery - 1;
        cycle++;
        const lastSpec = phase === 'Spécifique' && idx === phaseSeq.length - 1 && Sp >= 3 && !rec;
        const lng = P.r5(Math.min(caps[phase], Math.max(30, ps.longMin)) * (rec ? 0.7 : 1));
        const easy = P.r5(P.clamp(lng * 0.45, 25, 50));
        const med = P.r5(P.clamp(lng * 0.65, 30, 70));
        const I = Math.floor(ps.I);
        const isTestB = phase === 'Base' && idx === Math.floor(B * 0.7) && B >= 4 && !rec;
        const isTestD = phase === 'Développement' && idx === B + Math.floor(Dv * 0.6) && Dv >= 4 && !rec;
        const defs = roles(6).map((role) => {
          if (role === 'long') {
            return {
              role, hard: true, build: (c) => {
                if (lastSpec) {
                  const d = Math.round(race.distance * 0.8), dp = P.r5(race.dplus * 0.8);
                  return P.session('long', `Simulation : ${d} km à allure course`, `Répétition générale : ${d} km sur un parcours proche de la course${race.dplus > 100 ? ` (≈ ${dp} m D+)` : ''}, tenue et ravitaillement du jour J. Allure objectif.`,
                    [P.seg('warm', 600, 'Échauffement'), P.seg('race', 0, `Simulation ${d} km`), P.seg('cool', 600, 'Retour au calme')]);
                }
                const late = phase !== 'Base';
                return Object.assign(P.longRun(P.r5(lng * c.f), { trail: race.profile === 'trail' && late, terrain: late ? prof.longTerrain : '', dplus: late && race.dplus > 150 ? P.r5(race.dplus * 0.6) : 0, raceTail: phase === 'Spécifique' && !rec ? 20 : 0 }), { plannedMin: P.r5(lng * c.f) });
              },
            };
          }
          if (role === 'frac1') {
            return {
              role, hard: !rec, build: (c) => {
                if (rec || c.conflict) return P.easyRun(P.r5(easy * c.f), 6);
                if (isTestB) return P.testSession(5, P.riegel(ps.T10, 10, 5));
                if (phase === 'Base') { const n = 6 + Math.min(4, I); return P.quality(`Côtes courtes ${n} × 30 s`, `${n} × 30 s en montée (pente 4-6 %), effort 7/10, retour en marchant/trottinant (1 min 30).`, P.reps(n, P.seg('hill', 30, 'Montée'), P.seg('rec', 90, 'Retour'))); }
                if (phase === 'Développement') return P.seuilSession(P.clamp(I - 3, 0, P.SEUIL.length - 1), c.f);
                return P.racePaceSession(P.clamp(I - 9, 0, P.RACEPACE.length - 1), prof.raceTerrain, c.f);
              },
            };
          }
          if (role === 'frac2') {
            return {
              role, hard: !rec, build: (c) => {
                if (rec || c.conflict || lastSpec) return P.fartlek(P.r5(easy * c.f), 4);
                if (isTestD) return P.testSession(10, ps.T10);
                if (phase === 'Base') return P.vmaSession([6 + Math.min(4, I), 60, 90], c.f);
                if (phase === 'Développement') return race.profile === 'road' ? P.vmaSession(P.VMA[P.clamp(I - 3, 0, P.VMA.length - 1)], c.f) : P.q2Session(Math.max(0, I - 3), c.f);
                return prof.specQ(P.clamp(I - 9, 0, 5), c.f);
              },
            };
          }
          if (role === 'medium') return { role, hard: false, build: (c) => P.mediumRun(P.r5(med * c.f)) };
          return { role, hard: false, build: (c) => P.easyRun(P.r5(easy * c.f), 4) };
        });
        push(phase, rec ? 'Semaine allégée' : { Base: 'Endurance fondamentale', 'Développement': race.profile === 'road' ? 'Seuil et VMA' : 'Seuil, côtes et VMA', 'Spécifique': 'Allure course' }[phase], defs, { recovery: rec });
        if (!rec) { ps.longMin = Math.min(caps[phase], ps.longMin + Math.min(10, Math.round(ps.longMin * 0.1))); ps.I += 1; }
      });

      for (let i = tp; i >= 1 && left() > 1; i--) {
        const lf = i === 3 ? 0.7 : i === 2 ? 0.5 : 0.4;
        const base = Math.max(30, ps.longMin);
        push('Affûtage', i === tp ? 'Volume en baisse, rythme conservé' : 'Fraîcheur avant tout', roles(5).map((role) => {
          if (role === 'long') return { role, hard: true, build: (c) => P.longRun(P.r5(base * lf * c.f), { trail: race.profile === 'trail' }) };
          if (role === 'frac1') return { role, hard: true, build: (c) => graduated(ps) ? P.racePaceSession(0, prof.raceTerrain, i === 1 ? 0.67 : c.f) : P.softFrac(Math.floor(ps.Q), 1, 0.7) };
          if (role === 'frac2') return { role, hard: false, build: (c) => graduated(ps) ? P.easyRun(P.r5(30 * c.f), 6) : P.enduranceSession(Math.max(0, Math.floor(ps.L) - 1), 0.7) };
          if (role === 'medium') return { role, hard: false, build: (c) => P.mediumRun(P.r5(40 * c.f)) };
          return { role, hard: false, build: () => P.easyRun(30) };
        }));
      }

      while (left() > 1) {
        push('Base', 'Entretien', roles(4).map((role) => ({ role, hard: role === 'long', build: (c) => role === 'long' ? P.longRun(P.r5(Math.max(30, ps.longMin) * c.f)) : P.easyRun(30, 4) })));
      }

      const rd = (raceDate.getDay() + 6) % 7;
      const before = days.filter((d) => d <= rd - 2);
      const pre = [], preDays = [];
      const dRappel = before.length ? before[before.length - 1] : Math.max(0, rd - 2);
      if (rd >= 2) {
        const dEasy = before.filter((d) => d <= dRappel - 2).pop();
        if (dEasy !== undefined) { pre.push({ role: 'easy', noAdapt: true, build: () => P.easyRun(30, 4) }); preDays.push(dEasy); }
        pre.push({ role: 'frac1', noAdapt: true, build: () => P.quality('Rappel allure course', '3 × 2 min à allure objectif (récup 2 min).', P.reps(3, P.seg('race', 120), P.seg('rec', 120, 'Footing lent'))) });
        preDays.push(dRappel);
      }
      const notReady = !graduated(ps);
      pre.push({
        role: 'race', noAdapt: true,
        build: () => P.session('race', race.name, `Jour J : ${race.distance} km${race.dplus ? `, ${race.dplus} m D+` : ''}. Objectif : ${goalLabel(race)}. Pronostic du modèle : ${P.fmtClock(assessment.predicted)} (probabilité d'atteindre l'objectif ≈ ${Math.round(assessment.prob * 100)} %).${notReady ? ' La course continue de 30 min ne sera probablement pas acquise : prévois d\'alterner course et marche, l\'objectif réaliste est de finir.' : ''}`, [], { raceDay: true, raceId: race.id }),
      });
      preDays.push(rd);
      push('Course', 'Semaine de course', pre, { fixedDays: preDays });
      blocks.push({ race, weeks, assessment, peakLong, readyForRace: !notReady });
      prev = race;
    }
    const allWeeks = blocks.flatMap((b) => b.weeks);
    return { blocks, weeks: allWeeks, totalWeeks: allWeeks.length };
  }

  // Déplacements manuels (même semaine) : { sessionId: dayIndex }
  function applyMoves(season, moves) {
    for (const w of season.weeks) {
      const monday = P.parseDate(w.monday);
      for (const s of w.sessions) {
        if (moves && moves[s.id] !== undefined && !s.raceDay) {
          s.day = moves[s.id];
          s.date = P.iso(P.addDays(monday, s.day));
          s.moved = true;
        }
      }
      w.sessions.sort((a, b) => a.day - b.day);
      const hard = w.sessions.filter((s) => s.hard);
      for (const s of hard) s.backToBack = hard.some((o) => o !== s && Math.abs(o.day - s.day) <= 1);
    }
    return season;
  }

  // Analyse d'une séance enregistrée (minuteur, GPS, fichier montre) : complétion et arrêts non prévus.
  function analyzeSegments(session, segs) {
    if (!segs || !segs.length) return {};
    const work = session.segments.map((g, i) => i).filter((i) => !['warm', 'cool', 'walk', 'rec'].includes(session.segments[i].k));
    if (!work.length) return {};
    let ok = 0, stops = 0;
    for (const i of work) {
      const r = segs[i] || {};
      const planned = session.segments[i].d || session.segments[i].est || 0;
      const done = r.skipped ? 0 : Math.min(1, (r.actual ?? planned) / (planned || 1));
      const s = r.stops || 0;
      stops += s;
      if (done >= 0.9 && s === 0) ok++;
    }
    return { completion: ok / work.length, stops };
  }

  global.Engine = { training, isReglage, goalLabel, contMinutes, projectCont, load, acwr, replay, generate, applyMoves, assess, classify, detrain, applyResult, analyzeSegments, curve, curveInverse, projectT10, initialState, TOP };
})(typeof window !== 'undefined' ? window : globalThis);
