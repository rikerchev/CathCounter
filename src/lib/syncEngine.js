// Sync engine: pushes local changes to Base44 and pulls remote updates
import { base44 } from "@/api/base44Client";
import {
  getAllCatches,
  saveCatchLocal,
  deleteCatchLocal,
  markCatchSynced,
  markCatchPushed,
  getPendingSync,
  removePendingSync,
  mergeRemoteCatches,
  getAllBait,
  saveBaitLocal,
  deleteBaitLocal,
  mergeRemoteBait,
  getAllRodCasts,
  getAllPendingPhotos,
  saveRodCastLocal,
  deleteRodCastLocal,
  mergeRemoteRodCasts
} from "@/lib/localDb";

let syncing = false;
let pendingReRun = false;
// v6.089 - a re-run that was dropped by a FULL sync (startup, "online", the button in the settings) must stay a full
// one; a dropped light one (after a save, after returning to the app) is light again
let pendingReRunFull = false;
// v6.089 - the last time the three lists (catches, bait, casts) were pulled from the server completely and without an error
let lastFullPullAt = 0;
let pullFailed = false;
// a light sync (after a save, on returning to the app) does not pull the lists again within this time
export const LIGHT_PULL_MIN_INTERVAL_MS = 3 * 60 * 1000;
let listeners = [];
let isOnline = navigator.onLine;

// Initialize online status listeners
if (typeof window !== "undefined") {
  // A flaky mobile connection can fire several "online" events in a quick
  // burst while it reconnects. Without debouncing, each one queued its own
  // full syncAll() right after the previous one finished, so the
  // "Синхронизиране..." pill could stay visible far longer than a single
  // sync actually takes, and the app felt stuck/slow.
  let onlineDebounceId = null;
  window.addEventListener("online", () => {
    isOnline = true;
    clearTimeout(onlineDebounceId);
    onlineDebounceId = setTimeout(() => syncAll(), 300);
  });
  window.addEventListener("offline", () => {
    isOnline = false;
    notifyListeners();
  });
}

export function onSyncChange(listener) {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter(l => l !== listener);
  };
}

function notifyListeners() {
  listeners.forEach(l => l({ isOnline, syncing }));
}

export function getOnlineStatus() {
  return isOnline;
}

export async function pullRemoteCatches() {
  try {
    const remoteCatches = await base44.entities.Catch.list("-created_date", 500);
    if (remoteCatches && remoteCatches.length > 0) {
      await mergeRemoteCatches(remoteCatches);
    }
    return remoteCatches || [];
  } catch (e) {
    pullFailed = true;
    console.error("pullRemoteCatches error:", e);
    return [];
  }
}

export async function pullRemoteBait() {
  try {
    const remoteBait = await base44.entities.Bait.list("-created_date", 500);
    if (remoteBait && remoteBait.length > 0) {
      await mergeRemoteBait(remoteBait);
    }
    return remoteBait || [];
  } catch (e) {
    pullFailed = true;
    console.error("pullRemoteBait error:", e);
    return [];
  }
}

export async function pushPendingCatches() {
  const localCatches = await getAllCatches();
  const unsynced = localCatches.filter(c => !c._synced);

  for (const catchItem of unsynced) {
    try {
      // Check if it's a local-only record (starts with "local_")
      const isLocal = String(catchItem.id).startsWith("local_");
      const { id, _synced, ...payload } = catchItem;

      if (isLocal) {
        // Create new record remotely
        const created = await base44.entities.Catch.create(payload);
        await markCatchSynced(catchItem.id, created.id, catchItem.updated_date);
      } else {
        // Update existing record
        await base44.entities.Catch.update(catchItem.id, payload);
        // v3.169 — was saveCatchLocal({ ...catchItem, _synced: true }): that wrote
        // the OLD snapshot back and wiped a photo_url linked in the meantime.
        await markCatchPushed(catchItem.id, catchItem.updated_date);
      }
    } catch (e) {
      // v3.124 — the server has no such catch any more (deleted from another
      // device, a database reset, ...). Pull never removes local rows that
      // vanished remotely, so the local copy stays; trying to UPDATE it again
      // on every sync could never succeed and just logged the same error
      // forever. Mark it as synced (it stays visible locally, exactly as
      // before the record was touched) instead of retrying a 404.
      const gone = !String(catchItem.id).startsWith("local_") && (e?.status === 404 || /not found/i.test(String(e?.message || e)));
      if (gone) {
        // v3.140 — the server has no such catch (deleted from another device, a
        // database reset, ...) but this device still has it and shows it in the
        // statistics: "All anglers" then differed between people. It is created
        // again on the server (a new id) so every device sees the same catches.
        try {
          const { id: _oldId, _synced: _s, _server_gone, _restore_failed, ...fresh } = catchItem;
          const created = await base44.entities.Catch.create(fresh);
          await markCatchSynced(catchItem.id, created.id, catchItem.updated_date);
          console.info(`Catch ${catchItem.id} was missing on the server — uploaded again.`);
        } catch {
          try {
            await markCatchPushed(catchItem.id, catchItem.updated_date, { _server_gone: true });
          } catch { /* ignore */ }
          console.warn(`Catch ${catchItem.id} no longer exists on the server — left as local-only.`);
        }
      } else {
        console.error(`Failed to sync catch ${catchItem.id}:`, e);
      }
    }
  }
}

