// v3.108 — local-first repository for rod casts: one row per press of
// "Старт" (src/components/RodTimer.jsx's handleStart), independent of
// whether that cast ever lands a fish or gets cancelled. Mirrors
// catchRepository.js's local-first shape, but much simpler — a cast is a
// pure append-only event, never edited or deleted once logged, so there is
// no update/delete path here.
import { getAllRodCasts, saveRodCastLocal } from "@/lib/localDb";

// v3.109 — sessionStartTime is the LIVE session's own start timestamp
// (sessionStore.js's state.sessionStartTime — set the moment the very
// first rod is started, wiped back to null on closeSession()), passed in
// by the caller (RodTimer.jsx, right after it calls
// sessionStore.startRodTimer, which is what establishes it for a brand-new
// session). Tagging the cast with it is what lets
// sessions.js's assignCastsToSessions() refuse to attribute a cast back to
// a catch from an earlier, already-closed session — see that function's
// own comment for the bug this fixes.
//
// v3.111 — no longer triggers a sync here (used to call pushOnly() on
// every press). Casts are low priority and can be dozens per session, so
// pushing each one the instant it's logged was waking the radio for no
// real benefit — see syncEngine.js's pushPendingRodCasts(), which now
// defers all rod-cast pushing until the session is no longer active and
// picks these up then instead (session close already triggers a
// pushOnly()/syncAll() in ActiveSession.jsx).
//
// v3.125 — no sync is triggered from here: casts are synced like photos (when
// the connection comes back, and when Sessions is opened while online — see
// syncEngine.js's syncRodCasts()).
export async function logRodCast(rod, sessionStartTime) {
  return saveRodCastLocal({
    rod,
    date: new Date().toISOString(),
    session_start: sessionStartTime ? new Date(sessionStartTime).toISOString() : null,
    _synced: false,
  });
}

export async function listRodCastsByUser(userId) {
  const casts = await getAllRodCasts();
  const seen = new Set();
  return casts
    .filter(c => !isEndMarker(c))
    .filter(c => !userId || !c.created_by_id || c.created_by_id === userId)
    // v3.125 — the same press (same rod, same millisecond) can exist twice if a
    // push succeeded but its response was lost and the cast was sent again.
    .filter(c => {
      const key = `${c.rod}|${c.date}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// v7.073 - the END of a session: the moment it was closed by hand, or the moment the last cast was taken out of the
// water (empty or with a fish), whichever came last. The session has no record of its own, so the end is kept as one
// more row of the casts - a row that is NOT a cast: its session_start is the start of the live session plus END_MARK
// and its date is that moment. No new column and no change on the server (the row has the same shape as a cast, rod 1);
// listRodCastsByUser leaves these rows out of the casts, listSessionEndsByUser gives them back on their own. Older app
// versions that are still open somewhere count such a row as one more cast until they reload - nothing is lost.
export const END_MARK = "#end";

export function isEndMarker(c) {
  return !!c && typeof c.session_start === "string" && c.session_start.endsWith(END_MARK);
}

// a record written one after the other (two take-outs in a row) must not create two rows
let endChain = Promise.resolve();

/**
 * Remembers that the live session that started at `sessionStartMs` was still going on at `atMs` (a cast was taken out,
 * or the session was closed by hand). One row per session: while it is not uploaded yet it is moved forward in place; a
 * row that is already uploaded is never edited, a newer one is added after it (the latest one counts).
 */
export function recordSessionEnd(sessionStartMs, atMs = Date.now()) {
  const start = Number(sessionStartMs);
  const at = Number(atMs);
  if (!(start > 0) || !(at > 0)) return Promise.resolve(null);
  const run = async () => {
    const mark = new Date(start).toISOString() + END_MARK;
    const all = await getAllRodCasts();
    const mine = all.filter((c) => c.session_start === mark);
    const newest = mine.reduce((m, c) => Math.max(m, new Date(c.date).getTime() || 0), 0);
    if (newest >= at) return null; // never moves backwards
    const open = mine.filter((c) => !c._synced).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    return saveRodCastLocal({ ...(open || {}), rod: 1, date: new Date(at).toISOString(), session_start: mark, _synced: false });
  };
  endChain = endChain.then(run, run).catch(() => null);
  return endChain;
}

/** The end rows of one user: [{ date, session_start }] with session_start = the start of the live session (an ISO time). */
export async function listSessionEndsByUser(userId) {
  const rows = await getAllRodCasts();
  const seen = new Set();
  return rows
    .filter(isEndMarker)
    .filter((c) => !userId || !c.created_by_id || c.created_by_id === userId)
    .filter((c) => {
      const key = `${c.session_start}|${c.date}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((c) => ({ date: c.date, session_start: c.session_start.slice(0, -END_MARK.length) }));
}

// v7.074 - the sessions that were closed BEFORE the end rows existed (7.073): the app has always kept the moment of a
// closing by hand and the length of the session in the phone (localStorage "past_sessions": { date = the moment of
// closing, duration = seconds from the start, location }). The start is date - duration, which is all assignEndsToSessions
// needs. Only this device has them (a session closed on another device is not there); an automatic close stores the time
// of the last fish as `date`, which changes nothing. Returns the same shape as listSessionEndsByUser.
export function listPastSessionEnds() {
  try {
    const list = JSON.parse(localStorage.getItem("past_sessions") || "[]");
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const s of list) {
      const at = new Date(s && s.date).getTime();
      const dur = Number(s && s.duration);
      if (!(at > 0) || !(dur > 0)) continue;
      out.push({ date: new Date(at).toISOString(), session_start: new Date(at - dur * 1000).toISOString() });
    }
    return out;
  } catch {
    return [];
  }
}
