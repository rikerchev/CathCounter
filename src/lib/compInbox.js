// v6.020 — messages between the organizer and the participants, beyond the one message "to everybody":
//  * Competition.race_msgs — PRIVATE messages of the organizer to chosen participants:
//      [{ "id":"n<ms>", "text":"...", "at":<ms>, "to":["<registration id>", ...] }]  (the last 20, not older than 24 h)
//    A participant's device keeps (link.msgs) only the ones that are for his registration.
//  * CompetitionRegistration.msg_out — what the PARTICIPANT sends to the organizer, written to his own registration:
//      {"v":1,"items":[{ "id":"m<ms>"|"s<ms>", "k":"msg"|"scale", "t":"text", "w":<kg>, "sp":<spot>, "at":<ms>, "done":<ms> }]}
//    k "scale" is the automatic alert when a "кантарна риба" is landed: it has to be weighed and released.
//    The organizer marks an item as done (done = time). Both sides write to the same column, so the items are merged
//    by id (see mergeOut) and the last 12 are kept.
//  * A message from the participant waits in the device (PEND_KEY) when there is no signal and is sent by the next
//    refresh (competitionLiveSync.refreshLinkOnce); after it is written the organizer's phones are told (push).
export const MSG_MAX = 500;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DAY_MS = 24 * 3600 * 1000;
const PEND_KEY = "cc_out_pending_v1";
const KEEP_OUT = 12;

// ---- organizer -> chosen participants ------------------------------------------------------------------------------
export function parseMsgs(json) {
  if (!json) return [];
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const m of raw) {
      if (!m || typeof m !== "object") continue;
      const id = String(m.id || "");
      const text = String(m.text || "").trim().slice(0, MSG_MAX);
      const at = Number(m.at);
      const to = Array.isArray(m.to) ? m.to.map((x) => String(x)).filter((x) => ID_RE.test(x)).slice(0, 300) : [];
      if (ID_RE.test(id) && text && Number.isFinite(at) && at > 0 && to.length > 0) out.push({ id, text, at, to });
    }
    return out.sort((a, b) => a.at - b.at);
  } catch {
    return [];
  }
}

export function makeMsg(text, to, now = Date.now()) {
  const t = String(text || "").trim().slice(0, MSG_MAX);
  const ids = Array.from(new Set((to || []).map((x) => String(x)).filter((x) => ID_RE.test(x))));
  if (!t || ids.length === 0) return null;
  return { id: `n${now}`, text: t, at: now, to: ids };
}

// the list as it is stored after the new message was added (older than 24 h go away, the last 20 stay)
export function addMsg(json, msg, now = Date.now()) {
  const list = parseMsgs(json).filter((m) => now - m.at < DAY_MS && m.id !== msg.id);
  list.push(msg);
  return JSON.stringify(list.slice(-20));
}

// what is for one registration (and not older than maxAgeMs)
export function msgsFor(msgs, regId, now = Date.now(), maxAgeMs = 6 * 3600 * 1000) {
  return (msgs || []).filter((m) => m.to.includes(regId) && now - m.at < maxAgeMs).map((m) => ({ id: m.id, text: m.text, at: m.at }));
}

// ---- participant -> organizer --------------------------------------------------------------------------------------
export function parseOut(json) {
  if (!json) return [];
  try {
    const raw = typeof json === "string" ? JSON.parse(json) : json;
    const items = raw && typeof raw === "object" && Array.isArray(raw.items) ? raw.items : [];
    const out = [];
    for (const m of items) {
      if (!m || typeof m !== "object" || !ID_RE.test(String(m.id || ""))) continue;
      const at = Number(m.at);
      out.push({
        id: String(m.id),
        k: m.k === "scale" ? "scale" : "msg",
        t: String(m.t || "").slice(0, MSG_MAX),
        w: Number(m.w) > 0 ? Number(m.w) : 0,
        sp: m.sp == null || m.sp === "" ? null : String(m.sp).slice(0, 8),
        at: Number.isFinite(at) && at > 0 ? at : 0,
        done: Number(m.done) > 0 ? Number(m.done) : 0,
      });
    }
    return out.sort((a, b) => a.at - b.at);
  } catch {
    return [];
  }
}

