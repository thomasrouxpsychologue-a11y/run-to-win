// Encodeur de fichiers FIT « workout » (type 5) + ZIP minimal, sans dépendance.
(function (global) {
  'use strict';

  const CRC_TABLE = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401,
    0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
  function fitCrc(bytes, start, end) {
    let crc = 0;
    for (let i = start; i < end; i++) {
      const b = bytes[i];
      let tmp = CRC_TABLE[crc & 0xF];
      crc = (crc >> 4) & 0x0FFF;
      crc = crc ^ tmp ^ CRC_TABLE[b & 0xF];
      tmp = CRC_TABLE[crc & 0xF];
      crc = (crc >> 4) & 0x0FFF;
      crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xF];
    }
    return crc;
  }

  // Types de base FIT
  const ENUM = { id: 0x00, size: 1 }, UINT16 = { id: 0x84, size: 2 }, UINT32 = { id: 0x86, size: 4 },
    UINT32Z = { id: 0x8C, size: 4 }, STRING = { id: 0x07 };

  function asciiFold(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '').trim();
  }
  function strBytes(s, size) {
    const out = new Uint8Array(size);
    const enc = new TextEncoder().encode(asciiFold(s));
    out.set(enc.subarray(0, size - 1));
    return out;
  }

  class Writer {
    constructor() { this.buf = []; }
    u8(v) { this.buf.push(v & 0xFF); }
    u16(v) { this.u8(v); this.u8(v >> 8); }
    u32(v) { this.u16(v & 0xFFFF); this.u16((v >>> 16) & 0xFFFF); }
    bytes(a) { for (const b of a) this.u8(b); }
  }

  function writeMessage(w, local, global, fields) {
    w.u8(0x40 | local); w.u8(0); w.u8(0); w.u16(global); w.u8(fields.length);
    for (const f of fields) { w.u8(f.num); w.u8(f.type.size || f.size); w.u8(f.type.id); }
    w.u8(local);
    for (const f of fields) {
      const size = f.type.size || f.size;
      if (f.type === STRING) w.bytes(strBytes(f.value, size));
      else if (size === 1) w.u8(f.value);
      else if (size === 2) w.u16(f.value);
      else w.u32(f.value);
    }
  }

  const INTENSITY = { active: 0, rest: 1, warmup: 2, cooldown: 3, recovery: 4 };
  const KIND_INTENSITY = {
    warm: 'warmup', cool: 'cooldown', walk: 'recovery', rec: 'recovery',
    run: 'active', easy: 'active', stride: 'active', tempo: 'active', fast: 'active', hill: 'active', race: 'active', test: 'active',
  };

  const same = (a, b) => a && b && a.k === b.k && a.d === b.d && a.label === b.label && JSON.stringify(a.t || null) === JSON.stringify(b.t || null);

  // Regroupe les motifs (A, B) répétés en blocs « répéter ».
  function toSteps(segments) {
    const steps = [];
    let i = 0;
    while (i < segments.length) {
      const a = segments[i], b = segments[i + 1];
      let n = 1;
      if (b && !same(a, b)) {
        while (same(segments[i + 2 * n], a) && same(segments[i + 2 * n + 1], b)) n++;
      }
      if (n >= 2) {
        const from = steps.length;
        steps.push({ seg: a }, { seg: b }, { repeatFrom: from, count: n });
        i += 2 * n;
      } else {
        steps.push({ seg: a });
        i += 1;
      }
    }
    return steps;
  }

  function encodeWorkout(name, segments, opts) {
    opts = opts || {};
    const steps = toSteps(segments);
    const w = new Writer();
    const created = Math.floor(((opts.date || Date.now()) - Date.UTC(1989, 11, 31)) / 1000);

    writeMessage(w, 0, 0, [
      { num: 0, type: ENUM, value: 5 },
      { num: 1, type: UINT16, value: 255 },
      { num: 2, type: UINT16, value: 0 },
      { num: 3, type: UINT32Z, value: (opts.serial || 12345) >>> 0 },
      { num: 4, type: UINT32, value: created >>> 0 },
    ]);
    writeMessage(w, 1, 26, [
      { num: 8, type: STRING, size: 24, value: name },
      { num: 4, type: ENUM, value: 1 },
      { num: 6, type: UINT16, value: steps.length },
    ]);
    steps.forEach((s, idx) => {
      if (s.repeatFrom !== undefined) {
        writeMessage(w, 2, 27, [
          { num: 254, type: UINT16, value: idx },
          { num: 1, type: ENUM, value: 6 },
          { num: 2, type: UINT32, value: s.repeatFrom },
          { num: 3, type: ENUM, value: 2 },
          { num: 4, type: UINT32, value: s.count },
        ]);
        return;
      }
      const seg = s.seg;
      const t = seg.t || {};
      // Durée : temps (ms), distance (cm) pour les segments ouverts avec distance connue, sinon « jusqu'au bouton Lap ».
      let dType = 0, dVal = seg.d * 1000;
      if (!seg.d) {
        if (seg.km) { dType = 1; dVal = Math.round(seg.km * 100000); } else { dType = 5; dVal = 0; }
      }
      // Cible : allure (vitesse m/s × 1000) sinon fréquence cardiaque (bpm + 100), sinon ouverte.
      let tType = 2, lo = 0, hi = 0;
      if (t.pace) { tType = 0; lo = Math.round(1000 / t.pace[1] * 1000); hi = Math.round(1000 / t.pace[0] * 1000); }
      else if (t.hr) { tType = 1; lo = t.hr[0] + 100; hi = t.hr[1] + 100; }
      const note = [t.rpe ? `RPE ${t.rpe[0] === t.rpe[1] ? t.rpe[0] : t.rpe.join('-')}` : '', t.zone ? `Z${t.zone[0] === t.zone[1] ? t.zone[0] : t.zone.join('-')}` : '',
        t.hr ? `${t.hr[0]}-${t.hr[1]}bpm` : ''].filter(Boolean).join(' ');
      writeMessage(w, 2, 27, [
        { num: 254, type: UINT16, value: idx },
        { num: 0, type: STRING, size: 16, value: seg.label },
        { num: 1, type: ENUM, value: dType },
        { num: 2, type: UINT32, value: dVal },
        { num: 3, type: ENUM, value: tType },
        { num: 4, type: UINT32, value: 0 },
        { num: 5, type: UINT32, value: lo },
        { num: 6, type: UINT32, value: hi },
        { num: 7, type: ENUM, value: INTENSITY[KIND_INTENSITY[seg.k] || 'active'] },
        { num: 8, type: STRING, size: 32, value: note },
      ]);
    });

    const data = Uint8Array.from(w.buf);
    const out = new Uint8Array(14 + data.length + 2);
    const dv = new DataView(out.buffer);
    out[0] = 14; out[1] = 0x20;
    dv.setUint16(2, 2132, true);
    dv.setUint32(4, data.length, true);
    out.set([0x2E, 0x46, 0x49, 0x54], 8);
    dv.setUint16(12, fitCrc(out, 0, 12), true);
    out.set(data, 14);
    dv.setUint16(14 + data.length, fitCrc(out, 0, 14 + data.length), true);
    return { bytes: out, stepCount: steps.length };
  }

  // ZIP « stored » (sans compression)
  let CRC32;
  function crc32(bytes) {
    if (!CRC32) {
      CRC32 = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        CRC32[n] = c >>> 0;
      }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC32[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.bytes);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, f.bytes.length, true); h.setUint32(22, f.bytes.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      chunks.push(new Uint8Array(h.buffer), name, f.bytes);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, f.bytes.length, true); c.setUint32(24, f.bytes.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + f.bytes.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    return new Blob(chunks.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }

  function fileName(session) {
    const t = asciiFold(session.title).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    return `${session.date}_S${String(session.week).padStart(2, '0')}_${t || 'seance'}.fit`;
  }
  function workoutName(session) {
    const d = session.date.slice(5).replace('-', '/');
    return `VV ${d} ${asciiFold(session.title)}`.slice(0, 23);
  }

  global.Fit = { encodeWorkout, toSteps, zip, fileName, workoutName, asciiFold };
})(typeof window !== 'undefined' ? window : globalThis);
