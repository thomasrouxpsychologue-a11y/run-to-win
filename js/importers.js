// Lecture des fichiers d'activité exportés par la montre : FIT, GPX, TCX, ou ZIP (export « original » Garmin).
(function (global) {
  'use strict';

  const FIT_EPOCH = Date.UTC(1989, 11, 31) / 1000;

  function decodeFit(buf) {
    const b = new Uint8Array(buf);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const hs = b[0];
    if (String.fromCharCode(b[8], b[9], b[10], b[11]) !== '.FIT') throw new Error('Fichier FIT invalide');
    const end = hs + dv.getUint32(4, true);
    const defs = {};
    const records = [], sessions = [], laps = [];
    let p = hs, lastTs = 0;
    const read = (size, type, le) => {
      if (size === 1) { const v = b[p]; return v; }
      if (size === 2) return dv.getUint16(p, le);
      if (size === 4) return (type === 0x85) ? dv.getInt32(p, le) : dv.getUint32(p, le);
      return null;
    };
    while (p < end) {
      const h = b[p++];
      if (h & 0x80) {
        const local = (h >> 5) & 3, off = h & 0x1F;
        let ts = (lastTs & ~0x1F) + off;
        if (off < (lastTs & 0x1F)) ts += 0x20;
        lastTs = ts;
        p = dataMsg(defs[local], ts);
        continue;
      }
      if (h & 0x40) {
        const local = h & 0x0F, dev = h & 0x20;
        p++;
        const le = b[p++] === 0;
        const global = le ? dv.getUint16(p, true) : dv.getUint16(p, false);
        p += 2;
        const nf = b[p++];
        const fields = [];
        for (let i = 0; i < nf; i++) { fields.push({ num: b[p], size: b[p + 1], type: b[p + 2] }); p += 3; }
        let devSize = 0;
        if (dev) { const nd = b[p++]; for (let i = 0; i < nd; i++) { devSize += b[p + 1]; p += 3; } }
        defs[local] = { global, le, fields, devSize };
        continue;
      }
      p = dataMsg(defs[h & 0x0F], null);
    }
    function dataMsg(def, ts) {
      if (!def) throw new Error('FIT : message sans définition');
      const m = {};
      for (const f of def.fields) {
        const v = read(f.size, f.type, def.le);
        if (v !== null && v !== 0xFF && v !== 0xFFFF && v !== 0xFFFFFFFF && v !== 0x7FFFFFFF) m[f.num] = v;
        p += f.size;
      }
      p += def.devSize;
      if (m[253] !== undefined) lastTs = m[253];
      if (ts !== null && m[253] === undefined) m[253] = ts;
      if (def.global === 20) {
        const alt = m[78] !== undefined ? m[78] / 5 - 500 : m[2] !== undefined ? m[2] / 5 - 500 : null;
        records.push({
          t: m[253] !== undefined ? (m[253] + FIT_EPOCH) * 1000 : null, hr: m[3] || null,
          dist: m[5] !== undefined ? m[5] / 100 : null, alt,
          cad: m[4] !== undefined ? m[4] + (m[53] !== undefined ? m[53] / 128 : 0) : null,
          lat: m[0] !== undefined ? m[0] * (180 / 2147483648) : null, lon: m[1] !== undefined ? m[1] * (180 / 2147483648) : null,
        });
      } else if (def.global === 18) {
        sessions.push({ dur: m[8] / 1000 || m[7] / 1000, dist: m[9] / 100, avgHR: m[16], maxHR: m[17], start: m[2] ? (m[2] + FIT_EPOCH) * 1000 : null });
      } else if (def.global === 19) {
        laps.push({ dur: m[8] / 1000 || m[7] / 1000, dist: m[9] / 100, avgHR: m[15], maxHR: m[16] });
      }
      return p;
    }
    return summarize(records, sessions[0], laps);
  }

  function hav(a, b) {
    const R = 6371000, toR = Math.PI / 180;
    const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function summarize(records, session, laps) {
    const pts = records.filter((r) => r.t).sort((a, b) => a.t - b.t);
    let cum = 0;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].dist == null) {
        if (i > 0 && pts[i].lat != null && pts[i - 1].lat != null) cum += hav(pts[i - 1], pts[i]);
        pts[i].dist = cum;
      } else cum = pts[i].dist;
    }
    const hrs = pts.map((r) => r.hr).filter(Boolean);
    const out = {
      start: pts.length ? pts[0].t : (session && session.start) || null,
      duration: session && session.dur ? Math.round(session.dur) : (pts.length ? Math.round((pts[pts.length - 1].t - pts[0].t) / 1000) : null),
      distance: session && session.dist ? Math.round(session.dist) : (pts.length ? Math.round(pts[pts.length - 1].dist) : null),
      avgHR: session && session.avgHR ? session.avgHR : (hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null),
      maxHR: session && session.maxHR ? session.maxHR : (hrs.length ? Math.max(...hrs) : null),
      samples: pts.map((r) => ({ s: pts.length ? (r.t - pts[0].t) / 1000 : 0, hr: r.hr, dist: r.dist, alt: r.alt == null || !isFinite(r.alt) ? null : r.alt, cad: r.cad || null })),
      laps: laps || [],
    };
    return out;
  }

  function parseXml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML invalide');
    return doc;
  }
  const byLocal = (el, name) => Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name);
  const firstLocal = (el, name) => byLocal(el, name)[0];

  function decodeGpx(text) {
    const doc = parseXml(text);
    const recs = byLocal(doc, 'trkpt').map((pt) => {
      const time = firstLocal(pt, 'time'), hr = firstLocal(pt, 'hr'), ele = firstLocal(pt, 'ele'), cad = firstLocal(pt, 'cad') || firstLocal(pt, 'RunCadence');
      return { t: time ? Date.parse(time.textContent) : null, lat: Number(pt.getAttribute('lat')), lon: Number(pt.getAttribute('lon')), hr: hr ? Number(hr.textContent) : null, dist: null, alt: ele ? Number(ele.textContent) : null, cad: cad ? Number(cad.textContent) : null };
    });
    return summarize(recs, null, []);
  }
  function decodeTcx(text) {
    const doc = parseXml(text);
    const recs = byLocal(doc, 'Trackpoint').map((pt) => {
      const time = firstLocal(pt, 'Time'), dist = firstLocal(pt, 'DistanceMeters'), hrEl = firstLocal(pt, 'HeartRateBpm');
      const lat = firstLocal(pt, 'LatitudeDegrees'), lon = firstLocal(pt, 'LongitudeDegrees');
      const alt = firstLocal(pt, 'AltitudeMeters'), cad = firstLocal(pt, 'RunCadence') || firstLocal(pt, 'Cadence');
      return {
        alt: alt ? Number(alt.textContent) : null, cad: cad ? Number(cad.textContent) : null,
        t: time ? Date.parse(time.textContent) : null, dist: dist ? Number(dist.textContent) : null,
        hr: hrEl ? Number(firstLocal(hrEl, 'Value').textContent) : null,
        lat: lat ? Number(lat.textContent) : null, lon: lon ? Number(lon.textContent) : null,
      };
    });
    return summarize(recs, null, []);
  }

  async function unzipFirst(buf) {
    const b = new Uint8Array(buf);
    const dv = new DataView(buf);
    let p = 0;
    while (p + 30 < b.length && dv.getUint32(p, true) === 0x04034b50) {
      const method = dv.getUint16(p + 8, true), csize = dv.getUint32(p + 18, true);
      const nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
      const name = new TextDecoder().decode(b.subarray(p + 30, p + 30 + nlen));
      const start = p + 30 + nlen + xlen;
      const data = b.subarray(start, start + csize);
      if (/\.(fit|gpx|tcx)$/i.test(name)) {
        let raw = data;
        if (method === 8) {
          if (!global.DecompressionStream) throw new Error('Décompression ZIP non supportée par ce navigateur : extrais le fichier d\'abord.');
          const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          raw = new Uint8Array(await new Response(ds).arrayBuffer());
        }
        return { name, buf: raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) };
      }
      p = start + csize;
    }
    throw new Error('Aucun fichier FIT/GPX/TCX dans le ZIP');
  }

  async function readFile(file) {
    let name = file.name, buf = await file.arrayBuffer();
    if (/\.zip$/i.test(name)) ({ name, buf } = await unzipFirst(buf));
    if (/\.fit$/i.test(name)) return Object.assign(decodeFit(buf), { format: 'FIT' });
    const text = new TextDecoder().decode(buf);
    if (/\.gpx$/i.test(name) || text.includes('<gpx')) return Object.assign(decodeGpx(text), { format: 'GPX' });
    if (/\.tcx$/i.test(name) || text.includes('TrainingCenterDatabase')) return Object.assign(decodeTcx(text), { format: 'TCX' });
    throw new Error('Format non reconnu (FIT, GPX, TCX ou ZIP attendu)');
  }

  // Statistiques par segment prévu, en alignant le début de l'activité sur le début de la séance.
  function perSegment(activity, session) {
    if (!activity.samples || !activity.samples.length) return null;
    let T = 0;
    return session.segments.map((g) => {
      const d = g.d || g.est || 0;
      const inSeg = activity.samples.filter((x) => x.s >= T && x.s < T + d);
      T += d;
      if (inSeg.length < 2) return {};
      const hrs = inSeg.map((x) => x.hr).filter(Boolean);
      const dist = (inSeg[inSeg.length - 1].dist || 0) - (inSeg[0].dist || 0);
      const time = inSeg[inSeg.length - 1].s - inSeg[0].s;
      return { hrAvg: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null, dist: Math.round(dist), paceSec: dist > 30 ? time / (dist / 1000) : null };
    });
  }

  global.Importers = { readFile, decodeFit, decodeGpx, decodeTcx, perSegment, hav };
})(typeof window !== 'undefined' ? window : globalThis);
