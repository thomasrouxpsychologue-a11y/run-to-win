// Run to Win : interface. Tout est stocké en local (localStorage), aucune donnée ne quitte le téléphone
// sauf l'envoi volontaire vers Intervals.icu avec la clé de l'utilisateur.
(function () {
  'use strict';
  const P = window.Plan, E = window.Engine, T = window.Targets, F = window.Fit, IV = window.Intervals, IM = window.Importers, WS = window.WatchSync;
  const KEY = 'rtw.v1';
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const VV_VARIANTS = {
    18: { distance: 18, dplus: 525, label: '18 km · 525 m D+ (boucle Pont du Gard)' },
    33: { distance: 33, dplus: 715, label: '33 km · 715 m D+ (Uzès > Pont du Gard)' },
    52: { distance: 52, dplus: 1470, label: '52 km · 1 470 m D+ (Pont du Gard > Nîmes)' },
    87: { distance: 87, dplus: 2250, label: '87 km · 2 250 m D+ (Uzès > Nîmes)' },
  };
  const DEFAULT = () => ({
    v: 1,
    settings: {
      startDate: '2026-12-20', days: [1, 4, 6], longDay: 6, cautious: false, impactLimited: true,
      races: [
        { id: 'vv', name: 'La Veni Vici 18 km', short: 'Veni Vici', variant: 18, date: '2027-11-13', distance: 18, dplus: 525, profile: 'trail', surface: 'trail', goalType: 'time', goal: '1:45:00', estimated: true, place: 'Pont du Gard (30)', enabled: true },
        { id: 'mca', name: 'Martigues-Carro la Classique', short: 'Martigues-Carro', date: '2028-06-25', distance: 13.5, dplus: 250, surface: 'road', goalType: 'time', goal: '1:05:00', estimated: true, place: 'Martigues > Carro (13)', enabled: true },
        { id: 'mcs', name: 'Marseille-Cassis', short: 'Marseille-Cassis', date: '2028-10-29', distance: 20, dplus: 335, surface: 'road', goalType: 'time', goal: '1:45:00', estimated: true, place: 'Marseille > Cassis (13)', enabled: true },
      ],
      otherSports: [
        { day: 2, sport: 'Badminton', minutes: 120, intensity: 'haute' },
        { day: 5, sport: 'Badminton', minutes: 120, intensity: 'moyenne' },
      ],
    },
    profile: { name: 'Thomas', dob: '', weight: '', height: '', hrMax: '', hrRest: '' },
    results: {}, pauses: [], otherLog: {}, extraOthers: [], moves: {}, cache: {}, freeRuns: {},
    watch: { seen: {}, items: {}, lastSync: null },
    prefs: { named: true, gpsKm: false, intervalsKey: '' },
  });

  const ST = window.Store;
  function hydrate(txt) {
    if (!txt) return null;
    try {
      const raw = JSON.parse(txt);
      if (!raw || raw.v !== 1 || !raw.settings) return null;
      const d = DEFAULT();
      return Object.assign(d, raw, { settings: Object.assign(d.settings, raw.settings), profile: Object.assign(d.profile, raw.profile), prefs: Object.assign(d.prefs, raw.prefs), watch: Object.assign(d.watch, raw.watch) });
    } catch (e) { return null; }
  }
  const boot = { found: false, unreadable: false, restored: false, savedAt: 0 };
  let S = load();
  function load() {
    const txt = ST.lsGet(KEY);
    const s = hydrate(txt);
    if (s) { boot.found = true; boot.savedAt = s.savedAt || 0; return s; }
    if (txt) { boot.unreadable = true; ST.lsSet(KEY + '.illisible', txt); }
    return DEFAULT();
  }

  // Enregistrement : localStorage + IndexedDB. Échec des deux = bandeau rouge permanent.
  let lsOk = true, idbOk = true, saveTimer = null;
  function save(quiet) {
    clearTimeout(saveTimer); saveTimer = null;
    if (!quiet) S.savedAt = Date.now();
    const txt = JSON.stringify(S);
    lsOk = ST.lsSet(KEY, txt);
    const p = ST.idbPut(KEY, txt).then(() => { idbOk = true; }, () => { idbOk = false; });
    if (lsOk) { storageBanner(); if (!quiet) savedBadge(); return true; }
    p.then(() => { storageBanner(); if (idbOk && !quiet) savedBadge(); });
    return false;
  }
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => save(), 250); };
  function savedBadge() {
    const b = document.getElementById('saved'); if (!b) return;
    b.classList.add('on'); clearTimeout(savedBadge.h); savedBadge.h = setTimeout(() => { b.classList.remove('on'); }, 1600);
  }
  function storageBanner() {
    const el = document.getElementById('storeErr'); if (!el) return;
    if (lsOk || idbOk) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<b>Tes données ne sont PAS enregistrées sur ce téléphone.</b> Causes possibles : navigation privée, navigateur intégré à une autre appli, stockage plein ou cookies bloqués (Réglages › Safari). Ouvre le site dans Safari normal puis ajoute-le à l'écran d'accueil. En attendant, exporte une sauvegarde (Profil › Données).<br><span class="small">${esc(ST.errTxt(ST.lsError()))}</span>`;
  }
  // La copie IndexedDB est plus récente (localStorage perdu ou pas encore écrit sur disque) : on la reprend.
  ST.idbGet(KEY).then((txt) => {
    const d = hydrate(txt);
    if (d && (d.savedAt || 0) > (S.savedAt || 0)) {
      S = d; boot.restored = true; boot.found = true; boot.savedAt = d.savedAt;
      ST.lsSet(KEY, txt); M = null; rerender();
    } else if (!d && boot.found) ST.idbPut(KEY, JSON.stringify(S)).catch(() => {});
  }, () => { idbOk = false; });
  ST.persist();

  const qsToday = new URLSearchParams(location.search).get('today');
  const today = () => (qsToday && /^\d{4}-\d{2}-\d{2}$/.test(qsToday) ? qsToday : P.iso(new Date()));

  // ---------- Autres sports : séances implicites du planning hebdo + saisies ----------
  function othersList() {
    const out = [];
    const end = P.parseDate(today());
    for (let d = P.parseDate(S.settings.startDate); d <= end; d = P.addDays(d, 1)) {
      const date = P.iso(d), wd = (d.getDay() + 6) % 7;
      S.settings.otherSports.forEach((o, i) => {
        if (o.day !== wd) return;
        const id = `sched-${date}-${i}`;
        const ov = S.otherLog[id];
        if (ov && ov.cancelled) return;
        out.push(Object.assign({ id, date, sport: o.sport, minutes: o.minutes, intensity: o.intensity, implicit: !ov }, ov || {}));
      });
    }
    return out.concat(S.extraOthers);
  }

  // ---------- Objectifs -> courses pour le moteur ----------
  function engineRace(g) {
    const distance = Number(g.distance) > 0 ? Number(g.distance) : 5;
    const dplus = Number(g.dplus) || 0;
    const profile = g.surface === 'trail' ? 'trail' : dplus / distance >= 15 ? 'climb' : 'road';
    return Object.assign({}, g, { distance, dplus, profile, short: g.short || g.name, goal: g.goal || '9:59:59' });
  }
  function engineSettings() { return Object.assign({}, S.settings, { races: S.settings.races.map(engineRace) }); }

  // ---------- Calcul complet ----------
  let M = null;
  function compute() {
    const t = today();
    const others = othersList();
    const st = E.replay(S.results, S.pauses, t, { others, impactLimited: S.settings.impactLimited });
    const season = E.generate(engineSettings(), st, t, { results: S.results, pauses: S.pauses });
    E.applyMoves(season, S.moves);
    T.annotate(season, S.profile);
    const nRes = Object.keys(E.training(S.results)).length;
    const order = S.settings.races.map((r) => r.id);
    const assessments = season.blocks.slice().sort((a, b) => a.race.date.localeCompare(b.race.date)).map((b) => ({ race: b.race, a: E.assess(b.race, st, t, nRes), ready: b.readyForRace }));
    const all = season.weeks.flatMap((w) => w.sessions);
    // Cache des séances de la semaine passée/en cours : permet de saisir le lendemain une séance d'hier.
    const lim = P.iso(P.addDays(P.parseDate(t), -10));
    for (const id of Object.keys(S.cache)) if (S.cache[id].date < lim) delete S.cache[id];
    for (const s of all) if (s.date <= P.iso(P.addDays(P.parseDate(t), 7)) && !s.raceDay) S.cache[s.id] = slim(s);
    save(true);
    M = { t, st, season, assessments, all, others, nRes };
    return M;
  }
  function slim(s) {
    return { id: s.id, date: s.date, day: s.day, role: s.role, type: s.type, title: s.title, desc: s.desc, segments: s.segments, targets: s.targets, level: s.level, plannedMin: s.plannedMin, T10: s.T10, raceFactor: s.raceFactor, testKm: s.testKm, hard: s.hard, estDur: s.estDur, why: s.why, block: s.block };
  }
  const findSession = (id) => (M.all.find((s) => s.id === id) || S.cache[id]);
  const pendingEntry = () => Object.values(S.cache).filter((s) => s.date < M.t && !S.results[s.id] && !(S.skipped || {})[s.id]).sort((a, b) => b.date.localeCompare(a.date));

  // ---------- Petits composants ----------
  const typeChip = (s) => { const ty = P.TYPES[s.type] || P.TYPES.easy; return `<span class="chip" style="background:${ty.color}">${ty.label}</span>`; };
  const dur = (s) => P.fmtHM((s.estDur || s.dur || 0) / 60);
  const probTxt = (p) => p < 0.01 ? '< 1 %' : p > 0.99 ? '> 99 %' : `${Math.round(p * 100)} %`;
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }
  function groupSegments(s) {
    // Regroupe les répétitions (A, B) × n pour l'affichage.
    const rows = [];
    const segs = s.segments;
    const key = (i) => `${segs[i].k}|${segs[i].label}|${segs[i].d}|${T.describe(s.targets && s.targets[i])}`;
    for (let i = 0; i < segs.length;) {
      let n = 1;
      if (i + 1 < segs.length) {
        while (i + 2 * n + 1 < segs.length + 1 && segs[i + 2 * n] && key(i + 2 * n) === key(i) && (!segs[i + 2 * n - 1] || key(i + 2 * n - 1) === key(i + 1))) n++;
      }
      if (n > 1) { rows.push({ n, a: i, b: i + 1 }); i += 2 * n - 1; } else { rows.push({ n: 1, a: i }); i++; }
    }
    return rows;
  }
  function segRow(s, i) {
    const g = s.segments[i], t = s.targets && s.targets[i];
    const k = P.KINDS[g.k] || P.KINDS.easy;
    return `<span class="dot" style="background:${k.color}"></span>${esc(g.label)} · <b>${g.d ? P.fmtShort(g.d) : `≈ ${P.fmtShort(Math.round((g.est || 0) / 10) * 10)} (au bouton)`}</b><div class="muted small">${esc(T.describe(t))}</div>`;
  }
  function targetsTable(s) {
    return `<table class="targets">${groupSegments(s).map((r) => r.n > 1
      ? `<tr><td><b>${r.n} ×</b></td><td>${segRow(s, r.a)}${r.b < s.segments.length ? `<div style="margin-top:4px">${segRow(s, r.b)}</div>` : ''}</td></tr>`
      : `<tr><td></td><td>${segRow(s, r.a)}</td></tr>`).join('')}</table>`;
  }
  function whyBox(s) {
    if (!s.why || !s.why.length) return '';
    return `<div class="why"><b>Pourquoi cette séance a changé</b>${s.why.map((w) => `<div>• ${esc(w)}</div>`).join('')}</div>`;
  }
  function sessLine(s, opts) {
    opts = opts || {};
    const d = P.parseDate(s.date);
    const res = S.results[s.id];
    const main = s.summary || (s.targets && T.mainTarget(s));
    return `<div class="sess ${res ? 'done' : ''}" data-open="${esc(s.id)}">
      <div class="d">${P.DAY_SHORT[(d.getDay() + 6) % 7]}<b>${d.getDate()}</b></div>
      <div class="grow"><div class="t">${esc(s.title)}</div>
        <div class="tg">${typeChip(s)} ${s.raceDay ? '' : dur(s)}${main && !s.raceDay ? ' · ' + esc(T.describe(main)) : ''}</div>
        ${res ? `<div class="tg">✓ ${esc(res.outcomeLabel || 'saisie')}${res.rpe ? ` · RPE ${res.rpe}` : ''}</div>` : ''}
        ${s.backToBack ? '<div class="tg" style="color:var(--warn)">⚠ collée à une autre séance dure</div>' : ''}
        ${s.why && s.why.length && !opts.noWhy ? '<div class="tg" style="color:var(--acc)">↻ adaptée, voir pourquoi</div>' : ''}
      </div></div>`;
  }

  // ---------- Vue : Aujourd'hui ----------
  function viewToday() {
    const t = M.t;
    const next = M.all.find((s) => s.date >= t && !S.results[s.id]);
    const todays = M.all.filter((s) => s.date === t && !S.results[s.id]);
    const doneToday = Object.values(E.training(S.results)).filter((r) => r.date === t);
    const pend = pendingEntry();
    const A = M.assessments[0];
    const pendingDetrain = M.st.log.filter((l) => l.pending);
    let h = '';
    if (A) {
      const days = P.daysBetween(P.parseDate(t), P.parseDate(A.race.date));
      h += `<div class="card"><div class="row"><div class="grow"><div class="muted small">Prochaine course · ${esc(A.race.place || '')}</div>
        <div class="big">${esc(A.race.name)}</div><div class="muted">${P.fmtDate(A.race.date, true)}${A.race.estimated ? ' (date estimée)' : ''} · ${A.race.distance} km · ${A.race.dplus} m D+</div></div>
        <div style="text-align:right"><div class="big">J-${days}</div></div></div>
        <div class="verdict ${A.a.level}"><b>Objectif ${esc(E.goalLabel(A.race))} : probabilité ${probTxt(A.a.prob)}.</b> ${A.a.type === 'continuous' ? '' : `Pronostic actuel : ${P.fmtGoal(A.a.predicted)}.`} ${esc(A.a.verdict)}${A.a.lowData ? ' <i>Données insuffisantes pour un pronostic fiable.</i>' : ''}</div></div>`;
    }
    h += watchCards();
    if (t < S.settings.startDate) {
      h += `<div class="card"><h2>Préparation avant le ${P.fmtDate(S.settings.startDate, true)}</h2><div class="muted">Le plan démarre le ${P.fmtDate(S.settings.startDate)} (J-${P.daysBetween(P.parseDate(t), P.parseDate(S.settings.startDate))}). D'ici là, 3 fois par semaine : 30 à 40 min de marche rapide, et 2 fois 10 min de renforcement (mollets, gainage, squats). Ça prépare les tendons ; le badminton entretient déjà le cardio.</div></div>`;
    }
    if (pendingDetrain.length) h += `<div class="why"><b>Coupure détectée</b>${pendingDetrain.map((l) => esc(l.text)).join(' ')}</div>`;
    if (pend.length) {
      h += `<div class="card"><h2>À saisir</h2><div class="muted small">Séances prévues non renseignées. Sans saisie, le plan considère que tu ne les as pas faites.</div>
        ${pend.slice(0, 3).map((s) => `${sessLine(s, { noWhy: true })}<div class="row" style="margin:-4px 0 8px 54px"><button class="btn sm" data-act="feedback" data-id="${esc(s.id)}">Saisir</button><button class="btn sm alt" data-act="skip" data-id="${esc(s.id)}">Pas faite</button></div>`).join('')}</div>`;
    }
    for (const r of doneToday) {
      const s = findSession(r.id);
      const notes = M.st.log.filter((l) => l.sessionId === r.id);
      h += `<div class="card"><h2>Fait aujourd'hui : ${esc(s ? s.title : r.role)}</h2><div class="muted">${esc(r.outcomeLabel || '')}${r.rpe ? ` · RPE ${r.rpe}` : ''}${r.avgHR ? ` · FC ${r.avgHR}` : ''}</div>
        ${notes.map((n) => `<div class="verdict">${esc(n.text)}</div>`).join('')}
        <button class="btn sm alt" data-act="feedback" data-id="${esc(r.id)}">Modifier la saisie</button></div>`;
    }
    if (todays.length) {
      for (const s of todays) h += sessionCard(s, true);
    } else if (next) {
      h += `<div class="card"><h2>Pas de course à pied aujourd'hui</h2><div class="muted">${restAdvice()}</div></div>`;
      h += sessionCard(next, false);
    }
    h += milestoneCard();
    h += registrationReminder();
    h += otherSportsToday();
    h += `<div class="card row"><div class="grow"><b>Séances de test / réglages</b><div class="muted small">Son, écran éteint, GPS, cardio, montre. Sans effet sur ton entraînement.</div></div><button class="btn sm alt" data-act="goto-reglages">Voir</button></div>`;
    return h;
  }
  function restAdvice() {
    const wd = (P.parseDate(M.t).getDay() + 6) % 7;
    const o = S.settings.otherSports.find((x) => x.day === wd);
    if (o) return `Jour de ${esc(o.sport)} (${o.minutes} min, intensité ${o.intensity}). Il compte dans ta charge.`;
    return 'Repos ou marche. Le repos fait partie du plan : les tendons s\'adaptent entre les séances.';
  }
  function sessionCard(s, isToday) {
    const res = S.results[s.id];
    return `<div class="card"><div class="muted small">${isToday ? "Aujourd'hui" : 'Prochaine séance · ' + P.DAY_NAMES[s.day] + ' ' + P.fmtDate(s.date)}</div>
      <div class="big">${esc(s.title)}</div><div class="row">${typeChip(s)}<span class="muted">${s.raceDay ? '' : dur(s)}${s.raceDay ? '' : ` · ≈ ${T.kcal(s, S.profile.weight)} kcal`}</span></div>
      ${whyBox(s)}
      <p class="muted">${esc(s.desc)}</p>
      ${s.raceDay ? raceDayBox(s) : targetsTable(s)}
      ${s.raceDay ? '' : `<button class="btn block" data-act="play" data-id="${esc(s.id)}">▶ Démarrer avec le guidage vocal</button>`}
      <div class="row" style="margin-top:8px">
        <button class="btn alt sm grow" data-act="feedback" data-id="${esc(s.id)}">${res ? 'Modifier le résultat' : 'Saisir le résultat'}</button>
        <button class="btn alt sm grow" data-act="open" data-id="${esc(s.id)}">Déplacer · Montre</button>
      </div></div>`;
  }
  function raceDayBox(s) {
    const a = M.assessments.find((x) => x.race.id === s.block);
    if (!a) return '';
    const rp = s.raceTargets;
    return `<div class="verdict ${a.a.level}">${esc(a.a.reasoning)}</div>${rp ? `<div class="muted">Allure moyenne visée : ${T.fmtPace(rp.avgPace)}/km (${rp.useGoal ? 'objectif' : 'pronostic, l\'objectif étant peu probable'}). En côte, marche si l'effort dépasse 8/10.</div>` : ''}`;
  }
  function milestoneCard() {
    const rec = Math.max(0, ...Object.values(E.training(S.results)).map((r) => r.maxContinuous || 0));
    const L = Math.min(E.TOP, Math.floor(M.st.L));
    const grad = M.st.L >= E.TOP;
    const steps = P.ENDURANCE.map((e, i) => `<span class="${i < L ? 'ok' : ''} ${i === L ? 'cur' : ''}">${e.cont ? e.cont + ' min' : P.fmtShort(e.r)}</span>`).join('');
    return `<div class="card"><h2>${grad ? 'Course continue acquise' : 'Objectif : 30 min de course continue'}</h2>
      <div class="muted">Record de course sans marcher (saisi) : <b>${rec ? P.fmtShort(rec) : 'aucun encore'}</b>. Étape actuelle : ${L + 1}/${E.TOP + 1}${grad ? ` · sortie longue tenue : ${M.st.longMin} min` : ''}.</div>
      <div class="bar" style="margin-top:8px"><i style="width:${Math.round(Math.min(1, L / E.TOP) * 100)}%"></i></div>
      <div class="ladder">${steps}<span class="${grad ? 'ok' : ''}">✓ 30 min</span></div>
      <div class="muted small" style="margin-top:6px">L'étape monte seulement quand la séance précédente est réussie. Ton cardio (badminton) est en avance sur tes tendons : on n'avance que d'une étape à la fois.</div></div>`;
  }
  function registrationReminder() {
    const t = M.t;
    const vv = S.settings.races.find((r) => r.id === 'vv');
    if (!vv) return '';
    const y = vv.date.slice(0, 4);
    if (t >= `${y}-01-15` && t <= `${y}-04-15`) {
      return `<div class="why"><b>Inscription ${esc(vv.short)}</b>En 2026 : pré-inscription du 24 février au 8 mars, ouverture le 13 mars, le 18 km complet en ≈ 2 semaines. Surveille lavenivici.com dès février ${y}.</div>`;
    }
    return '';
  }
  function otherSportsToday() {
    const wk = P.iso(P.mondayOf(P.parseDate(M.t)));
    const list = M.others.filter((o) => o.date >= wk && o.date <= M.t);
    return `<div class="card"><h2>Autres sports cette semaine</h2>
      ${list.length ? list.map((o) => `<div class="row"><div class="grow">${P.fmtDate(o.date)} · ${esc(o.sport)} ${o.minutes} min · ${esc(o.intensity)}${o.implicit ? ' <span class="pill">prévu</span>' : ''}</div>
        ${o.id.startsWith('sched') ? `<button class="btn sm alt" data-act="other-edit" data-id="${esc(o.id)}">Modifier</button>` : `<button class="btn sm alt" data-act="other-del" data-id="${esc(o.id)}">Suppr.</button>`}</div>`).join('') : '<div class="muted">Rien de saisi.</div>'}
      <div class="muted small">Le planning hebdo (Profil) est compté automatiquement. Corrige s'il n'a pas eu lieu ou si l'intensité était différente.</div>
      <button class="btn sm alt" data-act="other-add" style="margin-top:6px">+ Ajouter une séance</button></div>`;
  }

  // ---------- Vue : Plan ----------
  function viewPlan() {
    const wkStart = P.iso(P.mondayOf(P.parseDate(M.t)));
    let h = `<div class="card"><h2>Jours d'entraînement</h2>${daysPicker()}
      <div class="muted small">${S.settings.days.length} séances par semaine. Le plan se recalcule dès que tu changes : jamais deux séances dures collées, ni le jour ou le lendemain d'un sport intense.</div></div>`;
    h += `<div class="card"><h2>Saison</h2>${calendar()}</div>`;
    const past = Object.values(S.cache).filter((s) => s.date >= wkStart && s.date < M.t);
    let weeks = M.season.weeks;
    const limit = Number(viewPlan.limit || 12);
    weeks.slice(0, limit).forEach((w, wi) => {
      const extra = wi === 0 ? past.filter((p) => !w.sessions.some((s) => s.id === p.id)) : [];
      const list = extra.concat(w.sessions).sort((a, b) => a.date.localeCompare(b.date));
      const col = P.PHASES[w.phase] || '#64748b';
      h += `<div class="card week"><div class="week-h"><b>Semaine du ${P.fmtDate(w.monday)}</b><span class="phase" style="color:${col}">${esc(w.phase)}</span></div>
        <div class="muted small">${esc(w.raceName)} · ${esc(w.theme)}${w.projected && w.projected.L < E.TOP ? '' : ''}</div>
        ${list.map((s) => sessLine(s)).join('') || '<div class="muted">Aucune séance (pause déclarée ou repos).</div>'}</div>`;
    });
    if (weeks.length > limit) h += `<button class="btn alt block" data-act="more">Voir plus de semaines (${weeks.length - limit} restantes)</button>`;
    h += `<p class="muted small">Les semaines futures sont une projection : elles sont recalculées après chaque séance saisie, selon ce que tu as réellement fait.</p>`;
    return h;
  }
  function daysPicker() {
    const d = S.settings.days;
    return `<div class="days">${P.DAY_SHORT.map((n, i) => `<label><input type="checkbox" data-day="${i}" ${d.includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div>
      <label class="field">Sortie longue le
        <select data-set="longDay">${P.DAY_NAMES.map((n, i) => `<option value="${i}" ${S.settings.longDay === i ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
  }
  function calendar() {
    const weeks = M.season.weeks;
    if (!weeks.length) return '<div class="muted">Aucune course à venir.</div>';
    const byMonth = {};
    for (const w of weeks) { const k = w.monday.slice(0, 7); (byMonth[k] = byMonth[k] || []).push(w); }
    const nowWk = P.iso(P.mondayOf(P.parseDate(M.t)));
    const raceWeeks = new Set(M.season.blocks.map((b) => P.iso(P.mondayOf(P.parseDate(b.race.date)))));
    const rows = Object.entries(byMonth).map(([k, ws]) => {
      const [y, m] = k.split('-').map(Number);
      return `<div class="m">${P.MONTHS[m - 1]} ${String(y).slice(2)}</div><div class="ws">${ws.map((w) =>
        `<div class="w ${w.monday === nowWk ? 'now' : ''} ${raceWeeks.has(w.monday) ? 'race' : ''}" style="background:${P.PHASES[w.phase] || '#94a3b8'}" title="${esc(w.phase)} · ${esc(w.theme)}"></div>`).join('')}</div>`;
    }).join('');
    const legend = Object.entries(P.PHASES).map(([k, c]) => `<span><span class="dot" style="background:${c}"></span>${k}</span>`).join('');
    const races = M.assessments.map((x) => `<div class="row small" style="margin-top:4px">🏁 <b>${P.fmtDate(x.race.date, true)}</b> ${esc(x.race.short)} · objectif ${esc(E.goalLabel(x.race))} · <span style="color:var(--${x.a.level === 'ok' ? 'ok' : x.a.level === 'warn' ? 'warn' : 'bad'})">${probTxt(x.a.prob)}</span></div>`).join('');
    return `<div class="cal">${rows}</div><div class="legend">${legend}</div>${races}`;
  }

  // ---------- Vue : Progrès ----------
  function viewProgress() {
    let h = goalsEditor() + M.assessments.map((x) => `<div class="card"><h2>${esc(x.race.name)}</h2>
      <div class="muted">${P.fmtDate(x.race.date, true)}${x.race.estimated ? ' (estimée)' : ''} · ${x.race.distance} km · ${x.race.dplus} m D+</div>
      <div class="verdict ${x.a.level}"><b>Objectif ${esc(E.goalLabel(x.race))} → probabilité ${probTxt(x.a.prob)}</b><br>${x.a.type === 'continuous' ? '' : `Pronostic : ${P.fmtGoal(x.a.predicted)}.`} ${esc(x.a.verdict)}</div>
      <div class="muted small">${esc(x.a.reasoning)}${x.ready ? '' : ' À ce rythme, la course continue de 30 min ne serait pas acquise avant la course.'}</div>
      ${x.a.prob < 0.3 && x.a.suggestion && x.a.type === 'time' ? `<button class="btn sm alt" data-act="use-goal" data-id="${esc(x.race.id)}" data-goal="${P.fmtGoal(x.a.suggestion)}">Prendre l'objectif ajusté ${P.fmtGoal(x.a.suggestion)}</button>` : ''}</div>`).join('');
    h += `<div class="card"><h2>Niveau estimé</h2>${chart()}<div class="muted small">Ligne pleine : ton niveau « 10 km équivalent » recalculé à chaque séance saisie. Pointillés : projection avec 85 % des séances faites. Traits rouges : niveau nécessaire pour chaque objectif.</div></div>`;
    h += `<div class="card"><h2>Charge des 8 dernières semaines</h2>${loadChart()}</div>`;
    h += historyCard() + trendsCards();
    const log = M.st.log.slice().reverse();
    h += `<div class="card"><h2>Journal des ajustements</h2>${log.length ? log.slice(0, 40).map((l) => `<div class="sess"><div class="d">${l.date ? P.fmtDate(l.date) : ''}</div><div class="grow small">${esc(l.text)}</div></div>`).join('') : '<div class="muted">Aucune séance saisie : le plan suit pour l\'instant une courbe moyenne de débutant. Il devient personnel dès les premières saisies.</div>'}</div>`;
    h += `<div class="card"><h2>Pauses déclarées</h2>${S.pauses.map((p, i) => `<div class="row"><div class="grow">${P.fmtDate(p.from)} → ${P.fmtDate(p.to)} · ${esc(p.reason)}</div><button class="btn sm alt" data-act="pause-del" data-i="${i}">Suppr.</button></div>`).join('') || '<div class="muted">Aucune.</div>'}
      <button class="btn sm alt" data-act="pause-add" style="margin-top:8px">Déclarer une pause (maladie, blessure, vacances)</button></div>`;
    h += paceCalc();
    return h;
  }
  const GOAL_TYPES = { time: 'Temps cible', pace: 'Allure cible', continuous: 'Courir X min sans marcher', distance: 'Courir une distance', finish: 'Juste finir' };
  function goalsEditor() {
    const list = S.settings.races;
    return `<div class="card"><h2>Mes objectifs</h2>
      ${list.map((g, i) => `<div class="sess"><div class="d">${P.fmtDate(g.date)}<b>${g.date.slice(2, 4)}</b></div>
        <div class="grow"><div class="t">${esc(g.name)}${g.enabled === false ? ' <span class="pill">désactivé</span>' : ''}</div>
        <div class="tg">${g.distance ? g.distance + ' km · ' : ''}${g.dplus ? g.dplus + ' m D+ · ' : ''}${g.surface === 'trail' ? 'trail' : 'route'} · ${esc(E.goalLabel(engineRace(g)))}</div></div>
        <div class="row" style="gap:4px"><button class="btn sm alt" data-act="goal-up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Monter">↑</button><button class="btn sm alt" data-act="goal-down" data-i="${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Descendre">↓</button><button class="btn sm" data-act="goal-edit" data-i="${i}">Modifier</button></div></div>`).join('')}
      <button class="btn alt block" data-act="goal-edit" data-i="-1">+ Ajouter une course ou un objectif</button>
      <div class="muted small" style="margin-top:6px">Le plan enchaîne tous les objectifs actifs par date, avec récupération après chaque course. L'ordre de la liste sert seulement d'affichage (le premier = objectif principal).</div></div>`;
  }
  function goalForm(i) {
    const g = i >= 0 ? S.settings.races[i] : { name: '', date: P.iso(P.addDays(P.parseDate(M.t), 120)), distance: 10, dplus: 0, surface: 'road', goalType: 'finish', goal: '1:00:00', goalPace: '6:00', goalMinutes: 30, enabled: true };
    const vv = g.id === 'vv';
    return `<h2>${i >= 0 ? 'Modifier' : 'Nouvel'} objectif</h2><div data-goalform="${i}"></div>
      ${i >= 0 ? '<div class="muted small">Chaque modification valide est enregistrée tout de suite.</div>' : ''}
      <label class="field">Nom<input id="gName" value="${esc(g.name)}" placeholder="ex. 10 km de Nîmes"></label>
      ${vv ? `<label class="field">Format Veni Vici<select id="gVariant">${Object.entries(VV_VARIANTS).map(([k, v]) => `<option value="${k}" ${String(g.variant) === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>` : ''}
      <div class="grid2"><label class="field">Date${g.estimated ? ' (estimée)' : ''}<input type="date" id="gDate" value="${esc(g.date)}"></label>
      <label class="field">Surface<select id="gSurface"><option value="road" ${g.surface !== 'trail' ? 'selected' : ''}>Route</option><option value="trail" ${g.surface === 'trail' ? 'selected' : ''}>Trail</option></select></label>
      <label class="field">Distance (km)<input id="gDist" inputmode="decimal" value="${g.distance || ''}"></label>
      <label class="field">D+ (m)<input id="gDplus" inputmode="numeric" value="${g.dplus || 0}"></label></div>
      <label class="field">Type d'objectif<select id="gType">${Object.entries(GOAL_TYPES).map(([k, l]) => `<option value="${k}" ${(g.goalType || 'time') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field">Temps cible (h:mm:ss)<input id="gGoal" value="${esc(g.goal || '')}"></label>
      <label class="field">Allure cible (min:ss/km)<input id="gPace" value="${esc(g.goalPace || '')}"></label>
      <label class="field">Minutes sans marcher<input id="gMin" inputmode="numeric" value="${g.goalMinutes || 30}"></label>
      <label class="field">Actif<select id="gOn"><option value="1" ${g.enabled !== false ? 'selected' : ''}>oui</option><option value="0" ${g.enabled === false ? 'selected' : ''}>non</option></select></label></div>
      <div class="muted small">Seul le champ correspondant au type d'objectif est utilisé.</div>
      <button class="btn block" data-act="goal-save" data-i="${i}">Enregistrer et recalculer</button>
      ${i >= 0 ? `<button class="btn alt block" data-act="goal-del" data-i="${i}" style="color:var(--bad)">Supprimer</button>` : ''}`;
  }
  function chart() {
    const tl = M.st.timeline.filter((x) => x.date);
    const t0 = P.parseDate(S.settings.startDate);
    const lastRace = M.assessments.length ? P.parseDate(M.assessments[M.assessments.length - 1].race.date) : P.addDays(t0, 365);
    const W = 600, H = 180, pad = 30;
    const days = Math.max(30, P.daysBetween(t0, lastRace));
    const pts = [{ d: 0, v: E.curve(0) }].concat(tl.map((x) => ({ d: P.daysBetween(t0, P.parseDate(x.date)), v: x.T10 })));
    const now = P.daysBetween(t0, P.parseDate(M.t));
    pts.push({ d: now, v: M.st.T10 });
    const proj = [];
    for (let w = 0; now + w * 7 <= days; w += 2) proj.push({ d: now + w * 7, v: E.projectT10(M.st.T10, w, 0.85) });
    const goals = M.assessments.filter((x) => x.a.goal && x.a.type !== 'continuous' && x.a.type !== 'finish' && x.a.type !== 'distance').map((x) => ({ d: P.daysBetween(t0, P.parseDate(x.race.date)), v: x.a.goal / P.raceFactor(x.race), name: x.race.short }));
    const vals = pts.concat(proj).concat(goals).map((p) => p.v);
    const lo = Math.min(...vals) * 0.95, hi = Math.max(...vals) * 1.03;
    const X = (d) => pad + (W - pad - 6) * d / days, Y = (v) => 8 + (H - 30) * (v - lo) / (hi - lo);
    const path = (a) => a.map((p, i) => `${i ? 'L' : 'M'}${X(p.d).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
    const ticks = [];
    for (let m = Math.ceil(lo / 300) * 5; m <= hi / 60; m += 5) ticks.push(`<text x="2" y="${Y(m * 60) + 4}" font-size="10" fill="currentColor" opacity=".6">${m}'</text><line x1="${pad}" x2="${W}" y1="${Y(m * 60)}" y2="${Y(m * 60)}" stroke="currentColor" opacity=".08"/>`);
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Courbe de niveau">${ticks.join('')}
      <path d="${path(proj)}" fill="none" stroke="#0f766e" stroke-width="2" stroke-dasharray="5 5"/>
      <path d="${path(pts)}" fill="none" stroke="#c2410c" stroke-width="2.5"/>
      ${goals.map((g) => `<line x1="${X(g.d) - 10}" x2="${X(g.d) + 10}" y1="${Y(g.v)}" y2="${Y(g.v)}" stroke="#dc2626" stroke-width="3"/><text x="${Math.min(W - 70, X(g.d) - 30)}" y="${Y(g.v) - 6}" font-size="10" fill="#dc2626">${esc(g.name)}</text>`).join('')}
      <line x1="${X(now)}" x2="${X(now)}" y1="0" y2="${H - 20}" stroke="currentColor" opacity=".3"/>
      <text x="${pad}" y="${H - 4}" font-size="10" fill="currentColor" opacity=".6">10 km équivalent (min) · ${P.fmtDate(S.settings.startDate, true)} → ${P.fmtDate(P.iso(lastRace), true)}</text></svg>
      <div class="row small"><span>Actuel : <b>${P.fmtClock(M.st.T10)}</b> au 10 km équivalent</span></div>`;
  }
  function loadChart() {
    const mon = P.mondayOf(P.parseDate(M.t));
    const bars = [];
    for (let i = 7; i >= 0; i--) {
      const a = P.iso(P.addDays(mon, -7 * i - 1)), b = P.iso(P.addDays(mon, -7 * i + 6));
      bars.push({ label: P.fmtDate(P.iso(P.addDays(mon, -7 * i))), run: E.load(S.results, [], a, b), other: E.load({}, M.others, a, b) });
    }
    const max = Math.max(1, ...bars.map((x) => x.run + x.other));
    const ratio = E.acwr(S.results, M.others, M.t);
    return `${bars.map((x) => `<div class="row small" style="gap:6px"><span style="width:52px">${x.label}</span><div class="grow" style="display:flex;height:12px;border-radius:4px;overflow:hidden;background:var(--line)"><i style="width:${x.run / max * 100}%;background:#c2410c"></i><i style="width:${x.other / max * 100}%;background:#2563eb"></i></div><span style="width:36px;text-align:right">${Math.round(x.run + x.other)}</span></div>`).join('')}
      <div class="legend"><span><span class="dot" style="background:#c2410c"></span>Course (min × RPE)</span><span><span class="dot" style="background:#2563eb"></span>Autres sports (min × intensité)</span></div>
      <div class="muted small" style="margin-top:6px">${ratio ? `Rapport charge 7 j / moyenne 4 sem. : <b>${ratio.toFixed(2)}</b>${ratio >= 1.5 ? ' : trop haut, semaine allégée.' : ratio >= 1.3 ? ' : élevé, reste prudent.' : ' : correct.'}` : 'Pas encore assez d\'historique pour le rapport de charge.'}</div>`;
  }
  function paceCalc() {
    return `<div class="card"><h2>Calculateur d'allure</h2>
      <div class="grid2"><label class="field">Distance (km)<input id="pcD" inputmode="decimal" value="18"></label><label class="field">D+ (m)<input id="pcDp" inputmode="numeric" value="525"></label></div>
      <div class="grid2"><label class="field">Temps (h:mm:ss)<input id="pcT" value="1:45:00"></label><label class="field">ou allure (min:ss/km)<input id="pcP" placeholder="5:50"></label></div>
      <div id="pcOut" class="verdict"></div></div>`;
  }
  function updatePace() {
    const d = parseFloat(($('#pcD') || {}).value?.replace(',', '.')), dp = parseFloat(($('#pcDp') || {}).value) || 0;
    const t = P.parseTime($('#pcT').value), p = P.parseTime($('#pcP').value);
    const out = $('#pcOut');
    if (!out || !d) return;
    let time = t;
    if (p && !$('#pcT').dataset.touched) time = p * d;
    if (!time) { out.textContent = 'Entre un temps ou une allure.'; return; }
    const keff = P.kmEffort(d, dp);
    out.innerHTML = `Temps <b>${P.fmtGoal(time)}</b> · allure moyenne <b>${T.fmtPace(time / d)}/km</b> · ${(d / (time / 3600)).toFixed(1)} km/h<br>
      Effort équivalent plat (${keff.toFixed(1)} km-effort) : ${T.fmtPace(time / keff)}/km · 10 km plat équivalent ≈ ${P.fmtClock(time / Math.pow(keff / 10, 1.06))}`;
  }

  // ---------- Vue : Montre ----------
  function viewWatch() {
    const next7 = upcoming(14);
    return `<div class="card"><h2>Amazfit Cheetah 2 Ultra : via Intervals.icu</h2>
      <p class="muted">Zepp n'importe pas de fichiers de séance (FIT, TCX…). Le chemin le plus simple et gratuit : l'appli envoie les séances dans ton calendrier Intervals.icu, qui les synchronise vers Zepp, puis vers la montre.</p>
      <ol>
        <li>Crée un compte gratuit sur <b>intervals.icu</b>.</li>
        <li>Dans Intervals.icu : <b>Settings › Developer Settings › API key</b>, copie la clé et colle-la ci-dessous (elle reste sur ce téléphone).</li>
        <li>Dans l'appli <b>Zepp</b> : <b>Profil › Comptes tiers</b>, puis lie <b>Intervals.icu</b>. Ensuite <b>Activité › Mon calendrier › + › Plan de tiers</b> : vérifie que le Cheetah 2 Ultra est dans « appareils supportés ».</li>
        <li>Appuie sur « Envoyer les 14 prochains jours ». Zepp récupère les séances de la semaine.</li>
        <li>Sur la montre : lance <b>Course extérieure</b> (ou Trail) ; la séance du jour est proposée (menu Entraînement / Mon plan).</li>
      </ol>
      <label class="field">Clé API Intervals.icu<input id="ivKey" type="password" autocomplete="off" value="${esc(S.prefs.intervalsKey)}" placeholder="colle ta clé ici"></label>
      <button class="btn green block" data-act="iv-push">Envoyer les 14 prochains jours (${next7.length} séances)</button>
      <div class="muted small" style="margin-top:6px">Testé jusqu'à l'autorisation (le serveur Intervals.icu accepte les appels depuis l'appli) ; pas testé avec un vrai compte ni sur une vraie montre. Si ça échoue, utilise le texte à copier (fiche de séance › « Texte Intervals.icu ») dans le constructeur de séance d'Intervals.icu.</div>
      <h3>Retour automatique de tes séances (montre → appli)</h3>
      <ol class="small">
        <li>Dans Intervals.icu (Safari) : <b>Settings › Connections › Amazfit</b>, coche <b>Download activities</b> et connecte-toi avec <b>le même compte que dans Zepp</b> (même méthode : e-mail, Google ou Apple).</li>
        <li>La clé API ci-dessus sert aussi à relire tes séances. Elle reste sur ce téléphone.</li>
        <li>Après une séance : ouvre <b>Zepp</b> (la montre se synchronise), puis cette appli. La séance apparaît dans <b>Aujourd'hui</b> (« Séance trouvée sur ta montre ») : ajoute ton ressenti et valide.</li>
      </ol>
      <div class="row"><button class="btn sm" data-act="ws-sync">Synchroniser maintenant</button><button class="btn sm alt" data-act="iv-diag-go">Tester la connexion</button></div>
      <div class="muted small" style="margin-top:6px">Passe par la connexion <b>Amazfit</b> d'Intervals.icu, pas par Strava : Strava interdit la relecture de ses activités.</div>
      <details><summary>Secours : créer la séance à la main dans Zepp</summary>
      <ol><li>Zepp › <b>Activité › Plus › Entraînement › Modèles d'entraînement</b> › Course.</li>
      <li>Ajoute un échauffement, puis un bloc <b>Intervalles</b> : travail (durée de course), récupération (durée de marche), nombre de répétitions. Mets la cible d'allure ou de FC indiquée dans la fiche.</li>
      <li>Ajoute le retour au calme, enregistre, synchronise la montre.</li>
      <li>Limite : un bloc applique la même cible à toutes ses répétitions. Les séances de l'appli sont simples (2 durées répétées), donc un bloc suffit presque toujours.</li></ol></details>
      <details><summary>Fréquence cardiaque en direct</summary><p class="muted">La fonction « Heart Rate Push » du Cheetah 2 Ultra transforme la montre en capteur cardio Bluetooth. Un iPhone ne peut pas la lire depuis une appli web (pas de Web Bluetooth sur iOS). Sur iPhone, la FC vient du fichier de la séance (import après coup) ou d'une saisie manuelle.</p></details></div>

      <div class="card"><h2>Garmin : fichiers FIT</h2>
      <button class="btn block" data-act="fit-zip">Télécharger les séances des 14 prochains jours (.zip de FIT)</button>
      <ol>
        <li><b>Via Intervals.icu (le plus simple)</b> : relie Garmin Connect dans Intervals.icu, puis envoie les séances avec le bouton vert ci-dessus. Les 7 prochains jours arrivent sur la montre.</li>
        <li><b>Garmin Connect (ordinateur)</b> : Entraînement › Séances › Importer, choisis le fichier .fit, puis « Envoyer vers l'appareil ».</li>
        <li><b>Câble USB</b> : copie les .fit dans le dossier <code>GARMIN/NewFiles</code> de la montre.</li>
      </ol>
      <div class="muted small">Fichiers validés avec le SDK officiel Garmin (contrôle d'intégrité et décodage).</div></div>

      <div class="card"><h2>Importer la séance faite (FC, allure, arrêts)</h2>
      <ol>
        <li><b>Zepp</b> : ouvre l'activité › ⋯ › <b>Exporter</b> (GPX/TCX selon la version) › <b>Enregistrer dans Fichiers</b>. Ou récupère le FIT depuis Intervals.icu si la synchro Zepp › Intervals.icu est active (Activité › ⋯ › Download original).</li>
        <li><b>Garmin Connect</b> : activité › ⚙ › Exporter l'original (.zip) › Fichiers.</li>
        <li>Dans l'appli : <b>Saisir le résultat</b> › <b>Importer un fichier</b> › va dans Fichiers. FIT, GPX, TCX et ZIP sont acceptés.</li>
      </ol>
      <div class="muted small">Les menus d'export Zepp changent selon les versions : si tu ne trouves pas, la saisie manuelle de la FC moyenne suffit.</div></div>`;
  }

  // ---------- Analyse (lecture seule : rien ici ne modifie le moteur ni le plan) ----------
  const AN = window.Analysis, CH = window.Charts;
  const ZC = ['#94a3b8', '#22c55e', '#eab308', '#f97316', '#dc2626'];
  const KC = { run: '#16a34a', walk: '#93c5fd' };
  const mmss = (sec) => (sec == null || !isFinite(sec) ? '—' : P.fmtClock(Math.round(sec)));
  const paceTxt = (sec) => (sec && isFinite(sec) ? `${mmss(sec)}/km` : '—');
  const trackKey = (id) => 'track:' + id;
  const R = (id) => S.results[id] || (S.freeRuns || {})[id];
  const analysedRuns = () => Object.values(E.training(S.results)).concat(Object.values(S.freeRuns || {}));
  function planCompact(s) {
    return s.segments.map((g, i) => {
      const t = s.targets && s.targets[i];
      return [g.k, Math.round(g.d || g.est || 0), t && t.pace ? Math.round(t.pace[0]) : 0, t && t.pace ? Math.round(t.pace[1]) : 0, t && t.hr ? t.hr[1] : 0];
    });
  }
  const planRows = (r) => (r.plan || []).map(([k, d, p0, p1, hr]) => ({ k, d, tp: p0 ? [p0, p1] : null, thr: hr || null, label: (P.KINDS[k] || P.KINDS.easy).label }));
  async function storeTrack(id, act, r) {
    const tr = AN.resample(act.samples || []);
    if (!tr) return null;
    r.an = AN.summary(tr, T.zones(S.profile), planRows(r));
    r.file = act.format || 'fichier';
    if (tracksCache) tracksCache[id] = JSON.stringify(tr);
    try { await ST.idbPut(trackKey(id), JSON.stringify(tr)); } catch (e) { toast('Trace non enregistrée (stockage indisponible) : seul le résumé est gardé.'); }
    return tr;
  }
  async function loadTrack(id) {
    try { const txt = await ST.idbGet(trackKey(id)); return txt ? JSON.parse(txt) : null; } catch (e) { return null; }
  }
  let tracksCache = null;
  async function loadAllTracks() {
    try {
      const keys = (await ST.idbKeys('track:')) || [];
      const out = {};
      for (const k of keys) out[k.slice(6)] = await ST.idbGet(k);
      tracksCache = out;
    } catch (e) { tracksCache = {}; }
  }

  function historyCard() {
    const list = analysedRuns().sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="card"><h2>Mes séances</h2>${list.length ? list.slice(0, 40).map((r) => `<div class="sess done" data-act="analysis" data-id="${esc(r.id)}" style="cursor:pointer">
      <div class="d">${P.DAY_SHORT[(P.parseDate(r.date).getDay() + 6) % 7]}<b>${P.parseDate(r.date).getDate()}</b></div>
      <div class="grow"><div class="t">${esc(r.title || r.role)}</div>
      <div class="tg">${P.fmtDate(r.date)} · ${r.durationSec ? P.fmtHM(r.durationSec / 60) : '—'}${r.distance ? ` · ${(r.distance / 1000).toFixed(2).replace('.', ',')} km` : ''}${r.rpe ? ` · RPE ${r.rpe}` : ''} · ${esc(r.outcomeLabel || '')}${r.an ? ' · 📈 fichier' : ''}${r.free ? ' · hors plan' : ''}</div></div><span class="muted">›</span></div>`).join('') : '<div class="muted">Aucune séance saisie pour l\'instant.</div>'}
      <div class="muted small">Touche une séance pour son analyse détaillée.</div></div>`;
  }

  // Fiche d'analyse d'une séance.
  async function analysisSheet(id) {
    const r = R(id);
    if (!r) return;
    openSheet('<div class="muted">Chargement de l\'analyse…</div>');
    const tr = await loadTrack(id);
    const an = r.an;
    const zones = T.zones(S.profile);
    let h = `<div class="muted small">${P.DAY_NAMES[(P.parseDate(r.date).getDay() + 6) % 7]} ${P.fmtDate(r.date, true)}</div><h2 style="margin:4px 0">${esc(r.title || 'Séance')}</h2>
      <div class="muted">${esc(r.outcomeLabel || '')}${r.file ? ` · fichier ${esc(r.file)}` : ' · saisie manuelle'}</div>`;
    // Prévu / réalisé (toujours disponible)
    const planned = r.plannedSec || (r.plan ? r.plan.reduce((a, x) => a + x[1], 0) : null);
    h += `<h3>Prévu / réalisé</h3><table class="targets">
      <tr><td>Durée</td><td>${planned ? P.fmtHM(planned / 60) : '—'}</td><td><b>${r.durationSec ? P.fmtHM(r.durationSec / 60) : '—'}</b></td></tr>
      <tr><td>Segments de course tenus</td><td>100 %</td><td><b>${r.completion != null ? Math.round(r.completion * 100) + ' %' : '—'}</b></td></tr>
      <tr><td>Arrêts imprévus</td><td>0</td><td><b>${r.stops ?? '—'}</b></td></tr>
      <tr><td>FC moyenne</td><td>${r.hrCap ? '≤ ' + r.hrCap : '—'}</td><td><b>${r.avgHR || (an && an.avgHR) || '—'}</b></td></tr>
      <tr><td>Effort ressenti</td><td></td><td><b>${r.rpe ? r.rpe + '/10' : '—'}</b></td></tr>
      <tr><td>Plus longue course sans marcher</td><td></td><td><b>${an ? mmss(an.maxRun) + ' (montre)' : r.maxContinuous ? mmss(r.maxContinuous) + ' (déclarée)' : '—'}</b></td></tr>
      ${r.pain ? `<tr><td>Douleur</td><td></td><td><b style="color:var(--bad)">oui ${esc(r.painNote || '')}</b></td></tr>` : ''}</table>`;
    const pr = planRows(r);
    if (pr.length) {
      const tot = pr.reduce((a, x) => a + x.d, 0) || 1;
      h += `<div class="muted small" style="margin-top:6px">Séance prévue</div><div class="strip" style="height:12px">${pr.map((x) => `<i style="flex:${x.d};background:${(P.KINDS[x.k] || P.KINDS.easy).color}"></i>`).join('')}</div>`;
      if (tr) {
        const segs = AN.runWalk(tr);
        h += `<div class="muted small" style="margin-top:4px">Réalisé (montre) : <span style="color:${KC.run}">■</span> course <span style="color:${KC.walk}">■</span> marche</div><div class="strip" style="height:12px">${segs.map((s) => `<i style="flex:${s.end - s.start};background:${KC[s.k]}"></i>`).join('')}</div>`;
        h += `<div class="muted small">Échelle : prévu ${P.fmtHM(tot / 60)}, réalisé ${P.fmtHM((tr.n - 1) * tr.dt / 60)}.</div>`;
      }
    }
    if (!tr) {
      h += `<h3>Analyse détaillée</h3><div class="muted small">${an ? 'Le résumé du fichier est gardé, mais la trace complète n\'est pas sur ce téléphone (sauvegarde importée sans trace ?).' : 'Pas de fichier de la montre pour cette séance. Ajoute-le pour voir allure, FC, zones, temps au km, altitude et dérive cardiaque. Ça ne change pas le plan.'}</div>
        <button class="btn alt block" data-act="an-file" data-id="${esc(id)}">Ajouter le fichier de la montre (analyse seulement)</button>`;
      openSheet(h); return;
    }
    const segs = AN.runWalk(tr);
    const x = Array.from({ length: tr.n }, (_, i) => i * tr.dt / 60);
    const strip = segs.map((s) => ({ x0: s.start / 60, x1: s.end / 60, color: KC[s.k] }));
    const xFmt = (v) => `${Math.round(v)}'`;
    const sumA = an || AN.summary(tr, zones, pr);
    h += `<h3>Résumé du fichier</h3><div class="grid2 small">
      <div>Distance <b>${sumA.dist ? (sumA.dist / 1000).toFixed(2).replace('.', ',') + ' km' : '—'}</b></div><div>Durée <b>${P.fmtHM(sumA.dur / 60)}</b></div>
      <div>Allure moy. <b>${sumA.dist ? paceTxt(sumA.dur / (sumA.dist / 1000)) : '—'}</b></div><div>FC moy./max <b>${sumA.avgHR || '—'} / ${sumA.maxHR || '—'}</b></div>
      <div>Course <b>${mmss(sumA.runSec)}</b> · marche <b>${mmss(sumA.walkSec)}</b></div><div>Plus longue course <b>${mmss(sumA.maxRun)}</b></div>
      <div>D+ <b>${sumA.dplus != null ? sumA.dplus + ' m' : '—'}</b></div><div>Cadence moy. <b>${sumA.cad ? sumA.cad + ' pas/min' : '—'}</b></div></div>`;
    if (tr.d) {
      const v = AN.speeds(tr, 15);
      const pace = v.map((s) => (s > 0.6 ? Math.min(1000 / s, 1200) : null));
      h += `<h3>Allure</h3>${CH.line({ x, series: [{ y: pace, color: '#c2410c' }], invert: true, yMin: Math.max(150, Math.min(...pace.filter(Boolean)) - 15), yMax: Math.min(1200, Math.max(...pace.filter(Boolean)) + 15), yFmt: (v) => mmss(v), xFmt, strip, title: 'Allure', h: 160 })}
        <div class="muted small">Bandeau : <span style="color:${KC.run}">■</span> course, <span style="color:${KC.walk}">■</span> marche (détectées par la cadence ou la vitesse). Allure lissée sur 30 s, plus rapide en haut.</div>`;
    }
    if (tr.hr) {
      const bands = zones ? zones.map((z, i) => ({ y0: z.lo, y1: z.hi, color: ZC[i], label: 'Z' + z.z, op: 0.16 })) : null;
      const hrs = tr.hr.filter(Boolean);
      h += `<h3>Fréquence cardiaque</h3>${CH.line({ x, series: [{ y: tr.hr, color: '#dc2626' }], bands, yMin: Math.min(...hrs) - 8, yMax: Math.max(...hrs) + 8, yFmt: (v) => Math.round(v), xFmt, strip, title: 'FC', h: 160 })}`;
      const zt = AN.zoneTime(tr, zones);
      if (zt) {
        const tot = zt.reduce((a, b) => a + b, 0) || 1;
        h += `<h3>Temps par zone cardiaque</h3>${CH.hbars(zones.map((z, i) => ({ label: 'Z' + z.z, v: zt[i], color: ZC[i], txt: `${mmss(zt[i])} · ${Math.round(100 * zt[i] / tot)} %` })))}
          <div class="muted small">${zones.map((z) => `Z${z.z} ${z.lo}–${z.hi}`).join(' · ')} bpm</div>`;
      } else h += '<div class="muted small">Renseigne ta date de naissance (Profil) pour les zones cardiaques.</div>';
    }
    if (tr.alt) h += `<h3>Profil d'altitude</h3>${CH.line({ x, series: [{ y: tr.alt, color: '#64748b', fill: true }], yFmt: (v) => Math.round(v) + ' m', xFmt, minSpan: 20, title: 'Altitude', h: 120 })}`;
    if (tr.cad) h += `<h3>Cadence</h3>${CH.line({ x, series: [{ y: AN.smooth(tr.cad, 3), color: '#7c3aed' }], refs: [{ y: AN.RUN_CAD, color: '#94a3b8', label: 'seuil course/marche' }], yFmt: (v) => Math.round(v), xFmt, title: 'Cadence', h: 120 })}<div class="muted small">Pas par minute. Au-dessus de ${AN.RUN_CAD} : course.</div>`;
    const sp = AN.splits(tr);
    if (sp.length) {
      const best = Math.min(...sp.map((s) => s.pace || 1e9)), worst = Math.max(...sp.map((s) => s.pace || 0));
      h += `<h3>Temps au kilomètre</h3><table class="targets"><tr><th>km</th><th>Allure</th><th class="small muted">vitesse</th><th>FC</th><th>D+</th></tr>${sp.map((s) => `<tr><td>${s.len < 1000 ? (s.len / 1000).toFixed(2).replace('.', ',') : s.km}</td><td><b>${paceTxt(s.pace)}</b></td>
        <td style="width:30%"><div style="height:8px;border-radius:4px;background:${s.pace === best ? '#16a34a' : '#c2410c'};width:${worst > best ? Math.round(30 + 70 * (worst - s.pace) / (worst - best)) : 100}%"></div></td><td>${s.hr || '—'}</td><td>${s.dplus != null ? s.dplus + ' m' : '—'}</td></tr>`).join('')}</table>`;
    }
    const pva = AN.plannedVsActual(tr, pr).map((row, i) => Object.assign(row, { i })).filter((row) => !['walk', 'warm', 'cool', 'rec'].includes(row.k));
    if (pva.length) {
      const st = (row) => (!row.pace || !row.tp ? '' : row.pace > row.tp[1] * 1.35 ? 'bad' : row.pace > row.tp[1] * 1.03 ? 'warn' : row.pace < row.tp[0] * 0.97 ? 'warn' : 'ok');
      h += `<h3>Prévu / réalisé par intervalle</h3><table class="targets"><tr><th>#</th><th>Prévu</th><th>Allure</th><th>FC</th></tr>${pva.map((row, n) => `<tr><td>${n + 1}</td><td>${esc(row.label)} ${P.fmtShort(row.d)}<div class="muted small">${row.tp ? `${mmss(row.tp[0])}–${mmss(row.tp[1])}` : 'allure libre'}${row.thr ? ` · ≤ ${row.thr}` : ''}</div></td>
        <td><b class="${st(row)}" style="color:${{ ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' }[st(row)] || 'inherit'}">${paceTxt(row.pace)}</b></td><td style="color:${row.thr && row.hr > row.thr ? 'var(--bad)' : 'inherit'}">${row.hr || '—'}</td></tr>`).join('')}</table>
        <div class="muted small">Alignement par le temps depuis le début du fichier : lance la montre en même temps que la séance. Vert : dans la cible ; orange : un peu hors cible ; rouge : nettement plus lent (marche probable).</div>`;
    }
    const dr = AN.drift(tr, segs);
    h += `<h3>Dérive cardiaque</h3>${dr.value == null ? `<div class="muted small">${esc(dr.why)}</div>` : `<div class="verdict ${dr.value < 5 ? 'ok' : dr.value < 10 ? 'warn' : 'bad'}"><b>${dr.value > 0 ? '+' : ''}${dr.value} %</b> : 1re moitié du temps couru ${paceTxt(dr.pace1)} à ${dr.hr1} bpm, 2e moitié ${paceTxt(dr.pace2)} à ${dr.hr2} bpm.<br>${dr.value < 5 ? 'Stable : l\'endurance tient sur cette durée.' : dr.value < 10 ? 'Dérive modérée : chaleur, fatigue ou allure un peu trop rapide.' : 'Forte dérive : allure trop rapide pour ton endurance actuelle, chaleur ou fatigue. Ralentis la prochaine fois.'}</div>`}
      <button class="btn alt block" data-act="an-file" data-id="${esc(id)}" style="margin-top:10px">Remplacer le fichier (analyse seulement)</button>
      <div class="muted small">L'analyse ne modifie pas le plan : seule la saisie (ressenti, arrêts, douleur) compte pour l'adaptation.</div>`;
    openSheet(h);
  }
  let anTarget = null;
  async function importForAnalysis(file) {
    const id = anTarget, r = R(id);
    if (!r) return;
    try {
      const act = await IM.readFile(file);
      const tr = await storeTrack(id, act, r);
      if (!tr) { toast('Fichier lu mais sans points exploitables.'); return; }
      save(); toast('Fichier ajouté à l\'analyse. Le plan n\'a pas changé.');
      analysisSheet(id);
    } catch (e) { toast('Fichier non lu : ' + e.message, 6000); }
  }

  // ---------- Tendances ----------
  let trendCache = null;
  function weekBins() {
    const res = analysedRuns();
    if (!res.length) return null;
    const first = res.map((r) => r.date).sort()[0];
    const from = P.mondayOf(P.parseDate(first < S.settings.startDate ? first : S.settings.startDate));
    const to = P.mondayOf(P.parseDate(M.t));
    const weeks = [];
    for (let d = from; d <= to; d = P.addDays(d, 7)) weeks.push({ mon: P.iso(d), end: P.iso(P.addDays(d, 6)) });
    return { res, weeks: weeks.slice(-26) };
  }
  function predictionHistory(weeks) {
    const key = JSON.stringify([M.t, Object.values(S.results).map((r) => r.savedAt).sort(), S.settings.races, S.pauses]);
    if (trendCache && trendCache.key === key) return trendCache.v;
    const races = S.settings.races.filter((g) => g.enabled !== false).map(engineRace);
    const out = races.map((race) => ({ race, pts: [] }));
    for (const w of weeks) {
      const d = w.end < M.t ? w.end : M.t;
      const others = M.others.filter((o) => o.date <= d);
      const st = E.replay(S.results, S.pauses, d, { others, impactLimited: S.settings.impactLimited });
      const nRes = Object.values(E.training(S.results)).filter((r) => r.date <= d).length;
      races.forEach((race, i) => { if (race.date > d) { const a = E.assess(race, st, d, nRes); out[i].pts.push({ d, predicted: a.predicted, goal: a.goal, prob: a.prob, type: a.type }); } });
    }
    trendCache = { key, v: out };
    return out;
  }
  function trendsCards() {
    const wb = weekBins();
    if (!wb) return `<div class="card"><h2>Analyse de tes courses</h2><div class="muted">Les graphiques (volume, plus longue course sans marcher, cardio, zones, effort, charge, pronostics) se rempliront après tes premières séances saisies. Importe le fichier de la montre pour le détail : course/marche, zones, efficacité.</div></div>`;
    const { res, weeks } = wb;
    const zones = T.zones(S.profile);
    const lab = (w) => P.fmtDate(w.mon).replace(/\s.*/, '') + '/' + (P.parseDate(w.mon).getMonth() + 1);
    const inW = (w) => res.filter((r) => r.date >= w.mon && r.date <= w.end);
    let h = '<div class="card"><h2>Analyse de tes courses</h2><div class="muted small">Lecture seule : ces graphiques ne changent pas le plan.</div></div>';
    // Volume
    const vol = weeks.map((w) => {
      const rs = inW(w);
      let run = 0, walk = 0, unk = 0, km = 0, dp = 0;
      for (const r of rs) {
        const tot = (r.durationSec || (r.an && r.an.dur) || 0) / 60;
        if (r.an) { run += r.an.runSec / 60; walk += r.an.walkSec / 60; unk += Math.max(0, tot - (r.an.runSec + r.an.walkSec) / 60); } else unk += tot;
        km += (r.distance || (r.an && r.an.dist) || 0) / 1000;
        dp += (r.an && r.an.dplus) || 0;
      }
      return { label: lab(w), run, walk, unk, km, dp };
    });
    h += `<div class="card"><h3>Volume par semaine (minutes)</h3>${CH.bars({ groups: vol.map((v) => ({ label: v.label, parts: [{ v: v.run, color: KC.run }, { v: v.walk, color: KC.walk }, { v: v.unk, color: '#cbd5e1' }] })), yFmt: (v) => Math.round(v), legend: [[KC.run, 'course'], [KC.walk, 'marche'], ['#cbd5e1', 'non détaillé (pas de fichier)']] })}
      <h3>Distance par semaine (km)</h3>${CH.bars({ groups: vol.map((v) => ({ label: v.label, parts: [{ v: v.km, color: '#0f766e' }] })), yFmt: (v) => f1(v) })}
      ${vol.some((v) => v.dp) ? `<h3>D+ par semaine (m)</h3>${CH.bars({ groups: vol.map((v) => ({ label: v.label, parts: [{ v: v.dp, color: '#b45309' }] })), yFmt: (v) => Math.round(v) })}` : ''}</div>`;
    // Plus longue course sans marcher
    const byDate = res.slice().sort((a, b) => a.date.localeCompare(b.date));
    const t0 = P.parseDate(byDate[0].date);
    const dx = (r) => P.daysBetween(t0, P.parseDate(r.date));
    const dateFmt = (v) => P.fmtDate(P.iso(P.addDays(t0, Math.round(v))));
    const lr = byDate.filter((r) => (r.an && r.an.maxRun) || r.maxContinuous);
    if (lr.length) {
      const best = Math.max(...lr.map((r) => (r.an && r.an.maxRun) || r.maxContinuous));
      h += `<div class="card"><h3>Plus longue course sans marcher</h3>${CH.line({ x: lr.map(dx), series: [{ y: lr.map((r) => ((r.an && r.an.maxRun) || r.maxContinuous) / 60), color: '#16a34a', dots: true, width: 2.2 }], refs: [{ y: 20 / 60, color: '#64748b', label: 'départ : 20 s' }], yMin: 0, yFmt: (v) => mmss(v * 60), xFmt: dateFmt, title: 'Plus longue course' })}
        <div class="small">Record : <b>${mmss(best)}</b> sans marcher (départ : 20 s). Valeur de la montre si fichier importé, sinon celle que tu as saisie.</div></div>`;
    }
    // Efficacité et FC
    const refHR = zones ? Math.round((zones[1].lo + zones[1].hi) / 2) : 140;
    const ef = byDate.filter((r) => r.an && r.an.ef);
    const hrS = byDate.filter((r) => r.avgHR || (r.an && r.an.avgHR));
    if (ef.length || hrS.length) {
      h += '<div class="card">';
      if (ef.length) h += `<h3>Efficacité : allure à ${refHR} bpm</h3>${CH.line({ x: ef.map(dx), series: [{ y: ef.map((r) => 60000 / (r.an.ef * refHR)), color: '#0f766e', dots: true }], invert: true, yFmt: (v) => mmss(v), xFmt: dateFmt, title: 'Efficacité' })}
        <div class="muted small">Allure que tu tiens pour ${refHR} bpm (milieu de ta zone 2), calculée sur le temps couru de chaque fichier. Plus haut = plus rapide pour le même cœur : c'est le signe le plus fiable de progrès d'endurance. Estimation, sensible à la chaleur et au terrain.</div>`;
      if (hrS.length) h += `<h3>FC moyenne et maximale</h3>${CH.line({ x: hrS.map(dx), series: [{ y: hrS.map((r) => r.avgHR || r.an.avgHR), color: '#dc2626', dots: true, label: 'moyenne' }, { y: hrS.map((r) => (r.an && r.an.maxHR) || null), color: '#f97316', dots: true, dash: '4 3', label: 'maximale (fichier)' }], yFmt: (v) => Math.round(v), xFmt: dateFmt, title: 'FC' })}`;
      h += '</div>';
    }
    // Zones par semaine
    const zw = weeks.map((w) => { const z = [0, 0, 0, 0, 0]; for (const r of inW(w)) if (r.an && r.an.zones) r.an.zones.forEach((v, i) => { z[i] += v / 60; }); return { label: lab(w), z }; });
    if (zw.some((w) => w.z.some(Boolean))) h += `<div class="card"><h3>Temps par zone cardiaque, par semaine (min)</h3>${CH.bars({ groups: zw.map((w) => ({ label: w.label, parts: w.z.map((v, i) => ({ v, color: ZC[i] })) })), yFmt: (v) => Math.round(v), legend: ZC.map((c, i) => [c, 'Z' + (i + 1)]) })}<div class="muted small">En endurance, l'essentiel doit rester en Z1-Z2.</div></div>`;
    // RPE
    const rp = byDate.filter((r) => r.rpe);
    if (rp.length) {
      const ma = rp.map((_, i) => { const w = rp.slice(Math.max(0, i - 4), i + 1); return w.reduce((a, r) => a + r.rpe, 0) / w.length; });
      h += `<div class="card"><h3>Effort ressenti (RPE)</h3>${CH.line({ x: rp.map(dx), series: [{ y: rp.map((r) => r.rpe), color: '#a855f7', dots: true, width: 0.01, label: 'séance' }, { y: ma, color: '#7c3aed', width: 2.2, label: 'moyenne des 5 dernières' }], yMin: 0, yMax: 10, yTicks: [2, 4, 6, 8, 10], yFmt: (v) => v, xFmt: dateFmt, title: 'RPE' })}</div>`;
    }
    // Charge + ACWR
    const ld = weeks.map((w) => ({ label: lab(w), run: E.load(S.results, [], P.iso(P.addDays(P.parseDate(w.mon), -1)), w.end), other: E.load({}, M.others, P.iso(P.addDays(P.parseDate(w.mon), -1)), w.end), acwr: E.acwr(S.results, M.others, w.end < M.t ? w.end : M.t) }));
    h += `<div class="card"><h3>Charge par semaine et rapport de charge</h3>${CH.bars({ groups: ld.map((w) => ({ label: w.label, parts: [{ v: w.run, color: '#c2410c' }, { v: w.other, color: '#2563eb' }] })), yFmt: (v) => Math.round(v), line: { values: ld.map((w) => w.acwr), color: '#0f172a', ref: 1.5, max: 2, fmt: (v) => v.toFixed(1) }, legend: [['#c2410c', 'course'], ['#2563eb', 'badminton / autres'], ['#0f172a', 'rapport 7 j / 4 sem. (seuil 1,5)']] })}</div>`;
    // Pronostics
    const ph = predictionHistory(weeks);
    for (const { race, pts } of ph) {
      if (pts.length < 2) continue;
      const xs = pts.map((p) => P.daysBetween(t0, P.parseDate(p.d)));
      const timed = pts[0].type === 'time' || pts[0].type === 'pace';
      h += `<div class="card"><h3>${esc(race.short || race.name)} : ${timed ? 'pronostic et objectif' : 'probabilité de réussite'}</h3>${timed
        ? CH.line({ x: xs, series: [{ y: pts.map((p) => p.predicted / 60), color: '#c2410c', dots: true, label: 'pronostic' }], refs: [{ y: pts[pts.length - 1].goal / 60, color: '#dc2626', label: 'objectif ' + P.fmtGoal(pts[pts.length - 1].goal) }], invert: true, yFmt: (v) => P.fmtGoal(v * 60), xFmt: dateFmt, left: 48, title: 'Pronostic' })
        : CH.line({ x: xs, series: [{ y: pts.map((p) => p.prob * 100), color: '#0f766e', dots: true }], yMin: 0, yMax: 100, yFmt: (v) => Math.round(v) + ' %', xFmt: dateFmt, title: 'Probabilité' })}
        <div class="muted small">Recalculé semaine par semaine avec les séances saisies à cette date. ${timed ? `Probabilité actuelle : ${probTxt(pts[pts.length - 1].prob)}.` : ''}</div></div>`;
    }
    return h;
  }
  const f1 = (v) => (Math.round(v * 10) / 10).toString().replace('.', ',');

  // ---------- Montre : récupération automatique via Intervals.icu ----------
  const actCache = {};
  let syncing = false, lastAuto = 0;
  function watchCandidates(from) {
    const ids = new Set(), out = [];
    for (const s of Object.values(S.cache).concat(M.all)) {
      if (!s || ids.has(s.id)) continue;
      ids.add(s.id);
      if (S.results[s.id] || s.date < from || s.date > M.t || (!s.raceDay && !(s.segments || []).length)) continue;
      out.push(s);
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  function intensityOf(hr) {
    const z = T.zones(S.profile);
    if (!z || !hr) return 'moyenne';
    return hr >= z[3].lo ? 'haute' : hr >= z[1].lo ? 'moyenne' : 'faible';
  }
  async function syncWatch(manual) {
    const key = S.prefs.intervalsKey;
    if (!key) { if (manual) toast('Colle d\'abord ta clé API Intervals.icu (onglet Montre).', 6000); return; }
    if (syncing) return;
    if (!manual && (Date.now() - lastAuto < 10 * 60e3 || navigator.onLine === false)) return;
    syncing = true; lastAuto = Date.now();
    if (manual && $('#wsLine')) $('#wsLine').textContent = 'Synchronisation…';
    try {
      if (!M) compute();
      const from = WS.since(S.watch.lastSync, M.t);
      const list = await WS.fetchActivities(key, from, M.t);
      const imported = new Set(Object.values(S.results).concat(Object.values(S.freeRuns)).map((r) => r.ivId).filter(Boolean));
      const news = WS.fresh(list, S.watch, imported);
      let nNew = 0, nEmpty = 0;
      for (const it of news) {
        if (it.kind === 'other') { S.watch.seen[it.id] = 'autre sport'; continue; }
        if (it.kind === 'run' || it.kind === 'walk') {
          const act = WS.streamsToActivity(it, await WS.fetchStreams(key, it.id));
          if (act) { actCache[it.id] = act; it.status = 'new'; it.hasHR = act.hasHR; nNew++; } else { it.status = 'empty'; it.why = 'nostreams'; nEmpty++; }
        } else if (it.kind === 'stub') { it.status = 'empty'; it.why = 'restricted'; nEmpty++; } else { it.status = 'new'; nNew++; }
        S.watch.items[it.id] = it;
      }
      const runs = news.filter((it) => it.status === 'new' && (it.kind === 'run' || it.kind === 'walk'));
      const claimed = new Set(Object.values(S.watch.items).map((i) => i.sessionId).filter(Boolean));
      const m = WS.match(runs, watchCandidates(WS.addDays(from, -3)).filter((s) => !claimed.has(s.id)), M.t);
      for (const it of runs) Object.assign(it, m[it.id]);
      S.watch.lastSync = M.t; S.watch.lastAt = Date.now(); S.watch.error = null;
      save(true);
      if (manual) toast(nNew ? `${nNew} nouvelle(s) activité(s) trouvée(s) : voir « Aujourd'hui ».` : nEmpty ? 'Activité trouvée, mais sans données détaillées : voir le message dans « Aujourd\'hui ».' : 'Rien de nouveau sur Intervals.icu.', 6000);
    } catch (e) {
      S.watch.error = e.message; S.watch.lastAt = Date.now(); save(true);
      if (manual) toast(e.message, 8000);
    } finally { syncing = false; softRerender(); }
  }
  const MANUAL_FIT = 'Ouvre intervals.icu dans Safari › l\'activité › onglet <b>Data</b> › <b>Download FIT</b> (fichier original) › « Enregistrer dans Fichiers », puis dans l\'appli : <b>Saisir le résultat › Importer le fichier de la montre</b>.';
  function watchCards() {
    if (!S.prefs.intervalsKey) return '';
    const rank = (it) => (it.status === 'empty' ? 2 : it.kind === 'racket' ? 1 : 0);
    const items = Object.values(S.watch.items).sort((a, b) => rank(a) - rank(b) || String(b.start).localeCompare(String(a.start)));
    const when = S.watch.lastAt ? new Date(S.watch.lastAt).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : null;
    let h = `<div class="card"><div class="row"><div class="grow small" id="wsLine">⌚ Montre (via Intervals.icu) : ${when ? `dernière synchro ${esc(when)}` : 'pas encore synchronisée'}${S.watch.error ? `<div style="color:var(--bad)">${esc(S.watch.error)}</div>` : ''}</div><button class="btn sm alt" data-act="ws-sync">Synchroniser</button></div>`;
    for (const it of items) {
      const day = `${P.DAY_NAMES[(P.parseDate(it.date).getDay() + 6) % 7]} ${P.fmtDate(it.date)}`;
      const facts = [it.dur ? P.fmtHM(it.dur / 60) : null, it.dist && it.kind !== 'racket' ? (it.dist / 1000).toFixed(2).replace('.', ',') + ' km' : null, it.avgHR ? `FC ${it.avgHR}` : null].filter(Boolean).join(' · ');
      if (it.status === 'empty') {
        h += `<div class="verdict warn" style="margin-top:10px"><b>Activité du ${esc(day)}</b> (${esc(it.type || 'type inconnu')}, source : ${esc(WS.sourceName(it.source))}) trouvée, mais Intervals.icu ne donne pas son détail${it.why === 'restricted' ? ' : elle vient d\'une source qui interdit la relecture (Strava, et bientôt Garmin). Dans Intervals.icu, connecte plutôt <b>Amazfit</b> directement (Settings › Connections).' : ' (pas de courbe de FC ni de distance).'}<br>À la place : ${MANUAL_FIT}
          <div class="row" style="margin-top:6px"><button class="btn sm alt" data-act="ws-ack" data-id="${esc(it.id)}">Compris</button></div></div>`;
        continue;
      }
      if (it.kind === 'racket') {
        h += `<div style="margin-top:12px"><b>⌚ ${esc(it.type || 'Sport de raquette')} trouvé sur ta montre</b><div class="muted small">${esc(day)} · ${esc(facts)}</div>
          <div class="muted small">Le compter dans ta charge (à la place de la séance du planning ce jour-là, s'il y en a une) ?</div>
          <div class="row" style="margin-top:6px"><button class="btn sm" data-act="ws-racket" data-id="${esc(it.id)}">Compter dans la charge</button><button class="btn sm alt" data-act="ws-ignore" data-id="${esc(it.id)}">Ignorer</button></div></div>`;
        continue;
      }
      const sess = it.sessionId && !S.results[it.sessionId] ? findSession(it.sessionId) : null;
      const near = watchCandidates(P.iso(P.addDays(P.parseDate(it.date), -7))).filter((s) => s.date <= P.iso(P.addDays(P.parseDate(it.date), 7)) && (!sess || s.id !== sess.id));
      const opt = (v, l, sel) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(l)}</option>`;
      h += `<div style="margin-top:12px"><b>⌚ Séance trouvée sur ta montre</b><div class="muted small">${esc(day)} · ${it.kind === 'walk' ? 'marche' : 'course'} · ${esc(facts)}${it.hasHR === false ? ' · pas de FC' : ''}</div>
        <div class="small" style="margin:4px 0">${sess ? `Correspond à : <b>${esc(sess.title)}</b> (${it.diff ? `prévue le ${P.fmtDate(sess.date)}` : 'prévue ce jour-là'})` : 'Aucune séance prévue non saisie autour de cette date.'}</div>
        <select data-ws="${esc(it.id)}" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--line);background:var(--bg)">
          ${sess ? opt(sess.id, `${P.fmtDate(sess.date)} : ${sess.title}`, true) : ''}${near.map((s) => opt(s.id, `${P.fmtDate(s.date)} : ${s.title}`)).join('')}
          ${opt('libre', 'Séance libre (hors plan, compte dans la charge)', !sess)}${opt('analyse', 'Analyse seulement (ne compte pas)')}</select>
        <div class="row" style="margin-top:6px"><button class="btn sm" data-act="ws-go" data-id="${esc(it.id)}">Valider</button><button class="btn sm alt" data-act="ws-ignore" data-id="${esc(it.id)}">Ignorer</button></div>
        <div class="muted small">${sess ? 'Séance du plan : tu ajoutes seulement ton ressenti (et une douleur éventuelle), le reste est pré-rempli.' : 'Séance libre : compte dans ta charge, pas dans la progression du plan. Analyse seulement : juste les graphiques.'}</div></div>`;
    }
    return h + '</div>';
  }
  async function watchGo(id) {
    const it = S.watch.items[id];
    if (!it) return;
    const sel = [...document.querySelectorAll('select[data-ws]')].find((x) => x.dataset.ws === id);
    const choice = sel ? sel.value : it.sessionId || 'libre';
    let act = actCache[id];
    if (!act) {
      toast('Récupération des données de la montre…');
      try { act = WS.streamsToActivity(it, await WS.fetchStreams(S.prefs.intervalsKey, id)); } catch (e) { toast(e.message, 8000); return; }
      if (act) actCache[id] = act;
    }
    if (!act) { it.status = 'empty'; it.why = 'nostreams'; save(true); rerender(); return; }
    if (choice === 'libre' || choice === 'analyse') { await saveFree(it, act, choice); return; }
    const s = findSession(choice);
    if (!s) return;
    if (S.results[s.id] && !confirm('Cette séance a déjà une saisie : la remplacer par les données de la montre ?')) return;
    feedbackSheet(s.id, null, { watch: true });
    FB.watchId = id;
    applyActivity(act);
  }
  async function saveFree(it, act, how) {
    const id = 'libre-' + it.id;
    const r = { id, date: it.date, free: how, title: `${it.kind === 'walk' ? 'Marche' : 'Course'} hors plan (montre)`, durationSec: act.duration || null, distance: act.distance || null, avgHR: act.avgHR || null, ivId: it.id, savedAt: new Date().toISOString(), outcomeLabel: how === 'libre' ? 'séance libre' : 'analyse seulement' };
    S.freeRuns[id] = r;
    await storeTrack(id, act, r);
    if (how === 'libre') S.extraOthers.push({ id: 'iv-' + it.id, date: it.date, sport: it.kind === 'walk' ? 'Marche (montre)' : 'Course libre (montre)', minutes: Math.round((act.duration || 0) / 60), intensity: intensityOf(act.avgHR) });
    S.watch.seen[it.id] = how; delete S.watch.items[it.id];
    save(); rerender();
    toast(how === 'libre' ? 'Séance libre ajoutée : elle compte dans la charge, pas dans la progression du plan. Analyse dans Progrès › Mes séances.' : 'Ajoutée à l\'analyse seulement (Progrès › Mes séances). Le plan ne change pas.', 7000);
  }
  function watchRacket(id) {
    const it = S.watch.items[id];
    if (!it) return;
    const minutes = Math.round((it.dur || 0) / 60);
    const sched = M.others.find((o) => o.date === it.date && o.implicit && /badminton/i.test(o.sport));
    if (sched) S.otherLog[sched.id] = { date: it.date, sport: sched.sport, minutes, intensity: sched.intensity };
    else S.extraOthers.push({ id: 'iv-' + id, date: it.date, sport: it.type || 'Badminton', minutes, intensity: intensityOf(it.avgHR) });
    S.watch.seen[id] = 'charge'; delete S.watch.items[id];
    save(); rerender();
    toast(`${minutes} min comptées dans ta charge${sched ? ' (à la place des ' + sched.minutes + ' min du planning)' : ''}.`, 6000);
  }
  async function runIvDiag() {
    const el = $('#ivDiag');
    if (!el) return;
    if (!S.prefs.intervalsKey) { el.innerHTML = '<b style="color:var(--bad)">Pas de clé API</b> : colle-la dans l\'onglet Montre.'; return; }
    el.textContent = 'Test en cours…';
    const ok = (b) => (b ? '<b style="color:var(--ok)">OK</b>' : '<b style="color:var(--bad)">échec</b>');
    try {
      const d = await WS.diagnose(S.prefs.intervalsKey, M.t);
      const kinds = { run: 'course', walk: 'marche', racket: 'raquette', other: 'autre', stub: 'vide' };
      let h = `Clé API ${ok(d.auth)} · ${d.n} activité(s) sur 30 jours${d.n ? ` (${Object.entries(d.kinds).map(([k, n]) => `${n} ${kinds[k] || k}`).join(', ')})` : ''}<br>Sources : ${Object.entries(d.sources).map(([k, n]) => `${esc(k)} (${n})`).join(', ') || '—'}`;
      if (d.tested) h += `<br>Détail de la plus récente (${P.fmtDate(d.tested.date)}, ${esc(WS.sourceName(d.tested.source))}) : ${d.streams.ok ? `${ok(true)} ${d.streams.points} points · FC ${d.streams.hr ? 'oui' : 'non'} · distance ${d.streams.dist ? 'oui' : 'non'} · altitude ${d.streams.alt ? 'oui' : 'non'} · cadence ${d.streams.cad ? 'oui' : 'non'}` : `<b style="color:var(--bad)">vide</b>`}`;
      h += '<br><b>' + (!d.n ? 'Aucune activité : dans Intervals.icu, vérifie Settings › Connections › Amazfit (même compte que Zepp), puis ouvre Zepp pour synchroniser la montre.'
        : d.tested && d.streams.ok ? (d.streams.hr ? 'Tout fonctionne : tes séances arriveront automatiquement.' : 'Ça fonctionne, mais sans FC : vérifie que la montre mesure la FC pendant la séance.')
          : d.tested ? `Les activités arrivent vides. ${MANUAL_FIT}` : d.stubs ? 'Seulement des activités vides (source restreinte, Strava probablement) : connecte Amazfit directement dans Intervals.icu.' : 'Aucune course ou marche récente pour tester le détail.') + '</b>';
      el.innerHTML = h;
    } catch (e) {
      el.innerHTML = `${ok(false)} : ${esc(e.message)}`;
    }
  }

  // ---------- Séances de réglage (jamais enregistrées comme entraînement) ----------
  const RG = window.Reglages;
  const REG_KEY = 'rtw.reglages';
  const regDone = () => { try { return JSON.parse(ST.lsGet(REG_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function viewReglages() {
    const done = regDone();
    const native = RG.isNative(), andro = RG.androidOnly(native);
    const item = (d) => `<div class="sess" data-act="reg-open" data-id="${d.id}" style="cursor:pointer"><div class="grow"><div class="t">${esc(d.title)}${done[d.id] ? ' <span class="pill">fait</span>' : ''}</div>
        <div class="tg">${d.noPlay ? 'envoi à la montre' : `${Math.round(RG.total(d) / 60)} min`} · ${esc(d.where)}</div></div><span class="muted">›</span></div>`;
    return `<div class="card" id="reglages"><h2>Séances de test / réglages</h2>
      <div class="muted small">${native ? '' : '6 tests pour l\'iPhone. '}Quelques minutes chacune, pour vérifier le son, l'écran éteint, le GPS, le cardio et la montre avant de vraies séances. <b>Rien n'est enregistré dans ton entraînement</b> : aucun effet sur le plan, la charge, le niveau ou les prévisions. Tu peux les faire dans le désordre, en partie seulement, et arrêter quand tu veux.</div>
      ${RG.visible(native).map(item).join('')}
      ${andro.length ? `<details style="margin-top:8px"><summary class="muted">Android uniquement (${andro.length} tests, appli Android)</summary>
        <div class="muted small">Ces tests vérifient l'appli Android (séance écran éteint, cardio Bluetooth en direct). Ils ne servent à rien sur iPhone.</div>${andro.map(item).join('')}</details>` : ''}</div>`;
  }
  function regSheet(id) {
    const d = RG.find(id); if (!d) return;
    const hasKey = !!S.prefs.intervalsKey;
    openSheet(`<h2>Test : ${esc(d.title)}</h2>
      <div class="muted small">${esc(d.where)} · ${d.noPlay ? 'mini-séance de 4 min sur la montre' : `${Math.round(RG.total(d) / 60)} min`} · rien n'est enregistré dans ton entraînement</div>
      <p>${esc(d.what)}</p>
      <h3>À vérifier</h3><ol class="small">${d.check.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
      ${d.noPlay
        ? `<div class="row"><button class="btn sm" data-act="reg-fit" data-id="${d.id}">Fichier FIT (Garmin)</button><button class="btn sm" data-act="reg-iv" data-id="${d.id}" ${hasKey ? '' : 'disabled'}>Envoyer à Intervals.icu</button></div>
          ${hasKey ? '' : '<div class="muted small">Pour Intervals.icu, colle d\'abord ta clé API dans l\'onglet Montre.</div>'}`
        : `<button class="btn block" data-act="reg-play" data-id="${d.id}">▶ Lancer le test</button>`}
      <div class="muted small" style="margin-top:8px">Tu peux arrêter à tout moment : aucune séance « incomplète », aucune pénalité.</div>`);
  }
  function regPlay(id) {
    const d = RG.find(id); if (!d) return;
    closeSheet();
    window.Player.open(RG.session(d, M.t), { named: false, gpsKm: !!d.gps, test: true }, (data) => regEnd(d, data));
  }
  function regEnd(d, data) {
    const done = regDone(); done[d.id] = P.iso(new Date()); ST.lsSet(REG_KEY, JSON.stringify(done));
    const sec = data && data.durationSec ? data.durationSec : 0;
    openSheet(`<h2>Test terminé</h2><div class="muted small">${esc(d.title)} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}${data && data.distance ? ` · ${(data.distance / 1000).toFixed(2)} km` : ''}${data && data.avgHR ? ` · ${data.avgHR} bpm` : ''}</div>
      <p>Rien n'a été enregistré dans ton entraînement.</p>
      <h3>As-tu pu vérifier ?</h3><ol class="small">${d.check.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>
      <div class="row"><button class="btn alt grow" data-act="reg-play" data-id="${d.id}">Refaire</button><button class="btn grow" data-act="close">OK</button></div>`);
    if (tab === 'profile') render();
  }

  // ---------- Vue : Profil ----------
  function viewProfile() {
    const p = S.profile;
    const age = T.age(p), mx = T.hrMax(p), zs = T.zones(p), bmi = T.bmi(p);
    return `<div class="card"><h2>Profil</h2>
      <div class="grid2"><label class="field">Prénom<input data-prof="name" value="${esc(p.name)}"></label>
      <label class="field">Date de naissance<input type="date" data-prof="dob" value="${esc(p.dob)}"></label>
      <label class="field">Poids (kg)<input inputmode="decimal" data-prof="weight" value="${esc(p.weight)}"></label>
      <label class="field">Taille (cm)<input inputmode="numeric" data-prof="height" value="${esc(p.height)}"></label>
      <label class="field">FC max (bpm)<input inputmode="numeric" data-prof="hrMax" value="${esc(p.hrMax)}" placeholder="${age ? 220 - age + ' (220 − âge)' : 'auto'}"></label>
      <label class="field">FC repos (bpm)<input inputmode="numeric" data-prof="hrRest" value="${esc(p.hrRest)}" placeholder="optionnel"></label></div>
      <div class="muted small">${age ? `${age} ans · ` : ''}FC max utilisée : ${mx ? mx + ' bpm' + (p.hrMax ? ' (saisie)' : ' (estimée 220 − âge, ±10 bpm : un test terrain est plus fiable)') : 'inconnue : renseigne ta date de naissance'}${bmi ? ` · IMC ${bmi.toFixed(1)}` : ''}</div>
      ${bmi && bmi >= 27 ? '<div class="muted small">Avec ce poids, l\'impact sur les tendons est plus fort : la progression de la course reste volontairement lente, privilégie les surfaces souples.</div>' : ''}
      ${zs ? `<table class="targets" style="margin-top:8px">${zs.map((z) => `<tr><td>Z${z.z}</td><td>${z.lo}–${z.hi} bpm</td><td class="muted">${['récup', 'endurance', 'tempo', 'seuil', 'VMA'][z.z - 1]}</td></tr>`).join('')}</table><div class="muted small">${p.hrRest ? 'Méthode Karvonen (FC de réserve).' : '% de FC max.'}</div>` : ''}</div>

      <div class="card"><h2>Autres sports (planning hebdo)</h2>
      ${S.settings.otherSports.map((o, i) => `<div class="row" style="margin-bottom:6px">
        <select data-os="${i}" data-f="day">${P.DAY_SHORT.map((n, d) => `<option value="${d}" ${o.day === d ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input data-os="${i}" data-f="sport" value="${esc(o.sport)}" style="width:100px">
        <input data-os="${i}" data-f="minutes" inputmode="numeric" value="${o.minutes}" style="width:56px"> min
        <select data-os="${i}" data-f="intensity">${['faible', 'moyenne', 'haute'].map((x) => `<option ${o.intensity === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <button class="btn sm alt" data-act="os-del" data-i="${i}">×</button></div>`).join('')}
      <button class="btn sm alt" data-act="os-add">+ Ajouter</button>
      <div class="muted small" style="margin-top:6px">Compté dans la charge et la fatigue. Pas de séance de course dure le jour ou le lendemain d'une séance « haute ».</div>
      <label class="row small" style="margin-top:8px"><input type="checkbox" data-set="impactLimited" ${S.settings.impactLimited ? 'checked' : ''}> Progression prudente de l'impact (recommandé : ton cardio est meilleur que ta tolérance à la course)</label>
      <label class="row small"><input type="checkbox" data-set="cautious" ${S.settings.cautious ? 'checked' : ''}> Semaine allégée toutes les 3 semaines au lieu de 4</label></div>

      ${viewReglages()}
      <div class="card"><h2>Guidage vocal</h2>
      <label class="row"><input type="checkbox" data-pref="named" ${S.prefs.named ? 'checked' : ''}> Annonces avec ton prénom</label>
      <label class="row"><input type="checkbox" data-pref="gpsKm" ${S.prefs.gpsKm ? 'checked' : ''}> Annonce de chaque km par GPS (écran allumé seulement)</label>
      <details><summary>Ce qui marche écran verrouillé sur iPhone (honnêtement)</summary>
      <ul class="muted small">
        <li>La séance est convertie en <b>une seule piste audio</b> (voix française enregistrée + bips). Une fois lancée, elle continue écran verrouillé, comme un podcast. Les annonces suivent le temps de la séance, pas ta position.</li>
        <li>Le GPS et les annonces kilométriques <b>s'arrêtent quand l'écran est verrouillé</b> (limite de Safari). Ta montre enregistre GPS et FC : importe son fichier après.</li>
        <li>« Pause » sur l'écran verrouillé met la piste en pause : la séance reprend où elle était.</li>
        <li>La piste coupe la musique d'une autre appli (Spotify…) : iOS ne permet pas à une appli web de mixer.</li>
        <li>Bug connu d'iOS 26 : depuis l'icône de l'écran d'accueil, l'audio peut ne pas démarrer après une réouverture de l'appli. Si rien ne sort, ferme l'appli (balayage) et relance, ou ouvre la séance dans Safari.</li>
        <li>Si tu sautes un segment ou fais pause, le reste de la piste suit, sans décalage.</li>
      </ul></details></div>

      <div class="card"><h2>Données</h2>
      <div class="muted small">Tout est stocké sur ce téléphone uniquement, et enregistré automatiquement à chaque modification (« Enregistré ✓ » en haut).</div>
      <div class="small" style="margin-top:6px">Ouverte depuis : <b>${esc(ST.mode())}</b>${S.savedAt ? ` · dernier enregistrement ${new Date(S.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</div>
      <div class="muted small">Sur iPhone, l'icône de l'écran d'accueil et Safari ont chacun leurs propres données : utilise toujours le même accès (l'icône de préférence).</div>
      <div class="row" style="margin-top:8px"><button class="btn sm" data-act="diag">Tester le stockage</button></div>
      <div id="diag" class="small" style="margin-top:6px"></div>
      <div class="row" style="margin-top:8px"><button class="btn sm alt" data-act="iv-diag">Tester Intervals.icu</button></div>
      <div id="ivDiag" class="small" style="margin-top:6px"></div>
      <h3>Sauvegarde</h3>
      <div class="muted small">${S.prefs.lastBackup ? `Dernière sauvegarde exportée : ${P.fmtDate(S.prefs.lastBackup)}.` : 'Aucune sauvegarde exportée pour l\'instant.'} Sur iPhone : Exporter › « Enregistrer dans Fichiers ». Pour restaurer : Importer › choisir le fichier.</div>
      <div class="row" style="margin-top:8px"><button class="btn sm alt" data-act="export">Exporter la sauvegarde</button><button class="btn sm alt" data-act="import">Importer une sauvegarde</button><button class="btn sm alt" data-act="reset" style="color:var(--bad)">Tout effacer</button></div>
      <button class="btn sm alt" data-ob="start" style="margin-top:8px">Revoir la prise en main</button>
      <input type="file" id="backupInput" accept="application/json,.json" hidden></div>
      <p class="muted small">Run to Win · plan adaptatif, pas un avis médical. Douleur qui persiste : consulte.</p>`;
  }

  // ---------- Fiche séance ----------
  function openSheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; }
  function closeSheet() { $('#sheet').hidden = true; }
  function sessionSheet(id) {
    const s = findSession(id);
    if (!s) return;
    const week = M.season.weeks.find((w) => w.sessions.some((x) => x.id === id));
    const others = week ? week.sessions.filter((x) => x.id !== id && !x.raceDay) : [];
    const res = S.results[id];
    openSheet(`<div class="muted small">${P.DAY_NAMES[s.day]} ${P.fmtDate(s.date, true)}${s.moved ? ' · déplacée' : ''}</div><h2 style="margin:4px 0">${esc(s.title)}</h2>
      <div class="row">${typeChip(s)}<span class="muted">${s.raceDay ? '' : dur(s) + ` · ≈ ${T.kcal(s, S.profile.weight)} kcal`}</span></div>
      ${whyBox(s)}<p class="muted">${esc(s.desc)}</p>
      ${s.raceDay ? raceDayBox(s) : targetsTable(s)}
      ${s.raceDay ? '' : `<button class="btn block" data-act="play" data-id="${esc(id)}">▶ Démarrer avec le guidage vocal</button>`}
      <button class="btn alt block" data-act="feedback" data-id="${esc(id)}">${res ? 'Modifier le résultat' : 'Saisir le résultat'}</button>
      ${res ? `<button class="btn alt block" data-act="analysis" data-id="${esc(id)}">📈 Analyse de la séance</button>` : ''}
      ${!s.raceDay && week ? `<h3>Déplacer</h3><div class="row"><select id="mvDay">${P.DAY_NAMES.map((n, i) => `<option value="${i}" ${s.day === i ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="btn sm alt" data-act="move" data-id="${esc(id)}">Déplacer</button>
        ${others.length ? `<select id="swWith">${others.map((o) => `<option value="${esc(o.id)}">${P.DAY_SHORT[o.day]} : ${esc(o.title.slice(0, 28))}</option>`).join('')}</select><button class="btn sm alt" data-act="swap" data-id="${esc(id)}">Échanger</button>` : ''}</div>
        ${S.moves[id] !== undefined ? `<button class="btn sm alt" data-act="unmove" data-id="${esc(id)}" style="margin-top:6px">Remettre au jour prévu</button>` : ''}` : ''}
      ${s.raceDay ? '' : `<h3>Montre</h3><div class="row"><button class="btn sm alt" data-act="fit-one" data-id="${esc(id)}">Fichier FIT (Garmin)</button><button class="btn sm alt" data-act="iv-text" data-id="${esc(id)}">Texte Intervals.icu</button></div><div id="ivText"></div>`}`);
  }

  // ---------- Saisie du résultat ----------
  let FB = null;
  function feedbackSheet(id, fromPlayer, opts) {
    const s = findSession(id);
    if (!s) return;
    const prev = S.results[id] || {};
    FB = Object.assign({ id, rpe: prev.rpe || null, pain: !!prev.pain, mode: prev.mode || (fromPlayer ? 'player' : null) }, fromPlayer || {});
    const work = workIdx(s);
    const isTest = s.type === 'test', isRace = s.type === 'race';
    openSheet(`${opts && opts.watch ? `<div class="verdict ok"><b>⌚ Séance trouvée sur ta montre</b> : durée, distance, FC et arrêts sont pré-remplis. Ajoute ton ressenti (et une douleur éventuelle), vérifie, puis enregistre.</div>` : ''}<h2>${esc(s.title)}</h2><div class="muted small">${P.fmtDate(s.date, true)} · réponds sans arranger : le plan s'adapte à ce que tu saisis, pas à ce que tu aurais voulu faire.</div>
      ${fromPlayer ? `<div class="verdict">Minuteur : ${Math.round(fromPlayer.completion * 100)} % des segments de course tenus, ${fromPlayer.stops} arrêt(s) signalé(s)${fromPlayer.distance ? `, ${(fromPlayer.distance / 1000).toFixed(2)} km GPS` : ''}.</div>` : `
      <h3>Comment ça s'est passé ?</h3>
      <div class="row" id="fbMode">${[['all', 'Tout tenu'], ['some', '1-2 arrêts'], ['many', '3 arrêts ou +'], ['abort', 'Arrêtée avant la fin']].map(([k, l]) => `<button class="btn sm ${prev.mode === k ? '' : 'alt'}" data-mode="${k}">${l}</button>`).join('')}</div>`}
      ${isTest ? `<label class="field">Temps du test ${s.testKm} km (mm:ss)<input id="fbTest" value="${prev.testSec ? P.fmtClock(prev.testSec) : (fromPlayer && fromPlayer.openSec ? P.fmtClock(fromPlayer.openSec) : '')}"></label>` : ''}
      ${isRace ? `<label class="field">Temps de course (h:mm:ss)<input id="fbRace" value="${prev.durationSec ? P.fmtGoal(prev.durationSec) : ''}"></label>` : ''}
      <h3>Effort ressenti (RPE) — 1 très facile, 10 maximal</h3>
      <div class="rpe" id="fbRpe">${Array.from({ length: 10 }, (_, i) => `<button data-rpe="${i + 1}" class="${prev.rpe === i + 1 ? 'on' : ''}">${i + 1}</button>`).join('')}</div>
      <div class="muted small">Cible : ${esc(rpeTarget(s))}</div>
      <h3>Douleur (tendon, articulation, os) ?</h3>
      <div class="row"><button class="btn sm ${prev.pain ? 'alt' : ''}" data-pain="0">Non</button><button class="btn sm ${prev.pain ? '' : 'alt'}" data-pain="1">Oui</button><input id="fbPainNote" placeholder="où ?" value="${esc(prev.painNote || '')}" class="grow" style="padding:8px;border-radius:8px;border:1px solid var(--line);background:var(--bg)"></div>
      <h3>Données (facultatif)</h3>
      <div class="grid2"><label class="field">FC moyenne (bpm)<input id="fbHR" inputmode="numeric" value="${esc(prev.avgHR || (fromPlayer && fromPlayer.avgHR) || '')}"></label>
      <label class="field">Durée (min)<input id="fbDur" inputmode="numeric" value="${prev.durationSec ? Math.round(prev.durationSec / 60) : (fromPlayer && fromPlayer.durationSec ? Math.round(fromPlayer.durationSec / 60) : '')}"></label>
      <label class="field">Distance (km)<input id="fbDist" inputmode="decimal" value="${prev.distance ? (prev.distance / 1000).toFixed(2) : (fromPlayer && fromPlayer.distance ? (fromPlayer.distance / 1000).toFixed(2) : '')}"></label>
      <label class="field">Plus longue course sans marcher<input id="fbCont" placeholder="ex. 1:30" value="${prev.maxContinuous ? P.fmtClock(prev.maxContinuous) : ''}"></label></div>
      <button class="btn alt block" data-act="fb-file">Importer le fichier de la montre (FIT, GPX, TCX, ZIP)</button>
      <div id="fbFile" class="muted small"></div>
      <button class="btn block" data-act="fb-save">Enregistrer et adapter le plan</button>
      ${S.results[id] ? `<button class="btn alt block" data-act="fb-del" data-id="${esc(id)}" style="color:var(--bad)">Supprimer cette saisie</button>` : ''}
      <div class="muted small">${work.length} segment(s) de course prévus. FC plafond visée : ${hrCap(s) ? hrCap(s) + ' bpm' : 'renseigne ta date de naissance'}.</div>`);
  }
  const workIdx = (s) => s.segments.map((g, i) => i).filter((i) => !['warm', 'cool', 'walk', 'rec'].includes(s.segments[i].k));
  function hrCap(s) {
    const w = workIdx(s).map((i) => s.targets && s.targets[i] && s.targets[i].hr && s.targets[i].hr[1]).filter(Boolean);
    return w.length ? Math.max(...w) : null;
  }
  function rpeTarget(s) {
    const w = workIdx(s).map((i) => s.targets && s.targets[i] && s.targets[i].rpe).filter(Boolean);
    if (!w.length) return '—';
    return `${Math.min(...w.map((x) => x[0]))} à ${Math.max(...w.map((x) => x[1]))}`;
  }
  async function importActivity(file) {
    const out = $('#fbFile');
    out.textContent = 'Lecture du fichier…';
    try {
      applyActivity(await IM.readFile(file));
    } catch (e) {
      out.textContent = 'Fichier non lu : ' + e.message;
    }
  }
  // Même chemin pour un fichier importé et une séance récupérée sur Intervals.icu.
  function applyActivity(act) {
    const s = findSession(FB.id);
    const out = $('#fbFile');
    FB.activity = act;
    if (act.avgHR) $('#fbHR').value = act.avgHR;
    if (act.duration) $('#fbDur').value = Math.round(act.duration / 60);
    if (act.distance) $('#fbDist').value = (act.distance / 1000).toFixed(2);
    const per = IM.perSegment(act, s);
    FB.perSeg = per;
    let msg = `${act.format} lu : ${act.duration ? P.fmtHM(act.duration / 60) : '?'}${act.distance ? ', ' + (act.distance / 1000).toFixed(2) + ' km' : ''}${act.avgHR ? `, FC moy. ${act.avgHR} (max ${act.maxHR})` : ', pas de FC dans le fichier'}.`;
    if (per) {
      const an = analyseFile(s, per);
      FB.fileAnalysis = an;
      msg += ` Segments de course où tu as marché ou ralenti nettement : ${an.stops}. ${an.paceVerdict === 'slow' ? 'Allures plus lentes que la cible.' : an.paceVerdict === 'fast' ? 'Allures plus rapides que la cible.' : an.paceVerdict === 'ok' ? 'Allures dans la cible.' : ''}`;
      msg += ' (Alignement par le temps depuis le début de l\'activité : lance la montre en même temps que la séance.)';
      if (FB.mode !== 'player' && an.completion !== null && $('#fbMode')) {
        FB.mode = an.stops === 0 ? 'all' : an.stops <= 2 ? 'some' : 'many';
        $('#fbMode').querySelectorAll('button').forEach((x) => x.classList.toggle('alt', x.dataset.mode !== FB.mode));
      }
    }
    const tr = AN.resample(act.samples || []);
    if (tr && tr.cad && $('#fbCont') && !$('#fbCont').value) {
      const lr = AN.longestRun(AN.runWalk(tr));
      if (lr >= 10) $('#fbCont').value = P.fmtClock(Math.round(lr));
    }
    out.textContent = msg;
  }
  function analyseFile(s, per) {
    let stops = 0, n = 0, fast = 0, slow = 0, ok = 0;
    for (const i of workIdx(s)) {
      const p = per[i] && per[i].paceSec, t = s.targets && s.targets[i];
      if (!p || !t || !t.pace) continue;
      n++;
      if (p > t.pace[1] * 1.35) stops++;
      else if (p > t.pace[1] * 1.03) slow++;
      else if (p < t.pace[0] * 0.97) fast++;
      else ok++;
    }
    const paceVerdict = !n ? null : slow + stops > n / 2 ? 'slow' : fast > n / 2 ? 'fast' : 'ok';
    return { stops, paceVerdict, completion: n ? (n - stops) / n : null };
  }
  function saveFeedback() {
    const s = findSession(FB.id);
    const num = (sel) => { const v = parseFloat(($(sel) || {}).value?.replace(',', '.')); return isFinite(v) ? v : null; };
    if (!FB.rpe && !confirm('RPE non renseigné : la décision sera moins fiable. Enregistrer quand même ?')) return;
    const modeMap = { all: [1, 0], some: [0.9, 1], many: [0.7, 3], abort: [0.5, 1] };
    let completion = 1, stops = 0;
    if (FB.mode === 'player') { completion = FB.completion; stops = FB.stops; } else if (FB.mode && modeMap[FB.mode]) [completion, stops] = modeMap[FB.mode];
    if (FB.fileAnalysis && FB.fileAnalysis.completion !== null && FB.mode !== 'player') {
      completion = Math.min(completion, FB.fileAnalysis.completion);
      stops = Math.max(stops, FB.fileAnalysis.stops);
    }
    const avgHR = num('#fbHR');
    const contTxt = ($('#fbCont') || {}).value;
    let maxContinuous = P.parseTime(contTxt) || null;
    if (!maxContinuous && completion >= 0.9 && stops === 0) maxContinuous = Math.max(0, ...workIdx(s).map((i) => s.segments[i].k === 'run' ? s.segments[i].d : 0)) || null;
    const r = {
      id: s.id, date: s.date, role: s.role, type: s.type, level: s.level, mode: FB.mode,
      completion, stops, rpe: FB.rpe, pain: FB.pain, painNote: ($('#fbPainNote') || {}).value || '',
      avgHR, hrCap: hrCap(s), paceVerdict: FB.fileAnalysis ? FB.fileAnalysis.paceVerdict : (FB.paceVerdict || null),
      durationSec: num('#fbDur') ? num('#fbDur') * 60 : (FB.durationSec || null), plannedSec: s.estDur || s.dur,
      distance: num('#fbDist') ? num('#fbDist') * 1000 : null, plannedMin: s.plannedMin, raceFactor: s.raceFactor,
      maxContinuous, savedAt: new Date().toISOString(), title: s.title, plan: planCompact(s),
    };
    const prevR = S.results[s.id];
    if (prevR && prevR.an && !FB.activity) { r.an = prevR.an; r.file = prevR.file; }
    const ivId = FB.watchId || (FB.activity && FB.activity.ivId) || (prevR && prevR.ivId);
    if (ivId) { r.ivId = ivId; S.watch.seen[ivId] = 'séance'; delete S.watch.items[ivId]; }
    if (s.type === 'test') { r.testKm = s.testKm; r.testSec = P.parseTime($('#fbTest').value) || null; }
    if (s.type === 'race') { r.durationSec = P.parseTime($('#fbRace').value) || r.durationSec; }
    const cls = E.classify(r);
    r.outcomeLabel = r.pain ? 'douleur' : { fail: 'échec', partial: 'partielle', success: 'réussie', easy: 'facile' }[cls.outcome];
    S.results[s.id] = r;
    if (FB.activity) storeTrack(s.id, FB.activity, r).then(() => save(true));
    save();
    compute();
    const notes = M.st.log.filter((l) => l.sessionId === s.id).map((l) => l.text);
    const next = M.all.find((x) => x.date > s.date && !S.results[x.id]);
    openSheet(`<h2>Résultat enregistré : séance ${esc(r.outcomeLabel)}</h2>
      ${cls.why.length ? `<div class="verdict ${cls.outcome === 'fail' ? 'bad' : cls.outcome === 'partial' ? 'warn' : 'ok'}">${esc(cls.why.join(' · '))}</div>` : ''}
      <h3>Ce que ça change</h3>${notes.map((n) => `<div class="verdict">${esc(n)}</div>`).join('')}
      ${next ? `<h3>Prochaine séance</h3>${sessLine(next)}` : ''}
      <button class="btn block" data-act="close">OK</button>`);
    render();
  }

  // ---------- Exports ----------
  async function download(name, blob) {
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins.Filesystem && cap.Plugins.Share) {
      // Les liens de téléchargement ne marchent pas dans la WebView Android : fichier temporaire + partage.
      const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
      const w = await cap.Plugins.Filesystem.writeFile({ path: name, data: b64, directory: 'CACHE' });
      try { await cap.Plugins.Share.share({ title: name, files: [w.uri] }); } catch (e) { /* partage annulé */ }
      return;
    }
    // iPhone (surtout depuis l'icône de l'écran d'accueil) : un lien de téléchargement ouvre au mieux un aperçu ;
    // la feuille de partage permet « Enregistrer dans Fichiers ».
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios && typeof File === 'function' && navigator.canShare) {
      const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function exportBackup() {
    flush();
    const name = `run-to-win-sauvegarde-${P.iso(new Date())}.json`;
    const txt = JSON.stringify(Object.assign({}, S, tracksCache && Object.keys(tracksCache).length ? { tracks: tracksCache } : {}));
    const blob = new Blob([txt], { type: 'application/json' });
    const native = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
    const file = !native && typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
    const done = () => { S.prefs.lastBackup = P.iso(new Date()); save(); render(); };
    // Feuille de partage iOS : « Enregistrer dans Fichiers », AirDrop, mail… (doit partir directement du toucher).
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Sauvegarde Run to Win' }); done(); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    await download(name, blob); done();
  }
  function importBackup(file) {
    file.text().then((txt) => {
      const d = hydrate(txt);
      if (!d) { toast('Ce fichier n\'est pas une sauvegarde Run to Win valide.'); return; }
      const n = Object.keys(d.results || {}).length;
      const when = d.savedAt ? new Date(d.savedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'date inconnue';
      if (!confirm(`Remplacer les données actuelles par cette sauvegarde ?\n${d.settings.races.length} objectif(s), ${n} séance(s) saisie(s), enregistrée le ${when}.`)) return;
      ST.lsSet(KEY + '.avant-import', JSON.stringify(S));
      const tracks = d.tracks || {};
      delete d.tracks;
      for (const [tid, t] of Object.entries(tracks)) if (typeof t === 'string') ST.idbPut(trackKey(tid), t).catch(() => {});
      tracksCache = null;
      S = d; M = null;
      if (save()) toast('Sauvegarde importée.');
      rerender();
    }, () => toast('Lecture du fichier impossible.'));
  }
  async function runDiag() {
    flush();
    if (pendingRender) { pendingRender = false; rerender(); }
    if ($('#diag')) $('#diag').textContent = 'Test en cours…';
    const r = await ST.test();
    const el = $('#diag'); if (!el) return;
    const ok = (b) => (b ? '<b style="color:var(--ok)">OK</b>' : '<b style="color:var(--bad)">échec</b>');
    const ko = (s) => (s ? ` <span class="muted">(${esc(s)})</span>` : '');
    const size = (n) => (n == null ? '?' : n > 1e9 ? `${(n / 1e9).toFixed(1)} Go` : `${Math.round(n / 1e3)} ko`);
    const verdict = r.ls || r.idb ? (r.mode.startsWith('navigateur intégré') ? 'Le stockage marche, mais ce navigateur intégré peut tout effacer à la fermeture : ouvre le lien dans Safari puis ajoute l\'appli à l\'écran d\'accueil.' : 'Le stockage fonctionne sur ce téléphone.') : 'Le stockage ne fonctionne pas ici : rien ne peut être gardé. Navigation privée ou navigateur intégré probable.';
    el.innerHTML = `Stockage principal ${ok(r.ls)}${ko(r.lsErr)} · copie de secours ${ok(r.idb)}${ko(r.idbErr)}<br>
      Ouverte depuis : ${esc(r.mode)} · stockage protégé : ${r.persisted == null ? 'non supporté' : r.persisted ? 'oui' : 'non'} · utilisé ${size(r.usage)} / ${size(r.quota)}<br>
      Données trouvées au lancement : ${boot.found ? 'oui' : 'non'}${boot.restored ? ' (reprises depuis la copie de secours)' : ''}${boot.unreadable ? ' (illisibles, mises de côté)' : ''}<br>
      <b>${verdict}</b>`;
  }
  function fitFor(s) {
    return F.encodeWorkout(F.workoutName(s), IV.withTargets(s), { notes: s.title }).bytes;
  }
  function upcoming(days) {
    const first = M.all.find((s) => s.date >= M.t);
    const from = first ? first.date : M.t;
    const lim = P.iso(P.addDays(P.parseDate(from), days - 1));
    return M.all.filter((s) => s.date >= M.t && s.date <= lim && s.segments.length && !s.raceDay);
  }

  // ---------- Rendu ----------
  let tab = 'today';
  function render() {
    if (!M) compute();
    const A = M.assessments[0];
    $('#topSub').textContent = `${S.profile.name ? S.profile.name + ' · ' : ''}${M.season.weeks.length} semaines planifiées`;
    $('#topCount').innerHTML = A ? `<b>J-${P.daysBetween(P.parseDate(M.t), P.parseDate(A.race.date))}</b>${esc(A.race.short)}` : '';
    const v = { today: viewToday, plan: viewPlan, progress: viewProgress, watch: viewWatch, profile: viewProfile }[tab]();
    $('#view').innerHTML = v;
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'progress') updatePace();
    if (tab === 'profile' && !tracksCache) loadAllTracks();
  }
  function rerender() { compute(); render(); }

  // ---------- Évènements ----------
  document.addEventListener('click', async (ev) => {
    const tb = ev.target.closest('#tabs button');
    if (tb) {
      flush(); pendingRender = false;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      tab = tb.dataset.tab; M = null; render(); window.scrollTo(0, 0); return;
    }
    const op = ev.target.closest('[data-open]');
    if (op && !ev.target.closest('button')) { sessionSheet(op.dataset.open); return; }
    if (ev.target === $('#sheet')) { closeSheet(); return; }
    const md = ev.target.closest('[data-mode]');
    if (md && FB) { FB.mode = md.dataset.mode; md.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('alt', b !== md)); return; }
    const rp = ev.target.closest('[data-rpe]');
    if (rp && FB) { FB.rpe = Number(rp.dataset.rpe); rp.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === rp)); return; }
    const pn = ev.target.closest('[data-pain]');
    if (pn && FB) { FB.pain = pn.dataset.pain === '1'; pn.parentElement.querySelectorAll('[data-pain]').forEach((b) => b.classList.toggle('alt', b !== pn)); return; }
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case 'close': flush(); closeSheet(); if (pendingRender) { pendingRender = false; rerender(); } break;
      case 'open': sessionSheet(id); break;
      case 'play': closeSheet(); window.Player.open(findSession(id), { named: S.prefs.named, gpsKm: S.prefs.gpsKm, name: S.profile.name }, (data) => feedbackSheet(id, data)); break;
      case 'feedback': feedbackSheet(id); break;
      case 'fb-file': $('#fileInput').value = ''; $('#fileInput').click(); break;
      case 'fb-save': saveFeedback(); break;
      case 'fb-del': if (confirm('Supprimer cette saisie ? Le plan sera recalculé sans elle.')) { delete S.results[id]; save(); closeSheet(); rerender(); } break;
      case 'skip': S.skipped = S.skipped || {}; S.skipped[id] = true; save(); rerender(); toast('Notée comme non faite. Le niveau baisse seulement si la coupure dure (5 jours et plus).'); break;
      case 'move': S.moves[id] = Number($('#mvDay').value); save(); closeSheet(); rerender(); toast('Séance déplacée.'); break;
      case 'unmove': delete S.moves[id]; save(); closeSheet(); rerender(); break;
      case 'swap': {
        const a = findSession(id), o = findSession($('#swWith').value);
        S.moves[a.id] = o.day; S.moves[o.id] = a.day; save(); closeSheet(); rerender(); toast('Séances échangées.'); break;
      }
      case 'more': viewPlan.limit = (viewPlan.limit || 12) + 20; render(); break;
      case 'fit-one': { const s = findSession(id); download(F.fileName(s), new Blob([fitFor(s)], { type: 'application/octet-stream' })); break; }
      case 'fit-zip': {
        const list = upcoming(14);
        if (!list.length) { toast('Aucune séance dans les 14 prochains jours.'); break; }
        download(`run-to-win-${list[0].date}.zip`, F.zip(list.map((s) => ({ name: F.fileName(s), bytes: fitFor(s) }))));
        break;
      }
      case 'iv-text': {
        const s = findSession(id);
        $('#ivText').innerHTML = `<p class="muted small">Dans Intervals.icu : calendrier › + › Séance › colle ce texte dans la description.</p><textarea class="code" readonly>${esc(IV.workoutText(s))}</textarea><button class="btn sm alt" data-act="copy-iv">Copier</button>`;
        break;
      }
      case 'copy-iv': { const ta = $('#ivText textarea'); ta.select(); try { await navigator.clipboard.writeText(ta.value); toast('Copié.'); } catch (e) { document.execCommand('copy'); } break; }
      case 'iv-push': {
        S.prefs.intervalsKey = $('#ivKey').value.trim(); save();
        b.disabled = true; b.textContent = 'Envoi…';
        try { const r = await IV.push(S.prefs.intervalsKey, upcoming(14)); toast(`${r.count} séances envoyées à Intervals.icu. Ouvre Zepp pour synchroniser.`, 6000); } catch (e) { toast('Échec : ' + e.message, 7000); }
        render();
        break;
      }
      case 'analysis': analysisSheet(id); break;
      case 'ws-sync': syncWatch(true); break;
      case 'ws-go': watchGo(id); break;
      case 'ws-racket': watchRacket(id); break;
      case 'ws-ignore': S.watch.seen[id] = 'ignorée'; delete S.watch.items[id]; save(true); rerender(); break;
      case 'ws-ack': S.watch.seen[id] = 'vide'; delete S.watch.items[id]; save(true); rerender(); break;
      case 'iv-diag': runIvDiag(); break;
      case 'iv-diag-go': tab = 'profile'; render(); setTimeout(() => { runIvDiag(); const d = $('#ivDiag'); if (d) d.scrollIntoView({ block: 'center' }); }, 50); break;
      case 'an-file': anTarget = id; $('#anInput').value = ''; $('#anInput').click(); break;
      case 'reg-open': regSheet(id); break;
      case 'reg-play': regPlay(id); break;
      case 'reg-fit': { const s = RG.session(RG.find(id), M.t); download(F.fileName(s), new Blob([fitFor(s)], { type: 'application/octet-stream' })); break; }
      case 'reg-iv': {
        b.disabled = true; b.textContent = 'Envoi…';
        try { await IV.push(S.prefs.intervalsKey, [RG.session(RG.find(id), M.t)]); toast('Séance de test envoyée à Intervals.icu pour aujourd\'hui. Synchronise Zepp, puis supprime-la après le test.', 7000); } catch (e) { toast('Échec : ' + e.message, 7000); }
        b.disabled = false; b.textContent = 'Envoyer à Intervals.icu';
        break;
      }
      case 'goto-reglages': tab = 'profile'; render(); setTimeout(() => { const r = $('#reglages'); if (r) r.scrollIntoView({ block: 'start' }); }, 0); break;
      case 'use-goal': { const r = S.settings.races.find((x) => x.id === id); r.goal = b.dataset.goal; save(); rerender(); toast(`Objectif ${r.short} : ${r.goal}`); break; }
      case 'goal-edit': openSheet(goalForm(Number(b.dataset.i))); break;
      case 'goal-up': case 'goal-down': {
        const i = Number(b.dataset.i), j = b.dataset.act === 'goal-up' ? i - 1 : i + 1, L = S.settings.races;
        [L[i], L[j]] = [L[j], L[i]]; save(); rerender(); break;
      }
      case 'goal-del': if (confirm('Supprimer cet objectif ?')) { S.settings.races.splice(Number(b.dataset.i), 1); save(); closeSheet(); rerender(); } break;
      case 'goal-save': {
        clearTimeout(autoSaveGoal.h);
        if (!applyGoal(Number(b.dataset.i), false)) break;
        closeSheet(); rerender(); toast('Objectif enregistré, plan recalculé.'); break;
      }
      case 'pause-add': openSheet(`<h2>Déclarer une pause</h2><div class="grid2"><label class="field">Du<input type="date" id="pzFrom" value="${M.t}"></label><label class="field">Au<input type="date" id="pzTo" value="${P.iso(P.addDays(P.parseDate(M.t), 6))}"></label></div>
        <label class="field">Raison<select id="pzReason"><option>maladie</option><option>blessure</option><option>vacances</option><option>autre</option></select></label>
        <div class="muted small">Pendant la pause, aucune séance n'est prévue. Au retour, le plan recule selon la durée (désentraînement), davantage après maladie ou blessure.</div>
        <button class="btn block" data-act="pause-save">Enregistrer</button>`); break;
      case 'pause-save': { const f = $('#pzFrom').value, t = $('#pzTo').value; if (f && t && t >= f) { S.pauses.push({ from: f, to: t, reason: $('#pzReason').value }); save(); closeSheet(); rerender(); } break; }
      case 'pause-del': S.pauses.splice(Number(b.dataset.i), 1); save(); rerender(); break;
      case 'other-add': openSheet(otherForm({ date: M.t, sport: 'Badminton', minutes: 60, intensity: 'moyenne' }, null)); break;
      case 'other-edit': { const o = M.others.find((x) => x.id === id); openSheet(otherForm(o, id)); break; }
      case 'other-del': S.extraOthers = S.extraOthers.filter((x) => x.id !== id); save(); rerender(); break;
      case 'other-save': {
        const o = { date: $('#otDate').value, sport: $('#otSport').value.trim() || 'Sport', minutes: Number($('#otMin').value) || 0, intensity: $('#otInt').value };
        if (id) S.otherLog[id] = o; else S.extraOthers.push(Object.assign({ id: 'x' + Date.now() }, o));
        save(); closeSheet(); rerender(); break;
      }
      case 'other-cancel': S.otherLog[id] = { cancelled: true }; save(); closeSheet(); rerender(); break;
      case 'os-add': S.settings.otherSports.push({ day: 0, sport: 'Badminton', minutes: 60, intensity: 'moyenne' }); save(); rerender(); break;
      case 'os-del': S.settings.otherSports.splice(Number(b.dataset.i), 1); save(); rerender(); break;
      case 'export': exportBackup(); break;
      case 'import': $('#backupInput').value = ''; $('#backupInput').click(); break;
      case 'diag': runDiag(); break;
      case 'reset': if (confirm('Effacer toutes les données (séances, profil, réglages) ?')) { ST.lsSet(KEY + '.avant-effacement', JSON.stringify(S)); S = DEFAULT(); save(); rerender(); } break;
      default: break;
    }
  });
  // Renvoie l'index de l'objectif enregistré (+1), ou 0 si le formulaire est incomplet.
  function applyGoal(i, silent) {
    const fail = (m) => { if (!silent) toast(m); return 0; };
    const type = $('#gType').value;
    const name = $('#gName').value.trim();
    const date = $('#gDate').value;
    if (!name || !date) return fail('Nom et date obligatoires.');
    if (type === 'time' && !P.parseTime($('#gGoal').value)) return fail('Temps cible au format h:mm:ss.');
    if (type === 'pace' && !P.parseTime($('#gPace').value)) return fail('Allure au format min:ss.');
    if (type !== 'continuous' && !(parseFloat($('#gDist').value.replace(',', '.')) > 0)) return fail('Distance obligatoire pour ce type d\'objectif.');
    const g = i >= 0 ? S.settings.races[i] : { id: 'g' + Date.now() };
    if (!g) return 0;
    Object.assign(g, { name, short: name.length > 18 ? name.slice(0, 18) + '…' : name, date, surface: $('#gSurface').value, distance: parseFloat($('#gDist').value.replace(',', '.')) || 0, dplus: Number($('#gDplus').value) || 0,
      goalType: type, goal: $('#gGoal').value.trim(), goalPace: $('#gPace').value.trim(), goalMinutes: Number($('#gMin').value) || 30, enabled: $('#gOn').value === '1' });
    if ($('#gVariant')) { const v = VV_VARIANTS[$('#gVariant').value]; Object.assign(g, { variant: Number($('#gVariant').value), distance: v.distance, dplus: v.dplus }); }
    if (g.id === 'vv' || g.id === 'mca' || g.id === 'mcs') g.short = { vv: 'Veni Vici', mca: 'Martigues-Carro', mcs: 'Marseille-Cassis' }[g.id];
    if (i < 0) S.settings.races.push(g);
    save();
    return S.settings.races.indexOf(g) + 1;
  }
  // Un objectif existant s'enregistre dès qu'il est valide ; un nouvel objectif attend le bouton.
  const inGoalForm = (el) => !!(el && el.closest && el.closest('#sheetBody') && $('[data-goalform]'));
  function autoSaveGoal() {
    const f = $('[data-goalform]'); if (!f) return;
    const i = Number(f.dataset.goalform);
    if (i < 0) return;
    if (applyGoal(i, true)) { pendingRender = true; }
  }
  function otherForm(o, id) {
    return `<h2>${id ? 'Modifier' : 'Ajouter'} une séance d'un autre sport</h2>
      <div class="grid2"><label class="field">Date<input type="date" id="otDate" value="${esc(o.date)}"></label><label class="field">Sport<input id="otSport" value="${esc(o.sport)}"></label>
      <label class="field">Durée (min)<input id="otMin" inputmode="numeric" value="${o.minutes}"></label>
      <label class="field">Intensité<select id="otInt">${['faible', 'moyenne', 'haute'].map((x) => `<option ${o.intensity === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
      <button class="btn block" data-act="other-save" ${id ? `data-id="${esc(id)}"` : ''}>Enregistrer</button>
      ${id ? `<button class="btn alt block" data-act="other-cancel" data-id="${esc(id)}">N'a pas eu lieu</button>` : ''}`;
  }
  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.id === 'fileInput' && t.files[0]) { importActivity(t.files[0]); return; }
    if (t.id === 'backupInput' && t.files[0]) { importBackup(t.files[0]); return; }
    if (t.id === 'anInput' && t.files[0]) { importForAnalysis(t.files[0]); return; }
    if (t.dataset.day !== undefined) {
      const d = Number(t.dataset.day);
      const days = new Set(S.settings.days);
      if (t.checked) days.add(d); else days.delete(d);
      if (days.size < 2) { t.checked = true; toast('Minimum 2 jours par semaine.'); return; }
      S.settings.days = Array.from(days).sort((a, b) => a - b);
      S.moves = {};
      save(); rerender(); toast(`${days.size} séances par semaine : plan recalculé.`);
      return;
    }
    if (t.dataset.set) {
      const k = t.dataset.set;
      S.settings[k] = t.type === 'checkbox' ? t.checked : Number(t.value);
      save(); rerender(); return;
    }
    if (t.dataset.pref) { S.prefs[t.dataset.pref] = t.checked; save(); return; }
    if (t.dataset.prof) { commitField(t); save(); softRerender(); return; }
    if (inGoalForm(t)) { autoSaveGoal(); return; }
    if (t.dataset.race !== undefined) {
      const r = S.settings.races[Number(t.dataset.race)], f = t.dataset.f;
      if (f === 'enabled') r.enabled = t.checked;
      else if (f === 'variant') { const v = VV_VARIANTS[t.value]; Object.assign(r, { variant: Number(t.value), distance: v.distance, dplus: v.dplus, name: `La Veni Vici ${v.distance} km` }); }
      else if (f === 'goal') { if (!P.parseTime(t.value)) { toast('Format attendu h:mm:ss'); return; } r.goal = t.value.trim(); }
      else if (f === 'date') { if (!t.value) return; r.date = t.value; }
      else r[f] = Number(String(t.value).replace(',', '.')) || r[f];
      save(); rerender(); return;
    }
    if (t.dataset.os !== undefined) { commitField(t); save(); softRerender(); }
  });
  // Les champs texte s'enregistrent à chaque frappe : sur iPhone, l'évènement « change » n'arrive
  // qu'à la perte du focus, ce qui n'a pas lieu si on change d'onglet ou quitte l'appli clavier ouvert.
  function commitField(t) {
    if (!t || !t.dataset) return false;
    if (t.dataset.prof) { S.profile[t.dataset.prof] = t.value.trim(); return true; }
    if (t.id === 'ivKey') { S.prefs.intervalsKey = t.value.trim(); return true; }
    if (t.dataset.os !== undefined) {
      const o = S.settings.otherSports[Number(t.dataset.os)], f = t.dataset.f;
      if (!o) return false;
      if (f === 'day') o.day = Number(t.value);
      else if (f === 'minutes') { const n = Number(t.value); if (!(n > 0)) return false; o.minutes = n; } else o[f] = t.value;
      return true;
    }
    return false;
  }
  const isTyping = (el) => !!(el && el.closest && el.closest('#view, #sheet') && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'file', 'button'].includes(el.type))));
  // Pas de re-rendu pendant la saisie : il détruirait le champ en cours (et la frappe avec).
  let pendingRender = false;
  function softRerender() {
    setTimeout(() => { if (isTyping(document.activeElement)) { pendingRender = true; return; } pendingRender = false; rerender(); }, 0);
  }
  // Re-rendre entre l'appui et le relâchement remplacerait le bouton touché et le toucher serait perdu.
  let pointerDown = false;
  const renderIfIdle = () => { if (pendingRender && !pointerDown && !isTyping(document.activeElement)) { pendingRender = false; rerender(); } };
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  const release = () => { pointerDown = false; setTimeout(renderIfIdle, 300); };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  document.addEventListener('focusout', () => setTimeout(renderIfIdle, 60));
  function flush() {
    const a = document.activeElement;
    if (commitField(a)) { save(); return; }
    if (inGoalForm(a)) { autoSaveGoal(); return; }
    if (saveTimer) save();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else setTimeout(() => syncWatch(false), 800); });
  window.addEventListener('pagehide', flush);
  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.dataset && (t.dataset.prof || t.dataset.os !== undefined) || t.id === 'ivKey') { if (commitField(t)) saveSoon(); return; }
    if (inGoalForm(t)) { clearTimeout(autoSaveGoal.h); autoSaveGoal.h = setTimeout(autoSaveGoal, 400); return; }
    if (['pcD', 'pcDp', 'pcT', 'pcP'].includes(ev.target.id)) {
      if (ev.target.id === 'pcT') $('#pcT').dataset.touched = ev.target.value ? '1' : '';
      if (ev.target.id === 'pcP' && ev.target.value) { $('#pcT').dataset.touched = ''; }
      updatePace();
    }
  });

  window.App = { state: () => S, model: () => M, rerender, feedbackSheet, toast, findSession, syncWatch };
  rerender();
  setTimeout(() => syncWatch(false), 1500);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
})();
