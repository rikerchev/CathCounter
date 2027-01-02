// Global session store: persists timer state across navigation.
// Uses timestamps so timers keep running even when the component unmounts.
import { base44 } from "@/api/base44Client";
import { recordSessionEnd } from "@/lib/rodCastRepository";
import {
  defaultCompetition,
  defaultCountdown,
  normalizeCompetition,
  defaultSpotLog,
  normalizeSpotLog,
  MAX_SPOTS,
  pickBaseDay,
  clampPresetSec,
  MAX_COMPETITION_RODS,
  MIN_COMPETITION_SPOTS,
  MAX_CASTS_KEPT,
  DEFAULT_PRESET_SEC,
} from "@/lib/competition";
import { dayOfCompetition, castTotals, inPause, outsideRace } from "@/lib/competitionLink";
import { defaultKeepnet, normalizeKeepnet, clampKeepnetKg, saveKeepnetPref, roundKg } from "@/lib/keepnet";
import { isSingleDeviceToken, setBusyProbe } from "@/lib/authSession";

const STORAGE_KEY = "catchcount_session";
const DEVICE_ID_KEY = "catchcount_device_id";

let state = loadState();
// When the stored state last really changed (before this page load).
const loadedUpdatedAt = Number(state && state.updatedAt) || 0;
const listeners = new Set();

// --- Cloud sync (cross-device session resume) ---
//
// v3.144 — only the caller's OWN SessionSync rows are used (for an admin the
// server used to list every user's rows), one row per account is reused, an
// idle device never writes, and a poll never overwrites local changes that are
// still waiting to be pushed.
//
// v3.147 — a device that had been left with a STALE running session (timers
// started hours/days ago, never closed) overwrote the live session of the other
// device the moment anything on it called persist() (e.g. an expired reminder
// being marked as fired) — the live timers then "escalated" to the stale ones.
// Now:
//  * every real change stamps state.updatedAt; the cloud row carries it;
//  * before a device may write, it reconciles with the cloud once (stale local
//    session -> the newer remote one is adopted, a session closed on another
//    device is closed here too);
//  * every write first checks the cloud row and yields to a newer remote
//    version instead of overwriting it;
//  * closing a session only deactivates the cloud row of THAT session, and a
//    stale local session is never auto-closed before the reconcile has run.
let cloudSessionId = null;
let cloudSyncTimer = null;
let crossDevicePollTimer = null;
let lastCloudUpdateDate = null;
// A push failed or was postponed (offline, not reconciled yet) — retried from
// the next poll; until it succeeds no remote state may overwrite ours.
let unpushed = false;
let reconciled = false; // the first comparison with the cloud succeeded
let reconcileSettled = false; // the first attempt finished (success or not)
let reconcilePromise = null;
const PENDING_CLOSE_KEY = "catchcount_pending_close";

// v3.181 — CLOSING A SESSION IS ONE GLOBAL EVENT.
//  * Sessions are identified by their start time. Every device remembers the
//    sessions it knows to be closed (CLOSED_KEY) and never adopts or writes one
//    again — a closed session can no longer come back from the cloud (it did when
//    the "closed" message to the cloud failed, e.g. on a 504, and another device
//    still held the old session).
//  * Closing resets this device at once. The OTHER devices are told only when
//    everything of the session has been uploaded (catches, casts, bait,
//    deletions, photos — or after CLOSE_WAIT_MS at the latest, so one stuck item
//    cannot keep a dead session alive on the other devices): a "closed" record
//    ({closed, sessionStartTime, closedAt}) replaces the cloud session. It is
//    retried after every sync, when the connection returns and from the poll.
//  * A device that sees such a record resets itself: its live session if it is
//    that session, and — if it is idle — any tackle/rod/groundbait settings that
//    were last changed BEFORE the close (leftovers must not carry into the next
//    session). Settings changed after the close are kept.
const CLOSED_KEY = "catchcount_closed_sessions";
const CLOSE_WAIT_MS = 30 * 60 * 1000;
const CLOSE_KICK_MIN_MS = 60 * 1000;

function readClosedList() {
  try {
    const a = JSON.parse(localStorage.getItem(CLOSED_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}

function rememberClosed(start, closedAt) {
  if (start == null) return;
  const list = readClosedList();
  const e = list.find((x) => x.start === start);
  if (e) e.closedAt = Math.max(Number(e.closedAt) || 0, Number(closedAt) || 0);
  else list.push({ start, closedAt: Number(closedAt) || Date.now() });
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify(list.slice(-30)));
  } catch {
    // ignore
  }
}

function isClosedStart(start) {
  return start != null && readClosedList().some((x) => x.start === start);
}

function readPendingClose() {
  try {
    const raw = localStorage.getItem(PENDING_CLOSE_KEY);
    if (!raw) return null;
    if (raw[0] === "{") {
      const p = JSON.parse(raw);
      return p && p.start != null ? p : null;
    }
    // v3.180 and older stored just the start time
    const start = Number(raw);
    if (!start) return null;
    const p = { start, closedAt: Date.now() };
    localStorage.setItem(PENDING_CLOSE_KEY, JSON.stringify(p));
    return p;
  } catch {
    return null;
  }
}

function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = "dev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return "dev_unknown";
  }
}

function rowStamp(r) {
  return String((r && (r.updated_at || r.updated_date || r.created_at)) || "");
}

function parseData(row) {
  try {
    return JSON.parse(row.session_data);
  } catch {
    return null;
  }
}

// When this cloud version was last changed, in ms: the writing device's own
// stamp (state.updatedAt), else the row's server time.
function rowMs(row, data) {
  return Number(data && data.updatedAt) || Date.parse(rowStamp(row)) || 0;
}

function isValidState(d) {
  return !!d && typeof d === "object" && Array.isArray(d.rods) && d.rods.length > 0
    && d.rodTimers && typeof d.rodTimers === "object" && d.sessionStartTime != null;
}

function notify() {
  listeners.forEach((l) => l());
}

// v3.150 — a session nobody has touched for 10 h (no catch, or no start) is dead:
// checkAutoClose() would close it at once. A cloud copy like that is never
// adopted — an older app version still open on another device (its JS keeps
// running until the page/PWA is reloaded) keeps writing its stale session back
// into the cloud row, and adopting it brought the old timers (e.g. 272 h) back
// on every device again and again.
const STALE_SESSION_MS = 10 * 60 * 60 * 1000;
function isStaleSessionData(d) {
  if (!d || d.sessionStartTime == null) return false;
  const ref = d.lastCatchTime || d.sessionStartTime;
  return Date.now() - ref >= STALE_SESSION_MS;
}

// The caller's OWN session rows, newest update first. null = not signed in /
// request failed (the caller then does nothing).
//
// v4.002 — the account id is taken from the copy of the signed-in user that the
// app already keeps (AuthContext), instead of asking the server (/api/auth/me) at
// every call: the 15-second poll used to send TWO requests every time, and the
// first one is the one that kept ending in 504. Only when there is no such copy
// is the server asked (once, the answer is remembered for that token).
const CACHED_USER_KEY = "catchcount_cached_user";
let askedMe = null; // { fp, id }

function tokenFp() {
  try {
    const tok = localStorage.getItem("token");
    return tok ? tok.slice(-24) : null;
  } catch {
    return null;
  }
}

async function getMyId() {
  const fp = tokenFp();
  if (!fp) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(CACHED_USER_KEY) || "null");
    if (saved && saved.fp === fp && saved.user && saved.user.id) return saved.user.id;
  } catch {
    // fall through
  }
  if (askedMe && askedMe.fp === fp) return askedMe.id;
  const me = await base44.auth.me().catch(() => null);
  if (!me || !me.id) return null;
  askedMe = { fp, id: me.id };
  return me.id;
}

async function fetchMyRows(limit = 100) {
  const myId = await getMyId();
  if (!myId) return null;
  const rows = await base44.entities.SessionSync.list("-updated_at", limit);
  return (rows || [])
    .filter((r) => r.created_by_id === myId)
    .sort((a, b) => (rowStamp(a) < rowStamp(b) ? 1 : rowStamp(a) > rowStamp(b) ? -1 : 0));
}

