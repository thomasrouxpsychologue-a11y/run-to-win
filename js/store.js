// Stockage local : localStorage (lecture immédiate au démarrage) + copie IndexedDB (écriture confirmée sur disque).
// Sur iPhone, localStorage est écrit sur disque en différé : si iOS tue l'appli juste après une saisie, la copie IndexedDB reste.
(function () {
  'use strict';
  const DB = 'rtw', OS = 'kv';
  let dbp = null;
  const errTxt = (e) => (e ? `${e.name || 'Erreur'} : ${e.message || e}` : '');
  function open() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('IndexedDB indisponible')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(OS);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB bloquée'));
    });
  }
  const db = () => (dbp = dbp || open().catch((e) => { dbp = null; throw e; }));
  function tx(mode, fn) {
    return db().then((d) => new Promise((res, rej) => {
      const t = d.transaction(OS, mode);
      const req = fn(t.objectStore(OS));
      t.oncomplete = () => res(req && req.result);
      t.onerror = t.onabort = () => rej(t.error || new Error('transaction annulée'));
    }));
  }
  const idbGet = (k) => tx('readonly', (s) => s.get(k));
  const idbPut = (k, v) => tx('readwrite', (s) => s.put(v, k));
  const idbDel = (k) => tx('readwrite', (s) => s.delete(k));
  const idbKeys = (prefix) => tx('readonly', (s) => s.getAllKeys()).then((ks) => (ks || []).filter((k) => typeof k === 'string' && (!prefix || k.startsWith(prefix))));

  let lsError = null;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { lsError = e; return null; } }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); if (localStorage.getItem(k) !== v) throw new Error('relecture différente'); lsError = null; return true; } catch (e) { lsError = e; return false; }
  }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { lsError = e; } }

  function mode() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return 'appli Android';
    if (navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)) return 'icône de l\'écran d\'accueil';
    if (ios && !/Safari\//.test(ua)) return 'navigateur intégré à une autre appli';
    if (ios && /CriOS|FxiOS|EdgiOS/.test(ua)) return 'navigateur Chrome/Firefox/Edge';
    return 'navigateur (onglet Safari)';
  }

  async function test() {
    const k = 'rtw.test', v = String(Date.now());
    const out = { ls: false, idb: false, lsErr: '', idbErr: '', mode: mode(), persisted: null, usage: null, quota: null };
    try {
      localStorage.setItem(k, v);
      out.ls = localStorage.getItem(k) === v;
      localStorage.removeItem(k);
      if (localStorage.getItem(k) !== null) { out.ls = false; out.lsErr = 'suppression impossible'; }
      if (!out.ls && !out.lsErr) out.lsErr = 'relecture différente';
    } catch (e) { out.lsErr = errTxt(e); }
    try {
      await idbPut(k, v);
      out.idb = (await idbGet(k)) === v;
      await idbDel(k);
      if (!out.idb) out.idbErr = 'relecture différente';
    } catch (e) { out.idbErr = errTxt(e); }
    try { if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted(); } catch (e) { /* non supporté */ }
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); out.usage = e.usage; out.quota = e.quota; } } catch (e) { /* non supporté */ }
    return out;
  }
  function persist() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* non supporté */ }
  }

  window.Store = { lsGet, lsSet, lsDel, idbGet, idbPut, idbDel, idbKeys, test, mode, persist, lsError: () => lsError, errTxt };
})();
