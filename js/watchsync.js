// Récupération automatique des séances de la montre via l'API Intervals.icu (Zepp → Intervals.icu → appli).
// Lecture seule côté Intervals.icu ; la clé reste sur le téléphone. Aucune fonction ici ne touche au moteur.
(function (global) {
  'use strict';
  const BASE = 'https://intervals.icu/api/v1';
  const STREAMS = 'time,heartrate,distance,altitude,cadence,velocity_smooth';
  const RUN = /^(run|trailrun|virtualrun|treadmill|treadmillrun|indoorrun)$/i;
  const WALK = /^(walk|hike|virtualwalk)$/i;
  const RACKET = /badminton|squash|tennis|padel|pickleball|racquet/i;
  const MIN_WALK = 15 * 60;

  class SyncError extends Error {
    constructor(kind, message) { super(message); this.kind = kind; }
  }

  const b64 = (s) => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s).toString('base64'));
  const dayNum = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5);
  const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  const addDays = (iso, k) => isoOf(dayNum(iso) + k);

  async function req(key, path, f, soft) {
    if (!key) throw new SyncError('nokey', 'Clé API Intervals.icu manquante : colle-la dans l\'onglet Montre.');
    let res;
    try {
      res = await f(BASE + path, { headers: { Authorization: 'Basic ' + b64('API_KEY:' + key), Accept: 'application/json' } });
    } catch (e) {
      throw new SyncError('network', 'Intervals.icu injoignable : pas de réseau, ou appel bloqué par le navigateur (CORS). Réessaie avec une connexion ; si ça continue, télécharge le fichier à la main.');
    }
    if (res.status === 401 || (res.status === 403 && !soft)) throw new SyncError('auth', 'Clé API refusée par Intervals.icu : recopie-la depuis Settings › Developer Settings.');
    if (soft && [403, 404, 422].includes(res.status)) return null;
    if (res.status === 429) throw new SyncError('http', 'Intervals.icu limite les appels : réessaie dans une minute.');
    if (!res.ok) throw new SyncError('http', `Intervals.icu a répondu ${res.status}.`);
    try { return await res.json(); } catch (e) { throw new SyncError('format', 'Réponse d\'Intervals.icu illisible.'); }
  }

  const fetchActivities = async (key, oldest, newest, f) => {
    const list = await req(key, `/athlete/0/activities?oldest=${oldest}&newest=${newest}`, f || global.fetch);
    if (!Array.isArray(list)) throw new SyncError('format', 'Réponse d\'Intervals.icu inattendue (liste d\'activités).');
    return list;
  };
  const fetchStreams = async (key, id, f) => {
    const s = await req(key, `/activity/${encodeURIComponent(id)}/streams.json?types=${STREAMS}`, f || global.fetch, true);
    return Array.isArray(s) ? s : [];
  };

  // Activité réduite à ce que l'appli garde (pas de trace ici).
  const isStub = (a) => !!(a && (/not available via the api/i.test(a._note || a.name || '') || (!a.type && !a.moving_time && !a.elapsed_time)));
  function kindOf(a) {
    if (isStub(a)) return 'stub';
    const t = String(a.type || '');
    if (RUN.test(t)) return 'run';
    if (WALK.test(t)) return (a.moving_time || a.elapsed_time || 0) >= MIN_WALK ? 'walk' : 'other';
    if (RACKET.test(t) || RACKET.test(a.name || '')) return 'racket';
    return 'other';
  }
  function summary(a) {
    return {
      id: String(a.id), date: String(a.start_date_local || a.start_date || '').slice(0, 10), start: a.start_date_local || a.start_date || null,
      type: a.type || null, name: a.name || '', kind: kindOf(a),
      dur: Math.round(a.moving_time || a.elapsed_time || 0) || null, dist: a.distance || a.icu_distance || null,
      avgHR: Math.round(a.average_heartrate || a.icu_average_hr || 0) || null, maxHR: Math.round(a.max_heartrate || 0) || null,
      source: a.source || a.device_name || null, streamTypes: a.stream_types || null,
    };
  }

  // Nouvelles activités : jamais deux fois la même (id déjà vu, déjà en attente ou déjà importée dans un résultat).
  function fresh(list, watch, importedIds) {
    const seen = (watch && watch.seen) || {}, items = (watch && watch.items) || {}, done = importedIds || new Set();
    const out = [], ids = new Set();
    for (const a of list || []) {
      if (!a || a.id == null) continue;
      const id = String(a.id);
      if (ids.has(id) || seen[id] || items[id] || done.has(id)) continue;
      ids.add(id);
      out.push(summary(a));
    }
    return out;
  }

  // Flux Intervals.icu → même forme que les fichiers importés ({s, hr, dist, alt, cad}).
  function streamsToActivity(sum, streams) {
    const get = (t) => { const s = (streams || []).find((x) => x && x.type === t); return s && Array.isArray(s.data) && s.data.length ? s.data : null; };
    const time = get('time'), hr = get('heartrate'), dist = get('distance'), vel = get('velocity_smooth');
    const alt = get('altitude') || get('fixed_altitude'), cad = get('cadence');
    const n = Math.max(...[time, hr, dist, vel].map((a) => (a ? a.length : 0)));
    if (n < 2 || (!hr && !dist && !vel)) return null;
    const t = (i) => (time ? time[i] - time[0] : i);
    let d = dist;
    if (!d && vel) { d = [0]; for (let i = 1; i < n; i++) d.push(d[i - 1] + (vel[i] || 0) * Math.max(0, t(i) - t(i - 1))); }
    const samples = [];
    for (let i = 0; i < n; i++) {
      samples.push({ s: t(i), hr: hr && hr[i] > 0 ? hr[i] : null, dist: d && d[i] != null ? d[i] : null, alt: alt && alt[i] != null && isFinite(alt[i]) ? alt[i] : null, cad: cad && cad[i] > 0 ? cad[i] : null });
    }
    const hrs = samples.map((x) => x.hr).filter(Boolean);
    const last = samples[samples.length - 1];
    return {
      format: 'Intervals.icu', ivId: sum.id, start: sum.start ? Date.parse(sum.start) : null,
      duration: sum.dur || Math.round(last.s), distance: sum.dist || (last.dist != null ? Math.round(last.dist) : null),
      avgHR: sum.avgHR || (hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null),
      maxHR: sum.maxHR || (hrs.length ? Math.max(...hrs) : null),
      samples, laps: [], hasHR: hrs.length > 0, hasCad: !!cad,
    };
  }

  // Rapprochement activité ↔ séance prévue non saisie : les écarts de jours les plus faibles sont attribués d'abord (±3 jours).
  // Une séance ne reçoit qu'une activité ; la course passe avant la marche, la plus longue avant la plus courte.
  function match(items, sessions, today) {
    const prio = (it) => (it.kind === 'run' ? 0 : 1);
    const pairs = [];
    for (const it of items) {
      for (const s of sessions) {
        if (s.date > today) continue;
        const diff = dayNum(s.date) - dayNum(it.date);
        if (Math.abs(diff) > (it.kind === 'walk' ? 0 : 3)) continue;
        pairs.push({ it, s, diff, score: Math.abs(diff) * 10 + (diff > 0 ? 1 : 0) });
      }
    }
    pairs.sort((a, b) => a.score - b.score || prio(a.it) - prio(b.it) || (b.it.dur || 0) - (a.it.dur || 0));
    const out = {}, taken = new Set();
    for (const p of pairs) {
      if (out[p.it.id] || taken.has(p.s.id)) continue;
      taken.add(p.s.id);
      out[p.it.id] = { sessionId: p.s.id, diff: p.diff };
    }
    for (const it of items) if (!out[it.id]) out[it.id] = { sessionId: null, diff: null };
    return out;
  }

  // Fenêtre de recherche : 14 jours la première fois, sinon depuis la dernière synchro (2 jours de marge), 60 jours au plus.
  function since(lastSync, today) {
    if (!lastSync) return addDays(today, -14);
    const from = addDays(lastSync, -2);
    const floor = addDays(today, -60);
    return from < floor ? floor : from > today ? today : from;
  }

  const SOURCE_NAMES = { STRAVA: 'Strava', GARMIN_CONNECT: 'Garmin Connect', AMAZFIT: 'Amazfit / Zepp', ZEPP: 'Amazfit / Zepp', UPLOAD: 'fichier envoyé', OAUTH_CLIENT: 'appli tierce' };
  const sourceName = (s) => (s ? SOURCE_NAMES[String(s).toUpperCase()] || String(s) : 'inconnue');

  // Diagnostic : clé, nombre d'activités, flux de la plus récente course ou marche.
  async function diagnose(key, today, f) {
    f = f || global.fetch;
    const out = { auth: false, n: 0, kinds: {}, sources: {}, stubs: 0, streams: null, tested: null };
    const list = await fetchActivities(key, addDays(today, -30), today, f);
    out.auth = true; out.n = list.length;
    const sums = list.map(summary);
    for (const s of sums) {
      out.kinds[s.kind] = (out.kinds[s.kind] || 0) + 1;
      const src = sourceName(s.source);
      out.sources[src] = (out.sources[src] || 0) + 1;
      if (s.kind === 'stub') out.stubs++;
    }
    const cand = sums.filter((s) => s.kind === 'run' || s.kind === 'walk').sort((a, b) => String(b.start).localeCompare(String(a.start)))[0];
    if (cand) {
      out.tested = cand;
      const act = streamsToActivity(cand, await fetchStreams(key, cand.id, f));
      out.streams = act ? { ok: true, points: act.samples.length, hr: act.hasHR, cad: act.hasCad, alt: act.samples.some((x) => x.alt != null), dist: act.samples.some((x) => x.dist) } : { ok: false };
    }
    return out;
  }

  global.WatchSync = { SyncError, fetchActivities, fetchStreams, summary, kindOf, isStub, fresh, streamsToActivity, match, since, diagnose, sourceName, addDays, MIN_WALK };
})(typeof window !== 'undefined' ? window : globalThis);