function adoptRemote(row, data) {
  state = data;
  cloudSessionId = row.id;
  lastCloudUpdateDate = rowStamp(row) || lastCloudUpdateDate;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
  notify();
}

function resetLocalSession() {
  state = emptyState();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
  notify();
}

// Compares ONE cloud row with the local state. Returns "adopted" (the remote
// session replaced the local one), "closed" (the same session was closed on
// another device, so it is closed here too) or "keep" (local stays; a later
// push overwrites the remote version). localMs = when the local state last
// really changed.
function evaluateRemote(row, localMs) {
  if (!row || row.device_id === getDeviceId()) return "keep";
  const data = parseData(row);
  if (!data) return "keep";
  if (row.is_active) {
    if (!isValidState(data)) return "keep";
    if (isStaleSessionData(data)) return "keep";
    if (isClosedStart(data.sessionStartTime)) return "keep"; // v3.181 — closed sessions never come back
    if (state.sessionStartTime == null || rowMs(row, data) > localMs) {
      adoptRemote(row, data);
      return "adopted";
    }
    // Local is newer: remember this remote version as seen.
    lastCloudUpdateDate = rowStamp(row) || lastCloudUpdateDate;
    return "keep";
  }
  if (state.sessionStartTime != null && data.sessionStartTime === state.sessionStartTime) {
    resetLocalSession();
    return "closed";
  }
  return "keep";
}

// Settings of rods/groundbait that nobody has changed since a session was closed.
function hasLeftovers() {
  const rods = state.rods || [];
  return (
    rods.length > 1 ||
    rods.some((r) => r && r.config && Object.keys(r.config).length > 0) ||
    (state.mixedGroundbaits || []).length > 0
  );
}

// v3.182 — this device was told that its session was closed elsewhere (it may
// have been offline at the time). Only the LIVE state is reset; everything it
// recorded offline (catches, casts, photos) stays in its local store and is
// uploaded right now — it joins the session it belongs to by itself, because a
// session is not a stored record but is built from the catches' times and the
// casts' own session_start (see src/lib/sessions.js).
function pushOwnDataAfterRemoteClose() {
  import("@/lib/syncEngine")
    .then(async (m) => {
      if (await m.hasUnsyncedData()) await m.syncAll();
    })
    .catch(() => {});
}

// Applies the "closed" records among the account's cloud rows. Returns true when
// the local state was reset (live session closed elsewhere, or idle leftovers).
function applyClosures(rows) {
  let newest = 0;
  for (const r of rows) {
    if (r.is_active) continue;
    const d = parseData(r);
    if (!d || d.sessionStartTime == null) continue;
    const closedAt = Number(d.closedAt) || rowMs(r, d);
    rememberClosed(d.sessionStartTime, closedAt);
    if (state.sessionStartTime != null && d.sessionStartTime === state.sessionStartTime) {
      resetLocalSession();
      pushOwnDataAfterRemoteClose();
      return true;
    }
    if (closedAt > newest) newest = closedAt;
  }
  if (state.sessionStartTime == null && newest && hasLeftovers() && newest > (state.updatedAt || 0) + 1000) {
    resetLocalSession();
    return true;
  }
  return false;
}

async function retryPendingClose() {
  await finalizePendingClose(false);
}

let finalizing = false;
let lastKick = 0;

// Tells the other devices that the session closed here is over — but only when
// everything of it has been uploaded (see the v3.181 note at the top). Returns
// true when the "closed" record has been written. fromSync: called at the end of
// a sync, so it must not start another one.
export async function finalizePendingClose(fromSync = false) {
  const p = readPendingClose();
  if (!p || finalizing) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  finalizing = true;
  try {
    if (Date.now() - p.closedAt < CLOSE_WAIT_MS) {
      const eng = await import("@/lib/syncEngine");
      if (await eng.hasUnsyncedData()) {
        if (!fromSync && Date.now() - lastKick > CLOSE_KICK_MIN_MS) {
          lastKick = Date.now();
          eng.syncAll().catch(() => {});
        }
        return false;
      }
    }
    const rows = await fetchMyRows();
    if (rows === null) return false; // not signed in / request failed — retried later
    const body = {
      is_active: false,
      device_id: getDeviceId(),
      session_data: JSON.stringify({ closed: true, sessionStartTime: p.start, closedAt: p.closedAt }),
    };
    const ids = rows
      .filter((r) => {
        if (!r.is_active) return false;
        const d = parseData(r);
        return !d || d.sessionStartTime == null || d.sessionStartTime === p.start;
      })
      .map((r) => r.id);
    if (ids.length > 0) {
      await Promise.all(ids.map((id) => base44.entities.SessionSync.update(id, body)));
    } else if (!rows.some((r) => !r.is_active && (parseData(r) || {}).sessionStartTime === p.start && (parseData(r) || {}).closed)) {
      // no cloud row of that session is active any more (e.g. it was never pushed): the
      // record is still needed so idle devices clear their leftovers
      await base44.entities.SessionSync.create(body);
    }
    try {
      localStorage.removeItem(PENDING_CLOSE_KEY);
    } catch {
      // ignore
    }
    return true;
  } catch {
    return false; // retried after the next sync / poll / reconnect
  } finally {
    finalizing = false;
  }
}

// First comparison with the cloud (see the v3.147 note above). Resolves to
// true when the remote session replaced the local one.
export function reconcileFromCloud() {
  if (reconciled) return Promise.resolve(false);
  if (reconcilePromise) return reconcilePromise;
  reconcilePromise = (async () => {
    let adopted = false;
    try {
      await retryPendingClose();
      const rows = await fetchMyRows();
      if (rows) {
        applyClosures(rows);
        const active = rows.find((r) => r.is_active);
        if (active) {
          cloudSessionId = active.id;
          // loadedUpdatedAt = when the local state last changed BEFORE this
          // page load: automatic persists made since then must not make a
          // stale session look "newer" than the live one.
          adopted = evaluateRemote(active, loadedUpdatedAt) === "adopted";
        }
        reconciled = true;
        if (adopted) unpushed = false;
        else if (unpushed && !cloudSyncTimer) syncToCloud();
      }
    } catch {
      // retried later
    }
    reconcileSettled = true;
    reconcilePromise = null;
    return adopted;
  })();
  return reconcilePromise;
}

async function pushStateToCloud() {
  const body = () => ({
    session_data: JSON.stringify(state),
    is_active: true,
    device_id: getDeviceId(),
  });
  if (cloudSessionId) {
    let row = null;
    try {
      row = await base44.entities.SessionSync.get(cloudSessionId);
    } catch (e) {
      if (e && e.status !== 404 && e.status !== 403) throw e;
      cloudSessionId = null; // row gone — look it up again below
    }
    if (row) {
      // Never overwrite a newer remote version (or a session closed there).
      if (evaluateRemote(row, state.updatedAt || 0) !== "keep") return "conflict";
      return base44.entities.SessionSync.update(cloudSessionId, body());
    }
  }
  const rows = await fetchMyRows();
  if (rows === null) return null; // not signed in
  const active = rows.find((r) => r.is_active);
  if (active && evaluateRemote(active, state.updatedAt || 0) !== "keep") return "conflict";
  const existing = active || rows[0];
  if (existing) {
    cloudSessionId = existing.id;
    return base44.entities.SessionSync.update(existing.id, body());
  }
  const created = await base44.entities.SessionSync.create(body());
  cloudSessionId = created.id;
  return created;
}

function syncToCloud() {
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(async () => {
    cloudSyncTimer = null;
    // An idle device (no running session) has nothing to mirror; writing its
    // empty default state would wipe the live session of the other device.
    // Closing a session is handled by finalizePendingClose().
    if (state.sessionStartTime == null) {
      unpushed = false;
      return;
    }
    // Not compared with the cloud yet: a stale local session must not be
    // written over the live one. Postpone; reconcile() pushes afterwards.
    if (!reconciled) {
      unpushed = true;
      reconcileFromCloud();
      return;
    }
    try {
      const saved = await pushStateToCloud();
      if (saved && saved !== "conflict" && rowStamp(saved)) lastCloudUpdateDate = rowStamp(saved);
      unpushed = false;
    } catch {
      // best-effort; retried from the next poll
      unpushed = true;
    }
  }, 3000);
}

