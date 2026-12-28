// v6.003 — writes the live catch of Competition mode to the registration it is linked to
// (see src/lib/competitionLink.js). The logic is here with its dependencies handed in, so it can be tested;
// hooks/useCompetitionLiveSync.js runs it.
import { fipsRestricted } from "./fipsDevice";
import { computeLiveCatch, computeOwnCatch, sessionKey, liveSig, buildLiveJson, mergeLiveJson, refreshLink, parseRaceTimes, parsePause, parseNotice, parseLiveCatch } from "./competitionLink";
import { computeStanding } from "./competitionLive";
import { flushAcks, pendingAcks, adoptServerAcks } from "./eventAck";
import { parseMsgs, msgsFor, flushOut, pendingOut, outForLink } from "./compInbox";

// v6.010 — NO FISH MAY BE MISSING from the overall ranking: every change of the live catch is first written to a
// small outbox in the device (it survives a closed session, a closed app and no signal) and is sent until the
// server has confirmed it. The value sent is the whole catch (not a difference), so a repeated or late send can
// never double-count and a lost one is made good by the next.
const OUTBOX_KEY = "cc_live_outbox_v1";
const KEEP_SENT_MS = 3 * 24 * 3600 * 1000;

function storageOf(deps) {
  return deps.storage || (typeof localStorage !== "undefined" ? localStorage : null);
}
function readOutbox(deps) {
  try {
    const st = storageOf(deps);
    const raw = st ? JSON.parse(st.getItem(OUTBOX_KEY) || "{}") : {};
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}
function writeOutbox(deps, box) {
  try {
    const st = storageOf(deps);
    if (!st) return;
    const keys = Object.keys(box);
    if (keys.length === 0) st.removeItem(OUTBOX_KEY);
    else st.setItem(OUTBOX_KEY, JSON.stringify(box));
  } catch {
    // ignore
  }
}

// notes the live catch of the linked session in the outbox (called at every change of the session)
export function captureOutbox(deps) {
  const comp = deps.store.getCompetition();
  const link = comp && comp.link;
  if (!comp || !comp.enabled || !link || link.invalid) return;
  const live = computeLiveCatch(comp);
  const sig = liveSig(live);
  const box = readOutbox(deps);
  // one entry per session and registration: two sessions on the same registration never replace each other's fish
  const key = `${link.regId}|${sessionKey(comp)}`;
  const cur = box[key];
  if (cur && cur.sig === sig) return;
  // never lower what was already noted for this registration (a fish can not be taken back)
  if (cur && Number(cur.fish) > live.fish) return;
  const now = deps.now ? deps.now() : Date.now();
  box[key] = { regId: link.regId, sig, fish: live.fish, json: buildLiveJson(comp, now), sid: sessionKey(comp), own: computeOwnCatch(comp), sentSig: cur ? cur.sentSig || "" : "", at: now };
  writeOutbox(deps, box);
}

// v6.118 - the organizer / the administrator deleted the catch of this registration (the live catch on the server carries the time "clr"): this
// session forgets the fish it had landed up to then and starts from zero, and what waited in the outbox (older than the deletion) is dropped.
// Returns true when something was adopted.
export function adoptLiveClear(deps, row) {
  const link = deps.store.getCompetition().link;
  if (!link || !row || row.id !== link.regId) return false;
  const live = parseLiveCatch(row.live_catch);
  const clr = live && live.clr ? live.clr : 0;
  if (!clr || clr <= (Number(link.clrSeen) || 0)) return false;
  if (!deps.store.applyLiveClear) return false;
  deps.store.applyLiveClear(clr);
  const box = readOutbox(deps);
  let changed = false;
  for (const k of Object.keys(box)) {
    if (box[k] && (box[k].regId || k.split("|")[0]) === link.regId) { delete box[k]; changed = true; }
  }
  if (changed) writeOutbox(deps, box);
  captureOutbox(deps);
  return true;
}

// is anything waiting for the server?
export function hasPending(deps) {
  const box = readOutbox(deps);
  return Object.values(box).some((e) => e && !e.dead && e.sentSig !== e.sig);
}

// sends what is waiting. Returns "none", "ok", "offline", "invalid" or "error" (for the linked registration if
// there is one, else the worst of the others)
export async function flushOutbox(deps) {
  const { store, api } = deps;
  let box = readOutbox(deps);
  let result = "none";
  const rank = { none: 0, ok: 1, error: 2, offline: 3, invalid: 4 };
  const note = (r) => { if (rank[r] > rank[result]) result = r; };
  for (const key of Object.keys(box)) {
    const e = box[key];
    if (!e || e.dead || e.sentSig === e.sig) continue;
    const regId = e.regId || key.split("|")[0];
    const link = store.getCompetition().link;
    const mine = !!link && link.regId === regId;
    try {
      // the parts of the other sessions are taken from the server now, so nothing they sent is overwritten
      let json = e.json;
      if (e.own && e.sid) {
        const cur0 = await api.get(regId);
        // v6.118 - the catch was deleted by the organizer meanwhile: start from zero (the outbox is rebuilt), do not write the old fish back
        if (mine && adoptLiveClear(deps, cur0)) continue;
        json = mergeLiveJson(cur0 && cur0.live_catch, e.sid, e.own, deps.now ? deps.now() : Date.now());
      }
      const row = await api.update(regId, { live_catch: json });
      box = readOutbox(deps);
      // what was sent is noted; a newer one (a fish landed meanwhile) stays waiting because its sig differs
      if (box[key]) box[key].sentSig = e.sig;
      writeOutbox(deps, box);
      const cur = store.getCompetition().link;
      if (cur && cur.regId === regId) {
        // the answer is the registration: it also brings the sector / box / status as they are now
        const fresh = row && row.id === regId ? refreshLink(cur, row) : null;
        store.patchCompetitionLink({ ...(fresh || {}), syncedSig: e.sig, syncedAt: deps.now ? deps.now() : Date.now(), error: "" });
      }
      note("ok");
    } catch (err) {
      const status = err && err.status;
      if (status === 404 || status === 403) {
        // the registration was removed, or it was given to somebody else: nothing more can be written to it
        box = readOutbox(deps);
        if (box[key]) box[key].dead = true;
        writeOutbox(deps, box);
        if (mine) store.patchCompetitionLink({ invalid: true, error: String((err && err.message) || status) });
        note("invalid");
      } else if (!status) {
        note("offline");
      } else {
        if (mine) store.patchCompetitionLink({ error: String((err && err.message) || status) });
        note("error");
      }
    }
  }
  // old confirmed / dead entries go away
  box = readOutbox(deps);
  const now = deps.now ? deps.now() : Date.now();
  let changed = false;
  for (const k of Object.keys(box)) {
    const e = box[k];
    if (e && (e.dead || e.sentSig === e.sig) && now - (e.at || 0) > KEEP_SENT_MS) {
      delete box[k];
      changed = true;
    }
  }
  if (changed) writeOutbox(deps, box);
  return result;
}

// capture + send (deps: { store: { getCompetition, patchCompetitionLink }, api: { update(id, data) }, now(), storage })
// Returns "none", "ok", "offline", "invalid" or "error"; it will be tried again.
export async function syncLiveOnce(deps) {
  captureOutbox(deps);
  return flushOutbox(deps);
}

// the sector / box of the registration as it is now (the draw may be made after the angler linked)
export async function refreshLinkOnce(deps) {
  const { store, api } = deps;
  const comp = store.getCompetition();
  const link = comp && comp.link;
  if (!comp.enabled || !link) return "none";
  try {
    // v6.018 — the confirmations ("Разбрах") that could not be sent are sent now
    if (pendingAcks(deps).length > 0) flushAcks(deps);
    // v6.020 — the messages / "scale fish" alerts for the organizer that could not be sent are sent now
    if (pendingOut(deps).length > 0) flushOut(deps);
    const row = await api.get(link.regId);
    if (!row || row.id !== link.regId) return "none";
    // v6.118 - the organizer deleted the catch of this registration: this session starts from zero
    adoptLiveClear(deps, row);
    // v6.027 - a message the organizer marked as read in person (or confirmed on another device) is confirmed here too
    adoptServerAcks(deps, row.ack_state);
    // v6.023 - what the participant sent to the organizer and whether the organizer has got it (seen / done)
    store.patchCompetitionLink({ ...refreshLink(store.getCompetition().link || link, row), out: outForLink(row.msg_out, deps.now ? deps.now() : Date.now()) });
    // v6.005 — the times of the organizer (they may have been set or changed after the angler linked)
    if (api.getCompetition && store.applyLinkTimers) {
      try {
        const comp = await api.getCompetition(link.competitionId);
        if (comp && comp.id === link.competitionId && store.getCompetition().link) {
          store.applyLinkTimers(parseRaceTimes(comp.race_times), comp.date);
          // v6.011 — the pause of the race (the organizer stopped it): shown on the screen of every participant
          const pause = parsePause(comp.race_pause);
          const curLink = store.getCompetition().link;
          if (JSON.stringify(pause) !== JSON.stringify(curLink.pause || null)) store.patchCompetitionLink({ pause });
          // v7.051 — "the device by the rules of FIPS": while it is on and the race is on, the place of the angler is not read
          // (and not shown): the registrations of the others are not even downloaded
          const fips = comp.fips_device === true;
          if (fips !== (curLink.fips === true)) store.patchCompetitionLink({ fips, ...(fips ? { standing: null } : {}) });
          // v6.013 — the pop-up message of the organizer (a new id = a new message)
          const notice = parseNotice(comp.race_notice);
          if (JSON.stringify(notice) !== JSON.stringify(curLink.notice || null)) store.patchCompetitionLink({ notice });
          // v6.020 — the private messages of the organizer for this registration
          const msgs = msgsFor(parseMsgs(comp.race_msgs), link.regId);
          if (JSON.stringify(msgs) !== JSON.stringify(curLink.msgs || [])) store.patchCompetitionLink({ msgs });
        }
        // v6.013 — the provisional place in the overall ranking (the registrations are read about every 30 s)
        if (comp && comp.id === link.competitionId && api.listRegistrations && store.getCompetition().link) {
          const nowTs = deps.now ? deps.now() : Date.now();
          if (fipsRestricted(comp, false, nowTs)) {
            if (store.getCompetition().link.standing) store.patchCompetitionLink({ standing: null });
          } else {
            await refreshStandingOnce(deps, link.competitionId, comp);
          }
        }
      } catch {
        // the times stay as they are
      }
    }
    return "ok";
  } catch (e) {
    if (e && (e.status === 404 || e.status === 403)) {
      store.patchCompetitionLink({ invalid: true, error: String((e && e.message) || e.status) });
      return "invalid";
    }
    return "offline";
  }
}

// v6.023 - only the answer of the organizer ("received" / "done") for what the participant sent: a light read of his own
// registration, repeated every few seconds while something sent is still waiting for the organizer (see the hook)
export function waitingForOrganizer(link, now = Date.now()) {
  if (!link || link.invalid) return false;
  return (link.out || []).some((i) => !i.seen && !i.done && now - i.at < 30 * 60 * 1000);
}
export async function refreshOutOnce(deps) {
  const { store, api } = deps;
  const comp = store.getCompetition();
  const link = comp && comp.link;
  if (!comp.enabled || !link || link.invalid) return "none";
  try {
    const row = await api.get(link.regId);
    if (!row || row.id !== link.regId) return "none";
    const out = outForLink(row.msg_out, deps.now ? deps.now() : Date.now());
    const cur = store.getCompetition().link;
    if (cur && cur.regId === link.regId && JSON.stringify(out) !== JSON.stringify(cur.out || [])) store.patchCompetitionLink({ out });
    return "ok";
  } catch {
    return "offline";
  }
}

// v6.013 — the provisional place of the angler (with the participant before and after him), from the registrations of
// the competition. Not more often than STANDING_MS (every call of refreshLinkOnce passes here, `force` skips the wait).
const STANDING_MS = 30000;
let lastStandingAt = 0;
export function resetStandingClock() { lastStandingAt = 0; }

export async function refreshStandingOnce(deps, competitionId, comp, force = false) {
  const { store, api } = deps;
  const now = deps.now ? deps.now() : Date.now();
  if (!force && now - lastStandingAt < STANDING_MS) return "wait";
  lastStandingAt = now;
  try {
    const regs = await api.listRegistrations(competitionId);
    const cur = store.getCompetition();
    const link = cur && cur.link;
    if (!link || link.competitionId !== competitionId) return "none";
    const own = computeLiveCatch(cur);
    const standing = computeStanding(comp || { id: competitionId }, regs || [], link.regId, own.total);
    if (standing) store.patchCompetitionLink({ standing });
    return standing ? "ok" : "none";
  } catch {
    // the last place shown stays
    lastStandingAt = 0;
    return "offline";
  }
}
