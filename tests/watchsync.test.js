'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/watchsync.js');
require('../js/analysis.js');
const WS = globalThis.WatchSync, AN = globalThis.Analysis;

// Faux serveur Intervals.icu : routes -> réponses ; garde les appels pour vérification.
function mockFetch(routes) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, opts });
    for (const [re, r] of routes) {
      if (re.test(url)) {
        if (r === 'network') throw new TypeError('Load failed');
        return { status: r.status || 200, ok: (r.status || 200) < 300, json: async () => r.body };
      }
    }
    return { status: 404, ok: false, json: async () => ({}) };
  };
  f.calls = calls;
  return f;
}
const run = (id, date, extra) => Object.assign({ id, start_date_local: `${date}T18:00:00`, type: 'Run', name: 'Course', moving_time: 2160, distance: 3990, average_heartrate: 139, max_heartrate: 163, source: 'AMAZFIT' }, extra || {});
const stub = (id, date) => ({ id, start_date_local: `${date}T08:00:00`, source: 'STRAVA', _note: 'STRAVA activities are not available via the API' });

test('liste des activités : clé en Basic API_KEY, fenêtre de dates, route /api/v1', async () => {
  const f = mockFetch([[/\/athlete\/0\/activities\?oldest=2026-11-29&newest=2026-12-13$/, { body: [run('i1', '2026-12-12')] }]]);
  const list = await WS.fetchActivities('secret', '2026-11-29', '2026-12-13', f);
  assert.equal(list.length, 1);
  assert.ok(f.calls[0].url.startsWith('https://intervals.icu/api/v1/'));
  assert.equal(f.calls[0].opts.headers.Authorization, 'Basic ' + Buffer.from('API_KEY:secret').toString('base64'));
});

test('erreurs : clé absente, 401, réseau/CORS, 429, 500 donnent un message clair', async () => {
  await assert.rejects(WS.fetchActivities('', 'a', 'b', mockFetch([])), (e) => e.kind === 'nokey' && /Clé API/.test(e.message));
  await assert.rejects(WS.fetchActivities('k', 'a', 'b', mockFetch([[/activities/, { status: 401 }]])), (e) => e.kind === 'auth' && /refusée/.test(e.message));
  await assert.rejects(WS.fetchActivities('k', 'a', 'b', mockFetch([[/activities/, 'network']])), (e) => e.kind === 'network' && /CORS/.test(e.message));
  await assert.rejects(WS.fetchActivities('k', 'a', 'b', mockFetch([[/activities/, { status: 429 }]])), (e) => /minute/.test(e.message));
  await assert.rejects(WS.fetchActivities('k', 'a', 'b', mockFetch([[/activities/, { status: 500 }]])), (e) => e.kind === 'http' && /500/.test(e.message));
  await assert.rejects(WS.fetchActivities('k', 'a', 'b', mockFetch([[/activities/, { body: { error: 'x' } }]])), (e) => e.kind === 'format');
});

test('flux absents ou refusés (403/404/422) : liste vide, pas d\'erreur', async () => {
  for (const status of [403, 404, 422]) assert.deepEqual(await WS.fetchStreams('k', 'i9', mockFetch([[/streams/, { status }]])), []);
  await assert.rejects(WS.fetchStreams('k', 'i9', mockFetch([[/streams/, { status: 401 }]])), (e) => e.kind === 'auth');
});

test('types : course, marche (≥ 15 min), raquette, autre, activité vide (Strava)', () => {
  assert.equal(WS.kindOf(run('a', '2026-12-01')), 'run');
  assert.equal(WS.kindOf(run('a', '2026-12-01', { type: 'TrailRun' })), 'run');
  assert.equal(WS.kindOf(run('a', '2026-12-01', { type: 'Walk', moving_time: 1800 })), 'walk');
  assert.equal(WS.kindOf(run('a', '2026-12-01', { type: 'Walk', moving_time: 600 })), 'other');
  assert.equal(WS.kindOf(run('a', '2026-12-01', { type: 'Badminton' })), 'racket');
  assert.equal(WS.kindOf(run('a', '2026-12-01', { type: 'Ride' })), 'other');
  assert.equal(WS.kindOf(stub('s', '2026-12-01')), 'stub');
  assert.equal(WS.kindOf({ id: 'x', start_date_local: '2026-12-01T08:00:00' }), 'stub');
});

test('dédoublonnage : jamais deux fois la même activité', () => {
  const list = [run('i1', '2026-12-10'), run('i1', '2026-12-10'), run('i2', '2026-12-11'), run('i3', '2026-12-12'), run('i4', '2026-12-12'), run(5, '2026-12-12')];
  const watch = { seen: { i2: 'séance' }, items: { i3: { id: 'i3' } } };
  const out = WS.fresh(list, watch, new Set(['i4']));
  assert.deepEqual(out.map((x) => x.id), ['i1', '5']);
  assert.equal(out[0].kind, 'run');
  assert.equal(out[0].dur, 2160);
  assert.equal(out[0].avgHR, 139);
});

