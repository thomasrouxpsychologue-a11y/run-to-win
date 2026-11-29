// Export vers Intervals.icu (texte de séance structurée + envoi par l'API avec la clé personnelle de l'utilisateur).
// Intervals.icu synchronise ensuite les 7 prochains jours vers Zepp (Amazfit Cheetah 2 Ultra) et Garmin Connect.
(function (global) {
  'use strict';
  const T = global.Targets;

  function dur(sec) {
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return `${h ? h + 'h' : ''}${m ? m + 'm' : ''}${s ? s + 's' : ''}` || '0s';
  }
  const pace = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

  function stepLine(seg) {
    const t = seg.t || {};
    const label = (seg.label || '').replace(/\d+([.,]\d+)?\s*(km|min|m|s|h)\b/gi, '').replace(/[-\n\d]/g, ' ').replace(/\s+/g, ' ').trim();
    const len = seg.d ? dur(seg.d) : (seg.km ? `${seg.km}km` : dur(seg.est || 600));
    let target;
    if (t.pace) target = `${pace(t.pace[0])}-${pace(t.pace[1])}/km Pace`;
    else if (t.zone) target = t.zone[0] === t.zone[1] ? `Z${t.zone[0]} HR` : `Z${t.zone[0]}-Z${t.zone[1]} HR`;
    return `- ${label} ${len}${target ? ' ' + target : ''}`;
  }

  // Texte au format du constructeur de séances d'Intervals.icu (répétitions « Nx »).
  function workoutText(session) {
    const segs = withTargets(session);
    const steps = global.Fit.toSteps(segs);
    const lines = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i], next = steps[i + 2];
      if (next && next.repeatFrom === i) {
        lines.push('', `${next.count}x`, stepLine(s.seg), stepLine(steps[i + 1].seg), '');
        i += 2;
      } else if (s.seg) lines.push(stepLine(s.seg));
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function withTargets(session) {
    return session.segments.map((g, i) => Object.assign({}, g, {
      t: session.targets && session.targets[i],
      km: !g.d ? (session.testKm || parseFloat(((g.label || '').match(/(\d+(?:[.,]\d+)?) km/) || [])[1]) || undefined) : undefined,
    }));
  }

  function rpeLine(session) {
    const r = (session.targets || []).map((t) => t && t.rpe).filter(Boolean);
    return r.length ? `${Math.min(...r.map((x) => x[0]))} à ${Math.max(...r.map((x) => x[1]))} sur 10` : '—';
  }
  function eventFor(session) {
    return {
      category: 'WORKOUT', type: 'Run', start_date_local: `${session.date}T00:00:00`,
      name: session.title.slice(0, 80), external_id: `rtw-${session.id}`,
      description: `${session.desc}\nEffort cible (RPE) : ${rpeLine(session)}\n\n${workoutText(session)}`,
    };
  }

  async function push(apiKey, sessions) {
    if (!apiKey) throw new Error('Clé API Intervals.icu manquante');
    const body = sessions.filter((s) => s.segments.length && !s.raceDay).map(eventFor);
    const res = await fetch('https://intervals.icu/api/v1/athlete/0/events/bulk?upsert=true', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + btoa('API_KEY:' + apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) throw new Error('Clé API refusée par Intervals.icu (vérifie-la dans Settings > Developer Settings).');
    if (!res.ok) throw new Error(`Intervals.icu a répondu ${res.status}`);
    return { count: body.length };
  }

  global.Intervals = { workoutText, eventFor, push, withTargets, describe: T && T.describe };
})(typeof window !== 'undefined' ? window : globalThis);