export async function checkCloudSession() {
  try {
    const rows = await fetchMyRows();
    if (!rows) return null;
    const active = rows.find((s) => s.is_active);
    if (active) {
      cloudSessionId = active.id;
      // Don't prompt if it's the same device
      if (active.device_id === getDeviceId()) return null;
      return active;
    }
    return null;
  } catch {
    return null;
  }
}

export async function resumeFromCloud(cloudSession) {
  try {
    const data = JSON.parse(cloudSession.session_data);
    if (!isValidState(data)) return false;
    adoptRemote(cloudSession, data);
    return true;
  } catch {
    return false;
  }
}

// --- Continuous cross-device sync ---
// Polls the account's own cloud session every CROSS_DEVICE_POLL_MS for changes
// from other devices (a newer version is adopted, a session closed there is
// closed here), so timers/rods are mirrored.
//
// v3.47 — was 10s; 30s. v3.144 — 15s while the page is visible: the whole
// point of this poll is the two-device mirror. Hidden/locked pages skip the
// request entirely (see startCrossDeviceSync).
const CROSS_DEVICE_POLL_MS = 15000;

// v6.129 - most anglers have ONE device, and then asking the server every 15 s whether "another device" changed the session is a
// request for nothing (it was the biggest steady part of the free Vercel request budget: about 4 a minute for every open app). The timer
// still ticks every 15 s (no network), but the server is only asked every 60 s - UNLESS this account was seen on another device
// lately (a row written by another device in the last 3 days; remembered in this browser), or the page has just been opened (the first
// 90 s are always fast). A second device is found within a minute, and then the mirror is as quick as before.
const CROSS_DEVICE_CALM_MS = 60000;
const CROSS_DEVICE_WARM_MS = 90000;
const OTHER_DEVICE_KEY = "catchcount_other_device_at";
const OTHER_DEVICE_TTL_MS = 3 * 24 * 3600 * 1000;
let crossDeviceStartedAt = 0;
let lastPollStartedAt = 0;

function otherDeviceSeenRecently() {
  try {
    const v = Number(localStorage.getItem(OTHER_DEVICE_KEY)) || 0;
    return v > 0 && Date.now() - v < OTHER_DEVICE_TTL_MS;
  } catch {
    return true; // storage not available: keep the old (fast) behaviour
  }
}

function noteOtherDevice(rows) {
  try {
    const me = getDeviceId();
    const now = Date.now();
    for (const r of rows || []) {
      if (!r || !r.device_id || r.device_id === me) continue;
      const at = Date.parse(rowStamp(r)) || 0;
      if (at && now - at < OTHER_DEVICE_TTL_MS) {
        localStorage.setItem(OTHER_DEVICE_KEY, String(now));
        return;
      }
    }
  } catch {
    // ignore
  }
}

// v6.130 - an ordinary user has ONE device (the token carries a single-device session id): there is no other device to mirror, so after the
// first 90 s the cloud copy is only looked at every 10 minutes (a sign-in on a new device reads it at start-up anyway).
const CROSS_DEVICE_SINGLE_MS = 10 * 60 * 1000;

function crossDevicePaceMs() {
  if (Date.now() - crossDeviceStartedAt < CROSS_DEVICE_WARM_MS) return CROSS_DEVICE_POLL_MS;
  try {
    if (isSingleDeviceToken()) return CROSS_DEVICE_SINGLE_MS;
  } catch {
    // ignore
  }
  return otherDeviceSeenRecently() ? CROSS_DEVICE_POLL_MS : CROSS_DEVICE_CALM_MS;
}

//
// v4.002 — lighter and calmer:
//  - never two polls at once (a slow answer used to be followed by the next
//    poll 15 s later on top of it, and a hung server was hit again and again);
//  - after a failure the next polls are postponed 30 s, 60 s, ... up to 2 min, so
//    a struggling server or a lost connection is not hammered (it resets at the
//    first success);
//  - most rounds ask for the ONE row of the current session (SessionSync.get)
//    instead of the list of the latest rows with all their data; the list is
//    taken every 4th round (about once a minute), and at once when that row is
//    gone or no longer active;
//  - the list itself is limited to the 20 latest rows (the live session and the
//    recent "closed" records are always among them).
let pollRunning = false;
let pollFailures = 0;
let pollBlockedUntil = 0;
let pollRound = 0;
const POLL_BACKOFF_MS = [30000, 60000, 120000];
const POLL_FULL_EVERY = 4;
const POLL_LIST_LIMIT = 20;

async function fetchPollRows() {
  pollRound++;
  // an idle device (no session here, none known in the cloud) only looks every 2nd round
  if (!cloudSessionId && state.sessionStartTime == null && pollRound % 2 === 0) return null;
  if (cloudSessionId && pollRound % POLL_FULL_EVERY !== 0) {
    try {
      const row = await base44.entities.SessionSync.get(cloudSessionId);
      if (row && row.is_active) return [row];
    } catch (e) {
      if (!e || (e.status !== 404 && e.status !== 403)) throw e;
    }
    // gone / closed: look at the whole picture
  }
  return fetchMyRows(POLL_LIST_LIMIT);
}

async function pollCrossDeviceOnce() {
  if (pollRunning) return;
  if (Date.now() < pollBlockedUntil) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  lastPollStartedAt = Date.now();
  pollRunning = true;
  try {
    await pollCrossDeviceBody();
    pollFailures = 0;
    pollBlockedUntil = 0;
  } catch {
    // Silently fail — cross-device sync is best-effort; back off a little
    pollBlockedUntil = Date.now() + POLL_BACKOFF_MS[Math.min(pollFailures, POLL_BACKOFF_MS.length - 1)];
    pollFailures++;
  } finally {
    pollRunning = false;
  }
}

async function pollCrossDeviceBody() {
  {
    if (!reconciled) {
      await reconcileFromCloud();
      return;
    }
    // A failed push is retried here first; merging waits until it succeeded.
    if (unpushed && !cloudSyncTimer) syncToCloud();
    if (cloudSyncTimer || unpushed) return;
    await retryPendingClose();
    const rows = await fetchPollRows();
    if (!rows) return;
    noteOtherDevice(rows);
    // Local changes made while the request was running win this round.
    if (cloudSyncTimer || unpushed) return;
    applyClosures(rows);
    const active = rows.find((r) => r.is_active);
    if (active) {
      cloudSessionId = active.id;
      const result = evaluateRemote(active, state.updatedAt || 0);
      // Another device (typically an older app version still open there) wrote
      // an OLDER or stale session over this live one: put ours back.
      if (result === "keep" && state.sessionStartTime != null && active.device_id !== getDeviceId()) {
        const data = parseData(active);
        if (!data || isStaleSessionData(data) || rowMs(active, data) < (state.updatedAt || 0) - 2000) {
          unpushed = true;
          syncToCloud();
        }
      }
      return;
    }
  }
}

// Immediate check (page opened): reconcile first, then one poll.
export function syncNow() {
  return pollCrossDeviceOnce();
}

// A running session found in storage may be stale (left over from an earlier
// trip, or already replaced on another device): compare it with the cloud soon
// after start-up, before anything can write it over the live one.
if (typeof window !== "undefined" && state.sessionStartTime != null) {
  [1000, 5000, 15000, 45000, 90000].forEach((ms) =>
    setTimeout(() => {
      if (!reconciled) reconcileFromCloud();
    }, ms)
  );
  window.addEventListener("online", () => {
    if (!reconciled) reconcileFromCloud();
  });
}

// v3.181 — a close that has not reached the cloud yet is retried after start-up
// and whenever the connection returns (also after every sync, see syncEngine.js).
if (typeof window !== "undefined") {
  if (readPendingClose()) {
    [2000, 10000, 30000, 90000].forEach((ms) => setTimeout(() => finalizePendingClose(false), ms));
  }
  window.addEventListener("online", () => {
    if (readPendingClose()) finalizePendingClose(false);
  });
}

