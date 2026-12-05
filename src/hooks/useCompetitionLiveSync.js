import { useEffect } from "react";
import { base44 } from "@/api/base44Client";
import * as sessionStore from "@/lib/sessionStore";
import { captureOutbox, flushOutbox, hasPending, refreshLinkOnce } from "@/lib/competitionLiveSync";

// v6.003 — every fish landed in Competition mode is reported by itself to the registration of the angler
// in the competition he is linked to (see src/lib/competitionLiveSync.js). Mounted once in Layout, so it works
// on every page. A write that fails (no signal on the water) is repeated: on every change, every 30 seconds
// while something is waiting, when the connection comes back and when the app is opened again. The sector and
// the box of the registration are read again every 20 seconds (the draw may be made after the angler linked; the organizer may pause the race).
const DEBOUNCE_MS = 1500;
const RETRY_MS = 30000;
// v6.011 - 20 s: a pause of the race must reach every participant in seconds
const REFRESH_MS = 20000;

const deps = {
  store: sessionStore,
  api: {
    update: (id, data) => base44.entities.CompetitionRegistration.update(id, data),
    get: (id) => base44.entities.CompetitionRegistration.get(id),
    getCompetition: (id) => base44.entities.Competition.get(id),
  },
};

export function useCompetitionLiveSync() {
  useEffect(() => {
    let busy = false;
    let timer = null;
    const flush = async () => {
      if (busy) return;
      busy = true;
      try {
        captureOutbox(deps);
        if (hasPending(deps)) await flushOutbox(deps);
      } finally {
        busy = false;
      }
      // a fish may have been landed while the write was on its way, or the write did not get through
      captureOutbox(deps);
      if (hasPending(deps)) schedule(RETRY_MS);
    };
    const schedule = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(flush, ms);
    };
    // the catch is noted in the outbox of the device AT ONCE (also when the session is closed right after), the
    // sending follows
    const unsub = sessionStore.subscribe(() => {
      captureOutbox(deps);
      if (hasPending(deps)) schedule(DEBOUNCE_MS);
    });
    const onBack = () => {
      if (document.visibilityState === "hidden") return;
      captureOutbox(deps);
      if (hasPending(deps)) schedule(300);
      refreshLinkOnce(deps);
    };
    // v6.012 — the service worker got a push message (the organizer paused / resumed the race): look at once
    const onSwMessage = (e) => { if (e.data && e.data.type === "cc-comp-push") refreshLinkOnce(deps); };
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : null;
    if (sw) sw.addEventListener("message", onSwMessage);
    window.addEventListener("online", onBack);
    document.addEventListener("visibilitychange", onBack);
    const refreshId = setInterval(() => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      refreshLinkOnce(deps);
    }, REFRESH_MS);
    // at start: something may be waiting from the last time the app was open
    captureOutbox(deps);
    if (hasPending(deps)) schedule(2000);
    refreshLinkOnce(deps);
    return () => {
      clearTimeout(timer);
      clearInterval(refreshId);
      unsub();
      if (sw) sw.removeEventListener("message", onSwMessage);
      window.removeEventListener("online", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, []);
}
