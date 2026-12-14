import { useEffect } from "react";
import { base44 } from "@/api/base44Client";
import * as sessionStore from "@/lib/sessionStore";
import { quietSubscribe } from "@/lib/compPush";
import { raceIsFarAway } from "@/lib/competitionLink";
import { captureOutbox, flushOutbox, hasPending, refreshLinkOnce, resetStandingClock, refreshOutOnce, waitingForOrganizer } from "@/lib/competitionLiveSync";

// v6.003 — every fish landed in Competition mode is reported by itself to the registration of the angler
// in the competition he is linked to (see src/lib/competitionLiveSync.js). Mounted once in Layout, so it works
// on every page. A write that fails (no signal on the water) is repeated: on every change, every 30 seconds
// while something is waiting, when the connection comes back and when the app is opened again. The sector and
// the box of the registration are read again every 20 seconds (the draw may be made after the angler linked; the organizer may pause the race).
const DEBOUNCE_MS = 1500;
const RETRY_MS = 30000;
// v6.011 - 20 s: a pause of the race must reach every participant in seconds
const REFRESH_MS = 20000;
// v6.023 - while something the angler sent (a message, a scale fish) is not received by the organizer yet: every 6 s
const OUT_MS = 6000;
// v6.129 - while the race is far away (over, or more than an hour to the start) the sector / pause / ranking are read only every 5 minutes
// instead of every 20 s (a linked session left open on a computer used to cost about 360 calls an hour for nothing)
const FAR_REFRESH_MS = 300000;

// v6.013 — also read by the page "Настройки и известия" (status of the live catch, "send now")
export const liveSyncDeps = {
  store: sessionStore,
  api: {
    update: (id, data) => base44.entities.CompetitionRegistration.update(id, data),
    get: (id) => base44.entities.CompetitionRegistration.get(id),
    getCompetition: (id) => base44.entities.Competition.get(id),
    // v6.020 — tells the organizer's phones that a message / a scale fish alert was written to the registration
    pushInbox: (competitionId, registrationId, itemId) => base44.push.competitionInbox(competitionId, registrationId, itemId),
    // v6.013 — the participants of the competition (the provisional ranking)
    listRegistrations: (competitionId) => base44.entities.CompetitionRegistration.filter({ competition_id: competitionId }).then((rs) => (rs || []).filter((r) => r.approval !== "pending")),
  },
};

export function useCompetitionLiveSync() {
  useEffect(() => {
    let busy = false;
    let askedReg = "";
    let timer = null;
    const flush = async () => {
      if (busy) return;
      busy = true;
      try {
        captureOutbox(liveSyncDeps);
        if (hasPending(liveSyncDeps)) await flushOutbox(liveSyncDeps);
      } finally {
        busy = false;
      }
      // a fish may have been landed while the write was on its way, or the write did not get through
      captureOutbox(liveSyncDeps);
      if (hasPending(liveSyncDeps)) schedule(RETRY_MS);
    };
    const schedule = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(flush, ms);
    };
    // the catch is noted in the outbox of the device AT ONCE (also when the session is closed right after), the
    // sending follows
    const unsub = sessionStore.subscribe(() => {
      // v6.013 — Competition mode is on: the device is subscribed for the push messages (when the permission is given)
      const cur = sessionStore.getCompetition();
      if (cur.enabled) quietSubscribe();
      // v6.013 — a session that has just been linked gets its place in the ranking (and the pause / message) at once
      if (cur.enabled && cur.link && !cur.link.standing && cur.link.regId !== askedReg) {
        askedReg = cur.link.regId;
        resetStandingClock();
        refreshLinkOnce(liveSyncDeps);
      }
      captureOutbox(liveSyncDeps);
      if (hasPending(liveSyncDeps)) schedule(DEBOUNCE_MS);
    });
    const onBack = () => {
      if (document.visibilityState === "hidden") return;
      captureOutbox(liveSyncDeps);
      if (hasPending(liveSyncDeps)) schedule(300);
      refreshLinkOnce(liveSyncDeps);
    };
    // v6.012 — the service worker got a push message (the organizer paused / resumed the race): look at once
    const onSwMessage = (e) => { if (e.data && e.data.type === "cc-comp-push") refreshLinkOnce(liveSyncDeps); };
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
    if (sw) sw.addEventListener("message", onSwMessage);
    window.addEventListener("online", onBack);
    document.addEventListener("visibilitychange", onBack);
    let lastRefreshAt = 0;
    const refreshId = setInterval(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      let far = false;
      try { far = raceIsFarAway(sessionStore.getCompetition()); } catch { far = false; }
      if (far && Date.now() - lastRefreshAt < FAR_REFRESH_MS - 2000) return;
      lastRefreshAt = Date.now();
      refreshLinkOnce(liveSyncDeps);
    }, REFRESH_MS);
    // v6.023 - the answer of the organizer ("received") reaches the participant within seconds
    const outId = setInterval(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const cur = sessionStore.getCompetition();
      if (cur.enabled && waitingForOrganizer(cur.link)) refreshOutOnce(liveSyncDeps);
    }, OUT_MS);
    // at start: something may be waiting from the last time the app was open
    if (sessionStore.getCompetition().enabled) quietSubscribe();
    captureOutbox(liveSyncDeps);
    if (hasPending(liveSyncDeps)) schedule(2000);
    refreshLinkOnce(liveSyncDeps);
    return () => {
      clearTimeout(timer);
      clearInterval(refreshId);
      clearInterval(outId);
      unsub();
      if (sw) sw.removeEventListener("message", onSwMessage);
      window.removeEventListener("online", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, []);
}
