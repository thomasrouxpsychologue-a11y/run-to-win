// Tests du moteur adaptatif : node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/plan.js');
require('../js/targets.js');
require('../js/engine.js');
const { Plan: P, Engine: E, Targets: T } = globalThis;

const SETTINGS = {
  startDate: '2026-11-30', days: [1, 3, 6], longDay: 6,
  races: [
    { id: 'vv', name: 'La Veni Vici 18 km', short: 'Vini Vici', date: '2027-11-13', distance: 18, dplus: 525, profile: 'trail', goal: '1:45:00' },
    { id: 'mca', name: 'Martigues-Carro', short: 'Martigues-Carro', date: '2028-06-18', distance: 13.5, dplus: 250, profile: 'road', goal: '1:30:00' },
    { id: 'mcs', name: 'Marseille-Cassis', short: 'Marseille-Cassis', date: '2028-10-29', distance: 20, dplus: 335, profile: 'climb', goal: '1:45:00' },
  ],
};
const day = (d, n) => P.iso(P.addDays(P.parseDate(d), n));

// Simule `weeks` semaines de 3 séances (mar, jeu, dim) avec un résultat donné.
function simulate(weeks, from, makeResult) {
  const results = {};
  let monday = P.parseDate(from);
  for (let w = 0; w < weeks; w++) {
    for (const [off, role, type] of [[1, 'frac1', 'frac'], [3, 'frac2', 'frac'], [6, 'long', 'endurance']]) {
      const date = P.iso(P.addDays(monday, off));
      const st = E.replay(results, [], date);
      const r = Object.assign({ id: `${date}-${role}`, date, role, type, level: Math.floor(st.L) }, makeResult(w, role));
      results[r.id] = r;
    }
    monday = P.addDays(monday, 7);
  }
  return results;
}
const good = () => ({ completion: 1, rpe: 5, stops: 0 });

test('progression : une endurance réussie fait monter d\'une étape', () => {
  const st = E.initialState();
  E.applyResult(st, { date: '2026-12-06', role: 'long', type: 'endurance', level: 0, completion: 1, rpe: 5 });
  assert.equal(st.L, 1);
});

test('progression : 6 semaines réussies = 6 étapes, et le fitness s\'améliore', () => {
  const res = simulate(6, '2026-11-30', good);
  const st = E.replay(res, [], '2027-01-11');
  assert.equal(st.L, 6);
  assert.ok(st.T10 < E.curve(0), 'le niveau 10 km doit progresser');
});

test('progression : deux endurances faciles font sauter une étape, sauf en mode impact prudent (défaut)', () => {
  const res = simulate(2, '2026-11-30', () => ({ completion: 1, rpe: 3, stops: 0 }));
  assert.equal(E.replay(res, [], '2026-12-14', { impactLimited: false }).L, 3);
  const st = E.replay(res, [], '2026-12-14');
  assert.equal(st.L, 2);
  assert.ok(st.log.some((l) => /tendons/.test(l.text)));
});

test('badminton intense : pas de fractionné le jour même ni le lendemain', () => {
  const st = E.replay({}, [], '2026-11-30');
  const settings = Object.assign({}, SETTINGS, { otherSports: [{ day: 0, sport: 'Badminton', minutes: 120, intensity: 'haute' }] });
  const season = E.generate(settings, st, '2026-11-30', {});
  for (const w of season.weeks.slice(0, 10)) {
    for (const s of w.sessions.filter((x) => x.role.startsWith('frac') && x.hard && !x.why.some((y) => /Allégée/.test(y)))) {
      assert.ok(![0, 1].includes(s.day), `${s.date} ${s.title}`);
    }
  }
});

test('charge : course + badminton au-delà de 1,5 × la moyenne déclenche un allègement', () => {
  const res = simulate(4, '2026-11-30', () => ({ completion: 1, rpe: 5, stops: 0, durationSec: 1500 }));
  const others = [];
  for (let i = 0; i < 7; i++) others.push({ date: day('2026-12-21', i), sport: 'Badminton', minutes: 120, intensity: 'haute' });
  const st = E.replay(res, [], '2026-12-27', { others });
  assert.ok(st.log.some((l) => /Charge des 7 derniers jours/.test(l.text)));
});