// v3.178/v3.180 — a bait the server no longer has (deleted elsewhere, a database
// reset, ...) is created again (new id; nothing refers to a bait by id). If even
// that fails it stays local-only instead of being retried forever.
async function recreateBait(baitItem) {
  try {
    const { id: _oldId, _synced: _s, _server_gone, ...fresh } = baitItem;
    const created = await base44.entities.Bait.create(fresh);
    await saveBaitLocal({ ...fresh, id: created.id, _synced: true });
    await deleteBaitLocal(baitItem.id);
    console.info(`Bait ${baitItem.id} was missing on the server — uploaded again.`);
  } catch {
    try {
      await saveBaitLocal({ ...baitItem, _synced: true, _server_gone: true });
    } catch { /* ignore */ }
    console.warn(`Bait ${baitItem.id} no longer exists on the server — left as local-only.`);
  }
}

export async function pushPendingBait() {
  const localBait = await getAllBait();
  const unsynced = localBait.filter(b => !b._synced);
  if (unsynced.length === 0) return;

  // v3.180 — which bait does the server have? One cheap list request BEFORE any
  // update, so a bait that is gone is created again straight away instead of
  // first sending an UPDATE that can only answer 404 (a red error in the console).
  // At 500 rows the list may be cut off, so then nothing is concluded from it.
  let remoteIds = null;
  if (unsynced.some(b => !String(b.id).startsWith("local_"))) {
    try {
      const list = await base44.entities.Bait.list("-created_date", 500);
      if (Array.isArray(list) && list.length < 500) remoteIds = new Set(list.map(x => x.id));
    } catch {
      remoteIds = null; // no answer: fall back to the plain update below
    }
  }

  for (const baitItem of unsynced) {
    try {
      const isLocal = String(baitItem.id).startsWith("local_");
      const { id, _synced, ...payload } = baitItem;

      if (isLocal) {
        const created = await base44.entities.Bait.create(payload);
        await saveBaitLocal({ ...baitItem, id: created.id, _synced: true });
        await deleteBaitLocal(baitItem.id);
      } else if (remoteIds && !remoteIds.has(baitItem.id)) {
        await recreateBait(baitItem);
      } else {
        await base44.entities.Bait.update(baitItem.id, payload);
        await saveBaitLocal({ ...baitItem, _synced: true });
      }
    } catch (e) {
      // the list could be stale (deleted in between): same handling for a 404
      const gone = !String(baitItem.id).startsWith("local_") && (e?.status === 404 || /not found/i.test(String(e?.message || e)));
      if (gone) await recreateBait(baitItem);
      else console.error(`Failed to sync bait ${baitItem.id}:`, e);
    }
  }
}

// v3.108 — one row per press of "Старт" (see rodCastRepository.js). A cast
// is never edited after creation and never deleted by the user, so unlike
// pushPendingCatches/pushPendingBait this never needs the "update existing
// record" branch — every unsynced row is always a brand-new local_ one.
// Pulled with the server's own hard cap (1000, see entities.ts) rather than
// the 500 catches/bait use: casts accumulate far faster than catches (many
// per catch, often several per minute), so the usual window undercounts
// sooner.
export async function pullRemoteRodCasts() {
  try {
    const remoteCasts = await base44.entities.RodCast.list("-created_date", 1000);
    if (remoteCasts && remoteCasts.length > 0) {
      await mergeRemoteRodCasts(remoteCasts);
    }
    return remoteCasts || [];
  } catch (e) {
    pullFailed = true;
    console.error("pullRemoteRodCasts error:", e);
    return [];
  }
}

