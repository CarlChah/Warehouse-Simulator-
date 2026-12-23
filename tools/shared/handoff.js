/* Hands a file from the "Simulate your warehouse" page to a tool page on the same site, through IndexedDB.
   The upload page calls HANDOFF.put(tool, name, arrayBuffer) and opens /<tool>?data=upload; the tool page calls
   HANDOFF.receive(tool, fn), which runs fn(arrayBuffer, name) once and removes the stored file. Nothing leaves the browser. */
const HANDOFF = (() => {
  const DB = 'gehirn', STORE = 'handoff', MAX_AGE = 60 * 60 * 1000;
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode), q = fn(t.objectStore(STORE)); t.oncomplete = () => { db.close(); res(q && q.result); }; t.onerror = () => { db.close(); rej(t.error); }; }); };
  const put = (tool, name, buf) => tx('readwrite', s => s.put({ name, buf, at: Date.now() }, tool));
  const take = async tool => { const v = await tx('readonly', s => s.get(tool)); await tx('readwrite', s => s.delete(tool)); return v && Date.now() - v.at < MAX_AGE ? v : null; };
  const requested = () => { try { return new URLSearchParams(location.search).get('data') === 'upload'; } catch (e) { return false; } };
  // Runs fn with the stored file when the page was opened with ?data=upload; strips the flag from the address.
  const receive = (tool, fn, onMissing) => {
    if (!requested() || typeof indexedDB === 'undefined') return;
    const go = async () => {
      try {
        const v = await take(tool);
        history.replaceState(null, '', location.pathname + location.hash);
        if (v) await fn(v.buf, v.name); else if (onMissing) onMissing();
      } catch (e) { if (onMissing) onMissing(e); }
    };
    if (document.readyState === 'complete') setTimeout(go, 0); else addEventListener('load', () => setTimeout(go, 0));
  };
  return { put, take, receive };
})();
if (typeof module !== 'undefined') module.exports = HANDOFF;