test('coupure avec badminton : perte cardio réduite, recul des étapes inchangé', () => {
  const res = simulate(8, '2026-11-30', good);
  const back = day('2027-01-24', 15);
  const without = E.replay(res, [], back);
  const others = [0, 3, 7, 10].map((n) => ({ date: day('2027-01-25', n), sport: 'Badminton', minutes: 120, intensity: 'haute' }));
  const withB = E.replay(res, [], back, { others });
  assert.equal(withB.L, without.L);
  assert.ok(withB.T10 < without.T10);
});

test('échec : endurance non tenue fait reculer d\'une étape', () => {
  const res = simulate(3, '2026-11-30', (w, role) => (w === 2 && role === 'long' ? { completion: 0.5, rpe: 8, stops: 3 } : good()));
  const st = E.replay(res, [], '2026-12-21');
  assert.equal(st.L, 1);
  assert.ok(st.log.some((l) => /retour à l'étape précédente/.test(l.text)));
});

test('arrêts en cours de séance : 1 arrêt = séance partielle, même étape', () => {
  const c = E.classify({ type: 'endurance', completion: 0.92, stops: 1, rpe: 6 });
  assert.equal(c.outcome, 'partial');
  const st = E.initialState();
  st.L = 4;
  E.applyResult(st, { date: '2027-01-03', role: 'long', type: 'endurance', level: 4, completion: 0.92, stops: 1, rpe: 6 });
  assert.equal(st.L, 4);
});

test('arrêts en cours de séance : analyse des segments du minuteur', () => {
  const s = P.enduranceSession(5, 1);
  const segs = s.segments.map((g) => (g.k === 'run' ? { actual: g.d } : {}));
  segs[1] = { actual: 50, stops: 1 };
  const a = E.analyzeSegments(s, segs);
  assert.equal(a.stops, 1);
  assert.ok(a.completion < 1 && a.completion > 0.8);
});

test('FC trop haute : échec même si la séance est complète', () => {
  const c = E.classify({ type: 'endurance', completion: 1, stops: 0, rpe: 6, avgHR: 165, hrCap: 150 });
  assert.equal(c.outcome, 'fail');
});

test('séances manquées : 7 jours sans courir = on refait la dernière étape', () => {
  const res = simulate(4, '2026-11-30', good);
  const st = E.replay(res, [], '2026-12-27');
  const st2 = E.replay(res, [], day('2026-12-27', 8));
  assert.equal(st2.L, st.L - 1);
  assert.ok(st2.log.some((l) => /jours sans séance/.test(l.text)));
});

test('séances manquées : 2 semaines = recul proportionnel et allures plus lentes', () => {
  const res = simulate(8, '2026-11-30', good);
  const st = E.replay(res, [], '2027-01-24');
  const st2 = E.replay(res, [], day('2027-01-24', 15));
  assert.equal(st.L - st2.L, 2);
  assert.ok(st2.T10 > st.T10);
});

test('longue coupure : 6 semaines de pause maladie, gros recul et première séance douce', () => {
  const res = simulate(12, '2026-11-30', good);
  const st = E.replay(res, [], '2027-02-21');
  const back = day('2027-02-21', 43);
  const st2 = E.replay(res, [{ from: '2027-02-22', to: '2027-04-04', reason: 'maladie' }], back);
  assert.ok(st.L - st2.L >= 8, `recul ${st.L - st2.L}`);
  assert.ok(st2.T10 > st.T10 * 1.1);
  assert.equal(st2.forceEasyNext, true);
});

test('longue coupure après la phase course/marche : sortie longue réduite et retour en course/marche si besoin', () => {
  const st = E.initialState();
  Object.assign(st, { L: E.TOP, longMin: 60, I: 6, lastDate: '2027-06-01' });
  E.detrain(st, '2027-08-15', []);
  assert.ok(st.longMin < 30);
  assert.ok(st.L < E.TOP);
});

test('douleur : 7 jours de repos actif dans le plan généré', () => {
  const res = simulate(3, '2026-11-30', good);
  const last = Object.values(res).sort((a, b) => a.date.localeCompare(b.date)).pop();
  last.pain = true;
  const today = day(last.date, 1);
  const st = E.replay(res, [], today);
  const season = E.generate(SETTINGS, st, today, { results: res });
  const next = season.weeks[0].sessions.concat(season.weeks[1].sessions).filter((s) => s.date <= st.restUntil);
  assert.ok(next.length > 0);
  assert.ok(next.every((s) => s.type === 'rest'));
});

test('génération : le plan démarre au niveau réel, pas à l\'index de semaine', () => {
  const res = simulate(4, '2026-11-30', (w, role) => (role === 'long' ? { completion: 0.6, rpe: 8, stops: 2 } : good()));
  const today = '2026-12-28';
  const st = E.replay(res, [], today);
  assert.equal(st.L, 0);
  const season = E.generate(SETTINGS, st, today, { results: res });
  const endu = season.weeks[0].sessions.find((s) => s.role === 'long');
  assert.match(endu.title, /20 s course/);
});

test('génération : dates de course fixes et 3 blocs dans l\'ordre', () => {
  const st = E.replay({}, [], '2026-11-30');
  const season = E.generate(SETTINGS, st, '2026-11-30', {});
  const races = season.weeks.flatMap((w) => w.sessions).filter((s) => s.raceDay).map((s) => s.date);
  assert.deepEqual(races, ['2027-11-13', '2028-06-18', '2028-10-29']);
});

test('génération : 2 fractionnés + 1 endurance, jamais deux séances dures collées avec mar/jeu/dim', () => {
  const st = E.replay({}, [], '2026-11-30');
  const season = E.generate(SETTINGS, st, '2026-11-30', {});
  const w = season.weeks[0];
  assert.deepEqual(w.sessions.map((s) => s.role).sort(), ['frac1', 'frac2', 'long']);
  assert.equal(w.sessions.find((s) => s.role === 'long').day, 6);
  const hard = w.sessions.filter((s) => s.hard).map((s) => s.day);
  for (const a of hard) for (const b of hard) if (a !== b) assert.ok(Math.abs(a - b) > 1);
});

test('jours choisis : le plan se replace sur lun/mer/ven/sam avec la sortie longue le samedi', () => {
  const st = E.replay({}, [], '2026-11-30');
  const season = E.generate(Object.assign({}, SETTINGS, { days: [0, 2, 4, 5], longDay: 5 }), st, '2026-11-30', {});
  const w = season.weeks[0];
  assert.equal(w.sessions.length, 4);
  assert.equal(w.sessions.find((s) => s.role === 'long').day, 5);
});

test('honnêteté : 1h45 à Vini Vici en partant de zéro est signalé comme peu probable avec un objectif ajusté', () => {
  const st = E.replay({}, [], '2026-11-30');
  const a = E.assess(SETTINGS.races[0], st, '2026-11-30', 0);
  assert.ok(a.prob < 0.3, `probabilité ${a.prob}`);
  assert.ok(a.suggestion > a.goal);
  assert.ok(a.lowData);
  assert.match(a.reasoning, /Données insuffisantes/);
});

test('cibles : chaque segment a une zone et un RPE, les allures suivent le niveau', () => {
  const st = E.replay({}, [], '2026-11-30');
  const season = T.annotate(E.generate(SETTINGS, st, '2026-11-30', {}), { dob: '1990-05-01' });
  const s = season.weeks[0].sessions[0];
  assert.equal(s.targets.length, s.segments.length);
  assert.ok(s.targets.every((t) => t.zone && t.rpe && t.hr));
});

test('date de début : aucune séance avant le début du plan', () => {
  const st = E.replay({}, [], '2026-11-30');
  const season = E.generate(Object.assign({}, SETTINGS, { startDate: '2026-12-20' }), st, '2026-11-30', {});
  const first = season.weeks.flatMap((w) => w.sessions)[0];
  assert.ok(first.date >= '2026-12-20', first.date);
});

// ---------- Séances de réglage : aucun effet sur le moteur ----------
require('../js/cues.js');
require('../js/reglages.js');
const { Reglages: RG, Cues: C } = globalThis;

test('réglages : des séances de test, même mal finies, ne changent rien au moteur', () => {
  const others = [{ date: '2027-01-06', minutes: 120, intensity: 'haute' }];
  const real = simulate(6, '2026-11-30', (w, role) => ({ rpe: 5, completion: 1, durationSec: 1800 }));
  const withTests = Object.assign({}, real);
  for (const [i, d] of RG.LIST.entries()) {
    const s = RG.session(d, day('2026-12-01', i * 5));
    // Pire cas : saisie comme une séance ratée, longue, très dure, avec douleur.
    withTests[s.id] = { id: s.id, reglage: true, date: s.date, role: 'frac1', type: 'frac', level: 0, completion: 0.1, stops: 9, rpe: 10, pain: true, durationSec: 7200, maxContinuous: 99 };
    withTests[s.id + '-sans-drapeau'] = { id: s.id + '-sans-drapeau', date: s.date, role: 'long', type: 'endurance', completion: 0, rpe: 10, durationSec: 9000 };
  }
  const today = '2027-01-12';
  const run = (results) => {
    const st = E.replay(results, [], today, { others });
    const season = T.annotate(E.generate(SETTINGS, st, today, { results, pauses: [] }), { dob: '1990-05-01' });
    const nRes = Object.keys(E.training(results)).length;
    return {
      st, weeks: season.weeks, blocks: season.blocks,
      assess: SETTINGS.races.map((r) => E.assess(r, st, today, nRes)),
      load: E.load(results, others, '2026-12-01', today), acwr: E.acwr(results, others, today),
    };
  };
  assert.deepEqual(run(withTests), run(real));
  assert.equal(Object.keys(E.training(withTests)).length, Object.keys(real).length);
});

test('réglages : 6 à 8 séances courtes, identifiants séparés du plan, pas de rappel de saisie', () => {
  assert.ok(RG.LIST.length >= 6 && RG.LIST.length <= 8, `${RG.LIST.length} séances`);
  for (const d of RG.LIST) {
    const s = RG.session(d, '2027-01-10');
    assert.ok(s.id.startsWith('reglage-') && s.reglage && E.isReglage(s));
    assert.ok(RG.total(d) <= 5 * 60, `${d.id} dure ${RG.total(d)} s`);
    assert.ok(d.check.length >= 2, d.id);
    const clips = C.build(s, { test: true }).voice.flatMap((v) => v.clips);
    assert.ok(!clips.includes('note_app'), d.id);
    assert.equal(s.targets.length, s.segments.length);
  }
});

test('voix : « une minute », « une heure », « une seconde » (féminin)', () => {
  assert.deepEqual(C.dur(60), ['une', 'minute']);
  assert.deepEqual(C.dur(1), ['une', 'seconde']);
  assert.deepEqual(C.dur(3600), ['une', 'heure']);
  assert.deepEqual(C.dur(120), ['n2', 'minutes']);
  const m = require('../voice/manifest.json');
  assert.ok(m.une && require('node:fs').existsSync(require('node:path').join(__dirname, '../voice', m.une.file)));
});

test('réglages : sur iPhone, 6 tests visibles, les 2 tests Android repliés à part', () => {
  const ios = RG.visible(false).map((d) => d.id);
  assert.deepEqual(ios, ['son', 'bips', 'ecran', 'controles', 'gps', 'montre']);
  assert.deepEqual(RG.androidOnly(false).map((d) => d.id), ['android', 'cardio']);
  assert.equal(RG.visible(true).length, 8);
  assert.equal(RG.androidOnly(true).length, 0);
  assert.match(RG.find('gps').what, /s'arrête dès que l'écran se verrouille/);
});

test('analyse : résumé de fichier, plan compact et trace attachés aux résultats ne changent rien au moteur', () => {
  require('../js/analysis.js');
  const today = '2027-01-12';
  const others = [{ date: '2027-01-06', minutes: 120, intensity: 'haute' }];
  const real = simulate(6, '2026-11-30', () => ({ rpe: 5, completion: 1, durationSec: 1800 }));
  const enriched = {};
  for (const [id, r] of Object.entries(real)) {
    enriched[id] = Object.assign({}, r, {
      file: 'FIT', ivId: 'i' + id, plan: [['walk', 90, 0, 0, 0], ['run', 60, 400, 440, 150]],
      an: { v: 1, dur: 3600, dist: 9000, runSec: 3000, walkSec: 600, maxRun: 1500, nRuns: 3, avgHR: 175, maxHR: 199, zones: [0, 0, 600, 1800, 1200], dplus: 900, ef: 0.5, drift: 15, cad: 170, pva: [] },
    });
  }
  const run = (results) => {
    const st = E.replay(results, [], today, { others });
    const season = T.annotate(E.generate(SETTINGS, st, today, { results, pauses: [] }), { dob: '1990-05-01' });
    return { st, weeks: season.weeks, assess: SETTINGS.races.map((r) => E.assess(r, st, today, Object.keys(results).length)), acwr: E.acwr(results, others, today) };
  };
  assert.deepEqual(run(enriched), run(real));
});