let crossDeviceVisibilityHandler = null;

if (typeof window !== "undefined") {
  // the connection is back: no waiting for the back-off to run out
  window.addEventListener("online", () => {
    pollBlockedUntil = 0;
    pollFailures = 0;
  });
}

export function startCrossDeviceSync() {
  if (crossDevicePollTimer) return;
  crossDeviceStartedAt = Date.now();
  crossDevicePollTimer = setInterval(() => {
    // Skip this round's network round-trip while the tab/app isn't visible
    // (phone locked, another app in front) — nobody is there to see a merged
    // update anyway, and the visibilitychange handler below does one
    // immediate poll the instant it becomes visible again, so nothing is
    // missed, it just isn't fetched while unwatched.
    if (typeof document !== "undefined" && document.hidden) return;
    // v6.129 - a single-device account is asked only every 60 s (see crossDevicePaceMs above)
    if (Date.now() - lastPollStartedAt < crossDevicePaceMs() - 2000) return;
    pollCrossDeviceOnce();
  }, CROSS_DEVICE_POLL_MS);

  if (typeof document !== "undefined") {
    crossDeviceVisibilityHandler = () => {
      if (!document.hidden) pollCrossDeviceOnce();
    };
    document.addEventListener("visibilitychange", crossDeviceVisibilityHandler);
  }
}

export function stopCrossDeviceSync() {
  if (crossDevicePollTimer) {
    clearInterval(crossDevicePollTimer);
    crossDevicePollTimer = null;
  }
  if (crossDeviceVisibilityHandler) {
    document.removeEventListener("visibilitychange", crossDeviceVisibilityHandler);
    crossDeviceVisibilityHandler = null;
  }
}

function emptyState() {
  return {
    sessionStartTime: null,
    rods: [{ id: 1, config: {} }],
    rodTimers: {}, // { [rodId]: { startTime, accumulated, isRunning, reminderMinutes, reminderStartTime, reminderTriggered } }
    mixedGroundbaits: [], // [{ name, grams }]
    lastCatchTime: null,
    lastCatchLocation: null, // { name, lat, lng } — the last precise GPS fix
    // confirmed for a catch this session (see recordCatchLocation below).
    competition: defaultCompetition(), // v3.158 — "Състезание" mode
    spotLog: defaultSpotLog(), // v5.001 — casts and the countdown of every spot (normal session)
    keepnet: defaultKeepnet(), // v5.008 — the reminder to change the keepnet (see lib/keepnet.js)
    updatedAt: Date.now(), // v3.147 — last real change, ms (cross-device compare)
  };
}

