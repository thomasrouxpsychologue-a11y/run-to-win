// Lecteur de séance : une seule piste audio pré-rendue (voix + bips), lisible écran verrouillé sur iPhone.
// L'affichage suit audio.currentTime ; le GPS et les annonces kilométriques ne marchent qu'écran allumé.
(function () {
  'use strict';
  const P = window.Plan, T = window.Targets, C = window.Cues;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WORK = ['run', 'easy', 'stride', 'tempo', 'fast', 'hill', 'race', 'test'];
  let X = null;
  const RN = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins && window.Capacitor.Plugins.RunNative) || null;
  const now = () => (X.native ? X.t || 0 : X.audio.currentTime);

  const PERMS = [
    ['location', 'Position (GPS)', 'Mesure la distance et l\'allure, même écran éteint. La position reste sur le téléphone.'],
    ['notifications', 'Notifications', 'Affiche la séance en cours (segment, temps, km, cardio). Android l\'exige pour garder la séance active écran éteint.'],
    ['bluetooth', 'Bluetooth', 'Lit ton cardio en direct depuis la montre (Amazfit : Heart Rate Push ; ou une ceinture cardio). Facultatif.'],
    ['battery', 'Optimisation de batterie', 'Évite qu\'Android coupe la séance au bout de quelques minutes écran éteint.'],
  ];
  async function permScreen(after) {
    const st = await RN().permissionStatus();
    const missing = PERMS.filter(([k]) => !st[k]);
    if (!missing.length) { after(); return; }
    el().innerHTML = `<div class="seg" style="font-size:26px">Autorisations</div><p class="small" style="opacity:.8">Pour guider la séance écran éteint, l'appli a besoin de :</p>
      ${PERMS.map(([k, t, d]) => `<div style="margin:10px 0"><div class="row"><b class="grow">${t}</b>${st[k] ? '<span>✓</span>' : `<button class="btn sm" data-perm="${k}">Autoriser</button>`}</div><div class="small" style="opacity:.75">${d}</div></div>`).join('')}
      <div class="ctrl"><button class="btn" data-pl="perm-go">Continuer</button></div>`;
    X.afterPerm = after;
  }
  async function openNative(session, opts, onDone) {
    const p = el();
    p.hidden = false;
    X = { native: true, session, opts, onDone, segStats: session.segments.map(() => ({ actual: 0, stops: 0, skipped: false })), t: 0 };
    const manifest = await C.loadManifest('voice/');
    X.plan = C.build(session, { named: opts.named, test: opts.test });
    X.cfg = {
      title: session.title, total: X.plan.total, gps: true, hr: true,
      cues: X.plan.voice.map((v) => ({ t: v.t, text: C.toText(v.clips, manifest) })),
      beeps: X.plan.beeps,
      segments: X.plan.bounds.map((b, i) => ({ start: b.start, end: b.end, label: b.seg.label, target: T.describe(session.targets && session.targets[i]) })),
    };
    permScreen(() => ready());
  }

  function el() { return document.getElementById('player'); }
  const mmss = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  async function open(session, opts, onDone) {
    close();
    if (RN()) return openNative(session, opts, onDone);
    const p = el();
    p.hidden = false;
    p.innerHTML = `<div class="small" style="opacity:.7">${esc(session.title)}</div><div class="seg">Préparation de la piste audio…</div>
      <div class="strip" style="height:6px;background:#1e293b"><i id="plProg" style="width:0;background:#f97316"></i></div>
      <div class="warn" style="margin-top:16px">Mets tes écouteurs. Une fois lancée, la séance continue écran verrouillé. Lance aussi ta montre (course) pour le GPS et la FC.</div>
      <div class="ctrl"><button class="btn alt" data-pl="close">Annuler</button></div>`;
    X = { session, opts, onDone, segStats: session.segments.map(() => ({ actual: 0, stops: 0, skipped: false })), dist: 0, samples: [], lastPos: null, nextKm: 1 };
    try {
      const r = await C.render(session, { named: opts.named, test: opts.test, base: 'voice/' }, (f) => { const b = document.getElementById('plProg'); if (b) b.style.width = Math.round(f * 100) + '%'; });
      if (!X) return;
      X.plan = r.plan;
      X.url = URL.createObjectURL(r.blob);
      X.audio = new Audio(X.url);
      X.audio.preload = 'auto';
      ready();
    } catch (e) {
      p.innerHTML = `<div class="seg">Piste audio impossible</div><p>${esc(e.message)}</p><div class="ctrl"><button class="btn alt" data-pl="close">Fermer</button></div>`;
    }
  }

  function ready() {
    const s = X.session;
    const total = X.plan.bounds.length ? X.plan.bounds[X.plan.bounds.length - 1].end : 0;
    el().innerHTML = `<div class="small" style="opacity:.7">${esc(s.title)}</div>
      <div class="seg" id="plSeg">Prêt</div><div class="tg" id="plTg">${mmss(total)} au total · ${s.segments.length} segments</div>
      <div class="time" id="plTime">${mmss(total)}</div>
      <div class="strip" id="plStrip">${X.plan.bounds.map((b) => `<i style="flex:${b.end - b.start};background:${(P.KINDS[b.seg.k] || P.KINDS.easy).color}"></i>`).join('')}</div>
      <div class="meta"><span id="plEl">0:00</span><span id="plDist"></span><span id="plRem">-${mmss(total)}</span></div>
      <div class="next" id="plNext"></div>
      <div class="warn" id="plWarn" hidden></div>
      ${X.opts.test ? '<div class="small" style="opacity:.8;margin-top:8px">Séance de réglage : rien n\'est enregistré dans ton entraînement. Arrête quand tu veux.</div>' : ''}
      <div class="ctrl" id="plCtrl"><button class="btn" data-pl="start" style="flex:2">▶ Démarrer</button><button class="btn alt" data-pl="close">Fermer</button></div>`;
  }

  function controls() {
    document.getElementById('plCtrl').innerHTML = X.opts.test
      ? `<button class="btn alt" data-pl="pause" id="plPause">Pause</button><button class="btn alt" data-pl="skip">Suivant</button><button class="btn" data-pl="end">Arrêter</button>`
      : `<button class="btn alt" data-pl="pause" id="plPause">Pause</button><button class="btn alt" data-pl="stop">Je marche</button><button class="btn alt" data-pl="skip">Suivant</button><button class="btn" data-pl="end">Fin</button>`;
  }
  async function startNative() {
    try { await RN().start(X.cfg); } catch (e) { const w = document.getElementById('plWarn'); w.hidden = false; w.textContent = 'Démarrage impossible : ' + e.message; return; }
    X.started = Date.now();
    controls();
    X.endL = await RN().addListener('sessionEnd', (d) => { X && (X.t = d.elapsed, X.nativeSum = d); finish(); });
    X.last = 0;
    X.timer = setInterval(async () => {
      if (!X) return;
      const st = await RN().status();
      if (!X) return;
      X.t = st.elapsed || X.t; X.paused = st.paused; X.nativeSt = st;
      if (st.gps) set('plDist', `${(st.distance / 1000).toFixed(2)} km${st.hr ? ' · ' + st.hr + ' bpm' : ''}`);
      else if (st.hr) set('plDist', `${st.hr} bpm`);
      tick();
      if (!st.running && X.t > 1) finish();
    }, 500);
  }
  function start() {
    if (X.native) return startNative();
    const a = X.audio;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* non supporté */ }
    a.play().then(() => {
      X.started = Date.now();
      controls();
      media();
      wake();
      if (X.opts.gpsKm) gps();
      X.last = a.currentTime;
      X.timer = setInterval(tick, 250);
      a.addEventListener('ended', () => finish(true));
    }).catch((e) => {
      const w = document.getElementById('plWarn');
      w.hidden = false;
      w.textContent = `Lecture refusée par le téléphone (${e.name}). Sur iPhone depuis l'écran d'accueil : ferme l'appli et rouvre-la, ou ouvre la page dans Safari.`;
    });
  }

  function media() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: X.session.title, artist: 'Run to Win', album: 'Séance guidée', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    navigator.mediaSession.setActionHandler('play', () => { X.audio.play(); });
    navigator.mediaSession.setActionHandler('pause', () => { pause(); });
    try { navigator.mediaSession.setActionHandler('nexttrack', () => skip()); } catch (e) { /* non supporté */ }
  }
  async function wake() {
    try { if ('wakeLock' in navigator) X.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* refusé : l'écran peut s'éteindre, l'audio continue */ }
  }
  document.addEventListener('visibilitychange', () => { if (X && X.started && document.visibilityState === 'visible' && !X.audio.paused) wake(); });

  function idxAt(t) {
    const b = X.plan.bounds;
    for (let i = 0; i < b.length; i++) if (t < b[i].end) return i;
    return b.length - 1;
  }
  function tick() {
    if (!X || (!X.audio && !X.native)) return;
    const a = X.audio || {}, t = now();
    const i = idxAt(t);
    const dt = t - X.last;
    if (dt > 0 && dt < 2) X.segStats[i].actual += dt;
    X.last = t;
    X.idx = i;
    const b = X.plan.bounds[i], s = X.session, tg = s.targets && s.targets[i];
    const total = X.plan.bounds[X.plan.bounds.length - 1].end;
    set('plSeg', esc(b.seg.label) + (b.seg.d ? '' : ' (jusqu\'à l\'arrivée)'));
    set('plTg', esc(T.describe(tg)));
    set('plTime', mmss(b.end - t));
    set('plEl', mmss(t));
    set('plRem', '-' + mmss(total - t));
    const n = X.plan.bounds[i + 1];
    set('plNext', n ? `Ensuite : ${esc(n.seg.label)} · ${n.seg.d ? P.fmtShort(n.seg.d) : 'au bouton'}` : 'Dernier segment');
    if (X.opts.gpsKm && !X.native) set('plDist', `${(X.dist / 1000).toFixed(2)} km`);
    if (!X.native && 'mediaSession' in navigator && navigator.mediaSession.setPositionState && a.duration) {
      try { navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(t, a.duration), playbackRate: 1 }); } catch (e) { /* ignore */ }
    }
  }
  const set = (id, h) => { const e = document.getElementById(id); if (e && e.innerHTML !== h) e.innerHTML = h; };

  function pause() {
    if (X.native) {
      if (X.paused) { RN().resume(); X.paused = false; set('plPause', 'Pause'); } else { RN().pause(); X.paused = true; set('plPause', 'Reprendre'); if (WORK.includes(X.session.segments[X.idx || 0].k)) X.segStats[X.idx || 0].stops++; }
      return;
    }
    const a = X.audio;
    if (a.paused) { a.play(); set('plPause', 'Pause'); return; }
    a.pause();
    set('plPause', 'Reprendre');
    if (WORK.includes(X.session.segments[X.idx || 0].k)) X.segStats[X.idx || 0].stops++;
  }
  function stopMark() {
    const i = X.idx || 0;
    X.segStats[i].stops++;
    window.App.toast('Arrêt noté. Marche, puis reprends quand tu peux : c\'est compté honnêtement.');
  }
  function skip() {
    const i = X.idx || 0, b = X.plan.bounds[i];
    const g = X.session.segments[i];
    if (!g.d) X.openSec = now() - b.start;
    if (X.segStats[i].actual < (b.end - b.start) * 0.9 && g.d) X.segStats[i].skipped = true;
    if (X.native) { RN().seek({ t: b.end + 0.05 }); X.t = b.end + 0.05; X.last = X.t; return; }
    X.audio.currentTime = Math.min(X.audio.duration || b.end, b.end + 0.05);
    X.last = X.audio.currentTime;
  }

  function gps() {
    if (!navigator.geolocation) return;
    X.watch = navigator.geolocation.watchPosition((pos) => {
      const c = pos.coords;
      if (c.accuracy > 30) return;
      const pt = { lat: c.latitude, lon: c.longitude };
      if (X.lastPos) {
        const d = window.Importers.hav(X.lastPos, pt);
        if (d > 2 && d < 100) X.dist += d;
      }
      X.lastPos = pt;
      X.samples.push({ s: X.audio.currentTime, dist: X.dist });
      if (X.dist >= X.nextKm * 1000) {
        const el2 = X.audio.currentTime;
        const pace = el2 / (X.dist / 1000);
        say(`${X.nextKm} kilomètre${X.nextKm > 1 ? 's' : ''}. Allure moyenne ${Math.floor(pace / 60)} minutes ${Math.round(pace % 60)}.`);
        X.nextKm++;
      }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 2000 });
  }
  function say(text) {
    if (!('speechSynthesis' in window) || document.visibilityState !== 'visible') return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    speechSynthesis.speak(u);
  }

  async function finish() {
    if (!X || X.finished) return;
    X.finished = true;
    if (X.native && !X.nativeSum) { try { X.nativeSum = await RN().stop(); } catch (e) { /* déjà arrêté */ } }
    tick();
    const s = X.session;
    const work = s.segments.map((g, i) => i).filter((i) => WORK.includes(s.segments[i].k));
    let ok = 0, stops = 0;
    for (const i of work) {
      const st = X.segStats[i], planned = s.segments[i].d || s.segments[i].est || 1;
      stops += st.stops;
      if (!st.skipped && st.actual >= planned * 0.9 - 1 && st.stops === 0) ok++;
      else if (!s.segments[i].d && !st.skipped) ok++;
    }
    const data = {
      mode: 'player', completion: work.length ? ok / work.length : 1, stops,
      durationSec: Math.round(now()), distance: X.native ? ((X.nativeSum || X.nativeSt || {}).distance > 200 ? (X.nativeSum || X.nativeSt).distance : null) : (X.opts.gpsKm && X.dist > 200 ? Math.round(X.dist) : null),
      avgHR: X.native ? ((X.nativeSum || X.nativeSt || {}).hrAvg || null) : null,
      openSec: X.openSec ? Math.round(X.openSec) : null,
    };
    const done = X.onDone;
    close();
    if (done) done(data);
  }

  function close() {
    if (!X) { const p = el(); if (p) p.hidden = true; return; }
    clearInterval(X.timer);
    if (X.native) { if (!X.finished && X.started) RN().stop(); if (X.endL) X.endL.remove(); }
    if (X.audio) { X.audio.pause(); X.audio.src = ''; }
    if (X.url) URL.revokeObjectURL(X.url);
    if (X.watch != null) navigator.geolocation.clearWatch(X.watch);
    if (X.lock) X.lock.release().catch(() => {});
    X = null;
    el().hidden = true;
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pl]');
    if (!b || !X && b.dataset.pl !== 'close') return;
    switch (b.dataset.pl) {
      case 'start': start(); break;
      case 'pause': pause(); break;
      case 'stop': stopMark(); break;
      case 'skip': skip(); break;
      case 'end': if (X.opts.test) { finish(); break; } if (confirm('Terminer la séance maintenant ? Les segments non faits seront comptés comme non tenus.')) { const i = X.idx || 0; for (let j = i + 1; j < X.segStats.length; j++) X.segStats[j].skipped = true; finish(); } break;
      case 'close': close(); break;
      case 'perm-go': { const f = X.afterPerm; X.afterPerm = null; if (f) f(); break; }
      default: break;
    }
  });

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-perm]');
    if (!b || !X || !RN()) return;
    const k = b.dataset.perm;
    if (k === 'battery') await RN().requestBatteryExemption();
    else await RN().requestPerm({ which: k });
    setTimeout(() => permScreen(X.afterPerm || (() => ready())), k === 'battery' ? 1500 : 100);
  });

  window.Player = { open, close, state: () => X };
})();