// v3.125 — casts are synced like photos, NOT after every press or catch:
//  - when the connection comes back / the app is reopened (syncAll(), which
//    the "online" event, startup and refocus already trigger);
//  - when the user opens a page that shows cast statistics while online
//    (syncRodCasts() below, called from Sessions.jsx).
// v3.111 skipped the push for as long as a session was active, so a session
// that was never explicitly closed — or one viewed on another device — kept
// its casts only on the phone and the counts came out too low. Pending casts
// go out together in batched bulk-create requests (never one per press); the
// quick pushOnly() after a catch save deliberately leaves them alone.
let pushingCasts = false;
const CAST_BATCH = 50;

// v3.181 — is anything of this device's data still waiting to be uploaded?
// (catches, bait, casts, deletions, photos not uploaded yet). The cross-device
// "session closed" signal is only sent once this is false (see sessionStore.js).
export async function hasUnsyncedData() {
  const [catches, bait, casts, ops, photos] = await Promise.all([
    getAllCatches(),
    getAllBait(),
    getAllRodCasts(),
    getPendingSync(),
    getAllPendingPhotos().catch(() => []),
  ]);
  return (
    catches.some((c) => !c._synced) ||
    bait.some((b) => !b._synced) ||
    casts.some((c) => !c._synced) ||
    ops.length > 0 ||
    photos.some((p) => !p.cloud_url)
  );
}

export async function pushPendingRodCasts() {
  if (pushingCasts || !isOnline) return;
  pushingCasts = true;
  try {
    const localCasts = await getAllRodCasts();
    const unsynced = localCasts
      .filter(c => !c._synced)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    for (let i = 0; i < unsynced.length; i += CAST_BATCH) {
      const batch = unsynced.slice(i, i + CAST_BATCH);
      const payloads = batch.map(({ id, _synced, ...payload }) => payload);
      let created = null;
      try {
        created = await base44.entities.RodCast.bulkCreate(payloads);
        if (!Array.isArray(created) || created.length !== batch.length) created = null;
      } catch (e) {
        console.error("Failed to bulk-sync casts, retrying one by one:", e);
      }
      if (created) {
        for (let k = 0; k < batch.length; k++) {
          await saveRodCastLocal({ ...batch[k], id: created[k].id, _synced: true });
          await deleteRodCastLocal(batch[k].id);
        }
        continue;
      }
      // Fallback: one at a time, so one bad row can't block the rest.
      for (const castItem of batch) {
        try {
          const { id, _synced, ...payload } = castItem;
          const one = await base44.entities.RodCast.create(payload);
          await saveRodCastLocal({ ...castItem, id: one.id, _synced: true });
          await deleteRodCastLocal(castItem.id);
        } catch (e) {
          console.error(`Failed to sync cast ${castItem.id}:`, e);
        }
      }
    }
  } finally {
    pushingCasts = false;
  }
}

// v3.125 — push pending casts and pull the other devices' casts, on demand
// (opening Sessions while online). Independent of the main sync lock: it only
// touches the rod-cast store. Resolves to true when casts changed hands.
let castSyncRunning = false;
export async function syncRodCasts() {
  if (!isOnline || castSyncRunning) return false;
  castSyncRunning = true;
  try {
    await pushPendingRodCasts();
    await pullRemoteRodCasts();
    return true;
  } catch (e) {
    console.error("syncRodCasts error:", e);
    return false;
  } finally {
    castSyncRunning = false;
  }
}

export async function pushPendingDeletions() {
  const pending = await getPendingSync();
  for (const op of pending) {
    try {
      if (op.type === "delete_catch") {
        if (!String(op.entityId).startsWith("local_")) {
          await base44.entities.Catch.delete(op.entityId);
        }
        await removePendingSync(op.id);
      } else if (op.type === "delete_bait") {
        if (!String(op.entityId).startsWith("local_")) {
          await base44.entities.Bait.delete(op.entityId);
        }
        await removePendingSync(op.id);
      }
    } catch (e) {
      console.error(`Failed to sync deletion ${op.entityId}:`, e);
    }
  }
}

// Push-only sync: fast, used after local saves so the UI doesn't wait for a full pull
export async function pushOnly() {
  if (syncing || !isOnline) {
    pendingReRun = true;
    return;
  }
  syncing = true;
  notifyListeners();
  try {
    await pushPendingCatches();
    await pushPendingBait();
    await pushPendingDeletions();
  } catch (e) {
    console.error("pushOnly error:", e);
  } finally {
    syncing = false;
    notifyListeners();
    if (pendingReRun) {
      pendingReRun = false;
      const full = pendingReRunFull;
      pendingReRunFull = false;
      // v3.79 — escalate the retry to a full syncAll() (was pushOnly()).
      // pushOnly() only pushes catches/bait/deletions; it never uploads
      // pending photos. A pushOnly() call that got deferred here because
      // another sync was already running, or the connection blipped offline
      // for a moment, used to only ever get a pushOnly() retry — so a photo
      // sitting in the pending-photo queue at that exact moment could go
      // uncovered by every retry this app ever runs, unless something else
      // (another catch save, a genuine "online" transition) happened to
      // trigger a real syncAll() later. Retrying with the full syncAll()
      // closes that gap: whatever was missed, including photos, gets a real
      // second chance. (v6.089 - the retry pushes and uploads the photos, but pulls the lists only when a full sync was dropped.)
      syncAll({ light: !full });
    }
  }
}

