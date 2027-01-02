// Shared "fishing session" grouping — a session is just consecutive catches
// close together in time (there is no separate stored session record, see
// src/pages/Sessions.jsx and src/lib/dataPortability.js). Extracted here so
// Sessions.jsx (the UI) and the backup/export code (src/lib/photoNaming.js)
// use the exact same rule instead of two copies that could drift apart.
import { parseCatchDate } from "@/lib/dateUtils";

export const SESSION_GAP_MS = 4 * 60 * 60 * 1000; // 4 hours
const SESSION_START_TOLERANCE_MS = 60 * 1000;

/**
 * Groups catches into sessions: sorts chronologically, starts a new session
 * whenever the gap to the previous catch exceeds SESSION_GAP_MS. Returns
 * sessions in ascending (oldest-first) order, so a session's index+1 makes
 * a stable "session number" — new sessions only ever append, never
 * renumber earlier ones.
 */
export function groupCatchesIntoSessions(catches) {
  if (!catches.length) return [];
  const sorted = [...catches].sort((a, b) => parseCatchDate(a).getTime() - parseCatchDate(b).getTime());
  const sessions = [];
  let current = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prevDate = parseCatchDate(sorted[i - 1]).getTime();
    const currDate = parseCatchDate(sorted[i]).getTime();
    if (currDate - prevDate > SESSION_GAP_MS) {
      sessions.push(current);
      current = [sorted[i]];
    } else {
      current.push(sorted[i]);
    }
  }
  sessions.push(current);
  return sessions;
}

/** { catchId -> 1-based session number } for one user's catches. */
export function sessionNumbersByCatchId(catches) {
  const sessions = groupCatchesIntoSessions(catches);
  const map = new Map();
  sessions.forEach((session, i) => {
    for (const c of session) map.set(c.id, i + 1);
  });
  return map;
}

// v3.108 — attributes each rod-cast event (src/lib/rodCastRepository.js; one
// row per press of "Старт", win or not) to the session of its
// nearest-in-time catch, as long as that catch is within SESSION_GAP_MS —
// the same gap sessions themselves are built from. There is no separate
// stored "session" record (see this file's own header comment), so a cast
// with no catch anywhere near it — an outing that caught nothing — isn't
// part of any session under this app's catch-only session model, exactly
// like such an outing produces no session card at all today; it's left out
// rather than inventing a catch-less session for it.
//
// v3.109 — nearest-in-time alone had a real bug: closing a session and
// starting a brand-new one at the same spot, then casting a few times
// before catching anything, used to keep piling those new casts onto the
// OLD session, because its last catch was still the nearest one in time
// (often well within SESSION_GAP_MS) — the "session was explicitly closed"
// boundary was invisible to a purely time-based nearest-match. A cast now
// carries its own LIVE session's start time (session_start — see
// rodCastRepository.js's logRodCast), so any catch that predates it is
// excluded from the "nearest" search entirely, not just de-prioritized.
// Casts logged before this fix has no session_start (older rows, left
// NULL by the v3.109 migration) fall back to the old unbounded matching
// rather than being dropped.
//
// v3.110 — v3.109 only bounded the search from below (no earlier catch),
// which left the mirror-image bug: a cast whose OWN live session never
// landed a fish — every press ending in "Отказ" — had no lower-bounded
// catch of its own nearby either, so it kept finding the NEXT session's
// first catch as "nearest" and leaked FORWARD into it instead. Each cast's
// window is now bounded on both sides: from its own session_start up to
// (but excluding) the next later session_start seen among these same
// casts — i.e. the moment the NEXT live session began. A cast whose own
// session never produced a catch simply matches nothing, which is correct:
// exactly like that session already (and still) produces no session card
// for it to belong to.
//
// Returns a Map<sessionNumber (1-based, same numbering as
// sessionNumbersByCatchId), RodCast[]>.
export function assignCastsToSessions(catches, casts) {
  const result = new Map();
  if (!catches.length || !casts.length) return result;

  const sessionByCatchId = sessionNumbersByCatchId(catches);
  const catchTimes = catches.map((c) => ({ id: c.id, t: parseCatchDate(c).getTime() }));

  // Distinct, sorted live-session start boundaries seen across all casts —
  // each one marks where a later live session began, so it's also the
  // exclusive upper bound for every earlier session's own casts.
  const sessionStarts = [...new Set(
    casts
      .map((c) => (c.session_start ? new Date(c.session_start).getTime() : null))
      .filter((t) => t != null && !isNaN(t))
  )].sort((a, b) => a - b);

  function nextBoundaryAfter(t) {
    for (const s of sessionStarts) {
      if (s > t) return s;
    }
    return Infinity;
  }

  for (const cast of casts) {
    const t = new Date(cast.date).getTime();
    if (isNaN(t)) continue;
    const sessionStart = cast.session_start ? new Date(cast.session_start).getTime() : null;
    let eligible = catchTimes;
    if (sessionStart != null && !isNaN(sessionStart)) {
      const upperBound = nextBoundaryAfter(sessionStart);
      // v3.125 — 1 minute of tolerance below: a catch's time can be stored
      // without seconds, which could put the very first catch of a live
      // session a few seconds BEFORE that session's start timestamp.
      eligible = catchTimes.filter((ct) => ct.t >= sessionStart - SESSION_START_TOLERANCE_MS && ct.t < upperBound);
    }

    let nearest = null;
    let nearestDist = Infinity;
    for (const ct of eligible) {
      const d = Math.abs(ct.t - t);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = ct;
      }
    }
    if (nearest && nearestDist <= SESSION_GAP_MS) {
      const sessionNumber = sessionByCatchId.get(nearest.id);
      if (!result.has(sessionNumber)) result.set(sessionNumber, []);
      result.get(sessionNumber).push(cast);
    }
  }
  return result;
}

