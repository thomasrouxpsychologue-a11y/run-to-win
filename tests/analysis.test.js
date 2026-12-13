// Tests des calculs d'analyse (données synthétiques) : node --test tests/analysis.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/analysis.js');
const A = globalThis.Analysis;

// Séance synthétique : liste de [type, durée s, vitesse m/s, FC, cadence], échantillons toutes les secondes.
function synth(blocks, opts = {}) {
  const out = [];
  let s = 0, d = 0;
  for (const [k, dur, v, hr, cad] of blocks) {
    for (let i = 0; i < dur; i++) {
      out.push({ s, dist: d, hr: typeof hr === 'function' ? hr(s) : hr, cad: opts.noCad ? null : cad, alt: opts.alt ? opts.alt(s, d) : null });
      s++; d += v;
    }
  }
  out.push({ s, dist: d, hr: out[out.length - 1].hr, cad: opts.noCad ? null : out[out.length - 1].cad, alt: opts.alt ? opts.alt(s, d) : null });
  return out;
}
const ZONES = [{ z: 1, lo: 98, hi: 117 }, { z: 2, lo: 118, hi: 137 }, { z: 3, lo: 138, hi: 156 }, { z: 4, lo: 157, hi: 176 }, { z: 5, lo: 177, hi: 195 }];

test('course/marche : 20 s de course au départ, puis 90 s, la plus longue course vaut 90 s', () => {
  const tr = A.resample(synth([['walk', 120, 1.4, 110, 112], ['run', 20, 2.3, 140, 162], ['walk', 90, 1.4, 120, 110], ['run', 90, 2.4, 150, 164], ['walk', 60, 1.3, 125, 108]]), 2);
  const segs = A.runWalk(tr);
  assert.deepEqual(segs.map((x) => x.k), ['walk', 'run', 'walk', 'run', 'walk']);
  const lr = A.longestRun(segs);
  assert.ok(Math.abs(lr - 90) <= 4, `plus longue course ${lr}`);
  const first = segs[1].end - segs[1].start;
  assert.ok(Math.abs(first - 20) <= 4, `première course ${first}`);
});

test('course/marche sans cadence : la vitesse suffit', () => {
  const tr = A.resample(synth([['walk', 100, 1.4, 110], ['run', 60, 2.5, 150], ['walk', 100, 1.4, 120]], { noCad: true }), 2);
  assert.equal(tr.cad, null);
  const segs = A.runWalk(tr);
  assert.deepEqual(segs.map((x) => x.k), ['walk', 'run', 'walk']);
  assert.ok(Math.abs(A.longestRun(segs) - 60) <= 8, String(A.longestRun(segs)));
});

test('cadence d\'un seul pied (80) doublée en pas/min (160)', () => {
  const tr = A.resample(synth([['run', 120, 2.5, 150, 80]]), 2);
  assert.ok(tr.cad.every((c) => c === 160));
});

test('temps au km : 2,5 m/s = 6:40/km, D+ par km et dernier bout partiel', () => {
  // 2600 m à 2,5 m/s ; montée de 20 m sur le 2e km seulement.
  const alt = (s, d) => 100 + (d > 1000 && d <= 2000 ? (d - 1000) * 0.02 : d > 2000 ? 20 : 0);
  const tr = A.resample(synth([['run', 1040, 2.5, 150, 160]], { alt }), 2);
  const sp = A.splits(tr);
  assert.equal(sp.length, 3);
  assert.equal(sp[0].km, 1);
  assert.ok(Math.abs(sp[0].pace - 400) < 3, `allure ${sp[0].pace}`);
  assert.ok(Math.abs(sp[1].pace - 400) < 3);
  assert.equal(sp[2].len, 600);
  assert.ok(Math.abs(sp[2].pace - 400) < 5);
  assert.ok(sp[0].dplus <= 1, `D+ km1 ${sp[0].dplus}`);
  assert.ok(Math.abs(sp[1].dplus - 20) <= 2, `D+ km2 ${sp[1].dplus}`);
  assert.equal(sp[0].hr, 150);
});

test('D+ : le bruit d\'altitude (±1 m) ne compte pas', () => {
  const noisy = Array.from({ length: 500 }, (_, i) => 100 + (i % 2 ? 0.9 : -0.9));
  assert.equal(A.climb(noisy), 0);
  const up = Array.from({ length: 100 }, (_, i) => 100 + i * 0.5);
  assert.ok(Math.abs(A.climb(up) - 49.5) <= 2);
});

test('zones : temps exact par zone, hors bornes ramené en Z1/Z5', () => {
  const tr = A.resample(synth([['walk', 100, 1.4, 90], ['run', 200, 2.5, 130], ['run', 100, 2.8, 160], ['run', 50, 3.2, 199]]), 1);
  const z = A.zoneTime(tr, ZONES);
  assert.deepEqual(z, [100, 200, 0, 100, 51]);
});

test('dérive cardiaque : même allure, FC qui monte de 140 à 154 = environ 5 % ; FC stable = 0', () => {
  const rising = A.resample(synth([['run', 2400, 2.5, (s) => 140 + 14 * s / 2400, 160]]), 2);
  const d1 = A.drift(rising, A.runWalk(rising));
  assert.ok(d1.value > 4 && d1.value < 6, `dérive ${d1.value}`);
  assert.ok(d1.hr2 > d1.hr1);
  const flat = A.resample(synth([['run', 2400, 2.5, 145, 160]]), 2);
  assert.equal(A.drift(flat, A.runWalk(flat)).value, 0);
  const short = A.resample(synth([['run', 300, 2.5, 145, 160]]), 2);
  assert.equal(A.drift(short, A.runWalk(short)).value, null);
});

test('prévu / réalisé par segment', () => {
  const tr = A.resample(synth([['walk', 60, 1.25, 110, 110], ['run', 30, 2.5, 150, 160], ['walk', 60, 1.25, 120, 110]]), 1);
  const pva = A.plannedVsActual(tr, [{ k: 'walk', d: 60 }, { k: 'run', d: 30, tp: [380, 420], thr: 155 }, { k: 'walk', d: 60 }]);
  assert.equal(pva.length, 3);
  assert.ok(Math.abs(pva[1].pace - 400) < 15, `allure ${pva[1].pace}`);
  assert.ok(Math.abs(pva[0].pace - 800) < 30);
  assert.equal(pva[1].hr, 150);
});

test('résumé compact : temps couru/marché, plus longue course, efficacité, taille raisonnable', () => {
  const blocks = [];
  for (let i = 0; i < 8; i++) blocks.push(['walk', 90, 1.4, 118, 112], ['run', 60, 2.4, 148, 162]);
  const tr = A.resample(synth(blocks), 2);
  const s = A.summary(tr, ZONES, null);
  assert.ok(Math.abs(s.runSec - 480) <= 20, `couru ${s.runSec}`);
  assert.ok(Math.abs(s.maxRun - 60) <= 4);
  assert.equal(s.nRuns, 8);
  assert.ok(s.ef > 0.9 && s.ef < 1.05, `EF ${s.ef}`); // 144 m/min / 148 bpm
  assert.ok(JSON.stringify(s).length < 600);
  assert.ok(JSON.stringify(tr).length < 25000, `trace ${JSON.stringify(tr).length} octets`);
});