// v3.140 — catches this device still has (and counts in the statistics) but the
// server does not: upload them again. Runs after a successful full pull only,
// i.e. the server list is complete (under the 500 limit) and not empty.
const RESTORE_RETRY_MS = 24 * 60 * 60 * 1000;
async function restoreMissingCatches(remote) {
  try {
    if (!Array.isArray(remote) || remote.length === 0 || remote.length >= 500) return;
    const remoteIds = new Set(remote.map((r) => r.id));
    let userId = "";
    try { userId = localStorage.getItem("catchcount_last_local_user_id") || ""; } catch { /* ignore */ }
    const now = Date.now();
    const missing = (await getAllCatches())
      .filter((c) =>
        c._synced &&
        !String(c.id).startsWith("local_") &&
        !remoteIds.has(c.id) &&
        (!userId || !c.created_by_id || c.created_by_id === userId) &&
        !(c._restore_failed && now - c._restore_failed < RESTORE_RETRY_MS))
      .slice(0, 25);
    for (const c of missing) {
      try {
        const { id, _synced, _server_gone, _restore_failed, ...payload } = c;
        const created = await base44.entities.Catch.create(payload);
        await markCatchSynced(c.id, created.id, c.updated_date);
      } catch (e) {
        try { await saveCatchLocal({ ...c, _restore_failed: now }); } catch { /* ignore */ }
        console.warn(`Catch ${c.id} could not be uploaded again:`, e?.message || e);
      }
    }
  } catch (e) {
    console.error("restoreMissingCatches error:", e);
  }
}

// v6.089 - syncAll({ light: true }): the same push of what is waiting and the same photos, but the three lists are not
// pulled again when they were pulled completely less than LIGHT_PULL_MIN_INTERVAL_MS ago. Used after a save and when the
// app is brought back to the front (every switch between apps used to pull up to 500 + 500 + 1000 rows). A full sync
// (startup, the connection is back, the button in the settings) always pulls.
export async function syncAll(opts) {
  const light = !!(opts && opts.light);
  if (syncing || !isOnline) {
    // v3.79 — previously this just silently returned with no retry at all,
    // unlike pushOnly() just above. A syncAll() call that lost this race
    // (called while another sync was still running, or right as the
    // connection was still registering as offline) used to vanish
    // completely — the pending photo(s) it would have uploaded then had to
    // wait for some unrelated future trigger (another catch save, or a
    // fresh "online" event) to ever get another chance. Now it leaves the
    // same breadcrumb pushOnly() already did, so the sync that's currently
    // running (or the next one that actually goes through) picks it back up
    // instead of dropping it.
    pendingReRun = true;
    if (!light) pendingReRunFull = true;
    return;
  }
  syncing = true;
  notifyListeners();

  try {
    // 1. Push local changes first — these touch independent local stores, so
    // run them in parallel instead of one after another. On a slow/mobile
    // connection this alone can cut the visible "Синхронизиране..." time
    // roughly in half to a third.
    await Promise.all([
      pushPendingCatches(),
      pushPendingBait(),
      pushPendingRodCasts(),
      pushPendingDeletions(),
    ]);

    // 2. Upload pending photos (sets photo_url on local catches, marks them unsynced)
    try {
      const { uploadAllPendingPhotos, syncUnlinkedPhotos } = await import("@/lib/pendingPhotos");
      await syncUnlinkedPhotos();
      await uploadAllPendingPhotos({ push: false });
    } catch (e) {
      console.error("pushPendingPhotos error:", e);
    }

    // 2b. Push catches that got photo_url from photo uploads (pushOnly was blocked by syncing flag)
    await pushPendingCatches();

    // 3. Pull remote updates — also independent, also parallel
    let remoteCatchList = null;
    if (light && lastFullPullAt && Date.now() - lastFullPullAt < LIGHT_PULL_MIN_INTERVAL_MS) {
      // v6.089 - pulled a moment ago: nothing to read again (a catch of another device is seen at the next full sync / after 3 minutes)
    } else {
      pullFailed = false;
      [remoteCatchList] = await Promise.all([
        pullRemoteCatches(),
        pullRemoteBait(),
        pullRemoteRodCasts(),
      ]);
      // a failed pull is not counted, so the next sync tries again
      lastFullPullAt = pullFailed ? 0 : Date.now();
    }
    // v3.140 — put back what only this device still has (needs the complete list of the server: skipped when it was not pulled)
    await restoreMissingCatches(remoteCatchList);
    // v3.169 — the pull may have flagged catches whose photo link the server
    // lacks (see mergeRemoteCatches): send them now, not at the next sync.
    await pushPendingCatches();
    // v3.148 — tell the open page the local store may have changed: the pages
    // read IndexedDB once when they open, i.e. often BEFORE this background
    // sync (6 s after start, on every focus) had delivered the newest data,
    // and stayed stale until a manual refresh. See hooks/useSyncVersion.js.
    try {
      window.dispatchEvent(new Event("catchcount:data-synced"));
    } catch { /* ignore */ }
  } catch (e) {
    console.error("syncAll error:", e);
  } finally {
    syncing = false;
    notifyListeners();
    if (pendingReRun) {
      pendingReRun = false;
      const full = pendingReRunFull;
      pendingReRunFull = false;
      // v3.79 — was pushOnly(); see the note on pushOnly()'s own retry above.
      // A syncAll() that gets superseded here also needs the retry to be a
      // real syncAll(), not a lighter pushOnly() that skips photos.
      syncAll({ light: !full });
    } else {
      resolveLocationNamesInBackground();
      // v3.181 — a session closed here (or offline) can tell the other devices
      // now that everything has been uploaded
      import("@/lib/sessionStore")
        .then((m) => m.finalizePendingClose(true))
        .catch(() => {});
    }
  }
}

