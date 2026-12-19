// v4.035 — the "server" of the demo mode: base44Client.js routes every request
// here instead of the network when isDemoMode() is true. Everything lives in
// this module's memory — creating, editing and deleting works as usual, but
// nothing leaves the browser and everything is gone on reload / leaving demo.
//
// The only requests that still reach the real server are anonymous READS of
// public data (ads, approved merchants, translations, weather,
// menu order) so that banners and merchants can be checked on real content;
// they carry no token and are never written back.
import { getDemoSeed } from "./demoData";

// v6.113 - the demo shows NO real competitions (live, announced or past) and NO real water bodies: it has its own demo water bodies (demoData.js), and the real ones
// used to be added next to them (the same lake twice). Only the public advertising / shop / translation content is still read from the real server.
const PUBLIC_READS = ["AdSlot", "CustomAd", "AppLanguage", "BaseItem", "Translation", "MenuGroup", "Venue"];
const PASSTHROUGH_GET = ["/api/weather", "/api/settings/menu-order", "/api/settings/ads-version", "/api/settings/adsense", "/api/settings/payment"];
const GET_FALLBACKS = {
  "/api/settings/menu-order": { order: null },
  "/api/settings/ads-version": { version: "demo" },
  "/api/settings/adsense": { enabled: false },
  "/api/settings/payment": {},
};

let tables = null;
let user = null;
let seq = 0;
const realLoaded = {};

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

function strip(rows) {
  return rows.map((r) => {
    const { _synced, ...rest } = r; // eslint-disable-line no-unused-vars
    return rest;
  });
}

function init() {
  if (tables) return;
  const seed = getDemoSeed();
  user = clone(seed.user);
  tables = {
    Catch: strip(clone(seed.catches)),
    RodCast: strip(clone(seed.casts)),
    Bait: strip(clone(seed.baits)),
    UserInventory: clone(seed.inventory),
    WaterBody: clone(seed.waterBodies),
    Competition: clone(seed.competitions || []),
    CompetitionRegistration: clone(seed.registrations || []),
    SectorAvailability: clone(seed.availabilities || []),
    User: [user],
  };
}

function table(name) {
  init();
  if (!tables[name]) tables[name] = [];
  return tables[name];
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function plainGet(apiBase, path, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiBase}${path}`, { signal: ctrl.signal }); // no Authorization header
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function ensureReal(apiBase, name) {
  if (!PUBLIC_READS.includes(name) || realLoaded[name]) return realLoaded[name];
  realLoaded[name] = (async () => {
    try {
      const rows = await plainGet(apiBase, `/api/entities/${name}`);
      if (Array.isArray(rows)) {
        const t = table(name);
        const have = new Set(t.map((r) => r.id));
        for (const r of rows) if (!have.has(r.id)) t.push(r);
      }
    } catch {
      // offline or refused — the demo simply works with what it has
    }
  })();
  return realLoaded[name];
}

function sortRows(rows, sort) {
  if (!sort) return rows;
  const desc = sort.startsWith("-");
  const key = desc ? sort.slice(1) : sort;
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === y) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    const c = x < y ? -1 : 1;
    return desc ? -c : c;
  });
}

function newId(name) {
  return `demo_${name.toLowerCase()}_${Date.now().toString(36)}${(++seq).toString(36)}`;
}

function createRecord(name, data) {
  const now = new Date().toISOString();
  const rec = {
    ...clone(data),
    id: newId(name),
    created_date: now,
    updated_date: now,
    created_by_id: user.id,
    created_by: user.email,
  };
  delete rec._synced;
  table(name).push(rec);
  return rec;
}

async function handleEntities(apiBase, parts, method, body, qs) {
  const name = parts[2];
  const sub = parts[3];
  await ensureReal(apiBase, name);
  const rows = table(name);

  if (method === "GET" && !sub) {
    const params = new URLSearchParams(qs || "");
    let out = sortRows(rows, params.get("sort"));
    const limit = parseInt(params.get("limit") || "0", 10);
    if (limit > 0) out = out.slice(0, limit);
    return clone(out);
  }
  if (method === "POST" && sub === "filter") {
    const crit = body || {};
    return clone(rows.filter((r) => Object.entries(crit).every(([k, v]) => r[k] === v)));
  }
  if (method === "POST" && sub === "bulk-create") {
    return ((body && body.records) || []).map((r) => clone(createRecord(name, r)));
  }
  if (method === "PUT" && sub === "bulk-update") {
    const out = [];
    for (const r of (body && body.records) || []) {
      const row = rows.find((x) => x.id === r.id);
      if (row) {
        Object.assign(row, clone(r), { updated_date: new Date().toISOString() });
        out.push(clone(row));
      }
    }
    return out;
  }
  if (method === "POST" && !sub) return clone(createRecord(name, body || {}));
  if (sub) {
    const row = rows.find((r) => r.id === sub);
    if (method === "GET") {
      if (!row) throw httpError(404, "Not found");
      return clone(row);
    }
    if (method === "PUT" || method === "PATCH") {
      if (!row) throw httpError(404, "Not found");
      const patch = clone(body || {});
      delete patch.id;
      delete patch._synced;
      if (name === "User" && row.id === user.id) { delete patch.role; delete patch.roles; } // the demo stays a plain user
      Object.assign(row, patch, { updated_date: new Date().toISOString() });
      if (name === "User" && row.id === user.id) user = row;
      return clone(row);
    }
    if (method === "DELETE") {
      const i = rows.findIndex((r) => r.id === sub);
      if (i >= 0) rows.splice(i, 1);
      return { success: true };
    }
  }
  return {};
}

export async function demoFetch(path, { method = "GET", body, raw } = {}, apiBase = "") {
  init();
  const [p, qs] = path.split("?");
  const parts = p.split("/").filter(Boolean); // ["api", "entities", Name, ...]
  const area = parts[1];

  if (area === "entities") return handleEntities(apiBase, parts, method, body, qs);

  if (area === "auth") {
    const action = parts[2];
    if (action === "me") {
      if (method === "PUT") {
        const patch = clone(body || {});
        delete patch.id;
        delete patch.role; // the demo account is always a plain user
        delete patch.roles;
        Object.assign(user, patch, { updated_date: new Date().toISOString() });
      }
      return clone(user);
    }
    if (action === "accept-terms") {
      user.terms_accepted_at = new Date().toISOString(); // v7.006 — the button of the terms gate really does something in the demo too
      return clone(user);
    }
    return { success: true };
  }

  if (area === "catch-photos") {
    if (method === "POST") {
      // The picture stays in this tab's memory only (a blob: URL).
      const file_url = raw && typeof URL !== "undefined" && body instanceof Blob ? URL.createObjectURL(body) : "/demo/photos/catch-01.jpg";
      return { file_url };
    }
    return { success: true };
  }

  if (method === "GET" && PASSTHROUGH_GET.some((x) => p === x)) {
    try {
      return await plainGet(apiBase, path);
    } catch {
      return clone(GET_FALLBACKS[p] || {});
    }
  }

  if (area === "community") return [];
  if (area === "merchant-referrals" || area === "referrals") {
    const action = parts[2];
    if (action === "registrations" || action === "admin-sources") return [];
    if (action === "redeem") return { success: false };
    return {};
  }
  if (area === "functions" || area === "integrations" || area === "contact") return { success: true };
  if (method === "GET") return {};
  return { success: true };
}

// Used by the demo bar: forget every change made in this tab.
export function resetDemoServer() {
  tables = null;
  user = null;
}

export function getDemoUser() {
  init();
  return user;
}