// v7.073 — attributes the END rows of the live sessions (rodCastRepository.js, recordSessionEnd: the moment a session was
// closed by hand or its last cast was taken out) to the catch-based sessions. An end belongs to the session of the LATEST
// catch made between the start of its live session and the end itself (so a later session can never take it). An end more
// than SESSION_END_MAX_AFTER_MS after that catch is not believed (a session is closed by the app itself after 10 hours
// without a catch), and an end with no catch in its window (a session that caught nothing) belongs to nothing.
// `ends` = [{ date, session_start }] (listSessionEndsByUser). Returns Map<sessionNumber, end[]>.
export const SESSION_END_MAX_AFTER_MS = 10 * 60 * 60 * 1000;
export function assignEndsToSessions(catches, ends) {
  const result = new Map();
  if (!catches.length || !ends || !ends.length) return result;
  const sessionByCatchId = sessionNumbersByCatchId(catches);
  const catchTimes = catches.map((c) => ({ id: c.id, t: parseCatchDate(c).getTime() })).filter((c) => !isNaN(c.t));
  for (const end of ends) {
    const at = new Date(end.date).getTime();
    const start = new Date(end.session_start).getTime();
    if (isNaN(at) || isNaN(start)) continue;
    let last = null;
    for (const ct of catchTimes) {
      if (ct.t >= start - SESSION_START_TOLERANCE_MS && ct.t <= at + SESSION_START_TOLERANCE_MS && (!last || ct.t > last.t)) last = ct;
    }
    if (!last || at - last.t > SESSION_END_MAX_AFTER_MS) continue;
    const n = sessionByCatchId.get(last.id);
    if (!result.has(n)) result.set(n, []);
    result.get(n).push(end);
  }
  return result;
}

// v7.056 — the times of one session. The session has no record of its own - it is built from the catches, so
// its "start" used to be the first FISH. The real start is the first CAST (the press of "Старт" / the first
// cast of the live session, rodCastRepository.js), which is earlier: the time between the two is how long the
// first fish took. `casts` = the rod casts assigned to this session (assignCastsToSessions). Without recorded
// casts (older sessions, casts not yet synced) the start stays the first fish and firstFishAfterMs is null.
// v7.073 — the END is no longer just the last fish: it is the latest of the last fish and the recorded end of the session
// (closed by hand / the last cast TAKEN OUT of the water, empty or with a fish - `ends` = assignEndsToSessions of this
// session). v7.075 - the moment a cast is THROWN is not an end (it only starts the cast): without a recorded end the last
// fish stays the end.
export function sessionTimes(session, casts, ends) {
  const catchTimes = session.map((c) => parseCatchDate(c).getTime()).filter((t) => !isNaN(t));
  if (!catchTimes.length) return { startTs: NaN, endTs: NaN, firstCatchTs: NaN, firstFishAfterMs: null, endSource: "catch" };
  const firstCatchTs = Math.min(...catchTimes);
  const castTimes = (casts || []).map((c) => new Date(c.date).getTime()).filter((t) => !isNaN(t));
  const endTimes = (ends || []).map((e) => new Date(e.date).getTime()).filter((t) => !isNaN(t));
  const endTs = Math.max(...catchTimes, ...endTimes);
  // v7.074 - where the end comes from (shown under the times in "Сесии"): a recorded end (closed by hand / a cast taken
  // out, empty or with a fish), or just the last fish (nothing else is known about the session)
  const endSource = endTimes.length && Math.max(...endTimes) >= endTs ? "end" : "catch";
  const firstCastTs = castTimes.length ? Math.min(...castTimes) : null;
  if (firstCastTs == null || firstCastTs >= firstCatchTs) {
    // no cast before the first fish (casts not recorded / not synced yet): the first fish stays the start, no gap is shown
    return { startTs: firstCatchTs, endTs, firstCatchTs, firstFishAfterMs: null, endSource };
  }
  return { startTs: firstCastTs, endTs, firstCatchTs, firstFishAfterMs: firstCatchTs - firstCastTs, endSource };
}