// v3.119/v3.120/v3.123 — catches logged offline carry only their coordinates
// as the location text, and none carries a water body name until it has been
// looked up. Done AFTER the sync has finished and never awaited by it: the
// lookups are slow, third-party (Nominatim / Overpass) and can fail, and in
// v3.120-v3.122 they ran inside syncAll() so a slow or failing lookup kept
// the "Синхронизиране..." pill up and held every other sync back. Any catch
// that gets a name is marked unsynced by locationNames.js, and pushed here.
function resolveLocationNamesInBackground() {
  if (!isOnline) return;
  import("@/lib/locationNames")
    .then(({ resolvePendingLocationNames }) => resolvePendingLocationNames())
    .then((updated) => { if (updated > 0) pushOnly(); })
    .catch((e) => console.error("resolvePendingLocationNames error:", e));
}

// v3.79 — safety net for the case the "online" event alone doesn't cover:
// the app was closed or fully backgrounded (screen off/locked) while
// offline, connectivity came back while nothing was there to react to it,
// and the user then reopens/refocuses the app already "online" — so no
// online→offline→online transition ever fires within this page's
// lifetime for the existing listeners below to catch. Mirrors the
// visibilitychange+focus pattern already used elsewhere in this app (see
// useRodTimerMonitor.js, NotificationsBell.jsx) rather than inventing a new
// one. Throttled so flipping between apps/tabs repeatedly doesn't fire a
// real network sync every single time.
const MIN_VISIBILITY_SYNC_INTERVAL_MS = 15000;
let lastVisibilitySyncAt = 0;

if (typeof window !== "undefined") {
  const onVisibilityOrFocus = () => {
    if (document.hidden || !isOnline) return;
    const now = Date.now();
    if (now - lastVisibilitySyncAt < MIN_VISIBILITY_SYNC_INTERVAL_MS) return;
    lastVisibilitySyncAt = now;
    // v6.089 - light: pushes what is waiting, the lists are pulled again only after 3 minutes
    syncAll({ light: true });
  };
  document.addEventListener("visibilitychange", onVisibilityOrFocus);
  window.addEventListener("focus", onVisibilityOrFocus);
}

// Auto-sync on startup if online
export function initSync() {
  if (isOnline) {
    // v2.69 — was 2000ms. This is the heaviest of the background fetches
    // (Catch/Bait, up to 500 rows each) and used to land right on top of
    // every page's own primary fetch plus NotificationsBell's and the ad
    // banner's, all competing for the single DB connection a serverless
    // instance holds (`max: 1`, see server/db.ts). That burst was enough to
    // push some requests — Catch and Bait included — past the client's 12s
    // timeout even though the server would have answered given more time.
    // Pushed later, after those (now also staggered — see
    // NotificationsBell.jsx and useEligibleAds.js) have had a chance to
    // finish first.
    setTimeout(() => syncAll(), 6000);
  }
}