// v4.006 — "Извади" freezes the countdown (cd.landingAt) while the save dialog is open.
// When the page is loaded again in that state (the browser/PWA was killed or reloaded
// while the dialog was open, e.g. by the camera app taking the photo) there is no
// dialog any more, so the countdown stayed frozen for good and every button stayed
// disabled. A freshly loaded page has no dialog: the cast simply goes on from the
// frozen value.
function healLanding(s) {
  try {
    let changed = false;
    const cd = s && s.competition && s.competition.cd;
    if (cd && cd.landingAt) {
      const frozen = Date.now() - cd.landingAt;
      s.competition = { ...s.competition, cd: { ...cd, startTs: cd.startTs ? cd.startTs + Math.max(0, frozen) : cd.startTs, landingAt: null } };
      changed = true;
    }
    // v5.001 — the same for the countdowns of the spots of the normal session
    const log = s && s.spotLog;
    if (log && log.timers && typeof log.timers === "object") {
      const timers = {};
      let any = false;
      for (const [id, tm] of Object.entries(log.timers)) {
        if (tm && tm.landingAt) {
          const frozen = Date.now() - tm.landingAt;
          timers[id] = { ...tm, startTs: tm.startTs ? tm.startTs + Math.max(0, frozen) : tm.startTs, landingAt: null };
          any = true;
        } else {
          timers[id] = tm;
        }
      }
      if (any) {
        s.spotLog = { ...log, timers };
        changed = true;
      }
    }
    if (changed) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
  return s;
}

// v5.001 — a session saved by an older version may have a RUNNING rod timer (the old
// rod cards are gone): it carries on as the countdown of the same-numbered spot, so it
// does not keep sounding its reminder with nothing on the screen to stop it.
function migrateRodTimers(s) {
  try {
    const rt = s && s.rodTimers;
    if (!rt || typeof rt !== "object") return s;
    const ids = Object.keys(rt).filter((k) => rt[k] && rt[k].isRunning && rt[k].startTime);
    if (ids.length === 0) return s;
    const log = normalizeSpotLog(s.spotLog);
    const casts = log.casts.slice();
    const timers = { ...log.timers };
    let next = log.nextCast || 1;
    for (const k of ids) {
      const tm = rt[k];
      const spot = Number(k);
      casts.push({ i: next, s: spot, t: tm.startTime, r: 0 });
      timers[spot] = {
        preset: tm.reminderMinutes ? clampPresetSec(tm.reminderMinutes * 60) : DEFAULT_PRESET_SEC,
        startTs: tm.startTime,
        castId: next,
        landingAt: null,
      };
      next += 1;
    }
    s.spotLog = { ...log, casts, timers, nextCast: next };
    s.rodTimers = {};
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
  return s;
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return migrateRodTimers(healLanding(JSON.parse(saved)));
  } catch {
    // ignore
  }
  return emptyState();
}

function persist(touch = true) {
  // v3.147 — only real changes stamp the state (automatic ones, e.g. marking a
  // reminder as fired, must not make an old state look newer than a live one).
  // v6.019 — the stamp never goes backwards: after this device adopted a session written on another device, the
  // clock of that device may be AHEAD of this one (a phone and a computer are rarely set to the same second). With
  // plain Date.now() the next change made here (a fish landed, a new cast) got an OLDER stamp than the version it
  // was made on, the other device took it for a stale copy, ignored it and even wrote its own version back over it.
  if (touch) state.updatedAt = Math.max(Date.now(), (Number(state.updatedAt) || 0) + 1);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
  listeners.forEach((l) => l());
  syncToCloud();
}

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- Session timer ---

export function ensureSessionStarted() {
  if (!state.sessionStartTime) {
    state.sessionStartTime = Date.now();
    persist();
  }
}

export function getSessionElapsed() {
  if (!state.sessionStartTime) return 0;
  return Math.floor((Date.now() - state.sessionStartTime) / 1000);
}

export function isSessionActive() {
  return state.sessionStartTime != null;
}

// v6.136 - a running fishing session counts as activity for the sign-in of an administrator / merchant / advertiser (lib/authSession.js):
// it is not signed out at midnight while a session is running
setBusyProbe(isSessionActive);

// v7.073 - the end of the session: every time a cast is taken out of the water (empty or with a fish) the session was
// still going on at that moment; a session closed by hand ends at the moment of closing (closeSession). The moment is
// kept next to the casts (rodCastRepository.js, recordSessionEnd) and shown as the end of the session in "Сесии".
function noteCastOut() {
  if (state.sessionStartTime) recordSessionEnd(state.sessionStartTime, Date.now()).catch(() => {});
}

export function closeSession(endTime) {
  const closedStart = state.sessionStartTime;
  const closedAt = Date.now();
  // closed by hand (no endTime): the end is the moment of closing. An automatic close (endTime = the last catch) keeps
  // the end of the last cast that was taken out.
  if (closedStart != null && !endTime) recordSessionEnd(closedStart, closedAt).catch(() => {});
  let duration = 0;
  const end = endTime || Date.now();
  if (state.sessionStartTime) {
    duration = Math.floor((end - state.sessionStartTime) / 1000);
  }
  state.sessionStartTime = null;
  state.rodTimers = {};
  state.rods = [{ id: 1, config: {} }];
  state.mixedGroundbaits = [];
  state.lastCatchTime = null;
  state.lastCatchLocation = null;
  state.competition = defaultCompetition();
  state.spotLog = defaultSpotLog();
  state.keepnet = defaultKeepnet();
  if (closedStart != null) {
    // v3.181 — remembered here at once; the other devices are told after the upload
    rememberClosed(closedStart, closedAt);
    try {
      localStorage.setItem(PENDING_CLOSE_KEY, JSON.stringify({ start: closedStart, closedAt }));
    } catch {
      // ignore
    }
  }
  persist();
  if (closedStart != null) finalizePendingClose(false);
  return duration;
}

// --- Auto-close after 10 hours without a catch ---
const TEN_HOURS_MS = 10 * 60 * 60 * 1000;

export function recordCatchTime() {
  state.lastCatchTime = Date.now();
  persist();
}

export function getLastCatchTime() {
  return state.lastCatchTime;
}

// The last precise GPS fix confirmed for a catch this session — lets
// handleSaveCatch (ActiveSession.jsx) skip an expensive precise re-fix for
// the next catch when a cheap coarse check shows the angler hasn't moved,
// reusing this instead. Reset to null when the session closes, so the very
// next session's first catch always gets a fresh precise fix (there's
// nothing yet to compare against).
export function getLastCatchLocation() {
  return state.lastCatchLocation;
}

export function recordCatchLocation(name, lat, lng) {
  state.lastCatchLocation = { name, lat, lng };
  persist();
}

export function checkAutoClose() {
  if (!state.sessionStartTime) return { shouldClose: false, endTime: null };
  // v3.147 — a stored session may be stale and about to be replaced by the live
  // one from the cloud: never auto-close before that comparison has run.
  if (!reconcileSettled) return { shouldClose: false, endTime: null };
  const referenceTime = state.lastCatchTime || state.sessionStartTime;
  if (Date.now() - referenceTime >= TEN_HOURS_MS) {
    return { shouldClose: true, endTime: referenceTime };
  }
  return { shouldClose: false, endTime: null };
}

// --- Mixed groundbaits ---

export function getMixedGroundbaits() {
  return state.mixedGroundbaits || [];
}

export function addMixedGroundbait(entry) {
  if (!state.mixedGroundbaits) state.mixedGroundbaits = [];
  state.mixedGroundbaits.push(entry);
  persist();
}

export function removeMixedGroundbait(index) {
  if (!state.mixedGroundbaits) return;
  state.mixedGroundbaits.splice(index, 1);
  persist();
}

// --- Rods ---

export function getRods() {
  return state.rods;
}

export function setRods(rods) {
  state.rods = rods;
  persist();
}

export function updateRodConfig(rodId, config) {
  state.rods = state.rods.map((r) => (r.id === rodId ? { ...r, config } : r));
  persist();
}

// v3.158 — a new rod takes the LOWEST free number (rods 1 and 3 open → the
// next one is 2), not max+1, so closing a rod frees its number for reuse.
function lowestFreeRodId(rods) {
  const used = new Set(rods.map((r) => r.id));
  let id = 1;
  while (used.has(id)) id++;
  return id;
}

function insertRod(rods, inheritLocation = false) {
  const config = {};
  if (inheritLocation) {
    // v4.001 — a spot added later takes the place of the others (the location is
    // set once for the whole session), so its catches get the same weather/place.
    const src = rods.find((r) => r.config && (r.config.location || r.config.lat != null));
    if (src) {
      for (const k of ["location", "lat", "lng"]) if (src.config[k] != null) config[k] = src.config[k];
    }
  }
  return [...rods, { id: lowestFreeRodId(rods), config }].sort((a, b) => a.id - b.id);
}

// v5.001 — "Add spot": up to MAX_SPOTS, the new one takes the place (location) of the others.
export function addRod() {
  if (state.rods.length >= MAX_SPOTS) return;
  state.rods = insertRod(state.rods, true);
  persist();
}

export function removeRod(rodId) {
  if (state.rods.length <= 1) return;
  delete state.rodTimers[rodId];
  const log = getSpotLog();
  if (log.timers[rodId]) {
    const timers = { ...log.timers };
    delete timers[rodId];
    state.spotLog = { ...log, timers };
  }
  state.rods = state.rods.filter((r) => r.id !== rodId);
  persist();
}

export function setRodName(rodId, name) {
  state.rods = state.rods.map((r) => (r.id === rodId ? { ...r, name: name || "" } : r));
  persist();
}

// --- Competition mode (v3.158, spots + shared countdown v4.001) ---
// Kept in the session state, so it is mirrored across devices together with
// the running session (the cloud row only exists once the session started).

const CD_PREF_KEY = "catchcount_comp_cd";

function readCdPref() {
  try {
    const p = JSON.parse(localStorage.getItem(CD_PREF_KEY) || "{}");
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

// The last used countdown and the last manual one are remembered on the device
// (the popular 5 / 10 min are fixed buttons; "manual" keeps the angler's own time).
// v4.021 — the two quick times are editable too (a pencil next to each): `presets`.
export const DEFAULT_QUICK_PRESETS = [300, 600];
function quickPresets(p) {
  const a = Array.isArray(p && p.presets) ? p.presets : [];
  return DEFAULT_QUICK_PRESETS.map((d, i) => (a[i] ? clampPresetSec(a[i]) : d));
}
export function getCountdownPrefs() {
  const p = readCdPref();
  return {
    preset: clampPresetSec(p.preset || DEFAULT_PRESET_SEC),
    manual: p.manual ? clampPresetSec(p.manual) : null,
    presets: quickPresets(p),
  };
}

// Changes one of the quick times (index 0 or 1) on this device; returns the seconds.
function saveQuickPreset(index, sec) {
  const s = clampPresetSec(sec);
  try {
    const cur = readCdPref();
    const presets = quickPresets(cur);
    if (index === 0 || index === 1) presets[index] = s;
    localStorage.setItem(CD_PREF_KEY, JSON.stringify({ ...cur, presets }));
  } catch {
    // ignore
  }
  return s;
}

// Changes one of the quick times (index 0 or 1) and starts using it.
export function setQuickPreset(index, sec) {
  setCountdownPreset(saveQuickPreset(index, sec));
}

function rememberCdPref(preset, manual) {
  try {
    const cur = readCdPref();
    const next = { ...cur, preset };
    if (manual) next.manual = manual;
    localStorage.setItem(CD_PREF_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

// --- Keepnet reminder (v5.008) ---
export function getKeepnet() {
  state.keepnet = normalizeKeepnet(state.keepnet);
  return state.keepnet;
}

// a fish went into the keepnet (the caller saves the state); counted always, shown only if enabled
function bumpKeepnet(weight) {
  const k = getKeepnet();
  state.keepnet = { ...k, net: roundKg(k.net + weight) };
}

export function setKeepnetEnabled(on) {
  const k = getKeepnet();
  state.keepnet = { ...k, enabled: !!on };
  saveKeepnetPref(!!on, k.limit);
  persist();
}

export function setKeepnetLimit(kg) {
  const k = getKeepnet();
  const limit = clampKeepnetKg(kg);
  state.keepnet = { ...k, limit, alerted: k.net >= limit ? k.alerted : false };
  saveKeepnetPref(k.enabled, limit);
  persist();
}

// the keepnet was changed: the count starts again from zero
export function changeKeepnet() {
  const k = getKeepnet();
  state.keepnet = { ...k, net: 0, alerted: false, changes: (k.changes || 0) + 1 };
  persist();
}

// the reminder was shown (once for a keepnet, so a reload does not repeat the sound)
export function markKeepnetAlerted() {
  const k = getKeepnet();
  if (k.alerted) return;
  state.keepnet = { ...k, alerted: true };
  persist();
}

export function getCompetition() {
  state.competition = normalizeCompetition(state.competition);
  return state.competition;
}

function setComp(next) {
  state.competition = next;
  persist();
}

export function setCompetitionEnabled(on) {
  if (on) {
    // spots, not rods: at least two
    let rods = state.rods;
    while (rods.length < MIN_COMPETITION_SPOTS) rods = insertRod(rods, true);
    // v5.001 — the normal session may have up to 5 spots, the competition has 3 at most
    if (rods.length > MAX_COMPETITION_RODS) {
      const log = getSpotLog();
      const timers = { ...log.timers };
      for (const r of rods.slice(MAX_COMPETITION_RODS)) delete timers[r.id];
      state.spotLog = { ...log, timers };
      rods = rods.slice(0, MAX_COMPETITION_RODS);
    }
    state.rods = rods;
    const base = defaultCompetition();
    state.competition = {
      ...base,
      enabled: true,
      // v6.010 — the key of this session's part of the live catch (see competitionLink.sumParts)
      sid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      activeRodId: rods[0] ? rods[0].id : 1,
      cd: defaultCountdown(getCountdownPrefs().preset),
    };
  } else {
    state.competition = defaultCompetition();
  }
  persist();
}

// v6.003 — the competition of the angler (from the list of the announced ones) and his place in it.
// link = null removes it. The live catch is written to the registration by hooks/useCompetitionLiveSync.
export function setCompetitionLink(link) {
  const cur = getCompetition();
  const next = { ...cur, link: link || null };
  // v6.005 — the timers that came from the organizer of the previous competition go away with the link
  if (cur.link && cur.link.timers) {
    next.hm = { settle: "", heavy: "", start: "", end: "" };
    next.baseDay = null;
  }
  setComp(next);
}

// v6.005 — the times set by the organizer become the timers of the competition mode (on the day of the
// competition); nothing changes when the competition has no times (the angler types them himself)
export function applyLinkTimers(times, dateIso) {
  const cur = getCompetition();
  if (!cur.link) return;
  const any = times && Object.values(times).some(Boolean);
  const hm = any ? { settle: "", heavy: "", start: "", end: "", ...times } : null;
  if (!hm) {
    if (cur.link.timers) {
      setComp({ ...cur, hm: { settle: "", heavy: "", start: "", end: "" }, baseDay: null, link: { ...cur.link, timers: null } });
    }
    return;
  }
  const day = dayOfCompetition(dateIso);
  const baseDay = day != null ? day : pickBaseDay(hm.settle || hm.heavy || hm.start || hm.end);
  const same = cur.baseDay === baseDay && JSON.stringify(cur.hm) === JSON.stringify(hm) && JSON.stringify(cur.link.timers) === JSON.stringify(hm);
  if (same) return;
  setComp({ ...cur, hm, baseDay, link: { ...cur.link, timers: hm } });
}

// v6.007 — the angler took the link off: the session does not link itself again (until the mode is switched off)
export function setCompetitionAutoLinkOff(off) {
  setComp({ ...getCompetition(), autoLinkOff: !!off });
}

// changes a few fields of the link (the sector / box refreshed from the server, what was synced)
export function patchCompetitionLink(patch) {
  const cur = getCompetition();
  if (!cur.link) return;
  setComp({ ...cur, link: { ...cur.link, ...patch } });
}

export function setCompetitionTime(key, hm) {
  const cur = getCompetition();
  const next = { ...cur, hm: { ...cur.hm, [key]: hm || "" } };
  const anySet = Object.values(next.hm).some(Boolean);
  if (!anySet) next.baseDay = null;
  else if (!next.baseDay) next.baseDay = pickBaseDay(hm);
  setComp(next);
}

export function setCompetitionActiveRod(rodId) {
  setComp({ ...getCompetition(), activeRodId: rodId });
}

// Brings the number of spots to n (2..MAX_COMPETITION_RODS): new ones are added
// at the end, surplus ones are removed from the end (never the spot of a cast in
// progress).
export function setCompetitionRodCount(n) {
  const count = Math.max(MIN_COMPETITION_SPOTS, Math.min(MAX_COMPETITION_RODS, Number(n) || MIN_COMPETITION_SPOTS));
  const cur = getCompetition();
  let rods = state.rods;
  while (rods.length < count) {
    rods = insertRod(rods, true);
  }
  while (rods.length > count) {
    const removed = rods[rods.length - 1];
    if (cur.cd.startTs && cur.cd.spot === removed.id) break; // never drop the spot of a cast in progress
    delete state.rodTimers[removed.id];
    rods = rods.slice(0, -1);
  }
  state.rods = rods;
  const next = { ...cur };
  if (!rods.some((r) => r.id === cur.activeRodId)) next.activeRodId = rods[0].id;
  setComp(next);
}

// --- Shared countdown and the cast log (v4.001) ---

// The preset (seconds) of the shared countdown. manual: the angler typed it.
export function setCountdownPreset(sec, manual = false) {
  const preset = clampPresetSec(sec);
  const cur = getCompetition();
  rememberCdPref(preset, manual ? preset : null);
  setComp({ ...cur, cd: { ...cur.cd, preset } });
}

function clearedCd(cd) {
  return { ...cd, startTs: null, spot: null, castId: null, landingAt: null, prev: null };
}

// A cast on a spot: starts the shared countdown. A cast still in progress is
// closed as an EMPTY one (an automatic empty cast — it can be taken back with
// undoCompetitionCast). Returns the id of the new cast, or null.
export function castCompetition(spotId) {
  const cur = getCompetition();
  if (!cur.enabled || cur.cd.landingAt) return null;
  // v4.002 — pressing a spot while a cast is going on changes NOTHING: the
  // countdown is restarted only after the cast was closed (fish / empty / taken
  // back), never by tapping a spot again.
  if (cur.cd.startTs) return null;
  ensureSessionStarted();
  const now = Date.now();
  let casts = cur.casts.slice();
  let prev = null;
  const last = casts[casts.length - 1];
  if (last && last.r === 0) {
    // an unclosed cast without a running countdown (should not happen): close it as empty
    prev = null;
    casts[casts.length - 1] = { ...last, r: 2, a: 1 };
  }
  const id = cur.nextCast || 1;
  casts.push({ i: id, s: spotId, t: now, r: 0 });
  if (casts.length > MAX_CASTS_KEPT) casts = casts.slice(-MAX_CASTS_KEPT);
  setComp({
    ...cur,
    activeRodId: spotId,
    nextCast: id + 1,
    casts,
    cd: { ...cur.cd, startTs: now, spot: spotId, castId: id, landingAt: null, prev },
  });
  return id;
}

// "Извади": the countdown stops (the time is frozen) while the catch is saved.
// Returns { castId, spot, duration } — duration = whole seconds from the cast
// to this moment (a 5 min countdown stopped at 2:00 gives 120).
export function startCompetitionLanding() {
  const cur = getCompetition();
  const cd = cur.cd;
  if (!cd.startTs || cd.landingAt) return null;
  const now = Date.now();
  setComp({ ...cur, cd: { ...cd, landingAt: now } });
  return { castId: cd.castId, spot: cd.spot, duration: Math.max(0, Math.floor((now - cd.startTs) / 1000)) };
}

// The save dialog was closed without saving: the cast goes on from where it was.
export function cancelCompetitionLanding() {
  const cur = getCompetition();
  const cd = cur.cd;
  if (!cd.landingAt) return;
  // from where it was: the time the countdown stood still is not counted (v4.006)
  const frozen = Math.max(0, Date.now() - cd.landingAt);
  setComp({ ...cur, cd: { ...cd, startTs: cd.startTs ? cd.startTs + frozen : cd.startTs, landingAt: null } });
}

// The catch was saved: the cast is closed as a fish.
// v5.009 — scale: a "кантарна риба" (weighed at once and put back / into a carp sack) is marked
// on the cast (sf) and is NOT added to the weight of the keepnet
export function commitCompetitionFish({ weight, species, duration, scale } = {}) {
  const cur = getCompetition();
  const cd = cur.cd;
  if (!cd.castId) return;
  const w = Number(weight);
  // v6.011 — a fish landed while the organizer had paused the race is counted and marked (p)
  const paused = !!(cur.link && inPause(cur.link.pause, Date.now()));
  // v6.025 — a fish landed before the start / after the end of the organizer's race is counted and marked too
  // (o "b" / "a"): the organizers judge whether it counts
  const outside = outsideRace(cur, Date.now());
  const casts = cur.casts.map((c) =>
    c.i === cd.castId
      ? { ...c, r: 1, w: w > 0 ? w : undefined, f: species || undefined, d: duration != null ? duration : undefined, a: undefined, sf: scale ? true : undefined, p: paused ? true : undefined, o: outside || undefined }
      : c
  );
  if (w > 0 && !scale) bumpKeepnet(w);
  // v6.010 — the totals of the live catch are kept apart from the log (which keeps only the last casts): a fish
  // can never drop out of them. Older sessions start from what the log still has.
  const prev = cur.liveTotals && Number(cur.liveTotals.fish) >= castTotals(cur.casts).fish ? cur.liveTotals : castTotals(cur.casts.filter((x) => x.i !== cd.castId));
  const wt = w > 0 ? w : 0;
  const liveTotals = {
    keep: (Number(prev.keep) || 0) + (scale ? 0 : wt),
    scale: (Number(prev.scale) || 0) + (scale ? wt : 0),
    fish: (Number(prev.fish) || 0) + 1,
    big: Math.max(Number(prev.big) || 0, wt),
    last: Date.now(),
    pf: (Number(prev.pf) || 0) + (paused ? 1 : 0),
    pw: (Number(prev.pw) || 0) + (paused ? wt : 0),
    bf: (Number(prev.bf) || 0) + (outside === "b" ? 1 : 0),
    bw: (Number(prev.bw) || 0) + (outside === "b" ? wt : 0),
    af: (Number(prev.af) || 0) + (outside === "a" ? 1 : 0),
    aw: (Number(prev.aw) || 0) + (outside === "a" ? wt : 0),
  };
  setComp({ ...cur, casts, liveTotals, cd: clearedCd(cd) });
  noteCastOut();
}

// v6.118 - the organizer deleted the catch reported by this registration (clr = the time of the deletion): the fish landed up to then are marked
// (x) and no longer count in the live catch, the parts of the other sessions are dropped, and the totals start again from the fish after it.
export function applyLiveClear(clr) {
  const cur = getCompetition();
  const t = Number(clr);
  if (!cur.link || !(t > 0)) return;
  const landed = (c) => (Number(c.t) || 0) + (Number(c.d) || 0) * 1000;
  const casts = (cur.casts || []).map((c) => (c && c.r === 1 && !c.x && landed(c) <= t ? { ...c, x: true } : c));
  setComp({ ...cur, casts, liveTotals: castTotals(casts), link: { ...cur.link, clrSeen: t, others: {}, syncedSig: "" } });
}

// "Празно": the cast in progress ends without a fish.
export function markCompetitionEmpty() {
  const cur = getCompetition();
  const cd = cur.cd;
  if (!cd.castId) return;
  const casts = cur.casts.map((c) => (c.i === cd.castId && c.r === 0 ? { ...c, r: 2 } : c));
  setComp({ ...cur, casts, cd: clearedCd(cd) });
  noteCastOut();
}

// Takes the last cast back (a wrong spot tapped): it disappears from the log and,
// if it had closed another cast automatically, that one is running again.
export function undoCompetitionCast() {
  const cur = getCompetition();
  const cd = cur.cd;
  if (!cd.castId || cd.landingAt) return;
  let casts = cur.casts.filter((c) => !(c.i === cd.castId && c.r === 0));
  let next;
  if (cd.prev) {
    casts = casts.map((c) => (c.i === cd.prev.castId ? { ...c, r: 0, a: undefined } : c));
    next = { ...cd, startTs: cd.prev.startTs, spot: cd.prev.spot, castId: cd.prev.castId, landingAt: null, prev: null };
  } else {
    next = clearedCd(cd);
  }
  setComp({ ...cur, casts, cd: next });
}

// --- Spots of the normal session (v5.001): several spots, ONE COUNTDOWN EACH ---
// The same ideas as the competition (v4.001): a spot is a rod of the session, a cast is a
// log entry, a catch is saved with `rod` = the spot number. The difference: no shared
// countdown — every spot runs its own (spotLog.timers[spot]), so one can fish on several
// spots at the same time.

export function getSpotLog() {
  state.spotLog = normalizeSpotLog(state.spotLog);
  return state.spotLog;
}

function setSpotLog(next) {
  state.spotLog = next;
  persist();
}

// v7.019 - EVERY spot has its own countdown AND its own two quick times (timers[spot] = { preset,
// presets: [a, b], startTs, castId, landingAt }). The device-wide values (the last used time, the two
// quick times) are only the starting point for a spot that has none of its own yet. Before, a spot
// without a saved time followed "the last time used on the device" and a quick time edited on one spot
// moved the other spots too - two rods showed (and sounded) the time of the other one.
function ownQuick(a) {
  const arr = Array.isArray(a) ? a : [];
  return DEFAULT_QUICK_PRESETS.map((d, i) => (arr[i] ? clampPresetSec(arr[i]) : d));
}

// The countdown of a spot (the saved one, completed with the starting values).
function spotTimer(log, spotId) {
  const d = getCountdownPrefs();
  const own = log.timers[spotId] || {};
  return {
    startTs: null,
    castId: null,
    landingAt: null,
    ...own,
    preset: clampPresetSec(own.preset || d.preset),
    presets: ownQuick(own.presets || d.presets),
  };
}

// What the screen shows for one spot (the same completion as the store uses).
export function spotTimerView(spotId) {
  return spotTimer(getSpotLog(), spotId);
}

// Every spot of the session gets its own saved times, so a later change on one of them (or a new
// "last used" time of the device) can never reach the others.
function freezeSpotTimes(log) {
  const timers = { ...log.timers };
  const ids = new Set([...(state.rods || []).map((r) => String(r.id)), ...Object.keys(timers)]);
  for (const id of ids) {
    const key = (state.rods || []).find((r) => String(r.id) === id)?.id ?? id;
    timers[key] = spotTimer({ ...log, timers }, key);
  }
  return { ...log, timers };
}

function clearedSpotTimer(tm) {
  return { ...tm, startTs: null, castId: null, landingAt: null };
}

function putTimer(log, spotId, tm, extra = {}) {
  return { ...log, ...extra, timers: { ...log.timers, [spotId]: tm } };
}

// The preset (seconds) of one spot - only this spot.
export function setSpotPreset(spotId, sec) {
  const preset = clampPresetSec(sec);
  const log = freezeSpotTimes(getSpotLog());
  rememberCdPref(preset, null);
  setSpotLog(putTimer(log, spotId, { ...spotTimer(log, spotId), preset }));
}

// One of the two quick times of THIS spot is changed. The other spots keep their times (v7.019;
// v7.014 had moved them along). A spot that is counting keeps its countdown unless it is the one
// running on the changed button - then it counts the new time, from the same start. The new time
// is also the starting point of spots added later (device preference).
export function setSpotQuickPreset(spotId, index, sec) {
  const s = clampPresetSec(sec);
  const log = freezeSpotTimes(getSpotLog());
  const tm = spotTimer(log, spotId);
  const presets = ownQuick(tm.presets);
  const oldSec = presets[index];
  if (index === 0 || index === 1) presets[index] = s;
  const followed = !tm.startTs || tm.preset === oldSec;
  saveQuickPreset(index, s);
  if (followed) rememberCdPref(s, null);
  setSpotLog(putTimer(log, spotId, { ...tm, presets, preset: followed ? s : tm.preset }));
}

// A cast on a spot: its own countdown starts. Nothing happens while this spot's cast is
// going on or being landed. Returns the id of the new cast, or null.
export function castSpot(spotId) {
  const log = getSpotLog();
  if (!state.rods.some((r) => r.id === spotId)) return null;
  const tm = spotTimer(log, spotId);
  if (tm.startTs || tm.landingAt) return null;
  ensureSessionStarted();
  const now = Date.now();
  const id = log.nextCast || 1;
  let casts = [...log.casts, { i: id, s: spotId, t: now, r: 0 }];
  if (casts.length > MAX_CASTS_KEPT) casts = casts.slice(-MAX_CASTS_KEPT);
  setSpotLog(putTimer(log, spotId, { ...tm, startTs: now, castId: id, landingAt: null }, { nextCast: id + 1, casts }));
  return id;
}

// "Извади": the countdown of the spot stops (frozen) while the catch is saved.
// Returns { castId, spot, duration } — whole seconds from the cast to this moment.
export function startSpotLanding(spotId) {
  const log = getSpotLog();
  const tm = spotTimer(log, spotId);
  if (!tm.startTs || tm.landingAt) return null;
  const now = Date.now();
  setSpotLog(putTimer(log, spotId, { ...tm, landingAt: now }));
  return { castId: tm.castId, spot: spotId, duration: Math.max(0, Math.floor((now - tm.startTs) / 1000)) };
}

// The save dialog was closed without saving: the cast goes on from where it was.
export function cancelSpotLanding(spotId) {
  const log = getSpotLog();
  const tm = spotTimer(log, spotId);
  if (!tm.landingAt) return;
  const frozen = Math.max(0, Date.now() - tm.landingAt);
  setSpotLog(putTimer(log, spotId, { ...tm, startTs: tm.startTs ? tm.startTs + frozen : tm.startTs, landingAt: null }));
}

// Same for every spot (a frozen countdown nobody is saving any more).
export function cancelAllSpotLandings() {
  const log = getSpotLog();
  const now = Date.now();
  const timers = {};
  let any = false;
  for (const [id, tm] of Object.entries(log.timers)) {
    if (tm && tm.landingAt) {
      const frozen = Math.max(0, now - tm.landingAt);
      timers[id] = { ...tm, startTs: tm.startTs ? tm.startTs + frozen : tm.startTs, landingAt: null };
      any = true;
    } else {
      timers[id] = tm;
    }
  }
  if (any) setSpotLog({ ...log, timers });
}

// The catch was saved: the cast of the spot is closed as a fish.
export function commitSpotFish(spotId, { weight, species, duration, scale } = {}) {
  const log = getSpotLog();
  const tm = spotTimer(log, spotId);
  if (!tm.castId) return;
  const w = Number(weight);
  const casts = log.casts.map((c) =>
    c.i === tm.castId ? { ...c, r: 1, w: w > 0 ? w : undefined, f: species || undefined, d: duration != null ? duration : undefined, sf: scale ? true : undefined } : c
  );
  if (w > 0 && !scale) bumpKeepnet(w);
  setSpotLog(putTimer(log, spotId, clearedSpotTimer(tm), { casts }));
  noteCastOut();
}

// "Празно": the cast of the spot ends without a fish.
export function markSpotEmpty(spotId) {
  const log = getSpotLog();
  const tm = spotTimer(log, spotId);
  if (!tm.castId) return;
  const casts = log.casts.map((c) => (c.i === tm.castId && c.r === 0 ? { ...c, r: 2 } : c));
  setSpotLog(putTimer(log, spotId, clearedSpotTimer(tm), { casts }));
  noteCastOut();
}

// Takes the cast in progress back (a wrong tap): it disappears from the log.
export function undoSpotCast(spotId) {
  const log = getSpotLog();
  const tm = spotTimer(log, spotId);
  if (!tm.castId || tm.landingAt) return;
  const casts = log.casts.filter((c) => !(c.i === tm.castId && c.r === 0));
  setSpotLog(putTimer(log, spotId, clearedSpotTimer(tm), { casts }));
}

// Brings the number of spots to n (1..MAX_SPOTS): new ones are added at the end, surplus
// ones are removed from the end (never a spot whose cast is in progress).
export function setSpotCount(n) {
  const count = Math.max(1, Math.min(MAX_SPOTS, Number(n) || 1));
  const log = getSpotLog();
  let rods = state.rods;
  while (rods.length < count) rods = insertRod(rods, true);
  const timers = { ...log.timers };
  while (rods.length > count) {
    const removed = rods[rods.length - 1];
    const tm = timers[removed.id];
    if (tm && (tm.startTs || tm.landingAt)) break;
    delete timers[removed.id];
    delete state.rodTimers[removed.id];
    rods = rods.slice(0, -1);
  }
  state.rods = rods;
  setSpotLog({ ...log, timers });
}

// --- Rod timers ---

function getOrCreateTimer(rodId) {
  if (!state.rodTimers[rodId]) {
    state.rodTimers[rodId] = {
      startTime: null,
      accumulated: 0,
      isRunning: false,
      reminderMinutes: null,
      beepDuration: 0.5,
      reminderStartTime: null,
      reminderTriggered: false,
    };
  }
  return state.rodTimers[rodId];
}

export function getRodTimerState(rodId) {
  const timer = state.rodTimers[rodId] || getOrCreateTimer(rodId);
  let elapsed = timer.accumulated;
  let reminderRemaining = 0;
  let reminderTriggered = false;

  if (timer.isRunning && timer.startTime) {
    const now = Date.now();
    elapsed += Math.floor((now - timer.startTime) / 1000);

    if (timer.reminderMinutes) {
      const reminderElapsed = Math.floor((now - timer.startTime) / 1000);
      reminderRemaining = Math.max(0, timer.reminderMinutes * 60 - reminderElapsed);
      reminderTriggered = reminderRemaining === 0;
    }
  }

  return {
    elapsed,
    isRunning: timer.isRunning,
    reminderMinutes: timer.reminderMinutes,
    beepDuration: timer.beepDuration ?? 0.5,
    reminderRemaining,
    reminderTriggered,
    reminderBeepsPlayed: timer.reminderTriggered || false,
  };
}

export function markReminderTriggered(rodId) {
  const timer = getOrCreateTimer(rodId);
  if (timer.reminderTriggered) return false;
  timer.reminderTriggered = true;
  persist(false);
  return true;
}

export function getRunningTimers() {
  return Object.keys(state.rodTimers)
    .map((rodId) => {
      const rodIdNum = parseInt(rodId);
      const timerState = state.rodTimers[rodId];
      if (!timerState.isRunning || !timerState.startTime) return null;
      const ts = getRodTimerState(rodIdNum);
      return ts ? { rodId: rodIdNum, ...ts } : null;
    })
    .filter(Boolean);
}

export function startRodTimer(rodId, reminderMinutes) {
  ensureSessionStarted();
  const timer = getOrCreateTimer(rodId);
  timer.isRunning = true;
  timer.startTime = Date.now();
  timer.reminderTriggered = false;
  if (reminderMinutes != null && reminderMinutes > 0) {
    timer.reminderMinutes = reminderMinutes;
  } else if (reminderMinutes === 0) {
    timer.reminderMinutes = null;
  }
  persist();
}

export function landRodFish(rodId) {
  // Stop timer, return elapsed, reset accumulated
  const timer = getOrCreateTimer(rodId);
  let elapsed = timer.accumulated;
  if (timer.isRunning && timer.startTime) {
    elapsed += Math.floor((Date.now() - timer.startTime) / 1000);
  }
  timer.isRunning = false;
  timer.startTime = null;
  timer.accumulated = 0;
  timer.reminderTriggered = false;
  timer.reminderStartTime = null;
  persist();
  noteCastOut();
  return elapsed;
}

export function cancelRodTimer(rodId) {
  const timer = getOrCreateTimer(rodId);
  const wasRunning = !!timer.isRunning;
  timer.isRunning = false;
  timer.startTime = null;
  timer.accumulated = 0;
  timer.reminderTriggered = false;
  timer.reminderStartTime = null;
  persist();
  if (wasRunning) noteCastOut();
}

export function setRodReminder(rodId, minutes) {
  const timer = getOrCreateTimer(rodId);
  if (!minutes || minutes <= 0) {
    timer.reminderMinutes = null;
    timer.reminderTriggered = false;
  } else {
    timer.reminderMinutes = minutes;
    timer.reminderTriggered = false;
  }
  persist();
}

export function setRodBeepDuration(rodId, duration) {
  const timer = getOrCreateTimer(rodId);
  timer.beepDuration = duration;
  persist();
}