test('flux -> échantillons {s, hr, dist, alt, cad} utilisables par l\'analyse', () => {
  const n = 600, time = [], hr = [], dist = [], alt = [], cad = [];
  for (let i = 0; i < n; i++) { time.push(i * 2); hr.push(120 + (i % 60)); dist.push(i * 2 * 2.3); alt.push(20 + i * 0.01); cad.push(i % 120 < 60 ? 80 : 55); }
  const sum = WS.summary(run('i1', '2026-12-12', { moving_time: null, elapsed_time: 1198, distance: null, average_heartrate: null, max_heartrate: null }));
  const act = WS.streamsToActivity(sum, [{ type: 'time', data: time }, { type: 'heartrate', data: hr }, { type: 'distance', data: dist }, { type: 'altitude', data: alt }, { type: 'cadence', data: cad }]);
  assert.equal(act.format, 'Intervals.icu');
  assert.equal(act.ivId, 'i1');
  assert.equal(act.samples.length, n);
  assert.deepEqual(act.samples[1], { s: 2, hr: 121, dist: 4.6, alt: 20.01, cad: 80 });
  assert.equal(act.maxHR, 179);
  assert.ok(act.hasHR && act.hasCad);
  const tr = AN.resample(act.samples);
  assert.ok(tr && tr.hr && tr.d && tr.cad && tr.alt);
  const segs = AN.runWalk(tr);
  assert.ok(segs.some((s) => s.k === 'run') && segs.some((s) => s.k === 'walk'));
});

test('flux : distance reconstruite depuis la vitesse ; FC à 0 ignorée ; sans FC ni distance = vide', () => {
  const sum = WS.summary(run('i1', '2026-12-12', { distance: null }));
  const act = WS.streamsToActivity(sum, [{ type: 'time', data: [0, 1, 2, 4] }, { type: 'velocity_smooth', data: [2, 2, 2, 3] }, { type: 'heartrate', data: [0, 110, 112, 115] }]);
  assert.deepEqual(act.samples.map((x) => x.dist), [0, 2, 4, 10]);
  assert.equal(act.samples[0].hr, null);
  assert.equal(act.distance, 10);
  assert.equal(WS.streamsToActivity(sum, []), null);
  assert.equal(WS.streamsToActivity(sum, [{ type: 'time', data: [0, 1, 2] }, { type: 'altitude', data: [1, 2, 3] }]), null);
  assert.equal(WS.streamsToActivity(sum, [{ type: 'heartrate', data: [120] }]), null);
});

test('rapprochement : même jour d\'abord, sinon la plus proche (±3 j), une séance par activité', () => {
  const sessions = [
    { id: 'mar', date: '2026-12-08' }, { id: 'jeu', date: '2026-12-10' }, { id: 'sam', date: '2026-12-12' }, { id: 'futur', date: '2026-12-15' },
  ];
  const it = (id, date, kind, dur) => ({ id, date, kind: kind || 'run', dur: dur || 1800 });
  const m = WS.match([it('a', '2026-12-10'), it('b', '2026-12-11'), it('c', '2026-12-12'), it('d', '2026-12-13')], sessions, '2026-12-13');
  assert.deepEqual(m.a, { sessionId: 'jeu', diff: 0 });
  assert.equal(m.b.sessionId, 'mar');
  assert.equal(m.b.diff, -3);
  assert.deepEqual(m.c, { sessionId: 'sam', diff: 0 });
  assert.deepEqual(m.d, { sessionId: null, diff: null });
  const two = WS.match([it('court', '2026-12-12', 'run', 600), it('long', '2026-12-12', 'run', 2400), it('marche', '2026-12-12', 'walk', 3000)], [{ id: 'sam', date: '2026-12-12' }], '2026-12-13');
  assert.equal(two.long.sessionId, 'sam');
  assert.equal(two.court.sessionId, null);
  assert.equal(two.marche.sessionId, null);
  const walkOnly = WS.match([it('w', '2026-12-11', 'walk')], [{ id: 'sam', date: '2026-12-12' }], '2026-12-13');
  assert.equal(walkOnly.w.sessionId, null, 'une marche ne se rapproche que du même jour');
  const early = WS.match([it('e', '2026-12-11')], [{ id: 'x', date: '2026-12-10' }, { id: 'y', date: '2026-12-12' }], '2026-12-13');
  assert.equal(early.e.sessionId, 'x', 'à égalité, la séance déjà passée est préférée');
});

test('fenêtre : 14 jours au départ, puis depuis la dernière synchro moins 2 jours, 60 jours au plus', () => {
  assert.equal(WS.since(null, '2026-12-13'), '2026-11-29');
  assert.equal(WS.since('2026-12-10', '2026-12-13'), '2026-12-08');
  assert.equal(WS.since('2026-01-01', '2026-12-13'), '2026-10-14');
  assert.equal(WS.since('2026-12-20', '2026-12-13'), '2026-12-13');
});

test('diagnostic : clé OK, activités comptées, sources, flux de la plus récente course', async () => {
  const f = mockFetch([
    [/activities/, { body: [run('i1', '2026-12-10'), run('i2', '2026-12-12'), stub('s1', '2026-12-11'), run('b1', '2026-12-09', { type: 'Badminton' })] }],
    [/activity\/i2\/streams/, { body: [{ type: 'time', data: [0, 1, 2] }, { type: 'heartrate', data: [100, 101, 102] }, { type: 'distance', data: [0, 2, 4] }] }],
  ]);
  const d = await WS.diagnose('k', '2026-12-13', f);
  assert.equal(d.auth, true);
  assert.equal(d.n, 4);
  assert.deepEqual(d.kinds, { run: 2, stub: 1, racket: 1 });
  assert.equal(d.stubs, 1);
  assert.equal(d.sources['Amazfit / Zepp'], 3);
  assert.equal(d.sources.Strava, 1);
  assert.equal(d.tested.id, 'i2');
  assert.deepEqual(d.streams, { ok: true, points: 3, hr: true, cad: false, alt: false, dist: true });
  const empty = await WS.diagnose('k', '2026-12-13', mockFetch([[/activities/, { body: [run('i2', '2026-12-12')] }], [/streams/, { body: [] }]]));
  assert.deepEqual(empty.streams, { ok: false });
});