export function makeOutItem(kind, { text, weight, spot } = {}, now = Date.now()) {
  if (kind === "scale") {
    const w = Number(weight);
    return { id: `s${now}`, k: "scale", t: "", w: w > 0 ? Math.round(w * 100) / 100 : 0, sp: spot == null ? null : String(spot), at: now, done: 0 };
  }
  const t = String(text || "").trim().slice(0, MSG_MAX);
  if (!t) return null;
  return { id: `m${now}`, k: "msg", t, w: 0, sp: null, at: now, done: 0 };
}

// the column as it is after the items `add` were put in and the ids of `done` ({id: time}) were marked as done
export function mergeOut(serverJson, add = [], done = {}) {
  const map = new Map();
  for (const it of parseOut(serverJson)) map.set(it.id, it);
  for (const it of add) {
    if (!it || !ID_RE.test(String(it.id || ""))) continue;
    const have = map.get(it.id);
    map.set(it.id, have ? { ...it, ...have, done: Math.max(have.done || 0, it.done || 0) } : { ...it });
  }
  for (const [id, ts] of Object.entries(done || {})) {
    const it = map.get(id);
    if (it && !(it.done > 0)) map.set(id, { ...it, done: Number(ts) || Date.now() });
  }
  const items = Array.from(map.values()).sort((a, b) => a.at - b.at).slice(-KEEP_OUT);
  return JSON.stringify({ v: 1, items });
}

// ---- the device of the participant: a message waits here until it is written ---------------------------------------
function store(deps) {
  return (deps && deps.storage) || (typeof localStorage !== "undefined" ? localStorage : null);
}
function readPend(deps) {
  try {
    const st = store(deps);
    const v = st ? JSON.parse(st.getItem(PEND_KEY) || "[]") : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function writePend(deps, list) {
  try {
    const st = store(deps);
    if (st) st.setItem(PEND_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    // ignore
  }
}
export const pendingOut = (deps) => readPend(deps);

let flushing = false;

// writes the waiting items to the registrations (deps.api: get, update, pushInbox?); returns how many are left
export async function flushOut(deps) {
  if (flushing) return readPend(deps).length;
  flushing = true;
  try {
    for (const e of readPend(deps)) {
      if (!e || !e.regId || !e.item) continue;
      try {
        const row = await deps.api.get(e.regId);
        await deps.api.update(e.regId, { msg_out: mergeOut(row && row.msg_out, [e.item]) });
        writePend(deps, readPend(deps).filter((x) => !(x.regId === e.regId && x.item && x.item.id === e.item.id)));
        // the organizer's phones are told; a failure here changes nothing (the organizer sees it on the page anyway)
        if (deps.api.pushInbox && e.compId) {
          try {
            await deps.api.pushInbox(e.compId, e.regId, e.item.id);
          } catch {
            // ignore
          }
        }
      } catch (err) {
        const status = err && err.status;
        if (status === 404 || status === 403) writePend(deps, readPend(deps).filter((x) => x.regId !== e.regId));
        // no signal: stays and is tried again
      }
    }
  } finally {
    flushing = false;
  }
  return readPend(deps).length;
}

// the participant sends something to the organizer of the competition his session is linked to. Returns true when it
// was taken (written now, or waiting for a signal), false when there is nobody to send it to.
export async function sendToOrganizer(deps, kind, data, now = Date.now()) {
  const comp = deps && deps.store ? deps.store.getCompetition() : null;
  const link = comp && comp.link;
  if (!link || link.invalid || !link.regId) return false;
  const item = makeOutItem(kind, data, now);
  if (!item) return false;
  writePend(deps, [...readPend(deps), { regId: link.regId, compId: link.competitionId, item }]);
  try {
    await flushOut(deps);
  } catch {
    // tried again by the next refresh
  }
  return true;
}

// the organizer marks items as done (api: get, update)
export async function markOutDone(api, regId, ids, now = Date.now()) {
  const row = await api.get(regId);
  const done = {};
  for (const id of ids) done[id] = now;
  await api.update(regId, { msg_out: mergeOut(row && row.msg_out, [], done) });
}
