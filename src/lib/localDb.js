// IndexedDB wrapper for local-first catch storage
// v4.035 — in demo mode an in-memory database is used instead (nothing is saved).
import { isDemoMode } from "@/lib/demo/demoMode";
import { createMemoryDb } from "@/lib/demo/memoryIdb";
import { getDemoSeed } from "@/lib/demo/demoData";
const DB_NAME = "catchcount_db";
const DB_VERSION = 3;
const CATCHES_STORE = "catches";
const PENDING_SYNC_STORE = "pending_sync";
const BAIT_STORE = "bait";
const PENDING_PHOTOS_STORE = "pending_photos";
// v3.108 — one row per press of "Старт" (see rodCastRepository.js).
const ROD_CASTS_STORE = "rod_casts";

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  if (isDemoMode()) {
    const seed = getDemoSeed();
    dbPromise = Promise.resolve(createMemoryDb({ catches: seed.catches, bait: seed.baits, rod_casts: seed.casts }));
    return dbPromise;
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(CATCHES_STORE)) {
        const store = db.createObjectStore(CATCHES_STORE, { keyPath: "id" });
        store.createIndex("created_date", "created_date");
      }
      if (!db.objectStoreNames.contains(PENDING_SYNC_STORE)) {
        db.createObjectStore(PENDING_SYNC_STORE, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(BAIT_STORE)) {
        db.createObjectStore(BAIT_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(PENDING_PHOTOS_STORE)) {
        const photoStore = db.createObjectStore(PENDING_PHOTOS_STORE, { keyPath: "id" });
        photoStore.createIndex("catch_id", "catch_id");
      }
      if (!db.objectStoreNames.contains(ROD_CASTS_STORE)) {
        db.createObjectStore(ROD_CASTS_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function tx(storeName, mode) {
  const db = await openDB();
  return db.transaction(storeName, mode).objectStore(storeName);
}

export async function getAllCatches() {
  const store = await tx(CATCHES_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function getCatch(id) {
  const store = await tx(CATCHES_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveCatchLocal(catchItem) {
  const store = await tx(CATCHES_STORE, "readwrite");
  const record = {
    ...catchItem,
    id: catchItem.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    created_date: catchItem.created_date || new Date().toISOString(),
    updated_date: new Date().toISOString(),
    _synced: catchItem._synced || false
  };
  return new Promise((resolve, reject) => {
    const request = store.put(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteCatchLocal(id) {
  const store = await tx(CATCHES_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// v7.041 — a bait / rod / groundbait that belongs to ANOTHER account is never shown. Until now the server gave an
// administrator every user's items, and the sync copied them into the administrator's local database. The server
// is fixed; this removes what is already copied: an item with a known owner (created_by_id) that is not the user who is
// signed in on this device is hidden and deleted from the local store. Items without an owner (made here, not
// synced yet) are the user's own.
const LAST_USER_KEY = "catchcount_last_local_user_id"; // set by AuthContext.guardLocalDataForUser
function localUserId() {
  try { return localStorage.getItem(LAST_USER_KEY) || null; } catch { return null; }
}
export function isForeignBait(item, userId) {
  return !!userId && !!item && !!item.created_by_id && String(item.created_by_id) !== String(userId);
}
async function purgeBaitIds(ids) {
  try {
    const store = await tx(BAIT_STORE, "readwrite");
    ids.forEach((id) => store.delete(id));
  } catch { /* the next read tries again */ }
}

export async function getAllBait() {
  const store = await tx(BAIT_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const all = request.result || [];
      const uid = isDemoMode() ? null : localUserId();
      const foreign = all.filter((b) => isForeignBait(b, uid));
      if (foreign.length === 0) return resolve(all);
      purgeBaitIds(foreign.map((b) => b.id));
      resolve(all.filter((b) => !isForeignBait(b, uid)));
    };
    request.onerror = () => reject(request.error);
  });
}

export async function saveBaitLocal(baitItem) {
  const store = await tx(BAIT_STORE, "readwrite");
  const record = {
    ...baitItem,
    id: baitItem.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    created_date: baitItem.created_date || new Date().toISOString(),
    updated_date: new Date().toISOString(),
    _synced: baitItem._synced || false
  };
  return new Promise((resolve, reject) => {
    const request = store.put(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteBaitLocal(id) {
  const store = await tx(BAIT_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// v3.108 — rod casts (see rodCastRepository.js): pure append-only events,
// never edited after creation, so unlike catches/bait there is no "update"
// path here — just create, list, and merge-in-what's-missing from the
// server.
export async function getAllRodCasts() {
  const store = await tx(ROD_CASTS_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function saveRodCastLocal(castItem) {
  const store = await tx(ROD_CASTS_STORE, "readwrite");
  const record = {
    ...castItem,
    id: castItem.id || `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    date: castItem.date || new Date().toISOString(),
    _synced: castItem._synced || false
  };
  return new Promise((resolve, reject) => {
    const request = store.put(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteRodCastLocal(id) {
  const store = await tx(ROD_CASTS_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

// Only adds casts missing locally — a cast is never edited after creation,
// so (unlike mergeRemoteCatches/mergeRemoteBait) there is nothing to
// reconcile for one that's already here.
export async function mergeRemoteRodCasts(items) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ROD_CASTS_STORE, "readwrite");
    const store = tx.objectStore(ROD_CASTS_STORE);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existingIds = new Set((getAllReq.result || []).map((c) => c.id));
      items.forEach((item) => {
        if (!existingIds.has(item.id)) {
          store.put({ ...item, _synced: true });
        }
      });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addPendingSync(operation) {
  const store = await tx(PENDING_SYNC_STORE, "readwrite");
  const record = {
    ...operation,
    created_date: new Date().toISOString()
  };
  return new Promise((resolve, reject) => {
    const request = store.add(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(request.error);
  });
}

export async function getPendingSync() {
  const store = await tx(PENDING_SYNC_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function removePendingSync(id) {
  const store = await tx(PENDING_SYNC_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function markCatchSynced(localId, remoteId, originalUpdatedDate) {
  const store = await tx(CATCHES_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const getReq = store.get(localId);
    getReq.onsuccess = () => {
      const record = getReq.result;
      if (!record) return resolve(null);
      // If the record was modified since we read it (e.g. photo_url added),
      // keep _synced=false so the update gets pushed to the server
      const wasModified = originalUpdatedDate && record.updated_date !== originalUpdatedDate;
      record.id = remoteId;
      record._synced = wasModified ? false : true;
      record.updated_date = new Date().toISOString();
      store.delete(localId);
      const putReq = store.put(record);
      putReq.onsuccess = async () => {
        // Re-link any pending photos that still reference the old local ID.
        // v3.81 — this used to fire the re-link's IndexedDB request and call
        // resolve(record) right after, without waiting for it to actually
        // land. pushPendingCatches() (syncEngine.js) awaits this function
        // per catch and then moves straight on to uploading pending photos
        // — so on a fast device/connection, a photo whose catch had just
        // been renamed from local_xxx to its real ID could still get
        // uploaded while its own record still pointed at the old local_xxx
        // catch_id: updateCatchPhoto() would then find nothing to attach it
        // to (the old ID no longer exists in the catches store) and
        // silently do nothing, while uploadPendingPhoto() removed the
        // pending record anyway since the cloud upload itself had
        // succeeded — the photo ended up uploaded to storage but never
        // linked to any catch, invisible in the app, with the pending queue
        // already showing zero. This is the mechanism behind the 27.09
        // session's missing photos. Now this genuinely awaits the re-link
        // transaction's completion (via its oncomplete event, which only
        // fires once every put() inside it has committed) before resolving,
        // so no photo upload started from this path can ever read a stale
        // catch_id again. See pendingPhotos.js's uploadPendingPhoto() for a
        // second, independent safety net covering any other path that could
        // still leave catch_id stale.
        try {
          const db = await openDB();
          await new Promise((res, rej) => {
            const relinkTx = db.transaction(PENDING_PHOTOS_STORE, "readwrite");
            const photoStore = relinkTx.objectStore(PENDING_PHOTOS_STORE);
            const photoGetAll = photoStore.getAll();
            photoGetAll.onsuccess = () => {
              const photos = photoGetAll.result || [];
              for (const p of photos) {
                if (p.catch_id === localId) {
                  p.catch_id = remoteId;
                  photoStore.put(p);
                }
              }
            };
            photoGetAll.onerror = () => rej(photoGetAll.error);
            relinkTx.oncomplete = () => res();
            relinkTx.onerror = () => rej(relinkTx.error);
          });
        } catch (e) {
          console.error("Failed to re-link pending photos after sync:", e);
        }
        resolve(record);
      };
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function addPendingPhoto(item) {
  const store = await tx(PENDING_PHOTOS_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.put(item);
    request.onsuccess = () => resolve(item);
    request.onerror = () => reject(request.error);
  });
}

export async function getPendingPhoto(id) {
  const store = await tx(PENDING_PHOTOS_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getPendingPhotosByCatch(catchId) {
  const store = await tx(PENDING_PHOTOS_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve((request.result || []).filter(p => p.catch_id === catchId));
    request.onerror = () => reject(request.error);
  });
}

export async function getAllPendingPhotos() {
  const store = await tx(PENDING_PHOTOS_STORE, "readonly");
  return new Promise((resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function removePendingPhoto(id) {
  const store = await tx(PENDING_PHOTOS_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function updatePendingPhoto(id, fields) {
  const store = await tx(PENDING_PHOTOS_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const record = getReq.result;
      if (!record) return resolve(null);
      Object.assign(record, fields);
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve(record);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

// v3.169 — marks a catch as pushed ONLY if it has not been changed locally since
// the snapshot that was sent (compared by updated_date). pushPendingCatches()
// used to write its stale snapshot back with _synced:true after an UPDATE; if a
// photo got linked to the catch (photo_url) while that request was in flight,
// that write erased the link locally and told the sync it was done, so the
// server never learned about the photo (it stayed in catch_photos with nothing
// pointing at it: "несвързана снимка" in the global backup).
export async function markCatchPushed(id, originalUpdatedDate, extra = {}) {
  const store = await tx(CATCHES_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const record = getReq.result;
      if (!record) return resolve(false);
      if (originalUpdatedDate && record.updated_date !== originalUpdatedDate) return resolve(false);
      const putReq = store.put({ ...record, ...extra, _synced: true });
      putReq.onsuccess = () => resolve(true);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

// v3.169 — catch ids whose photo link was already re-sent in this page's
// lifetime (see mergeRemoteCatches), so a server that keeps ignoring it cannot
// cause an update on every single sync.
const photoRelinkTried = new Set();

export async function replaceAllCatches(items) {
  const store = await tx(CATCHES_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const clearReq = store.clear();
    clearReq.onsuccess = () => {
      const promises = items.map(item => {
        return new Promise((res, rej) => {
          const putReq = store.put({ ...item, _synced: true });
          putReq.onsuccess = () => res();
          putReq.onerror = () => rej(putReq.error);
        });
      });
      Promise.all(promises).then(resolve).catch(reject);
    };
    clearReq.onerror = () => reject(clearReq.error);
  });
}

export async function mergeRemoteCatches(items) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(CATCHES_STORE, "readwrite");
    const store = tx.objectStore(CATCHES_STORE);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existing = {};
      (getAllReq.result || []).forEach((c) => { existing[c.id] = c; });
      items.forEach(item => {
        const local = existing[item.id];
        if (!local) {
          store.put({ ...item, _synced: true });
        } else if (local._synced) {
          // Preserve local photo_url if remote doesn't have one
          const merged = { ...item, _synced: true };
          if (local.photo_url && !merged.photo_url) {
            merged.photo_url = local.photo_url;
            // v3.169 — the server's copy has NO photo although this device
            // has one: the link never reached the server (see markCatchPushed).
            // Mark the catch as changed so the next push sends it — otherwise
            // the photo stays "unlinked" in the database/global backup forever.
            if (!String(local.id).startsWith("local_") && !photoRelinkTried.has(local.id)) {
              photoRelinkTried.add(local.id);
              merged._synced = false;
            }
          }
          store.put(merged);
        }
      });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function mergeRemoteBait(items) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BAIT_STORE, "readwrite");
    const store = tx.objectStore(BAIT_STORE);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const existing = {};
      (getAllReq.result || []).forEach((b) => { existing[b.id] = b; });
      items.forEach(item => {
        const local = existing[item.id];
        if (!local) {
          store.put({ ...item, _synced: true });
        } else if (local._synced) {
          store.put({ ...item, _synced: true });
        }
      });
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// v3.27 — wipes every local-first store (catches, bait, pending sync
// operations, pending photos). This IndexedDB database is keyed only by
// browser (DB_NAME above is a single fixed name, not scoped per account),
// so on a shared device where more than one CatchCount account logs in over
// time, whatever the PREVIOUS account synced here would otherwise sit
// around and get shown to the NEXT account too — merge helpers like
// mergeRemoteBait/mergeRemoteCatches only ever add/update entries from the
// server's response, they never remove a local one that belongs to someone
// else. Called from AuthContext.jsx whenever the signed-in user's id
// differs from the last one seen on this device, and on logout, so no
// account's local data survives into another account's session here.
export async function clearAllLocalData() {
  const db = await openDB();
  const storeNames = [CATCHES_STORE, PENDING_SYNC_STORE, BAIT_STORE, PENDING_PHOTOS_STORE, ROD_CASTS_STORE];
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeNames, "readwrite");
    storeNames.forEach((name) => transaction.objectStore(name).clear());
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function replaceAllBait(items) {
  const store = await tx(BAIT_STORE, "readwrite");
  return new Promise((resolve, reject) => {
    const clearReq = store.clear();
    clearReq.onsuccess = () => {
      const promises = items.map(item => {
        return new Promise((res, rej) => {
          const putReq = store.put({ ...item, _synced: true });
          putReq.onsuccess = () => res();
          putReq.onerror = () => rej(putReq.error);
        });
      });
      Promise.all(promises).then(resolve).catch(reject);
    };
    clearReq.onerror = () => reject(clearReq.error);
  });
}