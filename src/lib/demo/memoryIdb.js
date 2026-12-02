// v4.035 — a tiny in-memory stand-in for the IndexedDB database used by
// src/lib/localDb.js. Only the calls localDb.js really makes are implemented
// (transaction / objectStore / get / getAll / put / add / delete / clear and
// the request + transaction callbacks). Used ONLY in demo mode: nothing is
// written to the browser's real IndexedDB, and everything is gone on reload.

const STORE_DEFS = {
  catches: { keyPath: "id", auto: false },
  pending_sync: { keyPath: "id", auto: true },
  bait: { keyPath: "id", auto: false },
  pending_photos: { keyPath: "id", auto: false },
  rod_casts: { keyPath: "id", auto: false },
};

function clone(v) {
  try {
    return structuredClone(v);
  } catch {
    return v;
  }
}

export function createMemoryDb(seed = {}) {
  const stores = {};
  for (const [name, def] of Object.entries(STORE_DEFS)) {
    stores[name] = { ...def, seq: 0, rows: new Map() };
    for (const row of seed[name] || []) stores[name].rows.set(row[def.keyPath], clone(row));
  }

  function transaction(names) {
    const list = Array.isArray(names) ? names : [names];
    const tx = { oncomplete: null, onerror: null, error: null };
    let pending = 0;
    let timer = null;

    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (pending === 0) tx.oncomplete && tx.oncomplete({ target: tx });
        else settle();
      }, 0);
    };

    // The change is applied at once (like a real transaction, requests run in
    // order); only the callbacks are delivered asynchronously.
    function request(fn) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null };
      pending++;
      let value;
      try {
        value = fn();
      } catch (e) {
        req.error = e;
      }
      setTimeout(() => {
        if (req.error) req.onerror && req.onerror({ target: req });
        else {
          req.result = value;
          req.onsuccess && req.onsuccess({ target: req });
        }
        pending--;
        settle();
      }, 0);
      return req;
    }

    tx.objectStore = (name) => {
      const s = stores[name];
      if (!s || !list.includes(name)) throw new Error(`Unknown object store: ${name}`);
      const put = (value) => {
        const v = clone(value);
        if (v[s.keyPath] == null && s.auto) v[s.keyPath] = ++s.seq;
        if (s.auto && typeof v[s.keyPath] === "number") s.seq = Math.max(s.seq, v[s.keyPath]);
        s.rows.set(v[s.keyPath], v);
        return v[s.keyPath];
      };
      return {
        getAll: () => request(() => [...s.rows.values()].map(clone)),
        get: (key) => request(() => clone(s.rows.get(key))),
        put: (value) => request(() => put(value)),
        add: (value) => request(() => put(value)),
        delete: (key) => request(() => { s.rows.delete(key); }),
        clear: () => request(() => { s.rows.clear(); }),
      };
    };

    settle();
    return tx;
  }

  return {
    transaction,
    objectStoreNames: { contains: (n) => n in stores },
    close() {},
  };
}
