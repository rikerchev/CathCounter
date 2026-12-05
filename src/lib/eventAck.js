import { mergeAck, parseAck } from "./competitionLink";

// v6.018 — "Разбрах" for the pause, the resume and the messages of the organizer (see competitionLink.js, parseAck).
// The confirmation is kept in the device first (so the window never comes back) and sent to the registration of the
// angler (CompetitionRegistration.ack_state); when there is no signal it waits and is sent by the next refresh.
const LOCAL_KEY = "cc_ack_v2"; // { eventId: time }
const PENDING_KEY = "cc_ack_pending_v1"; // [{ regId, id, at }]

function store(deps) {
  return (deps && deps.storage) || (typeof localStorage !== "undefined" ? localStorage : null);
}
function readJson(deps, key, fallback) {
  try {
    const st = store(deps);
    const v = st ? JSON.parse(st.getItem(key) || "null") : null;
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}
function writeJson(deps, key, value) {
  try {
    const st = store(deps);
    if (st) st.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export function ackedAt(id, deps) {
  const m = readJson(deps, LOCAL_KEY, {});
  return m && m[id] ? Number(m[id]) : 0;
}
export const isAcked = (id, deps) => ackedAt(id, deps) > 0;

export function pendingAcks(deps) {
  const l = readJson(deps, PENDING_KEY, []);
  return Array.isArray(l) ? l : [];
}

// sends the waiting confirmations (deps: { api: { get(regId), update(regId, data) } }); returns how many are left
export async function flushAcks(deps) {
  let pend = pendingAcks(deps);
  if (pend.length === 0) return 0;
  const byReg = new Map();
  for (const e of pend) {
    if (!e || !e.regId || !e.id) continue;
    if (!byReg.has(e.regId)) byReg.set(e.regId, {});
    byReg.get(e.regId)[e.id] = e.at;
  }
  for (const [regId, add] of byReg) {
    try {
      const row = await deps.api.get(regId);
      await deps.api.update(regId, { ack_state: mergeAck(row && row.ack_state, add) });
      pend = pendingAcks(deps).filter((e) => !(e.regId === regId && add[e.id]));
      writeJson(deps, PENDING_KEY, pend);
    } catch (err) {
      const status = err && err.status;
      if (status === 404 || status === 403) {
        // the registration is gone / not his: nothing more can be written to it
        pend = pendingAcks(deps).filter((e) => e.regId !== regId);
        writeJson(deps, PENDING_KEY, pend);
      }
      // no signal: it stays and is tried again
    }
  }
  return pendingAcks(deps).length;
}

// "Разбрах": at once on the device, then to the server
export async function acknowledge(deps, id, now = Date.now()) {
  if (!id) return;
  const m = readJson(deps, LOCAL_KEY, {});
  if (!m[id]) {
    m[id] = now;
    const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 40);
    writeJson(deps, LOCAL_KEY, Object.fromEntries(keep));
  }
  const comp = deps && deps.store ? deps.store.getCompetition() : null;
  const link = comp && comp.link;
  if (link && link.regId && !link.invalid) {
    const pend = pendingAcks(deps).filter((e) => !(e.regId === link.regId && e.id === id));
    pend.push({ regId: link.regId, id, at: m[id] });
    writeJson(deps, PENDING_KEY, pend.slice(-40));
  }
  try {
    await flushAcks(deps);
  } catch {
    // tried again by the next refresh
  }
}

// v6.027 — the organizer marked a message as read in person: written to the registration of the participant
// (api: get, update). The time of the first confirmation stays (the participant's own one, if he pressed "Разбрах" before).
export async function markAckManual(api, regId, ids, now = Date.now()) {
  const row = await api.get(regId);
  const add = {};
  for (const id of ids) add[id] = now;
  await api.update(regId, { ack_state: mergeAck(row && row.ack_state, add, ids) });
}

// v6.027 — what the server knows as confirmed (also what the organizer marked in person) becomes confirmed on this
// device too: the window / the red bar of that message goes away by itself. Returns true when something new came.
export function adoptServerAcks(deps, serverJson) {
  const srv = parseAck(serverJson);
  const ids = Object.keys(srv);
  if (ids.length === 0) return false;
  const m = readJson(deps, LOCAL_KEY, {});
  let changed = false;
  for (const id of ids) {
    if (!m[id]) {
      m[id] = srv[id];
      changed = true;
    }
  }
  if (changed) {
    const keep = Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 40);
    writeJson(deps, LOCAL_KEY, Object.fromEntries(keep));
  }
  return changed;
}
